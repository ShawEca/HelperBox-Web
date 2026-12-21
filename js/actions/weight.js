/**
 * weight.js —— 体重专项：单位、按日聚合、趋势与目标的纯规则。
 *
 * 产品行为参考 trale（AGPL-3.0）的“原始读数 + 平滑趋势 + 目标区间”，
 * 以及 openGym（AGPL-3.0）的目标线；本文件为独立实现，未复制其源码。
 *
 * 唯一事实来源仍是 Store.events。内部计算统一使用 kg 和本地自然日，
 * 界面可显示 kg / lb；同一天多次称重全部保留，但日统计只算一个称重日。
 * 这里不做医学诊断，也不把短期波动解释成脂肪变化。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var KG_PER_LB = 0.45359237;
  var DAY_MS = 86400000;

  function number(v) {
    var n = Number(v);
    return v === '' || v == null || !isFinite(n) ? null : n;
  }

  function round(v, digits) {
    if (!isFinite(v)) return null;
    var f = Math.pow(10, digits == null ? 1 : digits);
    return Math.round(v * f) / f;
  }

  function pad2(n) { return ('0' + n).slice(-2); }

  function dateKey(value) {
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function dayStart(value) {
    var d = value == null ? new Date() : new Date(value);
    if (isNaN(d.getTime())) return null;
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function addDays(value, n) {
    var d = dayStart(value);
    d.setDate(d.getDate() + n);
    return d;
  }

  /** 以本地日历计算天数差，避免夏令时和 UTC 日期字符串造成偏移。 */
  function dayDiff(a, b) {
    var x = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    var y = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((y - x) / DAY_MS);
  }

  function normalizeUnit(unit) {
    return unit === 'lb' || unit === '磅' ? 'lb' : 'kg';
  }

  function toKg(value, unit) {
    var n = number(value);
    if (n == null || n <= 0) return null;
    return normalizeUnit(unit) === 'lb' ? n * KG_PER_LB : n;
  }

  function fromKg(value, unit) {
    var n = number(value);
    if (n == null) return null;
    return normalizeUnit(unit) === 'lb' ? n / KG_PER_LB : n;
  }

  function display(valueKg, unit, digits) {
    var n = fromKg(valueKg, unit);
    return n == null ? '—' : n.toFixed(digits == null ? 1 : digits);
  }

  /** 新记录优先读 kg；旧记录没有 kg 时，按它当时的 extra.unit / 工具单位解释。 */
  function eventKg(e, fallbackUnit) {
    if (!e || !e.extra) return null;
    var ex = e.extra;
    var kg = number(ex.kg);
    if (kg != null && kg > 0) return kg;
    var unit = ex.unit === 'lb' || ex.unit === 'kg' ? ex.unit : fallbackUnit;
    return toKg(ex.value, unit);
  }

  function eventTime(e) {
    var t = new Date(e && e.startedAt).getTime();
    return isFinite(t) ? t : null;
  }

  function validEvents(events, fallbackUnit) {
    return (events || []).map(function (e) {
      var kg = eventKg(e, fallbackUnit);
      var at = eventTime(e);
      if (kg == null || at == null) return null;
      return { event: e, id: e.id, at: at, date: dateKey(at), kg: kg };
    }).filter(Boolean).sort(function (a, b) {
      return a.at - b.at || String(a.event.createdAt || '').localeCompare(String(b.event.createdAt || ''));
    });
  }

  /**
   * 按本地自然日聚合。days 只生成有记录的日期；
   * dailySeries 会另外补齐范围内的缺失日期，供图表使用。
   */
  function daily(events, options) {
    options = options || {};
    var unit = options.unit || 'kg';
    var since = options.since == null ? null : new Date(options.since).getTime();
    var until = options.until == null ? null : new Date(options.until).getTime();
    var groups = Object.create(null);
    validEvents(events, unit).forEach(function (r) {
      if (since != null && r.at < since) return;
      if (until != null && r.at > until) return;
      if (!groups[r.date]) groups[r.date] = { date: r.date, ms: dayStart(r.at).getTime(), values: [], events: [] };
      groups[r.date].values.push(r.kg);
      groups[r.date].events.push(r.event);
    });
    return Object.keys(groups).sort().map(function (key) {
      var g = groups[key];
      var sum = g.values.reduce(function (a, b) { return a + b; }, 0);
      return {
        date: key,
        ms: g.ms,
        kg: sum / g.values.length,
        minKg: Math.min.apply(null, g.values),
        maxKg: Math.max.apply(null, g.values),
        count: g.values.length,
        events: g.events
      };
    });
  }

  function mean(values) {
    if (!values.length) return null;
    return values.reduce(function (a, b) { return a + b; }, 0) / values.length;
  }

  function median(values) {
    if (!values.length) return null;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /** 最近 N 个自然日，而不是最近 N 条事件；至少 minDays 个称重日才给中位数。 */
  function baseline(events, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var days = Number(options.days) || 14;
    var since = addDays(now, -(days - 1));
    var rows = daily(events, {
      unit: options.unit,
      since: since.getTime(),
      until: options.until || now
    });
    var med = median(rows.map(function (r) { return r.kg; }));
    var minDays = Number(options.minDays) || 5;
    return {
      median: rows.length >= minDays ? med : null,
      count: rows.length,
      eventCount: rows.reduce(function (n, r) { return n + r.count; }, 0),
      days: days,
      minDays: minDays,
      since: dateKey(since),
      enough: rows.length >= minDays
    };
  }

  function windowStats(events, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var end = options.until ? new Date(options.until) : now;
    var days = Number(options.days) || 7;
    var start = options.since ? new Date(options.since) : addDays(end, -(days - 1));
    var rows = daily(events, { unit: options.unit, since: start.getTime(), until: end.getTime() });
    var avg = mean(rows.map(function (r) { return r.kg; }));
    return {
      averageKg: avg,
      minKg: rows.length ? Math.min.apply(null, rows.map(function (r) { return r.minKg; })) : null,
      maxKg: rows.length ? Math.max.apply(null, rows.map(function (r) { return r.maxKg; })) : null,
      changeKg: rows.length >= 2 ? rows[rows.length - 1].kg - rows[0].kg : null,
      count: rows.length,
      eventCount: rows.reduce(function (n, r) { return n + r.count; }, 0),
      rows: rows,
      since: dateKey(start),
      until: dateKey(end)
    };
  }

  /** 周一为一周起点；返回本周和上周的日均，未记录日不填 0。 */
  function weekComparison(events, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var today = dayStart(now);
    var mondayOffset = (today.getDay() + 6) % 7;
    var thisStart = addDays(today, -mondayOffset);
    var lastStart = addDays(thisStart, -7);
    var lastEnd = addDays(thisStart, -1);
    lastEnd.setHours(23, 59, 59, 999);
    var thisWeek = windowStats(events, {
      unit: options.unit, since: thisStart, until: now
    });
    var lastWeek = windowStats(events, {
      unit: options.unit, since: lastStart, until: lastEnd
    });
    return {
      thisWeek: thisWeek,
      lastWeek: lastWeek,
      deltaKg: thisWeek.averageKg != null && lastWeek.averageKg != null
        ? thisWeek.averageKg - lastWeek.averageKg : null
    };
  }

  /**
   * 以日期为 x 的最小二乘斜率。至少 7 个称重日且跨度不少于 7 天，
   * 否则只返回原始均值，不输出速度或预测。
   */
  function trend(events, options) {
    options = options || {};
    var days = Number(options.days) || 28;
    var now = options.now ? new Date(options.now) : new Date();
    var since = addDays(now, -(days - 1));
    var rows = daily(events, {
      unit: options.unit, since: since.getTime(), until: options.until || now
    });
    var minDays = Number(options.minDays) || 7;
    var minSpan = Number(options.minSpan) || 7;
    var enough = rows.length >= minDays && rows.length >= 2 &&
      dayDiff(dayStart(rows[0].ms), dayStart(rows[rows.length - 1].ms)) >= minSpan;
    if (!enough) {
      return {
        slopeKgPerDay: null,
        weeklyChangeKg: null,
        currentKg: rows.length ? rows[rows.length - 1].kg : null,
        count: rows.length,
        enough: false,
        rows: rows,
        days: days
      };
    }
    var origin = dayStart(rows[0].ms);
    var points = rows.map(function (r) {
      return { x: dayDiff(origin, dayStart(r.ms)), y: r.kg };
    });
    var mx = mean(points.map(function (p) { return p.x; }));
    var my = mean(points.map(function (p) { return p.y; }));
    var denom = points.reduce(function (n, p) { return n + Math.pow(p.x - mx, 2); }, 0);
    var numer = points.reduce(function (n, p) { return n + (p.x - mx) * (p.y - my); }, 0);
    var slope = denom ? numer / denom : 0;
    var last = points[points.length - 1];
    return {
      slopeKgPerDay: slope,
      weeklyChangeKg: slope * 7,
      monthlyChangeKg: slope * 30,
      currentKg: my + slope * (last.x - mx),
      lastDailyKg: last.y,
      count: rows.length,
      enough: true,
      rows: rows,
      days: days,
      firstDate: rows[0].date,
      lastDate: rows[rows.length - 1].date
    };
  }

  function goalInfo(tool, profile, baselineApi) {
    var p = (tool && tool.params) || {};
    var goalType = null;
    var targetKg = null;
    var source = null;
    if (number(p.personalTarget) != null && Number(p.personalTarget) > 0) {
      /* v57 之前的 personalTarget 与工具 unit 同口径；显式迁移后 goalUnit=kg。 */
      var targetUnit = p.goalUnit === 'kg' || p.weightGoalMigrated === true ? 'kg' : (p.unit || 'kg');
      targetKg = toKg(p.personalTarget, targetUnit);
      source = '手动设置';
    }
    if (targetKg == null && baselineApi && baselineApi.weightTarget) {
      var b = baselineApi.weightTarget(tool);
      if (b && number(b.value) != null && Number(b.value) > 0) {
        targetKg = toKg(b.value, 'kg');
        source = b.source || '个人档案';
      }
    }
    if (targetKg == null && p.useDefaultTarget === true && number(p.target) > 0) {
      targetKg = toKg(p.target, p.goalUnit || p.unit || 'kg');
      source = '默认参照';
    }
    if (profile) {
      if (profile.baseline && profile.baseline.goal) goalType = profile.baseline.goal.goalType;
      if (!goalType) goalType = profile.goalType || null;
    }
    if (['lose', 'maintain', 'gain'].indexOf(goalType) < 0) goalType = null;
    var toleranceKg = number(p.maintainToleranceKg);
    if (toleranceKg == null || toleranceKg < 0 || toleranceKg > 20) toleranceKg = 1;
    return {
      targetKg: targetKg,
      goalType: goalType,
      source: source,
      toleranceKg: toleranceKg,
      hasTarget: targetKg != null
    };
  }

  function goalAssessment(currentKg, goal) {
    if (!goal || goal.targetKg == null || currentKg == null) {
      return { state: 'unset', text: '未设置目标', deltaKg: null };
    }
    var target = goal.targetKg;
    var type = goal.goalType;
    var delta = currentKg - target;
    if (type === 'lose') {
      if (delta <= 0) return { state: 'reached', deltaKg: delta, text: '已到目标或更低' };
      return { state: 'ahead', deltaKg: delta, text: '距目标还有 ' + round(delta, 1) + ' kg' };
    }
    if (type === 'gain') {
      if (delta >= 0) return { state: 'reached', deltaKg: delta, text: '已到目标或更高' };
      return { state: 'ahead', deltaKg: -delta, text: '距目标还有 ' + round(-delta, 1) + ' kg' };
    }
    if (type === 'maintain') {
      var tol = goal.toleranceKg;
      if (Math.abs(delta) <= tol) {
        return { state: 'reached', deltaKg: delta, text: '在保持区间内' };
      }
      return {
        state: 'ahead',
        deltaKg: delta,
        text: delta > 0 ? '高于保持区间 ' + round(delta - tol, 1) + ' kg'
          : '低于保持区间 ' + round(-delta - tol, 1) + ' kg'
      };
    }
    /* 只填了目标体重、没选方向时，不擅自套用保持区间。 */
    if (Math.abs(delta) < 0.05) {
      return { state: 'reached', deltaKg: delta, text: '已到目标附近' };
    }
    return { state: 'ahead', deltaKg: delta, text: '距目标还有 ' + round(Math.abs(delta), 1) + ' kg' };
  }

  /** 仅在趋势方向确实朝向目标时给出数学估算，不承诺日期。 */
  function targetEta(trendInfo, goal) {
    if (!trendInfo || !trendInfo.enough || !goal || goal.targetKg == null || trendInfo.currentKg == null) return null;
    var slope = trendInfo.slopeKgPerDay;
    var current = trendInfo.currentKg;
    var target = goal.targetKg;
    var remaining = target - current;
    if (goal.goalType === 'lose' || (!goal.goalType && remaining < 0)) {
      if (slope >= -0.005 || remaining >= 0) return null;
    } else if (goal.goalType === 'gain' || (!goal.goalType && remaining > 0)) {
      if (slope <= 0.005 || remaining <= 0) return null;
    } else {
      return null;
    }
    var days = Math.ceil(Math.abs(remaining / slope));
    if (!isFinite(days) || days < 1 || days > 3650) return null;
    return { days: days, date: dateKey(addDays(new Date(), days)) };
  }

  /** 首次设置目标时的起点用于进度条；没有可靠起点时不显示百分比。 */
  function goalProgress(startKg, currentKg, targetKg, goalType) {
    if ([startKg, currentKg, targetKg].some(function (v) { return !isFinite(v); })) return null;
    var total = Math.abs(targetKg - startKg);
    if (total < 0.1) return null;
    var moved = goalType === 'gain' ? currentKg - startKg : startKg - currentKg;
    return Math.max(0, Math.min(100, Math.round(moved / total * 100)));
  }

  /** 完整图表数据：真实日期横轴、日均值与 7 个称重日滚动均值。 */
  function chartSeries(events, options) {
    options = options || {};
    var unit = options.unit || 'kg';
    var range = options.range || '3m';
    var now = options.now ? new Date(options.now) : new Date();
    var days = ({ '1m': 30, '3m': 90, '6m': 180, '1y': 365, all: null })[range] || 90;
    var allRows = daily(events, { unit: unit });
    var start = days ? addDays(now, -(days - 1)) : (allRows.length ? dayStart(allRows[0].ms) : addDays(now, -89));
    var output = [];
    allRows.forEach(function (r, i) {
      /* 平滑值可以使用视窗之前的称重日；只过滤输出，不截断计算样本。 */
      if (r.ms < start.getTime() || r.ms > now.getTime()) return;
      var previous = allRows.slice(Math.max(0, i - 6), i + 1).map(function (x) { return x.kg; });
      output.push({
        date: r.date,
        ms: r.ms,
        rawKg: r.kg,
        count: r.count,
        average7Kg: mean(previous),
        events: r.events
      });
    });
    return {
      rows: output,
      start: dateKey(start),
      end: dateKey(now),
      unit: normalizeUnit(unit),
      hasMoreBefore: allRows.length > output.length
    };
  }

  function validateRecord(tool, kind, extra) {
    if (!tool || tool.name !== '体重' || !extra || typeof extra !== 'object') return null;
    if (extra.note && String(extra.note).length > 200) return '体重备注最多 200 个字';
    if (extra.kg != null) {
      var kg = number(extra.kg);
      if (kg == null || kg < 2 || kg > 400) return '体重换算成 kg 后超出 2–400 kg 量程';
    }
    return null;
  }

  App.Weight = {
    KG_PER_LB: KG_PER_LB,
    dateKey: dateKey,
    dayStart: dayStart,
    addDays: addDays,
    normalizeUnit: normalizeUnit,
    toKg: toKg,
    fromKg: fromKg,
    display: display,
    eventKg: eventKg,
    daily: daily,
    median: median,
    baseline: baseline,
    windowStats: windowStats,
    weekComparison: weekComparison,
    trend: trend,
    goalInfo: goalInfo,
    goalAssessment: goalAssessment,
    targetEta: targetEta,
    goalProgress: goalProgress,
    chartSeries: chartSeries,
    validateRecord: validateRecord,
    round: round
  };
})(window);
