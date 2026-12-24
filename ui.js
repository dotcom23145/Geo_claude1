/* 界面 */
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

  // ---------- 顶栏 ----------
  function renderTop() {
    var t = clear($('top'));
    var res = function (cls, v, label) { return h('div', { class: 'res ' + cls, title: label }, [h('i'), h('span', { text: fmt(v) })]); };
    t.appendChild(h('div', { class: 'grade' }, [h('b', { text: 'Lv' + P.grade }), h('div', { class: 'gbar' }, h('div', { style: 'width:' + Math.min(100, P.gexp / M.gradeNeed(P.grade) * 100) + '%' }))]));
    t.appendChild(res('coin', P.coin, '金币'));
    t.appendChild(res('dia', P.diamond, '钻石'));
    t.appendChild(res('tp', P.techPoint, '科技点'));
    t.appendChild(res('ore', P.tiOre, '无人机矿'));
    t.appendChild(h('div', { id: 'cloud', class: 'cloud' }));
    setCloud(Store.state || 'local');
  }

  // ---------- 底部导航 ----------
  var TABS = [['home', '战斗'], ['chips', '芯片'], ['tech', '科技'], ['drone', '无人机'], ['shop', '商店'], ['codex', '图鉴'], ['cheat', '外挂']];
  function renderNav() {
    var n = clear($('nav'));
    TABS.forEach(function (tb) {
      n.appendChild(h('button', { class: tab === tb[0] ? 'on' : '', onclick: function () { tab = tb[0]; render(); } }, tb[1]));
    });
  }

  function render() {
    renderTop(); renderNav();
    var s = clear($('screen'));
    ({ home: scrHome, chips: scrChips, tech: scrTech, drone: scrDrone, shop: scrShop, codex: scrCodex, cheat: scrCheat })[tab](s);
  }
  UI.render = render;

  // ---------- 主页 ----------
  function reqPower(ch) { var L = D.levels[ch - 1]; return { atk: 500 * L.hp, hp: 1000 * L.atk }; }
  function scrHome(s) {
    viewCh = Math.max(1, Math.min(viewCh || P.chapter, P.chapter));
    var L = D.levels[viewCh - 1], st = M.computeStats(P), rq = reqPower(viewCh);
    var stars = P.stars[viewCh] || 0;
    var ratio = Math.min(st.atk / rq.atk, st.hp / rq.hp);
    var tag = ratio >= 1.3 ? ['轻松', 'ok'] : ratio >= 0.8 ? ['可以一战', 'mid'] : ['很吃力', 'bad'];
    s.appendChild(h('div', { class: 'card chapter' }, [
      h('div', { class: 'chrow' }, [
        h('button', { class: 'nav-btn', disabled: viewCh <= 1, onclick: function () { viewCh--; render(); } }, '◀'),
        h('div', { class: 'chtitle' }, [h('div', { class: 'small', text: '第 ' + viewCh + ' 章 / 300' }), h('div', { class: 'big', text: (D.levels[viewCh - 1].nm || '').replace('level', '星域 ') }),
          h('div', { class: 'stars' }, [0, 1, 2].map(function (i) { return h('span', { class: i < stars ? 'on' : '' }, '★'); }))]),
        h('button', { class: 'nav-btn', disabled: viewCh >= P.chapter, onclick: function () { viewCh++; render(); } }, '▶')
      ]),
      h('div', { class: 'kv' }, [h('span', { text: '敌人强度' }), h('b', { text: '×' + fmt(L.hp) })]),
      h('div', { class: 'kv' }, [h('span', { text: '你的攻击 / 建议' }), h('b', { text: fmt(st.atk) + ' / ' + fmt(rq.atk) })]),
      h('div', { class: 'kv' }, [h('span', { text: '你的血量 / 建议' }), h('b', { text: fmt(st.hp) + ' / ' + fmt(rq.hp) })]),
      h('div', { class: 'kv' }, [h('span', { text: '评估' }), h('b', { class: 'tag ' + tag[1], text: tag[0] })]),
      h('div', { class: 'rew' }, [
        h('div', { class: 'small', text: '每局奖励（按进度结算）' }),
        h('div', { class: 'chips-row' }, [pill('coin', L.run.coin), pill('tp', L.run.techPoint), pill('ore', L.run.tiOre), h('span', { class: 'pill', text: '图纸 ' + L.run.design5 }), h('span', { class: 'pill', text: '芯片 1~5' })]),
        h('div', { class: 'small', text: '首次星级奖励：' + L.tiers.map(function (t, i) { return (i + 1) + '★ ' + Object.keys(t).map(function (k) { return (M.RES_ZH[k] || k) + t[k]; }).join(' '); }).join('  ') })
      ]),
      h('button', { class: 'btn big-go', onclick: function () { startBattle(viewCh); } }, '开始战斗')
    ]));
    var pt = M.patrolPending(P);
    s.appendChild(h('div', { class: 'card' }, [
      h('div', { class: 'row-sb' }, [h('b', { text: '巡逻收益' }), h('span', { class: 'small', text: '已累计 ' + pt.hours.toFixed(1) + ' / 12 小时' })]),
      h('div', { class: 'chips-row' }, [pill('coin', pt.coin || 0), pill('tp', pt.techPoint || 0), pill('ore', pt.tiOre || 0)]),
      h('button', { class: 'btn', disabled: pt.hours < 0.02, onclick: function () { var g = M.claimPatrol(P); save(); toast('领取 ' + fmt(g.coin || 0) + ' 金币'); render(); } }, '领取')
    ]));
    var unl = M.unlockedWeapons(P);
    s.appendChild(h('div', { class: 'card' }, [
      h('b', { text: '可出现的武器（' + unl.length + '/11）' }),
      h('div', { class: 'wrow' }, GT.MAIN.map(function (sid) {
        var ok = unl.indexOf(sid) >= 0, u = M.weaponUnlock(sid);
        return h('div', { class: 'wico' + (ok ? '' : ' lock'), title: wname(sid) }, [R.icon(sid, 28), h('small', { text: ok ? wname(sid) : (u.grade ? '冒险' + u.grade + '级' : '通关第10章') })]);
      })),
      h('div', { class: 'small', text: '总场次 ' + P.runs + '  击杀 ' + fmt(P.stats.kills) })
    ]));
  }
  function pill(cls, v) { return h('span', { class: 'pill ' + cls }, [h('i'), fmt(v)]); }

  // ---------- 芯片 ----------
  var chipSlot = null, chipFilter = 'all';
  function chipCard(c, onclick, small) {
    var eq = M.isEquipped(P, c);
    return h('div', { class: 'chip q' + c.q + (eq ? ' eq' : '') + (small ? ' sm' : ''), onclick: onclick }, [
      h('div', { class: 'chip-top' }, [h('span', { text: M.SLOT_ZH[c.slot] }), h('span', { text: (c.s ? 'S·' : '') + M.Q_ZH[c.q] })]),
      h('div', { class: 'chip-main', text: (M.ATK_SLOTS[c.slot] ? '攻 ' : '血 ') + fmt(M.chipMain(c)) }),
      h('div', { class: 'chip-bot' }, [h('span', { text: 'Lv' + c.lv }), h('span', { text: 'T' + c.tier })]),
      c.isNew ? h('em', { class: 'new' }, 'NEW') : null,
      eq ? h('em', { class: 'eqm' }, '装备中') : null
    ]);
  }
  function scrChips(s) {
    var st = M.computeStats(P);
    s.appendChild(h('div', { class: 'card' }, [
      h('div', { class: 'row-sb' }, [h('b', { text: '塔属性' }), h('span', { class: 'small', text: '芯片 ' + P.chips.length + ' 个' })]),
      h('div', { class: 'stat-grid' }, [stat('攻击', fmt(st.atk)), stat('血量', fmt(st.hp)), stat('暴击率', st.crit.toFixed(1) + '%'), stat('暴击伤害', st.critDmg.toFixed(0) + '%')]),
      h('div', { class: 'btnrow' }, [
        h('button', { class: 'btn sm', onclick: function () { M.autoEquip(P); save(); render(); toast('已装上每个槽位最强的芯片'); } }, '一键装备最强'),
        h('button', { class: 'btn sm ghost', onclick: function () { var n = 0, coin = 0; P.chips.slice().forEach(function (c) { if (c.q === 0 && !M.isEquipped(P, c)) { coin += M.dismantle(P, c); n++; } }); save(); render(); toast('分解 ' + n + ' 个普通芯片，得 ' + fmt(coin) + ' 金币'); } }, '分解全部普通'),
        h('button', { class: 'btn sm ghost', onclick: function () { var n = 0; for (var guard = 0; guard < 500; guard++) { var did = false; for (var i = 0; i < P.chips.length; i++) { var c = P.chips[i]; if (c.q < 6 && M.mergeCandidates(P, c).length >= 2 && !M.isEquipped(P, c)) { M.merge(P, c); n++; did = true; break; } } if (!did) break; } save(); render(); toast(n ? '合成了 ' + n + ' 次' : '没有能合成的'); } }, '一键合成')
      ])
    ]));
    var grid = h('div', { class: 'slots' });
    M.SLOTS.forEach(function (sl) {
      var lv = P.lattice[sl] || 0, c = P.equipped[sl] ? M.chipByUid(P, P.equipped[sl]) : null;
      grid.appendChild(h('div', { class: 'slot' + (chipSlot === sl ? ' on' : ''), onclick: function () { chipSlot = chipSlot === sl ? null : sl; render(); } }, [
        h('div', { class: 'row-sb' }, [h('b', { text: M.SLOT_ZH[sl] }), h('span', { class: 'small', text: '格子 Lv' + lv })]),
        h('div', { class: 'small', text: '格子加成 +' + fmt(M.latticeVal(sl, lv)) + '%' }),
        c ? chipCard(c, null, true) : h('div', { class: 'empty', text: '空' })
      ]));
    });
    s.appendChild(grid);
    if (chipSlot) {
      var lv = P.lattice[chipSlot] || 0, cost = M.latticeCost(chipSlot, lv);
      s.appendChild(h('div', { class: 'card' }, [
        h('div', { class: 'row-sb' }, [h('b', { text: M.SLOT_ZH[chipSlot] + '格子 Lv' + lv + ' → ' + (lv + 1) }), h('span', { class: 'small', text: '+' + fmt(M.latticeVal(chipSlot, lv)) + '% → +' + fmt(M.latticeVal(chipSlot, lv + 1)) + '%' })]),
        cost ? h('div', { class: 'small', text: '需要 金币 ' + fmt(cost.coin) + '（有 ' + fmt(P.coin) + '），' + M.SLOT_ZH[chipSlot] + '图纸 ' + cost.design + '（有 ' + P.design[chipSlot] + '）' }) : h('div', { class: 'small', text: '已满级' }),
        h('div', { class: 'btnrow' }, [
          h('button', { class: 'btn sm', disabled: !cost, onclick: function () { if (M.latticeUp(P, chipSlot)) { save(); render(); } else toast('资源不够'); } }, '升级格子'),
          h('button', { class: 'btn sm ghost', disabled: !cost, onclick: function () { var n = 0; while (M.latticeUp(P, chipSlot)) n++; save(); render(); toast(n ? '升了 ' + n + ' 级' : '资源不够'); } }, '能升多少升多少')
        ])
      ]));
    }
    var filters = [['all', '全部']].concat(M.SLOTS.map(function (x) { return [x, M.SLOT_ZH[x]]; }));
    s.appendChild(h('div', { class: 'seg' }, filters.map(function (f) { return h('button', { class: (chipSlot || chipFilter) === f[0] ? 'on' : '', onclick: function () { chipFilter = f[0]; chipSlot = f[0] === 'all' ? null : f[0]; render(); } }, f[1]); })));
    var list = P.chips.filter(function (c) { var f = chipSlot || chipFilter; return f === 'all' || c.slot === f; })
      .sort(function (a, b) { return M.chipScore(b) - M.chipScore(a); });
    var inv = h('div', { class: 'inv' });
    list.slice(0, 240).forEach(function (c) { inv.appendChild(chipCard(c, function () { chipModal(c); })); });
    if (!list.length) inv.appendChild(h('div', { class: 'small', text: '还没有芯片。打关会掉 1~5 个。' }));
    s.appendChild(inv);
    if (list.length > 240) s.appendChild(h('div', { class: 'small', text: '只显示最强的 240 个' }));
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
    s.appendChild(h('div', { class: 'small pad', text: '每种武器有独立的 34 级研究：提升伤害系数，每 3 级解锁一项（多数是新的局内升级卡）。花费：金币 + 科技点。' }));
    GT.MAIN.forEach(function (sid) {
      var lv = P.research[sid] || 0, mx = M.researchMax(sid), ok = M.weaponUnlocked(P, sid), u = M.weaponUnlock(sid);
      var T = D.tech[String(sid)], coef = lv ? T.lv[lv - 1][1] : D.weapons[sid].f[0];
      s.appendChild(h('div', { class: 'card wcard' + (ok ? '' : ' lock'), onclick: function () { techSel = sid; render(); } }, [
        R.icon(sid, 36),
        h('div', { class: 'grow' }, [h('b', { text: wname(sid) }), h('div', { class: 'small', text: ok ? ('研究 ' + lv + '/' + mx + '  伤害系数 ' + (Math.round(coef * 100) / 100)) : ('未解锁：' + (u.grade ? '冒险等级 ' + u.grade : '通关第 10 章')) })]),
        h('div', { class: 'bar' }, h('div', { style: 'width:' + (lv / mx * 100) + '%' }))
      ]));
    });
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

  // ---------- 无人机 ----------
  function scrDrone(s) {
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
      h('div', { class: 'small', text: '战斗中点左上角暂停，还能：直接升级、任选升级卡、清屏、回满血。' })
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
  var hudBuilt = false;
  function startBattle(ch) {
    var run = M.startRun(P, ch);
    loop.run = run; loop.acc = 0; loop.paused = false; loop.speed = P.settings.speed || 1;
    loop.lvupShown = false; loop.resultShown = false;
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
  function buildHUD() {
    var hud = clear($('hud'));
    hud.appendChild(h('div', { class: 'hud-top' }, [
      h('button', { class: 'hbtn', onclick: openPause }, '❚❚'),
      h('div', { class: 'hud-mid' }, [h('div', { id: 'h-title', class: 'small' }), h('div', { class: 'prog' }, [h('div', { id: 'h-prog' }), h('i', { style: 'left:33.3%' }), h('i', { style: 'left:66.6%' })])]),
      h('button', { class: 'hbtn', id: 'h-speed', onclick: function () { loop.speed = loop.speed >= 3 ? 1 : loop.speed + 1; P.settings.speed = loop.speed; } }, '×1')
    ]));
    hud.appendChild(h('div', { class: 'hud-exp' }, [h('b', { id: 'h-lv' }), h('div', { class: 'ebar' }, h('div', { id: 'h-exp' }))]));
    hud.appendChild(h('div', { class: 'hud-w', id: 'h-w' }));
    hudBuilt = true; lastW = '';
  }
  var lastW = '';
  function updateHUD() {
    var run = loop.run; if (!run) return;
    var tm = Math.floor(run.t), du = Math.floor(run.duration);
    $('h-title').textContent = '第 ' + run.ch + ' 章  ' + pad(Math.floor(tm / 60)) + ':' + pad(tm % 60) + ' / ' + pad(Math.floor(du / 60)) + ':' + pad(du % 60) + '  击杀 ' + run.kills;
    $('h-prog').style.width = Math.min(100, run.t / run.duration * 100) + '%';
    $('h-lv').textContent = 'Lv' + run.level;
    $('h-exp').style.width = Math.min(100, run.exp / run.expNeed * 100) + '%';
    $('h-speed').textContent = '×' + loop.speed;
    var sig = run.wlist.map(function (w) { return w.sid + ':' + w.lv; }).join(',');
    if (sig !== lastW) {
      lastW = sig;
      var hw = clear($('h-w'));
      run.wlist.forEach(function (w) { hw.appendChild(h('div', { class: 'hw' }, [R.icon(w.sid, 22), h('small', { text: String(w.lv) })])); });
      run.drones.forEach(function (w) { hw.appendChild(h('div', { class: 'hw dr' }, [R.icon(w.sid, 18)])); });
    }
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function showLvup() {
    var run = loop.run; loop.lvupShown = true;
    var opts = run.choice.opts;
    var box = clear($('lvup'));
    box.appendChild(h('div', { class: 'lv-title', text: '升级！Lv' + run.level + (run.pendingLv > 1 ? '（还有 ' + (run.pendingLv - 1) + ' 次）' : '') }));
    opts.forEach(function (c, i) {
      var sid = c.m === 1 ? c.s : 0, picked = run.picks[c.id] || 0;
      var risky = (c.H && c.H.length) || /InstantDeathRisk|DeathCountDown|DeathTrade/.test(c.fx || '');
      box.appendChild(h('button', { class: 'lvcard' + (c.X ? ' gold' : '') + (c.m === 1 && c.sub === 0 ? ' neww' : '') + (risky ? ' risk' : ''), onclick: function () { pickCard(i); } }, [
        sid ? R.icon(sid, 34) : h('div', { class: 'gen-ico', text: '✦' }),
        h('div', { class: 'grow' }, [
          h('div', { class: 'row-sb' }, [h('b', { text: cardTitle(c) }), h('small', { text: (risky ? '有代价 · ' : '') + (sid ? wname(sid) : '通用') + (c.k && c.k < 99 ? ' ' + picked + '/' + c.k : '') })]),
          h('div', { class: 'desc', text: cardDesc(c) })
        ])
      ]));
    });
    box.hidden = false;
  }
  function pickCard(i) {
    var run = loop.run; if (!run || !run.choice) return;
    $('lvup').hidden = true;
    run.choose(i);
    loop.lvupShown = false;
  }
  function openPause() {
    var run = loop.run; if (!run) return;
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
    var run = loop.run; loop.resultShown = true;
    var res = M.settle(P, run);
    save();
    var g = res.got;
    var box = clear($('pause'));
    box.appendChild(h('div', { class: 'mbox' }, [
      h('h2', { class: res.win ? 'win' : 'lose', text: res.win ? '胜利' : '失败' }),
      h('div', { class: 'stars big' }, [0, 1, 2].map(function (i) { return h('span', { class: i < res.stars ? 'on' : '' }, '★'); })),
      h('div', { class: 'small', text: '进度 ' + Math.round(res.progress * 100) + '% · 击杀 ' + res.kills + ' · 局内 Lv' + res.level + ' · ' + Math.floor(res.time) + ' 秒' }),
      dmgTable(run),
      h('div', { class: 'chips-row' }, [pill('coin', g.coin), pill('tp', g.techPoint), pill('ore', g.tiOre), g.diamond ? pill('dia', g.diamond) : null, h('span', { class: 'pill', text: '图纸 ' + g.design }), h('span', { class: 'pill', text: '冒险经验 ' + g.exp })]),
      g.gradeUps.length ? h('div', { class: 'small hl', text: '冒险等级提升到 ' + P.grade + '！' }) : null,
      g.chips.length ? h('div', { class: 'inv' }, g.chips.map(function (c) { return chipCard(c, null, true); })) : h('div', { class: 'small', text: g.trimmed ? '这局掉的芯片比较弱，已被自动分解' : '没有掉芯片（进度不到 1/3）' }),
      g.trimmed ? h('div', { class: 'small', text: '芯片超过 ' + M.CHIP_CAP + ' 个，已自动分解最弱的 ' + g.trimmed.n + ' 个（没装备的），得 ' + fmt(g.trimmed.coin) + ' 金币和图纸' }) : null,
      h('div', { class: 'btnrow' }, [
        h('button', { class: 'btn', onclick: function () { exitBattle(); } }, '返回'),
        h('button', { class: 'btn ghost', onclick: function () { exitBattle(); startBattle(res.win && run.ch < 300 ? run.ch + 1 : run.ch); } }, res.win ? '下一章' : '再来一次')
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
