/**
 * ledger.js —— 数据节奏。
 *
 * 这不是第四本账，是账本的开关：
 *   演示：每次打开/刷新换一个 sessionId，界面立刻是新账；旧数据留在导出备份里。
 *   正式：按自然日开档；跨天自动给旧档盖章；手动可以结档，也可以当天再开一档。
 *
 * 界面只做三件事：显示当前是哪一档、切模式、盖章。所有状态都从 Store.getLedger() 取。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var chip = null;
  var box = null;

  function modeText(mode) {
    return mode === 'day' ? '正式 · 按天留档' : '演示 · 刷新即清';
  }

  function render() {
    var d = App.Store.getLedger();
    var demo = d.mode === 'session';

    if (chip) {
      chip.textContent = demo
        ? '演示 · 刷新即清'
        : '日档 · ' + d.day.slice(5) + (d.batch > 1 ? ' · 第 ' + d.batch + ' 档' : '');
      chip.classList.toggle('demo', demo);
      chip.title = demo
        ? '演示模式：每次刷新重新开账。点这里去改数据节奏。'
        : '正式模式：按天留档。点这里去改数据节奏。';
    }

    if (!box) return;

    var stateLine = demo
      ? '当前会话 ' + String(d.sessionId || '').slice(-8) + ' · 本屏 ' + d.totalCount + ' 条记录'
      : d.day + (d.batch > 1 ? ' · 第 ' + d.batch + ' 档' : '') + ' · 本档 ' + d.openCount + ' 条待结' +
        (d.closedCount ? ' · 已结 ' + d.closedCount + ' 条' : '');

    var canUndo = !demo && !!(d.lastManualClose);

    box.innerHTML =
      '<div class="ledger-head">' +
      '<div class="ledger-title">数据节奏 <span class="ledger-mode">' + U.esc(modeText(d.mode)) + '</span></div>' +
      '<div class="ledger-state">' + U.esc(stateLine) + '</div>' +
      '</div>' +
      '<p class="ledger-note">' +
      (demo
        ? '演示模式：每次刷新都当新账。旧数据不删除，但会从界面隐藏；切回正式模式也不会混进去。'
        : '正式模式：同一天刷新不丢数据；跨天自动给旧档盖章，历史仍留在时间线和回顾里。') +
      '</p>' +
      '<div class="ledger-actions">' +
      '<button class="btn sm ' + (demo ? 'primary' : 'ghost') + '" data-mode="session">演示 · 刷新即清</button>' +
      '<button class="btn sm ' + (!demo ? 'primary' : 'ghost') + '" data-mode="day">正式 · 按天留档</button>' +
      '<button class="btn ghost sm" id="ledger-close"' + (demo ? ' disabled' : '') + '>强制结档</button>' +
      '<button class="btn ghost sm" id="ledger-undo"' + (canUndo ? '' : ' disabled') + '>撤销结档</button>' +
      '</div>' +
      '<div class="bd-err" id="ledger-err"></div>';
  }

  function err(msg) {
    var e = box && box.querySelector('#ledger-err');
    if (e) e.textContent = msg || '';
    else if (msg) U.toast(msg);
  }

  function chooseMode(mode) {
    var cur = App.Store.getLedger();
    if (cur.mode === mode) return;
    if (mode === 'day') {
      App.Store.setDataMode('day');
      render();
      U.toast('已切到正式模式，按天留档');
      return;
    }

    U.openModal(
      '<h2>切到演示模式？</h2>' +
      '<p class="sub">界面会立刻变成一张空账；这不是删除，旧记录仍在导出备份里。' +
      '切回正式模式时，正式数据会回来，演示数据不会混进去。</p>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="lm-cancel">算了</button>' +
      '<button class="btn primary" id="lm-ok">切换</button>' +
      '</div>',
      function (root) {
        root.querySelector('#lm-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#lm-ok').addEventListener('click', function () {
          App.Store.setDataMode('session');
          U.closeModal();
          render();
          U.toast('演示模式：刷新就是新账');
        });
      }
    );
  }

  /**
   * 强制结档。一步到位：封存当前档 + 立刻开新的一档。
   * 用户点完就能接着记，不用再点一次「开新档」。
   */
  function closeDay() {
    U.openModal(
      '<h2>现在结档？</h2>' +
      '<p class="sub">结完这一档，工作区会回到初始状态：' +
      '今天的读数归零、打卡清空、待办清空；买菜等持续清单保留。<br>' +
      '而历史一条不丢——时间线和回顾里照样翻得到。</p>' +
      '<p class="sub">封错了也不要紧，结完还能一键撤销。</p>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="lc-cancel">算了</button>' +
      '<button class="btn primary" id="lc-ok">结档</button>' +
      '</div>',
      function (root) {
        root.querySelector('#lc-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#lc-ok').addEventListener('click', function () {
          try {
            var r = App.Store.closeDay('manual');
            U.closeModal();
            render();
            U.toast('已结档 · ' + r.count + ' 条盖了章，已开第 ' + r.newBatch + ' 档');
          } catch (e) { err(e.message); U.closeModal(); }
        });
      }
    );
  }

  /** 撤销上一次结档：把刚封存的那一档放回工作区。 */
  function undoClose() {
    try {
      var r = App.Store.undoClose();
      render();
      U.toast('已撤销 · ' + r.count + ' 条记录放回第 ' + r.batch + ' 档');
    } catch (e) { err(e.message); }
  }

  App.Ledger = {
    init: function () {
      U = App.UI;
      chip = document.getElementById('ledger-chip');
      box = document.getElementById('ledger-box');

      if (chip) chip.addEventListener('click', function () { App.go('me'); });

      if (box) {
        box.addEventListener('click', function (e) {
          var m = e.target.closest('[data-mode]');
          if (m) { chooseMode(m.getAttribute('data-mode')); return; }
          if (e.target.closest('#ledger-close')) { closeDay(); return; }
          if (e.target.closest('#ledger-undo')) { undoClose(); }
        });
      }

      App.Store.on(function (type) {
        if (type === 'ledger' || type === 'events') render();
      });
      render();
    },
    render: render
  };
})(window);
