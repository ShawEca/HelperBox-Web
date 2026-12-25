/**
 * hub.js —— 新版首页、工具目录、搜索与个人档案入口。
 *
 * 旧版把「生活板块」当导航，把工具散在四个渲染器里。
 * 新版先给用户一个总览：今天要做什么、常用工具在哪、最近发生了什么；
 * 再把所有工具收进一张像商城主页一样清楚的目录卡里。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var filter = { code: 'all', query: '', section: 'all' };
  var bound = false;

  var DESC = {
    '番茄': '25 分钟一段，结束自动落账',
    '深度': '50 分钟不被打断的整块时间',
    '喘息': '短休息也值得被认真记录',
    '正计时': '不预设结束，做多久记多久',
    '体温': '量一次，记录数值与身体感受',
    '体重': '看趋势，不被单日数字绑架',
    '心情': '给今天的心情留一个刻度',
    '睡眠': '记录入睡时长与睡眠质量',
    '喝水': '按杯记录，看到全天补水节奏',
    '咖啡': '咖啡因总量、体内残留估算与趋势',
    '饮料': '记录糖、钠、能量与咖啡因估算',
    '阅读页数': '把读过的页数变成可见进展',
    '卡路里': '食物库、餐次、营养与周月趋势',
    '步数': '手动记下今天走了多少',
    '里程': '跑步、骑行、通勤的累计距离',
    '待办': '清单、状态、预计时长与专注联动',
    '书单': '想读、在读、读完都在一条线上',
    '影单': '把想看的和看过的收在一起',
    '想买': '先放进愿望单，再决定要不要买',
    '买菜': '未买完会保留，买错可撤销本次',
    '买衣': '记录想添置的衣物与购买状态',
    '衣橱': '尺码、季节、穿着次数与洗护记录',
    '多肉': '浇水周期与养护记录',
    '鱼缸': '换水、喂食与设备维护',
    '猫砂': '猫砂更换节奏',
    '滤芯': '滤芯更换倒计时',
    '每日打卡': '每天一次，形成连续记录',
    '换洗': '床品、毛巾的换洗提醒'
  };

  function todayStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function weekStart() { var d = todayStart(); var w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d; }
  function pct(a, b) { return b > 0 ? Math.max(0, Math.min(100, Math.round(a / b * 100))) : 0; }
  function fmtS(sec) {
    sec = Number(sec) || 0;
    if (sec < 60) return '0 分钟';
    var m = Math.round(sec / 60);
    return m >= 60 ? (Math.floor(m / 60) + ' 小时 ' + (m % 60 ? (m % 60) + ' 分' : '')).trim() : m + ' 分钟';
  }
  function fmtNum(n, digits) {
    if (!isFinite(n)) return '—';
    return Number(n).toFixed(digits == null ? 0 : digits).replace(/\.0+$/, '');
  }
  function codeOf(t) { return t && t.code ? App.Store.getCode(t.code) : null; }
  function toolByName(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }
  function byGoal(id) {
    if (id === 'focus') return toolByName('番茄');
    if (id === 'todo') return toolByName('待办');
    if (id === 'water') return toolByName('喝水');
    if (id === 'sleep') return toolByName('睡眠');
    if (id === 'read') return toolByName('阅读页数');
    if (id === 'move') return toolByName('步数');
    return null;
  }
  function clsView(cls) {
    return cls === 'timer' ? 'pomodoro' : cls;
  }
  function codeColor(t) { var c = codeOf(t); return (c && c.color) || '#6A8DFF'; }
  function shadow(color) { return 'box-shadow:0 13px 0 color-mix(in srgb,' + color + ' 18%,transparent)'; }

  function profile() { return App.Auth ? App.Auth.getProfile() : { name: '小伙伴', avatar: '🦊', goals: ['focus', 'todo', 'water'], boardOrder: [] }; }
  function orderedCodes() {
    var p = profile();
    var map = {};
    App.Store.codes().forEach(function (c) { map[c.code] = c; });
    var out = [];
    (p.boardOrder || []).forEach(function (code) { if (map[code]) { out.push(map[code]); delete map[code]; } });
    App.Store.codes().forEach(function (c) { if (map[c.code]) out.push(c); });
    return out;
  }
  function greeting() {
    var h = new Date().getHours();
    if (h < 6) return '还在忙吗';
    if (h < 11) return '早上好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  function todayEvents() { return App.Store.queryLive({ from: todayStart() }); }
  function focusStats() {
    var evs = todayEvents().filter(function (e) { return e.kind === 'focus'; });
    var total = 0; evs.forEach(function (e) { total += Number(e.durationS) || 0; });
    return { count: evs.length, totalS: total };
  }
  function todoStats() {
    var t = toolByName('待办');
    if (!t) return { open: 0, done: 0, total: 0 };
    var list = App.Store.entitiesByTool(t.id);
    var open = 0, done = 0;
    list.forEach(function (it) { if (it.status === 'done') done++; else open++; });
    return { open: open, done: done, total: list.length, tool: t };
  }
  function metricToday(tool) {
    if (!tool) return { value: 0, count: 0, last: null };
    var s = App.Store.metricDaySum(tool.id);
    var series = App.Store.metricSeries(tool.id, 1);
    return { value: s.value, count: s.count, last: series.length ? series[series.length - 1].value : null };
  }
  function activity7() {
    var rows = App.Store.dailyActivity(null, 7);
    var labels = ['一', '二', '三', '四', '五', '六', '日'];
    return rows.map(function (r) {
      var d = new Date(r.day + 'T00:00:00');
      return '<div class="hb-day-dot ' + (r.level ? 'lv' + r.level : '') + (r.future ? ' future' : '') + '" title="' + r.day + ' · ' + r.count + ' 条">' +
        '<i></i><span>' + labels[(d.getDay() + 6) % 7] + '</span></div>';
    }).join('');
  }
  function streak() {
    var rows = App.Store.dailyActivity(null, 30);
    var n = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (!rows[i].count) {
        if (i === rows.length - 1 && !rows[i].future) continue;
        break;
      }
      n++;
    }
    return n;
  }

  function goalCards() {
    var p = profile();
    var ids = (p.goals || []).slice(0, 4);
    if (!ids.length) ids = ['focus', 'todo', 'water'];
    var focus = focusStats(), todo = todoStats();
    var water = metricToday(toolByName('喝水'));
    var cards = ids.map(function (id) {
      var tool = byGoal(id);
      if (id === 'focus') {
        var target = 120 * 60;
        return goalHTML(id, '🍅', '专注时间', fmtS(focus.totalS), pct(focus.totalS, target), '目标 2 小时 · 今天 ' + focus.count + ' 段', tool, 'pink');
      }
      if (id === 'todo') {
        return goalHTML(id, '✅', '待办进度', todo.done + ' / ' + todo.total, pct(todo.done, todo.total), todo.open ? '还有 ' + todo.open + ' 条没做' : '今天清单已清空', tool, 'blue');
      }
      if (id === 'water') {
        /* 与喝水工具页共用 App.Baseline 的同一份口径，不再用 targetOf 猜杯数。
           ml 用每笔记录自己的 unitMl 折算，改杯子不会改写历史。 */
        var wt = toolByName('喝水');
        var per = Number(wt && wt.params && wt.params.mlPerUnit) || 250;
        var goalMl = (App.Baseline && App.Baseline.waterTargetMl)
          ? App.Baseline.waterTargetMl(wt).value
          : (wt ? App.Store.targetOf(wt, 8) * per : 2000);
        var stats = (App.Nutrition && App.Nutrition.waterDayStats)
          ? App.Nutrition.waterDayStats(wt)
          : { cups: water.value || 0, ml: Math.round((water.value || 0) * per), count: water.count || 0 };
        var fluid = App.Intake ? App.Intake.fluidDay(wt) : { totalMl: stats.ml, ownMl: stats.ml, coffeeMl: 0, beverageMl: 0 };
        return goalHTML(id, '💧', '今日喝水', fmtNum(fluid.totalMl) + ' / ' + fmtNum(goalMl) + ' ml',
          pct(fluid.totalMl, goalMl),
          '白水 ' + fmtNum(fluid.ownMl) + 'ml · 咖啡 ' + fmtNum(fluid.coffeeMl) +
          'ml · 饮料 ' + fmtNum(fluid.beverageMl || fluid.otherMl || 0) + 'ml',
          tool, 'cyan');
      }
      if (id === 'sleep') {
        var st = App.Sleep.summarize(tool, { days: 14 });
        var expectedNight = App.Sleep.dateKey(new Date(Date.now() - 86400000));
        var lastNight = st.last && st.last.key === expectedNight ? st.last : null;
        var hv = lastNight ? lastNight.hours : null;
        var sleepSub = hv == null
          ? (st.last ? '昨晚未记 · 最近一晚是 ' + st.last.key.slice(5) : '昨晚还没记 · 点一下补记')
          : (lastNight.efficiency != null ? '效率 ' + lastNight.efficiency + '% · ' : '') +
            '目标 ' + fmtNum(st.target.value, 1) + 'h · 14 晚均值 ' + fmtNum(st.avgHours, 1) + 'h';
        return goalHTML(id, '🌙', '昨晚睡眠', hv == null ? '还没记' : fmtNum(hv, 1) + ' 小时', pct(hv || 0, st.target.value), sleepSub, tool, 'purple');
      }
      if (id === 'read') {
        var r = metricToday(toolByName('阅读页数'));
        return goalHTML(id, '📖', '阅读页数', fmtNum(r.value) + ' 页', pct(r.value, 30), r.count ? '今天读了 ' + r.count + ' 次' : '目标 30 页', tool, 'yellow');
      }
      var stepTool = toolByName('步数');
      var m = metricToday(stepTool);
      var stepGoal = (App.Activity && App.Activity.goalInfoFor)
        ? App.Activity.goalInfoFor(stepTool).value
        : (App.Baseline && App.Baseline.stepTarget ? App.Baseline.stepTarget(stepTool).value : 8000);
      var stepRemaining = stepGoal - m.value;
      var stepSub = stepGoal <= 0 ? '已关闭每日目标'
        : (stepRemaining > 0 ? '目标 ' + fmtNum(stepGoal) + ' 步 · 还差 ' + fmtNum(stepRemaining) + ' 步'
          : '已达到 ' + fmtNum(stepGoal) + ' 步目标');
      return goalHTML(id, '🏃', '今日步数', fmtNum(m.value) + ' 步', pct(m.value, stepGoal), stepSub, tool, 'green');
    });
    return cards.join('');
  }
  function goalHTML(id, emoji, label, value, progress, sub, tool, color) {
    return '<article class="hb-goal-card hb-' + color + '" data-goal-card="' + id + '"' + (tool ? ' data-open-tool="' + U.esc(tool.id) + '"' : '') + '>' +
      '<div class="hb-goal-top"><span class="hb-goal-icon">' + emoji + '</span><span class="hb-goal-arrow">↗</span></div>' +
      '<div class="hb-goal-label">' + label + '</div><div class="hb-goal-value">' + value + '</div>' +
      '<div class="hb-goal-track"><i style="width:' + progress + '%"></i></div><div class="hb-goal-sub">' + sub + '</div></article>';
  }

  function categoryCard(c) {
    var tools = App.Store.tools(null).filter(function (t) { return t.code === c.code; });
    var week = App.Store.queryEvents({ code: c.code, from: weekStart() });
    var total = 0, count = week.length;
    week.forEach(function (e) { if (App.Store.kindCounts(e.kind)) total += Number(e.durationS) || 0; });
    return '<button class="hb-cat-card" data-home-board="' + c.code + '" style="--cat:' + U.esc(c.color) + '">' +
      '<span class="hb-cat-blob">' + U.esc(c.emoji || '•') + '</span>' +
      '<span class="hb-cat-main"><b>' + U.esc(c.label) + '</b><small>' + tools.length + ' 个工具 · 本周 ' + count + ' 条</small></span>' +
      '<span class="hb-cat-time">' + (total ? fmtS(total) : '—') + '</span><span class="hb-cat-go">→</span></button>';
  }

  function toolBadge(t) {
    if (t.cls === 'timer') return '计时';
    if (t.cls === 'metric') return '读数';
    if (t.cls === 'state') return '清单';
    return '节奏';
  }
  function toolSummary(t) {
    if (t.cls === 'metric') {
      var p = t.params || {};
      if (t.name === '体重' && App.Weight) {
        var events = App.Store.toolEvents(t.id);
        var latest = null, latestAt = null;
        for (var wi = 0; wi < events.length; wi++) {
          latest = App.Weight.eventKg(events[wi], p.unit);
          if (latest != null) { latestAt = events[wi].startedAt; break; }
        }
        var wu = App.Weight.normalizeUnit(p.unit);
        var todayKey = App.Weight.dateKey(new Date());
        var measuredToday = latestAt && App.Weight.dateKey(latestAt) === todayKey;
        return {
          big: latest == null ? '还没记' : App.Weight.display(latest, wu) + wu,
          sub: latestAt ? (measuredToday ? '今天已记录' : '最近 ' + App.Weight.dateKey(latestAt).slice(5)) : '先记下第一个数'
        };
      }
      if (t.name === '睡眠' && App.Sleep) {
        var ss = App.Sleep.summarize(t, { days: 14 });
        var night = ss.last;
        var hours = night && night.hours != null ? night.hours : ss.avgHours;
        return {
          big: hours == null ? '还没记' : fmtNum(hours, 1) + 'h',
          sub: hours == null ? '先记下第一个数' : (night && night.key ? '最近一夜 · ' + night.key.slice(5) : '近 ' + ss.count + ' 晚平均')
        };
      }
      var m = metricToday(t);
      var v = m.last == null ? m.value : m.last;
      return { big: v == null || (v === 0 && !m.count) ? '还没记' : fmtNum(v, p.step && p.step < 1 ? 1 : 0) + (p.unit || ''), sub: m.count ? '今天 ' + m.count + ' 次' : '先记下第一个数' };
    }
    if (t.cls === 'state') {
      var list = App.Store.entitiesByTool(t.id);
      var open = list.filter(function (x) { return x.status !== 'done'; }).length;
      return { big: String(open), sub: open ? '条正在进行' : (list.length ? '全部完成' : '还没有条目') };
    }
    if (t.cls === 'timer') {
      var evs = App.Store.toolEvents(t.id, 50).filter(function (e) { return new Date(e.startedAt) >= todayStart(); });
      var total = 0; evs.forEach(function (e) { total += Number(e.durationS) || 0; });
      return { big: evs.length ? fmtS(total) : '准备开始', sub: evs.length ? '今天 ' + evs.length + ' 段' : (t.params && t.params.work ? t.params.work + ' 分钟模式' : '自由计时') };
    }
    var st = App.Store.habitStreak(t.id);
    return { big: st.current + ' 天', sub: '连续 · 最佳 ' + st.best + ' 天' };
  }
  function selectedTools() {
    var p = profile();
    var wanted = [];
    (p.goals || []).forEach(function (g) { var t = byGoal(g); if (t) wanted.push(t.id); });
    ['番茄', '待办', '喝水', '睡眠', '卡路里', '阅读页数', '多肉', '书单'].forEach(function (name) {
      var t = toolByName(name); if (t && wanted.indexOf(t.id) < 0) wanted.push(t.id);
    });
    var all = App.Store.tools(null);
    var list = [];
    wanted.forEach(function (id) { var t = App.Store.getTool(id); if (t && !t.archived) list.push(t); });
    all.forEach(function (t) { if (list.length < 8 && list.indexOf(t) < 0 && !t.archived) list.push(t); });
    return list.slice(0, 8);
  }

  function recentHTML() {
    var list = App.Store.queryEvents({}).slice(0, 5);
    if (!list.length) return '<div class="hb-empty-soft"><span>🌱</span><b>今天还没有动静</b><p>从一个番茄、一杯水或一条待办开始。</p></div>';
    return list.map(function (e) {
      var c = App.Store.getCode(e.code) || { emoji: '•', label: '记录', color: '#9AA1B5' };
      var when = new Date(e.startedAt);
      var val = e.extra && e.extra.value != null ? (' · ' + e.extra.value + (e.extra.unit || '')) : (e.durationS ? ' · ' + fmtS(e.durationS) : '');
      return '<div class="hb-recent-row"><span class="hb-recent-icon" style="--c:' + U.esc(c.color) + '">' + U.esc(c.emoji) + '</span><span class="hb-recent-main"><b>' + U.esc(e.title || c.label) + '</b><small>' + U.esc(c.label) + val + '</small></span><time>' + when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '</time></div>';
    }).join('');
  }

  function headerUser() {
    if (!U) U = App.UI;
    var p = profile();
    var av = document.getElementById('hb-user-avatar');
    var nm = document.getElementById('hb-user-name');
    var sub = document.getElementById('hb-user-sub');
    if (av) av.textContent = p.avatar || '🦊';
    if (nm) nm.textContent = p.name || '小伙伴';
    if (sub) sub.textContent = p.focusTitle || '本地档案';
    var ledger = document.getElementById('ledger-chip');
    if (ledger) ledger.classList.add('ledger-chip');
    var notify = document.getElementById('hb-notify');
    if (notify && App.Reminder && App.Reminder.count) {
      var n = App.Reminder.count();
      notify.innerHTML = '🔔' + (n ? '<span class="hb-notify-count">' + (n > 9 ? '9+' : n) + '</span>' : '');
      notify.title = n ? '今天有 ' + n + ' 件提醒' : '今天没有待处理提醒';
    }
  }

  function quickToolRow(t) {
    var c = codeOf(t) || { label: '未分组', color: '#9AA1B5' };
    var sm = toolSummary(t);
    return '<button class="hb-quick-tool" data-open-tool="' + U.esc(t.id) + '" style="--tool:' + U.esc(c.color) + '">' +
      '<span class="hb-quick-icon">' + U.esc(t.emoji || '•') + '</span>' +
      '<span class="hb-quick-main"><b>' + U.esc(t.name) + '</b><small>' + U.esc(DESC[t.name] || '') + '</small></span>' +
      '<span class="hb-quick-status"><b>' + U.esc(sm.big) + '</b><small>' + U.esc(sm.sub) + '</small></span><em>→</em></button>';
  }

  /* ---------------- 首页 V14 ---------------- */

  function nxHomeKpi(cls, ico, label, value, sub, progress, tool) {
    return '<article class="nx-kpi ' + cls + '"' + nxOpen(tool) + '>' +
      '<div class="nx-kpi-top"><span class="nx-kpi-ico">' + ico + '</span><span class="nx-kpi-arrow">↗</span></div>' +
      '<div class="nx-kpi-label">' + U.esc(label) + '</div>' +
      '<div class="nx-kpi-value">' + value + '</div>' +
      '<div class="nx-kpi-track"><i style="width:' + progress + '%"></i></div>' +
      '<div class="nx-kpi-sub">' + U.esc(sub) + '</div></article>';
  }

  function nxHomeQuickRow(t) {
    var c = codeOf(t) || { label: '未分组', color: '#9AA1B5' };
    var sm = toolSummary(t);
    return '<button class="nx-home-quick" type="button"' + nxOpen(t) + '>' +
      '<span class="nx-home-quick-ico">' + U.esc(t.emoji || '•') + '</span>' +
      '<span class="nx-home-quick-main"><b>' + U.esc(t.name) + '</b><small>' + U.esc(DESC[t.name] || '') + '</small></span>' +
      '<span class="nx-home-quick-val"><b>' + U.esc(sm.big) + '</b><small>' + U.esc(sm.sub) + '</small></span>' +
      '<span class="nx-home-quick-go">›</span></button>';
  }

  function nxWeekDots() {
    var rows = App.Store.dailyActivity(null, 7);
    var labels = ['一', '二', '三', '四', '五', '六', '日'];
    return rows.map(function (r) {
      var d = new Date(r.day + 'T00:00:00');
      return '<span class="nx-week-dot ' + (r.level ? 'lv' + r.level : '') + (r.future ? ' future' : '') + '" title="' + r.day + ' · ' + r.count + ' 条">' +
        '<i></i><small>' + labels[(d.getDay() + 6) % 7] + '</small></span>';
    }).join('');
  }

  function nxRecentRows() {
    var list = App.Store.queryEvents({}).slice(0, 5);
    if (!list.length) return '<div class="nx-empty">今天还没有动静。从一个番茄、一杯水或一条待办开始。</div>';
    return list.map(function (e) {
      var c = App.Store.getCode(e.code) || { emoji: '•', label: '记录', color: '#9AA1B5' };
      var when = new Date(e.startedAt);
      var val = e.extra && e.extra.value != null ? (' · ' + e.extra.value + (e.extra.unit || '')) : (e.durationS ? ' · ' + U.fmtDur(e.durationS) : '');
      return '<div class="nx-recent-row"><span class="nx-recent-ico">' + U.esc(c.emoji) + '</span>' +
        '<span class="nx-recent-main"><b>' + U.esc(e.title || c.label) + '</b><small>' + U.esc(c.label) + U.esc(val) + '</small></span>' +
        '<time>' + when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '</time></div>';
    }).join('');
  }

  function renderHome() {
    if (!U) U = App.UI;
    var box = document.getElementById('hb-home');
    if (!box) return;
    var p = profile();
    var focus = focusStats();
    var todo = todoStats();
    var waterTool = toolByName('喝水');
    var water = nxWater(waterTool);
    var week = App.Store.rangeStats(weekStart(), new Date());
    var currentStreak = streak();
    var doneSignals = (focus.count ? 1 : 0) + (todo.done ? 1 : 0) + (water.fluid.totalMl ? 1 : 0);
    var signalDenom = Math.max(1, Math.min(3, (p.goals || []).length));
    var progress = pct(doneSignals, signalDenom);
    var now = new Date();
    var weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    var dateText = (now.getMonth() + 1) + '月' + now.getDate() + '日 · ' + weekdays[now.getDay()];
    var tools = selectedTools().slice(0, 5);
    var todoSub = todo.open ? '还有 ' + todo.open + ' 条没做' : (todo.total ? '今天清单已清空' : '今天的清单还是空的');
    var mascot = App.Auth && App.Auth.mascot ? App.Auth.mascot('big') : '';
    box.innerHTML =
      '<div class="nx-home">' +
        '<article class="nx-home-hero">' +
          '<div class="nx-home-copy"><span class="nx-eyebrow">' + U.esc(dateText) + '</span>' +
            '<h1>' + greeting() + '，' + U.esc(p.name) + '</h1>' +
            '<p>今天先推进最重要的一件事，剩下的交给账本慢慢整理。</p>' +
            '<div class="nx-hero-actions"><button class="nx-btn primary" type="button" data-home-action="flow">专注工作流</button>' +
              '<button class="nx-btn ghost" type="button" data-home-action="add">随手记一笔</button>' +
              '<button class="nx-btn ghost" type="button" data-home-action="guide">怎么用</button></div></div>' +
          '<div class="nx-home-stats">' +
            '<div class="nx-home-stat"><b>' + currentStreak + '</b><span>连续记录天数</span></div>' +
            '<div class="nx-home-stat"><b>' + U.fmtDur(week.totalS) + '</b><span>本周投入</span></div>' +
            '<div class="nx-home-progress" style="--p:' + progress + '"><span><b>' + doneSignals + '/' + signalDenom + '</b><small>今天有记录</small></span></div>' +
          '</div>' +
          '<div class="nx-home-mascot">' + mascot + '</div>' +
        '</article>' +
        '<div class="nx-kpi-grid">' +
          nxHomeKpi('k-focus', '🍅', '专注时间', U.fmtDur(focus.totalS), '目标 2 小时 · 今天 ' + focus.count + ' 段', pct(focus.totalS, 7200), toolByName('番茄')) +
          nxHomeKpi('k-todo', '✅', '待办进度', todo.done + ' / ' + todo.total, todoSub, pct(todo.done, todo.total), todo.tool) +
          nxHomeKpi('k-water', '💧', '今日喝水', fmtNum(water.fluid.totalMl) + ' / ' + fmtNum(water.goal) + ' ml', '白水 ' + fmtNum(water.fluid.ownMl) + 'ml · 咖啡 ' + fmtNum(water.fluid.coffeeMl) + 'ml · 饮料 ' + fmtNum(water.fluid.beverageMl || 0) + 'ml', pct(water.fluid.totalMl, water.goal), waterTool) +
        '</div>' +
        '<div class="nx-home-grid">' +
          '<div class="nx-home-main"><section class="nx-panel"><div class="nx-panel-head"><div><span class="nx-eyebrow">继续使用</span><h2>常用工具</h2><p>从最近使用和今天最常用的工具开始</p></div><button class="nx-panel-link" type="button" data-go-tools="1">全部工具 →</button></div>' +
            '<div class="nx-home-quick-list">' + tools.map(nxHomeQuickRow).join('') + '</div>' +
            '<div class="nx-home-panel-foot"><button class="nx-panel-link" type="button" data-go-tools="1">查看全部 ' + App.Store.tools(null).filter(function (t) { return !t.archived; }).length + ' 个工具 →</button></div></section></div>' +
          '<aside class="nx-home-side">' +
            '<section class="nx-panel nx-week-panel"><div class="nx-panel-head"><div><span class="nx-eyebrow">本周节奏</span><h2>活跃情况</h2></div><button class="nx-panel-link" type="button" data-go-review="1">回顾 →</button></div>' +
              '<div class="nx-week-dots">' + nxWeekDots() + '</div>' +
              '<div class="nx-week-stats"><div><b>' + U.fmtDur(week.totalS) + '</b><span>累计投入</span></div><div><b>' + week.count + '</b><span>条记录</span></div><div><b>' + todayEvents().length + '</b><span>今日动态</span></div></div></section>' +
            '<section class="nx-panel"><div class="nx-panel-head"><div><span class="nx-eyebrow">最近发生</span><h2>动态</h2></div><button class="nx-panel-link" type="button" data-go-timeline="1">时间线 →</button></div>' +
              '<div class="nx-recent-list">' + nxRecentRows() + '</div></section>' +
          '</aside>' +
        '</div>' +
      '</div>';
  }

  function filteredTools() {
    var q = filter.query.trim().toLowerCase();
    return App.Store.tools(null).filter(function (t) {
      if (t.archived) return false;
      if (filter.code !== 'all' && t.code !== filter.code) return false;
      if (!q) return true;
      var c = codeOf(t) || {};
      return (t.name + ' ' + (DESC[t.name] || '') + ' ' + (c.label || '')).toLowerCase().indexOf(q) >= 0;
    });
  }

  /* ---------------- 工具箱 V14：组合式大卡 ---------------- */

  var NX_SECTIONS = [
    { id: 'action', ico: '➜', title: '执行', sub: '专注、待办和今天要完成的动作', names: ['番茄', '深度', '喘息', '正计时', '待办', '每日打卡'] },
    { id: 'body', ico: '♡', title: '身体', sub: '看趋势，不把数字变成评分', names: ['体温', '体重', '心情', '睡眠', '卡路里', '喝水', '咖啡', '饮料', '步数', '里程'] },
    { id: 'life', ico: '⌂', title: '生活与关系', sub: '购物、衣橱、照料和日常维护', names: ['想买', '买菜', '买衣', '衣橱', '多肉', '鱼缸', '猫砂', '滤芯', '换洗'] },
    { id: 'growth', ico: '✦', title: '成长与玩乐', sub: '阅读、书单、影单和真正喜欢的作品', names: ['阅读页数', '书单', '影单'] },
    /* 只在熬夜模式出现。结论条 + 五张工具卡，所以不按工具名查，
     * names 留空、件数用 fixedCount 固定；普通模式整块不渲染。 */
    { id: 'night', ico: '☾', title: '过夜', sub: '这一夜怎么过', names: [], fixedCount: 6, nightOnly: true }
  ];

  function nxByName(name) { return toolByName(name); }

  /** 当前该显示哪几个板块。普通模式永远只有前四个，熬夜模式末尾多一块。 */
  function nxNightMode() {
    return !!(App.Modes && App.Modes.isNight && App.Modes.isNight());
  }
  function nxVisibleSections() {
    var night = nxNightMode();
    return NX_SECTIONS.filter(function (s) { return !s.nightOnly || night; });
  }
  function nxSectionCount(def) {
    if (def.fixedCount != null) return def.fixedCount;
    return def.names.map(nxByName).filter(Boolean).length;
  }
  function nxCodeByLabel(label) {
    var list = App.Store.codes();
    for (var i = 0; i < list.length; i++) if (list[i].label === label) return list[i];
    return null;
  }
  function nxDay(tool) { return tool ? App.Store.metricDaySum(tool.id) : { value: 0, count: 0 }; }
  function nxOpen(tool) { return tool ? ' data-open-tool="' + U.esc(tool.id) + '"' : ''; }
  function nxWater(tool) {
    var p = (tool && tool.params) || {};
    var per = Number(p.mlPerUnit) || 250;
    var goal = (App.Baseline && App.Baseline.waterTargetMl)
      ? App.Baseline.waterTargetMl(tool).value
      : (tool ? App.Store.targetOf(tool, 8) * per : 2000);
    var stats = (App.Nutrition && App.Nutrition.waterDayStats) ? App.Nutrition.waterDayStats(tool) : { cups: 0, ml: 0, count: 0 };
    var fluid = (App.Intake && App.Intake.fluidDay) ? App.Intake.fluidDay(tool) : { totalMl: stats.ml, ownMl: stats.ml, coffeeMl: 0, beverageMl: 0 };
    return { goal: goal, stats: stats, fluid: fluid };
  }
  function nxBars(values, cls) {
    var max = 0;
    values.forEach(function (v) { if (isFinite(v) && v > max) max = v; });
    return '<div class="' + (cls || 'nx-body-chart') + '">' + values.map(function (v) {
      var h = max > 0 && isFinite(v) ? Math.max(6, Math.round(v / max * 100)) : 6;
      return '<i style="height:' + h + '%"></i>';
    }).join('') + '</div>';
  }
  function nxQuick(cls, ico, tag, big, sub, tool) {
    return '<button class="nx-quick t-' + cls + '"' + nxOpen(tool) + '>' +
      '<span class="nx-quick-top"><span class="nx-quick-ico">' + ico + '</span><span class="nx-quick-tag">' + U.esc(tag) + '</span></span>' +
      '<span class="nx-quick-main"><b>' + big + '</b><small>' + U.esc(sub) + '</small></span></button>';
  }
  function nxQuickCards() {
    var tomato = nxByName('番茄'), waterTool = nxByName('喝水'), readTool = nxByName('阅读页数'), habitTool = nxByName('每日打卡');
    var p = (tomato && tomato.params) || {};
    var focus = focusStats();
    var w = nxWater(waterTool);
    var read = nxDay(readTool);
    var habit = habitTool ? App.Store.habitStreak(habitTool.id) : { current: 0, best: 0 };
    return '<div class="nx-quick-grid">' +
      nxQuick('peach', '🍅', '计时 · 今日', (Number(p.work) || 25) + ' : ' + (Number(p.rest) || 5), '今天 ' + focus.count + ' 段 · ' + U.fmtDur(focus.totalS), tomato) +
      nxQuick('sky', '💧', '读数 · 今日', fmtNum(w.fluid.totalMl) + ' / ' + fmtNum(w.goal) + 'ml', '白水 ' + fmtNum(w.fluid.ownMl) + ' · 咖啡 ' + fmtNum(w.fluid.coffeeMl) + ' · 饮料 ' + fmtNum(w.fluid.beverageMl || 0), waterTool) +
      nxQuick('sand', '📖', '成长 · 今日', fmtNum(read.value) + ' 页', read.count ? '今天记了 ' + read.count + ' 次' : '先记下今天读的页数', readTool) +
      nxQuick('rose', '🔥', '周期 · 连续', habit.current + ' 天', '最佳 ' + habit.best + ' 天', habitTool) +
      '</div>';
  }

  function nxFocusBanner() {
    var timers = App.Store.tools('timer').filter(function (t) { return !t.archived; });
    var active = App.Store.activeTool('timer') || timers[0];
    var p = (active && active.params) || {};
    var work = Number(p.work) || 25;
    var todo = todoStats();
    var tasks = todo.tool ? App.Store.entitiesByTool(todo.tool.id) : [];
    var current = null, fallback = null;
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].status === 'done') continue;
      if (tasks[i].status === 'doing') { current = tasks[i]; break; }
      if (!fallback) fallback = tasks[i];
    }
    if (!current) current = fallback;
    var title = current ? current.title : '开始这一段';
    var todayFocus = focusStats();
    var pet = App.Auth && App.Auth.mascot ? App.Auth.mascot('tiny') : '🐻';
    return '<section class="nx-action-grid">' +
      '<article class="nx-focus-banner">' +
        '<div class="nx-focus-copy"><span class="nx-focus-tag">专注 · ' + (current ? '接着待办' : '番茄节奏') + '</span>' +
          '<h3 class="nx-focus-title">' + U.esc(title) + '</h3>' +
          '<p class="nx-focus-sub">今天已完成 ' + todayFocus.count + ' 段 · 结束后自动写入时间线。</p>' +
          '<div class="nx-focus-time"><b>' + work + ':00</b><small>/ ' + work + ' 分钟</small></div>' +
          /* 四种计时各给一个直达口：以前只有「选时长」指向当前那一个，
             深度 / 喘息 / 正计时在工具箱里翻不到。 */
          '<div class="nx-timer-strip">' + timers.map(function (t) {
            var on = !!(active && t.id === active.id);
            return '<button class="nx-timer-chip" type="button"' + nxOpen(t) +
              ' style="margin:10px 6px 0 0;padding:5px 12px;border-radius:999px;font-size:11px;font-weight:500;cursor:pointer;' +
              'border:1px solid rgba(255,255,255,.34);' +
              (on ? 'background:#fff;color:#b8462f;' : 'background:rgba(255,255,255,.14);color:#fff;') + '">' +
              U.esc(t.name || t.label) + '</button>';
          }).join('') + '</div></div>' +
        '<div class="nx-focus-actions"><button class="nx-btn solid" type="button" data-home-action="focus">开始专注</button>' +
          (todo.tool ? '<button class="nx-btn" type="button"' + nxOpen(todo.tool) + '>看待办</button>' : '') + '</div>' +
        '<div class="nx-focus-pet">' + pet + '</div>' +
      '</article>' +
      '<div class="nx-focus-list">' + nxFocusRows() + '</div></section>';
  }
  function nxFocusRows() {
    var todo = todoStats();
    var habitTool = nxByName('每日打卡');
    var habit = habitTool ? App.Store.habitStreak(habitTool.id) : { current: 0 };
    var water = nxWater(nxByName('喝水'));
    var steps = nxDay(nxByName('步数'));
    function row(tool, ico, name, value, sub) {
      return '<button class="nx-focus-row" type="button"' + nxOpen(tool) + '>' +
        '<span class="nx-focus-ico">' + ico + '</span>' +
        '<span class="nx-focus-main"><b>' + U.esc(name) + '</b><small>' + U.esc(sub) + '</small></span>' +
        '<span class="nx-focus-val">' + U.esc(value) + '</span><span class="nx-focus-go">›</span></button>';
    }
    return row(todo.tool, '✅', '待办', todo.open + ' 条', todo.open ? '今天还有没完成的' : '今天清单已清空') +
      row(habitTool, '🔥', '每日打卡', habit.current + ' 天', '连续记录') +
      row(nxByName('喝水'), '💧', '喝水', fmtNum(water.fluid.totalMl) + 'ml', '目标 ' + fmtNum(water.goal) + 'ml') +
      row(nxByName('步数'), '👟', '活动', fmtNum(steps.value) + ' 步', '今日步数');
  }

  function nxSleepCard() {
    var t = nxByName('睡眠');
    if (!t) return '';
    var sum = App.Sleep ? App.Sleep.summarize(t, { days: 14 }) : null;
    var nights = App.Sleep ? App.Sleep.nights(t, App.Store.toolEvents(t.id)).slice(0, 7).reverse() : [];
    var values = nights.map(function (n) { return n.hours; });
    var last = sum && sum.last ? sum.last : null;
    return '<article class="nx-body-card c-sleep"' + nxOpen(t) + '>' +
      '<div class="nx-body-top"><span class="nx-body-name">🌙 睡眠</span><span class="nx-body-tag">读数 ›</span></div>' +
      '<div class="nx-body-mid"><span class="nx-body-big">' + (last ? fmtNum(last.hours, 1) + 'h' : '—') + '</span>' +
        '<span class="nx-body-sub">' + (sum && sum.avgHours != null ? '近 14 晚平均 ' + fmtNum(sum.avgHours, 1) + 'h · 目标 ' + fmtNum(sum.target.value, 1) + 'h' : '先记下昨晚的时长') + '</span></div>' +
      nxBars(values) +
      '<div class="nx-body-foot"><span>近 7 晚</span><span>打开睡眠 ›</span></div></article>';
  }
  function nxWeightCard() {
    var t = nxByName('体重');
    if (!t || !App.Weight) return '';
    var unit = App.Weight.normalizeUnit((t.params || {}).unit);
    var rows = App.Weight.daily(App.Store.toolEvents(t.id), { unit: unit }).slice(-7);
    var last = rows.length ? rows[rows.length - 1] : null;
    var prev = rows.length > 1 ? rows[rows.length - 2] : null;
    var delta = last && prev && last.kg != null && prev.kg != null ? last.kg - prev.kg : null;
    return '<article class="nx-body-card c-weight"' + nxOpen(t) + '>' +
      '<div class="nx-body-top"><span class="nx-body-name">⚖️ 体重</span><span class="nx-body-tag">读数 ›</span></div>' +
      '<div class="nx-body-mid"><span class="nx-body-big">' + (last && last.kg != null ? App.Weight.display(last.kg, unit) + unit : '—') + '</span>' +
        '<span class="nx-body-sub">' + (delta == null ? '只记录趋势，不做评分' : '较上次 ' + (delta > 0 ? '+' : '') + fmtNum(delta, 1) + unit) + '</span></div>' +
      nxBars(rows.map(function (r) { return r.kg; })) +
      '<div class="nx-body-foot"><span>近 7 个称重日</span><span>打开体重 ›</span></div></article>';
  }
  function nxCalorieCard() {
    var t = nxByName('卡路里');
    if (!t) return '';
    var sum = nxDay(t);
    var target = (App.Nutrition && App.Nutrition.calorieTarget) ? App.Nutrition.calorieTarget(t).value : 1800;
    var p = pct(sum.value, target);
    return '<article class="nx-body-card c-cal"' + nxOpen(t) + '>' +
      '<div class="nx-body-top"><span class="nx-body-name">🍎 卡路里</span><span class="nx-body-tag">读数 ›</span></div>' +
      '<div class="nx-body-mid"><span class="nx-body-big">' + fmtNum(sum.value) + ' <small>/ ' + fmtNum(target) + ' kcal</small></span>' +
        '<span class="nx-body-sub">今日摄入 · ' + sum.count + ' 笔记录</span></div>' +
      '<div class="nx-body-progress"><i style="width:' + p + '%"></i></div>' +
      '<div class="nx-body-foot"><span>目标 ' + fmtNum(target) + ' kcal</span><span>打开卡路里 ›</span></div></article>';
  }
  function nxMoodCard() {
    var t = nxByName('心情');
    if (!t || !App.Mood) return '';
    var list = App.Mood.entries(App.Store.toolEvents(t.id));
    var latest = list.length ? list[0] : null;
    var faces = App.Mood.LEVELS.map(function (l) {
      return '<span class="nx-mood-face' + (latest && latest.value === l.value ? ' on' : '') + '">' + l.emoji + '</span>';
    }).join('');
    return '<article class="nx-body-card c-mood"' + nxOpen(t) + '>' +
      '<div class="nx-body-top"><span class="nx-body-name">🌤 心情</span><span class="nx-body-tag">读数 ›</span></div>' +
      '<div class="nx-body-mid"><span class="nx-body-big">' + (latest ? latest.value + ' 分' : '还没记') + '</span>' +
        '<span class="nx-body-sub">' + (latest ? App.Mood.levelLabel(latest.value) + ' · ' + new Date(latest.at).toLocaleDateString('zh-CN') : '今天想给几颗星？') + '</span></div>' +
      '<div class="nx-mood-faces">' + faces + '</div>' +
      '<div class="nx-body-foot"><span>选一个表情即可记下</span><span>打开心情 ›</span></div></article>';
  }

  function nxExtras() {
    var temp = nxDay(nxByName('体温'));
    var waterTool = nxByName('喝水');
    var water = nxWater(waterTool);
    var coffeeTool = nxByName('咖啡');
    var coffee = (App.Nutrition && App.Nutrition.coffeeDay) ? App.Nutrition.coffeeDay(coffeeTool) : { caffeineMg: 0 };
    var drinkTool = nxByName('饮料');
    var drink = (App.Nutrition && App.Nutrition.beverageDay) ? App.Nutrition.beverageDay(drinkTool) : { sugarG: 0 };
    var steps = nxDay(nxByName('步数'));
    var miles = nxDay(nxByName('里程'));
    var bodyCode = nxCodeByLabel('身体');
    function item(tool, ico, label, value) {
      return '<button class="nx-extra" type="button"' + nxOpen(tool) + '><span>' + ico + '</span><b>' + U.esc(label) + '</b><em>' + U.esc(value) + '</em></button>';
    }
    return '<div class="nx-extras"><span class="nx-extras-label">另外 6 项身体读数</span>' +
      item(nxByName('体温'), '🌡', '体温', fmtNum(temp.value, 1) + '°C') +
      item(waterTool, '💧', '喝水', fmtNum(water.fluid.totalMl) + 'ml') +
      item(coffeeTool, '☕', '咖啡', fmtNum(coffee.caffeineMg) + 'mg') +
      item(drinkTool, '🥤', '饮料', fmtNum(drink.sugarG) + 'g 糖') +
      item(nxByName('步数'), '👟', '步数', fmtNum(steps.value)) +
      item(nxByName('里程'), '🏃', '里程', fmtNum(miles.value, 1) + 'km') +
      (bodyCode ? '<button class="nx-extras-go" type="button" data-home-board="' + U.esc(bodyCode.code) + '">打开身体板块 →</button>' : '') +
      '</div>';
  }

  function nxLifeShopping() {
    var names = ['想买', '买菜', '买衣'];
    var rows = [];
    names.forEach(function (name) {
      var t = nxByName(name);
      if (!t) return;
      App.Store.entitiesByTool(t.id).forEach(function (it) {
        if (it.status === 'done' || rows.length >= 4) return;
        rows.push({ tool: t, item: it });
      });
    });
    var first = nxByName('想买') || nxByName('买菜') || nxByName('买衣');
    /* 三个清单各自留一个直达口：以前只有一个「打开清单」，永远只开想买，
       买菜和买衣翻不到。 */
    var nameChips = names.map(function (name) {
      var t = nxByName(name);
      return t ? '<button class="nx-life-link" type="button"' + nxOpen(t) + '>' + U.esc(name) + ' ›</button>' : '';
    }).join('');
    return '<article class="nx-life-card c-shopping is-click"' +
      (first ? nxOpen(first) + ' role="button" tabindex="0"' : '') + '>' +
      '<div class="nx-life-head"><span class="nx-life-title"><span>🛒</span>购物与添置</span>' +
        '<span class="nx-life-links">' + nameChips + '</span></div>' +
      '<div class="nx-life-list">' + (rows.length ? rows.map(function (r) {
        var meta = r.item.meta || {};
        var tail = meta.price != null ? '¥' + meta.price : (meta.priority || '');
        return '<button class="nx-life-item" type="button"' + nxOpen(r.tool) + '><span class="nx-life-dot"></span>' +
          '<span><b>' + U.esc(r.item.title) + '</b><small>' + U.esc(r.tool.name) + '</small></span><em>' + U.esc(tail) + '</em></button>';
      }).join('') : '<div class="nx-life-foot">还没有待处理条目。</div>') + '</div>' +
      '<div class="nx-life-foot">想买、买菜、买衣共用同一套购买与撤销记录。</div></article>';
  }
  function nxLifeWardrobe() {
    var t = nxByName('衣橱');
    if (!t) return '';
    var list = App.Store.entitiesByTool(t.id);
    var doing = list.filter(function (it) { return it.status === 'doing'; }).length;
    var wearWeek = App.Store.toolEvents(t.id).filter(function (e) { return e.kind === 'wear' && new Date(e.startedAt) >= weekStart(); }).length;
    return '<article class="nx-life-card c-wardrobe is-click"' + nxOpen(t) + ' role="button" tabindex="0">' +
      '<div class="nx-life-head"><span class="nx-life-title"><span>👕</span>衣橱与换洗</span><button class="nx-life-link" type="button"' + nxOpen(t) + '>打开 ›</button></div>' +
      '<div class="nx-clothes"><span>🧥</span><span>👚</span><span>👖</span></div>' +
      '<div class="nx-clothes-stats"><div><b>' + list.length + '</b><span>衣物</span></div><div><b>' + doing + '</b><span>待洗</span></div><div><b>' + wearWeek + '</b><span>本周穿着</span></div></div>' +
      '<div class="nx-life-foot">穿着与洗护分别记账，换洗周期到期会进入提醒。</div></article>';
  }
  function nxLifeCare() {
    var names = ['多肉', '鱼缸', '猫砂', '滤芯', '换洗'];
    var rows = names.map(function (name) {
      var t = nxByName(name);
      if (!t) return '';
      var evs = App.Store.toolEvents(t.id);
      var last = evs.length ? evs[0] : null;
      var cycle = Number((t.params || {}).intervalDays || (t.params || {}).interval || 7);
      var left = null;
      if (last) left = cycle - Math.floor((Date.now() - new Date(last.startedAt).getTime()) / 86400000);
      var label = left == null ? '还没记录' : (left <= 0 ? '今天' : (left === 1 ? '明天' : '还差 ' + left + ' 天'));
      return '<button class="nx-care-row" type="button"' + nxOpen(t) + '><span class="nx-care-ico">' + U.esc(t.emoji || '•') + '</span>' +
        '<b>' + U.esc(name) + '</b><em>' + U.esc(label) + '</em></button>';
    }).join('');
    var first = nxByName('多肉');
    return '<article class="nx-life-card c-care">' +
      '<div class="nx-life-head"><span class="nx-life-title"><span>🌿</span>照料与家务</span>' + (first ? '<button class="nx-life-link" type="button"' + nxOpen(first) + '>打开 ›</button>' : '') + '</div>' +
      '<div class="nx-care-list">' + rows + '</div>' +
      '<div class="nx-life-foot">5 项维护按各自周期记录；到期只提醒，不评价。</div></article>';
  }

  function nxReadingCard() {
    var t = nxByName('阅读页数');
    if (!t) return '';
    var sum = nxDay(t);
    var series = App.Store.metricSeries(t.id, 7).map(function (r) { return r.value; });
    if (!series.length) series = [0, 0, 0, 0, 0, 0, 0];
    var bookTool = nxByName('书单');
    var books = bookTool ? App.Store.entitiesByTool(bookTool.id) : [];
    var pages = 0, total = 0;
    books.forEach(function (b) { pages += Number((b.meta || {}).pagesRead) || 0; total += Number((b.meta || {}).pagesTotal) || 0; });
    var p = pct(pages, total);
    return '<article class="nx-reading-card"' + nxOpen(t) + '>' +
      '<div class="nx-reading-head"><span class="nx-reading-title">📚 阅读页数</span><button class="nx-life-link" type="button"' + nxOpen(t) + '>打开 ›</button></div>' +
      '<div class="nx-shelf">' + series.map(function (v) {
        var max = Math.max.apply(null, series.concat([1]));
        return '<i style="height:' + Math.max(12, Math.round((v || 0) / max * 100)) + '%"></i>';
      }).join('') + '</div>' +
      '<div class="nx-reading-bar"><i style="width:' + p + '%"></i></div>' +
      '<div class="nx-reading-foot"><span>今天 ' + fmtNum(sum.value) + ' 页 · 近 7 天 ' + fmtNum(series.reduce(function (a, b) { return a + (Number(b) || 0); }, 0)) + ' 页</span><b>' + p + '%</b></div></article>';
  }
  function nxLibraryCard() {
    var bookTool = nxByName('书单'), mediaTool = nxByName('影单');
    var books = bookTool ? App.Store.entitiesByTool(bookTool.id) : [];
    var movies = mediaTool ? App.Store.entitiesByTool(mediaTool.id) : [];
    var done = books.filter(function (b) { return b.status === 'done'; }).length;
    var p = pct(done, books.length);
    return '<article class="nx-library-card is-click"' +
      (bookTool ? nxOpen(bookTool) + ' role="button" tabindex="0"' : '') + '>' +
      '<div class="nx-reading-head"><span class="nx-reading-title">🎬 书单与影单</span>' +
        '<span class="nx-life-links">' +
          (bookTool ? '<button class="nx-life-link" type="button"' + nxOpen(bookTool) + '>书单 ›</button>' : '') +
          (mediaTool ? '<button class="nx-life-link" type="button"' + nxOpen(mediaTool) + '>影单 ›</button>' : '') +
        '</span></div>' +
      '<div class="nx-library-body"><div class="nx-ring" style="--p:' + p + '"><b>' + p + '%</b></div>' +
        '<div class="nx-lib-list">' +
          '<div class="nx-lib-row"><b>书单</b><em>' + books.length + ' 本 · 读完 ' + done + '</em></div>' +
          '<div class="nx-lib-row"><b>影单</b><em>' + movies.length + ' 部 · 看过 ' + movies.filter(function (m) { return m.status === 'done'; }).length + '</em></div>' +
          '<div class="nx-lib-row"><b>本周新增</b><em>照实记录</em></div>' +
        '</div></div></article>';
  }

  /* 熬夜模式折起的板块。折的是入口，不是版面：
   * 内容原封不动留在下面，点标题展开，执行横幅与身体大彩卡永不进这个分支。 */
  function nxFolded(id) {
    var p = (App.Modes && App.Modes.profile) ? App.Modes.profile() : null;
    var byMode = !!(p && p.sectionFold && p.sectionFold.indexOf(id) >= 0);
    var m = foldMemory();
    return Object.prototype.hasOwnProperty.call(m, id) ? !!m[id] : byMode;
  }

  /* 这块能不能折。模式默认折过的、或用户手动折过的一律可折，
   * 这样展开之后还留着一个能折回去的标题行，不会一旦摊开就再也收不起来。 */
  function nxCollapsible(id) {
    var p = (App.Modes && App.Modes.profile) ? App.Modes.profile() : null;
    if (p && p.sectionFold && p.sectionFold.indexOf(id) >= 0) return true;
    return Object.prototype.hasOwnProperty.call(foldMemory(), id);
  }

  /* 折叠记忆：默认折哪块由模式配置决定，用户手动点过之后以用户为准。
   * 只存显示偏好，按档案分开，不进账本也不进备份——它不是记的事。 */
  function foldKey() {
    var aid = (App.Accounts && App.Accounts.activeId) ? App.Accounts.activeId() : '';
    return 'helperbox.ui.fold.v1' + (aid ? ':' + aid : '');
  }
  function foldMemory() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(foldKey());
      var o = raw ? JSON.parse(raw) : null;
      return (o && typeof o === 'object') ? o : {};
    } catch (e) { return {}; }
  }
  function rememberFold(id, folded) {
    try {
      if (!global.localStorage) return;
      var m = foldMemory();
      m[id] = !!folded;
      global.localStorage.setItem(foldKey(), JSON.stringify(m));
    } catch (e) { /* 存储不可用时退回模式默认，渲染照旧 */ }
  }

  /* ─────────────── 过夜板块（只在熬夜模式渲染） ───────────────
     结论只读统一模型；这里不写第二套阈值。 */
  function nxNightPanel() {
    var d = App.Night && App.Night.data;
    var inNight = !!(App.Modes && App.Modes.daypart && App.Modes.daypart() === 'night');
    var input = d && d.judgeInput ? d.judgeInput() : null;
    var result = input && App.Models.forecast ? App.Models.forecast.judge(input) : { level: 'unknown', label: '还判断不了', reason: '记录还不够。' };
    var debt = input && input.debt ? input.debt : { hours: 0, nights: [], goal: 0 };
    var level = input ? input.alertnessSelf : null;
    var nap = (d && d.pendingNap) ? d.pendingNap() : null;
    var debtH = Math.round((debt.hours || 0) * 10) / 10;
    var v = { key: result.level === 'steady' ? 'go' : result.level, text: result.label, note: result.reason };
    var streak = (debt.nights || []).length;
    var lastSleep = input && input.nights && input.nights.length ? input.nights[0] : null;
    var sleepHours = lastSleep && lastSleep.hours != null ? lastSleep.hours + ' h' : '—';
    var doseCount = input && input.caffeineDoses ? input.caffeineDoses.length : 0;

    function card(kind, ico, title, big, sub) {
      return '<article class="nx-tool-card nx-night-card" data-open-night="' + kind + '">' +
        '<div class="nx-tool-card-top"><span class="nx-tool-ico">' + ico + '</span>' +
        '<span class="nx-tool-badge">' + (inNight ? '可记' : '回看') + '</span></div>' +
        '<h3>' + U.esc(title) + '</h3>' +
        '<div class="nx-tool-status"><b>' + U.esc(big) + '</b><span>' + U.esc(sub) + '</span></div></article>';
    }

    return '<div class="nx-night">' +
      '<button class="nx-night-verdict is-' + v.key + '" type="button" data-open-night="verdict">' +
        '<span class="nx-night-verdict-k">今晚</span>' +
        '<b>' + U.esc(v.text) + '</b>' +
        '<span class="nx-night-verdict-n">' + U.esc(v.note) + '</span>' +
        '<em>看依据 ›</em>' +
      '</button>' +
      '<div class="nx-night-grid">' +
        card('mind', '🫧', '清醒度', level ? level + ' / 5' : '—', level ? '最近一次' : '还没记过') +
        card('sleeplog', '🕘', '入睡三段', sleepHours, lastSleep ? '最近主睡' : '还没记录') +
        card('feed', '☕', '夜宵', doseCount + ' 笔', doseCount ? '含咖啡因摄入' : '还没有记录') +
        card('nap', '😴', '补觉', nap ? ((nap.extra && nap.extra.minutes) || 0) + ' 分钟' : '未排', nap ? '已排一个' : '还没排') +
        card('debt', '🌙', '睡眠账', debtH + ' h', streak ? '连续欠 ' + streak + ' 夜' : '没欠着') +
      '</div>' +
    '</div>';
  }

  function nxSection(id) {
    var def = null;
    NX_SECTIONS.forEach(function (s) { if (s.id === id) def = s; });
    if (!def) return '';
    var count = nxSectionCount(def);
    var body;
    if (id === 'action') body = nxFocusBanner();
    else if (id === 'body') body = '<div class="nx-body-grid">' + nxSleepCard() + nxWeightCard() + nxCalorieCard() + nxMoodCard() + '</div>' + nxExtras();
    else if (id === 'life') body = '<div class="nx-life-grid">' + nxLifeShopping() + nxLifeWardrobe() + nxLifeCare() + '</div>';
    else if (id === 'night') body = nxNightPanel();
    else body = '<div class="nx-growth-grid">' + nxReadingCard() + nxLibraryCard() + '</div>';

    var foldable = nxCollapsible(id);
    var folded = foldable ? nxFolded(id) : false;
    var head = '<div class="nx-sec-head"' + (foldable
        ? ' data-fold-toggle="' + id + '" role="button" tabindex="0" aria-expanded="' + (folded ? 'false' : 'true') + '"'
        : '') + '>' +
      '<span class="nx-sec-ico">' + def.ico + '</span><div><h2>' + U.esc(def.title) + '</h2><p>' + U.esc(def.sub) + '</p></div>' +
      '<em>' + count + ' 个工具' + (foldable ? '<span class="nx-sec-caret" aria-hidden="true">⌄</span>' : '') + '</em></div>';
    var cls = 'nx-sec' + (foldable ? ' is-fold' : '') + (foldable && !folded ? ' open' : '');
    var inner = foldable ? '<div class="nx-sec-body">' + body + '</div>' : body;
    return '<section class="' + cls + '" data-sec-id="' + id + '"' +
      (foldable ? ' data-fold-id="' + id + '"' : '') + '>' + head + inner + '</section>';
  }

  function nxFilterBar() {
    var all = App.Store.tools(null).filter(function (t) { return !t.archived; }).length;
    var active = filter.query.trim() ? 'recent' : (filter.code !== 'all' ? 'all' : filter.section);
    function chip(id, label, n) {
      return '<button class="nx-chip' + (active === id ? ' active' : '') + '" type="button" data-tool-section="' + id + '">' + label +
        (n == null ? '' : ' <b>' + n + '</b>') + '</button>';
    }
    return '<div class="nx-filterbar"><div class="nx-filter-left">' +
      chip('all', '全部', all) +
      chip('recent', '最近使用') +
      nxVisibleSections().map(function (s) { return chip(s.id, s.title, nxSectionCount(s)); }).join('') +
      '</div><span class="nx-filter-note">' + nxVisibleSections().length + ' 个生活板块 · ' + all + ' 个工具</span></div>';
  }

  function nxToolboxHead(total) {
    return '<header class="nx-page-head"><div><span class="nx-eyebrow">MY LITTLE TOOLBOX</span><h1>工具箱</h1>' +
      '<p>把 ' + total + ' 件现有工具收进一张清楚的目录：常用的放在前面，同类型放在一起。</p></div>' +
      '<div class="nx-head-actions"><button class="nx-btn ghost" type="button" data-home-action="guide">使用指南</button>' +
      '<button class="nx-btn primary" type="button" data-home-action="add">＋ 记一笔</button></div></header>';
  }

  function nxSectionTools(id) {
    if (id === 'recent') return selectedTools();
    var def = null;
    NX_SECTIONS.forEach(function (s) { if (s.id === id) def = s; });
    return def ? def.names.map(nxByName).filter(Boolean) : [];
  }

  function renderTools() {
    if (!U) U = App.UI;
    var box = document.getElementById('hb-tools');
    if (!box) return;
    var all = App.Store.tools(null).filter(function (t) { return !t.archived; });
    var query = filter.query.trim();
    var filtering = !!query || filter.code !== 'all' || (filter.section && filter.section !== 'all');
    var head = nxToolboxHead(all.length);
    var bar = nxFilterBar();
    if (filtering) {
      /* 「过夜」不是工具名列表，没法走工具网格——直接画板块本体。 */
      if (filter.section === 'night' && !query && filter.code === 'all' && nxNightMode()) {
        box.innerHTML = '<div class="nx-toolbox">' + head + bar + nxSection('night') + '</div>';
        return;
      }
      var list = query ? filteredTools() : (filter.code !== 'all' ? filteredTools() : nxSectionTools(filter.section));
      box.innerHTML = '<div class="nx-toolbox">' + head + bar +
        '<div class="nx-tool-grid">' + (list.length ? list.map(function (t) {
          var c = codeOf(t) || { label: '未分组', color: '#9AA1B5' };
          var sm = toolSummary(t);
          return '<article class="nx-tool-card" data-open-tool="' + U.esc(t.id) + '">' +
            '<div class="nx-tool-card-top"><span class="nx-tool-ico">' + U.esc(t.emoji || '•') + '</span><span class="nx-tool-badge">' + toolBadge(t) + '</span></div>' +
            '<span class="nx-tool-code">' + U.esc((c.emoji || '') + ' ' + (c.label || '')) + '</span>' +
            '<h3>' + U.esc(t.name) + '</h3><p>' + U.esc(DESC[t.name] || '一条清楚、可回看的个人记录。') + '</p>' +
            '<div class="nx-tool-status"><b>' + U.esc(sm.big) + '</b><span>' + U.esc(sm.sub) + '</span></div></article>';
        }).join('') : '<div class="nx-empty">没有找到这个工具，换一个关键词或板块试试。</div>') + '</div></div>';
      return;
    }
    box.innerHTML = '<div class="nx-toolbox">' + head + bar + nxQuickCards() +
      nxVisibleSections().map(function (s) { return nxSection(s.id); }).join('') + '</div>';
  }

  function openTool(t) {
    if (!t) return;
    if (t.cls === 'timer') App.Pomodoro.selectTimer(t.id);
    else App.Store.setActiveTool(t.cls, t.id);
    App.go(clsView(t.cls));
  }

  function openNotifications() {
    if (!U) U = App.UI;
    if (App.Reminder && App.Reminder.openCenter) {
      App.Reminder.openCenter();
      return;
    }
    U.openModal('<div class="hb-notify-modal"><span class="hb-eyebrow">今日提醒</span><h2>提醒引擎还没准备好</h2><p class="sub">稍后再试一次。</p></div>');
  }

  function bind() {
    if (bound) return;
    bound = true;
    var home = document.getElementById('hb-home');
    var tools = document.getElementById('hb-tools');
    function handle(e) {
      var foldHead = e.target.closest('[data-fold-toggle]');
      if (foldHead) {
        var secEl = foldHead.closest('.nx-sec');
        if (secEl && secEl.classList.contains('is-fold')) {
          var opened = secEl.classList.toggle('open');
          foldHead.setAttribute('aria-expanded', opened ? 'true' : 'false');
          rememberFold(foldHead.getAttribute('data-fold-toggle'), !opened);
        }
        return;
      }
      var open = e.target.closest('[data-open-tool]');
      if (open) { openTool(App.Store.getTool(open.getAttribute('data-open-tool'))); return; }
      var nightOpen = e.target.closest('[data-open-night]');
      if (nightOpen) {
        /* 过夜板块直接进各自的实际页面：
           不再经过「过夜」中转页（那页只是施工骨架）。 */
        var target = nightOpen.getAttribute('data-open-night');
        if (target === 'verdict' && App.Night.judge) App.Night.judge.open();
        else if (target === 'mind' && App.Night.alertness) App.Night.alertness.open();
        else if (target === 'sleeplog' && App.Night.sleeplog) App.Night.sleeplog.open();
        else if (target === 'feed' && App.Night.feed) App.Night.feed.open();
        else if (target === 'nap' && App.Night.nap) App.Night.nap.open();
        else if (target === 'debt' && App.Night.debt) App.Night.debt.open();
        return;
      }
      var board = e.target.closest('[data-home-board]');
      if (board) { App.Board.show(board.getAttribute('data-home-board')); return; }
      var sec = e.target.closest('[data-tool-section]');
      if (sec) {
        filter.section = sec.getAttribute('data-tool-section') || 'all';
        filter.code = 'all';
        filter.query = '';
        var searchEl = document.getElementById('hb-search');
        if (searchEl) searchEl.value = '';
        renderTools();
        return;
      }
      var code = e.target.closest('[data-tool-code]');
      if (code) { filter.code = code.getAttribute('data-tool-code'); filter.section = 'all'; renderTools(); return; }
      var act = e.target.closest('[data-home-action]');
      if (act) {
        var a = act.getAttribute('data-home-action');
        if (a === 'flow' && App.Workflow) { App.Workflow.open(); return; }
        if (a === 'focus') {
          var lc = App.Store.getSettings().lastCode || App.Store.codes()[0].code;
          App.Pomodoro.startWith({ code: lc });
          App.go('pomodoro');
        }
        if (a === 'add') { App.go('review'); if (App.Review && App.Review.show) App.Review.show('timeline'); App.Timeline.openAdd(null); }
        if (a === 'guide' && App.Guide) { App.Guide.open(); }
        return;
      }
      if (e.target.closest('[data-go-tools]')) { App.go('tools'); return; }
      if (e.target.closest('[data-go-timeline]')) { App.go('review'); if (App.Review && App.Review.show) App.Review.show('timeline'); return; }
      if (e.target.closest('[data-go-review]')) { App.go('review'); return; }
    }
    if (home) home.addEventListener('click', handle);
    if (tools) tools.addEventListener('click', handle);
    /* 折叠标题是 role="button"，回车/空格也要能开 */
    if (tools) tools.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var head = e.target.closest('[data-fold-toggle]');
      if (!head) return;
      e.preventDefault();
      head.click();
    });
    var user = document.getElementById('user-chip');
    if (user) user.addEventListener('click', function () { App.Auth.openProfile(); });
    var notify = document.getElementById('hb-notify');
    if (notify) notify.addEventListener('click', openNotifications);
    var form = document.getElementById('hb-search-form');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (App.Search && App.Search.submit && App.Search.submit()) return;
      App.go('tools');
    });
    var homeBtn = document.getElementById('hb-logo-home');
    if (homeBtn) homeBtn.addEventListener('click', function (e) { e.preventDefault(); App.go('home'); });
  }

  function init() {
    U = App.UI;
    bind();
    headerUser();
    renderHome();
    renderTools();
    App.Store.on(function (type) {
      if (type === 'events' || type === 'entities' || type === 'tools' || type === 'codes' || type === 'settings' || type === 'ledger') {
        headerUser();
        renderHome();
        if (document.getElementById('view-tools').classList.contains('active')) renderTools();
      }
    });
  }

  /* 过夜子页的返回落点：回到工具箱，并展开、滚到「过夜」板块。
     过夜中转页已经拆掉，所有夜里的工具都从这一块直接进出。 */
  function openNightSection() {
    if (App.go) App.go('tools');
    setTimeout(function () {
      var sec = document.querySelector('.nx-sec[data-sec-id="night"]');
      if (!sec) return;
      if (sec.classList.contains('is-fold') && !sec.classList.contains('open')) {
        var head = sec.querySelector('[data-fold-toggle="night"]');
        if (head) head.click();
      }
      if (sec.scrollIntoView) sec.scrollIntoView({ block: 'start' });
    }, 50);
  }

  App.Hub = {
    init: init,
    renderHome: renderHome,
    renderTools: renderTools,
    refresh: function () { headerUser(); renderHome(); renderTools(); },
    openTool: openTool,
    openNightSection: openNightSection,
    setSearch: function (q) { filter.query = q || ''; filter.section = 'all'; filter.code = 'all'; var el = document.getElementById('hb-search'); if (el) el.value = filter.query; renderTools(); }
  };
})(window);



