/**
 * case.js —— 同一夜的 NightCase 组装器。
 *
 * 本层只接线，不重复模型公式：
 *   App.Night.data.judgeInput() → forecast.judge() → 归一化状态
 *   + 今晚真实任务 → nightDecision.evaluate()
 *   → 可保存的 DecisionRecord。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var CODE_BODY = '0005';

  function S() { return App.Store || null; }
  function D() { return App.Night && App.Night.data; }
  function F() { return App.Models && App.Models.forecast; }
  function ND() { return App.Models && App.Models.nightDecision; }

  function finiteNumber(v) {
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function hasSleepEvidence(input) {
    if (input.segments && input.segments.length) return true;
    if (!input.nights) return false;
    for (var i = 0; i < input.nights.length; i++) {
      if (input.nights[i] && input.nights[i].hours != null) return true;
    }
    return false;
  }

  function normalizeState(input, result) {
    input = input || {};
    result = result || {};
    var detail = result.detail || {};
    var level = result.level === 'day' ? 'unknown' : (result.level || 'unknown');
    var self = finiteNumber(input.alertnessSelf);
    var debt = input.debt && finiteNumber(input.debt.hours);
    var doses = input.caffeineDoses || [];
    var alertBand = detail.alertness && detail.alertness.band && detail.alertness.band.band
      ? detail.alertness.band.band : 'unknown';
    var reasons = (result.reasons || []).map(function (r) { return r.key; }).filter(Boolean);
    if (!reasons.length) reasons = ['none'];
    return {
      basis: {
        hasPersonalSleep: hasSleepEvidence(input),
        hasSelfRating: self != null && self >= 1 && self <= 5,
        hasCaffeineLog: doses.length > 0
      },
      signals: {
        rollingDebtHours: debt,
        selfAlertness: self != null && self >= 1 && self <= 5 ? self : null,
        circadianBand: alertBand,
        caffeineAtDawnMg: detail.caffeine && detail.caffeine.mgAtDawn != null
          ? Math.round(detail.caffeine.mgAtDawn) : null,
        stateVerdict: level,
        stateReasonKeys: reasons
      }
    };
  }

  function sourceRefs(input) {
    var refs = { sleepEventIds: [], caffeineEventIds: [], alertnessEventId: null, debtNights: [] };
    if (!S() || !S().queryEvents) return refs;
    var sleepKeys = {};
    var nights = input.debt && input.debt.nights ? input.debt.nights : [];
    nights.forEach(function (n) {
      if (n && n.key) { sleepKeys[n.key] = true; refs.debtNights.push(n.key); }
    });
    var all = S().queryEvents({}) || [];
    all.forEach(function (e) {
      if (!e || !e.extra) return;
      if (e.kind === 'sample' && e.extra.bedAt && e.extra.wakeAt) {
        var sk = e.extra.nightKey || null;
        if (!sk || sleepKeys[sk]) refs.sleepEventIds.push(e.id);
      }
      if (e.kind === 'alertness' && input.alertnessAt &&
        new Date(e.startedAt).getTime() === new Date(input.alertnessAt).getTime()) {
        refs.alertnessEventId = e.id;
      }
      if (Number(e.extra.caffeineMg) > 0 && input.win && input.win.start && input.win.end &&
        new Date(e.startedAt).getTime() >= input.win.start.getTime() &&
        new Date(e.startedAt).getTime() <= input.win.end.getTime() &&
        (!input.now || new Date(e.startedAt).getTime() <= input.now.getTime())) {
        refs.caffeineEventIds.push(e.id);
      }
    });
    return refs;
  }

  function evidenceSnapshot(input, result) {
    var debt = input.debt || null;
    var doses = input.caffeineDoses || [];
    var refs = sourceRefs(input);
    var debtNights = debt && debt.nights ? debt.nights.map(function (n) {
      return {
        key: n.key || null,
        hours: n.hours == null ? null : n.hours,
        gap: n.gap == null ? null : n.gap,
        target: n.target == null ? (input.goal || 0) : n.target
      };
    }) : [];
    var doseDetails = doses.map(function (d, i) {
      return {
        eventId: refs.caffeineEventIds[i] || null,
        at: d.at || null,
        mg: Number(d.mg) || 0
      };
    });
    var selfEventId = refs.alertnessEventId || null;
    return {
      sourceKind: input.sourceKind || 'account-ledger',
      sourceOverrides: Object.assign({}, input.sourceOverrides || {}),
      sleepNights: (input.nights || []).length,
      sleepSegments: (input.segments || []).length,
      debtNights: debt && debt.nights ? debt.nights.length : 0,
      debtHours: debt ? debt.hours : null,
      caffeineDoseCount: doses.length,
      caffeineMgAtDawn: result.detail && result.detail.caffeine
        ? Math.round(result.detail.caffeine.mgAtDawn) : null,
      selfRating: input.alertnessSelf == null ? null : Number(input.alertnessSelf),
      selfRecordedAt: input.alertnessAt || null,
      live: !!input.live,
      provenance: refs,
      details: {
        sleepDebt: {
          value: debt ? debt.hours : null,
          goal: input.goal || 0,
          formulaId: 'debt.rolling.v1',
          nights: debtNights
        },
        caffeine: {
          valueMgAtDawn: result.detail && result.detail.caffeine
            ? Math.round(result.detail.caffeine.mgAtDawn) : null,
          halfLifeH: result.detail && result.detail.caffeine
            ? result.detail.caffeine.halfLifeH : null,
          formulaId: 'caffeine.residualAt.v1',
          doses: doseDetails
        },
        subjective: {
          rating: input.alertnessSelf == null ? null : Number(input.alertnessSelf),
          recordedAt: input.alertnessAt || null,
          eventId: selfEventId,
          ratingCount: Number(input.alertnessRatingCount) || 0,
          lowestLocked: !!input.alertnessLowestLocked,
          priorNightFallback: !!input.alertnessPriorNightFallback,
          modelId: 'forecast.judge.v1'
        },
        circadian: {
          band: result.detail && result.detail.alertness && result.detail.alertness.band
            ? result.detail.alertness.band.band : 'unknown',
          estimate: result.detail && result.detail.alertness
            && result.detail.alertness.kss != null ? result.detail.alertness.kss : null,
          segmentCount: (input.segments || []).length,
          assumedFullSleep: !(input.segments && input.segments.length),
          modelId: 'circadian.at.v1'
        }
      }
    };
  }

  /** 组装当前真实 NightCase；不写数据。 */
  function assemble(overrides) {
    if (!D() || !F()) throw new Error('夜间案件所需的数据层或状态模型尚未加载');
    var input = D().judgeInput({ planning: true });
    if (!input) throw new Error('读不到当前夜间事实');
    input.sourceKind = 'account-ledger';
    input.sourceOverrides = {};
    var result = F().judge(input);
    var out = {
      schemaVersion: 'night-case/0.1',
      nightKey: input.key || null,
      input: input,
      stateResult: result,
      state: normalizeState(input, result),
      evidence: evidenceSnapshot(input, result),
      plan: { tasks: [] },
      decision: null,
      outcome: null
    };
    if (overrides && Array.isArray(overrides.tasks)) out.plan.tasks = overrides.tasks.slice();
    return out;
  }

  /**
   * 比赛演示也只提供原始事实与任务，状态由现有模型现场重建。
   * fixture.raw = { now, atDawn, nights, goal, segments, shift, alertness, doses }
   */
  function evaluateFixture(fixture) {
    fixture = fixture || {};
    var raw = fixture.raw || {};
    var now = raw.now ? new Date(raw.now) : new Date();
    var atDawn = raw.atDawn ? new Date(raw.atDawn) : null;
    var input = {
      now: now,
      atDawn: atDawn,
      live: true,
      nights: (raw.nights || []).map(function (n) {
        return { key: n.key || '', hours: n.hours };
      }),
      goal: Number(raw.goal) || 8,
      segments: (raw.segments || []).map(function (s) {
        return { sleepAt: new Date(s.sleepAt), wakeAt: new Date(s.wakeAt) };
      }),
      shift: Number(raw.shift) || 0,
      alertnessSelf: raw.alertness == null ? null : Number(raw.alertness),
      alertnessAt: raw.alertnessAt ? new Date(raw.alertnessAt) : null,
      caffeineDoses: (raw.doses || []).map(function (d) {
        return { at: new Date(d.at), mg: Number(d.mg) };
      }),
      debt: null,
      win: atDawn ? { end: atDawn } : null,
      sourceKind: 'fixture',
      sourceOverrides: {}
    };
    if (input.nights.length && App.Models.debt) {
      input.debt = App.Models.debt.rolling({
        nights: input.nights, goal: input.goal, window: 14
      });
    }
    var result = F().judge(input);
    var state = normalizeState(input, result);
    var nightCase = {
      schemaVersion: 'night-case-demo/0.1',
      nightKey: fixture.nightKey || null,
      fixtureId: fixture.id || null,
      input: input,
      stateResult: result,
      state: state,
      evidence: evidenceSnapshot(input, result),
      plan: { tasks: (fixture.tasks || []).slice() },
      decision: null,
      outcome: null
    };
    var decision = ND().evaluate({
      asOf: now.toISOString(),
      dawn: atDawn ? atDawn.toISOString() : null,
      state: state,
      tasks: nightCase.plan.tasks,
      options: { reviewMinutes: 30 }
    });
    nightCase.decision = decision;
    return { nightCase: nightCase, decision: decision };
  }

  function sleepToolForCase() {
    if (!S() || !S().tools) return null;
    var tools = S().tools() || [];
    for (var i = 0; i < tools.length; i++) if (tools[i].name === '睡眠') return tools[i];
    return null;
  }

  /**
   * 从当前真实账号的事件账，按指定夜晚和决策时刻重建 NightCase。
   * 只使用 asOf 之前已经发生的事件；未来睡眠、未来咖啡和未来自评不会泄露进判断。
   */
  function forNight(nightKey, opts) {
    opts = opts || {};
    if (!D() || !F() || !ND()) throw new Error('夜间案件所需模型尚未加载');
    var win = D().windowOf(nightKey);
    if (!win) throw new Error('这一夜不存在');
    var now = opts.at ? new Date(opts.at) : new Date(win.start.getTime());
    if (isNaN(now.getTime())) throw new Error('决策时刻不合法');
    var tool = sleepToolForCase();
    var summary = tool && App.Sleep && App.Sleep.summarize
      ? App.Sleep.summarize(tool, { days: 60 }) : null;
    var allNights = (summary && summary.nights) || [];
    var nights = allNights.filter(function (n) {
      var m = n && n.metrics;
      var wake = m && (m.outOfBedAt || m.wakeAt);
      return wake && new Date(wake).getTime() <= now.getTime();
    }).map(function (n) {
      return Object.assign({}, n, {
        metrics: n && n.metrics ? Object.assign({}, n.metrics) : n.metrics
      });
    });
    var ov = opts.overrides || {};
    var sourceOverrides = {};
    if (ov.sleepHours != null) {
      var overrideHours = Math.max(0, Number(ov.sleepHours));
      sourceOverrides.sleepHours = overrideHours;
      if (nights.length) {
        /* Sleep.summarize 的 nights 是「最新在前」，覆盖最近一夜必须取 0。 */
        var lastNight = nights[0];
        lastNight.hours = overrideHours;
        if (lastNight.metrics) {
          var wakeRaw = lastNight.metrics.outOfBedAt || lastNight.metrics.wakeAt;
          var overrideWake = wakeRaw ? new Date(wakeRaw) : null;
          if (overrideWake && !isNaN(overrideWake.getTime())) {
            var overrideBed = new Date(overrideWake.getTime() - overrideHours * 3600000);
            lastNight.metrics.bedAt = overrideBed.toISOString();
            lastNight.metrics.attemptAt = overrideBed.toISOString();
            lastNight.metrics.wakeAt = overrideWake.toISOString();
            lastNight.metrics.outOfBedAt = overrideWake.toISOString();
          }
        }
      } else if (overrideHours > 0) {
        nights = [{ key: nightKey, hours: overrideHours }];
      }
    }
    var segments = [];
    nights.forEach(function (n) {
      var m = n && n.metrics;
      if (!m) return;
      var bed = m.bedAt ? new Date(m.bedAt) : null;
      var wake = m.outOfBedAt ? new Date(m.outOfBedAt) : (m.wakeAt ? new Date(m.wakeAt) : null);
      if (bed && wake && wake > bed) segments.push({ sleepAt: bed, wakeAt: wake });
    });
    var goal = tool && App.Sleep && App.Sleep.goal ? (App.Sleep.goal(tool) || {}).value : 0;
    var debt = goal > 0 && App.Models.debt && nights.length
      ? App.Models.debt.rolling({ nights: nights, goal: goal, window: 14 }) : null;
    var selfDecision = D().alertnessForDecision(nightKey, now);
    var recordedSelf = selfDecision ? Number(selfDecision.level) : null;
    var overrideAlert = Number(ov.alertness) > 0 ? Number(ov.alertness) : null;
    var finalSelf = recordedSelf;
    var alertnessAt = selfDecision ? selfDecision.event.startedAt : null;
    var blockedAlertnessOverride = null;
    if (overrideAlert != null) {
      if (finalSelf == null || overrideAlert < finalSelf) {
        finalSelf = overrideAlert;
        alertnessAt = null;
        sourceOverrides.alertness = overrideAlert;
      } else if (recordedSelf != null && overrideAlert > recordedSelf) {
        blockedAlertnessOverride = overrideAlert;
      }
    }
    var feedModel = App.Models && App.Models.feed;
    var fromCaffeine = feedModel && feedModel.caffeineFrom
      ? feedModel.caffeineFrom(now, { windowHours: 36 }) : new Date(now.getTime() - 36 * 3600000);
    var caffeineEvents = S() && S().queryEvents ? S().queryEvents({ from: fromCaffeine, to: now }) : [];
    var doses = feedModel && feedModel.dosesFrom
      ? feedModel.dosesFrom(caffeineEvents, { from: fromCaffeine, to: now }) : [];
    if (ov.caffeineMg != null) {
      var mg = Number(ov.caffeineMg);
      sourceOverrides.caffeineMg = mg;
      if (mg > 0) {
        if (doses.length) doses[doses.length - 1].mg = mg;
        else doses.push({ at: now.toISOString(), mg: mg });
      } else doses = [];
    }
    var input = {
      now: now, atDawn: win.end, live: true, key: nightKey, win: win,
      nights: nights, segments: segments,
      shift: App.Baseline && App.Baseline.chronotypeShift
        ? App.Baseline.chronotypeShift().value : 0,
      alertnessSelf: finalSelf,
      alertnessAt: alertnessAt,
      alertnessRatingCount: selfDecision ? selfDecision.ratingCount : 0,
      alertnessLowestLocked: selfDecision ? !!selfDecision.lowestLocked : false,
      alertnessPriorNightFallback: selfDecision ? !!selfDecision.priorNightFallback : false,
      blockedAlertnessOverride: blockedAlertnessOverride,
      caffeineDoses: doses, goal: goal,
      debt: debt && debt.nights && debt.nights.length ? debt : null,
      review: D().nightReviewOf ? D().nightReviewOf(nightKey) : null,
      plan: D().nightPlanOf ? D().nightPlanOf(nightKey) : null
    };
    input.sourceKind = 'account-ledger';
    input.sourceOverrides = sourceOverrides;
    var result = F().judge(input);
    var state = normalizeState(input, result);
    var nightCase = {
      schemaVersion: 'night-case-account/0.1',
      nightKey: nightKey,
      sourceAccount: App.Accounts && App.Accounts.profile ? (App.Accounts.profile() || {}).name : null,
      input: input,
      stateResult: result,
      state: state,
      evidence: evidenceSnapshot(input, result),
      plan: { tasks: (opts.tasks || []).slice() },
      decision: null,
      outcome: null
    };
    var decision = ND().evaluate({
      asOf: now.toISOString(),
      dawn: win.end.toISOString(),
      state: state,
      tasks: opts.tasks || [],
      options: { reviewMinutes: opts.reviewMinutes || 30 }
    });
    nightCase.decision = decision;
    return { nightCase: nightCase, decision: decision };
  }

  function scenarioNight(id) {
    if (!S()) return null;
    var map = S().getSettings().syntheticScenarioNights || {};
    return map[id] || null;
  }

  /** 用当前真实状态审查今晚计划，返回案件与决策。 */
  function evaluatePlan(tasks, opts) {
    opts = opts || {};
    var model = ND();
    if (!model || !model.evaluate) throw new Error('夜间裁决引擎尚未加载');
    var nightCase = assemble({ tasks: tasks });
    var input = nightCase.input;
    var decision = model.evaluate({
      asOf: (opts.asOf || input.now).toISOString(),
      dawn: input.atDawn ? input.atDawn.toISOString() : null,
      state: nightCase.state,
      tasks: tasks || [],
      options: { reviewMinutes: opts.reviewMinutes || 30 }
    });
    nightCase.decision = decision;
    return { nightCase: nightCase, decision: decision };
  }

  function todoTool() {
    if (!S() || !S().tools) return null;
    var tools = S().tools() || [];
    for (var i = 0; i < tools.length; i++) if (tools[i].name === '待办') return tools[i];
    return null;
  }

  /** 从现有待办取未完成、未归档任务；不创建第二份任务库。 */
  function todos() {
    var tool = todoTool();
    if (!tool) return [];
    var defaultEstimate = Number(tool.params && tool.params.defaultEstimate) || 25;
    return (S().entitiesByTool(tool.id) || []).filter(function (it) {
      return it && it.status !== 'done' && !it.archived;
    }).map(function (it) {
      var meta = it.meta || {};
      return {
        id: it.id,
        title: it.title || '未命名待办',
        estimate: Number(meta.estimate) || defaultEstimate,
        dueDate: meta.dueDate || null
      };
    });
  }

  function todoById(id) {
    if (!id) return null;
    var list = todos();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /**
   * 把一条待办或手工任务归一化为裁决输入。
   * 最低交付、截止时刻与安全敏感性由用户在裁决台明确填写。
   */
  function makeTask(fields) {
    fields = fields || {};
    var title = String(fields.title || '').trim().slice(0, 60);
    if (!title) throw new Error('先写清今晚要做的事');
    var planned = Math.round(Number(fields.plannedMinutes));
    var minimum = Math.round(Number(fields.minimumMinutes));
    if (!(planned > 0 && planned <= 720)) throw new Error('原计划时长要在 1—720 分钟之间');
    if (!(minimum > 0 && minimum <= planned)) throw new Error('最低交付要大于 0，且不能超过原计划');
    var deadline = fields.deadline ? new Date(fields.deadline) : null;
    if (!deadline || isNaN(deadline.getTime())) throw new Error('请填写合法的截止时刻');
    return {
      taskId: fields.sourceTodoId ? String(fields.sourceTodoId) : ('manual_' + Date.now()),
      sourceTodoId: fields.sourceTodoId || null,
      title: title,
      plannedMinutes: planned,
      minimumMinutes: minimum,
      deadline: deadline.toISOString(),
      movable: fields.movable !== false,
      safetySensitive: fields.safetySensitive === true,
      cognitiveDemand: fields.cognitiveDemand === 'high' ? 'high'
        : (fields.cognitiveDemand === 'low' ? 'low' : 'medium')
    };
  }

  /** 把真实裁决写入同一本事件账，不建立第二套存储。 */
  function saveDecision(bundle, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    var c = bundle && bundle.nightCase;
    var d = bundle && bundle.decision;
    if (!c || !d) throw new Error('没有可保存的裁决');
    var ruleIds = (d.triggeredRules || []).map(function (r) { return r.ruleId; });
    var extra = {
      nightKey: c.nightKey,
      schemaVersion: d.schemaVersion,
      policyVersion: d.policyVersion,
      decisionId: d.decisionId,
      verdict: d.verdict,
      primaryAction: d.primaryAction,
      triggeredRuleIds: ruleIds,
      triggeredRules: d.triggeredRules,
      stateVerdict: c.state.signals.stateVerdict,
      stateReasonKeys: d.stateReasonKeys,
      tasks: c.plan.tasks,
      plans: d.plans,
      evidence: c.evidence,
      uncertainties: d.uncertainties,
      evidenceQuality: d.evidenceQuality,
      evidenceSourceCount: d.evidenceSourceCount,
      evidenceWarning: d.evidenceWarning,
      feasibility: d.feasibility,
      taskDispositions: d.taskDispositions,
      reviewAt: d.reviewAt,
      selectedPlan: null
    };
    return S().addEvent({
      code: CODE_BODY,
      kind: 'decisionRecord',
      toolId: null,
      durationS: 0,
      title: '夜间裁决 · ' + d.verdict,
      note: '',
      startedAt: c.input.now.toISOString(),
      extra: extra
    });
  }

  function decisionsOf(nightKey) {
    if (!S()) return [];
    return S().queryEvents({ kind: 'decisionRecord' }).filter(function (e) {
      return !nightKey || (e.extra && e.extra.nightKey === nightKey);
    });
  }

  /** 用户采用某一套方案：更新原裁决记录，不伪称已经完成。 */
  function choosePlan(savedEventId, planId) {
    if (!S() || !savedEventId) throw new Error('找不到这次裁决');
    var ev = S().queryEvents({ kind: 'decisionRecord' }).find(function (x) { return x.id === savedEventId; });
    if (!ev) throw new Error('裁决记录不存在');
    if (['as_planned', 'minimum_viable', 'recovery_first'].indexOf(planId) < 0) throw new Error('方案不合法');
    var extra = Object.assign({}, ev.extra || {}, {
      selectedPlan: planId,
      selectedAt: new Date().toISOString()
    });
    return S().updateEvent(savedEventId, { extra: extra });
  }

  /** 记录实际执行与次日结果；允许分步补填。 */
  function recordOutcome(savedEventId, input) {
    if (!S() || !savedEventId) throw new Error('找不到这次裁决');
    var ev = S().queryEvents({ kind: 'decisionRecord' }).find(function (x) { return x.id === savedEventId; });
    if (!ev) throw new Error('裁决记录不存在');
    input = input || {};
    var extra = Object.assign({}, ev.extra || {});
    var outcome = Object.assign({}, extra.outcome || {});
    if (input.actualStopAt) {
      var stop = new Date(input.actualStopAt);
      if (isNaN(stop.getTime())) throw new Error('实际停止时刻不合法');
      outcome.actualStopAt = stop.toISOString();
    }
    if (input.nextDayRating != null && input.nextDayRating !== '') {
      var rating = Math.round(Number(input.nextDayRating));
      if (!(rating >= 1 && rating <= 5)) throw new Error('次日状态要在 1—5 之间');
      outcome.nextDayRating = rating;
    }
    if (input.note != null) outcome.note = String(input.note).trim().slice(0, 200);
    outcome.updatedAt = new Date().toISOString();
    extra.outcome = outcome;
    return S().updateEvent(savedEventId, { extra: extra });
  }

  App.Night = App.Night || {};
  App.Night.Case = {
    SCHEMA_VERSION: 'night-case/0.1',
    normalizeState: normalizeState,
    evidenceSnapshot: evidenceSnapshot,
    assemble: assemble,
    evaluateFixture: evaluateFixture,
    evaluatePlan: evaluatePlan,
    forNight: forNight,
    scenarioNight: scenarioNight,
    todos: todos,
    todoById: todoById,
    makeTask: makeTask,
    saveDecision: saveDecision,
    decisionsOf: decisionsOf,
    choosePlan: choosePlan,
    recordOutcome: recordOutcome
  };
})(window);
