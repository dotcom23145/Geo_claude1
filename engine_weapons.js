/* 武器、伤害、升级效果 */
(function (GT) {
  'use strict';
  var C = GT.C, dist2 = GT.dist2;
  var DT = GT.DT;

  // ================= 武器 =================
  function Weapon(run, sid, isDrone, baseSid) {
    var D = GT.D;
    this.run = run; this.sid = sid; this.base = baseSid || sid; this.isDrone = !!isDrone;
    this.def = D.weapons[sid] || D.weapons[this.base];
    this.type = DT[this.def.dt] || 'Gunfire';
    this.lv = 0; this.kills = 0;
    this.m = { dmg: 0, crit: 0, atkspd: 0, size: 0, dur: 0, durPct: 0, count: 0, pen: 0, kbF: 0, kbT: 0, slow: 0, dbDur: 0, range: 0, speed: 0 };
    this.cdMul = 1;
    this.params = {};
    var p = this.def.p || {}; for (var k in p) this.params[k] = p[k];
    this.f = {};   // 特殊效果开关与参数
    this.buffKey = this.def.buff || '';
    this.coef = this.def.f[0];
    this.cd = 1; this.ox = 0; this.oy = 0.3;
    this.st = {};
    this.ammo = this.params.bulletCount || 0; this.reload = 0; this.charge = 0; this.charged = 0; this.shotN = 0;
    this.ang = Math.PI / 2;
    this.recalc();
  }
  GT.Weapon = Weapon;
  var FMAP = { '0': 'dmg', '1': 'dmg', '2': 'crit', '4': 'atkspd', '5': 'size', '6': 'dur', '7': 'count', '8': 'range', '9': 'pen', '10': 'kbF', '11': 'kbT', '12': 'slow', '13': 'dbDur' };
  Weapon.prototype.applyFloats = function (fl) {
    if (!fl) return;
    for (var k in fl) { var key = FMAP[k]; if (key) this.m[key] += fl[k]; }
  };
  Weapon.prototype.applyParams = function (p) {
    if (!p) return;
    for (var k in p) {
      if (k === 'decayDuration' && p[k] > 1000) { this.params[k] = p[k]; continue; }
      if (k === 'slowDuration' && p[k] > 1000) { this.params[k] = p[k]; continue; }
      if (this.params[k] !== undefined && typeof this.params[k] === 'number') this.params[k] += p[k];
      else this.params[k] = p[k];
    }
  };
  Weapon.prototype.recalc = function () {
    var f = this.def.f, m = this.m, st = this.st, g = this.run.g;
    st.freq = f[3] || 0.2;
    st.cdBase = 1 / st.freq + (this.cdAdd || 0);
    st.count = Math.max(1, Math.round((f[8] || 1) + m.count)) * (this.f.doubleCount ? 2 : 1);
    st.pen = (f[10] === null || f[10] === undefined ? 1 : f[10]) + m.pen;
    st.scale = (f[5] || 1) * Math.max(0.2, 1 + m.size);
    st.area = (f[6] || 1) * Math.max(0.2, 1 + m.size + (g.explode || 0));
    st.dur = ((f[7] || 1) + m.dur) * (1 + m.durPct);
    st.range = (f[9] || 10) * (1 + m.range);
    st.kbF = (f[11] || 0) + m.kbF; st.kbT = (f[12] || 0) + m.kbT;
    st.slow = (f[13] || 0) + m.slow; st.dbDur = (f[14] || 0) + m.dbDur;
    st.crit = m.crit;
  };
  Weapon.prototype.cooldown = function () {
    var g = this.run.g, st = this.st;
    var cd = st.cdBase / (1 + this.m.atkspd) * this.cdMul * (1 - Math.min(0.8, g.cdr));
    if (g.cdBuffT > 0) cd *= (1 - g.cdBuffP);
    if (this.run.tbCd > 0) cd *= (1 - this.run.tbCdP);
    if (g.deathCdT > 0) cd *= 0.5;
    return Math.max(0.03, cd);
  };
  // 单次命中基础伤害
  Weapon.prototype.baseDmg = function () {
    var run = this.run, g = run.g;
    var mul = (1 + this.m.dmg + (this.kb_boost || 0)) * (1 + g.allDmg + (g.type[this.type] || 0) + ((run.meta.weaponDmg || {})[this.base] || 0) / 100);
    if (this.type === 'Gunfire' || this.type === 'Blast') mul *= 1 + (g.type.Physical || 0);
    if (run.tbAtkBonus) mul *= 1 + run.tbAtkBonus;
    return run.tower.atk * this.coef * mul;
  };
  Weapon.prototype.origin = function () {
    if (this.isDrone) return { x: this.ox, y: this.oy };
    return { x: 0, y: 0 };
  };
  Weapon.prototype.update = function (dt) {
    var B = BEH[this.base];
    if (!B) return;
    if (B.tick) B.tick(this, dt);
    this.cd -= dt;
    if (this.cd <= 0) {
      var fired = B.fire(this);
      this.cd = fired === false ? 0.15 : (B.cdOverride ? B.cdOverride(this) : this.cooldown());
    }
  };

  // ================= 伤害结算 =================
  /* o: {type, w, dot, crit(force), noCrit, mul, kb:[f,t,dx,dy], color} */
  GT.hit = function (run, e, amount, o) {
    if (!e.alive || run.over) return 0;
    o = o || {};
    if (e.ph && !o.dot) return 0;
    var g = run.g, tw = run.tower;
    if (e.shield > 0 && !o.dot) {
      e.shield--; e.shieldT = 0;
      run.fx.push({ k: 'ring', x: e.x, y: e.y, life: 0.2, r: e.r + 0.15, color: '#7fe3ff' });
      return 0;
    }
    var type = o.type || 'Gunfire';
    var bit = { Energy: 2, Radiation: 4, Gunfire: 8, Blast: 16, Electric: 32 }[type];
    var v = amount * (o.mul || 1);
    var res = e.mods[bit];
    if (res !== undefined) {
      if (res > 0 && run.tbResistIgnore && run.rng.chance(run.tbResistIgnore)) { } else v *= (1 - res);
    }
    if (e.db.vuln > 0) v *= 1 + (e.db.vulnP + (run.tbVulnBonus || 0)) * Math.max(1, e.db.vulnS);
    if (e.db.fragS > 0 && type === 'Gunfire') v *= 1 + 0.3 * e.db.fragS * (1 + (run.tbFragBonus || 0));
    if (e.prot) v *= 0.5;
    if (e.paladin && e.palT > 0) v *= 0.4;
    if (e.paladin) e.palT = 3;
    if (o.w && o.w.f.energyBoost) { var nd = (e.db.slow > 0) + (e.db.stun > 0) + (e.db.over > 0) + (e.db.vuln > 0) + (e.db.burn.length > 0) + (e.db.decay > 0) + (e.db.frag > 0) + (e.db.odraw > 0); v *= 1 + Math.min(o.w.f.energyBoost[1], nd * o.w.f.energyBoost[0]); }
    if (run.tbHighHp && e.hp > e.maxHp * 0.7) v *= 1 + run.tbHighHp;
    if (run.tbFar && dist2(e.x, e.y, 0, 0) > 169) v *= 1 + run.tbFar;
    if (run.tbLowHp && tw.hp < tw.maxHp * 0.3) v *= 1 + run.tbLowHp;
    if (run.tbVaries) v *= run.rng.range(0.8, 1 + run.tbVaries);
    if (g.nextDmg) { v *= 1 + g.nextDmg; g.nextDmg = 0; }
    var crit = false;
    if (!o.dot && !o.noCrit) {
      var cr = tw.crit + g.critRate + (o.w ? o.w.st.crit : 0);
      if (o.w && o.w.f.doubleCrit) cr = Math.max(cr * o.w.f.doubleCrit[0], cr + o.w.f.doubleCrit[1]);
      if (run.tbCritHigh && e.hp >= e.maxHp) cr += run.tbCritHigh;
      if (run.tbCritDebuff && (e.db.slow > 0 || e.db.stun > 0 || e.db.vuln > 0 || e.db.burn.length)) cr += run.tbCritDebuff;
      if (g.critInBH && e.inBH) cr += g.critInBH;
      var tcb = g.tcb[type]; if (tcb && tcb.until > run.t) cr += tcb.p;
      if (o.w && o.w.f.critVsBurn && e.db.burn.length) cr += o.w.f.critVsBurn;
      if (o.crit || run.rng.next() * 100 < cr) {
        crit = true;
        if (o.w && o.w.f.critBuffs) trigCritBuff(run, o.w, 'crit');
        var cd = (tw.critDmg + g.critDmg) / 100;
        if (o.w && o.w.f.doubleCrit) cd *= o.w.f.doubleCrit[2];
        v *= cd;
        if (run.tbCritExtra) v += Math.min(e.maxHp * run.tbCritExtra[0] / 100, v * run.tbCritExtra[1] / 100);
      }
    }
    if (run.tbDebuffExtra && (e.db.slow > 0 || e.db.stun > 0 || e.db.vuln > 0 || e.db.burn.length || e.db.decay > 0)) v += Math.min(e.maxHp * run.tbDebuffExtra[0] / 100, amount * run.tbDebuffExtra[1] / 100);
    if (run.tbRepel && !o.dot && !e.immuneCC && !e.formation && e.hp > e.maxHp * run.tbRepel[1] && run.rng.chance(run.tbRepel[0])) { e.x = e.baseX; e.y = e.baseY; }
    if (!(v > 0) || !isFinite(v)) { if (!isFinite(v) && v > 0) v = e.hp; else return 0; }
    e.hp -= v; e.flash = 0.08;
    if (o.w) { var key = o.w.base; run.dmgDone[key] = (run.dmgDone[key] || 0) + v; }
    if (o.kb && !e.immuneCC) { var kx = o.kb[2], ky = o.kb[3], kl = Math.sqrt(kx * kx + ky * ky) || 1; e.kb = o.kb[1]; e.kbx = kx / kl * o.kb[0]; e.kby = ky / kl * o.kb[0]; }
    if (run.texts.length < 70 && (crit || v > e.maxHp * 0.05 || run.rng.chance(0.25))) run.texts.push({ x: e.x + run.rng.range(-0.2, 0.2), y: e.y + e.r, s: GT.fmt(v), life: 0.55, color: crit ? '#ffd23f' : (o.color || '#ffffff'), big: crit, d: 1 });
    if (e.hp <= 0) run.kill(e, o.w);
    return v;
  };
  // 步枪触发的“某类伤害暴击率”增益
  function trigCritBuff(run, w, ev) {
    var L = w.f.critBuffs;
    for (var i = 0; i < L.length; i++) if (L[i].on === ev) run.g.tcb[L[i].type] = { p: L[i].p, until: run.t + L[i].dur };
  }

  // 减益
  GT.applyDebuff = function (run, e, kind, a, b, w) {
    if (!e.alive) return;
    var db = e.db, extra = 1 + (run.g.debuffDur || 0) / 100;
    switch (kind) {
      case 'slow': if (e.res2) return; db.slow = Math.max(db.slow, a * extra + (run.tbSlowDur || 0)); db.slowR = Math.max(db.slowR, Math.min(0.9, b)); break;
      case 'stun': if (e.antiStun) return; db.stun = Math.max(db.stun, a * extra); break;
      case 'over': if (e.immuneCC) return; db.over = Math.max(db.over, a * extra + (run.tbOverDur || 0)); break;
      case 'vuln': db.vuln = Math.max(db.vuln, a * extra); if (b > db.vulnP) db.vulnP = b; if (w && w.buffKey === 'emp_vulnerable_stack') db.vulnS = Math.min(10, (db.vulnS || 0) + 1); else db.vulnS = 1; break;
      case 'burn':
        if (db.burn.length >= 5) db.burn.shift();
        db.burn.push({ t: a * extra, tk: 1, itv: 1, dmg: b * (1 + (run.tbBurnBonus || 0)), w: w }); break;
      case 'decay':
        var mx = (a.max || 2) + (run.tbDecayStack || 0);
        db.decayS = Math.min(mx, (db.decayS || 0) + 1); db.decay = a.dur * extra; db.decayD = a.dmg * (1 + (run.tbDecayBonus || 0)); db.decayW = w; break;
      case 'frag':
        var fm = 5 + (run.tbFragStack || 0);
        db.fragS = Math.min(fm, (db.fragS || 0) + (a || 1)); db.frag = 3 * extra; break;
      case 'odraw': db.odraw = 2 * extra; db.odrawD = a; db.odrawW = w; break;
    }
  };

  // 通用命中处理（子弹/范围共用）
  function onHitCommon(run, w, e, dmg, o) {
    var sp = run.g.hitSplit;
    if (sp && !o.dot && !o._part) {
      o._part = true;
      var d = onHitOnce(run, w, e, dmg * sp, o);
      if (e.alive) d += onHitOnce(run, w, e, dmg * sp, o);
      o._part = false;
      return d;
    }
    return onHitOnce(run, w, e, dmg, o);
  }
  function onHitOnce(run, w, e, dmg, o) {
    var st = w.st, f = w.f, p = w.params, rng = run.rng;
    if (f.hitFire || f.rotLaser) w.hitN = (w.hitN || 0) + 1;
    if (f.critBuffs) trigCritBuff(run, w, 'hit');
    var dealt = GT.hit(run, e, dmg, o);
    if (st.slow > 0 && st.dbDur > 0) GT.applyDebuff(run, e, 'slow', st.dbDur, st.slow, w);
    if (w.buffKey === 'grenade_stun' && p.stunTime) GT.applyDebuff(run, e, 'stun', p.stunTime, 0, w);
    if ((w.buffKey === 'sprinkler_overload') && rng.chance(p.overloadChance || 0.3)) GT.applyDebuff(run, e, 'over', p.overloadTime || 0.5, 0, w);
    if (w.base === 10013 && p.overloadTime) GT.applyDebuff(run, e, 'over', p.overloadTime, 0, w);
    if (w.buffKey && w.buffKey.indexOf('emp_vulnerable') === 0) GT.applyDebuff(run, e, 'vuln', (p.vulnerableTime || 1) + st.dbDur * 0, p.vulnerablePercent || 0.3, w);
    if (f.burnOnHit && rng.chance(f.burnOnHit)) GT.applyDebuff(run, e, 'burn', p.burnDuration || 2.1, w.baseDmg() * (p.burnDamagePercent || 0.2), w);
    if (f.decayOnHit && rng.chance(f.decayOnHit)) GT.applyDebuff(run, e, 'decay', { max: p.decayMaxLayer || 2, dur: Math.min(p.decayDuration || 2.1, 9999), dmg: w.baseDmg() * (p.decayDamagePercent || p.decayDamageRatio || 0.2) }, 0, w);
    if (f.overOnHit && rng.chance(f.overOnHit * (w.charged > 0 ? 2 : 1))) GT.applyDebuff(run, e, 'over', p.overLoadDuration || p.overloadTime || 0.5, 0, w);
    if (f.fragOnHit && rng.chance(f.fragOnHit[0] + (f.fragPerPen || 0) * (o.penHit || 0))) GT.applyDebuff(run, e, 'frag', f.fragOnHit[1] || 1);
    if (f.fragAlways) GT.applyDebuff(run, e, 'frag', 1);
    if (f.fragCharged && w.charged > 0 && rng.chance(f.fragCharged)) GT.applyDebuff(run, e, 'frag', 1);
    if (f.fragKill && e.alive && e.db.fragS > 0 && !e.boss && rng.chance(f.fragKill)) run.kill(e, w);
    if (f.pctFragile && e.db.fragS > 0) GT.hit(run, e, e.hp * f.pctFragile, { type: w.type, w: w, noCrit: true, dot: true });
    if (f.odrawOnOverload && e.db.over > 0 && rng.chance(f.odrawOnOverload)) GT.applyDebuff(run, e, 'odraw', w.baseDmg() * 0.5, 0, w);
    if (f.stunChance && rng.chance(f.stunChance[0])) GT.applyDebuff(run, e, 'stun', f.stunChance[1], 0, w);
    if (f.vulnSweep && o.sweep) GT.applyDebuff(run, e, 'vuln', f.vulnSweep[0], f.vulnSweep[1], w);
    if (f.slowDeflect && o.deflect) GT.applyDebuff(run, e, 'slow', f.slowDeflect[0], f.slowDeflect[1], w);
    if (f.teleBack && !e.immuneCC && rng.chance(f.teleBack[0])) { var d = Math.sqrt(e.x * e.x + e.y * e.y) || 1; e.x += e.x / d * f.teleBack[1]; e.y += e.y / d * f.teleBack[1]; if (f.teleDmg) GT.hit(run, e, e.maxHp * f.teleDmg, { type: w.type, w: w, dot: true }); }
    if (f.rewind && !e.immuneCC && rng.chance(f.rewind)) { var d2 = Math.sqrt(e.x * e.x + e.y * e.y) || 1; e.x = e.x / d2 * C.SPAWN_R; e.y = e.y / d2 * C.SPAWN_R; if (f.teleDmg) GT.hit(run, e, e.maxHp * f.teleDmg, { type: w.type, w: w, dot: true }); }
    if (f.vulnOnHit) GT.applyDebuff(run, e, 'vuln', 1, f.vulnOnHit, w);
    if (f.elecDisrupt && w.base === 10012 && e.db.vuln > 0) {
      GT.applyDebuff(run, e, 'slow', 2, 0.8, w);
      if (rng.chance(0.2)) for (var i = 0; i < run.enemies.length; i++) { var q = run.enemies[i]; if (dist2(q.x, q.y, e.x, e.y) < 4) GT.applyDebuff(run, q, 'stun', 2, 0, w); }
    }
    return dealt;
  }
  GT.onHitCommon = onHitCommon;

  // ================= 子弹 =================
  var SHOT_SOFT = 900, SHOT_HARD = 1800, FIRE_MAX = 220;
  function shot(run, w, o) {
    if (run.shots.length >= SHOT_HARD || (run.shots.length >= SHOT_SOFT && (o.gen || o.sub))) return { hits: {}, dead: true };
    var s = { k: o.k || 'bullet', x: o.x, y: o.y, vx: o.vx, vy: o.vy, r: o.r || 0.1, dmg: o.dmg, w: w, pen: o.pen === undefined ? 1 : o.pen,
      hits: {}, dist: 0, maxDist: o.maxDist || 20, bounceWall: o.bounceWall || 0, bounceE: o.bounceE || 0, bounceDist: o.bounceDist || 6,
      split: o.split || 0, gen: o.gen || 0, color: o.color, kb: o.kb, explode: o.explode, back: o.back, life: o.life || 6, sub: o.sub, edgeSplit: o.edgeSplit || 0,
      perPen: o.perPen, penHit: 0, spin: o.spin, reverse: o.reverse, homing: o.homing, super: o.super,
      vol: o.vol, grow: o.grow, ext: o.ext, r0: o.r || 0.1, md0: o.maxDist || 20 };
    run.shots.push(s);
    return s;
  }
  GT.shot = shot;
  function inField(x, y, m) { m = m || 0; return x > C.XMIN - m && x < C.XMAX + m && y > C.YMIN - m && y < C.YMAX + m; }

  var GRID = { cs: 1.25, x0: -17, y0: -28, nx: Math.ceil(34 / 1.25), ny: Math.ceil(56 / 1.25), cells: [], out: [], maxR: 0.5 };
  function buildGrid(run) {
    var es = run.enemies, G = GRID, n = G.nx * G.ny, cells = G.cells, i;
    for (i = 0; i < n; i++) { if (cells[i]) cells[i].length = 0; else cells[i] = []; }
    G.out.length = 0; G.maxR = 0.5;
    for (i = 0; i < es.length; i++) {
      var e = es[i]; if (!e.alive) continue;
      if (e.r > G.maxR) G.maxR = e.r;
      var cx = Math.floor((e.x - G.x0) / G.cs), cy = Math.floor((e.y - G.y0) / G.cs);
      if (cx < 0 || cy < 0 || cx >= G.nx || cy >= G.ny || cx !== cx || cy !== cy) G.out.push(e); else cells[cy * G.nx + cx].push(e);
    }
  }
  // 取 (x,y) 附近、可能在 r 范围内的敌人，放进 buf
  function nearby(x, y, r, buf) {
    var G = GRID, R = r + G.maxR + 0.3, k;
    buf.length = 0;
    var x0 = Math.floor((x - R - G.x0) / G.cs), x1 = Math.floor((x + R - G.x0) / G.cs), y0 = Math.floor((y - R - G.y0) / G.cs), y1 = Math.floor((y + R - G.y0) / G.cs);
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 >= G.nx) x1 = G.nx - 1; if (y1 >= G.ny) y1 = G.ny - 1;
    for (var cy = y0; cy <= y1; cy++) for (var cx = x0; cx <= x1; cx++) { var c = G.cells[cy * G.nx + cx]; for (k = 0; k < c.length; k++) buf.push(c[k]); }
    for (k = 0; k < G.out.length; k++) buf.push(G.out[k]);
    return buf;
  }
  var BUF_SHOT = [], BUF_ORB = [], BUF_JET = [];
  GT.updateShots = function (run, dt) {
    buildGrid(run);
    var shots = run.shots, maxSub = 1;
    for (var q = 0; q < shots.length; q++) { var sp = Math.sqrt(shots[q].vx * shots[q].vx + shots[q].vy * shots[q].vy) * dt; if (sp > 0.45) maxSub = Math.max(maxSub, Math.min(6, Math.ceil(sp / 0.45))); }
    for (var k = 0; k < maxSub; k++) updateShotsStep(run, dt / maxSub);
  };
  function updateShotsStep(run, dt) {
    var es, shots = run.shots;
    for (var i = shots.length - 1; i >= 0; i--) {
      var s = shots[i];
      var mv = Math.sqrt(s.vx * s.vx + s.vy * s.vy) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.dist += mv; s.life -= dt;
      if (s.k === 'grenade') { updGrenade(run, s, dt); if (s.dead) { shots.splice(i, 1); } continue; }
      if (s.k === 'orb') { updOrb(run, s, dt); if (s.dead) shots.splice(i, 1); continue; }
      if (s.k === 'jet') { updJet(run, s, dt); if (s.dead) shots.splice(i, 1); continue; }
      // 撞墙
      if (s.bounceWall > 0) {
        if (s.x < C.XMIN || s.x > C.XMAX) { s.vx = -s.vx; s.x = GT.clamp(s.x, C.XMIN, C.XMAX); s.bounceWall--; s.hits = {}; }
        else if (s.y > C.YMAX || s.y < C.YMIN) { s.vy = -s.vy; s.y = GT.clamp(s.y, C.YMIN, C.YMAX); s.bounceWall--; s.hits = {}; }
      } else if (s.edgeSplit > 0 && !inField(s.x, s.y, 0)) {
        s.edgeSplit--;
        var bx = GT.clamp(s.x, C.XMIN, C.XMAX), by = GT.clamp(s.y, C.YMIN, C.YMAX);
        var spd = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
        var base = Math.atan2(-s.vy, -s.vx);
        for (var q = -1; q <= 1; q++) { var a = base + q * 0.5; shot(run, s.w, { k: s.k, x: bx, y: by, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: s.r, dmg: s.dmg * 0.7, pen: s.pen, maxDist: Math.max(8, s.maxDist * 0.6), color: s.color }); }
        shots.splice(i, 1); continue;
      }
      if (s.reverse && s.dist >= s.maxDist && !s.reversed) { s.reversed = true; s.vx = -s.vx; s.vy = -s.vy; s.dist = 0; s.hits = {}; }
      if (s.dist >= s.maxDist || s.life <= 0 || !inField(s.x, s.y, 3)) { shots.splice(i, 1); continue; }
      if (s.homing && s.homing.alive) { var hx = s.homing.x - s.x, hy = s.homing.y - s.y, hl = Math.sqrt(hx * hx + hy * hy) || 1, sp2 = Math.sqrt(s.vx * s.vx + s.vy * s.vy); s.vx += (hx / hl * sp2 - s.vx) * Math.min(1, dt * 6); s.vy += (hy / hl * sp2 - s.vy) * Math.min(1, dt * 6); }
      // 命中
      var w = s.w, removed = false;
      es = nearby(s.x, s.y, s.r, BUF_SHOT);
      for (var j = 0; j < es.length; j++) {
        var e = es[j];
        if (!e.alive || e.ph || s.hits[e.id]) continue;
        var rr = s.r + e.r;
        if (dist2(s.x, s.y, e.x, e.y) > rr * rr) continue;
        s.hits[e.id] = 1;
        var dmg = s.dmg;
        if (s.perPen) dmg *= 1 + Math.min(s.perPen[1], s.penHit * s.perPen[0]);
        onHitCommon(run, w, e, dmg, { type: w.type, w: w, color: s.color, kb: s.kb ? [s.kb[0], s.kb[1], s.vx, s.vy] : null, penHit: s.penHit });
        s.penHit++;
        if (s.grow) s.r = Math.min(s.r0 * (1 + s.grow[1]), s.r + s.r0 * s.grow[0]);
        if (s.ext) s.maxDist = Math.min(s.md0 * s.ext[1], s.maxDist + s.ext[0]);
        if (s.vol && !s.vol.done) { s.vol.done = true; run.areas.push({ k: 'fire', x: e.x, y: e.y, r: 1.0, life: 3, t: 0, tk: 0.2, itv: 0.5, dmg: s.dmg * 0.5, w: w, type: w.type, burn: 1 }); }
        if (s.explode && run.rng.chance(s.explode.p)) explodeAt(run, w, s.x, s.y, s.explode.r, s.dmg * s.explode.dmg, w.type, '#ffb347', w.f.explodePush ? { push: w.f.explodePush } : null);
        if (w.f.scatter && s.gen === 0 && !s.sub) {
          var n = w.f.scatter[0], spd2 = Math.sqrt(s.vx * s.vx + s.vy * s.vy), ba = Math.atan2(s.vy, s.vx);
          for (var k = 0; k < n; k++) { var aa = n >= 4 ? ba + Math.PI / 4 + k * Math.PI / 2 : ba + (k ? 0.6 : -0.6); var c = shot(run, w, { x: e.x, y: e.y, vx: Math.cos(aa) * spd2, vy: Math.sin(aa) * spd2, r: s.r * (w.f.scatter[2] || 0.5) * 1.4, dmg: s.dmg * w.f.scatter[1], pen: 1 + (w.f.allPen || 0), maxDist: 6, gen: 1, sub: true, color: s.color }); c.hits[e.id] = 1; }
        }
        if (s.bounceE > 0) {
          var nx = run.nearest(e.x, e.y, s.bounceDist, s.hits);
          if (nx) { s.bounceE--; var bl = Math.sqrt(dist2(nx.x, nx.y, s.x, s.y)) || 1, sp3 = Math.sqrt(s.vx * s.vx + s.vy * s.vy); s.vx = (nx.x - s.x) / bl * sp3; s.vy = (nx.y - s.y) / bl * sp3; s.dist = 0; s.dmg *= (w.f.bounceDmg || 0.7); continue; }
        }
        if (w.f.emberOnOverload && e.db.over > 0 && s.gen < 1) {
          for (var em = 0; em < 2; em++) { var ea = run.rng.range(0, 6.28); var c2 = shot(run, w, { x: e.x, y: e.y, vx: Math.cos(ea) * 9, vy: Math.sin(ea) * 9, r: s.r, dmg: s.dmg * 0.5, pen: 1, maxDist: 5, gen: 1, bounceE: 2, bounceDist: 5, color: '#ff8a3d' }); c2.hits[e.id] = 1; }
        }
        s.pen--;
        if (s.pen <= 0) {
          if (s.split && s.gen < (w.f.splitGen || 1)) {
            var sn = s.split, spd4 = Math.sqrt(s.vx * s.vx + s.vy * s.vy), sb = Math.atan2(s.vy, s.vx);
            for (var sk = 0; sk < sn; sk++) { var sa = sb + (sk - (sn - 1) / 2) * 0.7; var sc = shot(run, w, { k: s.k, x: e.x, y: e.y, vx: Math.cos(sa) * spd4, vy: Math.sin(sa) * spd4, r: s.r * (1 + (w.f.splitSize || 0)) * 0.8, dmg: s.dmg * (w.params.splitDamagePercent || 0.4), pen: 1 + (w.f.splitPen || 0), maxDist: s.maxDist * 0.6, gen: s.gen + 1, split: s.split, color: s.color, reverse: s.reverse }); sc.hits[e.id] = 1; }
          }
          shots.splice(i, 1); removed = true; break;
        }
      }
      if (removed) continue;
    }
  }

  function explodeAt(run, w, x, y, r, dmg, type, color, opts) {
    opts = opts || {};
    run.fx.push({ k: 'boom', x: x, y: y, life: 0.3, r: r, color: color || '#ffb347' });
    var es = run.enemies, hitList = [];
    for (var i = 0; i < es.length; i++) {
      var e = es[i]; if (!e.alive || e.ph) continue;
      var rr = r + e.r * 0.6;
      var d2 = dist2(x, y, e.x, e.y);
      if (d2 > rr * rr) continue;
      var m = 1;
      if (opts.center && d2 < (r * 0.4) * (r * 0.4)) m += opts.center;
      hitList.push(e);
      onHitCommon(run, w, e, dmg * m, { type: type || w.type, w: w, color: color, kb: opts.push ? [opts.push, 0.15, e.x - x, e.y - y] : null });
      if (opts.pull && !e.immuneCC) { e.kb = 0.15; e.kbx = (x - e.x) * 6; e.kby = (y - e.y) * 6; }
    }
    return hitList;
  }
  GT.explodeAt = explodeAt;

  // ================= 范围（黑洞、火区、EMP 环）=================
  GT.updateAreas = function (run, dt) {
    var as = run.areas, es = run.enemies;
    if (as.length > FIRE_MAX) { var nf = 0, q; for (q = as.length - 1; q >= 0; q--) if (as[q].k === 'fire' && ++nf > FIRE_MAX) as[q].life = 0; }
    for (var i = as.length - 1; i >= 0; i--) {
      var a = as[i];
      a.t += dt; a.life -= dt;
      var w = a.w;
      if (a.k === 'bh') { updBH(run, a, dt); }
      else if (a.k === 'fire') {
        if (a.vx) { a.x += a.vx * dt; a.y += a.vy * dt; }
        a.tk -= dt;
        if (a.tk <= 0) {
          a.tk += a.itv;
          for (var j = 0; j < es.length; j++) { var e = es[j]; if (!e.alive) continue; var rr = a.r + e.r; if (dist2(a.x, a.y, e.x, e.y) < rr * rr) { GT.hit(run, e, a.dmg, { type: a.type || 'Blast', w: w, dot: true, color: '#ff8a3d' }); if (a.burn && run.rng.chance(a.burn)) GT.applyDebuff(run, e, 'burn', 2.1, a.dmg * 0.3, w); } }
        }
      } else if (a.k === 'emp') { updEMP(run, a, dt); }
      else if (a.k === 'delay') { if (a.life <= 0) a.fn(); }
      if (a.life <= 0 || a.dead) { if (a.k === 'bh' && !a.ended) endBH(run, a); as.splice(i, 1); }
    }
  };

  // ================= 光束（激光）=================
  GT.updateBeams = function (run, dt) {
    var bs = run.beams;
    for (var i = bs.length - 1; i >= 0; i--) {
      var b = bs[i];
      b.life -= dt; b.t += dt;
      if (b.sweep) {
        b.ang += b.sweep * dt;
        b.x2 = b.x1 + Math.cos(b.ang) * b.len; b.y2 = b.y1 + Math.sin(b.ang) * b.len;
        b.tk -= dt;
        if (b.tk <= 0) { b.tk += 0.1; beamDamage(run, b, b.dmg, { sweep: true }); }
        if (b.back && b.t > b.life0 / 2 && !b.flipped) { b.flipped = true; b.sweep = -b.sweep; }
      }
      if (b.again && b.t >= 0.4 && !b.didAgain) { b.didAgain = true; beamDamage(run, b, b.dmg, {}); }
      if (b.life <= 0) bs.splice(i, 1);
    }
  };
  function segDist2(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
    var t = l ? ((px - x1) * dx + (py - y1) * dy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    var qx = x1 + t * dx, qy = y1 + t * dy; return dist2(px, py, qx, qy);
  }
  function beamDamage(run, b, dmg, o) {
    var es = run.enemies, w = b.w, first = null, fd = 1e9;
    var segs = b.segs || [[b.x1, b.y1, b.x2, b.y2]];
    for (var s = 0; s < segs.length; s++) {
      var g = segs[s];
      for (var i = 0; i < es.length; i++) {
        var e = es[i]; if (!e.alive || e.ph) continue;
        var rr = b.wd + e.r;
        if (segDist2(e.x, e.y, g[0], g[1], g[2], g[3]) < rr * rr) {
          onHitCommon(run, w, e, dmg, { type: 'Energy', w: w, color: '#7af7ff', sweep: o.sweep, deflect: b.deflect });
          var dd = dist2(g[0], g[1], e.x, e.y); if (dd < fd) { fd = dd; first = e; }
        }
      }
    }
    return first;
  }
  function fireBeam(run, w, x1, y1, ang, dmg, opts) {
    opts = opts || {};
    var len = 26, segs = [], cx = x1, cy = y1, a = ang;
    var refl = opts.reflect || 0;
    var x2 = cx + Math.cos(a) * len, y2 = cy + Math.sin(a) * len;
    if (refl > 0) {
      // 撞到边界就反射
      var tx = Math.cos(a) > 0 ? (C.XMAX - cx) / Math.cos(a) : Math.cos(a) < 0 ? (C.XMIN - cx) / Math.cos(a) : 1e9;
      var ty = Math.sin(a) > 0 ? (C.YMAX - cy) / Math.sin(a) : Math.sin(a) < 0 ? (C.YMIN - cy) / Math.sin(a) : 1e9;
      var tt = Math.min(tx, ty);
      var hx = cx + Math.cos(a) * tt, hy = cy + Math.sin(a) * tt;
      segs.push([cx, cy, hx, hy]);
      var na = tx < ty ? Math.PI - a : -a;
      segs.push([hx, hy, hx + Math.cos(na) * len, hy + Math.sin(na) * len]);
    } else segs.push([cx, cy, x2, y2]);
    var b = { x1: x1, y1: y1, x2: x2, y2: y2, segs: segs, wd: opts.wd || 0.3, life: opts.life || 0.35, life0: opts.life || 0.35, t: 0, w: w, dmg: dmg, color: opts.color || '#7af7ff', deflect: opts.deflect, curved: opts.curved };
    run.beams.push(b);
    var first = beamDamage(run, b, dmg, {});
    if (opts.again) b.again = true;
    // 折射：从第一个命中点折向下一个敌人
    var rf = opts.refract || 0, from = first, hitIds = {};
    while (rf > 0 && from) {
      hitIds[from.id] = 1;
      var nx = run.nearest(from.x, from.y, 8, hitIds);
      if (!nx) break;
      var rb = { x1: from.x, y1: from.y, x2: nx.x, y2: nx.y, wd: b.wd * 0.8, life: b.life, life0: b.life, t: 0, w: w, dmg: dmg * 0.8, color: b.color };
      run.beams.push(rb);
      onHitCommon(run, w, nx, dmg * 0.8, { type: 'Energy', w: w, color: b.color });
      from = nx; rf--;
    }
    return b;
  }
  GT.fireBeam = fireBeam;

  // ================= 各武器行为 =================
  var BEH = GT.BEH = {};
  function aimAt(o, e) { return Math.atan2(e.y - o.y, e.x - o.x); }
  function px(run, w) { return w.st; }

  // ---- 机枪 ----
  // 平时自动瞄最近的敌人；按住屏幕时朝手指方向打。每打一发攒一点充能，
  // 充能满了以后按住屏幕就进入爆发（射速翻倍、伤害提高），和原版的“按住以火力全开”一样。
  function mgChargeDur(w) { return (w.params.chargedAttackTimeLen || 3) * (1 + (w.f.chargeDurBonus || 0)); }
  BEH[10010] = {
    tick: function (w, dt) {
      var run = w.run;
      if (w.reload > 0) { w.reload -= dt; if (w.reload <= 0) w.ammo = (w.params.bulletCount || 60) + (w.f.extraAmmo || 0); }
      if (w.charged > 0) { w.charged -= dt; if (w.charged < 0) w.charged = 0; }
      if (w.chargeReady && w.charged <= 0 && (w.isDrone || run.autoBurst || run.input.down)) {
        w.chargeReady = false; w.charge = 0; w.charged = w.chargedMax = mgChargeDur(w);
        if (!w.isDrone) run.texts.push({ x: 0, y: 1.9, s: '火力全开', life: 0.9, color: '#ffe9a8', big: true });
      }
    },
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      if (w.reload > 0) return false;
      var range = st.range * C.RANGE_K * run.viewZoom(), a;
      if (!w.isDrone && run.input.down) a = Math.atan2(run.input.y - o.y, run.input.x - o.x);
      else { var t = run.nearest(o.x, o.y, range); if (!t) return false; a = aimAt(o, t); }
      w.ang = a;
      var spd = 20 * (1 + w.m.speed), n = st.count, dmg = w.baseDmg();
      var r = 0.085 * st.scale;
      if (w.charged > 0) { dmg *= 1 + (w.f.chargeDmg || 0.5); r *= 1 + (w.f.chargeSize || 0); }
      w.shotN++;
      var sup = w.f.super && (w.shotN % Math.max(2, Math.round(w.f.super.every)) === 0);
      for (var i = 0; i < n; i++) {
        var off = (i - (n - 1) / 2) * 0.22;
        var sx = o.x + Math.cos(a) * 0.9 + Math.cos(a + Math.PI / 2) * off, sy = o.y + Math.sin(a) * 0.9 + Math.sin(a + Math.PI / 2) * off;
        shot(run, w, { x: sx, y: sy, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, r: sup ? r * (1 + w.f.super.size) : r, dmg: sup ? dmg * (1 + w.f.super.dmg) : dmg,
          pen: st.pen + (sup ? w.f.super.pen : 0) + (w.f.chargePen && w.charged > 0 ? w.f.chargePen : 0), maxDist: (range + 2) * (w.f.rubber ? 3 : 1), bounceWall: w.f.rubber || 0,
          kb: st.kbF ? [st.kbF, st.kbT] : null, color: w.charged > 0 ? '#ffe9a8' : '#ffffff', super: sup, charged: w.charged > 0,
          explode: w.charged > 0 ? w.f.chargeExplode : undefined });
      }
      // 弹匣
      if (w.ammo > 0) { w.ammo--; if (w.ammo <= 0) w.reload = w.reloadMax = w.params.reloadTime || 1.8; }
      // 充能
      if (w.charged <= 0 && !w.chargeReady) { w.charge += (w.params.chargePerShoot || 1) * (w.f.chargeSpeed || 1); if (w.charge >= 100) { w.charge = 100; w.chargeReady = true; } }
      return true;
    },
    cdOverride: function (w) { var cd = w.cooldown(); if (w.charged > 0) cd *= 0.5; return cd; }
  };

  // ---- 霰弹枪 ----
  BEH[10015] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      var range = st.range * C.RANGE_K;
      var t = run.nearest(o.x, o.y, range + 0.5);
      if (!t) return false;
      var a = aimAt(o, t), volleys = 1 + (w.f.fireCount || 0);
      if (w.f.hitFire && (w.hitN || 0) >= w.f.hitFire[0]) { w.hitN = 0; volleys += w.f.hitFire[1]; }
      for (var v = 0; v < volleys; v++) {
        (function (vi) {
          var go = function () {
            var n = st.count, spread = 0.9, dmg = w.baseDmg(), vol = w.f.fireFirst ? { done: false } : null;
            for (var i = 0; i < n; i++) {
              var aa = a + (n > 1 ? (i / (n - 1) - 0.5) * spread : 0) + run.rng.range(-0.04, 0.04);
              var sp = 14 * run.rng.range(0.9, 1.1);
              shot(run, w, { k: 'pellet', x: o.x, y: o.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, r: 0.09 * st.scale, dmg: dmg, pen: st.pen, maxDist: range,
                kb: st.kbF ? [st.kbF, st.kbT] : null, bounceE: w.f.bounce ? w.f.bounce[1] : 0, bounceDist: w.f.bounce ? w.f.bounce[0] : 6, explode: w.f.explode, perPen: w.f.perPen, color: '#ffe27a', vol: vol });
            }
            if (w.f.backfire) {
              var bn = Math.max(1, Math.round(n * w.f.backfire[0]));
              for (var j = 0; j < bn; j++) { var ba = a + Math.PI + (bn > 1 ? (j / (bn - 1) - 0.5) * spread : 0); shot(run, w, { k: 'pellet', x: o.x, y: o.y, vx: Math.cos(ba) * 14, vy: Math.sin(ba) * 14, r: 0.09 * st.scale, dmg: dmg * (1 + (w.f.backDmg || 0)), pen: st.pen, maxDist: range * w.f.backfire[1], color: '#ffe27a' }); }
            }
          };
          if (vi === 0) go(); else run.areas.push({ k: 'delay', life: 0.15 * vi, t: 0, fn: go });
        })(v);
      }
      return true;
    }
  };

  // ---- 步枪 ----
  BEH[10016] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      var vis = run.visR();
      var t = run.nearest(o.x, o.y, vis);
      if (!t) return false;
      var n = st.count, dmg = w.baseDmg(), travel = (16 + (w.params.extraBulletTravleDistance || 0) + (w.f.rangeAdd || 0)) * (1 + (w.f.rangeMul || 0));
      var used = {};
      if (w.f.critBuffs) trigCritBuff(run, w, 'fire');
      for (var i = 0; i < n; i++) {
        var tg = i === 0 ? t : (run.nearest(o.x, o.y, vis, used) || t); used[tg.id] = 1;
        var a = aimAt(o, tg) + (i ? run.rng.range(-0.05, 0.05) : 0);
        shot(run, w, { k: 'rifle', x: o.x, y: o.y, vx: Math.cos(a) * 34, vy: Math.sin(a) * 34, r: 0.12 * st.scale, dmg: dmg, pen: 99999, maxDist: travel, edgeSplit: w.f.edgeSplit || 0, color: '#ffffff', grow: w.f.growPen, ext: w.f.hitExtend });
      }
      return true;
    }
  };

  // ---- 激光 ----
  BEH[10013] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      var vis = run.visR();
      var t = run.nearest(o.x, o.y, vis);
      if (!t) return false;
      var n = st.count, dmg = w.baseDmg(), used = {};
      var wd = 0.07 * st.scale, life = 0.35 * Math.max(1, st.dur);
      for (var i = 0; i < n; i++) {
        var tg = i === 0 ? t : (run.nearest(o.x, o.y, vis, used) || run.randomEnemy(true) || t); used[tg.id] = 1;
        var a = aimAt(o, tg);
        fireBeam(run, w, o.x, o.y, a, dmg, { wd: wd, life: life, refract: w.f.refract || 0, again: w.f.again, reflect: w.f.reflect ? 1 : 0, curved: w.f.curved });
        if (w.f.deflected) {
          for (var s = -1; s <= 1; s += 2) fireBeam(run, w, o.x, o.y, a + s * 0.5, dmg * w.f.deflected[1], { wd: wd * 0.7, life: life, reflect: w.f.deflectRef || 0, deflect: true, color: '#b48bff' });
        }
      }
      var nSweep = w.f.sweep ? w.f.sweep[1] : 0, arc = (w.f.sweep ? w.f.sweep[0] : 90) * Math.PI / 180;
      if (w.f.rotLaser && (w.hitN || 0) >= w.f.rotLaser[0]) { w.hitN = 0; nSweep += w.f.rotLaser[1]; }
      if (nSweep > 0) {
        for (var k = 0; k < nSweep; k++) {
          var sa = aimAt(o, t) - arc / 2 + k * 0.35;
          var dur = 1.0 * (1 + w.m.durPct + (w.m.dur > 0 ? w.m.dur : 0));
          run.beams.push({ x1: o.x, y1: o.y, x2: o.x, y2: o.y, ang: sa, len: 24, sweep: arc / dur * (w.f.sweepBack ? 2 : 1), back: w.f.sweepBack, wd: wd * 0.8, life: dur, life0: dur, t: 0, tk: 0, w: w, dmg: dmg * 0.25, color: '#ff7bf0' });
        }
      }
      return true;
    }
  };

  // ---- 榴弹 ----
  BEH[10011] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      var n = st.count, used = {}, any = false;
      for (var i = 0; i < n; i++) {
        var tg = null;
        if (run.g.preferBH && run.areas.length) { for (var b = 0; b < run.areas.length; b++) if (run.areas[b].k === 'bh') { tg = { x: run.areas[b].x, y: run.areas[b].y, id: -b - 1 }; break; } }
        if (!tg) tg = (i === 0 ? run.nearest(o.x, o.y, run.visR()) : run.randomEnemy(true)) || run.nearest(o.x, o.y, run.visR(), used);
        if (!tg) continue;
        used[tg.id] = 1; any = true;
        throwGrenade(run, w, o.x, o.y, tg.x, tg.y, 1, 0);
      }
      return any;
    }
  };
  function throwGrenade(run, w, x, y, tx, ty, scale, jump) {
    if (run.shots.length >= SHOT_HARD) return;
    var d = Math.sqrt(dist2(x, y, tx, ty)) || 0.1, sp = 9 * (1 + (w.params.moveSpeed || 0) / 10) * (1 + w.m.speed);
    run.shots.push({ k: 'grenade', x: x, y: y, sx: x, sy: y, tx: tx, ty: ty, vx: (tx - x) / d * sp, vy: (ty - y) / d * sp, tt: d / sp, tl: 0, w: w, scale: scale, jump: jump, r: 0.15, dist: 0, life: 9 });
  }
  function updGrenade(run, s, dt) {
    s.tl += dt;
    if (s.tl >= s.tt) {
      var w = s.w, st = w.st, r = 0.5 * st.area * s.scale, dmg = w.baseDmg() * s.scale;
      var hitList = explodeAt(run, w, s.tx, s.ty, r, dmg, 'Blast', '#ffb347', { center: w.f.central ? w.f.central[0] * (w.f.central[1] || 1) : 0, pull: w.f.pull });
      if (w.f.burnArea && (s.jump === 0 || w.f.burnAreaAll)) {
        var cnt = w.f.burnArea.count || 1;
        for (var b = 0; b < cnt; b++) { var ba = run.rng.range(0, 6.28), bm = w.f.burnArea.move || 0; run.areas.push({ k: 'fire', x: s.tx, y: s.ty, vx: bm ? Math.cos(ba) * bm : 0, vy: bm ? Math.sin(ba) * bm : 0, r: r * 0.8, life: 3 + (w.f.burnArea.dur || 0), t: 0, tk: 0.2, itv: 0.5, dmg: dmg * 0.25, w: w, type: 'Blast', burn: 0.3 }); }
      }
      if (w.f.secondary) {
        hitList.forEach(function (e) { run.areas.push({ k: 'delay', life: w.f.secondary[0], t: 0, fn: function () { if (e.alive) explodeAt(run, w, e.x, e.y, r * w.f.secondary[2], dmg * w.f.secondary[1], 'Blast', '#ff7b47'); } }); });
      }
      if (w.f.spreadBurn) hitList.forEach(function (e) { if (e.db.burn.length && run.rng.chance(w.f.spreadBurn)) for (var q = 0; q < run.enemies.length; q++) { var o2 = run.enemies[q]; if (o2 !== e && dist2(o2.x, o2.y, e.x, e.y) < 4) GT.applyDebuff(run, o2, 'burn', 2.1, dmg * 0.3, w); } });
      if (w.f.fragGrenade) hitList.forEach(function (e) { if (run.rng.chance(w.f.fragGrenade[0])) GT.applyDebuff(run, e, 'frag', 1); });
      if (w.f.sprinklerParty && run.rng.chance(0.5)) { for (var k = 0; k < 8; k++) { var a = k * Math.PI / 4; shot(run, w, { x: s.tx, y: s.ty, vx: Math.cos(a) * 9, vy: Math.sin(a) * 9, r: 0.08, dmg: dmg * 0.3, pen: 1, maxDist: 5, color: '#9dff5c' }); } }
      if (w.f.jump && s.jump < w.f.jump[0]) {
        var nt = run.nearest(s.tx, s.ty, 6) || { x: s.tx + run.rng.range(-2, 2), y: s.ty + run.rng.range(-2, 2) };
        throwGrenade(run, w, s.tx, s.ty, nt.x + run.rng.range(-0.5, 0.5), nt.y + run.rng.range(-0.5, 0.5), s.scale * w.f.jump[1], s.jump + 1);
      }
      if (w.f.cdOnHit) { var red = Math.min(w.f.cdOnHit[1], hitList.length * w.f.cdOnHit[0]) / 100; w.cd *= (1 - red); }
      s.dead = true;
    }
  }

  // ---- 喷射枪 ----
  BEH[10012] = {
    tick: function (w, dt) {
      var spin = 3.2 * (w.f.spinMul || 1);
      if (w.f.turnRest) { w.turn = (w.turn || 0) + spin * dt / (Math.PI * 2); if (w.turn >= w.f.turnRest[1]) { w.restT = w.f.turnRest[2] * 0.3; w.turn = 0; } }
      if (w.restT > 0) { w.restT -= dt; return; }
      w.ang += spin * dt;
    },
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      if (w.restT > 0) return false;
      if (!run.enemies.length) return false;
      var n = st.count, dmg = w.baseDmg(), md = st.range * C.RANGE_K;
      if (!run.nearest(o.x, o.y, md + 3)) return false;
      for (var i = 0; i < n; i++) {
        var a = w.ang + i * Math.PI * 2 / n;
        shot(run, w, { k: 'sprink', x: o.x, y: o.y, vx: Math.cos(a) * 9, vy: Math.sin(a) * 9, r: 0.09 * st.scale * (1 + (w.f.sprSize || 0)), dmg: dmg, pen: st.pen, maxDist: md,
          explode: w.f.explode, split: w.f.split || 0, reverse: w.f.reverse, color: '#9dff5c' });
      }
      return true;
    }
  };

  // ---- EMP ----
  BEH[10014] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      if (!run.enemies.length) return false;
      var n = st.count;
      for (var i = 0; i < n; i++) {
        var cx = o.x, cy = o.y;
        if (w.f.randomCenter) { var re = run.randomEnemy(true); if (re) { cx = re.x; cy = re.y; } }
        run.areas.push({ k: 'emp', x: cx, y: cy, r: 0, maxR: 6.5 * (1 + w.m.range), spd: 6 * (w.params.moveSpeed || 1.2) / 1.2, t: -i * 0.35, life: 99, w: w, hit: {}, factor: 1, shrink: w.f.shrink, phase: 0 });
      }
      return true;
    }
  };
  function updEMP(run, a, dt) {
    if (a.t < 0) return;
    var w = a.w, es = run.enemies, p = w.params;
    if (a.phase === 0) { a.r += a.spd * dt; if (a.r >= a.maxR) { if (a.shrink) { a.phase = 1; a.hit = {}; } else a.dead = true; } }
    else { a.r -= a.spd * dt; if (a.r <= 0) a.dead = true; }
    var dec = 1 - (1 - (p.decreaseRate || 0.95)) * (1 + (p.antiDecreaseRate || 0) + (w.f.antiDec || 0));
    var base = w.baseDmg();
    for (var i = 0; i < es.length; i++) {
      var e = es[i]; if (!e.alive || a.hit[e.id]) continue;
      var d = Math.sqrt(dist2(a.x, a.y, e.x, e.y));
      if (Math.abs(d - a.r) < 0.35 + e.r) {
        a.hit[e.id] = 1;
        onHitCommon(run, w, e, base * a.factor, { type: 'Electric', w: w, color: '#8ab4ff', kb: w.f.empKb ? [3, 0.15, e.x - a.x, e.y - a.y] : null });
        a.factor *= Math.max(0.3, dec);
      }
    }
    if (w.f.bounceOrb) for (var q = 0; q < run.shots.length; q++) {
      var ob = run.shots[q]; if (ob.k !== 'orb' || ob.fixed) continue;
      var od = Math.sqrt(dist2(a.x, a.y, ob.x, ob.y)) || 1;
      if (Math.abs(od - a.r) < 0.4) { var osp = Math.sqrt(ob.vx * ob.vx + ob.vy * ob.vy); ob.vx = (ob.x - a.x) / od * osp; ob.vy = (ob.y - a.y) / od * osp; }
    }
    if (w.f.pushBH) for (var b = 0; b < run.areas.length; b++) { var bh = run.areas[b]; if (bh.k === 'bh' && Math.abs(Math.sqrt(dist2(a.x, a.y, bh.x, bh.y)) - a.r) < 0.5) { var dd = Math.sqrt(dist2(a.x, a.y, bh.x, bh.y)) || 1; bh.x += (bh.x - a.x) / dd * 0.8; bh.y += (bh.y - a.y) / dd * 0.8; } }
  }

  // ---- 战斗机 ----
  BEH[10006] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      if (!run.enemies.length) return false;
      for (var i = 0; i < st.count; i++) launchJet(run, w, o.x, o.y, 1, i);
      return true;
    }
  };
  function launchJet(run, w, x, y, scale, i, mini) {
    if (run.shots.length >= SHOT_HARD || (mini && run.shots.length >= SHOT_SOFT)) return;
    var t = run.randomEnemy(true) || run.nearest(x, y, 30);
    var a = t ? Math.atan2(t.y - y, t.x - x) : run.rng.range(0, 6.28);
    a += (i || 0) * 0.15;
    var sp = 8.5 * (1 + w.m.speed + (w.f.jetSpeed || 0));
    run.shots.push({ k: 'jet', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 0.42 * w.st.scale * scale * (mini ? 0.6 * (w.f.miniBoost ? (w.f.miniBoost[1] || 1) : 1) : 1), w: w, hits: {}, life: 3.6 * (1 + (w.f.orbit ? 0.6 : 0)), dist: 0, scale: scale, mini: mini, ang0: a, t: 0, gunT: 0, bombT: 0, flameT: 0, hitN: 0, cx: x, cy: y, orbR: 1 });
  }
  GT.launchJet = launchJet;
  function updJet(run, s, dt) {
    var w = s.w, f = w.f; s.t += dt;
    if (f.orbit) {
      s.orbR += dt * f.orbit[1];
      var ang = s.ang0 + s.t * f.orbit[0] * Math.PI / 180;
      var nx = s.cx + Math.cos(ang) * s.orbR + Math.cos(s.ang0) * s.t * 0.8, ny = s.cy + Math.sin(ang) * s.orbR + Math.sin(s.ang0) * s.t * 0.8;
      s.vx = (nx - s.x) / dt; s.vy = (ny - s.y) / dt; s.x = nx; s.y = ny;
    }
    if (s.life <= 0 || !inField(s.x, s.y, 2)) { s.dead = true; return; }
    var dmg = w.baseDmg() * s.scale * (s.mini ? (f.miniBoost ? f.miniBoost[0] : 0.7) : 1) * (1 + Math.min(f.hitCharge ? f.hitCharge[1] : 0, s.hitN * (f.hitCharge ? f.hitCharge[0] : 0)));
    if (f.synergy) dmg *= 1 + f.synergy;
    var es = nearby(s.x, s.y, s.r, BUF_JET);
    for (var i = 0; i < es.length; i++) {
      var e = es[i]; if (!e.alive || s.hits[e.id] || e.ph) continue;
      var rr = s.r + e.r; if (dist2(s.x, s.y, e.x, e.y) > rr * rr) continue;
      s.hits[e.id] = 1; s.hitN++;
      onHitCommon(run, w, e, dmg, { type: 'Blast', w: w, color: '#ffb347', kb: w.st.kbF ? [w.st.kbF, w.st.kbT, s.vx, s.vy] : null });
      if (f.stunShot) GT.applyDebuff(run, e, 'stun', 1, 0, w);
    }
    if (f.gunner) { s.gunT -= dt; if (s.gunT <= 0) { s.gunT = 0.25; var t = run.nearest(s.x, s.y, 8); if (t) { var a = Math.atan2(t.y - s.y, t.x - s.x); for (var g = 0; g < f.gunner[1]; g++) shot(run, w, { x: s.x, y: s.y, vx: Math.cos(a) * 16, vy: Math.sin(a) * 16, r: 0.07, dmg: dmg * f.gunner[2] * 0.4, pen: 1, maxDist: 10, color: '#9ff3ff' }); } } }
    if (f.bomber) { s.bombT -= dt; if (s.bombT <= 0) { s.bombT = f.bomber[1] * 2; explodeAt(run, w, s.x, s.y, 0.5 * f.bomber[2] * 0.5, dmg * f.bomber[0] * 0.5, 'Blast', '#ffb347'); } }
    if (f.flame) { s.flameT -= dt; if (s.flameT <= 0) { s.flameT = 0.18 / (1 + (f.flameLen || 0)); run.areas.push({ k: 'fire', x: s.x, y: s.y, r: 0.35, life: f.flame[0] + (f.flameDur || 0), t: 0, tk: 0.3, itv: f.flame[1] * 0.5, dmg: dmg * f.flame[2] * 0.4, w: w, type: 'Blast', burn: f.flame[3] }); } }
  }

  // ---- 黑洞 ----
  BEH[10007] = {
    fire: function (w) {
      var run = w.run, st = w.st;
      if (!run.enemies.length) return false;
      var n = st.count;
      for (var i = 0; i < n; i++) {
        var t = i === 0 ? (run.densest() || run.randomEnemy(true)) : run.randomEnemy(true);
        if (!t) break;
        var td = Math.sqrt(t.x * t.x + t.y * t.y) || 1, bd = Math.max(3, td - 0.8);
        spawnBH(run, w, t.x / td * bd, t.y / td * bd, 1, 0);
      }
      return true;
    }
  };
  function spawnBH(run, w, x, y, scale, gen, noUp) {
    var st = w.st, p = w.params;
    var life = st.dur * (w.f.bhDouble ? 2 : 1) * (noUp ? 0.5 : 1);
    run.areas.push({ k: 'bh', x: x, y: y, r: 0.9 * st.scale * scale, life: life, life0: life, t: 0, tk: 0, w: w, scale: scale, gen: gen || 0, noUp: noUp,
      force: (p.force || 0.5) + (w.f.bhForce || 0), spd: 0.35 * (1 + (w.f.bhSpeed || 0)), dmgMul: 1, slowT: 0 });
  }
  GT.spawnBH = spawnBH;
  function updBH(run, a, dt) {
    var w = a.w, f = w.f, p = w.params, es = run.enemies;
    // 慢慢飘向最密集的地方
    var tgt = run.nearest(a.x, a.y, 10);
    var spd = a.spd;
    if (f.bhSlowDown) spd *= Math.max(0.1, 1 - a.t * f.bhSlowDown[1]);
    if (tgt) { var dx = tgt.x - a.x, dy = tgt.y - a.y, dl = Math.sqrt(dx * dx + dy * dy) || 1; a.x += dx / dl * spd * dt; a.y += dy / dl * spd * dt; }
    if (f.bhSlowBonus) a.dmgMul = 1 + Math.min(2, a.t * f.bhSlowBonus);
    var R = a.r, R2 = (R + 0.3) * (R + 0.3);
    for (var i = 0; i < es.length; i++) {
      var e = es[i]; if (!e.alive) continue;
      var d2 = dist2(a.x, a.y, e.x, e.y);
      e.inBH = d2 < R2;
      if (d2 < (R * 1.6) * (R * 1.6) && !e.immuneCC) {
        var force = a.force * 6 * (f.fragAttract && e.db.fragS > 0 ? 2 : 1);
        var d = Math.sqrt(d2) || 0.01;
        e.x += (a.x - e.x) / d * Math.min(d, force * dt); e.y += (a.y - e.y) / d * Math.min(d, force * dt);
      }
      if (f.swallow && !a.noUp && e.inBH && !e.boss && e.hp < e.maxHp * f.swallow) { run.kill(e, w); }
    }
    a.tk -= dt;
    if (a.tk <= 0) {
      a.tk += 1 / (p.damageSpeed || 2);
      var dmg = w.baseDmg() * a.scale * a.dmgMul / (p.damageSpeed || 2) * 2;
      for (var j = 0; j < es.length; j++) {
        var e2 = es[j]; if (!e2.alive || dist2(a.x, a.y, e2.x, e2.y) > R2) continue;
        onHitCommon(run, w, e2, dmg * (a.merged ? 1 + (f.mergeBonus || 0.1) : 1), { type: 'Radiation', w: w, color: '#c86bff', dot: false });
        if (f.mergeTax && a.merged) GT.hit(run, e2, e2.maxHp * f.mergeTax, { type: 'Radiation', w: w, dot: true });
        if (p.decayDuration) GT.applyDebuff(run, e2, 'decay', { max: p.decayMaxLayer || 1, dur: p.decayDuration || 2.1, dmg: dmg * 0.3 }, 0, w);
        if (p.slowDuration) GT.applyDebuff(run, e2, 'slow', p.slowDuration || 1, p.slowRate || 0.5, w);
        if (f.odrawOnOverload && e2.db.over > 0 && run.rng.chance(f.odrawOnOverload)) GT.applyDebuff(run, e2, 'odraw', dmg, 0, w);
      }
    }
    if (f.bhJet) { a.jetT = (a.jetT || 0) + dt; if (a.jetT >= f.bhJet[0]) { a.jetT = 0; explodeAt(run, w, a.x, a.y, a.r * 1.8, w.baseDmg() * a.scale * f.bhJet[1] / 100, 'Radiation', '#c86bff'); } }
    // 合并
    if (f.merge && !a.merged) {
      for (var k = 0; k < run.areas.length; k++) {
        var b = run.areas[k];
        if (b === a || b.k !== 'bh' || b.dead || b.merged) continue;
        if (dist2(a.x, a.y, b.x, b.y) < Math.pow(a.r + b.r, 2) * 0.5) { a.merged = true; a.r *= 1.3; a.life += b.life * 0.5; a.scale += b.scale * 0.5; b.dead = true; b.ended = true; break; }
      }
    }
  }
  function endBH(run, a) {
    a.ended = true;
    var w = a.w, f = w.f;
    if (f.bhSplit && a.gen < f.bhSplit[1] && !a.noUp) for (var i = 0; i < f.bhSplit[0]; i++) { var ang = i * 6.28 / f.bhSplit[0]; spawnBH(run, w, a.x + Math.cos(ang) * a.r, a.y + Math.sin(ang) * a.r, a.scale * 0.55, a.gen + 1); }
    if (f.blackEnd && !a.noUp && run.rng.chance(f.blackEnd[0])) spawnBH(run, w, a.x, a.y, f.blackEnd[2] || 0.6, 9, true);
  }

  // ---- 辐射球 ----
  BEH[10017] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st;
      if (!run.enemies.length) return false;
      var nFix = Math.min(st.count, w.f.orbFixedN || 0), base = run.rng.range(0, 6.28);
      for (var i = 0; i < st.count; i++) launchOrb(run, w, o.x, o.y, 1, 0, i >= st.count - nFix ? base + (i - (st.count - nFix)) / nFix * Math.PI * 2 : undefined);
      return true;
    }
  };
  function launchOrb(run, w, x, y, scale, gen, fixAng) {
    if (run.shots.length >= SHOT_HARD) return;
    var a = run.rng.range(0, 6.28), sp = 3.4 * (1 + (w.f.orbSpeed || 0)) * Math.max(0.2, 1 + (w.m.range || 0));
    var fixed = fixAng !== undefined;
    run.shots.push({ k: 'orb', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 0.28 * w.st.scale * scale, w: w, cd: {}, life: w.st.dur * (gen ? 0.5 : 1), dist: 0, scale: scale, gen: gen || 0, t: 0, ang: fixed ? fixAng : a, fixed: fixed, sp0: sp, spk: 1 });
  }
  GT.launchOrb = launchOrb;
  function updOrb(run, s, dt) {
    var w = s.w, f = w.f, p = w.params; s.t += dt;
    if (s.fixed) { s.ang += dt * 1.2; var R = 4.5 + (s.gen ? 1.5 : 0); s.x = Math.cos(s.ang) * R; s.y = Math.sin(s.ang) * R; }
    else {
      if (s.x < C.XMIN + s.r || s.x > C.XMAX - s.r) { s.vx = -s.vx; s.x = GT.clamp(s.x, C.XMIN + s.r, C.XMAX - s.r); }
      var oy = Math.min(13, C.YMAX);
      if (s.y < -oy + s.r || s.y > oy - s.r) { s.vy = -s.vy; s.y = GT.clamp(s.y, -oy + s.r, oy - s.r); }
    }
    if (s.life <= 0) {
      s.dead = true;
      if (f.orbSplit && !s.gen) for (var i = 0; i < 2; i++) launchOrb(run, w, s.x, s.y, s.scale * (f.orbNoShrink ? 1 : 0.6), 1);
      return;
    }
    var es = nearby(s.x, s.y, s.r + 0.2, BUF_ORB), delay = p.damageDelay || 0.6, dmg = w.baseDmg() * s.scale;
    for (var k in s.cd) { s.cd[k] -= dt; if (s.cd[k] <= 0) delete s.cd[k]; }
    for (var j = 0; j < es.length; j++) {
      var e = es[j]; if (!e.alive || e.ph || s.cd[e.id]) continue;
      var rr = s.r + e.r + 0.2; if (dist2(s.x, s.y, e.x, e.y) > rr * rr) continue;
      s.cd[e.id] = delay;
      onHitCommon(run, w, e, dmg, { type: 'Radiation', w: w, color: '#9dff5c' });
      GT.applyDebuff(run, e, 'decay', { max: p.decayMaxLayer || 2, dur: p.decayDuration || 2.1, dmg: dmg * (p.decayDamageRatio || 0.2) }, 0, w);
      if (f.orbSlow && !s.fixed && e.db.over > 0) {
        var nk = Math.max(1 - f.orbSlow[1], s.spk - f.orbSlow[0]);
        if (nk < s.spk) { var cv = Math.sqrt(s.vx * s.vx + s.vy * s.vy) || 1, tv = s.sp0 * nk; s.vx *= tv / cv; s.vy *= tv / cv; s.spk = nk; }
      }
    }
  }

  // ---- 电击枪 ----
  BEH[10018] = {
    fire: function (w) {
      var run = w.run, o = w.origin(), st = w.st, f = w.f;
      var range = 7 + (f.rangeAdd || 0);
      if (!run.nearest(o.x, o.y, range)) return false;
      var strikes = Math.max(1, Math.min(40, Math.round((w.def.f[7] || 6) + w.m.dur))), itv = 0.18 * (1 - (f.zapItv || 0));
      var cfg = { range: range, chain: 2 + (w.params.chainCount || 0) + (f.chainAdd || 0), dmg: w.baseDmg(),
        aoe: w.m.size >= 0.5 ? 0.9 * (1 + w.m.size) : 0, used: {} };
      var streams = Math.max(1, Math.min(6, st.count));
      w.zapKillBonus = 0;
      for (var si = 0; si < streams; si++) {
        (function (S) {
          for (var i = 0; i < strikes; i++) run.areas.push({ k: 'delay', life: i * itv + S.idx * 0.04, t: 0, fn: function () { zapStrike(run, w, o, S, cfg); } });
        })({ last: null, same: 0, idx: si });
      }
      return true;
    }
  };
  function zapStrike(run, w, o, S, cfg) {
    var f = w.f, range = cfg.range, tg = null;
    if (S.last && S.last.alive && dist2(o.x, o.y, S.last.x, S.last.y) < (range + 1) * (range + 1)) tg = S.last;
    if (!tg) {
      // 几路电流尽量各打各的
      var ex = {}, k; for (k in cfg.used) if (cfg.used[k] !== S.idx) ex[k] = 1;
      tg = run.nearest(o.x, o.y, range, ex) || run.nearest(o.x, o.y, range);
      if (!tg) return;
      if (S.last && f.zapOrb && run.rng.chance(f.zapOrb[1])) {
        var ow = run.weapons[10017] || (run._orbw = run._orbw || new Weapon(run, 10017, false));
        launchOrb(run, ow, tg.x, tg.y, 0.6, 1);
      }
    }
    if (tg === S.last) S.same++; else if (!f.zapKeep) S.same = 0;
    S.last = tg; cfg.used[tg.id] = S.idx;
    var hit = {}, from = { x: o.x, y: o.y }, cur = tg;
    var mul = 1 + (f.zapRamp ? Math.min(f.zapRamp, S.same * 0.5) : 0) + (w.zapKillBonus || 0);
    for (var c = 0; c < cfg.chain && cur; c++) {
      hit[cur.id] = 1;
      run.beams.push({ x1: from.x, y1: from.y, x2: cur.x, y2: cur.y, wd: 0.05, life: 0.12, life0: 0.12, t: 0, w: w, dmg: 0, color: '#8ab4ff', zap: true });
      var d = cfg.dmg * mul * (c ? 0.7 : (f.zapMain ? 2 : 1)), cx = cur.x, cy = cur.y;
      onHitCommon(run, w, cur, d, { type: 'Electric', w: w, color: '#8ab4ff', kb: f.zapPush ? [3, 0.12, cur.x - from.x, cur.y - from.y] : null });
      if (f.zapSlow) GT.applyDebuff(run, cur, 'slow', f.zapSlow[1], f.zapSlow[0] / 100, w);
      if (f.zapVuln) GT.applyDebuff(run, cur, 'vuln', 1, 0.3, w);
      var es = run.enemies, i, e;
      if (cfg.aoe) {            // 区域震荡：目标周围一圈也吃伤害
        run.fx.push({ k: 'ring', x: cx, y: cy, life: 0.2, r: cfg.aoe * 0.7, color: '#8ab4ff' });
        for (i = 0; i < es.length; i++) { e = es[i]; if (!e.alive || e.ph || e === cur) continue; var ar = cfg.aoe + e.r; if (dist2(cx, cy, e.x, e.y) < ar * ar) onHitCommon(run, w, e, d * 0.6, { type: 'Electric', w: w, color: '#8ab4ff' }); }
      }
      if (w.params.canDamagePath) { // 路径激增：电流经过的敌人也吃伤害
        for (i = 0; i < es.length; i++) { e = es[i]; if (!e.alive || e.ph || hit[e.id]) continue; var pr = 0.3 + e.r; if (segDist2(e.x, e.y, from.x, from.y, cx, cy) < pr * pr) onHitCommon(run, w, e, d * 0.7, { type: 'Electric', w: w, color: '#8ab4ff' }); }
      }
      from = { x: cx, y: cy }; cur = run.nearest(cx, cy, 3.5, hit);
    }
  }

  // 无人机武器都复用对应主武器行为
  for (var did in GT.DRONE_OF) BEH[did] = BEH[GT.DRONE_OF[did]];

  // 击杀联动
  GT.onKill = function (run, e, w) {
    var f = w.f;
    if (f.killBoost) w.kb_boost = Math.min(5, (w.kb_boost || 0) + f.killBoost / 100);
    if (f.miniByKill && w.base === 10006) { w.mkCount = (w.mkCount || 0) + 1; if (w.mkCount >= f.miniByKill[0]) { w.mkCount = 0; for (var i = 0; i < f.miniByKill[1]; i++) launchJet(run, w, e.x, e.y, f.miniByKill[2], i, true); } }
    if (f.bhOnKill && run.rng.chance(f.bhOnKill)) { var bw = run.weapons[10007] || w; spawnBH(run, bw.base === 10007 ? bw : w, e.x, e.y, 0.5, 9, true); }
    if (f.zapKill) w.zapKillBonus = Math.min(f.zapKill[1], (w.zapKillBonus || 0) + f.zapKill[0]);
  };
  GT.onAnyKill = function (run, e, w) {
    var g = run.g;
    if (g.nextDmgChance && run.rng.chance(g.nextDmgChance)) g.nextDmg = g.nextDmgMul;
    if (run.tbRecover && run.rng.chance(run.tbRecover[0])) run.heal(run.tbRecover[1] / 100 * run.tower.maxHp);
  };

  // ================= 升级卡效果 =================
  var H = GT.FX = {};
  function W(run, sid) { return run.weapons[sid]; }
  function eachDrone(run, fn) { for (var i = 0; i < run.drones.length; i++) fn(run.drones[i]); }
  GT.runEffects = function (run, w, fx, card) {
    if (!fx) return;
    var calls = GT.parseCalls(fx);
    for (var i = 0; i < calls.length; i++) {
      var h = H[calls[i].fn];
      if (!h) { run.missingFx = run.missingFx || {}; run.missingFx[calls[i].fn] = 1; continue; }
      h(run, w, GT.parseArgs(calls[i].raw, w), card);
    }
  };
  function cdr(w, pct) { if (w) w.cdMul *= (1 - pct / 100); }
  // 通用
  H.reduceCoolDown = function (run, w, a) { cdr(w, a[0]); };
  H.reduceCoolDownForDrone = function (run, w, a) { eachDrone(run, function (d) { if (d.sid === a[0]) cdr(d, a[1]); }); };
  H.addAttackRangeBounus = function (run, w, a) { if (w) w.m.range += a[0]; };
  H.addBulletRadius = function (run, w, a) { if (w) w.m.size += a[0]; };
  H.addKnockback = function (run, w, a) { if (w) { w.m.kbF += a[1] * 0.1; w.m.kbT += a[0] * 0.1; } };
  H.AllDroneDMG = function (run, w, a) { eachDrone(run, function (d) { d.m.dmg += a[0]; }); };
  H.AllDroneBulletRadius = function (run, w, a) { eachDrone(run, function (d) { d.m.size += a[0]; d.recalc(); }); };
  H.AllDroneAttackCount = function (run, w, a) { eachDrone(run, function (d) { d.m.count += a[0]; d.recalc(); }); };
  H.AllDroneAttackRange = function (run, w, a) { eachDrone(run, function (d) { d.m.range += a[0]; d.recalc(); }); };
  H.AllDroneBulletSpeed = function (run, w, a) { eachDrone(run, function (d) { d.m.speed += a[0]; }); };
  H.AllDroneDuration = function (run, w, a) { eachDrone(run, function (d) { d.m.dur += a[0]; d.recalc(); }); };
  H.AllDroneDoubleDuration = function (run, w, a) { eachDrone(run, function (d) { d.m.durPct += 1; d.recalc(); }); };
  H.AllDroneKillBoost = function (run, w, a) { eachDrone(run, function (d) { d.f.killBoost = (d.f.killBoost || 0) + a[0]; }); };
  H.AllDronePenetration = function (run, w, a) { eachDrone(run, function (d) { d.m.pen += a[0]; d.recalc(); }); };
  H.AllDroneReduceCD = function (run, w, a) { eachDrone(run, function (d) { cdr(d, a[0]); }); };
  function droneOf(run, sid) { for (var i = 0; i < run.drones.length; i++) if (run.drones[i].sid === sid) return run.drones[i]; return null; }
  H.AddBulletCanBounceForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.bounce = [a[1], a[2]]; };
  H.AddBulletCanExplodeForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.explode = { p: a[1], r: 0.8, dmg: a[2] }; };
  H.AddBulletSputteringForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.refract = (d.f.refract || 0) + a[1]; };
  H.AddFireCountForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.fireCount = (d.f.fireCount || 0) + 1; };
  H.AddKillBoostForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.killBoost = (d.f.killBoost || 0) + a[1]; };
  H.AddOneMoreExplodeForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.again = true; };
  H.AddRangeForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) { d.m.range += a[1]; d.recalc(); } };
  H.AddRubberBounceForDrone = function (run, w, a) { var d = droneOf(run, a[0]); if (d) d.f.rubber = (d.f.rubber || 0) + a[1]; };
  // 全局卡
  H.addHpPercent = function (run, w, a) { run.heal(run.tower.maxHp * a[0]); };
  H.VisionChange = function (run, w, a) { run.g.vision += a[0]; };
  H.RandomSkillByNum = function (run, w, a) {
    var cand = GT.MAIN.filter(function (s) { return !run.weapons[s] && (!run.meta.unlockedWeapons || run.meta.unlockedWeapons.indexOf(s) >= 0); });
    for (var i = 0; i < (a[1] || 1) && cand.length && run.ownedSkillCount() < run.g.skillMax; i++) { var s = run.rng.pick(cand); cand.splice(cand.indexOf(s), 1); var nw = run.addWeapon(s); nw.m.dmg += a[0]; run.picks[run.cardIdOfSkill(s)] = 1; }
  };
  H.RandomSkillByNum1Star = function (run, w, a) {
    H.RandomSkillByNum(run, w, [0, a[0]]);
  };
  H.ReduceGlobalCD = function (run, w, a) { run.g.cdr += a[0]; };
  H.InstantDeathRisk = function (run, w, a) { run.g.deathRisk = a[0]; };
  H.DodgeDamage = function (run, w, a) { run.g.dodge = Math.max(run.g.dodge, a[0]); };
  H.ExpGainRate = function (run, w, a) { run.g.expRate += a[0]; };
  H.HpTo1Percent = function (run, w, a) { run.tower.hp = Math.max(1, run.tower.maxHp * a[0]); run.g.allDmg += a[1]; };
  H.HpTo1Percent2Skill = function (run, w, a) { run.tower.hp = Math.max(1, run.tower.maxHp * a[0]); run.pendingLv += a[1]; };
  H.randomOptionOrNothing = function (run, w, a) { if (run.rng.chance(a[0])) run.pendingLv += a[1]; };
  H.DeathAvoidanceAndElimination = function (run, w, a) { run.g.deathKill = a[0]; };
  H.SkipNextLevel = function (run, w, a) { run.skipNext = true; };
  H.Lose90HpMax = function (run, w, a) { run.tower.maxHp *= (1 - a[0]); run.tower.hp = Math.min(run.tower.hp, run.tower.maxHp); run.g.allDmg += a[1]; };
  H.TakeDamageToStunAllEnemies = function (run, w, a) { run.g.stunOnHurt = a[0]; };
  H.HpMaxIncrease = function (run, w, a) { run.tower.maxHp *= 1 + a[0]; run.tower.hp *= 1 + a[0]; };
  H.GetOptionByChance = function (run, w, a) { if (run.rng.chance(a[0])) { var c = run.cardById[a[1]]; if (c) run.applyCard(c); } else run.texts.push({ x: 0, y: 2, s: '什么也没有', life: 1, color: '#aaa' }); };
  H.AllSkillDmgBonus = function (run, w, a) { run.g.allDmg += a[0]; };
  H.SuperHPRecover = function (run, w, a) { run.g.superRegen = { p: a[0], itv: a[1], t: 0 }; };
  H.AddDmgTypeBonus = function (run, w, a) { run.g.type[a[0]] = (run.g.type[a[0]] || 0) + a[1]; };
  H.MultipleBarrels = function (run, w, a) { for (var i = 0; i < a.length; i++) { var x = W(run, a[i]); if (x) { x.m.count += 1; x.recalc(); } } };
  H.DoubleRandom = function (run, w, a) { for (var i = 0; i < a[0]; i++) { var o = run.rollOptions(1)[0]; if (o && o.s < 30000 && !(o.H && o.H.length)) run.applyCard(o); } };
  H.ToughTower = function (run, w, a) { run.tower.maxHp *= (1 - a[0]); run.tower.hp = Math.min(run.tower.hp, run.tower.maxHp); run.tower.dmgTaken *= (1 - a[1]); };
  H.DeathTrade = function (run, w, a) { run.kills += a[0]; run.die(); };
  H.DividedIntoHalves = function (run) { run.g.hitSplit = run.g.hitSplit ? Math.min(run.g.hitSplit, 0.5) : 0.5; };
  H.PushAllEnemies = function (run, w, a) { run.pushAll(a[0]); run.tower.inv = Math.max(run.tower.inv, a[1]); };
  H.PushAllEnemiesOnLevelUp = function (run, w, a) { run.g.pushOnLevel = a[0]; };
  H.DeathCountDown = function (run, w, a) { run.g.deathCountdown = a[0]; run.g.deathCdT = a[0]; };
  H.GreedisGood2 = function (run, w, a) { run.pendingLv += a[0] - 1; run.g.halfOpts = true; };
  H.DoubleAttack = function (run, w, a) { var v = +a[0] > 0 ? +a[0] : 0.4; run.g.hitSplit = run.g.hitSplit ? Math.min(run.g.hitSplit, v) : v; };
  H.AddCritInBlackHole = function (run, w, a) { run.g.critInBH = a[0]; };
  H.AddNextDmgOnKill = function (run, w, a) { run.g.nextDmgMul = a[0]; run.g.nextDmgChance = a[1]; };
  H.PerferBombBlackHole = function (run) { run.g.preferBH = true; };
  H.GainCoolDownOnHurt = function (run, w, a) { run.g.cdOnHurt = { dur: a[0], p: a[1] / 100 }; };
  H.RangeExtension = function (run, w, a) { var sg = W(run, 10015), mg = W(run, 10010); if (sg) { sg.m.range += 0.6; sg.recalc(); } if (mg) { mg.m.pen += 1; mg.recalc(); } };
  H.MultiplePenetrations = function (run, w, a) { for (var i = 0; i < a.length; i++) { var x = W(run, a[i]); if (x) { x.m.pen += 1; x.recalc(); } } };
  H.ElectromagneticDisruption = function (run, w, a) { var s = W(run, 10012); if (s) s.f.elecDisrupt = true; };
  H.ExplosionRangeBonus = function (run, w, a) { run.g.explode += a[0]; };
  H.BonusSkillOption = function (run, w, a) { run.g.bonusSkillOption = a[0]; };
  H.BonusOption = function (run, w, a) { run.g.bonusOption = a[0]; };
  // 机枪
  H.KillBoost = function (run, w, a) { if (w) w.f.killBoost = (w.f.killBoost || 0) + a[0]; };
  H.RubberBounce = function (run, w, a) { if (w) w.f.rubber = (w.f.rubber || 0) + a[0]; };
  H.enableMachineGunSuperBullet = function (run, w, a) { if (w) w.f.super = { every: a[0], size: a[1], pen: a[2], dmg: a[3] }; };
  H.addMachineGunSuperBulletData = function (run, w, a) { if (w && w.f.super) { if (a[0]) w.f.super.every += a[0]; if (a[1]) w.f.super.size += a[1]; if (a[2]) w.f.super.pen += a[2]; if (a[3]) w.f.super.dmg += a[3]; } };
  H.applyPowerCharge = function (run, w, a) { if (w) { w.f.chargeSize = (w.f.chargeSize || 0) + a[1]; } };
  H.applySustainedCharge = function (run, w, a) { if (w) w.f.fragCharged = Math.max(w.f.fragCharged || 0, +a[0] || 0.5); };
  H.applyQuickCharge = function (run, w, a) { if (w) { w.f.chargeDurBonus = (w.f.chargeDurBonus || 0) + a[0]; w.f.chargeDmg = (w.f.chargeDmg || 0.5) + a[1]; } };
  H.scatterSplitMachinGunBullet = function (run, w, a) { if (w) w.f.scatter = [a[0], a[1], a[2]]; };
  H.AllMachinGunBulletPenetrate = function (run, w, a) { if (w) w.f.allPen = (w.f.allPen || 0) + (+a[0] || 0); };
  H.applyEnergyBullet = function (run, w, a) { if (w) w.f.overOnHit = (w.f.overOnHit || 0) + a[0]; };
  H.applyDecayBullet = function (run, w, a) { if (w) w.f.decayOnHit = a[0]; };
  // 霰弹枪
  H.bulletCanBounce = function (run, w, a) { if (w) { w.f.bounce = [a[0], (w.f.bounce ? w.f.bounce[1] : 0) + a[1]]; w.f.bounceDmg = a[2]; } };
  H.bulletCanExplode = function (run, w, a) { if (w) w.f.explode = { p: a[0], r: w.base === 10012 ? 0.9 : 0.8, dmg: a[1] }; };
  H.shotgunAddFireCount = function (run, w, a) { if (w) w.f.fireCount = (w.f.fireCount || 0) + 1; };
  H.enableShotGunBackFire = function (run, w, a) { if (w) w.f.backfire = [a[0], a[1]]; };
  H.ApplyShotGunLongBackFire = function (run, w, a) { if (w && w.f.backfire) w.f.backfire[1] += a[0]; };
  H.ApplyShotGunPowerBackFire = function (run, w, a) { if (w) w.f.backDmg = a[0]; };
  H.shotgunAddDMGForEachpenration = function (run, w, a) { if (w) w.f.perPen = [a[0], a[1] * a[0]]; };
  H.applyShotGunFragile = function (run, w) { if (w) w.f.fragAlways = true; };
  H.ApplyPercentDamageOnHitFraile = function (run, w, a) { if (w) w.f.pctFragile = a[0]; };
  H.enableGShotGunBurningArea = function (run, w) { if (w) w.f.fireFirst = true; };
  H.OnHitOverloadReboundBullet = function (run, w) { if (w) w.f.emberOnOverload = true; };
  // 步枪
  H.HitScreenEdgeSplit = function (run, w, a) { if (w) w.f.edgeSplit = (w.f.edgeSplit || 0) + a[0]; };
  H.DoubleCritRate = function (run, w, a) { if (w) w.f.doubleCrit = [a[0], a[1], a[2]]; };
  H.addBulletRangeAndSize = function (run, w, a) { if (w) { w.m.size += +a[0] || 0; w.f.rangeMul = (w.f.rangeMul || 0) + (+a[1] || 0); } };
  H.addBulletSizeByPeneration = function (run, w, a) { if (w) w.f.growPen = [+a[0] || 0.2, +a[1] || 2]; };
  H.addFragileChanceByPeneration = function (run, w, a) { if (w) { w.f.fragPerPen = (w.f.fragPerPen || 0) + (+a[0] || 0); if (!w.f.fragOnHit) w.f.fragOnHit = [0, 1]; } };
  H.applyFragileBuff = function (run, w, a) { if (w) w.f.fragOnHit = [a[0], 1]; };
  H.applyFragileFatalBlow = function (run, w, a) { if (w) w.f.fragKill = +a[0] || 0.02; };
  function critBuff(w, type, a, on) { if (w) (w.f.critBuffs = w.f.critBuffs || []).push({ type: type, p: +a[0] || 0, dur: +a[1] || 3, on: on }); }
  H.applyElectricCritRate = function (run, w, a) { critBuff(w, 'Electric', a, 'hit'); };
  H.applyEnergyCritRate = function (run, w, a) { critBuff(w, 'Energy', a, 'crit'); };
  H.applyRadiationCritRate = function (run, w, a) { critBuff(w, 'Radiation', a, 'fire'); };
  // 激光
  H.bulletSputtering = function (run, w, a) { if (w) w.f.refract = (w.f.refract || 0) + a[0]; };
  H.enableLaserOneMoreExplode = function (run, w) { if (w) w.f.again = true; };
  H.applyBurnLaser = function (run, w, a) { if (w) w.f.burnOnHit = Math.max(w.f.burnOnHit || 0, a[0]); };
  H.enableSweepLaser = function (run, w, a) { if (w) w.f.sweep = [a[0], a[1]]; };
  H.enableSweepLaserExtraBuff = function (run, w, a) { if (w) w.f.vulnSweep = [a[0], a[1]]; };
  H.enableSweepBack = function (run, w) { if (w) w.f.sweepBack = true; };
  H.enableDeflectedLaser = function (run, w, a) { if (w) w.f.deflected = [a[0], a[1], a[2]]; };
  H.enableDeflectedLaserExtraBuff = function (run, w, a) { if (w) w.f.slowDeflect = [a[0], a[1]]; };
  H.addDeflectedLaserRefect = function (run, w, a) { if (w) w.f.deflectRef = (w.f.deflectRef || 0) + a[0]; };
  H.AllLaserDamage = function (run, w, a) { if (w) w.m.dmg += 0; };
  H.RefaractOnHitWall = function (run, w) { if (w) w.f.reflect = true; };
  H.SShapeBullte = function (run, w) { if (w) { w.f.curved = true; w.m.dmg += 0.2; } };
  H.applyEnergyBoost = function (run, w, a) { if (w) w.f.energyBoost = [a[0], a[1]]; };
  // EMP
  H.RandomEMPCenterPoint = function (run, w, a) { if (w) w.f.randomCenter = true; };
  H.ApplyRandomDisturbance = function (run, w, a) { if (w) w.f.teleBack = [a[0], a[1]]; };
  H.ApplyRewindTeleport = function (run, w, a) { if (w) w.f.rewind = a[0]; };
  H.ApplyPercentDamageByTeleport = function (run, w, a) { if (w) w.f.teleDmg = a[0]; };
  H.ShrinkAfterSpread = function (run, w) { if (w) w.f.shrink = true; };
  H.DoubleCountAddCD = function (run, w, a) { if (w) { if (!w.f.doubleCount) w.cdAdd = (w.cdAdd || 0) + (+a[0] || 0); w.f.doubleCount = true; } };
  H.applyCDAndCritBonus = function (run, w, a) { if (w) { cdr(w, a[0]); w.m.crit += a[1]; } };
  H.applyBounceOrb = function (run, w) { if (w) w.f.bounceOrb = true; };
  H.applyPushBlackHole = function (run, w) { if (w) w.f.pushBH = true; };
  // 榴弹
  H.bombAddJump = function (run, w, a) { if (w) w.f.jump = [a[0], a[1]]; };
  H.enableGrenadeBurningArea = function (run, w, a) {
    if (!w) return;
    var b = w.f.burnArea || { count: 0, dur: 0, move: 0 };
    if (a[1]) b.count += a[1]; if (a[2]) b.move = a[2]; if (a[3]) b.dur += a[3];
    w.f.burnArea = b;
  };
  H.enablePullExplosionCenter = function (run, w) { if (w) w.f.pull = true; };
  H.applyCentralBlast = function (run, w, a) { if (w) w.f.central = [a[0], a[1]]; };
  H.applySecondaryExplosion = function (run, w, a) { if (w) w.f.secondary = [a[0], a[1], a[2]]; };
  H.applySpreadBurn = function (run, w, a) { if (w) { w.f.spreadBurn = a[0]; w.f.burnOnHit = Math.max(w.f.burnOnHit || 0, 0.3); } };
  H.applyFragileGrenade = function (run, w, a) { if (w) w.f.fragGrenade = [a[0], a[1]]; };
  // 喷射枪
  H.SprinklerBulletSplitAfterOver = function (run, w, a) { if (!w) return; if (a[0]) w.f.split = (w.f.split || 0) + a[0]; if (typeof a[1] === 'number' && a[1]) w.params.splitDamagePercent = Math.max(w.params.splitDamagePercent || 0, Math.max(0.1, 1 + a[1])); if (a[2]) w.f.splitGen = (w.f.splitGen || 0) + a[2]; };
  H.enableTurnoverReduceSpinSpeed = function (run, w, a) { if (w) w.f.turnRest = [a[0], a[1], a[2]]; };
  H.addBulletAndSplitSize = function (run, w, a) { if (w) { w.f.sprSize = (w.f.sprSize || 0) + a[0]; w.f.splitSize = (w.f.splitSize || 0) + a[1]; if (a[1]) w.f.splitPen = (w.f.splitPen || 0) + 1; } };
  H.SetSplitBulletMaxProperty = function (run, w, a) { if (w) w.params[a[0]] = Math.max(w.params[a[0]] || 0.4, 0.4 + (+a[1] || 0)); };
  H.sprinklerTravelsBack = function (run, w) { if (w) w.f.reverse = true; };
  H.SprinkerlerSummonSmallBlackHoleOnKill = function (run, w, a) { if (w) w.f.bhOnKill = a[0]; };
  H.sprinklerExplosionPushesEnemiesAway = function (run, w) { if (w) w.f.explodePush = 3; };
  // 战斗机
  H.brickCanAttack = function (run, w, a) { if (w) w.f.gunner = [a[0], a[1], a[2], a[3]]; };
  H.brickBecomeBomber = function (run, w, a) { if (w) w.f.bomber = [a[0], a[1], a[2]]; };
  H.brickMoveSpiral = function (run, w, a) { if (w) w.f.orbit = [a[0], a[1]]; };
  H.enableTrailFlame = function (run, w, a) { if (w) w.f.flame = [a[0], a[1], a[2], a[3]]; };
  H.TrailFlameLength = function (run, w, a) { if (w) w.f.flameLen = (w.f.flameLen || 0) + a[0]; };
  H.TrailFlameDuration = function (run, w, a) { if (w) w.f.flameDur = (w.f.flameDur || 0) + a[0]; };
  H.EnableSummonMiniJetByKillEnemy = function (run, w, a) { if (w) w.f.miniByKill = [a[0], a[1], a[2]]; };
  H.EnableSummonMiniJetByTime = function (run, w, a) { if (w) { w.f.miniByTime = [a[0], a[1], a[2]]; w.miniT = a[1]; } };
  H.IncreaseMiniJetDMGSize = function (run, w, a) { if (w) w.f.miniBoost = [a[0], a[1]]; };
  H.brickHitDMGUp = function (run, w, a) { if (w) w.f.hitCharge = [a[0], a[1]]; };
  H.overloadBeHitByBullet = function (run, w, a) { if (w) w.f.synergy = Math.min(3, (w.f.synergy || 0) + (run.weapons[10013] ? 0.9 : 0.3)); };
  H.beHitByEMPGetBonus = function (run, w, a) { if (w) { w.f.synergy = Math.min(3, (w.f.synergy || 0) + (run.weapons[10014] ? 1.2 : 0.3)); w.m.speed += 0.1; } };
  H.bringRadiationOrb = function (run, w, a) { if (w) w.f.synergy = Math.min(3, (w.f.synergy || 0) + (run.weapons[10017] ? 1.5 : 0.4)); };
  // 黑洞
  H.blackholeStronger = function (run, w, a) { if (w) { w.f.bhSpeed = (w.f.bhSpeed || 0) + (a[0] || 0) * 0.5; w.f.bhForce = (w.f.bhForce || 0) + (a[1] || 0); } };
  H.blackholeCanSwallow = function (run, w, a) { if (w) w.f.swallow = a[0]; };
  H.blackholeDoubleDuration = function (run, w) { if (w) w.f.bhDouble = true; };
  H.BlackHoleSplit = function (run, w, a) { if (w) w.f.bhSplit = [a[0], a[1]]; };
  H.CanMergeOtherBlackHole = function (run, w, a) { if (w) { w.f.merge = true; w.f.mergeBonus = a[0]; } };
  H.enbaleBlackHoleMerge = function (run, w) { if (w) w.f.merge = true; };
  H.enbaleExtraDamageDuringMerge = function (run, w, a) { if (w) w.f.mergeTax = a[0]; };
  H.blackholeSlowDown = function (run, w, a) { if (w) { if (a[0]) w.f.bhSlowDown = [a[0], a[1]]; if (a[2]) w.f.bhSlowBonus = a[2]; } };
  H.enableSummonMiniBlackHoleOnEnd = function (run, w, a) { if (w) w.f.blackEnd = [a[0], a[1], a[2]]; };
  H.enableEnhanceForceOnFragile = function (run, w) { if (w) w.f.fragAttract = true; };
  H.OnHitOverloadApplyOverDraw = function (run, w, a) { if (w) w.f.odrawOnOverload = a[0]; };
  H.addBlackHoleDurationByZapHit = function (run, w, a) { if (w && run.weapons[10018]) w.m.dur += a[0] * 2; };
  // 辐射球
  H.ballLightningSplit = function (run, w) { if (w) w.f.orbSplit = true; };
  H.enableOrbFixedOrbit = function (run, w) { if (w) w.f.orbFixedN = (w.f.orbFixedN || 0) + 1; };
  H.enableOrbMegeBlackHole = function (run, w) { if (w) w.m.dmg += 0.3; };
  H.enableOrbSlowMove = function (run, w, a) { if (w) w.f.orbSlow = [a[0], a[1]]; };
  H.OrbSpeedUp = function (run, w, a) { if (w) w.f.orbSpeed = (w.f.orbSpeed || 0) + a[0]; };
  // 电击枪
  H.ZapDealsIncreasingDamageToTheSameTarget = function (run, w, a) { if (w) w.f.zapRamp = Math.max(w.f.zapRamp || 0, a[0]); };
  H.ZapDealsKeepIncreasingDamageWhenSwitchTarget = function (run, w) { if (w) w.f.zapKeep = true; };
  H.ZapPushEnemyAway = function (run, w) { if (w) w.f.zapPush = true; };
  H.ZapIntervalReduce = function (run, w, a) { if (w) w.f.zapItv = Math.min(0.7, (w.f.zapItv || 0) + a[0]); };
  H.ZapInflictVulnerableEffectToTargets = function (run, w) { if (w) w.f.zapVuln = true; };
  H.ZapAddDamageAfterKill = function (run, w, a) { if (w) w.f.zapKill = [a[0], a[1]]; };
  H.ZapAddCritRateForTargetedDebuffEnenmy = function (run, w, a) { if (w) w.f.critVsBurn = (w.f.critVsBurn || 0) + (+a[0] || 0); };
  H.ZapSummonRadiationOrbWhenKeepTarget = function (run, w, a) { if (w) w.f.zapOrb = [+a[0] || 1, +a[1] || 0.3]; };
  H.OnHitOverloadSplitChain = function (run, w, a) { if (w) w.f.chainAdd = (w.f.chainAdd || 0) + 1; };
  H.DoubleDmgToMainTarget = function (run, w) { if (w) w.f.zapMain = true; };
  // 表里没有写效果函数、只有文字描述的卡
  GT.CARD_FX = {
    1001191: function (run, w) { if (w) w.f.sprinklerParty = true; },          // 榴弹：爆炸后 50% 几率放出一圈喷射弹
    1000624: function (run, w) { if (w) w.f.stunChance = [0.1, 1]; }            // 战斗机：命中 10% 几率眩晕 1 秒
  };

  // 机枪/战斗机定时召唤
  var _origUpd = Weapon.prototype.update;
  Weapon.prototype.update = function (dt) {
    if (this.f.miniByTime) { this.miniT -= dt; if (this.miniT <= 0) { this.miniT = this.f.miniByTime[1]; var o = this.origin(); for (var i = 0; i < this.f.miniByTime[0]; i++) launchJet(this.run, this, o.x, o.y, this.f.miniByTime[2], i, true); } }
    _origUpd.call(this, dt);
  };

  GT.Run.prototype.cardIdOfSkill = function (sid) {
    for (var i = 0; i < GT.D.cards.length; i++) { var c = GT.D.cards[i]; if (c.s === sid && c.sub === 0) return c.id; }
    return 0;
  };

  // ================= 研究效果（局外 -> 局内）=================
  GT.applyResearch = function (run, w, baseSid) {
    var sid = baseSid || w.sid, D = GT.D, lv = (run.meta.research || {})[sid] || 0;
    var T = D.tech[String(sid)];
    if (!T || lv <= 0) return;
    var row = T.lv[Math.min(lv, T.lv.length) - 1];
    if (row && row[1]) w.coef = row[1];
    for (var i = 0; i < Math.min(lv, T.lv.length); i++) {
      var fx = T.lv[i][4];
      for (var j = 0; j < fx.length; j++) {
        var te = D.techfx[String(fx[j])];
        if (te) GT.applyTechFx(run, w, te.e);
      }
    }
  };
  GT.applyTechFx = function (run, w, eff) {
    var calls = GT.parseCalls(eff);
    for (var i = 0; i < calls.length; i++) {
      var fn = calls[i].fn, a = GT.parseArgs(calls[i].raw, w);
      switch (fn) {
        case 'EnableOption': run.unlocked[a[0]] = true; break;
        case 'ReplaceOption': run.unlocked[a[1]] = true; run.replaced = run.replaced || {}; run.replaced[a[0]] = true; break;
        case 'ChgAttackStats':
          if (a[0] === 'skillRadiusBonus') w.m.size += a[1];
          else if (a[0] === 'durationBase') w.m.dur += a[1];
          else if (a[0] === 'attackCount') w.m.count += a[1] / (w.base === 10015 ? 1 : 1);
          else if (a[0] === 'penetratedCount') w.m.pen += a[1];
          break;
        case 'ChgAttackProperty':
          if (a[0] === 'vulnerableTime') w.params.vulnerableTime = (w.params.vulnerableTime || 1) + a[1];
          else if (a[0] === 'chargePerShoot') w.f.chargeSpeed = (w.f.chargeSpeed || 1) * 2;
          else w.params[a[0]] = (w.params[a[0]] || 0) + a[1];
          break;
        case 'ApplySkillEffect':
          var inner = calls[i].raw.match(/"(.*)"/); if (inner) GT.applyTechFx(run, w, inner[1]);
          break;
        case 'AddSkillDmg': w.m.dmg += a[0] / 100; break;
        case 'DoubleCountAddCD': if (!w.f.doubleCount) w.cdAdd = (w.cdAdd || 0) + (+a[0] || 0); w.f.doubleCount = true; break;
        case 'JetAddAtkSpeed': w.m.atkspd += a[0] / 100; break;
        case 'EMPDecreaseRate': w.f.antiDec = (w.f.antiDec || 0) + a[0]; break;
        case 'AddExtraCritRate': w.m.crit += a[0]; break;
        case 'BallLightningSplit': w.f.orbNoShrink = true; break;
        case 'AddRange': w.f.rangeAdd = (w.f.rangeAdd || 0) + a[0]; break;
        case 'ZapCanSlow': w.f.zapSlow = [a[0], a[1]]; break;
        // 芯片里 ApplySkillEffect 套的效果
        case 'CdAndDmg': w.cdMul *= 1 + a[0] / 100; w.m.dmg += a[1] / 100; break;
        case 'AddBulletAndDmg': w.m.count += 1; w.m.dmg += a[0] / 100; break;
        case 'AddPierceAndDmg': w.m.pen += (w.base === 10012 ? 2 : 1); w.m.dmg += a[0] / 100; break;
        case 'DurationAndDmg': w.m.dur += 3; w.m.dmg += a[0] / 100; break;
        case 'AddShotgunAndDmg': w.f.fireCount = (w.f.fireCount || 0) + 1; w.m.dmg += a[0] / 100; break;
        case 'ChainAndDmg': w.f.chainAdd = (w.f.chainAdd || 0) + 1; w.m.dmg += a[0] / 100; break;
        case 'JetAddSpeed': w.f.jetSpeed = (w.f.jetSpeed || 0) + a[0] / 100; break;
        case 'JetFlow': w.f.bhJet = [Math.max(1, +a[0] || 4), +a[1] || 200]; break;
        case 'HenShinAutocannon': w.f.chargeExplode = { p: 1, r: 0.6, dmg: (+a[1] || 40) / 100 }; break;
        case 'AddShotgunBulletAndDmg': w.m.count += 8; w.m.dmg += a[0] / 100; break;
        case 'DropBombHit': w.f.cdOnHit = [a[0], a[1]]; break;
        case 'RotateLaser': w.f.rotLaser = [Math.max(1, +a[0] || 100), +a[1] || 1]; break;
        case 'EMPRadiusAndVulnerable': w.m.range += a[0] / 100; w.params.vulnerablePercent = (w.params.vulnerablePercent || 0.3) + a[1] / 100; break;
        case 'ShotgunHitAndFire': w.f.hitFire = [Math.max(1, +a[0] || 100), +a[1] || 2]; break;
        case 'RiflePerHitExtend': w.f.hitExtend = [+a[0] || 2.5, Math.max(1, +a[1] || 2)]; break;
        case 'RadiationBlast': w.m.dur += a[0]; break;
        case 'RampageKill': w.m.dur += a[0] * a[1]; break;
      }
    }
    w.recalc();
  };

  // ================= 塔的被动（芯片词条）=================
  GT.applyTowerBuffs = function (run, list) {
    for (var i = 0; i < list.length; i++) {
      var b = list[i], a = (b.a || []).map(function (x) { if (typeof x === 'number' || typeof x === 'boolean') return x; var m = /-?[\d.]+/.exec(String(x)); return m ? parseFloat(m[0]) : x; });
      switch (b.n) {
        case 'AddDamageForHighHPEnemy': run.tbHighHp = (run.tbHighHp || 0) + a[0]; break;
        case 'AddDamageForFarEnemy': run.tbFar = (run.tbFar || 0) + a[0]; break;
        case 'AddDamageBelowHP': run.tbLowHp = (run.tbLowHp || 0) + (+a[1] || 0); break;
        case 'LowerHPGreaterATK': run.tbLowerHp = (run.tbLowerHp || 0) + (+a[0] || 0) / 1000; break;
        case 'AddAtkForFirstMinute': var fm = typeof a[0] === 'number' ? a[0] : parseFloat((/attackBonus\s*=\s*([\d.]+)/.exec(String(a[0])) || [0, 0.2])[1]); run.tbFirstMin = (run.tbFirstMin || 0) + (fm || 0.2); break;
        case 'AddCritRateForDebuffEnenmy': run.tbCritDebuff = (run.tbCritDebuff || 0) + a[0]; break;
        case 'DamageVaries': run.tbVaries = Math.max(run.tbVaries || 0, a[0]); break;
        case 'ResistIgnore': run.tbResistIgnore = Math.min(1, (run.tbResistIgnore || 0) + a[0] / 100); break;
        case 'AddDamageForEnemyOnCrit': run.tbCritExtra = [a[0], a[1]]; break;
        case 'AddDamageForDebuffEnemy': run.tbDebuffExtra = [a[0], a[1]]; break;
        case 'GainPowerAndInvincibleBlowHP': run.tbLowHpBurst = { th: a[0], cd: a[1], dur: a[2], inv: a[4] }; break;
        case 'ImmuneToDamageNTimes': run.tower.immuneN += a[0]; break;
        case 'SlowEnhance': run.tbSlowDur = (run.tbSlowDur || 0) + a[0]; break;
        case 'BurnEnhance': run.tbBurnBonus = (run.tbBurnBonus || 0) + a[0]; break;
        case 'VulnerableEnhance': run.tbVulnBonus = (run.tbVulnBonus || 0) + a[0]; break;
        case 'DecayEnhance': run.tbDecayStack = (run.tbDecayStack || 0) + a[0]; run.tbDecayBonus = (run.tbDecayBonus || 0) + (a[1] || 0); break;
        case 'OverloadEnhance': run.tbOverDur = (run.tbOverDur || 0) + a[0]; break;
        case 'FragileEnhance': run.tbFragStack = (run.tbFragStack || 0) + a[0]; run.tbFragBonus = (run.tbFragBonus || 0) + (a[1] || 0); break;
        case 'GainPowerOnHurt': run.tbHurtCd = { step: a[0], p: a[1] / 100, dur: a[2], acc: 0 }; break;
        case 'GetInvincibleBlowHP': run.tbLowHpInv = { th: a[0], dur: a[1] }; break;
        case 'RecoverOnKill': run.tbRecover = [a[0], a[1]]; break;
        case 'AddCritRateForHighHpEnemy': run.tbCritHigh = (run.tbCritHigh || 0) + a[1]; break;
        case 'PlaySkillOnHurt': run.tbHurtSkill = { step: a[0], sid: a[1], n: a[2], acc: 0 }; break;
        case 'AddDmgBonusOnSkillTotal': run.tbPerSkill = (run.tbPerSkill || 0) + a[0] / 100; break;
        case 'RepleNormalEnemyOnHit': run.tbRepel = [Math.max(run.tbRepel ? run.tbRepel[0] : 0, +a[0] || 0), +a[1] || 0.9]; break;
      }
    }
    run.tbAtkBonus = 0;
  };
  GT.tickTowerBuffs = function (run, dt) {
    var bonus = 0;
    if (run.tbFirstMin && run.t < 60) bonus += run.tbFirstMin;
    if (run.tbPerSkill) bonus += run.tbPerSkill * run.wlist.length;
    if (run.tbLowerHp) bonus += Math.floor(Math.max(0, 1 - run.tower.hp / run.tower.maxHp) * 10) * run.tbLowerHp;
    run.tbAtkBonus = bonus;
    if (run.tbCd > 0) run.tbCd -= dt;
  };
  GT.onTowerHurt = function (run, pct, before) {
    var tw = run.tower;
    var frac = tw.hp / tw.maxHp, prev = before / tw.maxHp;
    if (!(pct >= 0) || !isFinite(pct)) pct = 1;
    if (pct > 1) pct = 1;
    if (run.tbLowHpBurst && !run.tbLowHpBurst.used && frac * 100 < run.tbLowHpBurst.th) { run.tbLowHpBurst.used = true; run.tbCd = run.tbLowHpBurst.dur; run.tbCdP = run.tbLowHpBurst.cd / 100; if (run.tbLowHpBurst.inv) tw.inv = run.tbLowHpBurst.dur; }
    if (run.tbLowHpInv && !run.tbLowHpInv.used && frac * 100 < run.tbLowHpInv.th) { run.tbLowHpInv.used = true; tw.inv = run.tbLowHpInv.dur; }
    if (run.tbHurtCd) { run.tbHurtCd.acc += pct * 100; if (run.tbHurtCd.acc >= (run.tbHurtCd.step || 1)) { run.tbHurtCd.acc = 0; run.tbCd = run.tbHurtCd.dur; run.tbCdP = run.tbHurtCd.p; } }
    if (run.tbHurtSkill) {
      run.tbHurtSkill.acc += pct * 100;
      var hsStep = Math.max(1, run.tbHurtSkill.step || 0), hsN = 0;
      while (run.tbHurtSkill.acc >= hsStep && hsN++ < 3) {
        run.tbHurtSkill.acc -= hsStep;
        var bw = run.weapons[10007]; if (!bw) { bw = run._bhw = run._bhw || new Weapon(run, 10007, false); }
        for (var i = 0; i < Math.min(5, run.tbHurtSkill.n || 1); i++) { var t = run.randomEnemy(true); if (t) spawnBH(run, bw, t.x, t.y, 1, 0); }
      }
      if (run.tbHurtSkill.acc > hsStep) run.tbHurtSkill.acc = hsStep;
    }
  };
})(GT);
