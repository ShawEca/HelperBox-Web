/**
 * me.js —— 我的页底部三块夜间专区（P5）。
 *
 * 只展示，不写入：这里只读取并整理夜晚内容，不新增或修改任何记录。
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

  /* ───────────────────── 组一：夜间习惯 ───────────────────── */

  var SECTION_NAME = {
    action: '执行', body: '身体', life: '生活与关系', growth: '成长与玩乐'
  };

  function policyGroup(p) {
    var folded = (p.sectionFold || []).map(function (id) {
      return SECTION_NAME[id] || id;
    });
    var foldText = folded.length ? folded.join('、') + ' 夜间折起，点开照旧' : '四块都摊开';

    var rows = [
      ['新一天从', hourLabel(p.dayCutoverHour) + ' 开始', '只是决定跨夜的记录归到哪一晚，不会拆成两段'],
      ['我的夜晚时间', hourLabel(p.nightStartHour) + ' – ' + hourLabel(p.dawnHour), '今夜时间轴、离天亮和补觉窗口都按它来'],
      ['默认专注', p.defaultFocusMin + ' 分钟', '今夜把一件小事交给专注时的默认时长'],
      ['夜间折叠', foldText, '喜欢清爽一点可以折起，想找工具时随时点开']
    ];

    var body = rows.map(function (r) {
      return '<div class="hn-pol-row"><span class="hn-pol-k">' + esc(r[0]) + '</span>' +
        '<span class="hn-pol-v">' + esc(r[1]) + '</span>' +
        '<span class="hn-pol-note">' + esc(r[2]) + '</span></div>';
    }).join('');

    return '<section class="hn-sec"><div class="hn-sec-head"><h2>我的夜间习惯</h2>' +
      '<span class="hn-sec-tag">日常偏好</span></div>' +
      '<div class="hn-pol">' + body + '</div>' +
      '<p class="hn-sec-foot">这些只是你习惯怎样过夜，不是需要完成的指标。它们由你决定，也可以随时改。</p>' +
      '</section>';
  }

  /* ───────────────────── 组二：睡眠债 ───────────────────── */

  function debtGroup() {
    var d = D();
    var debt = d && d.rollingDebt ? d.rollingDebt() : null;
    if (!debt || !(debt.hours > 0)) {
      return '<section class="hn-sec"><div class="hn-sec-head"><h2>最近几夜</h2>' +
        '<span class="hn-sec-tag">和目标比一比</span></div>' +
        '<div class="hn-empty">最近几夜基本达到目标，暂时不需要额外补回来。</div>' +
        '</section>';
    }

    var cycles = Math.ceil(debt.hours / 1.5);
    var used = debt.nights || [];
    var rowsHtml = used.slice(0, 7).map(function (n) {
      return '<span class="hn-debt-night"><b>' + esc(mmdd(n.key)) + '</b>' +
        '<i>少 ' + esc(n.gap) + 'h</i><em>睡了 ' + esc(n.hours) + 'h</em></span>';
    }).join('');

    var cleared = debt.clearedAt
      ? '最近一次达到目标在 ' + esc(mmdd(debt.clearedAt)) + '，之后才又开始少睡。'
      : '最近还没有出现达到目标的夜，所以这些变化先放在一起看。';

    return '<section class="hn-sec"><div class="hn-sec-head"><h2>最近几夜</h2>' +
      '<span class="hn-sec-tag">和目标比一比</span></div>' +
      '<div class="hn-debt-hero"><b>' + esc(debt.hours) + '<small>h</small></b>' +
      '<span>大约相当于 ' + cycles + ' 个 90 分钟小睡</span></div>' +
      '<div class="hn-debt-nights">' + rowsHtml + '</div>' +
      '<p class="hn-sec-foot">' + cleared + ' 当前每晚目标 ' + esc(debt.goal) + 'h。这里只是在描述最近的变化。</p>' +
      '</section>';
  }

  /* ───────────────────── 组三：夜间记录 ───────────────────── */

  function historyGroup() {
    var d = D();
    if (!d || !d.recentNightKeys || !d.nightEvents) {
      return '<section class="hn-sec"><div class="hn-sec-head"><h2>最近的夜晚</h2></div>' +
        '<div class="hn-empty">夜晚记录还没准备好。</div></section>';
    }

    var keys = d.recentNightKeys(7);
    var nights = [];
    for (var i = 0; i < keys.length; i++) {
      var evs = d.nightEvents(keys[i]) || [];
      if (evs.length) nights.push({ key: keys[i], events: evs });
    }

    if (!nights.length) {
      return '<section class="hn-sec"><div class="hn-sec-head"><h2>最近的夜晚</h2>' +
        '<span class="hn-sec-tag">最近 7 夜</span></div>' +
        '<div class="hn-empty">最近七夜还没有记录。想起来时记下感觉、安排一次小睡，它就会出现在这里。</div>' +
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
        ? '<div class="hn-hist-more">还有 ' + (again.length - 8) + ' 条小事，已经替你留好了</div>' : '';
      return '<div class="hn-hist-night"><div class="hn-hist-date">' + esc(mmdd(n.key)) +
        '<span>' + n.events.length + ' 条</span></div>' + lines + more + '</div>';
    }).join('');

    return '<section class="hn-sec"><div class="hn-sec-head"><h2>最近的夜晚</h2>' +
      '<span class="hn-sec-tag">最近 7 夜</span></div>' +
      '<div class="hn-hist">' + blocks + '</div>' +
      '<p class="hn-sec-foot">按夜晚放在一起，方便你想起那晚发生了什么。想修改或补充，回到「今夜」就好。</p>' +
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
