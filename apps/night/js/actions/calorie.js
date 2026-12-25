/**
 * calorie.js —— 卡路里整页。
 *
 * 产品模型参考：
 *   - Iorlchoate/not-that-much（MIT）：今日环、十档色带、分享卡片等交互灵感。
 *   - OpenNutriTracker（GPL-3.0）与 FoodYou（GPL-3.0）：餐次、食物日记、
 *     常用食物、食谱与营养目标等能力模型；未复制其源码。
 *
 * 本文件为独立实现，仍只使用 Store 的事件与工具参数，不建立第二张业务表。
 * 一条事件 = 一笔摄入；extra.value 为热量，营养与来源在写入时保存快照。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var TOOL = null;
  var el = {};
  var TAB = 'today'; /* today | week | month */
  var SELECTED_DAY = null;
  var WEEK_ANCHOR = null;
  var MONTH_ANCHOR = null;
  var INDEX = {};
  var LAST_ANALYSIS = null;

  function N() { return App.Nutrition; }
  function P() { return (TOOL && TOOL.params) || {}; }
  function todayKey() { return U.dayKey(new Date()); }
  function selectedKey() { return SELECTED_DAY || todayKey(); }
  function targetInfo() { return N().calorieTarget(TOOL); }
  function target() { return targetInfo().value; }
  function allEvents() { return App.Store.queryEvents({ toolId: TOOL.id }); }

  /**
   * 今日统计遵守结档口径：今天已封存的记录从今日视图排除；
   * 历史日仍按自然日可见。导出与时间线始终保留原始记录。
   */
  function visibleEvents() {
    var today = todayKey();
    return allEvents().filter(function (e) {
      return !(e.closedAt && U.dayKey(new Date(e.startedAt)) === today);
    });
  }

  function num(v) {
    if (!isFinite(v)) return '—';
    return String(Math.round(Number(v) * 10) / 10);
  }

  function esc(v) { return U.esc(v); }

  function rgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return 'rgba(217,164,65,' + alpha + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  }

  function uid(prefix) {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function copyPlain(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
    return out;
  }

  function eventName(e) {
    return (e.extra && e.extra.name) || e.title || '未命名食物';
  }

  function sourceHref(food) {
    var raw = food && food.sourceUrl;
    if (typeof raw !== 'string' || !/^https:\/\/(world\.)?openfoodfacts\.org\/product\/\d+\/?$/.test(raw)) return '';
    return esc(raw);
  }

  function eventMeal(e) {
    var x = e.extra || {};
    return N().MEALS.indexOf(x.meal) >= 0 ? x.meal : N().mealByTime(e.startedAt);
  }

  function eventTime(e) {
    var d = new Date(e.startedAt);
    return U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
  }

  function dateAt(key, original) {
    var d = N().parseDay(key) || new Date();
    var src = original ? new Date(original) : new Date();
    var now = new Date();
    d.setHours(isNaN(src.getTime()) ? now.getHours() : src.getHours(),
      isNaN(src.getTime()) ? now.getMinutes() : src.getMinutes(), 0, 0);
    return d;
  }

  function shiftSelected(n) {
    var d = N().addDays(selectedKey(), n);
    if (!d) return;
    var key = N().localDayKey(d);
    if (key > todayKey()) return;
    SELECTED_DAY = key;
    TAB = 'today';
    render();
  }

  /* ---------------- 十档色带 ---------------- */

  function heat(v) {
    var tgt = target();
    var ratio = tgt ? v / tgt : 0;
    var stops = [
      { at: 0, color: '#0A84FF' },
      { at: 0.35, color: '#32ADE6' },
      { at: 0.80, color: '#30D158' },
      { at: 1.10, color: '#FFD60A' },
      { at: 1.35, color: '#FF9F0A' },
      { at: 1.60, color: '#FF453A' }
    ];
    var color = stops[0].color, i;
    for (i = 0; i < stops.length; i++) if (ratio >= stops[i].at) color = stops[i].color;
    var level = ratio >= 1.35 ? 'alert' : (ratio >= 0.8 ? 'ok' : 'idle');
    return {
      ratio: ratio, pct: Math.round(ratio * 100), color: color, level: level,
      text: N().statusText(v, tgt, N().targetRange(TOOL))
    };
  }

  /* ---------------- 页面头部 ---------------- */

  function dateNavHTML() {
    var key = selectedKey();
    var isToday = key === todayKey();
    return '<div class="cal-datebar" aria-label="选择记录日期">' +
      '<button class="cal-icon-btn" data-day-prev aria-label="前一天" title="前一天">←</button>' +
      '<input class="field cal-date-input" id="cal-jump-date" type="date" max="' + todayKey() + '" value="' + key + '" aria-label="记录日期">' +
      '<button class="cal-icon-btn" data-day-next aria-label="后一天" title="后一天"' + (isToday ? ' disabled' : '') + '>→</button>' +
      '<button class="btn ghost sm" data-day-today' + (isToday ? ' disabled' : '') + '>回到今天</button>' +
      '<span class="cal-date-label">' + esc(U.dayLabel(N().parseDay(key))) + '</span>' +
      '</div>';
  }

  function periodNavHTML(kind, report) {
    var current = kind === 'week' ? N().localDayKey(N().weekStart(todayKey())) : todayKey().slice(0, 7);
    var anchor = kind === 'week' ? report.start : report.start.slice(0, 7);
    var nextDisabled = anchor >= current;
    return '<div class="cal-datebar">' +
      '<button class="cal-icon-btn" data-' + kind + '-prev aria-label="上一' + (kind === 'week' ? '周' : '月') + '">←</button>' +
      '<b class="cal-period-label">' + esc(report.label || (report.start + ' 至 ' + report.end)) + '</b>' +
      '<button class="cal-icon-btn" data-' + kind + '-next aria-label="下一' + (kind === 'week' ? '周' : '月') + '"' + (nextDisabled ? ' disabled' : '') + '>→</button>' +
      '<button class="btn ghost sm" data-' + kind + '-current' + (!nextDisabled ? '' : ' disabled') + '>本' + (kind === 'week' ? '周' : '月') + '</button>' +
      '</div>';
  }

  /* ---------------- 今日 / 任意一天 ---------------- */

  function macroLine(x) {
    var parts = [];
    if (typeof x.protein === 'number') parts.push('蛋 ' + num(x.protein) + 'g');
    if (typeof x.fat === 'number') parts.push('脂 ' + num(x.fat) + 'g');
    if (typeof x.carbs === 'number') parts.push('碳 ' + num(x.carbs) + 'g');
    return parts.length ? '<small class="cal-row-macros">' + esc(parts.join(' · ')) + '</small>' : '';
  }

  function rowHTML(e) {
    var x = e.extra || {};
    var grams = x.grams ? ' · ' + num(x.grams) + 'g' : '';
    return '<div class="cal-row" data-id="' + esc(e.id) + '" role="button" tabindex="0" aria-label="编辑 ' + esc(eventName(e)) + '">' +
      '<span class="cal-row-time">' + eventTime(e) + '</span>' +
      '<span class="cal-nm">' + esc(eventName(e)) +
        '<span class="cal-g">' + esc(grams) + '</span>' + macroLine(x) +
      '</span>' +
      '<span class="cal-kcal">' + num(x.value) + ' kcal</span>' +
      '<button class="cal-mini" data-copy="' + esc(e.id) + '" title="复制到其他日期" aria-label="复制这一笔">⧉</button>' +
      '<button class="cal-del" data-del="' + esc(e.id) + '" title="删除" aria-label="删除这一笔">×</button>' +
      '</div>';
  }

  function mealSectionHTML(meal, entries, analysis) {
    var sum = 0;
    entries.forEach(function (e) { sum += e.extra.value; });
    return '<section class="cal-meal" data-meal-section="' + esc(meal) + '">' +
      '<div class="cal-meal-h">' +
        '<div><b>' + esc(meal) + '</b><span>' + entries.length + ' 笔 · ' + num(sum) + ' kcal</span></div>' +
        '<div class="cal-meal-actions">' +
          '<button class="cal-text-btn" data-add-meal="' + esc(meal) + '">＋记一笔</button>' +
          '<button class="cal-text-btn" data-copy-meal="' + esc(meal) + '">复制</button>' +
          '<button class="cal-text-btn" data-template-meal="' + esc(meal) + '">存为模板</button>' +
        '</div>' +
      '</div>' +
      '<div class="cal-list">' + entries.map(rowHTML).join('') + '</div>' +
    '</section>';
  }

  function renderToday() {
    var day = selectedKey();
    var rec = N().dayRecord(INDEX, day);
    var entries = rec.entries;
    var analysis = N().analyze(entries, TOOL, N().parseDay(day));
    LAST_ANALYSIS = analysis;
    var isToday = day === todayKey();

    var meals = N().MEALS.filter(function (m) { return analysis.mealEntries[m]; });
    var rows = meals.map(function (m) { return mealSectionHTML(m, analysis.mealEntries[m], analysis); }).join('');
    if (!entries.length) {
      rows = '<div class="cal-empty">这一天还没有记录。<br>直接记热量，或从食物库选择后自动换算。</div>';
    }

    return dateNavHTML() +
      '<div class="cal-today">' +
      N().analysisHTML(entries, TOOL, N().parseDay(day)) +
      '<div class="cal-sec cal-diary">' +
      '<div class="cal-sec-h"><span class="cal-sec-t">' + (isToday ? '今日明细' : esc(U.dayLabel(N().parseDay(day)))) + '</span>' +
      '<span class="cal-sec-n">' + entries.length + ' 笔 · 可点行修改</span></div>' +
      rows +
      '</div>' +
      '<div class="cal-day-tools">' +
      '<button class="cal-text-btn" data-recipe-day>把这一天存成食谱</button>' +
      '<button class="cal-text-btn" data-export>导出全部 CSV</button>' +
      '</div>' +
      '</div>';
  }

  /* ---------------- 本周 ---------------- */

  function renderWeek() {
    var anchor = WEEK_ANCHOR || todayKey();
    var report = N().weekReport(INDEX, TOOL, anchor, todayKey());
    WEEK_ANCHOR = report.start;
    var prev = N().previousWeekReport(INDEX, TOOL, report, todayKey());
    var tgt = report.target;
    var r = report.range;
    var max = tgt;
    report.days.concat(prev.days).forEach(function (d) { if (d.value > max) max = d.value; });

    var bars = report.days.map(function (d, i) {
      var h = heat(d.value);
      var height = d.future ? 0 : Math.max(d.count ? 3 : 1, Math.round(d.value / max * 100));
      var label = ['一', '二', '三', '四', '五', '六', '日'][i];
      return '<button class="cal-bar-c' + (d.over ? ' over' : '') + (d.under ? ' under' : '') +
        (d.future ? ' future' : '') + '" data-day="' + esc(d.day) + '"' + (d.future ? ' disabled' : '') +
        ' title="' + esc(d.day + ' · ' + num(d.value) + ' kcal · ' + d.count + ' 笔') + '"' +
        ' aria-label="' + esc(d.day + '，' + num(d.value) + ' 千卡，点击查看明细') + '">' +
        '<span class="cal-bar-v">' + (d.count ? num(d.value) : '') + '</span>' +
        '<span class="cal-bar-track"><span class="cal-bar-n" style="height:' + height + '%;background:' + h.color + '"></span></span>' +
        '<span class="cal-bar-l">' + label + '</span>' +
        '</button>';
    }).join('');

    var diff = report.total - prev.total;
    var pct = prev.total ? Math.round(diff / prev.total * 100) : 0;
    var dir = diff > 0 ? 'up' : (diff < 0 ? 'down' : 'flat');
    var arrow = diff > 0 ? '↑' : (diff < 0 ? '↓' : '→');
    var rangeText = (report.start.slice(5).replace('-', '/')) + '–' + report.end.slice(5).replace('-', '/');

    return periodNavHTML('week', { start: report.start, end: report.end, label: rangeText }) +
      '<div class="cal-week">' +
      '<div class="cal-wk-head">' +
      '<div><div class="cal-wk-k">区间总摄入 · 已过 ' + report.elapsedDays + ' 天</div>' +
      '<div class="cal-wk-v">' + num(report.total) + ' <small>kcal</small></div></div>' +
      '<div class="cal-delta ' + dir + '">' + arrow + ' ' + (prev.total ? Math.abs(pct) + '%' : '—') +
      '<span class="cal-delta-s">对比上周同 ' + report.elapsedDays + ' 天 · ' + num(prev.total) + ' kcal</span></div>' +
      '</div>' +
      '<div class="cal-wk-bars">' + bars + '</div>' +
      '<div class="cal-wk-stats">' +
      '<div class="cal-wk-stat"><b>' + num(report.avg) + '</b><span>日均 kcal（按已过天数）</span></div>' +
      '<div class="cal-wk-stat"><b>' + report.hitDays + '/' + report.elapsedDays + '</b><span>达标天数</span></div>' +
      '<div class="cal-wk-stat"><b>' + report.recordedDays + '/' + report.elapsedDays + '</b><span>有记录</span></div>' +
      '</div>' +
      '<p class="cal-tip">有记录的日子平均 ' + num(report.recordedAvg) + ' kcal；达标区间 ' +
      num(Math.round(tgt * r.lo)) + '–' + num(Math.round(tgt * r.hi)) +
      ' kcal。点柱子查看、修改或补记那一天；未记录不等于 0 摄入。</p>' +
      '</div>';
  }

  /* ---------------- 本月 ---------------- */

  function renderMonth() {
    var anchor = MONTH_ANCHOR || todayKey();
    var report = N().monthReport(INDEX, TOOL, anchor, todayKey());
    MONTH_ANCHOR = report.start;
    var tgt = report.target;
    var r = report.range;
    var days = report.days;
    var max = 0;
    days.forEach(function (d) { if (d.value > max) max = d.value; });

    var first = days[0].date;
    var lead = (first.getDay() + 6) % 7;
    var cells = '';
    for (var i = 0; i < lead; i++) cells += '<span class="cal-cell blank"></span>';
    days.forEach(function (d) {
      var h = heat(d.value);
      var ratio = max ? d.value / max : 0;
      var bg = d.value ? rgba(h.color, 0.22 + ratio * 0.66) : 'var(--line)';
      var dayNum = Number(d.day.slice(-2));
      cells += '<button class="cal-cell' + (d.day === todayKey() ? ' today' : '') +
        (d.value ? '' : ' empty') + (d.future ? ' future' : '') + '" data-day="' + esc(d.day) + '"' +
        (d.future ? ' disabled' : '') + ' style="background:' + bg + '" title="' +
        esc(d.day + ' ' + num(d.value) + ' kcal' + (d.future ? ' · 未来日期' : '')) + '"' +
        ' aria-label="' + esc(d.day + '，' + num(d.value) + ' 千卡') + '"><span>' + dayNum + '</span></button>';
    });

    var W = 560, H = 150, PD = 24;
    var maxY = Math.max(max, tgt) * 1.12 || 2000;
    function x(i) { return PD + (W - PD * 2) * (days.length > 1 ? i / (days.length - 1) : 0.5); }
    function y(v) { return H - PD - (H - PD * 2) * (v / maxY); }
    var todayIdx = days.map(function (d) { return d.day; }).indexOf(todayKey());
    var lastIdx = todayIdx >= 0 ? todayIdx : days.length - 1;
    var segs = [], cur = [], points = [];
    for (var j = 0; j <= lastIdx; j++) {
      var dd = days[j];
      if (!dd.count) { if (cur.length) { segs.push(cur); cur = []; } continue; }
      var px = x(j), py = y(dd.value);
      cur.push(px.toFixed(1) + ' ' + py.toFixed(1));
      points.push('<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="3" class="cal-trend-point"><title>' +
        esc(dd.day + ' ' + num(dd.value) + ' kcal') + '</title></circle>');
    }
    if (cur.length) segs.push(cur);
    var path = segs.map(function (s) { return 'M' + s.join(' L'); }).join(' ');

    return periodNavHTML('month', report) +
      '<div class="cal-month">' +
      '<div class="cal-wk-stats cal-month-stats">' +
      '<div class="cal-wk-stat"><b>' + num(report.avg) + '</b><span>日均 kcal（已过 ' + report.elapsedDays + ' 天）</span></div>' +
      '<div class="cal-wk-stat"><b>' + report.hitDays + '/' + report.elapsedDays + '</b><span>达标天数</span></div>' +
      '<div class="cal-wk-stat"><b>' + report.recordedDays + '/' + report.elapsedDays + '</b><span>记录天数</span></div>' +
      '</div>' +
      '<div class="cal-heat">' +
      '<div class="cal-heat-h"><span>本月日历</span><span>颜色越深摄入越多；空格不是 0</span></div>' +
      '<div class="cal-week-row">' + ['一', '二', '三', '四', '五', '六', '日'].map(function (x2) {
        return '<span class="cal-wl">' + x2 + '</span>';
      }).join('') + '</div>' +
      '<div class="cal-cells">' + cells + '</div>' +
      '</div>' +
      '<div class="cal-trend">' +
      '<div class="cal-heat-h"><span>月度趋势</span><span>虚线是目标 ' + num(tgt) + '；无记录处断线</span></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" class="cal-trend-svg" role="img" aria-label="月度热量趋势，未记录的日期断开">' +
      '<line x1="' + PD + '" y1="' + y(tgt).toFixed(1) + '" x2="' + (W - PD) + '" y2="' + y(tgt).toFixed(1) +
        '" class="cal-trend-goal"/>' +
      '<path d="' + path + '" class="cal-trend-line"/>' + points.join('') +
      (todayIdx >= 0 && days[todayIdx].count ? '<circle cx="' + x(todayIdx).toFixed(1) + '" cy="' + y(days[todayIdx].value).toFixed(1) +
        '" r="4.5" class="cal-trend-now"/>' : '') +
      '</svg>' +
      '<p class="cal-tip">有记录的日子平均 ' + num(report.recordedAvg) + ' kcal；达标区间 ' +
      num(Math.round(tgt * r.lo)) + '–' + num(Math.round(tgt * r.hi)) + ' kcal。</p>' +
      '</div>' +
      '</div>';
  }

  /* ---------------- 写入 ---------------- */

  function eventCode() {
    return TOOL.code || App.Store.getSettings().lastCode;
  }

  function addOne(data) {
    return App.Store.addEvent({
      code: eventCode(), kind: 'sample', toolId: TOOL.id, durationS: 0,
      title: data.title, startedAt: data.startedAt, note: data.note || '',
      extra: data.extra
    });
  }

  function validateMacroInput(root, prefix) {
    var keys = ['protein', 'fat', 'carbs', 'fiber'];
    var out = {};
    for (var i = 0; i < keys.length; i++) {
      var input = root.querySelector('#' + prefix + '-' + keys[i]);
      if (!input) { out[keys[i]] = null; continue; }
      var raw = input.value.trim();
      if (raw === '') { out[keys[i]] = null; continue; }
      var n = Number(raw);
      if (!isFinite(n) || n < 0 || n > 1000) throw new Error('营养素要填 0–1000 之间的数字，留空表示不知道');
      out[keys[i]] = Math.round(n * 10) / 10;
    }
    return out;
  }

  function macroFieldsHTML(prefix, values, open) {
    values = values || {};
    var keys = [['protein', '蛋白质 g'], ['fat', '脂肪 g'], ['carbs', '碳水 g'], ['fiber', '膳食纤维 g']];
    var any = keys.some(function (k) { return typeof values[k[0]] === 'number'; });
    return '<details class="cal-advanced"' + (open || any ? ' open' : '') + '>' +
      '<summary>营养素与备注（可选）</summary>' +
      '<div class="cal-macro-grid">' + keys.map(function (k) {
        var v = values[k[0]];
        return '<label><span>' + k[1] + '</span><input class="field" id="' + prefix + '-' + k[0] +
          '" type="number" inputmode="decimal" min="0" max="1000" step="0.1" value="' +
          (typeof v === 'number' ? v : '') + '" placeholder="不知道就留空"></label>';
      }).join('') + '</div></details>';
  }

  function mealSelectHTML(id, selected) {
    return '<div class="modal-field"><label class="field-label" for="' + id + '">餐次</label>' +
      '<select class="field" id="' + id + '">' + N().MEALS.map(function (m) {
        return '<option value="' + m + '"' + (m === selected ? ' selected' : '') + '>' + m + '</option>';
      }).join('') + '</select></div>';
  }

  function dateFieldHTML(id, value) {
    return '<div class="modal-field"><label class="field-label" for="' + id + '">日期</label>' +
      '<input class="field" id="' + id + '" type="date" max="' + todayKey() + '" value="' + esc(value) + '"></div>';
  }

  function confirmIfHuge(kcal, errEl, armed) {
    var tgt = target();
    if (kcal < 1500 && kcal <= tgt * 0.75) return true;
    if (armed.yes) return true;
    armed.yes = true;
    errEl.textContent = '这一笔 ' + num(kcal) + ' kcal：' + N().equivalence(kcal, tgt) +
      '。确认不是手滑，就再点一次「记下」。';
    return false;
  }

  function rememberFood(name) {
    if (!name) return;
    var s = App.Store.getSettings();
    var recent = (s.foodRecent || []).filter(function (x) { return x !== name; });
    recent.unshift(name);
    App.Store.setSettings({ foodRecent: recent.slice(0, 12) });
  }

  function saveExternalFood(food) {
    if (!food || !food.external) return;
    var s = App.Store.getSettings();
    var list = (s.customFoods || []).filter(function (f) {
      return f.name !== food.name && f.offCode !== food.offCode;
    });
    list.unshift({
      id: food.id, name: food.name, per100: food.per100,
      protein: food.protein, fat: food.fat, carbs: food.carbs, fiber: food.fiber,
      sugars: food.sugars, sodiumMg: food.sodiumMg, brands: food.brands,
      quantity: food.quantity, source: food.source, sourceUrl: food.sourceUrl,
      offCode: food.offCode
    });
    try { App.Store.setSettings({ customFoods: list.slice(0, 80) }); } catch (e) { /* 缓存失败不影响记录 */ }
  }

  /** 直接记一笔；seed 也用于复制与食谱预填。 */
  function askAdd(seed, opts) {
    seed = seed || {};
    opts = opts || {};
    var baseExtra = seed.extra || {};
    var date = opts.date || seed.date || selectedKey();
    var meal = opts.meal || seed.meal || baseExtra.meal || N().mealByTime(new Date());
    var name = seed.name || '';
    var kcal = seed.kcal != null ? seed.kcal : '';
    U.openModal(
      '<h2>记一笔</h2>' +
      '<p class="sub">只填名称和热量也可以；营养素留空表示未知，不会被当成 0。</p>' +
      '<div class="modal-field"><label class="field-label" for="cal-name">吃了什么</label>' +
      '<input class="field" id="cal-name" placeholder="例如：米饭 200g" autocomplete="off" maxlength="40" value="' + esc(name) + '"></div>' +
      '<div class="modal-field"><label class="field-label" for="cal-kcal">热量（kcal）</label>' +
      '<input class="field" id="cal-kcal" type="number" inputmode="numeric" step="10" min="0" max="5000" placeholder="0" value="' + esc(kcal) + '"></div>' +
      '<div class="cal-form-grid">' + dateFieldHTML('cal-date', date) + mealSelectHTML('cal-meal', meal) + '</div>' +
      macroFieldsHTML('cal', baseExtra, false) +
      '<div class="bd-err" id="cal-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="cal-cancel">算了</button>' +
      '<button class="btn primary" id="cal-ok">记下</button></div>',
      function (root) {
        var nameEl = root.querySelector('#cal-name');
        var kcalEl = root.querySelector('#cal-kcal');
        var errEl = root.querySelector('#cal-err');
        var armed = { yes: false };
        nameEl.focus();
        if (name) nameEl.select();
        kcalEl.addEventListener('input', function () { armed.yes = false; });

        function save() {
          var nm = nameEl.value.trim();
          var value = Number(kcalEl.value);
          var day = root.querySelector('#cal-date').value;
          if (!nm) { errEl.textContent = '写一下吃了什么'; nameEl.focus(); return; }
          if (kcalEl.value === '' || !isFinite(value) || value < 0) { errEl.textContent = '填一个不小于 0 的热量'; kcalEl.focus(); return; }
          if (value > 5000) { errEl.textContent = '单笔超过 5000 kcal；如果是一整顿/一天，请拆成几笔'; return; }
          if (!day || day > todayKey()) { errEl.textContent = '日期不能晚于今天'; return; }
          var macros;
          try { macros = validateMacroInput(root, 'cal'); } catch (e) { errEl.textContent = e.message; return; }
          if (!confirmIfHuge(value, errEl, armed)) return;
          try {
            var extra = N().duplicateEventExtra({ extra: baseExtra });
            extra.value = value;
            extra.unit = P().unit || 'kcal';
            extra.name = nm;
            extra.meal = root.querySelector('#cal-meal').value;
            extra.date = day;
            extra.protein = macros.protein;
            extra.fat = macros.fat;
            extra.carbs = macros.carbs;
            extra.fiber = macros.fiber;
            if (!extra.source) extra.source = 'manual';
            if (extra.estimate == null) extra.estimate = true;
            addOne({
              title: nm, startedAt: dateAt(day, seed.startedAt), extra: extra
            });
            rememberFood(seed.foodName || nm);
            SELECTED_DAY = day;
            U.closeModal();
            render();
            U.toast('记下了 · ' + num(value) + ' kcal');
          } catch (e) { errEl.textContent = e.message; armed.yes = false; }
        }

        root.querySelector('#cal-ok').addEventListener('click', save);
        root.querySelector('#cal-cancel').addEventListener('click', U.closeModal);
        kcalEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        nameEl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); kcalEl.focus(); }
        });
      }
    );
  }

  /* ---------------- 食物库 ---------------- */

  function toggleFoodFavorite(name) {
    var s = App.Store.getSettings();
    var list = (s.foodFavorites || []).slice();
    var idx = list.indexOf(name);
    if (idx >= 0) list.splice(idx, 1); else list.unshift(name);
    App.Store.setSettings({ foodFavorites: list.slice(0, 40) });
  }

  function askCustomFood(opts) {
    U.openModal(
      '<h2>自定义食物</h2><p class="sub">按每 100g 填写；保存后可搜索、收藏并用于食谱。</p>' +
      '<div class="hb-plan-form"><label><span>名称</span><input class="field" id="cf-name" maxlength="40" placeholder="例如：自制饭团"></label>' +
      '<label><span>热量 kcal/100g</span><input class="field" id="cf-kcal" type="number" min="0" max="1000" step="1"></label>' +
      '<label><span>蛋白质 g</span><input class="field" id="cf-p" type="number" min="0" max="100" step="0.1"></label>' +
      '<label><span>脂肪 g</span><input class="field" id="cf-f" type="number" min="0" max="100" step="0.1"></label>' +
      '<label><span>碳水 g</span><input class="field" id="cf-c" type="number" min="0" max="100" step="0.1"></label>' +
      '<label><span>膳食纤维 g</span><input class="field" id="cf-d" type="number" min="0" max="100" step="0.1"></label></div>' +
      '<div class="bd-err" id="cf-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="cf-cancel">取消</button><button class="btn primary" id="cf-save">保存</button></div>',
      function (root) {
        root.querySelector('#cf-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#cf-save').addEventListener('click', function () {
          var nm = root.querySelector('#cf-name').value.trim();
          var kcal = Number(root.querySelector('#cf-kcal').value);
          if (!nm || root.querySelector('#cf-kcal').value === '' || !isFinite(kcal) || kcal < 0 || kcal > 1000) {
            root.querySelector('#cf-err').textContent = '名称和 0–1000 的每 100g 热量必须填写';
            return;
          }
          function optional(sel) {
            var input = root.querySelector(sel), v = input.value;
            if (v === '') return null;
            var n = Number(v);
            return isFinite(n) && n >= 0 && n <= 100 ? n : NaN;
          }
          var p = optional('#cf-p'), f = optional('#cf-f'), c = optional('#cf-c'), d = optional('#cf-d');
          if ([p, f, c, d].some(function (v) { return v !== v; })) {
            root.querySelector('#cf-err').textContent = '营养素要填 0–100 的数字，或留空';
            return;
          }
          var s = App.Store.getSettings();
          var list = (s.customFoods || []).filter(function (x) { return x.name !== nm; });
          list.unshift({ id: uid('food'), name: nm, per100: kcal, protein: p, fat: f, carbs: c, fiber: d, source: '自定义' });
          App.Store.setSettings({ customFoods: list.slice(0, 80) });
          U.closeModal();
          U.toast('自定义食物已保存');
          askFood(opts);
        });
      }
    );
  }

  function askFood(opts) {
    if (!N()) { U.toast('食物库模块未加载'); return; }
    opts = opts || {};
    var allFoods = N().foods();
    var total = allFoods.length;
    var counts = {};
    allFoods.forEach(function (f) { var g = f.group || '其他'; counts[g] = (counts[g] || 0) + 1; });
    var groups = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    var groupHTML = '<button class="cal-food-group active" data-food-group="全部">全部 <em>' + total + '</em></button>' +
      groups.map(function (g) {
        return '<button class="cal-food-group" data-food-group="' + esc(g) + '">' +
          esc(g.replace(/及其制品|类/g, '')) + ' <em>' + counts[g] + '</em></button>';
      }).join('');

    U.openModal(
      '<div class="nx-food">' +
      '<header class="nx-food-head"><div><span class="nx-eyebrow">FOOD DATABASE</span><h2>从食物库选</h2>' +
      '<p><b>' + total + '</b> 条中国食物成分参考数据 · ' + groups.length + ' 个大类 · 每 100g 自动换算</p></div>' +
      '<button class="nx-btn ghost" id="cal-food-source">数据与来源</button></header>' +
      '<div class="cal-source-tabs nx-food-tabs" role="tablist">' +
        '<button class="active" data-food-source="local" role="tab" aria-selected="true">本地食物库</button>' +
        '<button data-food-source="online" role="tab" aria-selected="false">联网查包装食品</button>' +
      '</div>' +
      '<div class="nx-food-body">' +
      '<div class="nx-food-pane" id="cal-local-pane">' +
      '<div class="nx-food-searchrow"><input class="field" id="cal-q" placeholder="搜索：米饭、鸡胸、土豆、豆腐…" autocomplete="off">' +
      '<button class="nx-btn ghost" id="cal-custom">＋ 自定义</button></div>' +
      '<p class="nx-food-hint">支持空格多关键词、常见别名和食物编码；收藏与最近食物排在前面。</p>' +
      '<div class="cal-quick-foods" id="cal-quick-foods"></div>' +
      '<div class="cal-food-groups" id="cal-food-groups">' + groupHTML + '</div>' +
      '<div class="cal-food-result" id="cal-food-result"></div>' +
      '<div class="cal-food-result" id="cal-search-hint">试试「鸡胸 蛋白」「红薯」「番茄」；搜不到时可联网查包装食品。</div>' +
      '<div class="cal-foods" id="cal-foods"></div>' +
      '</div>' +
      '<div class="nx-food-pane" id="cal-online-pane" hidden>' +
      '<p class="nx-food-hint">主动查询 Open Food Facts；查询词会发送到该服务，不会上传饮食日记。包装营养可能缺失，请以标签为准。</p>' +
      '<div class="nx-food-searchrow"><input class="field" id="cal-off-q" placeholder="商品名/品牌，例如：无糖酸奶、燕麦奶" autocomplete="off">' +
      '<button class="nx-btn primary" id="cal-off-search">查询</button></div>' +
      '<div class="nx-food-searchrow"><input class="field" id="cal-barcode" inputmode="numeric" placeholder="输入包装条码（至少 6 位）" autocomplete="off">' +
      '<button class="nx-btn ghost" id="cal-barcode-go">查条码</button></div>' +
      '<div class="cal-food-result" id="cal-off-status">也可以先输入条码，再点「查条码」。</div>' +
      '<div class="cal-foods" id="cal-off-results"></div>' +
      '<p class="nx-food-hint">数据来源：Open Food Facts，数据库按 ODbL 授权；商品图片与具体条目可能另有权利限制。</p>' +
      '</div>' +
      '</div>' +
      '<div class="modal-actions nx-food-actions"><button class="btn ghost" id="cal-fcancel">关闭</button></div></div>',
      function (root) {
        var q = root.querySelector('#cal-q');
        var box = root.querySelector('#cal-foods');
        var quick = root.querySelector('#cal-quick-foods');
        var groupBox = root.querySelector('#cal-food-groups');
        var result = root.querySelector('#cal-food-result');
        var selectedGroup = '全部';
        var onlineResults = [];

        root.querySelector('#cal-fcancel').addEventListener('click', U.closeModal);
        root.querySelector('#cal-custom').addEventListener('click', function () { U.closeModal(); askCustomFood(opts); });
        root.querySelector('#cal-food-source').addEventListener('click', function () {
          if (App.Guide && App.Guide.openSources) App.Guide.openSources();
        });

        function chooseFood(food) {
          U.closeModal();
          if (!food) return;
          if (opts.onPick) opts.onPick(food);
          else askGrams(food, opts);
        }

        function paintQuick() {
          var fav = N().favoriteFoods();
          var recent = N().recentFoods();
          var seen = {};
          var all = [];
          fav.forEach(function (f) { if (!seen[f.name]) { seen[f.name] = 1; all.push({ f: f, fav: true }); } });
          recent.forEach(function (f) { if (!seen[f.name]) { seen[f.name] = 1; all.push({ f: f, fav: false }); } });
          quick.innerHTML = all.length ? all.slice(0, 14).map(function (x) {
            return '<button class="cal-quick-food" data-f="' + esc(x.f.name) + '">' +
              (x.fav ? '★ ' : '↺ ') + esc(x.f.name) + '</button>';
          }).join('') : '<span class="cal-quick-empty">收藏或记录过的食物会出现在这里</span>';
        }

        function paint() {
          var qv = q.value.trim();
          var base = qv ? N().search(qv, 240) : (selectedGroup === '全部' ? N().common(40) : allFoods);
          var list = base.filter(function (f) {
            return selectedGroup === '全部' || (f.group || '其他') === selectedGroup;
          }).slice(0, 80);
          var favNames = App.Store.getSettings().foodFavorites || [];
          result.textContent = '当前显示 ' + list.length + ' 条' +
            (qv ? ' · 搜索「' + qv + '」' : (selectedGroup === '全部' ? ' · 常用食物' : ' · ' + selectedGroup));
          box.innerHTML = list.map(function (f) {
            var fav = favNames.indexOf(f.name) >= 0;
            return '<div class="cal-food-row">' +
              '<button class="cal-food" data-f="' + esc(f.name) + '">' +
                '<span class="cal-food-n">' + esc(f.name) + '<small class="cal-food-g">' +
                  esc(f.group || (f.custom ? '自定义' : '')) + (f.code ? ' · ' + esc(f.code) : '') +
                '</small></span>' +
                '<span class="cal-food-p">' + num(f.per100) + '<small> kcal/100g</small></span>' +
              '</button>' +
              '<button class="cal-star" data-fav="' + esc(f.name) + '" title="收藏" aria-label="' +
                (fav ? '取消收藏' : '收藏') + '">' + (fav ? '★' : '☆') + '</button>' +
            '</div>';
          }).join('') || '<div class="cal-empty">没有匹配的食物。换关键词，或用「自定义食物」；也可以联网查包装食品。</div>';
        }

        q.addEventListener('input', paint);
        groupBox.addEventListener('click', function (e) {
          var b = e.target.closest('[data-food-group]'); if (!b) return;
          selectedGroup = b.getAttribute('data-food-group');
          [].forEach.call(groupBox.querySelectorAll('[data-food-group]'), function (x) {
            x.classList.toggle('active', x === b);
          });
          paint();
        });
        quick.addEventListener('click', function (e) {
          var b = e.target.closest('.cal-quick-food'); if (!b) return;
          q.value = b.getAttribute('data-f');
          selectedGroup = '全部';
          [].forEach.call(groupBox.querySelectorAll('[data-food-group]'), function (x) {
            x.classList.toggle('active', x.getAttribute('data-food-group') === '全部');
          });
          paint();
        });
        box.addEventListener('click', function (e) {
          var star = e.target.closest('[data-fav]');
          if (star) {
            toggleFoodFavorite(star.getAttribute('data-fav'));
            paint(); paintQuick(); return;
          }
          var b = e.target.closest('.cal-food');
          if (!b) return;
          chooseFood(N().findByName(b.getAttribute('data-f')));
        });

        var localPane = root.querySelector('#cal-local-pane');
        var onlinePane = root.querySelector('#cal-online-pane');
        root.querySelectorAll('[data-food-source]').forEach(function (b) {
          b.addEventListener('click', function () {
            var online = b.getAttribute('data-food-source') === 'online';
            localPane.hidden = online;
            onlinePane.hidden = !online;
            root.querySelectorAll('[data-food-source]').forEach(function (x) {
              var on = x === b;
              x.classList.toggle('active', on);
              x.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            if (online) root.querySelector('#cal-off-q').focus(); else q.focus();
          });
        });

        var offStatus = root.querySelector('#cal-off-status');
        var offBox = root.querySelector('#cal-off-results');
        function paintOff() {
          offBox.innerHTML = onlineResults.map(function (f, i) {
            return '<div class="cal-food-row"><button class="cal-food" data-off="' + i + '">' +
              '<span class="cal-food-n">' + esc(f.name) + '<small class="cal-food-g">' +
                esc([f.brands, f.quantity].filter(Boolean).join(' · ') || 'Open Food Facts') +
              '</small></span><span class="cal-food-p">' + num(f.per100) + '<small> kcal/100g</small></span></button></div>';
          }).join('');
        }
        offBox.addEventListener('click', function (e) {
          var b = e.target.closest('[data-off]'); if (!b) return;
          chooseFood(onlineResults[Number(b.getAttribute('data-off'))]);
        });
        function runOff(promise, emptyText) {
          offStatus.textContent = '正在查询…';
          offBox.innerHTML = '';
          promise.then(function (list) {
            onlineResults = list;
            paintOff();
            offStatus.textContent = list.length ? '找到 ' + list.length + ' 条；选择后请核对份量与营养标签。' : emptyText;
          }).catch(function (err) {
            onlineResults = [];
            offStatus.textContent = err.message || '查询失败，请稍后重试';
          });
        }
        root.querySelector('#cal-off-search').addEventListener('click', function () {
          var query = root.querySelector('#cal-off-q').value.trim();
          if (!query) { offStatus.textContent = '先输入商品名或品牌'; return; }
          runOff(N().searchOpenFoodFacts(query, 24), '没有找到带热量数据的商品，可换品牌名或改用自定义食物。');
        });
        root.querySelector('#cal-off-q').addEventListener('keydown', function (e) {
          if (e.key === 'Enter') root.querySelector('#cal-off-search').click();
        });
        root.querySelector('#cal-barcode-go').addEventListener('click', function () {
          var code = root.querySelector('#cal-barcode').value.trim();
          runOff(N().lookupOpenFoodFacts(code), '没有找到这个条码。');
        });
        root.querySelector('#cal-barcode').addEventListener('keydown', function (e) {
          if (e.key === 'Enter') root.querySelector('#cal-barcode-go').click();
        });

        paintQuick();
        paint();
        setTimeout(function () { q.focus(); }, 40);
      }
    );
  }

  /** 克数 → 热量与营养素；pickOnly 用于食谱编辑器，不直接写事件。 */
  function askGrams(food, opts) {
    opts = opts || {};
    var name = food.name;
    var servings = N().servingsFor(food);
    var initialGrams = opts.grams != null ? opts.grams : 100;
    var meal = opts.meal || N().mealByTime(new Date());
    var date = opts.date || selectedKey();
    var ediblePct = Number(food.edible) > 0 && Number(food.edible) < 100 ? Number(food.edible) : 100;
    U.openModal(
      '<h2>' + esc(name) + '</h2>' +
      '<p class="sub">每 100g 可食部：' + num(food.per100) + ' kcal' +
      (food.protein != null ? ' · 蛋白质 ' + num(food.protein) + 'g' : '') +
      (food.fat != null ? ' · 脂肪 ' + num(food.fat) + 'g' : '') +
      (food.carbs != null ? ' · 碳水 ' + num(food.carbs) + 'g' : '') + '。' +
      (sourceHref(food) ? ' <a href="' + sourceHref(food) + '" target="_blank" rel="noopener noreferrer">查看数据来源</a>' : '') + '</p>' +
      '<div class="cal-serving-presets">' + servings.map(function (s) {
        return '<button type="button" class="cal-serving" data-grams="' + s.grams + '">' +
          esc(s.name) + ' ' + s.grams + 'g</button>';
      }).join('') + '</div>' +
      '<div class="modal-field"><label class="field-label" for="cal-g">克数</label>' +
      '<input class="field" id="cal-g" type="number" inputmode="decimal" step="10" min="0" max="5000" value="' + initialGrams + '"></div>' +
      (ediblePct < 100 ? '<div class="modal-field"><label class="field-label" for="cal-basis">称重基准</label>' +
        '<select class="field" id="cal-basis"><option value="edible">可食部重量（已去掉骨/皮等）</option>' +
        '<option value="raw">购买/毛重（可食部约 ' + ediblePct + '%）</option></select></div>' : '') +
      '<div class="cal-form-grid">' + dateFieldHTML('cal-gdate', date) + mealSelectHTML('cal-gmeal', meal) + '</div>' +
      '<div class="cal-preview">≈ <b id="cal-pv">' + num(food.per100) + '</b> kcal<span id="cal-pvm"></span>' +
      '<small id="cal-edible-note"></small></div>' +
      '<div class="bd-err" id="cal-gerr"></div>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="cal-gcancel">算了</button>' +
      '<button class="btn primary" id="cal-gok">' + (opts.pickOnly ? '加入食谱' : '记下') + '</button></div>',
      function (root) {
        var gEl = root.querySelector('#cal-g');
        var pv = root.querySelector('#cal-pv');
        var pvm = root.querySelector('#cal-pvm');
        var errEl = root.querySelector('#cal-gerr');
        var armed = { yes: false };
        var basisEl = root.querySelector('#cal-basis');
        gEl.focus(); gEl.select();

        function calc() {
          var g = Number(gEl.value);
          if (gEl.value === '' || !isFinite(g) || g < 0) return null;
          return N().scaleFood(food, g, basisEl ? basisEl.value : 'edible');
        }

        function paint() {
          var portion = calc();
          if (!portion) { pv.textContent = '—'; pvm.textContent = ''; return; }
          pv.textContent = portion.kcal;
          var parts = [];
          if (portion.protein != null) parts.push('蛋白质 ' + portion.protein + 'g');
          if (portion.fat != null) parts.push('脂肪 ' + portion.fat + 'g');
          if (portion.carbs != null) parts.push('碳水 ' + portion.carbs + 'g');
          pvm.textContent = parts.length ? ' · ' + parts.join(' · ') : ' · 营养素未知';
          var note = root.querySelector('#cal-edible-note');
          if (note) note.textContent = basisEl && basisEl.value === 'raw' && ediblePct < 100 ?
            '毛重 ' + portion.grams + 'g × 可食部 ' + ediblePct + '%，按 ' + Math.round(portion.grams * ediblePct / 100) + 'g 可食部计算' : '';
          armed.yes = false;
        }

        gEl.addEventListener('input', paint);
        if (basisEl) basisEl.addEventListener('change', paint);
        root.querySelectorAll('[data-grams]').forEach(function (b) {
          b.addEventListener('click', function () {
            gEl.value = b.getAttribute('data-grams');
            paint(); gEl.focus();
          });
        });

        function save() {
          var g = Number(gEl.value);
          var portion = calc();
          if (gEl.value === '' || !isFinite(g) || g <= 0 || !portion) { errEl.textContent = '填一个大于 0 的克数'; return; }
          if (g > 5000) { errEl.textContent = '这一份超过 5000g，请确认克数或拆分记录'; return; }
          var day = root.querySelector('#cal-gdate').value;
          if (!opts.pickOnly && (!day || day > todayKey())) { errEl.textContent = '日期不能晚于今天'; return; }
          if (portion.kcal > 5000) { errEl.textContent = '这一份超过 5000 kcal，请拆分或核对份量'; return; }
          if (!opts.pickOnly && !confirmIfHuge(portion.kcal, errEl, armed)) return;

          var extra = {
            value: portion.kcal, unit: P().unit || 'kcal', name: name, grams: g,
            edibleBasis: basisEl ? basisEl.value : 'edible', ediblePct: portion.ediblePct,
            meal: root.querySelector('#cal-gmeal').value,
            protein: portion.protein, fat: portion.fat, carbs: portion.carbs, fiber: portion.fiber,
            source: food.source || 'food-db', sourceCode: food.code || null,
            sourceUrl: food.sourceUrl || null, estimate: false
          };
          if (opts.pickOnly) {
            U.closeModal();
            if (opts.onPortion) opts.onPortion({ name: name, grams: g, extra: extra });
            return;
          }
          try {
            addOne({ title: name + ' ' + g + 'g', startedAt: dateAt(day), extra: extra });
            rememberFood(name);
            saveExternalFood(food);
            SELECTED_DAY = day;
            U.closeModal(); render();
            U.toast('记下了 · ' + num(portion.kcal) + ' kcal');
          } catch (e) { errEl.textContent = e.message; armed.yes = false; }
        }

        root.querySelector('#cal-gok').addEventListener('click', save);
        root.querySelector('#cal-gcancel').addEventListener('click', U.closeModal);
        gEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        paint();
      }
    );
  }

  /* ---------------- 编辑 / 复制 ---------------- */

  function findEvent(id) {
    var list = allEvents();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function askEdit(id) {
    var ev = findEvent(id);
    if (!ev) return;
    var x = ev.extra || {};
    var name = eventName(ev);
    var d = new Date(ev.startedAt);
    var date = U.dayKey(d);
    var time = U.pad(d.getHours()) + ':' + U.pad(d.getMinutes());
    U.openModal(
      '<h2>改这一笔</h2><p class="sub">' + esc(U.whenText(ev.startedAt)) + ' · 修改不会改变原始创建时间</p>' +
      '<div class="modal-field"><label class="field-label" for="ce-name">吃了什么</label>' +
      '<input class="field" id="ce-name" maxlength="40" value="' + esc(name) + '"></div>' +
      '<div class="modal-field"><label class="field-label" for="ce-kcal">热量（kcal）</label>' +
      '<input class="field" id="ce-kcal" type="number" inputmode="numeric" step="10" min="0" max="5000" value="' + esc(x.value) + '"></div>' +
      '<div class="cal-form-grid">' + dateFieldHTML('ce-date', date) +
        '<div class="modal-field"><label class="field-label" for="ce-time">时间</label>' +
        '<input class="field" id="ce-time" type="time" value="' + time + '"></div></div>' +
      mealSelectHTML('ce-meal', eventMeal(ev)) +
      macroFieldsHTML('ce', x, false) +
      '<div class="bd-err" id="ce-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="ce-cancel">算了</button>' +
      '<button class="btn primary" id="ce-ok">改好</button></div>',
      function (root) {
        var nameEl = root.querySelector('#ce-name');
        var kcalEl = root.querySelector('#ce-kcal');
        var errEl = root.querySelector('#ce-err');
        nameEl.focus(); nameEl.select();

        function save() {
          var nm = nameEl.value.trim();
          var value = Number(kcalEl.value);
          var day = root.querySelector('#ce-date').value;
          var tm = root.querySelector('#ce-time').value || time;
          if (!nm) { errEl.textContent = '名字不能空'; return; }
          if (kcalEl.value === '' || !isFinite(value) || value < 0 || value > 5000) { errEl.textContent = '热量要在 0–5000 之间'; return; }
          if (!day || day > todayKey() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(tm)) { errEl.textContent = '检查日期和时间；日期不能晚于今天'; return; }
          var macros;
          try { macros = validateMacroInput(root, 'ce'); } catch (e) { errEl.textContent = e.message; return; }
          try {
            var extra = copyPlain(x);
            extra.value = value;
            extra.name = nm;
            extra.meal = root.querySelector('#ce-meal').value;
            extra.protein = macros.protein;
            extra.fat = macros.fat;
            extra.carbs = macros.carbs;
            extra.fiber = macros.fiber;
            extra.editedAt = new Date().toISOString();
            var started = N().parseDay(day);
            var parts = tm.split(':');
            started.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
            App.Store.updateEvent(id, { title: nm, startedAt: started.toISOString(), extra: extra });
            SELECTED_DAY = day;
            U.closeModal(); render(); U.toast('改好了');
          } catch (e) { errEl.textContent = e.message; }
        }

        root.querySelector('#ce-ok').addEventListener('click', save);
        root.querySelector('#ce-cancel').addEventListener('click', U.closeModal);
        kcalEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
      }
    );
  }

  function askCopyEntries(entries) {
    entries = (entries || []).filter(Boolean);
    if (!entries.length) return;
    var sum = entries.reduce(function (n, e) { return n + e.extra.value; }, 0);
    U.openModal(
      '<h2>复制 ' + entries.length + ' 笔</h2><p class="sub">合计 ' + num(sum) +
      ' kcal；营养快照与数据来源会一起复制，可再改日期和餐次。</p>' +
      '<div class="cal-form-grid">' + dateFieldHTML('cc-date', selectedKey()) +
      mealSelectHTML('cc-meal', eventMeal(entries[0])) + '</div>' +
      '<div class="bd-err" id="cc-copy-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="cc-copy-cancel">取消</button>' +
      '<button class="btn primary" id="cc-copy-ok">复制过去</button></div>',
      function (root) {
        root.querySelector('#cc-copy-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#cc-copy-ok').addEventListener('click', function () {
          var day = root.querySelector('#cc-date').value;
          var meal = root.querySelector('#cc-meal').value;
          var err = root.querySelector('#cc-copy-err');
          if (!day || day > todayKey()) { err.textContent = '目标日期不能晚于今天'; return; }
          try {
            var check = App.Store.checkDay ? App.Store.checkDay(TOOL, sum, dateAt(day)) : null;
            if (check) throw new Error(check);
            entries.forEach(function (e) {
              addOne({
                title: e.title || eventName(e), startedAt: dateAt(day, e.startedAt),
                extra: N().duplicateEventExtra(e, { meal: meal, copiedFrom: e.id })
              });
            });
            SELECTED_DAY = day;
            U.closeModal(); render(); U.toast('已复制 ' + entries.length + ' 笔');
          } catch (e) { err.textContent = e.message; }
        });
      }
    );
  }

  /* ---------------- 餐次模板与食谱 ---------------- */

  function saveSettingsList(key, list) {
    var patch = {};
    patch[key] = list;
    App.Store.setSettings(patch);
  }

  function askSaveMealTemplate(meal) {
    var entries = (LAST_ANALYSIS && LAST_ANALYSIS.mealEntries[meal]) || [];
    if (!entries.length) { U.toast('这个餐次还没有记录'); return; }
    U.openModal(
      '<h2>存为餐次模板</h2><p class="sub">把这一餐的 ' + entries.length + ' 笔连同营养快照保存，下次可一次记入。</p>' +
      '<div class="modal-field"><label class="field-label" for="mt-name">模板名称</label>' +
      '<input class="field" id="mt-name" maxlength="40" value="' + esc(meal + '模板') + '"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="mt-cancel">取消</button>' +
      '<button class="btn primary" id="mt-save">保存模板</button></div>',
      function (root) {
        root.querySelector('#mt-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#mt-save').addEventListener('click', function () {
          var nm = root.querySelector('#mt-name').value.trim();
          if (!nm) { U.toast('给模板起个名字'); return; }
          var list = (App.Store.getSettings().mealTemplates || []).slice();
          list = list.filter(function (t) { return t.name !== nm; });
          list.unshift({
            id: uid('meal'), name: nm, meal: meal, createdAt: new Date().toISOString(),
            items: entries.map(function (e) {
              return { name: eventName(e), grams: e.extra.grams || null, extra: copyPlain(e.extra) };
            })
          });
          saveSettingsList('mealTemplates', list.slice(0, 30));
          U.closeModal(); U.toast('餐次模板已保存');
        });
        setTimeout(function () { root.querySelector('#mt-name').select(); }, 20);
      }
    );
  }

  function applyMealTemplate(template, day, meal) {
    var items = template.items || [];
    var sum = 0;
    items.forEach(function (item) {
      if (item.extra && isFinite(Number(item.extra.value))) sum += Number(item.extra.value);
      else {
        var food = N().findFood(item.ref || item.name);
        if (food) sum += N().scaleFood(food, item.grams || 100).kcal;
      }
    });
    var check = App.Store.checkDay ? App.Store.checkDay(TOOL, sum, dateAt(day)) : null;
    if (check) throw new Error(check);
    var added = 0, missing = [];
    items.forEach(function (item) {
      var extra, title = item.name;
      if (item.extra && isFinite(Number(item.extra.value))) {
        extra = N().duplicateEventExtra({ extra: item.extra }, { meal: meal, templateId: template.id });
      } else {
        var food = N().findFood(item.ref || item.name);
        if (!food) { missing.push(item.name); return; }
        var portion = N().scaleFood(food, item.grams || 100, item.edibleBasis);
        extra = {
          value: portion.kcal, name: food.name, grams: item.grams || 100,
          protein: portion.protein, fat: portion.fat, carbs: portion.carbs, fiber: portion.fiber,
          meal: meal, source: food.source || 'food-db', estimate: false, templateId: template.id
        };
      }
      extra.meal = meal;
      addOne({ title: title, startedAt: dateAt(day), extra: extra });
      added++;
    });
    if (!added) throw new Error('模板里的食物都找不到了，请重新编辑或改用营养快照模板');
    SELECTED_DAY = day;
    U.closeModal(); render();
    U.toast('已记入 ' + added + ' 笔' + (missing.length ? '；' + missing.length + ' 项缺少食物数据' : ''));
  }

  function askApplyMealTemplate(template) {
    U.openModal(
      '<h2>' + esc(template.name) + '</h2><p class="sub">' + template.items.length + ' 笔食物，将分别保留明细。</p>' +
      '<div class="cal-form-grid">' + dateFieldHTML('at-date', selectedKey()) +
      mealSelectHTML('at-meal', template.meal || N().mealByTime(new Date())) + '</div>' +
      '<div class="bd-err" id="at-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="at-cancel">取消</button>' +
      '<button class="btn primary" id="at-ok">全部记入</button></div>',
      function (root) {
        root.querySelector('#at-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#at-ok').addEventListener('click', function () {
          var day = root.querySelector('#at-date').value;
          if (!day || day > todayKey()) { root.querySelector('#at-err').textContent = '日期不能晚于今天'; return; }
          try { applyMealTemplate(template, day, root.querySelector('#at-meal').value); }
          catch (e) { root.querySelector('#at-err').textContent = e.message; }
        });
      }
    );
  }

  function scaledExtra(extra, factor) {
    var out = copyPlain(extra);
    ['value', 'protein', 'fat', 'carbs', 'fiber', 'grams', 'sugars', 'sodiumMg'].forEach(function (k) {
      if (typeof out[k] === 'number' && isFinite(out[k])) out[k] = Math.round(out[k] * factor * 10) / 10;
    });
    return out;
  }

  function askApplyRecipe(recipe) {
    var nutrition = N().recipeNutrition(recipe);
    U.openModal(
      '<h2>' + esc(recipe.name) + '</h2>' +
      '<p class="sub">整份 ' + recipe.servings + ' 份，共 ' + num(nutrition.kcal) +
      ' kcal；每份约 ' + num(nutrition.perServing.kcal) + ' kcal。' +
      (nutrition.missing.length ? ' 有 ' + nutrition.missing.length + ' 项无法计算。' : '') + '</p>' +
      '<div class="cal-form-grid"><div class="modal-field"><label class="field-label" for="ar-eat">吃了几份</label>' +
      '<input class="field" id="ar-eat" type="number" min="0.1" max="20" step="0.5" value="1"></div>' +
      dateFieldHTML('ar-date', selectedKey()) + mealSelectHTML('ar-meal', N().mealByTime(new Date())) + '</div>' +
      '<div class="bd-err" id="ar-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="ar-cancel">取消</button>' +
      '<button class="btn primary" id="ar-ok">记入这一份</button></div>',
      function (root) {
        root.querySelector('#ar-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#ar-ok').addEventListener('click', function () {
          var eaten = Number(root.querySelector('#ar-eat').value);
          var day = root.querySelector('#ar-date').value;
          if (!isFinite(eaten) || eaten <= 0 || eaten > 20) { root.querySelector('#ar-err').textContent = '份数要在 0.1–20 之间'; return; }
          if (!day || day > todayKey()) { root.querySelector('#ar-err').textContent = '日期不能晚于今天'; return; }
          var factor = eaten / Math.max(1, Number(recipe.servings) || 1);
          var extra = scaledExtra({
            value: nutrition.kcal, protein: nutrition.protein, fat: nutrition.fat,
            carbs: nutrition.carbs, fiber: nutrition.fiber, meal: root.querySelector('#ar-meal').value,
            source: 'recipe', recipeId: recipe.id, recipeName: recipe.name, servingsEaten: eaten,
            estimate: false
          }, factor);
          if (extra.value > 5000) { root.querySelector('#ar-err').textContent = '这一份超过 5000 kcal，请减少份数或拆开记录'; return; }
          try {
            addOne({ title: recipe.name, startedAt: dateAt(day), extra: extra });
            SELECTED_DAY = day;
            U.closeModal(); render(); U.toast('食谱已记入');
          } catch (e) { root.querySelector('#ar-err').textContent = e.message; }
        });
      }
    );
  }

  function askRecipeEditor(recipe) {
    var draft = recipe ? JSON.parse(JSON.stringify(recipe)) : { id: uid('recipe'), name: '', servings: 1, items: [] };
    draft.items = Array.isArray(draft.items) ? draft.items : [];
    U.openModal(
      '<h2>' + (recipe ? '编辑食谱' : '新建食谱') + '</h2>' +
      '<p class="sub">按食物克数汇总整份营养；从历史明细加入时会保留当时快照。份数表示整个配方分成几份。</p>' +
      '<div class="cal-form-grid"><div class="modal-field"><label class="field-label" for="rc-name">食谱名称</label>' +
      '<input class="field" id="rc-name" maxlength="40" value="' + esc(draft.name) + '" placeholder="例如：周一早餐组合"></div>' +
      '<div class="modal-field"><label class="field-label" for="rc-servings">整份分几份</label>' +
      '<input class="field" id="rc-servings" type="number" min="1" max="20" step="1" value="' + esc(draft.servings) + '"></div></div>' +
      '<button class="btn ghost sm" id="rc-add-food">＋ 添加食物</button>' +
      '<div class="cal-recipe-items" id="rc-items"></div>' +
      '<div class="cal-preview" id="rc-summary"></div>' +
      '<div class="bd-err" id="rc-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="rc-cancel">取消</button>' +
      '<button class="btn primary" id="rc-save">保存食谱</button></div>',
      function (root) {
        var nameEl = root.querySelector('#rc-name');
        var servingEl = root.querySelector('#rc-servings');
        nameEl.addEventListener('input', function () { draft.name = nameEl.value; });
        servingEl.addEventListener('input', function () { draft.servings = Number(servingEl.value) || 1; paintSummary(); });

        function paintSummary() {
          var n = N().recipeNutrition(draft);
          if (!(Number(draft.servings) >= 1)) { draft.servings = 1; servingEl.value = '1'; }
          root.querySelector('#rc-summary').innerHTML = '整份 <b>' + num(n.kcal) + '</b> kcal · 每份 <b>' +
            num(n.perServing.kcal) + '</b> kcal' +
            (n.missing.length ? '<br><span class="cal-warn">有 ' + n.missing.length + ' 项缺少营养数据：' + esc(n.missing.join('、')) + '</span>' : '');
        }

        function paintItems() {
          var box = root.querySelector('#rc-items');
          box.innerHTML = draft.items.map(function (item, i) {
            var value = item.extra && item.extra.value != null ? item.extra.value : '—';
            return '<div class="cal-recipe-row"><span><b>' + esc(item.name) + '</b><small>' +
              (item.grams ? esc(item.grams + 'g') : '历史明细') + ' · ' + num(value) + ' kcal</small></span>' +
              '<button class="cal-mini" data-remove-item="' + i + '" aria-label="移除">×</button></div>';
          }).join('') || '<div class="cal-empty">还没有食物，点「添加食物」开始。</div>';
          paintSummary();
        }

        root.querySelector('#rc-add-food').addEventListener('click', function () {
          draft.name = nameEl.value;
          draft.servings = Number(servingEl.value) || 1;
          U.closeModal();
          askFood({
            onPick: function (food) {
              askGrams(food, {
                pickOnly: true, grams: 100,
                onPortion: function (portion) {
                  draft.items.push({ name: portion.name, grams: portion.grams, extra: portion.extra });
                  U.closeModal();
                  askRecipeEditor(draft);
                }
              });
            }
          });
        });
        boxClick();
        function boxClick() {
          root.querySelector('#rc-items').addEventListener('click', function (e) {
            var b = e.target.closest('[data-remove-item]');
            if (!b) return;
            draft.items.splice(Number(b.getAttribute('data-remove-item')), 1);
            paintItems();
          });
        }
        root.querySelector('#rc-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#rc-save').addEventListener('click', function () {
          draft.name = nameEl.value.trim();
          draft.servings = Number(servingEl.value);
          if (!draft.name) { root.querySelector('#rc-err').textContent = '给食谱起个名字'; return; }
          if (!isFinite(draft.servings) || draft.servings < 1 || draft.servings > 20) { root.querySelector('#rc-err').textContent = '份数在 1–20 之间'; return; }
          if (!draft.items.length) { root.querySelector('#rc-err').textContent = '至少添加一种食物'; return; }
          var list = (App.Store.getSettings().recipes || []).slice();
          var idx = -1;
          for (var i = 0; i < list.length; i++) if (list[i].id === draft.id) idx = i;
          if (idx >= 0) list[idx] = draft; else list.unshift(draft);
          saveSettingsList('recipes', list.slice(0, 40));
          U.closeModal(); U.toast('食谱已保存');
          askTemplates();
        });
        paintItems();
      }
    );
  }

  function askTemplates() {
    var meals = N().mealTemplates();
    var recipes = N().recipes();
    var mealHTML = meals.map(function (t) {
      return '<div class="cal-template-row"><span><b>' + esc(t.name) + '</b><small>' +
        esc((t.meal || '餐次') + ' · ' + t.items.length + ' 笔') + '</small></span>' +
        '<span class="cal-template-actions"><button class="btn primary sm" data-use-meal-template="' + esc(t.id) + '">记入</button>' +
        '<button class="cal-mini" data-del-meal-template="' + esc(t.id) + '" aria-label="删除模板">×</button></span></div>';
    }).join('');
    var recipeHTML = recipes.map(function (r) {
      var n = N().recipeNutrition(r);
      return '<div class="cal-template-row"><span><b>' + esc(r.name) + '</b><small>' +
        esc(r.items.length + ' 项 · 每份 ' + num(n.perServing.kcal) + ' kcal') + '</small></span>' +
        '<span class="cal-template-actions"><button class="btn primary sm" data-use-recipe="' + esc(r.id) + '">记入</button>' +
        '<button class="btn ghost sm" data-edit-recipe="' + esc(r.id) + '">编辑</button>' +
        '<button class="cal-mini" data-del-recipe="' + esc(r.id) + '" aria-label="删除食谱">×</button></span></div>';
    }).join('');

    U.openModal(
      '<h2>模板与食谱</h2><p class="sub">餐次模板保留每一笔食物；食谱把多种食物合并成一份营养汇总。</p>' +
      '<button class="btn ghost sm" id="cal-new-recipe">＋ 新建食谱</button>' +
      '<h3 class="cal-modal-sub">餐次模板</h3><div class="cal-template-list">' +
      (mealHTML || '<div class="cal-empty">在某天的餐次标题点「存为模板」，以后可一键复制整餐。</div>') + '</div>' +
      '<h3 class="cal-modal-sub">食谱</h3><div class="cal-template-list">' +
      (recipeHTML || '<div class="cal-empty">还没有食谱。可以新建，或把某一天的明细直接存成食谱。</div>') + '</div>' +
      '<div class="modal-actions"><button class="btn ghost" id="tp-close">关闭</button></div>',
      function (root) {
        root.querySelector('#tp-close').addEventListener('click', U.closeModal);
        root.querySelector('#cal-new-recipe').addEventListener('click', function () { U.closeModal(); askRecipeEditor(null); });
        root.addEventListener('click', function (e) {
          var useMeal = e.target.closest('[data-use-meal-template]');
          if (useMeal) {
            var mt = meals.filter(function (t) { return t.id === useMeal.getAttribute('data-use-meal-template'); })[0];
            if (mt) askApplyMealTemplate(mt);
            return;
          }
          var delMeal = e.target.closest('[data-del-meal-template]');
          if (delMeal) {
            saveSettingsList('mealTemplates', meals.filter(function (t) {
              return t.id !== delMeal.getAttribute('data-del-meal-template');
            }));
            U.closeModal(); askTemplates(); return;
          }
          var useRecipe = e.target.closest('[data-use-recipe]');
          if (useRecipe) {
            var r = recipes.filter(function (x) { return x.id === useRecipe.getAttribute('data-use-recipe'); })[0];
            if (r) askApplyRecipe(r);
            return;
          }
          var editRecipe = e.target.closest('[data-edit-recipe]');
          if (editRecipe) {
            var er = recipes.filter(function (x) { return x.id === editRecipe.getAttribute('data-edit-recipe'); })[0];
            if (er) { U.closeModal(); askRecipeEditor(er); }
            return;
          }
          var delRecipe = e.target.closest('[data-del-recipe]');
          if (delRecipe) {
            saveSettingsList('recipes', recipes.filter(function (x) {
              return x.id !== delRecipe.getAttribute('data-del-recipe');
            }));
            U.closeModal(); askTemplates();
          }
        });
      }
    );
  }

  /* ---------------- 目标与高级设置 ---------------- */

  function askConfig() {
    var p = P();
    var info = targetInfo();
    var tgt = info.value;
    var r = N().targetRange(TOOL);
    var mt = N().macroTargets(TOOL, tgt);
    var following = p.personalTarget == null || p.personalTarget === '';
    var presets = [
      { label: '±10%', lo: 0.9, hi: 1.1 },
      { label: '±5%', lo: 0.95, hi: 1.05 },
      { label: '±20%', lo: 0.8, hi: 1.2 },
      { label: '不设上限', lo: 0, hi: 99 }
    ];

    U.openModal(
      '<h2>目标与高级设置</h2><p class="sub">所有项目都是记录参照，不是医嘱。普通记录不需要填写这些高级项。</p>' +
      '<div class="modal-field"><label class="field-label" for="cc-target">每日热量目标（kcal）</label>' +
      '<input class="field" id="cc-target" type="number" inputmode="numeric" step="50" min="1" max="9000" value="' + tgt + '">' +
      '<label class="modal-check"><input type="checkbox" id="cc-follow"' + (following ? ' checked' : '') +
      '> 资料齐全时跟随「我的」中的 TDEE 与目标方向；取消勾选则固定使用上面的数值</label></div>' +
      '<div class="modal-field"><label class="field-label">达标范围（相对目标的倍数）</label>' +
      '<div class="cal-ranges">' + presets.map(function (x) {
        var on = Math.abs(x.lo - r.lo) < 0.001 && Math.abs(x.hi - r.hi) < 0.001;
        return '<button class="cal-range-b' + (on ? ' active' : '') + '" data-lo="' + x.lo + '" data-hi="' + x.hi + '">' +
          esc(x.label) + '</button>';
      }).join('') + '</div>' +
      '<div class="cal-form-grid"><label><span>下限倍数</span><input class="field" id="cc-lo" type="number" min="0" max="5" step="0.05" value="' + r.lo + '"></label>' +
      '<label><span>上限倍数（99 = 不设上限）</span><input class="field" id="cc-hi" type="number" min="0" max="99" step="0.05" value="' + r.hi + '"></label></div>' +
      '<div class="cal-range-now" id="cc-now"></div></div>' +
      '<details class="cal-advanced" open><summary>蛋白质 / 脂肪 / 碳水目标</summary>' +
      '<div class="modal-field"><label class="field-label" for="cc-macro-mode">目标方式</label>' +
      '<select class="field" id="cc-macro-mode"><option value="percent"' + (mt.mode === 'percent' ? ' selected' : '') + '>按供能比例（%）</option>' +
      '<option value="grams"' + (mt.mode === 'grams' ? ' selected' : '') + '>按每日克数</option></select></div>' +
      '<div class="cal-macro-grid" id="cc-macro-fields"></div>' +
      '<div class="modal-field"><label class="field-label" for="cc-fiber">膳食纤维目标（g/天，留空不显示）</label>' +
      '<input class="field" id="cc-fiber" type="number" min="0" max="200" step="1" value="' + esc(p.fiberTarget == null ? '' : p.fiberTarget) + '"></div>' +
      '<p class="cal-tip">默认比例为蛋白 20%、脂肪 30%、碳水 50%，仅作常见记录口径；有疾病或特殊饮食需求请按专业建议设置。</p>' +
      '</details>' +
      '<div class="bd-err" id="cc-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="cc-cancel">算了</button>' +
      '<button class="btn primary" id="cc-ok">保存</button></div>',
      function (root) {
        var tEl = root.querySelector('#cc-target');
        var loEl = root.querySelector('#cc-lo');
        var hiEl = root.querySelector('#cc-hi');
        var followEl = root.querySelector('#cc-follow');
        var nowEl = root.querySelector('#cc-now');
        var modeEl = root.querySelector('#cc-macro-mode');
        var macroBox = root.querySelector('#cc-macro-fields');
        var cur = { lo: r.lo, hi: r.hi };
        var calculatedGrams = N().macroTargets({
          params: { macroMode: 'percent', macroPct: p.macroPct || { protein: 20, fat: 30, carbs: 50 } }
        }, tgt);
        var pctValues = {
          protein: p.macroPct && p.macroPct.protein != null ? p.macroPct.protein : 20,
          fat: p.macroPct && p.macroPct.fat != null ? p.macroPct.fat : 30,
          carbs: p.macroPct && p.macroPct.carbs != null ? p.macroPct.carbs : 50
        };
        var gramValues = {};
        ['protein', 'fat', 'carbs'].forEach(function (key) {
          gramValues[key] = p.macroG && p.macroG[key] != null ? p.macroG[key] : calculatedGrams[key];
        });

        function paintNow() {
          var tv = Number(tEl.value) || 0;
          nowEl.textContent = '对应 ' + num(Math.round(tv * cur.lo)) + '–' + num(Math.round(tv * cur.hi)) + ' kcal';
        }

        function paintMacros() {
          var percent = modeEl.value === 'percent';
          var values = percent ? pctValues : gramValues;
          var labels = { protein: '蛋白质', fat: '脂肪', carbs: '碳水' };
          macroBox.innerHTML = ['protein', 'fat', 'carbs'].map(function (key) {
            var v = values[key];
            return '<label><span>' + labels[key] + (percent ? '（%）' : '（g）') + '</span>' +
              '<input class="field" data-macro="' + key + '" type="number" min="0" max="' +
              (percent ? 100 : 1000) + '" step="' + (percent ? 1 : 0.1) + '" value="' + esc(v == null ? '' : v) + '"></label>';
          }).join('');
          macroBox.querySelectorAll('[data-macro]').forEach(function (input) {
            input.addEventListener('input', function () {
              values[input.getAttribute('data-macro')] = input.value;
            });
          });
        }

        root.querySelectorAll('.cal-range-b').forEach(function (b) {
          b.addEventListener('click', function () {
            cur.lo = Number(b.getAttribute('data-lo'));
            cur.hi = Number(b.getAttribute('data-hi'));
            loEl.value = cur.lo; hiEl.value = cur.hi;
            root.querySelectorAll('.cal-range-b').forEach(function (x) { x.classList.remove('active'); });
            b.classList.add('active'); paintNow();
          });
        });
        [loEl, hiEl].forEach(function (input) {
          input.addEventListener('input', function () {
            cur.lo = Number(loEl.value); cur.hi = Number(hiEl.value); paintNow();
          });
        });
        tEl.addEventListener('input', function () { followEl.checked = false; paintNow(); });
        followEl.addEventListener('change', function () { if (followEl.checked) tEl.value = targetInfo().value; paintNow(); });
        modeEl.addEventListener('change', function () {
          /* 从比例切到克数时按当前热量与比例预填，避免显示 0 或沿用旧目标。 */
          if (modeEl.value === 'grams') {
            var kcal = Number(tEl.value) || tgt;
            ['protein', 'fat', 'carbs'].forEach(function (key) {
              var pct = Number(pctValues[key]);
              if (isFinite(pct)) {
                var divisor = key === 'fat' ? 9 : 4;
                gramValues[key] = Math.round(kcal * pct / 100 / divisor * 10) / 10;
              }
            });
          }
          paintMacros();
        });

        root.querySelector('#cc-ok').addEventListener('click', function () {
          var tv = Number(tEl.value);
          var lo = Number(loEl.value), hi = Number(hiEl.value);
          var errEl = root.querySelector('#cc-err');
          if (!isFinite(tv) || tv <= 0 || tv > 9000) { errEl.textContent = '目标要在 1–9000 kcal 之间'; return; }
          if (!isFinite(lo) || !isFinite(hi) || lo < 0 || hi < lo || hi > 99) { errEl.textContent = '范围要满足 0 ≤ 下限 ≤ 上限 ≤ 99'; return; }
          var mode = modeEl.value;
          var macroOut = {};
          var inputs = macroBox.querySelectorAll('[data-macro]');
          for (var i = 0; i < inputs.length; i++) {
            var key = inputs[i].getAttribute('data-macro');
            var raw = inputs[i].value;
            var n = raw === '' ? null : Number(raw);
            if (n != null && (!isFinite(n) || n < 0 || n > (mode === 'percent' ? 100 : 1000))) {
              errEl.textContent = '营养素目标超出范围'; return;
            }
            macroOut[key] = n;
          }
          var fiberRaw = root.querySelector('#cc-fiber').value;
          var fiber = fiberRaw === '' ? null : Number(fiberRaw);
          if (fiber != null && (!isFinite(fiber) || fiber < 0 || fiber > 200)) { errEl.textContent = '膳食纤维目标要在 0–200g 之间'; return; }

          var np = copyPlain(p);
          np.target = tv;
          if (followEl.checked) delete np.personalTarget;
          else np.personalTarget = tv;
          np.range = [lo, hi];
          np.macroMode = mode;
          if (mode === 'percent') { np.macroPct = macroOut; delete np.macroG; }
          else { np.macroG = macroOut; delete np.macroPct; }
          np.fiberTarget = fiber;
          try {
            App.Store.updateTool(TOOL.id, { params: np });
            TOOL = App.Store.getTool(TOOL.id);
            U.closeModal(); render();
            U.toast('目标与营养设置已保存');
          } catch (e) { errEl.textContent = e.message; }
        });
        root.querySelector('#cc-cancel').addEventListener('click', U.closeModal);
        paintMacros(); paintNow();
      }
    );
  }

  /* ---------------- 某一天明细 ---------------- */

  function showDay(day) {
    if (!day || day > todayKey()) return;
    var rec = N().dayRecord(INDEX, day);
    var sum = rec.value;
    var h = heat(sum);
    var rows = rec.entries.map(function (e) {
      return '<div class="cal-row" data-day-event="' + esc(e.id) + '">' +
        '<span class="cal-row-time">' + eventTime(e) + '</span>' +
        '<span class="cal-nm">' + esc(eventName(e)) + '<span class="cal-g">' + esc(' · ' + eventMeal(e)) + '</span></span>' +
        '<span class="cal-kcal">' + num(e.extra.value) + ' kcal</span>' +
        '<button class="cal-mini" data-day-edit="' + esc(e.id) + '" aria-label="修改">改</button></div>';
    }).join('') || '<div class="cal-empty">这天没有记录；未记录不等于 0 摄入。</div>';

    U.openModal(
      '<h2>' + esc(U.dayLabel(N().parseDay(day))) + '</h2>' +
      '<p class="sub">合计 <b style="color:' + h.color + '">' + num(sum) + '</b> kcal · ' + rec.count + ' 笔</p>' +
      '<div class="cal-list">' + rows + '</div>' +
      '<div class="modal-actions"><button class="btn ghost" id="cd-ok">知道了</button>' +
      '<button class="btn primary" id="cd-add">补记这一天</button></div>',
      function (root) {
        root.querySelector('#cd-ok').addEventListener('click', U.closeModal);
        root.querySelector('#cd-add').addEventListener('click', function () { U.closeModal(); askAdd(null, { date: day }); });
        root.querySelectorAll('[data-day-edit]').forEach(function (b) {
          b.addEventListener('click', function (e) { e.stopPropagation(); askEdit(b.getAttribute('data-day-edit')); });
        });
        root.querySelectorAll('[data-day-event]').forEach(function (row) {
          row.addEventListener('click', function () { askEdit(row.getAttribute('data-day-event')); });
        });
      }
    );
  }

  /* ---------------- 分享卡片 ---------------- */

  function shareCard() {
    var day = selectedKey();
    var rec = N().dayRecord(INDEX, day);
    var entries = rec.entries;
    var sum = rec.value;
    var h = heat(sum);
    var tgt = target();
    var W = 1080, H = 1440;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var g = cv.getContext('2d');

    g.fillStyle = '#FAF7F2'; g.fillRect(0, 0, W, H);
    g.fillStyle = h.color; g.fillRect(0, 0, W, 22);
    g.fillStyle = '#2E2A26';
    g.font = '600 54px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillText((day === todayKey() ? '今天' : day.slice(5)) + '吃了 ' + num(sum) + ' kcal', 90, 190, 900);
    g.fillStyle = '#A39A90';
    g.font = '36px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillText('目标 ' + num(tgt) + ' · ' + h.pct + '%', 90, 250);

    var y = 350;
    g.font = '34px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    entries.slice(0, 12).forEach(function (e) {
      var nm = eventName(e) + (e.extra.grams ? ' · ' + num(e.extra.grams) + 'g' : '');
      g.fillStyle = '#2E2A26';
      g.fillText(nm, 90, y, 690);
      g.fillStyle = '#6B6259'; g.textAlign = 'right';
      g.fillText(num(e.extra.value) + ' kcal', W - 90, y, 240);
      g.textAlign = 'left'; y += 66;
    });
    if (!entries.length) { g.fillStyle = '#A39A90'; g.fillText('这一天还没记', 90, y); }
    if (entries.length > 12) {
      g.fillStyle = '#A39A90'; g.fillText('还有 ' + (entries.length - 12) + ' 笔…', 90, y);
    }

    g.fillStyle = '#2E2A26';
    g.font = '600 42px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillText('「' + h.text + '」', 90, H - 210, 900);
    g.fillStyle = '#A39A90';
    g.font = '30px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillText('— 帮手库 · ' + day + ' · 手动记录，仅供参考', 90, H - 120);

    try {
      var url = cv.toDataURL('image/png');
      var a = document.createElement('a');
      a.href = url;
      a.download = '卡路里-' + day + '.png';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      U.toast('分享卡片已生成');
    } catch (e) { U.toast('生成失败：' + e.message); }
  }

  /* ---------------- 渲染与事件 ---------------- */

  function syncTool() {
    if (TOOL && App.Store.getTool(TOOL.id)) TOOL = App.Store.getTool(TOOL.id);
    if (!TOOL || TOOL.params.mode !== 'sum') {
      var list = App.Store.tools('metric');
      TOOL = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === '卡路里' && list[i].params && list[i].params.mode === 'sum') { TOOL = list[i]; break; }
      }
    }
    return TOOL && TOOL.params && TOOL.params.mode === 'sum';
  }

  function render() {
    if (!el.body || !syncTool()) return;
    if (!SELECTED_DAY) SELECTED_DAY = todayKey();
    if (SELECTED_DAY > todayKey()) SELECTED_DAY = todayKey();
    if (!WEEK_ANCHOR) WEEK_ANCHOR = todayKey();
    if (!MONTH_ANCHOR) MONTH_ANCHOR = todayKey();

    INDEX = N().diaryIndex(visibleEvents(), TOOL.id);
    var rec = N().dayRecord(INDEX, selectedKey());
    var sum = rec.value;
    var tgt = target();
    var h = heat(sum);
    var info = targetInfo();
    var rr = N().targetRange(TOOL);
    var lo = Math.round(tgt * rr.lo), hi = Math.round(tgt * rr.hi);
    var inRange = N().rangeHit(sum, tgt, rr);
    var tabs = '<div class="cal-tabs" role="tablist" aria-label="卡路里视图">' +
      '<button class="cal-tab' + (TAB === 'today' ? ' active' : '') + '" data-tab="today" role="tab" aria-selected="' + (TAB === 'today') + '">今日</button>' +
      '<button class="cal-tab' + (TAB === 'week' ? ' active' : '') + '" data-tab="week" role="tab" aria-selected="' + (TAB === 'week') + '">本周</button>' +
      '<button class="cal-tab' + (TAB === 'month' ? ' active' : '') + '" data-tab="month" role="tab" aria-selected="' + (TAB === 'month') + '">本月</button>' +
      '</div>';
    var body = TAB === 'week' ? renderWeek() : (TAB === 'month' ? renderMonth() : renderToday());
    var rangeText = inRange
      ? '在达标区间内（' + num(lo) + '–' + num(hi) + '）'
      : (sum < lo ? '低于达标区间（还差 ' + num(lo - sum) + '）' : '高于达标区间（超出 ' + num(sum - hi) + '）');

    el.body.innerHTML =
      '<div class="nx-metric nx-cal theme-cal">' +
        '<article class="nx-metric-hero">' +
          '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
            '<span class="nx-eyebrow">KITCHEN LEDGER</span><h2>🍚 卡路里</h2>' +
            '<p>食物库、餐次、营养素和周月趋势都在这里；换算只在本机完成。</p>' +
            '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
          '<div class="nx-mh-big nx-cal-big"><b>' + num(sum) + '</b><span>/ 目标 ' + num(tgt) + ' kcal</span>' +
            '<em style="color:' + h.color + '">' + h.pct + '%</em><div class="nx-mh-track"><i style="width:' + Math.min(100, h.pct) + '%;background:' + h.color + '"></i></div>' +
            '<small>' + esc(h.text) + ' · ' + esc(rangeText) + '</small></div>' +
          '<div class="nx-mh-quick"><span>快捷记录</span>' +
            '<button type="button" data-add>记一笔</button>' +
            '<button type="button" data-pickfood>从食物库选</button>' +
            '<button type="button" data-templates>模板与食谱</button>' +
            '<button type="button" data-cfg>目标与高级设置</button></div>' +
        '</article>' +
        '<div class="nx-cal-toolbar">' + tabs + '<div class="nx-cal-tools">' +
          '<button type="button" data-ws-history="1">历史记录</button>' +
          '<button type="button" data-export>导出 CSV</button>' +
          '<button type="button" data-share>分享卡片</button></div></div>' +
        body +
        '<p class="cal-disclaimer">记录与换算只保存在本机；营养素来自食物库通用参考和你的实际份量，不替代医学或营养师建议。</p>' +
      '</div>';
  }

  function mealEntriesFromBody(meal) {
    var rec = N().dayRecord(INDEX, selectedKey());
    return rec.entries.filter(function (e) { return eventMeal(e) === meal; });
  }

  function onBodyClick(e) {
    var tab = e.target.closest('[data-tab]');
    if (tab) { TAB = tab.getAttribute('data-tab'); render(); return; }

    if (e.target.closest('[data-day-prev]')) { shiftSelected(-1); return; }
    if (e.target.closest('[data-day-next]')) { shiftSelected(1); return; }
    if (e.target.closest('[data-day-today]')) { SELECTED_DAY = todayKey(); TAB = 'today'; render(); return; }

    var weekPrev = e.target.closest('[data-week-prev]');
    if (weekPrev) { WEEK_ANCHOR = N().localDayKey(N().addDays(WEEK_ANCHOR || todayKey(), -7)); render(); return; }
    var weekNext = e.target.closest('[data-week-next]');
    if (weekNext) { WEEK_ANCHOR = N().localDayKey(N().addDays(WEEK_ANCHOR || todayKey(), 7)); render(); return; }
    if (e.target.closest('[data-week-current]')) { WEEK_ANCHOR = todayKey(); render(); return; }

    var monthPrev = e.target.closest('[data-month-prev]');
    if (monthPrev) {
      var d = N().parseDay(MONTH_ANCHOR || todayKey()); d.setMonth(d.getMonth() - 1);
      MONTH_ANCHOR = N().localDayKey(d); render(); return;
    }
    var monthNext = e.target.closest('[data-month-next]');
    if (monthNext) {
      var d2 = N().parseDay(MONTH_ANCHOR || todayKey()); d2.setMonth(d2.getMonth() + 1);
      MONTH_ANCHOR = N().localDayKey(d2); render(); return;
    }
    if (e.target.closest('[data-month-current]')) { MONTH_ANCHOR = todayKey(); render(); return; }

    var addMeal = e.target.closest('[data-add-meal]');
    if (addMeal) { askAdd(null, { meal: addMeal.getAttribute('data-add-meal'), date: selectedKey() }); return; }
    var copyMeal = e.target.closest('[data-copy-meal]');
    if (copyMeal) { askCopyEntries(mealEntriesFromBody(copyMeal.getAttribute('data-copy-meal'))); return; }
    var templateMeal = e.target.closest('[data-template-meal]');
    if (templateMeal) { askSaveMealTemplate(templateMeal.getAttribute('data-template-meal')); return; }

    var copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) { e.stopPropagation(); askCopyEntries([findEvent(copyBtn.getAttribute('data-copy'))]); return; }
    var del = e.target.closest('[data-del]');
    if (del) {
      e.stopPropagation();
      var id = del.getAttribute('data-del');
      App.Store.removeEvent(id); render(); U.toast('已删除这一笔'); return;
    }

    var dayBtn = e.target.closest('[data-day]');
    if (dayBtn) { showDay(dayBtn.getAttribute('data-day')); return; }

    if (e.target.closest('[data-add]')) { askAdd(); return; }
    if (e.target.closest('[data-pickfood]')) { askFood(); return; }
    if (e.target.closest('[data-cfg]')) { askConfig(); return; }
    if (e.target.closest('[data-share]')) { shareCard(); return; }
    if (e.target.closest('[data-export]')) {
      if (N().downloadCSV(allEvents())) U.toast('CSV 已导出'); else U.toast('当前环境不能导出文件');
      return;
    }
    if (e.target.closest('[data-templates]')) { askTemplates(); return; }
    if (e.target.closest('[data-recipe-new]')) { askRecipeEditor(null); return; }
    if (e.target.closest('[data-recipe-day]')) {
      var rec = N().dayRecord(INDEX, selectedKey());
      if (!rec.entries.length) { U.toast('这一天还没有可保存的明细'); return; }
      U.closeModal();
      askRecipeEditor({
        id: uid('recipe'), name: '', servings: 1,
        items: rec.entries.map(function (ev) { return { name: eventName(ev), grams: ev.extra.grams || null, extra: copyPlain(ev.extra) }; })
      });
      return;
    }

    var row = e.target.closest('.cal-row[data-id]');
    if (row) askEdit(row.getAttribute('data-id'));
  }

  function onBodyKeydown(e) {
    var row = e.target.closest('.cal-row[data-id]');
    if (row && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault(); askEdit(row.getAttribute('data-id')); return;
    }
    var tab = e.target.closest('[data-tab]');
    if (tab && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      var order = ['today', 'week', 'month'];
      var at = order.indexOf(TAB);
      TAB = order[(at + (e.key === 'ArrowRight' ? 1 : 2)) % 3];
      render();
      var next = el.body.querySelector('[data-tab="' + TAB + '"]');
      if (next) next.focus();
    }
  }

  App.Calorie = {
    init: function () {
      U = App.UI;
      el.body = document.getElementById('mv-body');
      if (el.body && !el.bound) {
        el.bound = true;
        el.body.addEventListener('click', onBodyClick);
        el.body.addEventListener('keydown', onBodyKeydown);
        el.body.addEventListener('change', function (e) {
          if (e.target && e.target.id === 'cal-jump-date') {
            var day = e.target.value;
            if (day && day <= todayKey()) { SELECTED_DAY = day; TAB = 'today'; render(); }
          }
        });
      }
      if (syncTool()) SELECTED_DAY = todayKey();

      App.Store.on(function (type) {
        if (!el.body || !el.body.querySelector('.cal-wrap')) return;
        if (type === 'events') { render(); return; }
        if (type === 'tools') {
          var active = App.Store.activeTool('metric');
          if (active && active.params && active.params.mode === 'sum') {
            TOOL = active; render();
          }
        }
      });
    },

    /** 由 metric.js 在当前工具为卡路里时调用。 */
    render: function (toolId) {
      if (toolId) {
        var t = App.Store.getTool(toolId);
        if (t) TOOL = t;
      }
      if (!syncTool()) return;
      render();
    },

    isCalorie: function () {
      return !!(TOOL && TOOL.params && TOOL.params.mode === 'sum');
    },

    /* 供自动化与其他模块读取，不改变现有事件模型。 */
    get state() { return { tab: TAB, day: selectedKey(), week: WEEK_ANCHOR, month: MONTH_ANCHOR }; }
  };
})(window);
