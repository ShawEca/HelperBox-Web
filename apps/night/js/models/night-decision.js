/**
 * night-decision.js —— 夜间调度计划裁决纯函数。
 *
 * 输入是归一化状态与今晚任务；输出是合同规定的 verdict、触发规则、
 * 三套候选方案和主动作。本层不读 Store、不碰 DOM，也不重算睡眠债、
 * 节律或咖啡因；状态由 App.Models.forecast.judge 等既有模型提供。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var SCHEMA_VERSION = 'night-decision/0.1';
  var POLICY_VERSION = 'night-policy/0.2-provisional';

  var PLAN_STATUS = {
    insufficient_data: { as_planned: 'requires_change', minimum_viable: 'requires_change', recovery_first: 'allowed' },
    approved: { as_planned: 'allowed', minimum_viable: 'allowed', recovery_first: 'allowed' },
    approved_with_cut: { as_planned: 'requires_change', minimum_viable: 'allowed', recovery_first: 'allowed' },
    denied: { as_planned: 'denied', minimum_viable: 'requires_change', recovery_first: 'allowed' },
    safety_stop: { as_planned: 'denied', minimum_viable: 'denied', recovery_first: 'allowed' }
  };

  var PRIMARY_ACTION = {
    insufficient_data: 'supply_evidence',
    approved: 'accept_plan',
    approved_with_cut: 'adopt_minimum_viable',
    denied: 'stop_and_recover',
    safety_stop: 'stop_safety'
  };

  function toDate(v) {
    var d = v instanceof Date ? new Date(v.getTime()) : new Date(v);
    if (isNaN(d.getTime())) throw new Error('时间不合法');
    return d;
  }

  function stableHash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function sumMinutes(tasks, field) {
    return (tasks || []).reduce(function (sum, task) {
      var n = Number(task[field]);
      return sum + (isFinite(n) && n > 0 ? n : 0);
    }, 0);
  }

  /**
   * 最早截止优先的累计可行性：全部最低交付必须能依次装进对应时间窗。
   * 这补齐了“每个任务单看都来得及，但叠加后总量不够”的缺口。
   */
  function tasksDeadlineFeasible(tasks, now, field) {
    field = field || 'minimumMinutes';
    var dated = (tasks || []).filter(function (task) { return task && task.deadline; });
    dated.sort(function (a, b) {
      return toDate(a.deadline).getTime() - toDate(b.deadline).getTime();
    });
    var usedMinutes = 0;
    for (var i = 0; i < dated.length; i++) {
      usedMinutes += Math.max(0, Number(dated[i][field]) || 0);
      var minutesLeft = (toDate(dated[i].deadline).getTime() - now.getTime()) / 60000;
      if (usedMinutes > minutesLeft) return false;
    }
    return true;
  }

  function evidenceProfile(basis) {
    basis = basis || {};
    var sleep = !!basis.hasPersonalSleep;
    var self = !!basis.hasSelfRating;
    var caffeine = !!basis.hasCaffeineLog;
    var count = (sleep ? 1 : 0) + (self ? 1 : 0) + (caffeine ? 1 : 0);
    var quality = 'missing';
    if (sleep && (self || caffeine)) quality = 'sleep-plus';
    else if (sleep) quality = 'sleep-only';
    else if (self || caffeine) {
      quality = self && caffeine ? 'subjective-caffeine' : (self ? 'subjective-only' : 'caffeine-only');
    }
    return {
      quality: quality,
      sourceCount: count,
      sleepBacked: sleep,
      warning: sleep ? null : '缺少个人睡眠史，当前证据只能触发停止或补齐证据，不能批准执行计划。'
    };
  }

  function rule(id, severity, reason) {
    return { ruleId: id, severity: severity, reason: reason };
  }

  function plansFor(verdict, tasks) {
    var statuses = PLAN_STATUS[verdict];
    return {
      as_planned: { status: statuses.as_planned, minutes: sumMinutes(tasks, 'plannedMinutes') },
      minimum_viable: { status: statuses.minimum_viable, minutes: sumMinutes(tasks, 'minimumMinutes') },
      recovery_first: { status: statuses.recovery_first, minutes: 0 }
    };
  }

  function evaluate(input) {
    if (!input || typeof input !== 'object') throw new Error('缺少夜间计划输入');
    var now = toDate(input.asOf);
    var tasks = Array.isArray(input.tasks) ? input.tasks.slice() : [];
    var state = input.state || {};
    var basis = state.basis || {};
    var signals = state.signals || {};
    var stateVerdict = signals.stateVerdict || 'unknown';
    var stateReasonKeys = Array.isArray(signals.stateReasonKeys) ? signals.stateReasonKeys.slice() : [];
    var evidence = evidenceProfile(basis);
    var rules = [];
    var verdict = null;

    if (!tasks.length) {
      verdict = 'insufficient_data';
      rules.push(rule('ND-E01', 'info', '还没有可审查的今晚任务。先选一项必须完成的事。'));
    } else if (stateVerdict === 'unknown' ||
      (!basis.hasPersonalSleep && !basis.hasSelfRating && !basis.hasCaffeineLog)) {
      verdict = 'insufficient_data';
      rules.push(rule('ND-E02', 'info', '个人状态依据不足。至少补一项睡眠、自评或咖啡因记录。'));
    }

    var sensitive = tasks.filter(function (task) { return !!task.safetySensitive; });

    if (!verdict && sensitive.length && (stateVerdict === 'care' || stateVerdict === 'stop')) {
      verdict = 'safety_stop';
      rules.push(rule('ND-S01', 'stop', '计划包含安全敏感活动，而当前状态已经触发留神或收工线。'));
      if (stateVerdict === 'stop') {
        rules.push(rule('ND-P01', 'stop', '当前状态已经触发收工线，不能为继续执行普通计划背书。'));
      }
    }

    if (!verdict && stateVerdict === 'stop') {
      verdict = 'denied';
      rules.push(rule('ND-P01', 'stop', '当前状态已经触发收工线，不能为继续执行原计划背书。'));
    }

    /* 个人睡眠史是“允许执行”的必要证据。只有自评或咖啡因时，仍可触发
     * 安全停止/收工这类保守结论，但不能支撑附条件通过或按计划通过。 */
    if (!verdict && !evidence.sleepBacked) {
      verdict = 'insufficient_data';
      rules.push(rule('ND-E03', 'info', evidence.warning));
    }

    var minimumFeasible = tasksDeadlineFeasible(tasks, now, 'minimumMinutes');
    var plannedFeasible = tasksDeadlineFeasible(tasks, now, 'plannedMinutes');
    if (!verdict) {
      if (!minimumFeasible) {
        verdict = 'denied';
        rules.push(rule('ND-P03', 'stop', '最低交付在当前时刻与截止时间之间已经无法完成，必须修改范围或顺延。'));
      }
    }

    if (!verdict && stateVerdict === 'care') {
      verdict = 'approved_with_cut';
      rules.push(rule('ND-P02', 'care', '当前状态需要留神，只允许保留最低交付，不再追加原计划的额外投入。'));
    }

    if (!verdict && stateVerdict === 'steady' && !plannedFeasible) {
      verdict = 'approved_with_cut';
      rules.push(rule('ND-P05', 'care', '原计划总量赶不上截止时间，但最低交付可行；只允许保留最低交付。'));
    }

    if (!verdict && stateVerdict === 'steady') {
      verdict = 'approved';
      rules.push(rule('ND-P04', 'info', '当前状态未触发停止规则，且原计划总时长能在截止时间前完成。'));
    }

    if (!verdict) {
      verdict = 'insufficient_data';
      rules.push(rule('ND-E02', 'info', '当前状态无法识别，先补证据再裁决。'));
    }

    var planMap = plansFor(verdict, tasks);
    var mustCut = verdict === 'approved_with_cut'
      ? tasks.filter(function (task) { return Number(task.plannedMinutes) > Number(task.minimumMinutes); })
        .map(function (task) { return task.taskId; })
      : [];
    var mustDefer = (verdict === 'denied' || verdict === 'safety_stop')
      ? tasks.map(function (task) { return task.taskId; })
      : [];
    var taskDispositions = tasks.map(function (task) {
      var id = task.taskId;
      if (verdict === 'safety_stop') {
        return { taskId: id, disposition: task.safetySensitive ? 'safety_stop' : 'defer' };
      }
      if (verdict === 'denied') return { taskId: id, disposition: 'defer' };
      if (verdict === 'insufficient_data') return { taskId: id, disposition: 'supply_evidence' };
      if (verdict === 'approved_with_cut' &&
        Number(task.plannedMinutes) > Number(task.minimumMinutes)) {
        return { taskId: id, disposition: 'cut_to_minimum' };
      }
      return { taskId: id, disposition: 'allow' };
    });

    var reviewMinutes = Number(input.options && input.options.reviewMinutes);
    if (!(reviewMinutes > 0)) reviewMinutes = 30;
    var reviewAt = new Date(now.getTime() + reviewMinutes * 60000);

    var uncertainties = [];
    if (!basis.hasPersonalSleep) uncertainties.push('缺少个人睡眠史');
    if (!basis.hasSelfRating) uncertainties.push('缺少主观自评');
    if (!basis.hasCaffeineLog) uncertainties.push('缺少咖啡因记录');
    if (!evidence.sleepBacked) uncertainties.push('缺少个人睡眠史，不能批准执行');

    var primaryAction = PRIMARY_ACTION[verdict];
    if (verdict === 'insufficient_data') {
      primaryAction = tasks.length ? 'supply_evidence' : 'select_task';
    }

    var canonical = JSON.stringify(input);
    return {
      schemaVersion: SCHEMA_VERSION,
      policyVersion: POLICY_VERSION,
      decisionId: 'nd_' + stableHash(canonical),
      generatedAt: now.toISOString(),
      verdict: verdict,
      triggeredRules: rules,
      stateReasonKeys: stateReasonKeys,
      allowedNow: verdict === 'approved' || verdict === 'approved_with_cut'
        ? tasks.map(function (task) { return task.taskId; })
        : [],
      mustCutTaskIds: mustCut,
      mustDeferTaskIds: mustDefer,
      taskDispositions: taskDispositions,
      plans: planMap,
      primaryAction: primaryAction,
      reviewAt: reviewAt.toISOString(),
      uncertainties: uncertainties,
      evidenceQuality: evidence.quality,
      evidenceSourceCount: evidence.sourceCount,
      evidenceWarning: evidence.warning,
      feasibility: { minimumFeasible: minimumFeasible, plannedFeasible: plannedFeasible },
      humanBoundary: '这是行为安排与产品策略辅助，不是医疗诊断，也不保证高风险活动安全。'
    };
  }

  App.Models = App.Models || {};
  App.Models.nightDecision = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    POLICY_VERSION: POLICY_VERSION,
    PLAN_STATUS: PLAN_STATUS,
    PRIMARY_ACTION: PRIMARY_ACTION,
    evaluate: evaluate
  };
})(window);
