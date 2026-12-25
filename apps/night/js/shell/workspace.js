/**
 * workspace.js —— 每个工具的“完整工作区抬头”。
 *
 * 旧页面一进来就是输入框或图表，用户不知道自己在哪个工具、今天做了什么、
 * 历史在哪里。这里统一补三层：工具身份、关键读数、历史与设置入口。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var bound = false;
  var currentView = null;

  var DESC = {
    '番茄': '25 分钟一段，结束后自动写入时间线。',
    '深度': '给需要连续思考的事情留一整块不被打断的时间。',
    '喘息': '短休息也算生活的一部分，不要求你一直高效。',
    '正计时': '不设结束时间，从开始到停下都如实记录。',
    '体温': '记录数值、测量部位与身体感受，异常时给出就医提示。',
    '体重': '看长期趋势，不被某一天的波动影响判断。',
    '心情': '给情绪一个刻度，方便以后回看是什么在影响你。',
    '睡眠': '记录睡眠时长与质量，看到最近的节律。',
    '喝水': '白水逐笔记录；咖啡和饮料按 1.0 系数只读汇入全天总量。',
    '咖啡': '记录饮品与咖啡因，查看今日参考线、残留曲线和 7/30 天趋势。',
    '饮料': '手动输入或选择常见饮品，估算糖、钠、能量与咖啡因。',
    '阅读页数': '记下本次页数、章节或起止页；阅读量与书籍当前进度分开计算。',
    '卡路里': '食物库、餐次、营养素、周月趋势与分享卡片都在这里。',
    '步数': '手动记录每天走了多少，和自己比而不是和别人比。',
    '里程': '跑步、骑行和通勤的距离都可以进入同一本账。',
    '待办': '清单可以标进行中、完成、预计时长，还能直接开始专注。',
    '书单': '想读、在读、读完都有状态；页码校正留痕，阅读记录可改可删。',
    '影单': '把想看的和已经看过的收在一起，不靠记忆翻找。',
    '想买': '先放进愿望单，给自己一点时间再决定。',
    '买菜': '持续采购清单：未买完、暂缓和已购条目都会保留，购买可撤销。',
    '买衣': '记录想添置的衣物与购买状态。',
    '衣橱': '管理已有衣物的尺码、季节、穿着次数与洗护记录。',
    '多肉': '浇水周期、最近一次养护和下一次提醒。',
    '鱼缸': '换水、喂食和设备维护都能记录。',
    '猫砂': '按周期记录更换，不用靠鼻子提醒自己。',
    '滤芯': '滤芯寿命倒计时与更换历史。',
    '每日打卡': '每天一次，支持完成、跳过，连续记录不轻易中断。',
    '换洗': '床品、毛巾等日用品按周期提醒换洗。'
  };

  function dayStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function weekStart() { var d = dayStart(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }
  function fmtS(s) { s = Number(s) || 0; var m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm'; }
  function fmtNum(v, d) { return isFinite(v) ? Number(v).toFixed(d || 0).replace(/\.0+$/, '') : '—'; }
  function clsOf(view) { return view === 'pomodoro' ? 'timer' : view; }
  function toolOf(view) { return App.Store.activeTool(clsOf(view)); }
  function codeOf(t) { return t && t.code ? App.Store.getCode(t.code) : null; }

  function baselineText(t, view) {
    var p = t.params || {};
    var cls = clsOf(view);
    var bits = [];
    if (cls === 'timer') bits.push('每天 ' + (p.dailyGoal || 4) + ' 段');
    else if (cls === 'metric') {
      if (t.params && t.params.activity && App.Activity && App.Activity.goalInfoFor) {
        var activityGoal = App.Activity.goalInfoFor(t);
        bits.push('目标 ' + activityGoal.value + (p.unit || '') + '（' + activityGoal.source + '）');
      } else if (t.name === '睡眠' && App.Sleep) {
        var sr = App.Sleep.range(t), sg = App.Sleep.goal(t);
        bits.push('目标 ' + sg.value + 'h（' + sg.source + '）');
        bits.push('关注区间 ' + sr.low + '–' + sr.high + 'h' + (sr.custom ? '（自定义）' : '（常用参考）'));
      } else if (t.name === '体重' && App.WeightPage) {
        bits.push(App.WeightPage.baselineText(t));
      } else if (p.personalTarget != null || p.target != null) bits.push('目标 ' + App.Store.targetOf(t, p.target || 0) + (p.unit || ''));
      if (t.name !== '睡眠' && (p.judgeLow != null || p.judgeHigh != null)) bits.push('关注区间 ' + (p.judgeLow == null ? '—' : p.judgeLow) + '–' + (p.judgeHigh == null ? '—' : p.judgeHigh) + (p.unit || ''));
    } else if (cls === 'state') {
      if (p.wardrobe) bits.push('在穿 → 待洗 → 收纳，穿着与洗护分别记账');
      else bits.push('默认每条 ' + (p.defaultEstimate || 25) + ' 分钟');
    } else bits.push('每 ' + (p.intervalDays || p.interval || 7) + ' 天维护');
    if (p.baselineNote) bits.push(p.baselineNote);
    return bits.join(' · ');
  }

  function statsFor(t, view) {
    var today = App.Store.queryLive({ toolId: t.id, from: dayStart() });
    var all = App.Store.toolEvents(t.id);
    if (view === 'pomodoro') {
      var ts = 0; today.forEach(function (e) { ts += Number(e.durationS) || 0; });
      var week = App.Store.toolEvents(t.id, 500).filter(function (e) { return new Date(e.startedAt) >= weekStart() && App.Store.kindCounts(e.kind); });
      return [
        { k: '今天投入', v: ts ? fmtS(ts) : '0m', s: today.length + ' 段专注' },
        { k: '本周节奏', v: week.length + ' 段', s: '全部自动进入回顾' },
        { k: '历史记录', v: all.length + ' 条', s: '随时可回看和导出' }
      ];
    }
    if (view === 'metric') {
      var p = t.params || {};
      if (p.activity && App.Activity && App.Activity.summarizeFor) {
        var activity = App.Activity.summarizeFor(t);
        return [
          { k: '今日累计', v: fmtNum(activity.today.value, p.activity === 'steps' ? 0 : 1) + (p.unit || ''), s: activity.today.count + ' 笔活动记录' },
          { k: '近 7 天日均', v: fmtNum(activity.avg7, p.activity === 'steps' ? 0 : 1) + (p.unit || ''), s: '合计 ' + fmtNum(activity.total7, 1) + ' · ' + activity.active7 + ' 个活动日' },
          { k: '连续达标', v: activity.currentStreak + ' 天', s: '近 30 天达标 ' + activity.hit30 + ' 天' }
        ];
      }
      if (t.name === '体重' && App.WeightPage) return App.WeightPage.statsFor(t);
      if (t.name === '心情' && App.Mood) {
        var moodEntries = App.Mood.entries(all);
        var moodWeek = App.Mood.summarize(all, { now: new Date() });
        var moodDaily = App.Mood.dailyAverages(all);
        var recentMood = moodEntries.length ? moodEntries[0] : null;
        return [
          { k: '最近心情', v: recentMood ? App.Mood.levelEmoji(recentMood.value) + ' ' + App.Mood.levelLabel(recentMood.value) : '还没记', s: recentMood ? recentMood.value + ' 分 · ' + new Date(recentMood.at).toLocaleDateString('zh-CN') : '选一个表情即可记下' },
          { k: '今日记录', v: today.length + ' 笔', s: '本周 ' + moodWeek.count + ' 笔 · ' + moodWeek.activeDays + ' 个记录日' },
          { k: '本周平均', v: moodWeek.avg == null ? '—' : moodWeek.avg + ' 分', s: moodDaily.length ? '同日多次先按日均计算趋势' : '样本不足时不做评价' }
        ];
      }
      if (t.name === '睡眠' && App.Sleep) {
        var ss = App.Sleep.summarize(t, { days: 14 });
        return [
          { k: '最近一晚', v: ss.last ? fmtNum(ss.last.hours, 1) + 'h' : '还没记', s: ss.last ? ss.last.key + ' 晚' : '先记下昨晚的时长' },
          { k: '近 14 晚平均', v: ss.avgHours == null ? '—' : fmtNum(ss.avgHours, 1) + 'h', s: ss.count + ' 晚有效 · 同晚补记不重复计数' },
          { k: '近 28 晚中位', v: ss.baselineMedian == null ? '样本不足' : fmtNum(ss.baselineMedian, 1) + 'h', s: ss.baselineCount + ' 个有效夜晚' }
        ];
      }
      if (t.name === '体温' && App.Temperature) {
        var tempReadings = all.filter(function (e) { return e.kind !== 'medication' && e.extra && e.extra.value != null; });
        var tempSeries = App.Store.metricSeries(t.id, 500);
        var tempLast = tempSeries.length ? tempSeries[tempSeries.length - 1] : null;
        var tempSince = new Date(); tempSince.setHours(0, 0, 0, 0); tempSince.setDate(tempSince.getDate() - 6);
        var weekTemp = App.Temperature.summarize(tempReadings, { since: tempSince.getTime() });
        var tempBaseline = App.Temperature.personalBaseline(tempReadings);
        var todayTemp = today.filter(function (e) { return e.kind !== 'medication' && e.extra && e.extra.value != null; }).length;
        return [
          { k: '最近体温', v: tempLast ? fmtNum(tempLast.value, 1) + (p.unit || '') : '还没记', s: tempLast ? App.Temperature.siteLabel(tempLast.site) + ' · ' + new Date(tempLast.at).toLocaleDateString('zh-CN') : '先记下第一个数' },
          { k: '今日 / 近 7 天', v: todayTemp + ' 次 / ' + weekTemp.count + ' 次', s: '近 7 天达到部位发热线 ' + weekTemp.feverCount + ' 次' },
          { k: '个人参考中位', v: tempBaseline.median == null ? '样本不足' : fmtNum(tempBaseline.median, 1) + (p.unit || ''), s: tempBaseline.median == null ? '同部位非发热读数满 5 条后显示' : App.Temperature.siteLabel(tempBaseline.site) + ' · ' + tempBaseline.count + ' 条非发热读数' }
        ];
      }
      if (t.name === '阅读页数' && App.Store.readingStats) {
        var reading = App.Store.readingStats(t.id);
        return [
          { k: '今日阅读', v: reading.todayPages + (p.unit || '页'), s: reading.todayCount + ' 笔记录 · 按实际发生日统计' },
          { k: '近 7 天阅读', v: reading.weekPages + (p.unit || '页'), s: reading.weekCount + ' 笔 · ' + reading.activeDays + ' 个阅读日' },
          { k: '书籍进度', v: String(App.Store.entitiesByTool((App.Store.tools('state').filter(function (x) { return x.name === '书单'; })[0] || {}).id).length), s: '当前页码与历史阅读量分开计算' }
        ];
      }
      var series = App.Store.metricSeries(t.id, 500);
      var last = series.length ? series[series.length - 1].value : null;
      var baseline = App.Store.metricBaseline(t.id, 14);
      return [
        { k: '最近读数', v: last == null ? '还没记' : fmtNum(last, 1) + (p.unit || ''), s: series.length ? new Date(series[series.length - 1].at).toLocaleDateString('zh-CN') : '先记下第一个数' },
        { k: '今日记录', v: String(today.length), s: '读数是事件，不计入时长' },
        { k: '近 14 天中位', v: baseline.median == null ? '样本不足' : fmtNum(baseline.median, 1) + (p.unit || ''), s: baseline.count + ' 个有效读数' }
      ];
    }
    if (view === 'state') {
      var ents = App.Store.entitiesByTool(t.id);
      if (t.params && t.params.wardrobe) {
        var wearing = ents.filter(function (e) { return e.status === 'open'; }).length;
        var pending = ents.filter(function (e) { return e.status === 'doing'; }).length;
        var stored = ents.filter(function (e) { return e.status === 'done'; }).length;
        var month = dayStart(); month.setDate(1);
        var monthWear = App.Store.queryEvents({ toolId: t.id, from: month, to: new Date() }).filter(function (e) { return e.kind === 'wear'; }).length;
        return [
          { k: '衣物总数', v: String(ents.length), s: '在穿 ' + wearing + ' · 收纳 ' + stored },
          { k: '待洗', v: String(pending), s: pending ? '点洗护后回到在穿' : '当前没有待洗衣物' },
          { k: '本月穿着', v: monthWear + ' 次', s: '穿着与洗护另行记账' }
        ];
      }
      var open = ents.filter(function (e) { return e.status !== 'done'; }).length;
      var done = ents.length - open;
      return [
        { k: '正在处理', v: String(open), s: '条还没有完成' },
        { k: '已经完成', v: String(done), s: '完成记录都会留在账本里' },
        { k: '工具记录', v: all.length + ' 条', s: '包含新建、状态和专注关联' }
      ];
    }
    var st = App.Store.habitStreak(t.id);
    return [
      { k: '当前连续', v: st.current + ' 天', s: '今天还没做不算断' },
      { k: '历史最佳', v: st.best + ' 天', s: '跳过不打断连续' },
      { k: '近 7 天', v: st.done7 + ' / 7', s: '完成率 ' + st.rate7 + '%' }
    ];
  }

  var LIST_HEADS = {
    '书单': { slug: 'book', crumb: '学习 · 书架', art: '<span class="nx-art-shelf"><i></i><i></i><i></i><i></i><i></i></span>' },
    '影单': { slug: 'film', crumb: '玩乐 · 片单', art: '<span class="nx-art-ticket"><b>ADMIT ONE</b><em>NO.02</em></span>' },
    '想买': { slug: 'want', crumb: '住 · 冷静清单', art: '<span class="nx-art-calm"><b>24h</b><i></i></span>' },
    '买菜': { slug: 'grocery', crumb: '吃 · 采购单', art: '<span class="nx-art-market"><i></i><i></i><i></i></span>' },
    '买衣': { slug: 'cloth', crumb: '穿 · 衣架', art: '<span class="nx-art-hanger"><i></i></span>' }
  };

  function render(view) {
    if (!U) U = App.UI;
    currentView = view;
    var cls = clsOf(view);
    if (['timer', 'metric', 'state', 'cycle'].indexOf(cls) < 0) return;
    var host = document.querySelector('#view-' + view + ' [data-workspace]');
    if (!host) return;
    var t = toolOf(view);
    if (!t) { host.innerHTML = ''; return; }
    var c = codeOf(t) || { label: '未分组', emoji: '•', color: '#9AA1B5' };
    var themes = { '番茄':'tomato', '深度':'deep', '喘息':'rest', '正计时':'up', '待办':'todo', '每日打卡':'habit' };
    host.closest('.view').dataset.focusTheme = themes[t.name] || '';
    host.closest('.view').dataset.lifeTool = ["想买","买菜","买衣","衣橱","多肉","鱼缸","猫砂","滤芯","换洗","阅读页数","书单","影单"].includes(t.name) ? t.name : '';
    var stats = statsFor(t, view);
    var displayName = App.Store.toolDisplayName ? App.Store.toolDisplayName(t) : t.name;
    host.innerHTML = '<div class="nx-workspace">' +
      '<div class="nx-ws-top"><button class="nx-ws-back" data-ws-back="1">← 板块</button>' +
      '<div class="nx-ws-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
      (function () {
        var listHead = cls === 'state' ? LIST_HEADS[t.name] : null;
        var cardCls = 'nx-ws-card' + (listHead ? ' nx-ws-list nx-ws-' + listHead.slug : '');
        var crumb = listHead ? listHead.crumb : (U.esc(c.emoji || '') + ' ' + U.esc(c.label) + ' · ' + labelOf(cls, t));
        return '<div class="' + cardCls + '" style="--c:' + U.esc(c.color) + '">' +
        (listHead ? '<span class="nx-ws-art" aria-hidden="true">' + listHead.art + '</span>' : '') +
        '<div class="nx-ws-identity"><span class="nx-ws-icon">' + U.esc(t.emoji || '•') + '</span>' +
          '<div><div class="nx-ws-crumb">' + crumb + '</div>' +
            '<h2>' + U.esc(displayName) + '</h2><p>' + U.esc(DESC[t.name] || '一条清楚、可回看的个人记录。') + '</p>' +
            '<span class="nx-ws-baseline">🎯 我的基准：' + U.esc(baselineText(t, view)) + '</span></div></div>' +
        '<div class="nx-ws-stats">' + stats.map(function (s) { return '<div class="nx-ws-stat"><span>' + s.k + '</span><b>' + s.v + '</b><small>' + s.s + '</small></div>'; }).join('') + '</div>' +
      '</div>';
      })() +
    '</div>';
  }

  function labelOf(cls, tool) { return cls === 'timer' ? '计时' : cls === 'metric' ? '读数' : cls === 'state' ? (tool && tool.params && tool.params.wardrobe ? '衣物管理' : '清单') : '节奏'; }

  function weekInsight(t, cls) {
    var from = weekStart(), now = new Date();
    var events = App.Store.queryEvents({ from: from, to: now, toolId: t.id });
    var cells = [];
    var note = '';
    if (cls === 'timer') {
      var sec = 0; events.forEach(function (e) { if (App.Store.kindCounts(e.kind)) sec += Number(e.durationS) || 0; });
      cells = [
        { v: U.fmtDur(sec), k: '本周投入' },
        { v: events.length + ' 段', k: '专注次数' },
        { v: events.length ? U.fmtDur(sec / events.length) : '—', k: '平均每段' }
      ];
      note = events.length ? '专注记录会同时进入回顾页和对应对象。' : '本周还没有记录。从首页工作流或工具内开始一段专注。';
    } else if (cls === 'metric' && t.params && t.params.activity && App.Activity && App.Activity.summarizeFor) {
      var activity = App.Activity.summarizeFor(t);
      var week = activity.week;
      var weekAvg = week.elapsedDays ? week.total / week.elapsedDays : 0;
      var digits = t.params.activity === 'steps' ? 0 : 1;
      var activityUnit = (t.params && t.params.unit) || '';
      cells = [
        { v: fmtNum(week.total, 1) + activityUnit, k: '本周累计' },
        { v: fmtNum(weekAvg, digits) + activityUnit, k: '日均（含未记录日）' },
        { v: week.days + ' 天', k: '活动天数' }
      ];
      note = '本周 ' + week.count + ' 次活动、' + fmtNum(week.duration, 0) + ' 分钟；' +
        (activity.target > 0 ? '已有 ' + week.hitDays + ' 天达到每日目标。' : '尚未设置每日目标。') +
        ' 趋势与连续达标按自然日汇总，不用记录次数代替天数。';
    } else if (cls === 'metric' && t.name === '体重' && App.WeightPage) {
      return App.WeightPage.weekInsight(t);
    } else if (cls === 'metric' && t.name === '心情' && App.Mood) {
      var moodWeek = App.Mood.summarize(events, { now: now });
      cells = [
        { v: moodWeek.avg == null ? '—' : String(moodWeek.avg) + ' 分', k: '本周平均 · ' + moodWeek.count + ' 笔' },
        { v: String(moodWeek.activeDays) + ' 天', k: '有记录的日子' },
        { v: moodWeek.factors.length ? moodWeek.factors[0].name : '—', k: moodWeek.factors.length ? '最常共同出现的因素 · ' + moodWeek.factors[0].count + ' 次' : '相关因素' }
      ];
      note = moodWeek.count
        ? '心情分布：' + moodWeek.distribution.filter(function (x) { return x.count; }).map(function (x) { return x.label + ' ' + x.count + ' 次'; }).join(' · ') + '。标签只描述共同出现的记录，不代表因果。'
        : '本周还没有心情记录。可以只选一个表情，也可以补充情绪词、相关因素或备注。';
    } else if (cls === 'metric' && t.name === '睡眠' && App.Sleep) {
      var sleepWeek = App.Sleep.summarize(t, { from: from, to: now });
      cells = [
        { v: sleepWeek.avgHours == null ? '—' : fmtNum(sleepWeek.avgHours, 1) + 'h', k: '本周平均 · ' + sleepWeek.count + ' 晚' },
        { v: sleepWeek.avgEfficiency == null ? '—' : Math.round(sleepWeek.avgEfficiency) + '%', k: '平均睡眠效率' },
        { v: sleepWeek.hitNights + ' / ' + sleepWeek.count, k: '达到个人目标的夜晚' }
      ];
      note = sleepWeek.count
        ? '按夜晚去重，共 ' + sleepWeek.recordCount + ' 条原始记录；效率只统计有完整起止的 ' + sleepWeek.efficiencyCount + ' 晚。'
        : '本周还没有睡眠记录。可以只记昨晚小时数，也可以展开完整日记。';
    } else if (cls === 'metric' && t.name === '阅读页数') {
      var readEvents = events.filter(function (e) {
        return e.kind === 'sample' && e.extra && isFinite(Number(e.extra.value));
      });
      var readPages = readEvents.reduce(function (sum, e) { return sum + Number(e.extra.value); }, 0);
      var readDays = Object.create(null);
      readEvents.forEach(function (e) { readDays[localDateKey(e.startedAt)] = true; });
      cells = [
        { v: readPages + ' 页', k: '本周阅读量（含重读）' },
        { v: readEvents.length + ' 笔', k: '阅读记录' },
        { v: Object.keys(readDays).length + ' 天', k: '有阅读的日子' }
      ];
      note = readEvents.length
        ? '按实际阅读发生时间汇总；页码校正只改变书籍当前位置，不计入阅读量。'
        : '本周还没有阅读记录。可以只记本次页数，也可以展开补记章节和起止页。';
    } else if (cls === 'metric') {
      var vals = events.filter(function (e) { return e.extra && typeof e.extra.value === 'number' && isFinite(e.extra.value); }).map(function (e) { return e.extra.value; });
      var avg = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : null;
      var min = vals.length ? Math.min.apply(null, vals) : null;
      var max = vals.length ? Math.max.apply(null, vals) : null;
      var unit = (t.params && t.params.unit) || '';
      cells = [
        { v: avg == null ? '—' : fmtNum(avg, 1) + unit, k: '本周平均' },
        { v: min == null ? '—' : fmtNum(min, 1) + unit, k: '最低' },
        { v: max == null ? '—' : fmtNum(max, 1) + unit, k: '最高' }
      ];
      note = vals.length ? '共记录 ' + vals.length + ' 个数；趋势图在读数页下方。' : '本周还没有读数。先记一个数，再和趋势对照。';
    } else if (cls === 'state') {
      var items = App.Store.entitiesByTool(t.id);
      if (t.params && t.params.wardrobe) {
        cells = [
          { v: String(items.length), k: '衣物总数' },
          { v: String(events.filter(function (e) { return e.kind === 'wear'; }).length) + ' 次', k: '本周穿着' },
          { v: String(events.filter(function (e) { return e.kind === 'laundry'; }).length) + ' 次', k: '本周洗护' }
        ];
        note = items.some(function (x) { return x.status === 'doing'; }) ? '待洗衣物已在衣橱中单独分组；洗完点「洗护」，会同步累计洗护次数并归零上次洗后的穿着次数。' : '衣橱按在穿、待洗、收纳分组；穿着与洗护会进入时间线。';
      } else {
        var open = items.filter(function (x) { return x.status !== 'done'; }).length;
        var done = items.length - open;
        var today = dayStart();
        var overdue = items.filter(function (x) { return x.status !== 'done' && x.meta && x.meta.dueDate && new Date(x.meta.dueDate + 'T00:00:00') < today; }).length;
        cells = [
          { v: String(items.length), k: '全部条目' },
          { v: String(done), k: '已完成' },
          { v: overdue ? overdue + ' 条' : String(open), k: overdue ? '已逾期' : '待处理' }
        ];
        note = overdue ? '先处理逾期条目，或者把它们重新安排到合理日期。' : (open ? '清单里还有 ' + open + ' 条可以继续推进。' : '这份清单目前是空的。');
      }
    } else {
      var objs = App.Store.entitiesByTool(t.id);
      var due = 0;
      objs.forEach(function (en) {
        var last = null;
        App.Store.entityEvents(en.id).forEach(function (e) { if (e.kind === 'care') { var d = new Date(e.startedAt); if (!last || d > last) last = d; } });
        if (last) { var days = Math.floor((dayStart().getTime() - new Date(last).setHours(0,0,0,0)) / 86400000); if (days >= (Number(en.meta && en.meta.cycleDays) || 7)) due++; }
      });
      cells = [
        { v: String(objs.length), k: '周期对象' },
        { v: String(due), k: '当前到点' },
        { v: events.length + ' 条', k: '本周维护' }
      ];
      note = due ? '有 ' + due + ' 个对象已经到维护时间，可以在周期页直接记录。' : '当前没有到点对象，维护历史会持续累积。';
    }
    var base = baselineText(t, cls);
    if (base) note += ' 当前判断基准：' + base + '。';
    return { cells: cells, note: note };
  }

  function openInsight() {
    var t = toolOf(currentView);
    if (!t) return;
    var cls = clsOf(currentView);
    var data = weekInsight(t, cls);
    U.openModal('<div class="nx-insight"><span class="hb-eyebrow">WEEKLY SUMMARY</span><h2>' + U.esc(t.emoji + ' ' + t.name) + ' · 本周摘要</h2><p class="sub">' + U.esc(data.note) + '</p><div class="nx-insight-grid">' + data.cells.map(function (x) { return '<div><b>' + U.esc(x.v) + '</b><span>' + U.esc(x.k) + '</span></div>'; }).join('') + '</div><div class="modal-actions"><button class="btn primary" id="ws-insight-close">知道了</button></div></div>', function (root) { root.querySelector('#ws-insight-close').addEventListener('click', U.closeModal); });
  }

  var HISTORY_PAGE = 50;
  var historyState = null;

  function localDateKey(d) {
    var x = d ? new Date(d) : new Date();
    if (isNaN(x.getTime())) return '';
    return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
  }

  function openHistory(options) {
    options = options || {};
    var t = options.tool || toolOf(currentView);
    if (!t) return;
    var all = App.Store.toolEvents(t.id);
    if (!options.preserve || !historyState || historyState.toolId !== t.id) {
      historyState = { toolId: t.id, date: options.date || '', shown: HISTORY_PAGE, scrollTop: 0 };
    }
    var dateFilter = options.date !== undefined ? options.date : historyState.date;
    var shown = options.resetPage ? HISTORY_PAGE : historyState.shown;
    historyState.date = dateFilter;
    historyState.shown = shown;
    var isTemp = t.name === '体温' && App.Metric;
    var isWeight = t.name === '体重' && App.WeightPage;
    var isMood = t.name === '心情' && App.Mood;
    var isReading = t.name === '阅读页数' && App.Metric;

    function visibleList() {
      if (!dateFilter) return all;
      return all.filter(function (e) { return localDateKey(e.startedAt) === dateFilter; });
    }

    function rowHTML(e) {
      var date = new Date(e.startedAt);
      var value = '状态记录';
      if (e.kind === 'purchase' && e.extra) {
        value = '估价数量 ' + (e.extra.quantity || 1) + ' · ¥' + (e.extra.estimatedTotal || 0) + '（非实际消费）';
      } else if (e.kind === 'groceryStatus' && e.extra) {
        value = ({ open: '重新待买', deferred: '暂缓', cancelled: '不买了', done: '已买' })[e.extra.to] || '采购状态';
      } else {
        value = isWeight ? App.WeightPage.eventValue(e, t) : (e.kind === 'readingAdjustment' && e.extra
        ? '校正至 ' + e.extra.toPage + ' 页'
        : (e.kind === 'medication' && e.extra
          ? '用药 · ' + (e.extra.medicine || '') + (e.extra.dose ? ' ' + e.extra.dose : '')
          : (e.extra && e.extra.value != null ? e.extra.value + (e.extra.unit || '') : (e.durationS ? fmtS(e.durationS) : (e.kind === 'watch' ? '一次观看' : '状态记录')))));
      }
      var context = isTemp && e.kind !== 'medication' && App.Metric.tempContext ? App.Metric.tempContext(e) : (isWeight ? App.WeightPage.context(e) : (isMood ? App.Mood.contextText(e) : (e.note || '')));
      if (isMood && e.extra && e.extra.value != null) value = App.Mood.levelEmoji(e.extra.value) + ' ' + e.extra.value + ' 分';
      return '<div class="nx-history-row" data-history-eid="' + U.esc(e.id) + '">' +
        '<time>' + date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) +
        '<small>' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '</small></time>' +
        '<div><b>' + U.esc(e.title || t.name) + '</b><span>' + U.esc(value) + (context ? ' · ' + U.esc(context) : '') + '</span></div>' +
        ((isTemp || isWeight || isMood || (isReading && e.kind === 'sample')) ? '<div class="nx-history-row-actions"><button class="btn ghost sm" data-history-edit="' + U.esc(e.id) +
          '" data-history-kind="' + U.esc(e.kind) + '">改</button>' +
          '<button class="btn ghost sm tm-del" data-history-del="' + U.esc(e.id) + '">删</button></div>' : '') +
        '<em class="' + U.esc(e.kind) + '">' + U.esc(App.Store.kindInfo(e.kind).label) + '</em></div>';
    }

    U.openModal(
      '<div class="nx-history"><div class="nx-history-head"><div><span class="hb-eyebrow">' + U.esc(t.emoji + ' ' + t.name) + '</span><h2>完整历史</h2>' +
      '<p id="hb-history-count">共 ' + all.length + ' 条记录 · 全部可导出</p></div>' +
      '<div class="nx-history-actions"><button class="btn ghost sm" id="hb-history-export-filter"' + (dateFilter ? '' : ' hidden') + '>导出当前筛选</button>' +
      '<button class="btn ghost sm" id="hb-history-export">导出全部 CSV</button></div></div>' +
      '<div class="nx-history-filter"><label>定位日期<input class="field" id="hb-history-date" type="date" value="' + U.esc(dateFilter) + '"></label>' +
      (dateFilter ? '<button class="btn ghost sm" id="hb-history-clear-date">清除日期筛选</button>' : '') +
      '<span>按实际发生时间筛选；补记旧记录也能找到。</span></div>' +
      '<div class="nx-history-list" id="nx-history-list"></div>' +
      '<div class="nx-history-more"><button class="btn ghost sm" id="hb-history-load">加载更早记录</button>' +
      '<span id="hb-history-progress"></span></div></div>',
      function (root) {
        function renderRows() {
          var list = visibleList();
          historyState.shown = shown;
          var rows = list.slice(0, shown);
          var box = root.querySelector('#nx-history-list');
          var load = root.querySelector('#hb-history-load');
          var progress = root.querySelector('#hb-history-progress');
          var count = root.querySelector('#hb-history-count');
          if (!box) return;
          box.innerHTML = rows.length ? rows.map(rowHTML).join('') :
            '<div class="nx-history-empty">' + (dateFilter ? '这一天没有记录，换个日期或清除筛选。' : '还没有记录。上面完成一次后，这里就会长出来。') + '</div>';
          count.textContent = dateFilter
            ? dateFilter + '：' + list.length + ' 条 · 全部 ' + all.length + ' 条可导出'
            : '共 ' + all.length + ' 条记录 · 全部可导出';
          load.hidden = shown >= list.length;
          progress.textContent = list.length ? '已显示 ' + rows.length + ' / ' + list.length + ' 条' : '';
        }

        root.querySelector('#hb-history-export').addEventListener('click', function () {
          /* “全部”始终导出该工具全量，不受日期筛选和分批加载影响。 */
          exportCsv(t, all, '全部');
        });
        var exportFiltered = root.querySelector('#hb-history-export-filter');
        if (exportFiltered) exportFiltered.addEventListener('click', function () {
          exportCsv(t, visibleList(), dateFilter);
        });
        root.querySelector('#hb-history-load').addEventListener('click', function () {
          shown += HISTORY_PAGE;
          renderRows();
        });
        root.querySelector('#hb-history-date').addEventListener('change', function (ev) {
          historyState.scrollTop = 0;
          openHistory({ tool: t, date: ev.target.value, resetPage: true });
        });
        var clear = root.querySelector('#hb-history-clear-date');
        if (clear) clear.addEventListener('click', function () {
          historyState.date = '';
          historyState.scrollTop = 0;
          openHistory({ tool: t, date: '', resetPage: true });
        });

        if (isTemp || isWeight || isMood || isReading) {
          root.querySelector('#nx-history-list').addEventListener('click', function (ev) {
            var edit = ev.target.closest('[data-history-edit]');
            var del = ev.target.closest('[data-history-del]');
            if (edit || del) historyState.scrollTop = root.querySelector('#nx-history-list').scrollTop;
            if (edit) {
              var editId = edit.getAttribute('data-history-edit');
              if (isReading) {
                App.Metric.openReadingEditor(editId, { returnToHistory: true, tool: t });
              } else if (isMood) {
                App.Mood.openEditor(editId, { returnToHistory: true, tool: t });
              } else if (isWeight) {
                App.WeightPage.openEditor(editId, { returnToHistory: true, tool: t });
              } else if (edit.getAttribute('data-history-kind') === 'medication') {
                App.Metric.openMedicationEditor(editId, null, { returnToHistory: true, tool: t });
              } else {
                App.Metric.openTempEditor(editId, { returnToHistory: true, tool: t });
              }
            } else if (del) {
              if (isReading) App.Metric.confirmReadingDelete(del.getAttribute('data-history-del'), { returnToHistory: true, tool: t });
              else if (isMood) App.Mood.confirmDelete(del.getAttribute('data-history-del'), { returnToHistory: true, tool: t });
              else if (isWeight) App.WeightPage.confirmDelete(del.getAttribute('data-history-del'), { returnToHistory: true, tool: t });
              else App.Metric.confirmTempDelete(del.getAttribute('data-history-del'), { returnToHistory: true, tool: t });
            }
          });
        }
        renderRows();
        var historyList = root.querySelector('#nx-history-list');
        if (historyState.scrollTop > 0) historyList.scrollTop = historyState.scrollTop;
        historyList.addEventListener('scroll', function () { historyState.scrollTop = historyList.scrollTop; });
      }
    );
  }

  function csvFormulaSafe(value) {
    var text = String(value == null ? '' : value);
    /* Excel/Sheets 会忽略部分前导空白和控制字符后解释公式。
       先在原字符串前加单引号，再保留原文，避免破坏可读的时间与换行。 */
    return /^[\s\x00-\x1F\x7F]*[=+\-@]/.test(text) ? "'" + text : text;
  }

  function csvText(t, list) {
    var esc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = [['时间', '类型', '标题', '时长秒', '数值', '单位', '备注', '测量部位', '症状', '药名', '剂量', '标准kg', '称重情境', '情绪标签', '相关因素', '书籍', '章节/位置', '起始页', '结束页', '阅读方式', '校正后页码', '采购数量', '计划单价', '估价金额（非实际消费）', '采购状态从', '采购状态到'].map(esc).join(',')];
    var siteNames = { axillary: '腋下', oral: '口腔', ear: '耳温', rectal: '肛温', '腋温': '腋下' };
    list.forEach(function (e) {
      var ex = e.extra || {};
      lines.push([
        csvFormulaSafe(e.startedAt), csvFormulaSafe(App.Store.kindInfo(e.kind).label),
        csvFormulaSafe(e.title || ''), csvFormulaSafe(e.durationS || 0),
        ex.value != null ? csvFormulaSafe(ex.value) : '', csvFormulaSafe(ex.unit || ''), csvFormulaSafe(e.note || ''),
        ex.site ? csvFormulaSafe(siteNames[ex.site] || ex.site) : '',
        Array.isArray(ex.symptoms) ? csvFormulaSafe(ex.symptoms.join('、')) : '',
        ex.medicine ? csvFormulaSafe(ex.medicine) : '', ex.dose ? csvFormulaSafe(ex.dose) : '',
        t.name === '体重' && App.Weight ? csvFormulaSafe(App.Weight.eventKg(e, t.params && t.params.unit) || '') : '',
        ex.weighContext ? csvFormulaSafe(ex.weighContext) : '',
        Array.isArray(ex.emotions) ? csvFormulaSafe(ex.emotions.join('、')) : '',
        Array.isArray(ex.factors) ? csvFormulaSafe(ex.factors.join('、')) : '',
        t.name === '阅读页数' || e.kind === 'readingAdjustment' ? csvFormulaSafe(ex.bookTitle || (e.refId && App.Store.getEntity(e.refId) ? App.Store.getEntity(e.refId).title : '')) : '',
        ex.chapter ? csvFormulaSafe(ex.chapter) : '',
        ex.startPage != null ? csvFormulaSafe(ex.startPage) : '',
        ex.endPage != null ? csvFormulaSafe(ex.endPage) : '',
        ex.progressMode === 'reread' ? '重读/翻查' : (ex.readingVersion === 1 ? '推进当前页' : '旧版记录'),
        ex.toPage != null && e.kind === 'readingAdjustment' ? csvFormulaSafe(ex.toPage) : '',
        e.kind === 'purchase' && ex.quantity != null ? csvFormulaSafe(ex.quantity) : '',
        e.kind === 'purchase' && ex.plannedUnitPrice != null ? csvFormulaSafe(ex.plannedUnitPrice) : '',
        e.kind === 'purchase' && ex.estimatedTotal != null ? csvFormulaSafe(ex.estimatedTotal) : '',
        e.kind === 'groceryStatus' && ex.from ? csvFormulaSafe(ex.from) : '',
        e.kind === 'groceryStatus' && ex.to ? csvFormulaSafe(ex.to) : ''
      ].map(esc).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  }

  function exportCsv(t, list, scopeLabel) {
    var text = csvText(t, list);
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = '帮手库-' + t.name + '-' + (scopeLabel || '全部记录') + '.csv'; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
    U.toast('已导出' + (scopeLabel === '全部' ? '全部' : '当前筛选的') + ' ' + list.length + ' 条记录');
  }

  function settingsHtml(t, cls) {
    var p = t.params || {};
    var html = '';
    if (cls === 'timer') html = '<div class="hb-settings-grid"><label>专注分钟<input class="field" id="hb-set-work" type="number" min="1" max="180" value="' + (p.work || 25) + '"></label><label>休息分钟<input class="field" id="hb-set-rest" type="number" min="0" max="60" value="' + (p.rest || 5) + '"></label><label>每日目标段数<input class="field" id="hb-set-goal" type="number" min="1" max="20" value="' + (p.dailyGoal || 4) + '"></label></div>';
    else if (cls === 'metric' && t.name === '体重') {
      var unit = App.Weight.normalizeUnit(p.unit);
      var targetDisplay = p.personalTarget == null ? '' : App.Weight.display(p.personalTarget, unit);
      html = '<div class="hb-settings-grid weight-settings">' +
        '<label>显示与输入单位<select class="field" id="hb-set-unit"><option value="kg"' + (unit === 'kg' ? ' selected' : '') + '>kg（千克）</option><option value="lb"' + (unit === 'lb' ? ' selected' : '') + '>lb（磅）</option></select></label>' +
        '<label>本工具目标（可留空，' + unit + '）<input class="field" id="hb-set-target" type="number" min="2" max="881.8" step="0.1" value="' + targetDisplay + '"></label>' +
        '<label>保持区间（± kg）<input class="field" id="hb-set-weight-tolerance" type="number" min="0" max="20" step="0.1" value="' + (p.maintainToleranceKg == null ? 1 : p.maintainToleranceKg) + '"></label>' +
        '<label class="hb-check-line"><input id="hb-set-weight-default-target" type="checkbox" ' + (p.useDefaultTarget ? 'checked' : '') + '>把旧的 65kg 作为普通参考线</label>' +
        '</div><p class="mv-tip">优先级：本工具目标 → 我的生活基准目标 → 可选的 65kg 参考。目标方向（减脂/保持/增肌）在「我的 → 生活基准 → 目标」中修改。历史记录始终保留标准 kg。</p>';
    }
    else if (cls === 'metric') html = '<div class="hb-settings-grid"><label>单位<input class="field" id="hb-set-unit" maxlength="8" value="' + U.esc(p.unit || '') + '"></label><label>个人目标（可留空）<input class="field" id="hb-set-target" type="number" max="1000000" step="any" value="' + (p.personalTarget == null ? '' : p.personalTarget) + '"></label><label>记录步长<input class="field" id="hb-set-step" type="number" step="any" min="0" max="1000000" value="' + (p.step || 1) + '"></label><label>关注下限（可留空）<input class="field" id="hb-set-low" type="number" max="1000000" step="any" value="' + (p.judgeLow == null ? '' : p.judgeLow) + '"></label><label>关注上限（可留空）<input class="field" id="hb-set-high" type="number" max="1000000" step="any" value="' + (p.judgeHigh == null ? '' : p.judgeHigh) + '"></label></div>';
    else if (cls === 'state') html = '<div class="hb-settings-grid"><label>默认预计分钟<input class="field" id="hb-set-estimate" type="number" min="0" max="720" value="' + (p.defaultEstimate || 25) + '"></label>' +
      (t.name === '买菜'
        ? '<label class="hb-check-line"><input id="hb-set-grocery-persistent" type="checkbox" checked disabled> 持续采购清单（未买完、暂缓和已购条目不在结档时清空）</label>'
        : '<label class="hb-check-line"><input id="hb-set-daily" type="checkbox" ' + (p.daily ? 'checked' : '') + '> 每日型清单（结档时清空）</label>') + '</div>';
    else html = '<div class="hb-settings-grid"><label>重复周期（天）<input class="field" id="hb-set-interval" type="number" min="1" max="365" value="' + (p.intervalDays || p.interval || 7) + '"></label><label>提前提醒（天）<input class="field" id="hb-set-warning" type="number" min="0" max="30" value="' + (p.warningDays || 1) + '"></label></div>';
    return html + '<div class="hb-tool-baseline"><div class="hb-tool-baseline-head"><span>🎯</span><div><b>这个工具的判断基准</b><small>写给未来的自己和回顾，不参与医疗诊断。</small></div></div><label class="hb-field-label">基准说明（选填）</label><textarea class="field hb-tool-baseline-note" id="hb-set-baseline-note" maxlength="200" placeholder="例如：工作日 7:30 起床，睡眠低于 6.5 小时算偏少；喝水以 8 杯为基准。">' + U.esc(p.baselineNote || '') + '</textarea></div>';
  }

  function openSettings() {
    var t = toolOf(currentView);
    if (!t) return;
    var cls = clsOf(currentView);
    U.openModal('<div class="nx-settings"><header class="nx-settings-head"><span class="nx-eyebrow">' + U.esc(t.emoji + ' ' + t.name) + ' · TOOL SETTINGS</span><h2>把工具调成你的习惯</h2><p>先设参数，再写一句属于你的判断基准。设置会跟着工具和备份一起走。</p></header>' +
      '<section class="nx-settings-body">' + settingsHtml(t, cls) + '</section>' +
      '<div class="modal-actions nx-settings-actions"><button class="btn ghost" id="hb-settings-cancel">取消</button><button class="btn primary" id="hb-settings-save">保存设置</button></div></div>', function (root) {
      root.querySelector('#hb-settings-cancel').addEventListener('click', U.closeModal);
      root.querySelector('#hb-settings-save').addEventListener('click', function () {
        var p = Object.assign({}, t.params || {});
        if (cls === 'timer') { p.work = Number(root.querySelector('#hb-set-work').value) || 25; p.rest = Number(root.querySelector('#hb-set-rest').value) || 0; p.dailyGoal = Number(root.querySelector('#hb-set-goal').value) || 4; }
        if (cls === 'metric' && t.name === '体重') {
          var oldUnit = App.Weight.normalizeUnit(p.unit);
          var nextUnit = App.Weight.normalizeUnit(root.querySelector('#hb-set-unit').value);
          var targetRaw = root.querySelector('#hb-set-target').value;
          p.unit = nextUnit;
          p.step = 0.1;
          p.goalUnit = 'kg';
          p.personalTarget = targetRaw === '' ? null : Math.round(App.Weight.toKg(Number(targetRaw), nextUnit) * 10000) / 10000;
          p.maintainToleranceKg = Number(root.querySelector('#hb-set-weight-tolerance').value) || 1;
          p.useDefaultTarget = root.querySelector('#hb-set-weight-default-target').checked;
          if (oldUnit !== nextUnit) U.toast('单位已切换；历史体重按标准 kg 换算显示');
        } else if (cls === 'metric') { p.unit = root.querySelector('#hb-set-unit').value.trim(); var tv = root.querySelector('#hb-set-target').value; p.personalTarget = tv === '' ? null : Number(tv); p.step = Number(root.querySelector('#hb-set-step').value) || 1; var lo = root.querySelector('#hb-set-low').value; var hi = root.querySelector('#hb-set-high').value; p.judgeLow = lo === '' ? null : Number(lo); p.judgeHigh = hi === '' ? null : Number(hi); }
        if (cls === 'state') {
          p.defaultEstimate = Number(root.querySelector('#hb-set-estimate').value) || 0;
          if (t.name === '买菜') { p.daily = false; p.grocery = true; }
          else p.daily = root.querySelector('#hb-set-daily').checked;
        }
        if (cls === 'cycle') { p.intervalDays = Number(root.querySelector('#hb-set-interval').value) || 7; p.warningDays = Number(root.querySelector('#hb-set-warning').value) || 0; }
        p.baselineNote = root.querySelector('#hb-set-baseline-note').value.trim().slice(0, 200);
        try { App.Store.updateTool(t.id, { params: p }); U.closeModal(); U.toast('设置与判断基准已保存'); render(currentView); }
        catch (e) { U.toast(e.message); }
      });
    });
  }

  function bind() {
    if (bound) return;
    bound = true;
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-ws-back]')) { App.go('tools'); return; }
      if (e.target.closest('[data-ws-history]')) { openHistory(); return; }
      if (e.target.closest('[data-ws-settings]')) { openSettings(); }
      if (e.target.closest('[data-ws-guide]') && App.Guide) { App.Guide.openForTool(toolOf(currentView)); return; }
      if (e.target.closest('[data-ws-insight]')) { openInsight(); return; }
    });
    App.Store.on(function (type) {
      if (type !== 'events' && type !== 'entities' && type !== 'tools' && type !== 'codes') return;
      if (currentView) render(currentView);
    });
  }

  App.Workspace = { init: function () { U = App.UI; bind(); }, render: render, openHistory: openHistory, openSettings: openSettings, openInsight: openInsight, csvText: csvText };
})(window);
