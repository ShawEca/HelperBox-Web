/**
 * circadian.js —— 清醒度曲线。纯计算，不读 store、不碰 DOM。
 *
 * 用的是 Åkerstedt & Folkard 的三过程模型（TPM），参数取 Ingre et al. 2014
 * （PLoS ONE 9(10): e108679）里公开的那一套，没有自己调过数：
 *
 *   S 稳态  清醒时向 la 衰减、睡眠时向 ha 恢复，两个指数过程
 *   C 昼夜  24 小时余弦，峰值在 16:48
 *   U 半日  12 小时余弦，制造午后那段低潮
 *   W 惯性  醒后几分钟内的迟钝，指数衰减
 *
 *   清醒度 = S + C + U + W          KSS = 10.6 − 0.6 × 清醒度
 *
 * 三个必须说清的地方：
 *
 * 1. 这只在「睡眠时间表靠谱」时才有意义。没有入睡/醒来记录时，S 的起点只能
 *    按「刚睡饱」假设（S ≈ ha），曲线会偏乐观——所以输出里带 assumedFullSleep。
 * 2. KSS 是 1–9 的主观困倦量表，跟界面上 1–5 的清醒度自评不是一把尺子。
 *    这里不硬做映射，两套数各自保留，校准交给上层。
 * 3. 参数可以整体覆盖（opts.params）。个体差异是真实的，与其假装一套常数
 *    对所有人成立，不如留出口子让人按自己的自评去调。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  /* Ingre 2014 默认参数。la/ha 是 S 的上下渐近线，d 是清醒衰减率，
     g 是睡眠恢复率（由 ha、目标值 14 与 7.96、8 小时反解出来，见 gOf），
     bl 是低压力睡眠的触发水平。 */
  var BASE = {
    la: 2.4,
    ha: 14.3,
    d: -0.0353,
    g: 0,
    bl: 12.2,
    S0: 7.96,
    Cm: 0,
    Ca: 2.5,
    pC: 16.8,
    Um: -0.5,
    Ua: 0.5,
    pU: 9,
    Wc: -5.72,
    Wd: -1.51,
    kssA: 10.6,
    kssB: -0.6
  };

  /* g 由 ha、目标 14、起点 7.96、8 小时反解，不写死：
     改了 ha 却忘了改 g，曲线会静默走偏，而界面上看不出异常。 */
  BASE.g = Math.log((BASE.ha - 14) / (BASE.ha - 7.96)) / 8;

  var HOUR = 3600000;

  function round2(n) { return Math.round(Number(n) * 100) / 100; }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  function toDate(v) {
    if (v instanceof Date) return new Date(v.getTime());
    var d = new Date(v == null ? Date.now() : v);
    if (isNaN(d.getTime())) throw new Error('时间不合法');
    return d;
  }

  /** 合并默认参数。只认 BASE 里已有的键，防止手滑写错参数名却静默无效。 */
  function params(over) {
    var out = {};
    for (var k in BASE) if (Object.prototype.hasOwnProperty.call(BASE, k)) out[k] = BASE[k];
    if (over) {
      for (var j in over) {
        if (Object.prototype.hasOwnProperty.call(BASE, j) && isFinite(Number(over[j]))) out[j] = Number(over[j]);
      }
    }
    return out;
  }

  /** 由 ha、目标 14、起点 7.96、8 小时反解睡眠恢复率。 */
  function gOf(p) {
    return Math.log((p.ha - 14) / (p.ha - 7.96)) / 8;
  }

  function sWake(p, s0, hours) {
    return p.la + (s0 - p.la) * Math.exp(p.d * hours);
  }

  function sSleep(p, s0, hours) {
    return p.ha + (s0 - p.ha) * Math.exp(p.g * hours);
  }

  /** 昼夜项，hourOfDay 是 0–24 的钟点；shift 是时型相位偏移（晚型为正）。 */
  function cOf(p, hourOfDay, shift) {
    return p.Cm + p.Ca * Math.cos(2 * Math.PI * (hourOfDay - p.pC - shift) / 24);
  }

  /** 半日项，制造午后低潮。峰值默认在 9:00，谷在 15:00。 */
  function uOf(p, hourOfDay, shift) {
    return p.Um + p.Ua * Math.cos(2 * Math.PI * (hourOfDay - p.pU - shift) / 12);
  }

  function wOf(p, hoursSinceWake) {
    if (hoursSinceWake == null || hoursSinceWake < 0) return 0;
    return p.Wc * Math.exp(p.Wd * hoursSinceWake);
  }

  function kssOf(p, alertness) {
    return clamp(p.kssA + p.kssB * alertness, 1, 9);
  }

  function bandOf(kss) {
    if (kss <= 3) return { band: 'alert', label: '清醒' };
    if (kss <= 5) return { band: 'ok', label: '一般' };
    if (kss <= 7) return { band: 'sleepy', label: '困' };
    return { band: 'very-sleepy', label: '很困' };
  }

  /** 只保留合法且有先后的睡眠段，按入睡时刻升序。 */
  function normalize(segments) {
    var out = [];
    var list = segments || [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i] || {};
      if (!s.sleepAt || !s.wakeAt) continue;
      var sleepAt = toDate(s.sleepAt);
      var wakeAt = toDate(s.wakeAt);
      if (wakeAt.getTime() <= sleepAt.getTime()) continue;
      out.push({ sleepAt: sleepAt, wakeAt: wakeAt });
    }
    out.sort(function (a, b) { return a.sleepAt - b.sleepAt; });
    return out;
  }

  /**
   * 最近一段完整睡眠结束时，稳态压力恢复到了哪里。
   * 以已恢复起点按 TPM 睡眠公式走完该段时长；短睡会留下低于 ha 的残余压力，
   * 睡眠段长度因此真正进入随后清醒度，而不是无论睡多久都直接从 ha 起算。
   */
  function sAfterLastSleep(segments, overrides) {
    var segs = normalize(segments);
    if (!segs.length) return null;
    var p = params(overrides);
    var state = p.ha;
    var wakeAt = null;
    for (var i = 0; i < segs.length; i++) {
      var sleepAt = segs[i].sleepAt.getTime();
      if (wakeAt != null) {
        state = sWake(p, state, Math.max(0, (sleepAt - wakeAt) / HOUR));
      }
      var hours = Math.max(0, (segs[i].wakeAt.getTime() - sleepAt) / HOUR);
      state = sSleep(p, state, hours);
      wakeAt = segs[i].wakeAt.getTime();
    }
    return state;
  }

  function asleepAt(segs, ms) {
    for (var i = 0; i < segs.length; i++) {
      if (ms >= segs[i].sleepAt.getTime() && ms < segs[i].wakeAt.getTime()) return true;
    }
    return false;
  }

  function lastWakeBefore(segs, ms) {
    var best = null;
    for (var i = 0; i < segs.length; i++) {
      var w = segs[i].wakeAt.getTime();
      if (w <= ms && (best == null || w > best)) best = w;
    }
    return best;
  }

  /**
   * 24 小时（默认）的清醒度曲线。
   *
   * @param {Object} opts
   *   from / to        时间段，to 缺省为 from + 24 小时
   *   segments         [{ sleepAt, wakeAt }]，越全越准；空数组时按「刚睡饱」假设
   *   shift            时型相位偏移，单位小时，晚型为正
   *   s0               S 的起点，缺省用 ha（刚睡饱）
   *   stepMinutes      采样间隔，默认 15
   *   params           覆盖 BASE 里的任意参数
   */
  function simulate(opts) {
    opts = opts || {};
    var from = toDate(opts.from);
    var to = opts.to ? toDate(opts.to) : new Date(from.getTime() + 24 * HOUR);
    if (to.getTime() <= from.getTime()) throw new Error('结束时刻要晚于开始');

    var p = params(opts.params);
    /* 改了 ha 却没给 g 时，g 要跟着重算——它本来就由 ha 反解出来。
       让调用方改一个数就得同时改另一个，是留给自己的陷阱。 */
    if (opts.params && opts.params.ha != null && opts.params.g == null) p.g = gOf(p);
    var shift = Number(opts.shift) || 0;
    var stepMs = Math.max(1, Number(opts.stepMinutes) || 15) * 60000;
    var segs = normalize(opts.segments);
    var assumed = segs.length === 0;
    var S = Number(opts.s0) > 0 ? Number(opts.s0) : p.ha;

    /* 预热：如果 from 之前这个人已经醒着，S 必须从上次醒来的时刻算起。
       否则「凌晨三点的单点估算」会被当成「刚睡饱的凌晨三点」，永远不困——
       而单点估算正是 forecast 判断「现在该不该收工」的依据。 */
    if (!asleepAt(segs, from.getTime())) {
      var preWake = lastWakeBefore(segs, from.getTime());
      if (preWake != null) S = sWake(p, S, (from.getTime() - preWake) / HOUR);
    }

    /* 时间轴按「睡眠段边界」切开，段内 S 用解析式演化，避免逐点累加漂移。 */
    var bounds = [from.getTime()];
    for (var i = 0; i < segs.length; i++) {
      var a = segs[i].sleepAt.getTime();
      var b = segs[i].wakeAt.getTime();
      if (a > from.getTime() && a < to.getTime()) bounds.push(a);
      if (b > from.getTime() && b < to.getTime()) bounds.push(b);
    }
    bounds.push(to.getTime());
    bounds.sort(function (x, y) { return x - y; });

    var points = [];
    for (var k = 0; k < bounds.length - 1; k++) {
      var segStart = bounds[k];
      var segEnd = bounds[k + 1];
      if (segEnd <= segStart) continue;
      var asleep = asleepAt(segs, segStart);
      for (var ms = segStart; ms < segEnd; ms += stepMs) {
        points.push(sample(ms, segStart, S, asleep));
      }
      S = asleep ? sSleep(p, S, (segEnd - segStart) / HOUR) : sWake(p, S, (segEnd - segStart) / HOUR);
    }
    points.push(sample(to.getTime(), to.getTime(), S, asleepAt(segs, to.getTime())));

    /* sBase 是「本段起点」的 S，elapsed 是段内已经过的时长。
       段内用解析式一次算到位，不逐点累加——小步长会把误差一点点滚起来。 */
    function sample(ms, segStart, sBase, asleepNow) {
      var at = new Date(ms);
      var hours = (ms - from.getTime()) / HOUR;
      var elapsed = (ms - segStart) / HOUR;
      var s = asleepNow ? sSleep(p, sBase, elapsed) : sWake(p, sBase, elapsed);
      var hourOfDay = at.getHours() + at.getMinutes() / 60 + at.getSeconds() / 3600;
      var c = cOf(p, hourOfDay, shift);
      var u = uOf(p, hourOfDay, shift);
      var wake = lastWakeBefore(segs, ms);
      var w = wake == null ? 0 : wOf(p, (ms - wake) / HOUR);
      var alertness = s + c + u + w;
      var kss = kssOf(p, alertness);
      return {
        at: at,
        asleep: asleepNow,
        hoursFromStart: round2(hours),
        s: round2(s),
        c: round2(c + u),
        w: round2(w),
        alertness: round2(alertness),
        kss: round1(kss)
      };
    }

    var awake = points.filter(function (pt) { return !pt.asleep; });
    var src = awake.length ? awake : points;
    var nowAt = Date.now();
    var near = null;
    for (var m = 0; m < points.length; m++) {
      if (points[m].at.getTime() <= nowAt) near = points[m];
    }

    var peak = src.reduce(function (a, b) { return b.alertness > a.alertness ? b : a; }, src[0]);
    var trough = src.reduce(function (a, b) { return b.alertness < a.alertness ? b : a; }, src[0]);

    return {
      from: from,
      to: to,
      points: points,
      now: near,
      peak: { at: peak.at, kss: peak.kss, alertness: peak.alertness },
      trough: { at: trough.at, kss: trough.kss, alertness: trough.alertness },
      assumedFullSleep: assumed,
      shift: shift,
      params: p
    };
  }

  /** 某一时刻的单点估算，不算整条曲线。 */
  function at(opts) {
    opts = opts || {};
    var when = toDate(opts.at);
    var r = simulate({
      from: when,
      to: new Date(when.getTime() + 60000),
      segments: opts.segments,
      shift: opts.shift,
      s0: opts.s0,
      stepMinutes: 1,
      params: opts.params
    });
    var pt = r.points[0];
    return {
      at: pt.at,
      alertness: pt.alertness,
      kss: pt.kss,
      asleep: pt.asleep,
      band: bandOf(pt.kss)
    };
  }

  App.Models = App.Models || {};
  App.Models.circadian = {
    BASE: BASE,
    gOf: gOf,
    kssOf: function (alertness) { return round1(kssOf(BASE, alertness)); },
    bandOf: bandOf,
    sAfterLastSleep: sAfterLastSleep,
    simulate: simulate,
    at: at
  };
})(window);
