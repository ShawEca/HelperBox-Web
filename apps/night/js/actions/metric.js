/**
 * metric.js —— 仪表类渲染器。
 *
 * 这一类工具的共同点：你给它一个数，它还你一个判断。
 * 体温、体重、心情、睡眠、喝水、页数……区别只在参数，表盘是同一台。
 *
 * 它不是「监测器」：没有传感器，读数全靠自己敲。
 * 所以这里的纪律是 —— 录一个数必须两秒，并且它必须有反应（变色 / 画线）。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var TOOL = null;        // 当前工具模板
  var draft = null;       // 输入框里正在编辑的数
  var el = {};

  function P() { return (TOOL && TOOL.params) || {}; }
  function goal() {
    /* 喝水、步数走全站统一的基准推导；手动的 personalTarget 仍在推导里排第一。 */
    if (App.Baseline) {
      if (isWater()) {
        var w = App.Baseline.waterTargetMl(TOOL);
        if (w && w.value) return w.value / (Number(P().mlPerUnit) || 250);
      }
      if (TOOL && TOOL.name === '步数') {
        var s = App.Baseline.stepTarget(TOOL);
        if (s && s.value != null) return s.value;
      }
    }
    return App.Store.targetOf(TOOL, Number(P().target) || 0);
  }

  /* 不靠工具名下标，靠参数认工具：带 mlPerUnit 的是喝水，带 fever 线的是体温。 */
  function isWater() { return P().mlPerUnit != null; }
  function isTemp() { return P().fever != null; }
  function isSleep() { return !!(TOOL && TOOL.name === '睡眠' && App.Sleep); }
  function isWeight() { return !!(TOOL && TOOL.name === '体重' && App.WeightPage); }
  function isMood() { return !!(TOOL && TOOL.name === '心情' && App.Mood); }
  function isReading() { return !!(TOOL && TOOL.name === '阅读页数'); }
  function bookTool() {
    var list = App.Store.tools('state');
    for (var i = 0; i < list.length; i++) if (list[i].name === '书单') return list[i];
    return null;
  }
  function readingLinkHTML() {
    var bt = bookTool();
    if (!bt) return '';
    var books = App.Store.entitiesByTool(bt.id);
    return '<div class="mv-link-field"><label class="field-label">这次读的是哪本书（可选）</label><select class="field" id="mv-book"><option value="">不关联书单</option>' + books.map(function (b) {
      var m = b.meta || {};
      var progress = m.pagesTotal ? ' · ' + (m.pagesRead || 0) + '/' + m.pagesTotal + ' 页' : '';
      return '<option value="' + U.esc(b.id) + '">' + U.esc(b.title + progress + (b.status === 'done' ? ' · 已读完/可重读' : '')) + '</option>';
    }).join('') + '</select></div>';
  }

  function readingAdvancedHTML() {
    return '<details class="tm-more rd-advanced" id="mv-reading-more"><summary>补记时间 / 起止页 / 章节 / 重读 <em>都可留空</em></summary>' +
      '<div class="tm-more-grid">' +
      '<label class="modal-field"><span class="field-label">实际阅读时间</span><input class="field" id="mv-reading-at" type="datetime-local"></label>' +
      '<label class="modal-field"><span class="field-label">章节 / 位置</span><input class="field" id="mv-chapter" maxlength="80" placeholder="例如 第三章 / 第 2 节"></label>' +
      '<label class="modal-field"><span class="field-label">起始页（可选）</span><input class="field" id="mv-start-page" type="number" min="0" max="100000" step="1" inputmode="numeric"></label>' +
      '<label class="modal-field"><span class="field-label">结束页（可选）</span><input class="field" id="mv-end-page" type="number" min="1" max="100000" step="1" inputmode="numeric"></label>' +
      '</div>' +
      '<label class="nu-chip rd-reread"><input type="checkbox" id="mv-reread"> 这次是重读 / 翻查：计入阅读量，但不推进当前页码</label>' +
      '<label class="modal-field"><span class="field-label">备注 / 书摘（可选）</span><textarea class="field" id="mv-reading-note" maxlength="200" rows="2" placeholder="本批先随阅读记录保存；完整多条笔记与划线在后续笔记组件中提供。"></textarea></label>' +
      '<p class="mv-tip">填写起止页后，页数自动按“结束页 − 起始页”计算；只填本次页数也可以。</p></details>';
  }

  function rangeStartValue() {
    var input = el.body.querySelector('#mv-start-page');
    return input && input.value !== '' ? Number(input.value) : '';
  }
  function rangeEndValue() {
    var input = el.body.querySelector('#mv-end-page');
    return input && input.value !== '' ? Number(input.value) : '';
  }
  function readingRangeValues() {
    var start = rangeStartValue(), end = rangeEndValue();
    if (start === '' && end === '') return { pages: null };
    if (start === '' || end === '') return { problem: '起始页和结束页要一起填写，或都留空' };
    if (!isFinite(start) || !isFinite(end) || start < 0 || end <= start ||
        Math.floor(start) !== start || Math.floor(end) !== end || end > 100000) {
      return { problem: '起止页应为 0–100000 的整数，且结束页大于起始页' };
    }
    return { pages: end - start };
  }

  function readingTodayEvents() {
    var now = new Date();
    var a = new Date(now); a.setHours(0, 0, 0, 0);
    var b = new Date(a); b.setDate(b.getDate() + 1);
    return App.Store.statEvents().filter(function (e) {
      if (e.toolId !== TOOL.id || e.kind !== 'sample') return false;
      var t = new Date(e.startedAt);
      return t >= a && t < b && e.extra && isFinite(Number(e.extra.value));
    }).sort(function (x, y) { return new Date(y.startedAt) - new Date(x.startedAt); });
  }

  function readingRecordsHTML() {
    var list = readingTodayEvents();
    var rows = list.map(function (e) {
      var extra = e.extra || {};
      var book = extra.bookTitle || (e.refId && App.Store.getEntity(e.refId) ? App.Store.getEntity(e.refId).title : '未关联书');
      var detail = [hhmm(new Date(e.startedAt)), book];
      if (extra.chapter) detail.push(extra.chapter);
      if (extra.progressMode === 'reread') detail.push('重读，不推进页码');
      if (e.note) detail.push(e.note);
      return '<div class="rd-row" data-rd-eid="' + U.esc(e.id) + '">' +
        '<div><b>' + Number(extra.value) + ' 页</b><span>' + U.esc(detail.join(' · ')) + '</span></div>' +
        '<button class="btn ghost sm" data-rd-edit="' + U.esc(e.id) + '">改</button>' +
        '<button class="btn ghost sm" data-rd-del="' + U.esc(e.id) + '">删</button></div>';
    }).join('');
    return '<details class="rd-history" open><summary>今天的阅读记录 <em>' + list.length + ' 笔 · 删除或修改后书籍进度会重算</em></summary>' +
      (rows || '<div class="rd-empty">今天还没有阅读记录。上面填页数即可，不必先建书单。</div>') + '</details>';
  }

  function paintReadingRecords() {
    var box = el.body.querySelector('#rd-records');
    if (box) box.innerHTML = readingRecordsHTML();
  }

  function readingRangeChange(e) {
    if (!e.target.closest('#mv-start-page') && !e.target.closest('#mv-end-page')) return;
    var result = readingRangeValues();
    var valueInput = el.body.querySelector('#mv-val');
    var err = el.body.querySelector('#mv-err');
    if (result.pages != null && valueInput) {
      valueInput.value = String(result.pages);
      draft = result.pages;
      if (err) err.textContent = '';
      paint();
    }
  }

  function readingListClick(e) {
    var edit = e.target.closest('[data-rd-edit]');
    var del = e.target.closest('[data-rd-del]');
    if (edit) { openReadingEditor(edit.getAttribute('data-rd-edit')); return; }
    if (del) { confirmReadingDelete(del.getAttribute('data-rd-del')); }
  }

  function toLocalDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function openReadingEditor(id, options) {
    options = options || {};
    var entry = App.Store.allEvents().filter(function (e) { return e.id === id; })[0];
    if (!entry) { U.toast('记录不存在或已不在当前档案'); return; }
    var extra = entry.extra || {};
    var books = App.Store.entitiesByTool(bookTool() ? bookTool().id : '', true);
    var bookOptions = '<option value="">不关联书单</option>' + books.map(function (b) {
      return '<option value="' + U.esc(b.id) + '"' + (entry.refId === b.id ? ' selected' : '') + '>' + U.esc(b.title) + '</option>';
    }).join('');
    U.openModal(
      '<div class="rd-editor"><span class="hb-eyebrow">阅读记录</span><h2>修改这一笔</h2>' +
      '<p class="sub">修改页数、时间或关联书籍后，相关书籍的当前页会按全部记录重新计算。</p>' +
      '<div class="hb-plan-form">' +
      '<label><span>本次页数</span><input class="field" id="rd-edit-value" type="number" min="1" max="2000" step="1" value="' + U.esc(extra.value) + '"></label>' +
      '<label><span>实际阅读时间</span><input class="field" id="rd-edit-at" type="datetime-local" value="' + U.esc(toLocalDateTime(entry.startedAt)) + '"></label>' +
      '<label><span>关联书籍</span><select class="field" id="rd-edit-book">' + bookOptions + '</select></label>' +
      '<label><span>章节 / 位置</span><input class="field" id="rd-edit-chapter" maxlength="80" value="' + U.esc(extra.chapter || '') + '"></label>' +
      '<label><span>起始页（可选）</span><input class="field" id="rd-edit-start" type="number" min="0" max="100000" value="' + U.esc(extra.startPage == null ? '' : extra.startPage) + '"></label>' +
      '<label><span>结束页（可选）</span><input class="field" id="rd-edit-end" type="number" min="1" max="100000" value="' + U.esc(extra.endPage == null ? '' : extra.endPage) + '"></label>' +
      '</div>' +
      '<label class="nu-chip rd-reread"><input type="checkbox" id="rd-edit-reread"' + (extra.progressMode === 'reread' ? ' checked' : '') + '> 重读 / 翻查，不推进当前页码</label>' +
      '<label class="modal-field"><span class="field-label">备注 / 书摘</span><textarea class="field" id="rd-edit-note" maxlength="200" rows="3">' + U.esc(entry.note || '') + '</textarea></label>' +
      '<div class="bd-err" id="rd-edit-err"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="rd-edit-cancel">取消</button><button class="btn primary" id="rd-edit-save">保存修改</button></div></div>',
      function (root) {
        root.querySelector('#rd-edit-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#rd-edit-save').addEventListener('click', function () {
          var value = Number(root.querySelector('#rd-edit-value').value);
          var startRaw = root.querySelector('#rd-edit-start').value;
          var endRaw = root.querySelector('#rd-edit-end').value;
          var start = startRaw === '' ? '' : Number(startRaw);
          var end = endRaw === '' ? '' : Number(endRaw);
          if ((start === '') !== (end === '')) { root.querySelector('#rd-edit-err').textContent = '起止页要一起填写或都留空'; return; }
          if (start !== '') {
            if (!isFinite(start) || !isFinite(end) || end <= start) { root.querySelector('#rd-edit-err').textContent = '起止页不合法'; return; }
            value = end - start;
          }
          if (!isFinite(value) || value <= 0 || Math.floor(value) !== value) { root.querySelector('#rd-edit-err').textContent = '页数必须是大于 0 的整数'; return; }
          var bookId = root.querySelector('#rd-edit-book').value;
          var book = bookId ? App.Store.getEntity(bookId) : null;
          var chapter = root.querySelector('#rd-edit-chapter').value.trim();
          var isReplayRecord = extra.readingVersion === 1;
          var nextExtra = Object.assign({}, extra, {
            value: value,
            unit: '页',
            progressMode: root.querySelector('#rd-edit-reread').checked ? 'reread' : 'advance',
            chapter: chapter,
            startPage: start,
            endPage: end,
            bookId: book ? book.id : '',
            bookTitle: book ? book.title : ''
          });
          if (isReplayRecord) nextExtra.readingVersion = 1;
          else delete nextExtra.readingVersion;
          Object.keys(nextExtra).forEach(function (k) { if (nextExtra[k] === '' || nextExtra[k] == null) delete nextExtra[k]; });
          var title = '阅读 ' + value + ' 页' + (book ? ' · ' + book.title : '') + (chapter ? ' · ' + chapter : '');
          try {
            App.Store.updateEvent(id, {
              startedAt: new Date(root.querySelector('#rd-edit-at').value).toISOString(),
              refId: bookId || null,
              title: title,
              note: root.querySelector('#rd-edit-note').value.trim(),
              extra: nextExtra
            });
            U.closeModal();
            U.toast('阅读记录已修改，相关书籍进度已重算');
            if (options.returnToHistory && App.Workspace && App.Workspace.openHistory) {
              App.Workspace.openHistory({ tool: options.tool || TOOL, preserve: true });
            }
            paint();
          } catch (err) { root.querySelector('#rd-edit-err').textContent = err.message; }
        });
      }
    );
  }

  function confirmReadingDelete(id, options) {
    options = options || {};
    var entry = App.Store.allEvents().filter(function (e) { return e.id === id; })[0];
    if (!entry) return;
    U.openModal(
      '<h2>删除这条阅读记录？</h2><p class="sub">' + U.esc(entry.title || '阅读记录') +
      '。删除后今日阅读量、周统计和相关书籍页码会一起回退；仍可在提示消失前撤销删除。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="rd-del-cancel">取消</button>' +
      '<button class="btn primary" id="rd-del-ok" style="background:#D9534F">删除这一笔</button></div>',
      function (root) {
        root.querySelector('#rd-del-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#rd-del-ok').addEventListener('click', function () {
          var removed = App.Store.removeEvent(id);
          U.closeModal();
          U.toast('已删除阅读记录，书籍进度已重算', {
            label: '撤销删除', duration: 8000,
            onClick: function () {
              App.Store.restoreDeletedEvent(removed.undoToken);
              U.toast('已恢复原阅读记录');
              if (options.returnToHistory && App.Workspace && App.Workspace.openHistory) {
                App.Workspace.openHistory({ tool: options.tool || TOOL, preserve: true });
              }
              paint();
            }
          });
          if (options.returnToHistory && App.Workspace && App.Workspace.openHistory) {
            App.Workspace.openHistory({ tool: options.tool || TOOL, preserve: true });
          }
        });
      }
    );
  }

  function decimals() {
    var step = Number(P().step) || 1;
    if (step >= 1 && step % 1 === 0) return 0;
    return String(step).split('.')[1] ? String(step).split('.')[1].length : 0;
  }

  function fmtVal(v) {
    return Number(v).toFixed(decimals());
  }

  /** 这个数该怎么念：偏低 / 正常 / 偏高 / 还差 2 杯 / 达标 */
  function judge(v) {
    var p = P(), mode = p.mode || 'plain';
    if (mode === 'range') {
      if (isTemp() && App.Nutrition) {
        var siteEl = el.body && el.body.querySelector ? el.body.querySelector('#mv-site') : null;
        var a = tempAssess(v, siteEl ? siteEl.value : 'axillary');
        var lv = (a.level === 'normal' || a.level === 'border') ? 'ok' : 'alert';
        return { level: lv, text: a.label + ' ' + fmtVal(v) + '°' };
      }
      if (p.fever != null && v >= Number(p.fever)) {
        return { level: 'alert', text: '发烧 ' + fmtVal(v) + '°' };
      }
      if (p.low != null && v < p.low) return { level: 'alert', text: '偏低' };
      if (p.high != null && v > p.high) return { level: 'alert', text: '偏高' };
      return { level: 'ok', text: '正常' };
    }
    if (mode === 'goal') {
      var gap = goal() - v;
      if (gap <= 0) return { level: 'ok', text: '达标' };
      return { level: 'idle', text: '还差 ' + fmtVal(gap) + ' ' + (p.unit || '') };
    }
    if (mode === 'sum') {
      var r = heat(v);
      return { level: r.level, text: r.text };
    }
    return { level: 'idle', text: '' };
  }

  /**
   * 十档色带，抄「没吃多少」：横轴是 今日累计 ÷ 目标，
   * 颜色从冷到热；文案跟着档位走，同一天固定同一句，隔天才换。
   */
  function heat(v) {
    var p = P();
    var target = App.Store.targetOf(TOOL, 1800);
    var ratio = Number(v) / target;
    var stops = [
      { at: 0,    color: '#0A84FF' },
      { at: 0.35, color: '#32ADE6' },
      { at: 0.80, color: '#30D158' },
      { at: 1.10, color: '#FFD60A' },
      { at: 1.35, color: '#FF9F0A' },
      { at: 1.60, color: '#FF453A' }
    ];
    var color = stops[0].color, i;
    for (i = 0; i < stops.length; i++) if (ratio >= stops[i].at) color = stops[i].color;

    var texts = p.texts || [];
    var idx = Math.min(texts.length - 1, Math.max(0, Math.floor(ratio * 9)));
    var level = ratio >= 1.35 ? 'alert' : (ratio >= 0.8 ? 'ok' : 'idle');
    return { ratio: ratio, pct: Math.round(ratio * 100), color: color,
             text: texts[idx] || '', level: level };
  }

  function rangeHint() {
    var p = P();
    if (p.mode === 'range' && p.low != null && p.high != null) {
      return fmtVal(p.low) + ' – ' + fmtVal(p.high) + ' ' + (p.unit || '');
    }
    if (p.mode === 'goal' && (p.personalTarget != null || p.target != null)) {
      return '目标 ' + fmtVal(goal()) + ' ' + (p.unit || '');
    }
    if (p.personalTarget != null || p.target != null) return '参考 ' + fmtVal(goal()) + ' ' + (p.unit || '');
    return '';
  }

  function defaultVal() {
    var p = P();
    if (isReading()) return '';
    if (p.mode === 'range' && p.low != null && p.high != null) return (Number(p.low) + Number(p.high)) / 2;
    if (p.target != null) return 0;
    return 0;
  }

  function lastValue() {
    var s = App.Store.metricSeries(TOOL.id, 1);
    return s.length ? s[0].value : null;
  }

  /* ---------- 趋势线 ---------- */

  function sparkSVG(series) {
    var p = P();
    var w = 300, h = 58, pd = 8;
    if (series.length < 2) {
      return '<div class="mv-spark-empty">记两条以上，这里就长出线了</div>';
    }
    var vals = series.map(function (x) { return x.value; });
    var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (max - min < 0.0001) { min -= Math.abs(min || 1) * 0.05; max += Math.abs(max || 1) * 0.05; }
    function x(i) { return pd + (w - pd * 2) * (i / (series.length - 1)); }
    function y(v) { return h - pd - (h - pd * 2) * ((v - min) / (max - min)); }

    var d = series.map(function (pt, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(pt.value).toFixed(1); }).join(' ');
    var dots = series.map(function (pt, i) {
      var assessment = isTemp() ? tempAssess(pt.value, pt.site) : null;
      var alertPoint = assessment ? assessment.isFever : (judge(pt.value).level === 'alert');
      var fill = alertPoint ? '#D9534F' : (p.color || '#C9C0B6');
      var r = i === series.length - 1 ? 4 : 2.4;
      return '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(pt.value).toFixed(1) + '" r="' + r + '" fill="' + fill + '"/>';
    }).join('');

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="58" preserveAspectRatio="none">' +
      '<path d="' + d + '" fill="none" stroke="' + (p.color || '#C9C0B6') +
      '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity="0.75"/>' +
      dots +
      '</svg>';
  }

  /* ---------- 渲染 ---------- */

  function render() {
    var list = App.Store.tools('metric');
    if (!list.length) {
      U.toolStrip(el.tools, [], null, function () {});
      el.body.innerHTML = '<div class="empty"><span class="face">◡̈</span>这一类还没有工具。<br>在编码页附近加一行即可。</div>';
      return;
    }
    if (!TOOL || TOOL.cls !== 'metric' || !App.Store.getTool(TOOL.id)) {
      TOOL = App.Store.activeTool('metric');
    }
    /* activeTool 可能被别处改过（工具条、板块页跳转），
       所以每次都以 activeTool 为准——否则切到卡路里还停在体温。 */
    var active = App.Store.activeTool('metric');
    if (active && active.id !== TOOL.id) TOOL = active;

    /* 卡路里是「没吃多少」那一套：今日明细、食物库换算、本周柱状图、
       本月热力图、分享卡片。它不是一台通用仪表，是一整套页面，
       所以交给 calorie.js 单独渲染。
       工具条仍然留着——不然用户切到卡路里就回不去体温那一档了。 */
    if (TOOL && TOOL.params && TOOL.params.mode === 'sum') {
      U.toolStrip(el.tools, list, TOOL.id, pick);
      App.Calorie.render(TOOL.id);
      return;
    }

    /* 咖啡/饮料是独立记录页，不走通用读数表盘，也不会被误路由到卡路里。 */
    if (App.Drinks && App.Drinks.isIntake(TOOL)) {
      U.toolStrip(el.tools, list, TOOL.id, pick);
      App.Drinks.render(TOOL.id);
      return;
    }

    U.toolStrip(el.tools, list, TOOL.id, pick);

    if (isWater()) {
      draft = lastValue();
      if (draft == null) draft = defaultVal();
      renderWaterPage();
      return;
    }

    if (isTemp()) {
      draft = lastValue();
      if (draft == null) draft = defaultVal();
      renderTempPage();
      return;
    }

    if (isReading()) {
      draft = '';
      renderReadingPage();
      return;
    }

    /* 心情在统一读数之上增加表情、情绪/因素标签和逐条编辑；
       数据仍然是 sample + value，旧记录无需迁移。 */
    if (isMood()) {
      App.Mood.render(TOOL, U, el.body);
      return;
    }

    if (TOOL && TOOL.params && TOOL.params.activity && App.Activity) {
      App.Activity.render(TOOL.id);
      return;
    }

    /* 睡眠有跨午夜、完整日记和按夜晚聚合，不再走通用“最后一条读数”。 */
    if (isSleep()) {
      App.Sleep.render(TOOL, U, el.body);
      return;
    }

    /* 体重使用独立的按日趋势、目标线和记录编辑器；不影响其他通用读数。 */
    if (isWeight()) {
      App.WeightPage.render(TOOL, U, el.body);
      return;
    }

    var p = P();
    draft = isReading() ? '' : lastValue();
    if (!isReading() && draft == null) draft = defaultVal();

    el.body.innerHTML =
      '<div class="mv-card" style="--accent:' + U.esc(p.color || '#C9C0B6') + '">' +
      '<div class="mv-head">' +
      '<span class="mv-name">' + U.esc(TOOL.emoji + ' ' + TOOL.name) + '</span>' +
      '<span class="mv-range">' + U.esc(rangeHint()) + '</span>' +
      '</div>' +
      '<div class="mv-read">' +
      '<span class="mv-num" id="mv-num">—</span>' +
      '<span class="mv-unit">' + U.esc(p.unit || '') + '</span>' +
      '</div>' +
      '<div class="mv-judge" id="mv-judge"></div>' +
      '<div class="mv-heat" id="mv-heat"></div>' +
      '<div class="mv-spark" id="mv-spark"></div>' +
      '<div class="mv-meta" id="mv-meta"></div>' +
      (isWater() ? '<div class="water-card" id="mv-water"></div>' : '') +
      (isTemp() ?
        '<details class="tm-more" id="mv-more">' +
        '<summary>补记 / 测量部位 / 症状 / 备注 <em>都可留空</em></summary>' +
        '<div class="tm-more-grid">' +
        '<label class="modal-field"><span class="field-label">实际测量时间</span>' +
        '<input class="field" id="mv-at" type="datetime-local" aria-label="实际测量时间，留空为现在"></label>' +
        '<div class="modal-field"><label class="field-label" for="mv-site">测量部位（阈值不同）</label>' +
        '<select class="field" id="mv-site">' + tempSiteOptions('axillary') + '</select></div>' +
        '</div>' +
        '<div class="modal-field"><span class="field-label">伴随症状（可多选）</span>' +
        '<div class="nu-meals" id="mv-sym">' +
        TEMP_SYMPTOMS.map(function (s) {
          return '<label class="nu-chip"><input type="checkbox" value="' + s + '"> ' + s + '</label>';
        }).join('') + '</div></div>' +
        '<label class="modal-field"><span class="field-label">备注</span>' +
        '<textarea class="field" id="mv-note" maxlength="200" rows="2" placeholder="例如 刚运动完、饭后、正在服药；不写诊断。"></textarea></label>' +
        '</details>' +
        '<div id="mv-fever"></div>' : '') +
      (isReading() ? readingLinkHTML() : '') +
      (isReading() ? readingAdvancedHTML() : '') +
      '<div class="mv-input">' +
      '<button class="step" data-step="-1" title="减一点">−</button>' +
      '<input class="field mv-field" id="mv-val" type="number" inputmode="decimal" ' +
      'step="' + (Number(p.step) || 1) + '"' +
      (p.bounds ? ' min="' + p.bounds[0] + '" max="' + p.bounds[1] + '"' : ' max="1000000"') +
      ' value="' + fmtVal(draft) + '">' +
      '<button class="step" data-step="1" title="加一点">＋</button>' +
      '<button class="btn primary" id="mv-save">记一笔</button>' +
      '</div>' +
      '<div class="bd-err" id="mv-err"></div>' +
      (p.bounds ? '<p class="mv-tip">量程 ' + p.bounds[0] + '–' + p.bounds[1] + ' ' + U.esc(p.unit || '') + '，超出的数不会记进去。</p>' : '') +
      '<div class="mv-stats" id="mv-stats"></div>' +
      (isReading() ? '<div id="rd-records"></div>' : '') +
      '</div>' +
      (isTemp() ? '<div id="tm-records"></div><div id="tm-dashboard"></div>' : '') +
      '<p class="mv-tip">' + U.esc(TOOL.name) + '不算「投入时长」，它只记读数，不动你的总时长。</p>';

    bind();
    paint();
    renderTempRecords();
    renderTempDashboard();
  }

  function bind() {
    var input = el.body.querySelector('#mv-val');
    var saveBtn = el.body.querySelector('#mv-save');

    el.body.querySelectorAll('[data-step]').forEach(function (b) {
      b.addEventListener('click', function () {
        var step = (Number(P().step) || 1) * Number(b.getAttribute('data-step'));
        draft = Number(input.value || 0) + step;
        if (draft < 0) draft = 0;
        input.value = fmtVal(draft);
        paint();
        input.focus();
      });
    });

    input.addEventListener('input', function () {
      draft = Number(input.value || 0);
      paint();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
    });
    saveBtn.addEventListener('click', save);

    var site = el.body.querySelector('#mv-site');
    if (site) site.addEventListener('change', paint);
    var symptoms = el.body.querySelector('#mv-sym');
    if (symptoms) symptoms.addEventListener('change', paint);

    if (isReading() && !el.readingBound) {
      el.readingBound = true;
      el.body.addEventListener('click', readingListClick);
      el.body.addEventListener('change', readingRangeChange);
      el.body.addEventListener('click', function (e) {
        if (e.target.closest('[data-read-golist]')) {
          var bt = bookTool();
          if (bt) App.Store.setActiveTool('state', bt.id);
          App.go('state');
          return;
        }
        var quick = e.target.closest('[data-read-quick]');
        if (!quick) return;
        var input = el.body.querySelector('#mv-val');
        if (input) {
          input.value = quick.getAttribute('data-read-quick');
          draft = Number(input.value);
        }
        save();
      });
    }

    /* 体温记录 / 统计 / 用药都采用事件委托，区域重绘不会重复绑定。 */
    if (isTemp() && !el.tempBound) {
      el.tempBound = true;
      el.body.addEventListener('click', function (e) {
        var add = e.target.closest('[data-tm-add]');
        if (add) { openTempEditor(); return; }
        var medAdd = e.target.closest('[data-tm-med-add]');
        if (medAdd) { openMedicationEditor(); return; }
        var medQuick = e.target.closest('[data-tm-med-quick]');
        if (medQuick) {
          var combo = tempQuickMeds[Number(medQuick.getAttribute('data-tm-med-quick'))];
          if (combo) openMedicationEditor(null, combo);
          return;
        }
        var edit = e.target.closest('[data-tm-edit]');
        if (edit) { openTempEditor(edit.getAttribute('data-tm-edit')); return; }
        var medEdit = e.target.closest('[data-tm-med-edit]');
        if (medEdit) { openMedicationEditor(medEdit.getAttribute('data-tm-med-edit')); return; }
        var del = e.target.closest('[data-tm-del]');
        if (del) { confirmTempDelete(del.getAttribute('data-tm-del')); return; }
        var rangeBtn = e.target.closest('[data-tm-range]');
        if (rangeBtn) { tempRange = rangeBtn.getAttribute('data-tm-range'); renderTempDashboard(); return; }
        var report = e.target.closest('[data-tm-report]');
        if (report) { openTempReport(); return; }
        var csv = e.target.closest('[data-tm-csv]');
        if (csv) { exportTempCSV(); return; }
      });
    }

    /* 喝水快捷补水：按钮在 paintExtra 里重画，所以用委托。
       容器 #mv-body 本身不会被换掉，只认一次绑定，否则点一下会进好几条。 */
    if (!el.waterBound) {
      el.waterBound = true;
      el.body.addEventListener('click', function (e) {
        var tempEdit = e.target.closest('[data-tm-edit]');
        if (tempEdit) {
          openTempEditor(tempEdit.getAttribute('data-tm-edit'));
          return;
        }
        var tempDel = e.target.closest('[data-tm-del]');
        if (tempDel) {
          confirmTempDelete(tempDel.getAttribute('data-tm-del'));
          return;
        }
        var tempAdd = e.target.closest('[data-tm-add]');
        if (tempAdd) { openTempEditor(null); return; }
        var add = e.target.closest('[data-wadd]');
        if (add) {
          draft = Number(add.getAttribute('data-wadd'));
          save();
          return;
        }
        if (e.target.closest('[data-wskip]')) {
          if (App.Reminder && App.Reminder.skipWater) App.Reminder.skipWater(TOOL.id);
          U.toast('本次先不提醒，一小时后再看');
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          paintExtra();
          return;
        }
        if (e.target.closest('[data-wmute]')) {
          if (App.Reminder) App.Reminder.muteToday(TOOL.id);
          U.toast('今天不再提醒喝水，明天自动恢复');
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          paintExtra();
          return;
        }
        if (e.target.closest('[data-wunmute], [data-wresume]')) {
          if (App.Reminder) {
            if (App.Reminder.unmuteToday) App.Reminder.unmuteToday(TOOL.id);
            if (App.Reminder.unskipWater) App.Reminder.unskipWater(TOOL.id);
          }
          U.toast('已恢复喝水提醒');
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          paintExtra();
          return;
        }
        var cupBtn = e.target.closest('[data-wcup]');
        if (cupBtn) { setWaterCup(cupBtn.getAttribute('data-wcup')); return; }
        if (e.target.closest('#w-cup-save')) {
          var cupInput = el.body.querySelector('#w-cup-custom');
          setWaterCup(cupInput ? cupInput.value : '');
          return;
        }
        if (e.target.closest('#w-remind-save')) { saveWaterRemind(); return; }
        var delBtn = e.target.closest('[data-wdel]');
        if (delBtn) { deleteWaterRow(delBtn.getAttribute('data-wdel')); return; }
        var editBtn = e.target.closest('[data-wedit]');
        if (editBtn) { editWaterRow(editBtn.getAttribute('data-wedit')); }
      });
    }
  }

  function save() {
    var v = Number(draft);
    var errEl = el.body.querySelector('#mv-err');
    if (isReading()) {
      var range = readingRangeValues();
      if (range.problem) { errEl.textContent = range.problem; return; }
      if (range.pages != null) v = range.pages;
    }
    if (!isFinite(v) || (!isReading() && el.body.querySelector('#mv-val').value === '') || v <= 0) {
      errEl.textContent = isReading() ? '先填本次阅读页数（大于 0 的整数）' : '先填一个数';
      return;
    }
    var p = P();
    var problem = App.Store.checkValue(TOOL, v);
    if (problem) { errEl.textContent = problem; return; }
    problem = App.Store.checkDay(TOOL, v);
    if (problem) { errEl.textContent = problem; return; }
    problem = App.Store.checkHour(TOOL, v);
    if (problem) { errEl.textContent = problem; return; }
    errEl.textContent = '';
    var code = TOOL.code || App.Store.getSettings().lastCode;
    var title = TOOL.name + ' ' + fmtVal(v) + (p.unit || '');
    var extra = { value: v, unit: p.unit || '' };
    var refId = null, linkedBook = null, occurredAt = null, note = '';
    if (isReading()) {
      var be = el.body.querySelector('#mv-book');
      linkedBook = be && be.value ? App.Store.getEntity(be.value) : null;
      extra.readingVersion = 1;
      extra.progressMode = el.body.querySelector('#mv-reread') && el.body.querySelector('#mv-reread').checked ? 'reread' : 'advance';
      extra.chapter = el.body.querySelector('#mv-chapter') ? el.body.querySelector('#mv-chapter').value.trim() : '';
      extra.startPage = rangeStartValue();
      extra.endPage = rangeEndValue();
      if (linkedBook) {
        refId = linkedBook.id;
        extra.bookId = linkedBook.id;
        extra.bookTitle = linkedBook.title;
        title = '阅读 ' + v + ' 页 · ' + linkedBook.title;
      } else {
        title = '阅读 ' + v + ' 页';
      }
      if (extra.chapter) title += ' · ' + extra.chapter;
      note = el.body.querySelector('#mv-reading-note') ? el.body.querySelector('#mv-reading-note').value.trim() : '';
      var readingAt = el.body.querySelector('#mv-reading-at');
      if (readingAt && readingAt.value) {
        occurredAt = new Date(readingAt.value);
        if (isNaN(occurredAt.getTime())) { errEl.textContent = '阅读时间不合法，请重新选择'; return; }
      }
    }
    if (isWater()) {
      /* 写入当时的单杯容量：以后换杯子，这一笔的 ml 不会被改写。 */
      var unitMl = (App.Nutrition && App.Nutrition.waterUnitMl)
        ? App.Nutrition.waterUnitMl(TOOL) : (Number(p.mlPerUnit) || 250);
      extra.unitMl = unitMl;
      extra.ml = Math.round(v * unitMl);
      if (App.Nutrition && App.Nutrition.waterGoalMl) extra.goalMl = App.Nutrition.waterGoalMl(TOOL);
    }
    if (isTemp()) {
      var siteEl = el.body.querySelector('#mv-site');
      var atEl = el.body.querySelector('#mv-at');
      var noteEl = el.body.querySelector('#mv-note');
      extra.site = siteEl ? siteEl.value : 'axillary';
      extra.symptoms = [].map.call(el.body.querySelectorAll('#mv-sym input:checked'), function (c) { return c.value; });
      note = noteEl ? noteEl.value.trim() : '';
      if (atEl && atEl.value) {
        occurredAt = new Date(atEl.value);
        if (isNaN(occurredAt.getTime())) { errEl.textContent = '实际测量时间不合法，请重新选择'; return; }
      }
      if (extra.symptoms.length) title += ' · ' + extra.symptoms.join('/');
    }
    try {
      App.Store.addEvent({
        code: code,
        kind: 'sample',
        toolId: TOOL.id,
        refId: refId,
        durationS: 0,
        startedAt: occurredAt || new Date(),
        title: title,
        note: note,
        extra: extra
      });
      U.toast(isWater() ? '已记下喝水 ' + extra.ml + ' ml'
        : isReading() ? (linkedBook ? '阅读已记下，已关联《' + linkedBook.title + '》' : '阅读已记下')
        : '已记下' + TOOL.name + ' ' + fmtVal(v) + (p.unit || ''));
      if (isReading()) {
        var valueInput = el.body.querySelector('#mv-val');
        var chapterInput = el.body.querySelector('#mv-chapter');
        var noteInput = el.body.querySelector('#mv-reading-note');
        if (valueInput) valueInput.value = '';
        if (chapterInput) chapterInput.value = '';
        if (noteInput) noteInput.value = '';
        draft = '';
      }
      if (isTemp()) {
        var atInput = el.body.querySelector('#mv-at');
        var noteInput = el.body.querySelector('#mv-note');
        if (atInput) atInput.value = '';
        if (noteInput) noteInput.value = '';
        el.body.querySelectorAll('#mv-sym input:checked').forEach(function (c) { c.checked = false; });
      }
      paint();
      renderTempRecords();
    } catch (err) {
      errEl.textContent = err.message;
    }
  }

  /** 只更新读数区，不重建输入框（否则每敲一下焦点就飞了） */
  function paint() {
    if (!TOOL) return;
    var p = P();
    var numEl = el.body.querySelector('#mv-num');
    if (!numEl) return;

    var series = App.Store.toolEvents(TOOL.id).filter(function (e) {
      return e.extra && typeof e.extra.value === 'number' && isFinite(e.extra.value);
    }).slice(0, 14).reverse().map(function (e) {
      return { id: e.id, at: e.startedAt, value: e.extra.value };
    });
    var hasData = series.length > 0;
    var isSum = (p.mode === 'sum');
    var readingDay = isReading() ? App.Store.metricDaySum(TOOL.id) : null;
    var day = (isSum || isReading()) ? App.Store.metricDaySum(TOOL.id) : null;
    var shown = (isSum || isReading()) ? day.value : (hasData ? series[series.length - 1].value : Number(draft));
    var j = judge(shown);

    numEl.textContent = (hasData || isSum || isReading() || draft !== '' && draft != null) ? fmtVal(shown) : '—';
    numEl.className = 'mv-num' + (j.level === 'alert' ? ' alert' : '');

    var heatEl = el.body.querySelector('#mv-heat');
    if (heatEl) {
      if (isSum) {
        var h = heat(shown);
        var fill = Math.min(100, h.pct);
        heatEl.innerHTML =
          '<div class="mv-heat-bar"><i style="width:' + fill + '%;background:' + h.color + '"></i>' +
          '<b style="left:' + fill + '%;background:' + h.color + '"></b></div>' +
          '<div class="mv-heat-cap"><span>0</span><span>目标 ' + fmtVal(goal()) + (p.unit || '') +
          ' · ' + h.pct + '%</span></div>';
      } else { heatEl.innerHTML = ''; }
    }

    var judgeEl = el.body.querySelector('#mv-judge');
    if (hasData || isSum || isReading()) {
      judgeEl.textContent = j.text ? j.text : '';
      judgeEl.className = 'mv-judge' + (j.level === 'alert' ? ' alert' : (j.level === 'ok' ? ' ok' : ''));
    } else {
      judgeEl.textContent = '还没有读数，填一个试试';
      judgeEl.className = 'mv-judge';
    }

    el.body.querySelector('#mv-spark').innerHTML = sparkSVG(series);

    var metaEl = el.body.querySelector('#mv-meta');
    if (isSum) {
      var left = goal() - day.value;
      metaEl.textContent = '今天记了 ' + day.count + ' 笔 · ' +
        (left > 0 ? '还差 ' + fmtVal(left) + (p.unit || '') : '超出 ' + fmtVal(-left) + (p.unit || ''));
    } else if (isReading()) {
      var readingLeft = goal() - readingDay.value;
      metaEl.textContent = '今天已读 ' + readingDay.value + ' 页 · ' + readingDay.count + ' 笔' +
        (readingLeft > 0 ? ' · 距今日目标还差 ' + readingLeft + ' 页' : ' · 今日目标已达成');
    } else if (hasData) {
      var last = series[series.length - 1];
      var parts = ['上次 ' + fmtVal(shown) + (p.unit || ''), U.whenText(last.at)];
      if (series.length >= 2) {
        var prev = series[series.length - 2].value;
        var diff = shown - prev;
        if (Math.abs(diff) > 1e-9) {
          parts.push('比上次 ' + (diff > 0 ? '＋' : '－') + fmtVal(Math.abs(diff)) + (p.unit || ''));
        } else {
          parts.push('和上次一样');
        }
      }
      metaEl.textContent = parts.join(' · ');
    } else {
      metaEl.textContent = '';
    }

    paintStats();
    paintExtra();
    if (isReading()) paintReadingRecords();
  }

  /* ---------- 喝水：杯量 / 提醒设置 / 当日明细 / 趋势 ---------- */

  var CUP_SIZES = [250, 300, 500];
  function pad2(n) { return ('0' + n).slice(-2); }
  function hhmm(d) { return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  function renderTempPage() {
    var p = P();
    var last = lastValue();
    var initial = last != null ? last : draft;
    var sites = [
      ['axillary', '腋下', '37.3'],
      ['oral', '口腔', '37.5'],
      ['ear', '耳温', '38.0'],
      ['rectal', '肛温', '38.0']
    ];
    el.body.innerHTML = '<div class="nx-metric nx-temp theme-temp">' +
      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
          '<span class="nx-eyebrow">TEMPERATURE LOG</span><h2>🌡️ 体温</h2>' +
          '<p>逐次记录读数、部位和症状；用药单独记，摘要只陈述事实。</p>' +
          '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
        '<div class="nx-mh-big nx-temp-big"><b class="mv-num" id="mv-num">' + (initial != null ? fmtVal(initial) : '—') + '</b>' +
          '<span>' + U.esc(p.unit || '°C') + '</span>' +
          '<div class="mv-judge" id="mv-judge"></div><small id="mv-meta"></small></div>' +
        '<div class="nx-mh-quick"><span>快捷记录</span>' +
          '<button type="button" data-tm-add="1">＋ 补记一次</button>' +
          '<button type="button" data-tm-med-add="1">💊 记一次用药</button>' +
          '<button type="button" data-ws-history="1">查看全部记录</button></div>' +
      '</article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
        '<section class="nx-panel nx-temp-entry">' +
          '<div class="nx-act-entry-head"><h3>记一次读数</h3><span class="nx-temp-ref">腋温线 37.3 · 口腔 37.5 · 耳/肛 38.0</span></div>' +
          '<div class="nx-act-entry-row">' +
            '<button class="step" type="button" data-step="-1" title="减一点">−</button>' +
            '<input class="field" id="mv-val" type="number" inputmode="decimal" step="' + (Number(p.step) || 0.1) + '"' +
            (p.bounds ? ' min="' + p.bounds[0] + '" max="' + p.bounds[1] + '"' : '') +
            ' value="' + fmtVal(draft) + '" aria-label="体温读数">' +
            '<button class="step" type="button" data-step="1" title="加一点">＋</button>' +
            '<button class="nx-btn primary" id="mv-save" type="button">记一笔</button></div>' +
          '<div class="bd-err" id="mv-err"></div>' +
          '<details class="nx-temp-more" id="mv-more"><summary>测量部位 / 实际时间 / 症状 / 备注 <em>都可留空</em></summary>' +
            '<div class="tm-more-grid">' +
              '<label class="modal-field"><span class="field-label">实际测量时间</span>' +
              '<input class="field" id="mv-at" type="datetime-local" aria-label="实际测量时间，留空为现在"></label>' +
              '<div class="modal-field"><label class="field-label" for="mv-site">测量部位（阈值不同）</label>' +
              '<select class="field" id="mv-site">' + tempSiteOptions('axillary') + '</select></div></div>' +
            '<div class="modal-field"><span class="field-label">伴随症状（可多选）</span>' +
            '<div class="nu-meals" id="mv-sym">' +
              TEMP_SYMPTOMS.map(function (s) {
                return '<label class="nu-chip"><input type="checkbox" value="' + U.esc(s) + '"> ' + U.esc(s) + '</label>';
              }).join('') + '</div></div>' +
            '<label class="modal-field"><span class="field-label">备注</span>' +
            '<textarea class="field" id="mv-note" maxlength="200" rows="2" placeholder="例如 刚运动完、饭后、正在服药；不写诊断。"></textarea></label>' +
          '</details>' +
          '<div id="mv-fever"></div>' +
          '<div class="nx-temp-hidden" hidden><div id="mv-heat"></div><div id="mv-spark"></div></div>' +
        '</section>' +
        '<section class="nx-panel nx-temp-recent" id="tm-records"></section>' +
        '<section class="nx-panel nx-temp-dash" id="tm-dashboard"></section>' +
      '</div><aside class="nx-metric-rail">' +
        '<section class="nx-panel nx-temp-week"><span class="nx-eyebrow">THIS WEEK</span><h3>本周读数</h3><p id="mv-stats"></p>' +
          '<p class="nx-temp-week-note">统计只使用本工具已记录的读数；用药记录不计入体温均值。</p></section>' +
        '<section class="nx-panel nx-temp-sites"><span class="nx-eyebrow">REFERENCE</span><h3>部位发热参考线</h3>' +
          '<div class="nx-temp-site-list">' + sites.map(function (s) {
            return '<div class="nx-temp-site"><span>' + s[1] + '</span><b>' + s[2] + '°C</b><small>常见参考线</small></div>';
          }).join('') + '</div>' +
          '<p class="nx-temp-week-note">参考线用于分级提示，不是诊断依据；异常或持续发热请就医。</p></section>' +
        '<section class="nx-panel nx-metric-tips"><span class="nx-eyebrow">TIPS</span><h3>记录建议</h3><ul>' +
          '<li>固定部位测量，前后对比才有意义；换部位时在记录里标出来。</li>' +
          '<li>刚运动、饭后或洗完澡，先静坐一会儿再测。</li>' +
          '<li>用药单独记一次，只记录实际用法，不推算下次用药时间。</li></ul></section>' +
      '</aside></div></div>';
    bind();
    paint();
    renderTempRecords();
    renderTempDashboard();
  }

  function renderReadingPage() {
    var p = P();
    var day = App.Store.metricDaySum(TOOL.id);
    var target = goal();
    var pct = target > 0 ? Math.min(100, Math.round(day.value / target * 100)) : 0;
    var rs = App.Store.readingStats(TOOL.id);
    var books = bookTool() ? App.Store.entitiesByTool(bookTool().id) : [];
    var activeBooks = books.filter(function (b) { return b.status !== 'done'; }).length;
    el.body.innerHTML = '<div class="nx-metric nx-reading theme-reading">' +
      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
          '<span class="nx-eyebrow">READING LOG</span><h2>📖 阅读页数</h2>' +
          '<p>按页记录；关联书单后自动推进进度，重读只计入阅读量。</p>' +
          '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
        '<div class="nx-mh-big nx-reading-big"><b class="mv-num" id="mv-num">' + day.value + '</b><span>页 · 今天</span>' +
          '<div class="mv-judge" id="mv-judge"></div>' +
          '<div class="nx-mh-track"><i id="nx-read-bar" style="width:' + pct + '%"></i></div>' +
          '<small id="mv-meta"></small></div>' +
        '<div class="nx-mh-quick"><span>快捷记录</span>' +
          '<button type="button" data-read-quick="5">+5 页</button>' +
          '<button type="button" data-read-quick="10">+10 页</button>' +
          '<button type="button" data-read-quick="20">+20 页</button>' +
          '<button type="button" data-ws-history="1">全部记录</button></div>' +
      '</article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
        '<section class="nx-panel nx-reading-entry">' +
          '<div class="nx-act-entry-head"><h3>记一次阅读</h3><span class="nx-reading-target" id="nx-read-cap">今日目标 ' + target + ' 页 · 已完成 ' + pct + '%</span></div>' +
          '<div class="nx-act-entry-row">' +
            '<button class="step" type="button" data-step="-1" title="减一点">−</button>' +
            '<input class="field" id="mv-val" type="number" inputmode="numeric" min="0" max="100000" step="1" placeholder="这次读了多少页" aria-label="阅读页数">' +
            '<button class="step" type="button" data-step="1" title="加一点">＋</button>' +
            '<button class="nx-btn primary" id="mv-save" type="button">记一笔</button></div>' +
          '<div class="bd-err" id="mv-err"></div>' +
          readingLinkHTML() +
          readingAdvancedHTML() +
          '<div class="nx-reading-hidden" hidden><div id="mv-heat"></div></div>' +
        '</section>' +
        '<section class="nx-panel nx-reading-recent" id="rd-records"></section>' +
        '<section class="nx-panel nx-reading-books"><div class="nx-reading-books-head"><div><span class="nx-eyebrow">BOOKSHELF</span><h3>书单进度</h3></div>' +
          '<button type="button" class="nx-btn ghost" data-read-golist="1">去书单 ›</button></div>' +
          (books.length ? '<div class="nx-reading-booklist">' + books.slice(0, 6).map(function (b) {
            var m = b.meta || {};
            var total = Number(m.pagesTotal) || 0;
            var read = Number(m.pagesRead) || 0;
            var pct = total > 0 ? Math.min(100, Math.round(read / total * 100)) : 0;
            var status = b.status === 'done' ? '已读完' : (b.status === 'doing' ? '在读' : '未开始');
            return '<div class="nx-reading-book' + (b.status === 'done' ? ' is-done' : '') + '">' +
              '<div class="nx-rb-top"><b>' + U.esc(b.title) + '</b><span>' + (total ? read + ' / ' + total + ' 页' : status) + '</span></div>' +
              '<div class="nx-rb-track"><i style="width:' + pct + '%"></i></div>' +
              '<small>' + U.esc(status + (m.note ? ' · ' + m.note : '')) + '</small></div>';
          }).join('') + '</div>' : '<div class="rd-empty">还没有书单。先在「书单」里加一本，阅读记录就能自动推进进度。</div>') +
        '</section>' +
      '</div><aside class="nx-metric-rail">' +
        '<section class="nx-panel nx-reading-week"><span class="nx-eyebrow">THIS WEEK</span><h3>阅读节奏</h3>' +
          '<p id="mv-stats">近 7 天共读 ' + rs.weekPages + ' 页 · ' + rs.weekCount + ' 笔 · ' + rs.activeDays + ' 个阅读日</p>' +
          '<div class="nx-reading-bookline"><span>书单里还有</span><b>' + activeBooks + ' 本未读完</b></div></section>' +
        '<section class="nx-panel nx-reading-spark"><span class="nx-eyebrow">RECENT</span><h3>最近页数</h3><div id="mv-spark"></div>' +
          '<p class="nx-reading-note">每个点是一笔阅读记录，按发生时间排列。</p></section>' +
        '<section class="nx-panel nx-metric-tips"><span class="nx-eyebrow">TIPS</span><h3>记录建议</h3><ul>' +
          '<li>只填本次页数就能记；起止页和章节可以之后再补。</li>' +
          '<li>关联书单后，阅读页数会自动累加到书籍进度。</li>' +
          '<li>重读或翻查时勾选「重读」，不推进当前页码。</li></ul></section>' +
      '</aside></div></div>';
    bind();
    paint();
    paintReadingRecords();
  }

  function renderWaterPage() {    var w = App.Nutrition.waterPace(TOOL, new Date());
    var per = App.Nutrition.waterUnitMl(TOOL);
    el.body.innerHTML = '<div class="nx-metric nx-water theme-water">' +
      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
          '<span class="nx-eyebrow">WATER RHYTHM</span><h2>💧 喝水</h2><p>白水逐笔记录；咖啡和饮料只汇入总量，不改白水杯数。</p>' +
          '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
        '<div class="nx-mh-big"><b><span id="nx-water-total">' + w.consumedMl + '</span></b><span>/ <span id="nx-water-goal">' + w.goalMl + '</span> ml</span>' +
          '<em id="nx-water-pct">' + Math.round(w.pct) + '%</em><div class="nx-mh-track"><i id="nx-water-bar" style="width:' + Math.min(100, w.pct) + '%"></i></div><small id="nx-water-pace">' + U.esc(w.text) + '</small></div>' +
        '<div class="nx-mh-quick"><span>快捷补水</span><button type="button" data-wadd="1">+1 杯（' + per + 'ml）</button><button type="button" data-wadd="2">+2 杯</button>' +
          '<button type="button" data-wskip>先跳过</button><button type="button" data-wmute>今天不再提醒</button></div>' +
      '</article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
        '<section class="nx-panel nx-water-main"><div id="mv-water"></div></section>' +
        '<section class="nx-panel nx-water-custom"><div class="nx-act-entry-head"><h3>自定义补水</h3></div>' +
          '<div class="nx-act-entry-row"><button class="step" type="button" data-step="-1" title="减一杯">−</button>' +
            '<input class="field" id="mv-val" type="number" inputmode="decimal" min="0" max="30" step="' + (Number(P().step) || 1) + '" value="' + fmtVal(draft) + '" aria-label="自定义杯数">' +
            '<button class="step" type="button" data-step="1" title="加一杯">＋</button>' +
            '<button class="nx-btn primary" id="mv-save" type="button">记一笔</button></div>' +
          '<div class="bd-err" id="mv-err"></div></section>' +
      '</div><aside class="nx-metric-rail">' +
        '<section class="nx-panel nx-water-side"><span class="nx-eyebrow">TODAY</span><h3>今日补水</h3><p>单杯容量、提醒设置和今天每一笔都在水卡里；改杯量不影响历史。</p>' +
          '<div id="mv-num" hidden></div><div id="mv-judge" hidden></div><div id="mv-heat" hidden></div><div id="mv-spark" hidden></div><div id="mv-meta" hidden></div></section>' +
        '<section class="nx-panel" id="mv-stats"></section></aside></div></div>';
    bind();
    paint();
  }

  function waterCupsHTML(per) {
    var custom = CUP_SIZES.indexOf(per) < 0;
    return '<div class="water-cups">' +
      '<span class="water-cups-k">单杯容量</span>' +
      CUP_SIZES.map(function (v) {
        return '<button class="btn ghost sm' + (v === per ? ' is-on' : '') + '" data-wcup="' + v + '">' + v + 'ml</button>';
      }).join('') +
      '<input class="field water-cup-input" id="w-cup-custom" type="number" inputmode="numeric" min="100" max="1500" step="10" value="' +
      (custom ? per : '') + '" placeholder="自定义 ml">' +
      '<button class="btn ghost sm" id="w-cup-save">用自定义</button>' +
      '</div>' +
      '<p class="mv-tip">改杯量只影响之后的新记录，已有记录的 ml 不变。</p>';
  }

  function waterRemindHTML(p) {
    var r = p.remind || {};
    var from = r.from == null ? 9 : Number(r.from);
    var to = r.to == null ? 21 : Number(r.to);
    var every = r.every == null ? 90 : Number(r.every);
    return '<details class="water-remind">' +
      '<summary>提醒设置 <em>开始 ' + from + ':00 · 结束 ' + to + ':00 · 每 ' + every + ' 分钟</em></summary>' +
      '<div class="water-remind-grid">' +
      '<label>开始时间<input class="field" id="w-remind-from" type="number" min="0" max="23" step="1" value="' + from + '"></label>' +
      '<label>结束时间<input class="field" id="w-remind-to" type="number" min="0" max="23" step="1" value="' + to + '"></label>' +
      '<label>间隔分钟<input class="field" id="w-remind-every" type="number" min="30" max="240" step="15" value="' + every + '"></label>' +
      '</div>' +
      '<p class="mv-tip">只在开始到结束之间提醒；间隔 30–240 分钟，步长 15 分钟。开始必须早于结束。</p>' +
      '<button class="btn ghost sm" id="w-remind-save">保存提醒设置</button>' +
      '<div class="bd-err" id="w-remind-err"></div>' +
      '</details>';
  }

  function waterTodayHTML(stats) {
    var rows = stats.events.map(function (e) {
      var t = new Date(e.startedAt);
      var ml = App.Nutrition.waterEventMl(e, TOOL);
      return '<div class="water-row" data-eid="' + U.esc(e.id) + '">' +
        '<span class="water-row-time">' + hhmm(t) + '</span>' +
        '<span class="water-row-main"><b>' + fmtVal(e.extra.value) + ' 杯</b><small>' + ml + ' ml</small></span>' +
        '<input class="field water-row-input" type="number" inputmode="numeric" min="0" max="30" step="' +
        (Number(P().step) || 1) + '" value="' + e.extra.value + '" aria-label="改这一笔的杯数">' +
        '<button class="btn ghost sm" data-wedit="' + U.esc(e.id) + '">改</button>' +
        '<button class="btn ghost sm" data-wdel="' + U.esc(e.id) + '">删</button>' +
        '</div>';
    }).join('');
    return '<div class="water-today" id="w-today">' +
      '<div class="water-sec-h"><span>今天的记录</span><span>' + stats.count + ' 笔 · ' + stats.ml + ' ml</span></div>' +
      (stats.count ? '<div class="water-rows">' + rows + '</div>'
        : '<div class="water-empty">今天还没有记录。点上面的「+1 杯」开始。</div>') +
      '<div class="bd-err" id="w-detail-err"></div>' +
      '</div>';
  }

  function waterTrendHTML(trend, sum30) {
    var bars = trend.map(function (r) {
      var h = Math.max(3, Math.min(100, r.pct));
      return '<div class="water-trend-day' + (r.isToday ? ' is-today' : '') + '" title="' +
        r.day + ' · ' + r.ml + ' / ' + r.goalMl + ' ml">' +
        '<span class="water-trend-bar"><i style="height:' + h + '%"></i></span>' +
        '<span class="water-trend-lbl">' + (r.isToday ? '今天' : r.day.slice(5)) + '</span>' +
        '</div>';
    }).join('');
    return '<div class="water-trend">' +
      '<div class="water-sec-h"><span>近 7 天完成度</span><span>近 30 天达标 ' +
      sum30.hitDays + ' / ' + sum30.totalDays + ' 天</span></div>' +
      '<div class="water-trend-bars">' + bars + '</div>' +
      '<div class="water-trend-sum">平均每天 ' + sum30.avgCups + ' 杯 · 达标 ' +
      sum30.hitDays + ' / ' + sum30.totalDays + ' 天</div>' +
      '</div>';
  }

  function findEventById(id) {
    var list = App.Store.allEvents ? App.Store.allEvents() : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function setWaterCup(size) {
    var val = Number(size);
    if (!isFinite(val) || val < 100 || val > 1500) {
      U.toast('单杯容量要在 100–1500 ml 之间');
      return;
    }
    var next = Object.assign({}, P());
    next.mlPerUnit = val;
    try {
      App.Store.updateTool(TOOL.id, { params: next });
      U.toast('单杯容量改为 ' + val + ' ml，只影响之后的新记录');
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    } catch (e) { U.toast(e.message); }
  }

  function saveWaterRemind() {
    var fromEl = el.body.querySelector('#w-remind-from');
    var toEl = el.body.querySelector('#w-remind-to');
    var everyEl = el.body.querySelector('#w-remind-every');
    var err = el.body.querySelector('#w-remind-err');
    if (!fromEl || !toEl || !everyEl || !err) return;
    if (fromEl.value === '' || toEl.value === '' || everyEl.value === '') {
      err.textContent = '先填完整的开始、结束和间隔';
      return;
    }
    var from = Number(fromEl.value), to = Number(toEl.value), every = Number(everyEl.value);
    if (!isFinite(from) || !isFinite(to) || !isFinite(every)) {
      err.textContent = '开始、结束和间隔都要是数字';
      return;
    }
    if (from < 0 || from > 23 || to < 0 || to > 23) {
      err.textContent = '开始和结束时间要在 0–23 点之间';
      return;
    }
    if (from >= to) { err.textContent = '提醒开始时间要早于结束时间'; return; }
    if (every < 30 || every > 240) { err.textContent = '提醒间隔要在 30–240 分钟之间'; return; }
    if (every % 15 !== 0) { err.textContent = '提醒间隔要按 15 分钟递增'; return; }
    err.textContent = '';
    var next = Object.assign({}, P());
    next.remind = Object.assign({}, P().remind || {}, { from: from, to: to, every: every });
    try {
      App.Store.updateTool(TOOL.id, { params: next });
      U.toast('提醒设置已保存，正在运行的提醒会按新参数执行');
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    } catch (e) { err.textContent = e.message; }
  }

  function editWaterRow(id) {
    var row = el.body.querySelector('[data-eid="' + id + '"]');
    var err = el.body.querySelector('#w-detail-err');
    var entry = findEventById(id);
    if (!row || !entry || !err) return;
    var input = row.querySelector('.water-row-input');
    var raw = input ? input.value : '';
    var v = Number(raw);
    if (raw === '' || !isFinite(v)) { err.textContent = '先填一个数'; return; }
    var at = new Date(entry.startedAt);
    var problem = App.Store.checkValue(TOOL, v) ||
      App.Store.checkDay(TOOL, v, at, id) ||
      App.Store.checkHour(TOOL, v, at, id);
    if (problem) { err.textContent = problem; return; }
    var unitMl = Number(entry.extra && entry.extra.unitMl) > 0
      ? Number(entry.extra.unitMl) : App.Nutrition.waterUnitMl(TOOL);
    var extra = Object.assign({}, entry.extra || {}, {
      value: v, unitMl: unitMl, ml: Math.round(v * unitMl)
    });
    try {
      App.Store.updateEvent(id, {
        title: TOOL.name + ' ' + fmtVal(v) + (P().unit || ''),
        extra: extra
      });
      err.textContent = '';
      U.toast('已改成 ' + fmtVal(v) + ' 杯');
    } catch (e) { err.textContent = e.message; }
  }

  function deleteWaterRow(id) {
    var entry = findEventById(id);
    if (!entry) return;
    var t = new Date(entry.startedAt);
    var ml = App.Nutrition.waterEventMl(entry, TOOL);
    U.openModal(
      '<h2>删掉这一笔？</h2><p class="sub">' + hhmm(t) + ' · ' +
      fmtVal(entry.extra.value) + ' 杯（' + ml + ' ml）。删掉后今日累计、目标进度和连续天数会同步回退。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="w-del-cancel">取消</button>' +
      '<button class="btn primary" id="w-del-ok" style="background:#D9534F">删除这一笔</button></div>',
      function (root) {
        root.querySelector('#w-del-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#w-del-ok').addEventListener('click', function () {
          App.Store.removeEvent(id);
          U.closeModal();
          U.toast('已删掉这一笔');
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
      }
    );
  }

  /** 喝水节奏 / 体温分档。数据来自 nutrition.js，展示只在这里做。 */
  function paintExtra() {
    var p = P();
    if (isWater() && App.Nutrition) {
      var box = el.body.querySelector('#mv-water');
      if (box) {
        var w = App.Nutrition.waterPace(TOOL, new Date());
        var per = App.Nutrition.waterUnitMl(TOOL);
        var stats = App.Nutrition.waterDayStats(TOOL, new Date());
        var fluid = App.Intake ? App.Intake.fluidDay(TOOL, new Date()) : { ownMl: stats.ml, coffeeMl: 0, beverageMl: 0 };
        var trend = App.Nutrition.waterTrend(TOOL, 7, new Date());
        var sum30 = App.Nutrition.waterSummary(TOOL, 30, new Date());
        var prof = App.Nutrition.profile();
        var wsrc = (App.Baseline && App.Baseline.waterTargetMl) ? App.Baseline.waterTargetMl(TOOL) : null;
        var srcText = wsrc
          ? (wsrc.source + (wsrc.limited ? ' · 已按医生上限' : ''))
          : (Number(p.personalTarget) > 0 ? '手动设置' : (prof.weightKg ? '按体重估算' : '系统默认'));
        var muted = !!(App.Reminder && App.Reminder.isMutedToday && App.Reminder.isMutedToday(TOOL.id));
        var skipped = !!(App.Reminder && App.Reminder.shouldSkipWaterNow && App.Reminder.shouldSkipWaterNow(TOOL.id));
        var pauseText = muted ? '今天已静音' : (skipped ? '本次已跳过，一小时内不再提醒' : '');
        var paused = muted || skipped;
        var totalEl = el.body.querySelector('#nx-water-total');
        if (totalEl) totalEl.textContent = w.consumedMl;
        var goalEl = el.body.querySelector('#nx-water-goal');
        if (goalEl) goalEl.textContent = w.goalMl;
        var pctEl = el.body.querySelector('#nx-water-pct');
        if (pctEl) pctEl.textContent = Math.round(w.pct) + '%';
        var barEl = el.body.querySelector('#nx-water-bar');
        if (barEl) barEl.style.width = Math.min(100, w.pct) + '%';
        var paceEl = el.body.querySelector('#nx-water-pace');
        if (paceEl) paceEl.textContent = w.text;
        box.innerHTML =
          '<div class="water-goal"><b>' + w.consumedMl + ' / ' + w.goalMl + ' ml</b>' +
          '<span>其中咖啡 ' + fluid.coffeeMl + ' ml · 饮料 ' + (fluid.beverageMl || fluid.otherMl || 0) +
          ' ml；白水 ' + fluid.ownMl + ' ml</span>' +
          '<span>≈ ' + w.cups + ' 杯白水 · 1 杯 = ' + per + 'ml · ' +
          '目标来源：' + srcText + ' · 可在「我的」里覆盖' + '</span></div>' +
          '<div class="water-track"><i style="width:' + Math.min(100, w.pct) + '%"></i>' +
          '<em title="时间进度" style="left:' + Math.min(100, Math.round(w.expectedMl / w.goalMl * 100)) + '%"></em></div>' +
          '<div class="water-pace-text">' + U.esc(w.text) + '</div>' +
          waterCupsHTML(per) +
          '<div class="water-next"><button class="btn ghost sm" data-wadd="1">+1 杯（' + per + 'ml）</button>' +
          '<button class="btn ghost sm" data-wadd="2">+2 杯</button>' +
          (paused
            ? '<span class="mv-tip">' + pauseText + '</span><button class="btn ghost sm" data-wresume>恢复提醒</button>'
            : '<button class="btn ghost sm" data-wskip>先跳过</button>' +
              '<button class="btn ghost sm" data-wmute>今天不再提醒</button>') +
          '<span class="mv-tip">自然日上限 ' + p.dayMax + ' 杯 · 每小时最多 ' + p.hourMax + ' 杯，结档不重置</span></div>' +
          waterRemindHTML(p) +
          waterTodayHTML(stats) +
          waterTrendHTML(trend, sum30);
      }
    }
    if (isReading()) {
      var day = App.Store.metricDaySum(TOOL.id);
      var target = goal();
      var pct = target > 0 ? Math.min(100, Math.round(day.value / target * 100)) : 0;
      var bar = el.body.querySelector('#nx-read-bar');
      if (bar) bar.style.width = pct + '%';
      var cap = el.body.querySelector('#nx-read-cap');
      if (cap) cap.textContent = '今日目标 ' + target + ' 页 · 已完成 ' + pct + '%';
    }
    if (isTemp() && App.Nutrition) {
      var fb = el.body.querySelector('#mv-fever');
      if (fb) {
        var siteEl = el.body.querySelector('#mv-site');
        var v = Number(draft);
        var last = lastValue();
        var use = isFinite(v) && v > 0 ? v : last;
        if (use == null || !isFinite(use)) { fb.innerHTML = ''; }
        else {
          var a = tempAssess(use, siteEl ? siteEl.value : 'axillary');
          var urgent = [];
          [].forEach.call(el.body.querySelectorAll('#mv-sym input:checked'), function (c) {
            var message = App.Temperature && App.Temperature.URGENT[c.value];
            if (message && urgent.indexOf(message) < 0) urgent.push(message);
          });
          fb.innerHTML = '<div class="fever-box ' + a.level + '">' +
            '<div class="fever-level">' + a.label + ' · ' + fmtVal(use) + '°C</div>' +
            (urgent.length ? '<div class="fever-urgent">' + urgent.map(function (x) { return U.esc(x); }).join('<br>') + '</div>' : '') +
            '<div class="fever-advice">' + U.esc(a.advice) + '</div>' +
            '<details><summary>出现这些情况请就医</summary><ul class="fever-flags">' +
            a.redFlags.map(function (x) { return '<li>' + U.esc(x) + '</li>'; }).join('') + '</ul></details>' +
            '<div class="fever-disclaimer">' + U.esc(a.disclaimer) +
            ' 参考发热线：腋温 37.3 / 口腔 37.5 / 耳温、肛温 38.0°C。</div></div>';
        }
      }
    }
  }

  /* ---------- 体温：最近记录、补记、编辑、删除撤销 ---------- */

  var TEMP_SITES = (App.Temperature && App.Temperature.SITES) ||
    { axillary: '腋下', oral: '口腔', ear: '耳温', rectal: '肛温' };
  var TEMP_SYMPTOMS = (App.Temperature && App.Temperature.SYMPTOMS) ||
    ['咳嗽', '喉咙痛', '头痛', '乏力', '腹泻', '皮疹'];
  var tempRange = '30d';
  var tempQuickMeds = [];

  function tempSiteOptions(selected) {
    return Object.keys(TEMP_SITES).map(function (key) {
      return '<option value="' + key + '"' + (key === selected ? ' selected' : '') + '>' +
        TEMP_SITES[key] + '</option>';
    }).join('');
  }

  function tempAssess(value, site) {
    if (App.Temperature) return App.Temperature.assess(value, site);
    return App.Nutrition.feverAssess(value, site);
  }

  function pad2(n) { return ('0' + n).slice(-2); }
  function localDateTimeValue(value) {
    var d = value ? new Date(value) : new Date();
    if (isNaN(d.getTime())) return '';
    if (!value) d.setSeconds(0, 0);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function findEvent(id) {
    var list = App.Store.allEvents ? App.Store.allEvents() : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function tempContext(e) {
    var ex = (e && e.extra) || {};
    var bits = [];
    if (ex.site) bits.push(App.Temperature ? App.Temperature.siteLabel(ex.site) : (TEMP_SITES[ex.site] || ex.site));
    if (Array.isArray(ex.symptoms) && ex.symptoms.length) bits.push(ex.symptoms.join('、'));
    if (e && e.note) bits.push(e.note);
    return bits.join(' · ');
  }

  function tempTitle(value, symptoms) {
    var unit = P().unit || '°C';
    return TOOL.name + ' ' + fmtVal(Number(value)) + unit +
      (symptoms.length ? ' · ' + symptoms.join('/') : '');
  }

  function renderTempRecords() {
    var box = el.body && el.body.querySelector('#tm-records');
    if (!box || !isTemp()) return;
    var events = App.Store.toolEvents(TOOL.id, 10);
    var intervals = App.Temperature ? App.Temperature.medicationIntervals(App.Store.toolEvents(TOOL.id)) : {};
    var rows = events.map(function (e) {
      var d = new Date(e.startedAt);
      var medication = e.kind === 'medication';
      var value = medication
        ? '用药 · ' + (e.extra.medicine || '') + (e.extra.dose ? ' ' + e.extra.dose : '')
        : (e.extra && e.extra.value != null ? fmtVal(e.extra.value) + (e.extra.unit || '°C') : '—');
      var interval = medication && intervals[e.id] ? intervals[e.id] : null;
      var intervalText = '';
      if (interval) {
        if (interval.lastSame) intervalText = '距上次同种药 ' + App.Temperature.formatDuration(interval.lastSame.ms);
        else if (interval.lastAny) intervalText = '距上次其他药 ' + App.Temperature.formatDuration(interval.lastAny.ms);
      }
      var editAttr = medication ? 'data-tm-med-edit' : 'data-tm-edit';
      return '<div class="tm-row' + (medication ? ' is-med' : '') + '" data-eid="' + U.esc(e.id) + '">' +
        '<time>' + d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) +
        '<small>' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '</small></time>' +
        '<div class="tm-row-main"><b>' + U.esc(value) + '</b><span>' +
        U.esc([intervalText, tempContext(e)].filter(Boolean).join(' · ') || '未填写部位、症状或备注') + '</span></div>' +
        '<button class="btn ghost sm" ' + editAttr + '="' + U.esc(e.id) + '">改</button>' +
        '<button class="btn ghost sm tm-del" data-tm-del="' + U.esc(e.id) + '">删</button>' +
        '</div>';
    }).join('');
    box.innerHTML = '<details class="tm-history" open><summary>最近的体温与用药 <em>最近 ' +
      events.length + ' 条 · 完整记录请点上方「历史记录」</em></summary>' +
      '<div class="tm-rows">' + (rows || '<div class="tm-empty">还没有记录。可以直接在上面记一笔，或点下面的「补记一次」。</div>') + '</div>' +
      '<div class="tm-actions"><button class="btn ghost sm" data-tm-add="1">＋ 补记体温</button>' +
      '<button class="btn ghost sm" data-tm-med-add="1">＋ 记一次用药</button></div></details>';
  }

  function openTempEditor(eventId, options) {
    options = options || {};
    var entry = eventId ? findEvent(eventId) : null;
    if (eventId && !entry) { U.toast('这条记录已不存在'); return; }
    var ex = entry && entry.extra ? entry.extra : {};
    var site = ex.site || 'axillary';
    var symptoms = Array.isArray(ex.symptoms) ? ex.symptoms : [];
    var atValue = localDateTimeValue(entry ? entry.startedAt : new Date());
    var value = entry && ex.value != null ? ex.value : draft;
    var returnToHistory = !!options.returnToHistory;
    var historyTool = options.tool || TOOL;

    var finished = false;
    U.openModal(
      '<div class="tm-editor">' +
      '<span class="hb-eyebrow">' + (entry ? 'EDIT TEMPERATURE' : 'NEW TEMPERATURE') + '</span>' +
      '<h2>' + (entry ? '修改这次体温' : '补记一次体温') + '</h2>' +
      '<p class="sub">数值之外都可以留空。保存时仍按统一量程、日期和累计上限校验。</p>' +
      '<div class="tm-editor-grid">' +
      '<label><span>体温（°C）</span><input class="field" id="tm-value" type="number" inputmode="decimal" step="0.1" min="34" max="42" value="' + U.esc(value) + '"></label>' +
      '<label><span>实际测量时间</span><input class="field" id="tm-at" type="datetime-local" value="' + U.esc(atValue) + '"></label>' +
      '<label><span>测量部位</span><select class="field" id="tm-site">' + tempSiteOptions(site) + '</select></label>' +
      '<fieldset class="tm-symptoms"><legend>伴随症状（可多选）</legend>' +
      TEMP_SYMPTOMS.map(function (s) {
        return '<label><input type="checkbox" value="' + U.esc(s) + '"' + (symptoms.indexOf(s) >= 0 ? ' checked' : '') + '> ' + U.esc(s) + '</label>';
      }).join('') + '</fieldset>' +
      '<label class="tm-note"><span>备注</span><textarea class="field" id="tm-note" maxlength="200" rows="3" placeholder="例如 刚运动完、饭后；不写诊断。">' + U.esc(entry ? (entry.note || '') : '') + '</textarea></label>' +
      '<div class="bd-err" id="tm-error"></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="tm-cancel">取消</button>' +
      '<button class="btn primary" id="tm-save">' + (entry ? '保存修改' : '记下这次体温') + '</button></div>' +
      '</div></div>',
      function (root) {
        var valueEl = root.querySelector('#tm-value');
        var atEl = root.querySelector('#tm-at');
        var errEl = root.querySelector('#tm-error');
        valueEl.focus(); valueEl.select();

        function closeToHistory() {
          U.closeModal();
        }

        function save() {
          var v = Number(valueEl.value);
          if (valueEl.value === '' || !isFinite(v)) { errEl.textContent = '先填一个合法的体温数值'; return; }
          var occurred = new Date(atEl.value);
          if (!atEl.value || isNaN(occurred.getTime())) { errEl.textContent = '请选择实际测量时间'; return; }
          var checked = [].map.call(root.querySelectorAll('.tm-symptoms input:checked'), function (c) { return c.value; });
          var nextExtra = Object.assign({}, ex, {
            value: v,
            unit: '°C',
            site: root.querySelector('#tm-site').value,
            symptoms: checked
          });
          var payload = {
            startedAt: occurred.toISOString(),
            title: tempTitle(v, checked),
            note: root.querySelector('#tm-note').value.trim(),
            extra: nextExtra
          };
          try {
            if (entry) App.Store.updateEvent(entry.id, payload);
            else App.Store.addEvent(Object.assign({
              code: TOOL.code, kind: 'sample', toolId: TOOL.id, refId: null, durationS: 0
            }, payload));
            finished = true;
            U.closeModal();
            U.toast(entry ? '已修改这条体温记录' : '已补记体温');
            paint(); renderTempRecords();
            if (returnToHistory && App.Workspace && App.Workspace.openHistory) {
              App.Workspace.openHistory({ tool: historyTool, preserve: true });
            }
            if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          } catch (err) {
            errEl.textContent = err.message;
          }
        }

        root.querySelector('#tm-save').addEventListener('click', save);
        root.querySelector('#tm-cancel').addEventListener('click', closeToHistory);
        valueEl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') save(); });
        atEl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') save(); });
      },
      function () {
        if (returnToHistory && !finished && App.Workspace && App.Workspace.openHistory) {
          App.Workspace.openHistory({ tool: historyTool, preserve: true });
        }
      }
    );
  }

  function confirmTempDelete(eventId, options) {
    options = options || {};
    var entry = findEvent(eventId);
    if (!entry) return;
    var d = new Date(entry.startedAt);
    var summary = d.toLocaleString('zh-CN') + ' · ' +
      (entry.kind === 'medication' && entry.extra
        ? '用药 ' + (entry.extra.medicine || '') + (entry.extra.dose ? ' ' + entry.extra.dose : '')
        : (entry.extra && entry.extra.value != null ? entry.extra.value + '°C' : '体温记录'));
    var returnToHistory = !!options.returnToHistory;
    var historyTool = options.tool || TOOL;
    U.openModal(
      '<h2>删掉这条记录？</h2><p class="sub">' + U.esc(summary) + '</p>' +
      '<p class="sub">删除后，趋势、统计和导出会同步更新。确认后的一小段时间内可以撤销。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="tm-del-cancel">取消</button>' +
      '<button class="btn primary" id="tm-del-ok" style="background:#D9534F">确认删除</button></div>',
      function (root) {
        function cancel() {
          U.closeModal();
          if (returnToHistory && App.Workspace && App.Workspace.openHistory) App.Workspace.openHistory({ tool: historyTool, preserve: true });
        }
        root.querySelector('#tm-del-cancel').addEventListener('click', cancel);
        root.querySelector('#tm-del-ok').addEventListener('click', function () {
          var removed;
          try { removed = App.Store.removeEvent(entry.id); }
          catch (err) { U.toast(err.message); return; }
          U.closeModal();
          if (returnToHistory && App.Workspace && App.Workspace.openHistory) App.Workspace.openHistory({ tool: historyTool, preserve: true });
          U.toast('已删除这条体温记录', {
            label: '撤销删除', duration: 8000,
            onClick: function () {
              App.Store.restoreDeletedEvent(removed.undoToken);
              U.toast('已恢复原记录');
              if (returnToHistory && App.Workspace && App.Workspace.openHistory) App.Workspace.openHistory({ tool: historyTool, preserve: true });
              if (App.Hub && App.Hub.refresh) App.Hub.refresh();
            }
          });
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
      }
    );
  }

  /* ---------- 体温：范围统计、趋势、用药与就诊摘要 ---------- */

  function tempRangeBounds(range) {
    var now = new Date();
    if (range === '24h') return { since: Date.now() - 86400000, until: Date.now(), label: '近 24 小时' };
    if (range === '7d' || range === '30d') {
      var start = new Date(now); start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - (range === '7d' ? 6 : 29));
      return { since: start.getTime(), until: Date.now(), label: range === '7d' ? '近 7 天' : '近 30 天' };
    }
    return { since: null, until: null, label: '全部记录' };
  }

  function tempEventsForRange(range) {
    var bounds = tempRangeBounds(range || tempRange);
    return App.Store.toolEvents(TOOL.id).filter(function (e) {
      var t = new Date(e.startedAt).getTime();
      if (!isFinite(t)) return false;
      if (bounds.since != null && t < bounds.since) return false;
      if (bounds.until != null && t > bounds.until) return false;
      return true;
    });
  }

  function tempRangeLabel(range) { return tempRangeBounds(range).label; }

  function tempChartSVG(summary) {
    var readings = summary.readings.slice(-120);
    if (!readings.length) return '<div class="tm-chart-empty">这个范围还没有体温读数；用药记录仍会保留在时间线和摘要中。</div>';
    var w = 720, h = 196, left = 38, right = 16, top = 16, bottom = 34;
    var t0 = new Date(readings[0].startedAt).getTime();
    var t1 = new Date(readings[readings.length - 1].startedAt).getTime();
    if (t1 <= t0) { t0 -= 3600000; t1 += 3600000; }
    var vals = readings.map(function (e) { return Number(e.extra.value); });
    var min = Math.min(35.5, Math.min.apply(null, vals) - 0.35);
    var max = Math.max(40.2, Math.max.apply(null, vals) + 0.35);
    if (max - min < 2) { min -= 0.5; max += 0.5; }
    function x(t) { return left + (w - left - right) * ((t - t0) / (t1 - t0)); }
    function y(v) { return top + (h - top - bottom) * ((max - v) / (max - min)); }
    var html = '<svg class="tm-chart-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="体温随实际时间变化图">';
    [36, 37, 38, 39, 40, 41].forEach(function (v) {
      if (v < min || v > max) return;
      html += '<line x1="' + left + '" x2="' + (w - right) + '" y1="' + y(v).toFixed(1) +
        '" y2="' + y(v).toFixed(1) + '" class="tm-grid' + (v === 38 ? ' is-fever' : '') + '"/>';
      html += '<text x="' + (left - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" class="tm-axis">' + v + '°</text>';
    });
    var points = readings.map(function (e) {
      var t = new Date(e.startedAt).getTime();
      return { e: e, t: t, x: x(t), y: y(Number(e.extra.value)) };
    });
    html += '<polyline points="' + points.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ') +
      '" class="tm-chart-line"/>';
    points.forEach(function (p) {
      var a = tempAssess(p.e.extra.value, p.e.extra.site);
      var color = a && a.level === 'critical' ? '#b42318' : (a && a.isFever ? '#d9534f' : '#4f8f83');
      html += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3.6" fill="' + color + '">' +
        '<title>' + U.esc(App.Temperature.dateTime(p.t) + ' · ' + p.e.extra.value + '°C · ' +
        App.Temperature.siteLabel(p.e.extra.site) + ' · ' + (a ? a.label : '')) + '</title></circle>';
    });
    var meds = summary.medications.filter(function (e) {
      var t = new Date(e.startedAt).getTime(); return t >= t0 && t <= t1;
    });
    meds.slice(-30).forEach(function (e) {
      var t = new Date(e.startedAt).getTime();
      html += '<line x1="' + x(t).toFixed(1) + '" x2="' + x(t).toFixed(1) + '" y1="' + (h - bottom + 3) +
        '" y2="' + (h - bottom + 10) + '" class="tm-med-tick"><title>' +
        U.esc(e.extra.medicine + (e.extra.dose ? ' ' + e.extra.dose : '') + ' · ' + App.Temperature.dateTime(t)) +
        '</title></line>';
    });
    var labelIndexes = [0, Math.floor((points.length - 1) / 2), points.length - 1];
    var seen = {};
    labelIndexes.forEach(function (i) {
      var p = points[i]; if (!p || seen[i]) return; seen[i] = true;
      var anchor = i === 0 ? 'start' : (i === points.length - 1 ? 'end' : 'middle');
      html += '<text x="' + p.x.toFixed(1) + '" y="' + (h - 8) + '" text-anchor="' + anchor + '" class="tm-axis">' +
        U.esc(App.Temperature.dateTime(p.t).slice(5)) + '</text>';
    });
    return html + '</svg><div class="tm-chart-legend"><span>红点：达到部位发热参考线</span><span>底部短竖线：用药记录（不代表推荐剂量）</span>' +
      (summary.readings.length > 120 ? '<span>图中仅显示最近 120 次，统计和报告仍使用全部所选记录</span>' : '') + '</div>';
  }

  function renderTempDashboard() {
    var box = el.body && el.body.querySelector('#tm-dashboard');
    if (!box || !isTemp() || !App.Temperature) return;
    var oldInsight = el.body.querySelector('#tm-insights');
    var oldMeds = el.body.querySelector('#tm-meds');
    var insightOpen = oldInsight ? oldInsight.open : true;
    var medsOpen = oldMeds ? oldMeds.open : false;
    var events = tempEventsForRange(tempRange);
    var summary = App.Temperature.summarize(events);
    var allEvents = App.Store.toolEvents(TOOL.id);
    var allReadings = allEvents.filter(function (e) { return e.kind !== 'medication' && e.extra && e.extra.value != null; });
    var baseline = App.Temperature.personalBaseline(allReadings);
    var intervals = App.Temperature.medicationIntervals(allEvents);
    tempQuickMeds = App.Temperature.recentMedications(allEvents, 4);

    var ranges = [['24h', '24 小时'], ['7d', '7 天'], ['30d', '30 天'], ['all', '全部']];
    var rangeHTML = '<div class="tm-ranges">' + ranges.map(function (r) {
      return '<button class="btn ghost sm' + (tempRange === r[0] ? ' is-on' : '') + '" data-tm-range="' + r[0] + '">' +
        r[1] + '</button>';
    }).join('') + '</div>';
    var stat = function (label, value, sub) {
      return '<div class="tm-stat"><b>' + U.esc(value) + '</b><span>' + U.esc(label) + '</span>' +
        (sub ? '<small>' + U.esc(sub) + '</small>' : '') + '</div>';
    };
    var statsHTML = '<div class="tm-stats-grid">' +
      stat('测量次数', summary.count + ' 次', tempRangeLabel(tempRange)) +
      stat('最低 / 最高', summary.count ? summary.min.toFixed(1) + ' / ' + summary.max.toFixed(1) + '°C' : '—', '') +
      stat('平均', summary.count ? summary.avg.toFixed(1) + '°C' : '—', '') +
      stat('发热参考线以上', summary.feverCount + ' 次', '按各条记录部位判断') +
      stat('最近测量间隔', summary.lastIntervalMs == null ? '—' : App.Temperature.formatDuration(summary.lastIntervalMs), '按实际测量时间') +
      stat('用药记录', summary.medicationCount + ' 次', '只记事实，不做给药建议') + '</div>';
    var baselineHTML = '<div class="tm-baseline">' + (baseline.median == null
      ? '个人参考：近 28 天同部位、非发热读数满 5 条后才显示；当前样本不足。'
      : '你的' + App.Temperature.siteLabel(baseline.site) + '近期参考中位数为 <b>' +
        baseline.median.toFixed(1) + '°C</b>（' + baseline.count + ' 条非发热读数）。这是个人历史参考，不是诊断。') + '</div>';
    var symptomsHTML = summary.symptoms.length
      ? '<div class="tm-symptom-summary"><b>症状汇总</b>' + summary.symptoms.map(function (s) {
        return '<span>' + U.esc(s.name) + ' ×' + s.count + '</span>';
      }).join('') + '</div>'
      : '<div class="tm-baseline">所选范围内没有勾选伴随症状。</div>';
    var episodeHTML = summary.episodes.length
      ? summary.episodes.slice(-3).reverse().map(function (ep) {
        return '<div class="tm-episode"><b>发热记录组 · ' + U.esc(App.Temperature.dateTime(ep.startedAt)) +
          ' 至 ' + U.esc(App.Temperature.dateTime(ep.lastAt)) + '</b><span>' + ep.count + ' 次 · 最高 ' +
          ep.max.toFixed(1) + '°C · 跨度 ' + App.Temperature.formatDuration(ep.lastAt - ep.startedAt) +
          '（仅记录跨度，不是连续发热时长）</span></div>';
      }).join('')
      : '<div class="tm-baseline">所选范围内没有连续的发热记录组。</div>';

    var medRows = summary.medications.slice().reverse().slice(0, 12).map(function (e) {
      var iv = intervals[e.id];
      var last = iv && iv.lastSame ? iv.lastSame : (iv && iv.lastAny ? iv.lastAny : null);
      var label = iv && iv.lastSame ? '距上次同种药 ' : (iv && iv.lastAny ? '距上次其他药 ' : '');
      return '<div class="tm-med-row"><time>' + U.esc(App.Temperature.dateTime(e.startedAt)) + '</time>' +
        '<div><b>' + U.esc(e.extra.medicine + (e.extra.dose ? ' · ' + e.extra.dose : '')) + '</b>' +
        '<span>' + (last ? U.esc(label + App.Temperature.formatDuration(last.ms)) : '没有更早的用药记录可计算间隔') +
        (e.note ? ' · ' + U.esc(e.note) : '') + '</span></div>' +
        '<button class="btn ghost sm" data-tm-med-edit="' + U.esc(e.id) + '">改</button>' +
        '<button class="btn ghost sm tm-del" data-tm-del="' + U.esc(e.id) + '">删</button></div>';
    }).join('');
    var quickHTML = tempQuickMeds.length
      ? '<div class="tm-quick-meds"><span>最近组合：</span>' + tempQuickMeds.map(function (m, i) {
        return '<button class="btn ghost sm" data-tm-med-quick="' + i + '">' +
          U.esc(m.medicine + (m.dose ? ' · ' + m.dose : '')) + '</button>';
      }).join('') + '</div>' : '';

    box.innerHTML =
      '<details class="tm-panel" id="tm-insights"' + (insightOpen ? ' open' : '') + '>' +
      '<summary>统计、趋势与就诊摘要 <em>' + tempRangeLabel(tempRange) + ' · ' + summary.count + ' 次体温 / ' +
      summary.medicationCount + ' 次用药</em></summary><div class="tm-panel-body">' + rangeHTML + statsHTML +
      baselineHTML + '<div class="tm-chart">' + tempChartSVG(summary) + '</div>' + symptomsHTML + episodeHTML +
      '<div class="tm-report-actions"><button class="btn primary sm" data-tm-report="1">生成就诊摘要</button>' +
      '<button class="btn ghost sm" data-tm-csv="range">导出当前范围 CSV</button>' +
      '<button class="btn ghost sm" data-tm-csv="all">导出全部 CSV</button></div>' +
      '<p class="mv-tip">报告只整理手动记录，不提供诊断、药品剂量或治疗方案。</p></div></details>' +
      '<details class="tm-panel" id="tm-meds"' + (medsOpen ? ' open' : '') + '>' +
      '<summary>用药记录与实际间隔 <em>只计算已经记下的时间，不提醒能否再次用药</em></summary>' +
      '<div class="tm-panel-body">' + quickHTML +
      '<div class="tm-actions"><button class="btn primary sm" data-tm-med-add="1">＋ 记一次用药</button></div>' +
      '<div class="tm-med-list">' + (medRows || '<div class="tm-empty">这个范围没有用药记录。药名、剂量都可以只填手头实际记录的内容。</div>') +
      '</div></div></details>';
  }

  function openMedicationEditor(eventId, preset, options) {
    options = options || {};
    var entry = eventId ? findEvent(eventId) : null;
    if (eventId && !entry) { U.toast('这条用药记录已不存在'); return; }
    var ex = entry && entry.extra ? entry.extra : {};
    var atValue = localDateTimeValue(entry ? entry.startedAt : new Date());
    var medicine = entry ? (ex.medicine || '') : (preset && preset.medicine || '');
    var dose = entry ? (ex.dose || '') : (preset && preset.dose || '');
    var allMeds = App.Store.toolEvents(TOOL.id).filter(function (e) { return e.kind === 'medication'; });
    var names = [];
    allMeds.forEach(function (e) {
      var name = e.extra && e.extra.medicine;
      if (name && names.indexOf(name) < 0) names.push(name);
    });
    U.openModal(
      '<div class="tm-med-editor"><span class="hb-eyebrow">MEDICATION NOTE</span>' +
      '<h2>' + (entry ? '修改用药记录' : '记一次用药') + '</h2>' +
      '<p class="sub">只记录实际用药，不计算安全剂量或下次可用药时间。用法请遵医嘱和药品说明。</p>' +
      '<div class="tm-editor-grid">' +
      '<label><span>药名</span><input class="field" id="tm-med-name" maxlength="40" list="tm-med-names" value="' +
      U.esc(medicine) + '" placeholder="例如 对乙酰氨基酚"></label>' +
      '<label><span>剂量描述（可留空）</span><input class="field" id="tm-med-dose" maxlength="40" value="' +
      U.esc(dose) + '" placeholder="例如 5 ml / 1 片，仅照录"></label>' +
      '<label><span>实际用药时间</span><input class="field" id="tm-med-at" type="datetime-local" value="' + U.esc(atValue) + '"></label>' +
      '<label class="tm-note"><span>备注（可留空）</span><textarea class="field" id="tm-med-note" maxlength="200" rows="3" placeholder="例如 按医嘱服用；不写推测诊断。">' +
      U.esc(entry ? (entry.note || '') : '') + '</textarea></label>' +
      '</div><datalist id="tm-med-names">' + names.map(function (n) { return '<option value="' + U.esc(n) + '">'; }).join('') + '</datalist>' +
      '<div class="bd-err" id="tm-med-error"></div><div class="modal-actions">' +
      '<button class="btn ghost" id="tm-med-cancel">取消</button><button class="btn primary" id="tm-med-save">' +
      (entry ? '保存修改' : '记下用药') + '</button></div></div>',
      function (root) {
        var nameEl = root.querySelector('#tm-med-name');
        var doseEl = root.querySelector('#tm-med-dose');
        var atEl = root.querySelector('#tm-med-at');
        var noteEl = root.querySelector('#tm-med-note');
        var errEl = root.querySelector('#tm-med-error');
        nameEl.focus();
        function closeBack() {
          U.closeModal();
          if (options.returnToHistory && App.Workspace && App.Workspace.openHistory) App.Workspace.openHistory({ tool: options.tool || TOOL, preserve: true });
        }
        function save() {
          if (!nameEl.value.trim()) { errEl.textContent = '请填写药名'; nameEl.focus(); return; }
          var at = new Date(atEl.value);
          if (!atEl.value || isNaN(at.getTime())) { errEl.textContent = '请选择实际用药时间'; return; }
          var payload = {
            startedAt: at.toISOString(),
            title: '用药 · ' + nameEl.value.trim() + (doseEl.value.trim() ? ' ' + doseEl.value.trim() : ''),
            note: noteEl.value.trim(),
            extra: Object.assign({}, ex, { medicine: nameEl.value.trim(), dose: doseEl.value.trim() })
          };
          try {
            if (entry) App.Store.updateEvent(entry.id, payload);
            else App.Store.addEvent({
              code: TOOL.code, kind: 'medication', toolId: TOOL.id, durationS: 0,
              startedAt: at, title: payload.title, note: payload.note, extra: payload.extra
            });
            U.closeModal();
            U.toast(entry ? '用药记录已修改' : '已记下用药');
            renderTempRecords(); renderTempDashboard();
            if (options.returnToHistory && App.Workspace && App.Workspace.openHistory) App.Workspace.openHistory({ tool: options.tool || TOOL, preserve: true });
            if (App.Hub && App.Hub.refresh) App.Hub.refresh();
          } catch (err) { errEl.textContent = err.message; }
        }
        root.querySelector('#tm-med-save').addEventListener('click', save);
        root.querySelector('#tm-med-cancel').addEventListener('click', closeBack);
        nameEl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') save(); });
        doseEl.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') save(); });
      }
    );
  }

  function downloadText(filename, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function openTempReport() {
    var report = App.Temperature.buildReport(tempEventsForRange(tempRange), {
      rangeLabel: tempRangeLabel(tempRange), allEvents: App.Store.toolEvents(TOOL.id)
    });
    U.openModal(
      '<div class="tm-report-modal"><span class="hb-eyebrow">DOCTOR SUMMARY</span><h2>就诊摘要</h2>' +
      '<p class="sub">仅整理所选范围内的手动记录；请核对后再给医生看。不是诊断或用药建议。</p>' +
      '<pre class="tm-report-text" id="tm-report-text">' + U.esc(report) + '</pre>' +
      '<div class="modal-actions tm-report-actions"><button class="btn ghost" id="tm-report-copy">复制</button>' +
      '<button class="btn ghost" id="tm-report-txt">下载 TXT</button><button class="btn ghost" id="tm-report-print">打印 / 保存 PDF</button>' +
      '<button class="btn primary" id="tm-report-close">关闭</button></div></div>',
      function (root) {
        root.querySelector('#tm-report-close').addEventListener('click', U.closeModal);
        root.querySelector('#tm-report-txt').addEventListener('click', function () {
          downloadText('帮手库-体温就诊摘要-' + U.dayKey(new Date()) + '.txt', report, 'text/plain;charset=utf-8');
        });
        root.querySelector('#tm-report-print').addEventListener('click', function () { global.print(); });
        root.querySelector('#tm-report-copy').addEventListener('click', function () {
          function fallback() {
            var area = root.querySelector('#tm-report-text');
            var range = document.createRange(); range.selectNodeContents(area);
            var sel = global.getSelection(); sel.removeAllRanges(); sel.addRange(range);
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
            U.toast(ok ? '摘要已复制' : '请选中摘要文字后手动复制');
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(report).then(function () { U.toast('摘要已复制'); }).catch(fallback);
          } else fallback();
        });
      }
    );
  }

  function exportTempCSV(mode) {
    var events = mode === 'all' ? App.Store.toolEvents(TOOL.id) : tempEventsForRange(tempRange);
    if (!events.length) { U.toast('当前没有可导出的记录'); return; }
    downloadText('帮手库-体温与用药-' + U.dayKey(new Date()) + '.csv', App.Temperature.csvText(events), 'text/csv;charset=utf-8');
    U.toast('CSV 已导出');
  }

  function paintStats() {
    var p = P();
    var from = new Date(Date.now() - 7 * 86400000);
    var list = App.Store.toolEvents(TOOL.id).filter(function (e) {
      return new Date(e.startedAt) >= from && e.extra && typeof e.extra.value === 'number';
    });
    var box = el.body.querySelector('#mv-stats');
    if (!box) return;
    if (!list.length) { box.textContent = ''; return; }
    if (isReading()) {
      var rs = App.Store.readingStats(TOOL.id);
      box.textContent = '近 7 天共读 ' + rs.weekPages + ' 页 · ' + rs.weekCount + ' 笔 · ' + rs.activeDays + ' 个阅读日';
      return;
    }
    var sum = 0, alerts = 0;
    list.forEach(function (e) {
      sum += e.extra.value;
      var assessment = isTemp() ? tempAssess(e.extra.value, e.extra.site) : null;
      if (assessment ? assessment.isFever : judge(e.extra.value).level === 'alert') alerts++;
    });
    var avg = sum / list.length;
    var txt = '本周 ' + list.length + ' 次 · 均值 ' + fmtVal(avg) + (p.unit || '');
    if (alerts) txt += ' · 超出区间 ' + alerts + ' 次';
    box.textContent = txt;
  }

  function pick(id) {
    App.Store.setActiveTool('metric', id);
    TOOL = App.Store.getTool(id);
    render();
  }

  App.Metric = {
    openReadingEditor: openReadingEditor,
    confirmReadingDelete: confirmReadingDelete,
    init: function () {
      U = App.UI;
      el.tools = document.getElementById('mv-tools');
      el.body = document.getElementById('mv-body');
      TOOL = App.Store.activeTool('metric');
      render();
      App.Store.on(function (type) {
        if (isWeight()) {
          if (type === 'tools') render();
          return;
        }
        if (isMood()) {
          if (type === 'events' || type === 'tools' || type === 'codes') render();
          return;
        }
        if (type === 'events' || type === 'codes') {
          var mask = document.getElementById('mask');
          var modalOpen = !!(mask && !mask.hidden && mask.querySelector('.tm-editor, .tm-med-editor'));
          if (el.body && el.body.querySelector('#mv-num') && !modalOpen) paint();
          if (!modalOpen) { renderTempRecords(); renderTempDashboard(); }
        }
        if (type === 'tools') render();
      });
    },
    render: render,
    openTempEditor: openTempEditor,
    confirmTempDelete: confirmTempDelete,
    tempContext: tempContext,
    openMedicationEditor: openMedicationEditor,
    temperatureReport: function (range) {
      return App.Temperature.buildReport(tempEventsForRange(range), {
        rangeLabel: tempRangeLabel(range), allEvents: App.Store.toolEvents(TOOL.id)
      });
    }
  };
})(window);
