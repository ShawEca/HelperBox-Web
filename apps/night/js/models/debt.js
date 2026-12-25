/**
 * debt.js —— 睡眠债与恢复节奏。纯算术，不读 store、不碰 DOM、不看当前时间。
 *
 * 为什么单独成层：「睡眠账」要同时回答三个问题——欠了多少、连着欠了几夜、
 * 还要几晚才还得掉。这三件事只跟「逐夜睡眠时长 + 目标」有关，跟事件存在哪、
 * 界面长什么样无关，所以放 models/ 而不是 modes/night/data.js。
 *
 * 两种口径并存，不是重复：
 *   window  最近 N 夜累计缺口。单夜睡过头会产生负缺口，可以冲抵同一窗口里的
 *           欠账，但总额截到 0——「睡眠盈余」不该变成可以攒着花的资产。
 *   rolling 从最近一夜往回加，碰到「睡够」的夜就停并清零。这是 data.js 里
 *           rollingDebt 的口径，回答的是「这一轮连续熬夜累计欠了多少」。
 * 前者看长期负担，后者看当前这一轮的连续性。用哪个由调用方决定，这里不替它选。
 *
 * 入参 nights 必须「最新在前」。这个顺序由调用方保证（sleep.js 的
 * summarize().nights 就是这个顺序），这里不再二次排序——同一份数据在两处
 * 排出两种顺序，是最难查的那类 bug。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  /* 14 夜是睡眠债研究的常用窗口：短到还能反映「最近」，长到不至于被单夜扰动。 */
  var DEFAULT_WINDOW = 14;
  /* 每晚多睡 1.5 小时，比一次睡 10 小时更接近实际能做到的补法。 */
  var DEFAULT_RECOVER_PER_NIGHT = 1.5;
  /* 保守口径：欠 1 小时约需 4 天完全恢复。只作提示，不与「恢复夜数」混用。 */
  var HOURS_PER_DAY = 4;

  function round1(n) { return Math.round(Number(n) * 10) / 10; }

  /** 只接受有限的非负数值；其余一律当作「这夜没数据」，不要当成 0 小时。 */
  function num(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) && n >= 0 ? n : null;
  }

  function requireGoal(opts) {
    var goal = Number(opts && opts.goal);
    if (!(goal > 0)) throw new Error('睡眠目标要大于 0');
    return goal;
  }

  function sizeOf(opts) {
    var w = Number(opts && opts.window);
    return w > 0 ? Math.round(w) : DEFAULT_WINDOW;
  }

  /** 把外部列表整理成统一的逐夜行。缺数据的夜保留位置，标 hasData:false。 */
  function rows(nights, goal, windowSize) {
    var list = nights || [];
    var n = Math.min(list.length, windowSize);
    var out = [];
    for (var i = 0; i < n; i++) {
      var it = list[i] || {};
      var h = num(it.hours);
      out.push({
        key: it.key == null ? null : String(it.key),
        hours: h,
        gap: h == null ? null : round1(goal - h),
        hasData: h != null
      });
    }
    return out;
  }

  /**
   * 最近几夜的连续状态。
   *
   * 从最新一夜往回数，类型一变就停；遇到缺数据也停——断了一天再说「连续五天」
   * 是编的。类型只有两种：short（不足目标）与 ok（达到或超过）。
   */
  function streakOf(list) {
    var out = { type: null, days: 0, since: null };
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r.hasData) break;
      var t = r.gap > 0 ? 'short' : 'ok';
      if (out.type == null) {
        out.type = t;
        out.days = 1;
        out.since = r.key;
      } else if (out.type === t) {
        out.days++;
        out.since = r.key;
      } else break;
    }
    return out;
  }

  /**
   * 窗口累计口径。
   *
   * 返回的 hours 已经截到 0。rawHours 保留原始净和（可能为负），
   * 用来判断「这个窗口其实是盈余的」，不要让调用方从 0 反推。
   */
  function compute(opts) {
    opts = opts || {};
    var goal = requireGoal(opts);
    var windowSize = sizeOf(opts);
    var list = rows(opts.nights, goal, windowSize);

    var counted = 0, missing = 0, sum = 0, raw = 0;
    var shortNights = 0, enoughNights = 0;
    var minHours = null, maxHours = null;

    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r.hasData) { missing++; continue; }
      counted++;
      sum += r.hours;
      raw += r.gap;
      if (r.gap > 0) shortNights++; else enoughNights++;
      if (minHours == null || r.hours < minHours) minHours = r.hours;
      if (maxHours == null || r.hours > maxHours) maxHours = r.hours;
    }

    var hours = raw > 0 ? round1(raw) : 0;
    var perNight = Number(opts.recoverPerNight) > 0
      ? Number(opts.recoverPerNight)
      : DEFAULT_RECOVER_PER_NIGHT;

    return {
      goal: round1(goal),
      window: windowSize,
      span: list.length,
      hours: hours,
      rawHours: round1(raw),
      counted: counted,
      missing: missing,
      shortNights: shortNights,
      enoughNights: enoughNights,
      avgHours: counted ? round1(sum / counted) : null,
      minHours: minHours,
      maxHours: maxHours,
      streak: streakOf(list),
      recovery: {
        perNight: round1(perNight),
        nights: hours > 0 ? Math.ceil(hours / perNight) : 0,
        /* 只用来在界面上说一句「约」，不要当排程依据。 */
        conservativeDays: hours > 0 ? Math.ceil(hours * HOURS_PER_DAY) : 0,
        referenceOnly: true
      },
      nights: list
    };
  }

  /**
   * 滚动口径。输出字段与 data.js 的 rollingDebt 一致（hours / nights /
   * clearedAt / goal），将来 data.js 可以改成直接调这里，不必维护两份。
   *
   * 缺数据的夜跳过而不是中断：跳过一夜不改变「这一轮」的连续性判断，
   * 这是与 window 口径不同的地方——那里窗口是固定的，这里只数「已有的夜」。
   */
  function rolling(opts) {
    opts = opts || {};
    var goal = requireGoal(opts);
    var windowSize = sizeOf(opts);
    var list = rows(opts.nights, goal, windowSize);

    var acc = 0;
    var used = [];
    var clearedAt = null;

    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r.hasData) continue;
      if (r.gap <= 0) { clearedAt = r.key; break; }
      acc += r.gap;
      used.push({ key: r.key, gap: r.gap, hours: r.hours });
    }

    return { hours: round1(acc), nights: used, clearedAt: clearedAt, goal: round1(goal) };
  }

  App.Models = App.Models || {};
  App.Models.debt = {
    DEFAULT_WINDOW: DEFAULT_WINDOW,
    DEFAULT_RECOVER_PER_NIGHT: DEFAULT_RECOVER_PER_NIGHT,
    compute: compute,
    rolling: rolling
  };
})(window);
