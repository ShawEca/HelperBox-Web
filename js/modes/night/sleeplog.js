/**
 * sleeplog.js —— 入睡三段（熬夜模式第一个「有自己界面」的工具页）。
 *
 * 这一页只做一件事：把四个时刻（上床 / 闭眼 / 醒来 / 离床）变成
 * 「在床 / 实睡 / 效率 / 睡眠中点」，并且把中间被偷走的那两段画出来。
 *
 * 三条纪律与 tools.js 一致：
 *   1. 算法不在这里：在床、实睡、效率全来自 App.Models.sleeplog.compute()。
 *      页面只负责把数摆上去。两处各算一遍，迟早会打架。
 *   2. 写盘只走 App.Night.data.writeSleepTimes()，不自己拼事件。
 *   3. 不确定就不填：四个时刻缺一个就显示「—」，不给一个算不出来的效率。
 *
 * 重画策略：DOM 只建一次，之后 paint() 只改数字和位置。
 * 整页 innerHTML 重写会把正在输入的 time 控件清掉，用户每敲一下都掉焦点。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;

  /* draft 是「正在编辑的这一夜」。tst/latency/waso/times 为 null 表示没填，
     不是 0——0 分钟入睡和「不知道」必须区分开。 */
  var draft = null;
  var key = null;
  var saveTimer = null;
  var savedAt = null;      /* 本次会话里刚保存的时刻，只用来显示「已保存 20:41」 */
  var hasRecord = false;   /* 这一夜账本上已经有记录了 */
  var lastError = '';      /* 写盘被拦下的原因，显示在标题右边 */
  var el = {};
  var bound = false;

  function D() { return App.Night && App.Night.data; }
  function M() { return App.Models && App.Models.sleeplog; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cfg() {
    var n = (App.Modes && App.Modes.NIGHT) || {};
    return { nightStartHour: n.nightStartHour, dawnHour: n.dawnHour };
  }
  function sleepTool() {
    var list = (App.Store && App.Store.tools) ? (App.Store.tools() || []) : [];
    for (var i = 0; i < list.length; i++) if (list[i].name === '睡眠') return list[i];
    return null;
  }
  function mmdd(k) {
    if (!k || k.length < 10) return '';
    return Number(k.slice(5, 7)) + '/' + Number(k.slice(8, 10));
  }

  /* ───────────────────── 这一夜的边界 ───────────────────── */

  function latestKey() {
    var d = D();
    if (!d) return null;
    return d.nightKeyOf(new Date()) || d.recentNightKeys(1)[0] || null;
  }
  function shiftKey(k, delta) {
    if (!k) return null;
    var y = Number(k.slice(0, 4)), mo = Number(k.slice(5, 7)) - 1, day = Number(k.slice(8, 10));
    var d = new Date(y, mo, day + delta);
    function pad(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function canGo(k, delta) {
    var next = shiftKey(k, delta);
    if (!next) return false;
    if (delta > 0 && next > latestKey()) return false;
    /* 只回看 30 夜：再往前是一本没有入口的旧账，翻下去只会让人以为记过。 */
    if (delta < 0 && next < shiftKey(latestKey(), -30)) return false;
    return true;
  }

  /* 某个时刻（"HH:MM"）落在这—夜的哪个绝对时刻 */
  function toISO(k, clock) {
    var min = M().clockToMin(clock);
    if (min == null || !k) return null;
    var y = Number(k.slice(0, 4)), mo = Number(k.slice(5, 7)) - 1, day = Number(k.slice(8, 10));
    return new Date(y, mo, day, 0, min, 0, 0).toISOString();
  }

  /* ───────────────────── 读这一夜 ───────────────────── */

  function recordOf(k) {
    var d = D();
    if (!d || !k) return null;
    var list = d.nightEvents(k) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      /* 只认「有上床时刻、不是补觉」的那条：补觉是另一笔账，
         拿它当主睡会把一整夜写成 90 分钟。 */
      if (e.extra && e.extra.bedAt && !e.extra.planEventId) return e;
    }
    return null;
  }

  function load(k) {
    key = k;
    var rec = recordOf(k);
    var src = rec ? M().fromRecord(rec.extra) : {};
    draft = {
      bed: src.bed || '',
      eye: src.eye || '',
      wake: src.wake || '',
      out: src.out || '',
      tst: src.tstMin != null ? src.tstMin : null,
      latency: src.latencyMin != null ? src.latencyMin : null,
      waso: src.wasoMin != null ? src.wasoMin : null,
      times: src.times != null ? src.times : null
    };
    /* rec.startedAt 是上床时刻，不是保存时刻，不能拿来当「已保存」显示 */
    savedAt = null;
    hasRecord = !!rec;
    lastError = '';
  }

  /**
   * draft 用的是页面上的短名（tst / latency / waso），compute 用的是带单位的
   * 长名（tstMin / latencyMin / wasoMin）。这层映射只写一次——
   * 之前直接把手表读数当 tstMin 的兄弟字段传过去，结果「实睡」永远回落成上限，
   * 界面上看着填了、其实算法没收到。
   */
  function calcInput() {
    return {
      bed: draft.bed,
      eye: draft.eye,
      wake: draft.wake,
      out: draft.out,
      tstMin: draft.tst,
      latencyMin: draft.latency,
      wasoMin: draft.waso,
      times: draft.times
    };
  }
  function calc() { return M().compute(calcInput(), cfg()); }

  /* ───────────────────── 写这一夜 ───────────────────── */

  function persist() {
    var d = D();
    if (!d || !key || !draft) return;
    if (!M().complete(draft)) { lastError = '时刻不齐，先不保存'; paintSave(); return; }
    var r = calc();
    if (!r.ok) { lastError = '顺序对不上，先不保存'; paintSave(); return; }
    try {
      d.writeSleepTimes({
        bedAt: toISO(key, draft.bed),
        attemptAt: toISO(key, draft.eye),
        wakeAt: toISO(key, draft.wake),
        outOfBedAt: toISO(key, draft.out),
        latencyMin: draft.latency,
        wasoMin: draft.waso,
        awakenings: draft.times,
        tstMin: draft.tst,
        hours: draft.tst != null ? draft.tst / 60 : null
      }, { nightKey: key });
      lastError = '';
      hasRecord = true;
      var now = new Date();
      savedAt = (now.getHours() < 10 ? '0' : '') + now.getHours() + ':' +
        (now.getMinutes() < 10 ? '0' : '') + now.getMinutes();
    } catch (err) {
      lastError = (err && err.message) || '保存失败';
    }
    paintSave();
  }
  function saveSoon(ms) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = null; persist(); }, ms == null ? 700 : ms);
  }

  /* ───────────────────── 画 ───────────────────── */

  function render() {
    var box = document.getElementById('view-sleeplog');
    if (!box) return;
    U = U || App.UI;
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    /* 这一页只在熬夜模式有。白天被路由过来就退回工具箱，不留一个空壳。 */
    if (!p || p.id !== 'night') { if (App.go) App.go('tools'); return; }
    if (!M() || !D()) { box.innerHTML = '<div class="nx-panel"><p class="nx-night-note">算法层或账本还没就绪。</p></div>'; return; }
    if (!key) key = latestKey();
    if (!key) return;

    load(key);
    box.innerHTML = shellHTML();
    cacheEl();
    paintAxis();
    paintInputs();
    paint();
  }

  function shellHTML() {
    var k = key;
    return '<div class="nx-metric theme-sleep">' +

      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy">' +
          '<button class="nx-metric-back" type="button" data-sl-back>← 工具箱</button>' +
          '<span class="nx-eyebrow">SLEEP LOG</span>' +
          '<h2>入睡三段</h2>' +
          '<p>躺下的时间不等于睡着的时间。四个时刻一填，中间被偷走的那段就自己浮出来了。</p>' +
          '<div class="nx-metric-actions">' +
            '<button type="button" data-sl-guide>? 怎么用</button>' +
            '<button type="button" data-sl-nights>🕘 这几夜</button>' +
          '</div>' +
        '</div>' +

        '<div class="nx-mh-big">' +
          '<b id="sl-big">—</b>' +
          '<span id="sl-src">实睡 · 这一夜<i class="nx-sl-upper" id="sl-upper" hidden>上限</i></span>' +
          '<em id="sl-eff">还没记这一夜</em>' +
          '<div class="nx-mh-track"><i id="sl-track" style="width:0%"></i></div>' +
          '<small id="sl-sub">填上床和醒来，就能算出在床多久</small>' +
        '</div>' +

        '<div class="nx-mh-quick">' +
          '<span>' + esc(mmdd(k)) + ' 这一夜</span>' +
          '<button type="button" data-sl-prev' + (canGo(k, -1) ? '' : ' disabled') + '>← 前一晚</button>' +
          '<button type="button" data-sl-next' + (canGo(k, 1) ? '' : ' disabled') + '>后一晚 →</button>' +
        '</div>' +
      '</article>' +

      '<div class="nx-metric-grid">' +
        '<div class="nx-metric-main">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>这一夜的时间</h2>' +
              '<p>带子的总长就是你在床上占的时间，内条是真正睡着的部分，两头对不齐的地方就是被偷走的。</p></div>' +
              '<em class="nx-sl-save" id="sl-save"></em>' +
            '</div>' +

            '<div class="nx-sl-tl">' +
              '<div class="nx-sl-track">' +
                '<div class="nx-sl-lane" id="sl-lane">' +
                  '<div class="nx-sl-seg is-awake" id="sl-segL"></div>' +
                  '<div class="nx-sl-seg is-sleep" id="sl-segS"></div>' +
                  '<div class="nx-sl-seg is-awake" id="sl-segR"></div>' +
                '</div>' +
                '<div class="nx-sl-pin" id="sl-pinBed"><i></i></div>' +
                '<div class="nx-sl-pin is-eye" id="sl-pinEye"><i></i></div>' +
                '<div class="nx-sl-pin is-wake" id="sl-pinWake"><i></i></div>' +
                '<div class="nx-sl-pin is-out" id="sl-pinOut"><i></i></div>' +
              '</div>' +
              '<div class="nx-sl-axis" id="sl-axis"></div>' +
            '</div>' +

            '<div class="nx-sl-legend">' +
              '<span><i class="lg-awake"></i>躺着没睡 <b id="sl-lgGap">—</b></span>' +
              '<span><i class="lg-sleep"></i>实睡 <b id="sl-lgSleep">—</b> <span class="tag" id="sl-lgTag" hidden>上限</span></span>' +
              '<span>在床 <b id="sl-lgBed">—</b></span>' +
            '</div>' +

            '<div class="nx-sl-times">' +
              timeField('inBed', 'bed', '上床', '躺下') +
              timeField('inEye', 'eye', '闭眼', '关灯') +
              timeField('inWake', 'wake', '醒来', '睁眼') +
              timeField('inOut', 'out', '离床', '起身') +
            '</div>' +
          '</section>' +

          '<div class="nx-tl-summary" id="sl-stats"></div>' +

        '</div>' +

        '<aside class="nx-metric-rail">' +
          '<section class="nx-panel">' +
            '<div class="nx-panel-head"><div><h3>中间发生了什么</h3>' +
            '<p>不确定就留空，不给假数</p></div></div>' +
            '<div class="nx-sl-fields">' +
              stepField('tst', '实际睡了', '手表上的数，有就填', '分', 0, 780, 15) +
              stepField('latency', '入睡用时', '闭眼到睡着', '分', 0, 240, 5) +
              stepField('waso', '夜里醒着', '醒来但没起床的累计', '分', 0, 240, 5) +
              stepField('times', '醒了几次', '不记得就留空', '次', 0, 20, 1) +
            '</div>' +
          '</section>' +

          '<section class="nx-panel nx-metric-tips">' +
            '<span class="nx-eyebrow">HOW IT WORKS</span>' +
            '<h3>数字是怎么来的</h3>' +
            '<ul>' +
              '<li>实睡按可信度取第一个有的：手表上的数 → 闭眼到醒来减去你填的细节 → 闭眼到醒来。</li>' +
              '<li>只填了一项细节也算数，缺的那项仍算「上限」，会标出来，不当读数用。</li>' +
              '<li>不填入睡用时，清醒时间在两头均摊，睡眠中点就等于在床中点。</li>' +
              '<li>时刻顺序对不上就全部显示「—」，不给一个算不出来的效率。</li>' +
            '</ul>' +
          '</section>' +
        '</aside>' +
      '</div>' +

      '<p class="nx-metric-foot">这是睡眠日记，不是测量设备。四个时刻靠回忆，价值在连续几夜的口径一致，不在单夜的绝对精度；要精确判断需要多导睡眠图。数据只存在这台电脑。</p>' +
    '</div>';
  }

  function timeField(id, k, label, hint) {
    return '<label class="nx-sl-time"><span>' + esc(label) + '<i>' + esc(hint) + '</i></span>' +
      '<input class="field" type="time" id="' + id + '" data-sl-time="' + k + '"></label>';
  }

  function stepField(k, label, hint, unit, min, max, step) {
    return '<div class="nx-sl-field"><span>' + esc(label) + '<i>' + esc(hint) + '</i></span>' +
      '<div class="mv-input">' +
        '<button class="step" type="button" data-sl-step="' + k + '" data-d="' + (-step) + '" title="减一点">−</button>' +
        '<input class="field mv-field" type="number" inputmode="numeric" id="sl-in-' + k + '" ' +
          'data-sl-num="' + k + '" min="' + min + '" max="' + max + '" step="' + step + '" placeholder="未填">' +
        '<button class="step" type="button" data-sl-step="' + k + '" data-d="' + step + '" title="加一点">＋</button>' +
        '<em>' + esc(unit) + '</em>' +
      '</div></div>';
  }

  function cacheEl() {
    var box = document.getElementById('view-sleeplog');
    if (!box) return;
    ['sl-lane', 'sl-segL', 'sl-segS', 'sl-segR', 'sl-pinBed', 'sl-pinEye', 'sl-pinWake', 'sl-pinOut',
     'sl-axis', 'sl-big', 'sl-src', 'sl-upper', 'sl-eff', 'sl-track', 'sl-sub',
     'sl-stats', 'sl-save', 'sl-lgGap', 'sl-lgSleep', 'sl-lgBed', 'sl-lgTag'].forEach(function (id) {
      el[id] = box.querySelector('#' + id);
    });
    el.box = box;
  }

  function paintAxis() {
    if (!el['sl-axis']) return;
    el['sl-axis'].innerHTML = M().axisMarks(cfg()).map(function (m) {
      return '<span style="left:' + m.pct + '%">' + esc(m.label) + '</span>';
    }).join('');
  }

  function paintInputs() {
    if (!el.box) return;
    ['bed', 'eye', 'wake', 'out'].forEach(function (k) {
      var input = el.box.querySelector('[data-sl-time="' + k + '"]');
      if (input) input.value = draft[k] || '';
    });
    ['tst', 'latency', 'waso', 'times'].forEach(function (k) {
      var input = el.box.querySelector('#sl-in-' + k);
      if (input) input.value = draft[k] == null ? '' : draft[k];
    });
  }

  function paint() {
    if (!el.box) return;
    var L = M();
    var r = calc();
    var ok = r.ok;

    /* hero：大数字必须和主区同口径。上限态要在最显眼的地方标出来，
       否则等于拿估算冒充读数。 */
    el['sl-big'].textContent = ok ? L.shortDur(r.tstMin) : '—';
    el['sl-upper'].hidden = !(ok && r.tstIsUpper);
    el['sl-eff'].textContent = ok
      ? ('效率 ' + Math.round(r.effPct) + '%' + (r.tstIsUpper ? '，按上限' : ''))
      : (r.filled < 4 ? '还没记这一夜' : r.problem);
    el['sl-track'].style.width = ok ? Math.max(0, Math.min(100, r.effPct)) + '%' : '0%';
    el['sl-sub'].textContent = ok
      ? (r.tstIsUpper
          ? ('在床 ' + L.shortDur(r.tibMin) + ' · 至少清醒 ' + L.longDur(r.awakeMin))
          : ('在床 ' + L.shortDur(r.tibMin) + ' · 躺着没睡着 ' + L.longDur(r.awakeMin)))
      : (r.filled < 4 ? '填上床和醒来，就能算出在床多久' : '先把四个时刻的顺序理好');

    /* 带子：总长＝在床，三段按秒数分配 */
    var pos = r.pos;
    el['sl-lane'].style.left = pos.left + '%';
    el['sl-lane'].style.width = pos.width + '%';
    el['sl-segL'].style.left = '0%';
    el['sl-segL'].style.width = pos.awakeL + '%';
    el['sl-segS'].style.left = pos.awakeL + '%';
    el['sl-segS'].style.width = pos.sleep + '%';
    el['sl-segR'].style.left = (pos.awakeL + pos.sleep) + '%';
    el['sl-segR'].style.width = pos.awakeR + '%';
    var dim = ok ? 1 : 0.25;
    ['sl-segL', 'sl-segS', 'sl-segR'].forEach(function (id) { el[id].style.opacity = dim; });

    pin(el['sl-pinBed'], r.bedMin, r);
    pin(el['sl-pinEye'], r.eyeMin, r);
    pin(el['sl-pinWake'], r.wakeMin, r);
    pin(el['sl-pinOut'], r.outMin, r);

    /* 图例 */
    el['sl-lgBed'].textContent = ok ? L.shortDur(r.tibMin) : '—';
    el['sl-lgSleep'].textContent = ok ? L.shortDur(r.tstMin) : '—';
    el['sl-lgGap'].textContent = ok ? L.shortDur(r.awakeMin) : '—';
    el['sl-lgTag'].hidden = !(ok && r.tstIsUpper);

    /* 六个数字 */
    var items = [
      { k: '在床', v: ok ? L.shortDur(r.tibMin) : '—', s: '躺下到起身', hot: false },
      { k: '实睡', v: ok ? L.shortDur(r.tstMin) : '—', s: ok ? r.tstLabel : '没算出来', hot: true },
      {
        k: '入睡用时',
        v: draft.latency == null ? '—' : draft.latency + '<small>分</small>',
        s: draft.latency == null ? '没填' : (draft.latency > 30 ? '偏久' : '正常'),
        hot: draft.latency != null && draft.latency > 30
      },
      {
        k: '夜醒',
        v: draft.waso == null ? '—' : draft.waso + '<small>分</small>',
        s: draft.waso == null ? '没填' : (draft.times == null ? '次数未填' : draft.times + ' 次'),
        hot: false
      },
      {
        k: '效率',
        v: ok ? Math.round(r.effPct) + '<small>%</small>' : '—',
        /* 上限态不能说「过了 85% 线」：那个 85% 是拿上限除出来的，不是真的。 */
        s: ok ? (r.tstIsUpper ? '按上限' : (r.effPct >= 85 ? '过了 85% 线' : '低于 85%')) : '没算出来',
        hot: ok && !r.tstIsUpper && r.effPct < 85
      },
      {
        k: '睡眠中点',
        v: ok ? L.minToClock(r.midMin) : '—',
        s: '周期的中心',
        hot: false
      }
    ];
    el['sl-stats'].innerHTML = items.map(function (i) {
      return '<div class="nx-tl-stat' + (i.hot ? ' is-hot' : '') + '">' +
        '<span>' + esc(i.k) + '</span><b>' + i.v + '</b><em>' + esc(i.s) + '</em></div>';
    }).join('');

    paintSave();
  }

  function pin(node, min, r) {
    if (!node) return;
    if (min == null || !r.ok) { node.style.display = 'none'; return; }
    node.style.display = '';
    var pct = (min - r.nightStart) / r.spanMin * 100;
    node.style.left = Math.max(0, Math.min(100, pct)) + '%';
  }

  function paintSave() {
    if (!el['sl-save']) return;
    if (lastError) {
      el['sl-save'].textContent = lastError;
      el['sl-save'].classList.add('is-bad');
      return;
    }
    el['sl-save'].classList.remove('is-bad');
    if (savedAt) el['sl-save'].textContent = '已保存 ' + savedAt + ' · 只存这台电脑';
    else el['sl-save'].textContent = hasRecord ? '这一夜已记下 · 改动会自动覆盖同一条' : '这一夜还没记';
  }

  /* ───────────────────── 交互 ───────────────────── */

  function setNum(k, v) {
    var spec = { tst: [0, 780], latency: [0, 240], waso: [0, 240], times: [0, 20] }[k];
    if (!spec) return;
    if (v == null || v === '') { draft[k] = null; return; }
    var n = Math.round(Number(v));
    if (!isFinite(n)) { draft[k] = null; return; }
    draft[k] = Math.max(spec[0], Math.min(spec[1], n));
  }

  function defaultOf(k) {
    if (k === 'tst') {
      /* 没填过时「＋」给一个建议起点：按闭眼到醒来的时长取整到 15 分钟。
         四个时刻还没齐就给 7.5 小时——那是这张表最普通的起点。 */
      var span = (draft.bed && draft.eye && draft.wake)
        ? (M().clockToMin(draft.wake) - M().clockToMin(draft.eye))
        : 450;
      return Math.round(Math.max(0, span) / 15) * 15;
    }
    return { latency: 15, waso: 10, times: 1 }[k] || 0;
  }

  function bind() {
    if (bound) return;
    var box = document.getElementById('view-sleeplog');
    if (!box) return;
    bound = true;

    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-sl-back]')) { if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection(); else if (App.go) App.go('tools'); return; }
      if (e.target.closest('[data-sl-guide]')) {
        if (App.Guide && App.Guide.open) App.Guide.open(sleepTool());
        return;
      }
      if (e.target.closest('[data-sl-nights]')) {
        if (App.Night && App.Night.debt) App.Night.debt.open();
        return;
      }
      var jump = e.target.closest('[data-sl-prev],[data-sl-next]');
      if (jump) {
        var delta = jump.hasAttribute('data-sl-prev') ? -1 : 1;
        if (!canGo(key, delta)) return;
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; persist(); }
        key = shiftKey(key, delta);
        render();
        return;
      }
      var step = e.target.closest('[data-sl-step]');
      if (step) {
        var k = step.getAttribute('data-sl-step');
        var d = Number(step.getAttribute('data-d')) || 0;
        var cur = draft[k] == null ? defaultOf(k) : draft[k];
        setNum(k, cur + d);
        var input = box.querySelector('#sl-in-' + k);
        if (input) input.value = draft[k] == null ? '' : draft[k];
        paint();
        saveSoon(0);
      }
    });

    /* 四个时刻：input 立刻重画（时间轴要跟手），写盘延迟到停手 */
    box.addEventListener('input', function (e) {
      var t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-sl-time')) {
        var k = t.getAttribute('data-sl-time');
        draft[k] = t.value || '';
        paint();
        saveSoon();
        return;
      }
      if (t.hasAttribute && t.hasAttribute('data-sl-num')) {
        var nk = t.getAttribute('data-sl-num');
        setNum(nk, t.value.trim());
        paint();
        saveSoon();
      }
    });

    /* 失焦即落盘：用户可能填完最后一个时刻就关页面 */
    box.addEventListener('change', function (e) {
      if (e.target.hasAttribute && (e.target.hasAttribute('data-sl-time') || e.target.hasAttribute('data-sl-num'))) {
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
        persist();
      }
    });
  }

  function open(k) {
    key = k || null;
    if (App.go) App.go('sleeplog'); else render();
  }

  App.Night = App.Night || {};
  App.Night.sleeplog = { render: render, bind: bind, open: open, reload: function () { key = null; render(); } };
})(window);
