/**
 * alertness.js（页面）—— 清醒度（熬夜模式第五个有独立界面的工具页）。
 *
 * 这一页只干一件事：把「现在有多困」摊成一条线——节律模型算一条，你自己记一条，
 * 两条不合并：一条是用户真实感觉，一条是模型参考线索，界面上没有「综合评分」。
 *
 * 三条纪律与 sleeplog / feed / debt / nap 页一致：
 *   1. 算式不在这里。曲线全走 App.Models.circadian.simulate，咖啡因全走
 *      App.Models.caffeine.residualAt，时型换算全走 App.Baseline.chronotypeShift()。
 *      这页一次都不自己写 cos()、不自己写半衰期、不自己写 -1.5/0/1.5。
 *   2. 写盘只走既有接口：自查用 App.Night.data.writeAlertness，不新建 kind、
 *      不建第二份存储。改时型写进生活基准（App.Auth 的编辑器），不在这页存一份。
 *   3. 不确定就留空。没有入睡记录就说「按刚睡饱算」并把窗台标出来，
 *      不假装曲线可信；没喝咖啡就不画咖啡因带，不拿 0 mg 撑一条平线。
 *
 * 为什么 hero 只写档位词不写数字：人对自己困不困的分辨率到不了 0.1 档，
 * 「8.1/9」是假精度，和把 mg 折成 KSS 是同一种错。小数只在「怎么算的」里出现。
 *
 * 重画策略：DOM 只建一次（render 里 innerHTML 一次性铺好外壳 + 占位），
 * paint() 只改数字与 SVG；表单单独画，免得「记一次」的时刻框每敲一下被重写成空。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var U = null;
  var HOUR = 3600000;
  var MIN = 60000;

  /* 自评档位。词和句子都在这一张表里，页面别处不另编——改了这里全页跟着改。 */
  var LEVELS = [
    { v: 1, w: '眼皮打架', d: '一坐下就想合眼' },
    { v: 2, w: '靠意志撑着', d: '能撑，但每件事都要用力' },
    { v: 3, w: '一般', d: '不算困，也谈不上精神' },
    { v: 4, w: '挺清醒', d: '能做事，但别指望动脑' },
    { v: 5, w: '像上午十点', d: '状态最好的一档' }
  ];

  var SHIFT_WORD = { early: '早型', middle: '中间型', late: '晚型' };

  var state = {
    level: 4,
    shift: null,            /* null = 跟生活基准走；非 null = 本页临时试算，不写盘 */
    shiftKey: null,         /* 分段控件亮哪一档。与 shift 分开：点回自己那档要能重新跟随基准 */
    flash: '',
    now: null,              /* 上次渲染的时刻，供「默认现在」用 */
    focusKey: null          /* 从裁决归因跳入时定位的夜晚 */
  };

  var el = {};
  var bound = false;
  var resizeTimer = null;

  /* ───────────────────────── 小工具 ───────────────────────── */

  function D() { return App.Night && App.Night.data; }
  function C() { return App.Models && App.Models.circadian; }
  function CAF() { return App.Models && App.Models.caffeine; }
  function BASE() { return App.Baseline; }

  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmm(d) {
    if (!d) return '—';
    var t = (d instanceof Date) ? d : new Date(d);
    if (isNaN(t.getTime())) return '—';
    return pad2(t.getHours()) + ':' + pad2(t.getMinutes());
  }
  function toDate(v) {
    if (v instanceof Date) return new Date(v.getTime());
    var d = new Date(v == null ? Date.now() : v);
    return isNaN(d.getTime()) ? null : d;
  }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function toast(msg) { if (U && U.toast) U.toast(msg); }
  function levelOf(v) {
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].v === v) return LEVELS[i];
    return LEVELS[2];
  }
  /* '2026-12-09' → 该日 00:00 的 Date。夜 key 是「入睡那天」，不是起床那天。 */
  function keyToDate(k) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  }

  /** 夜的边界（入夜钟点 / 天亮钟点），与入睡三段、补觉、夜宵共用一处配置。 */
  function cfg() {
    var n = (App.Modes && App.Modes.NIGHT) || {};
    return {
      nightStartHour: n.nightStartHour == null ? 22 : Number(n.nightStartHour),
      dawnHour: n.dawnHour == null ? 7 : Number(n.dawnHour)
    };
  }

  /* ───────────────────── 这一夜：这是哪一夜 ───────────────────── */

  /**
   * 页面锚定的夜。跟补觉页同一个退路：白天打开时 nightKeyOf 给 null，
   * 退回「刚过去那一夜」——下午看清醒度，看的就是昨夜欠下的账。
   */
  function currentKey() {
    var d = D();
    if (!d) return null;
    return state.focusKey || d.nightKeyOf(new Date()) || (d.recentNightKeys(1) || [])[0] || null;
  }

  /**
   * 最近一夜「已经醒来」的睡眠段。还在睡的那一夜不算——睡着的时候
   * 没有清醒度可言（曲线也必须断开），拿它当锚点会把整页算成一条死线。
   *
   * 没有记录就返回 null，调用方负责说「按刚睡饱算」，不编一个假的入睡时刻。
   */
  function mainSleep() {
    if (!App.Sleep || !App.Sleep.nights) return null;
    var nights = App.Sleep.nights() || [];
    for (var i = 0; i < nights.length; i++) {
      var m = nights[i] && nights[i].metrics;
      if (!m) continue;
      var bed = m.bedAt ? toDate(m.bedAt) : null;
      var wake = m.outOfBedAt ? toDate(m.outOfBedAt) : (m.wakeAt ? toDate(m.wakeAt) : null);
      if (!bed || !wake) continue;
      if (wake.getTime() > Date.now()) continue;         /* 还没醒 */
      if (wake.getTime() <= bed.getTime()) continue;
      return { key: nights[i].key, bedAt: bed, wakeAt: wake, hours: nights[i].hours };
    }
    return null;
  }

  /** 这一夜的天亮时刻。入夜之后看的是「明天早上」那一趟。 */
  function dawnAt() {
    var c = cfg();
    var d = new Date();
    var t = new Date(d.getFullYear(), d.getMonth(), d.getDate(),
      Math.floor(c.dawnHour), Math.round((c.dawnHour % 1) * 60), 0, 0);
    if (d.getHours() >= c.nightStartHour) t.setDate(t.getDate() + 1);
    return t;
  }

  /* ───────────────────── 咖啡因：只取数、只叠加 ───────────────────── */

  /** 这一夜喝下去的东西里，带咖啡因的那些。0 和空一律不收，免得撑出一条假的平线。 */
  function dosesOf(nightKey) {
    var d = D();
    if (!d || !nightKey || !d.intakesOf) return [];
    var rows = d.intakesOf(nightKey) || [];
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var mg = Number(rows[i] && rows[i].caffeineMg);
      if (!(mg > 0)) continue;
      var at = toDate(rows[i].at);
      if (!at) continue;
      out.push({ at: at, mg: mg });
    }
    out.sort(function (a, b) { return a.at - b.at; });
    return out;
  }

  function cafAt(doses, when) {
    if (!doses || !doses.length) return 0;
    var c = CAF();
    if (!c || !c.residualAt) return 0;
    return c.residualAt(doses, when);
  }

  /* ───────────────────── 一次算清：模型 / 窗口 / 读数 ───────────────────── */

  /**
   * 把这一页要的所有数一次算出来。页面不再各自算第二遍——
   * 图上画的、hero 写的、卡片标的，必须来自同一个 sim。
   */
  function build() {
    var now = new Date();
    var night = mainSleep();
    var key = currentKey();
    var dawn = dawnAt();
    var c = C();

    var from = night ? night.bedAt : new Date(now.getTime() - 12 * HOUR);
    /* 右界要同时容下两件事：天亮线得站在图里（不能贴边框），现在之后还要留一段预测。
       天亮已经过去很久时（比如下午打开），窗口就延到现在往后半小时。 */
    var to = new Date(Math.max(dawn.getTime() + HOUR, now.getTime() + 30 * MIN));
    if (to.getTime() <= from.getTime() + 2 * HOUR) to = new Date(from.getTime() + 8 * HOUR);

    var shift = state.shift;
    var base = (BASE() && BASE().chronotypeShift) ? BASE().chronotypeShift() : null;
    var baseKey = (base && base.key) || 'middle';
    if (shift == null) shift = base ? (Number(base.value) || 0) : 0;

    var segs = night ? [{ sleepAt: night.bedAt, wakeAt: night.wakeAt }] : [];
    var sim = null;
    if (c && c.simulate) {
      try {
        sim = c.simulate({
          from: from, to: to, segments: segs, shift: shift, stepMinutes: 10
        });
      } catch (e) {
        sim = null;
      }
    }

    var doses = dosesOf(key);
    var awakeH = night ? round1((now.getTime() - night.wakeAt.getTime()) / HOUR) : null;
    var cafNow = cafAt(doses, now);

    return {
      now: now, key: key, night: night, dawn: dawn, from: from, to: to,
      shift: shift, shiftKey: state.shiftKey || baseKey, shiftFollowing: state.shift == null,
      segs: segs, sim: sim, doses: doses,
      awakeH: awakeH, cafNow: cafNow,
      ratings: (D() && key && D().alertnessOf) ? (D().alertnessOf(key) || []) : []
    };
  }

  function bandOf(kss) {
    var c = C();
    if (c && c.bandOf) return c.bandOf(kss);
    if (kss <= 3) return { band: 'alert', label: '清醒' };
    if (kss <= 5) return { band: 'ok', label: '一般' };
    if (kss <= 7) return { band: 'sleepy', label: '困' };
    return { band: 'very', label: '很困' };
  }

  function nearest(points, when) {
    if (!points || !points.length) return null;
    var t = when.getTime(), best = points[0], bd = Infinity;
    for (var i = 0; i < points.length; i++) {
      var d = Math.abs(points[i].at.getTime() - t);
      if (d < bd) { bd = d; best = points[i]; }
    }
    return best;
  }

  /**
   * 整页唯一一句「所以呢」。分支只按「谷底到没到」和「到谷底时咖啡还剩多少」，
   * 不编第四条路——多一条就是多一种我们替用户拍板的方式。
   */
  function verdictOf(o) {
    var head = o.awakeH == null
      ? '没有入睡记录，这条参考线暂时按「刚睡饱」假设。'
      : ('你已经醒了 <b>' + o.awakeH + ' 小时</b>，' +
         (o.ahead ? '参考线里的低点大约在 <b>' + o.low + '</b> 前后，还没到。'
                  : '参考线里的低点在 <b>' + o.low + '</b>，已经过去。'));
    var rest;
    if (o.awakeH == null) {
      rest = '记一次入睡三段，这条线才会更贴合你的作息；没记录前，它只能按刚睡饱来参考。';
    } else if (!o.ahead) {
      rest = '参考线开始往回走，精力可能会慢慢缓一些。要不要继续或休息，结合你此刻真实的感觉决定。';
    } else if (o.blocked) {
      rest = '按估算，咖啡因大约到 <b>' + hhmm(o.below) + '</b> 才降到观察线以下。如果现在已经很难受，不必只参考这条线。';
    } else {
      rest = '到那个低点时，咖啡因估算还剩 <b>' + o.toLow + ' mg</b>；离天亮还有 <b>' + o.toDawn + ' 小时</b>。这只是参考，困不困仍以你的感觉为准。';
    }
    return head + rest;
  }

  /* ───────────────────── 画：外壳（只建一次） ───────────────────── */

  function shell() {
    if (!el.box) return;
    el.box.innerHTML =
      '<div class="nx-metric theme-al">' +

      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy">' +
          '<button class="nx-metric-back" data-al-back>← 工具箱</button>' +
          '<span class="nx-eyebrow">此刻的感觉，不需要精确</span>' +
          '<h2>现在到底有多困</h2>' +
          '<p>你自己记下的感觉是真实的，参考曲线只是根据睡眠和时型推出来的另一条线索。两边对不上很正常，不需要谁说服谁。</p>' +
          '<div class="nx-metric-actions">' +
            '<button data-al-how>怎么理解这条线</button>' +
            '<button data-al-ledger>看看连续几夜</button>' +
          '</div>' +
        '</div>' +
        '<div class="nx-mh-big">' +
          '<b id="al-big">—</b>' +
          '<em id="al-low"></em>' +
          '<div class="nx-mh-track"><i id="al-track" style="width:0%"></i></div>' +
          '<small id="al-sub"></small>' +
        '</div>' +
        '<div class="nx-mh-quick">' +
          '<span id="al-quick"></span>' +
          '<button data-al-rate>记一次</button>' +
          '<button data-al-tune>调时型</button>' +
        '</div>' +
      '</article>' +

      '<div class="nx-metric-grid">' +

        '<div class="nx-metric-main">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div>' +
                '<h2>今晚的困意可能怎样起伏</h2>' +
                '<p id="al-window"></p>' +
              '</div>' +
              '<div class="nx-panel-tools">' +
                '<span class="al-seg-label">时型</span>' +
                '<div class="al-seg" id="al-shift">' +
                  '<button data-v="early" type="button">早型</button>' +
                  '<button data-v="middle" type="button">中间型</button>' +
                  '<button data-v="late" type="button">晚型</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="al-chart" id="al-chart"></div>' +
            '<div class="al-legend">' +
              '<span><i class="lg-curve"></i>参考曲线 · <b id="al-lg-now">—</b>，虚线只是往后推</span>' +
              '<span><i class="lg-dot"></i>你自己的感觉 <b id="al-lg-dots">0 次</b></span>' +
              '<span><i class="lg-sleep"></i>睡着 <b id="al-lg-sleep">—</b></span>' +
              '<span><i class="lg-dawn"></i>天亮 <b id="al-lg-dawn">—</b></span>' +
              '<span><i class="lg-caf"></i>咖啡因 <b id="al-lg-caf">—</b></span>' +
            '</div>' +
            '<p class="al-verdict" id="al-verdict"></p>' +
            '<p class="al-read-mini" id="al-read"></p>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div>' +
                '<h2>记一下现在的感觉</h2>' +
                '<p>1 是最困（眼皮打架），5 是最清醒（像上午十点）。不用照着曲线选，按你此刻真实的感觉来。</p>' +
              '</div>' +
            '</div>' +
            '<div class="al-form">' +
              '<div class="al-col">' +
                '<div class="al-field">' +
                  '<span>现在有多清醒</span>' +
                  '<div class="al-seg" id="al-level">' +
                    '<button data-v="1" type="button">1</button>' +
                    '<button data-v="2" type="button">2</button>' +
                    '<button data-v="3" type="button">3</button>' +
                    '<button data-v="4" type="button">4</button>' +
                    '<button data-v="5" type="button">5</button>' +
                  '</div>' +
                '</div>' +
                '<div class="al-picked"><b id="al-pick">4</b><span id="al-pick-word"></span></div>' +
                '<div class="al-field">' +
                  '<span>什么时候</span>' +
                  '<div class="al-input">' +
                    '<input id="al-at" type="time">' +
                    '<em id="al-when"></em>' +
                  '</div>' +
                '</div>' +
                '<button class="nx-btn solid" id="al-add" type="button" style="align-self:flex-start">记下这一次</button>' +
                '<p class="al-hint">记的是「你感觉」，不是「你应该」。一夜记几次都行，<b>不需要凑成好看的曲线</b>。</p>' +
                '<p class="al-flash" id="al-flash"></p>' +
              '</div>' +
              '<div>' +
                '<div class="al-list" id="al-list"></div>' +
                '<p class="al-hint" style="margin-top:8px">旁边的小标签是模型在同一时刻给出的参考；不一致很正常，你自己的感觉更重要。</p>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<div class="nx-stat-grid cols2" id="al-cards"></div>' +

        '</div>' +

        '<aside class="nx-metric-rail">' +
          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div>' +
                '<h3>这条参考线用了什么</h3>' +
                '<p>缺一条只会更不确定，它不会替你下命令</p>' +
              '</div>' +
            '</div>' +
            '<div class="al-basis" id="al-basis"></div>' +
          '</section>' +

          '<section class="nx-panel rail-grow" id="al-how-block">' +
            '<h3 style="margin:0 0 6px; font-size:16px; font-weight:860; letter-spacing:-.02em">曲线不是诊断，也不是命令</h3>' +
            '<p class="nx-alert-kindcopy">它只是把睡眠、时型和咖啡因放在一起，给你一个可能的起伏形状。困不困、能不能继续，仍然要结合你此刻真实的感觉来判断。</p>' +
            '<details class="al-how" id="al-how">' +
              '<summary>展开看细节</summary>' +
              '<ul>' +
                '<li>纵轴是 <b>1–9 的困倦量表（KSS）</b>，越大越困，所以 1 放在最上面。不这么放，「线往下掉」会被读成「越来越清醒」。</li>' +
                '<li>睡着那段不画线。模型在那几个小时里算的不是清醒度，硬画等于编数据——只用灰斜纹标出「睡了多久」。</li>' +
                '<li>咖啡因单独一条淡色带，单位 mg，不叠进曲线。折成困倦度是假精度；真想知道它压住多少困，去夜宵页看衰减。</li>' +
                '<li>自评 1–5 是你的尺子，不校准也不换算。长期比曲线更清醒，说明相位偏晚，去调时型；长期更困，先去看睡眠账。</li>' +
              '</ul>' +
            '</details>' +
          '</section>' +
        '</aside>' +

      '</div>' +

      '<p class="al-disclaimer">这是一条按公开参数算出的参考曲线，不是身体测量，也不是诊断。它不知道你白天晒没晒太阳、今天身体是否舒服。长期失眠、白天功能明显受影响，或者怀疑睡眠呼吸暂停，请找医生。数据只存在这台电脑。</p>' +

      '</div>';

    el.big = document.getElementById('al-big');
    el.low = document.getElementById('al-low');
    el.track = document.getElementById('al-track');
    el.sub = document.getElementById('al-sub');
    el.quick = document.getElementById('al-quick');
    el.chart = document.getElementById('al-chart');
    el.window = document.getElementById('al-window');
    el.verdict = document.getElementById('al-verdict');
    el.read = document.getElementById('al-read');
    el.lgNow = document.getElementById('al-lg-now');
    el.lgDots = document.getElementById('al-lg-dots');
    el.lgSleep = document.getElementById('al-lg-sleep');
    el.lgDawn = document.getElementById('al-lg-dawn');
    el.lgCaf = document.getElementById('al-lg-caf');
    el.pick = document.getElementById('al-pick');
    el.pickWord = document.getElementById('al-pick-word');
    el.at = document.getElementById('al-at');
    el.when = document.getElementById('al-when');
    el.list = document.getElementById('al-list');
    el.cards = document.getElementById('al-cards');
    el.basis = document.getElementById('al-basis');
    el.flash = document.getElementById('al-flash');
    el.shift = document.getElementById('al-shift');
    el.level = document.getElementById('al-level');
  }

  /* ───────────────────── 画：hero / 窗台 / 图例 ───────────────────── */

  function paintHero(b) {
    if (!el.big) return;
    var sim = b.sim;
    var nowPt = sim && sim.now ? sim.now : null;

    if (!nowPt) {
      el.big.textContent = '—';
      el.low.textContent = '';
      el.track.style.width = '0%';
      el.sub.textContent = '算不出曲线：这一夜的数据还不完整。';
    } else {
      var band = bandOf(nowPt.kss);
      el.big.textContent = band.label;
      el.track.style.width = Math.round((nowPt.kss - 1) / 8 * 100) + '%';
      el.sub.textContent = '参考位置，不是测量 · 按' + (SHIFT_WORD[b.shiftKey] || '中间型') + '估算';
      var ahead = sim.trough.at.getTime() > b.now.getTime();
      el.low.textContent = ahead
        ? (hhmm(sim.trough.at) + ' 附近可能最困')
        : ('参考低点已在 ' + hhmm(sim.trough.at) + ' 过去');
    }

    var bits = [hhmm(b.now)];
    if (b.awakeH != null) bits.push('已醒 ' + b.awakeH + ' 小时');
    if (b.doses.length) bits.push('咖啡因还剩 ' + b.cafNow + ' mg');
    el.quick.textContent = bits.join(' · ');
  }

  function paintWindow(b) {
    if (!el.window) return;
    var left = hhmm(b.from);
    var right = hhmm(b.to);
    el.window.textContent = (b.night ? '从上次躺下（' + left + '）' : '从十二小时前（' + left + '）') +
      ' 到 ' + right + '。越往上表示越清醒；虚线只是模型往后推，不是已经发生的事。';
  }

  function paintLegend(b) {
    if (!el.lgNow) return;
    var sim = b.sim;
    var nowPt = sim && sim.now ? sim.now : null;
    el.lgNow.textContent = nowPt ? ('现在' + bandOf(nowPt.kss).label) : '—';
    el.lgDots.textContent = b.ratings.length + ' 次';
    el.lgSleep.textContent = b.night
      ? (b.night.hours != null ? (round1(b.night.hours) + ' 小时') : '已记时刻')
      : '没有记录';
    el.lgDawn.textContent = hhmm(b.dawn);
    el.lgCaf.textContent = b.doses.length ? (b.cafNow + ' mg') : '没喝';
  }

  /* ───────────────────── 画：曲线 ───────────────────── */

  function paintChart(b) {
    var box = el.chart;
    if (!box) return;
    var sim = b.sim;
    if (!sim || !sim.points || !sim.points.length) {
      box.innerHTML = '<div class="al-empty">这一夜还画不出曲线。先把入睡记录补上。</div>';
      return;
    }

    /* viewBox 就地取容器宽度，不靠缩放适配：主区在真实 app 里能到 1100 多，
       固定 720 再放大 1.5 倍会把 8px 的字渲染成 12px，比页面其它地方大一档。 */
    var narrow = (box.clientWidth || 720) < 620;
    var W = Math.round(clamp(box.clientWidth || 720, 420, 1100));
    var LFT = narrow ? 42 : 56, RGT = narrow ? 10 : 16;
    var A1 = 26, A2 = narrow ? 172 : 182;          /* 主轨：1–9 困倦度 */
    var B1 = A2 + 20, B2 = B1 + 28;                /* 自评轨：1–5 */
    var hasCaf = b.doses.length > 0;
    var C1 = B2 + 18, C2 = hasCaf ? C1 + 24 : B2;
    var H = C2 + 30;
    var fs = narrow ? 10 : 8;
    var CAF_MAX = Math.max(110, b.doses.reduce(function (a, d) { return a + d.mg; }, 0));

    var t0 = b.from.getTime(), t1 = b.to.getTime(), span = t1 - t0;
    function X(d) { return LFT + (d.getTime() - t0) / span * (W - LFT - RGT); }
    function ky(k) { return A1 + (k - 1) / 8 * (A2 - A1); }
    function ly(v) { return B2 - (v - 1) / 4 * (B2 - B1); }
    function cy(mg) { return C2 - clamp(mg / CAF_MAX, 0, 1) * (C2 - C1); }

    var out = [];
    out.push('<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="清醒度曲线">');
    out.push('<defs><pattern id="alHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
      '<line class="al-hatch" x1="0" y1="0" x2="0" y2="10"/></pattern></defs>');

    /* 分档底色：越往上越清醒，所以 1–3 在最上面 */
    var bands = [
      { top: ky(1), bot: ky(3), cls: 'b-alert' },
      { top: ky(3), bot: ky(5), cls: 'b-ok' },
      { top: ky(5), bot: ky(7), cls: 'b-sleepy' },
      { top: ky(7), bot: ky(9), cls: 'b-very' }
    ];
    for (var i = 0; i < bands.length; i++) {
      out.push('<rect class="al-band ' + bands[i].cls + '" x="' + LFT + '" y="' + bands[i].top.toFixed(1) +
        '" width="' + (W - LFT - RGT) + '" height="' + (bands[i].bot - bands[i].top).toFixed(1) + '"/>');
    }
    var lines = [3, 5, 7];
    for (var g = 0; g < lines.length; g++) {
      out.push('<line class="al-bline" x1="' + LFT + '" y1="' + ky(lines[g]).toFixed(1) +
        '" x2="' + (W - RGT) + '" y2="' + ky(lines[g]).toFixed(1) + '"/>');
    }

    /* 纵轴刻度：只写 1/3/5/7/9，档位词在图例里 */
    var marks = [1, 3, 5, 7, 9];
    for (var m = 0; m < marks.length; m++) {
      out.push('<text class="al-lab" style="font-size:' + fs + 'px" x="' + (LFT - 6) + '" y="' + (ky(marks[m]) + 3).toFixed(1) +
        '" text-anchor="end">' + marks[m] + '</text>');
    }

    /* 睡眠段：睡着的时候没有清醒度可言，画灰斜纹，不画线 */
    if (b.night) {
      var sx1 = Math.max(X(b.night.bedAt), LFT), sx2 = Math.min(X(b.night.wakeAt), W - RGT);
      if (sx2 > sx1) {
        out.push('<rect class="al-sleep" x="' + sx1.toFixed(1) + '" y="' + A1 + '" width="' + (sx2 - sx1).toFixed(1) + '" height="' + (A2 - A1) + '"/>');
        out.push('<rect fill="url(#alHatch)" x="' + sx1.toFixed(1) + '" y="' + A1 + '" width="' + (sx2 - sx1).toFixed(1) + '" height="' + (A2 - A1) + '"/>');
        if (sx2 - sx1 > 60) {
          var slLab = b.night.hours != null ? ('睡着 ' + round1(b.night.hours) + ' 小时') : '睡着';
          out.push('<text class="al-lab" style="font-size:' + fs + 'px" x="' + ((sx1 + sx2) / 2).toFixed(1) +
            '" y="' + (A1 + 16) + '" text-anchor="middle">' + slLab + '</text>');
        }
      }
    }

    /* 曲线：跳过睡着的点，断开就断了 */
    var pts = sim.points, d = '', pen = false, fd = '', fpen = false;
    var lastX = null, lastY = null, nowMs = b.now.getTime();
    for (var k = 0; k < pts.length; k++) {
      if (pts[k].asleep) { pen = false; fpen = false; continue; }
      var px = X(pts[k].at).toFixed(1), py = ky(pts[k].kss).toFixed(1);
      if (pts[k].at.getTime() > nowMs) {
        if (!fpen) { fd += 'M' + (lastX == null ? px : lastX) + ' ' + (lastY == null ? py : lastY); fpen = true; }
        fd += 'L' + px + ' ' + py;
      } else {
        d += (pen ? 'L' : 'M') + px + ' ' + py;
        pen = true; lastX = px; lastY = py;
      }
    }
    if (d) {
      out.push('<path class="al-glow" d="' + d + '"/>');
      out.push('<path class="al-curve" d="' + d + '"/>');
    }
    if (fd) out.push('<path class="al-curve future" d="' + fd + '"/>');

    /* 最清醒那一刻：只标峰值。谷底就在「现在」旁边，标出来会和现在线挤在一起 */
    var pkX = X(sim.peak.at).toFixed(1);
    out.push('<circle class="al-mark" cx="' + pkX + '" cy="' + ky(sim.peak.kss).toFixed(1) + '" r="3"/>');
    out.push('<text class="al-lab strong" style="font-size:' + fs + 'px" x="' + pkX +
      '" y="' + (ky(sim.peak.kss) - 15).toFixed(1) + '" text-anchor="middle">最清醒 ' + hhmm(sim.peak.at) + '</text>');

    /* 自评轨：5 档，5 在最上面，和主轨同一个方向 */
    out.push('<text class="al-lab" style="font-size:' + fs + 'px" x="' + (LFT + 2) + '" y="' + (B1 - 6) + '">你的自评 1–5</text>');
    var rs = b.ratings.slice().sort(function (a2, b2) { return new Date(a2.at) - new Date(b2.at); });
    var lastId = rs.length ? String(rs[rs.length - 1].id) : '';
    for (var r = 0; r < rs.length; r++) {
      var rt = toDate(rs[r].at);
      if (!rt) continue;
      var on = String(rs[r].id) === lastId ? ' on' : '';
      out.push('<circle class="al-dot' + on + '" cx="' + X(rt).toFixed(1) + '" cy="' + ly(rs[r].level).toFixed(1) +
        '" r="' + (narrow ? 4 : 3.5) + '"/>');
    }

    /* 咖啡因：压成一条细带。只画到「现在」，之后虚线续到终点——它还会一直降 */
    if (hasCaf) {
      var area = '', line = '', started = false;
      var cafFrom = Math.max(t0, b.doses[0].at.getTime());
      for (var s2 = cafFrom; s2 <= nowMs; s2 += 10 * MIN) {
        var cx = X(new Date(s2)).toFixed(1), cyv = cy(cafAt(b.doses, new Date(s2))).toFixed(1);
        area += (started ? 'L' : 'M') + cx + ' ' + cyv;
        line += (started ? 'L' : 'M') + cx + ' ' + cyv;
        started = true;
      }
      if (started) {
        var nowX = X(b.now).toFixed(1);
        out.push('<path class="al-caf" d="' + area + 'L' + nowX + ' ' + C2 + 'L' + X(new Date(cafFrom)).toFixed(1) + ' ' + C2 + 'Z"/>');
        var tail = '';
        for (var s3 = nowMs; s3 <= t1; s3 += 10 * MIN) {
          tail += 'L' + X(new Date(s3)).toFixed(1) + ' ' + cy(cafAt(b.doses, new Date(s3))).toFixed(1);
        }
        out.push('<path class="al-cafline" d="' + line + tail + '" style="stroke-dasharray:2 3; stroke-opacity:.45"/>');
      }
      out.push('<text class="al-lab caf" style="font-size:' + fs + 'px" x="' + (X(b.now) - 5).toFixed(1) +
        '" y="' + (cy(b.cafNow) - 5).toFixed(1) + '" text-anchor="end">' + b.cafNow + ' mg</text>');
    }

    /* 现在 / 天亮：两条竖线贯穿所有轨 */
    var nx = X(b.now), dx = X(b.dawn);
    out.push('<line class="al-now" x1="' + nx.toFixed(1) + '" y1="' + (A1 - 8) + '" x2="' + nx.toFixed(1) + '" y2="' + C2 + '"/>');
    out.push('<text class="al-lab now" style="font-size:' + fs + 'px" x="' + nx.toFixed(1) + '" y="' + (A1 - 12) +
      '" text-anchor="' + (nx > W - 70 ? 'end' : 'middle') + '">现在 ' + hhmm(b.now) + '</text>');
    if (b.dawn.getTime() > t0 && b.dawn.getTime() < t1) {
      out.push('<line class="al-dawn" x1="' + dx.toFixed(1) + '" y1="' + (A1 - 8) + '" x2="' + dx.toFixed(1) + '" y2="' + C2 + '"/>');
      out.push('<text class="al-lab" style="font-size:' + fs + 'px" x="' + dx.toFixed(1) + '" y="' + (C2 + 17) +
        '" text-anchor="end">天亮 ' + hhmm(b.dawn) + '</text>');
    }

    /* 时间轴：每 4 小时一格。贴着右边界、或紧挨「现在」那条线的字让位，格子留着 */
    var step = 4 * HOUR;
    var first = Math.ceil((t0 + 1) / step) * step;
    for (var tt = first; tt <= t1; tt += step) {
      var tickX = X(new Date(tt));
      if (tickX > W - RGT - 16) continue;
      out.push('<line class="al-grid" x1="' + tickX.toFixed(1) + '" y1="' + A1 + '" x2="' + tickX.toFixed(1) + '" y2="' + C2 + '"/>');
      if (tickX > W - RGT - 60) continue;
      if (Math.abs(tickX - nx) < 16) continue;
      out.push('<text class="al-lab axis" style="font-size:' + fs + 'px" x="' + tickX.toFixed(1) + '" y="' + (C2 + 17) +
        '" text-anchor="middle">' + hhmm(new Date(tt)) + '</text>');
    }

    out.push('</svg>');
    box.innerHTML = out.join('');
  }

  /* ───────────────────── 画：结论 / 副读 / 依据 / 卡片 ───────────────────── */

  function paintVerdict(b) {
    if (!el.verdict || !el.read) return;
    var sim = b.sim;
    if (!sim || !sim.now) {
      el.verdict.innerHTML = '这一夜还画不出参考曲线。记一次入睡之后，这里会更贴近你的作息。';
      el.read.innerHTML = '';
      return;
    }
    var ahead = sim.trough.at.getTime() > b.now.getTime();
    var toLow = cafAt(b.doses, sim.trough.at);
    var below = b.doses.length ? firstBelow(b.doses, sim.trough.at) : null;
    var toDawn = round1((b.dawn.getTime() - b.now.getTime()) / HOUR);

    el.verdict.innerHTML = verdictOf({
      awakeH: b.awakeH,
      ahead: ahead,
      low: hhmm(sim.trough.at),
      toLow: toLow,
      below: below,
      blocked: !!below,
      toDawn: toDawn > 0 ? toDawn : 0
    });

    el.read.innerHTML = '参考线的最高点在 <b>' + hhmm(sim.peak.at) + '</b> 附近，之后可能慢慢往下走。' +
      '圆点是你的真实感觉，和曲线对不上很正常，不需要为了贴合它去改答案。';
  }

  /** 从某一刻往后，咖啡因第一次掉到阈值以下是什么时候。找不到给 null，不编时间。 */
  function firstBelow(doses, from) {
    var c = CAF();
    var th = (c && c.THRESHOLD_DEFAULT) || 50;
    /* 已经低于阈值就返回 null。若不加这句，20 mg 也会被报成「05:55 才降到
       50 mg 以下」——那不是预测，是把「已经够了」说成「还差一点」。 */
    if (cafAt(doses, from) < th) return null;
    var t = new Date(from.getTime());
    for (var i = 0; i < 120; i++) {
      t = new Date(t.getTime() + 5 * MIN);
      if (cafAt(doses, t) < th) return t;
      if ((t.getTime() - from.getTime()) / HOUR > 10) break;
    }
    return null;
  }

  function paintBasis(b) {
    if (!el.basis) return;
    var rows = [];
    if (b.night) {
      rows.push(brow(b.night.hours != null ? (round1(b.night.hours) + ' 小时') : '—',
        '睡眠段 · ' + hhmm(b.night.bedAt) + ' → ' + hhmm(b.night.wakeAt) + '，来自入睡三段；补觉不算在里面'));
    } else {
      rows.push(brow('没有记录', '睡眠段 · 暂时按刚睡饱估算，和你的真实情况可能不同'));
    }
    if (b.awakeH != null) {
      rows.push(brow(b.awakeH + ' 小时', '已醒 · 从 ' + hhmm(b.night.wakeAt) + ' 起算，醒得越久越困'));
    }
    var key = b.shiftKey || 'middle';
    rows.push(brow((SHIFT_WORD[key] || '中间型') + ' ' + (b.shift > 0 ? '+' : '') + b.shift + 'h',
      '时型 · 整条曲线的相位跟着右移或左移' + (b.shiftFollowing ? '（跟随生活基准）' : '（本页试算，未写入）')));
    el.basis.innerHTML = rows.join('');
  }

  function brow(v, note) {
    return '<div class="al-brow"><b>' + esc(v) + '</b><span>' + esc(note) + '</span></div>';
  }

  function paintCards(b) {
    if (!el.cards) return;
    var sim = b.sim;
    if (!sim || !sim.now) { el.cards.innerHTML = ''; return; }
    var toDawn = round1((b.dawn.getTime() - b.now.getTime()) / HOUR);
    var atDawn = nearest(sim.points, b.dawn);
    var cards = [
      { k: '参考线最高点', v: hhmm(sim.peak.at), s: '之后只是模型继续往后推', cls: '' },
      {
        k: toDawn > 0 ? '到天亮还有' : '天亮已过',
        v: toDawn > 0 ? (toDawn + '<small>小时</small>') : hhmm(b.dawn),
        s: atDawn ? (hhmm(b.dawn) + ' 天亮 · 那时' + bandOf(atDawn.kss).label) : (hhmm(b.dawn) + ' 天亮'),
        cls: 'is-cool'
      }
    ];
    var html = '';
    for (var i = 0; i < cards.length; i++) {
      html += '<div class="nx-stat ' + cards[i].cls + '"><span>' + cards[i].k + '</span><b>' + cards[i].v + '</b><em>' + cards[i].s + '</em></div>';
    }
    el.cards.innerHTML = html;
  }

  /* ───────────────────── 画：自评列表 ───────────────────── */

  function paintList(b) {
    if (!el.list) return;
    var sim = b.sim;
    if (!b.ratings.length) {
      el.list.innerHTML = '<div class="al-empty">这一夜还没记过感觉。想起来时选一档，按真实感受记就好。</div>';
      return;
    }
    var rows = b.ratings.slice().sort(function (a, bb) { return new Date(bb.at) - new Date(a.at); });
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], lv = levelOf(r.level), rt = toDate(r.at);
      var chip = '';
      if (sim && rt) {
        var pt = nearest(sim.points, rt);
        if (pt) {
          var bd = bandOf(pt.kss);
          chip = '<span class="al-chip b-' + bd.band + '">' + bd.label + '</span>';
        }
      }
      html += '<div class="al-item">' +
        '<span>' + hhmm(rt) + '</span>' +
        '<div class="mid"><b>' + r.level + '/5 · ' + esc(lv.w) + '</b><em>' + esc(lv.d) + '</em></div>' +
        (chip || '<span class="al-chip">—</span>') +
        '</div>';
    }
    el.list.innerHTML = html;
  }

  /* ───────────────────── 画：表单（单独一份，不随 paint 重写时刻） ───────────────────── */

  function paintForm(b) {
    if (!el.level) return;
    var segs = el.level.querySelectorAll('button');
    for (var i = 0; i < segs.length; i++) {
      segs[i].classList.toggle('on', Number(segs[i].getAttribute('data-v')) === state.level);
    }
    if (el.pick) el.pick.textContent = state.level;
    if (el.pickWord) el.pickWord.textContent = levelOf(state.level).w + ' · ' + levelOf(state.level).d;
    if (el.at && !el.at.value) el.at.value = hhmm(b.now);
    if (el.when) {
      el.when.textContent = el.at && el.at.value === hhmm(b.now)
        ? '默认现在，可以回填'
        : '按这一夜算，可以回填';
    }
    if (el.flash) el.flash.textContent = state.flash || '';
    paintShiftSeg(b);
  }

  function paintShiftSeg(b) {
    if (!el.shift) return;
    var key = b.shiftKey || 'middle';
    var btns = el.shift.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', btns[i].getAttribute('data-v') === key);
    }
  }

  /* ───────────────────── 渲染总入口 ───────────────────── */

  function render() {
    if (!el.box) return;
    var b = build();
    state.now = b.now;
    paintHero(b);
    paintWindow(b);
    paintLegend(b);
    paintChart(b);
    paintVerdict(b);
    paintBasis(b);
    paintCards(b);
    paintList(b);
    paintForm(b);
    el.last = b;
  }

  /* ───────────────────── 事件 ───────────────────── */

  /** 输入的钟点落在这个夜里的绝对时刻。>= 入夜钟点算当天，凌晨算次日。 */
  function atOfClock(key, clock) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(clock || '').trim());
    if (!m) return null;
    var h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    var base = keyToDate(key) || new Date(new Date().setHours(0, 0, 0, 0));
    var c = cfg();
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, mi, 0, 0);
    if (h < c.nightStartHour) d.setDate(d.getDate() + 1);
    return d;
  }

  function addRating() {
    var d = D();
    var key = (el.last && el.last.key) || currentKey();
    if (!d || !d.writeAlertness || !key) {
      state.flash = '这一夜还没锚定，先去入睡三段记一次。';
      if (el.flash) el.flash.textContent = state.flash;
      return;
    }
    var when = atOfClock(key, el.at && el.at.value);
    if (!when) {
      state.flash = '时刻格式不对，用 HH:MM。';
      if (el.flash) el.flash.textContent = state.flash;
      return;
    }
    if (when.getTime() > Date.now() + MIN) {
      state.flash = '记的是已经过去的时刻——' + hhmm(when) + ' 还没到。';
      if (el.flash) el.flash.textContent = state.flash;
      return;
    }
    /* 下界用这一夜的入睡时刻：比它再早的时刻属于上一夜，写进来会把两夜混成一堆。
       没有入睡记录时退到入夜钟点，仍然挡在「这一夜」的门口。 */
    var night = (el.last && el.last.night) || mainSleep();
    var keyStart = atOfClock(key, pad2(cfg().nightStartHour) + ':00');
    var lo = night ? night.bedAt.getTime() : (keyStart ? keyStart.getTime() : Date.now() - 12 * HOUR);
    if (when.getTime() < lo - 30 * MIN) {
      state.flash = '这一夜从 ' + hhmm(new Date(lo)) + ' 算起，更早的时刻归上一夜。';
      if (el.flash) el.flash.textContent = state.flash;
      return;
    }
    try {
      d.writeAlertness(state.level, { at: when, nightKey: key });
      state.flash = '记下了：' + hhmm(when) + ' · ' + state.level + '/5';
      toast('清醒度已记下');
      render();
      if (el.flash) el.flash.textContent = state.flash;
    } catch (e) {
      state.flash = '没记上：' + (e && e.message ? e.message : '数据层拒绝了这次写入');
      if (el.flash) el.flash.textContent = state.flash;
    }
  }

  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('[data-al-back]')) {
      if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection();
      else if (App.go) App.go('tools');
      return;
    }
    if (t.closest('[data-al-ledger]')) {
      if (App.go) App.go('debt');
      return;
    }
    if (t.closest('[data-al-how]')) {
      var box = document.getElementById('al-how-block');
      var det = document.getElementById('al-how');
      if (det) det.open = true;
      if (box && box.scrollIntoView) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (t.closest('[data-al-rate]')) {
      if (el.at) {
        el.at.value = hhmm(new Date());
        el.at.focus();
      }
      return;
    }
    if (t.closest('[data-al-tune]')) {
      if (App.Auth && App.Auth.openBaselineEditor) App.Auth.openBaselineEditor();
      else toast('去「我的 → 生活基准 → 作息」里改时型');
      return;
    }

    var lb = t.closest('#al-level button');
    if (lb) {
      state.level = Number(lb.getAttribute('data-v')) || 3;
      paintForm(el.last || build());
      return;
    }

    var sb = t.closest('#al-shift button');
    if (sb) {
      var v = sb.getAttribute('data-v');
      var s = (BASE() && BASE().chronotypeShift) ? BASE().chronotypeShift() : null;
      var baseKey = (s && s.key) || 'middle';
      state.shiftKey = v;
      /* 点回自己那一档就重新跟随生活基准，免得「试算」变成隐形设置 */
      state.shift = (v === baseKey) ? null : (v === 'early' ? -1.5 : v === 'late' ? 1.5 : 0);
      render();
      return;
    }

    if (t.closest('#al-add')) {
      addRating();
      return;
    }
  }

  function onInput(e) {
    if (!e.target) return;
    if (e.target.id === 'al-at' && el.when) {
      el.when.textContent = e.target.value === hhmm(new Date()) ? '默认现在，可以回填' : '按这一夜算，可以回填';
    }
  }

  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      resizeTimer = null;
      if (el.last && el.box && document.contains(el.box)) paintChart(el.last);
    }, 160);
  }

  function bind() {
    if (bound) return;
    el.box = document.getElementById('view-alert');
    if (!el.box) return;
    bound = true;
    shell();
    el.box.addEventListener('click', onClick);
    el.box.addEventListener('input', onInput);
    window.addEventListener('resize', onResize);
  }

  function open(nightKey) {
    state.focusKey = nightKey || null;
    if (App.go) App.go('alert'); else { bind(); render(); }
  }

  App.Night = App.Night || {};
  App.Night.alertness = {
    render: function () { bind(); render(); },
    bind: bind,
    open: open,
    reload: function () { render(); }
  };
})(window);
