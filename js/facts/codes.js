/**
 * codes.js —— 科目管理。
 *
 * 页面入口已移除，数据与板块生成逻辑仍在使用（生活板块、时间线筛选、
 * 历史记录的 code 关联都从这里取编码表）。
 *
 * 设计上的两条硬约束：
 * 1. 编码号一旦分配就不能改——历史记录靠它关联，改号等于断链。
 * 2. 只能停用，不能删除——账本要能一直翻回去。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var el = {};

  var ICON_EDIT = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  var ICON_OFF = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13"/></svg>';
  var ICON_ON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>';

  function renderSummary() {
    if (!el.summary) return;
    var all = App.Store.codes(true);
    var active = all.filter(function (c) { return !c.archived; }).length;
    var archived = all.length - active;
    var tools = App.Store.tools(null).filter(function (t) { return !t.archived; }).length;
    el.summary.innerHTML =
      '<div class="hb-stat-card"><span>启用板块</span><b>' + active + '</b><em>首页与侧栏显示</em></div>' +
      '<div class="hb-stat-card"><span>已停用</span><b>' + archived + '</b><em>历史仍可追溯</em></div>' +
      '<div class="hb-stat-card"><span>启用工具</span><b>' + tools + '</b><em>全部工具表</em></div>';
  }

  function render() {
    renderSummary();
    var codes = App.Store.codes(true);
    if (!codes.length) {
      el.list.innerHTML = '<div class="empty"><span class="face">◡̈</span>还没有科目，先建一个。</div>';
      return;
    }

    el.list.innerHTML = codes.map(function (c) {
      var use = App.Store.codeUsage(c.code);
      var usage = use.count
        ? U.hoursText(use.totalS) + ' · ' + use.count + ' 笔'
        : '还没用过';
      return '<div class="code-row' + (c.archived ? ' archived' : '') + '" data-code="' + c.code + '">' +
        '<div class="code-emoji" style="background:' + U.esc(c.color) + '1F">' + U.esc(c.emoji) + '</div>' +
        '<div class="code-info">' +
        '<div class="code-name">' + U.esc(c.label) + '</div>' +
        '<div class="code-num-q">' + c.code + (c.archived ? ' · 已停用' : '') + '</div>' +
        '</div>' +
        '<div class="code-usage">' + usage + '</div>' +
        '<div class="code-actions">' +
        '<button class="icon-btn" data-edit="' + c.code + '" title="编辑">' + ICON_EDIT + '</button>' +
        '<button class="icon-btn" data-toggle="' + c.code + '" title="' + (c.archived ? '启用' : '停用') + '">' +
        (c.archived ? ICON_ON : ICON_OFF) + '</button>' +
        '</div>' +
        '</div>';
    }).join('');
  }

  function editor(mode, code) {
    var item = code ? App.Store.getCode(code) : null;
    var assigned = item ? item.code : App.Store.nextCode();
    var picked = { emoji: item ? item.emoji : '🎯', color: item ? item.color : U.COLORS[0] };

    var emojiHtml = U.EMOJIS.map(function (e) {
      return '<button class="emoji-opt' + (e === picked.emoji ? ' active' : '') + '" data-emoji="' + e + '">' + e + '</button>';
    }).join('');

    var colorHtml = U.COLORS.map(function (c) {
      return '<button class="swatch' + (c === picked.color ? ' active' : '') + '" data-color="' + c + '" style="background:' + c + '"></button>';
    }).join('');

    U.openModal(
      '<h2>' + (mode === 'new' ? '新建科目' : '编辑科目') + '</h2>' +
      '<p class="sub">编号 ' + assigned + ' 会一直跟着它，之后不能改</p>' +

      '<div class="modal-field">' +
      '<label class="field-label">名字</label>' +
      '<input class="field" id="ce-label" maxlength="12" autocomplete="off" value="' + (item ? U.esc(item.label) : '') + '" placeholder="比如：代码开发">' +
      '</div>' +

      '<div class="modal-field">' +
      '<label class="field-label">图标</label>' +
      '<div class="emoji-grid" id="ce-emoji">' + emojiHtml + '</div>' +
      '</div>' +

      '<div class="modal-field">' +
      '<label class="field-label">颜色</label>' +
      '<div class="swatches" id="ce-color">' + colorHtml + '</div>' +
      '</div>' +

      '<div class="modal-actions">' +
      '<button class="btn ghost" id="ce-cancel">取消</button>' +
      '<button class="btn primary" id="ce-save">保存</button>' +
      '</div>',

      function (root) {
        var label = root.querySelector('#ce-label');
        var emojiBox = root.querySelector('#ce-emoji');
        var colorBox = root.querySelector('#ce-color');

        emojiBox.addEventListener('click', function (e) {
          var b = e.target.closest('[data-emoji]');
          if (!b) return;
          picked.emoji = b.getAttribute('data-emoji');
          [].forEach.call(emojiBox.children, function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        });

        colorBox.addEventListener('click', function (e) {
          var b = e.target.closest('[data-color]');
          if (!b) return;
          picked.color = b.getAttribute('data-color');
          [].forEach.call(colorBox.children, function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        });

        function save() {
          var name = label.value.trim();
          if (!name) { U.toast('给它起个名字'); label.focus(); return; }
          try {
            if (mode === 'new') {
              App.Store.addCode({ label: name, emoji: picked.emoji, color: picked.color });
            } else {
              App.Store.updateCode(code, { label: name, emoji: picked.emoji, color: picked.color });
            }
            U.closeModal();
            U.toast(mode === 'new' ? '建好了' : '已保存');
          } catch (err) {
            U.toast(err.message);
          }
        }

        root.querySelector('#ce-save').addEventListener('click', save);
        root.querySelector('#ce-cancel').addEventListener('click', U.closeModal);
        label.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        setTimeout(function () { label.focus(); label.select(); }, 40);
      }
    );
  }

  function toggleArchive(code) {
    var c = App.Store.getCode(code);
    if (!c) return;
    if (!c.archived) {
      var use = App.Store.codeUsage(code);
      U.openModal(
        '<h2>停用「' + U.esc(c.label) + '」？</h2>' +
        '<p class="sub">' + (use.count
          ? '已有的 ' + use.count + ' 笔记录会完整保留，只是之后选科目时不再出现。'
          : '之后选科目时不再出现。') + '</p>' +
        '<div class="modal-actions">' +
        '<button class="btn ghost" id="ac-cancel">算了</button>' +
        '<button class="btn primary" id="ac-ok">停用</button>' +
        '</div>',
        function (root) {
          root.querySelector('#ac-cancel').addEventListener('click', U.closeModal);
          root.querySelector('#ac-ok').addEventListener('click', function () {
            App.Store.archiveCode(code);
            U.closeModal();
            U.toast('已停用，历史记录还在');
          });
        }
      );
    } else {
      App.Store.updateCode(code, { archived: false });
      U.toast('已启用');
    }
  }

  function exportData() {
    var text = App.Store.exportJSON();
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    a.href = url;
    a.download = '帮手库备份-' + U.fmtDateInput(d) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    U.toast('已导出备份文件');
  }

  function importData() {
    U.openModal(
      '<h2>导入备份</h2>' +
      '<p class="sub">先检查备份内容，再覆盖当前档案。导入前会自动保留一份当前数据作为回滚点。</p>' +
      '<div class="hb-import-picker"><label class="btn ghost sm" for="im-file">选择 JSON 文件</label><input id="im-file" type="file" accept=".json,application/json" hidden><span id="im-file-name">也可以直接把备份内容粘贴到下面</span></div>' +
      '<textarea class="field" id="im-text" rows="7" placeholder="粘贴 JSON…"></textarea>' +
      '<div class="hb-import-preview" id="im-preview"><b>还没有检查备份</b><span>选择文件或粘贴内容后，点「检查备份」。</span></div>' +
      '<div class="modal-actions"><button class="btn ghost" id="im-cancel">取消</button><button class="btn ghost" id="im-preview-btn">检查备份</button><button class="btn primary" id="im-ok" disabled>覆盖当前档案</button></div>',
      function (root) {
        var fileEl = root.querySelector('#im-file');
        var textEl = root.querySelector('#im-text');
        var previewEl = root.querySelector('#im-preview');
        var okBtn = root.querySelector('#im-ok');
        var fileNameEl = root.querySelector('#im-file-name');
        var valid = false;

        function resetPreview() {
          valid = false;
          okBtn.disabled = true;
          previewEl.className = 'hb-import-preview';
          previewEl.innerHTML = '<b>内容已改变</b><span>请重新检查备份。</span>';
        }
        function fail(message) {
          valid = false;
          okBtn.disabled = true;
          previewEl.className = 'hb-import-preview bad';
          previewEl.innerHTML = '<b>无法导入</b><span>' + U.esc(message) + '</span>';
        }
        function check() {
          var text = textEl.value.trim();
          if (!text) { fail('还没有选择文件或粘贴内容。'); return false; }
          try {
            var p = App.Store.previewJSON(text);
            valid = true;
            okBtn.disabled = false;
            previewEl.className = 'hb-import-preview good';
            previewEl.innerHTML = '<b>备份可以导入</b><span>' + p.events + ' 条记录 · ' + p.entities + ' 个对象 · ' + p.codes + ' 个生活板块 · ' + p.tools + ' 个工具' + (p.profileName ? ' · 档案「' + U.esc(p.profileName) + '」' : '') + '</span>';
            return true;
          } catch (err) {
            fail(err.message);
            return false;
          }
        }

        fileEl.addEventListener('change', function () {
          var f = fileEl.files && fileEl.files[0];
          if (!f) return;
          fileNameEl.textContent = f.name;
          var reader = new FileReader();
          reader.onload = function () {
            textEl.value = String(reader.result || '');
            check();
          };
          reader.onerror = function () { fail('文件读取失败，请换一个备份文件。'); };
          reader.readAsText(f, 'utf-8');
        });
        textEl.addEventListener('input', resetPreview);
        root.querySelector('#im-preview-btn').addEventListener('click', check);
        root.querySelector('#im-cancel').addEventListener('click', U.closeModal);
        okBtn.addEventListener('click', function () {
          if (!valid && !check()) return;
          try {
            App.Store.importJSON(textEl.value);
            U.closeModal();
            U.toast('导入完成，当前档案已更新');
            if (App.Hub && App.Hub.refresh) App.Hub.refresh();
            App.go('home');
          } catch (err) {
            fail('导入失败：' + err.message);
          }
        });
      }
    );
  }

  /* ---------- 桌面提醒开关 ----------
   *
   * 授权必须由用户点出来（浏览器的硬规矩），所以开关和授权是同一个按钮。
   * 三种状态，按钮文案就是当前状态：没授权 → 「开启桌面提醒」，
   * 授权了但总开关关着 → 「提醒：关」，开着 → 「提醒：开」。
   */
  function paintNotify() {
    var b = document.getElementById('data-notify');
    if (!b) return;
    if (!U.canNotify()) {
      b.disabled = true;
      b.textContent = '这台浏览器不支持提醒';
      return;
    }
    var granted = window.Notification.permission === 'granted';
    var on = granted && App.Store.getSettings().notifyOn !== false;
    b.disabled = false;
    b.textContent = !granted ? '开启桌面提醒' : (on ? '提醒：开' : '提醒：关');
    b.className = 'btn sm ' + (on ? 'primary' : 'ghost');
    b.title = on ? '点一下关掉桌面提醒'
      : '开了以后：番茄收尾、周期到点、喝水差额，都会从桌面喊你';
  }

  function bindNotify() {
    var b = document.getElementById('data-notify');
    if (!b) return;
    b.addEventListener('click', function () {
      if (!U.canNotify()) { U.toast('这个浏览器没有通知功能'); return; }
      if (window.Notification.permission === 'granted') {
        var on = App.Store.getSettings().notifyOn !== false;
        App.Store.setSettings({ notifyOn: !on });
        paintNotify();
        U.toast(on ? '已关闭桌面提醒' : '已开启桌面提醒');
        if (!on) U.notify('提醒开着了', { body: '到点会从桌面喊你', tag: 'hello' });
        return;
      }
      U.askNotify(function (p) {
        if (p === 'granted') {
          App.Store.setSettings({ notifyOn: true });
          U.toast('提醒已开启');
          U.notify('提醒开着了', { body: '番茄收尾、周期到点、喝水差额都会喊你', tag: 'hello' });
        } else {
          U.toast(p === 'denied' ? '浏览器拒绝了通知权限' : '没拿到通知权限');
        }
        paintNotify();
      });
    });
    paintNotify();
  }

  /* 编码页入口已移除；底部「提醒 / 导出 / 导入」三个按钮搬到了「我的」页，
     这里只保留它们的绑定，避免能力跟着页面一起消失。 */
  var dataToolsBound = false;
  function bindDataTools() {
    if (dataToolsBound) return;
    dataToolsBound = true;
    U = App.UI;
    var ex = document.getElementById('data-export');
    if (ex) ex.addEventListener('click', exportData);
    var im = document.getElementById('data-import');
    if (im) im.addEventListener('click', importData);
    bindNotify();
    App.Store.on(function (type) {
      if (type === 'settings') paintNotify();
    });
  }

  App.Codes = {
    init: function () {
      U = App.UI;
      el.list = document.getElementById('code-list');
      el.summary = document.getElementById('code-summary');

      el.list.addEventListener('click', function (e) {
        var ed = e.target.closest('[data-edit]');
        if (ed) { editor('edit', ed.getAttribute('data-edit')); return; }
        var tg = e.target.closest('[data-toggle]');
        if (tg) { toggleArchive(tg.getAttribute('data-toggle')); }
      });

      document.getElementById('code-add').addEventListener('click', function () { editor('new', null); });
      document.getElementById('data-export').addEventListener('click', exportData);
      document.getElementById('data-import').addEventListener('click', importData);
      bindNotify();

      App.Store.on(function (type) {
        if (type === 'codes' || type === 'events') render();
        if (type === 'settings') paintNotify();
      });

      render();
    },
    render: render,
    bindDataTools: bindDataTools
  };
})(window);
