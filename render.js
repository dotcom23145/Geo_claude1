/* 画面渲染（canvas）：纯色扁平，炮塔在正中，敌人是青色的简单图形 */
(function (GT) {
  'use strict';
  var C = GT.C;
  var R = GT.Render = {};
  var ENEMY = '#62ffff', ENEMY_FILL = '#a5f6ff', WHITE = '#ffffff', GOLD = '#ffd23f';
  var THEME = R.THEME = { inner: '#a8414f', mid: '#7a2b36', outer: '#4a1d25', ring: 'rgba(255,205,210,0.30)', disc: '#3a2a2d', discRim: '#2b1f22' };
  R.wcol = function () { return WHITE; };
  GT.enemyColor = function (e) { return (e.bonus || e.coin) ? GOLD : ENEMY; };

  R.setup = function (canvas) {
    R.cv = canvas; R.ctx = canvas.getContext('2d');
    R.resize();
  };
  R.resize = function () {
    var cv = R.cv; if (!cv) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    R.dpr = dpr; R.W = w; R.H = h;
    // 屏幕宽 = 20 格；很宽的屏幕（平板 / 电脑）按高度来，保证上下至少看得到 16 格
    R.s = R.s0 = Math.min(w / 20, h / 32);
    R.cx = w / 2; R.cy = h / 2;
    // 场地边界 = 屏幕边缘（子弹反弹、远程怪停下的位置都用它）
    C.XMAX = Math.max(8, Math.min(16, w / 2 / R.s0)); C.XMIN = -C.XMAX;
    C.YMAX = Math.max(14, Math.min(24, h / 2 / R.s0)); C.YMIN = -C.YMAX;
    // 背景只画一次
    var bg = R.bg || (R.bg = document.createElement('canvas'));
    bg.width = cv.width; bg.height = cv.height;
    var b = bg.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0);
    var rad = Math.sqrt(w * w + h * h) / 2;
    var g = b.createRadialGradient(R.cx, R.cy, 0, R.cx, R.cy, rad);
    g.addColorStop(0, THEME.inner); g.addColorStop(0.45, THEME.mid); g.addColorStop(1, THEME.outer);
    b.fillStyle = g; b.fillRect(0, 0, w, h);
    b.globalAlpha = 0.018; b.fillStyle = '#ffffff';
    for (var i = 0; i < 28; i++) { var a0 = i * Math.PI * 2 / 28, a1 = a0 + Math.PI / 28; b.beginPath(); b.moveTo(R.cx, R.cy); b.lineTo(R.cx + Math.cos(a0) * rad, R.cy + Math.sin(a0) * rad); b.lineTo(R.cx + Math.cos(a1) * rad, R.cy + Math.sin(a1) * rad); b.closePath(); b.fill(); }
    b.globalAlpha = 1;
  };
  function X(x) { return R.cx + x * R.s; }
  function Y(y) { return R.cy - y * R.s; }
  R.X = X; R.Y = Y;
  // 屏幕上的点 -> 场地坐标（按住瞄准用）
  R.toWorld = function (px, py) { return { x: (px - R.cx) / R.s, y: (R.cy - py) / R.s }; };

  function poly(ctx, x, y, r, n, rot) {
    ctx.beginPath();
    if (!n) { ctx.arc(x, y, r, 0, Math.PI * 2); return; }
    var k = n === 4 ? 1.25 : n === 3 ? 1.35 : 1.08;   // 让方块 / 三角看起来和圆差不多大
    for (var i = 0; i < n; i++) { var a = rot + i * Math.PI * 2 / n; var px = x + Math.cos(a) * r * k, py = y + Math.sin(a) * r * k; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.closePath();
  }
  function dashedRing(ctx, x, y, r, lw, dash, gap, color, phase) {
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash([dash, gap]); ctx.lineDashOffset = phase || 0;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  // 沿速度方向的细长条（子弹）
  function streak(ctx, bx, by, vx, vy, len, wd) {
    var l = Math.sqrt(vx * vx + vy * vy) || 1, ux = vx / l, uy = -vy / l;
    ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - ux * len, by - uy * len); ctx.stroke();
  }
  // 两头尖的菱形弹
  function dart(ctx, bx, by, vx, vy, len, wd) {
    var l = Math.sqrt(vx * vx + vy * vy) || 1, ux = vx / l, uy = -vy / l, nx = -uy, ny = ux;
    ctx.beginPath();
    ctx.moveTo(bx + ux * len * 0.35, by + uy * len * 0.35);
    ctx.lineTo(bx + nx * wd, by + ny * wd);
    ctx.lineTo(bx - ux * len * 0.65, by - uy * len * 0.65);
    ctx.lineTo(bx - nx * wd, by - ny * wd);
    ctx.closePath(); ctx.fill();
  }

  var DOTS = []; for (var di = 0; di < 14; di++) DOTS.push([(di * 0.618034) % 1, (di * 0.381966 + 0.13) % 1, 5 + (di * 7) % 9, 0.4 + (di % 5) * 0.15]);

  R.draw = function (run, opts) {
    var ctx = R.ctx, dpr = R.dpr;
    if (!ctx || !R.W) return;
    R.s = R.s0 / (run && run.viewZoom ? run.viewZoom() : 1);   // “鹰眼视野 / 隧道视觉”会缩放画面
    var s = R.s, W = R.W, H = R.H;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (R.bg) ctx.drawImage(R.bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    var now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    // 飘着的小光点
    ctx.fillStyle = '#ff8a9a';
    for (var d0 = 0; d0 < DOTS.length; d0++) {
      var dd = DOTS[d0];
      ctx.globalAlpha = 0.05 + 0.03 * Math.sin(now * dd[3] + d0);
      ctx.beginPath(); ctx.arc(((dd[0] + now * 0.004 * dd[3]) % 1) * W, ((dd[1] + now * 0.006 * dd[3]) % 1) * H, dd[2], 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (!run) return;
    var t = run.t, tx = X(0), ty = Y(0);
    var mg = run.weapons[10010];

    // 射程圈
    if (mg) dashedRing(ctx, tx, ty, mg.st.range * C.RANGE_K * run.viewZoom() * s, Math.max(2, 0.13 * s), 1.0 * s, 1.5 * s, THEME.ring);
    var spk = run.weapons[10012];
    if (spk) dashedRing(ctx, tx, ty, spk.st.range * C.RANGE_K * s, Math.max(1, 0.05 * s), 0.55 * s, 0.9 * s, 'rgba(255,205,210,0.22)');
    var sg = run.weapons[10015];
    if (sg) dashedRing(ctx, tx, ty, sg.st.range * C.RANGE_K * s, Math.max(1, 0.05 * s), 0.3 * s, 1.2 * s, 'rgba(255,205,210,0.16)');

    // 范围效果
    for (var i = 0; i < run.areas.length; i++) {
      var a = run.areas[i];
      if (a.k === 'bh') {
        var rr = a.r * s, al = Math.min(1, a.life * 2, (a.life0 - a.life + 0.2) * 3);
        ctx.globalAlpha = al * 0.85; ctx.fillStyle = '#1d1014';
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr, 0, 7); ctx.fill();
        ctx.globalAlpha = al; ctx.strokeStyle = WHITE; ctx.lineWidth = Math.max(1.5, 0.06 * s);
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr * 1.12, t * 3, t * 3 + 4.2); ctx.stroke();
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr * 0.6, -t * 4, -t * 4 + 3.2); ctx.stroke();
        if (a.merged) { ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr * 1.3, t * 2, t * 2 + 2); ctx.stroke(); }
        ctx.globalAlpha = 1;
      } else if (a.k === 'fire') {
        ctx.globalAlpha = Math.min(0.3, a.life * 0.6);
        ctx.fillStyle = '#ffc9a0'; ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), a.r * s, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      } else if (a.k === 'emp' && a.t >= 0) {
        ctx.strokeStyle = WHITE; ctx.lineWidth = Math.max(2, 0.1 * s); ctx.globalAlpha = 0.8 * Math.max(0.25, a.factor);
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), Math.max(1, a.r * s), 0, 7); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    // 敌人
    var es = run.enemies, lwThin = Math.max(1.5, 0.07 * s), lwThick = Math.max(3, 0.15 * s);
    for (var k = 0; k < es.length; k++) {
      var e = es[k]; if (!e.alive) continue;
      var ex = X(e.x), ey = Y(e.y), er = e.r * s;
      if (ey < -40 || ey > H + 40 || ex < -40 || ex > W + 40) continue;
      var col = e.flash > 0 ? WHITE : ((e.bonus || e.coin) ? GOLD : ENEMY);
      ctx.globalAlpha = e.ph ? 0.25 : 1;
      var rot = e.shape === 3 ? Math.atan2(-(0 - e.y), 0 - e.x) : (e.id * 0.7 + e.t * (e.shape === 4 ? 0.5 : 0.3));
      if (e.shape === 3) rot = Math.atan2(e.y, -e.x);     // 三角形尖头朝着塔
      var whole = /Whole|whole/.test(e.key) || e.boss, thick = /Thick|thick|Elite|elite/.test(e.key);
      poly(ctx, ex, ey, er, e.shape, rot);
      if (whole) { ctx.fillStyle = e.flash > 0 ? WHITE : ((e.bonus || e.coin) ? GOLD : ENEMY_FILL); ctx.fill(); }
      else { ctx.strokeStyle = col; ctx.lineWidth = thick ? lwThick : lwThin; ctx.stroke(); }
      if (e.boss) { ctx.strokeStyle = e.flash > 0 ? WHITE : ENEMY; ctx.lineWidth = lwThick; poly(ctx, ex, ey, er * 1.22, e.shape, rot); ctx.stroke(); }
      if (e.caster || e.laserer || e.healer || e.exploder || e.splitter || e.barrier) {   // 特殊怪：中间多一个小标记
        ctx.fillStyle = col;
        if (e.healer) { ctx.fillRect(ex - er * 0.45, ey - er * 0.12, er * 0.9, er * 0.24); ctx.fillRect(ex - er * 0.12, ey - er * 0.45, er * 0.24, er * 0.9); }
        else if (e.exploder) { poly(ctx, ex, ey, er * 0.4, 3, t * 3); ctx.fill(); }
        else if (e.splitter) { ctx.fillRect(ex - er * 0.5, ey - er * 0.08, er, er * 0.16); }
        else { ctx.beginPath(); ctx.arc(ex, ey, er * 0.3, 0, 7); ctx.fill(); }
      }
      if (e.shield > 0) { ctx.strokeStyle = WHITE; ctx.lineWidth = 1.2; for (var sh = 0; sh < e.shield; sh++) { ctx.beginPath(); ctx.arc(ex, ey, er * 1.3 + 3 + sh * 3, 0, 7); ctx.stroke(); } }
      if (e.prot) { ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(ex, ey, er * 1.3 + 2, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      // 减益：很小的记号，不抢画面
      if (e.db.stun > 0) { ctx.strokeStyle = WHITE; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(ex, ey - er * 1.5 - 4, 3, now * 8, now * 8 + 4.5); ctx.stroke(); }
      if (e.db.burn.length) { ctx.fillStyle = '#ffb37a'; ctx.beginPath(); ctx.arc(ex + er, ey - er, 2.2, 0, 7); ctx.fill(); }
      if (e.db.decay > 0) { ctx.fillStyle = '#c9ff9a'; ctx.beginPath(); ctx.arc(ex - er, ey - er, 2.2, 0, 7); ctx.fill(); }
      if (e.db.vuln > 0 || e.db.fragS > 0) { ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(ex, ey + er * 1.2 + 3, 2, 0, 7); ctx.fill(); }
      if (e.charging > 0) { ctx.strokeStyle = 'rgba(98,255,255,' + (1 - e.charging) + ')'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(tx, ty); ctx.stroke(); }
      if ((e.boss || e.size >= 4) && e.hp < e.maxHp) {
        var bw = Math.max(er * 2.4, 34), bh = e.boss ? 5 : 3;
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(ex - bw / 2, ey - er * 1.4 - 10, bw, bh);
        ctx.fillStyle = WHITE; ctx.fillRect(ex - bw / 2, ey - er * 1.4 - 10, bw * Math.max(0, e.hp / e.maxHp), bh);
      }
      ctx.globalAlpha = 1;
    }

    // 特效（死亡的小圈、火花、爆炸）
    for (var fi = 0; fi < run.fx.length; fi++) {
      var p = run.fx[fi];
      if (p.k === 'spark') { ctx.fillStyle = WHITE; ctx.globalAlpha = Math.min(0.9, p.life * 3); ctx.fillRect(X(p.x) - 1.5, Y(p.y) - 1.5, 3, 3); }
      else if (p.k === 'pop' || p.k === 'ring') { ctx.strokeStyle = WHITE; ctx.globalAlpha = Math.min(0.9, p.life * 3); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(1, (p.r * (1.6 - p.life * 2)) * s), 0, 7); ctx.stroke(); }
      else if (p.k === 'boom') { ctx.fillStyle = WHITE; ctx.globalAlpha = Math.min(0.32, p.life * 1.4); ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(1, p.r * s * (1.2 - p.life)), 0, 7); ctx.fill(); }
      else if (p.k === 'eline') { ctx.strokeStyle = ENEMY; ctx.globalAlpha = Math.min(1, p.life * 4); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(p.x2), Y(p.y2)); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;

    // 子弹
    var sh2 = run.shots;
    ctx.fillStyle = WHITE; ctx.strokeStyle = WHITE; ctx.lineCap = 'round';
    for (var q = 0; q < sh2.length; q++) {
      var b = sh2[q], bx = X(b.x), by = Y(b.y);
      if (bx < -60 || bx > W + 60 || by < -60 || by > H + 60) continue;
      if (b.k === 'jet') {
        var ang = Math.atan2(-b.vy, b.vx), jr = b.r * s * 1.5;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(ang);
        ctx.fillStyle = WHITE;
        ctx.beginPath(); ctx.moveTo(jr, 0); ctx.lineTo(-jr * 0.8, jr * 0.7); ctx.lineTo(-jr * 0.35, 0); ctx.lineTo(-jr * 0.8, -jr * 0.7); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 0.25; ctx.fillRect(-jr * 2.6, -jr * 0.12, jr * 1.8, jr * 0.24); ctx.globalAlpha = 1;
        ctx.restore();
        continue;
      }
      if (b.k === 'orb') {
        var orr = b.r * s;
        ctx.globalAlpha = 0.22; ctx.fillStyle = '#dfffc0'; ctx.beginPath(); ctx.arc(bx, by, orr * 1.7, 0, 7); ctx.fill();
        ctx.globalAlpha = 1; ctx.fillStyle = '#efffe0'; ctx.beginPath(); ctx.arc(bx, by, orr, 0, 7); ctx.fill();
        ctx.fillStyle = WHITE;
        continue;
      }
      if (b.k === 'grenade') {
        var f = b.tl / b.tt, hgt = Math.sin(f * Math.PI);
        var gx2 = X(b.sx + (b.tx - b.sx) * f), gy2 = Y(b.sy + (b.ty - b.sy) * f);
        ctx.globalAlpha = 0.25; ctx.beginPath(); ctx.arc(X(b.tx), Y(b.ty), 0.25 * s, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(gx2, gy2, (0.16 + hgt * 0.16) * s * (b.scale || 1), 0, 7); ctx.fill();
        continue;
      }
      var br = Math.max(1.2, b.r * s);
      ctx.strokeStyle = b.color || WHITE; ctx.fillStyle = b.color || WHITE;
      if (b.k === 'rifle') { streak(ctx, bx, by, b.vx, b.vy, 2.6 * s, Math.max(2.5, br * 1.4)); }
      else if (b.k === 'sprink') { dart(ctx, bx, by, b.vx, b.vy, Math.max(0.9, b.r * 9) * s, Math.max(2.5, br * 1.9)); }
      else if (b.k === 'pellet') { streak(ctx, bx, by, b.vx, b.vy, 0.45 * s, Math.max(2.5, br * 1.6)); }
      else { dart(ctx, bx, by, b.vx, b.vy, (b.super ? 2.2 : 1.6) * s, Math.max(2.2, br * (b.charged ? 2.2 : 1.5))); }   // 机枪：原版那种两头尖的长针
    }
    ctx.lineCap = 'butt'; ctx.fillStyle = WHITE; ctx.strokeStyle = WHITE;

    // 光束
    for (var bi = 0; bi < run.beams.length; bi++) {
      var bm = run.beams[bi], segs = bm.segs || [[bm.x1, bm.y1, bm.x2, bm.y2]];
      var al2 = Math.max(0, Math.min(1, bm.life / (bm.life0 || 0.3) * 1.4));
      for (var sgi = 0; sgi < segs.length; sgi++) {
        var sgm = segs[sgi];
        ctx.beginPath(); ctx.moveTo(X(sgm[0]), Y(sgm[1]));
        if (bm.zap) {
          var zx = sgm[2] - sgm[0], zy = sgm[3] - sgm[1], zl = Math.sqrt(zx * zx + zy * zy) || 1, zn = Math.max(2, Math.round(zl / 0.8));
          for (var zi = 1; zi < zn; zi++) { var zf = zi / zn, jit = (Math.sin(zi * 12.9898 + bm.t * 97 + bi) * 0.5) * 0.35; ctx.lineTo(X(sgm[0] + zx * zf - zy / zl * jit), Y(sgm[1] + zy * zf + zx / zl * jit)); }
          ctx.lineTo(X(sgm[2]), Y(sgm[3]));
          ctx.globalAlpha = al2; ctx.strokeStyle = WHITE; ctx.lineWidth = Math.max(1.5, 0.07 * s); ctx.stroke();
          continue;
        }
        if (bm.curved) { var mx = (sgm[0] + sgm[2]) / 2 + Math.sin(bm.t * 20) * 0.6, my = (sgm[1] + sgm[3]) / 2; ctx.quadraticCurveTo(X(mx), Y(my), X(sgm[2]), Y(sgm[3])); }
        else ctx.lineTo(X(sgm[2]), Y(sgm[3]));
        ctx.globalAlpha = al2 * 0.25; ctx.strokeStyle = '#ffd9de'; ctx.lineWidth = Math.max(4, Math.min(22, bm.wd * s * 2.2)); ctx.stroke();
        ctx.globalAlpha = al2; ctx.strokeStyle = WHITE; ctx.lineWidth = Math.max(1.5, Math.min(7, bm.wd * s * 0.7)); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // 敌方子弹
    ctx.fillStyle = ENEMY;
    for (var eb = 0; eb < run.ebullets.length; eb++) { var o = run.ebullets[eb]; ctx.beginPath(); ctx.arc(X(o.x), Y(o.y), Math.max(3, o.r * s), 0, 7); ctx.fill(); }

    // 按住瞄准：一条细线和一个准星
    if (run.input && run.input.down) {
      var ix = X(run.input.x), iy = Y(run.input.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(ix, iy); ctx.stroke();
      ctx.strokeStyle = WHITE; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ix, iy, 0.55 * s, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(ix, iy, 0.12 * s, 0, 7); ctx.fill();
    }

    // 无人机
    for (var d = 0; d < run.drones.length; d++) {
      var dw = run.drones[d];
      ctx.fillStyle = WHITE; poly(ctx, X(dw.ox), Y(dw.oy), 0.26 * s, 3, t * 2 + d); ctx.fill();
    }

    // 炮塔
    var tw = run.tower, discR = 1.34 * s;
    ctx.fillStyle = THEME.discRim; ctx.beginPath(); ctx.arc(tx, ty, discR, 0, 7); ctx.fill();
    ctx.fillStyle = tw.flash > 0 ? '#6a3038' : THEME.disc; ctx.beginPath(); ctx.arc(tx, ty, discR * 0.86, 0, 7); ctx.fill();
    // 喷射枪转盘
    if (spk) { ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1.5, 0.07 * s); for (var si = 0; si < spk.st.count; si++) { var sa = spk.ang + si * Math.PI * 2 / spk.st.count; ctx.beginPath(); ctx.moveTo(tx + Math.cos(sa) * discR * 0.5, ty - Math.sin(sa) * discR * 0.5); ctx.lineTo(tx + Math.cos(sa) * discR * 0.84, ty - Math.sin(sa) * discR * 0.84); ctx.stroke(); } }
    // 充能圈
    if (mg) {
      var frac = mg.charged > 0 ? mg.charged / (mg.chargedMax || 3) : mg.charge / 100, ready = mg.chargeReady && mg.charged <= 0;
      if (frac > 0.005) {
        ctx.strokeStyle = mg.charged > 0 ? '#ffe9a8' : (ready ? (Math.sin(now * 9) > 0 ? WHITE : '#ffc8c5') : '#ffc8c5');
        ctx.lineWidth = Math.max(2.5, 0.16 * s);
        ctx.beginPath(); ctx.arc(tx, ty, discR * 0.94, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, frac)); ctx.stroke();
      }
    }
    // 机枪（装弹时缩成一小条）
    var ang2 = mg ? mg.ang : Math.PI / 2;
    ctx.save(); ctx.translate(tx, ty); ctx.rotate(Math.PI / 2 - ang2);
    ctx.fillStyle = tw.inv > 0 ? '#ffe9a8' : WHITE;
    var u = discR / 1.34 * 0.5;   // 半格
    if (mg && mg.reload > 0) { ctx.fillRect(-u * 0.75, -u * 0.25, u * 1.5, u * 0.5); }
    else {
      rrect(ctx, -u * 1.05, -u * 0.1, u * 2.1, u * 1.25, u * 0.22); ctx.fill();          // 机身
      for (var bi2 = -1; bi2 <= 1; bi2++) ctx.fillRect(bi2 * u * 0.42 - u * 0.11, -u * 2.9, u * 0.22, u * 2.9);   // 三根枪管
      ctx.fillRect(-u * 0.72, -u * 2.75, u * 1.44, u * 0.24); ctx.fillRect(-u * 0.72, -u * 2.25, u * 1.44, u * 0.24);  // 两道箍
    }
    ctx.restore();

    // 伤害数字
    if (!opts || opts.dmgText !== false) {
      ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      for (var ti = 0; ti < run.texts.length; ti++) {
        var tt = run.texts[ti];
        ctx.globalAlpha = Math.min(1, tt.life * 3);
        var fs = Math.max(tt.d ? 15 : 12, (tt.big ? 0.78 : 0.6) * s * (tt.d ? 1 : 0.8));
        ctx.font = 'italic 900 ' + fs + 'px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.lineWidth = Math.max(2, fs * 0.22); ctx.strokeStyle = 'rgba(60,20,26,0.9)';
        var txt = tt.d ? '-' + tt.s : tt.s;   // 伤害数字前面带减号，和原版一样
        ctx.strokeText(txt, X(tt.x), Y(tt.y));
        ctx.fillStyle = tt.color === '#ffd23f' ? '#ffe27a' : WHITE; ctx.fillText(txt, X(tt.x), Y(tt.y));
      }
      ctx.globalAlpha = 1;
    }
  };
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  // 小图标：武器（白色简笔）
  R.icon = function (sid, size, color) {
    var cv = document.createElement('canvas'); var dpr = 2;
    cv.width = cv.height = size * dpr; cv.style.width = cv.style.height = size + 'px';
    var c = cv.getContext('2d'); c.scale(dpr, dpr);
    var col = color || WHITE, m = size / 2, base = GT.DRONE_OF[sid] || sid, i, a;
    c.strokeStyle = col; c.fillStyle = col; c.lineWidth = Math.max(2, size * 0.07); c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath();
    switch (base) {
      case 10010:   // 机枪：机身 + 三根枪管
        rrect(c, m - size * 0.26, m + size * 0.06, size * 0.52, size * 0.3, size * 0.05); c.fill();
        for (i = -1; i <= 1; i++) c.fillRect(m + i * size * 0.11 - size * 0.03, m - size * 0.4, size * 0.06, size * 0.5);
        c.fillRect(m - size * 0.18, m - size * 0.36, size * 0.36, size * 0.06); c.fillRect(m - size * 0.18, m - size * 0.22, size * 0.36, size * 0.06);
        break;
      case 10013:   // 激光：一道斜线打在一点上
        c.lineWidth = size * 0.1; c.moveTo(size * 0.82, size * 0.18); c.lineTo(size * 0.36, size * 0.64); c.stroke();
        c.lineWidth = size * 0.045; c.beginPath(); for (i = 0; i < 5; i++) { a = Math.PI * (0.55 + i * 0.2); c.moveTo(size * 0.3, size * 0.7); c.lineTo(size * 0.3 + Math.cos(a) * size * 0.22, size * 0.7 - Math.sin(a) * size * 0.22); } c.stroke();
        break;
      case 10015:   // 霰弹枪：从一点散开
        c.arc(size * 0.76, size * 0.76, size * 0.09, 0, 7); c.fill();
        c.lineWidth = size * 0.06; c.beginPath(); for (i = -1; i <= 1; i++) { a = Math.PI * 1.25 + i * 0.42; c.moveTo(size * 0.66 + Math.cos(a) * size * 0.08, size * 0.66 + Math.sin(a) * size * 0.08); c.lineTo(size * 0.66 + Math.cos(a) * size * 0.56, size * 0.66 + Math.sin(a) * size * 0.56); } c.stroke();
        break;
      case 10014:   // 电磁脉冲：同心虚线圈
        c.lineWidth = size * 0.05; c.setLineDash([size * 0.1, size * 0.06]); c.arc(m, m, size * 0.38, 0, 7); c.stroke();
        c.beginPath(); c.arc(m, m, size * 0.25, 0, 7); c.stroke(); c.setLineDash([]); c.beginPath(); c.arc(m, m, size * 0.11, 0, 7); c.stroke();
        break;
      case 10011:   // 榴弹：带锯齿的圆
        for (i = 0; i < 16; i++) { a = i * Math.PI / 8; var rr2 = size * (i % 2 ? 0.3 : 0.4); if (i) c.lineTo(m + Math.cos(a) * rr2, m + Math.sin(a) * rr2); else c.moveTo(m + rr2, m); } c.closePath(); c.fill();
        c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.arc(m, m, size * 0.12, 0, 7); c.fill(); c.globalCompositeOperation = 'source-over';
        break;
      case 10012:   // 喷射枪：一圈向外的短线
        c.lineWidth = size * 0.05; for (i = 0; i < 14; i++) { a = i * Math.PI * 2 / 14 + 0.2; var r0 = size * (i % 2 ? 0.14 : 0.1); c.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0); c.lineTo(m + Math.cos(a) * size * 0.4, m + Math.sin(a) * size * 0.4); } c.stroke();
        break;
      case 10018:   // 电击枪：闪电
        c.moveTo(m + size * 0.12, size * 0.1); c.lineTo(m - size * 0.2, m + size * 0.04); c.lineTo(m + size * 0.02, m + size * 0.04); c.lineTo(m - size * 0.12, size * 0.9); c.lineTo(m + size * 0.22, m - size * 0.08); c.lineTo(m, m - size * 0.08); c.closePath(); c.fill();
        break;
      case 10006:   // 战斗机
        c.moveTo(m, size * 0.14); c.lineTo(size * 0.86, size * 0.8); c.lineTo(m, size * 0.62); c.lineTo(size * 0.14, size * 0.8); c.closePath(); c.fill();
        break;
      case 10007:   // 黑洞：旋涡
        c.lineWidth = size * 0.07; for (i = 0; i < 3; i++) { c.beginPath(); c.arc(m, m, size * (0.14 + i * 0.12), i * 2.1, i * 2.1 + 3.6); c.stroke(); }
        break;
      case 10017:   // 辐射球
        c.arc(m, m, size * 0.16, 0, 7); c.fill(); c.lineWidth = size * 0.06;
        for (i = 0; i < 3; i++) { c.beginPath(); c.arc(m, m, size * 0.34, i * 2.094 + 0.3, i * 2.094 + 1.6); c.stroke(); }
        break;
      case 10016:   // 步枪：一条长线加准星
        c.lineWidth = size * 0.08; c.moveTo(size * 0.14, size * 0.78); c.lineTo(size * 0.86, size * 0.22); c.stroke();
        c.lineWidth = size * 0.05; c.beginPath(); c.arc(size * 0.62, size * 0.4, size * 0.13, 0, 7); c.stroke();
        break;
      default: c.arc(m, m, size * 0.3, 0, 7); c.stroke();
    }
    return cv;
  };
})(GT);
