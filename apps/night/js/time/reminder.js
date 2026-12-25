/**
 * reminder.js —— 提醒引擎。器具不光等你来用，到点它会先出声。
 *
 * 三种提醒里，番茄收尾在 pomodoro.js 自己发（只有它知道那段是给谁的），
 * 这里管另外两种：
 *   1. 周期到点：多肉该浇水了、滤芯该换了。
 *   2. 目标差额：带 params.remind 的目标型工具（喝水那种），到点还差几杯。
 *
 * 三条纪律：
 *   - 不申请权限。权限只能由用户点出来（编码页底部的按钮），浏览器不允许
 *     页面加载时偷偷问。
 *   - 不写数据。提醒全是从 events 读出来的，账本一个字不动。
 *   - 不重复弹。同一批逾期只报一次，集合变了才报下一次；喝水受 remind.every
 *     的间隔管着。骚扰是提醒的头号死因。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U = null;
  var DAY = 86400000;

  var lastCycleSig = '';   /* 上次报过的逾期集合，没变就不重复弹 */
  var lastCycleAt = 0;
  var lastWaterAt = 0;
  var lastCheck = { cycle: 0, water: 0, night: 0 };
  var lastNightNotify = {};   /* key 带夜维度，跨夜不串 */
  var MUTE_KEY = 'helperbox.reminder.mute.v1';
  var SKIP_KEY = 'helperbox.reminder.skip.v1';
  var memorySkips = {};

  /* 静音和暂时跳过都是当前档案的选择，不能让同一浏览器里的另一个档案继承。 */
  function scopedKey(base) {
    var dataKey = App.Accounts && App.Accounts.storageKey
      ? App.Accounts.storageKey()
      : (global.HELPERBOX_STORAGE_KEY || 'helperbox.v1');
    return base + '.' + dataKey;
  }
  function readMap(key) {
    try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function writeMap(key, map) {
    try { localStorage.setItem(key, JSON.stringify(map)); } catch (e) {}
  }
  function readMutes() { return readMap(scopedKey(MUTE_KEY)); }
  function writeMutes(map) { writeMap(scopedKey(MUTE_KEY), map); }
  function muteToday(toolId) {
    var map = readMutes();
    map['water:' + toolId] = localDay(new Date());
    writeMutes(map);
    lastWaterAt = Date.now();
  }
  function isMutedToday(toolId) {
    return readMutes()['water:' + toolId] === localDay(new Date());
  }
  function unmuteToday(toolId) {
    var map = readMutes();
    delete map['water:' + toolId];
    writeMutes(map);
    lastWaterAt = 0;
  }
  function skipWater(toolId) {
    var id = toolId || 'all';
    var until = Date.now() + 60 * 60000;
    memorySkips[id] = until;
    var map = readMap(scopedKey(SKIP_KEY));
    map['water:' + id] = until;
    writeMap(scopedKey(SKIP_KEY), map);
    lastWaterAt = Date.now();
  }
  function unskipWater(toolId) {
    var id = toolId || 'all';
    delete memorySkips[id];
    var map = readMap(scopedKey(SKIP_KEY));
    delete map['water:' + id];
    writeMap(scopedKey(SKIP_KEY), map);
    lastWaterAt = 0;
  }
  function skipUntil(id) {
    var until = Number(memorySkips[id]) || Number(readMap(scopedKey(SKIP_KEY))['water:' + id]) || 0;
    return until > Date.now();
  }
  function shouldSkipWaterNow(toolId) {
    if (!toolId || toolId === 'all') return skipUntil('all');
    return skipUntil('all') || skipUntil(toolId);
  }

  /* 睡眠与喝水共用本地静音/跳过存储，但 key 前缀分开，避免互相影响。 */
  function muteSleepToday(toolId) {
    var map = readMutes();
    map['sleep:' + (toolId || 'all')] = localDay(new Date());
    writeMutes(map);
  }
  function isSleepMutedToday(toolId) {
    return readMutes()['sleep:' + toolId] === localDay(new Date()) ||
      readMutes()['sleep:all'] === localDay(new Date());
  }
  function skipSleep(toolId) {
    var id = toolId || 'all';
    var map = readMap(scopedKey(SKIP_KEY));
    map['sleep:' + id] = Date.now() + 12 * 3600000;
    writeMap(scopedKey(SKIP_KEY), map);
  }
  function shouldSkipSleepNow(toolId) {
    var until = Number(readMap(scopedKey(SKIP_KEY))['sleep:' + toolId]) || 0;
    return until > Date.now();
  }

  function startOfDay(d) {
    var x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  }

  /** 这个对象最近一次「做过了」是哪天；从没做过返回 null */
  function lastCareAt(entityId) {
    var last = null;
    App.Store.entityEvents(entityId).forEach(function (e) {
      if (e.kind !== 'care') return;
      var t = new Date(e.startedAt);
      if (!last || t > last) last = t;
    });
    return last;
  }

  /**
   * 已经到点（或超期）的周期对象。
   * 只看做过一次以上的对象——从没做过的还没建立节奏，不打扰。
   * 和 cycle.js 的 stateOf 用同一把尺子（同一天 00:00 起算），两边不会各说各话。
   */
  function overdue() {
    var out = [];
    var now = new Date();
    App.Store.tools('cycle').forEach(function (t) {
      var p = t.params || {};
      var cycle = Number(p.cycleDays) || 7;
      App.Store.entitiesByTool(t.id).forEach(function (en) {
        var last = lastCareAt(en.id);
        if (!last) return;
        var days = Math.floor((startOfDay(now) - startOfDay(last)) / DAY);
        if (days >= cycle) {
          out.push({ tool: t, entity: en, over: days - cycle });
        }
      });
    });
    return out;
  }

  /** @returns 真的弹出去了没有 */
  function checkCycle(force) {
    if (!App.UI) return false;
    var now = Date.now();
    if (!force && now - lastCheck.cycle < 10 * 60000) return false;
    lastCheck.cycle = now;

    var list = overdue();
    if (!list.length) { lastCycleSig = ''; return false; }

    /* 同一批逾期只报一次。做过一件、又添一件新逾期，集合变了才再报。 */
    var sig = list.map(function (x) { return x.tool.id + ':' + x.entity.id; }).join(',');
    if (sig === lastCycleSig && !force) return false;

    var head = list[0];
    var action = (head.tool.params || {}).action || '做';
    var title = (head.tool.emoji || '') + ' 该' + action + '了：' + head.entity.title;
    var body = head.over > 0
      ? '已经超期 ' + head.over + ' 天'
      : '今天到期';
    if (list.length > 1) body += ' · 另外还有 ' + (list.length - 1) + ' 件到点';

    if (App.UI.notify(title, { body: body, tag: 'cycle' })) {
      lastCycleSig = sig;
      lastCycleAt = now;
      return true;
    }
    return false;
  }

  /** 目标工具当前进度；喝水的 current/goal/unit 与首页、工具页同源于 fluidDay。 */
  function goalStatus(t, now) {
    var p = (t && t.params) || {};
    var at = now instanceof Date ? now : new Date(now || Date.now());
    var isWater = p.mlPerUnit != null;
    var day = App.Store.metricDaySum(t.id, at);
    var goal = isWater && App.Nutrition && App.Nutrition.waterGoalMl
      ? App.Nutrition.waterGoalMl(t)
      : App.Store.targetOf(t, Number(p.target) || 0);
    var fluid = isWater && App.Intake ? App.Intake.fluidDay(t, at) : null;
    var current = fluid ? fluid.totalMl : day.value;
    var unit = fluid ? 'ml' : (p.unit || '');
    return {
      isWater: isWater, day: day, goal: goal, current: current, unit: unit, fluid: fluid,
      left: Math.round((goal - current) * 10) / 10
    };
  }

  /**
   * 目标差额提醒。只认带 params.remind 的目标型工具：
   * 要开提醒，给工具表里那一行加 remind 就行，这里不写死任何一个工具名。
   */
  function checkWater(force) {
    if (!App.UI) return false;
    /* 熬夜模式的清单里没有 water：夜里不催喝水。 */
    if (!allowed('water')) return false;
    var now = new Date();
    var hour = now.getHours() + now.getMinutes() / 60;
    var fired = false;

    App.Store.tools('metric').forEach(function (t) {
      var p = t.params || {};
      var r = p.remind;
      if (!r || p.mode !== 'goal' || p.target == null) return;
      if (isMutedToday(t.id) || shouldSkipWaterNow(t.id)) return;

      var from = r.from == null ? 9 : Number(r.from);
      var to = r.to == null ? 21 : Number(r.to);
      if (hour < from || hour >= to) return;

      var every = (Number(r.every) || 90) * 60000;
      if (!force && Date.now() - lastWaterAt < every) return;

      var status = goalStatus(t, now);
      var goal = status.goal, fluid = status.fluid, current = status.current;
      var left = status.left;
      if (left <= 0) return;               /* 达标就不喊了 */

      var unit = status.unit;
      /* 每小时该补多少：向上取整；喝水按 ml，其它目标仍按原单位。 */
      var hoursLeft = Math.max(1, Math.ceil(to - hour));
      var per = Math.ceil(left / hoursLeft);
      var ok = App.UI.notify(t.name + '还差 ' + left + unit, {
        body: '今天目标 ' + goal + unit + '，现在 ' + current + unit +
              (fluid ? '（白水 ' + fluid.ownMl + 'ml · 咖啡 ' + fluid.coffeeMl +
                'ml · 饮料 ' + (fluid.beverageMl || 0) + 'ml）' : '') +
              '。到 ' + to + ' 点前每小时补 ' + per + unit + '就来得及。',
        tag: 'metric-' + t.id
      });
      if (ok) { lastWaterAt = Date.now(); fired = true; }
    });
    return fired;
  }

  function toolByName(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  var lastSleepNotify = {};
  function hhmmToMinutes(s, fallback) {
    var m = /^(\d{2}):(\d{2})$/.exec(String(s || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
  }

  /** 睡眠提醒默认关闭；每个工具每个类型每天最多弹一次。 */
  function checkSleep(force) {
    if (!App.UI || !App.Sleep) return false;
    /* 普通模式的睡眠提醒在熬夜模式下让位给「该收了」，清单里没有 sleep 就不响。 */
    if (!allowed('sleep')) return false;
    var now = new Date();
    var minute = now.getHours() * 60 + now.getMinutes();
    var day = localDay(now);
    var fired = false;
    App.Store.tools('metric').forEach(function (t) {
      if (t.name !== '睡眠') return;
      var r = t.params && t.params.sleepRemind;
      if (!r || !r.enabled || isSleepMutedToday(t.id) || shouldSkipSleepNow(t.id)) return;
      var evening = hhmmToMinutes(r.evening, 22 * 60 + 30);
      var morning = hhmmToMinutes(r.morning, 9 * 60);
      var type = null, title = '', body = '';
      if (minute >= evening && minute < evening + 60) {
        type = 'evening';
        title = '🌙 准备收尾，给睡眠留一点时间';
        body = '可以放下手头的事了；明早醒来再记录时长和精神状态。';
      } else if (minute >= morning && minute < morning + 120) {
        var last = App.Sleep.summarize(t, { days: 2 }).last;
        var expectedKey = App.Sleep.dateKey(new Date(now.getTime() - DAY));
        if (!last || last.key < expectedKey) {
          type = 'morning';
          title = '🌙 昨晚睡得怎么样？';
          body = '只记一个小时数也可以；如需计算效率，再补入睡、醒来和夜间清醒。';
        }
      }
      if (!type) return;
      var sig = t.id + ':' + type + ':' + day;
      if (!force && lastSleepNotify[sig]) return;
      if (App.UI.notify(title, { body: body, tag: 'sleep-' + type + '-' + t.id })) {
        lastSleepNotify[sig] = true;
        fired = true;
      }
    });
    return fired;
  }

  function localDay(d) {
    var x = d ? new Date(d) : new Date();
    /* 日切点统一走 Store；Store 不在时（单文件测试）退回自然日。 */
    if (App.Store && App.Store.dayKey) return App.Store.dayKey(x);
    return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
  }

  /* ───────────────── 夜间三条（P6）：清单驱动 ───────────────── */

  /**
   * 这个提醒在当前模式要不要响。
   *
   * 判据只有一份：profile.reminders。普通模式 ['water','focus','sleep']，
   * 熬夜模式 ['coffeeCutoff','bedtime','nap']——所以夜里不催喝水，
   * 白天也不会冒出「该收了」。没装 Modes 的单文件测试里放行，保持旧行为。
   */
  function allowed(id) {
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    var list = p && p.reminders;
    if (!list || !list.length) return true;
    return list.indexOf(id) >= 0;
  }

  function hhmm(d) {
    var x = d instanceof Date ? d : new Date(d);
    return (x.getHours() < 10 ? '0' : '') + x.getHours() + ':' +
      (x.getMinutes() < 10 ? '0' : '') + x.getMinutes();
  }

  /** 当前模式的夜晚窗口起点小时；没有 Modes 时按 22 点。 */
  function nightStartHour() {
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    return p && p.nightStartHour != null ? p.nightStartHour : 22;
  }

  /**
   * 这一夜「该睡了」的时点。
   *
   * 优先基线作息的 bedTime；没有就退到「入夜 + 3 小时」。
   * 用「窗起 + 偏移」算，不拼当天 23:30——跨午夜时直接加小时会把
   * 凌晨 1 点算成次日 23:30，提醒就永远不响。
   */
  function bedAtForNight(nightKey) {
    var d = App.Night.data;
    var win = d.windowOf(nightKey);
    var startH = nightStartHour();
    var raw = null;
    try {
      var p = App.Auth && App.Auth.getProfile ? App.Auth.getProfile() : null;
      var s = p && ((p.baseline && p.baseline.schedule) || p.sleep);
      raw = s && s.bedTime;
    } catch (e) { raw = null; }

    var m = /^(\d{1,2}):(\d{2})$/.exec(String(raw || ''));
    var offsetMin = 180;                          /* 没基线：入夜 3 小时后 */
    if (m) {
      offsetMin = Number(m[1]) * 60 + Number(m[2]) - startH * 60;
      if (offsetMin < 0) offsetMin += 24 * 60;    /* 凌晨入睡点 → 挪到次日 */
    }
    return new Date(win.start.getTime() + offsetMin * 60000);
  }

  function nightSig(part, id) {
    return 'night:' + part + ':' + id;
  }

  /**
   * 熬夜模式的三条。只在夜晚窗口内、且清单里含这一条时才可能响。
   * 三个都是只读：不写事件、不碰账本。
   */
  function checkNight() {
    if (!App.UI || !App.Night || !App.Night.data) return false;
    if (!App.Modes || !App.Modes.isNight || !App.Modes.isNight()) return false;

    var d = App.Night.data;
    var now = new Date();
    var key = d.nightKeyOf(now);
    if (!key) return false;                 /* 白天（窗口外）不查，免得用昨晚的账喊人 */

    var fired = false;

    /* 1. 咖啡截止：体内还有 ≥50mg 就提醒一次，告诉它什么时候才降到参考线。 */
    if (allowed('coffeeCutoff') && App.Nutrition && App.Nutrition.coffeeResidual) {
      var c = null;
      try { c = App.Nutrition.coffeeResidual(d.nightEvents(key), now, null); } catch (e) { c = null; }
      var sigC = nightSig('coffee', key);
      if (c && c.nowMg >= 50 && !lastNightNotify[sigC]) {
        var bodyC = c.belowAt
          ? '预计 ' + hhmm(c.belowAt) + ' 才降到 50mg 以下。这之前再喝，会把入睡往后推。'
          : '睡前再补一杯，会让入睡更晚。';
        if (App.UI.notify('☕ 咖啡因还剩 ' + Math.round(c.nowMg) + 'mg', {
          body: bodyC, tag: 'night-coffee'
        })) { lastNightNotify[sigC] = true; fired = true; }
      }
    }

    /* 2. 该睡了：过了这一夜的建议入睡点，提醒一次。 */
    if (allowed('bedtime')) {
      var sigB = nightSig('bed', key);
      var at = bedAtForNight(key);
      if (now >= at && !lastNightNotify[sigB]) {
        var leftH = Math.round((d.windowOf(key).end - now) / 3600000 * 10) / 10;
        var bodyB = leftH > 0
          ? '现在躺下，到天亮还有 ' + leftH + ' 小时。手上的事明天还在。'
          : '天快亮了。能睡就睡一会儿，哪怕一个周期。';
        if (App.UI.notify('🌙 该收了', { body: bodyB, tag: 'night-bed' })) {
          lastNightNotify[sigB] = true; fired = true;
        }
      }
    }

    /* 3. 该补觉：排的补觉到点了，提醒一次（每条计划只响一次）。 */
    if (allowed('nap')) {
      var nap = d.pendingNap();
      if (nap && nap.extra && nap.extra.targetAt) {
        var target = new Date(nap.extra.targetAt);
        var sigN = nightSig('nap', nap.id);
        if (!isNaN(target.getTime()) && now >= target && !lastNightNotify[sigN]) {
          var mins = Number(nap.extra.minutes) || 0;
          var doneAt = new Date(target.getTime() + mins * 60000);
          if (App.UI.notify('😴 排的补觉到点了', {
            body: '你排了 ' + mins + ' 分钟补觉，现在躺下正好 ' + hhmm(doneAt) + ' 起来。',
            tag: 'night-nap'
          })) { lastNightNotify[sigN] = true; fired = true; }
        }
      }
    }

    return fired;
  }

  function collect() {
    var out = [];
    var today = localDay(new Date());
    var todayMs = startOfDay(new Date());

    App.Store.tools('state').forEach(function (tool) {
      App.Store.entitiesByTool(tool.id).forEach(function (en) {
        var due = en.meta && en.meta.dueDate;
        if (!due || en.status === 'done' || en.archived) return;
        var diff = Math.round((new Date(due + 'T00:00:00').getTime() - todayMs) / DAY);
        if (diff > 0) return;
        out.push({
          icon: diff < 0 ? '⚠️' : '✅',
          title: (diff < 0 ? '已逾期：' : '今天到期：') + en.title,
          sub: diff < 0 ? '逾期 ' + Math.abs(diff) + ' 天 · ' + (tool.name || '清单') : '今天需要处理 · ' + (tool.name || '清单'),
          severity: diff < 0 ? 0 : 1,
          view: 'state', toolId: tool.id, entityId: en.id
        });
      });
    });

    overdue().forEach(function (x) {
      var action = (x.tool.params || {}).action || '做';
      out.push({
        icon: x.tool.emoji || '🌿',
        title: x.tool.name + '该' + action + '了：' + x.entity.title,
        sub: x.over > 0 ? '已经超期 ' + x.over + ' 天' : '今天到期',
        severity: 2, view: 'cycle', toolId: x.tool.id
      });
    });

    App.Store.tools('metric').forEach(function (t) {
      var p = t.params || {};
      if (p.mode === 'goal' && p.target != null && p.remind && allowed('water')) {
        if (isMutedToday(t.id) || shouldSkipWaterNow(t.id)) return;
        var status = goalStatus(t, new Date());
        var goal = status.goal, fluid = status.fluid, current = status.current;
        if (current < goal) {
          var unit = status.unit;
          var left = status.left;
          out.push({
            icon: t.emoji || '💧',
            title: t.name + '还差 ' + left + unit,
            sub: fluid
              ? '今天总量 ' + current + ' / ' + goal + ' ml（白水 ' + fluid.ownMl +
                ' · 咖啡 ' + fluid.coffeeMl + ' · 饮料 ' + (fluid.beverageMl || 0) + 'ml）'
              : '今天 ' + current + ' / ' + goal + ' ' + unit,
            severity: 3, view: 'metric', toolId: t.id
          });
        }
      }
      if (p.mode === 'sum' && t.name === '卡路里') {
        var c = App.Store.metricDaySum(t.id, new Date());
        if (!c.count) out.push({
          icon: '🍚', title: '今天还没记吃了什么', sub: '记一餐就能看到今天的热量与营养',
          severity: 4, view: 'metric', toolId: t.id
        });
      }
      if (t.name === '睡眠' && p.sleepRemind && p.sleepRemind.enabled && App.Sleep &&
          allowed('sleep') && !isSleepMutedToday(t.id) && !shouldSkipSleepNow(t.id)) {
        var sleepSummary = App.Sleep.summarize(t, { days: 2 });
        var expectedNight = App.Sleep.dateKey(new Date(Date.now() - DAY));
        if (!sleepSummary.last || sleepSummary.last.key < expectedNight) {
          out.push({
            icon: '🌙', title: '昨晚睡眠还没记', sub: '只记小时也可以；完整日记在工具内展开',
            severity: 4, view: 'metric', toolId: t.id
          });
        }
      }
    });

    /* 人脉提醒：生日、重要日期、久未联系。开关在「我的 · 人脉提醒」。 */
    if (App.People && App.People.reminderItems) {
      try {
        App.People.reminderItems().forEach(function (x) { out.push(x); });
      } catch (e) { /* 人物数据异常时不拖垮其他提醒 */ }
    }

    out.sort(function (a, b) { return a.severity - b.severity; });
    return out;
  }

  function openCenter() {
    if (!U) U = App.UI;
    var list = collect();
    var rows = list.length ? list.map(function (x, i) {
      return '<button class="nx-reminder-row" data-urgent="' + (x.severity === 0) + '" data-reminder-view="' + x.view + '" data-reminder-tool="' + (x.toolId || '') + '" data-reminder-person="' + (x.personId || '') + '" data-reminder-i="' + i + '">' +
        '<span class="nx-reminder-icon">' + x.icon + '</span><span class="nx-reminder-main"><b>' + App.UI.esc(x.title) + '</b><small>' + App.UI.esc(x.sub) + '</small></span><em>→</em></button>';
    }).join('') : '<div class="nx-reminder-empty"><span>🌟</span><b>今天需要看的事情都处理完了</b><p>可以去回顾页看看这周的变化。</p></div>';
    U.openModal('<div class="nx-reminder"><div class="nx-reminder-head"><div><span class="nx-eyebrow">REMINDERS</span><h2>今天还有 ' + list.length + ' 件小事</h2><p>待办、目标、养护和记录缺口都收在这里。</p></div><button class="nx-btn ghost" data-reminder-review>看本周回顾</button></div><div class="nx-reminder-list">' + rows + '</div></div>', function (root) {
      root.addEventListener('click', function (e) {
        if (e.target.closest('[data-reminder-review]')) { U.closeModal(); App.go('review'); return; }
        var b = e.target.closest('[data-reminder-view]');
        if (!b) return;
        var view = b.getAttribute('data-reminder-view');
        var toolId = b.getAttribute('data-reminder-tool');
        var personId = b.getAttribute('data-reminder-person');
        U.closeModal();
        if (personId && App.Person) { App.Person.open(personId); return; }
        if (toolId) App.Store.setActiveTool(view === 'pomodoro' ? 'timer' : view, toolId);
        App.go(view);
      });
    });
  }
  function bind() {
    U = App.UI;
    /* 打开页面：先让界面跑起来，五秒后再查，别和首屏渲染抢。
       权限还没给的话 notify 返回 false，签名不记，下次接着问——
       用户一点开编码页的按钮，提醒立刻就活。 */
    setTimeout(function () { checkCycle(true); }, 5000);
    setTimeout(function () { checkWater(true); }, 8000);
    setTimeout(function () { checkSleep(false); }, 10000);
    setTimeout(function () { checkNight(); }, 12000);

    /* 周期每半小时复核一次（签名没变就不会再弹）；目标差额每 15 分钟看一眼 */
    setInterval(function () { checkCycle(); }, 30 * 60000);
    setInterval(function () { checkWater(); }, 15 * 60000);
    setInterval(function () { checkSleep(false); }, 30 * 60000);
    setInterval(function () { checkNight(); }, 15 * 60000);

    /* 记了新东西就重算：刚达标就该立刻闭嘴，刚到点也该立刻响。
       改了提醒参数（开始/结束/间隔）也立刻按新参数复算，不用重开软件。 */
    App.Store.on(function (type) {
      if (type !== 'events' && type !== 'entities' && type !== 'tools') return;
      checkWater();
      checkCycle();
      checkNight();
    });
  }

  App.Reminder = {
    init: bind,
    overdue: overdue,
    checkCycle: checkCycle,
    checkWater: checkWater,
    goalStatus: goalStatus,
    checkSleep: checkSleep,
    checkNight: checkNight,
    collect: collect,
    count: function () { return collect().length; },
    openCenter: openCenter,
    muteToday: muteToday,
    unmuteToday: unmuteToday,
    isMutedToday: isMutedToday,
    skipWater: skipWater,
    unskipWater: unskipWater,
    shouldSkipWaterNow: shouldSkipWaterNow,
    muteSleepToday: muteSleepToday,
    isSleepMutedToday: isSleepMutedToday,
    skipSleep: skipSleep,
    shouldSkipSleepNow: shouldSkipSleepNow
  };
})(window);


