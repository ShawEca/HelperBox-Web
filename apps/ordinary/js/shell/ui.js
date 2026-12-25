/**
 * ui.js —— 公共 UI 零件。弹窗、提示、编码选择器、格式化。
 * 所有模块共用，不再各自拼一套。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var mask, toastEl, toastTimer;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /** 秒 → 45m / 1h20m / 3h */
  function fmtDur(sec) {
    var m = Math.round((sec || 0) / 60);
    if (m < 60) return m + 'm';
    var h = Math.floor(m / 60), r = m % 60;
    return r ? h + 'h' + r + 'm' : h + 'h';
  }

  function fmtHours(sec, digits) {
    var h = (sec || 0) / 3600;
    return h.toFixed(digits === undefined ? 1 : digits);
  }

  /** 12.5h / 45m —— 用于列表里的累计值 */
  function hoursText(sec) {
    if (!sec) return '0m';
    if (sec < 3600) return Math.round(sec / 60) + 'm';
    return (sec / 3600).toFixed(1) + 'h';
  }

  function fmtClock(d) {
    d = new Date(d);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function dayKey(d) {
    d = new Date(d);
    /* 日切点统一走 Store：熬夜模式里「今天」从凌晨 4 点算。
       Store 不在时（单文件测试）退回自然日。 */
    if (App.Store && App.Store.dayKey) return App.Store.dayKey(d);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function dayLabel(d) {
    d = new Date(d);
    var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
    var today = new Date();
    var yest = new Date(Date.now() - 86400000);
    var head = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
    if (dayKey(d) === dayKey(today)) head = '今天';
    else if (dayKey(d) === dayKey(yest)) head = '昨天';
    return head + ' · ' + week;
  }

  function fmtDateInput(d) {
    d = new Date(d);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function fmtTimeInput(d) {
    d = new Date(d);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /** 相对时间：刚刚 / 12 分钟前 / 今天 08:20 / 昨天 21:10 / 11-20 08:20 */
  function whenText(d) {
    d = new Date(d);
    var diff = Date.now() - d.getTime();
    if (diff >= 0 && diff < 60000) return '刚刚';
    if (diff >= 0 && diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (dayKey(d) === dayKey(new Date())) return '今天 ' + hm;
    if (dayKey(d) === dayKey(new Date(Date.now() - 86400000))) return '昨天 ' + hm;
    return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + hm;
  }

  var toastActionTimer = null;

  /* 第二个参数可选：{ label: '撤销', onClick: fn, duration: 6000 }。
     不传时仍是原来的纯文字轻提示。 */
  function toast(msg, action) {
    if (!toastEl) return;
    clearTimeout(toastTimer);
    clearTimeout(toastActionTimer);
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (action && action.label && typeof action.onClick === 'function') {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'toast-action';
      button.textContent = action.label;
      button.addEventListener('click', function () {
        clearTimeout(toastTimer);
        clearTimeout(toastActionTimer);
        toastEl.classList.remove('show');
        try { action.onClick(); } catch (e) { toast(e.message || '操作失败'); }
      });
      toastEl.appendChild(button);
      toastEl.classList.add('has-action');
      toastTimer = setTimeout(function () {
        toastEl.classList.remove('show');
        toastEl.classList.remove('has-action');
      }, action.duration || 6000);
    } else {
      toastEl.classList.remove('has-action');
      toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1900);
    }
  }

  /* ---------- 桌面提醒：器具会回应你 ----------
   *
   * 三种提醒（番茄收尾、周期逾期、目标到点）共用这一个出口，
   * 各自 new Notification 的路子不许有——开关、权限、降级只写一次。
   *
   * 三档：
   *   granted  弹
   *   default  还没授权。授权只能由用户点出来（编码页底部那个按钮），
   *            浏览器不允许在页面加载时偷偷问
   *   denied / 不支持  静默返回 false。file:// 和无痕模式可能没有这个 API，
   *            提醒是锦上添花，绝不能因为它把页面搞崩
   */

  function canNotify() {
    try {
      return typeof global.Notification === 'function' &&
        typeof global.Notification.permission === 'string';
    } catch (e) { return false; }
  }

  /**
   * @param {String} title 一行标题
   * @param {Object} opts  body 正文 / tag 同 tag 只留一条 / silent 不响铃
   * @returns {Boolean} 真的弹出去了没有
   */
  function notify(title, opts) {
    opts = opts || {};
    if (!canNotify()) return false;
    if (global.Notification.permission !== 'granted') return false;
    var st = App.Store && App.Store.getSettings && App.Store.getSettings();
    if (st && st.notifyOn === false) return false;
    try {
      var n = new global.Notification(title, {
        body: opts.body || '',
        tag: opts.tag || 'helperbox',
        silent: !!opts.silent
      });
      n.onclick = function () {
        try { global.focus(); } catch (e) {}
        n.close();
      };
      return true;
    } catch (e) { return false; }
  }

  /** 要权限。回传 'granted' | 'denied' | 'default' | 'unsupported'，只回一次 */
  function askNotify(cb) {
    cb = cb || function () {};
    if (!canNotify()) return cb('unsupported');
    if (global.Notification.permission !== 'default') return cb(global.Notification.permission);
    var done = false;
    function once(v) { if (done) return; done = true; cb(v || 'default'); }
    try {
      var r = global.Notification.requestPermission(once);
      if (r && typeof r.then === 'function') r.then(once, function () { once('default'); });
    } catch (e) { once('unsupported'); }
  }

  /* ---------- 弹窗 ---------- */

  var modalOnClose = null;

  function openModal(html, onMount, onClose) {
    if (!mask) return null;
    modalOnClose = typeof onClose === 'function' ? onClose : null;
    mask.innerHTML = '<div class="modal nx-modal">' + html + '</div>';
    mask.hidden = false;
    var root = mask.firstChild;
    if (typeof onMount === 'function') onMount(root);
    return root;
  }

  function closeModal() {
    if (!mask) return;
    var cb = modalOnClose;
    modalOnClose = null;
    mask.hidden = true;
    mask.innerHTML = '';
    if (cb) {
      try { cb(); } catch (e) { if (global.console) console.error(e); }
    }
  }

  /* ---------- 编码选择器 ---------- */

  /**
   * @param {Object} opts { current: '0002', title: '...', onPick: fn(code), onCancel: fn }
   * 支持键盘：直接敲 3 或 0003 定位，回车选中第一个匹配项。
   */
  function pickCode(opts) {
    opts = opts || {};
    var list = App.Store.codes(false);
    var current = opts.current;

    var items = list.map(function (c) {
      return '<button class="picker-item' + (c.code === current ? ' active' : '') + '" data-code="' + c.code + '">' +
        '<span class="dot" style="background:' + esc(c.color) + '"></span>' +
        '<span class="nm">' + esc(c.emoji) + ' ' + esc(c.label) + '</span>' +
        '<span class="cd">' + esc(c.code) + '</span>' +
        '</button>';
    }).join('');

    if (!list.length) {
      items = '<p class="muted" style="grid-column:1/-1;padding:14px 0;">还没有可用编码，先去「编码」页建一个。</p>';
    }

    var root = openModal(
      '<h2>' + esc(opts.title || '选择科目') + '</h2>' +
      '<p class="sub">敲编号（如 3 或 0003）可以直接定位</p>' +
      '<input class="field" id="pk-q" placeholder="输入编号或名字…" autocomplete="off">' +
      '<div class="picker-grid" id="pk-grid">' + items + '</div>',
      function (root) {
        var q = root.querySelector('#pk-q');
        var grid = root.querySelector('#pk-grid');
        var buttons = [].slice.call(grid.querySelectorAll('.picker-item'));

        function applyFilter() {
          var v = q.value.trim().toLowerCase();
          buttons.forEach(function (b) {
            var code = b.getAttribute('data-code').toLowerCase();
            var name = b.querySelector('.nm').textContent.toLowerCase();
            var hit = !v || code.indexOf(v) > -1 || name.indexOf(v) > -1 ||
              code.replace(/^0+/, '') === v.replace(/^0+/, '');
            b.style.display = hit ? '' : 'none';
          });
        }

        function pickFirst() {
          var v = q.value.trim();
          var target = buttons.filter(function (b) { return b.style.display !== 'none'; })[0];
          if (v && target) pick(target.getAttribute('data-code'));
        }

        function pick(code) {
          closeModal();
          if (opts.onPick) opts.onPick(code);
        }

        q.addEventListener('input', applyFilter);
        q.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); pickFirst(); }
          if (e.key === 'Escape') { closeModal(); if (opts.onCancel) opts.onCancel(); }
        });
        buttons.forEach(function (b) {
          b.addEventListener('click', function () { pick(b.getAttribute('data-code')); });
        });
        setTimeout(function () { q.focus(); }, 30);
      }
    );
    return root;
  }

  /* ---------- 预设 ---------- */

  var EMOJIS = ['📖', '💻', '🪴', '📚', '🏃', '🧺', '🎯', '🎨', '🎵', '🍳', '🐢', '🐟', '✍️', '🧠', '☕', '🌙', '🧩', '🌱', '🔧', '🎧', '🧘', '📷', '🍵', '🕯️'];

  var COLORS = ['#7C9EF0', '#5B8FF9', '#56C596', '#F2A65A', '#F07C7C', '#A0A4B8', '#C88BD6', '#4FB3B3', '#E8A33D', '#8B7BD8'];

  /* ---------- 工具条（四个类共用） ---------- */

  /**
   * 顶部那一排工具 chip。四台渲染器都长这样，只是装的工具不同。
   * 用 onclick 赋值而不是 addEventListener，重复渲染不会叠监听。
   *
   * @param {HTMLElement} box
   * @param {Array}  list     工具模板列表
   * @param {String} activeId 当前选中的工具 id
   * @param {Function} onPick (id) => void
   */
  function toolStrip(box, list, activeId, onPick) {
    if (!box) return;
    if (!list.length) {
      box.innerHTML = '<span class="muted">这一类还没有工具</span>';
      box.onclick = null;
      return;
    }
    box.innerHTML = list.map(function (t) {
      return '<button class="tool-chip' + (t.id === activeId ? ' active' : '') + '" data-tool="' + esc(t.id) + '">' +
        '<span class="e">' + esc(t.emoji) + '</span>' +
        '<span class="n">' + esc(t.name) + '</span>' +
        '</button>';
    }).join('');
    box.onclick = function (e) {
      var b = e.target.closest('[data-tool]');
      if (!b) return;
      var id = b.getAttribute('data-tool');
      if (id !== activeId) { onPick(id); }
    };
  }

  App.UI = {
    esc: esc,
    pad: pad,
    toolStrip: toolStrip,
    fmtDur: fmtDur,
    fmtHours: fmtHours,
    hoursText: hoursText,
    fmtClock: fmtClock,
    fmtDateInput: fmtDateInput,
    fmtTimeInput: fmtTimeInput,
    dayKey: dayKey,
    dayLabel: dayLabel,
    whenText: whenText,
    toast: toast,
    canNotify: canNotify,
    notify: notify,
    askNotify: askNotify,
    openModal: openModal,
    closeModal: closeModal,
    pickCode: pickCode,
    EMOJIS: EMOJIS,
    COLORS: COLORS,
    bind: function () {
      mask = document.getElementById('mask');
      toastEl = document.getElementById('toast');
      mask.addEventListener('click', function (e) {
        if (e.target === mask) closeModal();
      });
      document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape' || !mask || mask.hidden) return;
        var tag = e.target && e.target.tagName;
        /* 输入框里按 Esc 是「取消输入」，不是「关掉整个弹窗」 */
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        closeModal();
      });
    }
  };
})(window);
