/**
 * nap.js —— 补觉（熬夜模式第四个「有自己界面」的工具页）。
 *
 * 这一页只回答三件事：现在该不该躺、躺多久、醒来以后和计划差了多少。
 * 它不替你决定睡不睡，也不冒充夜间睡眠。
 *
 * 三条纪律与 sleeplog / feed / debt 一致：
 *   1. 建议不在这里算：三个候选、推荐哪一根、每条理由全来自
 *      App.Models.nap.advise()。页面只负责把数摆上去——再抄一份阈值，
 *      迟早会和工具页、和 hub 的判定打架。
 *   2. 写盘只走 App.Night.data.planNap / completeNap，不自己拼事件；
 *      读这一夜只走 data.napsOf，不自己扫事件数组。
 *   3. 不确定就不填：没打卡的补觉没有「实际分钟」，差额显示「—」，
 *      不拿计划时长冒充实际。
 *
 * 补觉不进睡眠账：completeNap 写的 sample 带 extra.nap = true，
 * sleep.js 归夜时排除它。这页的「本夜补了什么」是它唯一的展示处。
 *
 * 重画策略照 sleeplog：DOM 只建一次，之后 paint 只改数字和位置。
 * 表单里的时刻输入不跟着重画，否则用户每敲一下都掉焦点。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;

  var key = null;          /* 这一夜（22:00 → 次日 07:00） */
  var atMode = 'now';      /* 'now' 立刻躺 / 'later' 再等一会儿 */
  var laterOffset = 20;    /* 「再等 20 分钟」的偏移，和分段控件写的一致 */
  var formMin = 20;        /* 表单里正在排的时长，默认跟建议走 */
  var flashMsg = '';
  var el = {};
  var bound = false;

  function D() { return App.Night && App.Night.data; }
  function M() { return App.Models && App.Models.nap; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cfg() {
    var n = (App.Modes && App.Modes.NIGHT) || {};
    return { nightStartHour: n.nightStartHour, dawnHour: n.dawnHour };
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmm(min) {
    var m = ((Math.round(min) % 1440) + 1440) % 1440;
    return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
  }
  function hhmmOf(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  /* 某个时刻再往后加几分钟的钟点。打卡后用它在清单里显示「几点醒」。 */
  function hhmmAt(iso, addMin) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    d = new Date(d.getTime() + (Number(addMin) || 0) * 60000);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function mmdd(k) {
    if (!k || k.length < 10) return '';
    return Number(k.slice(5, 7)) + '/' + Number(k.slice(8, 10));
  }
  function parseClock(v) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
    if (!m) return null;
    var h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }

  /* ───────────────────── 这一夜 ───────────────────── */

  /**
   * 页面锚定的夜。白天（14:00）不属于任何一夜，退回「刚过去那一夜」——
   * 下午补的觉是为昨夜欠的债补的，归到那里才查得到。
   */
  function currentKey() {
    var d = D();
    if (!d) return null;
    return d.nightKeyOf(new Date()) || (d.recentNightKeys(1) || [])[0] || null;
  }

  /* 「现在」或「再等 20 分钟」对应的绝对时刻。跨午夜交给 Date 自己进位。 */
  function atDate() {
    var base = new Date();
    return atMode === 'now' ? base : new Date(base.getTime() + laterOffset * 60000);
  }
  function atMin() {
    var d = atDate();
    return d.getHours() * 60 + d.getMinutes();
  }
  function nowMin() {
    var d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }

  /**
   * 时刻（HH:MM）落在哪个绝对时刻。
   *
   * 夜是 key 当天 22:00 → 次日 07:00：22:00 及以后算当天，凌晨顺延到次日。
   * 不这么分，凌晨 05:50 会被排到「今天早上」——一个已经过去八小时的点。
   *
   * 白天（08:00–21:59）不属于任何夜：下午补觉就排在今天下午，
   * 不能顺延成明天下午——那会变成一条永远在未来的计划。
   */
  function toISO(clock) {
    var min = parseClock(clock);
    if (min == null || !key) return null;
    var n = cfg();
    var startHour = n.nightStartHour == null ? 22 : n.nightStartHour;
    var dawnHour = n.dawnHour == null ? 7 : n.dawnHour;
    var y = Number(key.slice(0, 4)), mo = Number(key.slice(5, 7)) - 1, day = Number(key.slice(8, 10));

    if (min >= startHour * 60 || min < dawnHour * 60) {
      var offset = min >= startHour * 60 ? 0 : 1;
      return new Date(y, mo, day + offset, 0, min, 0, 0).toISOString();
    }
    /* 白天：用今天。key 可能是「刚过去那一夜」，今天在它之后。 */
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, min, 0, 0).toISOString();
  }

  /* ───────────────────── 读 ───────────────────── */

  function lastLevel() {
    var d = D();
    if (!d) return null;
    var ev = d.lastAlertness();
    if (!ev || !ev.extra) return null;
    var v = Number(ev.extra.level);
    if (!(v >= 1 && v <= 5)) return null;
    return { level: v, at: ev.startedAt || null };
  }

  function debtOf() {
    var d = D();
    if (!d || !d.rollingDebt) return null;
    try { return d.rollingDebt({ days: 14 }); } catch (e) { return null; }
  }

  /* 建议全走模型层。传进去的只有四件事：现在几点、清醒度、最近少睡了多少、
     夜的边界。想不想睡是界面上的按钮，不是算法该管的事。 */
  function advise() {
    var L = M();
    if (!L) return null;
    var n = cfg();
    var al = lastLevel();
    var debt = debtOf();
    return L.advise({
      now: atDate(),
      alertness: al ? al.level : null,
      debtHours: (debt && debt.hours != null) ? debt.hours : null,
      nightStartHour: n.nightStartHour,
      dawnHour: n.dawnHour
    });
  }

  function plans() {
    var d = D();
    if (!d || !key) return [];
    return d.napsOf(key) || [];
  }

  /* ───────────────────── 画 ───────────────────── */

  function render() {
    var box = document.getElementById('view-nap');
    if (!box) return;
    U = U || App.UI;
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    /* 这页只在熬夜模式有。白天被路由过来就退回工具箱，不留一个空壳。 */
    if (!p || p.id !== 'night') { if (App.go) App.go('tools'); return; }
    if (!M() || !D()) {
      box.innerHTML = '<div class="nx-panel"><p class="np-disclaimer">算法层或账本还没就绪。</p></div>';
      return;
    }
    key = key || currentKey();
    if (!key) {
      box.innerHTML = '<div class="nx-panel"><p class="np-disclaimer">还没到夜里，也没有可回看的夜。</p></div>';
      return;
    }

    box.innerHTML = shellHTML();
    cacheEl(box);
    bindForm();
    paintAll();
  }

  function shellHTML() {
    return '<div class="nx-metric theme-nap">' +

      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy">' +
          '<button class="nx-metric-back" type="button" data-np-back>← 工具箱</button>' +
          '<span class="nx-eyebrow">困的时候，允许自己歇一下</span>' +
          '<h2>今晚困得撑不住，就补一小觉</h2>' +
          '<p>它不是偷懒，也不替代夜间睡眠。根据你现在有多困、离天亮还有多久，给你几个可以选的小睡方案；睡不睡仍由你决定。</p>' +
          '<div class="nx-metric-actions">' +
            '<button type="button" data-np-go="how">怎么选</button>' +
            '<button type="button" data-np-go="recent">看看这几夜</button>' +
          '</div>' +
        '</div>' +

        '<div class="nx-mh-big">' +
          '<b id="np-big">—</b>' +
          '<span id="np-src">更贴合现在的一觉 · 分钟</span>' +
          '<em id="np-end">—</em>' +
          '<div class="nx-mh-track"><i id="np-track" style="width:0%"></i></div>' +
          '<small id="np-sub">—</small>' +
        '</div>' +

        '<div class="nx-mh-quick">' +
          '<span id="np-quick">' + esc(mmdd(key)) + ' 这一夜</span>' +
          '<button type="button" data-np-act="now">现在就试</button>' +
          '<button type="button" data-np-act="later">晚一点再睡</button>' +
        '</div>' +
      '</article>' +

      '<div class="nx-metric-grid">' +

        '<div class="nx-metric-main">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>现在睡多久，天亮前来得及吗</h2>' +
              '<p>从「现在」往右看三种长度，虚线是天亮。会越过去的方案只是睡不完整，不代表你做错了什么。</p></div>' +
              '<div class="nx-panel-tools">' +
                '<span class="np-seg-label">躺下</span>' +
                '<div class="np-seg" id="np-segAt">' +
                  '<button type="button" data-v="now" class="on">现在 ' + esc(hhmm(atMin())) + '</button>' +
                  '<button type="button" data-v="later">再等 ' + laterOffset + ' 分钟</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="np-chart" id="np-chart"></div>' +
            '<div class="np-legend">' +
              '<span><i class="lg-pick"></i>此刻更合适 <b id="np-lgPick">—</b></span>' +
              '<span><i class="lg-off"></i>也可以选 <b id="np-lgOff">—</b></span>' +
              '<span><i class="lg-over"></i>越过了天亮 <b id="np-lgOver">—</b></span>' +
              '<span><i class="lg-dawn"></i>天亮 <b id="np-lgDawn">—</b></span>' +
            '</div>' +
            '<div class="np-read" id="np-read"></div>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>三种小睡，分别适合什么</h2>' +
              '<p>更合适的方案会标出来，但另外两种也保留理由。这里给的是选择，不是命令。</p></div>' +
            '</div>' +
            '<div class="np-cands" id="np-cands"></div>' +
            '<div class="np-read" id="np-note"></div>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>记下打算怎么睡</h2>' +
              '<p>先记打算睡多久、几点躺下；真正醒来后再补实际时长。差多少只是一份记录，不是执行评分。</p></div>' +
            '</div>' +
            '<div class="np-plan">' +
              '<div class="np-form">' +
                '<label class="np-field">' +
                  '<span>睡多久</span>' +
                  '<div class="np-seg" id="np-segMin">' +
                    '<button type="button" data-v="10">10 分钟</button>' +
                    '<button type="button" data-v="20">20 分钟</button>' +
                    '<button type="button" data-v="90">90 分钟</button>' +
                  '</div>' +
                '</label>' +
                '<label class="np-field">' +
                  '<span>几点躺下</span>' +
                  '<div class="np-input">' +
                    '<input id="np-at" type="time">' +
                    '<em id="np-end2">—</em>' +
                  '</div>' +
                '</label>' +
                '<button class="nx-btn solid" type="button" data-np-add style="align-self:flex-start">记到今晚</button>' +
                '<p class="np-hint" id="np-hint"></p>' +
                '<p class="np-flash" id="np-flash"></p>' +
              '</div>' +
              '<div>' +
                '<div class="np-list" id="np-list"></div>' +
                '<p class="np-hint" style="margin-top:8px">醒来后可以再补实际睡了多久。忘了打卡也没关系，第二天仍能补。</p>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<div class="nx-stat-grid cols4" id="np-stats"></div>' +

        '</div>' +

        '<aside class="nx-metric-rail">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head"><div><h3>这次参考了什么</h3>' +
            '<p>缺一条时只会给更保守的参考，不会责问你</p></div></div>' +
            '<div class="np-basis" id="np-basis"></div>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head"><div><h3>本夜补了什么</h3>' +
            '<p>补的次数与真正睡着的分钟</p></div></div>' +
            '<div class="np-basis" id="np-night"></div>' +
          '</section>' +

          '<section class="nx-panel rail-grow" id="np-tips">' +
            '<h3 class="np-h3">补一小觉，是在给今晚留一点余地</h3>' +
            '<p class="nx-nap-kindcopy">能躺就躺，躺不了就闭眼歇一会儿。补觉只能缓一缓当下的困，不会抹掉最近少睡的累计，也不需要靠一次补觉把一切都补回来。</p>' +
            '<details class="nx-sl-why">' +
              '<summary>这些建议是怎么来的</summary>' +
              '<ul class="np-tips">' +
              '<li>三个候选不是随便定的：10 分钟只够闭眼歇一下，20 分钟不进入深睡、醒来没有睡眠惯性，90 分钟走完一个完整周期、恢复更彻底。</li>' +
              '<li>算法只看四件事：现在几点、离天亮还剩多久、最近一次清醒度自评、最近少睡的累计。它不猜你想不想睡——那是界面上的按钮。</li>' +
              '<li>夜里离天亮不到 35 分钟，就给「睡到天亮」这么长；不到 10 分钟，劝你先别躺。白天距睡点不足两小时只给 10 分钟闭眼，因为现在睡下去今晚更难入睡。</li>' +
              '<li>下午三点之后不排长觉，这是唯一一条跟钟点绑死的规则：长觉会把今晚的睡点往后推。</li>' +
              '<li>补觉不进睡眠账。它记的是一段「补的觉」，而睡眠账只认入睡三段那一夜的主记录——否则 20 分钟会被当成整夜睡了几小时，欠账凭空少一大截。</li>' +
              '</ul>' +
            '</details>' +
          '</section>' +

        '</aside>' +
      '</div>' +

      '<p class="np-disclaimer">补觉是临时缓一缓，不能替代夜间睡眠。长期睡不好、白天功能明显受影响，请找医生。数据只存在这台电脑。</p>' +
    '</div>';
  }

  function cacheEl(box) {
    /* 用 data 属性挂 id → 节点，省得每处都 querySelector */
    ['np-big', 'np-src', 'np-end', 'np-track', 'np-sub', 'np-quick',
     'np-chart', 'np-read', 'np-cands', 'np-note', 'np-list', 'np-basis', 'np-night',
     'np-stats', 'np-flash', 'np-hint', 'np-at', 'np-end2', 'np-lgPick', 'np-lgOff',
     'np-lgOver', 'np-lgDawn', 'np-segAt', 'np-segMin', 'np-tips'].forEach(function (id) {
      el[id] = box.querySelector('#' + id);
    });
    el.box = box;
  }

  /* ── 补觉窗口：本页唯一自创图形 ──
     横向是时间（现在 → 天亮），三行是三个候选时长。
     越线那一段画成虚线淡色，直接标出它会睡过天亮。 */
  function paintChart(a) {
    var chart = el['np-chart'];
    if (!chart || !a) return;
    var L = M();
    var cw = chart.clientWidth || 640;
    /* 窄屏缩 viewBox 而不是放大字号：viewBox 撑满后会把 10px 字号又压回去，
       两头都调才能让标签在小屏上真的变大。 */
    var narrow = cw < 620;
    var W = narrow ? 460 : 640;
    var H = 196, LFT = narrow ? 74 : 86, RGT = 18, TOP = 30, BOT = 36;
    var pw = W - LFT - RGT, ph = H - TOP - BOT;

    var nm = atMin();                       /* 现在的相对分钟（可能 > 1440） */
    var dm = nm + a.minutesToDawn;           /* 天亮 */
    var from = nm - 25;
    /* 横轴最多看两个半小时：白天离天亮还有十几个小时，照天亮撑开的话
       三根柱会挤成三根细线，图就没信息量了。天亮不在画面内时，
       那根竖线也不画——画在图外的东西比不画更让人困惑。 */
    var horizon = Math.max(L.CYCLE + 10, Math.min(a.minutesToDawn + 15, 150));
    var to = nm + horizon;
    var showDawn = a.minutesToDawn <= horizon;
    var span = Math.max(1, to - from);
    function X(t) { return LFT + (t - from) / span * pw; }

    var size = narrow ? 10 : 8;

    /* 天亮之后整段压暗：越过去的长度就是「没睡完」的长度 */
    var zone = showDawn
      ? ('<rect class="np-zone" x="' + X(dm).toFixed(1) + '" y="' + TOP + '" width="' +
         Math.max(0, W - RGT - X(dm)).toFixed(1) + '" height="' + ph + '"/>')
      : '';

    /* 时间刻度：每半小时一格。柱端时刻只在「推荐那一根」上标，其余交给坐标轴，
       否则 06:00 会同时出现在柱端和轴上，读起来像两个数。 */
    var ticks = '', step = 30;
    for (var t = Math.ceil(from / step) * step; t <= to; t += step) {
      if (t < nm + 12) continue;                       /* 现在之前没有信息量，只会挤左边标签 */
      if (Math.abs(X(t) - X(nm)) < 12 || Math.abs(X(t) - X(dm)) < 12) continue;
      if (X(t) > W - RGT - 16) continue;               /* 贴右边界的刻度会顶出图外 */
      ticks += '<line class="np-tick" x1="' + X(t).toFixed(1) + '" y1="' + (TOP + ph - 6) +
        '" x2="' + X(t).toFixed(1) + '" y2="' + (TOP + ph) + '"/>';
      ticks += '<text class="np-lab" style="font-size:' + size + 'px" x="' + X(t).toFixed(1) +
        '" y="' + (TOP + ph + 15) + '" text-anchor="middle">' + hhmm(t) + '</text>';
    }

    var nowX = X(nm), dawnX = X(dm);
    var lines =
      (showDawn
        ? ('<line class="np-dawn" x1="' + dawnX.toFixed(1) + '" y1="' + (TOP - 14) +
           '" x2="' + dawnX.toFixed(1) + '" y2="' + (TOP + ph) + '"/>' +
           '<text class="np-lab dawn" style="font-size:' + size + 'px" x="' + dawnX.toFixed(1) +
           '" y="' + (TOP - 18) + '" text-anchor="middle">天亮 ' + hhmmOf(a.dawnAt) + '</text>')
        : '') +
      '<line class="np-now" x1="' + nowX.toFixed(1) + '" y1="' + (TOP - 14) +
        '" x2="' + nowX.toFixed(1) + '" y2="' + (TOP + ph) + '"/>' +
      '<text class="np-lab now" style="font-size:' + size + 'px" x="' + nowX.toFixed(1) +
        '" y="' + (TOP - 18) + '" text-anchor="middle">现在 ' + hhmm(nm) + '</text>';

    var lanes = [
      { minutes: L.CYCLE, y: 64 },
      { minutes: L.SHORT, y: 112 },
      { minutes: L.MICRO, y: 160 }
    ];
    var bh = 18, bars = '';
    lanes.forEach(function (lane) {
      var y = lane.y - bh / 2;
      var start = nowX, end = X(nm + lane.minutes);
      var pick = lane.minutes === a.recommend.minutes;
      var over = nm + lane.minutes > dm;

      bars += '<text class="np-lab strong" style="font-size:' + size + 'px" x="' + (LFT - 10) +
        '" y="' + (lane.y + 3) + '" text-anchor="end">' + lane.minutes + ' 分钟</text>';

      if (over) {
        bars += '<rect class="np-bar' + (pick ? ' pick' : '') + '" x="' + start.toFixed(1) +
          '" y="' + y.toFixed(1) + '" width="' + Math.max(0, dawnX - start).toFixed(1) +
          '" height="' + bh + '" rx="4"/>';
        bars += '<rect class="np-bar over" x="' + dawnX.toFixed(1) + '" y="' + y.toFixed(1) +
          '" width="' + Math.max(0, end - dawnX).toFixed(1) + '" height="' + bh + '" rx="4"/>';
        bars += '<text class="np-val" style="font-size:' + size + 'px" x="' + (end + 6).toFixed(1) +
          '" y="' + (lane.y + 3) + '">越线</text>';
      } else {        bars += '<rect class="np-bar' + (pick ? ' pick' : '') + '" x="' + start.toFixed(1) +
          '" y="' + y.toFixed(1) + '" width="' + Math.max(0, end - start).toFixed(1) +
          '" height="' + bh + '" rx="4"/>';
        /* 只有推荐的那根标出醒来时刻：它就是 hero 上那个数，图上再确认一次 */
        if (pick) {
          bars += '<text class="np-val" style="font-size:' + size + 'px" x="' + (end + 6).toFixed(1) +
            '" y="' + (lane.y + 3) + '">' + hhmm(nm + lane.minutes) + '</text>';
        }
      }

      /* 整行透明点击区：点哪一行就把哪个时长填进下面的表单 */
      bars += '<rect class="np-hit" data-np-m="' + lane.minutes + '" x="' + LFT + '" y="' +
        (lane.y - bh) + '" width="' + pw + '" height="' + (bh * 2) + '"/>';
    });

    chart.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="补觉窗口：三个候选时长与天亮的关系">' +
      zone + ticks + lines + bars + '</svg>';
  }

  /* 图下面那句话：把「为什么是它」讲成一句人话 */
  function paintRead(a) {
    if (!el['np-read'] || !a) return;
    var nm = atMin();
    var blocked = a.options.filter(function (o) { return o.minutes > a.minutesToDawn; });

    var html = a.inNight
      ? ('现在是 <b>' + hhmm(nm) + '</b>，离天亮还有 <b>' + a.minutesToDawn + ' 分钟</b>。')
      : ('现在是 <b>' + hhmm(nm) + '</b>，还没到夜里——白天的建议只看钟点，不看天亮。');

    if (blocked.length) {
      html += ' ' + blocked.map(function (o) {
        return o.minutes + ' 分钟会睡到 <b>' + hhmm(nm + o.minutes) + '</b>，比天亮晚 ' +
          (o.minutes - a.minutesToDawn) + ' 分钟，<em>这一觉会睡过天亮</em>。';
      }).join(' ') + ' <span class="tag">只是时间不够完整</span>';
    } else if (a.inNight) {
      html += ' 三个长度都睡在天亮之前，所以选哪个看的是恢复效果，不是窗口。';
    }

    el['np-read'].innerHTML = html;
  }

  function paintCands(a) {
    if (!el['np-cands'] || !a) return;
    el['np-cands'].innerHTML = a.options.map(function (o) {
      var on = o.minutes === formMin;
      return '<button class="np-cand' + (on ? ' on' : '') + '" type="button" data-np-m="' + o.minutes + '">' +
        (o.suitable ? '<span class="badge">更合适</span>' : '') +
        '<span>' + esc(o.label) + '</span>' +
        '<b>' + o.minutes + '<small>分钟</small></b>' +
        '<p>' + esc(o.reason) + '</p>' +
        '</button>';
    }).join('');

    el['np-note'].innerHTML = a.note
      ? esc(a.note) + (a.recommend.minutes >= M().CYCLE ? ' <span class="tag">会进入较深睡眠</span>' : '')
      : '这次的长度没有附加的代价，躺下就行。';
  }

  function paintList() {
    if (!el['np-list']) return;
    var list = plans();
    if (!list.length) {
      el['np-list'].innerHTML = '<div class="np-empty">这一夜还没安排补觉。想睡的时候，可以把打算睡多久、几点躺下记在这里。</div>';
      return;
    }
    el['np-list'].innerHTML = list.map(function (p) {
      var diff = (p.done && p.actualMinutes != null) ? p.actualMinutes - p.minutes : null;
      var cls = diff == null ? 'flat' : (diff > 0 ? 'up' : (diff < 0 ? 'down' : 'flat'));
      var diffTxt = diff == null ? '' : (diff > 0 ? '+' + diff : '' + diff) + ' 分钟';
      var right = p.done
        ? '<b class="' + cls + '">' + diffTxt + '</b>'
        : '<input class="np-mini" type="number" min="0" max="480" step="5" placeholder="分钟" data-np-in="' + p.id + '">' +
          '<button class="nx-btn ghost sm" type="button" data-np-done="' + p.id + '">记下</button>';
      var mid = p.done
        ? (p.actualMinutes == null
            ? '已打卡 · 没有填实际分钟，差额算不出来'
            : '实际睡了 ' + p.actualMinutes + ' 分钟 · ' + hhmmAt(p.at, p.actualMinutes) + ' 醒')
        : '预计 ' + hhmmOf(p.endsAt) + ' 醒 · 还没打卡';
      return '<div class="np-item' + (p.done ? ' done' : '') + '">' +
        '<span>' + hhmmOf(p.at) + '</span>' +
        '<div class="mid"><b>补 ' + p.minutes + ' 分钟</b><em>' + esc(mid) + '</em></div>' +
        '<div class="right">' + right + '</div>' +
        '</div>';
    }).join('');
  }

  function paintBasis(a) {
    if (!el['np-basis'] || !a) return;
    var al = lastLevel();
    var debt = debtOf();
    var debtH = debt && debt.hours ? debt.hours : 0;

    var rows = [
      {
        k: '最近清醒度',
        v: al ? (al.level + '/5') : '没记',
        s: al ? (hhmmOf(al.at) + ' 自己给的档位，不是测出来的') : '今夜还没点进度条记一档'
      },
      a.inNight
        ? { k: '距天亮', v: a.minutesToDawn + ' 分钟', s: '天亮之后补觉只算歇一下，不给长觉' }
        : { k: '现在几点', v: hhmm(nowMin()), s: '白天只看钟点：15:00 之后不给长觉' },
      {
        k: '最近少睡',
        v: debtH ? (debtH.toFixed(1) + 'h') : '没有',
        s: '只是最近几夜和目标之间的距离'
      }
    ];

    el['np-basis'].innerHTML = rows.map(function (r) {
      return '<div class="np-brow">' +
        '<span class="np-brow-k">' + esc(r.k) + '</span><b>' + esc(r.v) + '</b>' +
        '<span>' + esc(r.s) + '</span></div>';
    }).join('');
  }

  function paintNight() {
    if (!el['np-night']) return;
    var list = plans();
    var done = list.filter(function (p) { return p.done; });
    var actual = 0, known = 0;
    for (var i = 0; i < done.length; i++) {
      if (done[i].actualMinutes != null) { actual += done[i].actualMinutes; known++; }
    }
    var pending = list.filter(function (p) { return !p.done; });
    var recent = (D().napRecent ? D().napRecent(3) : []) || [];

    el['np-night'].innerHTML =
      '<div class="np-brow"><span class="np-brow-k">补了几次</span><b>' + done.length + ' 次</b>' +
        '<span>' + (pending.length ? '还有 ' + pending.length + ' 条没打卡' : (list.length ? '都打了卡' : '这一夜还没排')) + '</span></div>' +
      '<div class="np-brow"><span class="np-brow-k">真正睡着</span><b>' +
        (known ? actual + ' 分钟' : '—') + '</b>' +
        '<span>' + (known ? '累计实际时长，不是计划时长' : '还没有填过实际分钟') + '</span></div>' +
      '<div class="np-brow"><span class="np-brow-k">最近三夜</span><b>' +
        (recent.length ? recent.map(function (r) { return r.minutes == null ? '—' : (r.minutes + '′'); }).join(' / ') : '—') + '</b>' +
        '<span>' + (recent.length ? '破折号是没补，或者补了没记实际' : '回看窗口还没就绪') + '</span></div>';
  }

  function paintStats(a) {
    if (!el['np-stats'] || !a) return;
    var list = plans();
    var done = list.filter(function (p) { return p.done; });
    var planSum = 0, actualSum = 0, known = 0;
    for (var i = 0; i < done.length; i++) {
      planSum += done[i].minutes;
      if (done[i].actualMinutes != null) { actualSum += done[i].actualMinutes; known++; }
    }
    var diff = known ? actualSum - planSum : null;

    var items = [
      { k: '本夜补觉', v: done.length + '<small>次</small>', s: '排了 ' + list.length + ' 次', cls: '' },
      { k: '实际睡着', v: known ? (actualSum + '<small>分钟</small>') : '—',
        s: known ? ('打卡过的那几条计划合计 ' + planSum + ' 分钟') : '还没有实际读数', cls: 'is-cool' },
      { k: '计划 vs 实际', v: diff == null ? '—' : ((diff > 0 ? '+' : '') + diff + '<small>分钟</small>'),
        s: diff == null ? '打完卡才有这个数'
          : (diff < 0 ? ('比计划少 ' + Math.abs(diff) + ' 分钟') : (diff === 0 ? '和计划一致' : ('比计划多 ' + diff + ' 分钟'))),
        cls: '' },
      { k: '距天亮', v: a.minutesToDawn + '<small>分钟</small>',
        s: '按 ' + hhmmOf(a.dawnAt) + ' 天亮算，天亮后只给短觉', cls: '' }
    ];
    el['np-stats'].innerHTML = items.map(function (x) {
      return '<div class="nx-stat ' + x.cls + '"><span>' + esc(x.k) + '</span><b>' + x.v + '</b><em>' + esc(x.s) + '</em></div>';
    }).join('');
  }

  function paintHero(a) {
    if (!el['np-big'] || !a) return;
    var rec = a.recommend;
    var nm = atMin();
    var has = rec.minutes > 0;

    el['np-big'].textContent = has ? rec.minutes : '—';
    el['np-src'].textContent = '更贴合现在的一觉 · ' + (has ? '分钟' : '先收个尾');
    el['np-end'].textContent = has ? ('醒在 ' + hhmmOf(rec.endsAt)) : '离天亮太近';
    el['np-track'].style.width = (has && a.inNight)
      ? Math.max(4, Math.min(100, rec.minutes / Math.max(1, a.minutesToDawn) * 100)).toFixed(0) + '%'
      : '0%';
    if (!has) {
      el['np-sub'].textContent = '离天亮只剩 ' + a.minutesToDawn + ' 分钟，给自己留几分钟收尾更合适';
    } else if (a.inNight) {
      el['np-sub'].textContent = '天亮前还剩 ' + a.minutesToDawn + ' 分钟，这一觉占 ' + rec.minutes +
        '，醒来还有 ' + (a.minutesToDawn - rec.minutes) + ' 分钟';
    } else {
      /* 白天离天亮十几个小时，「占天亮前多少」没有参考价值，改说钟点规则 */
      el['np-sub'].textContent = '现在不是夜里：这一觉只按钟点和清醒度给，不看天亮还多远';
    }

    el['np-quick'].textContent = hhmm(nm) + ' · 清醒度 ' +
      (lastLevel() ? lastLevel().level + '/5' : '没记') + ' · 最近少睡 ' +
      (debtOf() && debtOf().hours ? debtOf().hours.toFixed(1) + 'h' : '0');

    /* 图例：谁在窗口里、谁越了线，和图上一一对应 */
    el['np-lgPick'].textContent = has ? (rec.minutes + ' 分钟') : '无';
    var off = [], over = [];
    a.options.forEach(function (o) {
      if (o.minutes === rec.minutes) return;
      if (o.minutes > a.minutesToDawn) over.push(o.minutes + ' 分钟');
      else off.push(o.minutes + ' 分钟');
    });
    el['np-lgOff'].textContent = off.length ? off.join('、') : '无';
    el['np-lgOver'].textContent = over.length ? over.join('、') : '无';
    el['np-lgDawn'].textContent = hhmmOf(a.dawnAt);
  }

  function paintHint(a) {
    if (!el['np-hint'] || !a) return;
    var debtH = debtOf() && debtOf().hours ? debtOf().hours.toFixed(1) : '0';
    el['np-hint'].innerHTML = '补觉只会缓一缓当下的困，不会改变最近少睡的 <b>' + esc(debtH) + ' 小时</b>。' +
      '它也会和每晚主睡分开记录，不会被当成一整夜睡眠。';
    el['np-flash'].textContent = flashMsg || '';
  }

  function paintSegAt() {
    if (!el['np-segAt']) return;
    var btns = el['np-segAt'].querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', btns[i].getAttribute('data-v') === atMode);
    }
    btns[0].textContent = '现在 ' + hhmm(nowMin());
    btns[1].textContent = '再等 ' + laterOffset + ' 分钟';
  }

  function paintSegMin() {
    if (!el['np-segMin']) return;
    var btns = el['np-segMin'].querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', Number(btns[i].getAttribute('data-v')) === formMin);
    }
  }

  function paintEnd2() {
    if (!el['np-end2'] || !el['np-at']) return;
    var at = parseClock(el['np-at'].value);
    el['np-end2'].textContent = at == null ? '时刻格式不对' : ('预计 ' + hhmm(at + formMin) + ' 起');
  }

  function paintAll() {
    var a = advise();
    if (!a) return;
    paintHero(a);
    paintChart(a);
    paintRead(a);
    paintCands(a);
    paintList();
    paintBasis(a);
    paintNight();
    paintStats(a);
    paintSegAt();
    paintSegMin();
    paintEnd2();
    paintHint(a);
  }

  /* ───────────────────── 写 ───────────────────── */

  function doPlan(minutes, clock, okMsg) {
    var d = D();
    if (!d || !key) return;
    var iso = toISO(clock);
    if (!iso) { flashMsg = '先把躺下的时刻填成 HH:MM'; paintHint(advise()); return; }
    try {
      d.planNap(iso, minutes);
      flashMsg = okMsg;
      paintAll();
    } catch (err) {
      flashMsg = (err && err.message) || '排不进去';
      paintHint(advise());
    }
  }

  function doDone(id) {
    var d = D();
    if (!d) return;
    var input = el['np-list'] ? el['np-list'].querySelector('[data-np-in="' + id + '"]') : null;
    var raw = input ? String(input.value || '').trim() : '';
    var v = Number(raw);
    if (raw === '' || !isFinite(v) || v < 0) {
      flashMsg = '先填实际睡了多久（分钟），0 也可以——躺了没睡着就写 0';
      paintHint(advise());
      return;
    }
    try {
      d.completeNap(id, { actualMinutes: Math.round(v) });
      var p = plans().filter(function (x) { return x.id === id; })[0];
      flashMsg = p && p.actualMinutes != null
        ? ('记下了：计划 ' + p.minutes + ' 分钟，实际 ' + p.actualMinutes + ' 分钟，差 ' +
           (p.actualMinutes - p.minutes > 0 ? '+' : '') + (p.actualMinutes - p.minutes) + '。')
        : '记下了。';
      paintAll();
    } catch (err) {
      flashMsg = (err && err.message) || '记不下';
      paintHint(advise());
    }
  }

  /* ───────────────────── 交互 ───────────────────── */

  /* 表单只在建壳和用户改的时候写值：paintAll 里碰它会让输入框掉焦点 */
  function bindForm() {
    if (!el['np-at']) return;
    var L = M();
    var a = advise();
    formMin = a && a.recommend.minutes > 0 ? a.recommend.minutes : (L ? L.SHORT : 20);
    el['np-at'].value = hhmm(atMin());
    paintSegMin();
    paintEnd2();
  }

  function scrollTo(id) {
    var n = el[id];
    if (n && n.scrollIntoView) n.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function bind() {
    if (bound) return;
    var box = document.getElementById('view-nap');
    if (!box) return;
    bound = true;

    box.addEventListener('click', function (e) {
      var t = e.target;

      if (t.closest('[data-np-back]')) { if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection(); else if (App.go) App.go('tools'); return; }

      var go = t.closest('[data-np-go]');
      if (go) {
        scrollTo(go.getAttribute('data-np-go') === 'how' ? 'np-tips' : 'np-night');
        return;
      }

      /* 点候选卡 / 点图上某一行：只改表单里要排的那个时长，
         推荐由算法给，两件事不混 */
      var pick = t.closest('[data-np-m]');
      if (pick) {
        formMin = Number(pick.getAttribute('data-np-m')) || formMin;
        paintSegMin();
        paintCands(advise());
        paintEnd2();
        return;
      }

      var segAt = t.closest('#np-segAt button');
      if (segAt) {
        atMode = segAt.getAttribute('data-v') === 'later' ? 'later' : 'now';
        if (el['np-at']) el['np-at'].value = hhmm(atMin());
        flashMsg = '';
        paintAll();
        return;
      }

      var segMin = t.closest('#np-segMin button');
      if (segMin) {
        formMin = Number(segMin.getAttribute('data-v')) || formMin;
        paintSegMin();
        paintCands(advise());
        paintEnd2();
        return;
      }

      var act = t.closest('[data-np-act]');
      if (act) {
        var a = advise();
        if (act.getAttribute('data-np-act') === 'now') {
          if (!a || !(a.recommend.minutes > 0)) {
            flashMsg = '离天亮不到十分钟，这会儿躺下去只会带着更沉的脑袋起床。';
            paintHint(a);
            return;
          }
          doPlan(a.recommend.minutes, hhmm(atMin()),
            '排好了：现在就躺，' + a.recommend.minutes + ' 分钟，预计 ' + hhmm(atMin() + a.recommend.minutes) + ' 醒。醒来填实际分钟。');
        } else {
          if (el['np-at'] && el['np-at'].focus) el['np-at'].focus();
          flashMsg = '填时长和躺下时刻，然后点「排进这一夜」。';
          paintHint(a);
        }
        return;
      }

      if (t.closest('[data-np-add]')) {
        doPlan(formMin, el['np-at'] ? el['np-at'].value : '',
          '排好了：' + (el['np-at'] ? el['np-at'].value : '') + ' 起睡 ' + formMin + ' 分钟。');
        return;
      }

      var done = t.closest('[data-np-done]');
      if (done) { doDone(done.getAttribute('data-np-done')); return; }
    });

    box.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'np-at') paintEnd2();
    });

    /* 宽度跨过断点时重画：刻度疏密跟容器宽度走，不重画就会一直用旧密度 */
    var timer = null;
    window.addEventListener('resize', function () {
      if (!el.box || !document.contains(el.box)) return;
      clearTimeout(timer);
      timer = setTimeout(function () { paintChart(advise()); }, 160);
    });
  }

  function open(nightKey) {
    key = nightKey || null;
    flashMsg = '';
    atMode = 'now';
    if (App.go) App.go('nap'); else render();
  }

  App.Night = App.Night || {};
  App.Night.nap = {
    render: render,
    bind: bind,
    open: open,
    reload: function () { key = null; render(); }
  };
})(window);
