/**
 * me.js —— 我的页底部三块夜间专区（P5）。
 *
 * 只展示，不写入：全文没有一次 addEvent / saveProfile / setSettings。
 * 今夜页的四个写入交互留在 home.js，这里不碰账本，也不碰档案。
 *
 * 为什么不改 auth.js：我的页由 Auth.renderMePage() 整块重画 #hb-me-cells，
 * 往它的 innerHTML 里挤三组，下次重画就被冲掉。改成在 #me-body 之外放一个
 * 独立锚点 #hb-me-night，由本文件自己画，auth.js 一个字节不动。
 *
 * 三组由 profile.meGroups 决定：普通模式是 null（清空锚点），
 * 熬夜模式是 ['nightPolicy','sleepDebt','nightHistory']。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;

  function D() { return App.Night && App.Night.data; }
  function S() { return App.Store; }

  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function mmdd(key) {
    if (!key || key.length < 10) return '';
    return Number(key.slice(5, 7)) + '/' + Number(key.slice(8, 10));
  }

  function hhmm(d) {
    var x = d instanceof Date ? d : new Date(d);
    if (isNaN(x.getTime())) return '';
    return (x.getHours() < 10 ? '0' : '') + x.getHours() + ':' +
      (x.getMinutes() < 10 ? '0' : '') + x.getMinutes();
  }

  function hourLabel(h) {
    return (h < 10 ? '0' : '') + h + ':00';
  }

  /* ───────────────────── 组一：夜策略 ───────────────────── */

  var SECTION_NAME = {
    action: '执行', body: '身体', life: '生活与关系', growth: '成长与玩乐'
  };

  function policyGroup(p) {
    var folded = (p.sectionFold || []).map(function (id) {
      return SECTION_NAME[id] || id;
    });
    var foldText = folded.length ? folded.join('、') + ' 夜间折起，点开照旧' : '四块都摊开';

    var rows = [
      ['日切点', hourLabel(p.dayCutoverHour) + ' 起算新的一天', '跨夜的记录归到同一夜，不会拆成两天'],
      ['夜晚窗口', hourLabel(p.nightStartHour) + ' – ' + hourLabel(p.dawnHour), '今夜页的时间轴与倒计时按这个窗口走'],
      ['默认专注', p.defaultFocusMin + ' 分钟', '今夜把一件小事交给专注时的默认时长'],
      ['工具箱', foldText, '执行横幅与四张大彩卡不受影响']
    ];

    var body = rows.map(function (r) {
      return '<div class="hn-pol-row"><span class="hn-pol-k">' + esc(r[0]) + '</span>' +
        '<span class="hn-pol-v">' + esc(r[1]) + '</span>' +
        '<span class="hn-pol-note">' + esc(r[2]) + '</span></div>';
    }).join('');

    return '<section class="hn-sec"><div class="hn-sec-head"><h2>夜策略</h2>' +
      '<span class="hn-sec-tag">当前口径</span></div>' +
      '<div class="hn-pol">' + body + '</div>' +
      '<p class="hn-sec-foot">这些都是模式配置，不是你记的事。切回普通模式，这里就不显示了。</p>' +
      '</section>';
  }

  /* ───────────────────── 组二：睡眠债 ───────────────────── */

  function debtGroup() {
    var d = D();
    var debt = d && d.rollingDebt ? d.rollingDebt() : null;
    if (!debt || !(debt.hours > 0)) {
      return '<section class="hn-sec"><div class="hn-sec-head"><h2>睡眠债</h2>' +
        '<span class="hn-sec-tag">滚动未清偿</span></div>' +
        '<div class="hn-empty">最近没有欠着的。睡够的那一夜，会把之前的一笔勾掉。</div>' +
        '</section>';
    }

    var cycles = Math.ceil(debt.hours / 1.5);
    var used = debt.nights || [];
    var rowsHtml = used.slice(0, 7).map(function (n) {
      return '<span class="hn-debt-night"><b>' + esc(mmdd(n.key)) + '</b>' +
        '<i>欠 ' + esc(n.gap) + 'h</i><em>睡 ' + esc(n.hours) + 'h</em></span>';
    }).join('');

    var cleared = debt.clearedAt
      ? '上一处清零点在 ' + esc(mmdd(debt.clearedAt)) + '，之后又欠起来了。'
      : '这一串还没遇到睡够的夜，所以一直往下累加。';

    return '<section class="hn-sec"><div class="hn-sec-head"><h2>睡眠债</h2>' +
      '<span class="hn-sec-tag">滚动未清偿</span></div>' +
      '<div class="hn-debt-hero"><b>' + esc(debt.hours) + '<small>h</small></b>' +
      '<span>要 ' + cycles + ' 个 90 分钟周期才还平</span></div>' +
      '<div class="hn-debt-nights">' + rowsHtml + '</div>' +
      '<p class="hn-sec-foot">' + cleared + ' 目标每晚 ' + esc(debt.goal) + 'h。</p>' +
      '</section>';
  }

  /* ───────────────────── 组三：夜间记录 ───────────────────── */

  function historyGroup() {
    var d = D();
    if (!d || !d.recentNightKeys || !d.nightEvents) {
      return '<section class="hn-sec"><div class="hn-sec-head"><h2>夜间记录</h2></div>' +
        '<div class="hn-empty">账本还没就绪。</div></section>';
    }

    var keys = d.recentNightKeys(7);
    var nights = [];
    for (var i = 0; i < keys.length; i++) {
      var evs = d.nightEvents(keys[i]) || [];
      if (evs.length) nights.push({ key: keys[i], events: evs });
    }

    if (!nights.length) {
      return '<section class="hn-sec"><div class="hn-sec-head"><h2>夜间记录</h2>' +
        '<span class="hn-sec-tag">最近 7 夜</span></div>' +
        '<div class="hn-empty">还没有夜间的记录。今夜页记一次清醒度，或排一个补觉，就会出现在这里。</div>' +
        '</section>';
    }

    var blocks = nights.map(function (n) {
      var again = n.events.slice().sort(function (a, b) {
        return new Date(a.startedAt) - new Date(b.startedAt);
      });
      var lines = again.slice(0, 8).map(function (e) {
        var label = '记录';
        if (S() && S().kindInfo) {
          var info = S().kindInfo(e.kind);
          if (info && info.label) label = info.label;
        }
        var val = '';
        if (e.extra && e.extra.level) val = ' · ' + e.extra.level + ' 档';
        else if (e.extra && e.extra.minutes) val = ' · ' + e.extra.minutes + ' 分钟';
        else if (e.extra && e.extra.note) val = ' · ' + e.extra.note;
        return '<div class="hn-hist-line"><span class="mono">' + esc(hhmm(e.startedAt)) + '</span>' +
          '<b>' + esc(label) + '</b><span>' + esc(val) + '</span></div>';
      }).join('');
      var more = again.length > 8
        ? '<div class="hn-hist-more">还有 ' + (again.length - 8) + ' 条，都在账本里</div>' : '';
      return '<div class="hn-hist-night"><div class="hn-hist-date">' + esc(mmdd(n.key)) +
        '<span>' + n.events.length + ' 条</span></div>' + lines + more + '</div>';
    }).join('');

    return '<section class="hn-sec"><div class="hn-sec-head"><h2>夜间记录</h2>' +
      '<span class="hn-sec-tag">最近 7 夜</span></div>' +
      '<div class="hn-hist">' + blocks + '</div>' +
      '<p class="hn-sec-foot">按夜归拢，不是按天。这里只读，要改还是去今夜页。</p>' +
      '</section>';
  }

  /* ───────────────────── 渲染入口 ───────────────────── */

  var BUILDERS = {
    nightPolicy: policyGroup,
    sleepDebt: debtGroup,
    nightHistory: historyGroup
  };

  function render() {
    var box = document.getElementById('hb-me-night');
    if (!box) return;
    U = U || App.UI;

    /* 普通模式：清空锚点，防止从熬夜切回来后三组残留。 */
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    var groups = p && p.meGroups;
    if (!groups || !groups.length) { box.innerHTML = ''; return; }

    var html = groups.map(function (id) {
      return BUILDERS[id] ? BUILDERS[id](p) : '';
    }).filter(Boolean).join('');

    box.innerHTML = '<div class="hn-root">' + html + '</div>';
  }

  App.Night = App.Night || {};
  App.Night.me = { render: render };
})(window);
