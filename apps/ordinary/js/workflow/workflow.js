/**
 * workflow.js —— 轻量跨工具专注流程。
 * 不新增页面，只把清单对象、周期对象和番茄钟接起来。
 */
(function (global) {
  'use strict';
  var App = global.App;
  var U;
  var selected = null;
  var mode = '番茄';

  function findTool(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }
  function collect() {
    var out = [];
    App.Store.tools('state').forEach(function (t) {
      App.Store.entitiesByTool(t.id).forEach(function (en) {
        if (en.status === 'done') return;
        out.push({ id: en.id, title: en.title, code: en.code || t.code, emoji: t.emoji || '•', toolName: t.name, cls: 'state', meta: en.meta || {} });
      });
    });
    App.Store.tools('cycle').forEach(function (t) {
      App.Store.entitiesByTool(t.id).forEach(function (en) {
        out.push({ id: en.id, title: en.title, code: en.code || t.code, emoji: t.emoji || '•', toolName: t.name, cls: 'cycle', meta: en.meta || {} });
      });
    });
    out.sort(function (a, b) {
      var ad = a.meta && a.meta.dueDate ? a.meta.dueDate : '9999';
      var bd = b.meta && b.meta.dueDate ? b.meta.dueDate : '9999';
      return ad < bd ? -1 : ad > bd ? 1 : 0;
    });
    return out;
  }
  function targetButton(x, i) {
    var sub = x.cls === 'cycle' ? '周期对象 · ' + (x.meta.action || '维护') : (x.meta.dueDate ? x.meta.dueDate + ' 到期' : x.toolName);
    return '<button type="button" class="hb-flow-target" data-flow-target="' + i + '"><span>' + U.esc(x.emoji) + '</span><b>' + U.esc(x.title) + '</b><small>' + U.esc(sub) + '</small><em>→</em></button>';
  }
  function open() {
    if (!U) U = App.UI;
    var list = collect();
    selected = list[0] || null;
    mode = '番茄';
    U.openModal(
      '<div class="nx-flow"><header class="nx-flow-head"><span>🍅</span><div><span class="nx-eyebrow">FOCUS WORKFLOW</span><h2>把一件事交给专注流程</h2><p>选一个对象 → 专注 → 回到原工具记账。</p></div></header>' +
      '<div class="hb-flow-track nx-flow-track"><b>1 选对象</b><i>→</i><b>2 专注</b><i>→</i><b>3 回流</b><i>→</i><b>4 回顾</b></div>' +
      '<div class="hb-flow-targets nx-flow-targets" id="flow-targets">' + (list.length ? list.slice(0, 40).map(targetButton).join('') : '<div class="hb-flow-empty">还没有清单或周期对象，可以直接写自定义事项。</div>') + '</div>' +
      '<label class="hb-flow-custom"><span>自定义事项</span><input class="field" id="flow-custom" maxlength="60" placeholder="例如：整理明天的答辩提纲"></label>' +
      '<div class="hb-flow-modes" id="flow-modes"><button class="active" data-flow-mode="番茄">🍅 25 分钟</button><button data-flow-mode="深度">🎧 50 分钟</button><button data-flow-mode="正计时">⏱ 正计时</button></div>' +
      '<div class="modal-actions nx-flow-actions"><button class="btn ghost" id="flow-cancel">取消</button><button class="btn primary" id="flow-start">开始专注</button></div></div>',
      function (root) {
        var custom = root.querySelector('#flow-custom');
        var box = root.querySelector('#flow-targets');
        function sync() { [].forEach.call(box.querySelectorAll('[data-flow-target]'), function (b, i) { b.classList.toggle('active', selected && list[i] === selected); }); }
        box.addEventListener('click', function (e) {
          var b = e.target.closest('[data-flow-target]'); if (!b) return;
          selected = list[Number(b.getAttribute('data-flow-target'))]; custom.value = ''; sync();
        });
        custom.addEventListener('input', function () { if (custom.value.trim()) { selected = null; sync(); } });
        root.querySelector('#flow-modes').addEventListener('click', function (e) {
          var b = e.target.closest('[data-flow-mode]'); if (!b) return;
          mode = b.getAttribute('data-flow-mode');
          [].forEach.call(root.querySelectorAll('[data-flow-mode]'), function (x) { x.classList.toggle('active', x === b); });
        });
        root.querySelector('#flow-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#flow-start').addEventListener('click', function () {
          var title = custom.value.trim();
          if (!selected && !title) { custom.focus(); U.toast('先选一个对象或写一件事'); return; }
          var timer = findTool(mode) || findTool('番茄');
          if (!timer) { U.toast('没有可用的计时工具'); return; }
          App.Store.setActiveTool('timer', timer.id);
          if (App.Pomodoro.startWith({ code: selected ? selected.code : timer.code, refId: selected ? selected.id : null, title: title || selected.title }) === false) return;
          U.closeModal(); App.go('pomodoro'); U.toast('工作流已开始');
        });
        sync();
      }
    );
  }
  App.Workflow = { open: open, collect: collect };
})(window);