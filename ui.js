/* 界面：照原版的布局（顶部资源栏、底部五个方块导航、塔在正中的战斗画面） */
(function (GT) {
  'use strict';
  var M = GT.Meta, D, P, R = GT.Render;
  var UI = GT.UI = {};
  var SAVE_KEY = 'gt_clone_save_v1';
  var tab = 'home', viewCh = 1;
  var loop = { run: null, last: 0, acc: 0, speed: 1, paused: false };
  UI._loop = loop;

  // ---------- DOM 小工具 ----------
  function h(tag, props, kids) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      var v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'style') e.style.cssText = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
    }
    if (kids !== undefined && kids !== null) (Array.isArray(kids) ? kids : [kids]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return e;
  }
  UI.h = h;
  var $ = function (id) { return document.getElementById(id); };
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  var fmt = GT.fmt;
  // 提示条：排队显示，后来的不会把前一条盖掉
  var toastQ = [], toastBusy = false, toastCur = '';
  function toast(s) {
    if (s === toastCur || toastQ[toastQ.length - 1] === s) return;
    toastQ.push(s); if (toastQ.length > 2) toastQ.shift();
    if (!toastBusy) nextToast();
  }
  function nextToast() {
    var t = $('toast');
    if (!toastQ.length) { toastBusy = false; toastCur = ''; return; }
    toastBusy = true; toastCur = toastQ.shift(); t.textContent = toastCur; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); setTimeout(nextToast, 220); }, toastQ.length ? 1500 : 2200);
  }
  UI.toast = toast;

  // ---------- 文本 ----------
  function wname(sid) { var w = D.weapons[sid]; return w ? (w.zh || w.name) : String(sid); }
  UI.wname = wname;
  function buffName(tag) { var m = /\[B:(\w+)\]/.exec(tag || ''); var b = m && D.buffs[m[1]]; return b ? (b.zn || b.n || m[1]) : ''; }
  function cardTitle(c) {
    if (c.zn) return c.zn;
    if (c.n) return c.n;
    if (c.m === 1 && c.sub === 0) return '获得' + wname(c.s);
    return '升级';
  }
  function cardDesc(c) {
    var s = c.zd || c.d || '', names = (c.tags || []).map(buffName), k = 0;
    s = s.replace(/\$(\d)%s/g, function (m0, i) { return names[i - 1] || ''; });
    s = s.replace(/%s/g, function () { return names[k++] || ''; });
    return s.replace(/%%/g, '%').replace(/\\n/g, '\n');
  }
  UI.cardTitle = cardTitle; UI.cardDesc = cardDesc;
  function affixText(ai) {
    var r = D.chips[ai]; if (!r) return '';
    var s = r.zd || r.d || '', v = r.v || [];
    var f = function (x) { return x === undefined ? '' : (Math.round(x * 100) / 100).toString(); };
    s = s.replace(/\$(\d)%s/g, function (m0, i) { return f(v[i - 1]); });
    var k = 0; s = s.replace(/%s/g, function () { return f(v[k++]); });
    return s.replace(/%%/g, '%');
  }

  // ---------- 存档 ----------
  var Store = { db: null, ready: false, writing: false, pending: false, tm: 0 };
  function keepCopy(suffix, raw) { try { if (raw) localStorage.setItem(SAVE_KEY + suffix, raw); } catch (e) { } }
  function loadLocal() {
    var s = null;
    try { s = localStorage.getItem(SAVE_KEY); } catch (e) { return null; }
    if (!s) return null;
    try { var o = JSON.parse(s); Store.raw = s; return o; } catch (e) { keepCopy('_bad', s); return null; }
  }
  function save() {
    P.t = Date.now();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(P)); Store.failed = false; }
    catch (e) { if (!Store.failed) { Store.failed = true; toast('存档没写进去：手机存储空间可能满了'); } }
    if (Store.ready) { clearTimeout(Store.tm); Store.tm = setTimeout(pushRemote, 1500); }
  }
  UI.save = save;
  function pushRemote() {
    if (!Store.ready || !Store.db) return;
    if (Store.writing) { Store.pending = true; return; }
    Store.writing = true;
    var body = { json: JSON.stringify(P), t: P.t, v: 1 };
    Promise.resolve().then(function () { return Store.db.doc('saves/main').set(body); })
      .then(function () { Store.lastOk = Date.now(); setCloud('ok'); })
      .catch(function () { setCloud('err'); })
      .then(function () { Store.writing = false; if (Store.pending) { Store.pending = false; pushRemote(); } });
  }
  function setCloud(s) {
    Store.state = s; var e = $('cloud');
    if (e && GT.PWA) { e.textContent = Store.offline ? '✓ 断网可玩' : (Store.noSW ? '本机存档' : '离线文件准备中…'); e.className = 'cloud ' + (Store.offline ? 'ok' : ''); return; }
    if (e) { e.textContent = s === 'ok' ? '☁ 已同步' : s === 'err' ? '☁ 同步失败' : s === 'wait' ? '☁ 连接中' : '本机存档'; e.className = 'cloud ' + s; } }
  function initRemote() {
    if (!(window.claude && typeof window.claude.use === 'function')) { setCloud('local'); return; }
    setCloud('wait');
    window.claude.use('db').then(function (db) {
      if (!db) { setCloud('local'); return; }
      Store.db = db;
      var tmr = setTimeout(function () { if (!Store.ready) setCloud('local'); }, 10000);
      var tries = 0;
      var read = function () {
        db.doc('saves/main').get().then(function (snap) {
          clearTimeout(tmr);
          if (snap.exists) {
            var d = snap.data();
            if (d && d.json) {
              try {
                var r = JSON.parse(d.json);
                if ((r.t || 0) > (P.t || 0) && !loop.run) { P = M.fix(r); M.applyK(P.K || {}); try { localStorage.setItem(SAVE_KEY, d.json); } catch (e) { } render(); toast('已读取云端存档'); }
              } catch (e) { }
            }
            Store.ready = true; setCloud('ok'); save();
          } else if (snap.metadata && snap.metadata.fromCache && tries < 3) { tries++; setTimeout(read, 3000); }
          else { Store.ready = true; save(); }
        }).catch(function () { setCloud('local'); });
      };
      read();
    }).catch(function () { setCloud('local'); });
  }

  // ---------- 图标（自己画的简笔，白色） ----------
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(inner, vb) { var e = document.createElementNS(SVGNS, 'svg'); e.setAttribute('viewBox', vb || '0 0 48 48'); e.innerHTML = inner; return e; }
  function chipPins() {
    var s = '<path fill-rule="evenodd" fill="#fff" d="M13 13h22v22H13z M18 18v12h12V18z"/>';
    for (var i = 0; i < 3; i++) { var o = 16 + i * 6.5; s += '<rect x="' + o + '" y="6" width="3" height="6" fill="#fff"/><rect x="' + o + '" y="36" width="3" height="6" fill="#fff"/><rect x="6" y="' + o + '" width="6" height="3" fill="#fff"/><rect x="36" y="' + o + '" width="6" height="3" fill="#fff"/>'; }
    return s;
  }
  var SWORD = '<rect x="21.5" y="3" width="5" height="29" fill="#fff"/><path d="M21.5 3 24 0 26.5 3z" fill="#fff"/><rect x="15" y="31" width="18" height="4.5" fill="#fff"/><rect x="22" y="35" width="4" height="9" fill="#fff"/>';
  var ICON = {
    shop: '<path d="M8 20 12 8h24l4 12z" fill="#fff"/><path d="M8 20a4 4 0 0 0 8 0a4 4 0 0 0 8 0a4 4 0 0 0 8 0a4 4 0 0 0 8 0" fill="#fff"/><rect x="11" y="28" width="26" height="13" fill="#fff"/>',
    chips: chipPins(),
    home: '<g transform="rotate(45 24 24)">' + SWORD + '</g><g transform="rotate(-45 24 24)">' + SWORD + '</g>',
    tech: '<g fill="none" stroke="#fff" stroke-width="3.5"><ellipse cx="24" cy="24" rx="19" ry="7"/><ellipse cx="24" cy="24" rx="19" ry="7" transform="rotate(60 24 24)"/><ellipse cx="24" cy="24" rx="19" ry="7" transform="rotate(-60 24 24)"/></g><circle cx="24" cy="24" r="4.5" fill="#fff"/>',
    cheat: '<path fill-rule="evenodd" fill="#fff" d="M24 4 40 10v13c0 11-7 18-16 21C15 41 8 34 8 23V10z M27 11 17 27h7l-3 10 10-16h-7z"/>',
    drone: '<path d="M24 12 36 36 24 30 12 36z" fill="#fff"/><path d="M5 12h12M31 12h12M11 12v5M37 12v5" stroke="#fff" stroke-width="3"/>',
    codex: '<path d="M8 10c6-2 11-1 16 3 5-4 10-5 16-3v28c-6-2-11-1-16 3-5-4-10-5-16-3z" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/><path d="M24 13v28" stroke="#fff" stroke-width="3"/>',
    patrol: '<circle cx="24" cy="24" r="17" fill="none" stroke="#fff" stroke-width="4"/><path d="M24 13v12l8 5" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
    gear: '<circle cx="24" cy="24" r="15" fill="none" stroke="#fff" stroke-width="8" stroke-dasharray="5.9 5.9"/><circle cx="24" cy="24" r="10.5" fill="none" stroke="#fff" stroke-width="5"/>',
    book: '<path d="M11 6h20l7 7v29H11z" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="M24 15l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="currentColor"/>',
    fast: '<path d="M7 10l13 14-13 14M24 10l13 14-13 14" fill="none" stroke="currentColor" stroke-width="5"/>',
    pause: '<rect x="12" y="9" width="7" height="30" fill="currentColor"/><rect x="29" y="9" width="7" height="30" fill="currentColor"/>'
  };
  var SLOT_ICON = {
    ammunition: '<path d="M24 4c5 4 7 10 7 16v19H17V20c0-6 2-12 7-16z" fill="#fff"/><rect x="15" y="40" width="18" height="5" fill="#fff"/>',
    aimscope: '<circle cx="24" cy="24" r="15" fill="none" stroke="#fff" stroke-width="4.5"/><path d="M24 2v13M24 33v13M2 24h13M33 24h13" stroke="#fff" stroke-width="4.5"/>',
    radar: '<g fill="none" stroke="#fff" stroke-width="3.5"><circle cx="24" cy="24" r="18"/><ellipse cx="24" cy="24" rx="8" ry="18"/><path d="M6 24h36M9 15h30M9 33h30"/></g>',
    shield: '<path d="M24 4 40 10v13c0 11-7 18-16 21C15 41 8 34 8 23V10z" fill="#fff"/>',
    powerplant: '<rect x="14" y="10" width="20" height="32" fill="none" stroke="#fff" stroke-width="4.5"/><rect x="19" y="4" width="10" height="5" fill="#fff"/>'
  };
  function slotIcon(sl, size) {
    if (sl === 'weapon') return R.icon(10010, size);
    var e = svg(SLOT_ICON[sl]); e.style.width = e.style.height = size + 'px'; return e;
  }

  // ---------- 顶栏 ----------
  function renderTop() {
    var t = clear($('top'));
    var res = function (cls, v, label) { return h('div', { class: 'res ' + cls, title: label }, [h('i'), h('span', { text: fmt(v) })]); };
    t.appendChild(h('div', { class: 'grade', title: '冒险等级' }, [String(P.grade), h('div', { class: 'gbar' }, h('div', { style: 'width:' + Math.min(100, P.gexp / M.gradeNeed(P.grade) * 100) + '%' }))]));
    t.appendChild(h('div', { class: 'res-wrap' }, [res('tp', P.techPoint, '科技点'), res('ore', P.tiOre, '无人机矿'), res('dia', P.diamond, '钻石'), res('coin', P.coin, '金币'),
      h('div', { id: 'cloud', class: 'cloud' })]));
    setCloud(Store.state || 'local');
  }

  // ---------- 底部导航：商店 / 芯片 / 战斗 / 科技 / 外挂 ----------
  var TABS = [['shop', '商店'], ['chips', '芯片'], ['home', '战斗'], ['tech', '科技'], ['cheat', '外挂']];
  function renderNav() {
    var n = clear($('nav'));
    TABS.forEach(function (tb) {
      var on = tab === tb[0] || (tb[0] === 'home' && (tab === 'drone' || tab === 'codex'));
      var badge = tb[0] === 'chips' && tab !== 'chips' && P.chips.some(function (c) { return c.isNew; });
      n.appendChild(h('button', { class: on ? 'on' : '', title: tb[1], 'aria-label': tb[1], onclick: function () { tab = tb[0]; techSel = null; render(); } }, [svg(ICON[tb[0]]), badge ? h('i', { class: 'badge' }) : null]));
    });
  }

  var lastTab = null;
  function render() {
    // 看过芯片页再离开，就把“NEW”标记清掉（底部芯片按钮上的红点同理）
    if (lastTab === 'chips' && tab !== 'chips') { var any = false; P.chips.forEach(function (c) { if (c.isNew) { c.isNew = false; any = true; } }); if (any) save(); }
    lastTab = tab;
    renderTop(); renderNav();
    var s = clear($('screen'));
    s.scrollTop = 0;
    ({ home: scrHome, chips: scrChips, tech: scrTech, drone: scrDrone, shop: scrShop, codex: scrCodex, cheat: scrCheat })[tab](s);
  }
  UI.render = render;
  function backBar(s, title) {
    s.appendChild(h('div', { class: 'row-sb pad' }, [h('button', { class: 'btn sm ghost', onclick: function () { tab = 'home'; render(); } }, '← 返回'), h('b', { text: title }), h('span', { style: 'width:60px' })]));
  }

  // ---------- 主页 ----------
  function reqPower(ch) { var L = D.levels[ch - 1]; return { atk: 500 * L.hp, hp: 1000 * L.atk }; }
  function assess(ch) {
    var st = M.computeStats(P), rq = reqPower(ch), ratio = Math.min(st.atk / rq.atk, st.hp / rq.hp);
    return { st: st, rq: rq, tag: ratio >= 1.3 ? ['轻松', 'ok'] : ratio >= 0.8 ? ['可以一战', 'mid'] : ['很吃力', 'bad'] };
  }
  // 章节预览：几个白色的几何块（每章固定）
  function chapterArt(ch) {
    var rng = new GT.RNG(ch * 7919 + 13), s = '';
    for (var i = 0; i < 7; i++) {
      var x = rng.range(5, 95), y = rng.range(5, 80), r = rng.range(7, 17), k = rng.int(3), rot = rng.range(0, 90);
      if (k === 0) s += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (r * 0.85).toFixed(1) + '" fill="#fff"/>';
      else if (k === 1) s += '<rect x="' + (x - r).toFixed(1) + '" y="' + (y - r).toFixed(1) + '" width="' + (2 * r).toFixed(1) + '" height="' + (2 * r).toFixed(1) + '" fill="#fff" transform="rotate(' + rot.toFixed(0) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
      else s += '<path d="M' + x.toFixed(1) + ' ' + (y - r).toFixed(1) + 'L' + (x + r).toFixed(1) + ' ' + (y + r * 0.8).toFixed(1) + 'L' + (x - r).toFixed(1) + ' ' + (y + r * 0.8).toFixed(1) + 'z" fill="#fff" transform="rotate(' + rot.toFixed(0) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
    }
    var e = svg(s, '0 0 100 82'); e.setAttribute('preserveAspectRatio', 'xMidYMid slice'); return e;
  }
  function sideBtn(icon, label, onclick, badge) {
    return h('button', { onclick: onclick }, [svg(ICON[icon]), h('span', { text: label }), badge ? h('i', { class: 'badge' }) : null]);
  }
  function scrHome(s) {
    viewCh = Math.max(1, Math.min(viewCh || P.chapter, P.chapter));
    var ch = viewCh, stars = P.stars[ch] || 0, a = assess(ch), pt = M.patrolPending(P);
    var home = h('div', { class: 'home' });
    home.appendChild(h('div', { class: 'hs l' }, [
      sideBtn('drone', '无人机', function () { tab = 'drone'; render(); }),
      sideBtn('codex', '图鉴', function () { tab = 'codex'; render(); }),
      sideBtn('patrol', '巡逻', patrolModal, pt.hours >= 1)
    ]));
    home.appendChild(h('div', { class: 'hs r' }, [sideBtn('gear', '设置', settingsModal)]));
    home.appendChild(h('div', { class: 'ch-title' }, ['章节', h('i', { text: String(ch) })]));
    home.appendChild(h('div', { class: 'ch-row' }, [
      h('button', { class: 'ch-arrow l', 'aria-label': '上一章', disabled: ch <= 1, onclick: function () { viewCh--; render(); } }),
      h('div', { class: 'ch-box', onclick: function () { chapterModal(ch); } }, [chapterArt(ch),
        h('div', { class: 'stars' }, [0, 1, 2].map(function (i) { return h('span', { class: i < stars ? 'on' : '' }, '★'); }).concat([h('em', { class: 'q', text: '?' })]))]),
      h('button', { class: 'ch-arrow r', 'aria-label': '下一章', disabled: ch >= P.chapter, onclick: function () { viewCh++; render(); } })
    ]));
    home.appendChild(h('div', { class: 'star-rule' }, [h('span', { text: '★' }), ' 通关  ', h('span', { text: '★★' }), ' 以 50% 的生命值通关  ', h('span', { text: '★★★' }), ' 以 95% 的生命值通关']));
    var left = M.raidLeft(P), rch = M.raidChapter(P), canRaid = rch > 0 && left > 0;
    var maxStars = Math.min(300, P.chapter) * 3 - (P.chapter < 300 || !P.stars[300] ? 3 : 0);
    home.appendChild(h('div', { class: 'home-btns' }, [
      h('div', { class: 'sidew' }, [h('button', { class: 'side', disabled: !canRaid, onclick: function () { doRaid(rch); } }, ['快速扫荡', h('small', { text: M.raidUsed(P) + ' / ' + M.RAID_MAX })]),
        h('div', { class: 'under', text: rch ? '关卡 ' + rch : '先通关一章' })]),
      h('button', { class: 'go', onclick: function () { startBattle(ch); } }, ['开始战斗', h('small', {}, ['评估：', h('span', { class: 'tag ' + a.tag[1], text: a.tag[0] })])]),
      h('div', { class: 'sidew' }, [h('button', { class: 'side', onclick: treasureModal }, ['章节宝藏', h('small', { text: M.starCount(P) + ' / ' + Math.max(3, maxStars) })]), h('div', { class: 'under', text: '星星' })])
    ]));
    s.appendChild(home);
  }
  function doRaid(ch) {
    var res = M.quickRaid(P, ch);
    if (!res) return toast('今天的扫荡次数用完了');
    save(); render();
    var g = res.got;
    modal([h('h3', { text: '快速扫荡 · 第 ' + ch + ' 章' }),
      h('div', { class: 'chips-row' }, [pill('coin', g.coin), pill('tp', g.techPoint), pill('ore', g.tiOre), h('span', { class: 'pill', text: '图纸 ' + g.design }), h('span', { class: 'pill', text: '冒险经验 ' + g.exp })]),
      g.chips.length ? h('div', { class: 'inv' }, g.chips.map(function (c) { return chipTile(c, null); })) : null,
      h('div', { class: 'small', text: '今天还能扫荡 ' + M.raidLeft(P) + ' 次（每天 ' + M.RAID_MAX + ' 次，和原版一样）。' })]);
  }
  function chapterModal(ch) {
    var L = D.levels[ch - 1], a = assess(ch);
    modal([h('h2', { text: '章节 ' + ch }),
      h('h3', { text: '资讯' }),
      h('div', { class: 'kv' }, [h('span', { text: '敌人强度' }), h('b', { text: '×' + fmt(L.hp) })]),
      h('div', { class: 'kv' }, [h('span', { text: '你的攻击 / 建议' }), h('b', { text: fmt(a.st.atk) + ' / ' + fmt(a.rq.atk) })]),
      h('div', { class: 'kv' }, [h('span', { text: '你的血量 / 建议' }), h('b', { text: fmt(a.st.hp) + ' / ' + fmt(a.rq.hp) })]),
      h('div', { class: 'kv' }, [h('span', { text: '评估' }), h('b', { class: 'tag ' + a.tag[1], text: a.tag[0] })]),
      h('h3', { text: '奖励', style: 'margin-top:12px' }),
      h('div', { class: 'small', text: '每局（按进度结算）' }),
      h('div', { class: 'chips-row' }, [pill('coin', L.run.coin), pill('tp', L.run.techPoint), pill('ore', L.run.tiOre), h('span', { class: 'pill', text: '图纸 ' + L.run.design5 }), h('span', { class: 'pill', text: '芯片 1~5' })]),
      h('div', { class: 'small', text: '第一次拿到星星时：' }),
      h('div', {}, L.tiers.map(function (t, i) { return h('div', { class: 'kv' }, [h('span', { class: 'hl', text: '★★★'.slice(0, i + 1) }), h('span', { text: Object.keys(t).map(function (k) { return (M.RES_ZH[k] || k) + ' ' + fmt(t[k]); }).join('  ') + ((P.stars[ch] || 0) > i ? '  ✓' : '') })]); })),
      h('div', { class: 'btnrow', style: 'justify-content:center;margin-top:14px' }, [h('button', { class: 'btn gold', onclick: function () { closeModal(); startBattle(ch); } }, '开始')])
    ]);
  }
  function treasureModal() {
    var rows = [];
    for (var c = Math.min(P.chapter, 300); c >= 1 && rows.length < 60; c--) {
      var st = P.stars[c] || 0;
      rows.push(h('div', { class: 'kv' }, [h('span', { text: '第 ' + c + ' 章' }), h('span', { class: 'hl', text: '★★★'.slice(0, st) + '☆☆☆'.slice(0, 3 - st) })]));
    }
    modal([h('h3', { text: '章节宝藏' }), h('div', { class: 'small', text: '每章第一次拿到 1 / 2 / 3 星时自动发奖励（金币、科技点、钻石、图纸）。这里列出最近 60 章的星星。' }), h('div', {}, rows)]);
  }
  function patrolModal() {
    var pt = M.patrolPending(P);
    modal([h('h3', { text: '巡逻收益' }),
      h('div', { class: 'small', text: '离开游戏时塔会自己巡逻，最多攒 12 小时。已攒 ' + pt.hours.toFixed(1) + ' 小时。' }),
      h('div', { class: 'chips-row' }, [pill('coin', pt.coin || 0), pill('tp', pt.techPoint || 0), pill('ore', pt.tiOre || 0)]),
      h('div', { class: 'btnrow' }, [h('button', { class: 'btn gold', disabled: pt.hours < 0.02, onclick: function () { var g = M.claimPatrol(P); save(); closeModal(); render(); toast('领取 ' + fmt(g.coin || 0) + ' 金币'); } }, '领取')])]);
  }
  function settingsModal() {
    var chk = function (key, label) { var e = h('input', { type: 'checkbox', onchange: function () { P.settings[key] = e.checked; save(); } }); e.checked = !!P.settings[key]; return h('label', { class: 'row', style: 'padding:6px 0' }, [e, ' ' + label]); };
    var sp = h('select', { onchange: function () { P.settings.speed = +sp.value; save(); } }, [1, 2, 3].map(function (v) { return h('option', { value: v, selected: P.settings.speed === v }, '×' + v); }));
    modal([h('h3', { text: '设置' }),
      chk('dmgText', '显示伤害数字'),
      chk('autoBurst', '充能满了自动火力全开（不用按住屏幕）'),
      h('label', { class: 'row', style: 'padding:6px 0' }, ['默认战斗速度 ', sp]),
      h('div', { class: 'small', text: '操作：战斗中按住屏幕，机枪朝手指方向打；塔外面那圈白线充满后，按住屏幕就火力全开。松手机枪自动瞄最近的敌人。' }),
      GT.BUILD ? h('div', { class: 'small', text: '版本 ' + GT.BUILD + (GT.PWA ? ' · 离线版' : '') }) : null]);
  }
  function pill(cls, v) { return h('span', { class: 'pill ' + cls }, [h('i'), fmt(v)]); }

  // ---------- 芯片 ----------
  var chipSlot = null, chipFilter = 'all';
  function chipTile(c, onclick) {
    var eq = M.isEquipped(P, c);
    return h('div', { class: 'ct q' + c.q + (eq ? ' eq' : ''), onclick: onclick }, [
      h('div', { class: 'in' }, [h('b', { text: fmt(M.chipMain(c)) }), h('small', { text: (M.ATK_SLOTS[c.slot] ? '攻' : '血') + ' · Lv' + c.lv })]),
      h('span', { class: 'si' }, slotIcon(c.slot, 13)),
      c.s ? h('span', { class: 'sb', text: 'S' }) : null,
      c.isNew ? h('em', { class: 'new' }, 'NEW') : null,
      eq ? h('em', { class: 'eqm' }, '装备') : null
    ]);
  }
  var chipCard = chipTile;
  function slotBox(sl) {
    var lv = P.lattice[sl] || 0, c = P.equipped[sl] ? M.chipByUid(P, P.equipped[sl]) : null;
    return h('div', { class: 'slot' + (chipSlot === sl ? ' on' : ''), onclick: function () { slotModal(sl); } }, [
      slotIcon(sl, 44),
      h('div', { class: 'lv' }, ['等级 ', h('i', { text: String(lv) })]),
      h('span', { class: 'dot ' + (M.ATK_SLOTS[sl] ? 'l' : 'r'), style: c ? 'background:' + M.Q_COLOR[c.q] : '' })
    ]);
  }
  function scrChips(s) {
    var st = M.computeStats(P);
    var left = ['weapon', 'ammunition', 'aimscope'], right = ['radar', 'shield', 'powerplant'];
    s.appendChild(h('div', { class: 'gear' }, [
      h('div', { class: 'col' }, left.map(slotBox)),
      h('div', { class: 'mid' }, [R.icon(10010, 96),
        h('button', { class: 'btn gold sm', style: 'width:100%', onclick: upgradeAll }, '升级全部'),
        h('div', { class: 'statline' }, [h('span', { text: '攻击力' }), h('b', { text: fmt(st.atk) })]),
        h('div', { class: 'statline' }, [h('span', { text: '生命值' }), h('b', { text: fmt(st.hp) })])]),
      h('div', { class: 'col' }, right.map(slotBox))
    ]));
    var sel = h('select', { onchange: function () { chipFilter = sel.value; render(); } }, [['all', '过滤器：全部']].concat(M.SLOTS.map(function (x) { return [x, M.SLOT_ZH[x]]; })).map(function (f) { return h('option', { value: f[0], selected: chipFilter === f[0] }, f[1]); }));
    s.appendChild(h('div', { class: 'ctool' }, [sel,
      h('button', { class: 'btn sm ghost', onclick: function () { M.autoEquip(P); save(); render(); toast('已装上每个槽位最强的芯片'); } }, '一键装备'),
      h('button', { class: 'btn sm ghost', onclick: mergeAll }, '合并')]));
    var list = P.chips.filter(function (c) { return chipFilter === 'all' || c.slot === chipFilter; })
      .sort(function (a, b) { return (M.isEquipped(P, b) - M.isEquipped(P, a)) || (M.chipScore(b) - M.chipScore(a)); });
    var inv = h('div', { class: 'inv' });
    list.slice(0, 240).forEach(function (c) { inv.appendChild(chipTile(c, function () { chipModal(c); })); });
    s.appendChild(inv);
    if (!list.length) s.appendChild(h('div', { class: 'small pad', text: '还没有芯片。打关会掉 1~5 个。' }));
    if (list.length > 240) s.appendChild(h('div', { class: 'small pad', text: '只显示最强的 240 个' }));
    s.appendChild(h('div', { class: 'small pad', text: '芯片 ' + P.chips.length + ' 个 · 暴击率 ' + st.crit.toFixed(1) + '% · 暴击伤害 ' + st.critDmg.toFixed(0) + '%' }));
  }
  function upgradeAll() {
    var n = 0;
    for (var guard = 0; guard < 5000; guard++) {
      var best = null, bc = null;
      M.SLOTS.forEach(function (sl) { var c = M.latticeCost(sl, P.lattice[sl] || 0); if (c && P.coin >= c.coin && P.design[sl] >= c.design && (!bc || c.coin < bc.coin)) { best = sl; bc = c; } });
      if (!best || !M.latticeUp(P, best)) break;
      n++;
    }
    save(); render(); toast(n ? '槽位一共升了 ' + n + ' 级' : '金币或图纸不够');
  }
  function mergeAll() {
    var n = 0;
    for (var guard = 0; guard < 500; guard++) {
      var did = false;
      for (var i = 0; i < P.chips.length; i++) { var c = P.chips[i]; if (c.q < 6 && M.mergeCandidates(P, c).length >= 2 && !M.isEquipped(P, c)) { M.merge(P, c); n++; did = true; break; } }
      if (!did) break;
    }
    save(); render(); toast(n ? '合成了 ' + n + ' 次' : '没有能合成的（要 3 个同槽位同品质）');
  }
  function slotModal(sl) {
    var lv = P.lattice[sl] || 0, cost = M.latticeCost(sl, lv), c = P.equipped[sl] ? M.chipByUid(P, P.equipped[sl]) : null;
    var cands = P.chips.filter(function (x) { return x.slot === sl; }).sort(function (a, b) { return M.chipScore(b) - M.chipScore(a); }).slice(0, 12);
    modal([h('h3', { text: M.SLOT_ZH[sl] + '槽位' }),
      h('div', { class: 'kv' }, [h('span', { text: '等级' }), h('b', { text: lv + ' / ' + D.lattice[sl].length })]),
      h('div', { class: 'kv' }, [h('span', { text: '加成（对装上的芯片主属性）' }), h('b', { text: '+' + fmt(M.latticeVal(sl, lv)) + '%' + (cost ? ' → +' + fmt(M.latticeVal(sl, lv + 1)) + '%' : '') })]),
      cost ? h('div', { class: 'small', text: '升 1 级要 金币 ' + fmt(cost.coin) + '（有 ' + fmt(P.coin) + '）、' + M.SLOT_ZH[sl] + '图纸 ' + cost.design + '（有 ' + P.design[sl] + '）' }) : h('div', { class: 'small', text: '已满级' }),
      h('div', { class: 'btnrow' }, [
        h('button', { class: 'btn gold sm', disabled: !cost, onclick: function () { if (M.latticeUp(P, sl)) { save(); render(); slotModal(sl); } else toast('资源不够'); } }, '升级'),
        h('button', { class: 'btn sm ghost', disabled: !cost, onclick: function () { var n = 0; while (M.latticeUp(P, sl)) n++; save(); render(); slotModal(sl); toast(n ? '升了 ' + n + ' 级' : '资源不够'); } }, '能升多少升多少')]),
      h('h3', { text: c ? '装着的芯片' : '没装芯片', style: 'margin-top:12px' }),
      c ? h('div', { class: 'inv' }, [chipTile(c, function () { chipModal(c); })]) : null,
      cands.length ? h('div', { class: 'small', text: '这个槽位的芯片（点开可以装备）' }) : null,
      cands.length ? h('div', { class: 'inv' }, cands.map(function (x) { return chipTile(x, function () { chipModal(x); }); })) : null
    ]);
  }
  function stat(k, v) { return h('div', { class: 'stat' }, [h('small', { text: k }), h('b', { text: v })]); }
  function chipModal(c) {
    c.isNew = false;
    var eq = M.isEquipped(P, c), up = M.chipUpCost(c), cand = M.mergeCandidates(P, c);
    modal([
      h('div', { class: 'chip-detail q' + c.q }, [
        h('h3', { text: (c.s ? 'S级 ' : '') + M.Q_ZH[c.q] + ' · ' + M.SLOT_ZH[c.slot] + '芯片' }),
        h('div', { class: 'kv' }, [h('span', { text: '主属性' }), h('b', { text: (M.ATK_SLOTS[c.slot] ? '攻击 +' : '血量 +') + fmt(M.chipMain(c)) })]),
        h('div', { class: 'kv' }, [h('span', { text: '等级' }), h('b', { text: c.lv + ' / ' + M.chipMaxLv })]),
        h('div', { class: 'kv' }, [h('span', { text: '强度等级（掉落章节）' }), h('b', { text: 'T' + c.tier })]),
        h('div', { class: 'affix' }, c.aff.map(function (ai) { var r = D.chips[ai]; return h('div', { class: r && r.gr === 'S' ? 'sx' : '' }, '· ' + affixText(ai)); }))
      ]),
      h('div', { class: 'btnrow' }, [
        h('button', { class: 'btn', onclick: function () { if (eq) delete P.equipped[c.slot]; else P.equipped[c.slot] = c.uid; save(); closeModal(); render(); } }, eq ? '卸下' : '装备'),
        h('button', { class: 'btn', disabled: !up, onclick: function () { if (M.chipUp(P, c)) { save(); chipModal(c); render(); } else toast('金币不够'); } }, up ? '升级（' + fmt(up.coin) + '金币）' : '已满级'),
        h('button', { class: 'btn', disabled: c.q >= 6 || cand.length < 2, onclick: function () { var n = M.merge(P, c); save(); closeModal(); render(); if (n) { toast('合成出 ' + M.Q_ZH[n.q] + ' 芯片'); chipModal(n); } } }, c.q >= 6 ? '已是最高品质' : '合成（' + Math.min(2, cand.length) + '/2 个同款）'),
        h('button', { class: 'btn ghost', disabled: eq, onclick: function () { var coin = M.dismantle(P, c); save(); closeModal(); render(); toast('分解得 ' + fmt(coin) + ' 金币和图纸'); } }, '分解')
      ]),
      h('div', { class: 'small', text: '合成：3 个同槽位、同品质的芯片合成 1 个高一品质的，等级和强度等级取最高的那个。' })
    ]);
  }

  // ---------- 科技 ----------
  var techSel = null;
  function scrTech(s) {
    if (techSel) return techDetail(s, techSel);
    s.appendChild(h('div', { class: 'thead' }, [h('span', { class: 'chev', text: '‹‹‹‹‹‹' }), h('div', { class: 'tchip' }, h('i')), h('span', { class: 'chev', text: '››››››' })]));
    s.appendChild(h('div', { class: 'tlabel', text: '研究' }));
    var grid = h('div', { class: 'tgrid' });
    GT.MAIN.forEach(function (sid) {
      var lv = P.research[sid] || 0, mx = M.researchMax(sid), ok = M.weaponUnlocked(P, sid);
      var dt = GT.DT[D.weapons[sid].dt];
      grid.appendChild(h('div', { class: 'tcell' + (ok ? '' : ' lock'), onclick: function () { techSel = sid; render(); } }, [
        h('div', { class: 'tbox' }, [R.icon(sid, 60), h('span', { class: 'ty', text: GT.DT_ZH[dt] || '' }), h('div', { class: 'lv' }, ['等级 ', h('i', { text: String(lv) })])]),
        h('div', { class: 'tbar' }, h('div', { style: 'width:' + (lv / mx * 100) + '%' })),
        h('div', { class: 'tname', text: wname(sid) + (ok ? '' : ' · 未解锁') })
      ]));
    });
    s.appendChild(grid);
    s.appendChild(h('div', { class: 'small pad', style: 'margin-top:10px', text: '每种武器 34 级研究：提高伤害系数，每 3 级解锁一项（多数是新的局内升级卡）。花费金币和科技点。' }));
  }
  // 卡 -> 解锁方式
  var unlockIdx = null;
  function buildUnlockIdx() {
    unlockIdx = {};
    for (var sid in D.tech) D.tech[sid].lv.forEach(function (row) { row[4].forEach(function (fid) { var te = D.techfx[String(fid)]; if (!te) return; var m = /EnableOption\(tower,(\d+)\)/.exec(te.e) || /ReplaceOption\(tower,\d+,(\d+)\)/.exec(te.e); if (m) unlockIdx[m[1]] = '研究 ' + row[0] + ' 级解锁'; }); });
    D.droneq.forEach(function (d) { d.q.forEach(function (q, qi) { var m = /ReplaceOption\(tower,(\d+),(\d+)\)/.exec(q.e); if (m && !unlockIdx[m[2]]) unlockIdx[m[2]] = (d.zn || d.n) + ' ' + M.Q_ZH[qi] + '品质解锁'; }); });
  }
  function techDetail(s, sid) {
    var lv = P.research[sid] || 0, mx = M.researchMax(sid), cost = M.researchCost(sid, lv), T = D.tech[String(sid)];
    var coef = lv ? T.lv[lv - 1][1] : D.weapons[sid].f[0];
    s.appendChild(h('button', { class: 'btn ghost sm', onclick: function () { techSel = null; render(); } }, '← 返回'));
    s.appendChild(h('div', { class: 'card' }, [
      h('div', { class: 'row' }, [R.icon(sid, 44), h('div', { class: 'grow' }, [h('h3', { text: wname(sid) }), h('div', { class: 'small', text: D.weapons[sid].zhd || D.weapons[sid].desc || '' })])]),
      h('div', { class: 'kv' }, [h('span', { text: '研究等级' }), h('b', { text: lv + ' / ' + mx })]),
      h('div', { class: 'kv' }, [h('span', { text: '伤害系数' }), h('b', { text: (Math.round(coef * 100) / 100) + (cost ? ' → ' + (Math.round(T.lv[lv][1] * 100) / 100) : '') })]),
      h('div', { class: 'kv' }, [h('span', { text: '伤害类型' }), h('b', { text: GT.DT_ZH[GT.DT[D.weapons[sid].dt]] || '' })]),
      cost ? h('div', { class: 'small', text: '升级需要 金币 ' + fmt(cost.coin) + '（有 ' + fmt(P.coin) + '），科技点 ' + fmt(cost.techPoint) + '（有 ' + fmt(P.techPoint) + '）' }) : h('div', { class: 'small', text: '已满级' }),
      h('div', { class: 'btnrow' }, [
        h('button', { class: 'btn', disabled: !cost, onclick: function () { if (M.researchUp(P, sid)) { save(); render(); } else toast('资源不够'); } }, '研究'),
        h('button', { class: 'btn ghost', disabled: !cost, onclick: function () { var n = 0; while (M.researchUp(P, sid)) n++; save(); render(); toast(n ? '升了 ' + n + ' 级' : '资源不够'); } }, '能升多少升多少')
      ])
    ]));
    var ul = M.researchUnlockAt(sid);
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '研究解锁' })].concat(ul.map(function (u) {
      var done = lv >= u.lv, d = u.fx ? (u.fx.zd || u.fx.d || '') : '';
      if (u.fx && u.fx.a && u.fx.a.length) { var c = cardById(+u.fx.a[u.fx.a.length - 1]); var c0 = cardById(+u.fx.a[0]); d = d.replace(/\[%s\]|\[\$2%s\]/, '[' + (c ? cardTitle(c) : '') + ']').replace(/\[\$1%s\]/, '[' + (c0 ? cardTitle(c0) : '') + ']').replace('%s', '').replace(/\$1%s|\$2%s/g, ''); }
      return h('div', { class: 'ul' + (done ? ' done' : '') }, [h('span', { class: 'lvtag', text: 'Lv' + u.lv }), h('span', { text: d.replace(/%%/g, '%') })]);
    }))));
  }
  function cardById(id) { if (!D._cardById) { D._cardById = {}; D.cards.forEach(function (c) { D._cardById[c.id] = c; }); } return D._cardById[id]; }

  // ---------- 图鉴（全部升级卡） ----------
  var codexSel = 10010;
  function scrCodex(s) {
    if (!unlockIdx) buildUnlockIdx();
    var groups = GT.MAIN.map(function (x) { return [x, wname(x)]; }).concat([[0, '通用']]);
    s.appendChild(h('div', { class: 'seg wrap' }, groups.map(function (g) { return h('button', { class: codexSel === g[0] ? 'on' : '', onclick: function () { codexSel = g[0]; render(); } }, g[1]); })));
    var list = D.cards.filter(function (c) { return codexSel ? c.s === codexSel : c.s >= 20000 && c.s < 30000; });
    s.appendChild(h('div', { class: 'small pad', text: '共 ' + list.length + ' 张。“可选 n 次”是一局里最多能拿几次；没写解锁方式的是默认就在卡池里。' }));
    list.forEach(function (c) {
      var how = c.A ? '默认' : (unlockIdx[c.id] || '特殊解锁');
      s.appendChild(h('div', { class: 'card ccard' + (c.X ? ' gold' : '') }, [
        h('div', { class: 'row-sb' }, [h('b', { text: cardTitle(c) }), h('span', { class: 'small', text: (c.k >= 99 ? '可选多次' : '可选 ' + c.k + ' 次') + ' · 权重 ' + c.w })]),
        h('div', { class: 'desc', text: cardDesc(c) }),
        h('div', { class: 'small', text: how + (c.ru.length ? ' · 需要先拿 ' + c.ru.map(function (r) { var x = cardById(r[0]); return x ? cardTitle(x) : r[0]; }).join('、') : '') + (c.rq.length ? ' · 需要 ' + c.rq.map(function (r) { return wname(r[0]) + (r[1] > 1 ? ' 升级' + r[1] + '次' : ''); }).join('、') : '') })
      ]));
    });
  }

  // ---------- 图鉴（全部升级卡） ----------
  var codexSel = 10010;
  function scrCodex(s) {
    backBar(s, '图鉴');
    if (!unlockIdx) buildUnlockIdx();
    var groups = GT.MAIN.map(function (x) { return [x, wname(x)]; }).concat([[0, '通用']]);
    s.appendChild(h('div', { class: 'seg wrap' }, groups.map(function (g) { return h('button', { class: codexSel === g[0] ? 'on' : '', onclick: function () { codexSel = g[0]; render(); } }, g[1]); })));
    var list = D.cards.filter(function (c) { return codexSel ? c.s === codexSel : c.s >= 20000 && c.s < 30000; });
    s.appendChild(h('div', { class: 'small pad', text: '共 ' + list.length + ' 张。“可选 n 次”是一局里最多能拿几次；没写解锁方式的是默认就在卡池里。' }));
    list.forEach(function (c) {
      var how = c.A ? '默认' : (unlockIdx[c.id] || '特殊解锁');
      s.appendChild(h('div', { class: 'card ccard' + (c.X ? ' gold' : '') }, [
        h('div', { class: 'row-sb' }, [h('b', { text: cardTitle(c) }), h('span', { class: 'small', text: (c.k >= 99 ? '可选多次' : '可选 ' + c.k + ' 次') + ' · 权重 ' + c.w })]),
        h('div', { class: 'desc', text: cardDesc(c) }),
        h('div', { class: 'small', text: how + (c.ru.length ? ' · 需要先拿 ' + c.ru.map(function (r) { var x = cardById(r[0]); return x ? cardTitle(x) : r[0]; }).join('、') : '') + (c.rq.length ? ' · 需要 ' + c.rq.map(function (r) { return wname(r[0]) + (r[1] > 1 ? ' 升级' + r[1] + '次' : ''); }).join('、') : '') })
      ]));
    });
  }

  // ---------- 无人机 ----------
  function scrDrone(s) {
    backBar(s, '无人机');
    s.appendChild(h('div', { class: 'small pad', text: '无人机绕着塔转，用自己的武器开火。最多同时带 2 架。升级用无人机矿和金币，提升品质会把局内的部分升级卡换成“带无人机加成”的版本。' }));
    M.DRONES.forEach(function (dd, i) {
      var d = P.drones[dd.sid], eq = (P.droneSlots || []).indexOf(dd.sid) >= 0;
      var info = M.droneQInfo(dd.q), kids = [R.icon(dd.sid, 34), h('div', { class: 'grow' }, [h('b', { text: (wname(dd.sid)) + ' 无人机' }),
        h('div', { class: 'small', text: d ? ('Lv' + d.lv + ' · ' + M.Q_ZH[d.q] + ' · 伤害 +' + Math.round(M.droneBonus(d.lv) * 100) + '%') : '未解锁' })])];
      var btns = [];
      if (!d) { var uc = M.droneUnlockCost(i); btns.push(h('button', { class: 'btn sm', onclick: function () { if (P.tiOre < uc.tiOre) return toast('无人机矿不够'); P.tiOre -= uc.tiOre; P.drones[dd.sid] = { lv: 0, q: 0 }; save(); render(); } }, '解锁 ' + uc.tiOre + '矿')); }
      else {
        var c = M.droneUpCost(d.lv), qc = M.droneQCost(d.q);
        btns.push(h('button', { class: 'btn sm', disabled: !c, onclick: function () { if (P.tiOre < c.tiOre || P.coin < c.coin) return toast('资源不够'); P.tiOre -= c.tiOre; P.coin -= c.coin; d.lv++; save(); render(); } }, c ? '升级 ' + fmt(c.tiOre) + '矿+' + fmt(c.coin) + '金' : '满级'));
        btns.push(h('button', { class: 'btn sm ghost', disabled: !qc, onclick: function () { if (P.tiOre < qc.tiOre || P.diamond < qc.diamond) return toast('资源不够'); P.tiOre -= qc.tiOre; P.diamond -= qc.diamond; d.q++; save(); render(); } }, qc ? '升品质 ' + fmt(qc.tiOre) + '矿+' + qc.diamond + '钻' : '最高品质'));
        btns.push(h('button', { class: 'btn sm ' + (eq ? '' : 'ghost'), onclick: function () { var sl = P.droneSlots || (P.droneSlots = []); var k = sl.indexOf(dd.sid); if (k >= 0) sl.splice(k, 1); else { if (sl.length >= 2) sl.shift(); sl.push(dd.sid); } save(); render(); } }, eq ? '已出战' : '出战'));
      }
      var qtext = info && d ? info.q.slice(0, d.q + 1).map(function (q) { return q.zd || q.d; }).filter(Boolean).slice(-2).join('；') : '';
      s.appendChild(h('div', { class: 'card' }, [h('div', { class: 'row' }, kids), qtext ? h('div', { class: 'small', text: '品质效果：' + qtext.replace(/\[\$1%s\]|\[\$2%s\]/g, '') }) : null, h('div', { class: 'btnrow' }, btns)]));
    });
  }

  // ---------- 商店 ----------
  function scrShop(s) {
    s.appendChild(h('div', { class: 'small pad', text: '钻石来自首次三星奖励和冒险升级。这里不卖钻石，也没有广告。' }));
    M.BOXES.forEach(function (b) {
      s.appendChild(h('div', { class: 'card' }, [
        h('div', { class: 'row-sb' }, [h('b', { text: b.zh }), h('span', { class: 'pill dia' }, [h('i'), String(b.cost)])]),
        h('div', { class: 'small', text: '出货概率：' + Object.keys(b.w).filter(function (k) { return b.w[k] > 0; }).map(function (k) { var tot = 0; for (var x in b.w) tot += b.w[x]; return M.Q_ZH[['chip_normal', 'chip_good', 'chip_better', 'chip_epic', 'chip_legendary', 'chip_peerless', 'chip_myth'].indexOf(k)] + ' ' + (b.w[k] / tot * 100).toFixed(1) + '%'; }).join('，') + '；强度等级 = 你当前进度' }),
        h('div', { class: 'btnrow' }, [h('button', { class: 'btn', onclick: function () { var c = M.openBox(P, b); if (!c) return toast('钻石不够'); save(); render(); chipModal(c); } }, '开 1 个'),
          h('button', { class: 'btn ghost', onclick: function () { var got = []; for (var i = 0; i < 10; i++) { var c = M.openBox(P, b); if (!c) break; got.push(c); } if (!got.length) return toast('钻石不够'); save(); render(); toast('开了 ' + got.length + ' 个，最好的是 ' + M.Q_ZH[Math.max.apply(null, got.map(function (c) { return c.q; }))]); } }, '开 10 个')])
      ]));
    });
  }

  // ---------- 外挂 ----------
  var cheatChip = { slot: 'weapon', q: 3, tier: 1, lv: 1, s: false };
  function scrCheat(s) {
    var amt = function (res, list) { return h('div', { class: 'btnrow' }, list.map(function (n) { return h('button', { class: 'btn sm ghost', onclick: function () { M.cheat.add(P, res, n); save(); render(); } }, '+' + fmt(n)); })); };
    s.appendChild(h('div', { class: 'card warn' }, [h('b', { text: '外挂面板' }), h('div', { class: 'small', text: '只影响你自己的存档。用过外挂之后，经济表里的“正常进度”就不再代表你的实际进度。' })]));
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '加资源' }),
      h('div', { class: 'small', text: '金币' }), amt('coin', [1e4, 1e6, 1e9, 1e12]),
      h('div', { class: 'small', text: '科技点' }), amt('techPoint', [1e3, 1e5, 1e7]),
      h('div', { class: 'small', text: '钻石' }), amt('diamond', [1000, 10000, 100000]),
      h('div', { class: 'small', text: '无人机矿' }), amt('tiOre', [1e4, 1e6]),
      h('div', { class: 'small', text: '每种图纸' }), amt('design', [100, 1000, 10000])
    ]));
    var chInput = h('input', { type: 'number', min: 1, max: 300, value: P.chapter });
    var gInput = h('input', { type: 'number', min: 1, max: 600, value: P.grade });
    var lInput = h('input', { type: 'number', min: 0, max: 300, value: 50 });
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '进度' }),
      h('div', { class: 'row' }, [h('span', { text: '解锁到第' }), chInput, h('span', { text: '章' }), h('button', { class: 'btn sm', onclick: function () { M.cheat.unlockChapter(P, +chInput.value); viewCh = P.chapter; save(); render(); } }, '设置')]),
      h('div', { class: 'row' }, [h('span', { text: '冒险等级' }), gInput, h('button', { class: 'btn sm', onclick: function () { M.cheat.setGrade(P, +gInput.value); save(); render(); } }, '设置')]),
      h('div', { class: 'row' }, [h('span', { text: '全部格子设为' }), lInput, h('span', { text: '级' }), h('button', { class: 'btn sm', onclick: function () { M.SLOTS.forEach(function (sl) { M.cheat.setLattice(P, sl, +lInput.value); }); save(); render(); } }, '设置')]),
      h('div', { class: 'btnrow' }, [h('button', { class: 'btn sm', onclick: function () { GT.MAIN.forEach(function (sid) { M.cheat.maxResearch(P, sid); }); save(); render(); toast('全部武器研究满级'); } }, '研究全部满级'),
        h('button', { class: 'btn sm ghost', onclick: function () { M.DRONES.forEach(function (d) { P.drones[d.sid] = { lv: 100, q: 6 }; }); P.cheat.used = true; save(); render(); } }, '无人机全满')])
    ]));
    var sel = function (key, opts) { var e = h('select', { onchange: function () { cheatChip[key] = isNaN(+e.value) ? e.value : +e.value; } }, opts.map(function (o) { return h('option', { value: o[0], selected: String(cheatChip[key]) === String(o[0]) }, o[1]); })); return e; };
    var tierIn = h('input', { type: 'number', min: 1, max: 300, value: cheatChip.tier || P.chapter, onchange: function () { cheatChip.tier = +tierIn.value; } });
    var lvIn = h('input', { type: 'number', min: 1, max: 15, value: cheatChip.lv, onchange: function () { cheatChip.lv = +lvIn.value; } });
    var sIn = h('input', { type: 'checkbox', onchange: function () { cheatChip.s = sIn.checked; } }); sIn.checked = cheatChip.s;
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '生成芯片' }),
      h('div', { class: 'row wrap' }, [sel('slot', M.SLOTS.map(function (x) { return [x, M.SLOT_ZH[x]]; })), sel('q', M.Q_ZH.map(function (x, i) { return [i, x]; })),
        h('span', { text: '强度T' }), tierIn, h('span', { text: '等级' }), lvIn, h('label', {}, [sIn, ' S级'])]),
      h('div', { class: 'btnrow' }, [h('button', { class: 'btn sm', onclick: function () { var c = M.cheat.chip(P, cheatChip.slot, cheatChip.q, cheatChip.tier || 1, cheatChip.lv, cheatChip.s); save(); render(); chipModal(c); } }, '生成 1 个'),
        h('button', { class: 'btn sm ghost', onclick: function () { M.SLOTS.forEach(function (sl) { var c = M.cheat.chip(P, sl, cheatChip.q, cheatChip.tier || 1, cheatChip.lv, cheatChip.s); P.equipped[sl] = c.uid; }); save(); render(); toast('6 个槽位各生成并装上 1 个'); } }, '6 个槽位各来一个并装上')])
    ]));
    var god = h('input', { type: 'checkbox', onchange: function () { P.cheat.god = god.checked; P.cheat.used = true; save(); } }); god.checked = !!P.cheat.god;
    var am = h('input', { type: 'number', step: '0.1', min: 0.01, value: P.cheat.atkMul, onchange: function () { P.cheat.atkMul = Math.max(0.01, +am.value || 1); P.cheat.used = true; save(); render(); } });
    var hm = h('input', { type: 'number', step: '0.1', min: 0.01, value: P.cheat.hpMul, onchange: function () { P.cheat.hpMul = Math.max(0.01, +hm.value || 1); P.cheat.used = true; save(); render(); } });
    var noRisk = h('input', { type: 'checkbox', onchange: function () { P.settings.riskCards = noRisk.checked; save(); } }); noRisk.checked = !!P.settings.riskCards;
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '战斗' }),
      h('label', { class: 'row' }, [god, ' 无敌（塔不掉血）']),
      h('label', { class: 'row' }, [noRisk, ' 升级选项里出现 7 张自残卡']),
      h('div', { class: 'small', text: '指：生命的献祭 I / II / III、坚韧之塔、死亡交易、对半分、死亡倒计时。原版数据里这 7 张带一个单独的标记，我判断它们多半只在特殊模式出现，所以默认不出现。勾上后会出现，标红并写着“有代价”。' }),
      h('div', { class: 'row' }, [h('span', { text: '攻击 ×' }), am, h('span', { text: '血量 ×' }), hm]),
      h('div', { class: 'small', text: '战斗中点右上角的暂停，还能：直接升级、任选升级卡、清屏、回满血。' })
    ]));
    var ka = h('input', { type: 'number', step: '0.5', value: M.K.chipAtk, onchange: function () { M.applyK({ chipAtk: +ka.value || 4, chipHp: M.K.chipHp, tierPow: M.K.tierPow }); P.K = M.K; save(); render(); } });
    var kh = h('input', { type: 'number', step: '1', value: M.K.chipHp, onchange: function () { M.applyK({ chipAtk: M.K.chipAtk, chipHp: +kh.value || 20, tierPow: M.K.tierPow }); P.K = M.K; save(); render(); } });
    var tp = h('input', { type: 'number', step: '0.01', min: 0.5, max: 1, value: M.K.tierPow, onchange: function () { M.K.tierPow = Math.max(0.5, Math.min(1, +tp.value || 1)); P.K = M.K; save(); render(); } });
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '我自己设计的系数（原版公式拿不到）' }),
      h('div', { class: 'small', text: '芯片主属性 =（品质基础 + 成长×(等级−1)）× 掉落章节的敌人强度 × 系数。默认攻击 4、血量 20。觉得太难就调大。' }),
      h('div', { class: 'row' }, [h('span', { text: '攻击系数' }), ka, h('span', { text: '血量系数' }), kh]),
      h('div', { class: 'small', text: '章节强度指数：芯片跟着敌人一起变强的程度。1 = 完全同步（后期很顺）；小于 1 时芯片越往后越跟不上，要更多靠格子、研究和刷芯片。' }),
      h('div', { class: 'row' }, [h('span', { text: '章节强度指数' }), tp])
    ]));
    var ta = h('textarea', { rows: 3, placeholder: '粘贴存档文本后点“导入”' });
    s.appendChild(h('div', { class: 'card' }, [h('b', { text: '存档' }),
      h('div', { class: 'btnrow' }, [h('button', { class: 'btn sm ghost', onclick: function () { ta.value = JSON.stringify(P); ta.select(); toast('已放进文本框，复制保存即可'); } }, '导出'),
        h('button', { class: 'btn sm ghost', onclick: function () { var np; try { np = M.fix(JSON.parse(ta.value)); } catch (e) { return toast('文本不对，导入失败'); } keepCopy('_before_import', JSON.stringify(P)); P = np; M.applyK(P.K || {}); viewCh = P.chapter; save(); render(); toast('已导入'); } }, '导入'),
        h('button', { class: 'btn sm ghost', onclick: function () { ta.value = JSON.stringify(P); try { navigator.clipboard.writeText(ta.value).then(function () { toast('存档已复制'); }, function () { ta.select(); toast('复制被拦了，请手动复制文本框'); }); } catch (e) { ta.select(); } } }, '复制存档'),
        h('button', { class: 'btn sm danger', onclick: function (ev) { var b = ev.currentTarget; if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = '再点一次确认清空'; setTimeout(function () { b.dataset.arm = ''; b.textContent = '清空存档'; }, 4000); return; } keepCopy('_before_reset', JSON.stringify(P)); P = M.newProfile(); M.applyK({}); save(); viewCh = 1; render(); toast('已清空，重新开始'); } }, '清空存档')]),
      ta
    ]));
    if (GT.BUILD) s.appendChild(h('div', { class: 'small pad', text: '版本 ' + GT.BUILD + (GT.PWA ? ' · 离线版' : '') }));
  }

  // ---------- 弹窗 ----------
  function modal(kids, cls) {
    var m = clear($('modal'));
    m.className = 'modal ' + (cls || '');
    var box = h('div', { class: 'mbox' }, [h('button', { class: 'x', onclick: closeModal }, '×')].concat(kids));
    m.appendChild(box); m.hidden = false;
    m.onclick = function (e) { if (e.target === m) closeModal(); };
  }
  function closeModal() { $('modal').hidden = true; clear($('modal')); }
  UI.closeModal = closeModal;

  // ================= 战斗 =================
  function startBattle(ch) {
    closeModal();
    var run = M.startRun(P, ch);
    run.autoBurst = !!P.settings.autoBurst;
    loop.run = run; loop.acc = 0; loop.paused = false; loop.speed = P.settings.speed || 1;
    loop.lvupShown = false; loop.resultShown = false; loop.tipT = 0;
    $('battle').hidden = false; document.body.classList.add('in-battle');
    R.resize();
    buildHUD();
    wake(true);
  }
  // 战斗中屏幕常亮
  var wakeLock = null;
  function wake(on) {
    try {
      if (on && navigator.wakeLock && !wakeLock) navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); }).catch(function () { });
      if (!on && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) { }
  }
  // 安卓返回键（只在装到桌面的版本里接管）：先关弹窗 / 暂停 / 回主页，在主页再按一次才退出
  var backArmed = false;
  function armBack() { if (!GT.PWA || backArmed) return; try { history.pushState({ gt: 1 }, ''); backArmed = true; } catch (e) { } }
  window.addEventListener('pointerdown', armBack, true);
  window.addEventListener('popstate', function () {
    if (!GT.PWA) return;
    backArmed = false;
    var run = loop.run, handled = true;
    if (run) {
      if (run.over) { if (loop.resultShown) exitBattle(); }
      else if (run.choice) { /* 要先选完升级卡 */ }
      else if (loop.paused) closePause();
      else openPause();
    }
    else if (!$('modal').hidden) closeModal();
    else if (tab === 'tech' && techSel) { techSel = null; render(); }
    else if (tab !== 'home') { tab = 'home'; render(); }
    else { handled = false; toast('再按一次返回键退出'); }
    if (handled) armBack();
  });
  // ---------- 按住屏幕瞄准 / 火力全开 ----------
  function setInput(ev, down) {
    var run = loop.run; if (!run) return;
    var cv = $('cv'), rc = cv.getBoundingClientRect(), w = R.toWorld(ev.clientX - rc.left, ev.clientY - rc.top);
    run.input.x = w.x; run.input.y = w.y; run.input.down = down;
  }
  function bindInput() {
    var cv = $('cv'), downId = null;
    cv.addEventListener('pointerdown', function (ev) {
      var run = loop.run; if (!run || loop.paused || run.choice || run.over) return;
      downId = ev.pointerId; try { cv.setPointerCapture(ev.pointerId); } catch (e) { }
      setInput(ev, true); ev.preventDefault();
    });
    cv.addEventListener('pointermove', function (ev) { if (downId === ev.pointerId) setInput(ev, true); });
    var up = function (ev) { if (downId !== ev.pointerId) return; downId = null; if (loop.run) loop.run.input.down = false; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('lostpointercapture', up);
    cv.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  }
  function releaseInput() { if (loop.run) loop.run.input.down = false; }

  // ---------- 战斗界面 ----------
  function hbtn(icon, label, onclick, id) { return h('button', { class: 'hbtn', id: id, title: label, 'aria-label': label, onclick: onclick }, svg(ICON[icon])); }
  function buildHUD() {
    var hud = clear($('hud'));
    hud.appendChild(h('div', { class: 'hud-l' }, [
      h('div', { class: 'hbar' }, h('div', { id: 'h-hp' })),
      h('div', { class: 'hbar' }, h('div', { id: 'h-exp' })),
      h('div', { class: 'htime' }, [h('span', { id: 'h-time' }), h('small', { id: 'h-lv' })])
    ]));
    var sp = hbtn('fast', '加速', function () { loop.speed = loop.speed >= 3 ? 1 : loop.speed + 1; }, 'h-speed');
    sp.appendChild(h('em', { id: 'h-spn' }));
    hud.appendChild(h('div', { class: 'hud-r' }, [hbtn('book', '已拿的升级', openBook), sp, hbtn('pause', '暂停', openPause)]));
    hud.appendChild(h('div', { class: 'hud-tip', id: 'h-tip', text: '按住屏幕：机枪朝手指方向打 · 塔外的白圈充满后按住＝火力全开' }));
  }
  function updateHUD() {
    var run = loop.run; if (!run) return;
    var tm = Math.floor(run.t);
    $('h-hp').style.width = Math.max(0, Math.min(100, run.tower.hp / run.tower.maxHp * 100)) + '%';
    $('h-exp').style.width = Math.min(100, run.exp / run.expNeed * 100) + '%';
    $('h-time').textContent = pad(Math.floor(tm / 60)) + ':' + pad(tm % 60);
    $('h-lv').textContent = '  Lv' + run.level;
    $('h-spn').textContent = loop.speed > 1 ? '×' + loop.speed : '';
    var tip = $('h-tip'); if (tip) tip.style.opacity = run.t < 7 ? '1' : '0';
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }

  // ---------- 升级三选一 ----------
  var TIPS = ['提示：击杀终极 Boss 将直接赢得游戏', '提示：按住屏幕可以让机枪朝手指的方向打', '提示：塔外面的白圈充满后按住屏幕，机枪火力全开', '提示：金色的卡是强化版，越往后越厉害', '提示：一局最多带 5 种武器', '提示：设置里可以打开“充能满了自动火力全开”'];
  function goldCount(run, sid) { var n = 0; for (var id in run.picks) { var c = run.cardById[id]; if (c && c.s === sid && c.X) n += run.picks[id]; } return Math.min(3, n); }
  function starRow(n, max, cls) { var out = []; for (var i = 0; i < max; i++) out.push(h('span', { class: i < n ? 'on' : (i === n && cls ? cls : '') }, '★')); return out; }
  function showLvup() {
    var run = loop.run; loop.lvupShown = true; releaseInput();
    var opts = run.choice.opts, box = clear($('lvup'));
    box.appendChild(h('div', { class: 'lv-title', text: '升级' }));
    box.appendChild(h('div', { class: 'lv-sub', text: 'Lv' + run.level + (run.pendingLv > 1 ? ' · 还有 ' + (run.pendingLv - 1) + ' 次' : '') }));
    var slots = h('div', { class: 'wslots' }), maxW = Math.max(5, run.g.skillMax || 5);
    for (var i = 0; i < Math.min(maxW, 6); i++) {
      var w = run.wlist[i];
      if (w) {
        (function (sid) {
          slots.appendChild(h('div', { class: 'ws' }, [h('div', { class: 'box' }, R.icon(sid, 40)), h('div', { class: 'st' }, starRow(goldCount(run, sid), 3)),
            h('button', { onclick: function () { comboList(sid); } }, '组合列表')]));
        })(w.sid);
      } else slots.appendChild(h('div', { class: 'ws' }, [h('div', { class: 'box' }), h('div', { class: 'st none' })]));
    }
    box.appendChild(slots);
    var cards = h('div', { class: 'lcards' + (opts.length > 3 ? ' many' : '') });
    opts.forEach(function (c, idx) {
      var sid = c.m === 1 ? c.s : 0, picked = run.picks[c.id] || 0;
      var risky = (c.H && c.H.length) || /InstantDeathRisk|DeathCountDown|DeathTrade/.test(c.fx || '');
      var isNew = c.m === 1 && c.sub === 0;
      var stars = isNew ? starRow(goldCount(run, sid), 3) : (c.k >= 1 && c.k <= 5 ? starRow(picked, c.k, 'nx') : [h('small', { text: picked ? '已拿 ' + picked + ' 次' : '可多次' })]);
      cards.appendChild(h('button', { class: 'lc' + (c.X ? ' gold' : '') + (risky ? ' risk' : ''), onclick: function () { pickCard(idx); } }, [
        h('div', { class: 't', text: isNew ? wname(sid) : cardTitle(c) }),
        h('div', { class: 'ic' }, sid ? R.icon(sid, 40) : '✦'),
        h('div', { class: 'd', text: (risky ? '【有代价】' : '') + (isNew ? '获得' + wname(sid) + '\n' : '') + cardDesc(c) }),
        h('div', { class: 's' }, stars)
      ]));
    });
    box.appendChild(cards);
    box.appendChild(h('button', { class: 'reroll', disabled: !!run.choice.rerolled, onclick: function () { if (run.reroll()) showLvup(); } }, ['免费刷新', h('i', { text: '↻' })]));
    box.appendChild(h('div', { class: 'lv-hint', text: TIPS[(run.level + run.ch) % TIPS.length] }));
    box.hidden = false;
  }
  function pickCard(i) {
    var run = loop.run; if (!run || !run.choice) return;
    $('lvup').hidden = true;
    run.choose(i);
    loop.lvupShown = false;
  }
  // 某把武器的全部升级卡（拿了几次 / 现在能不能拿）
  function comboList(sid) {
    var run = loop.run, p = clear($('pause'));
    var list = D.cards.filter(function (c) { return c.s === sid && !(c.m === 1 && c.sub === 0); });
    p.appendChild(h('div', { class: 'mbox tall' }, [
      h('div', { class: 'row-sb' }, [h('h3', { text: wname(sid) + ' · 组合列表' }), h('button', { class: 'btn sm', onclick: function () { p.hidden = true; } }, '关闭')]),
      h('div', { class: 'anylist' }, list.map(function (c) {
        var n = run.picks[c.id] || 0, ok = run.cardAvailable(c);
        return h('div', { class: 'lvcard sm', style: n ? '' : (ok ? '' : 'opacity:.45') }, [h('div', { class: 'grow' }, [
          h('div', { class: 'row-sb' }, [h('b', { text: cardTitle(c) }), h('small', { text: n ? '已拿 ' + n + (c.k < 99 ? '/' + c.k : '') : (ok ? '可能出现' : '还不能出现') })]),
          h('div', { class: 'desc', text: cardDesc(c) })])]);
      }))
    ]));
    p.hidden = false;
  }
  // 右上角的书：这局已经拿了什么
  function openBook() {
    var run = loop.run; if (!run) return;
    loop.paused = true; releaseInput();
    var p = clear($('pause')), groups = {};
    Object.keys(run.picks).forEach(function (id) { var c = run.cardById[id]; if (!c) return; var k = c.m === 1 ? c.s : 0; (groups[k] = groups[k] || []).push(c); });
    var kids = [h('div', { class: 'row-sb' }, [h('h3', { text: '这局拿到的升级' }), h('button', { class: 'btn sm', onclick: closePause }, '继续')])];
    var body = h('div', { class: 'anylist' });
    Object.keys(groups).sort(function (a, b) { return (+a === 0) - (+b === 0); }).forEach(function (k) {
      body.appendChild(h('b', { text: +k ? wname(+k) : '通用' }));
      groups[k].forEach(function (c) { body.appendChild(h('div', { class: 'lvcard sm' }, [h('div', { class: 'grow' }, [h('div', { class: 'row-sb' }, [h('b', { text: cardTitle(c) }), h('small', { text: '×' + run.picks[c.id] })]), h('div', { class: 'desc', text: cardDesc(c) })])])); });
    });
    if (!Object.keys(groups).length) body.appendChild(h('div', { class: 'small', text: '还没有拿任何升级' }));
    kids.push(body);
    p.appendChild(h('div', { class: 'mbox tall' }, kids));
    p.hidden = false;
  }
  function openPause() {
    var run = loop.run; if (!run) return;
    releaseInput();
    loop.paused = true;
    var p = clear($('pause'));
    p.appendChild(h('div', { class: 'mbox' }, [
      h('h3', { text: '暂停' }),
      h('div', { class: 'stat-grid' }, [stat('塔攻击', fmt(run.tower.atk)), stat('塔血量', fmt(run.tower.hp) + '/' + fmt(run.tower.maxHp)), stat('敌人', String(run.enemies.length)), stat('局内等级', 'Lv' + run.level)]),
      dmgTable(run),
      h('div', { class: 'btnrow' }, [h('button', { class: 'btn', onclick: closePause }, '继续'), h('button', { class: 'btn ghost', onclick: function () { closePause(); run.finish(false); } }, '结束本局')]),
      h('b', { text: '外挂' }),
      h('div', { class: 'btnrow' }, [
        h('button', { class: 'btn sm ghost', onclick: function () { run.gainExp(run.expNeed - run.exp + 0.01); closePause(); } }, '+1 级'),
        h('button', { class: 'btn sm ghost', onclick: function () { for (var i = 0; i < 5; i++) { run.exp = run.expNeed; run.gainExp(0.01); } closePause(); } }, '+5 级'),
        h('button', { class: 'btn sm ghost', onclick: function () { run.enemies.forEach(function (e) { if (e.alive) run.kill(e, null); }); closePause(); } }, '清屏'),
        h('button', { class: 'btn sm ghost', onclick: function () { run.tower.hp = run.tower.maxHp; toast('已回满血'); } }, '回满血'),
        h('button', { class: 'btn sm ghost', onclick: function () { P.cheat.god = !P.cheat.god; P.cheat.used = true; save(); toast(P.cheat.god ? '无敌：开' : '无敌：关'); } }, '无敌开关'),
        h('button', { class: 'btn sm', onclick: anyCard }, '任选升级卡')
      ])
    ]));
    p.hidden = false;
  }
  function dmgTable(run) {
    var tot = 0, rows = Object.keys(run.dmgDone).map(function (k) { tot += run.dmgDone[k]; return [k, run.dmgDone[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
    return h('div', { class: 'dmgt' }, rows.map(function (r) { return h('div', { class: 'row-sb' }, [h('span', { text: wname(+r[0]) }), h('span', { text: fmt(r[1]) + '（' + (r[1] / tot * 100).toFixed(0) + '%）' })]); }));
  }
  function closePause() { $('pause').hidden = true; loop.paused = false; }
  function anyCard() {
    var run = loop.run, q = h('input', { type: 'search', placeholder: '搜名字或描述' }), onlyAvail = h('input', { type: 'checkbox' });
    onlyAvail.checked = true;
    var list = h('div', { class: 'anylist' });
    var draw = function () {
      clear(list);
      var kw = q.value.trim();
      D.cards.filter(function (c) { if (c.s >= 30000) return false; if (onlyAvail.checked && !run.cardAvailable(c)) return false; if (!kw) return true; return (cardTitle(c) + cardDesc(c) + wname(c.s)).indexOf(kw) >= 0; }).slice(0, 80).forEach(function (c) {
        list.appendChild(h('button', { class: 'lvcard sm', onclick: function () { run.applyCard(c); toast('已获得：' + cardTitle(c)); draw(); } }, [c.m === 1 ? R.icon(c.s, 24) : h('div', { class: 'gen-ico', text: '✦' }), h('div', { class: 'grow' }, [h('b', { text: cardTitle(c) }), h('div', { class: 'desc', text: cardDesc(c) })])]));
      });
    };
    q.addEventListener('input', draw); onlyAvail.addEventListener('change', draw);
    var p = clear($('pause'));
    p.appendChild(h('div', { class: 'mbox tall' }, [h('div', { class: 'row-sb' }, [h('h3', { text: '任选升级卡' }), h('button', { class: 'btn sm', onclick: closePause }, '回到战斗')]), h('div', { class: 'row' }, [q, h('label', {}, [onlyAvail, ' 只看能拿的'])]), list]));
    draw();
  }

  function showResult() {
    var run = loop.run; loop.resultShown = true; releaseInput();
    var res = M.settle(P, run);
    save();
    var g = res.got;
    var box = clear($('pause'));
    box.appendChild(h('div', { class: 'mbox' }, [
      h('h2', { class: res.win ? 'win' : 'lose', text: res.win ? '胜利' : '失败' }),
      h('div', { class: 'stars big' }, [0, 1, 2].map(function (i) { return h('span', { class: i < res.stars ? 'on' : '' }, '★'); })),
      h('div', { class: 'small', style: 'text-align:center', text: res.win ? ('通关时剩 ' + Math.round((res.hpFrac || 0) * 100) + '% 生命值（50% 两星，95% 三星）') : ('进度 ' + Math.round(res.progress * 100) + '%，奖励按进度给') }),
      h('div', { class: 'small', text: '击杀 ' + res.kills + ' · 局内 Lv' + res.level + ' · ' + Math.floor(res.time) + ' 秒' }),
      dmgTable(run),
      h('div', { class: 'chips-row' }, [pill('coin', g.coin), pill('tp', g.techPoint), pill('ore', g.tiOre), g.diamond ? pill('dia', g.diamond) : null, h('span', { class: 'pill', text: '图纸 ' + g.design }), h('span', { class: 'pill', text: '冒险经验 ' + g.exp })]),
      g.gradeUps.length ? h('div', { class: 'small hl', text: '冒险等级提升到 ' + P.grade + '！' }) : null,
      g.chips.length ? h('div', { class: 'inv' }, g.chips.map(function (c) { return chipTile(c, null); })) : h('div', { class: 'small', text: g.trimmed ? '这局掉的芯片比较弱，已被自动分解' : '没有掉芯片（进度不到 1/3）' }),
      g.trimmed ? h('div', { class: 'small', text: '芯片超过 ' + M.CHIP_CAP + ' 个，已自动分解最弱的 ' + g.trimmed.n + ' 个（没装备的），得 ' + fmt(g.trimmed.coin) + ' 金币和图纸' }) : null,
      h('div', { class: 'btnrow', style: 'justify-content:center' }, [
        h('button', { class: 'btn', onclick: function () { exitBattle(); } }, '返回'),
        h('button', { class: 'btn gold', onclick: function () { exitBattle(); startBattle(res.win && run.ch < 300 ? run.ch + 1 : run.ch); } }, res.win ? '下一章' : '再来一次')
      ])
    ]));
    box.hidden = false;
    if (res.win && run.ch === viewCh) viewCh = Math.min(P.chapter, run.ch + 1);
  }
  function exitBattle() {
    loop.run = null; $('battle').hidden = true; $('pause').hidden = true; $('lvup').hidden = true;
    document.body.classList.remove('in-battle');
    wake(false);
    render();
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    var run = loop.run;
    if (!run) { loop.last = ts; return; }
    var dt = Math.min(0.1, (ts - loop.last) / 1000 || 0); loop.last = ts;
    if (!loop.paused && !run.choice && !run.over) {
      loop.acc += dt * loop.speed;
      var step = 1 / 60, n = 0;
      while (loop.acc >= step && n < 10) {
        if (P.cheat.god) { run.tower.inv = Math.max(run.tower.inv, 0.05); run.tower.immuneN = Math.max(run.tower.immuneN, 0); }
        run.update(step); loop.acc -= step; n++;
        if (run.choice || run.over) { loop.acc = 0; break; }
      }
      if (n >= 10) loop.acc = 0;
    }
    R.draw(run, { dmgText: P.settings.dmgText !== false });
    updateHUD();
    if (run.choice && !loop.lvupShown) showLvup();
    if (run.over && !loop.resultShown) showResult();
  }

  // ---------- 启动 ----------
  UI.boot = function () {
    D = GT.D;
    var loc = loadLocal(), broken = false;
    P = null;
    if (loc) { try { P = M.fix(loc); keepCopy('_bak', Store.raw); } catch (e) { broken = true; keepCopy('_bad', Store.raw); } }
    if (!P) P = M.newProfile();
    M.applyK(P.K || {});
    viewCh = P.chapter;
    R.setup($('cv'));
    bindInput();
    window.addEventListener('resize', function () { R.resize(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden && loop.run && !loop.run.over && !loop.run.choice) openPause(); if (document.hidden) save(); if (!document.hidden && loop.run) wake(true); });
    var hot = window.claude && window.claude.hot;
    if (hot && hot.data) { if (hot.data.tab) tab = hot.data.tab; if (hot.data.viewCh) viewCh = hot.data.viewCh; }
    if (hot && hot.snapshot) try { hot.snapshot(function () { return { tab: tab, viewCh: viewCh }; }); } catch (e) { }
    try { render(); }
    catch (e) { broken = true; keepCopy('_bad', Store.raw); P = M.newProfile(); M.applyK({}); tab = 'home'; viewCh = 1; render(); }
    if (broken) setTimeout(function () { toast('旧存档读不出来，已另存一份备份并重新开始'); }, 800);
    requestAnimationFrame(frame);
    if (GT.PWA) {
      if (navigator.serviceWorker && navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(function () { Store.offline = true; setCloud(Store.state); }, function () { Store.noSW = true; setCloud(Store.state); });
      else Store.noSW = true;
    }
    initRemote();
    setInterval(function () { if (!loop.run) renderTop(); }, 30000);
    if (!loc && !broken) setTimeout(function () { toast('欢迎！先打第 1 章，打完会掉芯片和资源。'); }, 600);
  };
})(GT);
