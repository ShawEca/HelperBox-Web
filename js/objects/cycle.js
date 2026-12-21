/**
 * cycle.js —— 周期类渲染器。
 *
 * 一行参数 = 一种对象模板：多肉 7 天浇水、鱼缸 3 天换水、每日打卡 1 天。
 * 打卡不是新类，它就是 cycleDays = 1 的周期对象。
 *
 * 一条硬规矩：「上次什么时候」绝不存进对象里。
 * 那是汇总数字，存了就会和记录对不上。渲染时反查 events，几百条无所谓。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var TOOL = null;
  var el = {};

  var DAY = 86400000;

  function P() { return (TOOL && TOOL.params) || {}; }

  function startOfDay(d) {
    d = new Date(d);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** 最近一次「做过了」的时间；没做过就是 null */
  function lastAt(id) {
    var ev = App.Store.entityEvents(id);
    for (var i = 0; i < ev.length; i++) {
      if (ev[i].kind === 'care') return new Date(ev[i].startedAt);
    }
    return null;
  }

  function cycleFor(it) {
    return Number(it && it.meta && it.meta.cycleDays) || Number(P().cycleDays) || 7;
  }

  function todayStart() {
    var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime();
  }

  /** 每个习惯对象只看自己的事件，不能共用同一份今日状态。 */
  function habitStateFor(id) {
    var today = App.Store.dayDots(TOOL.id, 1, id)[0];
    if (today && today.state === 'skip') return 'skip';
    if (today && today.state === 'done') return 'done';
    return 'none';
  }

  /** 完成一次消耗 1 个库存单位；没有填写库存的习惯不受影响。 */
  function stockAfterCare(it) {
    var m = (it && it.meta) || {};
    if (m.quantity == null || m.quantity === '') return { configured: false, consumed: 0, quantity: null };
    var before = Number(m.quantity) || 0;
    var after = Math.max(0, before - 1);
    return { configured: true, consumed: before - after, quantity: after };
  }

  /** 撤销今天的完成时，只返还带有本次消耗标记的记录，不猜旧记录的库存。 */
  function undoHabitToday(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var from = todayStart();
    var restore = 0;
    var rows = App.Store.entityEvents(id).filter(function (e) {
      if (e.kind !== 'care' && e.kind !== 'skip') return false;
      return startOfDay(e.startedAt) === from;
    });
    rows.forEach(function (e) {
      if (e.kind === 'care' && e.extra && Number(e.extra.habitStockConsumed) > 0) {
        restore += Number(e.extra.habitStockConsumed);
      }
    });
    var meta = it.meta || {};
    if (restore > 0 && (Number(meta.quantity) || 0) + restore > 100000) {
      throw new Error('返还后库存会超过 100000，请先调整库存');
    }
    rows.forEach(function (e) { App.Store.removeEvent(e.id); });
    if (restore > 0) {
      var nextMeta = Object.assign({}, meta, { quantity: (Number(meta.quantity) || 0) + restore });
      App.Store.updateEntity(id, { meta: nextMeta });
    }
    return restore;
  }

  function stateOf(id) {
    var last = lastAt(id);
    var it = App.Store.getEntity(id);
    var cycle = cycleFor(it);
    if (!last) return { key: 'new', last: null, days: null, left: null, cycle: cycle };
    var days = Math.floor((startOfDay(new Date()) - startOfDay(last)) / DAY);
    var left = cycle - days;
    var key = left <= 0 ? 'overdue' : (left === 1 ? 'today' : 'ok');
    return { key: key, last: last, days: days, left: left, cycle: cycle };
  }

  function subText(st) {
    var cycle = st.cycle || Number(P().cycleDays) || 7;
    if (!st.last) return '还没' + (P().action || '做') + ' · ' + cycle + ' 天一次';
    var ago = st.days === 0 ? '今天' : (st.days + ' 天前');
    var tail = st.left <= 0
      ? (Math.abs(st.left) === 0 ? '今天该做' : '超了 ' + Math.abs(st.left) + ' 天')
      : '还差 ' + st.left + ' 天';
    return ago + ' · ' + cycle + ' 天一次 · ' + tail;
  }

  function render() {
    var list = App.Store.tools('cycle');
    if (!list.length) {
      U.toolStrip(el.tools, [], null, function () {});
      el.body.innerHTML = '<div class="empty"><span class="face">◡̈</span>这一类还没有工具。</div>';
      return;
    }
    if (!TOOL || TOOL.cls !== 'cycle' || !App.Store.getTool(TOOL.id)) {
      TOOL = App.Store.activeTool('cycle');
    }
    /* activeTool 可能被别处改过，每次都以它为准 */
    var active = App.Store.activeTool('cycle');
    if (active && active.id !== TOOL.id) TOOL = active;
    U.toolStrip(el.tools, list, TOOL.id, pick);

    var items = App.Store.entitiesByTool(TOOL.id);
    var p = P();
    var cycle = Number(p.cycleDays) || 7;

    var habit = TOOL.name === '每日打卡';
    var title = App.Store.toolDisplayName(TOOL);
    var html = '<div class="nx-cycle">' +
      '<div class="nx-cycle-head"><div><span class="nx-eyebrow">CARE RHYTHM</span><h2>' + U.esc(TOOL.emoji + ' ' + title) + '</h2>' +
        '<p>' + cycle + ' 天' + U.esc(p.action || '') + ' · 按对象记录最近一次和下一次</p></div>' +
        '<button class="nx-btn primary" type="button" id="cy-new">' + (habit ? '新建习惯' : '＋ 新建一个') + '</button></div>';

    if (habit) {
      var hs = App.Store.habitStreak(TOOL.id);
      html += '<div class="nx-cycle-summary"><div><b>' + hs.current + '</b><span>当前连续 / 天</span></div>' +
        '<div><b>' + hs.best + '</b><span>历史最佳 / 天</span></div>' +
        '<div><b>' + hs.range30.completed + '</b><span>近 30 天完成 / 次</span></div>' +
        '<div><b>' + hs.range30.dailyAverage + '</b><span>近 30 天日均 / 次</span></div></div>';
    }

    if (!items.length) {
      html += '<div class="nx-cycle-empty">' + (habit ? '还没有习惯。点「新建习惯」，例如：晨间拉伸、饭后散步。' : '还没有对象。点「新建一个」，比如「窗台那盆多肉」。') + '</div>';
    } else {
      var usage = App.Store.usageByRef(new Date(0), new Date(Date.now() + 86400000));
      html += '<div class="nx-cycle-grid">' + items.map(function (it) { return cardHTML(it, usage); }).join('') + '</div>';
      html += '<div class="nx-cycle-foot"><span>只讲事实，不替你打分。完成会进入时间线，也能在详情里改周期和位置。</span>' +
        '<button class="nx-btn ghost small" type="button" data-detail="' + U.esc(items[0].id) + '">查看完整历史 →</button></div>';
    }
    html += '</div>';

    el.body.innerHTML = html;
    bind();
  }

  function cycleDots(it) {
    var done = {};
    App.Store.toolEvents(TOOL.id).forEach(function (e) {
      if (e.refId !== it.id) return;
      var d = new Date(e.startedAt);
      if (isNaN(d.getTime())) return;
      done[d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2)] = true;
    });
    var out = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date(); d.setDate(d.getDate() - i);
      var key = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      out.push('<i class="' + (done[key] ? 'done' : '') + (i === 0 ? ' today' : '') + '" title="' + key + '"></i>');
    }
    return '<div class="nx-cycle-dots">' + out.join('') + '</div>';
  }

  function cardHTML(it, usage) {
    var st = stateOf(it.id);
    var p = P();
    var cycle = cycleFor(it);
    var emoji = (it.meta && it.meta.emoji) || TOOL.emoji;
    var u = usage && usage[it.id];
    var used = u && u.totalS > 0 ? ' · 累计专注 ' + U.hoursText(u.totalS) : '';
    var habit = TOOL.name === '每日打卡';
    var hState = habit ? habitStateFor(it.id) : 'none';
    var hStats = habit ? App.Store.habitStreak(TOOL.id, it.id) : null;
    var habitDone = hState === 'done';
    var habitSkipped = hState === 'skip';
    var chip, lastText, midText, nextText, note, statsLabels, chipCls;
    if (habit) {
      chip = habitDone ? '今天已完成' : (habitSkipped ? '今天已跳过' : '今天未打卡');
      chipCls = habitDone ? 'today' : (habitSkipped ? 'skip' : '');
      lastText = hStats.current + ' 天';
      midText = hStats.best + ' 天';
      nextText = hStats.done7 + ' / 7';
      note = '近 30 天完成 ' + hStats.range30.completed + ' 次 · 跳过 ' + hStats.range30.skipped + ' 次 · 日均 ' + hStats.range30.dailyAverage + ' 次';
      statsLabels = ['当前连续', '历史最佳', '近 7 天'];
    } else {
      chip = st.left == null ? '还没记录' : (st.left < 0 ? '逾期 ' + Math.abs(st.left) + ' 天' : (st.left === 0 ? '今天' : '还差 ' + st.left + ' 天'));
      chipCls = st.key;
      lastText = st.days == null ? '—' : (st.days === 0 ? '今天' : st.days + ' 天前');
      midText = cycle + ' 天';
      nextText = st.left == null ? '—' : (st.left <= 0 ? '今天' : '还差 ' + st.left + ' 天');
      note = (it.meta && it.meta.notes) || (st.days == null ? '还没有维护记录；记一次后会开始计算下一次。' : '记录显示：' + st.days + ' 天前完成过' + U.esc(p.action || '维护') + '；这个对象当前采用 ' + cycle + ' 天周期。');
      statsLabels = ['最近一次养护', '养护间隔', '下次提醒'];
    }
    var actions = habit
      ? '<button class="nx-cycle-do" type="button" data-habit-do="' + U.esc(it.id) + '">' + (habitDone ? '今天已完成 · 撤销' : '今天打卡') + '</button>' +
        '<button class="nx-cycle-more" type="button" data-habit-skip="' + U.esc(it.id) + '">' + (habitSkipped ? '已跳过 · 撤销' : '跳过') + '</button>'
      : '<button class="nx-cycle-do" type="button" data-do="' + U.esc(it.id) + '">' + U.esc(p.action || '做一次') + '了</button>' +
        '<button class="nx-cycle-more" type="button" data-detail="' + U.esc(it.id) + '">⋯</button>';
    return '<article class="nx-cycle-card s-' + st.key + '" data-id="' + U.esc(it.id) + '">' +
      '<div class="nx-cycle-top"><span class="nx-cycle-emoji">' + U.esc(emoji) + '</span>' +
        '<button class="nx-cycle-name" type="button" data-detail="' + U.esc(it.id) + '">' + U.esc(it.title) + '</button>' +
        '<span class="nx-cycle-chip ' + chipCls + '">' + U.esc(chip) + '</span>' +
        '<button class="nx-cycle-del" type="button" data-del="' + U.esc(it.id) + '" title="移走">×</button></div>' +
      cycleDots(it) +
      '<div class="nx-cycle-stats">' +
        '<div><b>' + U.esc(lastText) + '</b><span>' + statsLabels[0] + '</span></div>' +
        '<div><b>' + U.esc(midText) + '</b><span>' + statsLabels[1] + '</span></div>' +
        '<div><b>' + U.esc(nextText) + '</b><span>' + statsLabels[2] + '</span></div>' +
      '</div>' +
      '<div class="nx-cycle-note">' + U.esc(String(note).replace(/\u0000/g, '')) + used + '</div>' +
      '<div class="nx-cycle-acts">' + actions +
        '<button class="nx-cycle-play" type="button" data-play="' + U.esc(it.id) + '" title="用一段专注做它">▶</button></div>' +
      '</article>';
  }

  function bind() {
    var newBtn = el.body.querySelector('#cy-new');
    if (newBtn) newBtn.addEventListener('click', openNew);

    el.body.querySelectorAll('[data-do]').forEach(function (b) {
      b.addEventListener('click', function () { recordCare(b.getAttribute('data-do')); });
    });

    el.body.querySelectorAll('[data-habit-do], [data-habit-skip]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-habit-do') || b.getAttribute('data-habit-skip');
        var skip = b.hasAttribute('data-habit-skip');
        var it = App.Store.getEntity(id);
        if (!it) return;
        var state = habitStateFor(id);
        var undo = (!skip && state === 'done') || (skip && state === 'skip');
        try {
          if (undo) {
            var restored = undoHabitToday(id);
            U.toast('已撤销今天的操作' + (restored > 0 ? '，返还 ' + restored + (it.meta.unit || '个') : ''));
          } else {
            var stock = skip ? { configured: false, consumed: 0, quantity: null } : stockAfterCare(it);
            App.Store.addEvent({
              code: it.code || TOOL.code, kind: skip ? 'skip' : 'care',
              toolId: TOOL.id, refId: id, durationS: 0,
              title: '习惯打卡 · ' + it.title + (skip ? ' · 跳过' : ''),
              extra: stock.consumed > 0 ? { habitStockConsumed: stock.consumed } : null
            });
            if (stock.configured) {
              App.Store.updateEntity(id, {
                meta: Object.assign({}, it.meta, { quantity: stock.quantity })
              });
            }
            var low = stock.configured && Number(it.meta.lowStock) > 0 && stock.quantity <= Number(it.meta.lowStock);
            U.toast(skip ? '今天先跳过，连续记录保留' : (low ? '已打卡；库存不足：' + stock.quantity + (it.meta.unit || '') : '已打卡：' + it.title));
          }
          render();
        } catch (err) { U.toast(err.message); }
      });
    });

    el.body.querySelectorAll('[data-detail]').forEach(function (b) {
      b.addEventListener('click', function () { openDetail(b.getAttribute('data-detail')); });
    });


    /* 台账 → 计时：辐条方向跟清单一致，也是单向。
       这里只递「做什么」，不递「多久」——时长由计时页当前那个工具决定。
       番茄钟不知道递进来的是花还是鱼缸，这正是它能当中心的原因。 */
    el.body.querySelectorAll('[data-play]').forEach(function (b) {
      b.addEventListener('click', function () {
        var it = App.Store.getEntity(b.getAttribute('data-play'));
        if (!it) return;
        var started = App.Pomodoro.startWith({
          code: it.code || TOOL.code,
          refId: it.id,
          title: it.title
        });
        if (started === false) return;
        App.go('pomodoro');
        U.toast('开始为「' + it.title + '」计时');
      });
    });

    el.body.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () { confirmRemove(b.getAttribute('data-del')); });
    });
  }

  function recordCare(id, note) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var p = P();
    var habit = TOOL.name === '每日打卡';
    var stock = habit ? stockAfterCare(it) : null;
    var code = TOOL.code || it.code || App.Store.getSettings().lastCode;
    try {
      App.Store.addEvent({
        code: code, kind: 'care', toolId: TOOL.id, refId: id, durationS: 0,
        title: (p.action || '做一次') + ' · ' + it.title,
        note: note || '',
        extra: stock && stock.consumed > 0 ? { habitStockConsumed: stock.consumed } : null
      });
      if (habit && stock && stock.configured) {
        App.Store.updateEntity(id, {
          meta: Object.assign({}, it.meta, { quantity: stock.quantity })
        });
      }
      if (!habit && it.meta && it.meta.quantity != null && it.meta.quantity !== '') {
        var qty = Math.max(0, (Number(it.meta.quantity) || 0) - 1);
        var nextMeta = Object.assign({}, it.meta, { quantity: qty });
        App.Store.updateEntity(id, { meta: nextMeta });
        if (Number(nextMeta.lowStock) > 0 && qty <= Number(nextMeta.lowStock)) U.toast('库存不足：' + qty + (nextMeta.unit || ''));
      }
      U.toast('记下了');
      render();
    } catch (err) { U.toast(err.message); }
  }

  function historyRows(id, includeSkips) {
    var list = App.Store.entityEvents(id).filter(function (e) {
      return e.kind === 'care' || (includeSkips && e.kind === 'skip');
    });
    list.sort(function (a, b) { return new Date(b.startedAt) - new Date(a.startedAt); });
    return list.slice(0, 12).map(function (e) {
      var d = new Date(e.startedAt);
      return '<div class="cy-history-row"><time>' + d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) +
        '<small>' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '</small></time><div><b>' +
        U.esc(e.title || (P().action || '做一次')) + '</b>' + (e.note ? '<span>' + U.esc(e.note) + '</span>' : '') + '</div></div>';
    }).join('') || '<div class="cy-history-empty">还没有' + (includeSkips ? '打卡记录。' : '维护记录。') + '</div>';
  }

  function openDetail(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var st = stateOf(id);
    var cycle = st.cycle;
    var p = P();
    var habit = TOOL.name === '每日打卡';
    var hs = habit ? App.Store.habitStreak(TOOL.id, id) : null;
    var next = st.last ? new Date(st.last.getTime() + cycle * DAY) : null;
    var detailStats = habit
      ? '<div class="cy-detail-stats"><div><span>当前连续</span><b>' + hs.current + ' 天</b></div><div><span>历史最佳</span><b>' + hs.best + ' 天</b></div><div><span>近 30 天完成</span><b>' + hs.range30.completed + ' 次 · 日均 ' + hs.range30.dailyAverage + '</b></div></div>'
      : '<div class="cy-detail-stats"><div><span>维护周期</span><b>' + cycle + ' 天</b></div><div><span>上次维护</span><b>' + (st.last ? U.whenText(st.last.toISOString()) : '还没记录') + '</b></div><div><span>下次预计</span><b>' + (next ? next.toLocaleDateString('zh-CN') : '尚未建立') + '</b></div></div>';
    U.openModal(
      '<div class="cy-detail"><div class="cy-detail-head"><span class="cy-detail-emoji">' + U.esc((it.meta && it.meta.emoji) || TOOL.emoji) + '</span><div><span class="hb-view-eyebrow">OBJECT DETAIL</span><h2>' + U.esc(it.title) + '</h2><p>' + U.esc(habit ? '近 7 天完成 ' + hs.done7 + '/7 · 跳过 ' + hs.skipped7 + ' 次' : subText(st)) + '</p></div></div>' +
      detailStats +
      '<div class="cy-detail-meta">' + ((it.meta && it.meta.location) ? '<p><b>位置</b>' + U.esc(it.meta.location) + '</p>' : '') + ((it.meta && it.meta.notes) ? '<p><b>备注</b>' + U.esc(it.meta.notes) + '</p>' : '') + '</div>' +
      '<div class="cy-detail-actions"><button class="btn primary sm" id="cy-detail-care">' + U.esc(p.action || '记录一次') + '</button><button class="btn ghost sm" id="cy-detail-edit">编辑资料</button><button class="btn ghost sm" id="cy-detail-remove">移走</button></div>' +
      '<div class="cy-detail-history"><h3>' + (habit ? '打卡历史' : '维护历史') + '</h3><div class="cy-history-list">' + historyRows(id, habit) + '</div></div></div>',
      function (root) {
        root.querySelector('#cy-detail-care').addEventListener('click', function () {
          U.closeModal();
          openCareNote(id);
        });
        root.querySelector('#cy-detail-edit').addEventListener('click', function () { U.closeModal(); openEdit(id); });
        root.querySelector('#cy-detail-remove').addEventListener('click', function () { U.closeModal(); confirmRemove(id); });
      }
    );
  }

  function openCareNote(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var habit = TOOL.name === '每日打卡';
    U.openModal('<h2>' + U.esc(habit ? '补记一次打卡' : (P().action || '记录一次')) + '</h2><p class="sub">' + U.esc(it.title) + '</p><div class="hb-plan-form"><label><span>备注（可选）</span><input class="field" id="cy-care-note" maxlength="80" placeholder="例如：换了 1/3 水"></label></div><div class="modal-actions"><button class="btn ghost" id="cy-care-cancel">取消</button><button class="btn primary" id="cy-care-save">记下</button></div>', function (root) {
      root.querySelector('#cy-care-cancel').addEventListener('click', U.closeModal);
      root.querySelector('#cy-care-save').addEventListener('click', function () {
        var note = root.querySelector('#cy-care-note').value.trim();
        U.closeModal();
        recordCare(id, note);
      });
    });
  }

  function openEdit(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var meta = it.meta || {};
    var habit = TOOL.name === '每日打卡';
    U.openModal('<h2>' + (habit ? '编辑习惯资料' : '编辑对象资料') + '</h2><div class="hb-plan-form"><label><span>名称</span><input class="field" id="cy-edit-name" maxlength="30" value="' + U.esc(it.title) + '"></label><label><span>位置</span><input class="field" id="cy-edit-location" maxlength="30" value="' + U.esc(meta.location || '') + '" placeholder="例如：阳台"></label><label><span>维护周期（天）</span><input class="field" id="cy-edit-cycle" type="number" min="1" max="365" value="' + cycleFor(it) + '"></label><label><span>备注</span><input class="field" id="cy-edit-notes" maxlength="120" value="' + U.esc(meta.notes || '') + '"></label><label><span>库存数量（可选）</span><input class="field" id="cy-edit-qty" type="number" min="0" step="1" value="' + (meta.quantity == null ? '' : meta.quantity) + '"></label><label><span>单位</span><input class="field" id="cy-edit-unit" maxlength="12" value="' + U.esc(meta.unit || '') + '" placeholder="片 / 袋 / 次"></label><label><span>低库存阈值</span><input class="field" id="cy-edit-low" type="number" min="0" step="1" value="' + (meta.lowStock == null ? '' : meta.lowStock) + '"></label></div><div class="modal-actions"><button class="btn ghost" id="cy-edit-cancel">取消</button><button class="btn primary" id="cy-edit-save">保存</button></div>', function (root) {
      root.querySelector('#cy-edit-cancel').addEventListener('click', U.closeModal);
      root.querySelector('#cy-edit-save').addEventListener('click', function () {
        var name = root.querySelector('#cy-edit-name').value.trim();
        if (!name) return;
        var nextMeta = Object.assign({}, meta, {
          location: root.querySelector('#cy-edit-location').value.trim(),
          cycleDays: Math.max(1, Math.min(365, parseInt(root.querySelector('#cy-edit-cycle').value, 10) || (habit ? 1 : 7))),
          notes: root.querySelector('#cy-edit-notes').value.trim(), quantity: root.querySelector('#cy-edit-qty').value === '' ? null : Number(root.querySelector('#cy-edit-qty').value), unit: root.querySelector('#cy-edit-unit').value.trim(), lowStock: root.querySelector('#cy-edit-low').value === '' ? null : Number(root.querySelector('#cy-edit-low').value)
        });
        App.Store.updateEntity(id, { title: name, meta: nextMeta });
        U.closeModal();
        render();
        U.toast(habit ? '习惯资料已更新' : '对象资料已更新');
      });
    });
  }

  function openNew() {
    var p = P();
    var hints = {
      '多肉': ['窗台乙女心', '南阳台 / 书桌', '光照、浇水习惯'],
      '鱼缸': ['客厅 60cm 缸', '客厅 / 卧室', '缸体尺寸、换水量、过滤方式'],
      '猫砂': ['猫砂盆 A', '卫生间 / 阳台', '猫砂类型、除味方式'],
      '滤芯': ['厨房净水器', '厨房', '型号、安装日期、滤芯规格'],
      '换洗': ['主卧床品', '主卧', '材质、清洗方式、是否分开洗']
    }[TOOL.name] || ['给它起个名字', '放在哪里', '品种、尺寸、注意事项'];
    var habit = TOOL.name === '每日打卡';
    var habitFields = '<div class="hb-plan-form"><label><span>名称</span><input class="field" id="cy-name" placeholder="例如：晨间拉伸" autocomplete="off" maxlength="30"></label>' +
      '<label><span>提醒 / 安排说明（可选）</span><input class="field" id="cy-notes" maxlength="120" placeholder="例如：早餐后做 10 分钟"></label></div>' +
      '<button class="st-more-toggle cy-advanced-toggle" id="cy-more" type="button" aria-expanded="false" aria-controls="cy-advanced">＋ 高级设置 <small>位置 · 维护周期 · 库存</small></button>' +
      '<div class="hb-plan-form cy-advanced" id="cy-advanced" hidden>' +
      '<label><span>位置</span><input class="field" id="cy-loc" maxlength="30" placeholder="例如：客厅 / 瑜伽垫旁"></label>' +
      '<label><span>维护周期（天）</span><input class="field" id="cy-cycle" type="number" min="1" max="365" value="1"></label>' +
      '<label><span>库存数量（可选）</span><input class="field" id="cy-qty" type="number" min="0" max="100000" step="1" placeholder="例如：30"></label>' +
      '<label><span>单位</span><input class="field" id="cy-unit" maxlength="12" placeholder="片 / 袋 / 次"></label>' +
      '<label><span>低库存阈值</span><input class="field" id="cy-low" type="number" min="0" max="100000" step="1" placeholder="例如：5"></label>' +
      '</div>';
    var cycleFields = '<label><span>名称</span><input class="field" id="cy-name" placeholder="' + U.esc(hints[0]) + '" autocomplete="off" maxlength="30"></label>' +
      '<label><span>位置</span><input class="field" id="cy-loc" maxlength="30" placeholder="' + U.esc(hints[1]) + '"></label>' +
      '<label><span>维护周期（天）</span><input class="field" id="cy-cycle" type="number" min="1" max="365" value="' + (Number(p.cycleDays) || 7) + '"></label>' +
      '<label><span>备注</span><input class="field" id="cy-notes" maxlength="120" placeholder="' + U.esc(hints[2]) + '"></label><label><span>库存数量（可选）</span><input class="field" id="cy-qty" type="number" min="0" max="100000" step="1"></label><label><span>单位</span><input class="field" id="cy-unit" maxlength="12" placeholder="片 / 袋 / 次"></label><label><span>低库存阈值</span><input class="field" id="cy-low" type="number" min="0" max="100000" step="1"></label>';
    U.openModal(
      '<h2>' + (habit ? '新建一个习惯' : '新建一个' + U.esc(TOOL.name)) + '</h2>' +
      '<p class="sub">' + (habit ? '每天一次即可；做不到时可以跳过，不评价、不清零。位置、周期和库存可在高级设置中补充。' : '可以给每个对象单独设置位置、周期和备注。') + '</p>' +
      (habit ? habitFields : '<div class="hb-plan-form">' + cycleFields + '</div>') +
      '<div class="modal-actions"><button class="btn ghost" id="cy-cancel">取消</button><button class="btn primary" id="cy-save">建好</button></div>',
      function (root) {
        var input = root.querySelector('#cy-name');
        function save() {
          var v = input.value.trim();
          if (!v) { input.focus(); return; }
          try {
            App.Store.addEntity({
              kind: 'track', toolId: TOOL.id, title: v,
              code: TOOL.code || App.Store.getSettings().lastCode,
              meta: habit ? {
                cycleDays: Math.max(1, Math.min(365, parseInt(root.querySelector('#cy-cycle').value, 10) || 1)),
                action: '打卡',
                location: root.querySelector('#cy-loc').value.trim(),
                notes: root.querySelector('#cy-notes').value.trim(),
                quantity: root.querySelector('#cy-qty').value === '' ? null : Number(root.querySelector('#cy-qty').value),
                unit: root.querySelector('#cy-unit').value.trim(),
                lowStock: root.querySelector('#cy-low').value === '' ? null : Number(root.querySelector('#cy-low').value)
              } : {
                cycleDays: Math.max(1, parseInt(root.querySelector('#cy-cycle').value, 10) || Number(p.cycleDays) || 7),
                action: p.action || '',
                location: root.querySelector('#cy-loc').value.trim(),
                notes: root.querySelector('#cy-notes').value.trim(), quantity: root.querySelector('#cy-qty').value === '' ? null : Number(root.querySelector('#cy-qty').value), unit: root.querySelector('#cy-unit').value.trim(), lowStock: root.querySelector('#cy-low').value === '' ? null : Number(root.querySelector('#cy-low').value)
              }
            });
            U.closeModal();
            render();
          } catch (err) { U.toast(err.message); }
        }
        root.querySelector('#cy-save').addEventListener('click', save);
        root.querySelector('#cy-cancel').addEventListener('click', U.closeModal);
        var more = root.querySelector('#cy-more');
        var advanced = root.querySelector('#cy-advanced');
        if (more && advanced) {
          more.addEventListener('click', function () {
            var open = advanced.hidden;
            advanced.hidden = !open;
            more.setAttribute('aria-expanded', open ? 'true' : 'false');
            more.innerHTML = open ? '收起高级设置 <small>位置 · 维护周期 · 库存</small>' : '＋ 高级设置 <small>位置 · 维护周期 · 库存</small>';
          });
        }
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') save(); });
        setTimeout(function () { input.focus(); }, 40);
      }
    );
  }

  function confirmRemove(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    U.openModal(
      '<h2>移走「' + U.esc(it.title) + '」？</h2>' +
      '<p class="sub">它的历史记录会留在时间线里。</p>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="cd-cancel">算了</button>' +
      '<button class="btn primary" id="cd-ok" style="background:#D9534F">移走</button>' +
      '</div>',
      function (root) {
        root.querySelector('#cd-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#cd-ok').addEventListener('click', function () {
          App.Store.archiveEntity(id);
          U.closeModal();
          render();
        });
      }
    );
  }

  function pick(id) {
    App.Store.setActiveTool('cycle', id);
    TOOL = App.Store.getTool(id);
    render();
  }

  App.Cycle = {
    init: function () {
      U = App.UI;
      el.tools = document.getElementById('cy-tools');
      el.body = document.getElementById('cy-body');
      TOOL = App.Store.activeTool('cycle');
      render();
      App.Store.on(function (type) {
        if (type === 'tools') render();
        else if (type === 'entities' || type === 'events' || type === 'codes') render();
      });
    },
    render: render
  };
})(window);
