/**
 * sleep.js —— 睡眠日记、夜晚归并与趋势统计。
 *
 * 数据仍只写 Store 的 events，不建立第二张业务表。
 * 旧记录只有 extra.value 时继续有效，但不会伪造入睡时间、效率或 WASO。
 *
 * 计算口径参考 circadia-bio/SleepDiaries（MIT）utils/metrics.js：
 *   跨午夜在床时长 = 起床/离床时间 - 上床时间，负数 +1440 分钟；
 *   TST = 在床时长 - SOL - WASO；效率 = TST / 在床时长。
 * 本文件为针对帮手库事件模型的独立实现，未复制 React Native 源码。
 * 轻量的开始/结束、评分、备注与历史管理参考 vmiklos/plees-tracker（MIT）。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var DAY_MS = 86400000;
  var DEFAULT_TARGET = 8;
  var QUALITY_LABELS = ['未评分', '很差', '较差', '一般', '较好', '很好'];
  var REST_LABELS = ['未恢复', '几乎没恢复', '略恢复', '一般', '恢复较好', '非常充分'];
  var state = { toolId: null, range: 7, editingId: null };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(d) {
    d = d instanceof Date ? d : new Date(d);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function addDays(d, n) {
    var x = new Date(d);
    x.setHours(12, 0, 0, 0);
    x.setDate(x.getDate() + n);
    return x;
  }
  function keyToDate(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    return isNaN(d.getTime()) ? null : d;
  }
  function minutesToHHMM(mins) {
    mins = Math.max(0, Math.round(Number(mins) || 0));
    var h = Math.floor(mins / 60), m = mins % 60;
    return h + 'h' + (m ? ' ' + m + 'm' : '');
  }
  function hoursText(hours, digits) {
    if (hours == null || !isFinite(hours)) return '—';
    var d = digits == null ? 1 : digits;
    return Number(hours).toFixed(d).replace(/\.0+$/, '') + 'h';
  }
  function numberOrNull(v) {
    if (v === undefined || v === null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  /** 解析 <input type="datetime-local"> 的本地值；带 Z/时区的旧时间戳仍按 Date 解析。 */
  function parseDateTime(v) {
    if (v instanceof Date) return isNaN(v.getTime()) ? null : new Date(v.getTime());
    if (v === undefined || v === null || v === '') return null;
    var s = String(v);
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (m) {
      var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
        Number(m[4]), Number(m[5]), Number(m[6] || 0), 0);
      return isNaN(d.getTime()) ? null : d;
    }
    var parsed = new Date(s);
    return isNaN(parsed.getTime()) ? null : parsed;
  }
  function toLocalInput(v) {
    var d = parseDateTime(v);
    if (!d) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function timeText(v) {
    var d = parseDateTime(v);
    return d ? pad2(d.getHours()) + ':' + pad2(d.getMinutes()) : '—';
  }

  /**
   * 夜晚键 = 起床日期 - 1 天。凌晨记录默认属于前一晚；
   * 明确填写 extra.nightKey 时以用户选择为准，支持倒班/熬夜场景。
   */
  function nightKeyFor(eventOrValue, fallbackNow) {
    var e = eventOrValue && eventOrValue.extra ? eventOrValue : null;
    var ex = e ? (e.extra || {}) : (eventOrValue && typeof eventOrValue === 'object' ? eventOrValue : {});
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(ex.nightKey || ''))) return ex.nightKey;
    var hasWake = !!(ex.outOfBedAt || ex.wakeAt);
    var end = parseDateTime(ex.outOfBedAt || ex.wakeAt) ||
      parseDateTime(e ? e.startedAt : eventOrValue) || parseDateTime(fallbackNow || new Date());
    if (!end) return dateKey(fallbackNow || new Date());
    var d = new Date(end.getTime());
    /* 新快捷记录都有显式 nightKey。这里只兼容旧数据：
       有起床时间 → 起床日减一天；只有小时 → 沿用记录发生日，
       但 00:00–11:59 的晨起补记通常属于前一晚。 */
    if (hasWake) d.setDate(d.getDate() - 1);
    else if (d.getHours() < 12) d.setDate(d.getDate() - 1);
    return dateKey(d);
  }

  function intervalMinutes(bed, end) {
    if (!bed || !end) return null;
    var mins = Math.round((end.getTime() - bed.getTime()) / 60000);
    while (mins < 0) mins += 1440;
    return mins > 0 && mins < 1440 ? mins : null;
  }

  /** 从一条事件/extra 计算可展示指标；缺数据保持 null。 */
  function compute(rawExtra, event) {
    var ex = rawExtra || {};
    var bed = parseDateTime(ex.bedAt);
    var attempt = parseDateTime(ex.attemptAt);
    var wake = parseDateTime(ex.wakeAt);
    var out = parseDateTime(ex.outOfBedAt);
    var end = out || wake;
    var tib = intervalMinutes(bed, end);
    var sol = numberOrNull(ex.latencyMin);
    var waso = numberOrNull(ex.wasoMin);
    var recordedHours = numberOrNull(ex.value);
    var derived = null;
    if (tib != null && sol != null && waso != null) {
      derived = Math.max(0, tib - sol - waso) / 60;
    }
    var hours = recordedHours != null ? recordedHours : derived;
    var tstMin = hours == null ? null : Math.max(0, Math.round(hours * 60));
    var efficiency = (tib && tstMin != null) ? Math.round(clamp(tstMin / tib * 100, 0, 100)) : null;
    var onsetMin = intervalMinutes(attempt, wake || out);
    var midpoint = null;
    if (bed && end && tib != null) {
      midpoint = new Date(bed.getTime() + Math.round(tib / 2) * 60000);
    }
    return {
      hours: hours == null || !isFinite(hours) ? null : Math.round(hours * 100) / 100,
      tstMin: tstMin,
      tibMin: tib,
      onsetMin: onsetMin,
      latencyMin: sol,
      wasoMin: waso,
      awakenings: numberOrNull(ex.awakenings),
      quality: numberOrNull(ex.quality) > 0 ? numberOrNull(ex.quality) : null,
      restedness: numberOrNull(ex.restedness) > 0 ? numberOrNull(ex.restedness) : null,
      napMin: numberOrNull(ex.napMin),
      caffeineCount: numberOrNull(ex.caffeineCount),
      exercise: ex.exercise === true || ex.exercise === 'yes',
      sleepAid: ex.sleepAid ? String(ex.sleepAid) : '',
      efficiency: efficiency,
      bedAt: bed ? bed.toISOString() : null,
      attemptAt: attempt ? attempt.toISOString() : null,
      wakeAt: wake ? wake.toISOString() : null,
      outOfBedAt: out ? out.toISOString() : null,
      endAt: end ? end.toISOString() : (event && event.startedAt) || null,
      midpoint: midpoint ? timeText(midpoint) : null,
      hasInterval: !!(bed && end),
      detailCount: ['bedAt', 'attemptAt', 'wakeAt', 'outOfBedAt', 'latencyMin', 'wasoMin',
        'awakenings', 'quality', 'restedness', 'napMin', 'caffeineCount', 'exercise', 'sleepAid']
        .filter(function (k) { return ex[k] !== undefined && ex[k] !== '' && ex[k] !== null && ex[k] !== false; }).length
    };
  }

  function eventEntry(e) {
    if (!e || !e.extra) return null;
    var ex = e.extra;
    /* 补觉是另一笔账：它记的是「补的觉」，不是这一夜的睡眠。
     * 混进来最坏的情况是——那一夜还没记入睡三段，20 分钟就成了整夜，
     * 欠账凭空少一大截。补觉的展示归补觉页，这边完全不见它。 */
    if (ex.nap === true) return null;
    var hasValue = numberOrNull(ex.value) != null;
    var hasTimes = !!(ex.bedAt && (ex.wakeAt || ex.outOfBedAt));
    if (!hasValue && !hasTimes) return null;
    var c = compute(ex, e);
    /* 没有实际小时，也无法由完整字段推导时，不形成“0 小时”的有效夜晚。 */
    if (c.hours == null) return null;
    var key = nightKeyFor(e);
    if (!key) return null;
    return {
      id: e.id,
      event: e,
      nightKey: key,
      startedAt: e.startedAt,
      createdAt: e.createdAt || e.startedAt,
      updatedAt: e.updatedAt || e.createdAt || e.startedAt,
      note: e.note || '',
      title: e.title || '',
      extra: ex,
      metrics: c
    };
  }

  /**
   * 同晚可能有多条补记。只选一条做统计：完整作息优先，其次详细字段和最后修改；
   * 其余记录留在 records 中供编辑/删除，绝不静默丢弃或相加。
   */
  function selectPrimary(records) {
    return records.slice().sort(function (a, b) {
      if (a.metrics.hasInterval !== b.metrics.hasInterval) return a.metrics.hasInterval ? -1 : 1;
      if (a.metrics.detailCount !== b.metrics.detailCount) return b.metrics.detailCount - a.metrics.detailCount;
      var at = String(b.updatedAt).localeCompare(String(a.updatedAt));
      if (at) return at;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    })[0];
  }

  function nights(toolOrId, sourceEvents) {
    var tool = typeof toolOrId === 'object' ? toolOrId : null;
    var toolId = typeof toolOrId === 'string' ? toolOrId : (tool && tool.id);
    var events = sourceEvents;
    if (!events && App.Store) {
      events = toolId ? App.Store.toolEvents(toolId) : App.Store.allEvents();
    }
    var groups = {};
    (events || []).forEach(function (e) {
      if (toolId && e.toolId !== toolId) return;
      var entry = eventEntry(e);
      if (!entry) return;
      if (!groups[entry.nightKey]) groups[entry.nightKey] = [];
      groups[entry.nightKey].push(entry);
    });
    return Object.keys(groups).map(function (key) {
      var records = groups[key];
      var primary = selectPrimary(records);
      return {
        key: key,
        date: keyToDate(key),
        wakeDate: keyToDate(key) ? new Date(keyToDate(key).getTime() + DAY_MS) : null,
        entry: primary,
        records: records,
        duplicateCount: records.length - 1,
        metrics: primary.metrics,
        hours: primary.metrics.hours,
        quality: primary.metrics.quality,
        efficiency: primary.metrics.efficiency
      };
    }).sort(function (a, b) { return b.key.localeCompare(a.key); });
  }

  function average(values) {
    var valid = values.filter(function (v) { return v != null && isFinite(v); });
    if (!valid.length) return null;
    return valid.reduce(function (a, b) { return a + b; }, 0) / valid.length;
  }
  function median(values) {
    var valid = values.filter(function (v) { return v != null && isFinite(v) && v > 0; })
      .sort(function (a, b) { return a - b; });
    if (!valid.length) return null;
    var mid = Math.floor(valid.length / 2);
    return valid.length % 2 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  }

  function profileAgeBand(tool) {
    var configured = tool && tool.params && tool.params.ageBand;
    if (configured === 'under18' || configured === 'adult' || configured === 'older') return configured;
    var p = App.Auth && App.Auth.getProfile ? App.Auth.getProfile() : null;
    var age = p && Number(p.age);
    if ((!age || !isFinite(age)) && p && p.baseline && p.baseline.body) {
      var birth = Number(p.baseline.body.birthYear);
      if (birth > 1900) age = new Date().getFullYear() - birth;
      else age = Number(p.baseline.body.age);
    }
    if (age && age < 18) return 'under18';
    if (age && age >= 65) return 'older';
    return 'adult';
  }

  var REFERENCES = {
    under18: { duration: [8, 10], acceptable: [7, 11], latencyMax: 30, latencyPoor: 45, wasoMax: 20, wasoPoor: 50 },
    adult: { duration: [7, 9], acceptable: [6, 10], latencyMax: 30, latencyPoor: 45, wasoMax: 20, wasoPoor: 40 },
    older: { duration: [7, 8], acceptable: [5, 9], latencyMax: 30, latencyPoor: 60, wasoMax: 20, wasoPoor: null }
  };

  function goal(tool) {
    if (App.Baseline && App.Baseline.sleepTarget) {
      try {
        var t = App.Baseline.sleepTarget(tool);
        if (t && t.value > 0) return { value: Number(t.value), source: t.source || '个人基准' };
      } catch (e) { /* 独立测试或基准模块未加载时走 Store */ }
    }
    var fallback = App.Store && App.Store.targetOf ? App.Store.targetOf(tool, DEFAULT_TARGET) : DEFAULT_TARGET;
    return { value: Number(fallback) || DEFAULT_TARGET, source: '系统默认' };
  }

  function range(tool) {
    var p = (tool && tool.params) || {};
    var ref = REFERENCES[profileAgeBand(tool)] || REFERENCES.adult;
    var low = numberOrNull(p.judgeLow);
    var high = numberOrNull(p.judgeHigh);
    if (low == null && p.ageBand === 'adult') low = numberOrNull(p.low);
    if (high == null && p.ageBand === 'adult') high = numberOrNull(p.high);
    return {
      low: low == null ? ref.duration[0] : low,
      high: high == null ? ref.duration[1] : high,
      acceptableLow: ref.acceptable[0],
      acceptableHigh: ref.acceptable[1],
      custom: numberOrNull(p.judgeLow) != null || numberOrNull(p.judgeHigh) != null,
      ageBand: profileAgeBand(tool),
      ref: ref
    };
  }

  function judge(nightOrHours, tool) {
    var hours = typeof nightOrHours === 'number' ? nightOrHours : (nightOrHours && nightOrHours.hours);
    var g = goal(tool), r = range(tool);
    if (hours == null || !isFinite(hours)) return { level: 'idle', text: '还没有有效睡眠时长', goal: g, range: r };
    if (hours < r.low) return { level: 'alert', text: '低于关注下限 ' + hoursText(r.low), direction: 'low', goal: g, range: r };
    if (hours > r.high) return { level: 'alert', text: '高于关注上限 ' + hoursText(r.high), direction: 'high', goal: g, range: r };
    if (hours < g.value) return { level: 'idle', text: '在关注区间内，但距目标还差 ' + hoursText(g.value - hours), direction: 'goal', goal: g, range: r };
    return { level: 'ok', text: '在你的关注区间与目标内', direction: 'ok', goal: g, range: r };
  }

  function efficiencyLevel(value) {
    if (value == null) return { level: 'idle', text: '未记录' };
    if (value >= 85) return { level: 'ok', text: '较好' };
    if (value >= 75) return { level: 'warn', text: '需留意' };
    return { level: 'alert', text: '偏低' };
  }

  function streak(nightList) {
    if (!nightList.length) return 0;
    var keys = {};
    nightList.forEach(function (n) { keys[n.key] = true; });
    var d = new Date();
    d.setHours(12, 0, 0, 0);
    var today = dateKey(d);
    if (!keys[today]) d.setDate(d.getDate() - 1);
    if (!keys[dateKey(d)]) return 0;
    var count = 0;
    while (keys[dateKey(d)]) { count++; d.setDate(d.getDate() - 1); }
    return count;
  }

  function inRange(n, from, to) {
    if (!from && !to) return true;
    /* 夜晚 key 是“上床那天”；周报从本周一开始，比较时换算为起床日期，
       否则周一凌晨醒来的周日晚会被错误排除。 */
    var wake = addDays(keyToDate(n.key), 1);
    if (!wake) return true;
    var wakeDay = dateKey(wake);
    if (from && wakeDay < dateKey(new Date(from))) return false;
    if (to && wakeDay > dateKey(new Date(to))) return false;
    return true;
  }

  function summarize(tool, options) {
    options = options || {};
    var all = nights(tool, options.events);
    var selected = all;
    if (options.from || options.to) {
      selected = all.filter(function (n) { return inRange(n, options.from, options.to); });
    } else if (options.days && options.days > 0) {
      var end = options.now ? new Date(options.now) : new Date();
      var today = dateKey(end);
      var start = dateKey(addDays(new Date(today + 'T12:00:00'), -(options.days - 1)));
      selected = all.filter(function (n) { return n.key >= start && n.key <= today; });
    }
    var hours = selected.map(function (n) { return n.hours; });
    var eff = selected.map(function (n) { return n.efficiency; }).filter(function (v) { return v != null; });
    var sol = selected.map(function (n) { return n.metrics.latencyMin; }).filter(function (v) { return v != null; });
    var waso = selected.map(function (n) { return n.metrics.wasoMin; }).filter(function (v) { return v != null; });
    var quality = selected.map(function (n) { return n.quality; }).filter(function (v) { return v != null; });
    var rested = selected.map(function (n) { return n.metrics.restedness; }).filter(function (v) { return v != null; });
    var target = goal(tool);
    var hitNights = selected.filter(function (n) { return n.hours != null && n.hours >= target.value; }).length;
    var debt = selected.reduce(function (sum, n) {
      return sum + (n.hours == null ? 0 : Math.max(0, target.value - n.hours));
    }, 0);
    var baselineValues = all.slice(0, 28).map(function (n) { return n.hours; });
    var baseMedian = median(baselineValues);
    return {
      tool: tool,
      nights: selected,
      allNights: all,
      last: selected.length ? selected[0] : null,
      previous: selected.length > 1 ? selected[1] : null,
      count: selected.filter(function (n) { return n.hours != null; }).length,
      recordCount: selected.reduce(function (sum, n) { return sum + n.records.length; }, 0),
      avgHours: average(hours),
      avgEfficiency: average(eff),
      avgLatencyMin: average(sol),
      avgWasoMin: average(waso),
      avgQuality: average(quality),
      avgRestedness: average(rested),
      efficiencyCount: eff.length,
      hitNights: hitNights,
      hitRate: selected.length ? Math.round(hitNights / selected.length * 100) : 0,
      debtHours: Math.round(debt * 10) / 10,
      baselineMedian: baseMedian,
      baselineCount: baselineValues.filter(function (v) { return v != null && v > 0; }).length,
      baselineReady: baselineValues.filter(function (v) { return v != null && v > 0; }).length >= 5,
      streak: streak(all),
      target: target,
      range: range(tool)
    };
  }

  /** 供 Store 写入前调用的轻量结构校验；返回错误文案或 null。 */
  function validateExtra(extra) {
    if (!extra) return null;
    var ranges = {
      latencyMin: [0, 1440, '入睡潜伏期'], wasoMin: [0, 1440, '夜间清醒时长'],
      awakenings: [0, 100, '夜醒次数'], quality: [1, 5, '睡眠质量'],
      restedness: [1, 5, '恢复感'], napMin: [0, 1440, '午睡时长'],
      caffeineCount: [0, 50, '咖啡因饮品数量']
    };
    Object.keys(ranges).forEach(function (key) {
      var v = extra[key];
      if (v === undefined || v === null || v === '') return;
      var n = numberOrNull(v), r = ranges[key];
      if (n == null || n < r[0] || n > r[1]) throw new Error(r[2] + '要在 ' + r[0] + '–' + r[1] + ' 之间');
    });
    ['bedAt', 'attemptAt', 'wakeAt', 'outOfBedAt'].forEach(function (key) {
      if (extra[key] && !parseDateTime(extra[key])) throw new Error('睡眠日记的' + key + '时间格式不正确');
    });
    if (extra.nightKey && !/^\d{4}-\d{2}-\d{2}$/.test(String(extra.nightKey))) {
      throw new Error('睡眠归属日期格式不正确');
    }
    if (extra.sleepAid && String(extra.sleepAid).length > 80) throw new Error('助眠方式备注最多 80 字');
    return null;
  }

  function eventToRow(e) {
    var ex = e.extra || {}, c = compute(ex, e);
    return [
      e.id, e.startedAt, e.nightKey || nightKeyFor(e), dateKey(c.endAt || e.startedAt),
      ex.bedAt || '', ex.attemptAt || '', ex.wakeAt || '', ex.outOfBedAt || '',
      c.hours == null ? '' : c.hours, c.tibMin == null ? '' : c.tibMin,
      c.latencyMin == null ? '' : c.latencyMin, c.wasoMin == null ? '' : c.wasoMin,
      c.efficiency == null ? '' : c.efficiency, c.awakenings == null ? '' : c.awakenings,
      c.quality == null ? '' : c.quality, c.restedness == null ? '' : c.restedness,
      c.napMin == null ? '' : c.napMin, c.caffeineCount == null ? '' : c.caffeineCount,
      ex.exercise ? 'yes' : 'no', ex.sleepAid || '', e.note || ''
    ];
  }
  var CSV_HEADERS = ['记录ID', '记录时间', '归属夜晚', '起床日期', '上床', '尝试入睡', '最终醒来', '离床',
    '实际睡眠小时', '在床分钟', 'SOL分钟', 'WASO分钟', '效率%', '醒来次数', '质量1-5', '恢复感1-5',
    '午睡分钟', '咖啡因份数', '运动', '助眠方式', '备注'];
  function csv(tool) {
    var list = App.Store.toolEvents(tool.id).filter(function (e) { return e.extra; });
    function esc(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
    var lines = [CSV_HEADERS.map(esc).join(',')];
    list.forEach(function (e) { lines.push(eventToRow(e).map(esc).join(',')); });
    return '\ufeff' + lines.join('\r\n');
  }

  /* ---------------- 界面 ---------------- */
  var U = null;
  var elBody = null;
  var current = null;

  function esc(v) { return U.esc(String(v == null ? '' : v)); }
  function qualityOptions(value, labels) {
    var html = '<option value="">未填写</option>';
    for (var i = 1; i <= 5; i++) {
      html += '<option value="' + i + '"' + (Number(value) === i ? ' selected' : '') + '>' +
        i + ' · ' + labels[i] + '</option>';
    }
    return html;
  }
  function defaultNightKey(now) {
    var d = now ? new Date(now) : new Date();
    /* 00:00–11:59 通常在补记刚结束的一晚；白天/晚上记录时，
       快捷入口仍以“昨晚”为默认，避免把 20:00 的补记归到今晚。 */
    d.setDate(d.getDate() - 1);
    return dateKey(d);
  }
  function profileSchedule() {
    var p = App.Auth && App.Auth.getProfile ? App.Auth.getProfile() : null;
    return p && p.baseline && p.baseline.schedule ? p.baseline.schedule : {};
  }
  function scheduleTime(key, fallback) {
    var v = profileSchedule()[key];
    return /^\d{2}:\d{2}$/.test(String(v || '')) ? v : fallback;
  }
  function suggestedDateTimes(key) {
    var d = keyToDate(key || defaultNightKey()) || new Date();
    var wake = new Date(d.getTime() + DAY_MS);
    var bed = new Date(d);
    var bt = scheduleTime('bedTime', '23:00');
    var wt = scheduleTime('wakeTime', '07:00');
    bed.setHours(Number(bt.slice(0, 2)), Number(bt.slice(3, 5)), 0, 0);
    wake.setHours(Number(wt.slice(0, 2)), Number(wt.slice(3, 5)), 0, 0);
    /* 若作息显示起床时间早于上床，wake 已在次日；若用户填的是午睡式异常值，仍由校验提示。 */
    return { bed: toLocalInput(bed), wake: toLocalInput(wake) };
  }

  function trendHTML(s) {
    var list = s.nights.slice(0, state.range).reverse();
    if (!list.length) return '<div class="sl-empty">这一晚还没有记录。先在上面记一个时长，或展开完整日记。</div>';
    var max = 12;
    var W = 720, H = 230, padL = 34, padR = 18, padT = 22, padB = 26;
    var n = list.length;
    function X(i) { return padL + (n <= 1 ? (W - padL - padR) / 2 : (W - padL - padR) * i / (n - 1)); }
    function Y(v) { return padT + (1 - Math.max(0, Math.min(max, v || 0)) / max) * (H - padT - padB); }
    var pts = list.map(function (row, i) { return { x: X(i), y: Y(row.hours), row: row }; });
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
    var area = line + ' L ' + pts[pts.length - 1].x.toFixed(1) + ' ' + (H - padB) + ' L ' + pts[0].x.toFixed(1) + ' ' + (H - padB) + ' Z';
    var grid = [0, 3, 6, 9, 12].map(function (v) {
      return '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" class="grid"/>' +
        '<text x="' + (padL - 8) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + v + '</text>';
    }).join('');
    var dots = pts.map(function (p) {
      return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.5" class="dot"><title>' +
        esc(p.row.key + ' · ' + hoursText(p.row.hours)) + '</title></circle>';
    }).join('');
    var vals = pts.map(function (p) {
      return p.row.hours == null ? '' : '<text x="' + p.x.toFixed(1) + '" y="' + (p.y - 10).toFixed(1) + '" text-anchor="middle" class="val">' + Number(p.row.hours).toFixed(1) + '</text>';
    }).join('');
    var labels = pts.map(function (p) {
      return '<text x="' + p.x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" class="lbl">' + p.row.key.slice(5).replace('-', '/') + '</text>';
    }).join('');
    var targetY = Y(s.target.value).toFixed(1);
    return '<div class="sl-trend"><svg class="sl-trend-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="睡眠趋势折线图">' +
      '<defs><linearGradient id="sl-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9b88c4" stop-opacity=".28"/><stop offset="1" stop-color="#9b88c4" stop-opacity=".02"/></linearGradient></defs>' +
      grid + '<path d="' + area + '" class="area"/><path d="' + line + '" class="line"/>' + dots + vals + labels +
      '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + targetY + '" y2="' + targetY + '" class="target"/>' +
      '<text x="' + (W - padR) + '" y="' + (Number(targetY) - 6) + '" text-anchor="end" class="target-lbl">目标 ' + hoursText(s.target.value) + '</text>' +
      '</svg><div class="sl-trend-foot"><span>折线为睡眠小时数，虚线为目标 ' + hoursText(s.target.value) + '</span>' +
      '<span>' + s.count + ' 晚有效 · 达标 ' + s.hitNights + ' 晚</span></div></div>';
  }

  function statsHTML(s) {
    var cards = [
      { k: '平均睡眠', v: s.avgHours == null ? '—' : hoursText(s.avgHours), small: s.count + ' 晚，按夜晚而非记录条数' },
      { k: '平均效率', v: s.avgEfficiency == null ? '—' : Math.round(s.avgEfficiency) + '%', small: s.efficiencyCount ? s.efficiencyCount + ' 晚有完整起止' : '填写上床与离床后计算' },
      { k: '入睡潜伏期', v: s.avgLatencyMin == null ? '—' : Math.round(s.avgLatencyMin) + ' 分', small: 'SOL：躺下到睡着的估计时间' },
      { k: '夜间清醒', v: s.avgWasoMin == null ? '—' : Math.round(s.avgWasoMin) + ' 分', small: 'WASO：睡着后到最终醒来的清醒合计' },
      { k: '睡眠质量', v: s.avgQuality == null ? '—' : s.avgQuality.toFixed(1) + ' / 5', small: s.avgRestedness == null ? '恢复感未评分' : '恢复感 ' + s.avgRestedness.toFixed(1) + ' / 5' },
      { k: '目标缺口', v: s.debtHours ? s.debtHours + 'h' : '0h', small: '所选各晚距 ' + hoursText(s.target.value) + ' 的累计差额，不补觉建议' }
    ];
    return '<div class="sl-stat-grid">' + cards.map(function (c) {
      return '<div class="sl-stat"><span>' + c.k + '</span><b>' + c.v + '</b><small>' + c.small + '</small></div>';
    }).join('') + '</div>';
  }

  function historyHTML(s) {
    var list = App.Store.toolEvents(current.id).filter(function (e) { return e.extra; }).slice(0, 12);
    if (!list.length) return '';
    var rows = list.map(function (e) {
      var n = eventEntry(e);
      if (!n) return '';
      var m = n.metrics;
      var bits = [n.nightKey + ' 晚', hoursText(m.hours)];
      if (m.efficiency != null) bits.push('效率 ' + m.efficiency + '%');
      if (m.quality != null) bits.push(QUALITY_LABELS[m.quality] || ('质量 ' + m.quality));
      if (m.latencyMin != null) bits.push('SOL ' + m.latencyMin + ' 分');
      if (m.wasoMin != null) bits.push('WASO ' + m.wasoMin + ' 分');
      return '<div class="sl-row" data-eid="' + esc(e.id) + '"><div><b>' + esc(bits.join(' · ')) + '</b>' +
        '<small>' + esc(e.note || e.title || '') + '</small></div>' +
        '<button class="btn ghost sm" data-sl-edit="' + esc(e.id) + '">改</button>' +
        '<button class="btn ghost sm" data-sl-del="' + esc(e.id) + '">删</button></div>';
    }).join('');
    return '<details class="sl-history" open><summary>最近记录与编辑 / 删除 <em>同晚多条会保留，统计只取一条主记录</em></summary>' +
      '<div class="sl-rows">' + rows + '</div></details>';
  }

  function reminderHTML() {
    var r = (current.params && current.params.sleepRemind) || {};
    var band = current.params && current.params.ageBand || 'auto';
    return '<details class="sl-remind"><summary>提醒与参考设置 <em>' + (r.enabled ? '提醒已开启' : '提醒默认关闭') + '</em></summary>' +
      '<div class="sl-remind-grid">' +
      '<label>时长参考人群<select class="field" id="sl-age-band">' +
      [['auto', '按年龄自动 / 成人'], ['under18', '14–17 岁'], ['adult', '18–64 岁'], ['older', '65 岁以上']].map(function (x) {
        return '<option value="' + x[0] + '"' + (band === x[0] ? ' selected' : '') + '>' + x[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label class="sl-check"><input id="sl-remind-enabled" type="checkbox"' + (r.enabled ? ' checked' : '') + '> 开启本工具提醒</label>' +
      '<label>准备入睡时间<input class="field" id="sl-remind-evening" type="time" value="' + esc(r.evening || '22:30') + '"></label>' +
      '<label>早晨检查时间<input class="field" id="sl-remind-morning" type="time" value="' + esc(r.morning || '09:00') + '"></label>' +
      '</div><p class="mv-tip">晚间提醒准备入睡；早晨到点仍无昨晚记录时提醒一次。只在应用运行且已授予通知权限时弹出，可在提醒中心静音。</p>' +
      '<div class="sl-inline-actions"><button class="btn ghost sm" id="sl-remind-save">保存提醒设置</button>' +
      '<button class="btn ghost sm" id="sl-remind-skip">今晚跳过</button>' +
      '<button class="btn ghost sm" id="sl-remind-mute">今天不再提醒</button></div><div class="bd-err" id="sl-remind-err"></div></details>';
  }

  function editorHTML() {
    var editing = state.editingId ? findEvent(state.editingId) : null;
    var n = editing ? eventEntry(editing) : null;
    var ex = editing ? (editing.extra || {}) : {};
    var key = n ? n.nightKey : defaultNightKey();
    var suggest = suggestedDateTimes(key);
    var bed = ex.bedAt ? toLocalInput(ex.bedAt) : (editing ? '' : suggest.bed);
    var wake = ex.wakeAt ? toLocalInput(ex.wakeAt) : (editing ? '' : suggest.wake);
    var out = ex.outOfBedAt ? toLocalInput(ex.outOfBedAt) : '';
    var attempt = ex.attemptAt ? toLocalInput(ex.attemptAt) : bed;
    var hours = ex.value == null ? '' : ex.value;
    return '<details class="sl-editor" id="sl-editor"' + (editing ? ' open' : '') + '>' +
      '<summary>' + (editing ? '编辑这一晚的完整日记' : '展开完整睡眠日记（选填，可只记时长）') + '</summary>' +
      '<div class="sl-editor-body">' +
      '<div class="sl-editor-head"><label>归属夜晚<input class="field" id="sl-night" type="date" value="' + esc(key) + '"></label>' +
      '<span>跨午夜也按同一晚统计；凌晨补记会自动归到前一晚。</span></div>' +
      '<div class="sl-form-grid">' +
      '<label>上床时间<input class="field" id="sl-bed" type="datetime-local" value="' + esc(bed) + '"></label>' +
      '<label>尝试入睡<input class="field" id="sl-attempt" type="datetime-local" value="' + esc(attempt) + '"></label>' +
      '<label>最终醒来<input class="field" id="sl-wake" type="datetime-local" value="' + esc(wake) + '"></label>' +
      '<label>起床离床（可留空）<input class="field" id="sl-out" type="datetime-local" value="' + esc(out) + '"></label>' +
      '<label>实际睡眠小时（可留空）<input class="field" id="sl-hours-full" type="number" inputmode="decimal" min="0" max="24" step="0.25" value="' + esc(hours) + '" placeholder="留空自动算"></label>' +
      '<label>入睡潜伏期 SOL（分钟）<input class="field" id="sl-latency" type="number" inputmode="numeric" min="0" max="1440" step="5" value="' + esc(ex.latencyMin == null ? '' : ex.latencyMin) + '" placeholder="例如 20"></label>' +
      '<label>夜间清醒 WASO（分钟）<input class="field" id="sl-waso" type="number" inputmode="numeric" min="0" max="1440" step="5" value="' + esc(ex.wasoMin == null ? '' : ex.wasoMin) + '" placeholder="例如 30"></label>' +
      '<label>夜醒次数<input class="field" id="sl-awakenings" type="number" inputmode="numeric" min="0" max="100" step="1" value="' + esc(ex.awakenings == null ? '' : ex.awakenings) + '"></label>' +
      '<label>睡眠质量<select class="field" id="sl-quality">' + qualityOptions(ex.quality, QUALITY_LABELS) + '</select></label>' +
      '<label>醒后恢复感<select class="field" id="sl-rested">' + qualityOptions(ex.restedness, REST_LABELS) + '</select></label>' +
      '<label>午睡分钟<input class="field" id="sl-nap" type="number" min="0" max="1440" step="5" value="' + esc(ex.napMin == null ? '' : ex.napMin) + '"></label>' +
      '<label>咖啡因份数<input class="field" id="sl-caffeine" type="number" min="0" max="50" step="1" value="' + esc(ex.caffeineCount == null ? '' : ex.caffeineCount) + '"></label>' +
      '<label>助眠方式（选填）<input class="field" id="sl-aid" maxlength="80" value="' + esc(ex.sleepAid || '') + '" placeholder="例如 耳塞、冥想；不记录具体药量"></label>' +
      '<label class="sl-check sl-exercise"><input id="sl-exercise" type="checkbox"' + (ex.exercise ? ' checked' : '') + '> 今天有运动</label>' +
      '</div>' +
      '<label class="sl-note">备注（选填）<textarea class="field" id="sl-note" maxlength="200" placeholder="例如 半夜被吵醒、出差、咖啡喝得晚。不写医疗诊断。">' + esc(editing ? editing.note : '') + '</textarea></label>' +
      '<div class="sl-computed" id="sl-computed">填写时间与 SOL / WASO 后，这里显示自动计算结果。</div>' +
      '<div class="sl-inline-actions"><button class="btn primary" id="sl-save-full">' + (editing ? '保存修改' : '保存完整日记') + '</button>' +
      (editing ? '<button class="btn ghost" id="sl-cancel-edit">取消编辑</button>' : '') +
      '<button class="btn ghost" id="sl-fill-schedule">按我的作息填时间</button></div>' +
      '<div class="bd-err" id="sl-form-err"></div></div></details>';
  }

  function render(tool) {
    if (!tool || !elBody) return;
    if (current && tool.id !== current.id) state.editingId = null;
    current = tool;
    var s = summarize(tool, { days: state.range });
    var last = s.last;
    var j = judge(last || { hours: null }, tool);
    var baseline = s.baselineReady && last ? '你的近 28 晚中位数 ' + hoursText(s.baselineMedian) + '（' + s.baselineCount + ' 晚）' :
      '记满 5 晚后给出自己的中位数基线';
    var diff = last && s.baselineMedian != null ? last.hours - s.baselineMedian : null;
    var eff = last ? efficiencyLevel(last.efficiency) : efficiencyLevel(null);
    var quickHours = last && last.key === defaultNightKey() ? last.hours : 7.5;
    var mainValue = last ? Number(last.hours).toFixed(1) : '—';
    var rangeText = s.range.low + '–' + s.range.high + 'h' + (s.range.custom ? ' · 我的关注区间' : ' · 常用参考');
    var rangeTabs = [7, 14, 30].map(function (d) { return '<button type="button" class="seg-item' + (state.range === d ? ' active' : '') + '" data-sl-range="' + d + '">' + d + '晚</button>'; }).join('');
    var rail =
      '<aside class="nx-sleep-rail">' +
        '<section class="nx-panel nx-sleep-tonight">' +
          '<div class="nx-sleep-tonight-head"><span class="nx-eyebrow">最近一晚</span>' +
            '<h2>' + mainValue + '<small>h</small></h2>' +
            '<p>' + (last ? esc(last.key + ' 晚 · ' + last.records.length + ' 条记录') : '还没有睡眠记录') + '</p></div>' +
          '<div class="nx-sleep-judge ' + (j.level === 'alert' ? 'alert' : (j.level === 'ok' ? 'ok' : '')) + '">' + esc(last ? j.text : '先记下昨晚的时长') + '</div>' +
          '<div class="nx-sleep-rows">' +
            '<div><span>近 14 晚平均</span><b>' + (s.avgHours == null ? '—' : hoursText(s.avgHours)) + '</b></div>' +
            '<div><span>近 28 晚中位</span><b>' + (s.baselineMedian == null ? '样本不足' : hoursText(s.baselineMedian)) + '</b></div>' +
            '<div><span>有效夜晚</span><b>' + s.count + ' 晚</b></div>' +
            '<div><span>目标</span><b>' + hoursText(s.target.value) + '</b></div>' +
          '</div>' +
          '<p class="nx-sleep-note">' + esc(baseline) + (diff != null && Math.abs(diff) >= 0.1 ? ' · 比平时' + (diff > 0 ? '多 ' : '少 ') + hoursText(Math.abs(diff)) : '') + '</p>' +
          '<p class="nx-sleep-note">' + (last && last.efficiency != null ? '效率 ' + last.efficiency + '% · ' + esc(eff.text) : '完整日记可计算睡眠效率') + '</p>' +
          '<div class="nx-sleep-rail-actions"><button class="nx-btn ghost small" id="sl-export">导出睡眠 CSV</button>' +
            '<button class="nx-btn ghost small" id="sl-open-baseline">调整目标</button></div>' +
        '</section>' +
        '<details class="nx-panel nx-sleep-more"><summary>更多统计</summary>' + statsHTML(s) + '</details>' +
      '</aside>';
    var main =
      '<div class="nx-sleep-main">' +
        '<section class="nx-panel nx-sleep-card">' +
          '<div class="nx-sleep-head"><div class="nx-sleep-title"><span>🌙</span><div><h2>睡眠</h2><p>提升完整度会越睡越稳，只记时长也有效。</p></div></div>' +
            '<span class="nx-sleep-range">' + esc(rangeText) + '</span></div>' +
          '<div class="sl-quick nx-sleep-quick"><label for="sl-hours">昨晚睡了多久</label>' +
            '<button class="step" data-sl-step="-0.5" title="减少 0.5 小时">−</button>' +
            '<input class="field mv-field" id="sl-hours" type="number" inputmode="decimal" min="0" max="24" step="0.5" value="' + quickHours + '">' +
            '<button class="step" data-sl-step="0.5" title="增加 0.5 小时">＋</button>' +
            '<button class="btn primary" id="sl-save-quick">记一笔</button>' +
            '<span class="nx-sleep-quick-tip">只填小时也能记；不会要求补全问卷。</span></div>' +
          '<div class="bd-err" id="sl-quick-err"></div>' +
          editorHTML() +
          '<div class="sl-range-head nx-sleep-trend-head"><div><b>睡眠趋势 · 近 ' + state.range + ' 晚</b><span>按夜晚去重</span></div>' +
            '<div class="seg seg-inline">' + rangeTabs + '</div></div>' +
          trendHTML(s) +
        '</section>' +
        '<section class="nx-panel nx-sleep-history">' + historyHTML(s) + '</section>' +
        '<section class="nx-panel nx-sleep-remind">' + reminderHTML() + '</section>' +
      '</div>';
    elBody.innerHTML = '<div class="nx-sleep"><div class="nx-sleep-grid">' + main + rail + '</div>' +
      '<div class="nx-sleep-foot"><details class="sl-glossary"><summary>指标怎么算？</summary><p>在床时长 = 上床到最终离床；实际睡眠优先使用你填写的小时数，留空时才按“在床 − SOL − WASO”估算。效率 = 实际睡眠 ÷ 在床。SOL 是入睡潜伏期，WASO 是睡着后到最终醒来的清醒时间；两者都是主观估计，不是设备监测。</p></details>' +
      '<p class="mv-tip">参考范围不是诊断；个人情况、倒班和补觉可能让单日数字不具代表性。持续睡不好或有明显呼吸暂停等情况，请咨询专业人员。</p></div>' +
      '</div>';
    bind();
    updateComputed();
  }

  function findEvent(id) {
    var list = App.Store.allEvents ? App.Store.allEvents() : App.Store.toolEvents(current.id);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function val(id) { var e = elBody.querySelector(id); return e ? e.value : ''; }
  function num(id) { return numberOrNull(val(id)); }
  function checked(id) { var e = elBody.querySelector(id); return !!(e && e.checked); }

  function readFormExtra(quick) {
    var ex = { unit: 'h', source: quick ? 'quick' : 'diary' };
    if (quick) {
      ex.value = num('#sl-hours');
      ex.nightKey = defaultNightKey();
      return ex;
    }
    var ids = {
      bedAt: '#sl-bed', attemptAt: '#sl-attempt', wakeAt: '#sl-wake', outOfBedAt: '#sl-out',
      latencyMin: '#sl-latency', wasoMin: '#sl-waso', awakenings: '#sl-awakenings',
      quality: '#sl-quality', restedness: '#sl-rested', napMin: '#sl-nap', caffeineCount: '#sl-caffeine'
    };
    Object.keys(ids).forEach(function (key) {
      var raw = val(ids[key]);
      if (raw === '') return;
      if (/(Min|awakenings|quality|restedness|napMin|caffeineCount)/.test(key) && key !== 'bedAt') ex[key] = Number(raw);
      else ex[key] = raw;
    });
    var hours = num('#sl-hours-full');
    if (hours != null) ex.value = hours;
    ex.exercise = checked('#sl-exercise');
    ex.sleepAid = val('#sl-aid').trim();
    ex.nightKey = val('#sl-night') || defaultNightKey();
    return ex;
  }

  function eventStartedAt(ex, fallbackNow) {
    var end = parseDateTime(ex.outOfBedAt || ex.wakeAt);
    if (end) return end.toISOString();
    var d = keyToDate(ex.nightKey || defaultNightKey()) || new Date();
    d = new Date(d.getTime() + DAY_MS);
    d.setHours(7, 0, 0, 0);
    return d.toISOString();
  }

  function save(quick, id) {
    var err = elBody.querySelector(quick ? '#sl-quick-err' : '#sl-form-err');
    var note = quick ? '' : val('#sl-note').trim();
    var ex;
    try { ex = readFormExtra(quick); validateExtra(ex); }
    catch (e) { if (err) err.textContent = e.message; return; }
    if (quick && (ex.value == null || ex.value < 0 || ex.value > 24)) {
      if (err) err.textContent = '睡眠时长要在 0–24 小时之间';
      return;
    }
    if (!quick && ex.value == null) {
      var c = compute(ex);
      if (c.hours == null) {
        if (err) err.textContent = '填写实际小时数，或补齐上床、醒来/离床、SOL 和 WASO 后自动计算';
        return;
      }
      ex.value = c.hours;
    }
    var bad = App.Store.checkValue ? App.Store.checkValue(current, ex.value) : null;
    if (bad) { if (err) err.textContent = bad; return; }
    if (!quick && ex.bedAt && (ex.wakeAt || ex.outOfBedAt)) {
      var c = compute(ex);
      if (c.tibMin == null) { if (err) err.textContent = '在床时间无效；请检查日期，且不能超过 24 小时'; return; }
      if ((ex.latencyMin || 0) + (ex.wasoMin || 0) > c.tibMin) {
        if (err) err.textContent = 'SOL 与 WASO 合计不能超过在床时长';
        return;
      }
    }
    var title = '睡眠 ' + Number(ex.value).toFixed(1).replace(/\.0$/, '') + 'h';
    if (ex.quality) title += ' · 质量 ' + ex.quality + '/5';
    try {
      if (id) {
        /* 保留旧备份/未来版本的未知字段；表单中留空的已知项表示清除。 */
        var oldEvent = findEvent(id);
        var mergedExtra = Object.assign({}, oldEvent && oldEvent.extra ? oldEvent.extra : {}, ex);
        App.Store.updateEvent(id, { title: title, note: note, extra: mergedExtra });
        state.editingId = null;
        U.toast('这一晚的睡眠日记已更新');
      } else {
        App.Store.addEvent({
          code: current.code || App.Store.getSettings().lastCode,
          kind: 'sample', toolId: current.id, durationS: 0,
          startedAt: quick ? new Date().toISOString() : eventStartedAt(ex),
          title: title, note: note, extra: ex
        });
        U.toast(quick ? '已记下昨晚睡眠' : '完整睡眠日记已保存');
      }
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
      if (quick) render(current);
      else if (!id) { state.editingId = null; render(current); }
    } catch (e) {
      if (err) err.textContent = e.message;
    }
  }

  function startEdit(id) {
    state.editingId = id;
    render(current);
    var details = elBody.querySelector('#sl-editor');
    if (details) details.open = true;
    var night = elBody.querySelector('#sl-night');
    if (night) night.focus();
  }

  function remove(id) {
    var e = findEvent(id);
    if (!e) return;
    var n = eventEntry(e);
    U.openModal('<h2>删除这条睡眠记录？</h2><p class="sub">' +
      esc(n ? n.nightKey + ' 晚 · ' + hoursText(n.metrics.hours) : e.title) +
      '。删除后该晚统计、趋势、首页与周报告会同步回退；其他同晚记录不会被删除。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="sl-del-cancel">取消</button>' +
      '<button class="btn primary" id="sl-del-ok" style="background:#D9534F">删除这一条</button></div>', function (root) {
        root.querySelector('#sl-del-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#sl-del-ok').addEventListener('click', function () {
          App.Store.removeEvent(id);
          if (state.editingId === id) state.editingId = null;
          U.closeModal();
          U.toast('已删除这条睡眠记录');
          render(current);
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
      });
  }

  function updateComputed() {
    var box = elBody && elBody.querySelector('#sl-computed');
    if (!box) return;
    var ex = readFormExtra(false);
    var c = compute(ex);
    if (!c.tibMin) { box.textContent = '填写上床与最终醒来/离床后，可计算在床时长；跨午夜会自动处理。'; return; }
    var parts = ['在床 ' + minutesToHHMM(c.tibMin)];
    if (c.latencyMin != null) parts.push('SOL ' + c.latencyMin + ' 分');
    if (c.wasoMin != null) parts.push('WASO ' + c.wasoMin + ' 分');
    if (c.hours != null) parts.push('实际睡眠 ' + hoursText(c.hours));
    if (c.efficiency != null) parts.push('效率约 ' + c.efficiency + '%');
    if (c.midpoint) parts.push('睡眠中点约 ' + c.midpoint);
    box.textContent = parts.join(' · ');
  }

  function saveReminder() {
    var err = elBody.querySelector('#sl-remind-err');
    var enabled = checked('#sl-remind-enabled');
    var evening = val('#sl-remind-evening');
    var morning = val('#sl-remind-morning');
    if (!/^\d{2}:\d{2}$/.test(evening) || !/^\d{2}:\d{2}$/.test(morning)) {
      err.textContent = '请填写有效的提醒时间'; return;
    }
    var p = Object.assign({}, current.params || {});
    p.sleepRemind = { enabled: enabled, evening: evening, morning: morning };
    var bandEl = elBody.querySelector('#sl-age-band');
    p.ageBand = bandEl ? bandEl.value : 'auto';
    try {
      App.Store.updateTool(current.id, { params: p });
      err.textContent = '';
      U.toast(enabled ? '提醒与参考设置已保存；应用运行时才会检查提醒' : '提醒与参考设置已保存');
      render(current);
    } catch (e) { err.textContent = e.message; }
  }

  function exportCSV() {
    var text = csv(current);
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '帮手库-睡眠日记-' + dateKey(new Date()) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
    U.toast('睡眠 CSV 已导出');
  }

  function bind() {
    elBody.querySelectorAll('[data-sl-step]').forEach(function (b) {
      b.addEventListener('click', function () {
        var input = elBody.querySelector('#sl-hours');
        var next = clamp((num('#sl-hours') || 0) + Number(b.getAttribute('data-sl-step')), 0, 24);
        input.value = next;
      });
    });
    var quick = elBody.querySelector('#sl-save-quick');
    if (quick) quick.addEventListener('click', function () { save(true); });
    var hours = elBody.querySelector('#sl-hours');
    if (hours) hours.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save(true); } });
    var full = elBody.querySelector('#sl-save-full');
    if (full) full.addEventListener('click', function () { save(false, state.editingId); });
    var cancel = elBody.querySelector('#sl-cancel-edit');
    if (cancel) cancel.addEventListener('click', function () { state.editingId = null; render(current); });
    ['#sl-bed', '#sl-wake', '#sl-out', '#sl-latency', '#sl-waso', '#sl-hours-full'].forEach(function (sel) {
      var input = elBody.querySelector(sel);
      if (input) input.addEventListener('input', updateComputed);
    });
    var fill = elBody.querySelector('#sl-fill-schedule');
    if (fill) fill.addEventListener('click', function () {
      var times = suggestedDateTimes(val('#sl-night') || defaultNightKey());
      elBody.querySelector('#sl-bed').value = times.bed;
      elBody.querySelector('#sl-attempt').value = times.bed;
      elBody.querySelector('#sl-wake').value = times.wake;
      updateComputed();
    });
    elBody.querySelectorAll('[data-sl-range]').forEach(function (b) {
      b.addEventListener('click', function () { state.range = Number(b.getAttribute('data-sl-range')) || 7; render(current); });
    });
    elBody.querySelectorAll('[data-sl-edit]').forEach(function (b) {
      b.addEventListener('click', function () { startEdit(b.getAttribute('data-sl-edit')); });
    });
    elBody.querySelectorAll('[data-sl-del]').forEach(function (b) {
      b.addEventListener('click', function () { remove(b.getAttribute('data-sl-del')); });
    });
    var remindSave = elBody.querySelector('#sl-remind-save');
    if (remindSave) remindSave.addEventListener('click', saveReminder);
    var skip = elBody.querySelector('#sl-remind-skip');
    if (skip) skip.addEventListener('click', function () {
      if (App.Reminder && App.Reminder.skipSleep) App.Reminder.skipSleep(current.id);
      U.toast('今晚不再提醒，明天恢复');
    });
    var mute = elBody.querySelector('#sl-remind-mute');
    if (mute) mute.addEventListener('click', function () {
      if (App.Reminder && App.Reminder.muteSleepToday) App.Reminder.muteSleepToday(current.id);
      U.toast('今天不再提醒睡眠');
    });
    var exportBtn = elBody.querySelector('#sl-export');
    if (exportBtn) exportBtn.addEventListener('click', exportCSV);
    var baseline = elBody.querySelector('#sl-open-baseline');
    if (baseline) baseline.addEventListener('click', function () {
      var btn = document.querySelector('[data-ws-settings]');
      if (btn) btn.click();
      else if (App.Auth && App.Auth.openBaselineEditor) App.Auth.openBaselineEditor();
    });
  }

  App.Sleep = {
    dateKey: dateKey,
    nightKeyFor: nightKeyFor,
    parseDateTime: parseDateTime,
    compute: compute,
    nights: nights,
    summarize: summarize,
    goal: goal,
    range: range,
    judge: judge,
    efficiencyLevel: efficiencyLevel,
    validateExtra: validateExtra,
    csv: csv,
    labels: QUALITY_LABELS,
    render: function (tool, ui, body) {
      U = ui || App.UI;
      elBody = body || document.getElementById('mv-body');
      state.toolId = tool && tool.id;
      render(tool);
    },
    refresh: function () { if (current && elBody && document.contains(elBody)) render(current); }
  };
})(window);
