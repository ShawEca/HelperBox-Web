/**
 * research.js —— 熬夜模式研究工作台。
 *
 * 只承接研究、演示和验证：林默工况、实验滑杆、规则版本、反事实与完整快照。
 * 用户自己的计划判断留在 judge.js，不从这里混回用户流程。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;
  var box = null;
  var bound = false;
  var state = {
    demoId: 'deadline',
    overrides: {},
    previous: null,
    lastChange: null,
    bundle: null
  };

  var VERDICT = {
    approved: ['APPROVED', '原计划通过'],
    approved_with_cut: ['CUT REQUIRED', '只保留最低交付'],
    denied: ['DENIED', '原计划否决'],
    safety_stop: ['SAFETY STOP', '安全停止'],
    insufficient_data: ['NO EVIDENCE', '证据不足，不裁决']
  };
  var PLAN_LABEL = { as_planned: '原计划', minimum_viable: '最低交付', recovery_first: '恢复优先' };
  var PLAN_STATUS = { allowed: '允许', requires_change: '必须修改', denied: '拒绝' };

  function esc(value) {
    if (U && U.esc) return U.esc(value);
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function scenarios() { return App.Night.judge.demoScenarios || []; }
  function selected() {
    return scenarios().find(function (item) { return item.id === state.demoId; }) || scenarios()[0];
  }

  function fixtureFor(preset) {
    var fixture = App.Night.judge.buildDemoFixture(preset);
    var ov = state.overrides[preset.id] || {};
    var task = fixture.tasks[0];
    var nextOverrides = Object.assign({}, fixture.overrides || {});
    if (ov.sleepHours != null) nextOverrides.sleepHours = Number(ov.sleepHours);
    if (ov.alertness != null) nextOverrides.alertness = Number(ov.alertness);
    if (ov.caffeineMg != null) nextOverrides.caffeineMg = Number(ov.caffeineMg);
    if (ov.plannedMinutes != null) task.plannedMinutes = Number(ov.plannedMinutes);
    if (ov.minimumMinutes != null) task.minimumMinutes = Number(ov.minimumMinutes);
    if (ov.safetySensitive != null) task.safetySensitive = !!ov.safetySensitive;
    task.minimumMinutes = Math.min(task.minimumMinutes, task.plannedMinutes);
    return { nightKey: fixture.nightKey, at: fixture.at, tasks: [task], overrides: nextOverrides };
  }

  function controlsFor(preset, fixture, bundle) {
    var input = bundle.nightCase.input || {};
    var signals = bundle.nightCase.state.signals || {};
    var nights = input.nights || [];
    var doses = input.caffeineDoses || [];
    var task = fixture.tasks[0];
    return {
      sleepHours: fixture.overrides.sleepHours != null
        ? Number(fixture.overrides.sleepHours)
        : (nights.length && nights[0].hours != null ? nights[0].hours : 0),
      alertness: signals.selfAlertness == null ? 0 : signals.selfAlertness,
      caffeineMg: fixture.overrides.caffeineMg != null
        ? Number(fixture.overrides.caffeineMg)
        : (doses.length ? doses[doses.length - 1].mg : 0),
      plannedMinutes: task.plannedMinutes,
      minimumMinutes: task.minimumMinutes,
      safetySensitive: !!task.safetySensitive
    };
  }

  function planCard(id, plan) {
    return '<div class="jd-lab-plan" data-status="' + esc(plan.status) + '">' +
      '<span>' + esc(PLAN_LABEL[id]) + '</span>' +
      '<b>' + esc(plan.minutes) + '<small> 分钟</small></b>' +
      '<em>' + esc(PLAN_STATUS[plan.status] || plan.status) + '</em></div>';
  }

  function counterfactualHtml(fixture, bundle, controls) {
    var cf = App.Models.counterfactual;
    if (!cf || !cf.analyze) return '';
    var report;
    try {
      report = cf.analyze({
        baseline: bundle.decision,
        controls: controls,
        tasks: fixture.tasks,
        evaluate: function (overrides, tasks) {
          return App.Night.Case.forNight(fixture.nightKey, {
            at: fixture.at,
            tasks: tasks,
            overrides: Object.assign({}, fixture.overrides, overrides)
          }).decision;
        }
      });
    } catch (error) {
      return '<section class="jd-cf"><h3>反事实推演</h3><p>' + esc(error.message) + '</p></section>';
    }
    var rows = report.steps.map(function (step) {
      return '<li class="' + (step.improved ? 'on' : (step.key === 'safetySensitive' ? 'risk' : '')) + '">' +
        '<span>' + esc(step.label) + '</span><b>' + esc(cf.label(step.verdict)) + '</b>' +
        '<em>' + (step.improved ? '翻转' : (step.key === 'none' ? '未找到' : '不足以翻转')) + '</em></li>';
    }).join('');
    var summary = report.firstFlip
      ? '已测试候选中首个翻转：' + report.firstFlip.label + ' → ' + cf.label(report.firstFlip.verdict)
      : (report.evidenceLimited ? '证据不足，先补真实记录。' : '当前已测试候选没有形成翻转。');
    return '<section class="jd-cf"><span class="nx-eyebrow">COUNTERFACTUAL</span>' +
      '<h3>哪些现实干预会改变裁决</h3><p>' + esc(summary) + '</p>' +
      '<ul class="jd-cf-rows">' + rows + '</ul></section>';
  }

  function researchHtml() {
    var C = App.Night.Case;
    if (!C || !C.forNight) return '<section class="nx-panel"><p>裁决案件模块尚未加载。</p></section>';
    var preset = selected();
    if (!preset) return '<section class="nx-panel"><p>没有可用的研究工况。</p></section>';
    var fixture = fixtureFor(preset);
    var bundle = C.forNight(fixture.nightKey, {
      at: fixture.at,
      tasks: fixture.tasks,
      overrides: fixture.overrides
    });
    state.bundle = bundle;
    var decision = bundle.decision;
    var controls = controlsFor(preset, fixture, bundle);
    var snapshot = App.Night.judge.labSnapshot(bundle, controls);
    var diff = App.Night.judge.labDiffHtml(state.previous, snapshot, state.lastChange);
    state.previous = snapshot;
    var tabs = scenarios().map(function (item) {
      return '<button type="button" data-research-demo="' + esc(item.id) + '"' +
        (item.id === preset.id ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' +
        esc(item.name) + '</button>';
    }).join('');
    var plans = Object.keys(PLAN_LABEL).map(function (id) {
      return planCard(id, decision.plans[id]);
    }).join('');
    var rules = decision.triggeredRules.map(function (rule) {
      return '<span class="jd-lab-rule"><b>' + esc(rule.ruleId) + '</b>' + esc(rule.reason) + '</span>';
    }).join('');
    var verdict = VERDICT[decision.verdict] || [decision.verdict, decision.verdict];
    var evidence = JSON.stringify({
      nightCase: bundle.nightCase,
      decision: decision
    }, null, 2);

    return '<div class="nx-metric theme-jd"><article class="nx-metric-hero jd-hero">' +
      '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-research-back>← 今夜判断</button>' +
      '<span class="nx-eyebrow">NIGHT RESEARCH WORKBENCH</span><h2>研究工作台</h2>' +
      '<p>这里用于演示、验证与解释算法，不属于用户今晚的真实判断。普通用户入口不会显示这些实验。</p>' +
      '</div><div class="nx-mh-big"><span class="jd-kicker">当前研究结论</span><b>' +
      esc(verdict[1]) + '</b><em>' + esc(decision.policyVersion) + '</em></div></article>' +
      '<section class="nx-panel jd-lab"><div class="jd-lab-head"><div>' +
      '<span class="nx-eyebrow">LIN MO · SYNTHETIC CASES</span><h2>林默工况与动态实验</h2>' +
      '<p>' + esc(preset.blurb) + '</p></div><span class="jd-lab-policy">' +
      esc(decision.policyVersion) + '</span></div>' +
      '<div class="jd-lab-tabs" role="tablist" aria-label="裁决演示场景">' + tabs + '</div>' +
      '<div class="jd-lab-tuning">' +
      '<label><span>昨夜睡眠 <b>' + esc(controls.sleepHours) + 'h</b></span><input type="range" min="0" max="9" step="0.5" value="' + esc(controls.sleepHours) + '" data-research-control="sleepHours"></label>' +
      '<label><span>当前自评 <b>' + esc(controls.alertness) + '/5</b></span><input type="range" min="0" max="5" step="1" value="' + esc(controls.alertness) + '" data-research-control="alertness"></label>' +
      '<label><span>咖啡因 <b>' + esc(controls.caffeineMg) + 'mg</b></span><input type="range" min="0" max="400" step="20" value="' + esc(controls.caffeineMg) + '" data-research-control="caffeineMg"></label>' +
      '<label><span>原计划 <b>' + esc(controls.plannedMinutes) + '分钟</b></span><input type="range" min="20" max="180" step="10" value="' + esc(controls.plannedMinutes) + '" data-research-control="plannedMinutes"></label>' +
      '<label><span>最低交付 <b>' + esc(controls.minimumMinutes) + '分钟</b></span><input type="range" min="5" max="180" step="5" value="' + esc(controls.minimumMinutes) + '" data-research-control="minimumMinutes"></label>' +
      '<label class="jd-lab-safety"><input type="checkbox" data-research-control="safetySensitive"' + (controls.safetySensitive ? ' checked' : '') + '><span>安全敏感任务</span></label>' +
      '</div>' +
      '<p class="jd-lab-source">账号：' + esc(bundle.nightCase.sourceAccount || '林默·合成演示') +
      ' · 夜晚：' + esc(bundle.nightCase.nightKey) + ' · 决策时刻：' + esc(fixture.at.toLocaleTimeString ? fixture.at.toLocaleTimeString() : fixture.at) + '</p>' +
      '<div class="jd-lab-stage" data-verdict="' + esc(decision.verdict) + '">' +
      '<div class="jd-lab-verdict"><span>' + esc(verdict[0]) + '</span><strong>' + esc(verdict[1]) + '</strong>' +
      '<p>' + esc(decision.humanBoundary) + '</p></div><div class="jd-lab-plans">' + plans + '</div></div>' +
      '<div class="jd-lab-rules"><div><span class="nx-eyebrow">TRIGGERED RULES</span>' + rules + '</div>' +
      '<div><code>' + esc(decision.decisionId) + ' · ' +
      esc((decision.stateReasonKeys || []).join(' / ') || 'no-state-reason') + '</code></div></div>' +
      diff + counterfactualHtml(fixture, bundle, controls) +
      '<details><summary>查看完整案件与证据快照</summary><pre>' + esc(evidence) + '</pre></details>' +
      '</section></div>';
  }

  function render() {
    box = document.getElementById('view-research');
    if (!box) return;
    U = U || App.UI;
    box.innerHTML = researchHtml();
    bind();
  }

  function bind() {
    if (bound || !box) return;
    bound = true;
    box.addEventListener('click', function (event) {
      if (event.target.closest('[data-research-back]')) {
        if (App.go) App.go('judge');
        return;
      }
      var demo = event.target.closest('[data-research-demo]');
      if (!demo) return;
      state.demoId = demo.getAttribute('data-research-demo');
      state.previous = null;
      state.lastChange = null;
      render();
    });
    box.addEventListener('change', function (event) {
      var control = event.target.closest('[data-research-control]');
      if (!control) return;
      var key = control.getAttribute('data-research-control');
      var bucket = state.overrides[state.demoId] || (state.overrides[state.demoId] = {});
      var oldValue = state.previous && state.previous.controls ? state.previous.controls[key] : null;
      var newValue = control.type === 'checkbox' ? control.checked : Number(control.value);
      bucket[key] = newValue;
      state.lastChange = {
        key: key,
        from: App.Night.judge.fmtControlValue(key, oldValue),
        to: App.Night.judge.fmtControlValue(key, newValue)
      };
      render();
    });
  }

  App.Night = App.Night || {};
  App.Night.research = { render: render, bind: bind };
})(window);
