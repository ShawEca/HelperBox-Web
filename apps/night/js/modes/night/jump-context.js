/**
 * jump-context.js —— 跨工具跳转的裁决上下文与无丢失返回（纯 UI 导航态）。
 *
 * 大纲工作包五第 2 节：跳转时保留同一人物、同一日期、同一夜晚、同一裁决时刻、
 * 同一任务，并提供返回原裁决的路径；不得跳到睡眠账后自动变成今天。
 *
 * 边界：
 *   1. 这是导航上下文，不是业务数据——不建第二套存储、不写 events、不新增 kind；
 *      生命周期仅在一次跳转—返回之间，刷新即失效。
 *   2. 目标页的日期/夜晚已由各自的 open(nightKey) 负责，本层只补「裁决时刻、
 *      任务、 verdict、来源」这些工具页本身不持有的上下文，并提供返回入口。
 *   3. 返回条注入在目标页容器顶部，不改动四个目标页的业务渲染函数。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  App.Night = App.Night || {};

  var TARGETS = { sleeplog: 1, feed: 1, debt: 1, alert: 1 };
  var ctx = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function set(value) { ctx = value || null; }
  function get() { return ctx; }
  function clear() { ctx = null; }

  function hhmm(v) {
    var d = v instanceof Date ? v : (v ? new Date(v) : null);
    if (!d || isNaN(d.getTime())) return '—';
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function back() {
    var c = ctx;
    clear();
    if (c && c.demoId && App.Night.judge && App.Night.judge.restoreFrom) {
      App.Night.judge.restoreFrom(c);
    }
    if (App.go) App.go('judge');
    return c;
  }

  /** 把返回条注入到当前目标页容器顶部；非目标页或没有上下文时移除。 */
  function renderInto(viewName) {
    var view = document.getElementById('view-' + viewName);
    if (!view) return;
    var old = view.querySelector('.jd-jump-back');
    if (old) old.parentNode.removeChild(old);
    if (!TARGETS[viewName] || !ctx) return;

    var bar = document.createElement('div');
    bar.className = 'jd-jump-back';
    bar.setAttribute('role', 'navigation');
    var who = ctx.person || '林默·合成演示';
    var when = hhmm(ctx.asOf);
    var night = ctx.nightKey || '当前夜';
    var verdict = ctx.verdict || '—';
    bar.innerHTML =
      '<button type="button" data-jd-jump-back class="nx-btn ghost">← 返回原裁决</button>' +
      '<span class="jd-jump-meta">' + esc(who) + ' · ' + esc(night) + ' · ' + esc(when) +
      ' · ' + esc(verdict) + '</span>';
    bar.querySelector('[data-jd-jump-back]').addEventListener('click', function () {
      back();
    });
    view.insertBefore(bar, view.firstChild);
  }

  /**
   * 从裁决页跳转到某个工具，并保存完整上下文。
   * target: 'debt' | 'sleeplog' | 'feed' | 'alert'
   */
  function go(target, nightKey, from) {
    from = from || {};
    set({
      person: from.person || '林默·合成演示',
      nightKey: nightKey || from.nightKey || null,
      asOf: from.asOf || null,
      verdict: from.verdict || null,
      decisionId: from.decisionId || null,
      taskId: from.taskId || null,
      source: from.source || 'real',
      demoId: from.demoId || null
    });
    if (target === 'debt' && App.Night.debt) App.Night.debt.open(nightKey);
    else if (target === 'sleeplog' && App.Night.sleeplog) App.Night.sleeplog.open(nightKey);
    else if (target === 'feed' && App.Night.feed) App.Night.feed.open(nightKey);
    else if (target === 'alert' && App.Night.alertness) App.Night.alertness.open(nightKey);
  }

  App.Night.JumpContext = {
    TARGETS: TARGETS,
    set: set,
    get: get,
    clear: clear,
    go: go,
    back: back,
    renderInto: renderInto
  };
})(window);
