/**
 * kinds.js —— 熬夜模式专属的三条记录类型。
 *
 * 必须在任何写入之前注册。未注册的 kind 会落进 DEFAULT_KIND（counts: true），
 * 静默变成「投入时长」——凌晨三点自评一次清醒度，统计里就多出两小时工作量，
 * 而界面上看不出任何异常。
 *
 * 这里只登记，不写数据：全文没有一次 writeEvent。
 * 注册本身不改变普通模式的任何行为——不登记就不会有事件，时间线上永远不会出现。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  if (!App.Store || !App.Store.registerKind) return;

  /* counts: false —— 三条都不是时间投入。
   * show:  true  —— 都要出现在时间线上：清醒度是夜里的事实，收尾是这一夜的句点。 */
  App.Store.registerKind('alertness', { label: '清醒度', counts: false, show: true });
  App.Store.registerKind('napPlan', { label: '补觉计划', counts: false, show: true });
  App.Store.registerKind('nightReview', { label: '收尾', counts: false, show: true });

  /* 次日代价：熬完第二天回填「昨晚几点睡、今天什么感觉」。
   * 它发生在白天，归属却是昨夜——所以 extra 里必须显式带 nightKey，
   * 不能靠 startedAt 反推（白天的事件按 nightKeyOf 会返回 null）。
   * 注册在普通模式也执行：没有事件就不会出现在任何地方，只多一条标签定义。 */
  App.Store.registerKind('dayCost', { label: '次日代价', counts: false, show: true });
  /* 明天第一件事只服务今夜收尾，不当作时间投入，也不在时间轴上刷存在感。 */
  App.Store.registerKind('nightPlan', { label: '明日安排', counts: false, show: false });
  /* 第三刀：真实计划裁决。保存 verdict、规则命中、三套方案和证据摘要，
   * 不计入投入，也不在时间轴上冒充一次行动。 */
  App.Store.registerKind('decisionRecord', { label: '夜间裁决', counts: false, show: false });
})(window);
