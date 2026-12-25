/**
 * mood.js —— 心情快记、情绪/因素标签与记录回看。
 *
 * 产品行为参考：
 * - mrzmyr/pixy-mood-tracker-app（MIT）：多次记录、情绪、标签、备注、
 *   标签峰值与月度/年度统计；本文件是针对帮手库事件模型的独立实现。
 * - ZhuJHua/moodiary（AGPL-3.0）：仅研究心情趋势与标签回看，未复制代码。
 *
 * 数据仍只写 Store 的 sample 事件。value 保持 1–5 分，
 * emotions / factors 是可选扩展；旧记录没有这些字段时不补造。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var SCHEMA = 'mood-v1';
  var MAX_TAGS = 8;
  var MAX_TAG_LENGTH = 12;
  var WEEK_MS = 7 * 86400000;

  /* 五档沿用原有 1–5 分量程，不把「一般」标成异常。 */
  var LEVELS = [
    { value: 1, emoji: '😞', label: '很差', hint: '这会儿很不好受', color: '#D9534F' },
    { value: 2, emoji: '😕', label: '偏低', hint: '有点提不起劲', color: '#E8895B' },
    { value: 3, emoji: '😐', label: '一般', hint: '不好也不坏', color: '#D9A441' },
    { value: 4, emoji: '🙂', label: '不错', hint: '比刚才轻松一些', color: '#65A97C' },
    { value: 5, emoji: '😄', label: '很好', hint: '状态很不错', color: '#4F9D8D' }
  ];

  /* 情绪词与因素分开：前者描述感受，后者描述可能相关的情境。
     不预设二者存在因果关系。 */
  var EMOTIONS = ['开心', '平静', '满足', '感激', '期待', '有活力', '焦虑', '烦躁', '低落', '疲惫', '压力大', '孤独'];
  var FACTORS = ['睡眠', '工作', '学习', '运动', '饮食', '家人', '朋友', '独处', '通勤', '天气', '健康', '经济'];

  function pad2(n) { return ('0' + n).slice(-2); }
  function dayKey(value) {
    var d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function clampScore(value) {
    var n = Number(value);
    return isFinite(n) && n >= 1 && n <= 5 ? n : null;
  }
  function level(value) {
    var n = clampScore(value);
    /* 旧版数字框可能留下 3.5 这类小数。保留原始分值，只在表情与分布归组时
       就近映射到五档，不能因为数组下标不是整数而让整页渲染失败。 */
    return n == null ? null : LEVELS[Math.max(0, Math.min(4, Math.round(n) - 1))];
  }
  function levelLabel(value) {
    var l = level(value);
    return l ? l.label : '未标注';
  }
  function levelEmoji(value) {
    var l = level(value);
    return l ? l.emoji : '🌤';
  }
  function normalizeTags(value) {
    if (value === undefined || value === null || value === '') return [];
    var raw = Array.isArray(value) ? value : String(value).split(/[,，、;；\s]+/);
    var out = [];
    raw.forEach(function (item) {
      var tag = String(item == null ? '' : item).trim().replace(/^#/, '');
      if (!tag || out.indexOf(tag) >= 0) return;
      out.push(tag.slice(0, MAX_TAG_LENGTH));
    });
    return out.slice(0, MAX_TAGS);
  }
  function validateTags(value, field) {
    if (value === undefined || value === null || value === '') return null;
    if (!Array.isArray(value)) return field + '格式不正确';
    if (value.length > MAX_TAGS) return '最多选择 ' + MAX_TAGS + ' 个' + field;
    for (var i = 0; i < value.length; i++) {
      var tag = String(value[i] == null ? '' : value[i]).trim();
      if (!tag) return field + '不能是空标签';
      if (tag.length > MAX_TAG_LENGTH) return '每个标签最多 ' + MAX_TAG_LENGTH + ' 个字';
      if (!/[\u3400-\u9FFF\u3040-\u30FFa-zA-Z0-9]/.test(tag)) return '标签需要包含文字或数字';
      if (App.Store && App.Store.checkText) {
        var textProblem = App.Store.checkText(tag, field);
        if (textProblem) return textProblem;
      }
    }
    return null;
  }
  function validateRecord(tool, kind, extra) {
    if (!tool || tool.name !== '心情' || !extra || typeof extra !== 'object') return null;
    if (extra.schema && extra.schema !== SCHEMA) return '心情记录版本无法识别';
    var bad = validateTags(extra.emotions, '情绪标签') || validateTags(extra.factors, '影响因素');
    if (bad) return bad;
    var occurredAt = extra.occurredAt || extra.recordedAt;
    if (occurredAt !== undefined && occurredAt !== null && occurredAt !== '' && isNaN(new Date(occurredAt).getTime())) {
      return '心情记录时间不合法';
    }
    return null;
  }

  function eventValue(e) {
    return e && e.extra ? clampScore(e.extra.value) : null;
  }

  function entry(e) {
    var value = eventValue(e);
    if (value == null) return null;
    var ex = e.extra || {};
    return {
      id: e.id,
      event: e,
      value: value,
      at: e.startedAt,
      day: dayKey(e.startedAt),
      note: e.note || '',
      emotions: normalizeTags(ex.emotions),
      factors: normalizeTags(ex.factors),
      schema: ex.schema || ''
    };
  }

  function entries(events) {
    return (events || []).map(entry).filter(Boolean).sort(function (a, b) {
      return new Date(b.at) - new Date(a.at);
    });
  }

  function average(values) {
    if (!values.length) return null;
    return Math.round(values.reduce(function (sum, n) { return sum + n; }, 0) / values.length * 10) / 10;
  }

  /** 同日多次记录先取日均，避免记得多的一天在长期趋势里权重过高。 */
  function dailyAverages(list) {
    var byDay = {};
    entries(list).forEach(function (e) {
      if (!e.day) return;
      if (!byDay[e.day]) byDay[e.day] = { day: e.day, values: [], count: 0 };
      byDay[e.day].values.push(e.value);
      byDay[e.day].count++;
    });
    return Object.keys(byDay).sort().map(function (day) {
      var row = byDay[day];
      return { day: day, avg: average(row.values), count: row.count };
    });
  }

  function startOfDay(d) {
    var x = new Date(d || Date.now());
    x.setHours(0, 0, 0, 0);
    return x;
  }
  function weekStart(now) {
    var d = startOfDay(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }

  function summarize(events, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var from = options.since != null ? new Date(options.since) : weekStart(now);
    var list = entries(events).filter(function (e) {
      var t = new Date(e.at).getTime();
      return t >= from.getTime() && t <= now.getTime();
    });
    var distribution = LEVELS.map(function (l) {
      return { value: l.value, label: l.label, emoji: l.emoji, count: 0 };
    });
    list.forEach(function (e) { distribution[level(e.value).value - 1].count++; });

    function tagStats(key) {
      var map = {};
      list.forEach(function (e) {
        e[key].forEach(function (tag) {
          if (!map[tag]) map[tag] = { name: tag, count: 0, total: 0, values: [] };
          map[tag].count++;
          map[tag].total += e.value;
          map[tag].values.push(e.value);
        });
      });
      return Object.keys(map).map(function (name) {
        var row = map[name];
        return { name: name, count: row.count, avg: average(row.values) };
      }).sort(function (a, b) {
        return b.count - a.count || b.avg - a.avg || a.name.localeCompare(b.name, 'zh-CN');
      });
    }

    var days = {};
    list.forEach(function (e) { days[e.day] = true; });
    return {
      count: list.length,
      activeDays: Object.keys(days).length,
      avg: average(list.map(function (e) { return e.value; })),
      distribution: distribution,
      emotions: tagStats('emotions'),
      factors: tagStats('factors'),
      entries: list,
      from: from.toISOString()
    };
  }

  /** 近 n 个自然日：每天一个均值；没有记录的日子保留 null，不补成「一般」。 */
  function trend(events, daysCount, now) {
    var n = Math.max(2, Number(daysCount) || 14);
    var end = startOfDay(now);
    var from = new Date(end);
    from.setDate(from.getDate() - n + 1);
    var daily = {};
    dailyAverages(events).forEach(function (d) { daily[d.day] = d; });
    var out = [];
    for (var i = 0; i < n; i++) {
      var d = new Date(from);
      d.setDate(d.getDate() + i);
      var key = dayKey(d);
      out.push(daily[key] || { day: key, avg: null, count: 0 });
    }
    return out;
  }

  function localDateTimeInput(value) {
    var d = value ? new Date(value) : new Date();
    if (!value) d.setSeconds(0, 0);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function parseOccurredAt(raw) {
    if (!raw) return new Date();
    var d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }

  function titleFor(value, emotions) {
    var l = level(value);
    return '心情 ' + value + '分 · ' + l.label + (emotions.length ? ' · ' + emotions.slice(0, 2).join('/') : '');
  }

  function extraFor(value, emotions, factors, oldExtra) {
    return Object.assign({}, oldExtra || {}, {
      schema: SCHEMA,
      value: value,
      unit: '分',
      moodKey: ['extremely_bad', 'bad', 'neutral', 'good', 'very_good'][level(value).value - 1],
      moodLabel: levelLabel(value),
      emotions: emotions,
      factors: factors
    });
  }

  function contextText(e) {
    var x = entry(e);
    if (!x) return '';
    var bits = [];
    if (x.emotions.length) bits.push('情绪：' + x.emotions.join('、'));
    if (x.factors.length) bits.push('因素：' + x.factors.join('、'));
    if (x.note) bits.push(x.note);
    return bits.join(' · ');
  }

  function customTags(tool) {
    var p = (tool && tool.params) || {};
    return {
      emotions: normalizeTags(p.customEmotions),
      factors: normalizeTags(p.customFactors)
    };
  }

  function allTagOptions(tool) {
    var custom = customTags(tool);
    return {
      emotions: EMOTIONS.concat(custom.emotions.filter(function (x) { return EMOTIONS.indexOf(x) < 0; })),
      factors: FACTORS.concat(custom.factors.filter(function (x) { return FACTORS.indexOf(x) < 0; }))
    };
  }

  App.Mood = {
    SCHEMA: SCHEMA,
    MAX_TAGS: MAX_TAGS,
    LEVELS: LEVELS,
    EMOTIONS: EMOTIONS,
    FACTORS: FACTORS,
    normalizeTags: normalizeTags,
    validateTags: validateTags,
    validateRecord: validateRecord,
    dayKey: dayKey,
    level: level,
    levelLabel: levelLabel,
    levelEmoji: levelEmoji,
    eventValue: eventValue,
    entries: entries,
    average: average,
    dailyAverages: dailyAverages,
    summarize: summarize,
    trend: trend,
    weekStart: weekStart,
    localDateTimeInput: localDateTimeInput,
    parseOccurredAt: parseOccurredAt,
    titleFor: titleFor,
    extraFor: extraFor,
    contextText: contextText,
    allTagOptions: allTagOptions,
    _WEEK_MS: WEEK_MS
  };

  /* ---------- 专属页面与编辑 ---------- */

  var page = { tool: null, body: null, U: null, score: 3, emotions: [], factors: [], note: '', at: '' };

  function esc(value) { return page.U ? page.U.esc(value) : String(value == null ? '' : value); }
  function toolEvents() { return App.Store.toolEvents(page.tool.id); }
  function findEvent(id) { return App.Store.allEvents().filter(function (e) { return e.id === id; })[0] || null; }
  function resetDraft() { page.score = 3; page.emotions = []; page.factors = []; page.note = ''; page.at = ''; }

  function syncDraft() {
    if (!page.body || !page.body.querySelector('#mood-page')) return;
    var note = page.body.querySelector('#mood-note');
    var at = page.body.querySelector('#mood-at');
    var number = page.body.querySelector('#mood-number');
    if (note) page.note = note.value;
    if (at) page.at = at.value;
    if (number) page.score = number.value === '' ? null : clampScore(number.value);
  }

  function chipHTML(group, value, selected) {
    return '<button type="button" class="mood-chip' + (selected ? ' is-on' : '') + '"' +
      ' data-mood-toggle="' + esc(group) + '" data-mood-value="' + esc(value) + '"' +
      ' aria-pressed="' + (selected ? 'true' : 'false') + '">' + esc(value) + '</button>';
  }

  function tagGroupHTML(group, title, hint) {
    var options = allTagOptions(page.tool)[group];
    var selected = page[group];
    return '<div class="mood-tag-group" data-mood-group="' + esc(group) + '">' +
      '<div class="mood-field-head"><b>' + esc(title) + '</b><span>' + esc(hint) + '</span></div>' +
      '<div class="mood-chips" id="mood-chips-' + esc(group) + '">' +
      options.map(function (tag) { return chipHTML(group, tag, selected.indexOf(tag) >= 0); }).join('') +
      '</div>' +
      '<div class="mood-custom-tag">' +
      '<input class="field" id="mood-new-' + esc(group) + '" maxlength="12" placeholder="自定义一个标签，最多 12 字">' +
      '<button type="button" class="btn ghost sm" data-mood-add-tag="' + esc(group) + '">添加</button>' +
      '</div></div>';
  }

  function scoreButtonsHTML() {
    return LEVELS.map(function (l) {
      return '<button type="button" class="mood-score' + (page.score === l.value ? ' is-on' : '') +
        '" data-mood-score="' + l.value + '" aria-pressed="' + (page.score === l.value) + '"' +
        ' aria-label="' + esc(l.value + '分 ' + l.label) + '" style="--mood-level:' + l.color + '">' +
        '<span>' + l.emoji + '</span><b>' + esc(l.label) + '</b><small>' + l.value + ' 分</small></button>';
    }).join('');
  }

  function trendHTML() {
    var days = trend(toolEvents(), 14);
    var bars = days.map(function (d) {
      var l = level(d.avg);
      var height = d.avg == null ? 4 : 18 + (d.avg - 1) / 4 * 82;
      return '<div class="mood-trend-day' + (d.count ? ' has-value' : '') + '" title="' +
        esc(d.day + (d.avg == null ? ' · 无记录' : ' · 日均 ' + d.avg + ' 分 · ' + d.count + ' 条')) + '">' +
        '<span class="mood-trend-track"><i style="height:' + height.toFixed(1) + '%;' +
        (l ? 'background:' + l.color : '') + '"></i></span>' +
        '<small>' + esc(d.day.slice(5).replace('-', '/')) + '</small></div>';
    }).join('');
    var valid = days.filter(function (d) { return d.avg != null; });
    var avg = valid.length ? average(valid.map(function (d) { return d.avg; })) : null;
    return '<div class="mood-trend"><div class="mood-section-head"><div><h3>近 14 天</h3><p>同一天多次记录先取日均；空白代表没有记录。</p></div>' +
      '<b>' + (avg == null ? '样本不足' : avg + ' 分 · 日均') + '</b></div>' +
      '<div class="mood-trend-bars">' + bars + '</div></div>';
  }

  function distributionHTML(summary) {
    var max = Math.max.apply(null, summary.distribution.map(function (x) { return x.count; }).concat([1]));
    var rows = summary.distribution.map(function (x) {
      var l = level(x.value);
      return '<div class="mood-dist-row"><span>' + x.emoji + ' ' + esc(x.label) + '</span>' +
        '<div><i style="width:' + (x.count / max * 100).toFixed(1) + '%;background:' + l.color + '"></i></div>' +
        '<b>' + x.count + '</b></div>';
    }).join('');
    function tagsHTML(tags, empty) {
      if (!tags.length) return '<p class="mood-empty-small">' + esc(empty) + '</p>';
      return tags.slice(0, 8).map(function (t) {
        return '<div class="mood-tag-stat"><span>' + esc(t.name) + '</span><b>' + t.count + ' 次</b><em>' + t.avg + ' 分</em></div>';
      }).join('');
    }
    return '<div class="mood-week"><div class="mood-section-head"><div><h3>本周回看</h3><p>' +
      (summary.count ? summary.count + ' 条记录 · ' + summary.activeDays + ' 个记录日 · 平均 ' + summary.avg + ' 分' : '本周还没有记录') +
      '</p></div><span class="mood-nonjudgment">只呈现事实，不做心理评判</span></div>' +
      '<div class="mood-week-grid"><div class="mood-distribution"><h4>心情分布</h4>' + rows + '</div>' +
      '<div class="mood-tag-stats"><h4>常见情绪</h4>' + tagsHTML(summary.emotions, '记录时可选情绪词，之后会在这里汇总。') + '</div>' +
      '<div class="mood-tag-stats"><h4>相关因素</h4>' + tagsHTML(summary.factors, '睡眠、工作、朋友等因素可选择性记录。') + '</div></div>' +
      '<p class="mood-causality">标签平均分只描述共同出现的记录，不能据此推断某个因素导致了心情变化。</p></div>';
  }

  function recentHTML() {
    var list = entries(toolEvents()).slice(0, 7);
    if (!list.length) return '<div class="mood-empty">还没有心情记录。先选一个最接近的感受；标签和备注都可以不填。</div>';
    return list.map(function (e) {
      var d = new Date(e.at);
      var context = [];
      if (e.emotions.length) context.push(e.emotions.join('、'));
      if (e.factors.length) context.push(e.factors.join('、'));
      if (e.note) context.push(e.note);
      return '<div class="mood-record" data-mood-eid="' + esc(e.id) + '">' +
        '<span class="mood-record-emoji" style="--mood-level:' + level(e.value).color + '">' + level(e.value).emoji + '</span>' +
        '<div class="mood-record-copy"><b>' + esc(level(e.value).label + ' · ' + e.value + ' 分') + '</b>' +
        '<time>' + esc(d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) + ' ' +
          d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })) + '</time>' +
        (context.length ? '<p>' + esc(context.join(' · ')) + '</p>' : '') + '</div>' +
        '<div class="mood-record-actions"><button type="button" class="btn ghost sm" data-mood-edit="' + esc(e.id) + '">改</button>' +
        '<button type="button" class="btn ghost sm" data-mood-del="' + esc(e.id) + '">删</button></div></div>';
    }).join('');
  }

  function paintSelection() {
    if (!page.body) return;
    page.body.querySelectorAll('[data-mood-score]').forEach(function (b) {
      var on = Number(b.getAttribute('data-mood-score')) === page.score;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var number = page.body.querySelector('#mood-number');
    if (number && document.activeElement !== number) number.value = page.score == null ? '' : page.score;
    var current = page.body.querySelector('#mood-current');
    var l = level(page.score);
    if (current) {
      if (l) {
        current.innerHTML = '<span>' + l.emoji + '</span><div><b>' + esc(l.label) + '</b><small>' + esc(l.hint) + '</small></div>';
        current.style.setProperty('--mood-level', l.color);
      } else {
        current.innerHTML = '<span>🌤</span><div><b>先选一个分数</b><small>有效范围是 1–5 分</small></div>';
        current.style.setProperty('--mood-level', '#F2A65A');
      }
    }
  }

  function render(tool, U, body, options) {
    options = options || {};
    var changed = !page.tool || page.tool.id !== tool.id;
    var wasOpen = false;
    if (!changed && !options.resetDraft && page.body && page.body.querySelector('#mood-more')) {
      syncDraft();
      wasOpen = page.body.querySelector('#mood-more').open;
    }
    page.tool = tool; page.U = U; page.body = body;
    if (changed) resetDraft();
    if (page.score == null) page.score = 3;
    var summary = summarize(toolEvents());
    body.innerHTML = '<div class="nx-metric nx-mood theme-mood" id="mood-page">' +
      '<article class="nx-metric-hero nx-mood-hero">' +
        '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
          '<span class="nx-eyebrow">MOOD WEATHER</span><h2>🌤 心情</h2>' +
          '<p>先选一个最接近的感受；情绪词、因素和备注都可以留空。</p>' +
          '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
        '<div class="nx-mood-stage">' +
          '<div class="mood-current" id="mood-current"></div>' +
          '<div class="mood-scores" role="radiogroup" aria-label="选择最接近的心情">' + scoreButtonsHTML() + '</div>' +
          '<div class="mood-save-line"><button type="button" class="nx-btn primary" id="mood-save">记下这笔</button>' +
          '<span>只选表情也能保存；不会覆盖之前的记录。</span></div>' +
          '<div class="bd-err" id="mood-error" role="alert"></div>' +
        '</div>' +
        '<div class="nx-mood-stat"><span>本周回看</span><b>' + (summary.count ? summary.count + ' 条' : '还没有记录') + '</b>' +
          '<small>' + (summary.count ? summary.activeDays + ' 个记录日 · 平均 ' + summary.avg + ' 分' : '记录只保存在本机') + '</small>' +
          '<button type="button" class="nx-mood-history-btn" data-mood-history>完整历史 ›</button></div>' +
      '</article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
        '<section class="nx-panel nx-mood-detail">' +
          '<details class="mood-more" id="mood-more"' + (wasOpen ? ' open' : '') + '><summary>情绪词 / 相关因素 / 备注 / 补记时间 <em>都可留空</em></summary>' +
          '<div class="mood-more-body">' + tagGroupHTML('emotions', '情绪词', '描述感受，最多 8 个') +
          tagGroupHTML('factors', '相关因素', '只是可能相关，不作因果判断') +
          '<label class="modal-field"><span class="field-label">备注（可选，最多 200 字）</span>' +
          '<textarea class="field" id="mood-note" maxlength="200" rows="2" placeholder="例如：下班后走了走，轻松了一点。不必写原因。">' + esc(page.note) + '</textarea></label>' +
          '<div class="mood-inline-grid"><label class="modal-field"><span class="field-label">实际发生时间</span>' +
          '<input class="field" id="mood-at" type="datetime-local" value="' + esc(page.at) + '"></label>' +
          '<label class="modal-field"><span class="field-label">也可以直接填分数</span>' +
          '<input class="field" id="mood-number" type="number" min="1" max="5" step="1" value="' + page.score + '"></label></div>' +
          '</div></details>' +
        '</section>' +
        '<section class="nx-panel nx-mood-recent"><div class="mood-section-head"><div><h3>最近记录</h3>' +
          '<p>最近 7 笔；完整历史支持日期筛选、CSV 导出和撤销删除。</p></div>' +
          '<button type="button" class="btn ghost sm" data-mood-history>完整历史</button></div>' +
          '<div class="mood-records">' + recentHTML() + '</div></section>' +
        '<section class="nx-panel nx-mood-week">' + distributionHTML(summary) + '</section>' +
      '</div><aside class="nx-metric-rail">' +
        '<section class="nx-panel nx-mood-trend">' + trendHTML() + '</section>' +
        '<section class="nx-panel nx-mood-note"><span class="nx-eyebrow">LOCAL ONLY</span><h3>只属于你</h3>' +
          '<p>这些内容只保存在当前本地档案，不上传。心情记录不是心理测评，也不用于判断你是否患有任何疾病。</p></section>' +
        '<section class="nx-panel nx-metric-tips"><span class="nx-eyebrow">TIPS</span><h3>记录建议</h3><ul>' +
          '<li>选最接近当下感受的表情就够了，不必给原因。</li>' +
          '<li>一天可以记多次；回看时同日先取日均。</li>' +
          '<li>标签只表示同时出现，不推断谁导致了谁。</li></ul></section>' +
      '</aside></div></div>';
    paintSelection();
    bindPage();
  }

  function bindPage() {
    if (page.body.__moodBound) return;
    page.body.__moodBound = true;
    page.body.addEventListener('click', function (ev) {
      var score = ev.target.closest('[data-mood-score]');
      if (score) {
        page.score = Number(score.getAttribute('data-mood-score'));
        paintSelection();
        return;
      }
      var toggle = ev.target.closest('[data-mood-toggle]');
      if (toggle) {
        var group = toggle.getAttribute('data-mood-toggle');
        var value = toggle.getAttribute('data-mood-value');
        var list = page[group];
        var at = list.indexOf(value);
        if (at >= 0) list.splice(at, 1);
        else {
          if (list.length >= MAX_TAGS) { UToast('最多选择 ' + MAX_TAGS + ' 个标签'); return; }
          list.push(value);
        }
        toggle.classList.toggle('is-on');
        toggle.setAttribute('aria-pressed', list.indexOf(value) >= 0 ? 'true' : 'false');
        return;
      }
      var add = ev.target.closest('[data-mood-add-tag]');
      if (add) { addCustomTag(add.getAttribute('data-mood-add-tag')); return; }
      if (ev.target.closest('#mood-save')) { saveNew(); return; }
      if (ev.target.closest('[data-mood-history]')) {
        if (App.Workspace) App.Workspace.openHistory({ tool: page.tool });
        return;
      }
      var edit = ev.target.closest('[data-mood-edit]');
      if (edit) { openEditor(edit.getAttribute('data-mood-edit')); return; }
      var del = ev.target.closest('[data-mood-del]');
      if (del) { confirmDelete(del.getAttribute('data-mood-del')); }
    });
    page.body.addEventListener('input', function (ev) {
      if (ev.target.id === 'mood-note') page.note = ev.target.value;
      if (ev.target.id === 'mood-at') page.at = ev.target.value;
      if (ev.target.id === 'mood-number') {
        page.score = ev.target.value === '' ? null : clampScore(ev.target.value);
        paintSelection();
      }
    });
    page.body.addEventListener('change', function (ev) {
      if (ev.target.id === 'mood-at') page.at = ev.target.value;
    });
  }

  function UToast(message, action) { if (page.U && page.U.toast) page.U.toast(message, action); }
  function errorEl() { return page.body.querySelector('#mood-error'); }

  function addCustomTag(group) {
    syncDraft();
    var input = page.body.querySelector('#mood-new-' + group);
    if (!input) return;
    var value = input.value.trim().replace(/^#/, '');
    var problem = validateTags([value], '标签') || (App.Store.checkText ? App.Store.checkText(value, '标签') : null);
    if (problem) { UToast(problem); input.focus(); return; }
    if (page[group].length >= MAX_TAGS) { UToast('最多选择 ' + MAX_TAGS + ' 个标签'); return; }
    var custom = customTags(page.tool)[group];
    var isNewCustom = custom.indexOf(value) < 0;
    if (isNewCustom) custom.push(value);
    var wasSelected = page[group].indexOf(value) >= 0;
    if (!wasSelected) page[group].push(value);
    var params = Object.assign({}, page.tool.params || {});
    params[group === 'emotions' ? 'customEmotions' : 'customFactors'] = custom;
    var wasOpen = !!(page.body.querySelector('#mood-more') || {}).open;
    try {
      App.Store.updateTool(page.tool.id, { params: params });
      /* tools 事件会重绘心情页；重绘后保持高级区展开和新标签选中。 */
      var more = page.body.querySelector('#mood-more');
      if (more && wasOpen) more.open = true;
      var nextInput = page.body.querySelector('#mood-new-' + group);
      if (nextInput) nextInput.value = '';
      UToast('自定义标签已保存，之后也能继续选用');
    } catch (e) {
      if (isNewCustom) custom.pop();
      if (!wasSelected) page[group].pop();
      UToast(e.message);
    }
  }

  function saveNew() {
    syncDraft();
    var err = errorEl();
    if (err) err.textContent = '';
    var value = clampScore(page.score);
    if (value == null) { if (err) err.textContent = '请选择 1–5 分，或直接填写一个分数'; return; }
    var problem = App.Store.checkValue(page.tool, value);
    if (problem) { if (err) err.textContent = problem; return; }
    problem = App.Store.checkDay(page.tool, value);
    if (problem) { if (err) err.textContent = problem; return; }
    problem = App.Store.checkHour(page.tool, value);
    if (problem) { if (err) err.textContent = problem; return; }
    var occurredAt = parseOccurredAt(page.at);
    if (!occurredAt) { if (err) err.textContent = '发生时间不合法，请重新选择'; return; }
    var note = page.note.trim();
    var emotions = normalizeTags(page.emotions);
    var factors = normalizeTags(page.factors);
    try {
      App.Store.addEvent({
        code: page.tool.code,
        kind: 'sample',
        toolId: page.tool.id,
        durationS: 0,
        startedAt: occurredAt,
        title: titleFor(value, emotions),
        note: note,
        extra: extraFor(value, emotions, factors)
      });
      page.emotions = []; page.factors = []; page.note = ''; page.at = '';
      page.score = value;
      UToast('已记下这笔心情');
      render(page.tool, page.U, page.body, { resetDraft: true });
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    } catch (e) { if (err) err.textContent = e.message; }
  }

  function openEditor(eventId, options) {
    options = options || {};
    var event = findEvent(eventId);
    if (!event) return;
    var x = entry(event);
    var ex = event.extra || {};
    var returnToHistory = !!options.returnToHistory;
    var historyTool = options.tool || page.tool;
    var finished = false;
    var root = App.UI.openModal(
      '<div class="mood-editor"><span class="hb-eyebrow">EDIT MOOD</span><h2>修改这次心情</h2>' +
      '<p class="sub">原始记录时间可以更正；情绪、因素和备注都会同步到历史与导出。</p>' +
      '<div class="mood-inline-grid"><label><span>心情分数</span><select class="field" id="mood-edit-score">' +
      LEVELS.map(function (l) {
        return '<option value="' + l.value + '"' + (x.value === l.value ? ' selected' : '') + '>' +
          l.emoji + ' ' + l.value + ' 分 · ' + l.label + '</option>';
      }).join('') + '</select></label>' +
      '<label><span>实际发生时间</span><input class="field" id="mood-edit-at" type="datetime-local" value="' +
      esc(localDateTimeInput(event.startedAt)) + '"></label></div>' +
      '<label><span>情绪词（用逗号分隔，最多 8 个）</span><input class="field" id="mood-edit-emotions" maxlength="160" value="' +
      esc(x.emotions.join('，')) + '"></label>' +
      '<label><span>相关因素（用逗号分隔，最多 8 个）</span><input class="field" id="mood-edit-factors" maxlength="160" value="' +
      esc(x.factors.join('，')) + '"></label>' +
      '<label><span>备注</span><textarea class="field" id="mood-edit-note" maxlength="200" rows="3">' + esc(event.note || '') + '</textarea></label>' +
      '<div class="bd-err" id="mood-edit-error"></div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="mood-edit-cancel">取消</button>' +
      '<button type="button" class="btn primary" id="mood-edit-save">保存修改</button></div></div>',
      function (modal) {
        function closeBack() {
          App.UI.closeModal();
          if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
        }
        modal.querySelector('#mood-edit-cancel').addEventListener('click', closeBack);
        modal.querySelector('#mood-edit-save').addEventListener('click', function () {
          var value = clampScore(modal.querySelector('#mood-edit-score').value);
          var at = parseOccurredAt(modal.querySelector('#mood-edit-at').value);
          var rawEmotions = modal.querySelector('#mood-edit-emotions').value.split(/[,，、;；]+/).map(function (s) { return s.trim(); }).filter(Boolean);
          var rawFactors = modal.querySelector('#mood-edit-factors').value.split(/[,，、;；]+/).map(function (s) { return s.trim(); }).filter(Boolean);
          var err = modal.querySelector('#mood-edit-error');
          var problem = validateTags(rawEmotions, '情绪标签') || validateTags(rawFactors, '影响因素');
          if (!at) problem = '发生时间不合法';
          if (!value) problem = '请选择 1–5 分';
          if (!problem) problem = App.Store.checkValue(historyTool, value) ||
            App.Store.checkDay(historyTool, value, at, event.id) ||
            App.Store.checkHour(historyTool, value, at, event.id);
          if (problem) { err.textContent = problem; return; }
          var emotions = normalizeTags(rawEmotions), factors = normalizeTags(rawFactors);
          try {
            App.Store.updateEvent(event.id, {
              startedAt: at,
              title: titleFor(value, emotions),
              note: modal.querySelector('#mood-edit-note').value.trim(),
              extra: extraFor(value, emotions, factors, ex)
            });
            finished = true;
            App.UI.closeModal();
            UToast('心情记录已修改');
            if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
            else if (page.tool) render(page.tool, page.U, page.body);
            if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          } catch (e) { err.textContent = e.message; }
        });
      },
      function () {
        if (returnToHistory && !finished && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
      }
    );
    return root;
  }

  function confirmDelete(eventId, options) {
    options = options || {};
    var event = findEvent(eventId);
    if (!event) return;
    var x = entry(event);
    var returnToHistory = !!options.returnToHistory;
    var historyTool = options.tool || page.tool;
    App.UI.openModal(
      '<h2>删掉这笔心情？</h2><p class="sub">' + esc(new Date(event.startedAt).toLocaleString('zh-CN')) +
      ' · ' + esc(x.value + ' 分 ' + levelLabel(x.value)) + '</p>' +
      '<p class="sub">删除后趋势、周摘要和 CSV 会同步更新；确认后的一小段时间内可以撤销。</p>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="mood-del-cancel">取消</button>' +
      '<button type="button" class="btn primary" id="mood-del-ok" style="background:#D9534F">确认删除</button></div>',
      function (root) {
        function cancel() {
          App.UI.closeModal();
          if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
        }
        root.querySelector('#mood-del-cancel').addEventListener('click', cancel);
        root.querySelector('#mood-del-ok').addEventListener('click', function () {
          var removed;
          try { removed = App.Store.removeEvent(event.id); }
          catch (e) { UToast(e.message); return; }
          App.UI.closeModal();
          if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
          else if (page.tool) render(page.tool, page.U, page.body);
          UToast('已删除这笔心情', {
            label: '撤销删除', duration: 8000,
            onClick: function () {
              App.Store.restoreDeletedEvent(removed.undoToken);
              UToast('已恢复原记录');
              if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
              else if (page.tool) render(page.tool, page.U, page.body);
              if (App.Hub && App.Hub.refresh) App.Hub.refresh();
            }
          });
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
      }
    );
  }

  App.Mood.render = render;
  App.Mood.openEditor = openEditor;
  App.Mood.confirmDelete = confirmDelete;
})(window);
