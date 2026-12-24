/* 画面渲染（canvas，霓虹几何风） */
(function (GT) {
  'use strict';
  var C = GT.C;
  var R = GT.Render = {};
  var WCOL = R.WCOL = {
    10010: '#9ff3ff', 10013: '#7af7ff', 10015: '#ffe27a', 10014: '#8ab4ff', 10011: '#ffb347', 10012: '#9dff5c',
    10018: '#a8c8ff', 10006: '#ff9f5a', 10007: '#c86bff', 10017: '#b6ff6b', 10016: '#ffffff'
  };
  R.wcol = function (sid) { return WCOL[GT.DRONE_OF[sid] || sid] || '#ffffff'; };
  GT.enemyColor = function (e) {
    if (e.boss) return '#ffd23f';
    if (e.bonus || e.coin) return e.coin ? '#ffd23f' : '#5fe07a';
    if (/Resist/.test(e.key)) return '#ff8ad8';
    if (e.shieldMax) return '#7fe3ff';
    if (e.exploder) return '#ff8a3d';
    if (e.shape === 4) return '#ff5470';
    if (e.shape === 3) return '#ffb02e';
    if (e.splitter || /Splitting/.test(e.key)) return '#b27cff';
    return '#ff4d8d';
  };

  R.setup = function (canvas) {
    R.cv = canvas; R.ctx = canvas.getContext('2d');
    R.resize();
  };
  R.resize = function () {
    var cv = R.cv; if (!cv) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = cv.clientWidth, h = cv.clientHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    R.dpr = dpr; R.W = w; R.H = h;
    var fw = C.XMAX - C.XMIN + 0.4, fh = C.YMAX - C.YMIN + 0.8;
    var topInset = 74, botInset = 54, ah = Math.max(200, h - topInset - botInset);
    R.s = R.s0 = Math.min(w / fw, ah / fh);
    R.cx = w / 2;
    var fieldTop = topInset + Math.max(0, (ah - fh * R.s0) / 2);
    R.cy = fieldTop + (C.YMAX + 0.4) * R.s0;
  };
  function X(x) { return R.cx + x * R.s; }
  function Y(y) { return R.cy - y * R.s; }
  R.X = X; R.Y = Y;

  function poly(ctx, x, y, r, n, rot) {
    ctx.beginPath();
    if (!n) { ctx.arc(x, y, r, 0, Math.PI * 2); return; }
    for (var i = 0; i < n; i++) { var a = rot + i * Math.PI * 2 / n; var px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.closePath();
  }

  R.draw = function (run, opts) {
    var ctx = R.ctx, dpr = R.dpr;
    R.s = R.s0 / (run && run.viewZoom ? run.viewZoom() : 1);   // “鹰眼视野 / 隧道视觉”会缩放画面
    var s = R.s;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 背景
    var g = ctx.createLinearGradient(0, 0, 0, R.H);
    g.addColorStop(0, '#0b0f24'); g.addColorStop(1, '#05060f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, R.W, R.H);
    // 网格
    ctx.strokeStyle = 'rgba(80,110,200,0.07)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (var gx = Math.ceil(C.XMIN); gx <= C.XMAX; gx++) { ctx.moveTo(X(gx), Y(C.YMIN)); ctx.lineTo(X(gx), Y(C.YMAX)); }
    for (var gy = Math.ceil(C.YMIN); gy <= C.YMAX; gy++) { ctx.moveTo(X(C.XMIN), Y(gy)); ctx.lineTo(X(C.XMAX), Y(gy)); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,150,255,0.18)'; ctx.strokeRect(X(C.XMIN), Y(C.YMAX), (C.XMAX - C.XMIN) * s, (C.YMAX - C.YMIN) * s);
    if (!run) return;
    var t = run.t;

    // 范围效果
    for (var i = 0; i < run.areas.length; i++) {
      var a = run.areas[i];
      if (a.k === 'bh') {
        var rr = a.r * s, al = Math.min(1, a.life * 2, (a.life0 - a.life + 0.2) * 3);
        ctx.globalAlpha = al;
        var gr = ctx.createRadialGradient(X(a.x), Y(a.y), 0, X(a.x), Y(a.y), rr * 1.6);
        gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(60,10,90,0.9)'); gr.addColorStop(1, 'rgba(200,107,255,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr * 1.6, 0, 7); ctx.fill();
        ctx.strokeStyle = a.merged ? '#ff7bf0' : '#c86bff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr, t * 3, t * 3 + 4.4); ctx.stroke();
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), rr * 0.6, -t * 4, -t * 4 + 3.5); ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (a.k === 'fire') {
        ctx.globalAlpha = Math.min(0.5, a.life);
        ctx.fillStyle = '#ff6a2b'; ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), a.r * s, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      } else if (a.k === 'emp' && a.t >= 0) {
        ctx.strokeStyle = '#8ab4ff'; ctx.lineWidth = 3; ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), Math.max(1, a.r * s), 0, 7); ctx.stroke();
        ctx.lineWidth = 9; ctx.globalAlpha = 0.18; ctx.stroke(); ctx.globalAlpha = 1;
      }
    }

    // 敌人
    var es = run.enemies;
    for (var k = 0; k < es.length; k++) {
      var e = es[k]; if (!e.alive) continue;
      var ex = X(e.x), ey = Y(e.y), er = e.r * s;
      if (ey < -40 || ey > R.H + 40) continue;
      var col = GT.enemyColor(e);
      ctx.globalAlpha = e.ph ? 0.25 : 1;
      var rot = e.shape === 3 ? -Math.PI / 2 + Math.sin(e.t * 2) * 0.3 : e.shape === 4 ? Math.PI / 4 + e.t * 0.5 : e.t * 0.6;
      poly(ctx, ex, ey, er, e.shape, rot);
      ctx.fillStyle = e.flash > 0 ? '#ffffff' : 'rgba(10,12,30,0.85)'; ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = e.boss ? 3 : Math.max(1.5, er * 0.18); ctx.stroke();
      if (e.size >= 2) { poly(ctx, ex, ey, er * 0.55, e.shape, -rot); ctx.lineWidth = 1.2; ctx.stroke(); }
      if (e.shield > 0) { ctx.strokeStyle = '#7fe3ff'; ctx.lineWidth = 1.5; for (var sh = 0; sh < e.shield; sh++) { ctx.beginPath(); ctx.arc(ex, ey, er + 3 + sh * 3, 0, 7); ctx.stroke(); } }
      if (e.prot) { ctx.strokeStyle = 'rgba(160,120,255,0.6)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(ex, ey, er + 2, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      if (e.db.stun > 0) { ctx.fillStyle = '#ffd23f'; ctx.fillRect(ex - 2, ey - er - 6, 4, 4); }
      if (e.db.slow > 0) { ctx.strokeStyle = '#7fd0ff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ex, ey, er * 0.35, 0, 7); ctx.stroke(); }
      if (e.db.burn.length) { ctx.fillStyle = '#ff8a3d'; ctx.beginPath(); ctx.arc(ex + er * 0.7, ey - er * 0.7, 2.5, 0, 7); ctx.fill(); }
      if (e.db.decay > 0) { ctx.fillStyle = '#9dff5c'; ctx.beginPath(); ctx.arc(ex - er * 0.7, ey - er * 0.7, 2.5, 0, 7); ctx.fill(); }
      if (e.db.vuln > 0) { ctx.fillStyle = '#ff5470'; ctx.beginPath(); ctx.arc(ex, ey + er * 0.9, 2.2, 0, 7); ctx.fill(); }
      if (e.charging > 0) { ctx.strokeStyle = 'rgba(255,77,109,' + (1 - e.charging) + ')'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(X(0), Y(0)); ctx.stroke(); }
      if ((e.boss || e.size >= 4) && e.hp < e.maxHp) {
        var bw = Math.max(er * 2, 30);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(ex - bw / 2, ey - er - 9, bw, 4);
        ctx.fillStyle = e.boss ? '#ffd23f' : '#ff4d8d'; ctx.fillRect(ex - bw / 2, ey - er - 9, bw * Math.max(0, e.hp / e.maxHp), 4);
      }
      ctx.globalAlpha = 1;
    }

    // 子弹
    ctx.globalCompositeOperation = 'lighter';
    var sh2 = run.shots;
    for (var q = 0; q < sh2.length; q++) {
      var b = sh2[q], bx = X(b.x), by = Y(b.y);
      var c = b.color || R.wcol(b.w.sid);
      if (b.k === 'jet') {
        var ang = Math.atan2(-b.vy, b.vx), jr = b.r * s * 1.4;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(ang);
        ctx.fillStyle = b.mini ? '#ffd0a0' : '#ff9f5a';
        ctx.beginPath(); ctx.moveTo(jr, 0); ctx.lineTo(-jr * 0.8, jr * 0.65); ctx.lineTo(-jr * 0.4, 0); ctx.lineTo(-jr * 0.8, -jr * 0.65); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,160,90,0.25)'; ctx.fillRect(-jr * 2.4, -jr * 0.15, jr * 1.6, jr * 0.3);
        ctx.restore();
        continue;
      }
      if (b.k === 'orb') {
        var orr = b.r * s;
        ctx.fillStyle = 'rgba(157,255,92,0.25)'; ctx.beginPath(); ctx.arc(bx, by, orr * 1.8, 0, 7); ctx.fill();
        ctx.fillStyle = '#b6ff6b'; ctx.beginPath(); ctx.arc(bx, by, orr, 0, 7); ctx.fill();
        continue;
      }
      if (b.k === 'grenade') {
        var f = b.tl / b.tt, hgt = Math.sin(f * Math.PI) * 1.6 * Math.min(1, b.tt);
        var gx2 = X(b.sx + (b.tx - b.sx) * f), gy2 = Y(b.sy + (b.ty - b.sy) * f + hgt);
        ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(gx2, gy2, 4 * b.scale, 0, 7); ctx.fill();
        continue;
      }
      var br = Math.max(1.5, b.r * s);
      if (b.k === 'rifle') {
        var l = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
        ctx.strokeStyle = c; ctx.lineWidth = br * 1.2;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - b.vx / l * 22, by + b.vy / l * 22); ctx.stroke();
        continue;
      }
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, 7); ctx.fill();
    }
    // 光束
    for (var bi = 0; bi < run.beams.length; bi++) {
      var bm = run.beams[bi], segs = bm.segs || [[bm.x1, bm.y1, bm.x2, bm.y2]];
      var al2 = Math.max(0, Math.min(1, bm.life / (bm.life0 || 0.3) * 1.4));
      for (var sg = 0; sg < segs.length; sg++) {
        var sgm = segs[sg];
        ctx.globalAlpha = al2 * 0.28; ctx.strokeStyle = bm.color; ctx.lineWidth = Math.max(3, Math.min(18, bm.wd * s * 1.8));
        ctx.beginPath(); ctx.moveTo(X(sgm[0]), Y(sgm[1]));
        if (bm.curved) { var mx = (sgm[0] + sgm[2]) / 2 + Math.sin(bm.t * 20) * 0.6, my = (sgm[1] + sgm[3]) / 2; ctx.quadraticCurveTo(X(mx), Y(my), X(sgm[2]), Y(sgm[3])); }
        else ctx.lineTo(X(sgm[2]), Y(sgm[3]));
        ctx.stroke();
        ctx.globalAlpha = al2; ctx.strokeStyle = bm.zap ? '#e0ecff' : '#ffffff'; ctx.lineWidth = Math.max(1, Math.min(5, bm.wd * s * 0.45));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // 特效
    for (var fi = 0; fi < run.fx.length; fi++) {
      var p = run.fx[fi];
      if (p.k === 'spark') { ctx.fillStyle = p.color; ctx.globalAlpha = Math.min(1, p.life * 3); ctx.fillRect(X(p.x) - 1.5, Y(p.y) - 1.5, 3, 3); }
      else if (p.k === 'pop' || p.k === 'ring') { ctx.strokeStyle = p.color; ctx.globalAlpha = Math.min(1, p.life * 3); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (p.r * (1.6 - p.life * 2)) * s, 0, 7); ctx.stroke(); }
      else if (p.k === 'boom') { ctx.fillStyle = p.color; ctx.globalAlpha = Math.min(0.5, p.life * 2); ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), p.r * s * (1.2 - p.life), 0, 7); ctx.fill(); }
      else if (p.k === 'eline') { ctx.strokeStyle = p.color; ctx.globalAlpha = p.life * 4; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(X(p.x), Y(p.y)); ctx.lineTo(X(p.x2), Y(p.y2)); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // 敌方子弹
    ctx.fillStyle = '#ff4d6d';
    for (var eb = 0; eb < run.ebullets.length; eb++) { var o = run.ebullets[eb]; ctx.beginPath(); ctx.arc(X(o.x), Y(o.y), Math.max(3, o.r * s), 0, 7); ctx.fill(); }

    // 塔
    var tw = run.tower, tx = X(0), ty = Y(0), trr = tw.r * s;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.strokeStyle = tw.flash > 0 ? '#ff4d6d' : (tw.inv > 0 ? '#ffd23f' : '#7fe3ff');
    ctx.fillStyle = '#0e1838'; ctx.lineWidth = 3;
    poly(ctx, 0, 0, trr, 6, Math.PI / 6); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1.5; poly(ctx, 0, 0, trr * 0.62, 6, Math.PI / 6 + t * 0.3); ctx.stroke();
    var mg = run.weapons[10010];
    var ang2 = mg ? mg.ang : Math.PI / 2;
    ctx.rotate(-ang2);
    ctx.fillStyle = mg && mg.charged > 0 ? '#ffd23f' : '#9ff3ff';
    ctx.fillRect(0, -trr * 0.12, trr * 1.05, trr * 0.24);
    ctx.restore();
    // 喷射枪转盘
    var sp = run.weapons[10012];
    if (sp) { ctx.strokeStyle = '#9dff5c'; ctx.lineWidth = 2; for (var si = 0; si < sp.st.count; si++) { var sa = sp.ang + si * Math.PI * 2 / sp.st.count; ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + Math.cos(sa) * trr * 0.85, ty - Math.sin(sa) * trr * 0.85); ctx.stroke(); } }
    // 无人机
    for (var d = 0; d < run.drones.length; d++) {
      var dw = run.drones[d];
      ctx.fillStyle = R.wcol(dw.sid); ctx.strokeStyle = '#0e1838';
      poly(ctx, X(dw.ox), Y(dw.oy), 6, 4, t * 2); ctx.fill();
    }
    // 血条
    var hw = 70, hy = ty + trr + 10;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(tx - hw / 2, hy, hw, 6);
    ctx.fillStyle = tw.hp / tw.maxHp > 0.3 ? '#5fe07a' : '#ff4d6d'; ctx.fillRect(tx - hw / 2, hy, hw * Math.max(0, tw.hp / tw.maxHp), 6);
    if (mg && mg.reload > 0) { ctx.fillStyle = '#9ff3ff'; ctx.fillRect(tx - hw / 2, hy + 8, hw * (1 - mg.reload / (mg.params.reloadTime || 1.8)), 2); }
    else if (mg) { ctx.fillStyle = 'rgba(255,210,63,0.8)'; ctx.fillRect(tx - hw / 2, hy + 8, hw * (mg.charged > 0 ? 1 : mg.charge / 100), 2); }

    // 伤害数字
    if (!opts || opts.dmgText !== false) {
      ctx.textAlign = 'center';
      for (var ti = 0; ti < run.texts.length; ti++) {
        var tt = run.texts[ti];
        ctx.globalAlpha = Math.min(1, tt.life * 3);
        ctx.font = (tt.big ? 'bold 14px ' : '11px ') + 'system-ui, sans-serif';
        ctx.fillStyle = tt.color; ctx.fillText(tt.s, X(tt.x), Y(tt.y));
      }
      ctx.globalAlpha = 1;
    }
  };

  // 小图标：武器
  R.icon = function (sid, size) {
    var cv = document.createElement('canvas'); var dpr = 2;
    cv.width = cv.height = size * dpr; cv.style.width = cv.style.height = size + 'px';
    var c = cv.getContext('2d'); c.scale(dpr, dpr);
    var col = R.wcol(sid), m = size / 2, base = GT.DRONE_OF[sid] || sid;
    c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 2;
    c.beginPath();
    switch (base) {
      case 10010: c.fillRect(m - size * 0.3, m - 3, size * 0.6, 6); c.fillRect(m - size * 0.3, m - 9, 4, 18); break;
      case 10013: c.moveTo(4, size - 4); c.lineTo(size - 4, 4); c.lineWidth = 4; c.stroke(); break;
      case 10015: for (var i = -2; i <= 2; i++) { c.moveTo(5, m); c.lineTo(size - 5, m + i * size * 0.13); } c.stroke(); break;
      case 10014: c.arc(m, m, size * 0.38, 0, 7); c.stroke(); c.beginPath(); c.arc(m, m, size * 0.2, 0, 7); c.stroke(); break;
      case 10011: c.arc(m, m + 2, size * 0.26, 0, 7); c.fill(); c.fillRect(m - 2, m - size * 0.36, 4, 6); break;
      case 10012: for (var j = 0; j < 4; j++) { var a = j * Math.PI / 2 + 0.4; c.moveTo(m, m); c.lineTo(m + Math.cos(a) * size * 0.4, m + Math.sin(a) * size * 0.4); } c.stroke(); c.beginPath(); c.arc(m, m, 3, 0, 7); c.fill(); break;
      case 10018: c.moveTo(m + 4, 3); c.lineTo(m - 5, m + 1); c.lineTo(m + 2, m + 1); c.lineTo(m - 4, size - 3); c.stroke(); break;
      case 10006: c.moveTo(size - 4, m); c.lineTo(4, m + size * 0.3); c.lineTo(size * 0.35, m); c.lineTo(4, m - size * 0.3); c.closePath(); c.fill(); break;
      case 10007: c.arc(m, m, size * 0.38, 0.3, 5.3); c.stroke(); c.beginPath(); c.arc(m, m, size * 0.18, 0, 7); c.fill(); break;
      case 10017: c.arc(m, m, size * 0.3, 0, 7); c.fill(); c.globalAlpha = 0.3; c.beginPath(); c.arc(m, m, size * 0.45, 0, 7); c.fill(); break;
      case 10016: c.moveTo(3, m); c.lineTo(size - 3, m); c.lineWidth = 3; c.stroke(); c.fillRect(size * 0.2, m, 5, size * 0.25); break;
      default: c.arc(m, m, size * 0.3, 0, 7); c.stroke();
    }
    return cv;
  };
})(GT);
