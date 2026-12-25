/**
 * cases.js（页面）—— 历史案件证据单（P0-2 当前/历史双轨）。
 *
 * 大纲工作包五第 4 节：历史案件展示「当时输入快照 → 当时裁决 → 用户采纳 →
 * 实际停止 → 次日反馈 → 原预测与实际对照」，并明确标注是否按当前版本重算。
 *
 * 硬约束：
 *   1. 只读 decisionRecord，不重算、不改写历史案件真相；
 *   2. 「按当前版本重算」是用户主动触发的显式动作，与当时快照并排对照，
 *      绝不覆盖 original；
 *   3. 每个数值来自 App.Models.evidencePassport 与已保存快照，不新建口径；
 *   4. 缺失保持缺失，不填 0。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  App.Night = App.Night || {};

  var el = {}, bound = false;
  var state = { recomputed: {}, list: [] };

  function S() { return App.Store || null; }
  function EP() { return App.Models && App.Models.evidencePassport; }
  function NC() { return App.Night && App.Night.Case; }
  function U() { return App.UI || null; }

  function esc(s) {
    var ui = U();
    if (ui && ui.esc) return ui.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var VERDICT_COPY = {
    approved: '原计划：通过', approved_with_cut: '原计划：附条件通过',
    denied: '原计划：否决', safety_stop: '安全停止', insufficient_data: '证据不足：不裁决'
  };
  var PLAN_COPY = { as_planned: '按原计划执行', minimum_viable: '只完成最低交付', recovery_first: '恢复优先' };
  var PLAN_STATUS = { allowed: '允许', requires_change: '必须修改', denied: '拒绝' };
  var VERDICT_STORY = {
    approved: '原计划可以做',
    approved_with_cut: '只保留最低交付更合适',
    denied: '那晚不适合继续按原计划硬撑',
    safety_stop: '安全敏感任务应该停止',
    insufficient_data: '当时的信息还不够，没有硬判'
  };

  function hhmm(v) {
    var d = v instanceof Date ? v : (v ? new Date(v) : null);
    if (!d || isNaN(d.getTime())) return '—';
    return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }

  function dateTime(v) {
    var d = v instanceof Date ? v : (v ? new Date(v) : null);
    if (!d || isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1) + '-' +
      (d.getDate() < 10 ? '0' : '') + d.getDate() + ' ' + hhmm(d);
  }

  function val(v, unit) {
    return v == null || v === '' ? '—' : String(v) + (unit || '');
  }

  /** 从一条 decisionRecord 提取当时快照对象，供证据护照消费。 */
  function snapshotOf(x) {
    var ev = x.evidence || {};
    var dt = ev.details || {};
    var tasks = x.tasks || [];
    var task = tasks[0] || {};
    return {
      nightKey: x.nightKey || null,
      input: { now: x.startedAt ? new Date(x.startedAt) : null, segments: [], nights: [] },
      evidence: ev,
      state: { signals: {
        stateVerdict: x.stateVerdict || 'unknown',
        rollingDebtHours: dt.sleepDebt && dt.sleepDebt.value != null ? dt.sleepDebt.value : ev.debtHours,
        caffeineAtDawnMg: dt.caffeine && dt.caffeine.valueMgAtDawn != null ? dt.caffeine.valueMgAtDawn : ev.caffeineMgAtDawn,
        selfAlertness: dt.subjective && dt.subjective.rating != null ? dt.subjective.rating : ev.selfRating
      } },
      plan: { tasks: tasks }
    };
  }

  function decisionOf(x) {
    return {
      verdict: x.verdict,
      generatedAt: x.startedAt || null,
      schemaVersion: x.schemaVersion,
      policyVersion: x.policyVersion,
      decisionId: x.decisionId,
      triggeredRules: x.triggeredRules || [],
      stateReasonKeys: x.stateReasonKeys || [],
      plans: x.plans || {},
      humanBoundary: '这是行为安排与产品策略辅助，不是医疗诊断，也不保证高风险活动安全。'
    };
  }

  function passportHtml(x) {
    var ep = EP();
    if (!ep || !ep.build) return '';
    var p = ep.build(snapshotOf(x), decisionOf(x));
    var rows = ['sleepDebt', 'caffeine', 'subjective', 'circadian'].map(function (k) {
      var it = p.items[k];
      if (!it) return '';
      return '<div class="cs-passport-row"><span>' + esc((ep.KINDS[it.kind] || {}).short || '') +
        ' · ' + esc(k === 'sleepDebt' ? '睡眠债' : k === 'caffeine' ? '天亮咖啡因' : k === 'subjective' ? '自评' : '节律') +
        '</span><p>' + esc(it.nature) + '</p><p class="cs-passport-src">' + esc(it.source) + '</p></div>';
    }).join('');
    return '<section class="cs-block"><h4>数值身份与来源（当时快照）</h4>' +
      '<p class="cs-hint">每条数值标明数据性质与来源；合成演示档案，不是真人测量。</p>' +
      rows + '</section>';
  }

  function caseHtml(ev) {
    var x = ev.extra || {};
    var outcome = x.outcome || {};
    var task = (x.tasks && x.tasks[0]) || {};
    var chosen = x.selectedPlan || null;
    var verdict = VERDICT_STORY[x.verdict] || VERDICT_COPY[x.verdict] || x.verdict || '—';
    var rules = (x.triggeredRules || []).map(function (r) {
      return '<li><b>' + esc(r.ruleId) + '</b> ' + esc(r.reason || '') + '</li>';
    }).join('');
    var plans = Object.keys(PLAN_COPY).map(function (id) {
      var p = (x.plans || {})[id];
      return '<div class="cs-plan' + (chosen === id ? ' chosen' : '') + '"><span>' + esc(PLAN_COPY[id]) +
        '</span><b>' + (p && p.minutes != null ? esc(p.minutes) + ' 分钟' : '—') + '</b><em>' +
        (chosen === id ? '已采用' : esc(p ? (PLAN_STATUS[p.status] || p.status) : '—')) + '</em></div>';
    }).join('');

    var recomputed = state.recomputed[ev.id];
    var recomputedHtml = recomputed
      ? (recomputed.error
        ? '<div class="cs-recompute"><b>按当前版本重算</b>：' + esc(recomputed.error) +
          '<p class="cs-hint">当时快照保持不变，不伪造重算结果。</p></div>'
        : '<div class="cs-recompute"><b>按当前版本重算</b>（用当前模型与最新事件账，不覆盖当时真相）：' +
          esc(VERDICT_COPY[recomputed.verdict] || recomputed.verdict) +
          ' · 当时 <b>' + esc(VERDICT_COPY[x.verdict] || x.verdict) + '</b>' +
          ' · 命中 ' + esc((recomputed.rules || []).join('、') || '无') +
          ' · 当前策略 ' + esc(recomputed.policyVersion || '—') +
          '<p class="cs-hint">' + (recomputed.verdict === x.verdict
            ? '与当时裁决一致；历史快照与当前重算双轨并存。' : '与当时裁决不同，说明模型或策略版本已变化，应以当时快照为准。') + '</p></div>')
      : '';

    var later = outcome.actualStopAt
      ? ('后来在 ' + esc(dateTime(outcome.actualStopAt)) + ' 停下')
      : '后来有没有停下，还没有补记';
    var feeling = outcome.nextDayRating != null
      ? ('第二天给自己的感觉 ' + esc(outcome.nextDayRating) + '/5')
      : '第二天感觉还没有补记';
    var decisionLine = chosen
      ? ('你当时选择了「' + esc(PLAN_COPY[chosen] || chosen) + '」')
      : '当时没有记下采用了哪套方案';

    return '<article class="cs-card" data-case-id="' + esc(ev.id) + '">' +
      '<div class="cs-head"><div><span class="nx-eyebrow">' + esc(x.nightKey || '未知夜') + ' · 那一晚</span>' +
      '<h3>' + esc(task.title || '未命名任务') + '</h3>' +
      '<p>当时给出的建议是：<b>' + esc(verdict) + '</b></p></div>' +
      '<span class="cs-when">' + esc(dateTime(ev.startedAt)) + '</span></div>' +

      '<div class="cs-story">' +
        '<div><span>当时</span><p>原计划 <b>' + val(task.plannedMinutes, ' 分钟') +
        '</b>，最低想保住 <b>' + val(task.minimumMinutes, ' 分钟') + '</b>。</p></div>' +
        '<div><span>选择</span><p>' + decisionLine + '。</p></div>' +
        '<div><span>后来</span><p>' + later + '；' + feeling + '。</p></div>' +
      '</div>' +
      (outcome.note ? '<p class="cs-note">' + esc(outcome.note) + '</p>' : '') +

      '<details class="cs-tech"' + (recomputed ? ' open' : '') + '>' +
      '<summary>查看当时的完整依据和版本记录</summary>' +
      '<section class="cs-block"><h4>当时保存下来的输入</h4>' +
      '<div class="cs-facts">' +
      '<div><span>原计划</span><b>' + val(task.plannedMinutes, ' 分钟') + '</b></div>' +
      '<div><span>最低交付</span><b>' + val(task.minimumMinutes, ' 分钟') + '</b></div>' +
      '<div><span>截止</span><b>' + esc(dateTime(task.deadline)) + '</b></div>' +
      '<div><span>安全敏感</span><b>' + (task.safetySensitive ? '是' : '否') + '</b></div>' +
      '<div><span>滚动睡眠债</span><b>' + val(x.evidence && x.evidence.debtHours, 'h') + '</b></div>' +
      '<div><span>天亮咖啡因</span><b>' + val(x.evidence && x.evidence.caffeineMgAtDawn, 'mg') + '</b></div>' +
      '<div><span>夜间自评</span><b>' + val(x.evidence && x.evidence.selfRating, '/5') + '</b></div>' +
      '<div><span>综合状态</span><b>' + esc(x.stateVerdict || 'unknown') + '</b></div>' +
      '</div></section>' +

      passportHtml(x) +

      '<section class="cs-block"><h4>命中规则与版本</h4><ul class="cs-rules">' + (rules || '<li>无额外规则</li>') + '</ul>' +
      '<p class="cs-hint">当时策略 ' + esc(x.policyVersion || '—') + ' · 数据契约 ' + esc(x.schemaVersion || '—') +
      ' · 原型策略，不是临床阈值</p></section>' +

      '<section class="cs-block"><h4>三套方案与采纳</h4><div class="cs-plans">' + plans + '</div>' +
      '<p class="cs-chosen">用户采纳：' + (chosen ? esc(PLAN_COPY[chosen] || chosen) : '暂未记录') + '</p></section>' +

      '<section class="cs-block"><h4>实际执行与次日反馈</h4><div class="cs-facts">' +
      '<div><span>实际停止</span><b>' + esc(dateTime(outcome.actualStopAt)) + '</b></div>' +
      '<div><span>次日状态</span><b>' + val(outcome.nextDayRating, '/5') + '</b></div>' +
      '</div><p class="cs-hint">原预测与实际对照只展示产品闭环，不证明医学疗效，也不代表对所有青年有效。</p></section>' +

      '<button type="button" class="nx-btn ghost cs-recompute-btn" data-cs-recompute="' + esc(ev.id) + '">按现在这一版重新看一次</button>' +
      recomputedHtml +
      '</details>' +
      '</article>';
  }

  function render() {
    if (!el.box) return;
    var store = S();
    var all = store && store.queryEvents ? (store.queryEvents({ kind: 'decisionRecord' }) || []) : [];
    all = all.slice().sort(function (a, b) {
      return new Date(b.startedAt || 0).getTime() - new Date(a.startedAt || 0).getTime();
    });
    state.list = all;
    var body = all.length
      ? all.map(caseHtml).join('')
      : '<div class="cs-empty"><h3>还没有留下夜晚记录</h3><p>在「今夜判断」里看完一次自己的计划，这里会替你记住当时怎么想、后来怎么做。</p></div>';
    el.box.innerHTML =
      '<div class="nx-metric theme-jd cs-root">' +
      '<article class="nx-metric-hero"><div class="nx-mh-copy">' +
      '<button class="nx-metric-back" type="button" data-cs-back>← 今夜判断</button>' +
      '<span class="nx-eyebrow">那晚，后来</span><h2>我的夜晚记录</h2>' +
      '<p>这里不评价你做得对不对，只记住那晚的处境、你当时的选择，以及后来实际发生了什么。完整依据和版本记录仍在，需要时再展开。</p>' +
      '</div><div class="nx-mh-big"><span>留下的决定</span><b>' + all.length + '</b></div></article>' +
      '<div class="cs-list">' + body + '</div>' +
      '<p class="jd-disclaimer">这是你的夜晚生活记录，不是医疗或疗效证明。完整依据来自当时的输入快照，后来发生的事不会被新模型改写。</p>' +
      '</div>';
  }

  /** 真正按当前模型与最新事件账重算（forNight 只用 asOf 之前的数据），不改写当时快照。 */
  function recompute(id) {
    var ev = state.list.filter(function (e) { return e.id === id; })[0];
    if (!ev) return;
    var x = ev.extra || {};
    var C = NC();
    if (!C || !C.forNight) {
      state.recomputed[id] = { error: '当前案件组装器不可用，无法重算。' };
      render();
      return;
    }
    try {
      var bundle = C.forNight(x.nightKey, {
        at: ev.startedAt ? new Date(ev.startedAt) : undefined,
        tasks: x.tasks || []
      });
      var d = bundle.decision;
      state.recomputed[id] = {
        verdict: d.verdict,
        rules: (d.triggeredRules || []).map(function (r) { return r.ruleId; }),
        policyVersion: d.policyVersion
      };
    } catch (err) {
      state.recomputed[id] = { error: '当前事件账无法重算该夜：' + err.message };
    }
    render();
  }

  function bind() {
    if (bound || !el.box) return;
    bound = true;
    el.box.addEventListener('click', function (e) {
      var back = e.target.closest('[data-cs-back]');
      if (back) { if (App.go) App.go('judge'); return; }
      var rec = e.target.closest('[data-cs-recompute]');
      if (rec) { recompute(rec.getAttribute('data-cs-recompute')); return; }
    });
  }

  function init() {
    el.box = document.getElementById('view-cases');
    if (!el.box) return;
    bind();
    render();
  }

  App.Night.cases = {
    render: render, bind: bind, init: init, recompute: recompute,
    snapshotOf: snapshotOf, decisionOf: decisionOf
  };
})(window);
