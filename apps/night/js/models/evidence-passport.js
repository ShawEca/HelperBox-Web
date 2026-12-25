/**
 * evidence-passport.js —— 数值证据护照（纯函数，不读 Store、不碰 DOM）。
 *
 * 大纲工作包一第 3 节：每个展示值至少记录七字段——
 *   数据性质 / 数据来源 / 计算模型 / 计算方式 / 政策依据 / 可信级别 / 科学边界
 * P0 第 3 项：五类标识——原始 / 计算 / 观察 / 规则 / 假设（缺失单列）。
 *
 * 本层不重算任何模型：全部字段从 nightCase.evidence、nightCase.input 与
 * decision 现场组装。历史案件只要保存了当时的 evidence 与 decision，按同一
 * 版本重建即可得到同一份护照；模型或策略升级时由各自的 version 字段暴露差异。
 *
 * 三条边界：
 *   1. 原始事实与派生结果严格分层，不混称「算法预测」；
 *   2. 缺失保持缺失，不填 0、不补猜测；
 *   3. 科学边界一律写明「原型规则 / 近似 / 待验证」，不包装成临床阈值。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var PASSPORT_VERSION = 'evidence-passport/0.1';

  /* 五类标识 + 缺失，产品语言，不用代码 ID 代替解释。 */
  var KINDS = {
    raw: { label: '原始事实', short: '原始', note: '人工合成脚本写入或用户手工记录的事实' },
    calculated: { label: '模型计算', short: '计算', note: '由程序根据原始事实现场得出的派生值' },
    observed: { label: '人工观察', short: '观察', note: '事后回顾记录，不进入当晚裁决的因果计算' },
    rule: { label: '原型规则', short: '规则', note: '产品策略阈值与优先级，非临床标准' },
    assumed: { label: '模型假设', short: '假设', note: '缺少个人依据时的近似与默认参数' },
    missing: { label: '数据缺失', short: '缺失', note: '没有记录，保持缺失，不填 0 也不猜测' }
  };

  var CONFIDENCE = {
    measured: '实测',
    selfReport: '自报',
    derived: '推导',
    assumed: '假设',
    missing: '缺失'
  };

  var BOUNDARY = {
    prototype: '原型规则，不是临床阈值；合成人物演示，不代表真人疗效',
    approx: '近似估算，不是个人药代或生理测量',
    publicModel: '公开模型参数，未按个人校准；仅作趋势参考',
    subjective: '主观自评受判断力下降、任务压力和记分口径影响，不能保证准确；只可作为保守警报，不能证明适合继续执行'
  };

  function str(v, fallback) {
    return v == null || v === '' ? (fallback || '') : String(v);
  }

  function has(v) { return v != null && v !== ''; }

  function ruleText(rules) {
    if (!Array.isArray(rules) || !rules.length) return '本次未触发额外规则';
    return rules.map(function (r) {
      return (r.ruleId || '') + (r.severity ? '（' + r.severity + '）' : '') + '：' + (r.reason || '');
    }).join('；');
  }

  function make(kind) {
    return {
      kind: kind,
      kindLabel: KINDS[kind] ? KINDS[kind].label : '',
      nature: '',
      source: '',
      model: '',
      method: '',
      policy: '',
      confidence: '',
      boundary: '',
      value: null,
      unit: ''
    };
  }

  /**
   * 为一次夜间案件生成六个关键数值的证据护照。
   * 返回 { version, nightKey, asOf, items: { sleepDebt, caffeine, subjective, circadian, stateVerdict, verdict } }
   */
  function build(nightCase, decision) {
    var c = nightCase || {};
    var d = decision || c.decision || {};
    var ev = c.evidence || {};
    var dt = ev.details || {};
    var prov = ev.provenance || {};
    var input = c.input || {};
    var sig = (c.state && c.state.signals) || {};
    var sourceKind = ev.sourceKind || input.sourceKind || 'account-ledger';
    var overrides = ev.sourceOverrides || input.sourceOverrides || {};
    var rules = d.triggeredRules || [];
    var policy = str(d.policyVersion, 'night-policy/0.2-provisional');
    var asOf = str(d.generatedAt, (input.now && input.now.toISOString) ? input.now.toISOString() : '');
    var night = str(c.nightKey, str(input.key, '未指定夜'));
    var out = {
      version: PASSPORT_VERSION,
      nightKey: night,
      asOf: asOf,
      policyVersion: policy,
      items: {}
    };

    /* 1. 滚动睡眠债 —— 计算（由逐夜原始睡眠时长推导） */
    var sleepDebt = make('calculated');
    var sd = dt.sleepDebt || {};
    var debtNights = Array.isArray(sd.nights) ? sd.nights : [];
    var sleepOverridden = overrides.sleepHours != null;
    sleepDebt.value = sd.value != null ? sd.value : (ev.debtHours != null ? ev.debtHours : sig.rollingDebtHours);
    sleepDebt.unit = '小时';
    sleepDebt.nature = sleepOverridden
      ? '假设推演：保留事件账中的其他夜晚，只覆盖最近一夜的实睡时长'
      : '计算：由逐夜实睡时长与目标之差累计得到';
    sleepDebt.source = sleepOverridden
      ? '沙盒覆盖最近一夜为 ' + overrides.sleepHours + ' 小时；覆盖值不是原始记录'
      : (sourceKind === 'fixture'
        ? '独立合成快照，夜 ' + night + '；未绑定现行事件账'
        : '睡眠账 / 入睡三段，夜 ' + night + '；' +
          (debtNights.length ? '共 ' + debtNights.length + ' 夜' : '暂无个人睡眠依据'));
    sleepDebt.references = { eventIds: Array.isArray(prov.sleepEventIds) ? prov.sleepEventIds.slice() : [] };
    sleepDebt.model = str(sd.formulaId, 'debt.rolling.v1');
    sleepDebt.method = '从最近一夜向前累加缺口，遇到达到睡眠目标的夜晚即清零并停止；窗口 14 夜' +
      (sleepOverridden ? '；覆盖时长按相同醒来时刻反推新的卧床区间，并重新送入节律模型' : '');
    sleepDebt.policy = ruleText(rules) + '；策略版本 ' + policy;
    sleepDebt.confidence = sleepOverridden ? CONFIDENCE.assumed :
      (has(sleepDebt.value) ? CONFIDENCE.derived : CONFIDENCE.missing);
    sleepDebt.boundary = sleepOverridden
      ? '沙盒假设推演，不是该用户真实发生过的睡眠记录；' + BOUNDARY.prototype
      : BOUNDARY.prototype;
    if (sleepOverridden) sleepDebt.kind = 'assumed';
    if (!has(sleepDebt.value) && !sleepOverridden) sleepDebt.kind = 'missing';
    out.items.sleepDebt = sleepDebt;

    /* 2. 天亮咖啡因残留 —— 计算（一阶衰减近似） */
    var caffeine = make('calculated');
    var cd = dt.caffeine || {};
    var doses = Array.isArray(cd.doses) ? cd.doses : (input.caffeineDoses || []);
    var caffeineOverridden = overrides.caffeineMg != null;
    caffeine.value = cd.valueMgAtDawn != null ? cd.valueMgAtDawn : (ev.caffeineMgAtDawn != null ? ev.caffeineMgAtDawn : sig.caffeineAtDawnMg);
    if (caffeineOverridden && Number(overrides.caffeineMg) === 0) caffeine.value = 0;
    caffeine.unit = 'mg';
    caffeine.references = { eventIds: Array.isArray(prov.caffeineEventIds) ? prov.caffeineEventIds.slice() : [] };
    if (!doses.length && !has(caffeine.value) && !caffeineOverridden) {
      caffeine = make('missing');
      caffeine.nature = '缺失：这一夜没有咖啡因摄入记录';
      caffeine.source = '夜宵 / 饮品，夜 ' + night + '；无记录';
      caffeine.model = str(cd.formulaId, 'caffeine.residualAt.v1');
      caffeine.method = '按饮用时刻与半衰期衰减到天亮后相加；无记录时不填 0';
      caffeine.policy = ruleText(rules) + '；策略版本 ' + policy;
      caffeine.confidence = CONFIDENCE.missing;
      caffeine.boundary = BOUNDARY.approx + '；缺失不等于没有摄入';
      caffeine.value = null;
      caffeine.unit = 'mg';
      caffeine.references = { eventIds: Array.isArray(prov.caffeineEventIds) ? prov.caffeineEventIds.slice() : [] };
    } else {
      caffeine.nature = caffeineOverridden
        ? '假设推演：用沙盒剂量覆盖摄入量，再按半衰期衰减'
        : '计算：由逐笔摄入时刻与剂量按半衰期衰减得到';
      caffeine.source = caffeineOverridden
        ? '沙盒覆盖当夜咖啡因剂量为 ' + overrides.caffeineMg + 'mg；覆盖值不是原始摄入记录'
        : (sourceKind === 'fixture'
          ? '独立合成快照，夜 ' + night + '；未绑定现行事件账'
          : '夜宵 / 饮品，夜 ' + night + '；' + doses.length + ' 笔摄入记录');
      caffeine.model = str(cd.formulaId, 'caffeine.residualAt.v1');
      caffeine.method = 'mg × 0.5^(t / 半衰期)，半衰期 ' + (cd.halfLifeH || 5) + 'h（默认 5h，个体化倍数为文献区间中位近似）';
      caffeine.policy = ruleText(rules) + '；策略版本 ' + policy;
      caffeine.confidence = caffeineOverridden ? CONFIDENCE.assumed : CONFIDENCE.derived;
      caffeine.boundary = (caffeineOverridden ? '沙盒假设推演，不是该用户真实摄入；' : '') + BOUNDARY.approx;
      if (caffeineOverridden) caffeine.kind = 'assumed';
    }
    out.items.caffeine = caffeine;

    /* 3. 夜间自评 —— 人工观察（自报） */
    var subjective = make('observed');
    var su = dt.subjective || {};
    var selfRating = su.rating != null ? su.rating : (ev.selfRating != null ? ev.selfRating : sig.selfAlertness);
    var selfOverridden = overrides.alertness != null;
    subjective.value = has(selfRating) ? selfRating : null;
    subjective.unit = '/5';
    subjective.nature = selfOverridden
      ? '假设推演：用沙盒分值覆盖当前自评'
      : (su.lowestLocked
        ? '人工观察：同一夜记录 ' + su.ratingCount + ' 次自评，决策取最低档；后填高值不能清除低分警报'
        : (has(selfRating) ? '人工观察：用户当晚自评，进入状态计算' : '缺失：这一夜没有自评'));
    subjective.source = selfOverridden
      ? '沙盒覆盖当前自评为 ' + overrides.alertness + '/5；覆盖值不是原始自报'
      : (has(selfRating)
        ? (su.eventId || prov.alertnessEventId
          ? '清醒度自评，夜 ' + night + '；已绑定原始自评记录' +
            (su.lowestLocked ? '（同夜共 ' + su.ratingCount + ' 条，取最低档）' : '')
          : (sourceKind === 'fixture'
            ? '独立合成快照中的自报值，夜 ' + night + '；未绑定现行事件账'
            : '清醒度自评，夜 ' + night + '；记录存在但未绑定来源'))
        : '清醒度自评，夜 ' + night + '；无记录');
    subjective.references = {
      eventIds: (su.eventId || prov.alertnessEventId) ? [su.eventId || prov.alertnessEventId] : []
    };
    subjective.model = has(selfRating) ? 'forecast.judge.v1（消费自评，不换算）' : '—';
    subjective.method = (su.lowestLocked
      ? '同一夜出现过的自评取最低值；高分只能保留为原始记录，不能覆盖低分警报'
      : '1–5 直接自评，与节律模型并行作为两条独立证据；不把两套尺子折成一个总分');
    subjective.policy = ruleText(rules) + '；策略版本 ' + policy;
    subjective.confidence = selfOverridden ? CONFIDENCE.assumed :
      (has(selfRating) ? CONFIDENCE.selfReport : CONFIDENCE.missing);
    subjective.boundary = (selfOverridden ? '沙盒假设推演，不是该用户真实自报；' : '') + BOUNDARY.subjective;
    if (selfOverridden) subjective.kind = 'assumed';
    if (!has(selfRating)) subjective.kind = 'missing';
    out.items.subjective = subjective;

    /* 4. 节律区间 —— 计算（含模型假设） */
    var circadian = make('calculated');
    var ci = dt.circadian || {};
    var assumed = ci.assumedFullSleep != null
      ? !!ci.assumedFullSleep
      : !!(input.segments && input.segments.length === 0);
    var segmentCount = ci.segmentCount != null ? Number(ci.segmentCount) :
      ((input.segments && input.segments.length) || 0);
    circadian.value = ci.band || 'unknown';
    circadian.unit = '';
    circadian.nature = assumed
      ? '计算 + 假设：缺少完整睡眠段，稳态起点按「刚睡饱」假设，结果偏乐观'
      : (overrides.sleepHours != null
        ? '假设推演：使用沙盒覆盖后的睡眠段、时型与时间重算'
        : '计算：由睡眠段、时型与时间推算清醒度区间');
    circadian.source = '睡眠段与时型偏移，夜 ' + night + '；' +
      (segmentCount ? (segmentCount + ' 段睡眠') : '无完整睡眠段');
    circadian.model = str(ci.modelId, 'circadian.at.v1');
    circadian.method = '三过程模型（S+C+U+W），KSS = 10.6 − 0.6×清醒度；参数取 Ingre et al. 2014 (PLoS ONE 9(10): e108679)';
    circadian.policy = ruleText(rules) + '；策略版本 ' + policy;
    circadian.confidence = (assumed || overrides.sleepHours != null) ? CONFIDENCE.assumed : CONFIDENCE.derived;
    circadian.boundary = (overrides.sleepHours != null ? '沙盒假设推演，不是该用户真实发生过的睡眠段；' : '') + BOUNDARY.publicModel;
    if (assumed) circadian.kind = 'assumed';
    else if (overrides.sleepHours != null) circadian.kind = 'assumed';
    out.items.circadian = circadian;

    /* 5. 综合个人状态 —— 计算 */
    var stateV = make('calculated');
    var sv = sig.stateVerdict || 'unknown';
    var hasSandboxOverride = overrides.sleepHours != null ||
      overrides.alertness != null || overrides.caffeineMg != null;
    stateV.value = sv;
    stateV.unit = '';
    stateV.nature = sv === 'unknown'
      ? '缺失：个人状态依据不足，不转安全'
      : (hasSandboxOverride
        ? '假设推演：真实事件账与沙盒覆盖值混合后，取最高风险'
        : '计算：由睡眠债、自评、咖啡因与节律四项证据取最高风险');
    stateV.source = hasSandboxOverride
      ? '汇总以上四类证据，其中被滑杆覆盖的输入为假设值，夜 ' + night
      : '汇总以上四类证据，夜 ' + night;
    stateV.model = 'forecast.judge.v1';
    stateV.method = '按风险等级排序取最严重的一条；unknown 不视作安全；缺少个人依据时不猜测';
    stateV.policy = ruleText(rules) + '；策略版本 ' + policy;
    stateV.confidence = sv === 'unknown' ? CONFIDENCE.missing :
      (hasSandboxOverride ? CONFIDENCE.assumed : CONFIDENCE.derived);
    stateV.boundary = (hasSandboxOverride ? '沙盒假设推演，不代表该用户真实当夜状态；' : '') + BOUNDARY.prototype;
    if (sv === 'unknown') stateV.kind = 'missing';
    else if (hasSandboxOverride) stateV.kind = 'assumed';
    out.items.stateVerdict = stateV;

    /* 6. 最终裁决 —— 原型规则 */
    var verdict = make('rule');
    verdict.value = d.verdict || 'insufficient_data';
    verdict.unit = '';
    verdict.nature = '规则：按状态与今晚任务约束命中的计划裁决';
    verdict.source = '综合个人状态 + 今晚任务；夜 ' + night + '，裁决时刻 ' + asOf;
    verdict.model = str(d.schemaVersion, 'night-decision/0.1');
    verdict.method = '按优先级依次审查：证据充分性 → 安全敏感活动 → 状态级停止 → 时限可行性 → care 缩减 → steady 通过';
    verdict.policy = ruleText(rules) + '；策略版本 ' + policy;
    verdict.confidence = verdict.value === 'insufficient_data' ? CONFIDENCE.missing : CONFIDENCE.derived;
    verdict.boundary = (hasSandboxOverride ? '这是假设输入得到的模拟裁决，不是真实历史裁决；' : '') +
      str(d.humanBoundary, BOUNDARY.prototype) + ' ' + BOUNDARY.prototype;
    if (verdict.value === 'insufficient_data') verdict.kind = 'missing';
    out.items.verdict = verdict;

    return out;
  }

  App.Models = App.Models || {};
  App.Models.evidencePassport = {
    VERSION: PASSPORT_VERSION,
    KINDS: KINDS,
    CONFIDENCE: CONFIDENCE,
    BOUNDARY: BOUNDARY,
    build: build
  };
})(window);
