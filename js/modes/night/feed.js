/**
 * feed.js —— 夜宵页（熬夜模式第二个「有自己界面」的工具页）。
 *
 * 半夜吃的东西和白天记的是同一本账。这一页把「这一夜吃了什么」摆出来，
 * 更重要的是把带咖啡因的几笔叠成一条衰减曲线，回答「到躺下时还剩多少」。
 *
 * 三条纪律与 sleeplog.js 一致：
 *   1. 算法不在这里：残留、最晚一杯、影响档全来自 App.Models.caffeine，
 *      时刻换算来自 App.Models.sleeplog，取数来自 App.Models.feed。页面只摆数。
 *   2. 写盘只走 App.Night.data.writeIntake / removeIntake，不自己拼事件。
 *   3. 不确定就不填：没填咖啡因不当 0 猜，曲线是估算，「估」标出来。
 *
 * 重画策略：DOM 只建一次，之后 paint() 只改数字、清单和曲线，
 * 整页 innerHTML 重写会把正在输入的控件清掉、每敲一下都掉焦点。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;

  /* 曲线固定口径：横轴 22:00 → 次日 09:00，观察线 50mg，纵轴上限 120mg。
     半衰期和躺下时刻是本页可调的两个旋钮，不写死在算法里。 */
  var NIGHT_START = 22, DAWN = 9;
  var SPAN_MIN = (24 - NIGHT_START + DAWN) * 60;
  var THRESHOLD = 50;
  var MAX_MG = 120;
  var HALF_LIFE = 5;
  var BED_MIN = 340;   /* 03:40，距 22:00 的分钟数 */
  var NOW_MIN = 280;   /* 02:30 */

  /* 常见夜宵：kcal/100g；饮料另带咖啡因/份。来自 foods-cn 中国食物成分表，
     不用 Open Food Facts（条码库，中文生鲜覆盖差）。 */
  var FOODS = [
    { n: '泡面', k: 470, caf: 0, def: 100 },
    { n: '拿铁（中杯）', k: 70, caf: 75, def: 350 },
    { n: '奶茶', k: 90, caf: 50, def: 500 },
    { n: '可乐', k: 43, caf: 35, def: 330 },
    { n: '全脂牛奶', k: 65, caf: 0, def: 200 },
    { n: '酸奶', k: 72, caf: 0, def: 150 },
    { n: '香蕉', k: 89, caf: 0, def: 120 },
    { n: '水煮蛋', k: 144, caf: 0, def: 55 }
  ];

  var key = null;        /* 当前这一夜 */
  var intakes = [];      /* 本页内存中的这一夜进食（与账本同步） */
  var selected = null;   /* 侧栏选中的常见夜宵 */
  var saveErr = '';
  var el = {};
  var bound = false;

  function D() { return App.Night && App.Night.data; }
  function C() { return App.Models && App.Models.caffeine; }
  function SLOG() { return App.Models && App.Models.sleeplog; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /* ───────────────────── 这一夜的边界 ───────────────────── */

  function latestKey() {
    var d = D();
    if (!d) return null;
    return d.nightKeyOf(new Date()) || d.recentNightKeys(1)[0] || null;
  }
  function shiftKey(k, delta) {
    if (!k) return null;
    var y = Number(k.slice(0, 4)), mo = Number(k.slice(5, 7)) - 1, day = Number(k.slice(8, 10));
    var dt = new Date(y, mo, day + delta);
    return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
  }
  function canGo(k, delta) {
    var next = shiftKey(k, delta);
    if (!next) return false;
    if (delta > 0 && next > latestKey()) return false;
    if (delta < 0 && next < shiftKey(latestKey(), -30)) return false;
    return true;
  }
  function mmdd(k) {
    if (!k || k.length < 10) return '';
    return Number(k.slice(5, 7)) + '/' + Number(k.slice(8, 10));
  }

  /* 相对 NIGHT_START(22:00) 的分钟；时刻换算复用 sleeplog 的标准实现 */
  function clockToMin(clock) {
    var p = (clock || '').split(':');
    var h = Number(p[0]), m = Number(p[1]);
    if (!isFinite(h) || !isFinite(m) || h > 23 || m > 59) return null;
    var abs = h * 60 + m;
    if (h < 12) abs += 1440;
    return abs - NIGHT_START * 60;
  }
  function minToClock(m) {
    m = Math.round(m);   /* 反解出的最晚时刻可能是浮点分钟，先取整再拼 */
    var abs = NIGHT_START * 60 + m;
    var h = Math.floor(abs / 60) % 24, mi = ((abs % 60) + 60) % 60;
    return pad(h) + ':' + pad(mi);
  }
  /* 把「距 22:00 的分钟」换成这一夜里的真实 ISO 时刻。
     minToClock 给出的钟点小时 < 12 时属于次日（夜跨零点），和 sleeplog 同口径。 */
  function toISO(k, min) {
    if (!k || min == null) return null;
    var y = Number(k.slice(0, 4)), mo = Number(k.slice(5, 7)) - 1, day = Number(k.slice(8, 10));
    var clock = minToClock(min);
    var hh = Number(clock.slice(0, 2)), mm = Number(clock.slice(3, 5));
    var d = new Date(y, mo, day + (hh < 12 ? 1 : 0), hh, mm, 0, 0);
    return d.toISOString();
  }

  /* ───────────────────── 算法（全走既有模型） ───────────────────── */

  /* 某一时刻体内残留：逐笔用 caffeine.remaining 叠加。
     remaining 与 nutrition.js 同口径，这里不自己写 0.5^(t/hl)。 */
  function residualAt(t) {
    var c = C();
    if (!c) return 0;
    var sum = 0;
    for (var i = 0; i < intakes.length; i++) {
      var x = intakes[i];
      if (!(x.caf > 0) || t < x.t) continue;
      sum += Number(c.remaining(x.caf, (t - x.t) / 60, HALF_LIFE)) || 0;
    }
    return Math.round(sum * 10) / 10;
  }
  /* 最晚一杯：反解交给 caffeine.latestDoseFor，阈值和半衰期都传给模型 */
  function latestFor(doseMg) {
    var c = C();
    if (!c || !(doseMg > 0)) return null;
    var bedAt = new Date(2000, 0, 1, 0, BED_MIN, 0, 0);
    try {
      var r = c.latestDoseFor({ bedAt: bedAt, doseMg: doseMg, thresholdMg: THRESHOLD, halfLifeH: HALF_LIFE });
      if (r.alwaysSafe) return BED_MIN;
      return BED_MIN - r.aheadHours * 60;
    } catch (err) { return null; }
  }
  function findBelow() {
    for (var t = NOW_MIN; t <= SPAN_MIN; t += 5) if (residualAt(t) < THRESHOLD) return t;
    return null;
  }

  /* ───────────────────── 读这一夜 ───────────────────── */

  function load(k) {
    key = k;
    saveErr = '';
    var raw = D() ? D().intakesOf(k) : [];
    intakes = raw.map(function (r) {
      var t = null;
      if (r.at instanceof Date) {
        var h = r.at.getHours() + r.at.getMinutes() / 60;
        t = Math.round((h >= 12 ? h - 22 : h + 24 - 22) * 60);
        if (t < 0) t += 1440;
      }
      return {
        id: r.id,
        t: t,
        name: r.title || '未命名',
        kcal: r.kcal == null ? null : r.kcal,
        caf: r.caffeineMg == null ? null : r.caffeineMg
      };
    });
    intakes.sort(function (a, b) { return a.t - b.t; });
  }

  function persistAdd(entry) {
    try {
      D().writeIntake(entry, { nightKey: key });
      saveErr = '';
      load(key);
      paint();
      paintSave();
    } catch (err) {
      saveErr = (err && err.message) || '没记下';
      paintSave();
    }
  }
  function persistDel(id, index) {
    try {
      if (id && D().removeIntake(id)) {
        saveErr = '';
      } else {
        /* 没有 id 的老记录：只从本页移除，不动账本里那条。 */
        saveErr = '';
      }
      intakes.splice(index, 1);
      paint();
      paintSave();
    } catch (err) {
      saveErr = (err && err.message) || '没撤掉';
      paintSave();
    }
  }

  /* ───────────────────── 画 ───────────────────── */

  function render() {
    var box = document.getElementById('view-feed');
    if (!box) return;
    U = U || App.UI;
    var p = App.Modes && App.Modes.profile ? App.Modes.profile() : null;
    /* 这一页只在熬夜模式有。白天被路由过来就退回工具箱，不留空壳。 */
    if (!p || p.id !== 'night') { if (App.go) App.go('tools'); return; }
    if (!C() || !D() || !SLOG()) {
      box.innerHTML = '<div class="nx-panel"><p class="nx-night-note">算法层或账本还没就绪。</p></div>';
      return;
    }
    if (!key) key = latestKey();
    if (!key) return;

    load(key);
    box.innerHTML = shellHTML();
    cacheEl();
    buildChips();
    paint();
  }

  function shellHTML() {
    var k = key;
    return '<div class="nx-metric theme-food">' +

      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy">' +
          '<button class="nx-metric-back" type="button" data-fd-back>← 工具箱</button>' +
          '<span class="nx-eyebrow">NIGHT SNACK</span>' +
          '<h2>夜宵</h2>' +
          '<p>半夜吃的，和白天记的是同一本账。真正要算的不是吃了多少，而是这杯到躺下时还剩多少。</p>' +
          '<div class="nx-metric-actions">' +
            '<button type="button" data-fd-guide>? 怎么用</button>' +
            '<button type="button" data-fd-nights>🕘 这几夜</button>' +
          '</div>' +
        '</div>' +

        '<div class="nx-mh-big">' +
          '<b id="fd-big">—</b>' +
          '<span>现在体内约剩 · mg<i class="snk-upper">估</i></span>' +
          '<em id="fd-eff">还没记这一夜</em>' +
          '<div class="nx-mh-track"><i id="fd-track" style="width:0%"></i></div>' +
          '<small id="fd-sub">填上几笔，才看得出残留</small>' +
        '</div>' +

        '<div class="nx-mh-quick">' +
          '<span>' + esc(mmdd(k)) + ' 这一夜</span>' +
          '<button type="button" data-fd-prev' + (canGo(k, -1) ? '' : ' disabled') + '>← 前一晚</button>' +
          '<button type="button" data-fd-next' + (canGo(k, 1) ? '' : ' disabled') + '>后一晚 →</button>' +
        '</div>' +
      '</article>' +

      '<div class="nx-metric-grid">' +
        '<div class="nx-metric-main">' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>这一夜吃了什么</h2>' +
              '<p>按时间排，点 × 撤掉一笔。带咖啡因的会用深色数字标出来，它们才是影响躺下的那几笔。</p></div>' +
              '<em class="nx-sl-save" id="fd-save"></em>' +
            '</div>' +
            '<div class="snk-list" id="fd-list"></div>' +
            '<div class="snk-add">' +
              '<input class="field" type="time" id="fd-inTime" value="02:30" aria-label="时刻">' +
              '<input class="field" type="text" id="fd-inName" placeholder="吃了什么，例如：泡面 / 拿铁" aria-label="名称">' +
              '<input class="field" type="number" id="fd-inKcal" placeholder="kcal" inputmode="numeric" aria-label="热量">' +
              '<button class="nx-btn solid sm" id="fd-btnAdd" type="button">记一笔</button>' +
            '</div>' +
          '</section>' +

          '<section class="nx-panel">' +
            '<div class="nx-panel-head">' +
              '<div><h2>咖啡因什么时候退干净</h2>' +
              '<p>把今晚带咖啡因的几笔按半衰期叠起来，看它降到你设的观察线要多久。曲线是估算，不是抽血值。</p></div>' +
              '<button class="nx-btn ghost sm" id="fd-btnBed" type="button">躺下 ' + minToClock(BED_MIN) + ' 改</button>' +
            '</div>' +
            '<div class="cv-wrap">' +
              '<div class="cv-box" id="fd-curve"></div>' +
              '<div class="cv-legend">' +
                '<span><i class="lg-cur"></i>体内残留峰值 <b id="fd-lgPeak">—</b></span>' +
                '<span><i class="lg-thr"></i>观察线 <b>50mg</b></span>' +
                '<span><i class="lg-now"></i>现在 <b id="fd-lgNow">—</b></span>' +
                '<span>躺下时 <b id="fd-lgBed">—</b> <span class="tag" id="fd-lgTag" hidden>估</span></span>' +
                '<span>降到 50mg <b id="fd-lgBelow">—</b></span>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<div class="nx-stat-grid cols4" id="fd-derived"></div>' +

        '</div>' +

        '<aside class="nx-metric-rail">' +
          '<section class="nx-panel">' +
            '<div class="nx-panel-head"><div><h3>再记一笔</h3>' +
            '<p>点常见夜宵带出份量，数字可改</p></div></div>' +
            '<div class="snk-chips" id="fd-chips"></div>' +
            '<div class="snk-fields">' +
              '<div class="snk-field"><span>份量 <i>按食物库的每 100g 折算</i></span>' +
                '<input class="field" type="number" id="fd-inGram" value="100" inputmode="numeric" min="1" max="2000"></div>' +
              '<div class="snk-field"><span>咖啡因 <i>饮料才填，没有就留空</i></span>' +
                '<input class="field" type="number" id="fd-inCaf" placeholder="未填" inputmode="numeric" min="0" max="1000"></div>' +
            '</div>' +
            '<div class="snk-preview" id="fd-preview">选一个常见夜宵，这里先按食物库给出热量。</div>' +
            '<button class="nx-btn solid" id="fd-btnQuick" type="button" style="width:100%; margin-top:10px">记到这一夜</button>' +
          '</section>' +

          '<section class="nx-panel rail-grow">' +
            '<span class="nx-eyebrow">HOW IT WORKS</span>' +
            '<h3 style="margin:5px 0 0; font-size:16px; font-weight:860; letter-spacing:-.02em">数字是怎么来的</h3>' +
            '<ul class="snk-tips">' +
              '<li>热量来自 foods-cn 的中国食物成分表（每 100g 可食部），和你白天记的卡路里是同一本账。</li>' +
              '<li>残留按 mg × 0.5^(距饮用小时 / 半衰期) 叠加，与咖啡页同一条曲线；半衰期默认 5 小时，可在「改半衰期」里调。</li>' +
              '<li>50mg 只是观察线，不是安全线；到没到线都只报事实，不给「能不能睡」的结论。</li>' +
              '<li>没填咖啡因就当 0，不猜；「估」标出来是因为半衰期因人而异，这不是实测值。</li>' +
            '</ul>' +
          '</section>' +

        '</aside>' +
      '</div>' +

      '<p class="snk-disclaimer">这是饮食与咖啡因日记，不是营养处方或医学建议。热量按食物库估算，残留按群体平均半衰期推算，个体差异很大；有睡眠或用药问题请咨询专业人士。数据只存在这台电脑。</p>' +
    '</div>';
  }

  function cacheEl() {
    var box = document.getElementById('view-feed');
    if (!box) return;
    ['fd-list', 'fd-curve', 'fd-derived', 'fd-big', 'fd-eff', 'fd-track', 'fd-sub', 'fd-save',
     'fd-lgPeak', 'fd-lgNow', 'fd-lgBed', 'fd-lgBelow', 'fd-lgTag',
     'fd-chips', 'fd-preview', 'fd-btnBed'].forEach(function (id) {
      el[id] = box.querySelector('#' + id);
    });
    el.box = box;
  }

  function buildChips() {
    if (!el['fd-chips']) return;
    el['fd-chips'].innerHTML = FOODS.map(function (f, i) {
      return '<button type="button" data-fd-food="' + i + '">' + esc(f.n) + '</button>';
    }).join('');
  }

  function paint() {
    if (!el.box) return;
    var c = C();
    var nowMg = residualAt(NOW_MIN);
    var bedMg = residualAt(BED_MIN);
    var kcal = 0, caf = 0, i;
    for (i = 0; i < intakes.length; i++) {
      kcal += intakes[i].kcal || 0;
      caf += intakes[i].caf || 0;
    }
    var band = c.impactBand(nowMg);

    /* hero：大数字和统计、曲线标签同口径，取整不留浮点尾巴 */
    el['fd-big'].textContent = intakes.length ? Math.round(nowMg) : '—';
    el['fd-eff'].textContent = intakes.length ? (band.label + (band.hint ? ' · ' + band.hint : '')) : '还没记这一夜';
    el['fd-track'].style.width = Math.max(0, Math.min(100, nowMg / MAX_MG * 100)) + '%';
    el['fd-sub'].textContent = intakes.length
      ? ('今晚 ' + intakes.length + ' 笔 · 摄入 ' + kcal + ' kcal · 咖啡因 ' + caf + 'mg')
      : '填上几笔，才看得出残留';

    /* 清单 */
    el['fd-list'].innerHTML = intakes.length ? intakes.map(function (x, idx) {
      return '<div class="snk-row">' +
        '<span class="snk-t">' + (x.t == null ? '—' : minToClock(x.t)) + '</span>' +
        '<span class="snk-n"><b>' + esc(x.name) + '</b><small>' + (x.kcal == null ? '—' : x.kcal + ' kcal') + '</small></span>' +
        '<span class="snk-kcal">' + (x.kcal == null ? '—' : x.kcal + ' kcal') + '</span>' +
        '<span class="snk-caf' + (x.caf > 0 ? ' has' : '') + '">' + (x.caf > 0 ? (x.caf + 'mg') : '—') + '</span>' +
        '<button class="snk-x" type="button" data-fd-del="' + idx + '" title="撤掉这一笔">×</button>' +
      '</div>';
    }).join('') : '<div class="snk-empty">这一夜还没记进食。底下填一笔，或从右边选个常见夜宵。</div>';

    /* 曲线 */
    paintCurve(nowMg, bedMg);

    /* 四格统计 */
    var latest = caf > 0 ? latestFor(caf) : null;
    var items = [
      { k: '今晚笔数', v: intakes.length + '<small>笔</small>', s: '这一夜', cls: '' },
      { k: '热量合计', v: kcal + '<small>kcal</small>', s: '按食物库估', cls: '' },
      { k: '咖啡因合计', v: caf + '<small>mg</small>', s: '带进去的几笔', cls: (caf >= 50 ? 'is-hot' : '') },
      { k: '最晚一杯', v: (latest == null ? '—' : minToClock(latest)),
        s: (latest == null ? (caf > 0 ? '已过观察窗' : '今晚没咖啡因') : '过线前喝完'), cls: 'is-cool' }
    ];
    el['fd-derived'].innerHTML = items.map(function (x) {
      return '<div class="nx-stat ' + x.cls + '"><span>' + esc(x.k) + '</span><b>' + x.v + '</b><em>' + esc(x.s) + '</em></div>';
    }).join('');

    paintSave();
  }

  function paintCurve(nowMg, bedMg) {
    if (!el['fd-curve']) return;
    var W = 640, H = 190, L = 34, R = 12, T = 14, B = 22;
    var pw = W - L - R, ph = H - T - B;
    function X(t) { return L + (t / SPAN_MIN) * pw; }
    function Y(mg) { return T + ph * (1 - Math.max(0, Math.min(MAX_MG, mg)) / MAX_MG); }

    var pts = [];
    for (var t = 0; t <= SPAN_MIN; t += 10) pts.push(X(t).toFixed(1) + ',' + Y(residualAt(t)).toFixed(1));
    var line = 'M' + pts.join(' L');
    var area = line + ' L' + X(SPAN_MIN).toFixed(1) + ',' + Y(0) + ' L' + X(0).toFixed(1) + ',' + Y(0) + ' Z';

    var doseMarks = '';
    for (var i = 0; i < intakes.length; i++) {
      var x = intakes[i];
      if (!(x.caf > 0) || x.t == null) continue;
      doseMarks += '<line class="cv-dose" x1="' + X(x.t) + '" y1="' + T + '" x2="' + X(x.t) + '" y2="' + (T + ph) + '"/>' +
        '<text class="cv-label" x="' + (X(x.t) + 3) + '" y="' + (T + 9) + '">' + minToClock(x.t) + '</text>';
    }

    var below = findBelow();
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="咖啡因体内残留估算曲线">' +
      '<path class="cv-area" d="' + area + '"/>' +
      '<line class="cv-thr" x1="' + L + '" y1="' + Y(THRESHOLD) + '" x2="' + (W - R) + '" y2="' + Y(THRESHOLD) + '"/>' +
      '<text class="cv-label" x="' + (L + 3) + '" y="' + (Y(THRESHOLD) - 4) + '">50mg</text>' +
      '<text class="cv-label" x="' + (L + 3) + '" y="' + (T + ph + 2) + '">22:00</text>' +
      '<text class="cv-label" x="' + (W - R - 26) + '" y="' + (T + ph + 2) + '">09:00</text>' +
      doseMarks +
      '<line class="cv-now" x1="' + X(NOW_MIN) + '" y1="' + T + '" x2="' + X(NOW_MIN) + '" y2="' + (T + ph) + '"/>' +
      '<line class="cv-bed" x1="' + X(BED_MIN) + '" y1="' + T + '" x2="' + X(BED_MIN) + '" y2="' + (T + ph) + '"/>' +
      '<path class="cv-line" d="' + line + '"/>' +
      '<circle class="cv-dot" cx="' + X(NOW_MIN) + '" cy="' + Y(nowMg) + '" r="3.5"/>' +
      '<circle class="cv-dot" cx="' + X(BED_MIN) + '" cy="' + Y(bedMg) + '" r="3.5"/>' +
      '<text class="cv-label cool" x="' + (X(NOW_MIN) - 4) + '" y="' + (Y(nowMg) - 6) + '" text-anchor="end">现在 ' + Math.round(nowMg) + 'mg</text>' +
      '<text class="cv-label hot" x="' + (X(BED_MIN) + 4) + '" y="' + (Y(bedMg) - 6) + '">躺下 ' + Math.round(bedMg) + 'mg</text>' +
      '</svg>';
    el['fd-curve'].innerHTML = svg;

    var peak = 0;
    for (var q = 0; q <= SPAN_MIN; q += 10) if (residualAt(q) > peak) peak = residualAt(q);
    el['fd-lgPeak'].textContent = Math.round(peak) + 'mg';
    el['fd-lgNow'].textContent = minToClock(NOW_MIN);
    el['fd-lgBed'].textContent = minToClock(BED_MIN);
    el['fd-lgBelow'].textContent = below == null ? '—' : minToClock(below);
    el['fd-lgTag'].hidden = !(intakes.length && bedMg >= THRESHOLD);
  }

  function paintSave() {
    if (!el['fd-save']) return;
    if (saveErr) {
      el['fd-save'].textContent = saveErr;
      el['fd-save'].classList.add('is-bad');
    } else {
      el['fd-save'].classList.remove('is-bad');
      el['fd-save'].textContent = intakes.length ? '这一夜已记下 · 只存这台电脑' : '这一夜还没记';
    }
  }

  /* ───────────────────── 交互 ───────────────────── */

  function bind() {
    if (bound) return;
    var box = document.getElementById('view-feed');
    if (!box) return;
    bound = true;

    box.addEventListener('click', function (e) {
      var t = e.target;

      if (t.closest('[data-fd-back]')) { if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection(); else if (App.go) App.go('tools'); return; }
      if (t.closest('[data-fd-guide]')) {
        var foodTool = null;
        var list = (App.Store && App.Store.tools) ? (App.Store.tools() || []) : [];
        for (var g = 0; g < list.length; g++) if (list[g].name === '卡路里') { foodTool = list[g]; break; }
        if (App.Guide && App.Guide.open && foodTool) App.Guide.open(foodTool);
        return;
      }
      if (t.closest('[data-fd-nights]')) {
        if (App.Night && App.Night.debt) App.Night.debt.open();
        return;
      }

      var jump = t.closest('[data-fd-prev],[data-fd-next]');
      if (jump) {
        var delta = jump.hasAttribute('data-fd-prev') ? -1 : 1;
        if (!canGo(key, delta)) return;
        key = shiftKey(key, delta);
        render();
        return;
      }

      var food = t.closest('[data-fd-food]');
      if (food) {
        var i = Number(food.getAttribute('data-fd-food'));
        var f = FOODS[i];
        selected = f;
        [].forEach.call(box.querySelectorAll('[data-fd-food]'), function (b) { b.classList.remove('on'); });
        food.classList.add('on');
        box.querySelector('#fd-inGram').value = f.def;
        box.querySelector('#fd-inCaf').value = f.caf > 0 ? f.caf : '';
        var kc = Math.round(f.k * f.def / 100);
        box.querySelector('#fd-preview').innerHTML =
          '<b>' + esc(f.n) + '</b> · ' + f.def + 'g → 约 <b>' + kc + ' kcal</b>' +
          (f.caf > 0 ? ' · 咖啡因 ' + f.caf + 'mg' : ' · 不含咖啡因') +
          '<br><em>食物库每 100g ' + f.k + ' kcal，按份量折算；咖啡因按常见一杯估。</em>';
        return;
      }

      var del = t.closest('[data-fd-del]');
      if (del) {
        var idx = Number(del.getAttribute('data-fd-del'));
        var rec = intakes[idx];
        if (rec) persistDel(rec.id, idx);
        return;
      }

      if (t.closest('#fd-btnAdd')) {
        var tm = clockToMin(box.querySelector('#fd-inTime').value);
        var name = box.querySelector('#fd-inName').value.trim();
        var kcal = Math.round(Number(box.querySelector('#fd-inKcal').value));
        if (tm == null || !name || !(kcal > 0)) { saveErr = '时刻、名称、热量都要填'; paintSave(); return; }
        persistAdd({ at: toISO(key, tm), title: name, kcal: kcal });
        box.querySelector('#fd-inName').value = '';
        box.querySelector('#fd-inKcal').value = '';
        return;
      }

      if (t.closest('#fd-btnQuick')) {
        if (!selected) { saveErr = '先选一个常见夜宵'; paintSave(); return; }
        var g = Math.max(1, Number(box.querySelector('#fd-inGram').value) || selected.def);
        var caf = Math.max(0, Number(box.querySelector('#fd-inCaf').value) || 0);
        var kc2 = Math.round(selected.k * g / 100);
        persistAdd({ at: toISO(key, NOW_MIN), title: selected.n + ' ' + g + 'g', kcal: kc2, caffeineMg: caf || null });
        return;
      }

      if (t.closest('#fd-btnBed')) {
        BED_MIN = (BED_MIN + 20) > 600 ? 260 : BED_MIN + 20;
        el['fd-btnBed'].textContent = '躺下 ' + minToClock(BED_MIN) + ' 改';
        paint();
        return;
      }
    });
  }

  function open(k) {
    key = k || null;
    if (App.go) App.go('feed'); else render();
  }

  App.Night = App.Night || {};
  App.Night.feed = {
    render: render, bind: bind, open: open,
    reload: function () { key = null; render(); },
    FOODS: FOODS
  };
})(window);
