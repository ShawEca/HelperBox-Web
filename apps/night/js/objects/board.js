/**
 * board.js —— 板块页。导航在这里。
 *
 * 一页 = 一个生活板块（吃、穿、住、行、身体、工作、学习、玩乐）。
 * 板块里的器具按四种形态混排：计时、读数、清单、周期。
 *
 * 为什么这样分：
 *   之前导航是「计时 / 仪表 / 清单 / 台账」，那是渲染器，是代码细节。
 *   你要记体温，得先想「体温属于哪一类」，这是让用户替代码做映射。
 *   现在你只想「我今天身体怎么样」，点「身体」，里面什么形状的都在一起。
 *
 * 形态没消失，只是藏到卡片背后了。点卡片上的主按钮就地办事，
 * 想看全貌再点卡片头部进那一类的整页。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U, el = {};
  var CUR = null;
  var DAY = 86400000;

  /* ---------------- 小工具 ---------------- */

  function num(v) {
    if (!isFinite(v)) return '—';
    var r = Math.round(v * 10) / 10;
    return String(r);
  }

  /* 旧工具名「每日打卡」和历史记录物理保留，只在界面上改称「习惯打卡」。 */
  function displayName(t) {
    return App.Store.toolDisplayName(t);
  }

  function startOfWeek() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    var wd = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - wd);
    return d;
  }

  function startOfDay(d) {
    var x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function findCode(code) {
    var list = App.Store.codes();
    for (var i = 0; i < list.length; i++) if (list[i].code === code) return list[i];
    return null;
  }

  /** 专注工作区固定用「待办」，不跟着上一次看的书单/影单跑 */
  function todoTool() {
    var list = App.Store.tools('state');
    for (var i = 0; i < list.length; i++) if (list[i].name === '待办') return list[i];
    return App.Store.activeTool('state') || list[0] || null;
  }

  /** 这个板块本周的账：多少时间 + 多少条记录（读数和勾选也算记录，只是不计时长） */
  function weekTotal(code) {
    var list = App.Store.queryEvents({ code: code, from: startOfWeek() });
    var total = 0;
    list.forEach(function (e) {
      if (App.Store.kindCounts(e.kind)) total += e.durationS;
    });
    return { totalS: total, count: list.length };
  }

  /** 这条记录是不是近七天 */
  function inWeek(e) {
    return new Date(e.startedAt) >= startOfWeek();
  }

  /* ---------------- 四种卡片 ---------------- */

  /** 卡片头。点它能进这一类器具的整页——趋势图、全部条目、编辑删除都在那 */
  function head(t) {
    return '<div class="bd-top" data-opencls="' + U.esc(t.cls) + '" data-toolid="' + U.esc(t.id) + '" title="看全部">' +
      '<span class="bd-emoji">' + U.esc(t.emoji || '·') + '</span>' +
      '<span class="bd-title">' + U.esc(displayName(t)) + '</span>' +
      '<span class="bd-kind">' + kindWord(t.cls) + ' ›</span>' +
      '</div>';
  }

  function kindWord(cls) {
    if (cls === 'timer') return '计时';
    if (cls === 'metric') return '读数';
    if (cls === 'state') return '清单';
    return '周期';
  }

  var SHORT = { timer: '计时', metric: '记数', state: '勾选', cycle: '做一次' };

  /** 计时档位：主按钮直接把这段专注开起来 */
  function timerCard(t) {
    var p = t.params || {};
    var evs = App.Store.toolEvents(t.id, 200).filter(inWeek);
    var total = 0;
    evs.forEach(function (e) { if (App.Store.kindCounts(e.kind)) total += e.durationS; });

    var span = Number(p.work) > 0 ? (p.work + ' 分钟') : '不定长';

    return '<div class="bd-card" data-cls="timer">' +
      head(t) +
      '<div class="bd-main"><span class="bd-big">' + U.esc(span) + '</span>' +
      '<span class="bd-sub">' + (total ? '本周 ' + evs.length + ' 次 · ' + U.fmtDur(total) : '本周还没用过') + '</span></div>' +
      '<div class="bd-foot"><button class="bd-act" data-start="' + U.esc(t.id) + '">开始这段</button></div>' +
      '</div>';
  }

  /**
   * 四个计时预设合并成一张「专注」卡片。
   * 底下仍是四个 timer 工具——历史记录、模式切换、时长设置都不动，
   * 板块页只露出一个入口，避免同一件事摆四张卡。
   */
  function focusCard(timers, code) {
    var list = App.Store.queryLive({ kind: 'focus' });
    var totalS = 0;
    list.forEach(function (e) { totalS += Number(e.durationS) || 0; });
    var sessions = list.length;

    var taskTool = todoTool();
    var tasks = taskTool ? App.Store.entitiesByTool(taskTool.id) : [];
    var open = 0, done = 0;
    tasks.forEach(function (it) {
      if (it.status === 'done') done++; else open++;
    });

    var active = App.Store.activeTool('timer') || timers[0];
    var p = (active && active.params) || {};
    var spec = Number(p.work) === 0
      ? '正计时'
      : ((Number(p.work) || 25) + ' / ' + (Number(p.rest) || 0));

    var big = sessions ? U.fmtDur(totalS) : '—';
    var sub = sessions ? '今天 ' + sessions + ' 段' : '今天还没开始';
    if (open) sub += ' · 待办 ' + open + ' 件';
    if (done) sub += ' · 完成 ' + done + ' 件';
    sub += ' · 当前 ' + spec;

    return '<div class="bd-card bd-focus" data-cls="timer">' +
      '<div class="bd-top" data-opencls="timer" data-toolid="' + U.esc(active.id) + '" title="打开专注">' +
      '<span class="bd-emoji">🎯</span>' +
      '<span class="bd-title">专注</span>' +
      '<span class="bd-kind">计时 ›</span>' +
      '</div>' +
      '<div class="bd-main"><span class="bd-big">' + U.esc(big) + '</span>' +
      '<span class="bd-sub">' + U.esc(sub) + '</span></div>' +
      '<div class="bd-foot">' +
      '<button class="bd-act" data-focus-start="1" data-code="' + U.esc(code.code) + '">开始专注</button>' +
      '<button class="bd-act ghost" data-focus-open="1">看清单</button>' +
      '</div>' +
      '</div>';
  }

  /** 一行小格子：抄 Local-Habit-Tracker 的一致性矩阵，压扁塞进卡片 */
  function dotsHTML(t) {
    var dots = App.Store.dayDots(t.id, 7);
    return '<div class="bd-dots">' + dots.map(function (d) {
      return '<i class="s-' + d.state + '" title="' + d.day + '"></i>';
    }).join('') + '</div>';
  }

  /**
   * 喝水：抄 SipWise 的预设增量——一键 +1/+2/+3，不用每次弹框填数。
   * 达标那句只说事实（够了），不打分也不催。
   */
  function waterCard(t) {
    var p = t.params || {}, unit = p.unit || '杯';
    var per = Number(p.mlPerUnit) || 250;
    var targetMl = App.Nutrition && App.Nutrition.waterGoalMl
      ? App.Nutrition.waterGoalMl(t) : App.Store.targetOf(t, 8) * per;
    var fluid = App.Intake ? App.Intake.fluidDay(t) : { totalMl: 0, ownMl: 0, coffeeMl: 0, beverageMl: 0 };
    var left = Math.max(0, targetMl - fluid.totalMl);
    var say = left === 0 ? '已到今日饮水参考目标' : '今天还差 ' + num(left) + 'ml';
    var cups = App.Nutrition ? App.Nutrition.waterDayStats(t).cups : 0;

    return '<div class="bd-card" data-cls="metric">' +
      head(t) +
      '<div class="bd-main">' +
      '<span class="bd-big">' + num(fluid.totalMl) + 'ml</span>' +
      dotsHTML(t) +
      '<span class="bd-sub">' + U.esc(say) + ' · 目标 ' + num(targetMl) + 'ml · 白水 ' +
      num(cups) + unit + ' · 咖啡 ' + fluid.coffeeMl + 'ml / 饮料 ' + (fluid.beverageMl || 0) + 'ml</span>' +
      '</div>' +
      '<div class="bd-foot">' +
      '<button class="bd-act sm" data-quick="' + U.esc(t.id) + '" data-add="1">+1</button>' +
      '<button class="bd-act sm" data-quick="' + U.esc(t.id) + '" data-add="2">+2</button>' +
      '<button class="bd-act sm" data-quick="' + U.esc(t.id) + '" data-add="3">+3</button>' +
      '<button class="bd-act ghost sm" data-value="' + U.esc(t.id) + '">自定</button>' +
      '</div>' +
      '<div class="bd-err bd-quick-err"></div>' +
      '</div>';
  }

  /** 咖啡/饮料板块卡只展示本工具今日合计，点击进入独立记录页。 */
  function intakeCard(t) {
    var isCoffee = t.name === '咖啡';
    var day = isCoffee && App.Nutrition ? App.Nutrition.coffeeDay(t) : App.Nutrition.beverageDay(t);
    var big = isCoffee ? num(day.caffeineMg) + 'mg' : num(day.sugarG) + 'g';
    var sub = isCoffee
      ? '今日咖啡因 · ' + day.events.length + ' 笔 · 参考线 400mg'
      : '今日总糖 · 钠 ' + num(day.sodiumMg) + 'mg · ' + day.energyKcal + 'kcal';
    return '<div class="bd-card" data-cls="metric">' + head(t) +
      '<div class="bd-main"><span class="bd-big">' + big + '</span>' +
      '<span class="bd-sub">' + U.esc(sub) + '</span></div>' +
      '<div class="bd-foot"><button class="bd-act" data-value="' + U.esc(t.id) + '">打开记录</button></div></div>';
  }

  /** 读数卡。三种记法，抄自三个不同的开源项目：
   *   sum   一天记多笔，累计对比目标，冷到热十档色带（没吃多少）
   *   range 有正常区间；过了发烧线直接说发烧（宝宝护理记录）
   *   goal  有目标，还差多少（原样保留）
   */
  function metricCard(t) {
    var p = t.params || {};
    var unit = p.unit || '';
    if (p.mode === 'sum') return sumCard(t);
    if (t.name === '喝水') return waterCard(t);
    if (App.Drinks && App.Drinks.isIntake(t)) return intakeCard(t);

    var series = App.Store.metricSeries(t.id, 14);
    var last = series.length ? series[series.length - 1] : null;
    var prev = series.length > 1 ? series[series.length - 2] : null;

    var big, sub, alert = false;
    var sleepSummary = t.name === '睡眠' && App.Sleep ? App.Sleep.summarize(t, { days: 28 }) : null;
    if (sleepSummary) {
      last = sleepSummary.last ? { value: sleepSummary.last.hours, at: sleepSummary.last.startedAt } : null;
      prev = sleepSummary.previous ? { value: sleepSummary.previous.hours } : null;
    }

    if (!last) {
      big = '—';
      sub = '还没有读数，记一个';
    } else {
      big = num(last.value) + unit;
      sub = prev
        ? '比上一晚 ' + (last.value - prev.value > 0 ? '+' : '') + num(last.value - prev.value) + unit
        : '第一晚记录';
      if (sleepSummary) {
        var sj = App.Sleep.judge(sleepSummary.last, t);
        alert = sj.level === 'alert';
        sub = (alert ? sj.text + ' · ' : '') + sub;
        if (sleepSummary.last.efficiency != null) sub += ' · 效率 ' + sleepSummary.last.efficiency + '%';
        if (sleepSummary.baselineMedian != null) sub += ' · 你的中位数 ' + num(sleepSummary.baselineMedian) + unit;
        else sub += ' · 记满 5 晚给你自己的基线';
      }
      if (!sleepSummary && t.name === '体温' && App.Temperature) {
        var tempAssessment = App.Temperature.assess(last.value, last.site);
        if (tempAssessment && (tempAssessment.isFever || tempAssessment.level === 'low')) {
          sub = tempAssessment.label + ' · ' + sub;
          alert = true;
        }
      } else if (!sleepSummary && p.fever != null && last.value >= Number(p.fever)) {
        sub = '发烧 · ' + sub;
        alert = true;
      } else if (!sleepSummary && p.mode === 'range' && (last.value < Number(p.low) || last.value > Number(p.high))) {
        /* 低于下限和高于上限是两回事，不能都写「超出」：
           5.5h 说「超出 7–9h · 偏少」是自相矛盾。 */
        var dir = last.value < Number(p.low) ? '低于' : '超出';
        sub = dir + ' ' + p.low + '–' + p.high + unit + ' · ' + sub;
        alert = true;
      }
      /* 连续天数：睡眠按夜晚归并，其他工具沿用自然日读数口径。 */
      var streak = sleepSummary ? sleepSummary.streak : App.Store.metricStreak(t.id);
      if (streak >= 2) sub += ' · 连续 ' + streak + ' 晚';

      if (sleepSummary && sleepSummary.baselineMedian != null) {
        var sleepDiff = last.value - sleepSummary.baselineMedian;
        if (sleepDiff < -1) sub += ' · 比平时少 ' + num(-sleepDiff) + unit;
        else if (sleepDiff > 1.5) sub += ' · 比平时多 ' + num(sleepDiff) + unit;
      }
    }

    return '<div class="bd-card" data-cls="metric">' +
      head(t) +
      '<div class="bd-main"><span class="bd-big' + (alert ? ' warn' : '') + '">' + U.esc(big) + '</span>' +
      '<span class="bd-sub">' + U.esc(sub) + '</span></div>' +
      '<div class="bd-foot"><button class="bd-act" data-value="' + U.esc(t.id) + '">记一笔</button></div>' +
      '</div>';
  }

  /** 累计型：今日合计 + 目标进度 + 十档文案。字句按日期轮换，同一天不跳 */
  function sumCard(t) {
    var p = t.params || {};
    var unit = p.unit || '';
    var target = App.Store.targetOf(t, 1800);
    var day = App.Store.metricDaySum(t.id);
    var ratio = target ? day.value / target : 0;
    var pct = Math.round(ratio * 100);
    var stops = [0, 0.35, 0.80, 1.10, 1.35, 1.60];
    var colors = ['#0A84FF', '#32ADE6', '#30D158', '#FFD60A', '#FF9F0A', '#FF453A'];
    var ci = 0;
    for (var i = 0; i < stops.length; i++) if (ratio >= stops[i]) ci = i;
    var color = colors[ci];

    /* 文案严格跟着档位走。原版一档配 4-5 句按日期轮换，
       这里一档只有一句，轮换就会把 78% 说成「就差这一口」，所以不换。 */
    /* 档距 = 目标 ÷ 9。文案表 12 句，前 9 句按 0~100% 九等分，
       第 10 句达标、11 句超标、12 句隐藏档。所以 78% 落在第 8 句，
       不是「就差这一口」——那句是 89% 才说。 */
    var texts = p.texts || [];
    var idx = texts.length
      ? Math.min(texts.length - 1, Math.max(0, Math.floor(ratio * 9)))
      : -1;
    var say = texts[idx] || '还没记';
    var fill = Math.min(100, pct);

    return '<div class="bd-card bd-heat" data-cls="metric">' +
      head(t) +
      '<div class="bd-main">' +
      '<span class="bd-big" style="color:' + color + '">' + num(day.value) + unit + '</span>' +
      '<div class="bd-heat-bar"><i style="width:' + fill + '%;background:' + color + '"></i>' +
      '<b style="left:' + fill + '%;background:' + color + '"></b></div>' +
      '<span class="bd-sub">' + U.esc(say) + ' · ' + day.count + ' 笔 · 目标 ' + num(target) + '</span>' +
      '</div>' +
      '<div class="bd-foot"><button class="bd-act" data-value="' + U.esc(t.id) + '">＋ 记一笔</button></div>' +
      '</div>';
  }

  /** 清单：露出前三条没做完的，点圈就地勾掉 */
  function stateCard(t) {
    var items = App.Store.entitiesByTool(t.id);
    var w = (t.params && t.params.words) || ['未做', '', '做了'];
    var grocery = t.name === '买菜';
    var open = items.filter(function (it) {
      return grocery ? ['open', 'doing'].indexOf(it.status) >= 0 : it.status !== 'done';
    });
    var done = grocery ? items.filter(function (it) { return it.status === 'done'; }).length : items.length - open.length;

    var rows = open.slice(0, 3).map(function (it) {
      var doing = it.status === 'doing' && w[1] ? '<span class="bd-pill">' + U.esc(w[1]) + '</span>' : '';
      return '<div class="bd-row" data-dot="' + U.esc(it.id) + '" data-tool="' + U.esc(t.id) + '">' +
        '<span class="bd-dot"></span>' +
        '<span class="bd-row-t">' + U.esc(it.title) + '</span>' + doing +
        '</div>';
    }).join('');

    if (!open.length) {
      rows = '<div class="bd-none">' + (items.length ? '都做完了' : '还没有条目') + '</div>';
    } else if (open.length > 3) {
      rows += '<div class="bd-more">还有 ' + (open.length - 3) + ' 条</div>';
    }

    var tail = done > 0 ? ' · 已完成 ' + done : '';

    return '<div class="bd-card" data-cls="state">' +
      head(t) +
      '<div class="bd-list">' + rows + '</div>' +
      '<div class="bd-foot">' +
      '<span class="bd-count">' + (items.length ? open.length + ' 条未完成' + tail : '还没加过') + '</span>' +
      '<button class="bd-act sm" data-add="' + U.esc(t.id) + '">＋</button>' +
      '</div>' +
      '</div>';
  }

  /**
   * 每日打卡：抄 Local-Habit-Tracker 的连续/最佳/7 日率，
   * 和 habit-tracker 的三态——「跳过」不破连续，也不假装完成。
   * 它不需要先建对象：打卡这件事本身就是一天一次，没有「哪一盆」。
   */
  function habitCard(t) {
    var st = App.Store.habitStreak(t.id);
    var dots = App.Store.dayDots(t.id, 7);
    var today = dots[dots.length - 1];
    var done = today && today.state === 'done';
    var skipped = today && today.state === 'skip';

    return '<div class="bd-card bd-habit" data-cls="cycle" data-habit-card="' + U.esc(t.id) + '">' +
      head(t) +
      '<div class="bd-main">' +
      '<span class="bd-big">' + st.current + '<span class="bd-unit">天</span></span>' +
      '<span class="bd-sub">连续 · 最佳 ' + st.best + ' 天 · 近 7 天 ' + st.done7 + '/7（' + st.rate7 + '%）</span>' +
      dotsHTML(t) +
      '<span class="bd-habit-range">近 30 天完成 ' + st.range30.completed + ' 次 · 跳过 ' + st.range30.skipped + ' 次 · 日均 ' + st.range30.dailyAverage + ' 次</span>' +
      '</div>' +
      '<div class="bd-foot">' +
      '<button class="bd-act' + (done ? ' done' : '') + '" data-habit="' + U.esc(t.id) + '">' +
      (done ? '今天已完成 · 撤销' : '今天打卡') + '</button>' +
      '<button class="bd-act ghost sm" data-skip="' + U.esc(t.id) + '">' +
      (skipped ? '已跳过 · 撤销' : '今天先跳过') + '</button>' +
      '</div>' +
      '</div>';
  }

  /** 周期：算出最急的那一个，主按钮直接对它做一次 */
  function cycleCard(t) {
    var p = t.params || {};
    if (t.name === '每日打卡') return habitCard(t);
    var cycle = Number(p.cycleDays) || 7;
    var items = App.Store.entitiesByTool(t.id);
    var act = p.action || '做一次';

    if (!items.length) {
      return '<div class="bd-card" data-cls="cycle">' +
        head(t) +
        '<div class="bd-main"><span class="bd-sub">还没有对象，加一个就能开始记</span></div>' +
        '<div class="bd-foot"><button class="bd-act" data-newcycle="' + U.esc(t.id) + '">＋ 加一个</button></div>' +
        '</div>';
    }

    /* 每个对象算出「还剩几天」，取最小的那个 */
    var worst = null;
    items.forEach(function (it) {
      var last = lastCare(it.id);
      var left = last === null ? -999 : cycle - Math.floor((startOfDay(new Date()) - startOfDay(last)) / DAY);
      if (!worst || left < worst.left) worst = { it: it, left: left, last: last };
    });

    /* 四档，抄 plant-tracker：逾期 / 今天 / 即将 / 正常。
       只讲事实（距上次几天、你设的是几天），不替你判断该不该做——plant-it 的原则。 */
    var level, sub;
    if (worst.last === null) {
      level = 'due';
      sub = worst.it.title + ' 还没' + act + '过 · ' + cycle + ' 天一次';
    } else if (worst.left < 0) {
      level = 'due';
      sub = worst.it.title + ' 距上次 ' + (-worst.left + cycle) + ' 天 · 你设的是 ' + cycle + ' 天一次';
    } else if (worst.left === 0) {
      level = 'today';
      sub = worst.it.title + ' 距上次 ' + cycle + ' 天 · 今天到期';
    } else if (worst.left <= 2) {
      level = 'soon';
      sub = worst.it.title + ' 上次是 ' + (cycle - worst.left) + ' 天前 · 还有 ' + worst.left + ' 天';
    } else {
      level = 'ok';
      sub = worst.it.title + ' 上次是 ' + (cycle - worst.left) + ' 天前 · ' + cycle + ' 天一次';
    }
    if (items.length > 1) sub += ' · 共 ' + items.length + ' 个';

    return '<div class="bd-card bd-cycle s-' + level + '" data-cls="cycle">' +
      head(t) +
      '<div class="bd-main"><span class="bd-sub">' + U.esc(sub) + '</span></div>' +
      '<div class="bd-foot">' +
      '<button class="bd-act" data-care="' + U.esc(worst.it.id) + '" data-tool="' + U.esc(t.id) + '">' + U.esc(act) + '</button>' +
      '</div>' +
      '</div>';
  }

  /** 这个对象上一次「做过了」是什么时候 */
  function lastCare(refId) {
    var list = App.Store.queryEvents({ kind: 'care', refId: refId });
    var best = null;
    list.forEach(function (e) {
      var t = new Date(e.startedAt);
      if (!best || t > best) best = t;
    });
    return best;
  }

  function card(t) {
    if (t.cls === 'timer') return timerCard(t);
    if (t.cls === 'metric') return metricCard(t);
    if (t.cls === 'state') return stateCard(t);
    return cycleCard(t);
  }

  function nxMediaWall(tools) {
    var t = null;
    for (var i = 0; i < tools.length; i++) if (tools[i].name === '影单') t = tools[i];
    if (!t) return '';
    var items = App.Store.entitiesByTool(t.id);
    var rows = items.slice(0, 4).map(function (it) {
      var label = it.status === 'done' ? '看过' : it.status === 'doing' ? '在看' : '想看';
      return '<div class="nx-media-row"><span class="nx-media-dot ' + (it.status === 'done' ? 'done' : '') + '"></span><b>' + U.esc(it.title) + '</b><em>' + label + '</em></div>';
    }).join('');
    return '<article class="nx-bd-card s6 nx-media-wall">' +
      '<div class="nx-bd-top" data-opencls="state" data-toolid="' + U.esc(t.id) + '"><span class="nx-bd-ico">🎬</span><b>最近加入</b><em>打开 ›</em></div>' +
      '<div class="nx-media-list">' + (rows || '<div class="nx-bd-sub">影单还是空的，先放一部想看的进去。</div>') + '</div>' +
      '<div class="nx-bd-acts"><button class="nx-bd-act" type="button" data-opencls="state" data-toolid="' + U.esc(t.id) + '">打开影单</button></div></article>';
  }

  function nxBoardFeature(code, tools) {
    var label = code.label;
    if (label === '工作') {
      var total = 0;
      App.Store.queryLive({ kind: 'focus' }).forEach(function (e) { if (e.code === code.code) total += Number(e.durationS) || 0; });
      var todo = bTool('待办');
      var open = todo ? App.Store.entitiesByTool(todo.id).filter(function (x) { return x.status !== 'done'; }).length : 0;
      return '<article class="nx-board-feature f-work s12">' +
        '<div class="nx-feature-copy"><span class="nx-eyebrow">FOCUS DESK</span><h3>先把重要的一件事推进</h3><p>工作板块今天专注 ' + (total ? U.fmtDur(total) : '0m') + '，待办还有 ' + open + ' 条。</p></div>' +
        '<div class="nx-feature-figure"><b>' + (total ? U.fmtDur(total) : '—') + '</b><span>本板块专注</span></div>' +
        '<div class="nx-feature-actions"><button class="nx-btn primary" type="button" data-focus-start="1" data-code="' + U.esc(code.code) + '">开始专注</button>' +
        (todo ? '<button class="nx-btn ghost" type="button" data-opencls="state" data-toolid="' + U.esc(todo.id) + '">看待办 ' + open + '</button>' : '') + '</div></article>';
    }
    if (label === '学习') {
      var read = bTool('阅读页数');
      var series = read ? App.Store.metricSeries(read.id, 7) : [];
      var book = bTool('书单');
      var books = book ? App.Store.entitiesByTool(book.id) : [];
      var readBooks = books.filter(function (b) { return b.status === 'read' || b.status === 'done'; }).length;
      return '<article class="nx-board-feature f-study s12">' +
        '<div class="nx-feature-copy"><span class="nx-eyebrow">READING DESK</span><h3>读过的页数会留下来</h3><p>本周阅读 ' + series.reduce(function (a, r) { return a + (Number(r.value) || 0); }, 0) + ' 页，书单里已有 ' + readBooks + ' 本读完。</p></div>' +
        '<div class="nx-feature-chart">' + series.map(function (r) { return '<i style="height:' + Math.max(8, Math.min(100, Math.round((r.value || 0) / 60 * 100))) + '%"></i>'; }).join('') + '</div>' +
        '<div class="nx-feature-actions">' + (read ? '<button class="nx-btn primary" type="button" data-opencls="metric" data-toolid="' + U.esc(read.id) + '">继续阅读</button>' : '') +
        (book ? '<button class="nx-btn ghost" type="button" data-opencls="state" data-toolid="' + U.esc(book.id) + '">打开书单</button>' : '') + '</div></article>';
    }
    if (label === '行') {
      var steps = bTool('步数');
      var series2 = steps ? App.Store.metricSeries(steps.id, 7) : [];
      var last = series2.length ? series2[series2.length - 1].value : 0;
      return '<article class="nx-board-feature f-row s12">' +
        '<div class="nx-feature-copy"><span class="nx-eyebrow">ROUTE</span><h3>今天的路，也算数</h3><p>最近一次记录 ' + num(last) + ' 步；周日到周六都在这条线上。</p></div>' +
        '<div class="nx-feature-chart">' + series2.map(function (r) { return '<i style="height:' + Math.max(8, Math.min(100, Math.round((r.value || 0) / 12000 * 100))) + '%"></i>'; }).join('') + '</div>' +
        '<div class="nx-feature-actions">' + (steps ? '<button class="nx-btn primary" type="button" data-value="' + U.esc(steps.id) + '">记步数</button>' : '') + '</div></article>';
    }
    if (label === '玩乐') {
      var media = bTool('影单');
      var items = media ? App.Store.entitiesByTool(media.id) : [];
      var posters = (items.length ? items.slice(0, 6) : [{ title: '想看', status: 'open' }, { title: '在看', status: 'doing' }, { title: '看过', status: 'done' }]).map(function (it, i) {
        return '<span class="nx-poster big p' + (i % 4) + '"><b>' + U.esc(String(it.title || '').replace(/[《》]/g, '').slice(0, 8)) + '</b><em>' + (it.status === 'done' ? '看过' : it.status === 'doing' ? '在看' : '想看') + '</em></span>';
      }).join('');
      return '<article class="nx-board-feature f-play s12">' +
        '<div class="nx-feature-copy"><span class="nx-eyebrow">POSTER WALL</span><h3>把想看、在看、看过收在一面墙上</h3><p>' + items.length + ' 部影单 · ' + items.filter(function (x) { return x.status === 'done'; }).length + ' 部已看。</p></div>' +
        '<div class="nx-poster-grid big">' + posters + '</div>' +
        '<div class="nx-feature-actions">' + (media ? '<button class="nx-btn primary" type="button" data-opencls="state" data-toolid="' + U.esc(media.id) + '">打开影单</button>' : '') + '</div></article>';
    }
    return '';
  }

  function nxBoardGroups(code) {
    var G = {
      '0001': [[{ n: '喝水', s: 6 }, { n: '咖啡', s: 3 }, { n: '饮料', s: 3 }], [{ n: '卡路里', s: 6 }, { n: '买菜', s: 6 }]],
      '0002': [[{ n: '买衣', s: 4 }, { n: '换洗', s: 4 }, { n: '衣橱', s: 4 }]],
      '0003': [[{ n: '想买', s: 6 }, { n: '多肉', s: 6 }], [{ n: '鱼缸', s: 4 }, { n: '猫砂', s: 4 }, { n: '滤芯', s: 4 }]],
      '0004': [[{ n: '步数', s: 8 }, { n: '里程', s: 4 }]],
      '0005': [[{ n: '专注', s: 6 }, { n: '体温', s: 3 }, { n: '体重', s: 3 }], [{ n: '心情', s: 3 }, { n: '睡眠', s: 3 }, { n: '每日打卡', s: 6 }]],
      '0006': [[{ n: '专注', s: 8 }, { n: '待办', s: 4 }]],
      '0007': [[{ n: '阅读页数', s: 8 }, { n: '书单', s: 4 }]],
      '0008': [[{ n: '影单', s: 6 }, { n: '最近加入', s: 6 }]]
    };
    return G[code] || null;
  }

  function nxCardByName(name, span, timers, others, code) {
    if (name === '专注') return nxFocusCard(timers, code, span);
    if (name === '最近加入') return nxMediaWall(others);
    for (var i = 0; i < others.length; i++) if (others[i].name === name) return nxBoardCard(others[i], span);
    return '';
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    if (!el.body) return;
    var list = App.Store.codes();
    if (!list.length) {
      el.body.innerHTML = '<div class="empty"><span class="face">◡̈</span>还没有板块。</div>';
      return;
    }
    if (!CUR || !findCode(CUR)) CUR = list[0].code;
    var code = findCode(CUR);

    var tools = App.Store.tools(null).filter(function (t) { return t.code === code.code; });
    var timers = tools.filter(function (t) { return t.cls === 'timer'; });
    var others = tools.filter(function (t) { return t.cls !== 'timer'; });
    var cardCount = others.length + (timers.length ? 1 : 0);
    var week = weekTotal(code.code);
    var sleepTool = null, firstMetric = null;
    tools.forEach(function (t) {
      if (t.name === '睡眠') sleepTool = t;
      if (!firstMetric && t.cls === 'metric') firstMetric = t;
    });
    var sleepLast = sleepTool && App.Sleep ? App.Sleep.summarize(sleepTool, { days: 14 }).last : null;
    var thirdLabel = sleepLast ? '最近睡眠' : '投入时长';
    var thirdValue = sleepLast ? Number(sleepLast.hours).toFixed(1) + 'h' : (week.totalS ? U.fmtDur(week.totalS) : '—');
    var quickTool = firstMetric || others[0] || timers[0] || null;
    var recent = App.Store.queryEvents({ code: code.code }).slice(0, 5);
    var recentHtml = recent.length ? recent.map(function (e) {
      var when = new Date(e.startedAt);
      return '<div class="nx-rail-recent"><span>' + U.esc(e.title || code.label) + '</span><em>' + when.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + '</em></div>';
    }).join('') : '<div class="nx-rail-empty">这个板块还没有记录。</div>';
    var toolLinks = tools.map(function (t) {
      return '<button class="nx-rail-tool" type="button" data-open-board-tool="' + U.esc(t.id) + '"><span>' + U.esc(t.emoji || '•') + '</span><b>' + U.esc(t.name) + '</b><em>' + kindWord(t.cls) + ' →</em></button>';
    }).join('');
    var rail = '<aside class="nx-board-rail">' +
      '<section class="nx-panel nx-rail-card nx-rail-summary"><span class="nx-eyebrow">WEEKLY</span><h2>本周概览</h2>' +
        '<div class="nx-rail-stats"><div><b>' + cardCount + '</b><span>件器具</span></div><div><b>' + week.count + '</b><span>条记录</span></div><div><b>' + (week.totalS ? U.fmtDur(week.totalS) : '0m') + '</b><span>投入时长</span></div></div></section>' +
      '<section class="nx-panel nx-rail-card"><h2>这个板块的工具</h2><div class="nx-rail-tools">' + (toolLinks || '<div class="nx-rail-empty">还没有工具。</div>') + '</div></section>' +
      '<section class="nx-panel nx-rail-card"><h2>最近记录</h2><div class="nx-rail-recents">' + recentHtml + '</div></section>' +
    '</aside>';

    var head = '<div class="nx-board-head"><div><span class="nx-eyebrow">LIFE AREA</span><h1>' + U.esc(code.label) + '</h1><p>' + cardCount + ' 件器具 · ' + U.esc(week.totalS ? '本周 ' + U.fmtDur(week.totalS) : (week.count ? '本周 ' + week.count + ' 条记录' : '本周还没动')) + '</p></div>' +
      '<div class="nx-board-actions"><button class="nx-btn ghost" type="button" data-board-tools="1">查看工具箱</button>' +
      (quickTool ? '<button class="nx-btn primary" type="button" data-opencls="' + U.esc(quickTool.cls) + '" data-toolid="' + U.esc(quickTool.id) + '">＋ 记一笔</button>' : '') + '</div></div>';
    var hero = '<article class="nx-board-hero"><div class="nx-bh-ident"><span class="nx-bh-icon">' + U.esc(code.emoji || '•') + '</span>' +
      '<div><span class="nx-eyebrow">' + U.esc(code.label) + '</span><h2>' + U.esc(code.label) + '</h2><p>' + U.esc(code.description || '看见现状，再进入对应工具。') + '</p>' +
      '<span class="nx-bh-note">看见节奏，不把数字变成评分。</span></div></div>' +
      '<div class="nx-bh-art">' + nxBoardArt(code, tools) + '</div>' +
      '<div class="nx-bh-stats"><div><b>' + cardCount + '</b><span>件器具</span></div><div><b>' + week.count + '</b><span>本周记录</span></div><div><b>' + thirdValue + '</b><span>' + thirdLabel + '</span></div></div></article>';

    if (!cardCount) {
      el.body.innerHTML = '<div class="nx-board theme-' + code.code + '">' + head + hero + '<div class="nx-board-layout"><div class="nx-board-main"><div class="nx-board-empty">这块还没有器具。加一件 = 往工具表里加一行。</div></div>' + rail + '</div></div>';
      bind();
      return;
    }

    var groups = nxBoardGroups(code.code);
    var rowsHTML = '';
    if (groups) {
      groups.forEach(function (row) {
        var rowCards = row.map(function (g) { return nxCardByName(g.n, g.s, timers, others, code); }).filter(Boolean);
        if (rowCards.length) rowsHTML += '<div class="nx-bd-row">' + rowCards.join('') + '</div>';
      });
    } else {
      var fallback = [];
      if (timers.length) fallback.push(nxFocusCard(timers, code, 6));
      fallback = fallback.concat(others.map(function (t) { return nxBoardCard(t, 4); }));
      rowsHTML = '<div class="nx-bd-row">' + fallback.join('') + '</div>';
    }
    var feature = nxBoardFeature(code, tools);
    var note = nxBoardNote(code, week, cardCount, tools);

    el.body.innerHTML = '<div class="nx-board theme-' + code.code + '">' + head + hero + '<div class="nx-board-layout"><div class="nx-board-main"><div class="nx-board-mosaic nx-board-rows">' + rowsHTML + feature + note + '</div></div>' + rail + '</div></div>';
    bind();
  }

  function nxBars(values) {
    var max = 0;
    values.forEach(function (v) { if (isFinite(v) && v > max) max = v; });
    return '<div class="nx-bd-chart">' + values.map(function (v) {
      var h = max > 0 && isFinite(v) ? Math.max(8, Math.round(v / max * 100)) : 8;
      return '<i style="height:' + h + '%"></i>';
    }).join('') + '</div>';
  }

  function bTool(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function nxBoardArt(code, tools) {
    var label = code.label;
    function t(n) { return bTool(n); }
    if (label === '吃') {
      var cal = t('卡路里'), water = t('喝水');
      var sum = cal ? App.Store.metricDaySum(cal.id) : { value: 0 };
      var target = cal && App.Nutrition && App.Nutrition.calorieTarget ? App.Nutrition.calorieTarget(cal).value : 1800;
      var p = target ? Math.min(100, Math.round(sum.value / target * 100)) : 0;
      var w = water && App.Nutrition ? App.Nutrition.waterDayStats(water) : { cups: 0, ml: 0 };
      return '<div class="nx-bh-ring" style="--p:' + p + '"><b>' + num(sum.value) + '</b><span>kcal</span></div>' +
        '<div class="nx-bh-mini"><span>💧 ' + num(w.cups) + ' 杯</span><span>🎯 ' + num(target) + ' kcal</span></div>';
    }
    if (label === '穿') {
      var wardrobe = t('衣橱');
      var clothes = wardrobe ? App.Store.entitiesByTool(wardrobe.id) : [];
      var pending = clothes.filter(function (x) { return x.status === 'doing'; }).length;
      return '<div class="nx-bh-tiles"><span>🧥</span><span>👚</span><span>👖</span></div><div class="nx-bh-mini"><span>' + clothes.length + ' 件衣物</span><span>待洗 ' + pending + '</span></div>';
    }
    if (label === '住') {
      var care = ['多肉', '鱼缸', '猫砂', '滤芯'].map(t).filter(Boolean);
      return '<div class="nx-bh-cluster">' + care.map(function (x) { return '<span>' + U.esc(x.emoji || '•') + '</span>'; }).join('') + '</div><div class="nx-bh-mini"><span>' + care.length + ' 项照料</span><span>按周期提醒</span></div>';
    }
    if (label === '行') {
      var steps = t('步数');
      var rows = steps ? App.Store.metricSeries(steps.id, 7) : [];
      return '<div class="nx-bh-bars">' + rows.map(function (r) { return '<i style="height:' + Math.max(8, Math.min(100, Math.round((r.value || 0) / 12000 * 100))) + '%"></i>'; }).join('') + '</div><div class="nx-bh-mini"><span>近 7 天步数</span><span>' + (rows.length ? num(rows[rows.length - 1].value) + ' 步' : '还没记') + '</span></div>';
    }
    if (label === '工作') {
      var total = 0;
      App.Store.queryLive({ kind: 'focus' }).forEach(function (e) { if (e.code === code.code) total += Number(e.durationS) || 0; });
      return '<div class="nx-bh-focus"><b>' + (total ? U.fmtDur(total) : '—') + '</b><span>本板块专注</span></div><div class="nx-bh-mini"><span>番茄 / 深度 / 正计时</span><span>结束后自动入账</span></div>';
    }
    if (label === '学习') {
      var read = t('阅读页数');
      var series = read ? App.Store.metricSeries(read.id, 7) : [];
      return '<div class="nx-bh-bars">' + series.map(function (r) { return '<i style="height:' + Math.max(8, Math.min(100, Math.round((r.value || 0) / 60 * 100))) + '%"></i>'; }).join('') + '</div><div class="nx-bh-mini"><span>近 7 天阅读</span><span>' + (series.length ? num(series[series.length - 1].value) + ' 页' : '还没记') + '</span></div>';
    }
    if (label === '玩乐') {
      var media = t('影单');
      var items = media ? App.Store.entitiesByTool(media.id) : [];
      return '<div class="nx-bh-posters">' + (items.length ? items.slice(0, 4).map(function (it, i) {
        return '<span class="p' + i + '">' + U.esc(it.title.replace(/[《》]/g, '').slice(0, 4)) + '</span>';
      }).join('') : '<span class="p0">想看</span><span class="p1">在看</span><span class="p2">看过</span>') + '</div><div class="nx-bh-mini"><span>' + items.length + ' 部影单</span><span>' + items.filter(function (x) { return x.status === 'done'; }).length + ' 已看</span></div>';
    }
    if (label === '身体') {
      var sleep = t('睡眠');
      var nights = sleep && App.Sleep ? App.Sleep.nights(sleep, App.Store.toolEvents(sleep.id)).slice(0, 7).reverse() : [];
      return '<div class="nx-bh-bars sleep">' + nights.map(function (n) { return '<i style="height:' + Math.max(8, Math.min(100, Math.round((n.hours || 0) / 12 * 100))) + '%"></i>'; }).join('') + '</div><div class="nx-bh-mini"><span>近 7 晚睡眠</span><span>' + (nights.length ? Number(nights[nights.length - 1].hours).toFixed(1) + 'h' : '还没记') + '</span></div>';
    }
    return '<div class="nx-bh-bars">' + App.Store.dailyActivity(null, 7).map(function (r) { return '<i style="height:' + Math.max(8, Math.min(100, (r.level || 0) * 25)) + '%"></i>'; }).join('') + '</div>';
  }

  function nxSpan(t, code, total) {
    if (total <= 2) return 6;
    if (code === '0005') {
      if (t.cls === 'timer') return 6;
      if (t.name === '每日打卡') return 6;
      return 3;
    }
    if (code === '0001') {
      if (t.name === '喝水' || t.name === '卡路里' || t.cls === 'state') return 6;
      return 3;
    }
    if (code === '0002') return 4;
    if (code === '0003') return t.cls === 'state' ? 6 : 4;
    if (code === '0004') return t.name === '步数' ? 8 : 4;
    if (code === '0006') return t.cls === 'timer' ? 8 : 4;
    if (code === '0007') return t.cls === 'metric' ? 8 : 4;
    if (code === '0008') return 6;
    if (t.cls === 'timer' || t.cls === 'state') return 6;
    if (t.cls === 'cycle') return 4;
    if (['喝水', '卡路里', '阅读页数', '步数', '里程'].indexOf(t.name) >= 0) return 6;
    return 4;
  }

  function nxBoardNote(code, week, cardCount, tools) {
    var spread = 12;
    var quoteMap = {
      '吃': '吃得清楚，比吃得完美更重要。',
      '穿': '穿什么由你决定，记录只负责把选择留下来。',
      '住': '照料不是打卡，是把东西照顾好。',
      '行': '走得远不远，不如走得是否舒服。',
      '工作': '专注不是把时间填满，是把重要的事情推进。',
      '学习': '读过的页数和学过的章节，都会留下痕迹。',
      '玩乐': '把想看、在看、看过，收在同一面墙上。',
      '身体': '看趋势，不把单日数字当成人格评分。'
    };
    return '<article class="nx-bd-note s' + spread + '">' +
      '<div class="nx-note-copy"><span class="nx-eyebrow">WEEKLY RHYTHM</span><h3>' + week.count + ' 条记录 · ' + (week.totalS ? U.fmtDur(week.totalS) : '0m') + '</h3><p>' + U.esc(quoteMap[code.label] || '记录生活，不替生活打分。') + '</p></div>' +
      '<div class="nx-note-dots">' + App.Store.dailyActivity(null, 7).map(function (r) { return '<i class="' + (r.level ? 'lv' + r.level : '') + (r.future ? ' future' : '') + '" title="' + r.day + ' · ' + r.count + ' 条"></i>'; }).join('') + '</div>' +
    '</article>';
  }

  function nxFocusCard(timers, code, span) {
    var active = App.Store.activeTool('timer') || timers[0];
    var evs = App.Store.queryLive({ kind: 'focus' }).filter(function (e) { return e.code === code.code; });
    var total = 0;
    evs.forEach(function (e) { total += Number(e.durationS) || 0; });
    var specs = timers.map(function (t) { return t.name; }).join(' / ');
    return '<article class="nx-bd-card s' + (span || 6) + ' c-focus">' +
      '<div class="nx-bd-top" data-opencls="timer" data-toolid="' + U.esc(active.id) + '"><span class="nx-bd-ico">🎯</span><b>专注</b><em>计时 ›</em></div>' +
      '<div class="nx-bd-main"><span class="nx-bd-big">' + (evs.length ? U.fmtDur(total) : '—') + '</span>' +
        '<span class="nx-bd-sub">' + (evs.length ? '今天 ' + evs.length + ' 段' : '今天还没开始') + ' · ' + U.esc(specs) + '</span></div>' +
      '<div class="nx-bd-acts"><button class="nx-bd-act" type="button" data-focus-start="1" data-code="' + U.esc(code.code) + '">开始专注</button>' +
        '<button class="nx-bd-act ghost" type="button" data-focus-open="1">看清单</button></div></article>';
  }

  function nxBoardCard(t, span) {
    if (t.cls === 'metric') return nxMetricCard(t, span);
    if (t.cls === 'state') return nxStateCard(t, span);
    return nxCycleCard(t, span);
  }

  function nxSummary(t) {
    if (t.cls === 'metric') {
      var p = t.params || {};
      var s = App.Store.metricDaySum(t.id);
      var series = App.Store.metricSeries(t.id, 1);
      var v = series.length ? series[series.length - 1].value : s.value;
      return {
        big: v == null || (v === 0 && !s.count) ? '还没记' : (Number(v).toFixed(p.step && p.step < 1 ? 1 : 0).replace(/\.0+$/, '') + (p.unit || '')),
        sub: s.count ? '今天 ' + s.count + ' 次' : '先记下第一个数'
      };
    }
    if (t.cls === 'state') {
      var list = App.Store.entitiesByTool(t.id);
      var open = list.filter(function (x) { return x.status !== 'done'; }).length;
      return { big: String(open), sub: open ? '条正在进行' : (list.length ? '全部完成' : '还没有条目') };
    }
    var st = App.Store.habitStreak(t.id);
    return { big: st.current + ' 天', sub: '连续 · 最佳 ' + st.best + ' 天' };
  }

  function nxMetricCard(t, span) {
    var summary = nxSummary(t);
    var big = summary.big, sub = summary.sub, bars = [], name = t.name;
    if (name === '喝水' && App.Nutrition) {
      var ws = App.Nutrition.waterDayStats(t);
      var wf = (App.Intake && App.Intake.fluidDay) ? App.Intake.fluidDay(t) : { totalMl: ws.ml, ownMl: ws.ml, coffeeMl: 0, beverageMl: 0 };
      var wg = App.Nutrition.waterGoalMl(t);
      big = num(wf.totalMl) + ' / ' + num(wg) + 'ml';
      sub = '白水 ' + num(wf.ownMl) + ' · 咖啡 ' + num(wf.coffeeMl) + ' · 饮料 ' + num(wf.beverageMl || 0);
    } else if (name === '咖啡' && App.Nutrition) {
      var cd = App.Nutrition.coffeeDay(t);
      big = num(cd.caffeineMg) + 'mg';
      sub = '今日咖啡因 · ' + cd.events.length + ' 笔记录';
    } else if (name === '饮料' && App.Nutrition) {
      var bd = App.Nutrition.beverageDay(t);
      big = num(bd.sugarG) + 'g 糖';
      sub = '今日总糖 · 钠 ' + num(bd.sodiumMg) + 'mg · ' + bd.energyKcal + 'kcal';
    } else if (name === '卡路里' && App.Nutrition && App.Nutrition.calorieTarget) {
      var cs = App.Store.metricDaySum(t.id);
      var ct = App.Nutrition.calorieTarget(t).value;
      big = num(cs.value) + ' / ' + num(ct) + ' kcal';
      sub = '今日摄入 · ' + cs.count + ' 笔记录';
    } else if (name === '睡眠' && App.Sleep) {
      var ss = App.Sleep.summarize(t, { days: 14 });
      var nights = App.Sleep.nights(t, App.Store.toolEvents(t.id)).slice(0, 7).reverse();
      big = ss.last ? Number(ss.last.hours).toFixed(1) + 'h' : '—';
      sub = ss.last ? '近 14 晚平均 ' + (ss.avgHours == null ? '—' : Number(ss.avgHours).toFixed(1) + 'h') + ' · 目标 ' + ss.target.value + 'h' : '先记下昨晚的时长';
      bars = nights.map(function (n) { return n.hours; });
    } else if (name === '体重' && App.Weight) {
      var unit = App.Weight.normalizeUnit((t.params || {}).unit);
      var rows = App.Weight.daily(App.Store.toolEvents(t.id), { unit: unit }).slice(-7);
      var last = rows.length ? rows[rows.length - 1] : null;
      var prev = rows.length > 1 ? rows[rows.length - 2] : null;
      big = last && last.kg != null ? App.Weight.display(last.kg, unit) + unit : '—';
      sub = last && prev && last.kg != null && prev.kg != null ? '比上次 ' + (last.kg - prev.kg > 0 ? '+' : '') + Number(last.kg - prev.kg).toFixed(1) + unit : '只记录趋势，不做评分';
      bars = rows.map(function (r) { return r.kg; });
    } else if (name === '心情' && App.Mood) {
      var entries = App.Mood.entries(App.Store.toolEvents(t.id));
      var latest = entries.length ? entries[0] : null;
      big = latest ? latest.value + ' 分' : '还没记';
      sub = latest ? App.Mood.levelLabel(latest.value) + ' · ' + new Date(latest.at).toLocaleDateString('zh-CN') : '选一个表情即可记下';
      bars = App.Mood.dailyAverages(App.Store.toolEvents(t.id)).slice(-7).map(function (r) { return r.avg; });
    } else if (name === '体温') {
      var series = App.Store.metricSeries(t.id, 14);
      var tlast = series.length ? series[series.length - 1] : null;
      big = tlast ? Number(tlast.value).toFixed(1) + '°C' : '—';
      sub = tlast ? new Date(tlast.at).toLocaleDateString('zh-CN') : '量一次，记下数值';
      bars = series.slice(-7).map(function (r) { return r.value; });
    }
    var act = name === '睡眠'
      ? '<button class="nx-bd-act" type="button" data-opencls="metric" data-toolid="' + U.esc(t.id) + '">记一笔</button>'
      : '<button class="nx-bd-act" type="button" data-value="' + U.esc(t.id) + '">记一笔</button>';
    return '<article class="nx-bd-card s' + (span || 4) + ' c-' + U.esc(t.name) + '">' +
      '<div class="nx-bd-top" data-opencls="metric" data-toolid="' + U.esc(t.id) + '"><span class="nx-bd-ico">' + U.esc(t.emoji || '•') + '</span><b>' + U.esc(t.name) + '</b><em>读数 ›</em></div>' +
      '<div class="nx-bd-main"><span class="nx-bd-big">' + U.esc(big) + '</span><span class="nx-bd-sub">' + U.esc(sub) + '</span></div>' +
      (bars.length ? nxBars(bars) : '') +
      '<div class="nx-bd-acts">' + act + '<button class="nx-bd-act ghost" type="button" data-opencls="metric" data-toolid="' + U.esc(t.id) + '">趋势</button></div></article>';
  }

  function nxStateCard(t, span) {
    var cls = 'nx-bd-card s' + (span || 6) + ' c-state';
    if (t.name === '衣橱') {
      var clothes = App.Store.entitiesByTool(t.id);
      var wearing = clothes.filter(function (x) { return x.status === 'open'; }).length;
      var pending = clothes.filter(function (x) { return x.status === 'doing'; }).length;
      var stored = clothes.filter(function (x) { return x.status === 'done'; }).length;
      return '<article class="' + cls + '">' +
        '<div class="nx-bd-top" data-opencls="state" data-toolid="' + U.esc(t.id) + '"><span class="nx-bd-ico">' + U.esc(t.emoji || '•') + '</span><b>' + U.esc(t.name) + '</b><em>清单 ›</em></div>' +
        '<div class="nx-bd-main"><span class="nx-bd-big">' + clothes.length + ' 件</span><span class="nx-bd-sub">在穿 ' + wearing + ' · 待洗 ' + pending + ' · 收纳 ' + stored + '</span></div>' +
        '<div class="nx-bd-acts"><button class="nx-bd-act" type="button" data-opencls="state" data-toolid="' + U.esc(t.id) + '">打开衣橱</button></div></article>';
    }
    var summary = nxSummary(t);
    return '<article class="' + cls + '">' +
      '<div class="nx-bd-top" data-opencls="state" data-toolid="' + U.esc(t.id) + '"><span class="nx-bd-ico">' + U.esc(t.emoji || '•') + '</span><b>' + U.esc(t.name) + '</b><em>清单 ›</em></div>' +
      '<div class="nx-bd-main"><span class="nx-bd-big">' + U.esc(summary.big) + '</span><span class="nx-bd-sub">' + U.esc(summary.sub) + '</span></div>' +
      '<div class="nx-bd-acts"><button class="nx-bd-act" type="button" data-opencls="state" data-toolid="' + U.esc(t.id) + '">打开清单</button></div></article>';
  }

  function nxCycleCard(t, span) {
    var ents = App.Store.entitiesByTool(t.id);
    var habit = t.name === '每日打卡';
    var st = App.Store.habitStreak(t.id);
    var first = ents[0];
    var dots = App.Store.dayDots(t.id, 7).map(function (d) { return '<i class="' + d.state + '"></i>'; }).join('');
    var actions = habit
      ? (first ? '<button class="nx-bd-act" type="button" data-habit="' + U.esc(first.id) + '">今天打卡</button><button class="nx-bd-act ghost" type="button" data-skip="' + U.esc(first.id) + '">先跳过</button>' : '<button class="nx-bd-act" type="button" data-newcycle="' + U.esc(t.id) + '">新建习惯</button>')
      : (first ? '<button class="nx-bd-act" type="button" data-care="' + U.esc(first.id) + '" data-tool="' + U.esc(t.id) + '">做一次</button>' : '<button class="nx-bd-act" type="button" data-newcycle="' + U.esc(t.id) + '">新建一个</button>');
    return '<article class="nx-bd-card s' + (span || 4) + ' c-cycle">' +
      '<div class="nx-bd-top" data-opencls="cycle" data-toolid="' + U.esc(t.id) + '"><span class="nx-bd-ico">' + U.esc(t.emoji || '•') + '</span><b>' + U.esc(t.name) + '</b><em>周期 ›</em></div>' +
      '<div class="nx-bd-main"><span class="nx-bd-big">' + (habit ? st.current + ' 天' : (ents.length ? ents.length + ' 个对象' : '—')) + '</span>' +
        '<span class="nx-bd-sub">' + (habit ? '连续 · 最佳 ' + st.best + ' 天 · 近 7 天 ' + st.done7 + '/7' : '按对象记录最近一次和下一次') + '</span></div>' +
      '<div class="nx-bd-dots">' + dots + '</div>' +
      '<div class="nx-bd-acts">' + actions + '</div></article>';
  }

  /* ---------------- 交互 ---------------- */

  function bind() {
    var boardTools = el.body.querySelector('[data-board-tools]');
    if (boardTools) boardTools.addEventListener('click', function () { App.go('tools'); });
    el.body.querySelectorAll('[data-open-board-tool]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = App.Store.getTool(b.getAttribute('data-open-board-tool'));
        if (!t) return;
        App.Store.setActiveTool(t.cls, t.id);
        App.go(t.cls === 'timer' ? 'pomodoro' : t.cls);
      });
    });

    /* 卡片头 → 这一类的整页。趋势图、全部条目、编辑删除都在那 */
    el.body.querySelectorAll('[data-opencls]').forEach(function (h) {
      h.addEventListener('click', function () {
        var cls = h.getAttribute('data-opencls');
        App.Store.setActiveTool(cls, h.getAttribute('data-toolid'));
        App.go(cls === 'timer' ? 'pomodoro' : cls);
      });
    });

    /* 专注卡片：一个入口，底下仍是四个计时预设 */
    el.body.querySelectorAll('[data-focus-start]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = App.Store.activeTool('timer') || App.Store.tools('timer')[0];
        if (!t) return;
        App.Store.setActiveTool('timer', t.id);
        var code = b.getAttribute('data-code') || t.code;
        var ok = App.Pomodoro.startWith({ code: code, title: '专注' });
        if (ok === false) return;
        App.go('pomodoro');
        U.toast('开始专注');
      });
    });

    el.body.querySelectorAll('[data-focus-open]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = App.Store.activeTool('timer') || App.Store.tools('timer')[0];
        if (t) App.Store.setActiveTool('timer', t.id);
        App.go('pomodoro');
      });
    });

    /* 计时：带着这个板块的编码开一段 */
    el.body.querySelectorAll('[data-start]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = App.Store.getTool(b.getAttribute('data-start'));
        if (!t) return;
        App.Store.setActiveTool('timer', t.id);
        var ok = App.Pomodoro.startWith({ code: t.code, title: t.name });
        if (ok === false) return;
        App.go('pomodoro');
        U.toast('开始 · ' + t.name);
      });
    });

    /* 读数：弹一个数字框，就地记 */
    el.body.querySelectorAll('[data-value]').forEach(function (b) {
      b.addEventListener('click', function () {
        askNumber(App.Store.getTool(b.getAttribute('data-value')));
      });
    });

    /* 喝水：预设增量一键记，不必每次弹框（抄 SipWise） */
    el.body.querySelectorAll('[data-quick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = App.Store.getTool(b.getAttribute('data-quick'));
        var n = Number(b.getAttribute('data-add'));
        if (!t || !n) return;
        var unit = (t.params && t.params.unit) || '';
        try {
          App.Store.addEvent({
            code: t.code, kind: 'sample', toolId: t.id, durationS: 0,
            title: t.name + ' +' + n + unit, extra: { value: n, unit: unit }
          });
          U.toast('+' + n + unit);
          render();
        } catch (e) {
          /* 累计超限必须看得见：一闪而过的 toast 拦不住连点 */
          var card = b.closest('.bd-card');
          var box = card && card.querySelector('.bd-quick-err');
          if (box) { box.textContent = e.message; }
          else U.toast(e.message);
        }
      });
    });

    /* 清单：点圈三态循环 */
    el.body.querySelectorAll('[data-dot]').forEach(function (row) {
      row.addEventListener('click', function () {
        var id = row.getAttribute('data-dot');
        var tool = App.Store.getTool(row.getAttribute('data-tool'));
        var it = App.Store.getEntity(id);
        if (!it || !tool) return;
        if (tool.name === '买菜') {
          try {
            if (it.status === 'done') {
              if (it.meta && it.meta.purchaseEventId) { U.toast('已买条目请在买菜详情中撤销本次'); return; }
              App.Store.setGroceryStatus(id, 'open');
            } else {
              App.Store.recordGroceryPurchase(id);
            }
            render();
          } catch (e) { U.toast(e.message); }
          return;
        }
        var w = (tool.params && tool.params.words) || ['未做', '', '做了'];
        var next = nextStatus(it.status, w[1]);
        App.Store.updateEntity(id, { status: next });
        if (next === 'done') {
          try {
            App.Store.addEvent({
              code: it.code || tool.code,
              kind: 'itemDone',
              toolId: tool.id,
              refId: id,
              durationS: 0,
              title: w[2] + '：' + it.title
            });
          } catch (e) { /* 记不上不影响状态 */ }
        }
        render();
      });
    });

    /* 清单：加一条 */
    el.body.querySelectorAll('[data-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        askText(App.Store.getTool(b.getAttribute('data-add')));
      });
    });

    /* 周期：空的时候先建对象，再对它做 */
    el.body.querySelectorAll('[data-newcycle]').forEach(function (b) {
      b.addEventListener('click', function () {
        askTrack(App.Store.getTool(b.getAttribute('data-newcycle')));
      });
    });

    /* 周期：对最急的那个做一次 */
    el.body.querySelectorAll('[data-care]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-care');
        var tool = App.Store.getTool(b.getAttribute('data-tool'));
        var it = App.Store.getEntity(id);
        if (!it || !tool) return;
        var p = tool.params || {};
        try {
          App.Store.addEvent({
            code: it.code || tool.code,
            kind: 'care',
            toolId: tool.id,
            refId: id,
            durationS: 0,
            title: (p.action || '做一次') + ' · ' + it.title
          });
          U.toast('记下了');
          render();
        } catch (e) { U.toast(e.message); }
      });
    });

    /* 习惯打卡：完成 / 跳过 / 撤销今天。跳过不算完成，也不破连续；
       同一天后写入的操作覆盖先写入的状态，误点不必靠再补一条来掩盖。 */
    el.body.querySelectorAll('[data-habit], [data-skip]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-habit') || b.getAttribute('data-skip');
        var t = App.Store.getTool(id);
        if (!t) return;
        var skip = b.hasAttribute('data-skip');
        var dots = App.Store.dayDots(t.id, 1);
        var state = dots[0] && dots[0].state;
        var undo = (!skip && state === 'done') || (skip && state === 'skip');
        try {
          if (undo) {
            var from = startOfDay().getTime();
            var todayEvents = App.Store.queryEvents({ toolId: t.id, from: new Date(from) }).filter(function (e) {
              return !e.refId && (e.kind === 'care' || e.kind === 'skip') && startOfDay(new Date(e.startedAt)).getTime() === from;
            });
            if (!todayEvents.length) {
              U.toast('请进入习惯详情，撤销具体习惯的今日记录');
              return;
            }
            todayEvents.forEach(function (e) { App.Store.removeEvent(e.id); });
            U.toast('已撤销今天的打卡');
          } else {
            App.Store.addEvent({
              code: t.code,
              kind: skip ? 'skip' : 'care',
              toolId: t.id,
              durationS: 0,
              title: displayName(t) + (skip ? ' · 跳过' : ' · 打卡')
            });
            U.toast(skip ? '今天先跳过，连续记录保留' : '已打卡');
          }
          render();
        } catch (e) { U.toast(e.message); }
      });
    });

    /* 空板块时的「去看看」 */
    el.body.querySelectorAll('[data-open]').forEach(function (b) {
      b.addEventListener('click', function () { App.go(b.getAttribute('data-open')); });
    });
  }

  /** 三态循环：open → doing → done → open（跟清单页同一套规则） */
  function nextStatus(cur, doingWord) {
    if (cur === 'done') return 'open';
    if (cur === 'doing') return 'done';
    return doingWord ? 'doing' : 'done';
  }

  function askNumber(t) {
    if (!t) return;
    if (App.Drinks && App.Drinks.isIntake(t)) {
      App.Store.setActiveTool('metric', t.id);
      App.go('metric');
      return;
    }
    var p = t.params || {};
    var unit = p.unit || '';
    var series = App.Store.metricSeries(t.id, 1);
    var seed = series.length ? num(series[series.length - 1].value) : '';

    U.openModal(
      '<h2>' + U.esc(t.name) + '</h2>' +
      '<p class="sub">填一个数' + (unit ? '（' + U.esc(unit) + '）' : '') + '，只记读数，不计时长。</p>' +
      '<input class="field bd-field" id="bd-num" type="number" inputmode="decimal" ' +
      'step="' + (Number(p.step) || 1) + '"' +
      (p.bounds ? ' min="' + p.bounds[0] + '" max="' + p.bounds[1] + '"' : ' max="1000000"') +
      ' value="' + U.esc(seed) + '">' +
      '<div class="bd-err" id="bd-err"></div>' +
      (p.bounds ? '<p class="sub">量程 ' + p.bounds[0] + '–' + p.bounds[1] + ' ' + U.esc(unit) + '，超出不收</p>' : '') +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="bd-cancel">算了</button>' +
      '<button class="btn primary" id="bd-ok">记下</button>' +
      '</div>',
      function (root) {
        var input = root.querySelector('#bd-num');
        input.focus();
        input.select();
        var errEl = root.querySelector('#bd-err');
        function save() {
          var v = Number(input.value);
          if (!isFinite(v) || input.value === '') { errEl.textContent = '先填一个数'; return; }
          /* 先按器具量程预检，把原因留在弹窗里，不用猜 toast 说了什么 */
          var problem = App.Store.checkValue(t, v);
          if (problem) { errEl.textContent = problem; return; }
          problem = App.Store.checkDay(t, v);
          if (problem) { errEl.textContent = problem; return; }
          errEl.textContent = '';
          try {
            App.Store.addEvent({
              code: t.code,
              kind: 'sample',
              toolId: t.id,
              durationS: 0,
              title: t.name + ' ' + num(v) + unit,
              extra: { value: v, unit: unit }
            });
            U.closeModal();
            U.toast('记下了');
            render();
          } catch (err) { errEl.textContent = err.message; }
        }
        root.querySelector('#bd-ok').addEventListener('click', save);
        root.querySelector('#bd-cancel').addEventListener('click', U.closeModal);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
      }
    );
  }

  function askText(t) {
    if (!t) return;
    var p = t.params || {};
    U.openModal(
      '<h2>' + U.esc(t.name) + '</h2>' +
      '<p class="sub">' + U.esc(p.add || '加一条') + '</p>' +
      '<input class="field bd-field" id="bd-text" type="text" placeholder="写一句就行">' +
      '<div class="bd-err" id="bd-err"></div>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="bd-cancel">算了</button>' +
      '<button class="btn primary" id="bd-ok">加上</button>' +
      '</div>',
      function (root) {
        var input = root.querySelector('#bd-text');
        var errEl = root.querySelector('#bd-err');
        input.focus();
        function save() {
          var v = input.value.trim();
          if (!v) { errEl.textContent = '写点什么再存'; input.focus(); return; }
          var problem = App.Store.checkText(v, '名字');
          if (problem) { errEl.textContent = problem; return; }
          errEl.textContent = '';
          try {
            App.Store.addEntity({
              kind: 'item',
              toolId: t.id,
              title: v,
              code: t.code,
              status: 'open'
            });
            U.closeModal();
            render();
          } catch (err) { errEl.textContent = err.message; }
        }
        root.querySelector('#bd-ok').addEventListener('click', save);
        root.querySelector('#bd-cancel').addEventListener('click', U.closeModal);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
      }
    );
  }

  /** 周期对象：先给它起个名字，之后就能对它「做一次」了 */
  function askTrack(t) {
    if (!t) return;
    var p = t.params || {};
    U.openModal(
      '<h2>加一个' + U.esc(t.name) + '</h2>' +
      '<p class="sub">起个名字，比如「窗台那盆」「客厅那个」</p>' +
      '<input class="field bd-field" id="bd-name" type="text">' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="bd-cancel">算了</button>' +
      '<button class="btn primary" id="bd-ok">加上</button>' +
      '</div>',
      function (root) {
        var input = root.querySelector('#bd-name');
        input.focus();
        function save() {
          var v = input.value.trim();
          if (!v) { input.focus(); return; }
          try {
            App.Store.addEntity({
              kind: 'track',
              toolId: t.id,
              title: v,
              code: t.code,
              meta: { cycleDays: Number(p.cycleDays) || 7, action: p.action || '' }
            });
            U.closeModal();
            render();
          } catch (err) { U.toast(err.message); }
        }
        root.querySelector('#bd-ok').addEventListener('click', save);
        root.querySelector('#bd-cancel').addEventListener('click', U.closeModal);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
      }
    );
  }

  /* ---------------- 对外 ---------------- */
  App.Board = {
    init: function () {
      U = App.UI;
      el.body = document.getElementById('bd-body');
      CUR = App.Store.getSettings().lastBoard || null;
      render();
      App.Store.on(function (type) {
        if (type === 'events' || type === 'entities' || type === 'tools' || type === 'codes') {
          /* 正在弹窗输入时不重建，否则输入框会丢焦点 */
          if (document.getElementById('mask') && !document.getElementById('mask').hidden) return;
          render();
        }
      });
    },

    /** 切到某个板块。导航栏的按钮直接调它。 */
    show: function (code) {
      CUR = code;
      App.Store.setSettings({ lastBoard: code });
      render();
      App.go('board');
    },

    current: function () { return CUR; },
    render: render
  };
})(window);
