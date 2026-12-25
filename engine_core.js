/* Geometry Tower 翻版 —— 战斗引擎（无 DOM，可在 node 里跑） */
var GT = (typeof GT !== 'undefined') ? GT : {};
(function (GT) {
  'use strict';

  // ---------- 常量 ----------
  var C = GT.C = {
    // 炮塔在场地正中 (0,0)。屏幕宽 20 格；高度按手机屏幕比例，画面那边会改 YMIN / YMAX
    XMIN: -10, XMAX: 10, YMIN: -19, YMAX: 19,
    TOWER_R: 1.17,           // 原版炮塔的碰撞半径
    RANGE_K: 1 / 2.8,        // 表里的射程 ÷ 2.8 = 场上的格数（按原版截图里的射程圈量出来的）
    SPAWN_R: 15,
    ENEMY_SPD: 1.6,          // 表里的速度 × 这个系数 = 每秒格数
    ENEMY_DMG: 10,           // 敌人撞塔伤害 = 表里攻击 × 章节攻击倍率 × 这个数
    BASE_ATK: 400, BASE_HP: 1000, BASE_CRIT: 5, BASE_CRITDMG: 150,
    SKILL_MAX: 5,            // 局内最多同时持有的武器数（含机枪）
    OPTIONS: 3
  };
  // 伤害类型（按表里的位标记）
  var DT = GT.DT = { 2: 'Energy', 4: 'Radiation', 8: 'Gunfire', 16: 'Blast', 32: 'Electric' };
  GT.DT_ZH = { Energy: '能量', Radiation: '辐射', Gunfire: '枪械', Blast: '爆炸', Electric: '电击', Physical: '物理' };
  GT.MAIN = [10010, 10013, 10015, 10014, 10011, 10012, 10018, 10006, 10007, 10017, 10016];
  GT.DRONE_OF = { 10050: 10010, 10051: 10013, 10052: 10014, 10053: 10015, 10054: 10011, 10055: 10007, 10056: 10006, 10057: 10017, 10058: 10016, 10059: 10018, 10060: 10012 };

  // ---------- 随机数 ----------
  function RNG(seed) { this.s = (seed >>> 0) || 1234567; }
  RNG.prototype.next = function () {
    var t = this.s = (this.s + 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  RNG.prototype.range = function (a, b) { return a + (b - a) * this.next(); };
  RNG.prototype.int = function (n) { return Math.floor(this.next() * n); };
  RNG.prototype.chance = function (p) { return this.next() < p; };
  RNG.prototype.pick = function (a) { return a[Math.floor(this.next() * a.length)]; };
  GT.RNG = RNG;

  // ---------- 数字格式（放置类大数） ----------
  var UNITS = ['', 'K', 'M', 'B', 'T', 'aa', 'ab', 'ac', 'ad', 'ae', 'af', 'ag', 'ah', 'ai', 'aj'];
  GT.fmt = function (n) {
    if (n === undefined || n === null || isNaN(n)) return '0';
    var neg = n < 0; n = Math.abs(n);
    if (n < 1000) { var s = n < 10 && n % 1 ? n.toFixed(1) : Math.round(n).toString(); return (neg ? '-' : '') + s; }
    var i = 0; while (n >= 1000 && i < UNITS.length - 1) { n /= 1000; i++; }
    return (neg ? '-' : '') + (n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n)) + UNITS[i];
  };

  function dist2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
  GT.dist2 = dist2;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  GT.clamp = clamp;

  // ---------- 表达式小工具 ----------
  // 解析 presets.X(a,b,...) 调用列表
  GT.parseCalls = function (s) {
    var out = [];
    if (!s) return out;
    var re = /(?:presets|Presets)?\.?([A-Za-z_]\w*)\s*\(/g, m;
    while ((m = re.exec(s))) {
      var start = re.lastIndex, depth = 1, i = start;
      while (i < s.length && depth > 0) { var ch = s[i]; if (ch === '(' || ch === '{') depth++; else if (ch === ')' || ch === '}') depth--; i++; }
      var inner = s.slice(start, i - 1);
      out.push({ fn: m[1], raw: inner });
      re.lastIndex = i;
    }
    return out;
  };
  // 把参数字符串拆开，去掉 self/presets/tower 等对象参数
  GT.parseArgs = function (raw, w) {
    var parts = [], depth = 0, cur = '';
    for (var i = 0; i < raw.length; i++) {
      var ch = raw[i];
      if (ch === '(' || ch === '{') depth++;
      if (ch === ')' || ch === '}') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    if (cur.trim() !== '') parts.push(cur);
    var out = [];
    for (var j = 0; j < parts.length; j++) {
      var p = parts[j].trim();
      if (/^(self|presets|tower|attackStats|attackCom|data|nil)$/.test(p)) { if (p === 'nil') out.push(null); continue; }
      if (/^".*"$|^'.*'$/.test(p)) { out.push(p.slice(1, -1)); continue; }
      if (p === 'true') { out.push(true); continue; }
      if (p === 'false') { out.push(false); continue; }
      var e = p.replace(/self\.(\w+)/g, function (_, k) { return (w && w.params && w.params[k]) || 0; });
      if (/^[\d\s.+\-*/()]+$/.test(e)) { try { out.push(Function('return (' + e + ')')()); continue; } catch (err) { } }
      out.push(p);
    }
    return out;
  };

  // ---------- 敌人 ----------
  var EID = 1;
  function Enemy(run, key, x, y, over) {
    var D = GT.D, info = D.enemies[key];
    this.id = EID++;
    this.key = key; this.info = info;
    var f = info.f, L = run.lvl;
    this.maxHp = this.hp = f[0] * L.hp * (over && over.hp ? over.hp : 1) * run.diff.hp;
    this.atk = f[1] * L.atk * C.ENEMY_DMG * run.diff.atk;
    this.exp = f[3] * (over && over.exp ? over.exp : 1);
    this.size = f[5] || 1;
    this.boss = /Boss|boss/.test(key) && info.tag !== 'summonee' && !/son$|Raid$/.test(key);
    this.final = /Boss_Octagon_Cross|Cthulhu/.test(key);
    this.r = 0.32 * Math.sqrt(this.size) + (this.boss ? 0.25 : 0);
    this.spd = (f[7] || 0.4) * C.ENEMY_SPD;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.t = 0; this.alive = true; this.mv = info.mv || '';
    this.shape = /Square|Rhombus|square/.test(key) ? 4 : /Triangle|triangle/.test(key) ? 3 : /Octagon/.test(key) ? 8 : 0;
    if (/Barrier/.test(key)) this.shape = 6;
    this.mods = {}; for (var i = 0; i < info.mods.length; i++) this.mods[info.mods[i][0]] = info.mods[i][1];
    this.antiStun = /AntiStun/.test(key) || this.boss;
    this.immuneCC = this.boss;   // 击退/拉扯/过载/传送
    this.db = { slow: 0, slowR: 0, stun: 0, over: 0, vuln: 0, vulnP: 0, vulnS: 0, burn: [], decay: 0, decayS: 0, decayD: 0, frag: 0, fragS: 0, odraw: 0, odrawD: 0 };
    this.kb = 0; this.kbx = 0; this.kby = 0;
    this.shield = 0; this.shieldMax = 0; this.shieldRegen = 0; this.shieldT = 0;
    for (var b = 0; b < info.buffs.length; b++) {
      var bd = D.buffs[info.buffs[b]];
      if (!bd) continue;
      if (bd.t === 'regen_shield' || bd.t === 'shield') { this.shieldMax = this.shield = bd.p.blockTimes || 1; this.shieldRegen = bd.p.interval || 0; }
      if (info.buffs[b] === 'Phasing') this.phasing = true;
    }
    if (/HoneyComb/.test(key)) { this.shieldMax = this.shield = 3; this.shieldRegen = 15; }
    this.paladin = !!(info.onHit && /TakeDamageGetReduction/.test(info.onHit));
    this.palT = 0;
    this.healer = /Healing|healing/.test(key); this.healUsed = false; this.healT = 0;
    this.caster = /Caster/.test(key); this.laserer = /Laser/.test(key) && !/Barrier/.test(key);
    this.exploder = /^explode/.test(key);
    this.splitter = /^Splitting(?!Target)/.test(key) ? (/Big/.test(key) ? 'SplittingTargetBig' : 'SplittingTarget') : null;
    if (this.splitter) { var suf = key.replace(/^Splitting(Big)?/, ''); var cand = this.splitter + suf; if (D.enemies[cand]) this.splitter = cand; }
    this.barrier = /Barrier/.test(key);
    this.bonus = /Bonus|bonus|Group1/.test(key);
    this.coin = /Coin/.test(key);
    this.summon = null; this.sumT = 3;
    this.atkT = 0;
    this.phase = 0; this.drift = run.rng.range(0, 6.28); this.leapT = run.rng.range(2, 5);
    this.hitBy = null;
    this.summonee = info.tag === 'summonee';
    this.baseX = x; this.baseY = y;
    this.flash = 0;
    if (this.mv.indexOf('KillSelfOnDone') >= 0 || /Group1|bonus_line|Flee_/.test(key)) {
      this.formation = true; this.life = 9; this.spd = Math.max(this.spd, 1.4);
    }
    if (/Spin_|move_spin/.test(this.mv) || this.mv === 'move_spin') this.spinner = true;
    if (this.mv === 'move_straight_then_spin') this.spinLater = true;
  }
  GT.Enemy = Enemy;

  Enemy.prototype.speedMul = function () {
    var m = 1;
    if (this.db.slow > 0) m *= (1 - this.db.slowR);
    if (this.db.stun > 0) m = 0;
    return m;
  };

  // ---------- 塔 ----------
  function Tower(stats) {
    this.x = 0; this.y = 0; this.r = C.TOWER_R;
    this.maxHp = this.hp = stats.hp;
    this.atk = stats.atk;
    this.crit = stats.crit; this.critDmg = stats.critDmg;
    this.dmgTaken = stats.dmgTaken || 1;
    this.regen = stats.regen || 0; this.regenT = 0;
    this.inv = 0; this.immuneN = stats.immuneN || 0; this.dodge = stats.dodge || 0;
    this.flash = 0;
  }
  GT.Tower = Tower;

  // ---------- 局 ----------
  /*
   opts: { chapter (1..300), meta: {atk,hp,crit,critDmg,dmgTaken,regen, research:{sid:lv}, unlockedWeapons:[], unlockCards:Set, replace:{}, weaponDmg:{sid:%}, typeBonus:{}, allSkillDmg, debuffDur, startSkills:[], chipBuffs:[], drones:[{sid,q,lv}] , expRate },
           seed, auto (自动选卡), diff:{hp,atk} }
  */
  function Run(opts) {
    var D = GT.D;
    this.opts = opts;
    this.rng = new RNG(opts.seed || ((Date.now() * 9301) >>> 0));
    this.ch = opts.chapter;
    this.lvl = D.levels[this.ch - 1];
    this.diff = opts.diff || { hp: 1, atk: 1 };
    this.meta = opts.meta;
    this.t = 0; this.over = false; this.win = false;
    this.enemies = []; this.shots = []; this.areas = []; this.beams = []; this.fx = []; this.texts = []; this.ebullets = [];
    this.tower = new Tower(this.meta);
    this.weapons = {}; this.wlist = [];
    this.drones = [];
    this.picks = {};     // 卡 id -> 次数
    this.level = 1; this.exp = 0; this.expNeed = D.exp[0][1];
    this.pendingLv = 0; this.choice = null;
    this.kills = 0; this.coinBonus = 0; this.dmgDone = {};
    this.g = {           // 全局加成
      allDmg: 0, type: {}, cdr: 0, expRate: this.meta.expRate || 0, dodge: 0, explode: 0, vision: 0,
      options: C.OPTIONS, skillMax: C.SKILL_MAX, onKill: [], onHurt: [], deathRisk: 0, deathKill: 0, stunOnHurt: 0,
      critRate: 0, critDmg: 0, debuffDur: this.meta.debuffDur || 0, bonusOption: 0, bonusSkillOption: 0,
      doubleAttack: 0, divided: false, halfOpts: false, pushOnLevel: 0, nextDmg: 0, nextDmgChance: 0, nextDmgMul: 0,
      cdOnHurt: null, cdBuffT: 0, cdBuffP: 0, superRegen: null, deathCountdown: 0, deathCdT: 0,
      critInBH: 0, preferBH: false, healOnUp: this.meta.healOnUp || 0,
      tcb: {}, hitSplit: 0
    };
    if (this.meta.typeBonus) for (var k in this.meta.typeBonus) this.g.type[k] = (this.g.type[k] || 0) + this.meta.typeBonus[k];
    this.g.allDmg += (this.meta.allSkillDmg || 0);
    this.unlocked = {}; var uc = this.meta.unlockCards || [];
    for (var i = 0; i < uc.length; i++) this.unlocked[uc[i]] = true;
    this.replace = this.meta.replace || {};
    this.replaced = {}; for (var rk in this.replace) this.replaced[rk] = true;   // 无人机品质把旧卡换成新卡：旧卡不再出现
    this.buildTimeline();
    this.cardIndex();
    // 开局武器
    this.addWeapon(10010, true);
    var ss = this.meta.startSkills || [];
    for (var s = 0; s < ss.length; s++) this.addWeapon(ss[s].sid, true, ss[s]);
    // 无人机
    var dr = this.meta.drones || [];
    for (var d = 0; d < dr.length; d++) this.addDrone(dr[d], d, dr.length);
    // 芯片带来的局内 buff
    GT.applyTowerBuffs && GT.applyTowerBuffs(this, this.meta.chipBuffs || []);
    this.stars = 0;
    this.input = { down: false, x: 0, y: 0 };      // 按住屏幕瞄准
    this.autoBurst = !!opts.auto || !!opts.autoBurst;  // 充能满了自动爆发（模拟 / 设置里开）
    this.rerolls = 0;
    this.startOpts = Math.max(0, Math.min(5, Math.round(this.meta.initialSelect || 0)));
    if (this.startOpts) this.pendingLv += this.startOpts;
    this.log = [];
  }
  GT.Run = Run;

  Run.prototype.buildTimeline = function () {
    var D = GT.D, ch = this.ch;
    var ros = GT.rosterFor(ch);
    var tpl = D.templates[(ros.t || 1) - 1] || D.templates[0];
    this.roster = ros; this.tplId = ros.t;
    var ev = [];
    var dur = 0;
    for (var i = 0; i < tpl.e.length; i++) {
      var e = tpl.e[i];
      var t0 = e[0], t1 = e[1], cnt = e[2], itv = e[3], a = e[4] || 1, b = e[5], ang = e[6], dist = e[7] || 15, slot = e[8], over = e[9];
      var names = ros.s[slot - 1];
      if (!names || names[0] === '0' || !D.enemies[names[0]]) continue;
      if (cnt === null || cnt === undefined) cnt = itv > 0 ? Math.floor((t1 - t0) / itv) + 1 : 1;
      for (var j = 0; j < cnt; j++) {
        var tt = t0 + (itv || 0) * j;
        if (tt > t1 + 0.001 && cnt > 1 && itv > 0) break;
        ev.push({ t: tt, key: names[0], child: names[1], a: a, b: b, ang: ang, dist: dist, over: over });
      }
      dur = Math.max(dur, t1);
    }
    ev.sort(function (p, q) { return p.t - q.t; });
    this.events = ev; this.evi = 0;
    this.duration = dur;
  };

  // 章节 -> 怪物名单（编号规律是我推的，原版写在加密代码里）
  GT.rosterFor = function (ch) {
    var D = GT.D;
    if (D._rosCache && D._rosCache[ch]) return D._rosCache[ch];
    D._rosCache = D._rosCache || {};
    var cyc = Math.floor((ch - 1) / 40), st = ((ch - 1) % 40) + 1;
    var id;
    if (cyc % 2 === 0) id = Math.max(2, st) * 100;              // 主线 6 分钟模板
    else id = 200000 + st * 100;                                 // 换一批更难的怪（320 秒模板）
    if (cyc >= 2 && cyc % 3 === 2 && st >= 21) id = 2200000 + st * 100; // 四面包围的模板
    var r = D.roster[String(id)] || D.roster['200'];
    D._rosCache[ch] = r;
    return r;
  };

  // ---------- 卡池 ----------
  Run.prototype.cardIndex = function () {
    var D = GT.D;
    if (!D._cardById) { D._cardById = {}; for (var i = 0; i < D.cards.length; i++) D._cardById[D.cards[i].id] = D.cards[i]; }
    this.cardById = D._cardById;
  };
  Run.prototype.skillLevel = function (sid) {
    var w = this.weapons[sid];
    return w ? w.lv : -1;
  };
  Run.prototype.ownedSkillCount = function () { return this.wlist.length; };
  Run.prototype.evalCond = function (cond) {
    if (!cond || cond === 'true') return true;
    if (cond === 'false') return false;
    var self = this;
    var parts = cond.split(/\s+and\s+/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim().replace(/^\(|\)$/g, '');
      var m;
      if ((m = /^Level\((\d+)\)\s*>=\s*(-?\d+)$/.exec(p))) { if (self.skillLevel(+m[1]) < +m[2]) return false; continue; }
      if (/obtainedSkillNum\s*<\s*GM\.data\.skillMaxNum/.test(p)) { if (self.ownedSkillCount() >= self.g.skillMax) return false; continue; }
      if ((m = /IsNotHaveMutex\(\{(\d+)\}\)/.exec(p))) { if (self.picks[+m[1]]) return false; continue; }
      if ((m = /gameTime\s*>\s*(\d+)/.exec(p))) { if (self.t <= +m[1]) return false; continue; }
      if (/curHp\s*</.test(p)) { if (self.tower.hp >= self.tower.maxHp * 0.9) return false; continue; }
    }
    return true;
  };
  Run.prototype.cardAvailable = function (c) {
    var D = GT.D;
    if (c.s >= 30000) return false; // 补位卡
    if (this.meta.banRisk && c.H && c.H.length) return false; // 设置里关掉了 7 张自残卡
    if (this.replaced && this.replaced[c.id]) return false;
    var picked = this.picks[c.id] || 0;
    if (c.k && c.k < 99 && picked >= c.k) return false;
    if (c.k === 0 && c.s < 30000) return false;
    if (!c.A && !this.unlocked[c.id]) return false;
    if (c.m === 1) {
      if (!D.weapons[c.s] || GT.MAIN.indexOf(c.s) < 0) return false;
      if (c.sub === 0) {
        if (this.weapons[c.s]) return false;
        if (this.ownedSkillCount() >= this.g.skillMax) return false;
        if (this.meta.unlockedWeapons && this.meta.unlockedWeapons.indexOf(c.s) < 0) return false;
      } else if (!this.weapons[c.s]) return false;
    }
    for (var i = 0; i < c.ru.length; i++) if ((this.picks[c.ru[i][0]] || 0) < c.ru[i][1]) return false;
    for (var j = 0; j < c.rq.length; j++) if (this.skillLevel(c.rq[j][0]) < c.rq[j][1]) return false;
    for (var k = 0; k < c.F.length; k++) if (!this.weapons[c.F[k]]) return false;
    if (!this.evalCond(c.cond)) return false;
    return true;
  };
  Run.prototype.rollOptions = function (n) {
    var D = GT.D, pool = [], tot = 0;
    for (var i = 0; i < D.cards.length; i++) {
      var c = D.cards[i];
      if (!this.cardAvailable(c)) continue;
      var w = c.w || 5;
      if (c.sub === 0 && c.m === 1) w = c.w || 30;
      pool.push([c, w]); tot += w;
    }
    var out = [];
    while (out.length < n && pool.length) {
      var r = this.rng.next() * tot, acc = 0, idx = 0;
      for (idx = 0; idx < pool.length; idx++) { acc += pool[idx][1]; if (r <= acc) break; }
      if (idx >= pool.length) idx = pool.length - 1;
      out.push(pool[idx][0]); tot -= pool[idx][1]; pool.splice(idx, 1);
    }
    while (out.length < Math.min(n, 2)) out.push(this.cardById[3000101]);
    return out;
  };
  Run.prototype.openChoice = function () {
    var n = this.g.options;
    if (this.g.halfOpts) n = 2;
    this.choice = { opts: this.rollOptions(n) };
    if (this.opts.auto) { this.choose(this.autoPick(this.choice.opts)); }
  };
  // 刷新这一次的升级选项（每次升级只能刷一次）
  Run.prototype.reroll = function () {
    if (!this.choice || this.choice.rerolled) return false;
    var old = this.choice.opts, n = old.length, tries = 0, opts;
    do { opts = this.rollOptions(n); tries++; } while (tries < 4 && opts.every(function (c) { return old.indexOf(c) >= 0; }));
    this.choice = { opts: opts, rerolled: true }; this.rerolls++;
    return true;
  };
  Run.prototype.autoPick = function (opts) {
    // 简单 AI：优先拿武器，其次伤害/数量，避开自残卡
    var best = 0, bs = -1e9;
    for (var i = 0; i < opts.length; i++) {
      var c = opts[i], s = this.rng.next();
      if (c.m === 1 && c.sub === 0) s += 6;
      if (c.fl && (c.fl['1'] || c.fl['7'])) s += 3 + (c.fl['1'] || 0) * 2 + (c.fl['7'] || 0) * 2;
      if (c.fx && /reduceCoolDown|AllDroneDMG|AddDmgTypeBonus/.test(c.fx)) s += 2.5;
      if (c.H && c.H.length) s -= 8;
      if (/InstantDeath|DeathTrade|DeathCountDown|randomOptionOrNothing|SkipNextLevel|VisionChange|GreedisGood2/.test(c.fx)) s -= 6;
      if (c.s >= 30000) s -= 2;
      if (s > bs) { bs = s; best = i; }
    }
    return best;
  };
  Run.prototype.choose = function (i) {
    if (!this.choice) return;
    var c = this.choice.opts[i];
    this.choice = null;
    if (c) {
      this.applyCard(c);
      var extra = 0;
      if (this.g.bonusOption && this.rng.chance(this.g.bonusOption)) extra++;
      if (c.m === 1 && c.sub === 0 && this.g.bonusSkillOption && this.rng.chance(this.g.bonusSkillOption)) extra++;
      if (extra && this.pendingLv < 12) { this.pendingLv += extra; this.texts.push({ x: 0, y: 2.2, s: '额外选择 +' + extra, life: 1.2, color: '#ffd23f', big: true }); }
    }
    this.pendingLv--;
    if (this.g.healOnUp) this.heal(this.tower.maxHp * this.g.healOnUp / 100);
    if (this.g.pushOnLevel) this.pushAll(this.g.pushOnLevel * 2);
    if (this.pendingLv > 0) this.openChoice();
  };
  Run.prototype.applyCard = function (c) {
    this.picks[c.id] = (this.picks[c.id] || 0) + 1;
    if (c.m === 1) {
      if (c.sub === 0) { this.addWeapon(c.s); return; }
      var w = this.weapons[c.s];
      if (!w) return;
      w.lv++;
      w.applyFloats(c.fl);
      w.applyParams(c.p); w.applyParams(c.p2);
      if (c.last) w.buffKey = c.last;
      GT.runEffects(this, w, c.fx, c);
      if (GT.CARD_FX && GT.CARD_FX[c.id]) GT.CARD_FX[c.id](this, w);
      w.recalc();
    } else {
      GT.runEffects(this, null, c.fx, c);
      for (var k in this.weapons) this.weapons[k].recalc();
    }
    this.log.push(c.id);
  };

  // ---------- 武器管理 ----------
  Run.prototype.addWeapon = function (sid, initial, pre) {
    if (this.weapons[sid]) return this.weapons[sid];
    var w = new GT.Weapon(this, sid, false);
    this.weapons[sid] = w; this.wlist.push(w);
    if (pre) { if (pre.dmg) w.m.dmg += pre.dmg / 100; if (pre.cd) w.cdMul *= (1 + pre.cd / 100); }
    GT.applyResearch && GT.applyResearch(this, w);
    w.recalc();
    w.cd = initial ? 0.5 : 0.2;
    return w;
  };
  Run.prototype.addDrone = function (d, i, n) {
    var sid = d.sid, base = GT.DRONE_OF[sid] || sid;
    var w = new GT.Weapon(this, sid, true, base);
    w.drone = { ang: (i / Math.max(1, n)) * Math.PI * 2, rad: 2.3 };
    w.m.dmg += (d.bonus || 0);
    GT.applyResearch && GT.applyResearch(this, w, base);
    w.recalc();
    w.cd = 1 + i * 0.3;
    this.drones.push(w);
  };

  // ---------- 经验 / 升级 ----------
  Run.prototype.gainExp = function (v) {
    if (!(v > 0) || !isFinite(v) || this.over) return;
    this.exp += v * (1 + Math.max(-0.9, this.g.expRate));
    var D = GT.D;
    while (this.exp >= this.expNeed && this.level < D.exp.length) {
      this.exp -= this.expNeed; this.level++;
      this.expNeed = D.exp[Math.min(this.level - 1, D.exp.length - 1)][1];
      if (this.skipNext) { this.skipNext = false; this.g.options = 4; continue; }
      this.pendingLv++;
    }
    if (this.pendingLv > 0 && !this.choice) this.openChoice();
  };

  // ---------- 刷怪 ----------
  Run.prototype.spawn = function (key, x, y, over, child) {
    var e = new Enemy(this, key, x, y, over);
    if (child && GT.D.enemies[child]) e.summon = child;
    if (e.final) this.finalBoss = e;
    this.enemies.push(e);
    return e;
  };
  Run.prototype.spawnEvent = function (ev) {
    var a = ev.a || 1, ang0 = ev.ang[0], ang1 = ev.ang[1];
    var D = GT.D, info = D.enemies[ev.key];
    if (!info) return;
    if (/Group1|bonus_line|Flee_/.test(ev.key)) { this.spawnFormation(ev); return; }
    for (var i = 0; i < a; i++) {
      // 角度按原版表：90° 是塔的正上方。大多数是 50°~130°（上方），Boss 是 90°，后期“包围”模板是 -40°~220°
      var ang = this.rng.range(ang0, ang1);
      var rad = ang * Math.PI / 180, dd = ev.dist + this.rng.range(-0.4, 0.4);
      this.spawn(ev.key, Math.cos(rad) * dd, Math.sin(rad) * dd, ev.over, ev.child);
    }
  };
  Run.prototype.spawnFormation = function (ev) {
    // 成排的奖励怪：从塔的上方或下方横穿
    var n = 6, fromLeft = this.rng.chance(0.5), y = this.rng.range(5, 11) * (this.rng.chance(0.5) ? 1 : -1);
    for (var i = 0; i < n; i++) {
      var e = this.spawn(ev.key, (fromLeft ? C.XMIN - 1 - i * 0.9 : C.XMAX + 1 + i * 0.9), y, ev.over);
      e.formation = true; e.fdir = fromLeft ? 1 : -1; e.life = 14; e.spd = 2.2;
    }
  };

  // ---------- 主循环 ----------
  Run.prototype.update = function (dt) {
    if (this.over || this.choice) return;
    if (this.pendingLv > 0) { this.openChoice(); if (this.choice) return; }
    this.t += dt;
    var tw = this.tower;
    // 刷怪
    while (this.evi < this.events.length && this.events[this.evi].t <= this.t) { this.spawnEvent(this.events[this.evi]); this.evi++; }
    // 塔状态
    if (tw.inv > 0) tw.inv -= dt;
    if (tw.flash > 0) tw.flash -= dt;
    if (tw.regen > 0) { tw.regenT += dt; if (tw.regenT >= 5) { tw.regenT -= 5; this.heal(tw.maxHp * tw.regen / 100); } }
    if (this.g.superRegen) { this.g.superRegen.t += dt; if (this.g.superRegen.t >= this.g.superRegen.itv) { this.g.superRegen.t = 0; this.heal(tw.maxHp * this.g.superRegen.p); } }
    if (this.g.cdBuffT > 0) this.g.cdBuffT -= dt;
    if (this.g.deathCountdown > 0) { this.g.deathCountdown -= dt; tw.inv = 0.1; if (this.g.deathCountdown <= 0) { tw.inv = 0; this.hurtTower(1e30, true); } }
    GT.tickTowerBuffs && GT.tickTowerBuffs(this, dt);
    // 武器
    for (var i = 0; i < this.wlist.length; i++) this.wlist[i].update(dt);
    for (var d = 0; d < this.drones.length; d++) {
      var dw = this.drones[d];
      dw.drone.ang += dt * 0.8;
      dw.ox = Math.cos(dw.drone.ang) * dw.drone.rad; dw.oy = Math.sin(dw.drone.ang) * dw.drone.rad;
      dw.update(dt);
    }
    this.updateEnemies(dt);
    GT.updateShots(this, dt);
    GT.updateAreas(this, dt);
    GT.updateBeams(this, dt);
    this.updateEBullets(dt);
    // 视觉
    for (var f = this.fx.length - 1; f >= 0; f--) { var p = this.fx[f]; p.life -= dt; p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt; if (p.life <= 0) this.fx.splice(f, 1); }
    for (var tx = this.texts.length - 1; tx >= 0; tx--) { var q = this.texts[tx]; q.life -= dt; q.y += dt * 0.8; if (q.life <= 0) this.texts.splice(tx, 1); }
    if (this.fx.length > 500) this.fx.splice(0, this.fx.length - 500);
    if (this.texts.length > 80) this.texts.splice(0, this.texts.length - 80);
    // 结束判定
    if (this.evi >= this.events.length && this.t >= this.duration) {
      var alive = 0;
      for (var k = 0; k < this.enemies.length; k++) if (this.enemies[k].alive && !this.enemies[k].formation) alive++;
      if (alive === 0 || (this.finalBoss && !this.finalBoss.alive && alive < 3)) { this.finish(true); }
      if (this.t > this.duration + 240) this.finish(true);
    }
  };

  Run.prototype.finish = function (win) {
    if (this.over) return;
    this.over = true; this.win = win;
    // 星级和原版一样：通关 1 星，通关时血量 ≥50% 2 星，≥95% 3 星
    var hpFrac = this.tower.hp / this.tower.maxHp;
    this.stars = win ? (hpFrac >= 0.95 ? 3 : hpFrac >= 0.5 ? 2 : 1) : 0;
    this.progress = win ? 1 : Math.min(1, this.t / this.duration);
  };

  Run.prototype.updateEnemies = function (dt) {
    var tw = this.tower, es = this.enemies, rng = this.rng;
    var barriers = [];
    for (var b = 0; b < es.length; b++) if (es[b].alive && es[b].barrier) barriers.push(es[b]);
    for (var i = es.length - 1; i >= 0; i--) {
      var e = es[i];
      if (!e.alive) { es.splice(i, 1); continue; }
      e.t += dt;
      if (e.flash > 0) e.flash -= dt;
      var db = e.db;
      // 减益计时
      if (db.slow > 0) db.slow -= dt;
      if (db.stun > 0) db.stun -= dt;
      if (db.over > 0) db.over -= dt;
      if (db.vuln > 0) { db.vuln -= dt; if (db.vuln <= 0) db.vulnS = 0; }
      if (db.frag > 0) { db.frag -= dt; if (db.frag <= 0) db.fragS = 0; }
      if (e.palT > 0) e.palT -= dt;
      // 持续伤害
      if (db.burn.length) {
        for (var bi = db.burn.length - 1; bi >= 0; bi--) {
          var bb = db.burn[bi]; bb.t -= dt; bb.tk -= dt;
          if (bb.tk <= 0) { bb.tk += bb.itv; GT.hit(this, e, bb.dmg, { type: 'Energy', dot: true, w: bb.w, color: '#ff8a3d' }); }
          if (bb.t <= 0) db.burn.splice(bi, 1);
        }
        if (!e.alive) continue;
      }
      if (db.decay > 0) {
        db.decay -= dt; db.decayTk = (db.decayTk || 0) - dt;
        if (db.decayTk <= 0) { db.decayTk = 1; GT.hit(this, e, db.decayD * db.decayS, { type: 'Radiation', dot: true, w: db.decayW, color: '#9dff5c' }); }
        if (db.decay <= 0) db.decayS = 0;
        if (!e.alive) continue;
      }
      if (db.odraw > 0) {
        db.odraw -= dt; db.odrawTk = (db.odrawTk || 0) - dt;
        if (db.odrawTk <= 0) { db.odrawTk = 1; GT.hit(this, e, Math.max(db.odrawD, e.maxHp * 0.01), { type: 'Radiation', dot: true, w: db.odrawW, color: '#c86bff' }); }
        if (!e.alive) continue;
      }
      // 护盾回复
      if (e.shieldMax && e.shield < e.shieldMax && e.shieldRegen) { e.shieldT += dt; if (e.shieldT >= e.shieldRegen) { e.shieldT = 0; e.shield = e.shieldMax; } }
      // 隐身：每 2.5 秒切换
      if (e.phasing) { e.ph = (Math.floor(e.t / 2.5) % 2) === 1; } else e.ph = false;
      // 治疗怪
      if (e.healer && !e.healUsed && e.hp < e.maxHp * 0.3) { e.healUsed = true; e.healT = 5; }
      if (e.healT > 0) { e.healT -= dt; e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.1 * dt); }
      // 屏障保护
      e.prot = false;
      for (var bk = 0; bk < barriers.length; bk++) if (barriers[bk] !== e && dist2(barriers[bk].x, barriers[bk].y, e.x, e.y) < 6.25) { e.prot = true; break; }
      // 移动
      var dx = tw.x - e.x, dy = tw.y - e.y, d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      var ux = dx / d, uy = dy / d, sp = e.spd * e.speedMul();
      var mx = 0, my = 0;
      if (e.formation) {
        if (e.fdir) { mx = e.fdir * e.spd; my = 0; }
        else { mx = 0; my = -e.spd; }
        e.life -= dt; if (e.life <= 0 || e.x < C.XMIN - 9 || e.x > C.XMAX + 9) { e.alive = false; continue; }
      } else if (db.over > 0 && !e.immuneCC) {
        if (!e.wd || rng.chance(dt * 2)) { var a = rng.range(0, 6.28); e.wd = [Math.cos(a), Math.sin(a)]; }
        mx = e.wd[0] * sp * 0.8; my = e.wd[1] * sp * 0.8;
      } else {
        var stopAt = 0;
        if (e.caster || e.laserer) stopAt = 6.5 + (e.id % 3) * 0.5;
        if (e.boss && e.summon) stopAt = 7.5;
        if (e.mv === 'move_boss_caster') stopAt = 7;
        if (e.mv === 'move_boss_barrier') stopAt = 6;
        if (stopAt && (e.x < C.XMIN + 0.8 || e.x > C.XMAX - 0.8 || e.y < C.YMIN + 0.8 || e.y > C.YMAX - 0.8)) stopAt = 0;
        if (e.spinner || (e.spinLater && e.t > 6)) {
          var tx2 = -uy, ty2 = ux;
          mx = tx2 * sp * 1.2 + ux * sp * 0.25; my = ty2 * sp * 1.2 + uy * sp * 0.25;
        } else if (stopAt && d <= stopAt) { mx = 0; my = 0; }
        else {
          mx = ux * sp; my = uy * sp;
          if (e.mv === 'move_leap') {
            e.leapT -= dt;
            if (e.leapT <= 0 && e.leapT > -0.45) { mx *= 5; my *= 5; }
            else if (e.leapT <= -0.45) e.leapT = rng.range(2.5, 5);
          } else if (e.mv === 'move_drift') {
            var s = Math.sin(e.t * 1.6 + e.drift) * sp * 1.4;
            mx += -uy * s; my += ux * s;
          }
        }
      }
      if (e.kb > 0) { e.kb -= dt; mx += e.kbx; my += e.kby; }
      e.x += mx * dt; e.y += my * dt;
      if (!e.formation) { var far = e.x * e.x + e.y * e.y; if (far > 24 * 24) { far = 24 / Math.sqrt(far); e.x *= far; e.y *= far; } }
      // 远程攻击
      if ((e.caster || e.mv === 'move_boss_caster') && d < 7.6 && db.stun <= 0) {
        e.atkT -= dt;
        if (e.atkT <= 0) { e.atkT = e.boss ? 2.2 : 3.2; this.ebullets.push({ x: e.x, y: e.y, vx: ux * 4, vy: uy * 4, dmg: e.atk * (e.boss ? 0.8 : 0.5), r: 0.18, life: 5 }); }
      }
      if (e.laserer && d < 7.6 && db.stun <= 0) {
        e.atkT -= dt;
        if (e.atkT <= 0) { e.atkT = 4; e.charging = 1.0; }
        if (e.charging > 0) { e.charging -= dt; if (e.charging <= 0) { this.hurtTower(e.atk * 0.8); this.fx.push({ k: 'eline', x: e.x, y: e.y, x2: tw.x, y2: tw.y, life: 0.25, color: '#ff4d6d' }); } }
      }
      // 召唤
      if (e.summon && e.boss && db.stun <= 0) {
        e.sumT -= dt;
        if (e.sumT <= 0) { e.sumT = e.final ? 3 : 4; var nn = e.final ? 4 : 3; for (var si = 0; si < nn; si++) { var sa = rng.range(0, 6.28); this.spawn(e.summon, e.x + Math.cos(sa) * (e.r + 0.4), e.y + Math.sin(sa) * (e.r + 0.4)); } }
      }
      if (/Cthulhu/.test(e.key)) { e.sumT -= dt; if (e.sumT <= 0) { e.sumT = 2; this.spawn('Enemy_Circle_Slim', e.x + ux * 0.6 + rng.range(-1, 1), e.y + uy * 0.6 + rng.range(-1, 1)); } }
      // 撞塔
      if (!e.formation && d < tw.r + e.r) {
        this.hurtTower(e.atk * (e.exploder ? 2 : 1));
        if (e.boss) { e.kb = 0.4; e.kbx = -ux * 6; e.kby = -uy * 6; }
        else { e.alive = false; this.fx.push({ k: 'pop', x: e.x, y: e.y, life: 0.3, r: e.r, color: '#ff4d6d' }); }
      }
    }
  };

  Run.prototype.updateEBullets = function (dt) {
    var tw = this.tower;
    for (var i = this.ebullets.length - 1; i >= 0; i--) {
      var b = this.ebullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (dist2(b.x, b.y, tw.x, tw.y) < (tw.r + b.r) * (tw.r + b.r)) { this.hurtTower(b.dmg); this.ebullets.splice(i, 1); continue; }
      if (b.life <= 0) this.ebullets.splice(i, 1);
    }
  };

  Run.prototype.heal = function (v) {
    var tw = this.tower;
    if (v <= 0 || this.over) return;
    tw.hp = Math.min(tw.maxHp, tw.hp + v);
  };
  Run.prototype.hurtTower = function (v, force) {
    var tw = this.tower, g = this.g;
    if (this.over) return;
    if (!force) {
      if (tw.inv > 0) return;
      if (tw.immuneN > 0) { tw.immuneN--; this.texts.push({ x: 0, y: 1.2, s: '免疫', life: 0.6, color: '#7fe3ff' }); return; }
      if (g.dodge && this.rng.chance(g.dodge)) { this.texts.push({ x: 0, y: 1.2, s: '闪避', life: 0.6, color: '#7fe3ff' }); return; }
      if (g.deathRisk) { if (this.rng.chance(g.deathRisk)) { tw.hp = 0; this.die(); } return; }
      v *= tw.dmgTaken;
    }
    if (!(v > 0)) return;
    var before = tw.hp;
    tw.hp -= v; tw.flash = 0.15;
    if (tw.hp !== tw.hp) tw.hp = 0;
    var pct = v / tw.maxHp;
    GT.onTowerHurt && GT.onTowerHurt(this, pct, before);
    if (g.stunOnHurt) for (var i = 0; i < this.enemies.length; i++) { var e = this.enemies[i]; if (!e.antiStun) e.db.stun = Math.max(e.db.stun, g.stunOnHurt); }
    if (g.cdOnHurt) { g.cdBuffT = g.cdOnHurt.dur; g.cdBuffP = g.cdOnHurt.p; }
    if (tw.hp <= 0) {
      if (g.deathKill) {
        g.deathKill_used = true;
        var n = g.deathKill; g.deathKill = 0; tw.hp = 1; tw.inv = 1.5;
        var list = this.enemies.filter(function (e) { return e.alive && !e.boss; }).sort(function (a, b) { return dist2(a.x, a.y, 0, 0) - dist2(b.x, b.y, 0, 0); });
        for (var k = 0; k < Math.min(n, list.length); k++) this.kill(list[k], null);
        return;
      }
      this.die();
    }
  };
  Run.prototype.die = function () { this.tower.hp = 0; this.finish(false); };

  Run.prototype.pushAll = function (strength) {
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i]; if (e.immuneCC) continue;
      var d = Math.sqrt(e.x * e.x + e.y * e.y) || 1;
      e.kb = 0.3; e.kbx = e.x / d * strength * 3; e.kby = e.y / d * strength * 3;
    }
  };

  Run.prototype.kill = function (e, w) {
    if (!e.alive) return;
    e.alive = false; e.hp = 0;
    this.kills++;
    if (!e.summonee || e.bonus) this.gainExp(e.exp * (e.bonus ? 2 : 1));
    else this.gainExp(e.exp * 0.5);
    if (e.coin) this.coinBonus += 1;
    this.fx.push({ k: 'pop', x: e.x, y: e.y, life: 0.35, r: e.r * 1.6, color: e.boss ? '#ffd23f' : '#ffffff' });
    for (var p = 0; p < (e.boss ? 18 : 5); p++) { var a = this.rng.range(0, 6.28), s = this.rng.range(1, 4); this.fx.push({ k: 'spark', x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: this.rng.range(0.2, 0.5), color: GT.enemyColor ? GT.enemyColor(e) : '#fff' }); }
    if (e.splitter) { for (var i = 0; i < 2; i++) { var c = this.spawn(e.splitter, e.x + (i ? 0.3 : -0.3), e.y); c.summonee = true; } }
    if (e.exploder) {
      this.fx.push({ k: 'ring', x: e.x, y: e.y, life: 0.35, r: 1.6, color: '#ff8a3d' });
      if (dist2(e.x, e.y, 0, 0) < Math.pow(1.6 + C.TOWER_R, 2)) this.hurtTower(e.atk);
    }
    if (w) {
      w.kills = (w.kills || 0) + 1;
      GT.onKill && GT.onKill(this, e, w);
    }
    GT.onAnyKill && GT.onAnyKill(this, e, w);
  };

  // 找目标
  Run.prototype.nearest = function (x, y, maxD, exclude) {
    var best = null, bd = maxD ? maxD * maxD : 1e9, es = this.enemies, vz = this.viewZoom();
    for (var i = 0; i < es.length; i++) {
      var e = es[i];
      if (!e.alive || e.ph || (exclude && exclude[e.id])) continue;
      if (e.y > C.YMAX * vz + 0.5 || e.y < C.YMIN * vz - 0.5 || e.x < C.XMIN * vz - 1 || e.x > C.XMAX * vz + 1) continue;
      var d = dist2(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };
  Run.prototype.viewZoom = function () { return Math.max(0.6, Math.min(1.5, 1 + (this.g.vision || 0))); };
  // 炮塔看得到的半径（原版画面上最外面那圈虚线）
  Run.prototype.visR = function () { return 40 * C.RANGE_K * this.viewZoom(); };
  Run.prototype.randomEnemy = function (onScreen) {
    var list = [], vz = this.viewZoom();
    for (var i = 0; i < this.enemies.length; i++) { var e = this.enemies[i]; if (e.alive && !e.ph && (!onScreen || (e.y < C.YMAX * vz && e.y > C.YMIN * vz && e.x > C.XMIN * vz && e.x < C.XMAX * vz))) list.push(e); }
    return list.length ? this.rng.pick(list) : null;
  };
  Run.prototype.densest = function () {
    var best = null, bc = -1, es = this.enemies;
    for (var i = 0; i < es.length; i += Math.max(1, Math.floor(es.length / 40))) {
      var e = es[i]; if (!e.alive || e.y > C.YMAX * this.viewZoom() || e.y < C.YMIN * this.viewZoom() || Math.abs(e.x) > C.XMAX * this.viewZoom()) continue;
      var c = 0;
      for (var j = 0; j < es.length; j++) if (es[j].alive && dist2(e.x, e.y, es[j].x, es[j].y) < 4) c++;
      if (c > bc) { bc = c; best = e; }
    }
    return best;
  };

  // 结算
  Run.prototype.result = function () {
    var L = this.lvl, fr = this.progress || 0;
    var rw = {};
    for (var k in L.run) {
      if (k === 'level_chip_1_5_all') continue;
      rw[k] = Math.round(L.run[k] * fr);
    }
    rw.coin = (rw.coin || 0) + this.coinBonus * 5;
    var chips = fr >= 1 / 3 ? 1 + Math.floor(this.rng.next() * 5 * fr) : 0;
    return { win: this.win, stars: this.stars, progress: fr, rewards: rw, chips: chips, kills: this.kills, time: this.t, level: this.level, hpFrac: Math.max(0, this.tower.hp / this.tower.maxHp) };
  };

})(GT);
if (typeof module !== 'undefined') module.exports = GT;
