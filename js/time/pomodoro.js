/**
 * pomodoro.js —— 计时类渲染器（也是后面所有类共用的引擎）。
 *
 * 一行参数 = 一个预设：番茄 25/5、深度 50/10、喘息 5、正计时（work=0）。
 * 它只做两件事：帮你不被打断地待一会儿；结束时往账本记一笔。
 *
 * 对外只有一个入口 startWith({code, refId, title})。
 * 它永远不知道 refId 背后是待办还是一盆花 —— 这条单向原则一破，第四类就得改它。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U, C = 2 * Math.PI * 106;
  var el = {};
  var TOOL = null;

  var P = {
    code: null,
    phase: 'focus',      // focus | break
    status: 'idle',      // idle | running | paused
    totalMs: 0,
    remainMs: 0,
    endAt: 0,
    countUp: false,
    longBreak: false,
    pendingAutoBreak: false,
    startedAt: null,
    refId: null,
    focusTitle: '',
    pauses: 0
  };

  var ticker = null;
  var POMO_KEY = 'helperbox.pomodoro.v1';
  var beat = null;
  var TAB_ID = (function () {
    try {
      var k = 'helperbox.tab';
      var v = global.sessionStorage.getItem(k);
      if (!v) {
        v = 't' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        global.sessionStorage.setItem(k, v);
      }
      return v;
    } catch (e) {
      return 't' + Math.random().toString(36).slice(2);
    }
  })();

  function readPomo() {
    try {
      var raw = global.localStorage.getItem(POMO_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function savePomo() {
    try {
      var data = {
        v: 1,
        status: P.status,
        phase: P.phase,
        countUp: P.countUp,
        code: P.code,
        refId: P.refId,
        focusTitle: P.focusTitle,
        pauses: P.pauses,
        startedAt: P.startedAt ? P.startedAt.toISOString() : null,
        endAt: P.endAt || 0,
        remainMs: P.remainMs || 0,
        totalMs: P.totalMs || 0,
        restMin: Number(preset().rest) || 0,
        longBreak: P.longBreak,
        toolId: TOOL ? TOOL.id : null,
        tabId: TAB_ID,
        savedAt: Date.now()
      };
      global.localStorage.setItem(POMO_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function startBeat() {
    stopBeat();
    beat = setInterval(savePomo, 5000);
  }

  function stopBeat() {
    if (beat) { clearInterval(beat); beat = null; }
  }

  function clearPomo() {
    stopBeat();
    try { global.localStorage.removeItem(POMO_KEY); } catch (e) {}
  }

  function preset() { return (TOOL && TOOL.params) || { work: 25, rest: 5 }; }
  function settings() { return App.Store.getSettings(); }

  /** 专注工作区固定用「待办」，不跟着上一次看的书单/影单跑 */
  function taskTool() {
    var list = App.Store.tools('state');
    for (var i = 0; i < list.length; i++) if (list[i].name === '待办') return list[i];
    return App.Store.activeTool('state') || list[0] || null;
  }

  /** 当前挂着的对象（待办、一本书、一盆花）。番茄钟只知道有个 id，不知道它是什么。 */
  function focusEntity() {
    return P.refId ? App.Store.getEntity(P.refId) : null;
  }

  function renderFocusBar() {
    if (!el.focus) return;
    var en = focusEntity();
    if (en) {
      el.focus.hidden = false;
      el.focusTitle.textContent = en.title;
    } else {
      el.focus.hidden = true;
      el.focusTitle.textContent = '';
    }
  }

  /**
   * 模式分段控件。
   *
   * 不复用通用的 toolStrip：那一排 chip 是给四个渲染器通用的，
   * 放这里会跟别的页面长得一样，丢掉了「模式切换」这个语义。
   * 分段控件（iOS 那种）是市面番茄钟的通用做法——一眼看出有几个模式、
   * 现在在哪个、还有哪些没试过。
   */
  function renderModes() {
    var list = App.Store.tools('timer');
    if (!el.modes) return;
    if (!list.length) {
      el.modes.innerHTML = '<span class="muted">还没有计时器</span>';
      el.modes.onclick = null;
      return;
    }
    el.modes.innerHTML = list.map(function (t) {
      var p = t.params || {};
      var spec = Number(p.work) === 0
        ? '正计时'
        : ((Number(p.work) || 25) + '/' + (Number(p.rest) || 0));
      return '<button class="seg-item' + (t.id === (TOOL && TOOL.id) ? ' active' : '') + '" data-tool="' + U.esc(t.id) + '">' +
        '<span class="e">' + U.esc(t.emoji || '·') + '</span>' +
        '<span class="n">' + U.esc(t.name) + '</span>' +
        '<span class="s">' + U.esc(spec) + '</span>' +
        '</button>';
    }).join('');
    el.modes.onclick = function (e) {
      var b = e.target.closest('[data-tool]');
      if (!b) return;
      var id = b.getAttribute('data-tool');
      if (id !== (TOOL && TOOL.id)) pick(id);
    };
  }

  /**
   * 今日清单：和计时器并排放在左边。
   *
   * 这是市面番茄钟（TickTick）的核心做法——任务和计时器是同一个工作区，
   * 不用跳来跳去。点一条就直接为它开一段专注。
   *
   * 数据来自「待办」工具（每日型清单），结档后自然清空。
   */
  function renderTaskList() {
    if (!el.list) return;
    var tool = taskTool();
    var items = tool ? App.Store.entitiesByTool(tool.id) : [];
    var open = items.filter(function (it) { return it.status !== 'done'; });
    var usage = App.Store.usageByRef(new Date(0), new Date(Date.now() + 86400000));

    if (el.listN) el.listN.textContent = String(open.length);

    if (!open.length) {
      el.list.innerHTML = '<div class="plc-empty">' +
        (tool ? '「' + U.esc(tool.name) + '」是空的。<br>去板块页加一条，这里就能直接开计时。'
              : '还没有清单工具。<br>去板块页加一个。') +
        '</div>';
      return;
    }

    el.list.innerHTML = open.map(function (it) {
      var c = it.code ? App.Store.getCode(it.code) : null;
      var u = usage[it.id];
      var spentMin = u && u.totalS ? Math.round(u.totalS / 60) : 0;
      var estimate = Number(it.meta && it.meta.estimate) || 0;
      var meta = estimate
        ? spentMin + '/' + estimate + ' 分钟'
        : (spentMin ? '已投入 ' + spentMin + ' 分钟' : '');
      var over = estimate && spentMin > estimate;
      return '<button class="plc-row" data-pick="' + U.esc(it.id) + '">' +
        '<span class="plc-dot" style="' + (c ? 'background:' + U.esc(c.color) : '') + '"></span>' +
        '<span class="plc-t">' + U.esc(it.title) + '</span>' +
        (meta ? '<span class="plc-meta' + (over ? ' over' : '') + '">' + U.esc(meta) + '</span>' : '') +
        '<span class="plc-go">▶</span>' +
        '</button>';
    }).join('');
  }

  /**
   * 今日番茄点阵。
   *
   * 数今天完成了几段专注——用点阵不用数字，扫一眼就懂，
   * 这是 Forest 和 TickTick 都在用的做法。
   * 点数按今天的专注记录算，工作区口径：结档后归零。
   */
  function renderToday() {
    if (!el.today) return;
    var list = App.Store.queryLive({ kind: 'focus' });
    var totalS = 0;
    list.forEach(function (e) { totalS += Number(e.durationS) || 0; });
    var n = Math.min(list.length, 16);
    var every = Number(preset().longEvery) || 4;
    var pos = every > 0 && list.length ? (list.length % every || every) : 0;
    var dots = '';
    /* 至少画 4 个空位：点阵的位置先占住，
       等有了番茄再一颗颗填上，不会突然撑开一行。 */
    var slots = Math.max(4, n);
    for (var i = 0; i < slots; i++) {
      dots += '<span class="pomo-td' + (i < n ? ' on' : '') + (i === n - 1 ? ' cur' : '') + '"></span>';
    }

    var tool = taskTool();
    var tasks = tool ? App.Store.entitiesByTool(tool.id) : [];
    var done = 0;
    tasks.forEach(function (it) { if (it.status === 'done') done++; });

    var txt = list.length
      ? '今天 ' + U.fmtDur(totalS) + ' · ' + list.length + ' 段' +
        (every > 0 ? ' · 本轮 ' + pos + '/' + every : '') +
        (done ? ' · 完成 ' + done + ' 件' : '')
      : '今天还没有专注' + (done ? ' · 已完成 ' + done + ' 件' : '');
    el.today.innerHTML = dots + '<span class="pomo-today-text">' + U.esc(txt) + '</span>';
  }

  function phaseMs(phase) {
    var t = preset();
    if (phase === 'break') {
      var mins = P.longBreak ? (Number(t.longRest) || 15) : (Number(t.rest) || 0);
      return mins * 60000;
    }
    if (Number(t.work) === 0) return 0;
    return (Number(t.work) || 25) * 60000;
  }

  function resetTotal() {
    P.totalMs = phaseMs(P.phase);
    P.remainMs = P.totalMs;
  }

  function fmt(ms) {
    ms = Math.max(0, ms);
    var total = Math.ceil(ms / 1000);
    var m = Math.floor(total / 60), s = total % 60;
    return U.pad(m) + ':' + U.pad(s);
  }

  function codeInfo() {
    return P.code ? App.Store.getCode(P.code) : null;
  }

  function render() {
    /* activeTool 可能被别处改过（板块页点「开始这段」会切工具），
       每次都以它为准，否则换工具后界面还停在旧的。
       顺序很重要：先定下 TOOL，再画模式条。 */
    var active = App.Store.activeTool('timer');
    if (active && active.id !== (TOOL && TOOL.id)) TOOL = active;

    renderModes();
    renderFocusBar();
    renderTaskList();
    renderToday();

    var c = codeInfo();
    if (c) {
      el.codeDot.style.background = c.color;
      el.codeName.textContent = c.emoji + ' ' + c.label;
      el.codeNum.textContent = c.code;
      el.ring.style.stroke = c.color;
      el.code.disabled = false;
    } else {
      el.codeDot.style.background = '#C9C0B6';
      el.codeName.textContent = '先建一个科目';
      el.codeNum.textContent = '';
      el.code.disabled = true;
    }

    el.time.textContent = fmt(P.remainMs);
    el.phase.textContent = P.countUp ? '正计时'
      : (P.phase === 'break' ? (P.longBreak ? '长休息' : '休息') : '专注');

    var progress = P.totalMs ? 1 - (P.remainMs / P.totalMs) : 0;
    el.ring.style.strokeDasharray = C;
    el.ring.style.strokeDashoffset = C * progress;

    var t = preset();
    el.config.textContent = Number(t.work) === 0 ? '正计时' : ((Number(t.work) || 25) + ' / ' + (Number(t.rest) || 0));

    /* xl 是主按钮的「大」——市面番茄钟里它是整个界面唯一的重按钮。
       换文案时只换 primary/ghost，别把 xl 冲掉。 */
    if (P.countUp && P.status === 'running') {
      el.start.textContent = '完成';
      el.start.className = 'btn primary xl';
    } else if (P.status === 'running') {
      el.start.textContent = '暂停';
      el.start.className = 'btn ghost xl';
    } else if (P.status === 'paused') {
      el.start.textContent = '继续';
      el.start.className = 'btn primary xl';
    } else {
      el.start.textContent = P.phase === 'break'
        ? (P.longBreak ? '开始长休息' : '开始休息') : '开始';
      el.start.className = 'btn primary xl';
    }
    el.start.disabled = !c;

    var en = focusEntity();
    if (P.status === 'running') {
      el.hint.textContent = P.countUp
        ? (en ? '在为「' + en.title + '」计时，做完点「完成」' : '计时中，做完点「完成」')
        : (en ? '正在做：' + en.title : '已经开始，先不看手机');
    } else if (P.status === 'paused') {
      el.hint.textContent = '已暂停，剩余 ' + fmt(P.remainMs);
    } else if (en) {
      el.hint.textContent = '准备好了，点「开始」就为它计时';
    } else if (P.phase === 'break') {
      el.hint.textContent = P.longBreak
        ? '长休息 ' + Math.round(phaseMs('break') / 60000) + ' 分钟'
        : '休息一下，' + (Number(t.rest) || 0) + ' 分钟';
    } else {
      el.hint.textContent = c ? '选好科目就点开始，结束后自动记账' : '先去「编码」页建一个科目';
    }

    /* 专注中才露出来：想到别的事，先丢清单，不打断这一轮 */
    if (el.catch) el.catch.hidden = !(P.status === 'running' && P.phase === 'focus');
    if (el.skip) {
      el.skip.hidden = P.phase !== 'break';
      if (el.skipDot) el.skipDot.hidden = el.skip.hidden;
    }
  }

  function startTicker() {
    stopTicker();
    ticker = setInterval(function () {
      if (P.countUp) {
        var up = Date.now() - P.startedAt.getTime();
        el.time.textContent = fmt(up);
        /* 正计时没有终点，圆环按 25 分钟一圈循环，只是让它在动 */
        el.ring.style.strokeDashoffset = C * (1 - ((up % 1500000) / 1500000));
        return;
      }
      P.remainMs = P.endAt - Date.now();
      if (P.remainMs <= 0) {
        P.remainMs = 0;
        stopTicker();
        finish();
        return;
      }
      el.time.textContent = fmt(P.remainMs);
      var progress = P.totalMs ? 1 - (P.remainMs / P.totalMs) : 0;
      el.ring.style.strokeDashoffset = C * progress;
    }, 250);
  }

  function stopTicker() {
    if (ticker) { clearInterval(ticker); ticker = null; }
  }

  function start() {
    var other = readPomo();
    if (other && other.status === 'running' && other.tabId && other.tabId !== TAB_ID &&
        Date.now() - (Number(other.savedAt) || 0) < 8000) {
      U.toast('另一个窗口正在计时，这里先不开始');
      return;
    }
    if (!codeInfo()) return;
    if (P.status === 'running') { pause(); return; }

    if (P.countUp) {
      if (P.status === 'idle') P.pauses = 0;
      P.status = 'running';
      P.startedAt = new Date();
      P.totalMs = 0;
      P.remainMs = 0;
      startTicker();
      startBeat();
      savePomo();
      render();
      return;
    }

    if (P.status === 'idle') {
      P.pauses = 0;
      P.totalMs = phaseMs(P.phase);
      P.remainMs = P.totalMs;
      P.startedAt = new Date();
    }
    P.status = 'running';
    P.endAt = Date.now() + P.remainMs;
    startTicker();
    startBeat();
    savePomo();
    render();
  }

  function pause() {
    if (P.status !== 'running') return;
    if (P.countUp) return;                       // 正计时没有暂停，直接点完成
    P.remainMs = Math.max(0, P.endAt - Date.now());
    P.status = 'paused';
    if (P.phase === 'focus') P.pauses += 1;
    stopTicker();
    stopBeat();
    savePomo();
    render();
  }

  /** 正计时专用：手动收尾 */
  function finishNow() {
    var ms = P.startedAt ? (Date.now() - P.startedAt.getTime()) : 0;
    var durS = Math.round(ms / 1000);
    var started = P.startedAt;
    stopTicker();
    P.status = 'idle';
    P.startedAt = null;
    P.remainMs = 0;
    clearPomo();
    render();
    if (durS < 60) { U.toast('不到 1 分钟，先不记了'); return; }
    if (durS > 12 * 3600) {
      U.toast('这段计时跨度超过 12 小时，不能算一次专注；请按实际有效时长补记');
      return;
    }
    askSave(durS, started);
  }

  /** 切回标签页时补算：后台被节流，结束点可能已经过了 */
  function syncVisibility() {
    if (document.hidden) { savePomo(); return; }
    if (P.status === 'running' && !P.countUp && P.endAt && P.endAt <= Date.now()) {
      stopTicker();
      P.remainMs = 0;
      finish();
    }
  }

  /** 刷新/重开页面后，把还在跑的计时接回来 */
  function restorePomo() {
    var d = readPomo();
    if (!d || d.v !== 1) return;
    if (d.tabId && d.tabId !== TAB_ID && d.status === 'running' &&
        Date.now() - (Number(d.savedAt) || 0) < 8000) {
      U.toast('另一个窗口正在计时');
      return;
    }

    P.code = d.code && App.Store.getCode(d.code) ? d.code : P.code;
    P.refId = d.refId && App.Store.getEntity(d.refId) ? d.refId : null;
    P.focusTitle = d.focusTitle || '';
    P.pauses = Number(d.pauses) || 0;
    P.countUp = !!d.countUp;
    P.longBreak = !!d.longBreak;
    P.phase = d.phase === 'break' ? 'break' : 'focus';
    P.totalMs = Number(d.totalMs) || 0;
    P.remainMs = Number(d.remainMs) || 0;
    P.endAt = Number(d.endAt) || 0;
    P.startedAt = d.startedAt ? new Date(d.startedAt) : null;

    if (d.status === 'running') {
      if (P.countUp) {
        if (P.startedAt && Date.now() - P.startedAt.getTime() < 12 * 3600 * 1000) {
          P.status = 'running';
          startTicker();
          startBeat();
          render();
        } else {
          clearPomo();
        }
        return;
      }
      if (P.endAt > Date.now()) {
        P.status = 'running';
        P.remainMs = P.endAt - Date.now();
        startTicker();
        startBeat();
        render();
        return;
      }
      if (P.endAt && Date.now() - P.endAt < 12 * 3600 * 1000) {
        var durS = Math.round(P.totalMs / 1000);
        var started = P.startedAt || new Date(P.endAt - P.totalMs);
        var restMs = (Number(d.restMin) || 0) * 60000;
        P.status = 'idle';
        P.phase = restMs > 0 ? 'break' : 'focus';
        P.startedAt = null;
        resetTotal();
        render();
        askSave(durS, started);
        U.toast('你离开时这一段已经结束，记一笔吧');
        return;
      }
      clearPomo();
      return;
    }

    if (d.status === 'paused') {
      P.status = 'paused';
      render();
      return;
    }

    clearPomo();
  }

  function beep() {
    try {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      var ctx = new AC();
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.value = 0.07;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.12);
      setTimeout(function () { try { ctx.close(); } catch (e) {} }, 300);
    } catch (e) {}
  }

  function maybeAutoStart() {
    if (!P.pendingAutoBreak) return;
    P.pendingAutoBreak = false;
    if (settings().autoNext && P.status === 'idle' && P.phase === 'break') {
      setTimeout(function () {
        if (P.status === 'idle' && P.phase === 'break') start();
      }, 350);
    }
  }

  function finish() {
    if (settings().soundOn !== false) beep();

    if (P.phase === 'break') {
      U.toast('休息结束，回来吧');
      U.notify('休息结束', { body: '回来吧，开始下一段', tag: 'pomodoro' });
      P.phase = 'focus';
      P.status = 'idle';
      P.longBreak = false;
      P.pendingAutoBreak = false;
      P.startedAt = null;
      resetTotal();
      clearPomo();
      render();
      if (settings().autoNext) {
        setTimeout(function () {
          if (P.status === 'idle' && P.phase === 'focus') start();
        }, 350);
      }
      return;
    }

    var every = Number(preset().longEvery) || 4;
    var todayCount = App.Store.queryLive({ kind: 'focus' }).length;
    var isLong = every > 0 && (todayCount + 1) % every === 0;
    var breakMin = isLong ? (Number(preset().longRest) || 15) : (Number(preset().rest) || 0);
    var restMs = breakMin * 60000;

    var durS = Math.round(P.totalMs / 1000);
    var started = P.startedAt || new Date(Date.now() - P.totalMs);
    P.status = 'idle';
    P.longBreak = isLong;
    P.phase = restMs > 0 ? 'break' : 'focus';
    P.pendingAutoBreak = !!settings().autoNext && P.phase === 'break';
    P.startedAt = null;
    resetTotal();
    clearPomo();
    render();
    askSave(durS, started);
    U.toast(isLong ? '完成一轮，该长休息了' : '专注完成，记一笔吧');
  }

  /** 结束后补一句话。AI 解析留给后面，这里先手动。 */
  function askSave(durS, startedAt) {
    var c = codeInfo();
    var en = focusEntity();
    var bindId = P.refId;                       /* 这一段算给谁，弹窗里可以改 */
    var estMin = Number(en && en.meta && en.meta.estimate) || 0;
    var actualMin = Math.max(1, Math.round(durS / 60));
    var handled = false;
    var planLine = estMin
      ? '预计 ' + estMin + ' 分钟 · 实际 ' + actualMin + ' 分钟' +
        (actualMin > estMin ? '（超时 ' + (actualMin - estMin) + ' 分钟）' : '')
      : '';
    if (P.pauses) planLine += (planLine ? ' · ' : '') + '中途暂停 ' + P.pauses + ' 次';
    var linkedTool = en && en.toolId ? App.Store.getTool(en.toolId) : null;
    var isTodo = !!(linkedTool && linkedTool.name === '待办');
    var subProgress = isTodo ? App.Store.subtaskProgress(en) : { total: 0, done: 0, left: 0 };
    var openSubs = isTodo && en.meta && Array.isArray(en.meta.subtasks)
      ? en.meta.subtasks.filter(function (s) { return !s.done; }).slice(0, 4)
      : [];
    var subsHTML = openSubs.length ? '<div class="pm-substeps"><span class="field-label">这段推进了哪一步（可多选）</span>' +
      openSubs.map(function (s) {
        return '<label class="nu-chip"><input type="checkbox" value="' + U.esc(s.id) + '"> ' + U.esc(s.title) + '</label>';
      }).join('') +
      '<small class="hb-field-help">已完成 ' + subProgress.done + '/' + subProgress.total + ' 步；勾选后随这次专注一起保存。</small></div>' : '';

    /* 人可能切去别的窗口了。toast 只在页面里喊，桌面通知才喊得动人。
       正计时手动收尾走的也是这条路，所以通知放这儿，不放在 finish()。 */
    U.notify('这一段专注结束了', {
      body: actualMin + ' 分钟' + (en ? ' · 算给「' + en.title + '」' : '') + '，点一下记一笔',
      tag: 'pomodoro'
    });

    var root = U.openModal(
      '<div class="nx-pm-done">' +
      '<span class="nx-eyebrow">SESSION COMPLETE</span>' +
      '<div class="nx-pmd-hero"><b>' + actualMin + '<small>分钟</small></b>' +
      '<div class="nx-pmd-copy"><span>' + (c ? U.esc(c.emoji + ' ' + c.label) : '专注') + '</span>' +
      '<p>' + U.esc(planLine || '这一段已经结束，记下来才算数。') + '</p></div></div>' +
      (en ? '<div class="nx-pmd-bind" id="pm-bind">' +
        '<span class="bind-k">算给</span>' +
        '<span class="bind-v">' + U.esc(en.title) + '</span>' +
        '<button class="bind-x" id="pm-unlink">不挂在这条上</button>' +
        '</div>' : '') +
      (en && en.status !== 'done' ? '<label class="nx-pmd-check">' +
        '<input type="checkbox" id="pm-done"> <span>这件事做完了</span>' +
        '</label>' : '') +
      subsHTML +
      '<div class="nx-pmd-fields">' +
      '<label class="nx-pmd-field"><span>刚才做了什么（可留空）</span>' +
      '<input class="field" id="pm-title" placeholder="一句话，5 秒就够" autocomplete="off" maxlength="60"></label>' +
      '<label class="nx-pmd-field"><span>备注（可选）</span>' +
      '<input class="field" id="pm-note" maxlength="200" autocomplete="off"></label>' +
      '<label class="nx-pmd-field"><span>下一步（可选）</span>' +
      '<input class="field" id="pm-next" maxlength="80" autocomplete="off" placeholder="例如：明天补完第二段">' +
      '<small class="hb-field-help">填写后会更新当前对象，已经完成时则自动生成一条新待办。</small></label>' +
      '</div>' +
      '<div class="modal-actions nx-pmd-actions">' +
      '<button class="btn ghost" id="pm-skip">不记录</button>' +
      '<button class="btn primary" id="pm-save">记下来</button>' +
      '</div></div>',
      function (root) {
        var input = root.querySelector('#pm-title');
        if (P.focusTitle) input.value = P.focusTitle;

        var unlink = root.querySelector('#pm-unlink');
        if (unlink) {
          unlink.addEventListener('click', function () {
            bindId = null;
            var row = root.querySelector('#pm-bind');
            row.innerHTML = '<span class="bind-k">算给</span><span class="bind-v muted">不挂任何对象</span>';
          });
        }

        function addNextTodo(text, sourceTitle) {
          if (!text) return null;
          var list = App.Store.tools('state');
          var todo = null;
          for (var i = 0; i < list.length; i++) if (list[i].name === '待办') { todo = list[i]; break; }
          if (!todo) return null;
          return App.Store.addEntity({
            kind: 'item', toolId: todo.id, code: todo.code || P.code,
            title: '下一步：' + text, status: 'open',
            meta: { sourceTool: '专注', sourceTitle: sourceTitle || '', createdFromFocus: true }
          });
        }
        function save() {
          if (handled) return;
          var title = input.value.trim();
          var nextAction = root.querySelector('#pm-next').value.trim();
          var subChecks = root.querySelectorAll('.pm-substeps input:checked');
          var finishedSubtaskIds = [];
          Array.prototype.forEach.call(subChecks, function (cb) { finishedSubtaskIds.push(cb.value); });
          App.Store.addEvent({
            code: P.code,
            kind: 'focus',
            toolId: TOOL ? TOOL.id : null,
            refId: bindId,
            startedAt: startedAt,
            durationS: durS,
            title: title || (P.focusTitle || '专注 ' + Math.round(durS / 60) + ' 分钟'),
            note: root.querySelector('#pm-note').value.trim(),
            extra: { pauses: P.pauses, nextAction: nextAction, finishedSubtaskIds: finishedSubtaskIds }
          });
          var doneEl = root.querySelector('#pm-done');
          var markDone = !!(doneEl && doneEl.checked && bindId);
          var linked = bindId ? App.Store.getEntity(bindId) : null;
          var subChecks = root.querySelectorAll('.pm-substeps input:checked');
          if (subChecks.length && linked && linked.meta && Array.isArray(linked.meta.subtasks)) {
            var finishedIds = {};
            Array.prototype.forEach.call(subChecks, function (cb) { finishedIds[cb.value] = true; });
            var nextSubs = linked.meta.subtasks.map(function (s) {
              var copy = Object.assign({}, s);
              if (finishedIds[copy.id] && !copy.done) {
                copy.done = true;
                copy.doneAt = new Date().toISOString();
              }
              return copy;
            });
            App.Store.updateEntity(linked.id, {
              meta: Object.assign({}, linked.meta, { subtasks: nextSubs })
            });
            linked = App.Store.getEntity(bindId);
          }
          if (markDone && linked && linked.status !== 'done') {
            var ent = App.Store.getEntity(bindId);
            App.Store.updateEntity(bindId, {
              status: 'done',
              meta: Object.assign({}, (ent && ent.meta) || {}, { doneAt: new Date().toISOString(), nextAction: nextAction || undefined })
            });
            var task = taskTool();
            if (task && task.name === '待办' && ent.toolId === task.id) {
              App.Store.addEvent({
                kind: 'itemDone', toolId: task.id, refId: bindId,
                code: ent.code || task.code || P.code, durationS: 0,
                title: '做了：' + ent.title
              });
            }
          } else if (!markDone && bindId && nextAction) {
            var cur = App.Store.getEntity(bindId);
            App.Store.updateEntity(bindId, {
              status: cur && cur.status === 'open' ? 'doing' : (cur ? cur.status : 'open'),
              meta: Object.assign({}, (cur && cur.meta) || {}, { nextAction: nextAction })
            });
          }
          var nextTodo = addNextTodo(nextAction, linked ? linked.title : title);
          P.refId = null;
          P.focusTitle = '';
          P.pauses = 0;
          handled = true;
          clearPomo();
          U.closeModal();
          U.toast(nextTodo ? '已记下；下一步已加入待办'
            : markDone ? '已记下，这件事也完成了'
            : (bindId ? '已记下，并计到这件的头上' : '已记入账本'));
          render();
          maybeAutoStart();
        }
        root.querySelector('#pm-save').addEventListener('click', save);
        root.querySelector('#pm-skip').addEventListener('click', function () {
          P.refId = null;
          P.focusTitle = '';
          P.pauses = 0;
          handled = true;
          clearPomo();
          U.closeModal();
          U.toast('未记录');
          render();
          maybeAutoStart();
        });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') save();
        });
        root.querySelector('#pm-next').addEventListener('keydown', function (e) {
          if (e.key === 'Enter') save();
        });
        setTimeout(function () { input.focus(); input.select(); }, 40);
      },
      function () {
        if (handled) return;
        P.refId = null;
        P.focusTitle = '';
        P.pauses = 0;
        P.startedAt = null;
        clearPomo();
        render();
        maybeAutoStart();
        U.toast('这一段没有记录');
      }
    );
    return root;
  }

  function reset() {
    var elapsed = P.countUp
      ? (P.startedAt ? Date.now() - P.startedAt.getTime() : 0)
      : (P.totalMs - P.remainMs);
    var running = P.status !== 'idle';

    function doReset() {
      stopTicker();
      P.status = 'idle';
      P.phase = 'focus';
      P.focusTitle = '';
      P.refId = null;
      P.startedAt = null;
      P.pauses = 0;
      P.longBreak = false;
      P.pendingAutoBreak = false;
      resetTotal();
      clearPomo();
      render();
    }

    if (running && P.phase === 'focus' && elapsed > 60000 && codeInfo()) {
      var mins = Math.round(elapsed / 60000);
      todayModal(mins, function (keep, reason) {
        if (keep) {
          App.Store.addEvent({
            code: P.code,
            kind: 'focus',
            toolId: TOOL ? TOOL.id : null,
            startedAt: P.startedAt || new Date(Date.now() - elapsed),
            durationS: Math.round(elapsed / 1000),
            title: '中断的专注 ' + mins + ' 分钟',
            note: reason ? '中断原因：' + reason : ''
          });
          U.toast('已记录中断的 ' + mins + ' 分钟');
        }
        doReset();
      });
    } else {
      doReset();
    }
  }

  function todayModal(mins, cb) {
    U.openModal(
      '<h2>要重置吗</h2>' +
      '<p class="sub">已经专注了 ' + mins + ' 分钟</p>' +
      '<div class="modal-field">' +
      '<label class="field-label">为什么停下（可选）</label>' +
      '<select class="field" id="pr-reason">' +
      '<option value="">不填</option>' +
      '<option>被叫走</option>' +
      '<option>换任务</option>' +
      '<option>不想做</option>' +
      '<option>其他</option>' +
      '</select>' +
      '</div>' +
      '<div class="modal-actions" style="justify-content:space-between">' +
      '<button class="btn ghost" id="pr-drop">丢弃</button>' +
      '<button class="btn primary" id="pr-keep">记录这 ' + mins + ' 分钟</button>' +
      '</div>',
      function (root) {
        root.querySelector('#pr-keep').addEventListener('click', function () {
          var reason = root.querySelector('#pr-reason').value;
          U.closeModal();
          cb(true, reason);
        });
        root.querySelector('#pr-drop').addEventListener('click', function () {
          U.closeModal();
          cb(false, '');
        });
      }
    );
  }

  /** 改的是「这个工具模板」的参数，不是全局设置 */
  function openConfig() {
    if (!TOOL) return;
    var t = preset();
    U.openModal(
      '<h2>' + U.esc(TOOL.name) + ' · 时长</h2>' +
      '<p class="sub">这是工具本身的参数，改完每次用它都是这个时长。专注填 0 就是正计时。</p>' +
      '<div class="dur-row">' +
      '<div style="flex:1">' +
      '<label class="field-label">专注</label>' +
      '<input class="field" id="cfg-focus" type="number" min="0" max="180" value="' + (Number(t.work) || 0) + '">' +
      '<div class="mini-label">分钟</div>' +
      '</div>' +
      '<div style="flex:1">' +
      '<label class="field-label">休息</label>' +
      '<input class="field" id="cfg-break" type="number" min="0" max="60" value="' + (Number(t.rest) || 0) + '">' +
      '<div class="mini-label">分钟</div>' +
      '</div>' +
      '</div>' +
      '<div class="dur-row">' +
      '<div style="flex:1">' +
      '<label class="field-label">长休息</label>' +
      '<input class="field" id="cfg-long" type="number" min="0" max="120" value="' + (Number(t.longRest) || 15) + '">' +
      '<div class="mini-label">分钟</div>' +
      '</div>' +
      '<div style="flex:1">' +
      '<label class="field-label">每几个番茄</label>' +
      '<input class="field" id="cfg-every" type="number" min="0" max="12" value="' + (Number(t.longEvery) || 4) + '">' +
      '<div class="mini-label">个</div>' +
      '</div>' +
      '</div>' +
      '<label class="modal-check"><input type="checkbox" id="cfg-auto"' + (settings().autoNext ? ' checked' : '') + '> 休息结束自动开始下一段</label>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="cfg-cancel">取消</button>' +
      '<button class="btn primary" id="cfg-save">保存</button>' +
      '</div>',
      function (root) {
        root.querySelector('#cfg-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#cfg-save').addEventListener('click', function () {
          var f = Math.max(0, Math.min(180, parseInt(root.querySelector('#cfg-focus').value, 10) || 0));
          var b = Math.max(0, Math.min(60, parseInt(root.querySelector('#cfg-break').value, 10) || 0));
          var lr = Math.max(0, Math.min(120, parseInt(root.querySelector('#cfg-long').value, 10) || 0));
          var le = Math.max(0, Math.min(12, parseInt(root.querySelector('#cfg-every').value, 10) || 0));
          var params = Object.assign({}, TOOL.params, { work: f, rest: b, longRest: lr, longEvery: le });
          App.Store.updateTool(TOOL.id, { params: params });
          App.Store.setSettings({ autoNext: !!root.querySelector('#cfg-auto').checked });
          TOOL = App.Store.getTool(TOOL.id);
          P.countUp = f === 0;
          P.longBreak = false;
          if (P.status === 'idle') { P.phase = 'focus'; resetTotal(); }
          U.closeModal();
          render();
        });
      }
    );
  }

  function pick(id) {
    if (P.status === 'running') { U.toast('先停下来再换'); return; }
    App.Store.setActiveTool('timer', id);
    TOOL = App.Store.getTool(id);
    P.countUp = Number(preset().work) === 0;
    P.phase = 'focus';
    P.status = 'idle';
    P.pauses = 0;
    P.longBreak = false;
    P.pendingAutoBreak = false;
    if (TOOL && TOOL.code && App.Store.getCode(TOOL.code)) {
      P.code = TOOL.code;
      App.Store.setSettings({ lastCode: TOOL.code });
    }
    resetTotal();
    render();
  }

  /** 断开「算给谁」，计时不受影响 */
  function unbind() {
    if (!P.refId) return;
    P.refId = null;
    P.focusTitle = '';
    render();
    U.toast('已断开，这段专注不再算给它');
  }

  /**
   * 专注中想到别的事：丢进清单，计时不停。
   * 这是清单类和计时类的最小一次互通 —— 番茄钟不知道清单长什么样，
   * 它只调 Store.addEntity。
   */
  function quickCatch() {
    var tool = taskTool();
    var code = P.code || App.Store.getSettings().lastCode;
    U.openModal(
      '<h2>想到什么了</h2>' +
      '<p class="sub">丢进「' + U.esc(tool ? tool.name : '清单') + '」，计时不会停。</p>' +
      '<div class="modal-field">' +
      '<input class="field" id="qc-title" placeholder="一句话就行，回头再想" autocomplete="off" maxlength="80">' +
      '</div>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="qc-cancel">算了</button>' +
      '<button class="btn primary" id="qc-save">丢进去</button>' +
      '</div>',
      function (root) {
        var input = root.querySelector('#qc-title');
        function save() {
          var v = input.value.trim();
          if (!v) { input.focus(); return; }
          if (!tool) { U.toast('先去「清单」页建一个清单'); return; }
          try {
            App.Store.addEntity({ kind: 'item', toolId: tool.id, title: v, code: code, status: 'open' });
            U.closeModal();
            U.toast('已丢进「' + tool.name + '」，计时没停');
          } catch (err) {
            U.toast(err.message);
          }
        }
        root.querySelector('#qc-save').addEventListener('click', save);
        root.querySelector('#qc-cancel').addEventListener('click', U.closeModal);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        setTimeout(function () { input.focus(); }, 40);
      }
    );
  }

  function bind() {
    el.code.addEventListener('click', function () {
      U.pickCode({
        current: P.code,
        title: '这次做什么',
        onPick: function (code) {
          P.code = code;
          App.Store.setSettings({ lastCode: code });
          render();
        }
      });
    });
    el.start.addEventListener('click', function () {
      if (P.countUp && P.status === 'running') { finishNow(); return; }
      start();
    });
    el.reset.addEventListener('click', reset);
    el.config.addEventListener('click', openConfig);
    if (el.skip) el.skip.addEventListener('click', function () {
      if (P.phase === 'break') finish();
    });
    document.addEventListener('visibilitychange', syncVisibility);
    global.addEventListener('pagehide', savePomo);
    global.addEventListener('storage', function (e) {
      if (e.key !== POMO_KEY || !e.newValue) return;
      var d = null;
      try { d = JSON.parse(e.newValue); } catch (err) { return; }
      if (d.tabId && d.tabId !== TAB_ID && d.status === 'running' && P.status === 'running') {
        pause();
        U.toast('另一个窗口开始计时，这里已暂停');
      }
    });
    if (el.focusX) el.focusX.addEventListener('click', unbind);
    if (el.catch) el.catch.addEventListener('click', quickCatch);

    /* 今日清单：点一条就为它开一段专注。
       清单 → 计时是单向调用，番茄钟不知道清单长什么样。 */
    if (el.list) {
      el.list.onclick = function (e) {
        var b = e.target.closest('[data-pick]');
        if (!b) return;
        var it = App.Store.getEntity(b.getAttribute('data-pick'));
        if (!it) return;
        var started = App.Pomodoro.startWith({ code: it.code, refId: it.id, title: it.title });
        if (started === false) return;
        render();
      };
    }
  }

  App.Pomodoro = {
    selectTimer: function (id) {
      if (!TOOL || TOOL.id !== id) pick(id);
    },
    init: function () {
      U = App.UI;
      el.modes = document.getElementById('pomo-tools');
      el.code = document.getElementById('pomo-code');
      el.codeDot = document.getElementById('pomo-code-dot');
      el.codeName = document.getElementById('pomo-code-name');
      el.codeNum = document.getElementById('pomo-code-num');
      el.time = document.getElementById('pomo-time');
      el.phase = document.getElementById('pomo-phase');
      el.ring = document.getElementById('pomo-ring');
      el.start = document.getElementById('pomo-start');
      el.reset = document.getElementById('pomo-reset');
      el.skip = document.getElementById('pomo-skip');
      el.skipDot = document.getElementById('pomo-skip-dot');
      el.config = document.getElementById('pomo-config');
      el.hint = document.getElementById('pomo-hint');
      el.focus = document.getElementById('pomo-focus');
      el.focusTitle = document.getElementById('pomo-focus-title');
      el.focusX = document.getElementById('pomo-focus-x');
      el.catch = document.getElementById('pomo-catch');
      el.list = document.getElementById('pomo-list');
      el.listN = document.getElementById('pomo-list-n');
      el.today = document.getElementById('pomo-today');

      TOOL = App.Store.activeTool('timer');
      P.countUp = Number(preset().work) === 0;

      var s = App.Store.getSettings();
      P.code = (TOOL && TOOL.code) || s.lastCode;
      if (!P.code || !App.Store.getCode(P.code)) {
        var first = App.Store.codes()[0];
        P.code = first ? first.code : null;
      }
      resetTotal();
      bind();
      render();
      setTimeout(restorePomo, 0);

      App.Store.on(function (type) {
        if (type === 'codes' || type === 'tools') {
          TOOL = App.Store.activeTool('timer');
          render();
          return;
        }
        /* 记完一笔专注、今日清单有变化，都要点阵和清单跟着更新 */
        if (type === 'events' || type === 'entities') render();
      });
    },

    /**
     * 外部入口：任何类都能带着自己的对象来跑一段专注。
     * opts = { code, refId, title, auto }。auto 默认 true —— 点了「▶」就是要现在开始。
     */
    startWith: function (opts) {
      opts = opts || {};
      if (P.status === 'running') { U.toast('正在计时，先停一下'); return false; }
      if (opts.code && App.Store.getCode(opts.code)) {
        P.code = opts.code;
        App.Store.setSettings({ lastCode: opts.code });
      }
      P.refId = opts.refId || null;
      P.focusTitle = (opts.title || '').trim();
      P.phase = 'focus';
      P.status = 'idle';
      P.pauses = 0;
      P.countUp = Number(preset().work) === 0;
      resetTotal();
      render();
      if (opts.auto !== false && codeInfo()) start();
      return true;
    },

    render: render
  };
})(window);
