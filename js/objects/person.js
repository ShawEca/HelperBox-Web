/**
 * person.js —— 人物详情（二级）：重要日期 / 来往时间线 / 偏好备注。
 *
 * 只读 App.People.summarize 的结果，不重复算派生数字。
 */
(function (global) {
  'use strict';

  var App = global.App;
  if (!App || !App.Store) return;

  var currentId = null;

  function esc(s) { return App.UI.esc(s === undefined || s === null ? '' : String(s)); }

  function dateText(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' +
      (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' +
      (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }

  function mdText(v) {
    var s = String(v || '');
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Number(m[2]) + ' 月 ' + Number(m[3]) + ' 日';
    var d = new Date(v);
    if (isNaN(d.getTime())) return s;
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }

  function birthdayLine(p) {
    var meta = p.meta || {};
    var rows;
    if (!meta.birthday) {
      rows = '<div class="pe-date-row"><span>生日</span><b class="pe-quiet">未填</b>' +
        '<button class="pp-mini" type="button" data-pe-edit>补上</button></div>';
    } else {
      var d = p.daysUntilBirthday;
      var tip = d === 0 ? '今天' : (d + ' 天后');
      var isLunar = !!(meta.birthdayLunar && meta.lunarBirthday && App.LunarBirthday);
      var mainText = isLunar ? App.LunarBirthday.label(meta.lunarBirthday) : mdText(meta.birthday);
      var solarLine = isLunar ? ('<div class="pe-date-row"><span>换算</span><b class="pe-quiet">' +
        esc(mdText(meta.birthday)) + '</b></div>') : '';
      rows = '<div class="pe-date-row"><span>生日</span><b>' + esc(mainText) + '</b>' +
        '<em>' + esc(tip) + '</em><button class="pp-mini" type="button" data-pe-todo>建生日待办</button></div>' + solarLine;
    }
    return rows + App.People.dateRowsHTML(p);
  }

  function timeline(events) {
    if (!events.length) {
      return '<div class="pe-empty">还没记过来往。<button class="pp-mini" type="button" data-pe-contact>记第一次</button></div>';
    }
    return '<div class="pe-timeline">' + events.map(function (e) {
      var ch = App.People.chName(e.extra && e.extra.channel);
      var summary = (e.extra && e.extra.summary) || '';
      return '<div class="pe-time-row"><span class="pe-time-dot"></span>' +
        '<div><b>' + esc(e.title || ch) + '</b>' +
        (summary ? '<p>' + esc(summary) + '</p>' : '') + '</div>' +
        '<small>' + esc(dateText(e.startedAt)) + '</small></div>';
    }).join('') + '</div>';
  }

  function favorsCard(p) {
    return '<section class="pe-card"><div class="pe-card-h"><h2>人情往来</h2></div>' +
      App.People.favorRowsHTML(p) + '</section>';
  }

  function giftsCard(p) {
    var gifts = App.People.personGifts(p.id);
    var rows = gifts.map(function (x) {
      var price = x.meta && x.meta.price ? (x.meta.price + ' 元') : '';
      return '<div class="pe-date-row"><span>' + (x.status === 'done' ? '已买' : '待买') + '</span>' +
        '<b>' + esc(x.title) + '</b><em class="pe-quiet">' + esc(price) + '</em></div>';
    }).join('');
    return '<section class="pe-card"><div class="pe-card-h"><h2>礼物</h2>' +
      '<em>' + gifts.length + ' 件</em></div>' +
      (rows || '<p class="pe-empty">还没加礼物。生日前可以先记一件想送的。</p>') +
      '<button class="pp-mini" type="button" data-pe-gift>＋ 加一件礼物</button></section>';
  }

  function linksCard(p) {
    var links = App.People.linksOf(p.id);
    var rows = links.map(function (x) {
      return '<div class="pe-date-row"><span>' + esc(x.role) + '</span>' +
        '<b><button class="pp-mini" type="button" data-pe-rel-open="' + esc(x.person.id) + '">' +
        esc(x.person.name) + '</button></b>' +
        (x.forward ? '<em class="pe-quiet">' +
          '<button class="pp-mini" type="button" data-pe-unlink="' + esc(x.person.id) + '">移除</button></em>' : '') +
        '</div>';
    }).join('');
    return '<section class="pe-card"><div class="pe-card-h"><h2>关联人物</h2>' +
      '<em>' + links.length + ' 人</em></div>' +
      (rows || '<p class="pe-empty">配偶、父母、子女，关联后两边都能看到。</p>') +
      '<button class="pp-mini" type="button" data-pe-link>＋ 关联人物</button></section>';
  }

  function todosCard(p) {
    var todos = App.People.personTodos(p.id);
    if (!todos.length) return '';
    return '<section class="pe-card"><div class="pe-card-h"><h2>相关待办</h2>' +
      '<em>' + todos.length + ' 条</em></div>' + todos.map(function (x) {
      var due = x.meta && x.meta.dueDate ? x.meta.dueDate : '';
      return '<div class="pe-date-row"><span>' + (x.status === 'done' ? '已完成' : '待办') + '</span>' +
        '<b>' + esc(x.title) + '</b><em class="pe-quiet">' + esc(due) + '</em></div>';
    }).join('') + '</section>';
  }

  function notesCard(p) {
    var meta = p.meta || {};
    return '<section class="pe-card"><div class="pe-card-h"><h2>偏好与备注</h2>' +
      '<em>只自己看</em></div>' +
      '<p class="pe-text">' + (meta.preferences ? esc(meta.preferences) :
        '<span class="pe-quiet">还没写偏好。送礼前可以记一句。</span>') + '</p>' +
      (meta.notes ? '<p class="pe-text pe-notes">' + esc(meta.notes) + '</p>' : '') + '</section>';
  }

  function stat(label, value) {
    return '<div class="pe-stat"><small>' + esc(label) + '</small><b>' + esc(value) + '</b></div>';
  }

  function render() {
    var box = document.getElementById('pe-body');
    if (!box) return;
    var en = currentId ? App.Store.getEntity(currentId) : null;
    if (!en) {
      box.innerHTML = '<div class="pe-page"><div class="pp-empty"><b>这个人不在了</b>' +
        '<p>可能已经被删除，或者链接过期了。</p>' +
        '<button class="pp-btn primary" type="button" data-pe-back>返回人物</button></div></div>';
      return;
    }
    var p = App.People.summarize(en);
    var meta = p.meta || {};
    var contactLine = p.daysSince === null ? App.People.noContactText(p) :
      (p.daysSince === 0 ? '今天有过来往' : p.daysSince + ' 天前来往');
    var cadenceLine = p.cadenceDays ? ('每 ' + p.cadenceDays + ' 天联系') : '未设联系间隔';
    var contacts = App.Store.queryEvents({ refId: p.id, kind: 'contact' }) || [];
    var bdayStat = p.nextBirthday
      ? ((p.nextBirthday.getMonth() + 1) + '/' + p.nextBirthday.getDate() + ' · ' +
        (p.daysUntilBirthday === 0 ? '今天' : p.daysUntilBirthday + ' 天后'))
      : '未填';
    var dateTotal = (meta.birthday ? 1 : 0) + (Array.isArray(meta.dates) ? meta.dates.length : 0);

    box.innerHTML = '<div class="pe-page">' +
      '<div class="pe-topline">' +
      '<button class="pe-back" type="button" data-pe-back>← 人物</button>' +
      '<div class="pe-actions">' +
      '<button class="pp-btn primary" type="button" data-pe-contact>记一次来往</button>' +
      '<button class="pp-btn ghost" type="button" data-pe-edit>编辑</button>' +
      '</div></div>' +
      '<header class="pe-hero">' +
      '<span class="pe-avatar">' + esc(p.name.slice(0, 1)) + '</span>' +
      '<div class="pe-id"><h1>' + esc(p.name) + '</h1>' +
      '<p>' + esc(p.relationFull) + ' · ' + esc(contactLine) + ' · ' + esc(cadenceLine) + '</p>' +
      (p.tags.length ? '<span class="pp-tags">' + p.tags.map(function (t) {
        return '<span class="pp-tag">' + esc(t) + '</span>';
      }).join('') + '</span>' : '') +
      '</div></header>' +
      '<div class="pe-stats">' +
      stat('上次来往', p.daysSince === null ? '未记' : (p.daysSince === 0 ? '今天' : p.daysSince + ' 天前')) +
      stat('联系间隔', p.cadenceDays ? '每 ' + p.cadenceDays + ' 天' : '未设') +
      stat('下次生日', bdayStat) +
      stat('人情往来', p.favor.count ? p.favor.count + ' 笔' : '还没有') +
      '</div>' +
      '<div class="pe-body">' +
      '<div class="pe-main">' +
      '<section class="pe-card"><div class="pe-card-h"><h2>重要日期</h2>' +
      '<em>' + dateTotal + ' 个</em></div>' + birthdayLine(p) + '</section>' +
      '<section class="pe-card pe-timeline-card"><div class="pe-card-h"><h2>来往时间线</h2>' +
      '<em>' + contacts.length + ' 条</em></div>' + timeline(contacts) +
      (contacts.length ? '<div class="pe-timeline-foot">共 ' + contacts.length +
        ' 条 · 完整来往在「来往」分段</div>' : '') + '</section>' +
      '</div>' +
      '<aside class="pe-rail">' +
      favorsCard(p) + giftsCard(p) + linksCard(p) + todosCard(p) + notesCard(p) +
      '</aside>' +
      '</div></div>';
  }

  function bind() {
    var view = document.getElementById('view-person');
    if (!view || view.getAttribute('data-pe-bound') === '1') return;
    view.setAttribute('data-pe-bound', '1');
    view.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-pe-back]')) { App.go('people'); return; }
      if (t.closest('[data-pe-contact]')) { if (currentId) App.People.addContact(currentId); return; }
      if (t.closest('[data-pe-todo]')) { if (currentId) App.People.createBirthdayTodo(currentId); return; }
      if (t.closest('[data-pe-gift]')) { if (currentId) App.People.openGiftForm(currentId); return; }
      var favorDel = t.closest('[data-pe-favor-del]');
      if (favorDel) {
        if (currentId) App.People.deleteFavor(currentId, favorDel.getAttribute('data-pe-favor-del'));
        return;
      }
      if (t.closest('[data-pe-favor]')) { if (currentId) App.People.openFavorForm(currentId); return; }
      if (t.closest('[data-pe-link]')) { if (currentId) App.People.openLinkForm(currentId); return; }
      if (t.closest('[data-pe-date-add]')) { if (currentId) App.People.openDateForm(currentId); return; }
      var dateEdit = t.closest('[data-pe-date-edit]');
      if (dateEdit) {
        if (currentId) App.People.openDateForm(currentId, dateEdit.getAttribute('data-pe-date-edit'));
        return;
      }
      var dateDel = t.closest('[data-pe-date-del]');
      if (dateDel) {
        if (currentId) App.People.deleteDate(currentId, dateDel.getAttribute('data-pe-date-del'));
        return;
      }
      var unlink = t.closest('[data-pe-unlink]');
      if (unlink) {
        var uid = unlink.getAttribute('data-pe-unlink');
        if (currentId && uid) {
          if (!global.confirm('移除这条关联？')) return;
          App.People.removeLink(currentId, uid);
          render();
        }
        return;
      }
      var relOpen = t.closest('[data-pe-rel-open]');
      if (relOpen && relOpen.getAttribute('data-pe-rel-open')) {
        App.Person.open(relOpen.getAttribute('data-pe-rel-open'));
        return;
      }
      if (t.closest('[data-pe-edit]')) { if (currentId) App.People.openForm(currentId); }
    });
  }

  App.Person = {
    init: bind,
    open: function (id) {
      currentId = id;
      if (App.PeopleGraph && App.PeopleGraph.dispose) App.PeopleGraph.dispose();
      if (document.body.getAttribute('data-view') === 'person') { render(); return; }
      App.go('person');
    },
    render: function () { bind(); render(); },
    refresh: render,
    current: function () { return currentId; }
  };
})(window);
