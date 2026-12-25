/**
 * home.js —— 今夜页。
 *
 * 版式照 docs/design/熬夜模式-视觉/06-今夜-B4-同源.html，数据全是真的。
 * 稿上的时刻、数字一个都不搬：全由 nightStartHour / dawnHour 和 events 现算。
 *
 * 六块，自上而下：Hero · 四指标 · 左栏（时间轴/记录/推进）· 右栏（咖啡因/精力/补觉）
 *                · 睡眠债七夜 · 页脚
 *
 * 白天打开也渲染，但窗口外的时刻不画，「现在」线不出现，Hero 改口径。
 * 不做「模拟时间」——没到夜里就假装在夜里，是自欺。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;
  var bound = false;

  function D() { return App.Night && App.Night.data; }
  function S() { return App.Store; }

  /* ─────────────────── 取值 ─────────────────── */

  function toolByName(name) {
    if (!S() || !S().tools) return null;
    var list = S().tools() || [];
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function settings() { return (S() && S().getSettings && S().getSettings()) || {}; }

  function hhmm(d) {
    var x = d instanceof Date ? d : new Date(d);
    return (x.getHours() < 10 ? '0' : '') + x.getHours() + ':' + (x.getMinutes() < 10 ? '0' : '') + x.getMinutes();
  }

  function mmdd(key) { return key.slice(5, 7) + '-' + key.slice(8, 10); }

  /** 「7h48」两段式，Hero 的三个大数字都用它 */
  function durParts(minutes) {
    var m = Math.max(0, Math.round(minutes));
    return { h: Math.floor(m / 60), m: m % 60 };
  }

  function durBig(minutes) {
    var p = durParts(minutes);
    if (!p.h) return p.m + '<small>min</small>';
    return p.h + '<small>h</small>' + (p.m ? (p.m < 10 ? '0' : '') + p.m : '');
  }

  /* ─────────────────── 汇总 ─────────────────── */

  function collect() {
    var d = D();
    var now = new Date();
    var key = d.nightKeyOf(now);
    var inNight = !!key;
    if (!key) key = d.recentNightKeys(1)[0];       /* 白天：显示刚过去的这一夜 */
    var win = d.windowOf(key);
    var evs = d.nightEvents(key);

    var spanMin = (win.end - win.start) / 60000;

    /* 今晚投入：当夜算进时长的那些条目 */
    var focusMin = 0;
    evs.forEach(function (e) {
      if (S().kindCounts(e.kind)) focusMin += (Number(e.durationS) || 0) / 60;
    });

    var toDawnMin = inNight ? (win.end - now) / 60000 : null;

    /* 咖啡因：拿当夜事件喂模型 */
    var coffee = null;
    if (App.Nutrition && App.Nutrition.coffeeResidual) {
      try { coffee = App.Nutrition.coffeeResidual(evs, now, null); } catch (err) { coffee = null; }
    }

    var lastMind = d.lastAlertness();
    var nap = d.pendingNap();
    var debt = d.rollingDebt();
    var idx = d.nightIndex(7);
    var review = d.nightReviewOf(key);

    /* 七夜柱：把 summarize 的逐夜缺口摊成柱 */
    var bars = sevenNights(debt);

    return {
      now: now, key: key, inNight: inNight, win: win, evs: evs,
      spanMin: spanMin, focusMin: focusMin, toDawnMin: toDawnMin,
      coffee: coffee, lastMind: lastMind, nap: nap, debt: debt,
      idx: idx, review: review, bars: bars
    };
  }

  function sevenNights(debt) {
    var d = D();
    var tool = toolByName('睡眠');
    var keys = d.recentNightKeys(7);
    var byKey = {};
    if (tool && App.Sleep && App.Sleep.summarize) {
      var sum = App.Sleep.summarize(tool, { days: 14 });
      (sum.nights || []).forEach(function (n) { byKey[n.key] = n; });
    }
    var goal = debt.goal || 8;
    var out = keys.map(function (k) {
      var n = byKey[k];
      var gap = n && n.hours != null ? Math.max(0, goal - n.hours) : null;
      return { key: k, gap: gap, over: gap != null && gap >= 2 };
    });
    var maxGap = Math.max(2, out.reduce(function (m, x) { return Math.max(m, x.gap || 0); }, 0));
    out.forEach(function (x) {
      x.pct = x.gap == null ? 0 : Math.round(x.gap / maxGap * 100);
    });
    /* recentNightKeys 是最新在前；柱图要按时间从左往右长，翻过来 */
    out.reverse();
    return { list: out, max: maxGap, goal: goal };
  }

  /* ─────────────────── 片段 ─────────────────── */

  function moonSvg() {
    return '<svg width="62" height="62" viewBox="0 0 62 62">' +
      '<defs><radialGradient id="tn-mg" cx="34%" cy="30%" r="76%">' +
      '<stop offset="0%" stop-color="#FAF7EC"/><stop offset="56%" stop-color="#DCD9EA"/>' +
      '<stop offset="100%" stop-color="#A9A6C4"/></radialGradient>' +
      '<mask id="tn-mm"><rect width="62" height="62" fill="#000"/>' +
      '<circle cx="31" cy="31" r="19" fill="#fff"/><circle cx="14" cy="28" r="18" fill="#000"/></mask></defs>' +
      '<circle cx="31" cy="31" r="19" fill="url(#tn-mg)" mask="url(#tn-mm)"/></svg>';
  }

  function heroHtml(s) {
    var name = settings().nickname || settings().name || '';
    var weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][s.win.start.getDay()];
    var dateText = (s.win.start.getMonth() + 1) + '月' + s.win.start.getDate() + '日 · ' + weekday;
    var idx = s.idx.index;
    if (idx) dateText += ' · 最近 7 夜第 ' + idx + ' 夜';

    var headline = s.inNight
      ? ('这一晚不用硬撑得漂亮' + (name ? '，<span>' + U.esc(name) + '</span>' : ''))
      : ('这一夜已经过去' + (name ? '，<span>' + U.esc(name) + '</span>' : ''));

    var sub;
    if (s.inNight) {
      var p = durParts(s.toDawnMin);
      sub = '离天亮还有 ' + p.h + ' 小时 ' + p.m + ' 分。先看清自己的处境，再决定今晚怎么安排。';
      if (s.coffee && s.coffee.sleepMg != null && s.coffee.sleepAt) {
        sub += '按现在的记录，' + hhmm(s.coffee.sleepAt) + ' 躺下时体内可能还剩 ' + Math.round(s.coffee.sleepMg) + 'mg 左右咖啡因。';
      }
    } else {
      sub = '天已经亮了。这一夜留下了 ' + s.evs.length + ' 条记录，不需要把它们变成一张成绩单。';
      /* 白天的去路：夜里专属的记录写不进这一夜，得说清在哪。
         不伪装成跳转——清醒度 / 补觉在工具箱里没有对应工具。 */
      sub += ' 要记清醒度或排补觉，22:00 之后再来。';
    }

    /* 白天进来是回看：不写新记录，但允许补收昨夜。
     * 收尾按钮白天改文案，避免「要收了」让人以为现在还在夜里。 */
    var closeBtn = s.review
      ? '<button class="btn btn-ghost" data-act="reviewed">已收 · 查看</button>'
      : '<button class="btn btn-warm" data-act="close">' + (s.inNight ? '今夜判断 · 要收了' : '补收这一夜 · 先看判断') + '</button>';

    return '<section class="hero">' +
      '<div class="hero-l">' +
        '<div class="hero-date">' + U.esc(dateText) + '</div>' +
        '<div class="hero-h">' + headline + '</div>' +
        '<div class="hero-p">' + U.esc(sub) + '</div>' +
        '<div class="hero-btns">' +
          '<button class="btn btn-main" data-act="judge">看看今晚怎么安排</button>' +
          '<button class="btn btn-ghost" data-act="note">记下一笔</button>' +
          '<button class="btn btn-ghost" data-act="focus">开始专注</button>' +
          closeBtn +
        '</div>' +
      '</div>' +
      '<div class="hero-r">' +
        '<div class="stat"><b>' + durBig(s.focusMin) + '</b><span>今晚已经投入</span></div>' +
        (s.inNight
          ? '<div class="stat"><b>' + durBig(s.toDawnMin) + '</b><span>离天亮还有</span></div>'
          : '<div class="stat"><b>—</b><span>现在只做回看</span></div>') +
        '<div class="moon">' + moonSvg() + '</div>' +
      '</div>' +
    '</section>';
  }

  function kpiHtml(s) {
    var coffee = s.coffee;
    var mg = coffee ? Math.round(coffee.nowMg) : 0;
    var limit = 400;
    var coffeePct = Math.min(100, Math.round(mg / limit * 100));

    var mind = s.lastMind;
    var level = mind ? (mind.extra && mind.extra.level) : 0;
    var mindPct = level ? level * 20 : 0;

    var nap = s.nap;
    var napMin = nap ? (nap.extra && nap.extra.minutes) || 0 : 0;
    var napPct = nap && nap.extra && nap.extra.doneEventId ? 100 : 0;

    var debtH = s.debt.hours;
    var debtPct = Math.min(100, Math.round(debtH / 8 * 100));

    return '<div class="kpis">' +
      '<article class="kpi k-coffee" role="button" tabindex="0" data-act="coffee" style="cursor:pointer"><div class="kpi-top"><span class="kpi-ico">☕</span>' +
        '<span class="kpi-arrow">' + (coffeePct > 80 ? '!' : '↗') + '</span></div>' +
        '<div class="kpi-label">咖啡因还会陪你多久</div>' +
        '<div class="kpi-val">' + mg + '<small> mg</small></div>' +
        '<div class="track"><i style="width:' + coffeePct + '%"></i></div>' +
        '<div class="kpi-sub">按常见日参考线看，还剩 ' + Math.max(0, limit - mg) + 'mg 余量</div></article>' +

      '<article class="kpi k-mind" role="button" tabindex="0" data-act="open-alert" style="cursor:pointer"><div class="kpi-top"><span class="kpi-ico">🫧</span>' +
        '<span class="kpi-arrow">' + (mind ? hhmm(mind.startedAt) : '未记') + '</span></div>' +
        '<div class="kpi-label">你现在感觉自己有多清醒</div>' +
        '<div class="kpi-val">' + (level || '—') + '<small> / 5</small></div>' +
        '<div class="track tn-alert-track" data-act="open-alert"' +
          ' title="打开清醒度页：曲线、记一次、往前几夜"><i style="width:' + mindPct + '%"></i></div>' +
        '<div class="kpi-sub">' + (level
          ? '最近一次 ' + hhmm(mind.startedAt) + ' · 看曲线 ›'
          : '还没记过 · 去记一次 ›') + '</div></article>' +

      '<article class="kpi k-nap" role="button" tabindex="0" data-act="open-nap" style="cursor:pointer"><div class="kpi-top"><span class="kpi-ico">😴</span>' +
        '<span class="kpi-arrow">' + (nap ? '↗' : '—') + '</span></div>' +
        '<div class="kpi-label">困了以后准备怎么补</div>' +
        '<div class="kpi-val">' + (napMin || '—') + '<small> 分钟</small></div>' +
        '<div class="track"><i style="width:' + napPct + '%"></i></div>' +
        '<div class="kpi-sub">' + (nap
          ? '计划 ' + hhmm(nap.extra.targetAt) + ' 躺下'
          : (s.inNight ? '还没排 · 在右下角排一个' : '白天不排 · 22:00 之后')) + '</div></article>' +

      '<article class="kpi k-debt" role="button" tabindex="0" data-act="debt" style="cursor:pointer"><div class="kpi-top"><span class="kpi-ico">🌙</span>' +
        '<span class="kpi-arrow">↗</span></div>' +
        '<div class="kpi-label">最近的身体欠账</div>' +
        '<div class="kpi-val">' + debtH + '<small> 小时</small></div>' +
        '<div class="track"><i style="width:' + debtPct + '%"></i></div>' +
        '<div class="kpi-sub">不是扣分，只是帮你看清最近几天欠了多少</div></article>' +
    '</div>';
  }

  /* 时间轴：窗口内的事件按时刻落位，上下交错，最多 6 条 */
  function timelineHtml(s) {
    var d = D();
    var total = s.win.end - s.win.start;
    var items = [];
    s.evs.forEach(function (e) {
      var t = new Date(e.startedAt);
      var off = (t - s.win.start) / total;
      if (off < 0 || off > 1) return;
      items.push({ e: e, t: t, left: off * 100, color: colorOf(e), label: labelOf(e), sub: hhmm(t) });
    });
    items.sort(function (a, b) { return a.left - b.left; });
    if (items.length > 8) items = items.slice(-8);

    /* 标签去重。9 小时的轴按宽度能放下 5–6 个标签，
       而真实记录往往挤在入夜后一两个小时（刚坐下连记几笔），硬排就是一团。
       所以：轴上的点全画，标签只给放得下的那些——相邻两个至少隔 LABEL_GAP。
       漏掉的不丢，下方的「今夜记录」一条不少。 */
    var LABEL_GAP = 17;
    var shown = [];
    items.forEach(function (it) {
      it.showLabel = !shown.length || (it.left - shown[shown.length - 1].left) >= LABEL_GAP;
      if (it.showLabel) shown.push(it);
    });

    /* 首尾不越界：贴边的标签改成左/右对齐，不居中出框 */
    shown.forEach(function (it) {
      it.anchor = it.left < 7 ? 'start' : (it.left > 93 ? 'end' : 'mid');
    });

    /* 上下交错，两边各最多两层 */
    var lanes = [
      { dir: 'up', off: 7 }, { dir: 'up', off: 34 },
      { dir: 'down', off: 7 }, { dir: 'down', off: 34 }
    ];
    var lastLeft = [-999, -999, -999, -999];
    var placed = { up: [], down: [] };
    shown.forEach(function (it) {
      var pick = 0;
      for (var i = 0; i < lanes.length; i++) {
        if (it.left - lastLeft[i] >= LABEL_GAP) { pick = i; break; }
      }
      lastLeft[pick] = it.left;
      it.dir = lanes[pick].dir;
      it.off = lanes[pick].off;
      placed[it.dir].push(it);
    });

    var nowLeft = s.inNight ? ((s.now - s.win.start) / total * 100) : null;

    var ticks = '';
    var hours = [];
    for (var h = 0; h <= 9; h++) {
      var at = new Date(s.win.start.getTime() + h * 3600000);
      if (at > s.win.end) break;
      hours.push(at);
    }
    hours.forEach(function (at, i) {
      var pct = (at - s.win.start) / total * 100;
      var cls = i === 0 ? ' first' : (i === hours.length - 1 ? ' last' : '');
      ticks += '<span class="tl-tick' + cls + '" style="left:' + pct.toFixed(2) + '%">' + hhmm(at) + '</span>';
    });

    function evHtml(it) {
      var pos = it.dir === 'up' ? ('bottom:' + it.off + 'px') : ('top:' + it.off + 'px');
      var shift = it.anchor === 'start' ? '0' : (it.anchor === 'end' ? '-100%' : '-50%');
      return '<div class="ev ' + it.dir + '" style="left:' + it.left.toFixed(2) + '%;' + pos +
        ';transform:translateX(' + shift + ')">' +
        '<span class="vl" style="color:' + it.color + '">' + U.esc(it.label) + '</span>' +
        '<span class="lb">' + it.sub + '</span></div>';
    }
    function dotHtml(it) {
      return '<span class="tl-dot" style="left:' + it.left.toFixed(2) + '%;background:' + it.color + '"></span>';
    }

    /* 高度跟着实际用了几个层走：只用了一层就别留两层的位置，
       否则轴上会空出一大块，整页节奏就散了。 */
    var upTwo = placed.up.some(function (x) { return x.off > 20; });
    var downTwo = placed.down.some(function (x) { return x.off > 20; });
    var upH = upTwo ? 74 : 48;
    var downH = downTwo ? 54 : 36;
    var padTop = upH + 10;

    return '<section class="card glow">' +
      '<div class="card-head"><div class="card-t">今夜时间轴</div>' +
        '<div class="card-more">' + hhmm(s.win.start) + ' → ' + hhmm(s.win.end) + '</div></div>' +
      '<div class="card-sub">' + (items.length > shown.length
        ? '记录挂在自己那一小时上；挤在一起时只留点，文字见下方「今夜记录」'
        : '记录挂在自己那一小时上，空的时段也留着') + '</div>' +
      '<div class="tl" style="padding-top:' + padTop + 'px">' +
        '<div class="tl-up" style="height:' + upH + 'px">' + placed.up.map(evHtml).join('') + '</div>' +
        '<div class="tl-axis">' +
          (nowLeft != null ? '<div class="elapsed" style="width:' + nowLeft.toFixed(2) + '%"></div>' : '') +
          (nowLeft != null ? '<div class="tl-now" style="left:' + nowLeft.toFixed(2) + '%;top:-' +
            (upH + 2) + 'px;height:' + (upH + 16) + 'px"></div>' : '') +
          items.map(dotHtml).join('') +
        '</div>' +
        '<div class="tl-down" style="height:' + downH + 'px">' + placed.down.map(evHtml).join('') + '</div>' +
        '<div class="tl-ticks">' + ticks + '</div>' +
      '</div>' +
      '<div class="tl-legend">' +
        '<span><i style="background:#E5BE76"></i>咖啡因</span>' +
        '<span><i style="background:#9C9BE8"></i>清醒度</span>' +
        '<span><i style="background:#74B4E0"></i>喝水</span>' +
        '<span><i style="background:#EF8168"></i>专注</span>' +
        '<span class="lg-hint">' + (items.length ? '空档也留着，不并段' : '这一夜还没有记录') + '</span>' +
      '</div>'
    + '</section>';
  }

  function colorOf(e) {
    if (e.kind === 'alertness') return '#9C9BE8';
    if (e.kind === 'napPlan' || e.kind === 'nightReview') return '#9AD0A0';
    if (e.extra && Number(e.extra.caffeineMg) > 0) return '#E5BE76';
    if (e.toolId && toolByName('喝水') && e.toolId === toolByName('喝水').id) return '#74B4E0';
    if (S().kindCounts(e.kind)) return '#EF8168';
    return '#A6A8C0';
  }

  function labelOf(e) {
    if (e.kind === 'alertness') return '清醒 ' + ((e.extra && e.extra.level) || '?') + '/5';
    if (e.kind === 'nightReview') return '收尾';
    if (e.kind === 'napPlan') return '排补觉 ' + ((e.extra && e.extra.minutes) || 0) + 'min';
    return e.title || '记录';
  }

  function rowsHtml(s) {
    if (!s.evs.length) {
      return '<section class="card"><div class="card-head"><div class="card-t">今夜记录</div></div>' +
        '<div class="card-sub">这一夜还没有记录。左边先记一条，它会出现在这里和时间轴上。</div></section>';
    }
    var rows = s.evs.slice(0, 6).map(function (e) {
      var v = '';
      if (e.kind === 'alertness') v = ((e.extra && e.extra.level) || '') + '<small>/5</small>';
      else if (e.kind === 'napPlan') v = ((e.extra && e.extra.minutes) || '') + '<small>min</small>';
      else if (e.extra && e.extra.value != null) v = e.extra.value + '<small>h</small>';
      else if (e.durationS) v = Math.round(e.durationS / 60) + '<small>min</small>';
      return '<div class="row">' +
        '<span class="t mono">' + hhmm(e.startedAt) + '</span>' +
        '<span class="ico">' + emojiOf(e) + '</span>' +
        '<span class="tx"><b>' + U.esc(e.title || '记录') + '</b></span>' +
        '<span class="v">' + v + '</span></div>';
    }).join('');

    return '<section class="card"><div class="card-head">' +
      '<div class="card-t">今夜记录</div>' +
      '<div class="card-more">共 ' + s.evs.length + ' 条</div></div>' +
      '<div class="card-sub">都归在 ' + mmdd(s.key) + ' 这一夜</div>' +
      '<div class="rows">' + rows + '</div></section>';
  }

  function emojiOf(e) {
    if (e.kind === 'alertness') return '🫧';
    if (e.kind === 'napPlan') return '😴';
    if (e.kind === 'nightReview') return '🌙';
    if (e.extra && Number(e.extra.caffeineMg) > 0) return '☕';
    if (e.toolId && toolByName('喝水') && e.toolId === toolByName('喝水').id) return '💧';
    if (S().kindCounts(e.kind)) return '🍅';
    return '·';
  }

  function todoHtml(s) {
    var todoTool = toolByName('待办');
    var opens = [];
    if (todoTool && S().entitiesByTool) {
      opens = S().entitiesByTool(todoTool.id).filter(function (en) {
        return en.status !== 'done' && !en.archived;
      });
    }
    if (!opens.length) {
      return '<section class="card card--fill"><div class="card-head">' +
        '<div class="card-t">今晚在推进</div></div>' +
        '<div class="card-sub">待办清单是空的。要加一件，去工具箱的待办。</div>' +
        '<div class="alert">夜里只需要一件真正要紧的事。多排几件，往往一件都做不完。</div></section>';
    }
    var rows = opens.slice(0, 3).map(function (en) {
      var mins = en.estMin || en.minutes || '';
      return '<div class="row"><span class="ico">○</span>' +
        '<span class="tx"><b>' + U.esc(en.title || '待办') + '</b></span>' +
        '<span class="v" style="font-size:10.5px;color:var(--muted);font-weight:500">' +
          (mins ? mins + 'min' : '') + '</span>' +
        '<button class="gowork" data-act="focus">交给专注</button></div>';
    }).join('');
    var rest = opens.length - Math.min(3, opens.length);
    return '<section class="card card--fill"><div class="card-head">' +
      '<div class="card-t">今晚在推进</div>' +
      '<div class="card-more">全部待办 ›</div></div>' +
      '<div class="card-sub">挑一件交给专注，做完自动回流到这里</div>' +
      '<div class="rows">' + rows + '</div>' +
      (rest > 0 ? '<div class="rows-foot"><span>还有 <b>' + rest + '</b> 件没排进今夜</span>' +
        '<span class="more" data-act="todo">全部待办 ›</span></div>' : '') +
    '</section>';
  }

  /* 折线：把一串数值画进 w×h 的框，四周留 pad，端点不贴边 */
  function xAt(i, n, w, pad) {
    if (n === 1) return w / 2;
    return pad + (i / (n - 1)) * (w - 2 * pad);
  }
  function yAt(v, maxV, h, pad) {
    var m = maxV || 1;
    var t = Math.max(0, Math.min(1, v / m));
    return (h - pad) - t * (h - 2 * pad);
  }
  function polyline(values, w, h, maxV, pad) {
    if (!values.length) return '';
    pad = pad || 0;
    return values.map(function (v, i) {
      return (i ? 'L' : 'M') + xAt(i, values.length, w, pad).toFixed(1) + ',' +
        yAt(v, maxV, h, pad).toFixed(1);
    }).join(' ');
  }

  function coffeeHtml(s) {
    var c = s.coffee;
    var pts = c && c.curve && c.curve.points ? c.curve.points : [];
    var W = 320, H = 118, PAD = 14;

    if (!pts.length) {
      return '<section class="card glow g-coffee"><div class="card-head">' +
        '<div class="card-t">咖啡因窗口</div><div class="card-more" data-act="coffee">记一杯 ›</div></div>' +
        '<div class="card-sub">这一夜还没有含咖啡因的饮品</div>' +
        '<div class="alert">☕ 没有摄入就没有曲线。喝了再记，这里会长出来。</div></section>';
    }

    var maxV = Math.max(100, c.curve.maxMg);
    var vals = pts.map(function (p) { return p.mg; });
    var PADV = 16;
    var path = polyline(vals, W, H, maxV, PADV);
    var thr = yAt(50, maxV, H, PADV);
    var area = path + ' L' + (W - PADV) + ',' + H + ' L' + PADV + ',' + H + ' Z';

    var nowPct = 0;
    if (s.inNight) nowPct = (s.now - c.curve.start) / (c.curve.end - c.curve.start);
    nowPct = Math.max(0, Math.min(1, nowPct));
    var nowX = PADV + nowPct * (W - 2 * PADV);
    var nowY = yAt(c.nowMg, maxV, H, PADV);

    var belowText = c.belowAt ? hhmm(c.belowAt) : '—';
    var sleepText = c.sleepMg != null ? Math.round(c.sleepMg) + 'mg' : '—';
    /* 没建档时 bedTimeOf 给不出建议入睡点，sleepMg 就是 null。
       这时退一步用排好的补觉时刻，在曲线上找最近的采样点。 */
    if (c.sleepMg == null && s.nap && s.nap.extra && s.nap.extra.targetAt && pts.length) {
      var target = new Date(s.nap.extra.targetAt);
      var best = pts[0], bestD = Infinity;
      pts.forEach(function (p) {
        var dd = Math.abs(p.at - target);
        if (dd < bestD) { bestD = dd; best = p; }
      });
      if (bestD < 45 * 60000) sleepText = Math.round(best.mg) + 'mg';
    }

    return '<section class="card glow g-coffee"><div class="card-head">' +
      '<div class="card-t">咖啡因窗口</div><div class="card-more" data-act="coffee">记一杯 ›</div></div>' +
      '<div class="card-sub">半衰期按 ' + c.halfLifeH + ' 小时算；虚线是 50mg 参考线</div>' +
      '<div class="curve"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
        '<defs><linearGradient id="tn-cg" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#E5BE76" stop-opacity=".34"/>' +
          '<stop offset="100%" stop-color="#E5BE76" stop-opacity="0"/></linearGradient></defs>' +
        '<line x1="0" y1="24" x2="' + W + '" y2="24" stroke="rgba(255,255,255,.045)"/>' +
        '<line x1="0" y1="58" x2="' + W + '" y2="58" stroke="rgba(255,255,255,.045)"/>' +
        '<line x1="0" y1="92" x2="' + W + '" y2="92" stroke="rgba(255,255,255,.045)"/>' +
        '<line x1="0" y1="' + thr.toFixed(1) + '" x2="' + W + '" y2="' + thr.toFixed(1) +
          '" stroke="rgba(255,255,255,.22)" stroke-dasharray="4 4"/>' +
        '<text x="7" y="' + (thr - 6).toFixed(1) + '" fill="#8A8CA8" font-size="8">50mg</text>' +
        '<path d="' + area + '" fill="url(#tn-cg)"/>' +
        '<path d="' + path + '" fill="none" stroke="#E5BE76" stroke-width="1.8" stroke-linecap="round"/>' +
        (s.inNight ? '<line x1="' + nowX.toFixed(1) + '" y1="10" x2="' + nowX.toFixed(1) + '" y2="' + (H - 6) +
          '" stroke="rgba(233,121,95,.34)" stroke-dasharray="3 3"/>' +
          '<circle cx="' + nowX.toFixed(1) + '" cy="' + nowY.toFixed(1) + '" r="3.4" fill="#EF8168"/>' : '') +
      '</svg>' +
      '<div class="curve-foot">' +
        '<div class="cf"><b>' + belowText + '</b><span>降到 50mg 以下</span></div>' +
        '<div class="cf" style="align-items:flex-end"><b>' + sleepText + '</b><span>躺下时残留（估）</span></div>' +
      '</div></div>' +
      '<div class="alert">☕ ' + coffeeHint(c) + '</div></section>';
  }

  function coffeeHint(c) {
    if (!c.doses || !c.doses.length) return '今晚还没有含咖啡因的摄入。';
    if (c.sleepMg != null && c.sleepMg > 100) return '躺下时残留偏高，这一觉的深睡会被压掉一部分。';
    if (c.nowMg > 200) return '现在还在高位，别再加了。';
    return '按现在的节奏，躺下时残留不高，不用为它改计划。';
  }

  function mindHtml(s) {
    var list = s.evs.filter(function (e) { return e.kind === 'alertness'; })
      .sort(function (a, b) { return new Date(a.startedAt) - new Date(b.startedAt); });
    if (!list.length) {
      return '<section class="card glow g-mind"><div class="card-head">' +
        '<div class="card-t">精力曲线</div>' +
        '<div class="card-more" data-act="open-alert">去记一次 ›</div>' +
        '</div>' +
        '<div class="card-sub">还没有自查记录</div>' +
        '<div class="alert">🫧 清醒度页里有整条节律曲线、档位表单和往前几夜。这张卡只报本夜这几次。</div></section>';
    }
    var W = 320, H = 96, PADV = 16;
    var vals = list.map(function (e) { return (e.extra && e.extra.level) || 0; });
    var path = polyline(vals, W, H - 14, 5, PADV);
    var dots = '', labels = '';
    list.forEach(function (e, i) {
      var v = (e.extra && e.extra.level) || 0;
      var x = xAt(i, list.length, W, PADV);
      var y = yAt(v, 5, H - 14, PADV);
      var last = i === list.length - 1;
      dots += last
        ? '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.4" fill="#14151C" stroke="#9C9BE8" stroke-width="2"/>'
        : '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.2" fill="#9C9BE8"/>';
      labels += '<text x="' + x.toFixed(1) + '" y="' + (y - 8).toFixed(1) +
        '" fill="' + (last ? '#B4B3F0' : '#7B7D99') + '" font-size="8" text-anchor="middle">' + v + '</text>' +
        '<text x="' + x.toFixed(1) + '" y="' + (H - 4) + '" fill="#7B7D99" font-size="8" text-anchor="middle">' +
        hhmm(e.startedAt) + '</text>';
    });
    var first = vals[0], lastV = vals[vals.length - 1];
    var delta = lastV - first;

    return '<section class="card glow g-mind"><div class="card-head">' +
      '<div class="card-t">精力曲线</div>' +
      '<div class="card-more" data-act="open-alert">看曲线 ›</div>' +
      '</div>' +
      '<div class="card-sub">这一夜已记 ' + list.length + ' 次，点越往下越困</div>' +
      '<div class="curve"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' +
        '<line x1="0" y1="22" x2="' + W + '" y2="22" stroke="rgba(255,255,255,.045)"/>' +
        '<line x1="0" y1="50" x2="' + W + '" y2="50" stroke="rgba(255,255,255,.045)"/>' +
        '<line x1="0" y1="78" x2="' + W + '" y2="78" stroke="rgba(255,255,255,.045)"/>' +
        (list.length > 1 ? '<path d="' + path + '" fill="none" stroke="#9C9BE8" stroke-width="1.8" stroke-linecap="round"/>' : '') +
        dots + labels +
      '</svg></div>' +
      '<div class="alert">🫧 ' + (delta === 0
        ? '几档之间没变。要是指望它撑到天亮，得提前想别的办法。'
        : '从 ' + first + ' 掉到 ' + lastV + '，掉了 ' + Math.abs(delta) + ' 档。') + '</div></section>';
  }

  function napHtml(s) {
    var nap = s.nap;
    var W = 88, R = 35, C = 2 * Math.PI * R;

    if (!nap) {
      return '<section class="card glow g-nap card--fill"><div class="card-head">' +
        '<div class="card-t">补觉计划</div>' +
        '<div class="card-more" data-act="open-nap">补觉页 ›</div>' +
        '</div>' +
        '<div class="napwrap"><div class="ring">' +
          '<svg width="' + W + '" height="' + W + '">' +
            '<circle cx="44" cy="44" r="' + R + '" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="7"/>' +
          '</svg><div class="ring-txt"><b>—</b><span>未排</span></div></div>' +
          '<div class="naplist">' +
            '<div class="napitem"><span>计划睡</span><b>还没定</b></div>' +
            '<div class="napitem"><span>躺下</span><b>—</b></div>' +
            '<div class="napitem"><span>起来</span><b>—</b></div>' +
          '</div></div>' +
        '<div class="alert nap">😴 一个完整周期 90 分钟。排了它，天亮前你至少还有一段真的睡着。</div></section>';
    }

    var ex = nap.extra || {};
    var minutes = ex.minutes || 0;
    var done = !!ex.doneEventId;
    var pct = done ? 100 : 0;
    var offset = C * (1 - pct / 100);

    return '<section class="card glow g-nap card--fill"><div class="card-head">' +
      '<div class="card-t">补觉计划</div>' +
      (done
        ? '<div class="card-more" data-act="open-nap">再排一个 ›</div>'
        : '<div class="card-more" data-act="open-nap">去打卡 ›</div>') +
      '</div>' +
      '<div class="napwrap"><div class="ring">' +
        '<svg width="' + W + '" height="' + W + '">' +
          '<circle cx="44" cy="44" r="' + R + '" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="7"/>' +
          '<circle cx="44" cy="44" r="' + R + '" fill="none" stroke="#9AD0A0" stroke-width="7" ' +
            'stroke-linecap="round" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"/>' +
        '</svg><div class="ring-txt"><b>' + pct + '<span style="font-size:10px">%</span></b><span>已补</span></div></div>' +
        '<div class="naplist">' +
          '<div class="napitem"><span>计划睡</span><b>' + minutes + ' 分钟</b></div>' +
          '<div class="napitem"><span>躺下</span><b>' + hhmm(ex.targetAt) + '</b></div>' +
          '<div class="napitem"><span>起来</span><b>' + hhmm(ex.endsAt) + '</b></div>' +
        '</div></div>' +
      '<div class="alert nap">😴 ' + (done
        ? '这一觉已经记下了。它会计入睡眠债的清偿。'
        : minutes >= 90 ? '90 分钟刚好一个完整周期，起来不会有宿醉感。' : '不到 90 分钟，容易在深睡里被叫醒。') +
      '</div></section>';
  }

  function debtHtml(s) {
    var b = s.bars;
    var cols = b.list.map(function (x) {
      return '<div class="dcol' + (x.over ? ' over' : '') + '"><i style="--v:' + x.pct + '%"></i></div>';
    }).join('');
    var xs = b.list.map(function (x, i) {
      var cls = i === b.list.length - 1 ? ' class="now"' : '';
      return '<span' + cls + '>' + mmdd(x.key) + '</span>';
    }).join('');    var overCount = b.list.filter(function (x) { return x.over; }).length;
    var cycles = s.debt.hours > 0 ? Math.ceil(s.debt.hours / 1.5) : 0;

    return '<section class="card glow g-debt"><div class="card-head">' +
      '<div class="card-t">最近 7 夜睡眠债</div>' +
      '<div class="card-more" data-act="review">完整回顾 ›</div></div>' +
      '<div class="card-sub">每根柱是一夜的缺口；越过虚线的夜，才算真欠着</div>' +
      '<div class="debt-body"><div class="debt-plot">' +
        '<div class="debt7"><div class="thr"><b>2h 超标线</b></div>' + cols + '</div>' +
        '<div class="debt-x">' + xs + '</div>' +
      '</div><div class="debt-side">' +
        '<div class="ds-big"><b>' + s.debt.hours + '</b><small>h</small><span>滚动未清偿</span></div>' +
        '<div class="ds-row">' +
          '<div class="ds-cell"><b>' + overCount + '<small> / 7</small></b><span>超标夜数</span></div>' +
          '<div class="ds-cell"><b>' + cycles + '<small> 个</small></b><span>周期可回基线</span></div>' +
        '</div>' +
        '<div class="ds-note">' + debtNote(s.debt, overCount) + '</div>' +
      '</div></div></section>';
  }

  function debtNote(debt, overCount) {
    if (!debt.hours) return '最近没有欠着。睡够的那一夜会把之前的一笔勾掉。';
    if (overCount >= 3) return '连着 ' + overCount + ' 夜越线。再熬一夜，补觉就追不上了。';
    if (debt.clearedAt) return '上一处清零点在 ' + mmdd(debt.clearedAt) + '，之后又欠了 ' + debt.hours + ' 小时。';
    return '欠着 ' + debt.hours + ' 小时，要 ' + Math.ceil(debt.hours / 1.5) + ' 个 90 分钟周期才回到基线。';
  }

  /* ─────────────────── 组装 ─────────────────── */

  function html(s) {
    return heroHtml(s) +
      '<section class="tn-zone">' +
        '<div class="tn-zone-head"><span>此刻的你</span>' +
        '<p>这些信息只用来决定今晚怎么过，不是用来考核你。</p></div>' +
        kpiHtml(s) +
      '</section>' +
      '<div class="cols">' +
        '<div class="col">' +
          '<div class="tn-col-head"><span>今晚正在发生</span><p>记录、时间和你仍然放在心上的事</p></div>' +
          timelineHtml(s) + rowsHtml(s) + todoHtml(s) +
        '</div>' +
        '<div class="col">' +
          '<div class="tn-col-head"><span>身体与恢复</span><p>不是命令，只是把代价放到看得见的地方</p></div>' +
          coffeeHtml(s) + mindHtml(s) + napHtml(s) +
        '</div>' +
      '</div>' +
      debtHtml(s) +
      '<div class="foot">同一本账 · 只保存在这台电脑 · 今晚不必表现完美</div>';
  }

  /* ─────────────────── 交互 ─────────────────── */

  function bind(box) {
    if (bound) return;
    bound = true;
    box.addEventListener('keydown', function (ev) {
      if (ev.target.matches('.kpi[data-act]') && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        ev.target.click();
      }
    });
    box.addEventListener('click', function (ev) {
      var el = ev.target.closest('[data-act]');
      if (!el) return;
      var act = el.getAttribute('data-act');
      var d = D();

      if (act === 'judge') { if (App.go) App.go('judge'); return; }
      if (act === 'focus') { if (App.go) App.go('pomodoro'); return; }
      if (act === 'coffee' || act === 'todo') {
        var name = act === 'coffee' ? '咖啡' : '待办';
        var tool = App.Store.tools(null).find(function (t) { return t.name === name; });
        if (tool) App.Hub.openTool(tool);
        else App.go('tools');
        return;
      }
      if (act === 'debt') { App.Night.debt.open(); return; }
      if (act === 'tools') { if (App.go) App.go('tools'); return; }
      if (act === 'review') { if (App.go) App.go('review'); return; }
      if (act === 'note') {
        if (App.go) App.go('review');
        if (App.Review && App.Review.show) App.Review.show('timeline');
        if (App.Timeline && App.Timeline.openAdd) App.Timeline.openAdd(null);
        return;
      }

      /* 清醒度的录入统一收到清醒度页：这里原来是「点进度条的哪个水平位置就记哪一档」，
         手指偏两毫米就换了一个数，而且没有时刻可改、没有曲线、没有历史。
         跟补觉同样的处理——首页只留入口。 */
      if (act === 'open-alert') {
        if (App.Night && App.Night.alertness) App.Night.alertness.open();
        return;
      }

      /* 补觉的录入统一收到补觉页：这里原来用裸 prompt() 问时长和时刻，
         Electron 不支持 window.prompt（本文件收尾那段的注释自己写着），
         桌面里点「排一个」是抛错的。打卡也一样——实际睡了多久必须能填，
         一键「记作已睡」永远按计划分钟写，差额就永远出不来。 */
      if (act === 'open-nap') {
        if (App.Night && App.Night.nap) App.Night.nap.open();
        return;
      }

      if (act === 'close') {
        if (App.Night && App.Night.judge) { App.Night.judge.open(); return; }
        var s = collect();
        /* Electron 不支持 window.prompt，这里一律用站内弹窗。
           白天也能收：收的是刚过去那一夜，key 必须显式带过去。 */
        var label = s.inNight ? '这一夜' : (mmdd(s.key) + ' 那一夜');
        App.UI.openModal(
          '<h2>收掉' + U.esc(label) + '</h2>' +
          '<p class="sub">写一句收尾，可以留空。收完这一夜就封存，之后只读。</p>' +
          '<textarea class="field" id="nx-close-note" rows="3" placeholder="例如：撑到 3 点，咖啡因还在压着。"></textarea>' +
          '<div class="modal-actions">' +
            '<button class="btn ghost" id="nx-close-cancel" type="button">再等等</button>' +
            '<button class="btn primary" id="nx-close-ok" type="button">收下</button>' +
          '</div>',
          function (root) {
            var ta = root.querySelector('#nx-close-note');
            if (ta) ta.focus();
            root.querySelector('#nx-close-cancel').addEventListener('click', function () {
              App.UI.closeModal();
            });
            root.querySelector('#nx-close-ok').addEventListener('click', function () {
              try {
                d.closeNight(ta ? ta.value : '', { debtBefore: s.debt.hours, nightKey: s.key });
                App.UI.closeModal();
                U.toast(s.inNight ? '这一夜收了' : '补收了 ' + mmdd(s.key) + ' 那一夜');
                render();
              } catch (err) { U.toast(err.message); }
            });
          }
        );
        return;
      }

      if (act === 'reviewed') {
        var sv = collect();
        if (sv.review) U.toast('收尾：' + (sv.review.note || '（没写）'));
        return;
      }
    });
  }

  /**
   * 渲染入口。app.js 切到 tonight 时调它。
   * 找不到容器就不做事——普通模式下这个容器也可能在，但没有意义。
   */
  function render() {
    var box = document.getElementById('view-tonight');
    if (!box) return;
    U = U || App.UI;
    if (!U) return;
    var d = D();
    if (!d) return;
    try {
      box.innerHTML = '<div class="tn-root">' + html(collect()) + '</div>';
      bind(box);
    } catch (err) {
      box.innerHTML = '<div class="tn-root"><section class="card">' +
        '<div class="card-t">今夜页渲染出错</div>' +
        '<div class="card-sub">' + U.esc(err.message || String(err)) + '</div>' +
        '</section></div>';
      throw err;
    }
  }

  App.Night = App.Night || {};
  App.Night.render = render;
})(window);
