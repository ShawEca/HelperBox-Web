/**
 * timeline.js —— 记账类帮手之一：时间线。
 *
 * 这里不只是番茄的记录，还有手动补记的。
 * 补记是 V1 的核心入口，不是附属功能：番茄只能记"坐下来专注的 25 分钟"，
 * 记不了"顺手做了 10 分钟"和"路上读了 20 分钟"。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var filter = 'all';
  var el = {};

  function renderFilters() {
    var codes = App.Store.codes(false);
    var html = '<button class="fchip' + (filter === 'all' ? ' active' : '') + '" data-code="all">全部</button>';
    codes.forEach(function (c) {
      html += '<button class="fchip' + (filter === c.code ? ' active' : '') + '" data-code="' + c.code + '">' +
        '<span class="dot" style="background:' + U.esc(c.color) + '"></span>' +
        U.esc(c.label) +
        '</button>';
    });
    el.filters.innerHTML = html;
  }

  function kindLabel(e) {
    var t = e.toolId ? App.Store.getTool(e.toolId) : null;
    if (e.kind === 'focus') return t ? t.name : '专注';
    if (e.kind === 'sample') return t ? t.name : '读数';
    if (e.kind === 'medication') return '用药';
    if (e.kind === 'care') return t ? t.name : '养护';
    if (e.kind === 'itemDone' || e.kind === 'todoDone') return '勾选';
    if (e.kind === 'purchase') return '采购';
    if (e.kind === 'groceryStatus') return '采购状态';
    var info = App.Store.kindInfo(e.kind);
    return (info && info.label) || '记录';
  }

  function renderList() {
    var list = App.Store.queryEvents({ code: filter === 'all' ? null : filter });

    if (!list.length) {
      el.list.innerHTML =
        '<div class="empty"><span class="face">◡̈</span>' +
        '这里还是空的。<br>点右下角的 ＋ 记第一笔。' +
        '</div>';
      el.total.textContent = '';
      return;
    }

    var groups = [];
    var index = {};
    list.forEach(function (e) {
      var k = U.dayKey(e.startedAt);
      if (!index[k]) {
        index[k] = { key: k, date: e.startedAt, items: [], totalS: 0 };
        groups.push(index[k]);
      }
      index[k].items.push(e);
      index[k].totalS += App.Store.kindCounts(e.kind) ? e.durationS : 0;
    });

    var totalS = 0, html = '';
    groups.forEach(function (g) {
      totalS += g.totalS;
      html += '<div class="day-group">' +
        '<div class="day-head">' +
        '<span class="day-title">' + U.dayLabel(g.date) + '</span>' +
        '<span class="day-sub">' + g.items.length + ' 条 · ' + U.fmtDur(g.totalS) + '</span>' +
        '</div>';
      g.items.forEach(function (e) {
        var c = App.Store.getCode(e.code) || { label: '已移除科目', color: '#C9C0B6' };
        var moodContext = e.toolId && App.Store.getTool(e.toolId) && App.Store.getTool(e.toolId).name === '心情' && App.Mood
          ? App.Mood.contextText(e) : '';
        html += '<div class="tl-row" data-id="' + e.id + '">' +
          '<span class="tl-dot" style="background:' + U.esc(c.color) + '"></span>' +
          '<div class="tl-main">' +
          '<div class="tl-title">' + U.esc(e.title) + '</div>' +
          '<div class="tl-meta">' + U.esc(e.code) + ' · ' + U.fmtClock(e.startedAt) +
          ' · ' + U.esc(kindLabel(e)) +
          '</div>' +
          (moodContext ? '<div class="tl-meta tl-mood-context">' + U.esc(moodContext) + '</div>' : '') +
          '</div>' +
          '<span class="tl-dur">' +
          (App.Store.kindCounts(e.kind) ? U.fmtDur(e.durationS) : '') +
          '</span>' +
          '<button class="tl-del" data-del="' + e.id + '" title="删除">×</button>' +
          '</div>';
      });
      html += '</div>';
    });

    el.list.innerHTML = html;
    el.total.textContent = '共 ' + list.length + ' 条 · ' + U.hoursText(totalS);
  }

  function renderSummary() {
    if (!el.summary) return;
    var all = App.Store.queryEvents({});
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var todayCount = all.filter(function (e) { return new Date(e.startedAt) >= today; }).length;
    var days = {};
    all.forEach(function (e) { days[U.dayKey(e.startedAt)] = true; });
    var totalS = 0;
    all.forEach(function (e) { if (App.Store.kindCounts(e.kind)) totalS += Number(e.durationS) || 0; });
    el.summary.innerHTML =
      '<div class="nx-tl-stat"><span>全部记录</span><b>' + all.length + '</b><em>累计事件' + (totalS ? ' · ' + U.fmtDur(totalS) : '') + '</em></div>' +
      '<div class="nx-tl-stat"><span>今天记录</span><b>' + todayCount + '</b><em>今天的新动态</em></div>' +
      '<div class="nx-tl-stat"><span>覆盖天数</span><b>' + Object.keys(days).length + '</b><em>有记录的自然日</em></div>';
  }

  function render() {
    renderFilters();
    renderList();
    renderSummary();
  }

  function scrollToTop() {
    global.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- 记一笔 ---------- */

  function openAdd(initialCode) {
    var codes = App.Store.codes(false);
    if (!codes.length) {
      U.toast('先去「编码」页建一个科目');
      return;
    }
    var cur = initialCode || App.Store.getSettings().lastCode || codes[0].code;
    if (!App.Store.getCode(cur)) cur = codes[0].code;

    var chips = codes.map(function (c) {
      return '<button class="fchip' + (c.code === cur ? ' active' : '') + '" data-c="' + c.code + '" ' +
        'style="margin:0 4px 4px 0">' +
        '<span class="dot" style="background:' + U.esc(c.color) + '"></span>' +
        U.esc(c.emoji + ' ' + c.label) + '</button>';
    }).join('');

    var quick = [5, 15, 25, 45, 60].map(function (m) {
      return '<button class="fchip" data-min="' + m + '">' + m + '</button>';
    }).join('');

    var now = new Date();

    U.openModal(
      '<div class="nx-add">' +
      '<header class="nx-add-head"><span class="nx-eyebrow">QUICK RECORD</span><h2>记一笔</h2>' +
      '<p>想不起来细枝末节没关系，记个大概就够。</p></header>' +

      '<div class="modal-field">' +
      '<label class="field-label">科目</label>' +
      '<div id="add-codes" style="display:flex;flex-wrap:wrap">' + chips + '</div>' +
      '</div>' +

      '<div class="modal-field">' +
      '<label class="field-label">做了什么</label>' +
      '<input class="field" id="add-title" placeholder="给多肉换盆、读完一章…" autocomplete="off" maxlength="60">' +
      '</div>' +

      '<div class="modal-field">' +
      '<label class="field-label">多久</label>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
      '<input class="field" id="add-min" type="number" min="1" max="1440" value="15" style="width:100px;text-align:center">' +
      '<span class="muted">分钟</span>' +
      '<div style="display:flex;gap:4px;margin-left:auto">' + quick + '</div>' +
      '</div>' +
      '</div>' +

      '<div class="modal-field">' +
      '<label class="field-label">什么时候</label>' +
      '<div style="display:flex;gap:8px">' +
      '<input class="field" id="add-date" type="date" value="' + U.fmtDateInput(now) + '">' +
      '<input class="field" id="add-time" type="time" value="' + U.fmtTimeInput(now) + '" style="width:110px">' +
      '</div>' +
      '</div>' +

      '<div class="modal-actions nx-add-actions">' +
      '<button class="btn ghost" id="add-cancel">取消</button>' +
      '<button class="btn primary" id="add-save">记下来</button>' +
      '</div></div>',

      function (root) {
        var codeBox = root.querySelector('#add-codes');
        var mins = root.querySelector('#add-min');
        var title = root.querySelector('#add-title');

        codeBox.addEventListener('click', function (e) {
          var b = e.target.closest('[data-c]');
          if (!b) return;
          cur = b.getAttribute('data-c');
          [].forEach.call(codeBox.children, function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        });

        root.querySelectorAll('[data-min]').forEach(function (b) {
          b.addEventListener('click', function () {
            mins.value = b.getAttribute('data-min');
          });
        });

        function save() {
          var m = parseInt(mins.value, 10);
          if (!m || m <= 0) { U.toast('时长要大于 0'); mins.focus(); return; }
          var d = root.querySelector('#add-date').value;
          var t = root.querySelector('#add-time').value || '12:00';
          var start = d ? new Date(d + 'T' + t + ':00') : new Date();
          if (isNaN(start.getTime())) start = new Date();

          try {
            App.Store.addEvent({
              code: cur,
              kind: 'manual',
              startedAt: start,
              durationS: m * 60,
              title: title.value.trim() || '一笔记录'
            });
            U.closeModal();
            U.toast('已记入账本');
            filter = 'all';
            render();
            scrollToTop();
          } catch (err) {
            U.toast(err.message);
          }
        }

        root.querySelector('#add-save').addEventListener('click', save);
        root.querySelector('#add-cancel').addEventListener('click', U.closeModal);
        title.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        mins.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        setTimeout(function () { title.focus(); }, 40);
      }
    );
  }

  function confirmDelete(id) {
    var e = App.Store.queryEvents({}).filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    U.openModal(
      '<h2>删掉这一笔？</h2>' +
      '<p class="sub">' + U.esc(e.title) + ' · ' + U.fmtDur(e.durationS) + '</p>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="del-cancel">算了</button>' +
      '<button class="btn primary" id="del-ok" style="background:#D9534F">删除</button>' +
      '</div>',
      function (root) {
        root.querySelector('#del-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#del-ok').addEventListener('click', function () {
          App.Store.removeEvent(id);
          U.closeModal();
          U.toast('已删除');
        });
      }
    );
  }

  App.Timeline = {
    init: function () {
      U = App.UI;
      el.filters = document.getElementById('tl-filters');
      el.list = document.getElementById('tl-list');
      el.total = document.getElementById('tl-total');
      el.summary = document.getElementById('tl-summary');

      el.filters.addEventListener('click', function (e) {
        var b = e.target.closest('[data-code]');
        if (!b) return;
        filter = b.getAttribute('data-code');
        render();
      });

      el.list.addEventListener('click', function (e) {
        var d = e.target.closest('[data-del]');
        if (d) { confirmDelete(d.getAttribute('data-del')); }
      });

      document.getElementById('tl-add').addEventListener('click', function () { openAdd(null); });
      document.getElementById('tl-head-add').addEventListener('click', function () { openAdd(null); });

      App.Store.on(function (type) {
        if (type === 'events' || type === 'codes') render();
      });

      render();
    },
    render: render,
    openAdd: openAdd
  };
})(window);
