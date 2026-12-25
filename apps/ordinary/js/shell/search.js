/**
 * search.js —— 跨工具统一搜索。
 *
 * 不依赖网络服务：把当前档案的工具、对象和历史记录临时扁平化，
 * 用一个自带的模糊匹配器排序。查询“猫砂”“原则”“答辩”“西兰花”
 * 都能跨工具定位，而不是只过滤工具箱名称。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var input = null, form = null, panel = null;
  var results = [], activeIndex = -1;
  var bound = false;

  function norm(v) {
    return String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function compact(v) {
    return norm(v).replace(/[\s\-_/·，。,.!?！？()（）《》“”"'、:：;；]+/g, '');
  }
  function escaped(v) { return U ? U.esc(v) : String(v == null ? '' : v); }

  function subsequenceScore(q, text) {
    var qi = 0, last = -1, gaps = 0;
    for (var i = 0; i < text.length && qi < q.length; i++) {
      if (text.charAt(i) === q.charAt(qi)) {
        if (last >= 0) gaps += i - last - 1;
        last = i;
        qi++;
      }
    }
    if (qi < q.length) return 0;
    return Math.max(8, 42 - gaps * 2);
  }

  function scoreFields(q, fields) {
    var nq = norm(q), cq = compact(q), best = 0;
    if (!nq) return 0;
    fields.forEach(function (field) {
      var text = norm(field);
      if (!text) return;
      var ct = compact(text);
      var s = 0;
      if (text === nq || ct === cq) s = 120;
      else if (text.indexOf(nq) === 0 || (cq && ct.indexOf(cq) === 0)) s = 92;
      else if (text.indexOf(nq) >= 0 || (cq && ct.indexOf(cq) >= 0)) s = 76;
      else s = subsequenceScore(cq || nq, ct || text);
      if (s > best) best = s;
    });
    return best;
  }

  function metaFields(meta) {
    if (!meta) return [];
    var out = [];
    Object.keys(meta).forEach(function (k) {
      if (['doneAt', 'createdAt', 'startedAt'].indexOf(k) >= 0) return;
      var v = meta[k];
      if (v == null || v === '') return;
      if (Array.isArray(v)) out.push(v.join(' '));
      else if (typeof v !== 'object') out.push(v);
    });
    return out;
  }

  function toolMap() {
    var map = {};
    App.Store.tools(null).forEach(function (t) { map[t.id] = t; });
    return map;
  }

  function codeLabel(code) {
    var c = code ? App.Store.getCode(code) : null;
    return c ? c.label : '';
  }

  function collect(q) {
    var tools = App.Store.tools(null), byId = toolMap(), out = [];
    tools.forEach(function (t) {
      var s = scoreFields(q, [t.name, t.emoji, t.cls, codeLabel(t.code)]);
      if (s) out.push({ type: 'tool', id: t.id, toolId: t.id, title: t.emoji + ' ' + t.name,
        subtitle: (t.cls === 'timer' ? '计时' : t.cls === 'metric' ? '读数' : t.cls === 'state' ? '清单' : '周期') + (t.code ? ' · ' + (codeLabel(t.code) || t.code) : ''),
        score: s + 6, tool: t });
    });
    if (App.People && App.People.search) {
      App.People.search(q, 6).forEach(function (x) {
        var p = x.person;
        out.push({
          type: 'person', id: p.id, personId: p.id,
          title: '👤 ' + p.name,
          subtitle: p.relationFull + (x.hit && x.hit !== '称呼' ? ' · 命中' + x.hit : ''),
          score: x.score + 3
        });
      });
    }
    App.Store.entities().forEach(function (en) {
      var t = byId[en.toolId];
      if (!t) return;
      var fields = [en.title, codeLabel(en.code), t.name].concat(metaFields(en.meta));
      var s = scoreFields(q, fields);
      if (!s) return;
      out.push({ type: 'entity', id: en.id, toolId: en.toolId, entityId: en.id,
        title: (t.emoji || '•') + ' ' + en.title,
        subtitle: t.name + ' · ' + (t.name === '买菜'
          ? ({ open: '待买', doing: '待买', done: '已买', deferred: '暂缓', cancelled: '不买了' })[en.status] || '待买'
          : (en.status === 'done' ? '已完成/已收纳' : en.status === 'doing' ? '进行中' : '待处理')),
        score: s + 3, tool: t, entity: en });
    });
    App.Store.queryEvents({}).slice(0, 1200).forEach(function (e) {
      var t = byId[e.toolId];
      var extra = e.extra || {};
      var fields = [e.title, e.note, extra.name, extra.activity, extra.bookTitle, codeLabel(e.code), t && t.name].concat(metaFields(extra));
      var s = scoreFields(q, fields);
      if (!s) return;
      out.push({ type: 'event', id: e.id, toolId: e.toolId, eventId: e.id,
        title: (t ? (t.emoji || '•') : '•') + ' ' + (e.title || '未命名记录'),
        subtitle: (t ? t.name : '记录') + ' · ' + U.whenText(e.startedAt) + (Number(e.durationS) ? ' · ' + U.fmtDur(e.durationS) : ''),
        score: s, tool: t, event: e });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out.slice(0, 12);
  }

  function render() {
    if (!panel || !input) return;
    var q = input.value.trim();
    if (!q) { panel.hidden = true; panel.innerHTML = ''; activeIndex = -1; return; }
    results = collect(q);
    if (!results.length) {
      panel.innerHTML = '<div class="nx-search-empty">没有匹配结果<br><small>试试工具名、对象名或记录里的一句话</small></div>';
      panel.hidden = false;
      activeIndex = -1;
      return;
    }
    if (activeIndex >= results.length) activeIndex = 0;
    panel.innerHTML = results.map(function (r, i) {
      return '<button type="button" class="nx-search-result' + (i === activeIndex ? ' active' : '') + '" data-search-index="' + i + '">' +
        '<span class="nx-search-kind is-' + r.type + '">' + (r.type === 'tool' ? '工具' : r.type === 'entity' ? '对象' : r.type === 'person' ? '人物' : '记录') + '</span>' +
        '<span class="nx-search-copy"><b>' + escaped(r.title) + '</b><small>' + escaped(r.subtitle) + '</small></span>' +
        '<em>↵</em></button>';
    }).join('');
    panel.hidden = false;
  }

  function openResult(r) {
    if (!r) return;
    if (r.type === 'person') {
      input.value = '';
      panel.hidden = true;
      results = [];
      activeIndex = -1;
      if (App.Person && App.Person.open) App.Person.open(r.personId);
      else { App.go('people'); U.toast('已打开人物'); }
      return;
    }
    if (!r.tool) {
      input.value = '';
      panel.hidden = true;
      if (r.type === 'event') {
        App.go('review');
        if (App.Review && App.Review.show) App.Review.show('timeline');
        U.toast('已打开时间线');
      } else {
        App.go('tools');
        U.toast('已打开工具箱');
      }
      return;
    }
    if (App.Hub && App.Hub.openTool) App.Hub.openTool(r.tool);
    else {
      var view = r.tool.cls === 'timer' ? 'pomodoro' : r.tool.cls;
      App.Store.setActiveTool(r.tool.cls, r.tool.id);
      App.go(view);
    }
    input.value = '';
    panel.hidden = true;
    results = [];
    activeIndex = -1;
    if (r.type === 'event' && App.Workspace && App.Workspace.openHistory) {
      setTimeout(function () { App.Workspace.openHistory(); }, 80);
      U.toast('已打开对应工具的历史');
    } else {
      U.toast(r.type === 'entity' ? '已打开：' + (r.entity.title || r.tool.name) : '已打开：' + r.tool.name);
    }
  }

  function choose(index) {
    if (!results.length) return;
    if (index < 0) index = 0;
    openResult(results[index]);
  }

  function submit() {
    if (input && input.value.trim() && results.length) { choose(activeIndex); return true; }
    if (input && input.value.trim()) { U.toast('没有找到匹配内容'); return true; }
    return false;
  }

  function move(delta) {
    if (!results.length) return;
    activeIndex = (activeIndex + delta + results.length) % results.length;
    render();
  }

  function init() {
    if (bound) return;
    U = App.UI;
    form = document.getElementById('hb-search-form');
    input = document.getElementById('hb-search');
    if (!form || !input) return;
    bound = true;
    panel = document.createElement('div');
    panel.className = 'nx-search-panel';
    panel.hidden = true;
    form.appendChild(panel);
    input.addEventListener('input', function () { activeIndex = -1; render(); });
    input.addEventListener('focus', function () { if (input.value.trim()) render(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Escape') { panel.hidden = true; }
    });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('[data-search-index]');
      if (b) choose(Number(b.getAttribute('data-search-index')) || 0);
    });
    document.addEventListener('pointerdown', function (e) {
      if (!form.contains(e.target)) panel.hidden = true;
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submit();
    });
  }

  App.Search = { init: init, query: function () { render(); }, submit: submit, collect: collect };
})(window);
