/**
 * forecast.js —— 今夜判断。把债、清醒度、咖啡因合成一句话，并说清为什么。
 *
 * 这一层只做「汇总」和「排序」，不做新的计算：债来自 debt，曲线来自 circadian，
 * 残留来自 caffeine（口径与 nutrition.js 的 residualAt 一致）。
 *
 * 三条原则：
 *   1. 结论永远带依据。没有 reasons 的结论等于命令，而这个应用不命令人。
 *   2. 拿不准就说拿不准。数据不够时给 unknown，不给一个看起来很确定的猜测。
 *   3. 阈值只在这里定义。首页、工具箱和判断页都消费同一份结果。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var DEFAULT_THRESHOLDS = {
    debtStop: 6,      /* 欠到这个程度，再加时就是纯亏 */
    debtCare: 3,      /* 开始值得提醒 */
    alertnessStop: 2, /* 自评已经很困，主观感受优先 */
    alertnessCare: 3  /* 自评只剩一般，开始值得提醒 */
  };

  var LABELS = {
    stop: '该收工了',
    care: '要留神',
    steady: '可以按计划',
    unknown: '数据不够'
  };

  function M() { return (App && App.Models) || {}; }

  function toDate(v) {
    if (v instanceof Date) return new Date(v.getTime());
    var d = new Date(v == null ? Date.now() : v);
    if (isNaN(d.getTime())) throw new Error('时间不合法');
    return d;
  }

  function thresholds(over) {
    var out = {};
    for (var k in DEFAULT_THRESHOLDS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_THRESHOLDS, k)) out[k] = DEFAULT_THRESHOLDS[k];
    }
    if (over) {
      for (var j in over) {
        if (Object.prototype.hasOwnProperty.call(DEFAULT_THRESHOLDS, j) && isFinite(Number(over[j]))) {
          out[j] = Number(over[j]);
        }
      }
    }
    return out;
  }

  /** 多剂量累加残留。统一交给 caffeine 模块，避免两处半衰期口径漂移。 */
  function residualAt(doses, at, halfLifeH) {
    var ca = M().caffeine;
    if (!ca || !ca.residualAt) throw new Error('咖啡因模型未加载');
    return ca.residualAt(doses, at, halfLifeH);
  }

  /**
   * 由明天第一件事倒推最晚躺下时刻。纯函数，页面与数据层都不另写一套。
   * 第一件事已来不及准备时，明确返回 missed，不把时间硬掰到天亮；
   * 倒推结果晚于天亮时封顶在天亮（capped），不让「建议躺下」落在天亮之后。
   */
  function plan(opts) {
    opts = opts || {};
    var now = toDate(opts.now);
    var firstAt = toDate(opts.firstAt);
    var dawn = opts.dawn ? toDate(opts.dawn) : null;
    var prep = Math.max(0, Math.round(Number(opts.prepMinutes) || 0));
    var latest = new Date(firstAt.getTime() - prep * 60000);
    var capped = false;
    if (dawn && latest.getTime() > dawn.getTime()) {
      latest = new Date(dawn.getTime());
      capped = true;
    }
    return {
      firstAt: firstAt,
      prepMinutes: prep,
      latestBedAt: latest,
      capped: capped,
      missed: latest.getTime() < now.getTime(),
      minutesLeft: Math.round((latest.getTime() - now.getTime()) / 60000)
    };
  }

  /**
   * @param {Object} opts
   *   now            现在
   *   atDawn         今夜结束（天亮）时刻，用来算咖啡因残留
   *   nights         逐夜睡眠，最新在前（给 debt）
   *   goal           睡眠目标
   *   segments       睡眠段（给 circadian）
   *   shift          时型偏移
   *   alertnessSelf  最近一次 1–5 自评
   *   caffeineDoses  [{ at, mg }]
   *   halfLifeH      半衰期，缺省 5
   *   thresholds     覆盖 DEFAULT_THRESHOLDS
   *   debt           可选：data.rollingDebt 已算好的滚动债，避免两处口径混用
   *   live           false 表示白天回看，不生成夜间建议
   */
  function judge(opts) {
    opts = opts || {};
    var now = toDate(opts.now);
    var th = thresholds(opts.thresholds);
    var level = 'steady';
    var reasons = [];
    var actions = [];
    var detail = {};

    /* 白天只回看，不把昨天的困倦当成此刻的建议。 */
    if (opts.live === false) {
      return {
        now: now, level: 'day', label: '白天不判断', reason: '入夜之后才有「该不该熬」这回事。',
        reasons: [], actions: [], minutesToDawn: null, detail: detail
      };
    }

    function raise(to) {
      var rank = { steady: 0, care: 1, stop: 2 };
      if ((rank[to] || 0) > (rank[level] || 0)) level = to;
    }

    /* 理由要自带等级。主句只显示 reasons[0]，不排序的话「欠 4.5 小时」（care）
     * 会盖住「正处在最困区间」（stop）——结论写着收工，理由却给了个次要原因。 */
    function note(key, lv, text) {
      reasons.push({ key: key, level: lv, text: text });
    }

    /* 睡眠债。空数组也是 truthy——不拦住它，detail.debt 会被设成 {hours:0}，
     * 于是「一条记录都没有」被当成「睡了但没欠」，新账本打开就是「按计划」。 */
    var D = M().debt;
    if (opts.debt && typeof opts.debt.hours === 'number') {
      detail.debt = opts.debt;
      if (detail.debt.hours >= th.debtStop) {
        raise('stop');
        note('debt', 'stop', '这一轮已经欠了 ' + detail.debt.hours + ' 小时，再加时只会把债滚大');
      } else if (detail.debt.hours >= th.debtCare) {
        raise('care');
        note('debt', 'care', '这一轮欠了 ' + detail.debt.hours + ' 小时');
      }
    } else if (D && opts.nights && opts.nights.length && Number(opts.goal) > 0) {
      var debt = D.compute({
        nights: opts.nights,
        goal: opts.goal,
        window: opts.window,
        recoverPerNight: opts.recoverPerNight
      });
      detail.debt = debt;
      if (debt.hours >= th.debtStop) {
        raise('stop');
        note('debt', 'stop', '这一轮已经欠了 ' + debt.hours + ' 小时，再加时只会把债滚大');
      } else if (debt.hours >= th.debtCare) {
        raise('care');
        note('debt', 'care', '这一轮欠了 ' + debt.hours + ' 小时');
      }
    }

    /* 清醒度曲线 */
    var C = M().circadian;
    if (C) {
      var s0 = opts.s0 != null ? opts.s0 :
        (C.sAfterLastSleep ? C.sAfterLastSleep(opts.segments) : null);
      var alertness = C.at({ at: now, segments: opts.segments, shift: opts.shift, s0: s0 });
      detail.alertness = alertness;
      if (alertness.asleep) {
        note('asleep', 'steady', '这会儿落在你的睡眠段里');
      } else       if (alertness.band.band === 'very-sleepy') {
        raise('stop');
        note('alertness', 'stop', '现在正处在最困的区间');
      } else if (alertness.band.band === 'sleepy') {
        raise('care');
        note('alertness', 'care', '现在已经偏困');
      }
    }

    /* 自评：主观感受压过模型时，以自评为准——人比模型更早知道自己在撑 */
    var self = Number(opts.alertnessSelf);
    if (isFinite(self) && self > 0 && self <= th.alertnessStop) {
      raise('stop');
      note('self', 'stop', '你自己已经困到只打了 ' + self + '/5，先信你的感受');
    } else if (isFinite(self) && self > 0 && self <= th.alertnessCare) {
      raise('care');
      note('self', 'care', '你自己的清醒度只打了 ' + self + '/5');
    }

    /* 咖啡因：算到天亮，不是算到现在——夜里喝的东西，代价落在睡点上 */
    var CA = M().caffeine;
    if (CA && opts.caffeineDoses && opts.caffeineDoses.length && opts.atDawn) {
      var hl = Number(opts.halfLifeH) > 0 ? Number(opts.halfLifeH) : CA.HALF_LIFE_DEFAULT;
      var mg = residualAt(opts.caffeineDoses, toDate(opts.atDawn), hl);
      var band = CA.impactBand(mg);
      detail.caffeine = {
        mgAtDawn: mg, mgNow: residualAt(opts.caffeineDoses, now, hl),
        doseCount: opts.caffeineDoses.length, band: band, halfLifeH: hl
      };
      if (band.band === 'strong' || band.band === 'notable') {
        raise('care');
        note('caffeine', 'care', '天亮时体内还留着约 ' + mg + 'mg 咖啡因，' + band.hint);
      }
    }

    /* 依据够不够，比的是「有没有个人睡眠史」，而不是「曲线算没算出来」。
     * 曲线永远算得出来——没有 segments 时它就是一条通用昼夜节律，不含这个人
     * 昨晚睡了几个小时。拿它当依据，空账本也会被判成「按计划」，等于替用户
     * 打了一张不存在的包票。 */
    var hasSegments = !!(opts.segments && opts.segments.length);
    var hasSelf = isFinite(self) && self > 0 && self <= 5;
    var hasBasis = !!detail.debt || hasSegments || hasSelf || !!detail.caffeine;
    detail.self = hasSelf ? self : null;
    if (!hasBasis) {
      level = 'unknown';
      note('none', 'none', '还没有睡眠记录，只能给个大概');
    }

    /* 动作建议按「现在最该做的那件事」排序，不铺一长串 */
    var minutesToDawn = null;
    if (opts.atDawn) minutesToDawn = Math.round((toDate(opts.atDawn) - now) / 60000);

    if (level === 'stop') {
      actions.push({ key: 'close', text: '收掉这一夜，剩下的明天再说' });
    }
    if (detail.alertness && !detail.alertness.asleep && detail.alertness.band.band !== 'alert') {
      actions.push({ key: 'nap', text: '补 20 分钟比硬撑着划算' });
    }
    if (detail.caffeine && detail.caffeine.mgAtDawn >= 50) {
      actions.push({ key: 'caffeine', text: '今晚别再补咖啡了' });
    }
    if (minutesToDawn != null && minutesToDawn > 0 && minutesToDawn < 180) {
      actions.push({ key: 'dawn', text: '离天亮不到三小时，按天亮往前倒推安排更稳' });
    }

    /* 按等级把理由排一遍：主句取第一条，最该被看见的必须站最前。
     * 同级保持生成顺序（debt → alertness → self → caffeine），不制造意外。 */
    var RANK = { stop: 3, care: 2, steady: 1, none: 0 };
    reasons.forEach(function (r, i) { r.__order = i; });
    reasons.sort(function (a, b) {
      var diff = (RANK[b.level] || 0) - (RANK[a.level] || 0);
      return diff !== 0 ? diff : a.__order - b.__order;
    });
    reasons.forEach(function (r) { delete r.__order; });

    return {
      now: now,
      level: level,
      label: LABELS[level],
      reason: reasons.length ? reasons[0].text : '今晚没有特别要留神的地方',
      reasons: reasons,
      actions: actions,
      minutesToDawn: minutesToDawn,
      detail: detail
    };
  }

  App.Models = App.Models || {};
  App.Models.forecast = {
    DEFAULT_THRESHOLDS: DEFAULT_THRESHOLDS,
    LABELS: LABELS,
    residualAt: residualAt,
    plan: plan,
    judge: judge
  };
})(window);
