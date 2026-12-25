/**
 * debt.js（页面）—— 睡眠账（熬夜模式第三个有独立界面的工具页）。
 *
 * 这一页不录「睡了几小时」——那是入睡三段的活。它只滚账：
 * 每一夜欠了多少、这一轮一共欠着多少、还要几晚才还平、欠下的代价记在哪一夜。
 *
 * 三条纪律与 sleeplog / feed 页一致：
 *   1. 算式不在这里。窗口累计与滚动欠账全走 App.Models.debt；
 *      每夜时长只读 App.Sleep.nights()，这页一次都不自己算小时数。
 *   2. 写盘只走既有接口：次日代价用 App.Night.data.writeDayCost，
 *      目标时长写进生活基准（App.Auth.saveProfile），不新建 kind、不建第二份存储。
 *   3. 不确定就留空：没记录的夜显示「—」、不拿 0 小时顶上，也不进任何累计。
 *
 * 重画策略：DOM 只建一次，paint() 只改数字与图；表单单独画，
 * 免得「补记次日代价」的输入框每敲一下就被重写成空。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var U = null;

  /* 目标只给四个常用档；真实目标由生活基准决定，不在这一页另存一份。 */
  var GOAL_PRESETS = [7, 7.5, 8, 8.5];
  /* 图纵轴上限：睡过头太多的夜会被压到这个高度，免得把其它柱压扁。 */
  var MAX_H = 10;
  /* 回看上限 28 夜：再往前是一本没有入口的旧账，滚下去只会让人以为记过。 */
  var LOOKBACK = 28;
  /* 还款节奏档位（每晚多睡多少小时）。 */
  var PER_NIGHT_PRESETS = [1, 1.5, 2];

  var state = {
    window: 14,
    perNight: 1.5,
    selected: null,
    editing: false,
    cost: null      /* 正在编辑的次日代价草稿，null 表示没在编辑 */
  };
  var el = {};
  var bound = false;
  var resizeTimer = null;

  function D() { return App.Night && App.Night.data; }
  function M() { return App.Models && App.Models.debt; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }
  /* 一夜的短日期（2026-12-08 → 12-08）。图上、行里、话里都用它，别再混着整条日期写。 */
  function md(k) { return k ? String(k).slice(5) : ''; }
  function toast(msg) {
    if (U && U.toast) U.toast(msg);
  }
  function sleepTool() {
    var list = (App.Store && App.Store.tools) ? (App.Store.tools() || []) : [];
    for (var i = 0; i < list.length; i++) if (list[i].name === '睡眠') return list[i];
    return null;
  }

  /* ───────────────────── 目标：读一处、写一处 ───────────────────── */

  /**
   * 目标时长只有一个来源：生活基准（App.Sleep.goal → App.Baseline.sleepTarget）。
   * 这一页不存 state.goal——存了就会和「我的」里的档案各说一套，
   * 用户改完档案回来看到的还是旧数。
   */
  function goalOf() {
    var g = (App.Sleep && App.Sleep.goal) ? App.Sleep.goal(sleepTool()) : null;
    var v = g && Number(g.value);
    return { value: (v > 0 ? v : 8), source: (g && g.source) || '系统默认' };
  }

  /**
   * 把目标写进生活基准。睡眠目标在档案里有两处表示（profile.sleepTarget 与
   * baseline.schedule.sleepHours），而判定只读后者；两处一起写，免得它们分家。
   */
  function setGoal(target) {
    var v = Number(target);
    if (!(v > 0)) return;
    var saved = false;
    if (App.Auth && App.Auth.getProfile && App.Auth.saveProfile) {
      try {
        var p = App.Auth.getProfile();
        p.baseline = p.baseline || {};
        p.baseline.schedule = p.baseline.schedule || {};
        p.baseline.schedule.sleepHours = v;
        p.sleepTarget = v;
        App.Auth.saveProfile(p);
        saved = true;
      } catch (e) {
        saved = false;
      }
    }
    var now = goalOf();
    if (!saved) {
      toast('目标暂时改不动，去「我的」里改生活基准');
      return;
    }
    if (Math.abs(now.value - v) < 0.01) {
      toast('目标改为 ' + v.toFixed(1) + 'h，生活基准已同步');
    } else {
      /* 这台工具在参数里单独设过目标，档案改不动它——照实说，不要假装修好了。 */
      toast('这台工具设了单独的目标 ' + now.value.toFixed(1) + 'h，档案里的改动不生效');
    }
  }

  /* ───────────────────── 读账 ───────────────────── */

  /**
   * 逐夜账本：最近 LOOKBACK 夜，最新在前，缺数据的夜保留位置（hours=null）。
   *
   * 为什么要自己拼这张表：App.Sleep.nights() 只返回「有记录的夜」，
   * 中间断掉的那几天会整行消失，图上看不出「那一夜没记」。
   * 时长仍然只从它那里取，这里只是把日历的空位补回来。
   */
  function ledger() {
    var d = D();
    if (!d || !App.Sleep) return [];
    var tool = sleepTool();
    if (!tool) return [];
    var all = App.Sleep.nights(tool) || [];
    var hoursOf = {};
    for (var i = 0; i < all.length; i++) {
      var h = all[i].hours;
      hoursOf[all[i].key] = (h == null || !isFinite(h)) ? null : h;
    }
    /* 今晚这一夜还没结束：它的睡眠发生在明早，现在进账只会记成「没记录」。 */
    var tonight = d.nightKeyOf(new Date());
    var keys = d.recentNightKeys(LOOKBACK + 1) || [];
    var out = [];
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      if (!k) continue;
      if (tonight && k === tonight) continue;
      var hv = hoursOf.hasOwnProperty(k) ? hoursOf[k] : null;
      out.push({ key: k, hours: hv });
      if (out.length >= LOOKBACK) break;
    }
    return out;
  }

  function costOf(key) {
    var d = D();
    if (!d || !key) return null;
    var e = d.dayCostOf(key);
    if (!e || !e.extra) return null;
    return {
      drowsy: e.extra.drowsy == null ? null : Number(e.extra.drowsy),
      mistake: !!(e.extra.mistake === 1 || e.extra.mistake === true || e.extra.mistake === '1'),
      napMin: e.extra.napMin == null ? 0 : Number(e.extra.napMin) || 0
    };
  }

  /** 还款节奏按「这一轮」的欠账排：窗口里含着已经过去的夜，不该当成还要还的。 */
  function recoverOf(r, goal, perNight) {
    if (!(r.hours > 0) || !r.nights.length) return { nights: 0, conservativeDays: 0, perNight: round1(perNight) };
    /* 借 debt.compute 算这段滚动欠账的还款节奏，不在这里重写一遍 ceil 和 4 天口径。 */
    var c = M().compute({
      nights: r.nights,
      goal: goal,
      window: r.nights.length,
      recoverPerNight: perNight
    });
    return c.recovery;
  }

  function calc() {
    var list = ledger();
    var g = goalOf();
    var out = { list: list, goal: g.value, goalSource: g.source, c: null, r: null, rec: null, nights: 0 };
    if (!M() || !(g.value > 0)) return out;
    out.c = M().compute({
      nights: list,
      goal: g.value,
      window: state.window,
      recoverPerNight: state.perNight
    });
    out.r = M().rolling({ nights: list, goal: g.value, window: LOOKBACK });
    out.rec = recoverOf(out.r, g.value, state.perNight);
    out.nights = out.c.counted;
    return out;
  }

  /* ───────────────────── 画 ───────────────────── */

  function render() {
    var box = document.getElementById('view-debt');
    if (!box) return;
    U = U || App.UI;
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    /* 这一页只在熬夜模式有。白天被路由过来就退回工具箱，不留一个空壳。 */
    if (!p || p.id !== 'night') { if (App.go) App.go('tools'); return; }
    if (!M() || !D() || !App.Sleep) {
      box.innerHTML = '<div class="nx-panel"><p class="nx-night-note">睡眠账还差依赖：算法层、账本或睡眠工具还没就绪。</p></div>';
      return;
    }

    state.editing = false;
    state.cost = null;
    state.selected = null;

    box.innerHTML = shellHTML();
    cacheEl();
    paint();
  }

  function segHTML(id, values, labelOf, onValue) {
    var buttons = values.map(function (v) {
      var on = Math.abs(Number(v) - Number(onValue)) < 0.01;
      return '<button type="button" data-v="' + esc(v) + '"' + (on ? ' class="on"' : '') + '>' +
        esc(labelOf(v)) + '</button>';
    }).join('');
    return '<div class="sd-seg" id="' + id + '">' + buttons + '</div>';
  }

  function shellHTML() {
    var g = goalOf();
    return '<div class="nx-metric theme-sleep theme-debt">' +

      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy">' +
          '<button class="nx-metric-back" type="button" data-sd-back>← 工具箱</button>' +
          '<span class="nx-eyebrow">看看最近睡得怎样</span>' +
          '<h2>这几夜，身体需要缓一缓吗</h2>' +
          '<p>这里不再录睡眠时长，只把最近几夜和目标放在一起。数字不是催款单，也不是健康成绩，只是帮你决定今天要不要给自己留一点恢复的空间。</p>' +
          '<div class="nx-metric-actions">' +
            '<button type="button" data-sd-guide>怎么用</button>' +
            '<button type="button" data-sd-log>看看这几夜</button>' +
          '</div>' +
        '</div>' +

        '<div class="nx-mh-big">' +
          '<b id="sd-big">—</b>' +
          '<span>这一轮少睡了 · 小时<i class="sd-upper">滚</i></span>' +
          '<em id="sd-eff">还在整理最近几夜</em>' +
          '<div class="nx-mh-track"><i id="sd-track" style="width:0%"></i></div>' +
          '<small id="sd-sub">—</small>' +
        '</div>' +

        '<div class="nx-mh-quick">' +
          '<span id="sd-when">—</span>' +
          '<button type="button" data-sd-cost>补记第二天感受</button>' +
          '<button type="button" data-sd-goal>目标 ' + g.value.toFixed(1) + 'h</button>' +
        '</div>' +
      '</article>' +

      '<div class="nx-metric-grid">' +

        '<div class="nx-metric-main">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>最近几夜睡得怎样</h2>' +
              '<p>一根柱是一夜大约睡了多久，虚线是你设的目标。少一点、达到目标或没记录，都只是如实放在这里。</p></div>' +
              '<div class="nx-panel-tools">' +
                '<span class="sd-seg-group"><span class="sd-seg-label">窗口</span>' +
                  segHTML('sd-seg-window', [7, 14, 28], function (v) { return v + ' 夜'; }, state.window) +
                '</span>' +
                '<span class="sd-seg-group"><span class="sd-seg-label">目标</span>' +
                  segHTML('sd-seg-goal', GOAL_PRESETS, function (v) { return Number(v).toFixed(1) + 'h'; }, g.value) +
                '</span>' +
              '</div>' +
            '</div>' +
            '<div class="sd-chart" id="sd-chart"></div>' +
            '<div class="sd-legend">' +
              '<span><i class="lg-short"></i>比目标少一点 <b id="sd-lgShort">—</b></span>' +
              '<span><i class="lg-ok"></i>达到目标 <b id="sd-lgOk">—</b></span>' +
              '<span><i class="lg-miss"></i>没记录 <b id="sd-lgMiss">—</b></span>' +
              '<span><i class="lg-goal"></i>目标 <b id="sd-lgGoal">—</b></span>' +
              '<span id="sd-lgTonight">—</span>' +
            '</div>' +
            '<div class="sd-detail" id="sd-detail"></div>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>两种看法，帮你理解最近的状态</h2>' +
              '<p>一个看眼前这一轮，一个看更长的窗口。它们回答的问题不一样，也不用相加成一个总分。</p></div>' +
            '</div>' +
            '<div class="sd-compare">' +
              '<div class="sd-cmp is-primary">' +
                '<span>眼前这一轮 · 滚动看</span>' +
                '<b id="sd-cmpRoll">—</b>' +
                '<p><em id="sd-cmpRollN">—</em>：<span id="sd-cmpRollTxt">—</span></p>' +
              '</div>' +
              '<div class="sd-cmp is-second">' +
                '<span id="sd-cmpWinLbl">最近 14 夜 · 放在一起看</span>' +
                '<b id="sd-cmpWin">—</b>' +
                '<p><em id="sd-cmpWinN">—</em>：<span id="sd-cmpWinTxt">—</span></p>' +
              '</div>' +
            '</div>' +
            '<p class="sd-note" id="sd-noteCmp"></p>' +
          '</section>' +

          '<div class="nx-stat-grid cols4" id="sd-derived"></div>' +

        '</div>' +

        '<aside class="nx-metric-rail">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head"><div><h3>这一轮的变化</h3>' +
            '<p>从最近一夜往回看，条越长说明离目标越远</p></div></div>' +
            '<div class="sd-rows" id="sd-rollRows"></div>' +
            '<p class="sd-cleared" id="sd-cleared"></p>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head"><div><h3>想慢慢补回来，可以怎么安排</h3>' +
            '<p>这只是节奏参照，不需要照着完成</p></div></div>' +
            segHTML('sd-seg-recover', PER_NIGHT_PRESETS, function (v) { return Number(v).toFixed(1).replace(/\.0$/, '') + 'h / 晚'; }, state.perNight) +
            '<div class="sd-recover">' +
              '<b id="sd-recN">—</b><span>晚</span><em id="sd-recRate">—</em>' +
            '</div>' +
            '<p class="sd-note" id="sd-recNote"></p>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<h3 class="sd-h3">最近少睡了，并不等于欠了一笔必须马上还清的债</h3>' +
            '<p class="nx-debt-kindcopy">这些数字只是在描述最近几夜和目标之间的距离。先看今天的状态，再决定是不是早点休息、少排一件事，或者补一小觉；不需要用惩罚自己的方式补回来。</p>' +
            '<details class="nx-sl-why">' +
              '<summary>这些数字是怎么来的</summary>' +
              '<ul class="sd-tips">' +
              '<li>每夜的实睡时长来自「入睡三段」：躺下、入睡、醒来、起床四个时刻算出的浅睡—深睡段。这页不重复算时长，只读结果。</li>' +
              '<li>滚动口径从最近一夜往回加，碰到睡够的夜就停并清零，回答「这一波熬夜累计欠多少」；窗口口径把盈余也算进来，睡过头能冲抵，总额截到 0，回答「长期的负担」。</li>' +
              '<li>缺数据的夜留空，不当 0 小时；断了一天，「连续几夜」就停在断点前，不往下编。</li>' +
              '<li>「还要几晚」只对「这一轮」的欠账排——窗口累计里含着已经过去的夜，不拿它排还款。研究里更保守的说法是欠 1 小时约需 4 天，两个数并列给你看。</li>' +
              '<li>目标时长写进「我的」里的生活基准，改它会连带影响这几页的所有判断。这个数字只在这一处存。</li>' +
              '</ul>' +
            '</details>' +
          '</section>' +

        '</aside>' +
      '</div>' +

      '<p class="sd-disclaimer">这是睡眠日记，不是诊断或治疗建议。目标时长与恢复节奏只是参照，个体差异很大；长期睡不好、白天功能明显受影响，请找医生。数据只存在这台电脑。</p>' +
    '</div>';
  }

  function cacheEl() {
    var box = document.getElementById('view-debt');
    if (!box) return;
    ['sd-big', 'sd-eff', 'sd-track', 'sd-sub', 'sd-when', 'sd-chart', 'sd-detail',
     'sd-lgShort', 'sd-lgOk', 'sd-lgMiss', 'sd-lgGoal', 'sd-lgTonight',
     'sd-cmpRoll', 'sd-cmpRollN', 'sd-cmpRollTxt', 'sd-cmpWin', 'sd-cmpWinN', 'sd-cmpWinTxt',
     'sd-cmpWinLbl', 'sd-noteCmp', 'sd-derived', 'sd-rollRows', 'sd-cleared',
     'sd-recN', 'sd-recRate', 'sd-recNote'].forEach(function (id) {
      el[id] = box.querySelector('#' + id);
    });
    el.box = box;
  }

  /* 逐夜账本：本页唯一自创图形。横向是夜（左旧右新），纵向是小时。 */
  function paintChart(c) {
    if (!el['sd-chart']) return;
    var list = c.nights.slice().reverse();
    var n = list.length;
    if (!n) { el['sd-chart'].innerHTML = ''; return; }

    var W = 640, H = 200, L = 30, R = 12, T = 16, B = 28;
    var pw = W - L - R, ph = H - T - B;
    /* 日期标签的疏密按「一根柱在屏幕上到底有多宽」算，不按柱数猜：
       标签要 42px 才不撞，柱距不够就隔一根、隔两根标。
       被点中的那一根仍然靠详情行里的日期认，不硬塞一个必然重叠的标签。 */
    var cw = el['sd-chart'].clientWidth || W;
    var scale = cw / W;
    var slot = pw / n;
    var gapPx = slot * scale;
    var step = Math.max(1, Math.ceil(42 / Math.max(gapPx, 1)));
    var labSize = scale < 0.9 ? 10 : 8;
    var bw = Math.min(26, slot * 0.56);
    function Y(h) { return T + ph * (1 - Math.max(0, Math.min(MAX_H, h)) / MAX_H); }
    function X(i) { return L + slot * (i + 0.5); }

    var grid = '', lab = '';
    [0, 5, 10].forEach(function (v) {
      grid += '<line class="sd-grid" x1="' + L + '" y1="' + Y(v) + '" x2="' + (W - R) + '" y2="' + Y(v) + '"/>';
      lab += '<text class="sd-lab" style="font-size:' + labSize + 'px" x="' + (L - 6) + '" y="' + (Y(v) + 3) +
        '" text-anchor="end">' + v + '</text>';
    });

    var bars = '';
    /* 先定哪几根标日期：每隔 step 一根，最后一根一定标——但它若正贴着上一根，
       就撤掉上一根，别让最后两格撞在一起。 */
    var mark = [];
    for (var mi = 0; mi < n; mi++) mark[mi] = (mi % step === 0);
    if (n > 0 && !mark[n - 1]) {
      mark[n - 1] = true;
      if (n - 2 >= 0) mark[n - 2] = false;
    }
    for (var i = 0; i < n; i++) {
      var it = list[i], cx = X(i), x0 = cx - bw / 2;
      var isSel = it.key === state.selected;
      if (!it.hasData) {
        bars += '<rect class="sd-bar miss' + (isSel ? ' sel' : '') + '" x="' + x0.toFixed(1) + '" y="' + (Y(0) - 7).toFixed(1) +
          '" width="' + bw.toFixed(1) + '" height="7" rx="2"/>';
        bars += '<text class="sd-val" x="' + cx.toFixed(1) + '" y="' + (Y(0) - 11).toFixed(1) + '" text-anchor="middle">—</text>';
      } else {
        var y = Y(it.hours), hgt = Y(0) - y;
        bars += '<rect class="sd-bar' + (it.gap <= 0 ? ' ok' : '') + (isSel ? ' sel' : '') + '" x="' + x0.toFixed(1) +
          '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hgt.toFixed(1) + '" rx="3"/>';
        bars += '<text class="sd-val" x="' + cx.toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle">' +
          it.hours.toFixed(1) + '</text>';
      }
      if (mark[i] || (isSel && step === 1)) {
        bars += '<text class="sd-lab" style="font-size:' + labSize + 'px" x="' + cx.toFixed(1) + '" y="' + (T + ph + 16) +
          '" text-anchor="middle">' + esc(it.key.slice(5)) + '</text>';
      }
      /* 整列透明的点击区，比柱本身好点中 */
      bars += '<rect class="sd-hit" data-k="' + esc(it.key) + '" x="' + (cx - slot / 2).toFixed(1) + '" y="' + T +
        '" width="' + slot.toFixed(1) + '" height="' + ph + '"/>';
    }

    var goalY = Y(c.goal);
    el['sd-chart'].innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="逐夜睡眠时长与目标对照">' +
      grid + lab +
      '<line class="sd-goal" x1="' + L + '" y1="' + goalY.toFixed(1) + '" x2="' + (W - R) + '" y2="' + goalY.toFixed(1) + '"/>' +
      '<text class="sd-lab goal" style="font-size:' + labSize + 'px" x="' + (W - R) + '" y="' + (goalY - 5).toFixed(1) +
      '" text-anchor="end">目标 ' + c.goal.toFixed(1) + 'h</text>' +
      bars +
      '</svg>';
  }

  /* 点中的那一夜：欠了多少 + 第二天付了什么代价 */
  function paintDetail(c) {
    if (!el['sd-detail']) return;
    if (state.editing) return;      /* 表单在编辑时不许被重画，否则输入框会掉字 */

    var key = state.selected;
    if (!key) {
      el['sd-detail'].innerHTML = c.counted
        ? '点一根柱看那一夜。'
        : '还没有任何一夜的睡眠记录。先去「入睡三段」记下你还记得的时刻，这里才会慢慢有内容。';
      return;
    }

    var nightly = null;
    for (var i = 0; i < c.nights.length; i++) if (c.nights[i].key === key) nightly = c.nights[i];

    if (!nightly || !nightly.hasData) {
      el['sd-detail'].innerHTML = '<b>' + esc(key) + '</b> 这一夜没有记录。' +
        '<em>留空不是 0 小时，也不会被硬算进任何累计。</em>';
      return;
    }

    var gap = round1(c.goal - nightly.hours);
    var judge = gap > 0
      ? '比目标少 <b>' + gap.toFixed(1) + 'h</b>'
      : '比目标多 <b>' + Math.abs(gap).toFixed(1) + 'h</b>';
    var html = '<b>' + esc(key) + '</b> 睡了 <b>' + nightly.hours.toFixed(1) + 'h</b>，' + judge + '。';

    var cost = costOf(key);
    if (cost) {
      var bits = [];
      if (cost.drowsy != null) bits.push('白天困 ' + cost.drowsy + '/5');
      if (cost.mistake) bits.push('出过差错');
      if (cost.napMin > 0) bits.push('白天补觉 ' + cost.napMin + ' 分钟');
      html += ' 第二天：' + esc(bits.join('、') || '记了，内容为空') + ' <span class="tag">记过</span>';
    } else {
      html += ' <em>第二天的感受还没记，想起来时顺手补一下就好。</em>';
    }
    html += ' <button class="sd-mini" type="button" data-sd-cost>' + (cost ? '修改这一夜的感受' : '补记这一夜的感受') + '</button>';
    el['sd-detail'].innerHTML = html;
  }

  function draftCostFor(key) {
    var c = costOf(key) || { drowsy: null, mistake: false, napMin: 0 };
    return { drowsy: c.drowsy, mistake: c.mistake, napMin: c.napMin };
  }

  function paintForm() {
    if (!el['sd-detail'] || !state.editing) return;
    var key = state.selected;
    var d = state.cost || { drowsy: null, mistake: false, napMin: 0 };

    var drowsy = [1, 2, 3, 4, 5].map(function (v) {
      return '<button type="button" data-sd-drowsy="' + v + '"' + (d.drowsy === v ? ' class="on"' : '') + '>' + v + '</button>';
    }).join('');

    var mistake = '<button type="button" data-sd-mistake="0"' + (d.mistake ? '' : ' class="on"') + '>没有</button>' +
      '<button type="button" data-sd-mistake="1"' + (d.mistake ? ' class="on"' : '') + '>有过</button>';

    el['sd-detail'].innerHTML =
      '<div class="sd-form">' +
        '<div class="sd-form-head"><b>第二天感觉怎样 · ' + esc(key) + '</b>' +
          '<em>不填也可以。记下来只是看看前一晚怎样影响到了白天。</em></div>' +
        '<div class="sd-form-row"><span>白天困</span><div class="sd-seg" data-seg="drowsy">' + drowsy + '</div><i>1–5 档</i></div>' +
        '<div class="sd-form-row"><span>出过错</span><div class="sd-seg" data-seg="mistake">' + mistake + '</div><i>走神、记错、做错</i></div>' +
        '<div class="sd-form-row"><span>白天补觉</span>' +
          '<input class="field sd-nap" id="sd-nap" type="number" inputmode="numeric" min="0" max="1440" step="5" value="' +
          (d.napMin || 0) + '"><i>分钟</i></div>' +
        '<div class="sd-form-act">' +
          '<button class="nx-btn solid sm" type="button" data-sd-save>保存</button>' +
          '<button class="nx-btn ghost sm" type="button" data-sd-cancel>取消</button>' +
        '</div>' +
      '</div>';
  }

  function paint() {
    if (!el.box) return;
    var k = calc();
    var c = k.c, r = k.r;

    if (!c || !r) {
      el['sd-big'].textContent = '—';
      el['sd-eff'].textContent = '账本还没就绪';
      return;
    }

    if (!state.selected) {
      var first = null;
      for (var i = 0; i < c.nights.length; i++) if (c.nights[i].hasData) { first = c.nights[i].key; break; }
      state.selected = first || (c.nights[0] || {}).key || null;
    } else {
      /* 窗口缩小后选中的那一夜可能已经不在表里 */
      var still = false;
      for (var j = 0; j < c.nights.length; j++) if (c.nights[j].key === state.selected) still = true;
      if (!still) state.selected = (c.nights[0] || {}).key || null;
    }

    paintChart(c);
    paintDetail(c);
    if (state.editing) paintForm();

    /* hero：大数字是「这一轮」的滚动欠账，与主区左边那张卡同一口径 */
    var rec = k.rec || { nights: 0, conservativeDays: 0 };
    el['sd-big'].textContent = r.hours.toFixed(1);
    el['sd-eff'].textContent = r.hours > 0
      ? ('约 ' + rec.nights + ' 晚 · 每晚多睡 ' + round1(state.perNight).toFixed(1) + ' 小时')
      : (c.counted ? '最近几夜基本达到目标' : '还没有足够记录');
    el['sd-track'].style.width = Math.max(0, Math.min(100, r.hours / k.goal * 100)).toFixed(0) + '%';
    el['sd-sub'].textContent = '最近 ' + c.window + ' 夜 · ' + c.counted + ' 夜有数据 · 目标 ' + c.goal.toFixed(1) + 'h（' + k.goalSource + '）';
    el['sd-when'].textContent = state.selected ? (md(state.selected) + ' 这一夜') : '—';

    /* 图例 */
    el['sd-lgShort'].textContent = c.shortNights + ' 夜';
    el['sd-lgOk'].textContent = c.enoughNights + ' 夜';
    el['sd-lgMiss'].textContent = c.missing + ' 夜';
    el['sd-lgGoal'].textContent = c.goal.toFixed(1) + 'h';
    var tonightKey = D().nightKeyOf(new Date());
    el['sd-lgTonight'].innerHTML = tonightKey
      ? '今晚还没结束 <b>明天再看这一夜</b>'
      : '今晚 <b>' + esc(md(c.nights.length ? c.nights[0].key : '')) + '</b> 已过';

    /* 四个统计 */
    var items = [
      { k: '平均时长', v: (c.avgHours == null ? '—' : c.avgHours.toFixed(1)) + '<small>h</small>', s: c.counted + ' 夜的平均', cls: '' },
      { k: '最少的一夜', v: (c.minHours == null ? '—' : c.minHours.toFixed(1)) + '<small>h</small>', s: c.counted ? '这段时间里最短的一夜' : '还没有数据', cls: '' },
      { k: '达到目标的夜', v: c.enoughNights + '<small>/' + c.counted + '</small>', s: '目标 ' + c.goal.toFixed(1) + 'h', cls: 'is-cool' },
      {
        k: '连续比目标少',
        v: (c.streak.type === 'short' ? c.streak.days : 0) + '<small>夜</small>',
        s: (c.streak.type === 'short' ? '从 ' + c.streak.since.slice(5) + ' 起' : '最近没有连续少睡'),
        cls: ''
      }
    ];
    el['sd-derived'].innerHTML = items.map(function (x) {
      return '<div class="nx-stat ' + x.cls + '"><span>' + esc(x.k) + '</span><b>' + x.v + '</b><em>' + esc(x.s) + '</em></div>';
    }).join('');

    /* 两种口径 */
    el['sd-cmpRoll'].innerHTML = r.hours.toFixed(1) + '<small>h</small>';
    el['sd-cmpRollN'].textContent = r.nights.length + ' 夜';
    el['sd-cmpRollTxt'].textContent = r.nights.length
      ? r.nights.map(function (n) { return md(n.key) + ' 少 ' + n.gap.toFixed(1) + 'h'; }).join('、') +
        (r.clearedAt ? '；' + md(r.clearedAt) + ' 达到目标，让这一轮重新开始。' : '。')
      : (c.counted ? '最近一夜达到目标，这一轮没有明显缺口。' : '还没有足够记录。');

    el['sd-cmpWinLbl'].textContent = '最近 ' + c.window + ' 夜累计 · 窗口口径';
    el['sd-cmpWin'].innerHTML = c.hours.toFixed(1) + '<small>h</small>';
    el['sd-cmpWinN'].textContent = c.counted + ' 夜有数据 · 窗口 ' + c.window + ' 夜';
    el['sd-cmpWinTxt'].textContent = c.missing
      ? ('其中 ' + c.missing + ' 夜没记录，留空不计；某一夜睡过头，会和同一窗口里少的那些放在一起看。')
      : '某一夜睡过头，会和同一窗口里少的那些放在一起看。';

    var note;
    if (!c.counted) {
      note = '还没有可看的睡眠记录。先去「入睡三段」记一夜，这张图才会慢慢长出来。';
    } else if (r.clearedAt && c.hours > r.hours) {
      note = '滚动只看「眼前这一轮」，' + md(r.clearedAt) + ' 达到目标后，再往前就不继续累计，所以它比窗口小；窗口把 ' +
        c.span + ' 夜放在一起看。<b>两个数不用相加</b>，它们看的是同一段睡眠的不同切面。';
    } else if (c.hours === 0) {
      note = '把这段放在一起看，目前没有明显的睡眠缺口。眼前这一轮也可能同样是 0。';
    } else {
      note = '滚动和窗口这次差不多，说明眼前这一轮和更长窗口里的变化基本一致。<b>两个数不用相加</b>。';
    }
    el['sd-noteCmp'].innerHTML = note;

    /* 侧栏：这一轮的账 */
    if (!r.nights.length) {
      el['sd-rollRows'].innerHTML = '<p class="sd-cleared" style="margin:0">' +
        (c.counted ? '最近一夜达到目标，这一轮没有明显缺口。' : '还没有足够记录。') + '</p>';
    } else {
      el['sd-rollRows'].innerHTML = r.nights.map(function (n) {
        var w = Math.max(4, Math.min(100, (n.gap / 4) * 100));
        return '<div class="sd-row"><span>' + esc(n.key.slice(5)) + '</span>' +
          '<div class="sd-track"><i style="width:' + w.toFixed(1) + '%"></i></div>' +
          '<b>少 ' + n.gap.toFixed(1) + 'h</b></div>';
      }).join('');
    }
    el['sd-cleared'].innerHTML = r.clearedAt
      ? '<b>' + esc(md(r.clearedAt)) + '</b> 达到目标 ' +
        (function () {
          var hh = null;
          for (var i = 0; i < c.nights.length; i++) if (c.nights[i].key === r.clearedAt) hh = c.nights[i].hours;
          return hh == null ? '' : hh.toFixed(1) + 'h';
        })() + '，这一轮重新开始——所以眼前只看 ' +
        esc(md(r.nights.length ? r.nights[r.nights.length - 1].key : r.clearedAt)) + ' 算起。'
      : (r.nights.length ? '还没出现达到目标的夜，所以这些变化暂时连在一起。' : '还没有足够记录。');

    /* 侧栏：恢复节奏（只对「这一轮」） */
    el['sd-recN'].textContent = rec.nights || 0;
    el['sd-recRate'].textContent = '按每晚多睡 ' + round1(state.perNight).toFixed(1) + 'h';
    el['sd-recNote'].innerHTML = r.hours > 0
      ? '如果想把眼前少睡的 ' + r.hours.toFixed(1) + 'h 慢慢补回来，按当前节奏大约需要 ' + rec.nights +
        ' 晚。另一种更保守的恢复估算约为 <b>' + rec.conservativeDays + ' 天</b>；两个数只作参考，不需要照着完成。'
      : '目前没有明显缺口，不需要额外安排恢复节奏。';
  }

  /* ───────────────────── 交互 ───────────────────── */

  function setSegOn(seg, value) {
    if (!seg) return;
    var btns = seg.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var on = Math.abs(Number(btns[i].getAttribute('data-v')) - Number(value)) < 0.01;
      if (on) btns[i].classList.add('on'); else btns[i].classList.remove('on');
    }
  }

  function openCostForm() {
    if (!state.selected) return;
    state.cost = draftCostFor(state.selected);
    state.editing = true;
    paintForm();
  }

  function closeCostForm() {
    state.editing = false;
    state.cost = null;
    paint();
  }

  function saveCost() {
    var d = D();
    if (!d || !state.selected || !state.cost) return;
    var input = {
      drowsy: state.cost.drowsy == null ? null : state.cost.drowsy,
      mistake: state.cost.mistake ? 1 : 0,
      napMin: state.cost.napMin || 0
    };
    try {
      d.writeDayCost(input, { nightKey: state.selected });
    toast('第二天的感受已记在 ' + state.selected);
      state.editing = false;
      state.cost = null;
      paint();
    } catch (err) {
      toast((err && err.message) || '记不下来');
    }
  }

  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    /* 日期标签的疏密跟着容器宽度走，不重画就会一直用旧密度 */
    resizeTimer = setTimeout(function () { resizeTimer = null; paint(); }, 150);
  }

  function onClick(e) {
    var box = el.box;
    if (!box) return;

    if (e.target.closest('[data-sd-back]')) { if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection(); else if (App.go) App.go('tools'); return; }
    if (e.target.closest('[data-sd-guide]')) {
      if (App.Guide && App.Guide.open) App.Guide.open(sleepTool());
      return;
    }
    if (e.target.closest('[data-sd-log]')) {
      if (App.Night && App.Night.sleeplog) App.Night.sleeplog.open();
      return;
    }

    /* 窗口 */
    var w = e.target.closest('#sd-seg-window button');
    if (w) {
      state.window = Number(w.getAttribute('data-v')) || 14;
      setSegOn(box.querySelector('#sd-seg-window'), state.window);
      paint();
      return;
    }

    /* 目标：写进生活基准，再按真实值刷新分段控件的选中态 */
    var gp = e.target.closest('#sd-seg-goal button');
    if (gp) {
      setGoal(Number(gp.getAttribute('data-v')));
      var g = goalOf();
      setSegOn(box.querySelector('#sd-seg-goal'), g.value);
      var q = box.querySelector('[data-sd-goal]');
      if (q) q.textContent = '改目标 ' + g.value.toFixed(1) + 'h';
      paint();
      return;
    }

    /* 还款节奏 */
    var rp = e.target.closest('#sd-seg-recover button');
    if (rp) {
      state.perNight = Number(rp.getAttribute('data-v')) || 1.5;
      setSegOn(box.querySelector('#sd-seg-recover'), state.perNight);
      paint();
      return;
    }

    /* hero：改目标（按四个常用档循环） */
    if (e.target.closest('[data-sd-goal]')) {
      var cur = goalOf().value;
      var next = GOAL_PRESETS[0];
      for (var i = 0; i < GOAL_PRESETS.length; i++) {
        if (GOAL_PRESETS[i] > cur + 0.01) { next = GOAL_PRESETS[i]; break; }
      }
      setGoal(next);
      var ng = goalOf();
      setSegOn(box.querySelector('#sd-seg-goal'), ng.value);
      var b = box.querySelector('[data-sd-goal]');
      if (b) b.textContent = '改目标 ' + ng.value.toFixed(1) + 'h';
      paint();
      return;
    }

    /* 补记次日代价（hero 与详情行都走这里） */
    if (e.target.closest('[data-sd-cost]')) { openCostForm(); return; }
    if (e.target.closest('[data-sd-cancel]')) { closeCostForm(); return; }
    if (e.target.closest('[data-sd-save]')) { saveCost(); return; }

    /* 表单里的两个分段 */
    var dr = e.target.closest('[data-sd-drowsy]');
    if (dr) {
      var dv = Number(dr.getAttribute('data-sd-drowsy'));
      state.cost = state.cost || {};
      state.cost.drowsy = (state.cost.drowsy === dv) ? null : dv;   /* 再点一次取消 */
      setSegOn(box.querySelector('[data-seg="drowsy"]'), state.cost.drowsy);
      return;
    }
    var mk = e.target.closest('[data-sd-mistake]');
    if (mk) {
      state.cost = state.cost || {};
      state.cost.mistake = mk.getAttribute('data-sd-mistake') === '1';
      setSegOn(box.querySelector('[data-seg="mistake"]'), state.cost.mistake ? 1 : 0);
      return;
    }

    /* 点柱：换这一夜的详情 */
    var hit = e.target.closest('.sd-hit');
    if (hit) {
      var k = hit.getAttribute('data-k');
      if (k) {
        state.selected = k;
        if (state.editing) { state.editing = false; state.cost = null; }
        paint();
      }
    }
  }

  function onInput(e) {
    if (!e.target || !state.editing) return;
    if (e.target.id === 'sd-nap') {
      var v = Math.round(Number(e.target.value));
      if (!isFinite(v) || v < 0) v = 0;
      if (v > 1440) v = 1440;
      state.cost = state.cost || {};
      state.cost.napMin = v;
    }
  }

  function bind() {
    if (bound) return;
    var box = document.getElementById('view-debt');
    if (!box) return;
    bound = true;
    box.addEventListener('click', onClick);
    box.addEventListener('input', onInput);
    window.addEventListener('resize', onResize);
  }

  function open(nightKey) {
    state.selected = nightKey || null;
    if (App.go) App.go('debt'); else render();
  }

  App.Night = App.Night || {};
  App.Night.debt = {
    render: render,
    bind: bind,
    open: open,
    reload: function () { render(); }
  };
})(window);
