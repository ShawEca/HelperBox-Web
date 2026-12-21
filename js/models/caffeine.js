/**
 * caffeine.js —— 咖啡因的反解与个体化。纯数学，不读 store、不碰 DOM。
 *
 * 曲线本身不在这里：nutrition.js 的 coffeeResidual / coffeeCurve 已经在算体内残留
 * （mg × 0.5^(t / 半衰期)，从饮用时刻起算，不含吸收延迟），drinks.js 拿它画图。
 * 这里不重复算一遍，只补它缺的三件事：
 *
 *   1. latestDoseFor  反解：要在某个时刻剩到阈值以下，最晚几点能喝这一杯
 *   2. adjustHalfLife 个体化：吸烟、口服避孕药、孕周、CYP1A2、年龄
 *   3. impactBand     睡前残留在哪个档，怎么读
 *
 * 衰减口径刻意与 nutrition.js 一致（同一个 0.5^(t/hl)），否则「反解出的最晚时间」
 * 落回曲线上会对不上——那是比算错更难查的错。将来 nutrition.js 要换吸收模型，
 * 这里必须跟着换，两处同源。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  /* 现有饮品输入校验是 2–8 小时；个体化之后可以到 15（孕晚期、慢代谢型），
     但那是「算出来的生理估计」，不该反过来放宽用户手填的输入范围。 */
  var HALF_LIFE_MIN = 2;
  var HALF_LIFE_MAX = 15;
  var HALF_LIFE_DEFAULT = 5;
  /* 现有 belowAt 用的就是 50mg，沿用同一个阈值，两处读数才不会打架。 */
  var THRESHOLD_DEFAULT = 50;

  /* 相对「不吸烟、无避孕药、非孕、中速代谢、成年」的倍数。
     取文献报告区间的中位近似：吸烟者清除快约一倍，口服避孕药与孕晚期明显变慢。
     这是排序用的粗估，不是药代参数表——不用于任何医学判断。 */
  var FACTORS = {
    smoker: 0.6,
    oralContraceptive: 1.6,
    pregnantT1: 1.3,
    pregnantT2: 1.6,
    pregnantT3: 2.2,
    cyp1a2Fast: 0.6,
    cyp1a2Slow: 1.7,
    older: 1.3
  };

  function round1(n) { return Math.round(Number(n) * 10) / 10; }

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  function toDate(v) {
    if (v instanceof Date) return new Date(v.getTime());
    var d = new Date(v == null ? Date.now() : v);
    if (isNaN(d.getTime())) throw new Error('时间不合法');
    return d;
  }

  /** 单剂量在若干小时后的体内残留。与 nutrition.js 的 residualAt 同口径。 */
  function remaining(doseMg, hours, halfLifeH) {
    var dose = Number(doseMg);
    var h = Number(hours);
    if (!(dose > 0) || !(h >= 0)) return 0;
    var hl = clamp(Number(halfLifeH) || HALF_LIFE_DEFAULT, HALF_LIFE_MIN, HALF_LIFE_MAX);
    return round1(dose * Math.pow(0.5, h / hl));
  }

  /**
   * 若干杯在某一刻的总残留。消减仍走 remaining，这里只负责叠加，
   * 免得每个页面各写一遍「逐杯循环 + 越过时刻跳过」——那种循环最容易
   * 在一处把未来那一杯也算进去。
   *
   *   doses      [{ at, mg }]，at 可以是 Date 或能被 Date 解析的值
   *   when       要算的时刻，缺省现在
   *   halfLifeH  半衰期，缺省用默认值
   * 返回 mg（直径取到 0.1）。没喝过就是 0，不是 null——「0 mg」本身就是答案。
   */
  function residualAt(doses, when, halfLifeH) {
    var at = toDate(when);
    var list = doses || [];
    var total = 0;
    for (var i = 0; i < list.length; i++) {
      var d = list[i] || {};
      var mg = Number(d.mg);
      if (!(mg > 0)) continue;
      var t = toDate(d.at);
      var h = (at.getTime() - t.getTime()) / 3600000;
      if (h < 0) continue;            /* 还没喝到，不算 */
      total += remaining(mg, h, halfLifeH);
    }
    return round1(total);
  }

  /**
   * 反解：睡点时要剩到 threshold 以下，dose 这一杯最晚几点喝。
   *
   *   dose · 0.5^(Δ/hl) = threshold
   *   两边取以 2 为底的对数：log2(dose/threshold) = Δ/hl
   *   Δ = hl · log2(dose / threshold)
   *
   * 有解析解，不用数值搜索——搜索会引入「找到哪个根」的不确定性，
   * 而这条曲线是单调的，本来就没必要。
   *
   * threshold ≥ dose 时这杯无论如何都不超标，latest 就是「现在」，标记 alwaysSafe。
   * 算出来早于 maxHours 的，截到 maxHours 并标记 limited：那不是「安全」，
   * 只是「这个时间点之前都算安全」。
   */
  function latestDoseFor(opts) {
    opts = opts || {};
    var bedAt = toDate(opts.bedAt);
    var dose = Number(opts.doseMg);
    var threshold = opts.thresholdMg == null ? THRESHOLD_DEFAULT : Number(opts.thresholdMg);
    var hl = clamp(Number(opts.halfLifeH) || HALF_LIFE_DEFAULT, HALF_LIFE_MIN, HALF_LIFE_MAX);
    var maxHours = Number(opts.maxHours) > 0 ? Number(opts.maxHours) : 24;

    if (!(dose > 0)) throw new Error('剂量要大于 0');
    if (!(threshold > 0)) throw new Error('阈值要大于 0');

    if (threshold >= dose) {
      return {
        latest: bedAt,
        aheadHours: 0,
        halfLifeH: round1(hl),
        thresholdMg: threshold,
        alwaysSafe: true,
        limited: false
      };
    }

    var ahead = hl * Math.log(dose / threshold) / Math.LN2;
    var limited = ahead > maxHours;
    var used = limited ? maxHours : ahead;

    return {
      latest: new Date(bedAt.getTime() - used * 3600000),
      aheadHours: round1(used),
      halfLifeH: round1(hl),
      thresholdMg: threshold,
      alwaysSafe: false,
      limited: limited
    };
  }

  /**
   * 个体化半衰期。多个因素相乘——它们影响的是同一条清除通路，
   * 相乘比取最大更接近实际，但误差也随之放大，所以结果标 approximate。
   *
   * 认出几个就乘几个，一个都没有就返回基准值。
   */
  function adjustHalfLife(opts) {
    opts = opts || {};
    var base = Number(opts.base) > 0 ? Number(opts.base) : HALF_LIFE_DEFAULT;
    var used = [];
    var hl = base;

    function apply(key, label) {
      hl *= FACTORS[key];
      used.push({ key: key, label: label, factor: FACTORS[key] });
    }

    if (opts.smoker === true) apply('smoker', '吸烟');
    if (opts.oralContraceptive === true) apply('oralContraceptive', '口服避孕药');

    var tri = opts.trimester;
    if (opts.pregnant === true) {
      if (tri === 1) apply('pregnantT1', '孕早期');
      else if (tri === 2) apply('pregnantT2', '孕中期');
      else apply('pregnantT3', '孕晚期');
    }

    var cyp = opts.cyp1a2;
    if (cyp === 'fast') apply('cyp1a2Fast', 'CYP1A2 快代谢');
    else if (cyp === 'slow') apply('cyp1a2Slow', 'CYP1A2 慢代谢');

    if (Number(opts.age) >= 65) apply('older', '65 岁以上');

    return {
      halfLifeH: round1(clamp(hl, HALF_LIFE_MIN, HALF_LIFE_MAX)),
      base: round1(base),
      factors: used,
      approximate: true
    };
  }

  /**
   * 睡前残留在哪个档。
   *
   * 分档而不是给「入睡延迟 N 分钟」：那个换算依赖剂量、耐受、个体差异，
   * 公开数据不一致，写成精确分钟数是假精确。分档只回答「要不要在意」。
   */
  function impactBand(mgAtBed) {
    /* Number(null) 是 0，不拦这一下，「没有数据」会被读成「可忽略」——
       那正好是这个函数最不该犯的错：把不知道说成没事。 */
    if (mgAtBed == null || mgAtBed === '') return { band: 'unknown', label: '没有数据', hint: '' };
    var mg = Number(mgAtBed);
    if (!isFinite(mg) || mg < 0) return { band: 'unknown', label: '没有数据', hint: '' };
    if (mg < 25) return { band: 'negligible', label: '可忽略', hint: '这个量对入睡几乎没有影响' };
    if (mg < 50) return { band: 'mild', label: '轻微', hint: '可能让入睡稍慢一点' };
    if (mg < 100) return { band: 'notable', label: '明显', hint: '大概率会推迟入睡，值得换个时间喝' };
    return { band: 'strong', label: '显著', hint: '这个量通常会让入睡明显变难' };
  }

  App.Models = App.Models || {};
  App.Models.caffeine = {
    HALF_LIFE_DEFAULT: HALF_LIFE_DEFAULT,
    THRESHOLD_DEFAULT: THRESHOLD_DEFAULT,
    remaining: remaining,
    residualAt: residualAt,
    latestDoseFor: latestDoseFor,
    adjustHalfLife: adjustHalfLife,
    impactBand: impactBand
  };
})(window);
