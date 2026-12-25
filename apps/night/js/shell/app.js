/**
 * app.js —— 装配。
 *
 * 导航一级只有四项：首页 / 工具箱 / 回顾 / 我的。
 *   工具箱下面挂一个可折叠的二级面板（生活板块：吃、穿、住…），
 *   由编码表生成，加一个编码就多一个按钮，默认折叠。
 *
 * 四种形态（计时 / 读数 / 清单 / 周期）不在导航里。它们是渲染器，
 * 从板块卡片点进去才出现，顶上有条 crumb 告诉你现在在哪、怎么回去。
 */
(function (global) {
  'use strict';

  var App = global.App;

  /* 这四页是「某一类器具」的整页视图，从板块进来，不属于导航 */
  var FORM_VIEWS = { pomodoro: 1, metric: 1, state: 1, cycle: 1 };
  var NIGHT_ONLY_VIEWS = { tonight: 1, sleeplog: 1, feed: 1, debt: 1, nap: 1, alert: 1, judge: 1, research: 1, cases: 1 };

  var PAGE_TITLE = { home: '首页', tonight: '今夜', tools: '工具箱', people: '人物', person: '人物详情', board: '生活板块', pomodoro: '专注工作区', metric: '读数工具', state: '清单工具', cycle: '周期工具', review: '回顾', me: '我的', sleeplog: '入睡三段', feed: '夜宵', debt: '睡眠账', nap: '补觉', alert: '清醒度', judge: '今夜判断', research: '研究工作台', cases: '历史裁决案件' };
  function clsOf(view) {
    return view === 'pomodoro' ? 'timer' : view;
  }

  /** 生活板块在新外壳里常驻显示，不再折叠。 */
  function setBoardPanel(open) {
    var box = document.getElementById('tabs');
    if (box) box.hidden = false;
    paintNav(document.body.getAttribute('data-view'));
  }

  function boardPanelOpen() {
    return true;
  }

  /** 一级导航的激活态：只认当前视图。今夜算首页的那一项。 */
  function paintNav(name) {
    var target = name === 'tonight' ? 'home' : name;
    [].forEach.call(document.querySelectorAll('.tn'), function (n) {
      n.classList.toggle('active', n.getAttribute('data-view') === target);
    });
  }

  /** 板块导航按编码表重建。编码变了（加一个、改个名）就重来一遍。 */
  function paintTabs() {
    var box = document.getElementById('tabs');
    if (!box) return;
    box.innerHTML = App.Store.codes().map(function (c) {
      return '<button class="tab" data-board="' + c.code + '">' +
        '<span class="tab-e">' + (c.emoji || '') + '</span>' +
        '<span class="tab-l">' + App.UI.esc(c.label) + '</span>' +
        '</button>';
    }).join('');
  }

  /** crumb：当前板块 · 当前器具。让从板块进来的人知道自己在哪 */
  function crumbText(view) {
    var t = App.Store.activeTool(clsOf(view));
    var parts = [];
    if (t && t.code) {
      var c = App.Store.getCode(t.code);
      if (c) parts.push(c.label);
    }
    if (t) parts.push(t.name);
    return parts.join(' · ');
  }

  function switchView(name) {
    /* 首页落在哪一页由模式配置决定：普通模式是 home，熬夜模式是 tonight。 */
    if (name === 'home' && App.Modes) name = App.Modes.profile().homeView || name;
    /* 熬夜专属地址不允许套用普通模式主题：直接打开 #tonight/#judge 等时自动进入熬夜模式。 */
    if (NIGHT_ONLY_VIEWS[name] && App.Modes && App.Modes.isNight && !App.Modes.isNight()) {
      App.Modes.set('night');
    }
    var cur = App.Board.current();

    document.body.setAttribute('data-view', name);
    var pageTitle = document.getElementById('hb-page-title');
    if (pageTitle) pageTitle.textContent = PAGE_TITLE[name] || '帮手库';
    document.body.classList.remove('hb-side-open');
    [].forEach.call(document.querySelectorAll('.tab'), function (t) {
      var on = name === 'board' && t.getAttribute('data-board') === cur;
      t.classList.toggle('active', !!on);
    });

    paintNav(name);

    [].forEach.call(document.querySelectorAll('.view'), function (v) {
      v.classList.toggle('active', v.id === 'view-' + name);
    });

    var crumb = document.getElementById('crumb');
    if (crumb) {
      crumb.hidden = !FORM_VIEWS[name];
      if (FORM_VIEWS[name]) {
        document.getElementById('crumb-text').textContent = crumbText(name);
      }
    }

    if (name === 'home' && App.Hub) App.Hub.renderHome();
    if (name === 'tonight' && App.Night && App.Night.render) App.Night.render();
    if (name === 'sleeplog' && App.Night && App.Night.sleeplog) {
      App.Night.sleeplog.bind();
      App.Night.sleeplog.render();
    }
    if (name === 'feed' && App.Night && App.Night.feed) {
      App.Night.feed.bind();
      App.Night.feed.render();
    }
    if (name === 'debt' && App.Night && App.Night.debt) {
      App.Night.debt.bind();
      App.Night.debt.render();
    }
    if (name === 'nap' && App.Night && App.Night.nap) {
      App.Night.nap.bind();
      App.Night.nap.render();
    }
    if (name === 'alert' && App.Night && App.Night.alertness) {
      App.Night.alertness.bind();
      App.Night.alertness.render();
    }
    if (name === 'judge' && App.Night && App.Night.judge) {
      App.Night.judge.bind();
      App.Night.judge.render();
    }
    if (name === 'research' && App.Night && App.Night.research) {
      App.Night.research.bind();
      App.Night.research.render();
    }
    if (name === 'cases' && App.Night && App.Night.cases) {
      App.Night.cases.bind();
      App.Night.cases.render();
    }
    if (name === 'tools' && App.Hub) App.Hub.renderTools();
    if (name === 'board') App.Board.render();
    if (name === 'review') {
      App.Review.render();
      if (App.Review.show) App.Review.show('review');
    }
    if (name === 'me') {
      if (App.Auth && App.Auth.renderMePage) App.Auth.renderMePage();
      /* 熬夜三组画在 #hb-me-night 独立锚点上，Auth 重画碰不到，这里补一次 */
      if (App.Night && App.Night.me && App.Night.me.render) App.Night.me.render();
    }
    if (name === 'pomodoro') App.Pomodoro.render();
    if (name === 'metric') App.Metric.render();
    if (name === 'state') App.State.render();
    if (name === 'people' && App.People) App.People.render();
    if (name === 'person' && App.Person) App.Person.render();
    if (name === 'cycle') App.Cycle.render();
    if (App.Workspace) App.Workspace.render(name);
    if (App.Night && App.Night.JumpContext) App.Night.JumpContext.renderInto(name);
  }

  function go(name) {
    switchView(name);
    if (global.history && global.history.replaceState) {
      global.history.replaceState(null, '', '#' + name);
    }
  }

  function currentHash() {
    var h = (global.location.hash || '').replace('#', '');
    return document.getElementById('view-' + h) ? h : 'home';
  }

  App.go = go;
  App.switchView = switchView;
  App.paintTabs = paintTabs;

  function boot() {
    App.UI.bind();
    App.Store.init();
    if (App.Store.storageError && App.Store.storageError()) {
      App.UI.toast('存储写入失败：这次的数据可能没有保存，请尽快导出备份');
    }
    App.Store.on(function (type) {
      if (type === 'storage-error') App.UI.toast('存储写入失败：数据可能没有保存，请导出备份');
    });
    if (App.Demo && App.Demo.init) App.Demo.init();

    if (!App.Store.isStorageOK()) {
      document.getElementById('storage-banner').classList.add('show');
    }

    paintTabs();

    /* 模式先贴到 body 上，后面所有渲染读的都是同一份配置 */
    if (App.Modes) App.Modes.init();

    App.Board.init();
    App.Pomodoro.init();
    App.Calorie.init();
    if (App.Drinks && App.Drinks.init) App.Drinks.init();
    App.Metric.init();
    if (App.Activity && App.Activity.init) App.Activity.init();
    App.State.init();
    App.Cycle.init();
    App.Timeline.init();
    App.Review.init();
    if (App.Codes && App.Codes.bindDataTools) App.Codes.bindDataTools();
    App.Ledger.init();
    /* 提醒是后挂上去的：这个文件不在（或被墙）也不影响记账本身 */
    if (App.Reminder && App.Reminder.init) App.Reminder.init();
    if (App.Search && App.Search.init) App.Search.init();
    if (App.Hub && App.Hub.init) App.Hub.init();
    if (App.Workspace && App.Workspace.init) App.Workspace.init();
    if (App.Guide && App.Guide.init) App.Guide.init();

    document.getElementById('tabs').addEventListener('click', function (e) {
      var t = e.target.closest('.tab');
      if (!t) return;
      var code = t.getAttribute('data-board');
      if (code) App.Board.show(code);
    });

    var topnav = document.querySelector('.topnav');
    if (topnav) {
      topnav.addEventListener('click', function (e) {
        var n = e.target.closest('.tn');
        if (!n) return;
        var view = n.getAttribute('data-view');
        if (view === 'tools') {
          go('tools');
          return;
        }
        go(view);
      });
    }

    var back = document.getElementById('crumb-back');
    if (back) {
      back.addEventListener('click', function () { go('board'); });

    var menu = document.getElementById('hb-menu');
    if (menu) menu.addEventListener('click', function () { document.body.classList.toggle('hb-side-open'); });
    var sideBackdrop = document.getElementById('hb-side-backdrop');
    if (sideBackdrop) sideBackdrop.addEventListener('click', function () { document.body.classList.remove('hb-side-open'); });
    }

    /* 加编码、改编码名之后，导航要跟着变 */
    App.Store.on(function (type) {
      if (type !== 'codes') return;
      paintTabs();
      switchView(currentHash());
    });

    global.addEventListener('hashchange', function () {
      switchView(currentHash());
    });

    switchView(currentHash());

    /* 页面常开跨过零点：定时封旧档、开新档并重渲染，不用等下一次写记录。 */
    function refreshIfNewDay() {
      if (!App.Store || !App.Store.refreshDay) return;
      var changed = false;
      try { changed = App.Store.refreshDay(); } catch (e) { return; }
      if (!changed) return;
      switchView(currentHash());
      paintTabs();
      if (App.Ledger && App.Ledger.render) App.Ledger.render();
      App.UI.toast('已进入新的一天，今天的清单已归零');
    }
    global.setInterval(refreshIfNewDay, 60 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshIfNewDay();
    });

    if (App.Auth && App.Auth.init) App.Auth.init(function () { switchView(currentHash()); });
    global.addEventListener('keydown', function (e) {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'Space') {
        var pomo = document.getElementById('view-pomodoro');
        if (pomo && pomo.classList.contains('active') && e.target.tagName !== 'BUTTON') {
          var b = document.getElementById('pomo-start');
          if (b && !b.disabled) { e.preventDefault(); b.click(); }
        }
        return;
      }
      if (e.key === 'n' || e.key === 'N') {
        go('review');
        if (App.Review && App.Review.show) App.Review.show('timeline');
        App.Timeline.openAdd(null);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);


