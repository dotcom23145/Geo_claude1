/* 局外成长：存档、资源、研究、装备格子、芯片、无人机 */
(function (GT) {
  'use strict';
  var M = GT.Meta = {};
  var SLOTS = M.SLOTS = ['weapon', 'ammunition', 'aimscope', 'radar', 'shield', 'powerplant'];
  M.SLOT_ZH = { weapon: '武器', ammunition: '弹药', aimscope: '瞄准镜', radar: '雷达', shield: '护盾', powerplant: '能量源' };
  M.ATK_SLOTS = { weapon: 1, ammunition: 1, aimscope: 1, radar: 1 };
  var Q = M.Q = ['normal', 'good', 'better', 'epic', 'legendary', 'peerless', 'myth'];
  M.Q_ZH = ['普通', '优秀', '精良', '史诗', '传说', '无双', '神话'];
  M.Q_COLOR = ['#c9d1d9', '#5fe07a', '#4aa8ff', '#b27cff', '#ffb02e', '#ff5470', '#ff3df2'];
  M.AFFIX_N = [1, 1, 2, 2, 3, 3, 4];
  M.RES_ZH = { coin: '金币', diamond: '钻石', techPoint: '科技点', tiOre: '无人机矿', design: '图纸', exp: '冒险经验' };

  // ===== 可调的“我自己设计的”公式（原版写在加密代码里）=====
  M.K = {
    chipAtk: 4,        // 攻击类芯片主属性 = (基础 + 成长×(等级-1)) × 章节强度 × 这个数
    chipHp: 20,        // 血量类芯片同理
    tierPow: 1.0,      // 章节强度 = 敌人强度倍率 ^ tierPow
    latticeHp: 5
  };
  M.tierMul = function (tier) {
    var L = GT.D.levels[Math.max(1, Math.min(300, tier)) - 1];
    return Math.pow(L.hp, M.K.tierPow);
  };

  // 武器解锁条件（研究表里的说明）
  M.weaponUnlock = function (sid) {
    var T = GT.D.tech[String(sid)];
    if (!T) return { grade: 0 };
    var m = /grade",\s*(\d+)/.exec(T.cond);
    if (m) return { grade: +m[1] };
    if (/Chapter 10/.test(T.u || '')) return { chapter: 10 };
    return { grade: 0 };
  };

  M.newProfile = function () {
    var p = {
      v: 1, t: Date.now(), seed: (Math.random() * 1e9) | 0,
      coin: 0, diamond: 0, techPoint: 0, tiOre: 0,
      design: { weapon: 0, ammunition: 0, aimscope: 0, radar: 0, shield: 0, powerplant: 0 },
      gexp: 0, grade: 1,
      chapter: 1, stars: {}, best: {}, clears: {},
      research: {}, lattice: { weapon: 0, ammunition: 0, aimscope: 0, radar: 0, shield: 0, powerplant: 0 },
      chips: [], equipped: {}, nextUid: 1,
      drones: {}, droneSlots: [],
      patrolT: Date.now(),
      runs: 0, stats: { kills: 0, time: 0 },
      cheat: { atkMul: 1, hpMul: 1, god: false, used: false },
      settings: { speed: 1, dmgText: true }
    };
    return p;
  };
  M.fix = function (p) {
    var d = M.newProfile();
    for (var k in d) if (p[k] === undefined) p[k] = d[k];
    for (var s in d.design) if (p.design[s] === undefined) p.design[s] = 0;
    for (var l in d.lattice) if (p.lattice[l] === undefined) p.lattice[l] = 0;
    for (var c in d.cheat) if (p.cheat[c] === undefined) p.cheat[c] = d.cheat[c];
    return p;
  };

  // ===== 冒险等级 =====
  M.gradeNeed = function (g) { var G = GT.D.grade; return (G[Math.min(g, G.length) - 1] || G[G.length - 1])[1]; };
  M.addGradeExp = function (p, v) {
    var ups = [];
    p.gexp += v;
    while (p.grade < GT.D.grade.length && p.gexp >= M.gradeNeed(p.grade)) {
      p.gexp -= M.gradeNeed(p.grade); p.grade++;
      var rw = GT.D.grade[p.grade - 1][2] || {};
      if (rw.coin) p.coin += rw.coin; if (rw.diamond) p.diamond += rw.diamond;
      ups.push(p.grade);
    }
    return ups;
  };
  M.weaponUnlocked = function (p, sid) {
    var u = M.weaponUnlock(sid);
    if (u.grade && p.grade < u.grade) return false;
    if (u.chapter && (p.chapter - 1) < u.chapter) return false;
    return true;
  };
  M.unlockedWeapons = function (p) { return GT.MAIN.filter(function (s) { return M.weaponUnlocked(p, s); }); };

  // ===== 研究 =====
  M.researchMax = function (sid) { var T = GT.D.tech[String(sid)]; return T ? T.lv.length : 0; };
  M.researchCost = function (sid, lv) { // 升到 lv+1 的花费
    var T = GT.D.tech[String(sid)]; if (!T || lv >= T.lv.length) return null;
    var row = T.lv[lv]; return { coin: row[2] || 0, techPoint: row[3] || 0 };
  };
  M.researchUp = function (p, sid, free) {
    var lv = p.research[sid] || 0, c = M.researchCost(sid, lv);
    if (!c) return false;
    if (!free) { if (p.coin < c.coin || p.techPoint < c.techPoint) return false; p.coin -= c.coin; p.techPoint -= c.techPoint; }
    p.research[sid] = lv + 1; return true;
  };
  M.researchUnlockAt = function (sid) {
    var T = GT.D.tech[String(sid)], out = [];
    if (!T) return out;
    for (var i = 0; i < T.lv.length; i++) for (var j = 0; j < T.lv[i][4].length; j++) out.push({ lv: T.lv[i][0], fx: GT.D.techfx[String(T.lv[i][4][j])] });
    return out;
  };

  // ===== 装备格子 =====
  M.latticeVal = function (slot, lv) { if (lv <= 0) return 0; var a = GT.D.lattice[slot]; return a[Math.min(lv, a.length) - 1]; };
  M.latticeCost = function (slot, lv) { if (lv >= GT.D.lattice[slot].length) return null; return { coin: 100 * (lv + 1), design: 10 * (lv + 1) }; };
  M.latticeUp = function (p, slot, free) {
    var lv = p.lattice[slot] || 0, c = M.latticeCost(slot, lv);
    if (!c) return false;
    if (!free) { if (p.coin < c.coin || p.design[slot] < c.design) return false; p.coin -= c.coin; p.design[slot] -= c.design; }
    p.lattice[slot] = lv + 1; return true;
  };

  // ===== 芯片 =====
  M.chipPool = function (slot, qi, sGrade) {
    var D = GT.D, q = Q[qi];
    D._pool = D._pool || {};
    var key = slot + qi + (sGrade ? 'S' : '');
    if (D._pool[key]) return D._pool[key];
    var out = [];
    for (var i = 0; i < D.chips.length; i++) {
      var c = D.chips[i];
      if (c.q !== q || !c.e) continue;
      if (sGrade) { if (c.k === slot && c.gr === 'S') out.push(i); continue; }
      if (c.gr === 'S') continue;
      if (c.k === slot || c.k === 'common' || (c.k === 'left' && M.ATK_SLOTS[slot]) || (c.k === 'right' && !M.ATK_SLOTS[slot])) out.push(i);
    }
    D._pool[key] = out;
    return out;
  };
  M.makeChip = function (p, opts, rng) {
    rng = rng || Math;
    var r = function () { return rng.next ? rng.next() : Math.random(); };
    var slot = opts.slot || SLOTS[Math.floor(r() * 6)];
    var qi = opts.q === undefined ? 0 : opts.q;
    var sG = !!opts.s;
    var aff = [], pool = M.chipPool(slot, qi, false).slice();
    var n = M.AFFIX_N[qi];
    if (sG) { var sp = M.chipPool(slot, qi, true); if (sp.length) { aff.push(sp[Math.floor(r() * sp.length)]); n--; } else sG = false; }
    var usedG = {};
    for (var i = 0; i < n && pool.length; i++) {
      var k = Math.floor(r() * pool.length), idx = pool[k];
      pool.splice(k, 1);
      var g = GT.D.chips[idx].g; if (usedG[g]) { i--; continue; } usedG[g] = 1;
      aff.push(idx);
    }
    var c = { uid: p.nextUid++, slot: slot, q: qi, lv: opts.lv || 1, tier: opts.tier || 1, aff: aff, s: sG, isNew: true };
    p.chips.push(c);
    return c;
  };
  M.rollQuality = function (weights, rng) {
    var order = ['chip_normal', 'chip_good', 'chip_better', 'chip_epic', 'chip_legendary', 'chip_peerless', 'chip_myth'];
    var tot = 0; for (var i = 0; i < order.length; i++) tot += weights[order[i]] || 0;
    var x = (rng ? rng.next() : Math.random()) * tot, acc = 0;
    for (var j = 0; j < order.length; j++) { acc += weights[order[j]] || 0; if (x < acc) return j; }
    return 0;
  };
  M.chipMain = function (c) { // 主属性数值
    var rec = { v1: [10, 20, 30, 40, 50, 60, 70][c.q], v2: [1, 1.5, 2, 2.5, 3, 3.5, 4][c.q] };
    var base = rec.v1 + rec.v2 * (c.lv - 1);
    var t = M.tierMul(c.tier);
    return M.ATK_SLOTS[c.slot] ? base * t * M.K.chipAtk : base * t * M.K.chipHp;
  };
  M.chipMaxLv = 15;
  M.chipUpCost = function (c) { if (c.lv >= M.chipMaxLv) return null; return { coin: Math.round(60 * c.lv * c.lv * (1 + c.q * 0.5) * Math.pow(M.tierMul(c.tier), 0.08)) }; };
  M.chipUp = function (p, c, free) {
    var cost = M.chipUpCost(c); if (!cost) return false;
    if (!free) { if (p.coin < cost.coin) return false; p.coin -= cost.coin; }
    c.lv++; return true;
  };
  // 合成：3 个同槽位同品质 -> 高一品质，强度等级取最高
  M.mergeCandidates = function (p, c) {
    return p.chips.filter(function (x) { return x !== c && x.slot === c.slot && x.q === c.q && !M.isEquipped(p, x); });
  };
  M.merge = function (p, c, rng) {
    if (c.q >= 6) return null;
    var cand = M.mergeCandidates(p, c).sort(function (a, b) { return a.tier - b.tier || a.lv - b.lv; });
    if (cand.length < 2) return null;
    var use = [c, cand[0], cand[1]];
    var tier = Math.max(use[0].tier, use[1].tier, use[2].tier), lv = Math.max(use[0].lv, use[1].lv, use[2].lv);
    var wasEq = M.isEquipped(p, c);
    use.forEach(function (x) { M.removeChip(p, x); });
    var n = M.makeChip(p, { slot: c.slot, q: c.q + 1, tier: tier, lv: lv, s: c.s || (c.q + 1 >= 3 && (rng ? rng.next() : Math.random()) < 0.1) }, rng);
    if (wasEq) p.equipped[c.slot] = n.uid;
    return n;
  };
  M.removeChip = function (p, c) {
    var i = p.chips.indexOf(c); if (i >= 0) p.chips.splice(i, 1);
    for (var s in p.equipped) if (p.equipped[s] === c.uid) delete p.equipped[s];
  };
  M.isEquipped = function (p, c) { return p.equipped[c.slot] === c.uid; };
  M.chipByUid = function (p, uid) { for (var i = 0; i < p.chips.length; i++) if (p.chips[i].uid === uid) return p.chips[i]; return null; };
  M.dismantle = function (p, c) { M.removeChip(p, c); var coin = Math.round(20 * (c.q + 1) * c.lv * Math.pow(M.tierMul(c.tier), 0.05)); p.coin += coin; p.design[c.slot] += 2 * (c.q + 1); return coin; };
  M.chipScore = function (c) { return M.chipMain(c) * (1 + c.q * 0.15 + (c.s ? 0.3 : 0)); };
  M.autoEquip = function (p) {
    SLOTS.forEach(function (s) {
      var best = null;
      p.chips.forEach(function (c) { if (c.slot === s && (!best || M.chipScore(c) > M.chipScore(best))) best = c; });
      if (best) p.equipped[s] = best.uid;
    });
  };

  // ===== 无人机 =====
  M.DRONES = [
    { sid: 10050, q: 10000001 }, { sid: 10051, q: 10000006 }, { sid: 10053, q: 10000008 }, { sid: 10052, q: 10000007 }, { sid: 10054, q: 10000004 },
    { sid: 10060, q: 0 }, { sid: 10059, q: 10000011 }, { sid: 10056, q: 10000002 }, { sid: 10055, q: 10000003 }, { sid: 10057, q: 10000010 }, { sid: 10058, q: 10000009 }
  ];
  M.droneUnlockCost = function (i) { return { tiOre: 300 + i * 300 }; };
  M.droneUpCost = function (lv) { var U = GT.D.droneup; if (lv >= U.length - 1) return null; return { tiOre: U[lv + 1][1], coin: U[lv + 1][2] }; };
  M.droneBonus = function (lv) { var U = GT.D.droneup; return (U[Math.min(lv, U.length - 1)][3] || 0) / 100; };
  M.droneQCost = function (q) { if (q >= 6) return null; return { tiOre: 1000 * Math.pow(2, q), diamond: 100 * (q + 1) }; };
  M.droneQInfo = function (qid) { var L = GT.D.droneq; for (var i = 0; i < L.length; i++) if (L[i].id === qid) return L[i]; return null; };

  // ===== 汇总成局内属性 =====
  M.computeStats = function (p) {
    var atk = GT.C.BASE_ATK, hp = GT.C.BASE_HP, crit = GT.C.BASE_CRIT, critDmg = GT.C.BASE_CRITDMG;
    var atkPct = 0, hpPct = 0, dmgTaken = 1, regen = 0, weaponDmg = {}, typeBonus = {}, allSkill = 0, debuffDur = 0;
    var buffs = [], startSkills = [], initialSelect = 0, healOnUp = 0, unlockCards = [], replace = {};
    var D = GT.D;
    SLOTS.forEach(function (s) {
      var c = p.equipped[s] ? M.chipByUid(p, p.equipped[s]) : null;
      var lat = M.latticeVal(s, p.lattice[s] || 0);
      if (c) {
        var main = M.chipMain(c) * (1 + lat / 100);
        if (M.ATK_SLOTS[s]) atk += main; else hp += main;
        c.aff.forEach(function (ai) {
          var r = D.chips[ai]; if (!r) return;
          var e = r.e;
          var calls = GT.parseCalls(e);
          calls.forEach(function (cl) {
            var a = GT.parseArgs(cl.raw);
            switch (cl.fn) {
              case 'ChgSkillDmg': weaponDmg[a[0]] = (weaponDmg[a[0]] || 0) + a[1]; break;
              case 'ChgDmgTypeBonus': typeBonus[a[0]] = (typeBonus[a[0]] || 0) + a[1] / 100; break;
              case 'AddAttribute': case 'AddAttributeValue':
                var m = /\{(.*)\}/.exec(cl.raw); if (!m) break;
                m[1].split(',').forEach(function (kv) {
                  var pr = kv.split('='); if (pr.length < 2) return;
                  var k = pr[0].trim(), v = parseFloat(pr[1]);
                  if (k === 'attackBonus') atkPct += v; else if (k === 'critRate') crit += v; else if (k === 'allSkillDmgBonus') allSkill += v / 100;
                  else if (k === 'critBonus') critDmg += v; else if (k === 'debuffDurBonusToEnm') debuffDur += v; else if (k === 'hpBonus') hpPct += v;
                  else if (k === 'damageTakenMultiplier') dmgTaken *= (1 + v / 100); else if (k === 'hpRegenrate') regen += v;
                });
                break;
              case 'AddBuff': buffs.push({ n: a[0], a: a.slice(3) }); break;
              case 'PreAddSkill': startSkills.push({ sid: a[0], cd: a[1], dmg: a[2] }); break;
              case 'InitialSelect': initialSelect = Math.max(initialSelect, a[0]); break;
              case 'HealHpWhenUpgrade': healOnUp += a[0]; break;
              case 'ApplySkillEffect': buffs.push({ apply: a[0], raw: cl.raw }); break;
            }
          });
        });
      }
    });
    atk *= (1 + atkPct / 100); hp *= (1 + hpPct / 100);
    // 无人机
    var drones = [];
    (p.droneSlots || []).forEach(function (sid) {
      var d = p.drones[sid]; if (!d) return;
      drones.push({ sid: sid, bonus: M.droneBonus(d.lv), q: d.q });
      var info = null; M.DRONES.forEach(function (x) { if (x.sid === sid) info = M.droneQInfo(x.q); });
      if (info) for (var qi = 0; qi <= d.q && qi < info.q.length; qi++) {
        var e = info.q[qi].e, mm = /ReplaceOption\(tower,(\d+),(\d+)\)/.exec(e);
        if (mm) { unlockCards.push(+mm[2]); replace[+mm[1]] = +mm[2]; }
      }
    });
    if (p.cheat) { atk *= p.cheat.atkMul || 1; hp *= p.cheat.hpMul || 1; }
    return {
      atk: atk, hp: hp, crit: crit, critDmg: critDmg, dmgTaken: dmgTaken, regen: regen,
      research: p.research, weaponDmg: weaponDmg, typeBonus: typeBonus, allSkillDmg: allSkill, debuffDur: debuffDur,
      chipBuffs: buffs.filter(function (b) { return b.n; }), chipApply: buffs.filter(function (b) { return b.apply; }),
      startSkills: startSkills.filter(function (s) { return M.weaponUnlocked(p, s.sid); }), initialSelect: initialSelect, healOnUp: healOnUp,
      unlockedWeapons: M.unlockedWeapons(p), unlockCards: unlockCards, replace: replace, drones: drones
    };
  };
  M.power = function (st) { return st.atk * 10 + st.hp; };

  // 芯片里给武器的特殊效果：开局后套到武器上
  GT.applyChipWeaponFx = function (run) {
    var list = run.meta.chipApply || [];
    list.forEach(function (b) {
      var w = run.weapons[b.apply];
      var m = /"(.*)"/.exec(b.raw);
      if (m) {
        if (w) GT.applyTechFx(run, w, m[1]);
        else (run.pendingChipFx = run.pendingChipFx || []).push({ sid: b.apply, e: m[1] });
      }
    });
  };
  var _addW = GT.Run.prototype.addWeapon;
  GT.Run.prototype.addWeapon = function (sid, initial, pre) {
    var had = !!this.weapons[sid];
    var w = _addW.call(this, sid, initial, pre);
    if (!had && this.pendingChipFx) {
      var self = this;
      this.pendingChipFx = this.pendingChipFx.filter(function (x) { if (x.sid === sid) { GT.applyTechFx(self, w, x.e); return false; } return true; });
    }
    return w;
  };

  // ===== 开一局 =====
  M.startRun = function (p, ch, opts) {
    opts = opts || {};
    var st = M.computeStats(p);
    var run = new GT.Run({ chapter: ch, meta: st, seed: opts.seed || ((p.seed + p.runs * 7919 + Date.now()) >>> 0), auto: opts.auto });
    GT.applyChipWeaponFx(run);
    if (p.cheat && p.cheat.god) run.god = true;
    return run;
  };

  // ===== 结算 =====
  M.settle = function (p, run, rng) {
    rng = rng || run.rng;
    var res = run.result(), L = GT.D.levels[run.ch - 1];
    var got = { coin: 0, techPoint: 0, tiOre: 0, diamond: 0, design: 0, exp: 0, chips: [] };
    var rw = res.rewards;
    got.coin += rw.coin || 0; got.techPoint += rw.techPoint || 0; got.tiOre += rw.tiOre || 0; got.exp += rw.exp || 0;
    var designs = rw.design5 || 0;
    // 首次星级奖励
    var prevStars = p.stars[run.ch] || 0;
    for (var s = prevStars; s < res.stars; s++) {
      var t = L.tiers[s] || {};
      got.coin += t.coin || 0; got.techPoint += t.techPoint || 0; got.diamond += t.diamond || 0; designs += t.design || 0;
    }
    if (res.stars > prevStars) p.stars[run.ch] = res.stars;
    p.best[run.ch] = Math.max(p.best[run.ch] || 0, res.progress);
    // 图纸：随机分到 6 个槽位
    var ds = {}; for (var i = 0; i < designs; i++) { var sl = SLOTS[Math.floor(rng.next() * 6)]; ds[sl] = (ds[sl] || 0) + 1; p.design[sl] += 1; }
    got.design = designs; got.designBySlot = ds;
    // 芯片
    for (var c = 0; c < res.chips; c++) {
      var qi = M.rollQuality(L.chip, rng);
      var chip = M.makeChip(p, { q: qi, tier: run.ch, s: qi >= 3 && rng.next() < 0.05 }, rng);
      got.chips.push(chip);
    }
    p.coin += got.coin; p.techPoint += got.techPoint; p.tiOre += got.tiOre; p.diamond += got.diamond;
    got.gradeUps = M.addGradeExp(p, got.exp);
    if (res.win) { p.clears[run.ch] = (p.clears[run.ch] || 0) + 1; if (run.ch >= p.chapter && p.chapter < 300) p.chapter = run.ch + 1; }
    p.runs++; p.stats.kills += res.kills; p.stats.time += res.time;
    p.t = Date.now();
    res.got = got;
    return res;
  };

  // ===== 巡逻（离线收益）=====
  M.patrolRate = function (p) { // 每小时
    var ch = Math.max(1, p.chapter - 1), L = GT.D.levels[ch - 1], f = (L.run.coin || 150) / 150;
    var r = {};
    for (var k in L.idle) r[k] = L.idle[k] * f;
    return r;
  };
  M.patrolPending = function (p, now) {
    var hrs = Math.min(12, Math.max(0, ((now || Date.now()) - p.patrolT) / 3600000));
    var r = M.patrolRate(p), out = { hours: hrs };
    for (var k in r) out[k] = Math.floor(r[k] * hrs);
    return out;
  };
  M.claimPatrol = function (p, now) {
    var g = M.patrolPending(p, now);
    p.coin += g.coin || 0; p.techPoint += g.techPoint || 0; p.tiOre += g.tiOre || 0;
    var ds = (g.design || 0) + (g.design5 || 0) + (g.design10 || 0);
    for (var i = 0; i < ds; i++) p.design[SLOTS[i % 6]]++;
    p.patrolT = now || Date.now();
    return g;
  };

  // ===== 商店（钻石开箱）=====
  M.BOXES = [
    { id: 'box1', zh: '普通芯片箱', cost: 150, w: { chip_normal: 0, chip_good: 7000, chip_better: 2500, chip_epic: 450, chip_legendary: 50 } },
    { id: 'box2', zh: '高级芯片箱', cost: 450, w: { chip_better: 6000, chip_epic: 3300, chip_legendary: 600, chip_peerless: 100 } },
    { id: 'box3', zh: 'S 级芯片箱', cost: 1500, w: { chip_epic: 7000, chip_legendary: 2600, chip_peerless: 350, chip_myth: 50 }, s: true }
  ];
  M.openBox = function (p, box, free) {
    if (!free) { if (p.diamond < box.cost) return null; p.diamond -= box.cost; }
    var qi = M.rollQuality(box.w);
    return M.makeChip(p, { q: qi, tier: Math.max(1, p.chapter - 1), s: box.s && qi >= 3 });
  };

  // ===== 外挂 =====
  M.cheat = {
    add: function (p, res, n) { p.cheat.used = true; if (res === 'design') M.SLOTS.forEach(function (s) { p.design[s] += n; }); else p[res] = (p[res] || 0) + n; },
    maxResearch: function (p, sid) { p.cheat.used = true; p.research[sid] = M.researchMax(sid); },
    setLattice: function (p, slot, lv) { p.cheat.used = true; p.lattice[slot] = Math.max(0, Math.min(300, lv)); },
    unlockChapter: function (p, ch) { p.cheat.used = true; p.chapter = Math.max(1, Math.min(300, ch)); },
    setGrade: function (p, g) { p.cheat.used = true; p.grade = Math.max(1, Math.min(600, g)); },
    chip: function (p, slot, q, tier, lv, s) { p.cheat.used = true; return M.makeChip(p, { slot: slot, q: q, tier: tier, lv: lv, s: s }); }
  };
})(GT);
