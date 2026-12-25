/**
 * state.js —— 清单类渲染器。
 *
 * 一行参数 = 一份清单：待办、书单、影单、想买。
 * 它们共用一套状态机（未开始 / 进行中 / 完成），只是三个词不一样。
 *
 * 这一类天生最不像「器具」——它只陈列，不回应。
 * 它的价值要靠后面的联动补：点一下就能带出一段专注。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var TOOL = null;
  var doneOpen = false;
  var projectFilter = 'all';
  var el = {};

  function words() {
    var w = (TOOL && TOOL.params && TOOL.params.words) || ['未做', '', '做了'];
    return [w[0] || '未做', w[1] || '', w[2] || '做了'];
  }

  function hasDoing() { return !!words()[1]; }

  /** 只有「待办」需要计划时长；书单/影单/购物清单不显示这个输入 */
  function showEstimate() {
    return !!(TOOL && (TOOL.name === '待办' || (TOOL.params && TOOL.params.estimate)));
  }

  function showPlanning() {
    return !!(TOOL && (TOOL.name === '待办' || (TOOL.params && TOOL.params.planning)));
  }

  function isWardrobe() {
    return !!(TOOL && TOOL.params && TOOL.params.wardrobe);
  }

  function isTodo() {
    return !!(TOOL && TOOL.name === '待办');
  }

  function subtasksOf(it) {
    return (it && it.meta && Array.isArray(it.meta.subtasks)) ? it.meta.subtasks : [];
  }

  function progressOf(it) {
    return App.Store.subtaskProgress(subtasksOf(it));
  }

  function saveSubtasks(it, list) {
    var meta = Object.assign({}, it.meta || {}, { subtasks: list });
    return App.Store.updateEntity(it.id, { meta: meta });
  }

  function shortDate(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function isRichList() {
    return !!(TOOL && ['书单','影单','想买','买菜','买衣'].indexOf(TOOL.name) >= 0);
  }
  function isMedia() {
    return !!(TOOL && TOOL.name === '影单');
  }
  function isGrocery() {
    return !!(TOOL && TOOL.name === '买菜');
  }
  function isGroceryOpen(it) {
    return !it || ['open', 'doing'].indexOf(it.status) >= 0;
  }
  function isConsumptionEvent(e) {
    return e && (e.kind === 'watch' || e.kind === 'itemDone');
  }
  function mediaEventsOf(id) {
    if (!isMedia()) return [];
    return App.Store.queryEvents({ refId: id }).filter(isConsumptionEvent);
  }

  var lastMediaWatch = null;
  var showArchivedMedia = false;
  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }
  function itemMetaText(it) {
    var m = (it && it.meta) || {};
    var bits = [];
    if (TOOL.name === '书单') {
      var read = num(m.pagesRead), total = num(m.pagesTotal);
      if (total > 0) bits.push('读到 ' + Math.min(read, total) + '/' + total + ' 页 · ' + Math.min(100, Math.round(read / total * 100)) + '%');
      else if (read > 0) bits.push('已读 ' + read + ' 页');
      if (num(m.rating) > 0) bits.push('评分 ' + num(m.rating) + '/5');
    } else if (TOOL.name === '影单') {
      if (num(m.year) > 0) bits.push(String(num(m.year)));
      if (m.type) bits.push(m.type);
      if (num(m.rating) > 0) bits.push('评分 ' + num(m.rating) + '/5');
      var plays = mediaEventsOf(it.id).filter(isConsumptionEvent).length;
      if (plays > 1) bits.push('看过 ' + plays + ' 次');
    } else if (TOOL.name === '想买' || TOOL.name === '买菜' || TOOL.name === '买衣') {
      var price = num(m.price), qty = Math.max(1, num(m.quantity) || 1);
      if (price > 0) bits.push('约 ¥' + Math.round(price * qty * 100) / 100);
      if (num(m.quantity) > 1) bits.push('× ' + num(m.quantity));
      if (m.priority) bits.push(m.priority);
      if (TOOL.name === '买衣' && m.size) bits.push('尺码 ' + m.size);
    }
    if (m.note) bits.push(m.note);
    return bits.join(' · ');
  }
  function stateInsightHTML(items) {
    if (!isRichList()) return '';
    var chips = [];
    if (TOOL.name === '书单') {
      var pages = 0, done = 0, reading = 0, ratings = 0, nr = 0;
      var readingTool = App.Store.tools('metric').filter(function (t) { return t.name === '阅读页数'; })[0];
      if (readingTool) {
        pages = App.Store.toolEvents(readingTool.id).reduce(function (sum, e) {
          return sum + (e.kind === 'sample' && e.extra && isFinite(Number(e.extra.value)) ? Number(e.extra.value) : 0);
        }, 0);
      }
      items.forEach(function (it) {
        var m = it.meta || {};
        if (it.status === 'done') done++;
        if (it.status === 'doing') reading++;
        if (num(m.rating) > 0) { ratings += num(m.rating); nr++; }
      });
      chips.push('历史阅读记录共 ' + pages + ' 页（含重读）');
      chips.push('在读 ' + reading + ' 本');
      chips.push('读完 ' + done + ' 本');
      if (nr) chips.push('平均 ' + (Math.round(ratings / nr * 10) / 10).toFixed(1) + ' 分');
    } else if (TOOL.name === '影单') {
      var seen = items.filter(function (it) { return it.status === 'done'; }).length;
      var plays = 0, rs = 0, nrs = 0;
      items.forEach(function (it) {
        plays += mediaEventsOf(it.id).length;
        var r = num(it.meta && it.meta.rating);
        if (r > 0) { rs += r; nrs++; }
      });
      chips.push('已看 ' + seen + ' 部');
      chips.push('想看 ' + (items.length - seen) + ' 部');
      if (plays) chips.push('观看 ' + plays + ' 次');
      if (nrs) chips.push('平均 ' + (Math.round(rs / nrs * 10) / 10).toFixed(1) + ' 分');
    } else {
      var estimate = 0, open = 0;
      items.forEach(function (it) {
        if (TOOL.name === '买菜' ? !isGroceryOpen(it) : it.status === 'done') return;
        open++;
        var m = it.meta || {};
        estimate += num(m.price) * Math.max(1, num(m.quantity) || 1);
      });
      chips.push((TOOL.name === '买菜' ? '待买 ' : '待处理 ') + open + ' 项');
      chips.push('预计 ¥' + (Math.round(estimate * 100) / 100));
      if (TOOL.name === '买菜') chips.push('未买完会保留 · 购买可撤销');
      if (TOOL.name === '买衣') chips.push('买衣清单带尺码/预算');
    }
    return '<div class="st-tool-insight">' + chips.map(function (x) { return '<span>' + U.esc(x) + '</span>'; }).join('') + '</div>';
  }


  function todayStr(d) {
    var x = d ? new Date(d) : new Date();
    return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
  }

  function dateOnly(value) {
    if (!value) return null;
    var d = new Date(value + 'T00:00:00');
    return isNaN(d.getTime()) ? null : d;
  }

  function dayDiff(a, b) {
    var x = dateOnly(a), y = dateOnly(b);
    if (!x || !y) return null;
    return Math.round((x - y) / 86400000);
  }

  function repeatLabel(repeat) {
    return ({ daily: '每天', weekdays: '工作日', weekly: '每周', monthly: '每月' })[repeat] || '';
  }

  function dueText(meta) {
    if (!meta || !meta.dueDate) return '';
    var diff = dayDiff(meta.dueDate, todayStr());
    if (diff === 0) return '今天到期';
    if (diff === 1) return '明天到期';
    if (diff < 0) return '逾期 ' + Math.abs(diff) + ' 天';
    return new Date(meta.dueDate + 'T00:00:00').toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + ' 到期';
  }

  function dueClass(meta, status) {
    if (!meta || !meta.dueDate || status === 'done') return '';
    var diff = dayDiff(meta.dueDate, todayStr());
    if (diff < 0) return 'st-overdue';
    if (diff === 0) return 'st-today';
    return '';
  }

  function nextDue(date, repeat) {
    var d = dateOnly(date || todayStr());
    if (!d) d = new Date();
    if (repeat === 'daily') d.setDate(d.getDate() + 1);
    else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
    else if (repeat === 'monthly') {
      var day = d.getDate();
      d.setMonth(d.getMonth() + 1);
      if (d.getDate() < day) d.setDate(0);
    } else if (repeat === 'weekdays') {
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
    }
    return todayStr(d);
  }

  function spawnNext(it) {
    var meta = it.meta || {};
    if (!meta.repeat || meta.repeat === 'none') return null;
    var seriesId = meta.seriesId || it.id;
    var due = nextDue(meta.dueDate || todayStr(), meta.repeat);
    var exists = App.Store.entitiesByTool(TOOL.id).some(function (en) {
      return en.id !== it.id && en.status !== 'done' && en.meta &&
        en.meta.seriesId === seriesId && en.meta.dueDate === due;
    });
    if (exists) return null;
    return App.Store.addEntity({
      kind: 'item', toolId: TOOL.id, title: it.title, code: it.code, status: 'open',
      meta: {
        estimate: meta.estimate || 0, dueDate: due, repeat: meta.repeat,
        seriesId: seriesId, generatedFrom: it.id
      }
    });
  }

  function repeatOptions(selected) {
    var opts = [['none', '不重复'], ['daily', '每天'], ['weekdays', '工作日'], ['weekly', '每周'], ['monthly', '每月']];
    return opts.map(function (x) { return '<option value="' + x[0] + '"' + ((selected || 'none') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('');
  }
  function tagsOf(meta) {
    var tags = meta && meta.tags;
    if (Array.isArray(tags)) return tags.filter(Boolean);
    if (typeof tags === 'string') return tags.split(/[,，\s]+/).filter(Boolean);
    return [];
  }

  function projectOptions(items) {
    var seen = {}, out = [];
    items.forEach(function (it) {
      var p = it.meta && it.meta.project;
      if (p && !seen[p]) { seen[p] = true; out.push(p); }
    });
    out.sort();
    return out;
  }

  function projectBar(items) {
    if (!showPlanning()) return '';
    var projects = projectOptions(items);
    if (!projects.length) return '';
    var chips = '<button class="st-project-chip' + (projectFilter === 'all' ? ' active' : '') + '" data-project-filter="all">全部 <b>' + items.length + '</b></button>';
    projects.forEach(function (p) {
      var n = items.filter(function (it) { return it.meta && it.meta.project === p; }).length;
      chips += '<button class="st-project-chip' + (projectFilter === p ? ' active' : '') + '" data-project-filter="' + U.esc(p) + '">' + U.esc(p) + ' <b>' + n + '</b></button>';
    });
    return '<div class="st-project-bar">' + chips + '</div>';
  }
  function cycle(status) {
    if (status === 'open') return hasDoing() ? 'doing' : 'done';
    if (status === 'doing') return 'done';
    return 'open';
  }

  function wordOf(status) {
    var w = words();
    if (status === 'doing') return w[1];
    if (status === 'done') return w[2];
    return w[0];
  }

  function render() {
    var list = App.Store.tools('state');
    if (!list.length) {
      U.toolStrip(el.tools, [], null, function () {});
      el.body.innerHTML = '<div class="empty"><span class="face">◡̈</span>这一类还没有工具。</div>';
      return;
    }
    if (!TOOL || TOOL.cls !== 'state' || !App.Store.getTool(TOOL.id)) {
      TOOL = App.Store.activeTool('state');
    }
    /* activeTool 可能被别处改过，每次都以它为准 */
    var active = App.Store.activeTool('state');
    if (active && active.id !== TOOL.id) TOOL = active;
    U.toolStrip(el.tools, list, TOOL.id, pick);

    var items = App.Store.entitiesByTool(TOOL.id);
    var archivedMedia = isMedia() ? App.Store.entitiesByTool(TOOL.id, true).filter(function (it) { return it.archived; }) : [];
    var usage = App.Store.usageByRef(new Date(0), new Date(Date.now() + 86400000));
    var w = words();

    if (isWardrobe()) { renderWardrobe(items, usage, w); return; }

    var open = items.filter(function (it) {
      return isGrocery() ? isGroceryOpen(it) : it.status !== 'done';
    });
    var done = items.filter(function (it) { return it.status === 'done'; });
    var deferred = isGrocery() ? items.filter(function (it) { return it.status === 'deferred'; }) : [];
    var cancelled = isGrocery() ? items.filter(function (it) { return it.status === 'cancelled'; }) : [];
    open.sort(function (a, b) {
      var ad = a.meta && a.meta.dueDate, bd = b.meta && b.meta.dueDate;
      if (ad && bd && ad !== bd) return ad < bd ? -1 : 1;
      if (ad && !bd) return -1;
      if (!ad && bd) return 1;
      return new Date(a.createdAt) - new Date(b.createdAt);
    });
    done.sort(function (a, b) {
      return new Date((b.meta && b.meta.doneAt) || b.createdAt) - new Date((a.meta && a.meta.doneAt) || a.createdAt);
    });

    if (showPlanning() && projectFilter !== 'all') {
      open = open.filter(function (it) { return it.meta && it.meta.project === projectFilter; });
      done = done.filter(function (it) { return it.meta && it.meta.project === projectFilter; });
      deferred = deferred.filter(function (it) { return it.meta && it.meta.project === projectFilter; });
      cancelled = cancelled.filter(function (it) { return it.meta && it.meta.project === projectFilter; });
    }
    var estInput = showEstimate()
      ? '<input class="field st-est" id="st-estimate" type="number" min="0" max="600" inputmode="numeric" placeholder="预计分钟">'
      : '';
    var pOpts = projectOptions(items).map(function (p) { return '<option value="' + U.esc(p) + '"></option>'; }).join('');
    var planInputs = showPlanning()
      ? '<button class="st-more-toggle" id="st-more" type="button" aria-expanded="false">＋ 更多安排 <small>截止 · 重复 · 项目 · 标签</small></button><div class="st-add-plan" id="st-plan-extra" hidden><label><span>截止</span><input class="field" id="st-due" type="date"></label><label><span>重复</span><select class="field" id="st-repeat">' + repeatOptions('none') + '</select></label><label><span>项目</span><input class="field" id="st-project" list="st-project-list" maxlength="24" placeholder="例如：课程"></label><label><span>标签</span><input class="field" id="st-tags" maxlength="40" placeholder="用逗号分隔"></label><datalist id="st-project-list">' + pOpts + '</datalist></div>'
      : '';
    var html = '<div class="st-add-wrap"><div class="st-add">' +
      '<input class="field" id="st-input" placeholder="' + U.esc((TOOL.params && TOOL.params.add) || '加一条') +
      '" autocomplete="off" maxlength="80">' +
      estInput +
      '<button class="btn primary sm" id="st-add-btn">添加</button>' +
      '</div>' + planInputs + '</div>' + projectBar(items) + stateInsightHTML(items);
    if (isMedia()) {
      html += '<div class="st-media-tools"><button type="button" class="st-detail-btn" id="st-media-export">导出完整片单 CSV</button><span>状态是当前计划，观看历史单独保留</span></div>';
      if (lastMediaWatch) {
        html += '<div class="st-media-undo" role="status"><span>已记下「' + U.esc(lastMediaWatch.title) + '」的这次观看</span><button type="button" id="st-media-undo">撤销本次</button><button type="button" class="st-media-undo-close" id="st-media-undo-dismiss" aria-label="关闭撤销提示">×</button></div>';
      }
      html += '<div class="st-howto">点圆圈标为看过并记下今天 · 点详情补记日期、重看、评分和短评 · 观看历史可修改</div>';
    } else if (isGrocery()) {
      html += '<div class="st-howto">点圆圈或「已买」记一次采购 · 未买完会保留 · 暂缓和不买了不计入采购 · 已买可撤销本次</div>';
    } else {
      html += '<div class="st-howto">点圆圈改状态 · 点 ◷ 安排截止/重复 · 点 ▶ 直接开始专注</div>';
    }

    html += '<div class="st-sec">' + U.esc(isGrocery() ? '待买' : w[0]) + ' · ' + open.length + '</div>';
    if (!open.length) {
      html += '<div class="st-empty">还没有。上面输入一条，回车就好。</div>';
    } else {
      html += open.map(function (it) { return isTodo() ? nxTodoRowHTML(it, usage, w) : nxListRowHTML(it, usage, w); }).join('');
    }

    if (isGrocery() && deferred.length) {
      html += '<div class="st-sec st-grocery-sec">暂缓 · ' + deferred.length + '</div>';
      html += deferred.map(function (it) { return nxListRowHTML(it, usage, w); }).join('');
    }
    if (isGrocery() && cancelled.length) {
      html += '<div class="st-sec st-grocery-sec">不买了 · ' + cancelled.length + '</div>';
      html += cancelled.map(function (it) { return nxListRowHTML(it, usage, w); }).join('');
    }

    if (done.length) {
      html += '<button class="st-done-toggle" id="st-toggle">' +
        U.esc(isGrocery() ? '已买' : w[2]) + ' · ' + done.length + ' ' + (doneOpen ? '▴' : '▾') + '</button>';
      if (doneOpen) {
        html += done.map(function (it) { return isTodo() ? nxTodoRowHTML(it, usage, w) : nxListRowHTML(it, usage, w); }).join('');
      }
    }

    if (isMedia() && archivedMedia.length) {
      html += '<button class="st-done-toggle st-media-archived-toggle" id="st-media-archived-toggle">' +
        '已归档 · ' + archivedMedia.length + ' ' + (showArchivedMedia ? '▴' : '▾') + '</button>';
      if (showArchivedMedia) {
        html += archivedMedia.map(function (it) { return nxListRowHTML(it, usage, w); }).join('');
      }
    }

    el.body.innerHTML = '<div class="nx-todo"><div class="nx-todo-main">' + html + '</div>' + todoRail(items, open, done, w) + '</div>';
    bind();
  }

  function todoRail(items, open, done, w) {
    var total = items.length;
    var p = total ? Math.round(done.length / total * 100) : 0;
    var name = TOOL && TOOL.name;
    var title = name === '书单' ? '书单进度' : name === '影单' ? '影单进度' : name === '买菜' ? '采购进度' : (name === '想买' || name === '买衣') ? '购买进度' : '待办进度';
    var openLabel = name === '书单' ? '在读' : name === '影单' ? '想看' : name === '买菜' ? '待买' : (name === '想买' || name === '买衣') ? '待购' : '未做';
    var doneLabel = name === '书单' ? '读完' : name === '影单' ? '看过' : name === '买菜' ? '已买' : (name === '想买' || name === '买衣') ? '已购' : '完成';
    var sub = open.length
      ? '还有 ' + open.length + ' 条' + openLabel
      : (total ? (name === '书单' ? '书单已经读完' : name === '影单' ? '想看的都看过了' : name === '买菜' ? '这一轮采购已完成' : '今天清单已清空') : '清单还是空的');
    var tips = name === '书单'
      ? ['点圆圈改状态；点详情补记页数与评分。', '阅读页数会回流到书籍进度。', '点 ▶ 直接为它开一段专注。']
      : name === '影单'
        ? ['点圆圈记为看过；点详情补记日期与评分。', '观看历史单独保留，可修改。', '点 ▶ 直接为它开一段专注。']
        : name === '买菜'
          ? ['点「已买」记一次采购，采购可撤销。', '未买完会保留；暂缓和不买了不计入采购。', '详情可改价格、数量和备注。']
          : (name === '想买' || name === '买衣')
            ? ['先放进清单，给自己时间再决定。', '点圆圈改购买状态，暂缓不删除。', '详情可改价格、尺码和备注。']
            : ['点圆圈改状态；完成记录会留在账本里。', '每条可以排截止、重复、项目和标签。', '点 ▶ 直接开始专注，投入时长自动回流。'];
    return '<aside class="nx-todo-side">' +
      '<section class="nx-panel nx-todo-progress"><span class="nx-eyebrow">PROGRESS</span><h2>' + U.esc(title) + '</h2>' +
        '<div class="nx-todo-big">' + done.length + '<small>/' + total + '</small></div>' +
        '<p class="nx-todo-sub">' + U.esc(sub) + '</p>' +
        '<div class="nx-todo-track"><i style="width:' + p + '%"></i></div>' +
        '<div class="nx-todo-stats"><div><b>' + open.length + '</b><span>' + U.esc(openLabel) + '</span></div><div><b>' + done.length + '</b><span>' + U.esc(doneLabel) + '</span></div></div>' +
      '</section>' +
      '<section class="nx-panel nx-todo-tips"><span class="nx-eyebrow">TIPS</span><h2>清单小提示</h2><ol>' +
        tips.map(function (t) { return '<li>' + U.esc(t) + '</li>'; }).join('') +
      '</ol></section>' +
    '</aside>';
  }


  function renderWardrobe(items, usage, w) {
    var wearing = items.filter(function (it) { return it.status === 'open'; });
    var pending = items.filter(function (it) { return it.status === 'doing'; });
    var stored = items.filter(function (it) { return it.status === 'done'; });
    wearing.sort(function (a, b) {
      var av = a.meta && a.meta.lastWorn ? new Date(a.meta.lastWorn).getTime() : 0;
      var bv = b.meta && b.meta.lastWorn ? new Date(b.meta.lastWorn).getTime() : 0;
      return av - bv;
    });
    pending.sort(function (a, b) {
      var av = a.meta && a.meta.lastWorn ? new Date(a.meta.lastWorn).getTime() : 0;
      var bv = b.meta && b.meta.lastWorn ? new Date(b.meta.lastWorn).getTime() : 0;
      return bv - av;
    });
    stored.sort(function (a, b) {
      return new Date((b.meta && b.meta.doneAt) || b.createdAt) - new Date((a.meta && a.meta.doneAt) || a.createdAt);
    });
    var wears = 0;
    items.forEach(function (it) { wears += Number(it.meta && it.meta.wears) || 0; });
    var least = wearing.length ? wearing[0] : null;
    var leastMeta = (least && least.meta) || {};
    var leastDays = leastMeta.lastWorn
      ? Math.max(0, Math.floor((Date.now() - new Date(leastMeta.lastWorn).getTime()) / 86400000))
      : null;
    var leastSub = least
      ? [leastMeta.category, leastMeta.size, leastMeta.color].filter(Boolean).join(' · ') || '衣物'
      : '';
    var wearRows = wearing.length
      ? wearing.map(function (it) { return rowHTML(it, usage, w); }).join('')
      : '<div class="nx-ward-empty">还没有在穿的衣物。上面添加一件，或者把收纳里的衣服重新穿一次。</div>';
    var pendingRows = pending.length
      ? pending.map(function (it) { return rowHTML(it, usage, w); }).join('')
      : '<div class="nx-ward-empty">没有待洗衣物。点圆圈可把在穿衣物移到待洗。</div>';
    var storedRows = stored.length
      ? (doneOpen ? stored.map(function (it) { return rowHTML(it, usage, w); }).join('') : '<div class="nx-ward-empty">已收起 ' + stored.length + ' 件，点「展开」查看。</div>')
      : '<div class="nx-ward-empty">暂时没有收纳的衣物。</div>';

    var html = '<div class="nx-todo nx-wardrobe">' +
      '<div class="nx-todo-main">' +
        '<section class="nx-panel nx-ward-add">' +
          '<div class="st-add-wrap"><div class="st-add">' +
            '<input class="field" id="st-input" placeholder="' + U.esc((TOOL.params && TOOL.params.add) || '加一件衣服') + '" autocomplete="off" maxlength="80">' +
            '<button class="btn primary sm" id="st-add-btn">添加</button></div></div>' +
          '<div class="nx-ward-hints"><span>在穿 → 待洗 → 收纳</span><span>「穿一次」累计穿着</span><span>「洗护」把洗后穿着次数归零</span></div>' +
        '</section>' +
        '<section class="nx-panel nx-ward-sec is-wear">' +
          '<div class="nx-ward-head"><div><span class="nx-eyebrow">WEARING</span><h3>在穿 · ' + wearing.length + '</h3>' +
            '<p>最久没穿的排前面；点圆圈切到待洗。</p></div></div>' +
          '<div class="nx-ward-grid">' + wearRows + '</div>' +
        '</section>' +
        '<section class="nx-panel nx-ward-sec is-wash">' +
          '<div class="nx-ward-head"><div><span class="nx-eyebrow">LAUNDRY</span><h3>待洗 · ' + pending.length + '</h3>' +
            '<p>洗完点「洗护」，穿着次数会从洗后重新累计。</p></div></div>' +
          '<div class="nx-ward-grid">' + pendingRows + '</div>' +
        '</section>' +
        '<section class="nx-panel nx-ward-sec is-store">' +
          '<div class="nx-ward-head"><div><span class="nx-eyebrow">STORAGE</span><h3>收纳 · ' + stored.length + '</h3>' +
            '<p>叠好收起来，需要时点圆圈重新穿上。</p></div>' +
            (stored.length ? '<button class="st-done-toggle" id="st-toggle">' + (doneOpen ? '收起 ▴' : '展开 ▾') + '</button>' : '') +
          '</div>' +
          '<div class="nx-ward-grid">' + storedRows + '</div>' +
        '</section>' +
      '</div>' +
      '<aside class="nx-todo-side nx-ward-side">' +
        '<section class="nx-panel nx-ward-spotlight">' +
          '<span class="nx-eyebrow">TODAY&rsquo;S PICK</span>' +
          (least
            ? '<div class="nx-ward-pick"><span class="nx-ward-avatar" style="--w:' + U.esc((App.Store.getCode(least.code) || {}).color || '#E7B7AE') + '">' +
              U.esc(String(least.title || '衣').slice(0, 1)) + '</span><div><b>' + U.esc(least.title) + '</b><small>' + U.esc(leastSub) + '</small></div></div>' +
              '<p>' + (leastDays == null ? '还没有穿着记录。' : '已经 ' + leastDays + ' 天没穿这件了。') + '</p>' +
              '<button type="button" class="nx-btn primary" data-wear="' + U.esc(least.id) + '">今天穿这件</button>'
            : '<div class="nx-ward-pick-empty">衣橱还是空的。<br>先添加一件衣服。</div>') +
        '</section>' +
        '<section class="nx-panel nx-ward-stats">' +
          '<span class="nx-eyebrow">WARDROBE</span><h3>衣橱状态</h3>' +
          '<div class="nx-ward-stat-grid">' +
            '<div><b>' + wearing.length + '</b><span>在穿</span></div>' +
            '<div><b>' + pending.length + '</b><span>待洗</span></div>' +
            '<div><b>' + stored.length + '</b><span>收纳</span></div>' +
            '<div><b>' + wears + '</b><span>累计穿着</span></div>' +
          '</div>' +
        '</section>' +
        '<section class="nx-panel nx-todo-tips"><span class="nx-eyebrow">TIPS</span><h2>衣橱小提示</h2><ol>' +
          ['点圆圈循环切换：在穿 → 待洗 → 收纳。',
           '「穿一次」会更新上次穿着日期和洗后次数。',
           '「洗护」只重置洗后穿着次数，不删除历史。'].map(function (t) { return '<li>' + U.esc(t) + '</li>'; }).join('') +
        '</ol></section>' +
      '</aside>' +
    '</div>';
    el.body.innerHTML = html;
    bind();
  }

  function rowHTML(it, usage, w) {
    var c = it.code ? App.Store.getCode(it.code) : null;
    var meta = it.meta || {};
    var wardrobe = isWardrobe();
    var u = usage[it.id];
    var spentMin = u && u.totalS ? Math.round(u.totalS / 60) : 0;
    var estimate = Number(meta.estimate) || 0;
    var plan = estimate
      ? spentMin + '/' + estimate + ' 分钟'
      : (spentMin ? '已投入 ' + spentMin + ' 分钟' : '');
    var over = estimate && spentMin > estimate;
    var due = dueText(meta);
    var dueCls = dueClass(meta, it.status);
    var rep = repeatLabel(meta.repeat);
    var st = it.status === 'done' ? 's-done' : (it.status === 'doing' ? 's-doing' : 's-open');
    if (it.status === 'deferred' || it.status === 'cancelled') st = 's-open';
    var pill = (it.status === 'doing' && w[1]) ? '<span class="st-pill">' + U.esc(w[1]) + '</span>' : '';
    if (isGrocery() && it.status === 'deferred') pill += '<span class="st-pill st-grocery-status">暂缓</span>';
    if (isGrocery() && it.status === 'cancelled') pill += '<span class="st-pill st-grocery-status">不买了</span>';
    if (rep) pill += '<span class="st-repeat">↻ ' + U.esc(rep) + '</span>';
    if (wardrobe && meta.category) pill += '<span class="st-wardrobe-pill">' + U.esc(meta.category) + '</span>';
    var project = meta.project;
    if (project) pill += '<span class="st-project-pill">' + U.esc(project) + '</span>';
    tagsOf(meta).slice(0, 3).forEach(function (tag) { pill += '<span class="st-tag">#' + U.esc(tag) + '</span>'; });

    var sub = '';
    if (c) {
      sub += '<span class="dot" style="background:' + U.esc(c.color) + '"></span>' +
        U.esc(c.code + ' ' + c.label);
    }
    if (wardrobe) {
      var wardrobeBits = [];
      if (meta.size) wardrobeBits.push('尺码 ' + meta.size);
      if (meta.season) wardrobeBits.push(meta.season);
      if (meta.color) wardrobeBits.push(meta.color);
      if (Number(meta.wears)) wardrobeBits.push('穿过 ' + Number(meta.wears) + ' 次');
      if (meta.lastWorn) wardrobeBits.push('上次 ' + shortDate(meta.lastWorn));
      if (Number(meta.washes)) wardrobeBits.push('洗过 ' + Number(meta.washes) + ' 次');
      if (meta.lastWashed) wardrobeBits.push('上次洗 ' + shortDate(meta.lastWashed));
      if (meta.wearsSinceWash != null) wardrobeBits.push('上次洗后穿 ' + Number(meta.wearsSinceWash) + ' 次');
      if (meta.outfit) wardrobeBits.push('搭配：' + meta.outfit);
      if (wardrobeBits.length) sub += (sub ? ' · ' : '') + '<span class="st-wardrobe-meta">' + U.esc(wardrobeBits.join(' · ')) + '</span>';
    } else {
      if (plan) {
        sub += (sub ? ' · ' : '') + '<span class="' + (over ? 'over' : '') + '">' + U.esc(plan) + '</span>';
      }
      if (due) {
        sub += (sub ? ' · ' : '') + '<span class="st-due ' + dueCls + '">' + U.esc(due) + '</span>';
      }
    }
      var detailText = isRichList() ? itemMetaText(it) : '';
      if (detailText) sub += (sub ? ' · ' : '') + '<span class="st-rich-meta">' + U.esc(detailText) + '</span>';
    var sp = isTodo() ? progressOf(it) : null;
    if (sp && sp.total) {
      sub += (sub ? ' · ' : '') + '<span class="st-subprogress" data-subprogress="' + U.esc(it.id) + '">子任务 ' + sp.done + '/' + sp.total + '</span>';
    }

    var actions = '';
    if (isGrocery()) {
      actions = '<div class="st-grocery-actions">' +
        '<button class="st-detail-btn" data-item-detail="' + U.esc(it.id) + '">详情</button>';
      if (it.status !== 'done') {
        actions += '<button class="st-grocery-buy" data-grocery-buy="' + U.esc(it.id) + '">已买</button>' +
          '<button class="st-play" data-play="' + U.esc(it.id) + '" title="用一段专注做它">▶</button>';
        if (it.status !== 'deferred') actions += '<button class="st-detail-btn" data-grocery-status="deferred" data-grocery-id="' + U.esc(it.id) + '">暂缓</button>';
        if (it.status !== 'cancelled') actions += '<button class="st-detail-btn" data-grocery-status="cancelled" data-grocery-id="' + U.esc(it.id) + '">不买</button>';
      } else if (meta.purchaseEventId) {
        actions += '<button class="st-grocery-undo" data-grocery-undo="' + U.esc(it.id) + '" data-purchase-event="' + U.esc(meta.purchaseEventId) + '">撤销本次</button>';
      }
      if (!isGroceryOpen(it) && it.status !== 'done') {
        actions += '<button class="st-detail-btn" data-grocery-status="open" data-grocery-id="' + U.esc(it.id) + '">重新待买</button>';
      } else if (it.status === 'done' && !meta.purchaseEventId) {
        actions += '<button class="st-detail-btn" data-grocery-status="open" data-grocery-id="' + U.esc(it.id) + '">重新待买</button>';
      }
      actions += '</div>';
    } else if (isMedia() && it.archived) {
      actions = '<button class="st-detail-btn" data-media-restore="' + U.esc(it.id) + '">恢复</button>';
    } else if (wardrobe) {
      actions = '<button class="st-wardrobe-btn" data-wardrobe-edit="' + U.esc(it.id) + '">编辑</button>' +
        '<button class="st-wardrobe-btn wear" data-wear="' + U.esc(it.id) + '">穿一次</button>' +
        '<button class="st-wardrobe-btn wash" data-wash="' + U.esc(it.id) + '">洗护</button>';
    } else {
      actions = (isRichList() ? '<button class="st-detail-btn" data-item-detail="' + U.esc(it.id) + '" title="详情与预算/进度">详情</button>' : '') +
        (isTodo() ? '<button class="st-detail-btn" data-subtasks="' + U.esc(it.id) + '" title="拆成几个下一步">步骤' + (sp.total ? ' ' + sp.done + '/' + sp.total : '') + '</button>' : '') +
        (showPlanning()
        ? '<button class="st-plan-btn" data-plan="' + U.esc(it.id) + '" title="设置截止日期与重复">◷</button>'
        : '') +
        (showEstimate() && it.status !== 'done'
          ? '<button class="st-est-btn" data-est="' + U.esc(it.id) + '" title="设置预计分钟">预计</button>'
          : '') +
        (it.status !== 'done'
          ? '<button class="st-play" data-play="' + U.esc(it.id) + '" title="用一段专注做它">▶</button>'
          : '');
    }

    return '<div class="st-row' + (it.status === 'done' ? ' is-done' : '') + (wardrobe ? ' st-wardrobe-row' : '') + (isGrocery() ? ' st-grocery-row' : '') + '" data-id="' + U.esc(it.id) + '">' +
      '<button class="st-dot ' + st + '" data-cycle="' + U.esc(it.id) + '"' + (it.archived ? ' disabled' : '') + ' title="' + (wardrobe ? '切换衣物状态：在穿 → 待洗 → 收纳' : (isGrocery() ? '点圆圈记为已买；撤销请用「撤销本次」' : '点一下改状态')) + '" aria-label="' + U.esc(isGrocery() ? '记为已买：' + it.title : '修改状态：' + it.title) + '"></button>' +
      '<div class="st-main">' +
      '<div class="st-title">' + U.esc(it.title) + pill + '</div>' +
      (sub ? '<div class="st-sub">' + sub + '</div>' : '') +
      '</div>' +
      actions +
      '<button class="st-del" data-del="' + U.esc(it.id) + '" title="删掉">×</button>' +
      '</div>';
  }

  /** 待办专用行：一条主动作 + 紧凑图标组，信息分两行。 */
  function nxTodoRowHTML(it, usage, w) {
    var c = it.code ? App.Store.getCode(it.code) : null;
    var meta = it.meta || {};
    var u = usage[it.id];
    var spentMin = u && u.totalS ? Math.round(u.totalS / 60) : 0;
    var estimate = Number(meta.estimate) || 0;
    var sp = progressOf(it);
    var due = dueText(meta);
    var dueCls = dueClass(meta, it.status);
    var rep = repeatLabel(meta.repeat);
    var tags = tagsOf(meta);
    var st = it.status === 'done' ? 's-done' : (it.status === 'doing' ? 's-doing' : 's-open');
    var color = (c && c.color) || '#C9C0B6';

    var pills = '';
    if (rep) pills += '<span class="nx-item-pill">↻ ' + U.esc(rep) + '</span>';
    if (meta.project) pills += '<span class="nx-item-pill proj">' + U.esc(meta.project) + '</span>';
    tags.slice(0, 2).forEach(function (tag) { pills += '<span class="nx-item-pill tag">#' + U.esc(tag) + '</span>'; });
    if (tags.length > 2) pills += '<span class="nx-item-pill more">+' + (tags.length - 2) + '</span>';

    var bits = [];
    if (c) bits.push('<span class="nx-item-code"><i style="background:' + U.esc(color) + '"></i>' + U.esc(c.label) + '</span>');
    if (meta.progress) bits.push('<span>' + meta.progress + '</span>');
    if (due) bits.push('<span class="nx-item-due ' + dueCls + '">' + U.esc(due) + '</span>');
    if (estimate) bits.push('<span class="' + (spentMin > estimate ? 'over' : '') + '">' + spentMin + ' / ' + estimate + ' 分钟</span>');
    if (sp.total) bits.push('<span>子任务 ' + sp.done + '/' + sp.total + '</span>');

    var actions = it.status === 'done'
      ? '<span class="nx-item-done-tag">已完成</span><button class="nx-item-icon danger" type="button" data-del="' + U.esc(it.id) + '" title="删掉">×</button>'
      : '<button class="nx-item-primary" type="button" data-play="' + U.esc(it.id) + '">▶ 专注</button>' +
        '<button class="nx-item-icon" type="button" data-subtasks="' + U.esc(it.id) + '" title="步骤">▤' +
          (sp.total ? '<i>' + sp.done + '/' + sp.total + '</i>' : '') + '</button>' +
        '<div class="nx-item-secondary">' +
          '<button class="nx-item-icon" type="button" data-plan="' + U.esc(it.id) + '" title="截止与重复"><span aria-hidden="true">◷</span><span class="nx-item-label">截止</span></button>' +
          '<button class="nx-item-icon" type="button" data-est="' + U.esc(it.id) + '" title="预计分钟"><span aria-hidden="true">⏱</span><span class="nx-item-label">预计</span></button>' +
          '<button class="nx-item-icon danger" type="button" data-del="' + U.esc(it.id) + '" title="删掉"><span aria-hidden="true">×</span><span class="nx-item-label">删除</span></button>' +
        '</div>' +
        '<button class="nx-item-icon nx-item-more" type="button" data-more="1" title="更多" aria-expanded="false">⋯</button>';

    return '<div class="nx-item-row nx-item-todo st-row' + (it.status === 'done' ? ' is-done' : '') + '" data-id="' + U.esc(it.id) + '" style="--item-c:' + U.esc(color) + '">' +
      '<span class="nx-item-bar"></span>' +
      '<button class="st-dot nx-item-dot ' + st + '" type="button" data-cycle="' + U.esc(it.id) + '" title="点一下改状态" aria-label="修改状态：' + U.esc(it.title) + '"></button>' +
      '<div class="nx-item-main">' +
        '<div class="nx-item-title"><b>' + U.esc(it.title) + '</b>' + pills + '</div>' +
        (bits.length ? '<div class="nx-item-meta">' + bits.join('<span class="nx-item-sep">·</span>') + '</div>' : '') +
      '</div>' +
      '<div class="nx-item-actions">' + actions + '</div>' +
    '</div>';
  }

  function nxAct(attr, id, icon, label, extraCls, extraAttrs) {
    return '<button class="nx-item-icon' + (extraCls ? ' ' + extraCls : '') + '" type="button" ' + attr + '="' + U.esc(id) + '"' +
      (extraAttrs || '') + ' title="' + U.esc(label) + '"><span aria-hidden="true">' + icon + '</span><span class="nx-item-label">' + U.esc(label) + '</span></button>';
  }
  function nxSecondary(html) { return '<div class="nx-item-secondary">' + html + '</div><button class="nx-item-icon nx-item-more" type="button" data-more="1" title="更多" aria-expanded="false">⋯</button>'; }

  /** 五类清单的差异行：同一骨架，信息区和主动作按工具变化。 */
  function nxListRowHTML(it, usage, w) {
    var name = TOOL && TOOL.name;
    var meta = it.meta || {};
    var c = it.code ? App.Store.getCode(it.code) : null;
    var color = (c && c.color) || '#C9C0B6';
    var tags = tagsOf(meta);
    var st = it.status === 'done' ? 's-done' : (it.status === 'doing' ? 's-doing' : 's-open');
    var done = it.status === 'done';
    var pills = tags.slice(0, 2).map(function (t) { return '<span class="nx-item-pill tag">#' + U.esc(t) + '</span>'; }).join('') +
      (tags.length > 2 ? '<span class="nx-item-pill more">+' + (tags.length - 2) + '</span>' : '');
    var coverChar = String(it.title || '').replace(/[《》〈〉「」『』【】\[\]()（）]/g, '').trim().slice(0, 1) || '记';
    var cover = '<span class="nx-item-cover" style="--cover:' + U.esc(color) + '">' + U.esc(coverChar) + '</span>';
    var art = '', main = '', primary = '', secondary = '', cls = '';
    function statusPill(text, kind) { return '<span class="nx-item-status ' + (kind || '') + '">' + U.esc(text) + '</span>'; }

    if (name === '书单') {
      cls = 'nx-item-book';
      var total = Number(meta.pagesTotal) || 0, read = Number(meta.pagesRead) || 0;
      var pct = total ? Math.min(100, Math.round(read / total * 100)) : 0;
      var rating = Number(meta.rating) || 0;
      art = cover;
      main = '<div class="nx-item-title"><b>' + U.esc(it.title) + '</b>' + (done ? statusPill('读完', 'ok') : statusPill(total ? '在读' : '想读')) +
        (rating ? '<span class="nx-item-stars">' + '★'.repeat(rating) + '</span>' : '') + pills + '</div>' +
        (total ? '<div class="nx-item-progress"><i style="width:' + pct + '%"></i></div>' : '') +
        '<div class="nx-item-meta"><span>' + (total ? read + ' / ' + total + ' 页' : '未填总页数') + '</span><span class="nx-item-sep">·</span><span class="nx-item-code"><i style="background:' + U.esc(color) + '"></i>' + U.esc(c ? c.label : '未分组') + '</span></div>';
      primary = (!done && !it.archived) ? '<button class="nx-item-primary" type="button" data-play="' + U.esc(it.id) + '">继续读</button>' : '<button class="nx-item-primary" type="button" data-item-detail="' + U.esc(it.id) + '">详情</button>';
      secondary = (primary.indexOf('data-play') >= 0 ? nxAct('data-item-detail', it.id, '☰', '详情') : '') +
        nxAct('data-del', it.id, '×', '删除', 'danger');
    } else if (name === '影单') {
      cls = 'nx-item-film';
      art = cover;
      main = '<div class="nx-item-title"><b>' + U.esc(it.title) + '</b>' + (done ? statusPill('看过', 'ok') : statusPill('想看')) +
        (meta.year ? '<span class="nx-item-year">' + U.esc(meta.year) + '</span>' : '') + pills + '</div>' +
        '<div class="nx-item-meta"><span>' + (Number(meta.rating) ? '★ ' + meta.rating : '未评分') + '</span><span class="nx-item-sep">·</span><span>' + U.esc(c ? c.label : '未分组') + '</span>' + (meta.genre ? '<span class="nx-item-sep">·</span><span>' + U.esc(meta.genre) + '</span>' : '') + '</div>';
      primary = it.archived ? '' : (!done ? '<button class="nx-item-primary" type="button" data-play="' + U.esc(it.id) + '">看这部</button>' : '<button class="nx-item-primary" type="button" data-item-detail="' + U.esc(it.id) + '">详情</button>');
      secondary = (it.archived ? '<button class="nx-item-icon" type="button" data-media-restore="' + U.esc(it.id) + '" title="恢复"><span>↩</span><span class="nx-item-label">恢复</span></button>' : '') +
        nxAct('data-item-detail', it.id, '☰', '详情') + nxAct('data-del', it.id, '×', '删除', 'danger');
    } else if (name === '想买' || name === '买衣') {
      cls = name === '想买' ? 'nx-item-want' : 'nx-item-cloth';
      var price = Number(meta.price) || 0;
      art = '<span class="nx-item-price' + (price ? '' : ' empty') + '">' + (price ? '¥' + price : '未定价') + '</span>';
      main = '<div class="nx-item-title"><b>' + U.esc(it.title) + '</b>' + (done ? statusPill('已购', 'ok') : statusPill(name === '买衣' ? '待购' : '想买')) + pills + '</div>' +
        '<div class="nx-item-meta">' +
          (name === '买衣' && (meta.size || meta.color) ? '<span>' + U.esc([meta.size && ('尺码 ' + meta.size), meta.color].filter(Boolean).join(' · ')) + '</span><span class="nx-item-sep">·</span>' : '') +
          '<span>' + (Number(meta.quantity) > 1 ? meta.quantity + ' 件' : '1 件') + '</span><span class="nx-item-sep">·</span><span>' + U.esc(c ? c.label : '未分组') + '</span></div>';
      primary = '<button class="nx-item-primary" type="button" data-item-detail="' + U.esc(it.id) + '">' + (done ? '详情' : '再想想') + '</button>';
      secondary = (done ? '' : nxAct('data-play', it.id, '▶', '开一段专注')) + nxAct('data-del', it.id, '×', '删除', 'danger');
    } else {
      cls = 'nx-item-grocery';
      var gStatus = ({ open: '待买', doing: '待买', done: '已买', deferred: '暂缓', cancelled: '不买了' })[it.status] || '待买';
      var qty = Number(meta.quantity) || 1;
      art = '<span class="nx-item-price' + (Number(meta.price) ? '' : ' empty') + '">' + (Number(meta.price) ? '¥' + meta.price : qty + (meta.unit || ' 件')) + '</span>';
      main = '<div class="nx-item-title"><b>' + U.esc(it.title) + '</b>' + statusPill(gStatus, it.status === 'done' ? 'ok' : (it.status === 'deferred' || it.status === 'cancelled' ? 'muted' : '')) + pills + '</div>' +
        '<div class="nx-item-meta"><span>' + qty + (meta.unit || ' 件') + '</span><span class="nx-item-sep">·</span><span>' + U.esc(c ? c.label : '未分组') + '</span>' +
        (meta.note ? '<span class="nx-item-sep">·</span><span>' + U.esc(meta.note) + '</span>' : '') + '</div>';
      if (it.status === 'done') {
        primary = meta.purchaseEventId
          ? '<button class="nx-item-primary ghost" type="button" data-grocery-undo="' + U.esc(it.id) + '" data-purchase-event="' + U.esc(meta.purchaseEventId) + '">撤销本次</button>'
          : '<button class="nx-item-primary" type="button" data-item-detail="' + U.esc(it.id) + '">详情</button>';
      } else {
        primary = '<button class="nx-item-primary grocery" type="button" data-grocery-buy="' + U.esc(it.id) + '">已买</button>';
      }
      var menu = '';
      if (it.status !== 'done') {
        menu += nxAct('data-play', it.id, '▶', '专注');
        if (it.status !== 'deferred') menu += '<button class="nx-item-icon" type="button" data-grocery-status="deferred" data-grocery-id="' + U.esc(it.id) + '" title="暂缓"><span>⏸</span><span class="nx-item-label">暂缓</span></button>';
        if (it.status !== 'cancelled') menu += '<button class="nx-item-icon" type="button" data-grocery-status="cancelled" data-grocery-id="' + U.esc(it.id) + '" title="不买"><span>⊘</span><span class="nx-item-label">不买</span></button>';
        if (it.status === 'deferred' || it.status === 'cancelled') menu += '<button class="nx-item-icon" type="button" data-grocery-status="open" data-grocery-id="' + U.esc(it.id) + '" title="重新待买"><span>↺</span><span class="nx-item-label">重新待买</span></button>';
      }
      menu += nxAct('data-del', it.id, '×', '删除', 'danger');
      secondary = (primary.indexOf('data-item-detail') >= 0 ? '' : nxAct('data-item-detail', it.id, '☰', '详情')) + nxSecondary(menu);
    }

    return '<div class="nx-item-row st-row nx-list-row ' + cls + (name === '买菜' ? ' always-more' : '') + (done ? ' is-done' : '') + '" data-id="' + U.esc(it.id) + '" style="--item-c:' + U.esc(color) + '">' +
      '<span class="nx-item-bar"></span>' +
      '<button class="st-dot nx-item-dot ' + st + '" type="button" data-cycle="' + U.esc(it.id) + '"' + (it.archived ? ' disabled' : '') + ' title="点一下改状态" aria-label="修改状态：' + U.esc(it.title) + '"></button>' +
      art +
      '<div class="nx-item-main">' + main + '</div>' +
      '<div class="nx-item-actions">' + primary + nxSecondary(secondary) + '</div>' +
    '</div>';
  }

  function bind() {
    var input = el.body.querySelector('#st-input');
    var addBtn = el.body.querySelector('#st-add-btn');

    if (!el.body.__itemMoreBound) {
      el.body.__itemMoreBound = true;
      el.body.addEventListener('click', function (e) {
        var more = e.target.closest('[data-more]');
        if (more) {
          e.preventDefault();
          var row = more.closest('.nx-item-row');
          var open = row.classList.toggle('is-open');
          more.setAttribute('aria-expanded', open ? 'true' : 'false');
          return;
        }
        if (e.target.closest('[data-subtasks],[data-plan],[data-est],[data-del],[data-play]')) {
          el.body.querySelectorAll('.nx-item-row.is-open').forEach(function (r) { r.classList.remove('is-open'); });
        }
      });
    }

    function add() {
      var v = input.value.trim();
      if (!v) { input.focus(); return; }
      var code = TOOL.code || App.Store.getSettings().lastCode;
      var estEl = el.body.querySelector('#st-estimate');
      var est = estEl ? Math.max(0, Math.min(600, parseInt(estEl.value, 10) || 0)) : 0;
      var dueEl = el.body.querySelector('#st-due');
      var repEl = el.body.querySelector('#st-repeat');
      var projEl = el.body.querySelector('#st-project');
      var tagsEl = el.body.querySelector('#st-tags');
      var due = dueEl ? dueEl.value : '';
      var repeat = repEl ? repEl.value : 'none';
      var project = projEl ? projEl.value.trim() : '';
      var tags = tagsEl ? tagsEl.value.split(/[,，\s]+/).filter(Boolean).slice(0, 6) : [];
      var meta = {};
      if (est) meta.estimate = est;
      if (due) meta.dueDate = due;
      if (repeat && repeat !== 'none') meta.repeat = repeat;
      if (project) meta.project = project;
      if (tags.length) meta.tags = tags;
      try {
        var added = App.Store.addEntity({
          kind: 'item', toolId: TOOL.id, title: v, code: code, status: 'open', meta: meta
        });
        if (repeat && repeat !== 'none') {
          App.Store.updateEntity(added.id, { meta: Object.assign({}, added.meta, { seriesId: added.id }) });
        }
        input.value = '';
        if (estEl) estEl.value = '';
        if (dueEl) dueEl.value = '';
        if (repEl) repEl.value = 'none';
        if (projEl) projEl.value = '';
        if (tagsEl) tagsEl.value = '';
        render();
        var again = el.body.querySelector('#st-input');
        if (again) again.focus();
      } catch (err) {
        U.toast(err.message);
      }
    }

    if (addBtn) addBtn.addEventListener('click', add);
    var more = el.body.querySelector('#st-more');
    if (more) more.addEventListener('click', function () {
      var extra = el.body.querySelector('#st-plan-extra');
      if (!extra) return;
      var open = extra.hidden;
      extra.hidden = !open;
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      more.innerHTML = open ? '收起更多安排 <small>留空也可以直接添加</small>' : '＋ 更多安排 <small>截止 · 重复 · 项目 · 标签</small>';
    });
    if (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); add(); }
      });
    }

    el.body.querySelectorAll('[data-project-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        projectFilter = b.getAttribute('data-project-filter');
        render();
      });
    });

    var toggle = el.body.querySelector('#st-toggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        doneOpen = !doneOpen;
        render();
      });
    }

    el.body.querySelectorAll('[data-cycle]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-cycle');
        var it = App.Store.getEntity(id);
        if (!it) return;
        if (isGrocery()) {
          try {
            if (it.status === 'done') {
              if (it.meta && it.meta.purchaseEventId) {
                U.toast('要取消这次购买，请点已买条目下的「撤销本次」');
                return;
              }
              App.Store.setGroceryStatus(id, 'open');
              U.toast('已重新列为待买，原历史记录保留');
            } else {
              App.Store.recordGroceryPurchase(id);
              U.toast('已记下购买：' + it.title);
            }
            render();
          } catch (err) { U.toast(err.message); }
          return;
        }
        var next = cycle(it.status);
        if (isMedia() && next === 'done') {
          try {
            var watchEvent = App.Store.recordMediaWatch(id, { startedAt: new Date() });
            lastMediaWatch = { eventId: watchEvent.id, title: it.title };
            U.toast('已记下今天看过《' + it.title + '》');
          } catch (err) { U.toast(err.message); }
          render();
          return;
        }
        var patch = { status: next };
        if (next === 'done') patch.meta = Object.assign({}, it.meta || {}, { doneAt: new Date().toISOString() });
        if (next === 'open') patch.meta = Object.assign({}, it.meta || {}, { doneAt: null });
        App.Store.updateEntity(id, patch);

        if (next === 'done') {
          var code = it.code || TOOL.code || App.Store.getSettings().lastCode;
          try {
            App.Store.addEvent({
              code: code,
              kind: 'itemDone',
              toolId: TOOL.id,
              refId: id,
              durationS: 0,
              title: words()[2] + '：' + it.title
            });
          } catch (err) { /* 记录失败不影响状态本身 */ }
          var nextItem = spawnNext(it);
          if (nextItem) U.toast('下一次已安排在 ' + nextItem.meta.dueDate);
        }
        render();
      });
    });

    el.body.querySelectorAll('[data-grocery-buy]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-grocery-buy');
        var it = App.Store.getEntity(id);
        if (!it) return;
        try {
          App.Store.recordGroceryPurchase(id);
          U.toast('已记下购买：' + it.title);
          render();
        } catch (err) { U.toast(err.message); }
      });
    });

    el.body.querySelectorAll('[data-grocery-status]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-grocery-id');
        var status = b.getAttribute('data-grocery-status');
        try {
          App.Store.setGroceryStatus(id, status);
          U.toast(status === 'deferred' ? '已暂缓，仍保留在清单里' :
            (status === 'cancelled' ? '已标记不买，不计入采购' : '已重新列为待买'));
          render();
        } catch (err) { U.toast(err.message); }
      });
    });

    el.body.querySelectorAll('[data-grocery-undo]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-grocery-undo');
        var eventId = b.getAttribute('data-purchase-event');
        try {
          App.Store.undoGroceryPurchase(id, eventId);
          U.toast('已撤销本次购买，条目回到购买前状态');
          render();
        } catch (err) { U.toast(err.message); }
      });
    });

    el.body.querySelectorAll('[data-wear]').forEach(function (b) {
      b.addEventListener('click', function () { markWorn(b.getAttribute('data-wear')); });
    });

    el.body.querySelectorAll('[data-wash]').forEach(function (b) {
      b.addEventListener('click', function () { markWashed(b.getAttribute('data-wash')); });
    });

    el.body.querySelectorAll('[data-wardrobe-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openWardrobe(b.getAttribute('data-wardrobe-edit')); });
    });

    el.body.querySelectorAll('[data-item-detail]').forEach(function (b) {
      b.addEventListener('click', function () { openItemDetail(b.getAttribute('data-item-detail')); });
    });

    var exportMedia = el.body.querySelector('#st-media-export');
    if (exportMedia) exportMedia.addEventListener('click', exportMediaCsv);
    var undoWatch = el.body.querySelector('#st-media-undo');
    if (undoWatch) undoWatch.addEventListener('click', undoLastMediaWatch);
    var dismissUndo = el.body.querySelector('#st-media-undo-dismiss');
    if (dismissUndo) dismissUndo.addEventListener('click', function () { lastMediaWatch = null; render(); });
    var archivedToggle = el.body.querySelector('#st-media-archived-toggle');
    if (archivedToggle) archivedToggle.addEventListener('click', function () { showArchivedMedia = !showArchivedMedia; render(); });
    el.body.querySelectorAll('[data-media-restore]').forEach(function (b) {
      b.addEventListener('click', function () {
        App.Store.restoreEntity(b.getAttribute('data-media-restore'));
        U.toast('已恢复到片单');
        render();
      });
    });

    el.body.querySelectorAll('[data-subtasks]').forEach(function (b) {
      b.addEventListener('click', function () { openSubtasks(b.getAttribute('data-subtasks')); });
    });
    el.body.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        confirmDelete(b.getAttribute('data-del'));
      });
    });

    el.body.querySelectorAll('[data-est]').forEach(function (b) {
      b.addEventListener('click', function () {
        openEstimate(b.getAttribute('data-est'));
      });
    });

    el.body.querySelectorAll('[data-plan]').forEach(function (b) {
      b.addEventListener('click', function () {
        openPlan(b.getAttribute('data-plan'));
      });
    });

    /* 清单 → 计时：这是两个类之间唯一的一次直接调用，方向是单向的。
       清单知道番茄钟存在，番茄钟不知道清单存在。 */
    el.body.querySelectorAll('[data-play]').forEach(function (b) {
      b.addEventListener('click', function () {
        var it = App.Store.getEntity(b.getAttribute('data-play'));
        if (!it) return;
        var started = App.Pomodoro.startWith({ code: it.code, refId: it.id, title: it.title });
        if (started === false) return;
        if (it.status === 'open' && words()[1]) {
          App.Store.updateEntity(it.id, { status: 'doing' });
        }
        App.go('pomodoro');
        U.toast('开始为「' + it.title + '」专注');
      });
    });
  }

  function markWorn(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var meta = Object.assign({}, it.meta || {});
    meta.wears = (Number(meta.wears) || 0) + 1;
    meta.wearsSinceWash = (Number(meta.wearsSinceWash) || 0) + 1;
    meta.lastWorn = new Date().toISOString();
    delete meta.doneAt;
    App.Store.updateEntity(id, { status: 'open', meta: meta });
    try {
      App.Store.addEvent({
        code: it.code || TOOL.code,
        kind: 'wear',
        toolId: TOOL.id,
        refId: id,
        durationS: 0,
        title: '穿着：' + it.title,
        note: meta.outfit ? '搭配：' + meta.outfit : ''
      });
    } catch (err) { /* 档案更新成功即可，历史记录失败不阻断 */ }
    U.toast(meta.wearsSinceWash >= 2 ? '已记一次穿着 · 上次洗后已穿 ' + meta.wearsSinceWash + ' 次' : '已记一次穿着');
  }

  function markWashed(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var meta = Object.assign({}, it.meta || {});
    meta.washes = (Number(meta.washes) || 0) + 1;
    meta.wearsSinceWash = 0;
    meta.lastWashed = new Date().toISOString();
    delete meta.doneAt;
    App.Store.updateEntity(id, { status: 'open', meta: meta });
    try {
      App.Store.addEvent({
        code: it.code || TOOL.code,
        kind: 'laundry',
        toolId: TOOL.id,
        refId: id,
        durationS: 0,
        title: '洗护：' + it.title
      });
    } catch (err) { /* 同上 */ }
    U.toast('已记一次洗护');
  }

  function openWardrobe(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var meta = it.meta || {};
    var seasons = ['', '春秋', '夏季', '冬季', '四季'];
    var seasonOptions = seasons.map(function (v) {
      return '<option value="' + v + '"' + ((meta.season || '') === v ? ' selected' : '') + '>' + (v || '未设置') + '</option>';
    }).join('');
    U.openModal(
      '<h2>衣物档案</h2>' +
      '<p class="sub">把尺码、季节和搭配记清楚，下一次不用再翻箱倒柜。</p>' +
      '<div class="hb-plan-form">' +
      '<label><span>名称</span><input class="field" id="wd-title" maxlength="60" value="' + U.esc(it.title) + '"></label>' +
      '<label><span>类别</span><input class="field" id="wd-category" maxlength="20" value="' + U.esc(meta.category || '') + '" placeholder="外套 / 上衣 / 裤装"></label>' +
      '<label><span>尺码</span><input class="field" id="wd-size" maxlength="16" value="' + U.esc(meta.size || '') + '" placeholder="M / 170"></label>' +
      '<label><span>季节</span><select class="field" id="wd-season">' + seasonOptions + '</select></label>' +
      '<label><span>颜色</span><input class="field" id="wd-color" maxlength="16" value="' + U.esc(meta.color || '') + '"></label>' +
      '<label><span>搭配备注</span><input class="field" id="wd-outfit" maxlength="60" value="' + U.esc(meta.outfit || '') + '" placeholder="例如：白衬衫 + 牛仔裤"></label>' +
      '</div>' +
      '<p class="sub">穿着 ' + (Number(meta.wears) || 0) + ' 次 · 洗护 ' + (Number(meta.washes) || 0) + ' 次。点击列表里的「穿一次」「洗护」会自动累计。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="wd-cancel">取消</button><button class="btn primary" id="wd-save">保存档案</button></div>',
      function (root) {
        root.querySelector('#wd-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#wd-save').addEventListener('click', function () {
          var title = root.querySelector('#wd-title').value.trim();
          if (!title) { U.toast('衣物需要一个名字'); return; }
          var next = Object.assign({}, it.meta || {});
          next.category = root.querySelector('#wd-category').value.trim();
          next.size = root.querySelector('#wd-size').value.trim();
          next.season = root.querySelector('#wd-season').value;
          next.color = root.querySelector('#wd-color').value.trim();
          next.outfit = root.querySelector('#wd-outfit').value.trim();
          Object.keys(next).forEach(function (k) { if (next[k] === '') delete next[k]; });
          try {
            App.Store.updateEntity(id, { title: title, meta: next });
            U.closeModal();
            U.toast('衣物档案已保存');
          } catch (err) { U.toast(err.message); }
        });
      }
    );
  }

  function ratingOptions(v) {
    var out = ['<option value="">未评分</option>'];
    for (var i = 1; i <= 5; i++) out.push('<option value="' + i + '"' + (Number(v) === i ? ' selected' : '') + '>' + i + ' 分</option>');
    return out.join('');
  }
  function addToTodo(it) {
    var todo = App.Store.tools('state').filter(function (t) { return t.name === '待办'; })[0];
    if (!todo) { U.toast('没有待办工具'); return null; }
    var prefix = TOOL.name === '书单' ? '读完《' : TOOL.name === '影单' ? '看完《' : TOOL.name === '买菜' ? '采购：' : TOOL.name === '买衣' ? '添置：' : '购买：';
    var title = (TOOL.name === '书单' || TOOL.name === '影单') ? prefix + it.title + '》' : prefix + it.title;
    var added = App.Store.addEntity({ kind: 'item', toolId: todo.id, title: title, code: todo.code || it.code, status: 'open', meta: { sourceTool: TOOL.name, sourceId: it.id } });
    U.closeModal();
    U.toast('已加入待办：' + title);
    render();
    return added;
  }
  function mediaCsvCell(value) {
    var text = String(value == null ? '' : value);
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function mediaCsvText(items) {
    var header = ['片名', '年份', '类型', '流派', '状态', '评分5分制', '标签', '短评', '长评', '加入时间', '当前完成时间', '观看日期', '观看备注', '观看记录来源'];
    var lines = [header.map(mediaCsvCell).join(',')];
    items.forEach(function (it) {
      var m = it.meta || {};
      var events = mediaEventsOf(it.id);
      var base = [
        it.title, m.year || '', m.type || '', m.genre || '', wordOf(it.status), m.rating || '',
        tagsOf(m).join('|'), m.note || '', m.review || '', it.createdAt || '', m.doneAt || ''
      ];
      if (!events.length) {
        lines.push(base.concat(['', '', '']).map(mediaCsvCell).join(','));
        return;
      }
      events.forEach(function (e) {
        var source = e.kind === 'itemDone' ? '旧完成事件' : ((e.extra && e.extra.source === 'legacyDoneAt') ? '旧完成时间迁移' : '手动观看');
        lines.push(base.concat([e.startedAt || '', e.note || '', source]).map(mediaCsvCell).join(','));
      });
    });
    return lines.join('\r\n');
  }

  function exportMediaCsv() {
    if (!isMedia()) return;
    var items = App.Store.entitiesByTool(TOOL.id, true);
    if (!items.length) { U.toast('片单还是空的，先加一部吧'); return; }
    var blob = new Blob(['\ufeff' + mediaCsvText(items)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '帮手库-完整影单.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 800);
    U.toast('已导出 ' + items.length + ' 部影视及全部观看历史');
  }

  function dateInputValue(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function mediaDateLabel(value) {
    if (!value) return '日期未知';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '日期未知';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function mediaHistoryHTML(it) {
    var events = mediaEventsOf(it.id);
    if (!events.length) return '<div class="st-media-history-empty">还没有观看记录。加入片单不等于看过；可在上面补记第一次观看。</div>';
    return events.map(function (e) {
      var legacy = e.kind === 'itemDone' || (e.extra && e.extra.source === 'legacyDoneAt');
      return '<div class="st-media-watch-row" data-watch-row="' + U.esc(e.id) + '">' +
        '<div><b>' + U.esc(mediaDateLabel(e.startedAt)) + '</b><span>' + (legacy ? '历史完成记录' : (e.extra && e.extra.rewatch ? '重看' : '观看')) + '</span>' +
        (e.note ? '<p>' + U.esc(e.note) + '</p>' : '') + '</div>' +
        '<div class="st-media-watch-actions">' +
        (e.kind === 'watch' ? '<button type="button" data-watch-edit="' + U.esc(e.id) + '">编辑</button>' : '') +
        '<button type="button" data-watch-del="' + U.esc(e.id) + '">删除</button></div></div>';
    }).join('');
  }

  function undoLastMediaWatch() {
    if (!lastMediaWatch) return;
    try {
      App.Store.undoMediaWatch(lastMediaWatch.eventId);
      lastMediaWatch = null;
      U.toast('已撤销本次观看，之前的观看历史仍保留');
      render();
    } catch (err) { U.toast(err.message); }
  }

  function openMediaWatchForm(entityId, eventId) {
    var it = App.Store.getEntity(entityId);
    var event = eventId ? App.Store.allEvents().filter(function (e) { return e.id === eventId; })[0] : null;
    if (!it || (eventId && !event)) return;
    var isEdit = !!event;
    U.openModal(
      '<div class="hb-media-watch-form"><span class="hb-eyebrow">' + (isEdit ? '编辑观看记录' : '记一次观看') + '</span>' +
      '<h2>' + U.esc(it.title) + '</h2><p class="sub">观看历史与当前“想看 / 看过”分开保存；补记过去的日期不会改变加入片单的时间。</p>' +
      '<div class="hb-plan-form">' +
      '<label><span>观看日期</span><input class="field" id="mw-date" type="date" min="1888-01-01" max="' + todayStr() + '" value="' + (isEdit ? dateInputValue(event.startedAt) : todayStr()) + '"></label>' +
      '<label class="hb-media-wide"><span>这次观看的备注（选填）</span><textarea class="field" id="mw-note" maxlength="200" rows="3" placeholder="例如：和朋友一起看，重看了导演剪辑版">' + U.esc(isEdit ? (event.note || '') : '') + '</textarea></label>' +
      '</div><p class="st-media-form-error" id="mw-error" role="alert"></p>' +
      '<div class="modal-actions"><button class="btn ghost" id="mw-cancel">取消</button><button class="btn primary" id="mw-save">' + (isEdit ? '保存记录' : '记下观看') + '</button></div></div>',
      function (root) {
        root.querySelector('#mw-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#mw-save').addEventListener('click', function () {
          var date = root.querySelector('#mw-date').value;
          var note = root.querySelector('#mw-note').value.trim();
          var error = root.querySelector('#mw-error');
          if (!date) { error.textContent = '请选择观看日期'; return; }
          var at = new Date(date + 'T12:00:00');
          try {
            if (isEdit) App.Store.updateEvent(event.id, { startedAt: at.toISOString(), note: note });
            else {
              var added = App.Store.recordMediaWatch(it.id, { startedAt: at, note: note });
              lastMediaWatch = { eventId: added.id, title: it.title };
            }
            U.closeModal();
            U.toast(isEdit ? '观看记录已更新' : '已记下这次观看');
            openMediaDetail(it.id);
          } catch (err) { error.textContent = err.message; }
        });
      }
    );
  }

  function confirmDeleteWatch(entityId, eventId) {
    var event = App.Store.allEvents().filter(function (e) { return e.id === eventId; })[0];
    if (!event) return;
    U.openModal(
      '<h2>删除这次观看记录？</h2><p class="sub">' + U.esc(mediaDateLabel(event.startedAt)) + ' · ' + U.esc(App.Store.getEntity(entityId).title) + '</p>' +
      '<p class="sub">只删除这一条历史，不会自动把条目移回想看，也不会删除评分和短评。若要撤销刚标记的状态，请先取消并使用列表上的“撤销本次”。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="mwd-cancel">取消</button><button class="btn primary" id="mwd-ok" style="background:#D9534F">删除这条历史</button></div>',
      function (root) {
        root.querySelector('#mwd-cancel').addEventListener('click', function () {
          U.closeModal();
          openMediaDetail(entityId);
        });
        root.querySelector('#mwd-ok').addEventListener('click', function () {
          App.Store.removeEvent(eventId);
          U.closeModal();
          U.toast('观看历史已删除，当前片单状态未改变');
          openMediaDetail(entityId);
        });
      }
    );
  }

  function mediaHistoryCount(it) {
    return App.Store.queryEvents({ refId: it.id }).filter(function (e) { return e.kind === 'watch'; }).length;
  }

  function openMediaDetail(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var m = Object.assign({}, it.meta || {});
    var tags = tagsOf(m).join(', ');
    var typeOptions = ['电影', '剧集', '动画', '纪录片', '综艺', '短片', '其他'].map(function (x) {
      return '<option value="' + x + '"' + (m.type === x ? ' selected' : '') + '>' + x + '</option>';
    }).join('');
    U.openModal(
      '<div class="nx-detail nx-detail-film">' +
      '<header class="nx-detail-head"><span class="nx-detail-cover is-film">' + U.esc(String(it.title || '影').replace(/[《》〈〉「」『』【】\[\]()（）]/g, '').trim().slice(0, 1) || '影') + '</span><div>' +
      '<span class="nx-eyebrow">🎬 影单</span><h2>影视详情</h2><p>添加时只需要片名；以下资料都可留空，之后随时补。</p>' +
      '<div class="nx-detail-chips"><span>' + (m.year ? m.year : '年份未填') + '</span><span>' + (m.rating ? '★ ' + m.rating : '未评分') + '</span><span>' + (mediaHistoryCount(it) + ' 次观看') + '</span></div></div></header>' +
      '<div class="nx-detail-form hb-plan-form">' +
      '<label class="hb-media-wide"><span>片名</span><input class="field" id="sdt-title" maxlength="80" value="' + U.esc(it.title) + '"></label>' +
      '<label><span>年份</span><input class="field" id="sdt-year" type="number" min="1888" max="2100" value="' + (m.year == null ? '' : m.year) + '"></label>' +
      '<label><span>评分</span><select class="field" id="sdt-rating">' + ratingOptions(m.rating) + '</select></label>' +
      '<label class="hb-media-wide"><span>短评 / 备注</span><textarea class="field" id="sdt-note" maxlength="200" rows="2">' + U.esc(m.note || '') + '</textarea></label>' +
      '</div>' +
      '<button type="button" class="nx-detail-more" id="sdt-more" aria-expanded="false">高级资料 <small>类型 · 流派 · 标签 · 长评</small></button>' +
      '<div class="nx-detail-form st-media-advanced" id="sdt-advanced" hidden>' +
      '<label><span>类型</span><select class="field" id="sdt-type"><option value="">未设置</option>' + typeOptions + '</select></label>' +
      '<label><span>流派</span><input class="field" id="sdt-genre" maxlength="40" value="' + U.esc(m.genre || '') + '" placeholder="剧情 / 科幻 / 悬疑"></label>' +
      '<label class="hb-media-wide"><span>标签（逗号分隔，最多 12 个）</span><input class="field" id="sdt-tags" maxlength="120" value="' + U.esc(tags) + '" placeholder="周末候选, 朋友推荐, 想重看"></label>' +
      '<label class="hb-media-wide"><span>长评（选填，最多 10000 字）</span><textarea class="field" id="sdt-review" maxlength="10000" rows="4">' + U.esc(m.review || '') + '</textarea></label>' +
      '</div>' +
      '<section class="nx-detail-history"><div class="nx-detail-history-head"><div><h3>观看历史</h3><p>每次观看都是独立记录，重看不会覆盖上一次。</p></div><button type="button" class="nx-btn ghost" id="sdt-watch-add">＋ 记一次观看</button></div>' +
      '<div id="sdt-watch-list">' + mediaHistoryHTML(it) + '</div></section>' +
      '<p class="st-media-form-error" id="sdt-error" role="alert"></p>' +
      '<div class="modal-actions nx-detail-actions"><button class="btn ghost" id="sdt-cancel">取消</button><button class="btn ghost" id="sdt-todo">加入待办</button><button class="btn primary" id="sdt-save">保存资料</button></div></div>',
      function (root) {
        root.querySelector('#sdt-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#sdt-todo').addEventListener('click', function () { addToTodo(it); });
        var more = root.querySelector('#sdt-more');
        more.addEventListener('click', function () {
          var advanced = root.querySelector('#sdt-advanced');
          var willOpen = advanced.hidden;
          advanced.hidden = !willOpen;
          more.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
          more.innerHTML = willOpen ? '收起高级资料 <small>类型 · 流派 · 标签 · 长评</small>' : '高级资料 <small>类型 · 流派 · 标签 · 长评</small>';
        });
        root.querySelector('#sdt-watch-add').addEventListener('click', function () { openMediaWatchForm(id); });
        root.querySelectorAll('[data-watch-edit]').forEach(function (b) {
          b.addEventListener('click', function () { openMediaWatchForm(id, b.getAttribute('data-watch-edit')); });
        });
        root.querySelectorAll('[data-watch-del]').forEach(function (b) {
          b.addEventListener('click', function () { confirmDeleteWatch(id, b.getAttribute('data-watch-del')); });
        });
        root.querySelector('#sdt-save').addEventListener('click', function () {
          var next = Object.assign({}, it.meta || {});
          var title = root.querySelector('#sdt-title').value.trim();
          if (!title) { root.querySelector('#sdt-error').textContent = '片名不能为空'; return; }
          function val(sel) { var el = root.querySelector(sel); return el ? el.value.trim() : ''; }
          function setNum(sel, key) { var v = val(sel); if (v === '') delete next[key]; else next[key] = Number(v) || 0; }
          setNum('#sdt-year', 'year');
          setNum('#sdt-rating', 'rating');
          var textValues = { type: '#sdt-type', genre: '#sdt-genre', note: '#sdt-note', review: '#sdt-review' };
          Object.keys(textValues).forEach(function (key) {
            var value = val(textValues[key]);
            if (value) next[key] = value; else delete next[key];
          });
          var rawTags = val('#sdt-tags').split(/[,，\s]+/).filter(Boolean);
          if (rawTags.length) next.tags = rawTags; else delete next.tags;
          try {
            App.Store.updateEntity(id, { title: title, meta: next });
            U.closeModal();
            U.toast('影视资料已保存');
            render();
          } catch (err) { root.querySelector('#sdt-error').textContent = err.message; }
        });
      }
    );
  }

  function openItemDetail(id) {
    if (isMedia()) { openMediaDetail(id); return; }
    var it = App.Store.getEntity(id);
    if (!it) return;
    var m = Object.assign({}, it.meta || {});
    var fields = '';
    if (TOOL.name === '书单') {
      fields = '<label><span>已读页数</span><input class="field" id="sdt-read" type="number" min="0" max="100000" value="' + (m.pagesRead == null ? '' : m.pagesRead) + '"></label>' +
        '<label><span>总页数</span><input class="field" id="sdt-total" type="number" min="0" max="100000" value="' + (m.pagesTotal == null ? '' : m.pagesTotal) + '"></label>' +
        '<label><span>评分</span><select class="field" id="sdt-rating">' + ratingOptions(m.rating) + '</select></label>' +
        '<label><span>一句话书摘 / 备注</span><input class="field" id="sdt-note" maxlength="100" value="' + U.esc(m.note || '') + '"></label>' +
        '<p class="sub">修改“已读页数”会生成一条可追溯的页码校正记录；阅读页数事件与当前页码分开统计。</p>';
    } else if (TOOL.name === '影单') {
      fields = '<label><span>年份</span><input class="field" id="sdt-year" type="number" min="1880" max="2100" value="' + (m.year == null ? '' : m.year) + '"></label>' +
        '<label><span>评分</span><select class="field" id="sdt-rating">' + ratingOptions(m.rating) + '</select></label>' +
        '<label><span>短评 / 备注</span><input class="field" id="sdt-note" maxlength="100" value="' + U.esc(m.note || '') + '"></label>';
    } else {
      fields = (isGrocery() ? '<label class="hb-media-wide"><span>名称</span><input class="field" id="sdt-title" maxlength="80" value="' + U.esc(it.title) + '"></label>' : '') +
        '<label><span>单价（元）</span><input class="field" id="sdt-price" type="number" min="0" max="1000000" step="0.01" value="' + (m.price == null ? '' : m.price) + '"></label>' +
        '<label><span>数量</span><input class="field" id="sdt-qty" type="number" min="1" max="100000" value="' + (m.quantity == null ? 1 : m.quantity) + '"></label>' +
        '<label><span>优先级</span><select class="field" id="sdt-priority"><option value="">普通</option><option value="近期要买"' + (m.priority === '近期要买' ? ' selected' : '') + '>近期要买</option><option value="可以等等"' + (m.priority === '可以等等' ? ' selected' : '') + '>可以等等</option></select></label>' +
        (TOOL.name === '买衣' ? '<label><span>尺码</span><input class="field" id="sdt-size" maxlength="16" value="' + U.esc(m.size || '') + '"></label>' : '') +
        '<label><span>备注</span><input class="field" id="sdt-note" maxlength="100" value="' + U.esc(m.note || '') + '"></label>';
    }
    var detailCover = '<span class="nx-detail-cover ' + (TOOL.name === '书单' ? 'is-book' : TOOL.name === '买衣' ? 'is-cloth' : 'is-buy') + '">' + U.esc(String(it.title || '记').replace(/[《》〈〉「」『』【】\[\]()（）]/g, '').trim().slice(0, 1) || '记') + '</span>';
    var detailMeta = TOOL.name === '书单'
      ? (Number(m.pagesTotal) ? '<span>' + (Number(m.pagesRead) || 0) + ' / ' + m.pagesTotal + ' 页</span>' : '<span>未填总页数</span>')
      : (Number(m.price) ? '<span>¥' + m.price + '</span>' : '<span>未定价</span>');
    U.openModal(
      '<div class="nx-detail nx-detail-' + (TOOL.name === '书单' ? 'book' : isGrocery() ? 'grocery' : 'cloth') + '">' +
      '<header class="nx-detail-head">' + detailCover + '<div><span class="nx-eyebrow">' + U.esc(TOOL.emoji + ' ' + TOOL.name) + '</span><h2>' + U.esc(it.title) + '</h2>' +
      '<p>' + U.esc('这些信息会显示在列表里，并参与当前工具的汇总。' + (isGrocery() ? '单价是清单估价，不是实际成交价。' : '')) + '</p>' +
      '<div class="nx-detail-chips">' + detailMeta + '<span>改动会回写列表</span></div></div></header>' +
      '<div class="nx-detail-form hb-plan-form">' + fields + '</div>' +
      '<div class="modal-actions nx-detail-actions"><button class="btn ghost" id="sdt-cancel">取消</button><button class="btn ghost" id="sdt-todo">加入待办</button><button class="btn primary" id="sdt-save">保存详情</button></div></div>',
      function (root) {
        root.querySelector('#sdt-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#sdt-todo').addEventListener('click', function () { addToTodo(it); });
        root.querySelector('#sdt-save').addEventListener('click', function () {
          var next = Object.assign({}, it.meta || {});
          function val(sel) { var el = root.querySelector(sel); return el ? el.value.trim() : ''; }
          function setNum(sel, key) { var v = val(sel); if (v === '') delete next[key]; else next[key] = Number(v) || 0; }
          if (TOOL.name === '书单') { setNum('#sdt-read', 'pagesRead'); setNum('#sdt-total', 'pagesTotal'); setNum('#sdt-rating', 'rating'); }
          else if (TOOL.name === '影单') { setNum('#sdt-year', 'year'); setNum('#sdt-rating', 'rating'); }
          else { setNum('#sdt-price', 'price'); setNum('#sdt-qty', 'quantity'); var pr = val('#sdt-priority'); if (pr) next.priority = pr; else delete next.priority; var sz = val('#sdt-size'); if (sz) next.size = sz; else delete next.size; }
          var note = val('#sdt-note'); if (note) next.note = note; else delete next.note;
          var patch = { meta: next };
          if (isGrocery()) {
            var titleEl = root.querySelector('#sdt-title');
            var nextTitle = titleEl ? titleEl.value.trim() : it.title;
            if (!nextTitle) { U.toast('名称不能为空'); return; }
            patch.title = nextTitle;
          }
          if (TOOL.name === '书单') {
            var status = it.status;
            App.Store.saveBookProgress(id, { meta: next, status: status });
          } else {
            App.Store.updateEntity(id, patch);
          }
          U.closeModal();
          U.toast(TOOL.name === '书单' ? '详情已保存，页码修改已留痕' : '详情已保存');
          render();
        });
      }
    );
  }
  function openSubtasks(id) {
    var it = App.Store.getEntity(id);
    if (!it || !isTodo()) return;

    function modalHTML() {
      var current = App.Store.getEntity(id) || it;
      var list = subtasksOf(current);
      var sp = progressOf(current);
      var rows = list.map(function (s, i) {
        return '<div class="st-subtask-row' + (s.done ? ' is-done' : '') + '" data-sub-row="' + U.esc(s.id) + '">' +
          '<button type="button" class="st-subtask-check" data-sub-toggle="' + U.esc(s.id) + '" aria-label="' + (s.done ? '标记未完成' : '标记完成') + '">' + (s.done ? '✓' : '') + '</button>' +
          '<span>' + U.esc(s.title) + '</span>' +
          '<button type="button" class="st-subtask-del" data-sub-del="' + U.esc(s.id) + '" aria-label="删除第 ' + (i + 1) + ' 个子任务">×</button>' +
          '</div>';
      }).join('');
      return '<div class="nx-subtasks">' +
        '<header class="nx-subtasks-head"><span class="nx-eyebrow">TASK BREAKDOWN</span><h2>' + U.esc(current.title) + '</h2>' +
        '<p>把它拆成现在能动手的小步骤。进度会保存在这条待办里。</p></header>' +
        '<div class="st-subtask-summary"><b>' + sp.done + ' / ' + sp.total + '</b><span>' + (sp.total ? (sp.left ? '还剩 ' + sp.left + ' 步' : '步骤都完成了') : '还没有拆步骤') + '</span><i><em style="width:' + sp.pct + '%"></em></i></div>' +
        '<div class="st-subtask-list">' + (rows || '<div class="st-subtask-empty">例如：先打开文档、写出三个要点、检查一遍。</div>') + '</div>' +
        '<div class="st-subtask-add"><input class="field" id="st-sub-input" maxlength="80" placeholder="加一个小步骤，回车添加">' +
        '<button class="btn primary sm" id="st-sub-add" type="button">添加步骤</button></div>' +
        '<div class="modal-actions nx-subtasks-actions"><button class="btn primary" id="st-sub-close">完成</button></div>' +
        '</div>';
    }

    U.openModal(modalHTML(), function (root) {
      function refresh() {
        var modal = root.querySelector('.nx-subtasks');
        if (!modal) return;
        var tmp = document.createElement('div');
        tmp.innerHTML = modalHTML();
        modal.parentNode.replaceChild(tmp.firstChild, modal);
        bindModal();
        var input = root.querySelector('#st-sub-input');
        if (input) input.focus();
      }

      function add() {
        var input = root.querySelector('#st-sub-input');
        var title = input.value.trim();
        if (!title) { input.focus(); return; }
        var current = App.Store.getEntity(id);
        var list = subtasksOf(current).map(function (s) { return Object.assign({}, s); });
        if (list.length >= 50) { U.toast('每条待办最多 50 个子任务'); return; }
        list.push({ id: 's_' + Date.now().toString(36) + '_' + (list.length + 1), title: title, done: false, doneAt: null });
        try { saveSubtasks(current, list); refresh(); }
        catch (err) { U.toast(err.message); }
      }

      function bindModal() {
        var input = root.querySelector('#st-sub-input');
        var addBtn = root.querySelector('#st-sub-add');
        var close = root.querySelector('#st-sub-close');
        if (addBtn) addBtn.addEventListener('click', add);
        if (close) close.addEventListener('click', U.closeModal);
        if (input) input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); add(); }
        });
        root.querySelectorAll('[data-sub-toggle]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var current = App.Store.getEntity(id);
            var sid = btn.getAttribute('data-sub-toggle');
            var list = subtasksOf(current).map(function (s) {
              var copy = Object.assign({}, s);
              if (copy.id === sid) {
                copy.done = !copy.done;
                copy.doneAt = copy.done ? new Date().toISOString() : null;
              }
              return copy;
            });
            try { saveSubtasks(current, list); refresh(); }
            catch (err) { U.toast(err.message); }
          });
        });
        root.querySelectorAll('[data-sub-del]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var current = App.Store.getEntity(id);
            var sid = btn.getAttribute('data-sub-del');
            var list = subtasksOf(current).filter(function (s) { return s.id !== sid; });
            try { saveSubtasks(current, list); refresh(); }
            catch (err) { U.toast(err.message); }
          });
        });
      }
      bindModal();
    });
  }

  function openEstimate(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var cur = Number(it.meta && it.meta.estimate) || 0;
    U.openModal(
      '<h2>预计多久</h2>' +
      '<p class="sub">' + U.esc(it.title) + '</p>' +
      '<div class="modal-field">' +
      '<label class="field-label">预计分钟（0 表示不估）</label>' +
      '<input class="field" id="se-min" type="number" min="0" max="600" inputmode="numeric" value="' + (cur || '') + '">' +
      '</div>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="se-cancel">算了</button>' +
      '<button class="btn primary" id="se-save">保存</button>' +
      '</div>',
      function (root) {
        var input = root.querySelector('#se-min');
        setTimeout(function () { input.focus(); input.select(); }, 40);
        root.querySelector('#se-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#se-save').addEventListener('click', function () {
          var n = Math.max(0, Math.min(600, parseInt(input.value, 10) || 0));
          var meta = Object.assign({}, it.meta || {});
          if (n) meta.estimate = n; else delete meta.estimate;
          App.Store.updateEntity(id, { meta: meta });
          U.closeModal();
          render();
        });
      }
    );
  }

  function openPlan(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var meta = it.meta || {};
    U.openModal(
      '<h2>安排这条待办</h2>' +
      '<p class="sub">' + U.esc(it.title) + '</p>' +
      '<div class="hb-plan-form"><label><span>截止日期</span><input class="field" id="sp-due" type="date" value="' + U.esc(meta.dueDate || '') + '"></label>' +
      '<label><span>重复规则</span><select class="field" id="sp-repeat">' + repeatOptions(meta.repeat || 'none') + '</select></label>' +
      '<label><span>项目</span><input class="field" id="sp-project" maxlength="24" value="' + U.esc(meta.project || '') + '" placeholder="例如：课程"></label>' +
      '<label><span>标签</span><input class="field" id="sp-tags" maxlength="40" value="' + U.esc(tagsOf(meta).join(', ')) + '" placeholder="用逗号分隔"></label></div>' +
      '<p class="sub">完成重复任务后，会自动生成下一次；当前完成记录仍然保留。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="sp-cancel">取消</button><button class="btn primary" id="sp-save">保存安排</button></div>',
      function (root) {
        root.querySelector('#sp-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#sp-save').addEventListener('click', function () {
          var nextMeta = Object.assign({}, meta);
          var due = root.querySelector('#sp-due').value;
          var repeat = root.querySelector('#sp-repeat').value;
          var project = root.querySelector('#sp-project').value.trim();
          var tags = root.querySelector('#sp-tags').value.split(/[,，\s]+/).filter(Boolean).slice(0, 6);
          if (due) nextMeta.dueDate = due; else delete nextMeta.dueDate;
          if (repeat && repeat !== 'none') nextMeta.repeat = repeat; else delete nextMeta.repeat;
          if (project) nextMeta.project = project; else delete nextMeta.project;
          if (tags.length) nextMeta.tags = tags; else delete nextMeta.tags;
          if (nextMeta.repeat && !nextMeta.seriesId) nextMeta.seriesId = it.id;
          App.Store.updateEntity(id, { meta: nextMeta });
          U.closeModal();
          render();
        });
      }
    );
  }

  function confirmDelete(id) {
    var it = App.Store.getEntity(id);
    if (!it) return;
    var media = isMedia();
    U.openModal(
      '<h2>' + (media ? '从当前片单移除？' : '删掉这条？') + '</h2>' +
      '<p class="sub">' + U.esc(it.title) + '</p>' +
      '<p class="sub">' + (media ? '条目会进入“已归档”，评分和观看历史都保留；之后可以在影单底部恢复。' : '已经记下的专注记录不会被删，只是不再挂在它身上。') + '</p>' +
      '<div class="modal-actions">' +
      '<button class="btn ghost" id="sd-cancel">算了</button>' +
      '<button class="btn primary" id="sd-ok" style="background:#D9534F">' + (media ? '移入已归档' : '删除') + '</button>' +
      '</div>',
      function (root) {
        root.querySelector('#sd-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#sd-ok').addEventListener('click', function () {
          App.Store.archiveEntity(id);
          U.closeModal();
          if (media) U.toast('已移入归档，可在影单底部恢复');
          render();
        });
      }
    );
  }

  function pick(id) {
    App.Store.setActiveTool('state', id);
    TOOL = App.Store.getTool(id);
    doneOpen = false;
    render();
  }

  App.State = {
    init: function () {
      U = App.UI;
      el.tools = document.getElementById('st-tools');
      el.body = document.getElementById('st-body');
      TOOL = App.Store.activeTool('state');
      render();
      App.Store.on(function (type) {
        if (type === 'tools') { render(); return; }
        if (type !== 'entities' && type !== 'events' && type !== 'codes') return;
        /* 正在输入时别重建，否则输入框会丢焦点和已输入的内容 */
        if (el.body && el.body.contains(document.activeElement)) return;
        render();
      });
    },
    render: render,
    mediaCsvText: mediaCsvText
  };
})(window);









