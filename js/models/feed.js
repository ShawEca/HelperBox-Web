/**
 * feed.js —— 取数层：把账本里的原始事件整理成模型层的入参。
 *
 * 为什么需要这一层：debt / nap / caffeine / circadian / forecast 全是纯函数，
 * 它们不认识 App.Store 的事件长什么样。没有这一层，每个调用点都要自己记
 * 「睡眠时长在 n.hours、咖啡因在 extra.caffeineMg、自评在 extra.level」，
 * 记错一次就静默算出个像模像样的错数。
 *
 * 三条边界：
 *   1. 只做形状转换，不做判断。这里不决定「欠多少算多」，那是 forecast 的事。
 *   2. 拿不到就返回空，不抛错、也不编一个默认值。缺数据要能被上层看见。
 *   3. 不认「夜」这个概念。夜边界是 modes/night 的事，调用方传时间窗口进来。
 *      这样这一层不会和 data.js 的 nightKeyOf 变成两份实现。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  /** 咖啡因回溯多久。最长半衰期 15 小时，两个半衰期后残留不足四分之一。 */
  var DEFAULT_CAFFEINE_WINDOW_H = 36;

  function toDate(value) {
    if (value == null) return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    var d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function positive(n) {
    var v = Number(n);
    return isFinite(v) && v > 0 ? v : null;
  }

  /* ───────────────────────── 睡眠 ───────────────────────── */

  /**
   * App.Sleep.summarize() 的结果 → 判断层要的 nights。
   *
   * summarize 的元素字段很全（bedAt/attemptAt/wakeAt/outOfBedAt/latencyMin/…），
   * 但模型层只需要四件：哪一夜、睡了几小时、几点躺下、几点起。
   * 入睡取 attemptAt（真正闭眼）而不是 bedAt（上床），没有就退回去。
   */
  function nightsFrom(summary, options) {
    options = options || {};
    var list = (summary && summary.nights) || [];
    var limit = positive(options.limit);
    var out = [];

    for (var i = 0; i < list.length; i++) {
      var n = list[i] || {};
      var hours = Number(n.hours);
      if (!isFinite(hours) || hours <= 0) continue;
      out.push({
        key: n.key || null,
        hours: round1(hours),
        sleepAt: n.attemptAt || n.bedAt || null,
        wakeAt: n.wakeAt || n.outOfBedAt || null
      });
      if (limit && out.length >= limit) break;
    }
    return out;
  }

  /** 取两端齐全的段，按入睡时间升序。circadian 要它来知道哪几段在睡。 */
  function segmentsFrom(nights) {
    var out = [];
    for (var i = 0; i < (nights || []).length; i++) {
      var n = nights[i] || {};
      var a = toDate(n.sleepAt);
      var b = toDate(n.wakeAt);
      if (!a || !b || b.getTime() <= a.getTime()) continue;
      out.push({ sleepAt: a, wakeAt: b });
    }
    out.sort(function (x, y) { return x.sleepAt.getTime() - y.sleepAt.getTime(); });
    return out;
  }

  /* ───────────────────────── 咖啡因 ───────────────────────── */

  /**
   * 摄入事件 → 咖啡因剂量。
   *
   * 只认 extra.caffeineMg > 0 的 sample。茶、可乐、奶茶都是 sample，
   * 咖啡因含量在录入时就算好了，这里不重算。
   */
  function dosesFrom(events, options) {
    options = options || {};
    var from = toDate(options.from);
    var to = toDate(options.to);
    var out = [];

    for (var i = 0; i < (events || []).length; i++) {
      var e = events[i] || {};
      var mg = positive(e.extra && e.extra.caffeineMg);
      if (!mg) continue;
      var at = toDate(e.startedAt || e.at);
      if (!at) continue;
      if (from && at.getTime() < from.getTime()) continue;
      if (to && at.getTime() > to.getTime()) continue;
      out.push({ at: at, mg: round1(mg), itemName: (e.extra && e.extra.itemName) || null });
    }
    out.sort(function (x, y) { return x.at.getTime() - y.at.getTime(); });
    return out;
  }

  /** 回溯窗口的起点。默认 36 小时，够覆盖最长半衰期的两轮衰减。 */
  function caffeineFrom(now, options) {
    options = options || {};
    var at = toDate(now);
    if (!at) return null;
    var h = positive(options.windowHours) || DEFAULT_CAFFEINE_WINDOW_H;
    return new Date(at.getTime() - h * 3600000);
  }

  /* ───────────────────────── 自评 ───────────────────────── */

  /** 最近一次清醒度自评（1–5）。没有就返回 null，不拿「3 分」冒充。 */
  function alertnessFrom(events) {
    var best = null;
    var bestAt = -Infinity;

    for (var i = 0; i < (events || []).length; i++) {
      var e = events[i] || {};
      if (e.kind !== 'alertness') continue;
      var lv = Math.round(Number(e.extra && e.extra.level));
      if (!(lv >= 1 && lv <= 5)) continue;
      var at = toDate(e.startedAt);
      var t = at ? at.getTime() : 0;
      if (t >= bestAt) {
        bestAt = t;
        best = { level: lv, at: at };
      }
    }
    return best;
  }

  /* ───────────────────────── 进食 ───────────────────────── */

  /** 热量字段在不同录入路径下叫法不同，按优先级取第一个有值的。 */
  function kcalOf(event) {
    var x = (event && event.extra) || {};
    var v = positive(x.energyKcal) || positive(x.kcal) || positive(x.calories);
    if (v) return v;
    /* 卡路里工具把数值和单位写在 extra 里；老记录才写在事件顶层。 */
    if (positive(x.value) && (x.unit === 'kcal' || (event && event.unit === 'kcal'))) return positive(x.value);
    if (event && event.unit === 'kcal') return positive(event.value);
    return null;
  }

  /**
   * 落在 [from, to) 里的进食事件。夜宵、「这一夜吃了什么」都用它。
   * 窗口由调用方给——夜边界不归这一层管。
   */
  function intakesIn(events, from, to) {
    var a = toDate(from);
    var b = toDate(to);
    if (!a || !b) return [];
    var out = [];

    for (var i = 0; i < (events || []).length; i++) {
      var e = events[i] || {};
      if (e.kind !== 'sample') continue;
      var at = toDate(e.startedAt);
      if (!at) continue;
      if (at.getTime() < a.getTime() || at.getTime() >= b.getTime()) continue;
      out.push({
        at: at,
        title: e.title || '',
        kcal: kcalOf(e),
        caffeineMg: positive(e.extra && e.extra.caffeineMg),
        toolId: e.toolId || null
      });
    }
    out.sort(function (x, y) { return x.at.getTime() - y.at.getTime(); });
    return out;
  }

  /* ───────────────────────── 天亮 ───────────────────────── */

  /** 下一个天亮时刻。与 nap.js 同口径：已经过了今天的天亮，就算明天。 */
  function nextDawn(now, dawnHour) {
    var at = toDate(now);
    if (!at) return null;
    var h = dawnHour == null ? 7 : Number(dawnHour);
    if (!isFinite(h)) h = 7;
    var whole = Math.floor(h);
    var d = new Date(at.getTime());
    d.setHours(whole, Math.round((h - whole) * 60), 0, 0);
    if (d.getTime() <= at.getTime()) d.setDate(d.getDate() + 1);
    return d;
  }

  /* ───────────────────────── 总装 ───────────────────────── */

  /**
   * 把四路数据拼成 forecast.judge 的入参。前端到这一步就只差一个按钮。
   *
   * 所有字段都可以单独覆盖；给了 summary 就不必再给 nights，给了 events
   * 就不必再算 doses。这是「能自动就自动，不能自动就明说」的折中。
   */
  function judgeInput(options) {
    options = options || {};
    var now = toDate(options.now) || new Date();

    var nights = options.nights || nightsFrom(options.summary, { limit: options.limit });
    var segments = options.segments || segmentsFrom(nights);

    var doses = options.doses;
    if (!doses) {
      var from = caffeineFrom(now, { windowHours: options.caffeineWindowHours });
      doses = dosesFrom(options.events, { from: from, to: now });
    }

    var self = null;
    if (options.alertnessSelf != null) {
      var given = Math.round(Number(options.alertnessSelf));
      if (given >= 1 && given <= 5) self = given;
    }
    if (self == null) {
      var last = alertnessFrom(options.events);
      self = last ? last.level : null;
    }

    var goal = positive(options.goal);

    return {
      now: now,
      atDawn: options.atDawn || nextDawn(now, options.dawnHour),
      nights: nights,
      goal: goal,
      segments: segments,
      caffeineDoses: doses,
      alertnessSelf: self,
      thresholds: options.thresholds
    };
  }

  App.Models = App.Models || {};
  App.Models.feed = {
    DEFAULT_CAFFEINE_WINDOW_H: DEFAULT_CAFFEINE_WINDOW_H,
    nightsFrom: nightsFrom,
    segmentsFrom: segmentsFrom,
    dosesFrom: dosesFrom,
    caffeineFrom: caffeineFrom,
    alertnessFrom: alertnessFrom,
    kcalOf: kcalOf,
    intakesIn: intakesIn,
    nextDawn: nextDawn,
    judgeInput: judgeInput
  };
})(window);
