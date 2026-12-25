/**
 * review.js —— 记账类帮手之一：周回顾。
 *
 * 规则只有一条：这里的每个数字都必须能从 events 算出来。
 * 文案先用模板生成（V1 不接 AI），结论要能追溯到具体的编码和时长。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var el = {};

  function startOfWeek(d) {
    var x = new Date(d);
    x.setHours(0, 0, 0, 0);
    var day = x.getDay();
    x.setDate(x.getDate() - (day === 0 ? 6 : day - 1));
    return x;
  }

  var WEEKDAY = ['一', '二', '三', '四', '五', '六', '日'];

  /** 四周热力图。行 = 周（周一开头），列 = 星期几，格子 = 一天 */
  function heatHTML() {
    var start = startOfWeek(new Date());
    start.setDate(start.getDate() - 21);            /* 四周前的周一 */
    var days = App.Store.dailyActivity(start, 28);

    var head = '<div class="heat-row heat-head">' + WEEKDAY.map(function (w) {
      return '<span class="heat-wd">' + w + '</span>';
    }).join('') + '</div>';

    var rows = '';
    for (var w = 0; w < 4; w++) {
      rows += '<div class="heat-row">' + days.slice(w * 7, w * 7 + 7).map(function (x) {
        var cls = 'heat-cell lv' + x.level + (x.future ? ' future' : '');
        var tip = x.day + (x.count
          ? ' · ' + x.count + ' 条 · ' + U.fmtDur(x.totalS)
          : ' · 没有记录');
        return '<span class="' + cls + '" title="' + U.esc(tip) + '"></span>';
      }).join('') + '</div>';
    }

    var past = 0, hit = 0;
    days.forEach(function (x) { if (!x.future) { past++; if (x.count) hit++; } });
    var legend = '<span class="heat-legend">少' +
      '<i class="heat-cell lv0"></i><i class="heat-cell lv1"></i>' +
      '<i class="heat-cell lv2"></i><i class="heat-cell lv3"></i>' +
      '<i class="heat-cell lv4"></i>多</span>';

    return head + rows +
      '<div class="heat-foot"><span class="heat-cap">四周里 ' + hit + ' / ' + past +
      ' 天有记录，其余是空白</span>' + legend + '</div>';
  }

  var DAY = 86400000;
  function toolByName(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }
  function metricValues(tool, from, to) {
    if (!tool) return [];
    return App.Store.queryEvents({ toolId: tool.id, from: from, to: to }).filter(function (e) {
      return e.extra && typeof e.extra.value === 'number' && isFinite(e.extra.value);
    }).map(function (e) { return e.extra.value; });
  }
  function fmtN(v, d) {
    if (!isFinite(v)) return '—';
    return Number(v).toFixed(d == null ? 0 : d).replace(/\.0+$/, '');
  }
  function goalCard(emoji, label, value, target, detail, targetText) {
    var pct = target > 0 ? Math.max(0, Math.min(100, Math.round(value / target * 100))) : 0;
    return '<article class="rv-goal"><div class="rv-goal-top"><span>' + emoji + '</span><b>' + U.esc(label) + '</b><em>' + pct + '%</em></div><div class="rv-goal-line"><strong>' + detail + '</strong><span>目标 ' + U.esc(targetText === undefined ? target : targetText) + '</span></div><div class="rv-goal-track"><i style="width:' + pct + '%"></i></div></article>';
  }
  function goalReviewHTML(from, to) {
    var profile = App.Auth && App.Auth.getProfile ? App.Auth.getProfile() : null;
    var goals = profile && profile.goals && profile.goals.length ? profile.goals : ['focus', 'todo', 'water'];
    var out = [];
    var elapsedDays = Math.max(1, Math.ceil((to.getTime() - from.getTime()) / DAY));
    goals.forEach(function (id) {
      if (id === 'focus') {
        var timer = toolByName('番茄') || App.Store.activeTool('timer');
        if (!timer) return;
        var p = timer.params || {};
        var targetS = (Number(p.dailyGoal) || 4) * (Number(p.work) || 25) * 5 * 60;
        var totalS = 0;
        App.Store.queryEvents({ from: from, to: to }).forEach(function (e) {
          if ((e.toolId === timer.id || e.kind === 'focus') && App.Store.kindCounts(e.kind)) totalS += Number(e.durationS) || 0;
        });
        out.push(goalCard('🍅', '专注投入', totalS, targetS, U.fmtDur(totalS), U.fmtDur(targetS)));
      } else if (id === 'todo') {
        var done = App.Store.queryEvents({ from: from, to: to }).filter(function (e) { return e.kind === 'itemDone' || e.kind === 'todoDone'; }).length;
        out.push(goalCard('✅', '完成任务', done, 10, done + ' 条', '10 条'));
      } else if (id === 'water') {
        var water = toolByName('喝水');
        if (!water) return;
        var wv = metricValues(water, from, to);
        var wsum = wv.reduce(function (a, b) { return a + b; }, 0);
        var avg = wsum / elapsedDays;
        var wp = water.params || {};
        var waterGoal = App.Store.targetOf(water, 8);
        out.push(goalCard('💧', '日均喝水', avg, waterGoal, fmtN(avg, 1) + (wp.unit || ' 杯'), waterGoal + (wp.unit || ' 杯')));
      } else if (id === 'sleep') {
        var sleep = toolByName('睡眠');
        if (!sleep || !App.Sleep) return;
        var sleepStats = App.Sleep.summarize(sleep, { from: from, to: to });
        var savg = sleepStats.avgHours == null ? 0 : sleepStats.avgHours;
        out.push(goalCard('🌙', '平均睡眠', savg, sleepStats.target.value,
          savg ? fmtN(savg, 1) + ' 小时 · ' + sleepStats.count + ' 晚' : '还没记录',
          fmtN(sleepStats.target.value, 1) + ' 小时'));
      } else if (id === 'read') {
        var read = toolByName('阅读页数');
        if (!read) return;
        var rv = metricValues(read, from, to);
        var rsum = rv.reduce(function (a, b) { return a + b; }, 0);
        out.push(goalCard('📖', '阅读页数', rsum, 30 * elapsedDays, rsum + ' 页', (30 * elapsedDays) + ' 页'));
      } else if (id === 'move') {
        var steps = toolByName('步数');
        if (!steps) return;
        var mv = metricValues(steps, from, to);
        var msum = mv.reduce(function (a, b) { return a + b; }, 0);
        var dailyStepGoal = (App.Activity && App.Activity.goalInfoFor)
          ? App.Activity.goalInfoFor(steps).value
          : (App.Baseline && App.Baseline.stepTarget ? App.Baseline.stepTarget(steps).value : 6000);
        out.push(goalCard('🏃', '累计步数', msum, dailyStepGoal * elapsedDays, fmtN(msum) + ' 步', fmtN(dailyStepGoal * elapsedDays) + ' 步'));
      }
    });
    return out.length ? '<div class="rv-goal-head"><div><span class="hb-eyebrow">按你的档案</span><h3>本周目标进度</h3></div><span>数字只从当前周记录计算</span></div><div class="rv-goal-grid">' + out.join('') + '</div>' : '';
  }
  function render() {
    var now = new Date();
    var thisStart = startOfWeek(now);
    var span = now.getTime() - thisStart.getTime();
    var lastStart = new Date(thisStart.getTime() - 7 * 86400000);
    var lastEnd = new Date(lastStart.getTime() + span);

    // 时间线里的生活事件也算记录，只有计时事件计入投入时长。
    var events = App.Store.queryEvents({ from: thisStart, to: now });
    var activeDays = new Set(events.map(function (e) { return new Date(e.startedAt).toDateString(); })).size;
    var cur = App.Store.rangeStats(thisStart, now);
    var prev = App.Store.rangeStats(lastStart, lastEnd);

    /* 顶部总投入 */
    el.total.innerHTML = U.fmtHours(cur.totalS) + '<small>h</small>';

    var diffH = (cur.totalS - prev.totalS) / 3600;
    var deltaClass = 'flat';
    if (cur.totalS > 0 && prev.totalS > 0 && Math.abs(diffH) >= 0.1) {
      deltaClass = diffH > 0 ? 'up' : 'down';
    }
    el.delta.className = 'rv-delta ' + deltaClass;
    if (cur.totalS === 0) {
      el.delta.textContent = events.length ? '本周已有记录，尚无计时投入' : '本周还没有记录';
    } else if (prev.totalS === 0) {
      el.delta.textContent = '上周同期没有记录，这是第一份周报';
    } else if (Math.abs(diffH) < 0.1) {
      el.delta.textContent = '和上周同期基本持平';
    } else {
      el.delta.textContent = '比上周同期' + (diffH > 0 ? '多' : '少') + ' ' + Math.abs(diffH).toFixed(1) + ' 小时';
    }

    /* 三个数 */
    var avg = cur.dayCount ? cur.totalS / cur.dayCount : 0;
    el.stats.innerHTML =
      '<div class="stat"><b>' + events.length + '</b><span>条记录</span></div>' +
      '<div class="stat"><b>' + activeDays + '</b><span>覆盖天数</span></div>' +
      '<div class="stat"><b>' + U.fmtDur(avg) + '</b><span>计时日均投入</span></div>';
    var statusPct = Math.round(activeDays / 7 * 100);
    if (el.ring) el.ring.style.setProperty('--p', statusPct);
    if (el.ringVal) el.ringVal.textContent = statusPct + '%';

    /* 各科目 */
    var rows = App.Store.statsByCode(thisStart, now)
      .filter(function (r) { return r.totalS > 0; })
      .sort(function (a, b) { return b.totalS - a.totalS; });

    /* 同一周里，清单类勾掉的条数 —— 按编码归并，和投入并排看 */
    var doneByCode = {}, doneTotal = 0;
    events.forEach(function (e) {
      if (e.kind !== 'itemDone' && e.kind !== 'todoDone') return;
      doneByCode[e.code] = (doneByCode[e.code] || 0) + 1;
      doneTotal++;
    });

    if (!rows.length) {
      el.bars.innerHTML = '<p class="muted" style="padding:6px 0 14px;">本周还没有计时投入。</p>';
    } else {
      var max = rows[0].totalS;
      el.bars.innerHTML = rows.map(function (r) {
        var pct = max ? Math.max(3, Math.round(r.totalS / max * 100)) : 0;
        var share = cur.totalS ? Math.round(r.totalS / cur.totalS * 100) : 0;
        var doneN = doneByCode[r.code] || 0;
        return '<div class="bar-row">' +
          '<div class="bar-top">' +
          '<span class="bar-name"><span class="dot" style="background:' + U.esc(r.color) + '"></span>' +
          r.code + ' ' + U.esc(r.label) + '</span>' +
          '<span class="bar-val">' + U.fmtDur(r.totalS) + ' · ' + share + '%' +
          (doneN ? '<i class="bar-done">完成 ' + doneN + '</i>' : '') + '</span>' +
          '</div>' +
          '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + U.esc(r.color) + '"></div></div>' +
          '</div>';
      }).join('');
    }

    /* 最近四周热力图：一格一天，空白的日子自己会显形。
       规格书里「回顾」要回答的是「哪几天是空的」，柱状图只答得出这一周，
       热力图把四周铺开，缺勤和投入一眼分得开。 */
    if (el.heat) el.heat.innerHTML = heatHTML();
    if (el.goals) el.goals.innerHTML = goalReviewHTML(thisStart, now);

    /* 一句话结论（模板生成，不是 AI） */
    if (!cur.totalS) {
      el.insightText.textContent = events.length
        ? '本周有 ' + activeDays + ' 天留下记录，共 ' + events.length + ' 条。' + (doneTotal ? '完成了 ' + doneTotal + ' 条清单任务。' : '')
        : '本周还没有记录。';
    } else {
      var top = rows[0];
      var share = Math.round(top.totalS / cur.totalS * 100);
      var s = '本周共投入 ' + U.fmtHours(cur.totalS) + ' 小时，' +
        top.code + ' ' + top.label + ' 占 ' + share + '%，是最大的一块。';
      if (doneTotal) {
        s += ' 清单里还勾掉了 ' + doneTotal + ' 条。';
      }
      if (activeDays <= 2) {
        s += ' 只有 ' + activeDays + ' 天有记录，其余日子是空的——空白的日子也是信息。';
      } else if (share >= 70) {
        s += ' 高度集中在单一科目上，注意别把别的科目挤没了。';
      } else {
        s += ' 分布在 ' + rows.length + ' 个科目上。';
      }
      el.insightText.textContent = s;
    }
  }

  App.Review = {
    init: function () {
      U = App.UI;
      el.total = document.getElementById('rv-total');
      el.delta = document.getElementById('rv-delta');
      el.stats = document.getElementById('rv-stats');
      el.goals = document.getElementById('rv-goals');
      el.bars = document.getElementById('rv-bars');
      el.heat = document.getElementById('rv-heat');
      el.insightText = document.getElementById('rv-insight-text');
      el.ring = document.getElementById('rv-ring');
      el.ringVal = document.getElementById('rv-ring-val');
      el.seg = document.getElementById('rv-seg');
      var peopleEntry = document.getElementById('rv-people-entry');
      if (peopleEntry) peopleEntry.addEventListener('click', function (e) {
        e.preventDefault();
        App.go('people');
      });
      el.paneReview = document.getElementById('rv-pane-review');
      el.paneTimeline = document.getElementById('rv-pane-timeline');

      App.Store.on(function (type) {
        if (type === 'events' || type === 'codes' || type === 'settings') render();
      });
      if (el.seg) {
        el.seg.addEventListener('click', function (e) {
          var b = e.target.closest('[data-rv-tab]');
          if (b) show(b.getAttribute('data-rv-tab'));
        });
      }
      var toTimeline = document.getElementById('rv-to-timeline');
      if (toTimeline) toTimeline.addEventListener('click', function () { show('timeline'); });

      render();
    },
    render: render,
    show: show
  };

  /** 回顾页内部的两个子页：回顾 / 时间线。时间线的渲染仍由 App.Timeline 负责。 */
  function show(kind) {
    var timeline = kind === 'timeline';
    if (el.paneReview) el.paneReview.hidden = timeline;
    if (el.paneTimeline) el.paneTimeline.hidden = !timeline;
    if (el.seg) {
      [].forEach.call(el.seg.children, function (b) {
        b.classList.toggle('active', b.getAttribute('data-rv-tab') === (timeline ? 'timeline' : 'review'));
      });
    }
    if (timeline && App.Timeline) App.Timeline.render();
  }
})(window);


