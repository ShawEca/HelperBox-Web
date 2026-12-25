/**
 * weight-page.js —— 体重工具的专属交互。
 * 默认只显示数值输入与保存；补记、备注、范围和历史编辑在展开区/弹窗中。
 * 所有计算委托 App.Weight，所有写入仍走 Store。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var current = null;
  var U = null;
  var body = null;
  var chart = null;
  var range = '3m';
  var resizeBound = false;
  var delegated = false;

  function W() { return App.Weight; }
  function P() { return (current && current.params) || {}; }
  function unit() { return W().normalizeUnit(P().unit); }
  function events() { return current ? App.Store.toolEvents(current.id) : []; }
  function profile() {
    return App.Auth && App.Auth.getProfile ? App.Auth.getProfile() : null;
  }
  function goal() { return W().goalInfo(current, profile(), App.Baseline); }
  function goalText() {
    var g = goal();
    if (!g.hasTarget) return '未设置目标';
    var typeLabel = g.goalType === 'lose' ? '减脂' : g.goalType === 'gain' ? '增肌' : '保持';
    return (typeLabel + '目标 ' + W().display(g.targetKg, unit()) + ' ' + unit() +
      '（' + (g.source || '手动') + '）');
  }

  function step() { return unit() === 'lb' ? 0.1 : (Number(P().step) || 0.1); }
  function digits() { return unit() === 'lb' ? 1 : 1; }
  function fmt(kg) { return W().display(kg, unit(), digits()); }
  function delta(kg) {
    if (kg == null) return '—';
    var n = W().fromKg(kg, unit());
    return (n > 0 ? '+' : '') + n.toFixed(1) + ' ' + unit();
  }
  function pad2(n) { return ('0' + n).slice(-2); }
  function localDateTime(value) {
    var d = value ? new Date(value) : new Date();
    if (isNaN(d.getTime())) return '';
    if (!value) d.setSeconds(0, 0);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function dateTimeText(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '时间未知';
    return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) + ' ' +
      d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  function latest() {
    var list = events();
    for (var i = 0; i < list.length; i++) {
      var kg = W().eventKg(list[i], P().unit);
      if (kg != null) return { event: list[i], kg: kg };
    }
    return null;
  }

  function context(e) {
    var ex = (e && e.extra) || {};
    var bits = [];
    if (ex.weighContext) bits.push(ex.weighContext);
    if (e && e.note) bits.push(e.note);
    return bits.join(' · ');
  }

  function titleFor(displayValue, note) {
    return '体重 ' + Number(displayValue).toFixed(1) + unit() + (note ? ' · ' + note.slice(0, 24) : '');
  }

  function extraFor(displayValue, oldExtra) {
    var rounded = Math.round(Number(displayValue) * 10) / 10;
    var kg = W().toKg(rounded, unit());
    return Object.assign({}, oldExtra || {}, {
      schema: 'weight-v1',
      value: rounded,
      unit: unit(),
      kg: Math.round(kg * 10000) / 10000
    });
  }

  function goalCard(trendInfo, latestReading) {
    var g = goal();
    var currentKg = trendInfo && trendInfo.enough ? trendInfo.currentKg : (latestReading ? latestReading.kg : null);
    var assess = W().goalAssessment(currentKg, g);
    var eta = W().targetEta(trendInfo, g);
    var source = g.hasTarget
      ? g.source + (g.goalType === 'maintain' ? ' · 保持范围 ±' + fmt(g.toleranceKg) + ' ' + unit() : '')
      : '可在「我的 → 生活基准 → 目标」设置';
    var etaText = eta ? '按近 28 天节奏的数学估算：约 ' + eta.days + ' 天后进入目标区，不代表实际效果承诺。'
      : (trendInfo && trendInfo.enough ? '近期方向不明确或未朝向目标，暂不估算日期。'
        : '至少 7 个称重日且跨度 7 天后，才评估变化速度。');
    return '<div class="weight-goal ' + U.esc(assess.state) + '">' +
      '<div><span>目标与趋势</span><b>' + U.esc(assess.text) + '</b><small>' + U.esc(source) + '</small></div>' +
      '<button class="btn ghost sm" id="weight-open-profile" type="button">管理个人目标</button>' +
      '<p>' + U.esc(etaText) + '</p></div>';
  }

  function statsHTML(week, comparison, trendInfo, baselineInfo) {
    var avg = week.averageKg == null ? '—' : fmt(week.averageKg);
    var compare = comparison.deltaKg == null ? '上周称重日不足，暂不比较'
      : '较上周日均 ' + delta(comparison.deltaKg);
    var speed = trendInfo.enough && trendInfo.weeklyChangeKg != null
      ? delta(trendInfo.weeklyChangeKg) + ' / 周' : '样本不足';
    return '<div class="weight-stat-grid">' +
      '<div><span>本周日均</span><b>' + avg + ' ' + unit() + '</b><small>' + week.count + ' 个称重日 · 同日多次只算一次</small></div>' +
      '<div><span>周间变化</span><b>' + (comparison.deltaKg == null ? '—' : delta(comparison.deltaKg)) + '</b><small>' + compare + '</small></div>' +
      '<div><span>近 28 天趋势</span><b>' + speed + '</b><small>' + trendInfo.count + ' 个称重日 · 按日期回归</small></div>' +
      '<div><span>近 14 天中位</span><b>' + (baselineInfo.median == null ? '样本不足' : fmt(baselineInfo.median) + ' ' + unit()) + '</b><small>' + baselineInfo.count + ' 个称重日 · 至少 ' + baselineInfo.minDays + ' 天</small></div>' +
      '</div>';
  }

  function recordsHTML() {
    var list = events().filter(function (e) { return W().eventKg(e, P().unit) != null; }).slice(0, 6);
    var rows = list.map(function (e) {
      var kg = W().eventKg(e, P().unit);
      return '<div class="tm-row weight-row" data-eid="' + U.esc(e.id) + '">' +
        '<time>' + dateTimeText(e.startedAt) + '</time>' +
        '<div class="tm-row-main"><b>' + fmt(kg) + ' ' + unit() + '</b>' +
        '<span>' + U.esc(context(e) || '未填写备注') + '</span></div>' +
        '<button class="btn ghost sm" data-weight-edit="' + U.esc(e.id) + '">改</button>' +
        '<button class="btn ghost sm tm-del" data-weight-del="' + U.esc(e.id) + '">删</button></div>';
    }).join('');
    return '<details class="tm-history weight-history" open><summary>最近称重 <em>最近 ' +
      list.length + ' 条 · 完整记录请点上方「历史记录」</em></summary>' +
      '<div class="tm-rows">' + (rows || '<div class="tm-empty">还没有记录。直接在上面记一笔，或展开补记。</div>') + '</div>' +
      '<div class="tm-actions"><button class="btn ghost sm" data-weight-add="1">＋ 补记一次</button></div></details>';
  }

  function rangeButtons() {
    var ranges = [['1m', '1 月'], ['3m', '3 月'], ['6m', '6 月'], ['1y', '1 年'], ['all', '全部']];
    return '<div class="weight-ranges" role="group" aria-label="趋势范围">' + ranges.map(function (r) {
      return '<button type="button" data-weight-range="' + r[0] + '" class="' + (range === r[0] ? 'active' : '') + '">' + r[1] + '</button>';
    }).join('') + '</div>';
  }

  function render(tool, ui, host) {
    current = tool;
    U = ui || App.UI;
    body = host || document.getElementById('mv-body');
    if (!body) return;
    range = P().range || '3m';
    var all = events();
    var last = latest();
    var trendInfo = W().trend(all, { days: 28 });
    var comparison = W().weekComparison(all);
    var week = comparison.thisWeek;
    var baselineInfo = W().baseline(all, { days: 14, minDays: 5 });
    var inputKg = last ? last.kg : null;
    var inputValue = inputKg == null ? '' : W().fromKg(inputKg, unit()).toFixed(1);
    var shownKg = trendInfo.enough ? trendInfo.currentKg : (last ? last.kg : null);
    var assess = W().goalAssessment(shownKg, goal());

    body.innerHTML =
      '<div class="nx-metric nx-weight theme-weight">' +
        '<article class="nx-metric-hero">' +
          '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
            '<span class="nx-eyebrow">WEIGH-IN STATION</span><h2>⚖️ 体重</h2>' +
            '<p>按实际称重日期记录；短期波动只记录事实，不据此作医学判断。</p>' +
            '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
          '<div class="nx-mh-big nx-weight-big"><b id="weight-num">' + (last ? fmt(last.kg) : '—') + '</b>' +
            '<span>' + unit() + '</span>' +
            '<div class="mv-judge ' + (assess.state === 'reached' ? 'ok' : '') + '">' +
            U.esc(last ? assess.text : '还没有称重，先记第一个数') + '</div>' +
            '<small>' + (last ? '最近一次 ' + dateTimeText(last.event.startedAt) : '记录只保存在本机') + '</small></div>' +
          '<div class="nx-mh-quick"><span>快捷记录</span>' +
            '<button type="button" data-weight-add="1">＋ 补记一次</button>' +
            '<button type="button" data-ws-history="1">查看称重历史</button>' +
            '<button type="button" data-ws-guide="1">? 怎么称</button></div>' +
        '</article>' +
        '<div class="nx-metric-grid"><div class="nx-metric-main">' +
          '<section class="nx-panel nx-weight-entry">' +
            '<div class="nx-act-entry-head"><h3>记一次体重</h3><span class="nx-weight-goal-text">' + U.esc(goalText()) + '</span></div>' +
            '<div class="nx-act-entry-row">' +
              '<button class="step" type="button" data-weight-step="-1" title="减一点">−</button>' +
              '<input class="field" id="weight-val" type="number" inputmode="decimal" step="' + step() + '" ' +
              'min="' + (unit() === 'lb' ? 4.4 : 2) + '" max="' + (unit() === 'lb' ? 881.8 : 400) + '" ' +
              'value="' + inputValue + '" placeholder="今天称了多少" aria-label="体重数值">' +
              '<button class="step" type="button" data-weight-step="1" title="加一点">＋</button>' +
              '<button class="nx-btn primary" id="weight-save" type="button">记一笔</button></div>' +
            '<div class="bd-err" id="weight-err"></div>' +
            '<details class="nx-weight-more tm-more weight-more" id="weight-more"><summary>补记时间 / 情境 / 备注 <em>都可留空</em></summary>' +
              '<div class="tm-more-grid"><label class="modal-field"><span class="field-label">实际称重时间</span>' +
              '<input class="field" id="weight-at" type="datetime-local" aria-label="实际称重时间，留空为现在"></label>' +
              '<label class="modal-field"><span class="field-label">称重情境（可选）</span>' +
              '<select class="field" id="weight-context"><option value="">不标注</option>' +
              ['晨起空腹', '早餐后', '运动后', '晚间', '其他'].map(function (x) { return '<option value="' + x + '">' + x + '</option>'; }).join('') +
              '</select></label></div>' +
              '<label class="modal-field"><span class="field-label">备注</span><textarea class="field" id="weight-note" maxlength="200" rows="2" placeholder="例如 出差、感冒、吃得咸；只记录事实，不推断原因。"></textarea></label>' +
            '</details>' +
            '<p class="mv-tip">内部统一按 kg 统计；切换 kg/lb 不会改写历史。量程 2–400 kg，超出范围可能是手滑。</p>' +
          '</section>' +
          '<section class="nx-panel nx-weight-chart-panel">' +
            '<div class="weight-chart-head"><span>体重趋势</span>' + rangeButtons() + '</div>' +
            '<div class="weight-chart" id="weight-chart" role="img" aria-label="按真实日期绘制的体重趋势图"></div>' +
            '<p class="mv-tip">点和细线是每日平均；粗线是近 7 个称重日均值。同一天多次记录都保留，但不重复拉平日统计。</p>' +
          '</section>' +
          '<section class="nx-panel nx-weight-stats">' + statsHTML(week, comparison, trendInfo, baselineInfo) + '</section>' +
          '<section class="nx-panel nx-weight-recent">' + recordsHTML() + '</section>' +
        '</div><aside class="nx-metric-rail">' +
          '<section class="nx-panel nx-weight-goal">' + goalCard(trendInfo, last) + '</section>' +
          '<section class="nx-panel nx-weight-note"><span class="nx-eyebrow">28 DAYS</span>' +
            '<h3>' + (trendInfo.enough ? fmt(trendInfo.currentKg) + ' ' + unit() : '样本积累中') + '</h3>' +
            '<p>' + (trendInfo.enough ? delta(trendInfo.weeklyChangeKg) + ' / 周 · 按真实称重日期回归' : '至少 7 个称重日后生成趋势。') + '</p>' +
            '<p class="nx-weight-baseline">' + (baselineInfo.median == null ? '近 14 天中位数：称重日不足 5 天。' : '近 14 天中位数 ' + fmt(baselineInfo.median) + ' ' + unit() + '（' + baselineInfo.count + ' 个称重日）。') + '</p></section>' +
          '<section class="nx-panel nx-metric-tips"><span class="nx-eyebrow">TIPS</span><h3>称重建议</h3><ul>' +
            '<li>尽量固定时间与条件，例如晨起空腹、同一台秤。</li>' +
            '<li>一天多次都保留，但日统计只取当天平均，避免重复拉平。</li>' +
            '<li>短期波动多来自水分和饮食，至少看 7 天趋势再判断方向。</li></ul></section>' +
        '</aside></div>' +
        '<p class="nx-metric-foot">体重不算投入时长。短期波动可能来自水分、饮食和测量条件，不据此作医学判断。</p>' +
      '</div>';

    bind();
    drawChart(all);
    if (!resizeBound) {
      resizeBound = true;
      global.addEventListener('resize', function () { if (chart) chart.resize(); });
    }
  }

  function bind() {
    var input = body.querySelector('#weight-val');
    if (!input) return;
    if (!delegated) {
      delegated = true;
      body.addEventListener('click', function (e) {
        var edit = e.target.closest('[data-weight-edit]');
        if (edit) { openEditor(edit.getAttribute('data-weight-edit')); return; }
        var del = e.target.closest('[data-weight-del]');
        if (del) { confirmDelete(del.getAttribute('data-weight-del')); return; }
        var add = e.target.closest('[data-weight-add]');
        if (add) openEditor(null);
      });
    }
    body.querySelectorAll('[data-weight-step]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = Number(input.value || 0) + step() * Number(b.getAttribute('data-weight-step'));
        input.value = next.toFixed(1);
      });
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveQuick(); }
    });
    body.querySelector('#weight-save').addEventListener('click', saveQuick);
    body.querySelectorAll('[data-weight-range]').forEach(function (b) {
      b.addEventListener('click', function () {
        range = b.getAttribute('data-weight-range');
        var next = Object.assign({}, P(), { range: range });
        try { App.Store.updateTool(current.id, { params: next }); } catch (e) { U.toast(e.message); }
        body.querySelectorAll('[data-weight-range]').forEach(function (x) {
          x.classList.toggle('active', x.getAttribute('data-weight-range') === range);
        });
        drawChart(events());
      });
    });
    var profileBtn = body.querySelector('#weight-open-profile');
    if (profileBtn) profileBtn.addEventListener('click', function () {
      if (App.Auth && App.Auth.openBaselineEditor) {
        var baseProfile = profile();
        App.Auth.openBaselineEditor(baseProfile, function (next) {
          App.Auth.saveProfile(Object.assign({}, baseProfile, next));
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          render(current, U, body);
        }, 'goal');
      }
    });
  }

  function readQuick() {
    var input = body.querySelector('#weight-val');
    var err = body.querySelector('#weight-err');
    var raw = input.value;
    var value = Number(raw);
    if (raw === '' || !isFinite(value) || value <= 0) { err.textContent = '先填一个大于 0 的体重'; return null; }
    var problem = App.Store.checkValue(current, value);
    if (problem) { err.textContent = problem; return null; }
    err.textContent = '';
    return value;
  }

  function saveQuick() {
    var value = readQuick();
    if (value == null) return;
    var atEl = body.querySelector('#weight-at');
    var noteEl = body.querySelector('#weight-note');
    var contextEl = body.querySelector('#weight-context');
    var occurred = null;
    if (atEl && atEl.value) {
      occurred = new Date(atEl.value);
      if (isNaN(occurred.getTime())) { body.querySelector('#weight-err').textContent = '称重时间不合法'; return; }
    }
    var note = noteEl ? noteEl.value.trim() : '';
    var weighContext = contextEl ? contextEl.value : '';
    var extra = extraFor(value);
    if (weighContext) extra.weighContext = weighContext;
    if (note) extra.note = note;
    try {
      App.Store.addEvent({
        code: current.code || App.Store.getSettings().lastCode,
        kind: 'sample', toolId: current.id, refId: null, durationS: 0,
        startedAt: occurred || new Date(),
        title: titleFor(value, weighContext || note), note: note, extra: extra
      });
      U.toast('体重已记下');
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
      render(current, U, body);
    } catch (e) {
      body.querySelector('#weight-err').textContent = e.message;
    }
  }

  function drawChart(all) {
    var host = body.querySelector('#weight-chart');
    if (!host) return;
    if (chart) { chart.dispose(); chart = null; }
    var data = W().chartSeries(all, { unit: unit(), range: range });
    if (!data.rows.length) {
      host.innerHTML = '<div class="weight-chart-empty">记两条以上，并选择真实称重日期，就能看到长期趋势。</div>';
      return;
    }
    if (!global.echarts) {
      host.innerHTML = '<div class="weight-chart-empty">当前环境没有图表组件；统计仍会按真实日期计算。</div>';
      return;
    }
    host.innerHTML = '';
    chart = global.echarts.init(host, null, { renderer: 'canvas' });
    var raw = data.rows.map(function (r) { return [r.ms, W().fromKg(r.rawKg, unit())]; });
    var smooth = data.rows.filter(function (r) { return r.average7Kg != null; }).map(function (r) {
      return [r.ms, W().fromKg(r.average7Kg, unit())];
    });
    var g = goal();
    var markLine = g.hasTarget ? {
      symbol: 'none', silent: true,
      lineStyle: { color: '#D97757', type: 'dashed', width: 1.5 },
      label: { formatter: '目标 ' + fmt(g.targetKg), color: '#A45E4B', fontSize: 10 },
      data: [{ yAxis: W().fromKg(g.targetKg, unit()) }]
    } : undefined;
    chart.setOption({
      animation: false,
      grid: { left: 46, right: 18, top: 28, bottom: 34 },
      tooltip: {
        trigger: 'axis',
        formatter: function (params) {
          if (!params || !params.length) return '';
          var d = new Date(params[0].value[0]);
          var text = W().dateKey(d) + '<br>';
          params.forEach(function (p) {
            if (p.value && p.value[1] != null) {
              text += p.marker + p.seriesName + ' ' + Number(p.value[1]).toFixed(1) + ' ' + unit() + '<br>';
            }
          });
          var row = data.rows.filter(function (r) { return r.ms === params[0].value[0]; })[0];
          if (row && row.count > 1) text += '当天 ' + row.count + ' 笔，图中为日均值';
          return text;
        }
      },
      xAxis: {
        type: 'time',
        axisLabel: { color: '#9A857C', fontSize: 10, hideOverlap: true },
        axisLine: { lineStyle: { color: '#E7DAD0' } },
        splitLine: { show: false }
      },
      yAxis: {
        type: 'value', scale: true,
        axisLabel: { color: '#9A857C', fontSize: 10 },
        splitLine: { lineStyle: { color: 'rgba(139,123,113,.12)' } }
      },
      series: [
        {
          name: '每日均值', type: 'line', data: raw, showSymbol: true, symbolSize: 5,
          lineStyle: { width: 1.2, color: 'rgba(124,158,240,.45)' },
          itemStyle: { color: '#7C9EF0' }, emphasis: { focus: 'series' }, markLine: markLine
        },
        {
          name: '近 7 个称重日均值', type: 'line', data: smooth, showSymbol: false,
          smooth: 0.25, lineStyle: { width: 3, color: '#5B7CD6' },
          itemStyle: { color: '#5B7CD6' }, emphasis: { focus: 'series' }
        }
      ]
    });
  }

  function openEditor(id, options) {
    options = options || {};
    var entry = id ? findEvent(id) : null;
    if (id && !entry) { U.toast('这条记录已不存在'); return; }
    var returnToHistory = !!options.returnToHistory;
    var historyTool = options.tool || current;
    var kg = entry ? W().eventKg(entry, P().unit) : null;
    var value = kg == null ? '' : W().fromKg(kg, unit()).toFixed(1);
    var at = localDateTime(entry ? entry.startedAt : new Date());
    var ex = (entry && entry.extra) || {};
    U.openModal(
      '<div class="tm-editor weight-editor"><span class="hb-eyebrow">' + (entry ? 'EDIT WEIGHT' : 'NEW WEIGHT') + '</span>' +
      '<h2>' + (entry ? '修改这次体重' : '补记一次体重') + '</h2>' +
      '<p class="sub">按实际称重时间保存。数值仍经过统一量程和未来时间校验。</p>' +
      '<div class="tm-editor-grid">' +
      '<label><span>体重（' + unit() + '）</span><input class="field" id="weight-edit-value" type="number" inputmode="decimal" step="' + step() + '" value="' + value + '"></label>' +
      '<label><span>实际称重时间</span><input class="field" id="weight-edit-at" type="datetime-local" value="' + at + '"></label>' +
      '<label><span>称重情境（可选）</span><select class="field" id="weight-edit-context">' +
      ['', '晨起空腹', '早餐后', '运动后', '晚间', '其他'].map(function (x) {
        return '<option value="' + U.esc(x) + '"' + ((ex.weighContext || '') === x ? ' selected' : '') + '>' + (x || '不标注') + '</option>';
      }).join('') + '</select></label>' +
      '<label class="tm-note"><span>备注</span><textarea class="field" id="weight-edit-note" maxlength="200" rows="3" placeholder="例如 出差、运动后；不写诊断。">' + U.esc(entry ? (entry.note || '') : '') + '</textarea></label>' +
      '<div class="bd-err" id="weight-edit-error"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="weight-edit-cancel">取消</button>' +
      '<button class="btn primary" id="weight-edit-save">' + (entry ? '保存修改' : '记下这次体重') + '</button></div></div></div>',
      function (root) {
        var valueEl = root.querySelector('#weight-edit-value');
        valueEl.focus(); valueEl.select();
        root.querySelector('#weight-edit-cancel').addEventListener('click', function () {
          U.closeModal();
          if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
        });
        root.querySelector('#weight-edit-save').addEventListener('click', function () {
          var raw = valueEl.value;
          var v = Number(raw);
          var err = root.querySelector('#weight-edit-error');
          if (raw === '' || !isFinite(v) || v <= 0) { err.textContent = '先填一个大于 0 的体重'; return; }
          var problem = App.Store.checkValue(historyTool, v);
          if (problem) { err.textContent = problem; return; }
          var occurred = new Date(root.querySelector('#weight-edit-at').value);
          if (isNaN(occurred.getTime())) { err.textContent = '请选择实际称重时间'; return; }
          var note = root.querySelector('#weight-edit-note').value.trim();
          var weighContext = root.querySelector('#weight-edit-context').value;
          var extra = extraFor(v, ex);
          if (weighContext) extra.weighContext = weighContext; else delete extra.weighContext;
          if (note) extra.note = note; else delete extra.note;
          var payload = {
            startedAt: occurred.toISOString(), note: note, extra: extra,
            title: titleFor(v, weighContext || note)
          };
          try {
            if (entry) App.Store.updateEvent(entry.id, payload);
            else App.Store.addEvent(Object.assign({
              code: historyTool.code, kind: 'sample', toolId: historyTool.id,
              refId: null, durationS: 0
            }, payload));
            U.closeModal();
            U.toast(entry ? '体重记录已修改' : '已补记体重');
            if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
            if (App.Hub && App.Hub.refresh) App.Hub.refresh();
            if (current && current.id === historyTool.id) render(current, U, body);
          } catch (e) { err.textContent = e.message; }
        });
      },
      function () {
        if (returnToHistory && App.Workspace) {
          setTimeout(function () {
            var mask = document.getElementById('mask');
            if (!mask || mask.hidden) App.Workspace.openHistory({ tool: historyTool, preserve: true });
          }, 0);
        }
      }
    );
  }

  function findEvent(id) {
    var list = App.Store.allEvents ? App.Store.allEvents() : events();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function confirmDelete(id, options) {
    options = options || {};
    var entry = findEvent(id);
    if (!entry) return;
    var returnToHistory = !!options.returnToHistory;
    var historyTool = options.tool || current;
    var kg = W().eventKg(entry, historyTool.params && historyTool.params.unit);
    U.openModal(
      '<h2>删掉这次体重记录？</h2><p class="sub">' + U.esc(dateTimeText(entry.startedAt) + ' · ' +
        (kg == null ? '体重' : fmt(kg) + ' ' + unit())) + '</p>' +
      '<p class="sub">删除后趋势、周平均、目标和导出会同步更新；删除后的一小段时间内可以撤销。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="weight-del-cancel">取消</button>' +
      '<button class="btn primary" id="weight-del-ok" style="background:#D9534F">确认删除</button></div>',
      function (root) {
        root.querySelector('#weight-del-cancel').addEventListener('click', function () {
          U.closeModal();
          if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
        });
        root.querySelector('#weight-del-ok').addEventListener('click', function () {
          var removed;
          try { removed = App.Store.removeEvent(entry.id); } catch (e) { U.toast(e.message); return; }
          U.closeModal();
          if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
          U.toast('已删除这次体重', {
            label: '撤销删除', duration: 8000,
            onClick: function () {
              App.Store.restoreDeletedEvent(removed.undoToken);
              U.toast('已恢复原记录');
              if (returnToHistory && App.Workspace) App.Workspace.openHistory({ tool: historyTool, preserve: true });
              if (current) render(current, U, body);
              if (App.Hub && App.Hub.refresh) App.Hub.refresh();
            }
          });
          if (current) render(current, U, body);
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
      },
      function () {
        if (returnToHistory && App.Workspace) {
          setTimeout(function () {
            var mask = document.getElementById('mask');
            if (!mask || mask.hidden) App.Workspace.openHistory({ tool: historyTool, preserve: true });
          }, 0);
        }
      }
    );
  }

  function baselineText(tool) {
    var old = current;
    current = tool;
    var text = goalText();
    current = old;
    return text;
  }

  function statsFor(tool) {
    var list = App.Store.toolEvents(tool.id);
    var last = null;
    for (var i = 0; i < list.length; i++) {
      last = W().eventKg(list[i], tool.params && tool.params.unit);
      if (last != null) break;
    }
    var trendInfo = W().trend(list, { days: 28 });
    var week = W().weekComparison(list);
    var u = W().normalizeUnit(tool.params && tool.params.unit);
    return [
      { k: '最近称重', v: last == null ? '还没记' : W().display(last, u) + ' ' + u,
        s: list.length ? '历史记录按实际称重时间排列' : '先记下第一个数' },
      { k: '本周日均', v: week.thisWeek.averageKg == null ? '—' : W().display(week.thisWeek.averageKg, u) + ' ' + u,
        s: week.thisWeek.count + ' 个称重日 · 同日多次不重复计权' },
      { k: '近 28 天趋势', v: trendInfo.enough ? W().fromKg(trendInfo.weeklyChangeKg, u).toFixed(1) + ' ' + u + '/周' : '样本不足',
        s: trendInfo.count + ' 个称重日 · 至少 7 天且跨度 7 天' }
    ];
  }

  function weekInsight(tool) {
    var list = App.Store.toolEvents(tool.id);
    var comparison = W().weekComparison(list);
    var w = comparison.thisWeek;
    var u = W().normalizeUnit(tool.params && tool.params.unit);
    function d(v) { return v == null ? '—' : W().display(v, u) + u; }
    return {
      cells: [
        { v: d(w.averageKg), k: '本周日均 · ' + w.count + ' 个称重日' },
        { v: d(w.minKg), k: '本周最低（原始读数）' },
        { v: d(w.maxKg), k: '本周最高（原始读数）' }
      ],
      note: comparison.deltaKg == null
        ? '上周或本周称重日不足，暂不比较周均值。同一天多次称重先取当日平均，避免重复计权。'
        : '本周日均较上周 ' + (comparison.deltaKg > 0 ? '增加 ' : '减少 ') +
          W().display(Math.abs(comparison.deltaKg), u) + u + '；短期变化不等于脂肪变化。'
    };
  }

  function eventValue(e, tool) {
    var kg = W().eventKg(e, tool.params && tool.params.unit);
    return kg == null ? '—' : W().display(kg, tool.params && tool.params.unit) + ' ' +
      W().normalizeUnit(tool.params && tool.params.unit);
  }

  App.WeightPage = {
    render: render,
    openEditor: openEditor,
    confirmDelete: confirmDelete,
    context: context,
    goalText: goalText,
    baselineText: baselineText,
    statsFor: statsFor,
    weekInsight: weekInsight,
    eventValue: eventValue
  };
})(window);
