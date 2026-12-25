/**
 * nap.js —— 补觉建议。纯规则，不读 store、不碰 DOM。
 *
 * 判断依据只有四件事：现在几点、离天亮/睡点还有多久、清醒度自评、这一轮欠了多少。
 * 不猜用户「想不想睡」——那是界面上的按钮，不是算法该管的事。
 *
 * 规则来自三条有共识的结论：
 *   1. 20 分钟短觉不进入深睡，醒来没有睡眠惯性；
 *   2. 90 分钟走完一个完整周期，恢复更彻底，但醒来会有 10–15 分钟昏沉；
 *   3. 离夜间睡点太近的长觉会推迟入睡，下午三点后的长觉同理。
 *
 * 这里给的是「建议」，不是处方：所有输出都带 reason，界面负责显示理由，
 * 用户可以不接受。算法不替人做决定。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var MICRO = 10;             /* 闭眼歇一下，不到一个短觉 */
  var SHORT = 20;             /* 不进入深睡的短觉 */
  var CYCLE = 90;             /* 一个完整睡眠周期 */
  var LONG_CUTOFF_HOUR = 15;  /* 下午三点后不排长觉 */
  var BED_GUARD_MIN = 120;    /* 距睡点不足两小时不排觉 */
  var DAWN_GUARD_MIN = 10;    /* 距天亮不足十分钟不躺下 */

  function num(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function toDate(v) {
    if (v instanceof Date) return new Date(v.getTime());
    var d = new Date(v == null ? Date.now() : v);
    if (isNaN(d.getTime())) throw new Error('时间不合法');
    return d;
  }

  function between(from, to) {
    return Math.round((to.getTime() - from.getTime()) / 60000);
  }

  function make(now, minutes, label, reason) {
    return {
      minutes: minutes,
      label: label,
      reason: reason,
      endsAt: minutes > 0 ? new Date(now.getTime() + minutes * 60000).toISOString() : null
    };
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* 分钟数折成 HH:MM。越界的分钟数取模，跨午夜不错位。 */
  function hhmm(min) {
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
  }

  /**
   * @param {Object} opts
   *   now            现在（Date / ISO / ms），缺省用当前时刻
   *   alertness      1–5 的清醒度自评，没有就不传
   *   bedtimeTarget  今晚打算几点睡，没有就不传
   *   debtHours      这一轮累计的睡眠债，没有就不传
   *   nightStartHour 入夜时刻，默认 22
   *   dawnHour       天亮时刻，默认 7
   */
  function advise(opts) {
    opts = opts || {};
    var now = toDate(opts.now);
    var nightStart = opts.nightStartHour == null ? 22 : num(opts.nightStartHour);
    var dawn = opts.dawnHour == null ? 7 : num(opts.dawnHour);
    if (nightStart == null || dawn == null) throw new Error('夜的边界配置不合法');

    var h = now.getHours() + now.getMinutes() / 60;
    var inNight = h >= nightStart && h < 24 || h < dawn;
    var level = num(opts.alertness);
    var debt = num(opts.debtHours);

    /* 下一次天亮。凌晨三点时是今天七点，晚上十一点时是明天七点。 */
    var dawnAt = new Date(now.getTime());
    if (h >= dawn) dawnAt.setDate(dawnAt.getDate() + 1);
    dawnAt.setHours(Math.floor(dawn), Math.round((dawn % 1) * 60), 0, 0);
    var toDawn = between(now, dawnAt);

    var bedAt = opts.bedtimeTarget ? toDate(opts.bedtimeTarget) : null;
    if (bedAt && bedAt.getTime() <= now.getTime()) bedAt = null;
    var toBed = bedAt ? between(now, bedAt) : null;

    var recommend;
    var note = '';

    if (inNight) {
      if (toDawn <= DAWN_GUARD_MIN) {
        recommend = make(now, 0, '先别睡',
          '离天亮不到 ' + DAWN_GUARD_MIN + ' 分钟，躺下去只会带着更沉的脑袋起床');
      } else if (toDawn <= 35) {
        recommend = make(now, toDawn, '睡到天亮',
          '还剩 ' + toDawn + ' 分钟，正好一个短觉的长度，不会掉进深睡');
      } else if (level != null && level <= 2 && toDawn >= CYCLE + 5) {
        recommend = make(now, CYCLE, '一个周期',
          '清醒度只剩 ' + level + '/5，离天亮还有 ' + toDawn + ' 分钟，走完一个周期比硬撑划算');
      } else {
        recommend = make(now, SHORT, '短觉',
          '夜里补 20 分钟能压住困意，醒来还能接着干');
      }
    } else {
      if (toBed != null && toBed < BED_GUARD_MIN) {
        recommend = make(now, MICRO, '闭眼歇一下',
          '离睡点只剩 ' + toBed + ' 分钟，现在睡下去今晚更难入睡；闭眼十分钟就够');
      } else if (h >= LONG_CUTOFF_HOUR) {
        recommend = make(now, SHORT, '短觉',
          '下午三点后只睡 20 分钟，长觉会把今晚的睡点往后推');
      } else if (level != null && level <= 2 && (toBed == null || toBed >= 240)) {
        recommend = make(now, CYCLE, '一个周期',
          '清醒度只剩 ' + level + '/5，离睡点还早，90 分钟能走完一个完整周期');
      } else {
        recommend = make(now, SHORT, '短觉',
          '20 分钟足够恢复警觉，又不会留下睡眠惯性');
      }
    }

    if (recommend.minutes >= CYCLE) {
      note = '长觉醒来会有十到十五分钟昏沉，别把要做判断的事排在刚醒那会儿。';
    }
    if (debt != null && debt >= 3) {
      note = (note ? note + ' ' : '') +
        '这一轮已经欠了 ' + debt + ' 小时，补觉只压得住当下的困，还不掉债。';
    }

    /* 三个候选时长都列出来，各自带上「为什么是它 / 为什么不是它」。
       理由必须落到今天这个时刻（会睡到几点、越过什么），
       只说「不推荐」等于没解释，用户没法自己判断要不要接受。 */
    var nowMin = now.getHours() * 60 + now.getMinutes();
    function landAt(m) { return hhmm(nowMin + m); }

    var cycleWhy;
    if (recommend.minutes === CYCLE) {
      cycleWhy = '走完一个完整周期，恢复更彻底。';
    } else if (inNight && toDawn < CYCLE) {
      cycleWhy = '会睡到 ' + landAt(CYCLE) + '，越过天亮 ' + hhmm(nowMin + toDawn) +
        '；长觉醒来还有十到十五分钟昏沉。';
    } else if (inNight) {
      cycleWhy = '会睡到 ' + landAt(CYCLE) + '，离天亮只剩 ' + (toDawn - CYCLE) + ' 分钟，醒来有点悬。';
    } else if (toBed != null && toBed < CYCLE) {
      cycleWhy = '会睡到 ' + landAt(CYCLE) + '，离睡点只剩 ' + toBed + ' 分钟，今晚更难入睡。';
    } else {
      cycleWhy = '会睡到 ' + landAt(CYCLE) + '，这个时段的长觉会把今晚的睡点往后推。';
    }

    var options = [
      {
        minutes: MICRO,
        label: '闭眼歇一下',
        suitable: recommend.minutes === MICRO,
        reason: recommend.minutes === MICRO
          ? '现在躺下去今晚更难入睡，闭眼十分钟就够。'
          : (inNight ? '不到一个短觉，压不住这段困意。' : '闭眼十分钟歇一下，但压不住这会儿的困。'),
        endsAt: new Date(now.getTime() + MICRO * 60000).toISOString()
      },
      {
        minutes: SHORT,
        label: '短觉',
        suitable: recommend.minutes === SHORT,
        reason: recommend.minutes === SHORT
          ? (inNight ? '不进入深睡，醒来没有睡眠惯性。' : '20 分钟足够恢复警觉，又不会留下睡眠惯性。')
          : '能睡，但这次不是最优解。',
        endsAt: new Date(now.getTime() + SHORT * 60000).toISOString()
      },
      {
        minutes: CYCLE,
        label: '一个周期',
        suitable: recommend.minutes === CYCLE,
        reason: cycleWhy,
        endsAt: new Date(now.getTime() + CYCLE * 60000).toISOString()
      }
    ];

    return {
      now: now.toISOString(),
      inNight: inNight,
      minutesToDawn: toDawn,
      dawnAt: dawnAt.toISOString(),
      minutesToBed: toBed,
      recommend: recommend,
      options: options,
      note: note
    };
  }

  App.Models = App.Models || {};
  App.Models.nap = {
    MICRO: MICRO,
    SHORT: SHORT,
    CYCLE: CYCLE,
    advise: advise
  };
})(window);
