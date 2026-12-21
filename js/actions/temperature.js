/**
 * temperature.js —— 体温记录的纯规则、统计与就诊摘要。
 *
 * 数据仍由 Store 写进 events；本模块不建第二份账本，也不做诊断。
 * 用药间隔只陈述两条记录之间经过了多久，不判断能否再次用药。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var SITES = {
    axillary: '腋下',
    oral: '口腔',
    ear: '耳温',
    rectal: '肛温'
  };
  var SITE_ALIASES = {
    axillary: 'axillary', '腋下': 'axillary', '腋温': 'axillary',
    oral: 'oral', '口腔': 'oral', '口温': 'oral',
    ear: 'ear', '耳温': 'ear', '耳部': 'ear',
    rectal: 'rectal', '肛温': 'rectal', '直肠': 'rectal'
  };
  var SYMPTOMS = ['咳嗽', '喉咙痛', '头痛', '乏力', '腹泻', '皮疹',
    '呼吸困难', '胸痛', '意识模糊', '抽搐', '颈部僵硬', '尿量明显减少'];

  var RED_FLAGS = [
    '发热持续 3 天以上，或退了又反复',
    '呼吸困难、嘴唇发紫、胸痛',
    '意识模糊、嗜睡难唤醒、抽搐',
    '剧烈头痛、颈部僵硬',
    '皮疹快速扩散，或按压不褪色',
    '明显脱水：尿量很少、口干、喝不进水',
    '婴幼儿、孕妇、老人或免疫低下人群发热',
    '体温超过 41°C，或体温偏低并伴意识/行为异常'
  ];

  /* 固定提示，不根据用户年龄或未知病史推断。 */
  var URGENT = {
    '呼吸困难': '出现呼吸困难时，不要只在家等退热；请尽快就医或联系急救。',
    '胸痛': '胸痛伴随发热或呼吸困难时，请尽快就医评估。',
    '意识模糊': '意识模糊或难以唤醒属于需要立即评估的情况。',
    '抽搐': '出现抽搐请立即联系急救，并注意保护患者避免二次受伤。',
    '颈部僵硬': '剧烈头痛伴颈部僵硬时，请尽快就医。',
    '皮疹快速扩散': '皮疹快速扩散或按压不褪色时，请尽快就医。',
    '尿量明显减少': '尿量明显减少、喝不进水时，需要警惕脱水并尽快评估。'
  };

  function number(value) {
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function normalizeSite(site) {
    if (site == null || site === '') return 'axillary';
    return SITE_ALIASES[String(site).trim()] || null;
  }

  function siteLabel(site) {
    var key = normalizeSite(site);
    return key ? SITES[key] : (site ? String(site) : SITES.axillary);
  }

  /** 参考分界来自常见测量部位差异；不是诊断阈值。 */
  function assess(value, site) {
    var v = number(value);
    if (v == null) return null;
    var s = normalizeSite(site) || 'axillary';
    var feverLine = s === 'ear' ? 38.0 : (s === 'rectal' ? 38.0 : (s === 'oral' ? 37.5 : 37.3));
    var normalHigh = s === 'ear' || s === 'rectal' ? 37.7 : (s === 'oral' ? 37.2 : 37.0);
    var level, label, advice;
    if (v < 36.0) {
      level = 'low'; label = '偏低';
      advice = '先确认测量方式和时间，复测一次；若持续偏低，或伴乏力、意识异常，请及时就医。';
    } else if (v <= normalHigh) {
      level = 'normal'; label = '正常';
      advice = '这次读数在常见参考区间内。有症状仍可继续观察记录，单次读数不等于诊断。';
    } else if (v < feverLine) {
      level = 'border'; label = '临界';
      advice = '处在正常与发热参考线之间。可按身体情况复测，并记录症状和用药。';
    } else if (v < 38.0) {
      level = 'lowFever'; label = '低热';
      advice = '记录低热、补水和休息情况；若持续不退、症状加重或出现红线，请就医。';
    } else if (v < 39.0) {
      level = 'midFever'; label = '中热';
      advice = '继续观察精神状态、饮水和症状；用药只按医嘱或药品说明，不在这里推断剂量。';
    } else if (v < 41.0) {
      level = 'highFever'; label = '高热';
      advice = '高热且精神差、伴随红线症状，或属于婴幼儿、老人、孕妇、免疫低下人群时，请尽快就医。';
    } else {
      level = 'critical'; label = '超高热';
      advice = '超过 41°C 属于紧急情况，请立即联系急救或就医。';
    }
    return {
      level: level,
      label: label,
      advice: advice,
      redFlags: RED_FLAGS.slice(),
      feverLine: feverLine,
      normalHigh: normalHigh,
      isFever: v >= feverLine,
      disclaimer: '以上只是固定参考分级和就医提示，不是诊断，也不能替代医生判断。'
    };
  }

  /** Store 的统一写入/编辑/导入校验。只处理体温工具，不影响其他仪表。 */
  function validateRecord(tool, kind, extra) {
    if (!tool || tool.name !== '体温' || !extra || typeof extra !== 'object') return null;
    if (kind === 'medication') {
      var medicine = String(extra.medicine == null ? '' : extra.medicine).trim();
      var dose = String(extra.dose == null ? '' : extra.dose).trim();
      if (!medicine) return '请填写药名；没有用药可以不记这一条';
      if (medicine.length > 40) return '药名最多 40 个字';
      if (dose.length > 40) return '剂量描述最多 40 个字';
    }
    if (extra.site !== undefined && extra.site !== null && extra.site !== '' && !normalizeSite(extra.site)) {
      return '测量部位不合法，请重新选择';
    }
    if (extra.symptoms !== undefined && extra.symptoms !== null) {
      if (!Array.isArray(extra.symptoms)) return '伴随症状格式不正确';
      if (extra.symptoms.length > 20) return '一次最多记录 20 个症状';
      for (var i = 0; i < extra.symptoms.length; i++) {
        if (typeof extra.symptoms[i] !== 'string' || extra.symptoms[i].trim().length > 30) {
          return '每个症状最多 30 个字';
        }
      }
    }
    return null;
  }

  function eventTime(e) {
    var t = new Date(e && e.startedAt).getTime();
    return isFinite(t) ? t : 0;
  }

  function sortAsc(list) {
    return (list || []).slice().sort(function (a, b) {
      var d = eventTime(a) - eventTime(b);
      if (d) return d;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }

  function isReading(e) {
    return e && e.kind !== 'medication' && e.extra && number(e.extra.value) != null;
  }

  function isMedication(e) {
    return e && e.kind === 'medication' && e.extra && String(e.extra.medicine || '').trim();
  }

  function inRange(e, since, until) {
    var t = eventTime(e);
    if (since != null && t < since) return false;
    if (until != null && t > until) return false;
    return true;
  }

  function round1(n) { return Math.round(n * 10) / 10; }

  /**
   * 汇总一组已经按工具筛过的事件。
   * options.since / until 为毫秒时间戳；不传表示全史。
   */
  function summarize(events, options) {
    options = options || {};
    var list = sortAsc(events).filter(function (e) { return inRange(e, options.since, options.until); });
    var readings = list.filter(isReading);
    var meds = list.filter(isMedication);
    var values = readings.map(function (e) { return number(e.extra.value); });
    var feverCount = 0;
    var symptomCounts = Object.create(null);
    var siteCounts = Object.create(null);
    readings.forEach(function (e) {
      var a = assess(e.extra.value, e.extra.site);
      if (a && a.isFever) feverCount++;
      var site = siteLabel(e.extra.site);
      siteCounts[site] = (siteCounts[site] || 0) + 1;
      (Array.isArray(e.extra.symptoms) ? e.extra.symptoms : []).forEach(function (s) {
        var key = String(s || '').trim();
        if (key) symptomCounts[key] = (symptomCounts[key] || 0) + 1;
      });
    });
    var sum = values.reduce(function (a, b) { return a + b; }, 0);
    var symptoms = Object.keys(symptomCounts).map(function (name) {
      return { name: name, count: symptomCounts[name] };
    }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'); });
    var firstAt = readings.length ? eventTime(readings[0]) : null;
    var lastAt = readings.length ? eventTime(readings[readings.length - 1]) : null;
    var lastIntervalMs = null;
    if (readings.length >= 2) {
      lastIntervalMs = Math.max(0, eventTime(readings[readings.length - 1]) - eventTime(readings[readings.length - 2]));
    }
    return {
      events: list,
      readings: readings,
      medications: meds,
      count: readings.length,
      medicationCount: meds.length,
      min: values.length ? Math.min.apply(null, values) : null,
      max: values.length ? Math.max.apply(null, values) : null,
      avg: values.length ? round1(sum / values.length) : null,
      feverCount: feverCount,
      symptoms: symptoms,
      siteCounts: siteCounts,
      firstAt: firstAt,
      lastAt: lastAt,
      lastIntervalMs: lastIntervalMs,
      spanMs: firstAt != null && lastAt != null ? Math.max(0, lastAt - firstAt) : 0,
      episodes: feverEpisodes(readings, options.episodeGapHours || 12)
    };
  }

  /** 发热读数之间间隔过大，或中间出现非发热读数，就另起一组。 */
  function feverEpisodes(readings, gapHours) {
    var gap = (Number(gapHours) || 12) * 3600000;
    var groups = [];
    var current = null;
    sortAsc(readings).forEach(function (e) {
      var a = assess(e.extra.value, e.extra.site);
      if (!a || !a.isFever) { current = null; return; }
      var t = eventTime(e);
      if (!current || t - current.lastAt > gap) {
        current = { startedAt: t, lastAt: t, count: 0, max: null, events: [] };
        groups.push(current);
      }
      current.count++;
      current.lastAt = t;
      current.events.push(e);
      current.max = current.max == null ? number(e.extra.value) : Math.max(current.max, number(e.extra.value));
    });
    return groups;
  }

  /** 近 28 天、至少 5 条；优先同部位且低于发热线的读数。样本不足返回 null。 */
  function personalBaseline(readings, now, days) {
    var end = now ? new Date(now).getTime() : Date.now();
    var since = end - (Number(days) || 28) * 86400000;
    var recent = sortAsc(readings).filter(function (e) {
      return isReading(e) && eventTime(e) >= since && eventTime(e) <= end;
    });
    var groups = Object.create(null);
    recent.forEach(function (e) {
      var site = normalizeSite(e.extra.site) || 'axillary';
      var a = assess(e.extra.value, site);
      if (!a || a.isFever) return;
      (groups[site] = groups[site] || []).push(number(e.extra.value));
    });
    var best = null;
    Object.keys(groups).forEach(function (site) {
      var vals = groups[site].sort(function (a, b) { return a - b; });
      if (vals.length < 5) return;
      if (!best || vals.length > best.count) best = { site: site, count: vals.length, values: vals };
    });
    if (!best) return { median: null, count: 0, site: null };
    var mid = Math.floor(best.values.length / 2);
    var median = best.values.length % 2 ? best.values[mid] : (best.values[mid - 1] + best.values[mid]) / 2;
    return { median: Math.round(median * 10) / 10, count: best.count, site: best.site };
  }

  /**
   * 为每条用药事件找之前最近的任意/同种用药。
   * 返回以事件 ID 为键的对象，调用方不得据此推断安全剂量。
   */
  function medicationIntervals(events) {
    var lastAny = null;
    var lastByName = Object.create(null);
    var result = Object.create(null);
    sortAsc(events).forEach(function (e) {
      if (!isMedication(e)) return;
      var name = String(e.extra.medicine).trim();
      var key = name.toLocaleLowerCase();
      var same = lastByName[key] || null;
      var t = eventTime(e);
      function interval(prev) {
        if (!prev) return null;
        return { id: prev.id, at: eventTime(prev), ms: Math.max(0, t - eventTime(prev)) };
      }
      result[e.id] = { lastAny: interval(lastAny), lastSame: interval(same) };
      lastAny = e;
      lastByName[key] = e;
    });
    return result;
  }

  function recentMedications(events, limit) {
    var seen = Object.create(null);
    var out = [];
    var list = sortAsc(events).reverse();
    for (var i = 0; i < list.length && out.length < (limit || 4); i++) {
      if (!isMedication(list[i])) continue;
      var ex = list[i].extra;
      var medicine = String(ex.medicine).trim();
      var dose = String(ex.dose || '').trim();
      var key = medicine.toLocaleLowerCase() + '|' + dose;
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ medicine: medicine, dose: dose });
    }
    return out;
  }

  function formatDuration(ms) {
    var mins = Math.round((Number(ms) || 0) / 60000);
    if (mins < 1) return '不足 1 分钟';
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    if (h < 48) return h ? (h + ' 小时' + (m ? ' ' + m + ' 分' : '')) : (m + ' 分钟');
    var days = Math.floor(h / 24);
    return days + ' 天' + (h % 24 ? ' ' + (h % 24) + ' 小时' : '');
  }

  function pad2(n) { return ('0' + n).slice(-2); }
  function dateKey(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function dateTime(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '时间未知';
    return dateKey(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /** 医生摘要只陈述记录事实，不写自动诊断或治疗建议。 */
  function buildReport(events, options) {
    options = options || {};
    var summary = summarize(events, options);
    /* 范围只决定报告列出哪些记录；上次用药可能在范围开始之前，
       因此间隔可以用调用方提供的全史计算，避免第一笔总显示“没有更早记录”。 */
    var intervals = medicationIntervals(options.allEvents || summary.events);
    var lines = [];
    lines.push('体温与用药记录摘要');
    lines.push('生成时间：' + dateTime(options.now || new Date()));
    if (options.rangeLabel) lines.push('记录范围：' + options.rangeLabel);
    lines.push('说明：以下为手动记录的事实整理，不是诊断；请结合医生询问和检查判断。');
    lines.push('');
    if (summary.count) {
      lines.push('体温：' + summary.count + ' 次；最高 ' + summary.max.toFixed(1) + '°C；最低 ' +
        summary.min.toFixed(1) + '°C；平均 ' + summary.avg.toFixed(1) + '°C；达到部位发热参考线 ' +
        summary.feverCount + ' 次。');
      lines.push('首次/最近测量：' + dateTime(summary.firstAt) + ' / ' + dateTime(summary.lastAt) +
        '（记录跨度 ' + formatDuration(summary.spanMs) + '，不是连续监测时长）');
      if (summary.symptoms.length) {
        lines.push('伴随症状：' + summary.symptoms.map(function (s) { return s.name + ' ×' + s.count; }).join('；'));
      }
      if (summary.episodes.length) {
        var ep = summary.episodes[summary.episodes.length - 1];
        lines.push('最近一组发热记录：' + dateTime(ep.startedAt) + ' 至 ' + dateTime(ep.lastAt) +
          '，共 ' + ep.count + ' 次，最高 ' + ep.max.toFixed(1) + '°C；两组之间间隔超过 12 小时或中间出现非发热读数时分组。');
      }
    } else {
      lines.push('体温：所选范围内没有读数。');
    }
    if (summary.medicationCount) {
      var byName = Object.create(null);
      summary.medications.forEach(function (e) {
        var name = String(e.extra.medicine).trim();
        byName[name] = (byName[name] || 0) + 1;
      });
      lines.push('用药记录：' + summary.medicationCount + ' 次（' +
        Object.keys(byName).map(function (name) { return name + ' ×' + byName[name]; }).join('；') +
        '）。剂量与时间按手动记录照录，不代表推荐方案。');
    }
    lines.push('');
    lines.push('完整时间线：');
    var lastDay = '';
    summary.events.forEach(function (e) {
      var d = new Date(e.startedAt);
      var day = isNaN(d.getTime()) ? '日期未知' : dateKey(d);
      if (day !== lastDay) { lines.push(''); lines.push('【' + day + '】'); lastDay = day; }
      var parts = [pad2(d.getHours()) + ':' + pad2(d.getMinutes())];
      if (isReading(e)) {
        var a = assess(e.extra.value, e.extra.site);
        parts.push(Number(e.extra.value).toFixed(1) + '°C（' + siteLabel(e.extra.site) + '·' + a.label + '）');
        if (Array.isArray(e.extra.symptoms) && e.extra.symptoms.length) parts.push('症状：' + e.extra.symptoms.join('、'));
      } else if (isMedication(e)) {
        parts.push('用药：' + e.extra.medicine + (e.extra.dose ? ' ' + e.extra.dose : ''));
        var iv = intervals[e.id];
        if (iv && iv.lastSame) parts.push('距上次同种用药 ' + formatDuration(iv.lastSame.ms));
        else if (iv && iv.lastAny) parts.push('距上次其他用药 ' + formatDuration(iv.lastAny.ms));
      } else {
        parts.push(e.title || '其他记录');
      }
      if (e.note) parts.push('备注：' + e.note);
      lines.push(parts.join('  '));
    });
    if (!summary.events.length) lines.push('所选范围内没有体温或用药记录。');
    lines.push('');
    lines.push('就医红线：呼吸困难/胸痛、意识模糊/抽搐、剧烈头痛或颈部僵硬、皮疹快速扩散、明显脱水、持续发热，以及婴幼儿、孕妇、老人或免疫低下人群发热。');
    return lines.join('\r\n');
  }

  function csvSafe(value) {
    var text = String(value == null ? '' : value);
    return /^[\s\x00-\x1F\x7F]*[=+\-@]/.test(text) ? "'" + text : text;
  }

  function csvCell(value) {
    return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
  }

  /** 保留原有九列，追加药名/剂量，避免旧导出脚本失效。 */
  function csvText(events) {
    var header = ['时间', '类型', '标题', '时长秒', '数值', '单位', '备注', '测量部位', '症状', '药名', '剂量'];
    var lines = [header.map(csvCell).join(',')];
    sortAsc(events).forEach(function (e) {
      var ex = e.extra || {};
      lines.push([
        csvSafe(e.startedAt), csvSafe(e.kind === 'medication' ? '用药' : (e.kind === 'sample' ? '体温' : e.kind)),
        csvSafe(e.title || ''), e.durationS || 0,
        ex.value != null ? csvSafe(ex.value) : '', csvSafe(ex.unit || ''), csvSafe(e.note || ''),
        ex.site ? csvSafe(siteLabel(ex.site)) : '',
        Array.isArray(ex.symptoms) ? csvSafe(ex.symptoms.join('、')) : '',
        ex.medicine ? csvSafe(ex.medicine) : '', ex.dose ? csvSafe(ex.dose) : ''
      ].map(csvCell).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  }

  App.Temperature = {
    SITES: SITES,
    SYMPTOMS: SYMPTOMS,
    RED_FLAGS: RED_FLAGS,
    URGENT: URGENT,
    normalizeSite: normalizeSite,
    siteLabel: siteLabel,
    assess: assess,
    validateRecord: validateRecord,
    summarize: summarize,
    feverEpisodes: feverEpisodes,
    personalBaseline: personalBaseline,
    medicationIntervals: medicationIntervals,
    recentMedications: recentMedications,
    formatDuration: formatDuration,
    buildReport: buildReport,
    csvText: csvText,
    dateTime: dateTime
  };
})(typeof window !== 'undefined' ? window : globalThis);
