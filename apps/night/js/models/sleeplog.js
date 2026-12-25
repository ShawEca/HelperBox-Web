/**
 * sleeplog.js —— 入睡三段：四个时刻 → 在床 / 实睡 / 效率 / 睡眠中点。
 *
 * 纯函数：不读 store、不碰 DOM、不看当前时间。四个时刻一律由调用方传进来，
 * 夜窗口的边界（22 点、7 点）也由 profile 传进来，不在这里写死。
 *
 * 口径只有一条主线：
 *   在床 TIB = 离床 − 上床
 *   实睡 TST = 三个来源，按可信度取第一个有的：
 *                ① 手表读数（用户直接给）
 *                ② 闭眼到醒来 − 入睡用时 − 夜醒（细节齐全）
 *                ③ 闭眼到醒来（上限：把所有清醒都当成睡着）
 *   效率     = TST / TIB
 *
 * 「上限」是一个必须传出去的标签，不是内部的中间状态：
 * 拿③当读数去和别的夜比较，等于每天给自己多算一小时。
 *
 * 时刻一律换算成「距这一夜 0 点的分钟数」再算（22:50 → 1370，06:30 → 1830），
 * 这样跨零点不需要任何特判，画时间轴也只是把分钟数映射成百分比。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var DEFAULT = { nightStartHour: 22, dawnHour: 7 };

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function round(v) { return Math.round(v); }

  function cfgOf(options) {
    var o = options || {};
    var n = num(o.nightStartHour);
    var d = num(o.dawnHour);
    return {
      nightStartHour: (n != null && n >= 0 && n <= 23) ? n : DEFAULT.nightStartHour,
      dawnHour: (d != null && d >= 0 && d <= 23) ? d : DEFAULT.dawnHour
    };
  }

  /**
   * "22:50" → 距这一夜 0 点的分钟数。
   * 12 点之前一律算次日：夜是跨零点的，06:30 属于第二天早上。
   * 解析不出来返回 null——空字符串和乱填都不能伪装成 00:00。
   */
  function clockToMin(clock) {
    if (clock == null) return null;
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(clock).trim());
    if (!m) return null;
    var h = Number(m[1]), mi = Number(m[2]);
    if (!(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return null;
    var t = h * 60 + mi;
    if (h < 12) t += 1440;
    return t;
  }

  /** 距 0 点的分钟数 → "HH:MM"。超过 24 点会绕回，只用于显示。 */
  function minToClock(min) {
    if (min == null || !isFinite(min)) return '—';
    var t = ((round(min) % 1440) + 1440) % 1440;
    var h = Math.floor(t / 60), mi = t % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /** 时长（分钟）→ "6h50" / "45 分"。时间轴上放不下「小时」两个字。 */
  function shortDur(min) {
    if (min == null || !isFinite(min)) return '—';
    var m = Math.max(0, round(min));
    var h = Math.floor(m / 60), r = m % 60;
    if (!h) return r + ' 分';
    return h + 'h' + (r < 10 ? '0' : '') + r;
  }

  /** 时长（分钟）→ "8 小时 15 分钟" / "8 小时整"。给人读的完整说法。 */
  function longDur(min) {
    if (min == null || !isFinite(min)) return '—';
    var m = Math.max(0, round(min));
    var h = Math.floor(m / 60), r = m % 60;
    if (!h) return r + ' 分钟';
    return h + ' 小时' + (r ? ' ' + r + ' 分钟' : '整');
  }

  var SOURCE_LABEL = {
    watch: '手表读数',
    derived: '按细节算',
    partial: '按部分细节估',
    upper: '按上限估'
  };

  /**
   * 算这一夜。
   *
   * input:
   *   bed / eye / wake / out  "HH:MM"（上床 / 闭眼 / 醒来 / 离床）
   *   tstMin     手表给的实睡分钟数（可选）
   *   latencyMin 入睡用时（可选，闭眼到睡着）
   *   wasoMin    夜里醒着的累计（可选）
   *   times      醒了几次（只影响显示，不进公式）
   *
   * 返回的 ok 只表示「四个时刻的顺序说得通」。
   * 顺序不对时其余数字依然算得出来，但调用方必须按 ok=false 处理，
   * 理由：床→闭眼→醒→起是一条单向时间线，顺序错了就没有「在床多久」这回事。
   */
  function compute(input, options) {
    var src = input || {};
    var c = cfgOf(options);
    var nightStart = c.nightStartHour * 60;
    var spanMin = ((24 - c.nightStartHour) + c.dawnHour) * 60;

    var bed = clockToMin(src.bed);
    var eye = clockToMin(src.eye);
    var wake = clockToMin(src.wake);
    var out = clockToMin(src.out);

    var tstIn = num(src.tstMin);
    var latency = num(src.latencyMin);
    var waso = num(src.wasoMin);
    var times = num(src.times);
    if (tstIn != null) tstIn = clamp(round(tstIn), 0, 1440);
    if (latency != null) latency = clamp(round(latency), 0, 720);
    if (waso != null) waso = clamp(round(waso), 0, 720);
    if (times != null) times = clamp(round(times), 0, 99);

    var base = {
      cfg: c, nightStart: nightStart, spanMin: spanMin,
      bedMin: bed, eyeMin: eye, wakeMin: wake, outMin: out,
      tstMin: null, tstSource: null, tstIsUpper: false,
      tibMin: 0, upperMin: 0, awakeMin: 0, effPct: 0,
      sleepStartMin: null, sleepEndMin: null, midMin: null,
      latencyMin: latency, wasoMin: waso, times: times, watchedMin: tstIn,
      filled: [bed, eye, wake, out].filter(function (v) { return v != null; }).length,
      pos: { left: 0, width: 0, awakeL: 0, sleep: 0, awakeR: 0 }
    };

    if (bed == null || eye == null || wake == null || out == null) {
      return assign(base, { ok: false, problem: '四个时刻还没填全' });
    }

    var orderOk = bed <= eye && eye < wake && wake <= out;
    var tib = out - bed;
    var upper = wake - eye;

    /* 实睡三选一。注意「填了一半细节」也算数，但必须标成上限：
     * 只填入睡用时、没填夜醒，剩下的清醒时间就无处安放，结果必然偏大。 */
    var hasAny = latency != null || waso != null;
    var hasAll = latency != null && waso != null;
    var deduct = (latency || 0) + (waso || 0);
    var derived = hasAny ? Math.max(0, upper - deduct) : null;

    var tst, source, isUpper;
    if (tstIn != null) {
      tst = tstIn; source = 'watch'; isUpper = false;
    } else if (derived != null) {
      tst = derived; source = hasAll ? 'derived' : 'partial'; isUpper = !hasAll;
    } else {
      tst = upper; source = 'upper'; isUpper = true;
    }
    tst = clamp(tst, 0, Math.max(0, tib));
    base.tstMin = tst;
    base.tstSource = source;
    base.tstIsUpper = isUpper;
    base.tstLabel = SOURCE_LABEL[source];

    var awake = Math.max(0, tib - tst);
    var eff = tib > 0 ? (tst / tib) * 100 : 0;

    /* 睡着的那一刻。有入睡用时就按它；没有就把清醒时间在两头均摊——
     * 这不是假装精确，而是承认「不知道在哪一头」，再把中点放在在床中点。 */
    var sleepStart = latency != null
      ? eye + latency
      : bed + awake / 2;
    sleepStart = clamp(sleepStart, bed, Math.max(bed, out - tst));
    var sleepEnd = Math.min(out, sleepStart + tst);

    assign(base, {
      ok: orderOk,
      problem: orderOk ? null : '时刻顺序对不上',
      tibMin: tib,
      upperMin: upper,
      awakeMin: awake,
      effPct: eff,
      sleepStartMin: sleepStart,
      sleepEndMin: sleepEnd,
      midMin: sleepStart + tst / 2,
      pos: position(bed, sleepStart, sleepEnd, out, nightStart, spanMin)
    });
    return base;
  }

  function assign(target, patch) {
    for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) target[k] = patch[k];
    return target;
  }

  /**
   * 时间轴要的四个百分比。
   * 带子的总长恒等于「在床」：左边留白表示那一刻人还没上床，
   * 不是在说「这段时间缺失」——两者在图上必须长得不一样。
   */
  function position(bed, sleepStart, sleepEnd, out, nightStart, spanMin) {
    function pct(min) { return clamp((min - nightStart) / spanMin * 100, 0, 100); }
    var left = pct(bed);
    var right = pct(out);
    var width = Math.max(0, right - left);
    var tib = Math.max(1, out - bed);
    var a = clamp((sleepStart - bed) / tib * 100, 0, 100);
    var b = clamp((sleepEnd - sleepStart) / tib * 100, 0, 100 - a);
    return {
      left: left, width: width,
      awakeL: a, sleep: b, awakeR: Math.max(0, 100 - a - b)
    };
  }

  /** 这一夜的四个刻度（22:00 / 00:00 / 03:00 / 07:00），给时间轴底下那行用。 */
  function axisMarks(options) {
    var c = cfgOf(options);
    var nightStart = c.nightStartHour * 60;
    var spanMin = ((24 - c.nightStartHour) + c.dawnHour) * 60;
    var dawn = 1440 + c.dawnHour * 60;
    function hourLabel(h) { return (h < 10 ? '0' : '') + h + ':00'; }
    var marks = [
      { min: nightStart, label: hourLabel(c.nightStartHour) },
      { min: 1440, label: '00:00' }
    ];
    /* 中间再放一个刻度，让夜里那段不至于是空白。取夜里一半那一小时。 */
    var midHour = Math.round((nightStart + dawn) / 2 / 60);
    var midMin = (midHour >= 24 ? midHour - 24 : midHour) * 60 + (midHour >= 24 ? 1440 : 0);
    if (midMin > nightStart && midMin < dawn) {
      var mh = midMin >= 1440 ? midMin - 1440 : midMin;
      marks.push({ min: midMin, label: hourLabel(mh / 60) });
    }
    marks.push({ min: dawn, label: hourLabel(c.dawnHour) });
    return marks.map(function (m) {
      return { label: m.label, pct: clamp((m.min - nightStart) / spanMin * 100, 0, 100) };
    });
  }

  /** ISO 时刻 → "HH:MM"，用于把存下来的记录还原成输入框的值。 */
  function isoToClock(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var h = d.getHours(), mi = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /**
   * 一条已存记录（data.js 的 writeSleepTimes 写的那份 extra）→ compute 的入参。
   *
   * tstMin 优先读精确分钟；老记录只有 extra.value（小时，保留一位小数），
   * 用它兜底会差一两分钟，但那是有记录以来就存在的精度，不在读的时候假装更准。
   */
  function fromRecord(extra) {
    var e = extra || {};
    var tst = num(e.tstMin);
    if (tst == null && e.tstWatched && num(e.value) != null) tst = round(num(e.value) * 60);
    return {
      bed: isoToClock(e.bedAt),
      eye: isoToClock(e.attemptAt) || isoToClock(e.bedAt),
      wake: isoToClock(e.wakeAt),
      out: isoToClock(e.outOfBedAt) || isoToClock(e.wakeAt),
      tstMin: tst,
      latencyMin: num(e.latencyMin),
      wasoMin: num(e.wasoMin),
      times: num(e.awakenings)
    };
  }

  /** 只有四个时刻齐了才值得写盘：半截记录会在统计里变成一夜没睡。 */
  function complete(input) {
    var i = input || {};
    return clockToMin(i.bed) != null && clockToMin(i.eye) != null &&
      clockToMin(i.wake) != null && clockToMin(i.out) != null;
  }

  App.Models = App.Models || {};
  App.Models.sleeplog = {
    DEFAULT: DEFAULT,
    cfgOf: cfgOf,
    clockToMin: clockToMin,
    minToClock: minToClock,
    shortDur: shortDur,
    longDur: longDur,
    SOURCE_LABEL: SOURCE_LABEL,
    compute: compute,
    position: position,
    axisMarks: axisMarks,
    isoToClock: isoToClock,
    fromRecord: fromRecord,
    complete: complete
  };
})(window);
