/**
 * judge.js（页面）—— 今夜判断，熬夜模式第六个独立工具页。
 *
 * 这页不判断，只呈现：所有结论走 App.Models.forecast.judge，
 * 明天安排倒推走 App.Models.forecast.plan。首页、工具箱与本页共用
 * App.Night.data.judgeInput，避免三处各算一套「该不该熬」。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;
  var el = {};
  var bound = false;
  var state = {
    firstAt: '', what: '', important: true, level: null, flash: '', laterUntil: null,
    demoId: 'deadline', demoOverrides: {}, labResult: null,
    labPrev: null, lastChange: null,
    realPlan: {
      todoId: '', title: '', plannedMinutes: 60, minimumMinutes: 20, deadline: '',
      safetySensitive: false, movable: true, cognitiveDemand: 'medium', queue: []
    },
    realResult: null, realSavedId: null, realError: ''
  };

  function D() { return App.Night && App.Night.data; }
  function F() { return App.Models && App.Models.forecast; }
  function ND() { return App.Models && App.Models.nightDecision; }
  function NC() { return App.Night && App.Night.Case; }
  function CF() { return App.Models && App.Models.counterfactual; }
  function EP() { return App.Models && App.Models.evidencePassport; }
  function JC() { return App.Night && App.Night.JumpContext; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmm(d) {
    var t = d instanceof Date ? d : new Date(d);
    if (isNaN(t.getTime())) return '—';
    return pad2(t.getHours()) + ':' + pad2(t.getMinutes());
  }
  function dateInput(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function tomorrowAt(value, now) {
    var p = String(value || '').split(':');
    var n = App.Modes && App.Modes.NIGHT || {};
    var dawn = n.dawnHour == null ? 7 : Number(n.dawnHour);
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(p[0]) || 0, Number(p[1]) || 0, 0, 0);
    if (now.getHours() >= dawn || d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return d;
  }
  function duration(min) {
    if (min == null) return '—';
    var m = Math.max(0, Math.round(min));
    var h = Math.floor(m / 60), r = m % 60;
    return h ? (h + '<small>小时</small>' + (r ? r + '<small>分</small>' : '')) : (r + '<small>分钟</small>');
  }
  function awakeHours(input) {
    if (!input || !input.segments || !input.segments.length) return null;
    var wake = input.segments[input.segments.length - 1].wakeAt;
    var h = (input.now.getTime() - wake.getTime()) / 3600000;
    return h >= 0 ? Math.round(h * 10) / 10 : null;
  }
  function currentKey() {
    var d = D();
    return d.nightKeyOf(new Date()) || d.recentNightKeys(1)[0] || null;
  }

  var COPY = {
    stop: {
      title: '把这一夜收掉，剩下的明天再说。',
      note: '现在只处理收尾：保存文件、回一条消息、把明天要用的东西摆好。难决定的事留到明天。',
      action: '我就到这里 · 收掉今夜'
    },
    care: {
      title: '把手上这一件做完，就别再开新的。',
      note: '给自己一道界线：只处理手上这一件。做完就停，不再追加第二件。',
      action: '只做收尾 · 收掉今夜'
    },
    steady: {
      title: '可以按原计划走，记得留出躺下的时间。',
      note: '继续做正事，但每 40 分钟起身一次。到了建议躺下的时间，就把手上的进度存好。',
      action: '我先收好 · 结束今夜'
    },
    unknown: {
      title: '先给我一个你的感觉，我再给建议。',
      note: '这一夜的记录还不够。先在右侧记一下 1–5 的自评，或补一次入睡三段。',
      action: '先记一下我的状态'
    },
    day: {
      title: '这一夜已经过去，下面只作回看。',
      note: '白天不判断「该不该熬」。你可以补记昨夜，等入夜后再看新的建议。',
      action: '返回今夜页'
    }
  };

  /* 第三刀演示：只引用林默账号的夜晚与任务，输入从真实事件账按 asOf 重建。 */
  var PLAN_DEMOS = [
    {
      id: 'deadline', name: '通宵赶论文', scenario: 'denied', decisionClock: '02:00',
      blurb: '来自林默账号的停止级夜晚 · 原计划 90 分钟',
      task: {
        title: '提交论文初稿', plannedMinutes: 90, minimumMinutes: 30,
        deadlineInMinutes: 300, movable: true, safetySensitive: false, cognitiveDemand: 'high'
      }
    },
    {
      id: 'drive', name: '通宵后开车', scenario: 'safety_stop', decisionClock: '02:00',
      blurb: '同一个林默账号 · 安全敏感任务触发最高级停止',
      task: {
        title: '凌晨开车送货', plannedMinutes: 45, minimumMinutes: 45,
        deadlineInMinutes: 120, movable: false, safetySensitive: true, cognitiveDemand: 'high'
      }
    },
    {
      id: 'coffee', name: '咖啡顶报告', scenario: 'approved_with_cut', decisionClock: '23:30',
      blurb: '来自林默账号的留神夜晚 · 咖啡因与自评共同抬高风险',
      task: {
        title: '完成报告校对', plannedMinutes: 80, minimumMinutes: 25,
        deadlineInMinutes: 240, movable: true, safetySensitive: false, cognitiveDemand: 'medium'
      }
    },
    {
      id: 'steady', name: '状态还行', scenario: 'approved', decisionClock: '20:30',
      blurb: '来自林默账号的周末恢复夜 · 滚动债已经清零',
      task: {
        title: '整理图表', plannedMinutes: 60, minimumMinutes: 30,
        deadlineInMinutes: 120, movable: true, safetySensitive: false, cognitiveDemand: 'medium'
      }
    },
    {
      id: 'unknown', name: '没有记录', scenario: 'unknown', decisionClock: '02:00',
      blurb: '同一账号的未知日期 · 没有个人记录，系统拒绝猜测',
      task: {
        title: '完成实验记录', plannedMinutes: 30, minimumMinutes: 20,
        deadlineInMinutes: 180, movable: true, safetySensitive: false, cognitiveDemand: 'medium'
      }
    }
  ];

  var VERDICT_COPY = {
    approved: { code: 'APPROVED', title: '原计划：通过', note: '状态未触发停止规则，且计划时限可行。', action: '接受这份计划' },
    approved_with_cut: { code: 'CUT REQUIRED', title: '原计划：附条件通过', note: '不能再按原计划投入，只保留最低交付。', action: '只做最低交付' },
    denied: { code: 'DENIED', title: '原计划：否决', note: '硬规则已经触发。任务再急，也不能覆盖停止线。', action: '现在停止并恢复' },
    safety_stop: { code: 'SAFETY STOP', title: '安全停止', note: '这是安全敏感活动，不进入普通缩减方案。', action: '停止该活动' },
    insufficient_data: { code: 'NO EVIDENCE', title: '证据不足：不裁决', note: '系统拒绝用猜测替用户背书。', action: '补最少证据' }
  };

  var PLAN_COPY = {
    as_planned: '原计划',
    minimum_viable: '最低交付',
    recovery_first: '恢复优先'
  };

  var PLAN_STATUS_COPY = {
    allowed: '允许', requires_change: '必须修改', denied: '拒绝'
  };

  var EVIDENCE_QUALITY_COPY = {
    'sleep-plus': '睡眠史 + 主观/咖啡因',
    'sleep-only': '仅个人睡眠史',
    'subjective-only': '仅主观自评',
    'caffeine-only': '仅咖啡因记录',
    'subjective-caffeine': '仅自评 + 咖啡因',
    missing: '无个人依据'
  };

  var TASK_DISPOSITION_COPY = {
    allow: '按当前范围允许',
    cut_to_minimum: '只保留最低交付',
    defer: '延后',
    safety_stop: '安全停止',
    supply_evidence: '先补证据'
  };

  function selectedDemo() {
    for (var i = 0; i < PLAN_DEMOS.length; i++) if (PLAN_DEMOS[i].id === state.demoId) return PLAN_DEMOS[i];
    return PLAN_DEMOS[0];
  }

  function demoFixture(preset) {
    var key = NC().scenarioNight(preset.scenario);
    if (!key) throw new Error('演示账号缺少场景夜配置：' + preset.scenario);
    var parts = String(preset.decisionClock || '02:00').split(':');
    var at = new Date(key + 'T00:00:00');
    if (Number(parts[0]) < 12) at.setDate(at.getDate() + 1);
    at.setHours(Number(parts[0]) || 0, Number(parts[1]) || 0, 0, 0);
    var ov = state.demoOverrides[preset.id] || {};
    var deadline = new Date(at.getTime() + preset.task.deadlineInMinutes * 60000);
    var planned = ov.plannedMinutes == null ? preset.task.plannedMinutes : Number(ov.plannedMinutes);
    var minimum = ov.minimumMinutes == null ? preset.task.minimumMinutes : Number(ov.minimumMinutes);
    minimum = Math.min(Math.max(1, minimum), planned);
    var safety = ov.safetySensitive == null ? preset.task.safetySensitive : !!ov.safetySensitive;
    return {
      id: 'fixture_' + preset.id,
      nightKey: key,
      at: at,
      overrides: ov,
      tasks: [Object.assign({ taskId: 'demo_' + preset.id }, preset.task, {
        plannedMinutes: planned,
        minimumMinutes: minimum,
        safetySensitive: safety,
        deadline: deadline.toISOString(),
        deadlineInMinutes: undefined
      })]
    };
  }

  function labPlanCard(id, plan) {
    return '<div class="jd-lab-plan" data-status="' + esc(plan.status) + '">' +
      '<span>' + esc(PLAN_COPY[id]) + '</span><b>' + esc(plan.minutes) + '<small> 分钟</small></b>' +
      '<em>' + esc(PLAN_STATUS_COPY[plan.status] || plan.status) + '</em></div>';
  }

  function demoControlValues(preset, bundle) {
    var ov = state.demoOverrides[preset.id] || {};
    var input = bundle && bundle.nightCase && bundle.nightCase.input || {};
    var sig = bundle && bundle.nightCase && bundle.nightCase.state
      ? bundle.nightCase.state.signals : {};
    var nights = input.nights || [], doses = input.caffeineDoses || [];
    var lastNight = nights.length ? nights[0].hours : 0;
    return {
      hasSleepRecord: nights.length > 0 && nights[nights.length - 1].hours != null,
      hasCaffeineRecord: doses.length > 0,
      sleepHours: ov.sleepHours == null ? lastNight : Number(ov.sleepHours),
      /* 滑块显示决策实际采用的值：同一夜的低自评已经锁住时，拖高不会让显示值回升。 */
      alertness: sig.selfAlertness == null ? 0 : sig.selfAlertness,
      caffeineMg: ov.caffeineMg == null
        ? (doses.length ? doses[doses.length - 1].mg : 0)
        : Number(ov.caffeineMg),
      plannedMinutes: ov.plannedMinutes == null
        ? preset.task.plannedMinutes : Number(ov.plannedMinutes),
      minimumMinutes: Math.min(Math.max(1, ov.minimumMinutes == null
        ? preset.task.minimumMinutes : Number(ov.minimumMinutes)),
        ov.plannedMinutes == null ? preset.task.plannedMinutes : Number(ov.plannedMinutes)),
      safetySensitive: ov.safetySensitive == null
        ? !!preset.task.safetySensitive : !!ov.safetySensitive
    };
  }

  function auditHtml(nightCase, decision, title, realLinks, source) {
    var ev = (nightCase && nightCase.evidence) || {};
    var sig = (nightCase && nightCase.state && nightCase.state.signals) || {};
    var input = (nightCase && nightCase.input) || {};
    var prov = ev.provenance || {};
    var nights = input.nights || [];
    var doses = input.caffeineDoses || [];
    var sleepText = nights.length
      ? nights.map(function (n) { return (n.key || '演示夜') + ' · ' + n.hours + 'h'; }).join('；')
      : (ev.debtNights && ev.debtNights.length ? ev.debtNights.join('、') : '暂无个人睡眠依据');
    var debtValue = ev.debtHours != null ? ev.debtHours : sig.rollingDebtHours;
    var cafValue = ev.caffeineMgAtDawn != null ? ev.caffeineMgAtDawn : sig.caffeineAtDawnMg;
    var selfValue = ev.selfRating != null ? ev.selfRating : sig.selfAlertness;
    var cafText = doses.length
      ? doses.map(function (d) { return (d.at || '') + ' · ' + d.mg + 'mg'; }).join('；')
      : (ev.caffeineDoseCount ? ev.caffeineDoseCount + ' 笔原始摄入' : '没有咖啡因记录');
    var ids = []
      .concat(prov.sleepEventIds || [], prov.caffeineEventIds || []);
    if (prov.alertnessEventId) ids.push(prov.alertnessEventId);
    var rules = (decision.triggeredRules || []).map(function (r) {
      return '<li><b>' + esc(r.ruleId) + '</b> ' + esc(r.reason) + '</li>';
    }).join('');
    var links = realLinks
      ? '<div class="jd-audit-links"><button type="button" data-jd-open-tool="debt" data-jd-open-night="' + esc((nightCase && nightCase.nightKey) || '') + '" data-jd-open-source="' + esc(source || 'real') + '">打开睡眠账</button>' +
        '<button type="button" data-jd-open-tool="sleeplog" data-jd-open-night="' + esc((nightCase && nightCase.nightKey) || '') + '" data-jd-open-source="' + esc(source || 'real') + '">查看入睡三段</button>' +
        '<button type="button" data-jd-open-tool="feed" data-jd-open-night="' + esc((nightCase && nightCase.nightKey) || '') + '" data-jd-open-source="' + esc(source || 'real') + '">查看咖啡因</button>' +
        '<button type="button" data-jd-open-tool="alert" data-jd-open-night="' + esc((nightCase && nightCase.nightKey) || '') + '" data-jd-open-source="' + esc(source || 'real') + '">打开清醒度</button></div>'
      : '';
    return '<details class="jd-audit"><summary>' + esc(title) + '</summary><div class="jd-audit-body">' +
      '<div class="jd-audit-step"><b>1</b><div><span>个人原始事实</span><p>睡眠：' + esc(sleepText) + '</p><p>咖啡因：' + esc(cafText) + '</p><p>自评：' +
      (selfValue == null ? '未记录' : esc(selfValue) + '/5') + '</p></div></div>' +
      '<div class="jd-audit-step"><b>2</b><div><span>模型派生值</span><p>滚动睡眠债：' +
      (debtValue == null ? '未知' : esc(debtValue) + ' 小时') + '</p><p>天亮咖啡因残留：' +
      (cafValue == null ? '未知' : esc(cafValue) + 'mg') + '</p><p>状态裁决：<b>' + esc(sig.stateVerdict || (decision.stateReasonKeys || []).join(',') || 'unknown') + '</b></p></div></div>' +
      '<div class="jd-audit-step"><b>3</b><div><span>规则与版本</span><ul>' + rules + '</ul><p>' +
      esc(decision.policyVersion || 'night-policy/0.2-provisional') + ' · 原型策略，不是临床阈值</p></div></div>' +
      '<div class="jd-audit-step"><b>4</b><div><span>来源引用</span><p>' +
      (ids.length ? esc(ids.join('、')) : (realLinks ? '当前记录尚未绑定来源事件 ID' : '演示夹具为人工合成原始事实')) +
      '</p></div></div>' + links + '</div></details>';
  }

  /** 从当前 bundle 提取跳转上下文：人物、日期、夜晚、裁决时刻、verdict、任务、来源。 */
  function jumpContextFrom(bundle, source) {
    var c = bundle && bundle.nightCase;
    var d = bundle && bundle.decision;
    var person = (App.Accounts && App.Accounts.profile ? (App.Accounts.profile() || {}).name : '') ||
      '林默·合成演示';
    var taskIds = (d && d.plans && d.plans.tasks) ? [] : [];
    var tasks = c && c.plan && c.plan.tasks ? c.plan.tasks : [];
    for (var i = 0; i < tasks.length; i++) if (tasks[i] && tasks[i].taskId) taskIds.push(tasks[i].taskId);
    return {
      person: person,
      nightKey: (c && c.nightKey) || null,
      asOf: (d && d.generatedAt) || (c && c.input && c.input.now && c.input.now.toISOString()) || null,
      verdict: (d && d.verdict) || null,
      decisionId: (d && d.decisionId) || null,
      taskId: taskIds.join('、') || null,
      source: source || 'real',
      demoId: source === 'lab' ? state.demoId : null
    };
  }

  function openToolTarget(target, nightKey, from) {
    if (JC() && JC().go) {
      JC().go(target, nightKey, from || jumpContextFrom(state.realResult || state.labResult, 'real'));
      return;
    }
    if (target === 'debt' && App.Night.debt) App.Night.debt.open(nightKey);
    else if (target === 'sleeplog' && App.Night.sleeplog) App.Night.sleeplog.open(nightKey);
    else if (target === 'feed' && App.Night.feed) App.Night.feed.open(nightKey);
    else if (target === 'alert' && App.Night.alertness) App.Night.alertness.open(nightKey);
  }

  function valueChipsHtml(nightCase, decision, source) {
    var ev = nightCase && nightCase.evidence || {};
    var d = ev.details || {};
    var debt = d.sleepDebt && d.sleepDebt.value != null ? d.sleepDebt.value + 'h' : '未知';
    var self = d.subjective && d.subjective.rating != null ? d.subjective.rating + '/5' : '未记';
    var caf = d.caffeine && d.caffeine.valueMgAtDawn != null ? d.caffeine.valueMgAtDawn + 'mg' : '未知';
    var bandMap = { alert: '清醒', ok: '一般', sleepy: '偏困', 'very-sleepy': '很困', unknown: '未知' };
    var band = d.circadian ? (bandMap[d.circadian.band] || d.circadian.band) : '未知';
    return '<div class="jd-value-chips" aria-label="可展开归因的数值">' +
      '<button type="button" data-jd-audit-value="sleepDebt" data-jd-audit-source="' + source + '"><span>睡眠债</span><b>' + esc(debt) + '</b></button>' +
      '<button type="button" data-jd-audit-value="caffeine" data-jd-audit-source="' + source + '"><span>天亮咖啡因</span><b>' + esc(caf) + '</b></button>' +
      '<button type="button" data-jd-audit-value="subjective" data-jd-audit-source="' + source + '"><span>自我状态</span><b>' + esc(self) + '</b></button>' +
      '<button type="button" data-jd-audit-value="circadian" data-jd-audit-source="' + source + '"><span>节律模型</span><b>' + esc(band) + '</b></button>' +
      '</div>';
  }

  function auditValueHtml(kind, nightCase, decision) {
    var ev = nightCase && nightCase.evidence || {};
    var d = ev.details || {};
    var body = '', title = '';
    if (kind === 'sleepDebt') {
      title = '睡眠债是怎么来的';
      var sd = d.sleepDebt || { nights: [], goal: 0 };
      var rows = (sd.nights || []).map(function (n) {
        var gap = n.gap != null ? n.gap : (n.hours != null ? Math.max(0, (n.target || sd.goal || 8) - n.hours) : null);
        return '<li><b>' + esc(n.key || '历史夜') + '</b><span>目标 ' + esc(n.target || sd.goal || 8) +
          'h，实睡 ' + esc(n.hours == null ? '未知' : n.hours + 'h') + '</span><em>缺口 ' +
          esc(gap == null ? '—' : gap + 'h') + '</em></li>';
      }).join('');
      body = '<section><h3>原始睡眠记录</h3><ul class="jd-audit-rows">' +
        (rows || '<li><span>还没有个人睡眠记录</span><em>未知</em></li>') + '</ul></section>' +
        '<section><h3>计算</h3><p>从最近一夜向前累计缺口，遇到达到睡眠目标的夜晚即清零。</p>' +
        '<p class="jd-audit-result">当前滚动债务：<b>' + esc(sd.value == null ? '未知' : sd.value + 'h') + '</b></p></section>';
    } else if (kind === 'caffeine') {
      title = '天亮咖啡因是怎么算的';
      var cd = d.caffeine || { doses: [] };
      var rows = (cd.doses || []).map(function (x) {
        return '<li><b>' + esc(x.at || '未知时间') + '</b><span>摄入 ' + esc(x.mg) +
          'mg</span><em>' + (x.eventId ? '记录 ' + esc(x.eventId) : '模拟覆盖值') + '</em></li>';
      }).join('');
      body = '<section><h3>原始咖啡因记录</h3><ul class="jd-audit-rows">' +
        (rows || '<li><span>没有咖啡因摄入记录</span><em>0mg</em></li>') + '</ul></section>' +
        '<section><h3>计算</h3><p>每笔摄入从饮用时刻起按半衰期衰减并在天亮时相加。</p>' +
        '<p class="jd-audit-result">半衰期：<b>' + esc(cd.halfLifeH || 5) + 'h</b> · 天亮残留：<b>' +
        esc(cd.valueMgAtDawn == null ? '未知' : cd.valueMgAtDawn + 'mg') + '</b></p></section>';
    } else if (kind === 'subjective') {
      title = '自我状态怎么影响裁决';
      var su = d.subjective || {};
      body = '<section><h3>你自己的感觉</h3><p class="jd-audit-result">最近自评：<b>' +
        esc(su.rating == null ? '未记录' : su.rating + '/5') + '</b></p>' +
        '<p>记录时间：' + esc(su.recordedAt || '未知') + '</p></section>' +
        '<section><h3>规则含义</h3><p>自评 2/5 及以下会被视为明确的一线风险证据；3/5 进入留神。' +
        '主观感受与节律模型是两条独立证据，不相加折成伪精确总分。</p></section>';
    } else {
      title = '节律模型给出了什么';
      var ci = d.circadian || {};
      var map = { alert: '清醒', ok: '一般', sleepy: '偏困', 'very-sleepy': '很困', unknown: '未知' };
      body = '<section><h3>模型状态</h3><p class="jd-audit-result">当前区间：<b>' +
        esc(map[ci.band] || ci.band || '未知') + '</b></p>' +
        (ci.estimate != null ? '<p>困倦量表估算：' + esc(ci.estimate) + '</p>' : '') +
        '<p>该值按睡眠段、时型和时间段估算，是模型判断，不是生理测量。</p></section>' +
        '<section><h3>它如何参与裁决</h3><p>偏困进入留神，很困会触发停止；它不会覆盖你的主观危险状态。</p></section>';
    }
    var rules = (decision.triggeredRules || []).map(function (r) {
      return '<li><b>' + esc(r.ruleId) + '</b> ' + esc(r.reason) + '</li>';
    }).join('');

    var passportHtml = '';
    var ep = EP();
    if (ep && ep.build) {
      var passport = ep.build(nightCase, decision);
      var item = passport.items[kind];
      if (item) {
        var kindLabel = (ep.KINDS[item.kind] || {}).short || item.kindLabel;
        var fields = [
          ['数据性质', item.nature],
          ['数据来源', item.source],
          ['计算模型', item.model],
          ['计算方式', item.method],
          ['政策依据', item.policy],
          ['可信级别', item.confidence],
          ['科学边界', item.boundary]
        ];
        var rowsHtml = fields.map(function (f) {
          return '<div class="jd-passport-row"><span>' + esc(f[0]) + '</span><p>' + esc(f[1]) + '</p></div>';
        }).join('');
        passportHtml = '<section class="jd-passport"><h3>这个数值的证据护照' +
          '<em class="jd-passport-kind">' + esc(kindLabel) + '</em></h3>' +
          '<p class="jd-passport-head">合成演示档案 · ' + esc(passport.nightKey) +
          ' · 版本 ' + esc(passport.version) + '</p>' + rowsHtml + '</section>';
      }
    }

    return '<div class="jd-value-audit"><span class="nx-eyebrow">VALUE-LEVEL PROVENANCE</span><h2>' +
      esc(title) + '</h2>' + body + '<section><h3>对最终裁决的影响</h3><ul class="jd-audit-rows">' +
      rules + '</ul><p>最终结果：<b>' + esc(VERDICT_COPY[decision.verdict].title) + '</b></p></section>' +
      passportHtml +
      '<div class="jd-audit-links"><button type="button" data-jd-tool-go="sleeplog" data-jd-tool-night="' + esc(nightCase.nightKey || '') + '">查看入睡三段</button>' +
      '<button type="button" data-jd-tool-go="debt" data-jd-tool-night="' + esc(nightCase.nightKey || '') + '">打开睡眠账</button>' +
      '<button type="button" data-jd-tool-go="feed" data-jd-tool-night="' + esc(nightCase.nightKey || '') + '">查看咖啡因</button>' +
      '<button type="button" data-jd-tool-go="alert" data-jd-tool-night="' + esc(nightCase.nightKey || '') + '">打开清醒度</button></div></div>';
  }

  function openValueAudit(kind, source) {
    var bundle = source === 'real' ? state.realResult : state.labResult;
    if (!bundle || !bundle.nightCase) return;
    U.openModal(auditValueHtml(kind, bundle.nightCase, bundle.decision), function (root) {
      [].forEach.call(root.querySelectorAll('[data-jd-tool-go]'), function (btn) {
        btn.addEventListener('click', function () {
          U.closeModal();
          openToolTarget(btn.getAttribute('data-jd-tool-go'),
            btn.getAttribute('data-jd-tool-night'), jumpContextFrom(bundle, source));
        });
      });
    });
  }

  /** 从跨工具跳转返回时恢复原裁决来源场景（不清空其他状态）。 */
  function restoreFrom(ctx) {
    if (!ctx) return;
    if (ctx.demoId) state.demoId = ctx.demoId;
    if (ctx.source === 'lab') state.labResult = null;
  }

  var CONTROL_META = {
    sleepHours: { label: '昨夜睡眠', unit: 'h', models: '睡眠债 debt.rolling.v1 → 节律 circadian.at.v1 → 综合状态 forecast.judge.v1 → 计划裁决 night-decision/0.1' },
    alertness: { label: '当前自评', unit: '/5', models: '综合状态 forecast.judge.v1 → 计划裁决 night-decision/0.1' },
    caffeineMg: { label: '咖啡因', unit: 'mg', models: '天亮残留 caffeine.residualAt.v1 → 综合状态 forecast.judge.v1 → 计划裁决 night-decision/0.1' },
    plannedMinutes: { label: '原计划', unit: '分钟', models: '任务时限可行性 → 计划裁决 night-decision/0.1' },
    minimumMinutes: { label: '最低交付', unit: '分钟', models: '任务时限可行性 ND-P03 / 缩减 ND-P02 → 计划裁决 night-decision/0.1' },
    safetySensitive: { label: '安全敏感', unit: '', models: '安全规则 ND-S01 → 计划裁决 night-decision/0.1' }
  };
  var METRIC_LABEL = {
    sleepDebt: '滚动睡眠债', caffeineMgAtDawn: '天亮咖啡因残留',
    selfAlertness: '夜间自评', circadianBand: '节律区间', stateVerdict: '综合个人状态'
  };

  function fmtControlValue(key, v) {
    if (key === 'safetySensitive') return v ? '开' : '关';
    if (v == null || v === '') return '未记';
    if (key === 'alertness' && Number(v) === 0) return '未记';
    return String(v);
  }

  function fmtMetric(k, v) {
    if (v == null) return '未知';
    if (k === 'sleepDebt') return v + 'h';
    if (k === 'caffeineMgAtDawn') return Math.round(v) + 'mg';
    if (k === 'selfAlertness') return v + '/5';
    return String(v);
  }

  /** 取一次沙盒重算的快照，用于改变前后对照。 */
  function labSnapshot(bundle, controls) {
    if (!bundle || !bundle.decision) return null;
    var c = bundle.nightCase || {}, d = bundle.decision;
    var ev = c.evidence || {}, dt = ev.details || {}, sig = (c.state && c.state.signals) || {};
    var plans = {}, pd = d.plans || {};
    Object.keys(PLAN_COPY).forEach(function (id) {
      plans[id] = pd[id] ? pd[id].status : null;
    });
    return {
      verdict: d.verdict || null,
      rules: (d.triggeredRules || []).map(function (r) { return r.ruleId; }),
      plans: plans,
      metrics: {
        sleepDebt: dt.sleepDebt && dt.sleepDebt.value != null ? dt.sleepDebt.value : sig.rollingDebtHours,
        caffeineMgAtDawn: dt.caffeine && dt.caffeine.valueMgAtDawn != null ? dt.caffeine.valueMgAtDawn : sig.caffeineAtDawnMg,
        selfAlertness: dt.subjective && dt.subjective.rating != null ? dt.subjective.rating : sig.selfAlertness,
        circadianBand: dt.circadian && dt.circadian.band ? dt.circadian.band : null,
        stateVerdict: sig.stateVerdict || null
      },
      controls: controls ? Object.assign({}, controls) : null
    };
  }

  /** 工作包四：一次拖动显示旧值→新值、重算模型、中间数值、规则、三方案、verdict 变化。 */
  function labDiffHtml(prev, cur, change) {
    if (!prev || !cur || !change) return '';
    var meta = CONTROL_META[change.key] || { label: change.key, unit: '', models: '相关模型' };
    var rows = [];
    rows.push('<div class="jd-diff-row"><span>改变的输入</span><p><b>' + esc(meta.label) +
      '</b>：' + esc(change.from) + esc(meta.unit) + ' → <b>' + esc(change.to) + esc(meta.unit) + '</b></p></div>');
    rows.push('<div class="jd-diff-row"><span>重新计算的模型</span><p>' + esc(meta.models) + '</p></div>');

    var metricChanges = [];
    Object.keys(METRIC_LABEL).forEach(function (k) {
      if (prev.metrics[k] !== cur.metrics[k]) {
        metricChanges.push('<li><b>' + esc(METRIC_LABEL[k]) + '</b><span>' +
          esc(fmtMetric(k, prev.metrics[k])) + ' → ' + esc(fmtMetric(k, cur.metrics[k])) + '</span></li>');
      }
    });
    rows.push('<div class="jd-diff-row"><span>中间数值变化</span>' +
      (metricChanges.length ? '<ul class="jd-audit-rows">' + metricChanges.join('') + '</ul>'
        : '<p>中间数值未变</p>') + '</div>');

    var addedRules = cur.rules.filter(function (r) { return prev.rules.indexOf(r) < 0; });
    var goneRules = prev.rules.filter(function (r) { return cur.rules.indexOf(r) < 0; });
    rows.push('<div class="jd-diff-row"><span>触发规则变化</span><p>' +
      (addedRules.length ? '新增 ' + esc(addedRules.join('、')) : '无新增') +
      '；' + (goneRules.length ? '移除 ' + esc(goneRules.join('、')) : '无移除') + '</p></div>');

    var planChanges = [];
    Object.keys(PLAN_COPY).forEach(function (id) {
      if (prev.plans[id] !== cur.plans[id]) {
        planChanges.push('<li><b>' + esc(PLAN_COPY[id]) + '</b><span>' +
          esc(PLAN_STATUS_COPY[prev.plans[id]] || prev.plans[id] || '—') + ' → ' +
          esc(PLAN_STATUS_COPY[cur.plans[id]] || cur.plans[id] || '—') + '</span></li>');
      }
    });
    rows.push('<div class="jd-diff-row"><span>三套方案变化</span>' +
      (planChanges.length ? '<ul class="jd-audit-rows">' + planChanges.join('') + '</ul>'
        : '<p>三套方案状态未变</p>') + '</div>');

    var verdictText = prev.verdict === cur.verdict
      ? '仍为 <b>' + esc((VERDICT_COPY[cur.verdict] || {}).title || cur.verdict) + '</b>'
      : '<b>' + esc((VERDICT_COPY[prev.verdict] || {}).title || prev.verdict) + '</b> → <b>' +
        esc((VERDICT_COPY[cur.verdict] || {}).title || cur.verdict) + '</b>';
    rows.push('<div class="jd-diff-row"><span>最终裁决</span><p>' + verdictText +
      '；依据：' + esc(cur.rules.length ? cur.rules.join('、') : '无额外规则') + '</p></div>');

    return '<section class="jd-lab-diff"><div class="jd-lab-diff-head"><span class="nx-eyebrow">BEFORE / AFTER</span>' +
      '<h3>这次改变带来了什么</h3><p>每一次调节都现场重算，展示变化链路，不是先写结论再补解释。</p></div>' +
      rows.join('') + '</section>';
  }

  /** 反事实候选翻转：与沙盒同源重算，只报告已测试候选中找到的首个改善。 */
  function counterfactualHtml(fixture, bundle, controls) {
    var cf = CF(), C = NC();
    if (!cf || !C || !cf.analyze) return '';
    var report;
    try {
      report = cf.analyze({
        baseline: bundle.decision,
        controls: controls,
        tasks: fixture.tasks,
        evaluate: function (overrides, tasks) {
          return C.forNight(fixture.nightKey, {
            at: fixture.at, tasks: tasks,
            overrides: Object.assign({}, fixture.overrides, overrides)
          }).decision;
        }
      });
    } catch (err) {
      return '<section class="jd-cf"><span class="nx-eyebrow">COUNTERFACTUAL</span>' +
        '<h3>反事实：哪些现实干预会翻转裁决</h3><p>' + esc(err.message) + '</p></section>';
    }
    var rows = report.steps.map(function (s) {
      var tag = s.improved ? '翻转' :
        (s.key === 'safetySensitive' ? '风险方向' :
          (s.key === 'evidence_gap' ? '证据缺口' : (s.key === 'none' ? '未找到' : '不足以翻转')));
      var cls = s.improved ? 'on' : (s.key === 'safetySensitive' ? 'risk' : '');
      return '<li class="' + cls + '"><span>' + esc(s.label) + '</span>' +
        '<b>' + esc(cf.label(s.verdict)) + '</b><em>' + tag + '</em></li>';
    }).join('');
    var head = report.firstFlip
      ? '已测试候选中最先找到的翻转：<b>' + esc(report.firstFlip.label) + '</b> → ' +
        esc(cf.label(report.firstFlip.verdict)) + '（' +
        esc((VERDICT_COPY[report.baseline.verdict] || {}).title || report.baseline.verdict) +
        ' → ' + esc((VERDICT_COPY[report.firstFlip.verdict] || {}).title || report.firstFlip.verdict) + '）'
      : (report.evidenceLimited
        ? '证据不足：先记录真实睡眠或自评，不能靠一个假设值伪造通过。'
        : '在已测试的现实干预中，当前没有找到可以翻转裁决的候选。');
    return '<section class="jd-cf"><div class="jd-cf-head"><span class="nx-eyebrow">COUNTERFACTUAL · TESTED CANDIDATES</span>' +
      '<h3>哪些现实干预，会让裁决发生变化？</h3>' +
      '<p>' + head + '</p></div><ul class="jd-cf-rows">' + rows + '</ul>' +
      '<p class="jd-cf-note">以上每一步都由同一裁决引擎按真实输入重算，不是预设答案；' +
      '这里只报告已枚举候选中找到的结果，不声称是数学意义上的全局最小；' +
      '补录自评属于补充证据，不会被包装成改善条件；安全敏感开关只展示风险升级。</p></section>';
  }

  function labHTML(base) {
    var C = NC();
    if (!C || !C.forNight) return '';
    var preset = selectedDemo();
    var bundle, decision;
    try {
      var fixture = demoFixture(preset);
      bundle = C.forNight(fixture.nightKey, {
        at: fixture.at, tasks: fixture.tasks, overrides: fixture.overrides
      });
      decision = bundle.decision;
    } catch (err) {
      return '<section class="nx-panel jd-lab"><h2>夜间裁决引擎</h2><p>' + esc(err.message) + '</p></section>';
    }
    var prevSnapshot = state.labPrev;
    var change = state.lastChange;
    state.labResult = bundle;
    var c = VERDICT_COPY[decision.verdict] || VERDICT_COPY.insufficient_data;
    var controls = demoControlValues(preset, bundle);
    state.labPrev = labSnapshot(bundle, controls);
    var diffHtml = labDiffHtml(prevSnapshot, state.labPrev, change);
    var tabs = PLAN_DEMOS.map(function (p) {
      return '<button type="button" data-jd-demo="' + esc(p.id) + '"' +
        (p.id === preset.id ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' +
        esc(p.name) + '</button>';
    }).join('');
    var plans = Object.keys(PLAN_COPY).map(function (id) { return labPlanCard(id, decision.plans[id]); }).join('');
    var rules = decision.triggeredRules.map(function (r) {
      return '<span class="jd-lab-rule"><b>' + esc(r.ruleId) + '</b>' + esc(r.reason) + '</span>';
    }).join('');
    return '<section class="nx-panel jd-lab" aria-labelledby="jd-lab-title">' +
      '<div class="jd-lab-head"><div><span class="nx-eyebrow">NIGHT DECISION ENGINE · 0.1</span>' +
      '<h2 id="jd-lab-title">今晚这份计划，能不能通过？</h2>' +
      '<p>来自林默·合成演示账号的真实历史事件；点一种夜晚，看硬规则如何改变结论。</p></div>' +
      '<span class="jd-lab-policy">' + esc(decision.policyVersion) + '</span></div>' +
      '<div class="jd-lab-tabs" role="tablist" aria-label="裁决演示场景">' + tabs + '</div>' +
      '<p class="jd-lab-blurb">' + esc(preset.blurb) + '</p>' +
      '<div class="jd-lab-tuning" aria-label="动态变量实验">' +
      '<label><span>昨夜睡眠 <b>' + esc(controls.sleepHours) + 'h</b></span><input type="range" min="0" max="9" step="0.5" value="' + esc(controls.sleepHours) + '" data-jd-demo-control="sleepHours"></label>' +
      '<label><span>当前自评 <b>' + (controls.alertness ? esc(controls.alertness) + '/5' : '未记') + '</b></span><input type="range" min="0" max="5" step="1" value="' + esc(controls.alertness) + '" data-jd-demo-control="alertness"></label>' +
      '<label><span>咖啡因 <b>' + esc(controls.caffeineMg) + 'mg</b></span><input type="range" min="0" max="400" step="20" value="' + esc(controls.caffeineMg) + '" data-jd-demo-control="caffeineMg"></label>' +
      '<label><span>原计划 <b>' + esc(controls.plannedMinutes) + '分钟</b></span><input type="range" min="20" max="180" step="10" value="' + esc(controls.plannedMinutes) + '" data-jd-demo-control="plannedMinutes"></label>' +
      '<label><span>最低交付 <b>' + esc(controls.minimumMinutes) + '分钟</b></span><input type="range" min="5" max="180" step="5" value="' + esc(controls.minimumMinutes) + '" data-jd-demo-control="minimumMinutes"></label>' +
      '<label class="jd-lab-safety"><input type="checkbox" data-jd-demo-control="safetySensitive"' + (controls.safetySensitive ? ' checked' : '') + '><span>安全敏感任务</span></label>' +
      '</div>' +
      '<p class="jd-lab-source">账号：' + esc(bundle.nightCase.sourceAccount || '林默·合成演示') +
      ' · 夜晚：' + esc(bundle.nightCase.nightKey || '无记录') +
      ' · 决策时刻：' + esc(hhmm(bundle.nightCase.input.now)) + '</p>' +
      '<div class="jd-lab-stage" data-verdict="' + esc(decision.verdict) + '">' +
      '<div class="jd-lab-verdict"><span>' + esc(c.code) + '</span><strong>' + esc(c.title) + '</strong>' +
      '<p>' + esc(c.note) + '</p><b>' + esc(c.action) + ' →</b></div>' +
      '<div class="jd-lab-plans">' + plans + '</div></div>' +
      '<div class="jd-lab-rules"><div><span class="nx-eyebrow">WHY / TRIGGERED RULES</span>' + rules + '</div>' +
      '<div><code>' + esc(decision.decisionId) + ' · ' +
      esc((decision.stateReasonKeys || []).join(' / ') || 'no-state-reason') + '</code>' +
      '<p>' + esc(decision.humanBoundary) + '</p></div></div>' +
      diffHtml +
      counterfactualHtml(fixture, bundle, controls) +
      valueChipsHtml(bundle.nightCase, decision, 'demo') +
      auditHtml(bundle.nightCase, decision, '查看完整归因与计算方法', false, 'lab') + '</section>';
  }

  function paintLab(base) {
    if (!el.lab) return;
    el.lab.innerHTML = labHTML(base);
  }

  function datetimeLocalValue(d) {
    var x = d instanceof Date ? d : new Date(d);
    if (isNaN(x.getTime())) return '';
    return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()) + 'T' +
      pad2(x.getHours()) + ':' + pad2(x.getMinutes());
  }

  function restoreLatestReal(base) {
    var C = NC();
    if (!C || state.realResult || !base || !base.key) return;
    var list = C.decisionsOf(base.key);
    if (!list.length) return;
    var ev = list[0], x = ev.extra || {};
    var savedTasks = x.tasks || [];
    var task = savedTasks[0] || null;
    if (task) {
      state.realPlan.todoId = task.sourceTodoId || '';
      state.realPlan.title = task.title || '';
      state.realPlan.plannedMinutes = task.plannedMinutes || 60;
      state.realPlan.minimumMinutes = task.minimumMinutes || 20;
      state.realPlan.deadline = datetimeLocalValue(task.deadline);
      state.realPlan.safetySensitive = !!task.safetySensitive;
      state.realPlan.movable = task.movable !== false;
      state.realPlan.cognitiveDemand = task.cognitiveDemand || 'medium';
    }
    state.realPlan.queue = savedTasks.slice(1).map(function (saved) {
      return Object.assign({}, saved, {
        deadlineLocal: datetimeLocalValue(saved.deadline)
      });
    });
    state.realResult = {
      nightCase: { nightKey: x.nightKey, evidence: x.evidence || {}, plan: { tasks: x.tasks || [] } },
      decision: {
        verdict: x.verdict, primaryAction: x.primaryAction,
        triggeredRules: x.triggeredRules || [], stateReasonKeys: x.stateReasonKeys || [],
        plans: x.plans || {}, taskDispositions: x.taskDispositions || [],
        evidenceQuality: x.evidenceQuality || null, evidenceWarning: x.evidenceWarning || null,
        feasibility: x.feasibility || null,
        humanBoundary: '这是行为安排与产品策略辅助，不是医疗诊断，也不保证高风险活动安全。'
      },
      savedEventId: ev.id,
      chosen: x.selectedPlan || null,
      outcome: x.outcome || null
    };
    state.realSavedId = ev.id;
  }

  function realVerdictHtml(real) {
    if (!real) return '';
    var d = real.decision, c = VERDICT_COPY[d.verdict] || VERDICT_COPY.insufficient_data;
    var plans = Object.keys(PLAN_COPY).map(function (id) {
      if (!d.plans || !d.plans[id]) {
        return '<div class="jd-lab-plan" data-status="requires_change"><span>' + esc(PLAN_COPY[id]) + '</span><b>—</b><em>待计算</em></div>';
      }
      var p = d.plans[id];
      return '<button type="button" class="jd-lab-plan jd-real-plan' +
        (real.chosen === id ? ' chosen' : '') + '" data-jd-pick-plan="' + esc(id) + '" data-status="' + esc(p.status) + '">' +
        '<span>' + esc(PLAN_COPY[id]) + '</span><b>' + esc(p.minutes) + '<small> 分钟</small></b>' +
        '<em>' + (real.chosen === id ? '已采用' : esc(PLAN_STATUS_COPY[p.status] || p.status)) + '</em></button>';
    }).join('');
    var reasons = (d.triggeredRules || []).map(function (r) {
      return '<span class="jd-lab-rule">' + esc(r.reason) + '</span>';
    }).join('');
    var saved = real.savedEventId
      ? '已写入统一事件账' + (real.chosen ? ' · 已采用 ' + esc(PLAN_COPY[real.chosen]) : '')
      : '';
    var dispositionById = {};
    (d.taskDispositions || []).forEach(function (row) { dispositionById[row.taskId] = row.disposition; });
    var realTasks = (real.nightCase && real.nightCase.plan && real.nightCase.plan.tasks) || [];
    var taskRows = realTasks.map(function (task) {
      var disposition = dispositionById[task.taskId] || '';
      return '<li><span>' + esc(task.title) + '</span><b>' +
        esc(TASK_DISPOSITION_COPY[disposition] || disposition || '待结算') + '</b><small>' +
        esc(task.plannedMinutes) + ' / ' + esc(task.minimumMinutes) + ' 分钟</small></li>';
    }).join('');
    var quality = d.evidenceQuality
      ? '<div class="jd-real-quality"><span>判断依据是否充分</span><b>' +
        esc(EVIDENCE_QUALITY_COPY[d.evidenceQuality] || d.evidenceQuality) + '</b>' +
        (d.evidenceWarning ? '<p>' + esc(d.evidenceWarning) + '</p>' : '') + '</div>'
      : '';
    var outcome = real.outcome || {};
    var outcomeForm = real.savedEventId
      ? '<div class="jd-real-outcome"><div class="jd-real-outcome-head"><b>结果回流</b><span>实际停止与次日状态会写回同一条裁决</span></div>' +
        '<div class="jd-real-outcome-grid"><label><span>实际停止</span><input id="jd-real-stop" type="datetime-local" value="' +
        esc(outcome.actualStopAt ? datetimeLocalValue(outcome.actualStopAt) : '') + '"></label>' +
        '<label><span>次日状态 1–5</span><input id="jd-real-next" type="number" min="1" max="5" value="' +
        esc(outcome.nextDayRating == null ? '' : outcome.nextDayRating) + '" placeholder="1 很差，5 很好"></label>' +
        '<label class="jd-real-outcome-note"><span>备注</span><input id="jd-real-out-note" maxlength="200" value="' +
        esc(outcome.note || '') + '" placeholder="实际提前结束 / 仍然熬到天亮"></label>' +
        '<button class="nx-btn ghost" type="button" id="jd-real-outcome-save">记录实际结果</button></div></div>'
      : '';
    return '<div class="jd-real-output" data-verdict="' + esc(d.verdict) + '">' +
      '<div class="jd-lab-stage" data-verdict="' + esc(d.verdict) + '">' +
      '<div class="jd-lab-verdict"><span>我的今晚计划</span><strong>' + esc(c.title) + '</strong>' +
      '<p>' + esc(c.note) + '</p><b>' + esc(c.action) + ' →</b></div>' +
      '<div class="jd-lab-plans">' + plans + '</div></div>' +
      '<div class="jd-lab-rules"><div><span class="nx-eyebrow">为什么这样建议</span>' + reasons + '</div>' +
      '<p class="jd-real-saved">' + saved + '</p></div></div>' +
      quality +
      (taskRows ? '<div class="jd-real-task-results"><span class="nx-eyebrow">每项任务怎么处理</span><ul>' +
        taskRows + '</ul></div>' : '') +
      valueChipsHtml(real.nightCase, d, 'real') +
      auditHtml(real.nightCase, d, '查看真实归因与工具联动', true, 'real') + outcomeForm;
  }

  function realCaseHTML(base) {
    var C = NC();
    if (!C) return '';
    var now = base && base.now instanceof Date ? base.now : new Date();
    if (!state.realPlan.deadline) state.realPlan.deadline = datetimeLocalValue(new Date(now.getTime() + 60 * 60000));
    restoreLatestReal(base);
    var todos = [];
    var caseNow = null;
    try { todos = C.todos(); } catch (e) { todos = []; }
    try { caseNow = C.assemble(); } catch (e) { caseNow = null; }
    var ev = caseNow ? caseNow.evidence : { sleepNights: 0, caffeineDoseCount: 0, selfRating: null };
    var options = '<option value="">手工输入今晚任务</option>' + todos.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (t.id === state.realPlan.todoId ? ' selected' : '') + '>' +
        esc(t.title) + ' · 预计 ' + esc(t.estimate) + ' 分钟</option>';
    }).join('');
    var p = state.realPlan;
    var queueHtml = (p.queue || []).map(function (task, index) {
      var deadline = task.deadlineLocal || datetimeLocalValue(task.deadline);
      return '<li data-real-task-index="' + index + '"><div><b>' + esc(task.title) + '</b>' +
        '<span>原计划 ' + esc(task.plannedMinutes) + ' 分钟 · 最低 ' + esc(task.minimumMinutes) +
        ' 分钟 · 截止 ' + esc(deadline || '—') +
        (task.safetySensitive ? ' · 安全敏感' : '') + '</span></div>' +
        '<button type="button" data-jd-real-remove="' + index + '" aria-label="移除这项任务">移除</button></li>';
    }).join('');
    return '<section class="nx-panel jd-real" aria-labelledby="jd-real-title">' +
      '<div class="jd-real-head"><div><span class="nx-eyebrow">我的今晚计划</span>' +
      '<h2 id="jd-real-title">用我的真实状态，审查今晚计划</h2>' +
      '<p>状态来自当前事件账；任务来自现有待办或你在这里填写。结果只写回同一本账。</p></div>' +
      '<div class="jd-real-facts"><span>睡眠 ' + esc(ev.sleepNights || 0) + ' 夜</span>' +
      '<span>咖啡因 ' + esc(ev.caffeineDoseCount || 0) + ' 笔</span>' +
      '<span>自评 ' + (ev.selfRating == null ? '未记' : esc(ev.selfRating) + '/5') + '</span></div></div>' +
      '<div class="jd-real-form">' +
      '<label><span>从待办选择</span><select id="jd-real-todo">' + options + '</select></label>' +
      '<label><span>今晚任务</span><input id="jd-real-title" type="text" maxlength="60" value="' + esc(p.title) + '" placeholder="例如：提交论文初稿"></label>' +
      '<label><span>原计划分钟</span><input id="jd-real-planned" type="number" min="1" max="720" value="' + esc(p.plannedMinutes) + '"></label>' +
      '<label><span>最低交付分钟</span><input id="jd-real-minimum" type="number" min="1" max="720" value="' + esc(p.minimumMinutes) + '"></label>' +
      '<label><span>截止时刻</span><input id="jd-real-deadline" type="datetime-local" value="' + esc(p.deadline) + '"></label>' +
      '<label><span>认知负荷</span><select id="jd-real-load"><option value="low"' + (p.cognitiveDemand === 'low' ? ' selected' : '') + '>低</option><option value="medium"' + (p.cognitiveDemand === 'medium' ? ' selected' : '') + '>中</option><option value="high"' + (p.cognitiveDemand === 'high' ? ' selected' : '') + '>高</option></select></label>' +
      '<label class="jd-real-check"><input id="jd-real-safety" type="checkbox"' + (p.safetySensitive ? ' checked' : '') + '><span>安全敏感任务（驾驶、机械、不可逆高风险）</span></label>' +
      '<label class="jd-real-check"><input id="jd-real-movable" type="checkbox"' + (p.movable !== false ? ' checked' : '') + '><span>可以缩短或顺延</span></label>' +
      '<div class="jd-real-form-actions"><button class="nx-btn ghost" id="jd-real-add-task" type="button">＋ 把当前任务加入今晚清单</button>' +
      '<button class="nx-btn solid jd-real-run" id="jd-real-run" type="button">用真实数据审查并记账 →</button></div>' +
      '</div>' +
      (queueHtml ? '<div class="jd-real-queue"><span class="nx-eyebrow">今晚清单 · ' + (p.queue || []).length +
        ' 项</span><ul>' + queueHtml + '</ul><p>下方表单是当前任务；加入清单后可继续填第二项。审查时会把清单和当前任务合并计算。</p></div>' : '') +
      '<div class="jd-real-error" id="jd-real-error">' + esc(state.realError || '') + '</div>' +
      realVerdictHtml(state.realResult) + '</section>';
  }

  function paintSingleHero(real) {
    var verdict = document.getElementById('jd-main-verdict');
    var reason = document.getElementById('jd-main-reason');
    var next = document.getElementById('jd-main-next');
    if (!verdict || !reason || !next) return;
    if (!real || !real.decision) {
      verdict.textContent = '先填写今晚计划';
      reason.textContent = '写下最想完成的一件事和截止时间。';
      next.textContent = '判断只使用你自己的记录，最后由你决定怎么做。';
      return;
    }
    var d = real.decision;
    var title = {
      approved: '按原计划可以做',
      approved_with_cut: '只保留最低交付',
      denied: '原计划先停下',
      safety_stop: '安全任务立即停止',
      insufficient_data: '先补最少记录'
    }[d.verdict] || (VERDICT_COPY[d.verdict] || {}).title || d.verdict;
    var note = (VERDICT_COPY[d.verdict] || {}).note || d.humanBoundary || '';
    verdict.textContent = title;
    reason.textContent = note;
    if (real.chosen) {
      next.textContent = '你已选择「' + (PLAN_COPY[real.chosen] || real.chosen) +
        '」。实际停下或结束后，再回来记录结果。';
    } else {
      next.textContent = '在下方选择你准备采用的方案，系统只把它记作你的选择，不会替你拍板。';
    }
  }

  function paintRealCase(base) {
    if (!el.realCase) return;
    el.realCase.innerHTML = realCaseHTML(base);
    paintSingleHero(state.realResult);
  }

  function readRealPlanForm() {
    state.realPlan.todoId = document.getElementById('jd-real-todo').value;
    state.realPlan.title = document.getElementById('jd-real-title').value;
    state.realPlan.plannedMinutes = document.getElementById('jd-real-planned').value;
    state.realPlan.minimumMinutes = document.getElementById('jd-real-minimum').value;
    state.realPlan.deadline = document.getElementById('jd-real-deadline').value;
    state.realPlan.safetySensitive = document.getElementById('jd-real-safety').checked;
    state.realPlan.movable = document.getElementById('jd-real-movable').checked;
    state.realPlan.cognitiveDemand = document.getElementById('jd-real-load').value;
  }

  function currentRealTask() {
    var C = NC();
    if (!C || !C.makeTask) throw new Error('NightCase 组装器尚未加载');
    return C.makeTask({
      sourceTodoId: state.realPlan.todoId || null,
      title: state.realPlan.title,
      plannedMinutes: state.realPlan.plannedMinutes,
      minimumMinutes: state.realPlan.minimumMinutes,
      deadline: state.realPlan.deadline,
      safetySensitive: state.realPlan.safetySensitive,
      movable: state.realPlan.movable,
      cognitiveDemand: state.realPlan.cognitiveDemand
    });
  }

  function queueHasTask(task) {
    return (state.realPlan.queue || []).some(function (saved) {
      if (task.sourceTodoId && saved.sourceTodoId === task.sourceTodoId) return true;
      return saved.taskId && saved.taskId === task.taskId;
    });
  }

  function addRealTaskToQueue() {
    try {
      readRealPlanForm();
      var task = currentRealTask();
      if (queueHasTask(task)) throw new Error('这项任务已经在今晚清单里');
      if (!Array.isArray(state.realPlan.queue)) state.realPlan.queue = [];
      state.realPlan.queue.push(task);
      state.realPlan.todoId = '';
      state.realPlan.title = '';
      state.realPlan.plannedMinutes = 25;
      state.realPlan.minimumMinutes = 20;
      state.realPlan.safetySensitive = false;
      state.realPlan.movable = true;
      state.realPlan.cognitiveDemand = 'medium';
      state.realError = '';
      state.flash = '已加入今晚清单：' + task.title + '。可以继续填写下一项。';
    } catch (err) {
      state.realError = err.message;
      state.flash = err.message;
    }
    paint();
  }

  function removeRealTaskFromQueue(index) {
    if (!Array.isArray(state.realPlan.queue)) return;
    state.realPlan.queue.splice(index, 1);
    state.realError = '';
    paint();
  }

  function runRealPlan() {
    try {
      readRealPlanForm();
      var C = NC();
      if (!C) throw new Error('NightCase 组装器尚未加载');
      var tasks = (state.realPlan.queue || []).slice();
      if (String(state.realPlan.title || '').trim()) {
        var task = currentRealTask();
        if (queueHasTask(task)) throw new Error('当前任务已经在今晚清单里，请从清单移除后再修改');
        tasks.push(task);
      }
      if (!tasks.length) throw new Error('先填写一项任务，或把待办加入今晚清单');
      var bundle = C.evaluatePlan(tasks);
      var saved = C.saveDecision(bundle);
      bundle.savedEventId = saved.id;
      bundle.chosen = null;
      bundle.outcome = null;
      state.realResult = bundle;
      state.realSavedId = saved.id;
      state.realError = '';
      state.flash = tasks.length + ' 项任务已合并裁决并写入事件账';
    } catch (err) {
      state.realError = err.message;
      state.flash = err.message;
    }
    paint();
  }

  function chooseRealPlan(planId) {
    try {
      if (!state.realSavedId) throw new Error('先审查一次真实计划');
      NC().choosePlan(state.realSavedId, planId);
      if (state.realResult) state.realResult.chosen = planId;
      state.realError = '';
      state.flash = '已记录采用方案：' + PLAN_COPY[planId];
    } catch (err) {
      state.realError = err.message;
      state.flash = err.message;
    }
    paint();
  }

  function saveRealOutcome() {
    try {
      if (!state.realSavedId) throw new Error('没有可回填的裁决');
      var stopEl = document.getElementById('jd-real-stop');
      var nextEl = document.getElementById('jd-real-next');
      var noteEl = document.getElementById('jd-real-out-note');
      var updated = NC().recordOutcome(state.realSavedId, {
        actualStopAt: stopEl && stopEl.value ? stopEl.value : null,
        nextDayRating: nextEl && nextEl.value ? nextEl.value : null,
        note: noteEl ? noteEl.value : ''
      });
      if (state.realResult) state.realResult.outcome = updated.extra.outcome;
      state.realError = '';
      state.flash = '实际结果已写回裁决记录';
    } catch (err) {
      state.realError = err.message;
      state.flash = err.message;
    }
    paint();
  }

  function shell() {
    return '<div class="nx-metric theme-jd">' +
      '<article class="nx-metric-hero jd-hero jd-single-hero">' +
      '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-jd-back>← 工具箱</button>' +
      '<span class="nx-eyebrow">今晚只回答一个问题</span><h2>这份计划能不能继续</h2>' +
      '<p>先写下你今晚最想完成的事。系统会把你真实的睡眠、咖啡因、清醒感和截止时间放在一起，只给一个最终建议。</p>' +
      '<div class="nx-metric-actions"><button type="button" data-jd-scroll="jd-basis">查看判断依据</button>' +
      '<button type="button" data-jd-scroll="jd-tomorrow">明天第一件事</button>' +
      '<button type="button" data-jd-research>研究工作台</button>' +
      '<button type="button" data-jd-cases>我的夜晚记录</button></div></div>' +
      '<div class="nx-mh-big jd-big jd-single-answer"><span class="jd-kicker">最终建议</span>' +
      '<b id="jd-main-verdict">先填写今晚计划</b><em id="jd-main-reason">写下最想完成的一件事和截止时间。</em>' +
      '<small id="jd-main-next">判断只使用你自己的记录，最后由你决定怎么做。</small></div></article>' +
      '<article class="nx-metric-hero jd-hero" hidden>' +
      '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-jd-back>← 工具箱</button>' +
      '<span class="nx-eyebrow">TONIGHT\'S CALL</span><h2>今夜判断</h2>' +
      '<p>把睡眠债、现在的状态、咖啡因和明天的安排放在一起，只给一个建议，不替你决定。</p>' +
      '<div class="nx-metric-actions"><button type="button" data-jd-scroll="jd-basis">判断依据</button>' +
      '<button type="button" data-jd-scroll="jd-tomorrow">明天的安排</button>' +
      '<button type="button" data-jd-research>研究工作台</button>' +
      '<button type="button" data-jd-cases>我的夜晚记录</button></div></div>' +
      '<div class="nx-mh-big jd-big"><span class="jd-kicker">现在的建议</span><b id="jd-label">—</b>' +
      '<em id="jd-sub">正在看这一夜的记录</em><div class="jd-meter"><i id="jd-meter"></i></div>' +
      '<small id="jd-until">—</small></div>' +
      '<div class="nx-mh-quick"><span id="jd-now">—</span><button id="jd-sleepy" type="button">我现在很困</button>' +
      '<button type="button" data-jd-scroll="jd-tomorrow">改明天安排</button></div></article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
      '<div id="jd-real-case"></div>' +
      '<section class="nx-panel jd-callout" hidden><div class="nx-panel-head"><div><span class="nx-eyebrow">先做这一件事</span>' +
      '<h2 id="jd-action-title">—</h2><p id="jd-action-text">—</p></div>' +
      '<span class="jd-updated" id="jd-updated">—</span></div><div class="jd-actions">' +
      '<button class="nx-btn solid" id="jd-close" type="button">—</button>' +
      '<button class="nx-btn ghost" id="jd-later" type="button">还想再待一会儿</button>' +
      '<span class="jd-safe">不会强迫你，只记下你的选择</span></div>' +
      '<div class="jd-flash" id="jd-flash" role="status" aria-live="polite"></div></section>' +
      '<section class="nx-panel" hidden><div class="nx-panel-head"><div><h2>为什么是这个建议</h2>' +
      '<p>只说会影响今晚决定的事。每一条都能点开看来源。</p></div></div>' +
      '<div class="jd-reasons" id="jd-reasons"></div></section>' +
      '<section class="nx-panel" hidden><div class="nx-panel-head"><div><h2>如果你还想再待一会儿</h2>' +
      '<p id="jd-plan-sub">—</p></div><div class="jd-plan-badge"><span>建议躺下</span><b id="jd-bedtime">—</b></div></div>' +
      '<div class="jd-timeline" id="jd-timeline"></div><p class="jd-plan-note" id="jd-plan-note">—</p></section>' +
      '<div class="nx-stat-grid cols2" hidden><div class="nx-stat is-hot"><span>离天亮</span><b id="jd-dawn-stat">—</b>' +
      '<em id="jd-dawn-sub">—</em></div><div class="nx-stat"><span>连续醒着</span><b id="jd-awake-stat">—</b>' +
      '<em id="jd-awake-sub">—</em></div></div></div>' +
      '<aside class="nx-metric-rail"><section class="nx-panel" id="jd-basis"><div class="nx-panel-head"><div>' +
      '<h3>今晚的依据</h3><p>缺什么就明说，不拿猜测补位</p></div></div>' +
      '<div class="jd-basis" id="jd-basis-rows"></div><div class="jd-rate" id="jd-rate-box">' +
      '<span>你现在有多清醒？</span><div class="jd-levels" id="jd-levels">' +
      '<button type="button" data-v="1">1</button><button type="button" data-v="2">2</button>' +
      '<button type="button" data-v="3">3</button><button type="button" data-v="4">4</button>' +
      '<button type="button" data-v="5">5</button></div><small>1 最困，5 最清醒。只记你的感觉。</small></div></section>' +
      '<section class="nx-panel" id="jd-tomorrow"><div class="nx-panel-head"><div><h3>明天第一件事</h3>' +
      '<p>用它倒推今晚该几点停</p></div></div>' +
      '<label class="jd-field"><span>几点开始</span><div class="jd-input"><input id="jd-first-at" type="time" value="09:00"><em>明天</em></div></label>' +
      '<label class="jd-field"><span>是什么事</span><div class="jd-input"><input id="jd-first-what" type="text" value="出门" maxlength="16" placeholder="例如：出门"></div></label>' +
      '<div class="jd-field"><span>重要程度</span><div class="jd-seg jd-importance" id="jd-importance">' +
      '<button type="button" data-v="important" class="on">重要 · 要留余量</button>' +
      '<button type="button" data-v="normal">一般 · 正常准备</button></div></div>' +
      '<div class="jd-tomorrow-result"><span>洗漱、路上和缓冲共 <b id="jd-prep">70</b> 分钟</span>' +
      '<strong>最晚 <b id="jd-latest">—</b> 躺下</strong></div>' +
      '<button class="nx-btn ghost jd-save-plan" id="jd-save-plan" type="button">保存这个安排</button></section>' +
      '<section class="nx-panel rail-grow"><span class="nx-eyebrow">HOW IT WORKS</span>' +
      '<h3 class="jd-how-title">它不会替你拍板</h3><p class="jd-how-intro">建议会随记录变化。你随时可以继续，也可以现在结束。</p>' +
      '<details class="jd-how"><summary>展开看细节</summary><ul>' +
      '<li>先看<b>睡眠债</b>：最近几夜累积欠了多少，睡够的夜会抵掉一部分。</li>' +
      '<li>再看<b>现在的状态</b>：你的自评和睡眠节律模型并排看，不把两套尺子硬换算。</li>' +
      '<li>咖啡因算到<b>天亮</b>，不是算到现在——夜里喝的东西，代价落在睡点上。</li>' +
      '<li>明天的第一件事只用来<b>倒推收尾时间</b>，不会替你修改日历。</li>' +
      '</ul></details></section></aside></div>' +
      '<p class="jd-disclaimer">这是生活安排建议，不是医疗诊断。它不知道你白天晒没晒太阳、有没有生病，也不替代你的感受。长期失眠、白天功能明显受影响，请找医生。数据只存在这台电脑。</p></div>';
  }

  function build() {
    var input = D().judgeInput();
    var result = F().judge(input);
    var plan = null;
    var firstAt = null;
    if (input.live) {
      firstAt = tomorrowAt(state.firstAt || '09:00', input.now);
      plan = F().plan({ now: input.now, firstAt: firstAt, dawn: input.atDawn, prepMinutes: D().PLAN_PREP[state.important ? 'important' : 'normal'] });
    }
    return { input: input, result: result, plan: plan, firstAt: firstAt };
  }

  function basisRow(k, v, missing) {
    return '<div class="jd-basis-row"><span>' + esc(k) + '</span><b class="' + (missing ? 'miss' : '') + '">' + esc(v) + '</b></div>';
  }

  function reasonRows(b) {
    var r = b.result, x = b.input, out = [];
    var debt = r.detail.debt;
    out.push({
      ico: '☾', cls: debt && debt.hours >= 6 ? '' : 'neutral', title: '睡眠债',
      sub: debt ? '最近 ' + (debt.nights || []).length + ' 夜滚动，睡够的夜会抵账' : '还没有完整的逐夜睡眠记录',
      value: debt ? debt.hours + ' 小时' : '还没记', tag: debt ? (debt.hours >= 6 ? '已经该留神' : debt.hours >= 3 ? '开始欠着' : '还撑得住') : '缺数据',
      detail: debt ? '这一轮累计欠了 ' + debt.hours + ' 小时。账本是滚动口径：遇到睡够的夜就清零并停下。' : '去入睡三段补一次时间。没有记录时，不把「不知道」当成「没欠」。'
    });
    var self = r.detail.self;
    out.push({
      ico: '◌', cls: self && self <= 2 ? '' : 'cool', title: '现在的状态 · 自评',
      sub: self ? '只代表你的感觉，节律模型另算' : '这一夜还没有自评',
      value: self ? self + '/5' : '—', tag: self ? (self <= 2 ? '很困' : self === 3 ? '一般' : '挺清醒') : '待补充',
      detail: self ? '你最近一次自评是 ' + self + '/5。它和模型是两套尺子，不硬换算；你自己的感受优先。' : '在下方选 1–5。1 最困，5 最清醒，只记你的感觉。'
    });
    var caf = r.detail.caffeine;
    out.push({
      ico: '∿', cls: caf ? 'warm' : 'neutral', title: '咖啡因',
      sub: caf ? caf.doseCount + ' 杯 · 算到天亮，不只看现在' : '这一夜没有记录带咖啡因的饮食',
      value: caf ? Math.round(caf.mgAtDawn) + ' mg' : '—', tag: caf ? '天亮时' : '缺数据',
      detail: caf ? '现在约 ' + Math.round(caf.mgNow) + ' mg，到天亮约 ' + Math.round(caf.mgAtDawn) + ' mg。再补一杯，代价会落在睡点上。' : '没记不代表绝对是 0 mg。喝过的话，去夜宵页补一笔。'
    });
    out.push({
      ico: '◷', cls: 'neutral', title: '明天第一件事', sub: b.plan ? '用来倒推收尾时间' : '保存安排后参与倒推',
      value: b.plan ? hhmm(b.firstAt) : '—', tag: b.plan ? (state.what || '这件事') : '待安排',
      detail: b.plan ? (b.plan.capped
        ? '按明天 ' + hhmm(b.firstAt) + ' 的「' + (state.what || '这件事') + '」倒推，准备共 ' + b.plan.prepMinutes + ' 分钟，会晚于天亮，所以按天亮收尾。'
        : '按明天 ' + hhmm(b.firstAt) + ' 的「' + (state.what || '这件事') + '」倒推，准备共 ' + b.plan.prepMinutes + ' 分钟。') : '明天第一件事只用来倒推时间，不会替你修改日历。'
    });
    return out;
  }

  function paintReasons(rows) {
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      html += '<button class="jd-reason" type="button" aria-expanded="false">' +
        '<span class="jd-reason-ico ' + r.cls + '">' + r.ico + '</span>' +
        '<span class="jd-reason-main"><b>' + esc(r.title) + '</b><span>' + esc(r.sub) + '</span></span>' +
        '<span class="jd-reason-val"><b>' + esc(r.value) + '</b><span>' + esc(r.tag) + '</span></span>' +
        '<span class="jd-reason-detail" hidden>' + esc(r.detail) + '</span></button>';
    }
    el.reasons.innerHTML = html;
  }

  function paintTimeline(b) {
    if (!b.plan || !b.input.live) {
      el.timeline.innerHTML = '<div class="jd-stop"><b>—</b><span>保存明天安排后显示收尾时间线</span></div>';
      return;
    }
    var now = b.input.now, latest = b.plan.latestBedAt, dawn = b.input.atDawn;
    var stops = [
      { at: now, text: '现在 · 只做收尾' },
      { at: new Date(now.getTime() + 20 * 60000), text: '保存进度 · 回消息' }
    ];
    if (b.plan.capped) {
      stops.push({ at: latest, text: b.plan.missed ? '天亮前 · 已错过' : '天亮前 · 必须躺下' });
    } else {
      stops.push({ at: dawn, text: '天亮 · 不再工作' });
      stops.push({ at: latest, text: b.plan.missed ? '建议躺下 · 已错过' : '躺下 · 不再看屏幕' });
    }
    stops.sort(function (a, c) { return a.at - c.at; });
    var html = '';
    for (var i = 0; i < stops.length; i++) html += '<div class="jd-stop"><b>' + hhmm(stops[i].at) + '</b><span>' + esc(stops[i].text) + '</span></div>';
    el.timeline.innerHTML = html;
  }

  function paint() {
    if (!el.box) return;
    var b = build(), r = b.result, x = b.input;
    var c = COPY[r.level] || COPY.unknown;
    state.level = r.level;
    el.label.textContent = r.label;
    el.sub.textContent = r.level === 'day' ? '现在不在夜的窗口里' :
      r.level === 'unknown' ? '记录还不够，先不硬猜' :
      r.level === 'stop' ? '现在不是靠意志硬撑的时候' :
      r.level === 'care' ? '最多再处理一件收尾的事' : '按原计划，但别把最难的事排到现在';
    el.meter.style.width = ({ stop: 86, care: 62, steady: 32, unknown: 50, day: 0 })[r.level] + '%';
    el.until.innerHTML = x.live ? ('离天亮还有 ' + duration(r.minutesToDawn)) : '白天只回看，不生成新的建议';
    el.now.textContent = hhmm(x.now) + ' · ' + (x.live ? '现场判断' : '白天回看');
    el.actionTitle.textContent = c.title;
    el.actionText.textContent = r.level === 'unknown' ? '目前没有足够的个人记录。先记一下你现在有多清醒，或补一次入睡三段；模型不会拿通用曲线替你打包票。' :
      x.live ? (r.reasons.length ? r.reasons[0].text + '。' + c.note : c.note) : c.note;
    el.updated.textContent = hhmm(x.now) + ' 更新';
    el.close.textContent = c.action;
    el.close.disabled = !x.live;
    el.later.disabled = !x.live;
    el.sleepy.disabled = !x.live;
    var napPlan = D() && D().pendingNap ? D().pendingNap() : null;
    var napTip = napPlan && napPlan.extra && napPlan.extra.targetAt
      ? ' 明天这一觉已排在 ' + hhmm(new Date(napPlan.extra.targetAt)) + '。'
      : '';
    el.planNote.textContent = c.note + napTip;
    el.flash.textContent = state.flash;

    paintRealCase(x);
    paintReasons(reasonRows(b));
    var debt = r.detail.debt, caf = r.detail.caffeine, self = r.detail.self;
    var lastNight = debt && debt.nights && debt.nights.length ? debt.nights[0] : null;
    el.basis.innerHTML = basisRow('最近睡眠', lastNight && lastNight.hours != null ? lastNight.hours + ' 小时' : '还没记', !lastNight) +
      basisRow('睡眠债', debt ? debt.hours + ' 小时' : '还不完整', !debt) +
      basisRow('最近自评', self ? self + '/5 · ' + hhmm(x.alertnessAt) : '还没记', !self) +
      basisRow('咖啡因', caf ? caf.doseCount + ' 杯 · 天亮约 ' + Math.round(caf.mgAtDawn) + ' mg' : '还没记录', !caf) +
      basisRow('时型', '跟随生活基准');
    var lv = el.levels.querySelectorAll('button');
    for (var i = 0; i < lv.length; i++) lv[i].classList.toggle('on', Number(lv[i].getAttribute('data-v')) === self);
    el.rateBox.style.display = x.live ? '' : 'none';
    el.firstAt.disabled = !x.live;
    el.firstWhat.disabled = !x.live;
    el.savePlan.disabled = !x.live;

    var awake = awakeHours(x);
    el.dawnStat.innerHTML = x.live ? duration(r.minutesToDawn) : '—';
    el.dawnSub.textContent = x.atDawn ? hhmm(x.atDawn) + ' 天亮 · 按夜的边界收尾' : '没有夜窗口';
    el.awakeStat.innerHTML = awake == null ? '—' : awake + '<small>小时</small>';
    el.awakeSub.textContent = awake == null ? '没有已完成的入睡记录' : '从最近一次醒来起算';
    el.bedtime.textContent = b.plan ? hhmm(b.plan.latestBedAt) : '—';
    el.latest.textContent = b.plan ? hhmm(b.plan.latestBedAt) : '—';
    el.prep.textContent = b.plan ? b.plan.prepMinutes : D().PLAN_PREP[state.important ? 'important' : 'normal'];
    el.planSub.textContent = b.plan ? (b.plan.capped
      ? '按明天 ' + hhmm(b.firstAt) + ' 的第一件事倒推会晚于天亮，最晚天亮前躺下。'
      : '按明天 ' + hhmm(b.firstAt) + ' 的第一件事倒推，最晚 ' + hhmm(b.plan.latestBedAt) + ' 躺下。') : '白天只回看；入夜后可保存明天的安排。';
    var imp = el.importance.querySelectorAll('button');
    for (var j = 0; j < imp.length; j++) imp[j].classList.toggle('on', (imp[j].getAttribute('data-v') === 'important') === state.important);
    paintTimeline(b);
  }

  function refreshPlanFromStore() {
    var d = D(), key = currentKey();
    var saved = d.nightPlanOf(key);
    if (saved && saved.extra) {
      state.firstAt = hhmm(saved.extra.firstAt);
      state.what = saved.extra.what || '';
      state.important = saved.extra.important !== false;
      el.firstAt.value = state.firstAt;
      el.firstWhat.value = state.what;
    }
  }

  function bind() {
    if (bound || !el.box) return;
    bound = true;
    el.box.addEventListener('click', function (e) {
      var back = e.target.closest('[data-jd-back]');
      if (back) { if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection(); else if (App.go) App.go('tools'); return; }
      var casesBtn = e.target.closest('[data-jd-cases]');
      if (casesBtn) { if (App.go) App.go('cases'); return; }
      var researchBtn = e.target.closest('[data-jd-research]');
      if (researchBtn) { if (App.go) App.go('research'); return; }
      var scroll = e.target.closest('[data-jd-scroll]');
      if (scroll) { document.getElementById(scroll.getAttribute('data-jd-scroll')).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      if (e.target.closest('#jd-real-add-task')) { addRealTaskToQueue(); return; }
      var removeReal = e.target.closest('[data-jd-real-remove]');
      if (removeReal) {
        removeRealTaskFromQueue(Number(removeReal.getAttribute('data-jd-real-remove')));
        return;
      }
      if (e.target.closest('#jd-real-run')) { runRealPlan(); return; }
      var pick = e.target.closest('[data-jd-pick-plan]');
      if (pick) { chooseRealPlan(pick.getAttribute('data-jd-pick-plan')); return; }
      if (e.target.closest('#jd-real-outcome-save')) { saveRealOutcome(); return; }
      var auditValue = e.target.closest('[data-jd-audit-value]');
      if (auditValue) {
        openValueAudit(auditValue.getAttribute('data-jd-audit-value'),
          auditValue.getAttribute('data-jd-audit-source'));
        return;
      }
      var openTool = e.target.closest('[data-jd-open-tool]');
      if (openTool) {
        var fromSource = openTool.getAttribute('data-jd-open-source') || 'real';
        var fromBundle = fromSource === 'lab' ? state.labResult : state.realResult;
        openToolTarget(openTool.getAttribute('data-jd-open-tool'),
          openTool.getAttribute('data-jd-open-night'), jumpContextFrom(fromBundle, fromSource));
        return;
      }
      var demo = e.target.closest('[data-jd-demo]');
      if (demo) {
        if (document.getElementById('jd-real-todo')) readRealPlanForm();
        state.demoId = demo.getAttribute('data-jd-demo');
        state.labPrev = null;
        state.lastChange = null;
        paint();
        return;
      }
      var reason = e.target.closest('.jd-reason');
      if (reason) {
        var detail = reason.querySelector('.jd-reason-detail');
        var open = detail.hasAttribute('hidden');
        if (open) detail.removeAttribute('hidden'); else detail.setAttribute('hidden', '');
        reason.setAttribute('aria-expanded', open ? 'true' : 'false');
        return;
      }
      var level = e.target.closest('#jd-levels button[data-v]');
      if (level) {
        try {
          D().writeAlertness(Number(level.getAttribute('data-v')), { nightKey: currentKey() });
          state.flash = '已记下：现在 ' + level.getAttribute('data-v') + '/5。建议已更新。';
          paint();
        } catch (err) { state.flash = err.message; paint(); }
        return;
      }
      var imp = e.target.closest('#jd-importance button[data-v]');
      if (imp) { state.important = imp.getAttribute('data-v') === 'important'; paint(); return; }
      if (e.target.closest('#jd-save-plan')) {
        try {
          if (el.firstAt.value) state.firstAt = el.firstAt.value;
          state.what = el.firstWhat.value;
          var b = build();
          D().writeNightPlan({ firstAt: b.firstAt, what: state.what, important: state.important }, { nightKey: b.input.key });
          state.flash = '已保存：明天 ' + hhmm(b.firstAt) + ' 的「' + (state.what || '这件事') + '」。';
          paint();
        } catch (err) { state.flash = err.message; paint(); }
        return;
      }
      if (e.target.closest('#jd-sleepy')) {
        try {
          D().writeAlertness(2, { nightKey: currentKey() });
          state.flash = '已记下：你现在很困。建议改为「该收工了」。';
          paint();
        } catch (err) { state.flash = err.message; paint(); }
        return;
      }
      if (e.target.closest('#jd-later')) {
        state.laterUntil = new Date(Date.now() + 20 * 60000);
        state.flash = '好，再给自己 20 分钟。只做收尾，不开新事；时间到就回来检查。';
        el.planNote.textContent = '20 分钟只做收尾：保存进度、回一条消息、摆好明天要用的东西。时间到就把屏幕关掉。';
        el.flash.textContent = state.flash;
        return;
      }
      if (e.target.closest('#jd-close')) closeNight();
    });
    el.box.addEventListener('change', function (e) {
      var demoControl = e.target.closest('[data-jd-demo-control]');
      if (demoControl) {
        var key = demoControl.getAttribute('data-jd-demo-control');
        if (!state.demoOverrides[state.demoId]) state.demoOverrides[state.demoId] = {};
        var oldVal = state.labPrev && state.labPrev.controls ? state.labPrev.controls[key] : null;
        var newVal = demoControl.type === 'checkbox'
          ? demoControl.checked : Number(demoControl.value);
        state.demoOverrides[state.demoId][key] = newVal;
        state.lastChange = { key: key, from: fmtControlValue(key, oldVal), to: fmtControlValue(key, newVal) };
        paint();
        return;
      }
      if (!e.target.closest('#jd-real-todo')) return;
      readRealPlanForm();
      var todo = NC() && NC().todoById(state.realPlan.todoId);
      if (todo) {
        state.realPlan.title = todo.title;
        state.realPlan.plannedMinutes = todo.estimate || 25;
        state.realPlan.minimumMinutes = Math.min(20, state.realPlan.plannedMinutes);
      }
      paint();
    });
    el.firstAt.addEventListener('change', function () { if (this.value) { state.firstAt = this.value; paint(); } });
    el.firstWhat.addEventListener('input', function () { state.what = this.value; });
  }

  function closeNight() {
    if (state.level === 'day') { if (App.go) App.go('tonight'); return; }
    if (state.level === 'unknown') {
      el.rateBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      state.flash = '先在右侧选一个 1–5 的档位。';
      paint();
      return;
    }
    var key = currentKey();
    U.openModal('<h2>收掉这一夜</h2><p class="sub">写一句收尾，可以留空。收完后仍可回看。</p>' +
      '<textarea class="field" id="jd-close-note" rows="3" placeholder="例如：撑到 3 点，咖啡因还在压着。"></textarea>' +
      '<div class="modal-actions"><button class="btn ghost" id="jd-cancel" type="button">再等等</button>' +
      '<button class="btn primary" id="jd-ok" type="button">收下</button></div>', function (root) {
        var ta = root.querySelector('#jd-close-note');
        if (ta) ta.focus();
        root.querySelector('#jd-cancel').addEventListener('click', function () { U.closeModal(); });
        root.querySelector('#jd-ok').addEventListener('click', function () {
          try {
            var input = D().judgeInput();
            D().closeNight(ta ? ta.value : '', { nightKey: key, debtBefore: input.debt ? input.debt.hours : null });
            U.closeModal();
            state.flash = '已收掉今夜。剩下的明天再说。';
            paint();
          } catch (err) { U.toast(err.message); }
        });
      });
  }

  function render() {
    var box = document.getElementById('view-judge');
    if (!box) return;
    U = U || App.UI;
    el.box = box;
    box.innerHTML = shell();
    el.realCase = document.getElementById('jd-real-case');
    el.lab = document.getElementById('jd-lab');
    el.label = document.getElementById('jd-label');
    el.sub = document.getElementById('jd-sub');
    el.meter = document.getElementById('jd-meter');
    el.until = document.getElementById('jd-until');
    el.now = document.getElementById('jd-now');
    el.actionTitle = document.getElementById('jd-action-title');
    el.actionText = document.getElementById('jd-action-text');
    el.updated = document.getElementById('jd-updated');
    el.close = document.getElementById('jd-close');
    el.later = document.getElementById('jd-later');
    el.sleepy = document.getElementById('jd-sleepy');
    el.planNote = document.getElementById('jd-plan-note');
    el.flash = document.getElementById('jd-flash');
    el.reasons = document.getElementById('jd-reasons');
    el.basis = document.getElementById('jd-basis-rows');
    el.levels = document.getElementById('jd-levels');
    el.rateBox = document.getElementById('jd-rate-box');
    el.firstAt = document.getElementById('jd-first-at');
    el.firstWhat = document.getElementById('jd-first-what');
    el.savePlan = document.getElementById('jd-save-plan');
    el.importance = document.getElementById('jd-importance');
    el.bedtime = document.getElementById('jd-bedtime');
    el.latest = document.getElementById('jd-latest');
    el.prep = document.getElementById('jd-prep');
    el.planSub = document.getElementById('jd-plan-sub');
    el.timeline = document.getElementById('jd-timeline');
    el.dawnStat = document.getElementById('jd-dawn-stat');
    el.dawnSub = document.getElementById('jd-dawn-sub');
    el.awakeStat = document.getElementById('jd-awake-stat');
    el.awakeSub = document.getElementById('jd-awake-sub');
    refreshPlanFromStore();
    bind();
    paint();
  }

  function open() { if (App.go) App.go('judge'); else render(); }

  App.Night = App.Night || {};
  App.Night.judge = {
    render: render, bind: bind, open: open, restoreFrom: restoreFrom,
    demoScenarios: PLAN_DEMOS, buildDemoFixture: demoFixture,
    demoControlValues: demoControlValues,
    labSnapshot: labSnapshot, labDiffHtml: labDiffHtml, fmtControlValue: fmtControlValue
  };
})(window);
