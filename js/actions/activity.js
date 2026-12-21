/**
 * activity.js —— “行”类工具的活动记录器（步数 / 里程）。
 *
 * 参考 Stepsy 的目标、连续达标、趋势和 CSV 备份，以及 OpenTracks 的
 * 类型、时长、配速和历史模型；未复制 GPL / Apache 源码。
 *
 * 边界：这是手动活动账本，不读取加速度传感器、不生成 GPS 轨迹。
 * 所有记录仍写入 events；汇总实时计算，不建立第二张业务表。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U, TOOL;
  var trendDays = 7;
  var historyDays = 30;
  var lastDeleted = null;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function startOfDay(d) {
    var x = new Date(d || Date.now());
    x.setHours(0, 0, 0, 0);
    return x;
  }
  function addDays(d, n) {
    var x = new Date(d.getTime());
    x.setDate(x.getDate() + n);
    return x;
  }
  function localInputValue(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function parseDate(value) {
    if (!value) return null;
    var d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  function num(v, digits) {
    if (!isFinite(v)) return '—';
    var s = Number(v).toFixed(digits == null ? 0 : digits);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }
  function p() { return (TOOL && TOOL.params) || {}; }
  function unit() { return p().unit || ''; }
  function isSteps(tool) {
    var t = tool || TOOL;
    return !!(t && t.params && t.params.activity === 'steps');
  }
  function decimals() { return isSteps() ? 0 : 2; }
  function val(v) { return num(v, decimals()); }
  function valueOf(e) {
    var v = Number(e && e.extra && e.extra.value);
    return isFinite(v) && v >= 0 ? v : 0;
  }
  function durationOf(e) {
    var m = Number(e && e.extra && e.extra.durationMin);
    return isFinite(m) && m > 0 ? m : 0;
  }
  function activityOf(e, tool) {
    var current = tool || TOOL;
    return (e && e.extra && e.extra.activity) || (isSteps(current) ? '步行' : '其他');
  }
  function types(tool) {
    return isSteps(tool) ? ['步行', '跑步', '爬楼', '其他'] : ['步行', '跑步', '骑行', '其他'];
  }

  /** 目标只有一个来源：步数优先读个人生活基准，里程读工具设置。 */
  function goalInfoFor(tool) {
    tool = tool || TOOL;
    var params = (tool && tool.params) || {};
    /* 工具里显式填 0 = 关闭每日目标，优先于个人基准和默认值。 */
    if (params.personalTarget != null && params.personalTarget !== '') {
      var manual = Number(params.personalTarget);
      if (isFinite(manual) && manual >= 0) {
        return { value: manual, source: manual === 0 ? '已关闭目标' : '手动设置' };
      }
    }
    if (isSteps(tool) && App.Baseline && App.Baseline.stepTarget) {
      var baseline = App.Baseline.stepTarget(tool);
      if (baseline && baseline.value != null && isFinite(Number(baseline.value)) && Number(baseline.value) >= 0) {
        return { value: Number(baseline.value), source: Number(baseline.value) === 0 ? '已关闭目标' : (baseline.source || '个人基准') };
      }
    }
    var configured = Number(params.target);
    if (isFinite(configured) && configured > 0) return { value: configured, source: '工具默认' };
    return { value: isSteps(tool) ? 8000 : 20, source: '系统默认' };
  }
  function goal() { return goalInfoFor(TOOL).value; }

  function allEvents() { return TOOL ? App.Store.toolEvents(TOOL.id) : []; }
  function statsEvents(tool) {
    var current = tool || TOOL;
    if (!current) return [];
    if (App.Store.statEvents) {
      return App.Store.statEvents().filter(function (e) { return e.toolId === current.id; });
    }
    return App.Store.toolEvents(current.id);
  }

  /**
   * 纯聚合：同一天多条记录相加；7/30 天平均按完整日历日计算，
   * 不用“记录条数”当分母。未记录的日子保留为 0，趋势和连续天数才不会骗人。
   */
  function summarize(events, options) {
    options = options || {};
    var now = parseDate(options.now) || new Date();
    var target = Number(options.target);
    if (!isFinite(target) || target < 0) target = 0;
    var byDay = {};

    function row(key) {
      if (!byDay[key]) byDay[key] = { day: key, value: 0, duration: 0, count: 0 };
      return byDay[key];
    }

    (events || []).forEach(function (e) {
      if (!e || !e.extra) return;
      var v = Number(e.extra.value);
      if (!isFinite(v) || v < 0) return;
      var d = parseDate(e.startedAt);
      if (!d) return;
      var item = row(dayKey(d));
      item.value += v;
      item.duration += durationOf(e);
      item.count += 1;
    });

    var todayStart = startOfDay(now);
    var today = byDay[dayKey(todayStart)] || { day: dayKey(todayStart), value: 0, duration: 0, count: 0 };
    today = {
      day: today.day, value: today.value, duration: today.duration, count: today.count,
      remaining: target > 0 ? Math.max(0, target - today.value) : 0,
      over: target > 0 ? Math.max(0, today.value - target) : 0,
      pct: target > 0 ? today.value / target * 100 : 0
    };

    function makeDays(n) {
      var list = [];
      for (var i = n - 1; i >= 0; i--) {
        var d = addDays(todayStart, -i);
        var key = dayKey(d);
        var item = byDay[key];
        list.push({
          day: key,
          date: d,
          value: item ? item.value : 0,
          duration: item ? item.duration : 0,
          count: item ? item.count : 0,
          hit: target > 0 && item ? item.value + 1e-9 >= target : false
        });
      }
      return list;
    }

    var days7 = makeDays(7);
    var days30 = makeDays(30);

    function total(list, key) {
      return list.reduce(function (sum, x) { return sum + (x[key] || 0); }, 0);
    }
    function hits(list) { return list.filter(function (x) { return x.hit; }).length; }
    function active(list) { return list.filter(function (x) { return x.count > 0; }).length; }

    /* 本周从周一开始，与首页、回顾保持一致；elapsedDays 包含今天。 */
    var weekStart = startOfDay(todayStart);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    var weekDays = [];
    for (var wd = new Date(weekStart.getTime()); wd <= todayStart; wd = addDays(wd, 1)) {
      var wk = dayKey(wd);
      var item = byDay[wk];
      weekDays.push({
        day: wk,
        value: item ? item.value : 0,
        duration: item ? item.duration : 0,
        count: item ? item.count : 0,
        hit: !!(target > 0 && item && item.value + 1e-9 >= target)
      });
    }

    var currentStreak = 0;
    var cursor = startOfDay(todayStart);
    function hitAt(d) {
      var item = byDay[dayKey(d)];
      return !!(target > 0 && item && item.value + 1e-9 >= target);
    }
    /* 今天还没达标不算断；今天结束前，连续天数仍从昨天往回数。 */
    if (!hitAt(cursor)) cursor = addDays(cursor, -1);
    while (hitAt(cursor)) {
      currentStreak++;
      cursor = addDays(cursor, -1);
    }

    var best30 = 0, run = 0;
    days30.forEach(function (d) {
      if (d.hit) { run++; if (run > best30) best30 = run; }
      else run = 0;
    });

    var total7 = total(days7, 'value');
    var total30 = total(days30, 'value');
    return {
      target: target,
      today: today,
      days7: days7,
      days30: days30,
      total7: total7,
      total30: total30,
      duration7: total(days7, 'duration'),
      duration30: total(days30, 'duration'),
      active7: active(days7),
      active30: active(days30),
      hit7: hits(days7),
      hit30: hits(days30),
      avg7: total7 / 7,
      avg30: total30 / 30,
      currentStreak: currentStreak,
      best30: best30,
      week: {
        total: total(weekDays, 'value'),
        duration: total(weekDays, 'duration'),
        count: total(weekDays, 'count'),
        days: active(weekDays),
        hitDays: hits(weekDays),
        elapsedDays: weekDays.length
      }
    };
  }

  function summarizeFor(tool) {
    var current = tool || TOOL;
    return summarize(statsEvents(current), {
      target: goalInfoFor(current).value,
      now: new Date()
    });
  }

  function bodyProfile() {
    if (!App.Auth || !App.Auth.getProfile) return {};
    var profile = App.Auth.getProfile() || {};
    var body = (profile.baseline && profile.baseline.body) || {};
    function firstPositive() {
      for (var i = 0; i < arguments.length; i++) {
        var n = Number(arguments[i]);
        if (isFinite(n) && n > 0) return n;
      }
      return null;
    }
    return {
      heightCm: firstPositive(body.heightCm, profile.heightCm),
      weightKg: firstPositive(body.weightKg, profile.weightKg)
    };
  }

  /** 仅用于展示的粗略估算，不写入 event，也不参与目标累计。 */
  function estimateSteps(steps, activity, profile) {
    steps = Number(steps);
    if (!isFinite(steps) || steps <= 0) return null;
    var body = profile || bodyProfile();
    if (!body.heightCm && !body.weightKg) return null;
    var strideCm = body.heightCm ? body.heightCm * 0.415 : null;
    var distanceKm = strideCm ? steps * strideCm / 100000 : null;
    var factor = activity === '跑步' ? 1.0 : (activity === '爬楼' ? 0.85 : 0.5);
    var kcal = body.weightKg && distanceKm ? distanceKm * body.weightKg * factor : null;
    return {
      strideCm: strideCm,
      distanceKm: distanceKm,
      kcal: kcal,
      estimated: true
    };
  }

  function paceText(value, minutes, stepsMode) {
    value = Number(value) || 0;
    minutes = Number(minutes) || 0;
    if (minutes <= 0 || value <= 0) return '';
    if (stepsMode) return num(value / minutes) + ' 步/分';
    var minPerKm = minutes / value;
    var kmh = value / (minutes / 60);
    return num(minPerKm, 2) + ' 分/km · ' + num(kmh, 2) + ' km/h';
  }

  function trendSVG(days, target) {
    var W = 720, H = 208, L = 48, R = 14, T = 20, B = 30;
    var plotW = W - L - R, plotH = H - T - B;
    var maxValue = Math.max.apply(null, days.map(function (d) { return d.value; }).concat([target || 0, 1]));
    var rough = maxValue * 1.16;
    var pow = Math.pow(10, Math.floor(Math.log(rough) / Math.LN10));
    var normalized = rough / pow;
    var axisStep = normalized <= 1 ? 1 : (normalized <= 2 ? 2 : (normalized <= 5 ? 5 : 10));
    var yMax = axisStep * pow;
    var bottom = T + plotH;

    function y(v) { return bottom - Math.max(0, v) / yMax * plotH; }
    function axis(v) {
      if (v >= 10000) return num(v / 1000, v % 1000 ? 1 : 0) + 'k';
      return num(v);
    }

    var parts = ['<svg class="act-trend-svg' + (days.length > 7 ? ' is-long' : '') + '" viewBox="0 0 ' + W + ' ' + H +
      '" role="img" aria-label="近' + days.length + '天活动趋势，目标' + val(target) + U.esc(unit()) + '">'];
    parts.push('<defs><linearGradient id="act-bar-fill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#76cfb1"/><stop offset="100%" stop-color="#6b91e8"/></linearGradient></defs>');

    for (var i = 0; i <= 4; i++) {
      var value = yMax * i / 4;
      var yy = y(value);
      parts.push('<line x1="' + L + '" y1="' + yy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yy.toFixed(1) +
        '" stroke="#e8dfd5" stroke-width="1" stroke-dasharray="' + (i === 0 ? '0' : '3 5') + '"/>');
      parts.push('<text x="' + (L - 8) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end" class="act-axis-label">' +
        axis(value) + '</text>');
    }

    if (target > 0 && target <= yMax) {
      var ty = y(target);
      parts.push('<line x1="' + L + '" y1="' + ty.toFixed(1) + '" x2="' + (W - R) + '" y2="' + ty.toFixed(1) +
        '" stroke="#c96a55" stroke-width="1.4" stroke-dasharray="6 4" opacity=".8"/>');
      parts.push('<text x="' + (W - R - 3) + '" y="' + (ty - 5).toFixed(1) + '" text-anchor="end" class="act-goal-label">目标 ' +
        val(target) + '</text>');
    }

    var slot = plotW / days.length;
    var barW = Math.min(30, slot * 0.56);
    var todayKey = dayKey(new Date());
    days.forEach(function (d, index) {
      var cx = L + slot * index + slot / 2;
      var h = d.value / yMax * plotH;
      var x = cx - barW / 2;
      var yBar = bottom - h;
      var title = d.day + ' · ' + val(d.value) + ' ' + unit() + ' · 目标 ' + val(target) +
        (d.count ? ' · ' + d.count + ' 笔' : ' · 无记录');
      parts.push('<g class="act-bar-svg"><title>' + U.esc(title) + '</title>');
      parts.push('<rect x="' + (L + slot * index) + '" y="' + T + '" width="' + slot + '" height="' + plotH + '" fill="transparent"/>');
      if (d.value > 0) {
        parts.push('<rect x="' + x.toFixed(1) + '" y="' + yBar.toFixed(1) + '" width="' + barW.toFixed(1) +
          '" height="' + Math.max(2, h).toFixed(1) + '" rx="4" fill="' + (d.day === todayKey ? '#c96a55' : 'url(#act-bar-fill)') + '"/>');
      } else {
        parts.push('<circle cx="' + cx.toFixed(1) + '" cy="' + (bottom - 2) + '" r="2" fill="#d8cec3"/>');
      }
      if (days.length <= 7 && d.value > 0) {
        parts.push('<text x="' + cx.toFixed(1) + '" y="' + (yBar - 5).toFixed(1) + '" text-anchor="middle" class="act-value-label">' +
          axis(d.value) + '</text>');
      }
      var showLabel = days.length <= 7 || index % 5 === 0 || index === days.length - 1;
      if (showLabel) {
        var label = days.length <= 7
          ? '周' + ['日', '一', '二', '三', '四', '五', '六'][d.date.getDay()]
          : (d.date.getMonth() + 1) + '/' + d.date.getDate();
        parts.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="act-axis-label">' + label + '</text>');
      }
      parts.push('</g>');
    });
    parts.push('</svg>');
    return parts.join('');
  }

  function trendHTML(stats) {
    var days = trendDays === 30 ? stats.days30 : stats.days7;
    return '<div class="act-panel-head"><div><span class="hb-view-eyebrow">TREND</span><h3>' +
      (trendDays === 30 ? '近 30 天' : '近 7 天') + '</h3></div>' +
      '<div class="act-segmented" role="group" aria-label="趋势范围">' +
      '<button type="button" aria-pressed="' + (trendDays === 7) + '" data-act-trend="7" class="' + (trendDays === 7 ? 'active' : '') + '">7天</button>' +
      '<button type="button" aria-pressed="' + (trendDays === 30) + '" data-act-trend="30" class="' + (trendDays === 30 ? 'active' : '') + '">30天</button></div></div>' +
      '<div class="act-trend-scroll">' + trendSVG(days, stats.target) + '</div>' +
      '<div class="act-trend-foot">日均 ' + val(trendDays === 30 ? stats.avg30 : stats.avg7) + ' ' + U.esc(unit()) +
      ' · 达标 ' + (trendDays === 30 ? stats.hit30 + '/30 天' : stats.hit7 + '/7 天') +
      ' · 有记录 ' + (trendDays === 30 ? stats.active30 : stats.active7) + ' 天</div>';
  }

  function rowHTML(e) {
    var d = parseDate(e.startedAt) || new Date();
    var mins = durationOf(e);
    var pace = paceText(valueOf(e), mins, isSteps());
    var note = e.note || '';
    var estimate = isSteps() ? estimateSteps(valueOf(e), activityOf(e)) : null;
    var extras = [];
    if (mins) extras.push(num(mins) + ' 分钟');
    if (pace) extras.push(pace);
    if (estimate && estimate.distanceKm != null) extras.push('≈' + num(estimate.distanceKm, 2) + ' km');
    if (note) extras.push(note);
    return '<div class="act-row" data-act-row="' + U.esc(e.id) + '">' +
      '<span class="act-row-icon">' + (isSteps() ? '👟' : '🛣') + '</span>' +
      '<span class="act-row-main"><b>' + U.esc(activityOf(e)) + ' · ' + val(valueOf(e)) + ' ' + U.esc(unit()) + '</b>' +
      '<small>' + d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) +
      (extras.length ? ' · ' + extras.map(function (x) { return U.esc(x); }).join(' · ') : '') + '</small></span>' +
      '<button type="button" class="act-row-btn" data-act-edit="' + U.esc(e.id) + '" aria-label="编辑这条记录">改</button>' +
      '<button type="button" class="act-row-btn act-del" data-act-del="' + U.esc(e.id) + '" aria-label="删除这条记录">删</button>' +
      '</div>';
  }

  function recentHTML() {
    var from = historyDays > 0 ? startOfDay(addDays(startOfDay(), -(historyDays - 1))).getTime() : -Infinity;
    var list = allEvents().filter(function (e) {
      var t = parseDate(e.startedAt);
      return t && t.getTime() >= from;
    }).slice(0, 50);
    var options = [[7, '近7天'], [30, '近30天'], [0, '全部']];
    return '<div class="act-panel-head act-history-head"><div><span class="hb-view-eyebrow">RECENT</span><h3>活动记录</h3></div>' +
      '<div class="act-history-tools"><select class="field" id="act-history-range" aria-label="历史记录范围">' +
      options.map(function (x) {
        return '<option value="' + x[0] + '"' + (historyDays === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select><button type="button" class="act-export" id="act-export" title="导出全部活动记录为 CSV">导出 CSV</button></div></div>' +
      '<div class="act-list" id="act-list">' +
      (list.length ? list.map(rowHTML).join('') : '<div class="act-empty">这个范围还没有记录。先记一次，或展开详细记录补记以前的活动。</div>') +
      '</div>' + (list.length >= 50 ? '<p class="act-list-note">仅显示最新 50 条；导出 CSV 可查看全部。</p>' : '');
  }

  function typeOptions(current) {
    return types().map(function (name) {
      return '<option value="' + U.esc(name) + '"' + (name === current ? ' selected' : '') + '>' + U.esc(name) + '</option>';
    }).join('');
  }

  function fieldsHTML(e, edit) {
    var extra = (e && e.extra) || {};
    var at = e && e.startedAt ? localInputValue(new Date(e.startedAt)) : '';
    var value = e && extra.value != null ? extra.value : '';
    var mins = extra.durationMin != null ? extra.durationMin : '';
    var activity = extra.activity || types()[0];
    var note = e && e.note ? e.note : '';
    var typeId = edit ? 'act-edit-type' : 'act-type';
    var minId = edit ? 'act-edit-min' : 'act-min';
    var atId = edit ? 'act-edit-at' : 'act-at';
    var noteId = edit ? 'act-edit-note' : 'act-note';
    var valueField = edit
      ? '<label><span>' + (isSteps() ? '步数' : '距离（km）') + '</span>' +
        '<input class="field" id="act-edit-value" data-act-field="value" type="number" inputmode="' + (isSteps() ? 'numeric' : 'decimal') + '" ' +
        'min="0" max="' + U.esc(p().bounds ? p().bounds[1] : 1000000) + '" step="' + (isSteps() ? '1' : '0.1') + '" ' +
        'value="' + U.esc(value) + '"></label>'
      : '';
    return '<div class="act-form">' + valueField +
      '<label><span>活动类型</span><select class="field" id="' + typeId + '" data-act-field="type">' + typeOptions(activity) + '</select></label>' +
      '<label><span>时长（分钟，可选）</span><input class="field" id="' + minId + '" data-act-field="minutes" type="number" inputmode="numeric" ' +
      'min="0" max="1440" step="1" value="' + U.esc(mins) + '" placeholder="例如 30"></label>' +
      '<label><span>发生时间' + (edit ? '' : '（留空为现在）') + '</span><input class="field" id="' + atId + '" data-act-field="at" type="datetime-local" value="' +
      U.esc(at) + '"></label>' +
      '</div>' +
      '<label class="act-note-field"><span>备注（可选）</span><input class="field" id="' + noteId + '" data-act-field="note" type="text" maxlength="200" ' +
      'value="' + U.esc(note) + '" placeholder="例如：晚饭后绕公园走了一圈"></label>' +
      '<div class="act-preview" data-act-preview>填完后自动计算配速与粗略估算</div>';
  }

  function render(toolId) {
    if (!U) U = App.UI;
    TOOL = App.Store.getTool(toolId) || TOOL;
    if (!TOOL) return;
    var body = document.getElementById('mv-body');
    if (!body) return;

    var info = goalInfoFor(TOOL);
    var target = info.value;
    var stats = summarize(statsEvents(), { target: target, now: new Date() });
    var today = stats.today;
    var pct = Math.max(0, Math.min(100, Math.round(today.pct)));
    var unitText = unit();
    var quickValues = isSteps() ? [1000, 3000, 6000] : [1, 3, 5];
    var undoHTML = lastDeleted ? '<div class="act-undo">已删除一条活动记录。<button type="button" id="act-undo">撤销删除</button></div>' : '';
    var goalText = target > 0
      ? (today.remaining > 0 ? '还差 ' + val(today.remaining) + ' ' + U.esc(unitText) : '已超过目标 ' + val(today.over) + ' ' + U.esc(unitText))
      : '未设目标';

    body.innerHTML = '<div class="act-wrap nx-metric ' + (isSteps() ? 'theme-steps' : 'theme-mile') + '">' + undoHTML +
      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
          '<span class="nx-eyebrow">' + (isSteps() ? 'STEP LOG' : 'ROUTE LOG') + '</span>' +
          '<h2>' + U.esc(TOOL.emoji + ' ' + TOOL.name) + '</h2><p>如实记录每一次活动；补记、修改和导出都留在本地。</p>' +
          '<button type="button" class="nx-metric-source" id="act-goal-settings">目标来源：' + U.esc(info.source) + ' · ' + val(target) + ' ' + U.esc(unitText) + ' ›</button>' +
          '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
        '<div class="nx-mh-big"><b>' + val(today.value) + '</b><span>/ ' + val(target) + ' ' + U.esc(unitText) + '</span>' +
          '<em>' + pct + '%</em><div class="nx-mh-track"><i style="width:' + pct + '%"></i></div><small>' + goalText + '</small></div>' +
        '<div class="nx-mh-quick"><span>快捷记录</span>' + quickValues.map(function (v) {
          return '<button type="button" data-act-quick="' + v + '">+' + v + ' ' + U.esc(unitText) + '</button>';
        }).join('') + '</div>' +
      '</article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
        '<section class="nx-panel nx-act-entry"><div class="nx-act-entry-head"><h3>记一次活动</h3>' +
          '<div class="act-mode-switch" role="group" aria-label="活动记录类型">' +
            '<button type="button" aria-pressed="' + isSteps() + '" class="' + (isSteps() ? 'active' : '') + '" data-act-mode="steps">👟 步数</button>' +
            '<button type="button" aria-pressed="' + (!isSteps()) + '" class="' + (!isSteps() ? 'active' : '') + '" data-act-mode="distance">🛣 里程</button>' +
          '</div></div>' +
          '<div class="nx-act-entry-row"><input class="field" id="act-value" data-act-field="value" type="number" inputmode="' + (isSteps() ? 'numeric' : 'decimal') + '" ' +
            'min="0" max="' + U.esc(p().bounds ? p().bounds[1] : 1000000) + '" step="' + (isSteps() ? '1' : '0.1') + '" ' +
            'placeholder="' + (isSteps() ? '今天走了多少步？' : '这次走了多少 km？') + '" aria-label="活动数值">' +
            '<button class="nx-btn primary" id="act-save" type="button">保存</button>' +
            '<button class="nx-btn ghost" id="act-skip" type="button">今天先不动</button></div>' +
          '<details class="act-advanced" id="act-advanced"><summary>类型、时长、补记时间和备注</summary>' + fieldsHTML(null, false) + '</details>' +
          '<p class="act-local-note">记录按发生日期计入对应自然日；日上限 ' + val(p().dayMax) + ' ' + U.esc(unitText) + '，补记也不会绕过校验。</p>' +
        '</section>' +
        '<section class="nx-panel nx-act-trend">' + trendHTML(stats) + '</section>' +
        '<section class="nx-panel nx-act-history">' + recentHTML() + '</section>' +
      '</div><aside class="nx-metric-rail">' +
        '<section class="nx-panel nx-act-kpis">' +
          '<div><span>今日</span><b>' + val(today.value) + ' ' + U.esc(unitText) + '</b><small>' + today.count + ' 笔记录</small></div>' +
          '<div><span>近 7 天日均</span><b>' + val(stats.avg7) + ' ' + U.esc(unitText) + '</b><small>合计 ' + val(stats.total7) + ' · ' + stats.active7 + ' 个活动日</small></div>' +
          '<div><span>连续达标</span><b>' + stats.currentStreak + ' 天</b><small>近 30 天最佳 ' + stats.best30 + ' 天</small></div>' +
          '<div><span>本周时长</span><b>' + num(stats.week.duration) + ' 分钟</b><small>' + stats.week.count + ' 次活动 · 达标 ' + stats.week.hitDays + ' 天</small></div>' +
        '</section>' +
        '<section class="nx-panel nx-act-note"><span class="nx-eyebrow">TODAY</span><h3>' + goalText + '</h3>' +
          '<p>记录按发生日期计入对应自然日；补记、编辑、删除都会保留在账本里。</p></section>' +
      '</aside></div></div>';
    bind(body);
    paintPreview(body);
  }

  function readForm(scope) {
    function field(name) { return scope.querySelector('[data-act-field="' + name + '"]'); }
    return {
      valueRaw: field('value') ? field('value').value : '',
      type: field('type') ? field('type').value : types()[0],
      minutesRaw: field('minutes') ? field('minutes').value : '',
      atRaw: field('at') ? field('at').value : '',
      note: field('note') ? field('note').value.trim() : ''
    };
  }

  function validateForm(form, excludeId) {
    var value = Number(form.valueRaw);
    if (form.valueRaw === '' || !isFinite(value) || value <= 0) return { error: '填一个大于 0 的有效数值' };
    if (isSteps() && Math.floor(value) !== value) return { error: '步数按整数记录；如果要记距离，请切换到里程' };
    var problem = App.Store.checkValue(TOOL, value);
    if (problem) return { error: problem };

    var minutes = form.minutesRaw === '' ? 0 : Number(form.minutesRaw);
    if (!isFinite(minutes) || minutes < 0 || minutes > 1440) {
      return { error: '活动时长需在 0–1440 分钟之间' };
    }
    var at = form.atRaw ? parseDate(form.atRaw) : new Date();
    if (!at) return { error: '发生时间无效，请重新选择' };
    problem = App.Store.checkDay(TOOL, value, at, excludeId);
    if (problem) return { error: problem };

    return {
      value: value,
      minutes: minutes,
      at: at,
      type: types().indexOf(form.type) >= 0 ? form.type : types()[0],
      note: form.note
    };
  }

  function titleFor(data) {
    return data.type + ' ' + val(data.value) + ' ' + unit() + (data.minutes ? ' · ' + num(data.minutes) + ' 分钟' : '');
  }

  function eventPayload(data) {
    return {
      code: TOOL.code || App.Store.getSettings().lastCode,
      kind: 'sample',
      toolId: TOOL.id,
      durationS: 0,
      startedAt: data.at.toISOString(),
      title: titleFor(data),
      note: data.note,
      extra: {
        value: data.value,
        unit: unit(),
        activity: data.type,
        durationMin: data.minutes
      }
    };
  }

  function saveNew(scope) {
    var form = readForm(scope);
    var data = validateForm(form);
    if (data.error) {
      U.toast(data.error);
      var input = scope.querySelector('[data-act-field="value"]');
      if (input && /数值|有效/.test(data.error)) input.focus();
      return;
    }
    try {
      App.Store.addEvent(eventPayload(data));
      lastDeleted = null;
      U.toast('活动已记录：' + titleFor(data));
      render(TOOL.id);
    } catch (e) { U.toast(e.message); }
  }

  function saveEdit(id, modalRoot) {
    var form = readForm(modalRoot);
    var data = validateForm(form, id);
    if (data.error) { U.toast(data.error); return; }
    try {
      App.Store.updateEvent(id, {
        startedAt: data.at.toISOString(),
        title: titleFor(data),
        note: data.note,
        extra: {
          value: data.value,
          unit: unit(),
          activity: data.type,
          durationMin: data.minutes
        }
      });
      U.closeModal();
      U.toast('这条活动记录已更新');
      render(TOOL.id);
    } catch (e) { U.toast(e.message); }
  }

  function openEdit(id) {
    var entry = allEvents().filter(function (e) { return e.id === id; })[0];
    if (!entry) { U.toast('记录不存在或已被删除'); return; }
    U.openModal('<div class="act-edit-modal"><span class="hb-view-eyebrow">EDIT ACTIVITY</span><h2>修改活动记录</h2>' +
      '<p class="sub">时间、数值、时长和备注会重新经过原有量程与自然日上限校验。</p>' +
      fieldsHTML(entry, true) +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="act-edit-cancel">取消</button>' +
      '<button type="button" class="btn primary" id="act-edit-save">保存修改</button></div></div>', function (root) {
      root.querySelector('#act-edit-cancel').addEventListener('click', U.closeModal);
      root.querySelector('#act-edit-save').addEventListener('click', function () { saveEdit(id, root); });
      root.querySelectorAll('[data-act-field]').forEach(function (input) {
        input.addEventListener('input', function () { paintPreview(root); });
      });
      paintPreview(root);
      var valueInput = root.querySelector('[data-act-field="value"]');
      if (valueInput) {
        valueInput.focus();
        valueInput.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); saveEdit(id, root); }
        });
      }
    });
  }

  function openDelete(id) {
    var entry = allEvents().filter(function (e) { return e.id === id; })[0];
    if (!entry) return;
    var when = parseDate(entry.startedAt);
    U.openModal('<h2>删除这条活动记录？</h2><p class="sub">' +
      U.esc((when ? when.toLocaleString('zh-CN') : '') + ' · ' + activityOf(entry) + ' ' + val(valueOf(entry)) + ' ' + unit()) +
      '。删除后当天累计、目标进度和连续达标会同步回退；删除后可在本页撤销一次。</p>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="act-del-cancel">取消</button>' +
      '<button type="button" class="btn primary" id="act-del-ok" style="background:#D9534F">删除这一条</button></div>', function (root) {
      root.querySelector('#act-del-cancel').addEventListener('click', U.closeModal);
      root.querySelector('#act-del-ok').addEventListener('click', function () {
        lastDeleted = entry;
        App.Store.removeEvent(id);
        U.closeModal();
        U.toast('已删除这条记录，可在活动页撤销');
        render(TOOL.id);
      });
    });
  }

  function undoDelete() {
    if (!lastDeleted) return;
    var entry = lastDeleted;
    try {
      App.Store.addEvent({
        code: entry.code,
        kind: entry.kind || 'sample',
        toolId: entry.toolId,
        refId: entry.refId || null,
        startedAt: entry.startedAt,
        durationS: entry.durationS || 0,
        title: entry.title,
        note: entry.note || '',
        extra: entry.extra
      });
      lastDeleted = null;
      U.toast('已恢复删除的活动记录');
      render(TOOL.id);
    } catch (e) { U.toast('暂时无法撤销：' + e.message); }
  }

  function paintPreview(scope) {
    var preview = scope.querySelector('[data-act-preview]');
    if (!preview) return;
    var form = readForm(scope);
    var value = Number(form.valueRaw);
    var minutes = Number(form.minutesRaw) || 0;
    var bits = [];
    if (value > 0 && minutes > 0) bits.push(paceText(value, minutes, isSteps()));
    if (isSteps() && value > 0) {
      var estimate = estimateSteps(value, form.type);
      if (estimate && estimate.distanceKm != null) {
        bits.push('约 ' + num(estimate.distanceKm, 2) + ' km' +
          (estimate.kcal != null ? ' · 粗估 ' + num(estimate.kcal) + ' kcal' : ''));
      }
    }
    preview.textContent = bits.length
      ? bits.join(' · ') + '（估算仅供参考，不计入目标）'
      : '时长用于计算步频/配速；补充身高体重后可估算距离与消耗。';
  }

  function switchMode(mode) {
    var target = App.Store.tools('metric').filter(function (t) {
      return t.params && t.params.activity === mode;
    })[0];
    if (!target || target.id === TOOL.id) return;
    App.Store.setActiveTool('metric', target.id);
    TOOL = target;
    lastDeleted = null;
    if (App.Workspace && App.Workspace.render) App.Workspace.render('metric');
    render(target.id);
  }

  function csvCell(value) {
    var text = String(value == null ? '' : value);
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function csvText(events, tool) {
    var stepsMode = isSteps(tool);
    var header = ['开始时间', '活动类型', '数值', '单位', '时长分钟', '步频或配速', '备注', '标题'];
    var lines = [header.map(csvCell).join(',')];
    events.forEach(function (e) {
      var value = valueOf(e);
      var mins = durationOf(e);
      lines.push([
        e.startedAt,
        activityOf(e, tool),
        value,
        (tool && tool.params && tool.params.unit) || '',
        mins,
        paceText(value, mins, stepsMode),
        e.note || '',
        e.title || ''
      ].map(csvCell).join(','));
    });
    return lines.join('\r\n');
  }

  function exportCSV() {
    var list = allEvents();
    if (!list.length) { U.toast('还没有可导出的活动记录'); return; }
    var blob = new Blob(['\ufeff' + csvText(list, TOOL)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '帮手库-' + TOOL.name + '-' + dayKey(new Date()) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
    U.toast('已导出 ' + list.length + ' 条活动记录');
  }

  function bind(body) {
    body.querySelectorAll('[data-act-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () { switchMode(btn.getAttribute('data-act-mode')); });
    });
    body.querySelectorAll('[data-act-trend]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        trendDays = Number(btn.getAttribute('data-act-trend')) === 30 ? 30 : 7;
        render(TOOL.id);
      });
    });
    body.querySelectorAll('[data-act-quick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var valueInput = body.querySelector('[data-act-field="value"]');
        valueInput.value = btn.getAttribute('data-act-quick');
        paintPreview(body);
        saveNew(body);
      });
    });

    var historyRange = body.querySelector('#act-history-range');
    if (historyRange) historyRange.addEventListener('change', function () {
      historyDays = Number(historyRange.value);
      render(TOOL.id);
    });
    var exportBtn = body.querySelector('#act-export');
    if (exportBtn) exportBtn.addEventListener('click', exportCSV);
    var goalSettings = body.querySelector('#act-goal-settings');
    if (goalSettings) goalSettings.addEventListener('click', function () {
      var btn = document.querySelector('[data-ws-settings]');
      if (btn) btn.click();
    });
    var undo = body.querySelector('#act-undo');
    if (undo) undo.addEventListener('click', undoDelete);

    var skip = body.querySelector('#act-skip');
    if (skip) skip.addEventListener('click', function () {
      U.toast('今天不活动也可以，不记为失败');
    });
    body.querySelectorAll('[data-act-field]').forEach(function (input) {
      input.addEventListener('input', function () { paintPreview(body); });
      if (input.getAttribute('data-act-field') === 'value' || input.getAttribute('data-act-field') === 'minutes') {
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); saveNew(body); }
        });
      }
    });
    body.querySelector('#act-save').addEventListener('click', function () { saveNew(body); });

    body.querySelectorAll('[data-act-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () { openEdit(btn.getAttribute('data-act-edit')); });
    });
    body.querySelectorAll('[data-act-del]').forEach(function (btn) {
      btn.addEventListener('click', function () { openDelete(btn.getAttribute('data-act-del')); });
    });
  }

  App.Activity = {
    init: function () {
      U = App.UI;
      App.Store.on(function (type) {
        if (type !== 'events' && type !== 'tools') return;
        var active = App.Store.activeTool('metric');
        if (active && active.params && active.params.activity && document.querySelector('.act-wrap')) render(active.id);
      });
    },
    render: render,
    isActivity: function (tool) { return !!(tool && tool.params && tool.params.activity); },
    goalInfoFor: goalInfoFor,
    summarize: summarize,
    summarizeFor: summarizeFor,
    estimateSteps: estimateSteps,
    csvText: csvText,
    paceText: paceText
  };
})(window);
