/**
 * profile.js —— 模式配置。全站只有这一处描述「一个模式是什么」。
 *
 * 模式不是散落在各页的 if，而是一份配置：
 *   日切点 / 主题 / 首页是哪一页 / 卡片集 / 工具箱可见集 / 默认专注时长 / 提醒。
 * 渲染器读配置，不判断模式名。
 *
 * 数据只有一份账本：这里只改 settings（activeMode、dayCutoverHour），
 * 不复制 store、不建第二份 localStorage。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  /* 普通模式：所有字段保持 null / 默认，渲染器走原有逻辑，行为与旧版一致。 */
  var DAY = {
    id: 'day',
    label: '普通',
    dayCutoverHour: 0,
    theme: null,
    homeView: 'home',
    homeCards: null,
    sectionFold: [],
    meGroups: null,
    defaultFocusMin: 25,
    reminders: ['water', 'focus', 'sleep']
  };

  /* 熬夜模式：一天从凌晨 4 点算，首页换成今夜页。
   * 工具箱只折两块——「生活与关系」「成长与玩乐」收成一行，点开原样展开。
   * 折的是入口，不是版面：执行板块的专注横幅、身体板块的四张大彩卡一个像素不动。
   * 工具名单不在这里出现：折叠按板块 id，不按工具名，换名单不影响版式。 */
  var NIGHT = {
    id: 'night',
    label: '熬夜',
    dayCutoverHour: 4,
    theme: 'night',
    homeView: 'tonight',
    /* 夜晚窗口：22:00 入夜，次日 07:00 天亮。时间轴刻度与 Hero 倒计时都读这两个值，
     * 不在渲染器里写死小时数。 */
    nightStartHour: 22,
    dawnHour: 7,
    homeCards: ['alertness', 'coffeeCutoff', 'napPlan', 'sleepDebt'],
    sectionFold: ['life', 'growth'],
    meGroups: ['nightPolicy', 'sleepDebt', 'nightHistory'],
    defaultFocusMin: 50,
    /* 尚未有消费者：reminder.js 现在按工具参数（waterRemind / sleepRemind）驱动，
     * 不认这份清单。P3 接提醒时再让它生效，别当成已经实现的功能。 */
    reminders: ['coffeeCutoff', 'bedtime', 'nap']
  };

  function settings() {
    return (App.Store && App.Store.getSettings && App.Store.getSettings()) || {};
  }

  function currentId() {
    return settings().activeMode === 'night' ? 'night' : 'day';
  }

  function profile(id) {
    return (id || currentId()) === 'night' ? NIGHT : DAY;
  }

  function isNight() {
    return currentId() === 'night';
  }

  /**
   * 现在落在夜的哪一段。只管「时刻」，不管当前是哪个模式。
   *   night —— 22:00 至次日 07:00，今夜页是现场，写入口全开
   *   pre   —— 21:40 至 22:00，还没入夜，提前提醒一句
   *   day   —— 其余时间，今夜页只做回看，写入口收起
   * 阈值只在这里出现一次；页面和按钮都读它，不各自写小时数。
   */
  function daypart(now) {
    var d = now || new Date();
    var p = profile('night');
    var h = d.getHours() + d.getMinutes() / 60;
    if (h >= p.nightStartHour || h < p.dawnHour) return 'night';
    if (h >= p.nightStartHour - 20 / 60) return 'pre';
    return 'day';
  }

  /** 距入夜还有几分钟。只在 daypart 为 pre 时有意义。 */
  function minutesToNight(now) {
    var d = now || new Date();
    var p = profile('night');
    var target = new Date(d.getFullYear(), d.getMonth(), d.getDate(), p.nightStartHour, 0, 0, 0);
    if (target <= d) target = new Date(target.getTime() + 86400000);
    return Math.max(0, Math.round((target - d) / 60000));
  }

  /** 把当前模式贴到 DOM 上：主题靠 data-app-mode，导航第一项文案跟着换。
   *  不用 data-mode：ledger.js 用它判断「数据节奏」按钮（[data-mode]），
   *  挂在 body 上会让结档按钮的点击被误判成切节奏。 */
  function apply(id) {
    var p = profile(id);
    if (!global.document) return p;
    var body = global.document.body;
    if (body) body.setAttribute('data-app-mode', p.id);

    var navHome = global.document.getElementById('hb-nav-home');
    if (navHome) {
      var label = navHome.querySelector('span:last-child');
      if (label) label.textContent = p.id === 'night' ? '今夜' : '首页';
    }

    var chip = global.document.getElementById('hb-mode');
    if (chip) {
      chip.setAttribute('data-app-mode', p.id);
      var text = chip.querySelector('b');
      if (text) text.textContent = p.label;
      chip.setAttribute('title', p.id === 'night'
        ? '当前：熬夜模式（一天从凌晨 4 点算），点击回到普通模式'
        : '当前：普通模式，点击进入熬夜模式');
      chip.setAttribute('aria-label', chip.getAttribute('title'));
    }
    syncDaypart();
    return p;
  }

  /**
   * 切换模式。只写三个设置键，其余全由渲染器按配置推导。
   * 不迁移数据、不复制档案：熬夜记的事和白天记的事在同一本账里。
   */
  function set(id) {
    var next = id === 'night' ? 'night' : 'day';
    var p = profile(next);
    var patch = {
      activeMode: next,
      dayCutoverHour: p.dayCutoverHour
    };
    if (next === 'night') patch.modeEnteredAt = new Date().toISOString();
    if (App.Store && App.Store.setSettings) App.Store.setSettings(patch);
    apply(next);
    return next;
  }

  function toggle() {
    var next = set(isNight() ? 'day' : 'night');
    if (App.UI && App.UI.toast) {
      var msg;
      if (next !== 'night') {
        msg = '已回到普通模式：一天从 0 点算';
      } else {
        var dp = daypart();
        if (dp === 'night') {
          msg = '已进入熬夜模式：一天从凌晨 4 点算';
        } else if (dp === 'pre') {
          msg = '还有 ' + minutesToNight() + ' 分钟入夜。先看看刚过去那夜，入夜后写入口才开。';
        } else {
          msg = '现在是白天：今夜页只回看刚过去那一夜，22:00 之后才是现场。';
        }
      }
      App.UI.toast(msg);
    }
    if (App.go) App.go(next === 'night' ? 'tonight' : 'home');
    return next;
  }

  /** 把「现在属昼还是夜」贴到 body 上，供顶栏模式点与样式读。
   *  每分钟对一次表——切模式时才调 apply 的话，跨过 22:00 不会自己变。 */
  function syncDaypart() {
    var doc = global.document;
    if (!doc || !doc.body) return;
    var dp = daypart();
    if (doc.body.getAttribute('data-daypart') !== dp) {
      doc.body.setAttribute('data-daypart', dp);
    }
    var chip = doc.getElementById('hb-mode');
    if (chip && chip.getAttribute('data-app-mode') === 'night') {
      if (dp === 'day') chip.setAttribute('title', '当前：熬夜模式 · 现在是白天，今夜页只回看');
      else if (dp === 'pre') chip.setAttribute('title', '当前：熬夜模式 · 还有 ' + minutesToNight() + ' 分钟入夜');
      else chip.setAttribute('title', '当前：熬夜模式，点击回到普通模式');
    }
  }

  function init() {
    apply(currentId());
    /* 导入备份或别处改设置后，模式跟着刷新 */
    if (App.Store && App.Store.on) {
      App.Store.on(function (type) {
        if (type === 'settings') apply();
      });
    }
    var chip = global.document && global.document.getElementById('hb-mode');
    if (chip && !chip.getAttribute('data-bound')) {
      chip.setAttribute('data-bound', '1');
      chip.addEventListener('click', toggle);
    }
    syncDaypart();
    if (!init.timers) init.timers = [];
    if (init.timers.indexOf('daypart') < 0) {
      init.timers.push('daypart');
      global.setInterval(syncDaypart, 60000);
    }
  }

  App.Modes = {
    DAY: DAY,
    NIGHT: NIGHT,
    current: currentId,
    profile: profile,
    isNight: isNight,
    daypart: daypart,
    minutesToNight: minutesToNight,
    apply: apply,
    set: set,
    toggle: toggle,
    init: init
  };
})(window);
