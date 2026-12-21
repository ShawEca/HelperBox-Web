/**
 * tools.js —— 过夜页（熬夜模式第五板块的二级页）。
 *
 * 这一页只做「装」和「读」，不做新算法：
 *   判断 → 统一读 data.judgeInput，结论只由 Models.forecast.judge 给出
 *   清醒度 / 补觉 / 睡眠账 → 读现有 kind，不新增表单
 *
 * 骨架先立，是为了让「六个工具」有确定的位置。
 * 后续接开源时往对应的 section 里换实现，不改这一页的结构和路由。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;
  var current = 'verdict';

  function D() { return App.Night && App.Night.data; }
  function S() { return App.Store; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function hhmm(d) {
    var x = d instanceof Date ? d : new Date(d);
    if (isNaN(x.getTime())) return '';
    return (x.getHours() < 10 ? '0' : '') + x.getHours() + ':' +
      (x.getMinutes() < 10 ? '0' : '') + x.getMinutes();
  }
  function mmdd(k) {
    if (!k || k.length < 10) return '';
    return Number(k.slice(5, 7)) + '/' + Number(k.slice(8, 10));
  }
  function inNight() {
    return !!(App.Modes && App.Modes.daypart && App.Modes.daypart() === 'night');
  }

  /* 四个 section 的顺序就是用户半夜的思考顺序：先要结论，再要输入。 */
  var TABS = [
    { id: 'verdict', label: '今晚' },
    { id: 'mind', label: '清醒度' },
    { id: 'nap', label: '补觉' },
    { id: 'debt', label: '睡眠账' }
  ];

  /* ───────────────────── 判据 ───────────────────── */

  function context() {
    var d = D();
    if (!d || !d.judgeInput || !App.Models.forecast) return null;
    var input = d.judgeInput();
    var result = App.Models.forecast.judge(input);
    var nap = d.pendingNap ? d.pendingNap() : null;
    return {
      now: input.now, key: input.key, win: input.win, input: input, result: result,
      debt: input.debt || { hours: 0, nights: [], goal: 0 }, nap: nap,
      mind: input.alertnessAt ? { startedAt: input.alertnessAt, extra: { level: input.alertnessSelf } } : null,
      level: input.alertnessSelf, live: input.live,
      toDawnMin: input.win ? (input.win.end - input.now) / 60000 : 0
    };
  }

  /** 此刻属于哪一夜。点击时才取，不在渲染时缓存——半夜零点前后跨过 22:00 会变。 */
  function c_key() {
    var d = D();
    if (!d) return null;
    return d.nightKeyOf(new Date()) || d.recentNightKeys(1)[0] || null;
  }

  function verdictOf(c) {
    var r = c.result;
    return { key: r.level === 'steady' ? 'go' : r.level, text: r.label, note: r.reason };
  }

  /* ───────────────────── 各 section ───────────────────── */

  function secVerdict(c) {
    var v = verdictOf(c);
    var debtH = Math.round((c.debt.hours || 0) * 10) / 10;
    var caf = c.result.detail.caffeine;
    var rows = [
      ['睡眠债', c.input.debt ? debtH + ' 小时' : '还没有记录', '最近 14 夜滚动，睡够的夜会清零'],
      ['最近清醒度', c.level != null ? c.level + ' / 5 · ' + hhmm(c.mind.startedAt) : '还没记过', '自己给的档位，不是测出来的'],
      ['天亮时咖啡因', caf ? Math.round(caf.mgAtDawn) + ' mg' : '还没有记录', '按各杯饮用时刻累计到天亮'],
      ['距天亮', c.live ? Math.floor(c.toDawnMin / 60) + ' 小时 ' + Math.round(c.toDawnMin % 60) + ' 分' : '—', '按夜窗口的天亮时刻算']
    ];
    return '<div class="nx-night-hero is-' + v.key + '"><span>今晚</span><b>' + esc(v.text) + '</b><p>' + esc(v.note) + '</p></div>' +
      '<div class="nx-night-rows">' + rows.map(function (r) {
        return '<div class="nx-night-row"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b><em>' + esc(r[2]) + '</em></div>';
      }).join('') + '</div>' +
      '<div class="nx-night-cta">' +
        '<button class="nx-btn primary sm" type="button" data-night-go="judge">打开今夜判断 · 看完整依据和明天安排 ›</button> ' +
        '<button class="nx-btn ghost sm" type="button" data-night-go="sleeplog">补入睡时间 ›</button> ' +
        '<button class="nx-btn ghost sm" type="button" data-night-go="feed">记夜宵 ›</button>' +
      '</div>' +
      '<p class="nx-night-note">结论由统一的判断模型给出；这栏只作摘要。自评、咖啡因与明天安排都在独立页面里。</p>';
  }

  function secMind(c) {
    var d = D();
    var evs = (d.nightEvents(c.key) || []).filter(function (e) { return e.kind === 'alertness'; })
      .sort(function (a, b) { return new Date(a.startedAt) - new Date(b.startedAt); });
    var cta = '<div class="nx-night-cta">' +
      '<button class="nx-btn ghost sm" type="button" data-night-go="alert">看曲线、记一次（清醒度）›</button>' +
      '</div>';
    if (!evs.length) {
      return '<div class="nx-night-empty">这一夜还没有清醒度记录。' +
        (c.live ? '清醒度页能记 1–5，也能看节律算出来的那条线。' : '白天只能回看，22:00 之后才能记。') + '</div>' +
        cta;
    }
    var lines = evs.map(function (e) {
      var v = e.extra && e.extra.level ? e.extra.level : 0;
      return '<div class="nx-night-line"><span>' + esc(hhmm(e.startedAt)) + '</span>' +
        '<b>' + v + ' 档</b><i style="width:' + (v * 20) + '%"></i></div>';
    }).join('');
    return '<div class="nx-night-lines">' + lines + '</div>' +
      '<div class="nx-night-foot">本夜 ' + evs.length + ' 次，从 ' +
      (evs[0].extra && evs[0].extra.level) + ' 档到 ' + (evs[evs.length - 1].extra && evs[evs.length - 1].extra.level) + ' 档。</div>' +
      cta +
      '<p class="nx-night-note">这一栏只报次数与档位。曲线、峰值和谷底都在清醒度页；跨夜对比还没做。</p>';
  }

  function secNap(c) {
    var cta = '<div class="nx-night-cta">' +
      '<button class="nx-btn ghost sm" type="button" data-night-go="nap">排补觉、记实际时长（补觉）›</button>' +
      '</div>';
    if (!c.nap) {
      return '<div class="nx-night-empty">这一夜还没排补觉。' +
        (c.live ? '补觉页能给出现在该躺多久，也接得住醒来后的实际分钟。' : '白天只能回看，22:00 之后才能排。') + '</div>' +
        cta +
        '<p class="nx-night-note">这一栏只报「有没有排」。三个候选、窗口图和计划与实际的差额都在补觉页。</p>';
    }
    var ex = c.nap.extra || {};
    var done = !!ex.doneEventId;
    return '<div class="nx-night-rows">' +
      '<div class="nx-night-row"><span>计划睡</span><b>' + (ex.minutes || 0) + ' 分钟</b><em>' + (done ? '已记作睡过' : '还没记') + '</em></div>' +
      '<div class="nx-night-row"><span>躺下</span><b>' + esc(hhmm(ex.targetAt)) + '</b><em>预计起来 ' + esc(hhmm(ex.endsAt)) + '</em></div>' +
      '</div>' +
      cta +
      '<p class="nx-night-note">这里只报最近一条。本夜排了几次、每次真正睡了多久，都在补觉页。</p>';
  }

  function secDebt(c) {
    var debtH = Math.round((c.debt.hours || 0) * 10) / 10;
    var nights = c.debt.nights || [];
    var cta = '<div class="nx-night-cta">' +
      '<button class="nx-btn ghost sm" type="button" data-night-go="debt">看逐夜账本与次日代价（睡眠账）›</button>' +
      '</div>';
    if (!debtH) {
      return '<div class="nx-night-empty">最近没有欠着的。睡够的那一夜会把之前的一笔勾掉。</div>' +
        cta +
        '<p class="nx-night-note">连续熬夜天数还没单独算：现在只能从这里看出「欠了几夜」。</p>';
    }
    var rows = nights.slice(0, 7).map(function (n) {
      return '<div class="nx-night-line"><span>' + esc(mmdd(n.key)) + '</span>' +
        '<b>欠 ' + esc(n.gap) + 'h</b><i style="width:' + Math.min(100, (n.gap / 4) * 100) + '%"></i></div>';
    }).join('');
    return '<div class="nx-night-big"><b>' + debtH + '<small>h</small></b><span>要 ' +
      Math.ceil(debtH / 1.5) + ' 个 90 分钟周期才还平</span></div>' +
      '<div class="nx-night-lines">' + rows + '</div>' +
      cta +
      '<p class="nx-night-note">这里只列最近七夜的欠账。逐夜账本、两种口径和「次日代价」都在睡眠账页里。</p>';
  }

  var BUILD = { verdict: secVerdict, mind: secMind, nap: secNap, debt: secDebt };

  /* ───────────────────── 渲染 ───────────────────── */

  function render() {
    var box = document.getElementById('view-night');
    if (!box) return;
    U = U || App.UI;
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    /* 普通模式不该有这一页；万一被路由到这里，直接退回工具箱。 */
    if (!p || p.id !== 'night') {
      if (App.go) App.go('tools');
      return;
    }
    var c = context();
    if (!c) { box.innerHTML = '<div class="nx-night"><p class="nx-night-note">账本还没就绪。</p></div>'; return; }

    var tabs = TABS.map(function (t) {
      return '<button class="nx-night-tab' + (t.id === current ? ' active' : '') +
        '" type="button" data-night-tab="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');

    var head = '<div class="nx-night-head">' +
      '<button class="nx-btn ghost" type="button" data-night-back>‹ 工具箱</button>' +
      '<div><span class="nx-eyebrow">OVER NIGHT</span><h1>过夜</h1>' +
      '<p>' + esc(mmdd(c.key)) + ' 这一夜 · ' + (c.live ? '现场' : '回看') + '</p></div>' +
      '</div>';

    box.innerHTML = '<div class="nx-night-page">' + head +
      '<nav class="nx-night-tabs">' + tabs + '</nav>' +
      '<div class="nx-night-panel">' + (BUILD[current] || secVerdict)(c) + '</div>' +
      '</div>';
  }

  function bind() {
    var box = document.getElementById('view-night');
    if (!box || box.getAttribute('data-bound')) return;
    box.setAttribute('data-bound', '1');
    box.addEventListener('click', function (e) {
      if (e.target.closest('[data-night-back]')) { if (App.go) App.go('tools'); return; }
      /* 入睡三段是整页视图，不是这里的一个 tab：它有 hero 和时间轴，
         塞进 .nx-night-panel 会变成另一种版式，和影单、饮品那些页对不上。 */
      if (e.target.closest('[data-night-go="judge"]')) {
        if (App.Night.judge) App.Night.judge.open();
        return;
      }
      if (e.target.closest('[data-night-go="sleeplog"]')) {
        if (App.Night.sleeplog) App.Night.sleeplog.open(c_key());
        return;
      }
      if (e.target.closest('[data-night-go="feed"]')) {
        if (App.Night.feed) App.Night.feed.open(c_key());
        return;
      }
      if (e.target.closest('[data-night-go="debt"]')) {
        if (App.Night.debt) App.Night.debt.open();
        return;
      }
      if (e.target.closest('[data-night-go="nap"]')) {
        if (App.Night.nap) App.Night.nap.open();
        return;
      }
      if (e.target.closest('[data-night-go="alert"]')) {
        if (App.Night.alertness) App.Night.alertness.open();
        return;
      }
      var tab = e.target.closest('[data-night-tab]');
      if (tab) {
        current = tab.getAttribute('data-night-tab');
        render();
        return;
      }
    });
  }

  function open(id) {
    for (var i = 0; i < TABS.length; i++) if (TABS[i].id === id) { current = id; break; }
    if (App.go) App.go('night'); else render();
  }

  App.Night = App.Night || {};
  App.Night.tools = { render: render, bind: bind, open: open, tabs: TABS };
})(window);
