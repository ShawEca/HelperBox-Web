/**
 * judge.js（页面）—— 今夜判断，熬夜模式第六个独立工具页。
 *
 * 这页不判断，只呈现：所有结论走 App.Models.forecast.judge，
 * 明天安排倒推走 App.Models.forecast.plan。首页、工具箱与本页共用
 * App.Night.data.judgeInput，避免三处各算一套「该不该熬」。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var U = null;
  var el = {};
  var bound = false;
  var state = { firstAt: '', what: '', important: true, level: null, flash: '', laterUntil: null };

  function D() { return App.Night && App.Night.data; }
  function F() { return App.Models && App.Models.forecast; }
  function esc(s) {
    if (U && U.esc) return U.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmm(d) {
    var t = d instanceof Date ? d : new Date(d);
    if (isNaN(t.getTime())) return '—';
    return pad2(t.getHours()) + ':' + pad2(t.getMinutes());
  }
  function dateInput(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function tomorrowAt(value, now) {
    var p = String(value || '').split(':');
    var n = App.Modes && App.Modes.NIGHT || {};
    var dawn = n.dawnHour == null ? 7 : Number(n.dawnHour);
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(p[0]) || 0, Number(p[1]) || 0, 0, 0);
    if (now.getHours() >= dawn || d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return d;
  }
  function duration(min) {
    if (min == null) return '—';
    var m = Math.max(0, Math.round(min));
    var h = Math.floor(m / 60), r = m % 60;
    return h ? (h + '<small>小时</small>' + (r ? r + '<small>分</small>' : '')) : (r + '<small>分钟</small>');
  }
  function awakeHours(input) {
    if (!input || !input.segments || !input.segments.length) return null;
    var wake = input.segments[input.segments.length - 1].wakeAt;
    var h = (input.now.getTime() - wake.getTime()) / 3600000;
    return h >= 0 ? Math.round(h * 10) / 10 : null;
  }
  function currentKey() {
    var d = D();
    return d.nightKeyOf(new Date()) || d.recentNightKeys(1)[0] || null;
  }

  var COPY = {
    stop: {
      title: '把这一夜收掉，剩下的明天再说。',
      note: '现在只处理收尾：保存文件、回一条消息、把明天要用的东西摆好。难决定的事留到明天。',
      action: '我就到这里 · 收掉今夜'
    },
    care: {
      title: '把手上这一件做完，就别再开新的。',
      note: '给自己一道界线：只处理手上这一件。做完就停，不再追加第二件。',
      action: '只做收尾 · 收掉今夜'
    },
    steady: {
      title: '可以按原计划走，记得留出躺下的时间。',
      note: '继续做正事，但每 40 分钟起身一次。到了建议躺下的时间，就把手上的进度存好。',
      action: '我先收好 · 结束今夜'
    },
    unknown: {
      title: '先给我一个你的感觉，我再给建议。',
      note: '这一夜的记录还不够。先在右侧记一下 1–5 的自评，或补一次入睡三段。',
      action: '先记一下我的状态'
    },
    day: {
      title: '这一夜已经过去，下面只作回看。',
      note: '白天不判断「该不该熬」。你可以补记昨夜，等入夜后再看新的建议。',
      action: '返回今夜页'
    }
  };

  function shell() {
    return '<div class="nx-metric theme-jd"><article class="nx-metric-hero jd-hero">' +
      '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-jd-back>← 工具箱</button>' +
      '<span class="nx-eyebrow">TONIGHT\'S CALL</span><h2>今夜判断</h2>' +
      '<p>把睡眠债、现在的状态、咖啡因和明天的安排放在一起，只给一个建议，不替你决定。</p>' +
      '<div class="nx-metric-actions"><button type="button" data-jd-scroll="jd-basis">判断依据</button>' +
      '<button type="button" data-jd-scroll="jd-tomorrow">明天的安排</button></div></div>' +
      '<div class="nx-mh-big jd-big"><span class="jd-kicker">现在的建议</span><b id="jd-label">—</b>' +
      '<em id="jd-sub">正在看这一夜的记录</em><div class="jd-meter"><i id="jd-meter"></i></div>' +
      '<small id="jd-until">—</small></div>' +
      '<div class="nx-mh-quick"><span id="jd-now">—</span><button id="jd-sleepy" type="button">我现在很困</button>' +
      '<button type="button" data-jd-scroll="jd-tomorrow">改明天安排</button></div></article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
      '<section class="nx-panel jd-callout"><div class="nx-panel-head"><div><span class="nx-eyebrow">先做这一件事</span>' +
      '<h2 id="jd-action-title">—</h2><p id="jd-action-text">—</p></div>' +
      '<span class="jd-updated" id="jd-updated">—</span></div><div class="jd-actions">' +
      '<button class="nx-btn solid" id="jd-close" type="button">—</button>' +
      '<button class="nx-btn ghost" id="jd-later" type="button">还想再待一会儿</button>' +
      '<span class="jd-safe">不会强迫你，只记下你的选择</span></div>' +
      '<div class="jd-flash" id="jd-flash" role="status" aria-live="polite"></div></section>' +
      '<section class="nx-panel"><div class="nx-panel-head"><div><h2>为什么是这个建议</h2>' +
      '<p>只说会影响今晚决定的事。每一条都能点开看来源。</p></div></div>' +
      '<div class="jd-reasons" id="jd-reasons"></div></section>' +
      '<section class="nx-panel"><div class="nx-panel-head"><div><h2>如果你还想再待一会儿</h2>' +
      '<p id="jd-plan-sub">—</p></div><div class="jd-plan-badge"><span>建议躺下</span><b id="jd-bedtime">—</b></div></div>' +
      '<div class="jd-timeline" id="jd-timeline"></div><p class="jd-plan-note" id="jd-plan-note">—</p></section>' +
      '<div class="nx-stat-grid cols2"><div class="nx-stat is-hot"><span>离天亮</span><b id="jd-dawn-stat">—</b>' +
      '<em id="jd-dawn-sub">—</em></div><div class="nx-stat"><span>连续醒着</span><b id="jd-awake-stat">—</b>' +
      '<em id="jd-awake-sub">—</em></div></div></div>' +
      '<aside class="nx-metric-rail"><section class="nx-panel" id="jd-basis"><div class="nx-panel-head"><div>' +
      '<h3>今晚的依据</h3><p>缺什么就明说，不拿猜测补位</p></div></div>' +
      '<div class="jd-basis" id="jd-basis-rows"></div><div class="jd-rate" id="jd-rate-box">' +
      '<span>你现在有多清醒？</span><div class="jd-levels" id="jd-levels">' +
      '<button type="button" data-v="1">1</button><button type="button" data-v="2">2</button>' +
      '<button type="button" data-v="3">3</button><button type="button" data-v="4">4</button>' +
      '<button type="button" data-v="5">5</button></div><small>1 最困，5 最清醒。只记你的感觉。</small></div></section>' +
      '<section class="nx-panel" id="jd-tomorrow"><div class="nx-panel-head"><div><h3>明天第一件事</h3>' +
      '<p>用它倒推今晚该几点停</p></div></div>' +
      '<label class="jd-field"><span>几点开始</span><div class="jd-input"><input id="jd-first-at" type="time" value="09:00"><em>明天</em></div></label>' +
      '<label class="jd-field"><span>是什么事</span><div class="jd-input"><input id="jd-first-what" type="text" value="出门" maxlength="16" placeholder="例如：出门"></div></label>' +
      '<div class="jd-field"><span>重要程度</span><div class="jd-seg jd-importance" id="jd-importance">' +
      '<button type="button" data-v="important" class="on">重要 · 要留余量</button>' +
      '<button type="button" data-v="normal">一般 · 正常准备</button></div></div>' +
      '<div class="jd-tomorrow-result"><span>洗漱、路上和缓冲共 <b id="jd-prep">70</b> 分钟</span>' +
      '<strong>最晚 <b id="jd-latest">—</b> 躺下</strong></div>' +
      '<button class="nx-btn ghost jd-save-plan" id="jd-save-plan" type="button">保存这个安排</button></section>' +
      '<section class="nx-panel rail-grow"><span class="nx-eyebrow">HOW IT WORKS</span>' +
      '<h3 class="jd-how-title">它不会替你拍板</h3><p class="jd-how-intro">建议会随记录变化。你随时可以继续，也可以现在结束。</p>' +
      '<details class="jd-how"><summary>展开看细节</summary><ul>' +
      '<li>先看<b>睡眠债</b>：最近几夜累积欠了多少，睡够的夜会抵掉一部分。</li>' +
      '<li>再看<b>现在的状态</b>：你的自评和睡眠节律模型并排看，不把两套尺子硬换算。</li>' +
      '<li>咖啡因算到<b>天亮</b>，不是算到现在——夜里喝的东西，代价落在睡点上。</li>' +
      '<li>明天的第一件事只用来<b>倒推收尾时间</b>，不会替你修改日历。</li>' +
      '</ul></details></section></aside></div>' +
      '<p class="jd-disclaimer">这是生活安排建议，不是医疗诊断。它不知道你白天晒没晒太阳、有没有生病，也不替代你的感受。长期失眠、白天功能明显受影响，请找医生。数据只存在这台电脑。</p></div>';
  }

  function build() {
    var input = D().judgeInput();
    var result = F().judge(input);
    var plan = null;
    var firstAt = null;
    if (input.live) {
      firstAt = tomorrowAt(state.firstAt || '09:00', input.now);
      plan = F().plan({ now: input.now, firstAt: firstAt, dawn: input.atDawn, prepMinutes: D().PLAN_PREP[state.important ? 'important' : 'normal'] });
    }
    return { input: input, result: result, plan: plan, firstAt: firstAt };
  }

  function basisRow(k, v, missing) {
    return '<div class="jd-basis-row"><span>' + esc(k) + '</span><b class="' + (missing ? 'miss' : '') + '">' + esc(v) + '</b></div>';
  }

  function reasonRows(b) {
    var r = b.result, x = b.input, out = [];
    var debt = r.detail.debt;
    out.push({
      ico: '☾', cls: debt && debt.hours >= 6 ? '' : 'neutral', title: '睡眠债',
      sub: debt ? '最近 ' + (debt.nights || []).length + ' 夜滚动，睡够的夜会抵账' : '还没有完整的逐夜睡眠记录',
      value: debt ? debt.hours + ' 小时' : '还没记', tag: debt ? (debt.hours >= 6 ? '已经该留神' : debt.hours >= 3 ? '开始欠着' : '还撑得住') : '缺数据',
      detail: debt ? '这一轮累计欠了 ' + debt.hours + ' 小时。账本是滚动口径：遇到睡够的夜就清零并停下。' : '去入睡三段补一次时间。没有记录时，不把「不知道」当成「没欠」。'
    });
    var self = r.detail.self;
    out.push({
      ico: '◌', cls: self && self <= 2 ? '' : 'cool', title: '现在的状态 · 自评',
      sub: self ? '只代表你的感觉，节律模型另算' : '这一夜还没有自评',
      value: self ? self + '/5' : '—', tag: self ? (self <= 2 ? '很困' : self === 3 ? '一般' : '挺清醒') : '待补充',
      detail: self ? '你最近一次自评是 ' + self + '/5。它和模型是两套尺子，不硬换算；你自己的感受优先。' : '在下方选 1–5。1 最困，5 最清醒，只记你的感觉。'
    });
    var caf = r.detail.caffeine;
    out.push({
      ico: '∿', cls: caf ? 'warm' : 'neutral', title: '咖啡因',
      sub: caf ? caf.doseCount + ' 杯 · 算到天亮，不只看现在' : '这一夜没有记录带咖啡因的饮食',
      value: caf ? Math.round(caf.mgAtDawn) + ' mg' : '—', tag: caf ? '天亮时' : '缺数据',
      detail: caf ? '现在约 ' + Math.round(caf.mgNow) + ' mg，到天亮约 ' + Math.round(caf.mgAtDawn) + ' mg。再补一杯，代价会落在睡点上。' : '没记不代表绝对是 0 mg。喝过的话，去夜宵页补一笔。'
    });
    out.push({
      ico: '◷', cls: 'neutral', title: '明天第一件事', sub: b.plan ? '用来倒推收尾时间' : '保存安排后参与倒推',
      value: b.plan ? hhmm(b.firstAt) : '—', tag: b.plan ? (state.what || '这件事') : '待安排',
      detail: b.plan ? (b.plan.capped
        ? '按明天 ' + hhmm(b.firstAt) + ' 的「' + (state.what || '这件事') + '」倒推，准备共 ' + b.plan.prepMinutes + ' 分钟，会晚于天亮，所以按天亮收尾。'
        : '按明天 ' + hhmm(b.firstAt) + ' 的「' + (state.what || '这件事') + '」倒推，准备共 ' + b.plan.prepMinutes + ' 分钟。') : '明天第一件事只用来倒推时间，不会替你修改日历。'
    });
    return out;
  }

  function paintReasons(rows) {
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      html += '<button class="jd-reason" type="button" aria-expanded="false">' +
        '<span class="jd-reason-ico ' + r.cls + '">' + r.ico + '</span>' +
        '<span class="jd-reason-main"><b>' + esc(r.title) + '</b><span>' + esc(r.sub) + '</span></span>' +
        '<span class="jd-reason-val"><b>' + esc(r.value) + '</b><span>' + esc(r.tag) + '</span></span>' +
        '<span class="jd-reason-detail" hidden>' + esc(r.detail) + '</span></button>';
    }
    el.reasons.innerHTML = html;
  }

  function paintTimeline(b) {
    if (!b.plan || !b.input.live) {
      el.timeline.innerHTML = '<div class="jd-stop"><b>—</b><span>保存明天安排后显示收尾时间线</span></div>';
      return;
    }
    var now = b.input.now, latest = b.plan.latestBedAt, dawn = b.input.atDawn;
    var stops = [
      { at: now, text: '现在 · 只做收尾' },
      { at: new Date(now.getTime() + 20 * 60000), text: '保存进度 · 回消息' }
    ];
    if (b.plan.capped) {
      stops.push({ at: latest, text: b.plan.missed ? '天亮前 · 已错过' : '天亮前 · 必须躺下' });
    } else {
      stops.push({ at: dawn, text: '天亮 · 不再工作' });
      stops.push({ at: latest, text: b.plan.missed ? '建议躺下 · 已错过' : '躺下 · 不再看屏幕' });
    }
    stops.sort(function (a, c) { return a.at - c.at; });
    var html = '';
    for (var i = 0; i < stops.length; i++) html += '<div class="jd-stop"><b>' + hhmm(stops[i].at) + '</b><span>' + esc(stops[i].text) + '</span></div>';
    el.timeline.innerHTML = html;
  }

  function paint() {
    if (!el.box) return;
    var b = build(), r = b.result, x = b.input;
    var c = COPY[r.level] || COPY.unknown;
    state.level = r.level;
    el.label.textContent = r.label;
    el.sub.textContent = r.level === 'day' ? '现在不在夜的窗口里' :
      r.level === 'unknown' ? '记录还不够，先不硬猜' :
      r.level === 'stop' ? '现在不是靠意志硬撑的时候' :
      r.level === 'care' ? '最多再处理一件收尾的事' : '按原计划，但别把最难的事排到现在';
    el.meter.style.width = ({ stop: 86, care: 62, steady: 32, unknown: 50, day: 0 })[r.level] + '%';
    el.until.innerHTML = x.live ? ('离天亮还有 ' + duration(r.minutesToDawn)) : '白天只回看，不生成新的建议';
    el.now.textContent = hhmm(x.now) + ' · ' + (x.live ? '现场判断' : '白天回看');
    el.actionTitle.textContent = c.title;
    el.actionText.textContent = r.level === 'unknown' ? '目前没有足够的个人记录。先记一下你现在有多清醒，或补一次入睡三段；模型不会拿通用曲线替你打包票。' :
      x.live ? (r.reasons.length ? r.reasons[0].text + '。' + c.note : c.note) : c.note;
    el.updated.textContent = hhmm(x.now) + ' 更新';
    el.close.textContent = c.action;
    el.close.disabled = !x.live;
    el.later.disabled = !x.live;
    el.sleepy.disabled = !x.live;
    var napPlan = D() && D().pendingNap ? D().pendingNap() : null;
    var napTip = napPlan && napPlan.extra && napPlan.extra.targetAt
      ? ' 明天这一觉已排在 ' + hhmm(new Date(napPlan.extra.targetAt)) + '。'
      : '';
    el.planNote.textContent = c.note + napTip;
    el.flash.textContent = state.flash;

    paintReasons(reasonRows(b));
    var debt = r.detail.debt, caf = r.detail.caffeine, self = r.detail.self;
    var lastNight = debt && debt.nights && debt.nights.length ? debt.nights[0] : null;
    el.basis.innerHTML = basisRow('最近睡眠', lastNight && lastNight.hours != null ? lastNight.hours + ' 小时' : '还没记', !lastNight) +
      basisRow('睡眠债', debt ? debt.hours + ' 小时' : '还不完整', !debt) +
      basisRow('最近自评', self ? self + '/5 · ' + hhmm(x.alertnessAt) : '还没记', !self) +
      basisRow('咖啡因', caf ? caf.doseCount + ' 杯 · 天亮约 ' + Math.round(caf.mgAtDawn) + ' mg' : '还没记录', !caf) +
      basisRow('时型', '跟随生活基准');
    var lv = el.levels.querySelectorAll('button');
    for (var i = 0; i < lv.length; i++) lv[i].classList.toggle('on', Number(lv[i].getAttribute('data-v')) === self);
    el.rateBox.style.display = x.live ? '' : 'none';
    el.firstAt.disabled = !x.live;
    el.firstWhat.disabled = !x.live;
    el.savePlan.disabled = !x.live;

    var awake = awakeHours(x);
    el.dawnStat.innerHTML = x.live ? duration(r.minutesToDawn) : '—';
    el.dawnSub.textContent = x.atDawn ? hhmm(x.atDawn) + ' 天亮 · 按夜的边界收尾' : '没有夜窗口';
    el.awakeStat.innerHTML = awake == null ? '—' : awake + '<small>小时</small>';
    el.awakeSub.textContent = awake == null ? '没有已完成的入睡记录' : '从最近一次醒来起算';
    el.bedtime.textContent = b.plan ? hhmm(b.plan.latestBedAt) : '—';
    el.latest.textContent = b.plan ? hhmm(b.plan.latestBedAt) : '—';
    el.prep.textContent = b.plan ? b.plan.prepMinutes : D().PLAN_PREP[state.important ? 'important' : 'normal'];
    el.planSub.textContent = b.plan ? (b.plan.capped
      ? '按明天 ' + hhmm(b.firstAt) + ' 的第一件事倒推会晚于天亮，最晚天亮前躺下。'
      : '按明天 ' + hhmm(b.firstAt) + ' 的第一件事倒推，最晚 ' + hhmm(b.plan.latestBedAt) + ' 躺下。') : '白天只回看；入夜后可保存明天的安排。';
    var imp = el.importance.querySelectorAll('button');
    for (var j = 0; j < imp.length; j++) imp[j].classList.toggle('on', (imp[j].getAttribute('data-v') === 'important') === state.important);
    paintTimeline(b);
  }

  function refreshPlanFromStore() {
    var d = D(), key = currentKey();
    var saved = d.nightPlanOf(key);
    if (saved && saved.extra) {
      state.firstAt = hhmm(saved.extra.firstAt);
      state.what = saved.extra.what || '';
      state.important = saved.extra.important !== false;
      el.firstAt.value = state.firstAt;
      el.firstWhat.value = state.what;
    }
  }

  function bind() {
    if (bound || !el.box) return;
    bound = true;
    el.box.addEventListener('click', function (e) {
      var back = e.target.closest('[data-jd-back]');
      if (back) { if (App.Hub && App.Hub.openNightSection) App.Hub.openNightSection(); else if (App.go) App.go('tools'); return; }
      var scroll = e.target.closest('[data-jd-scroll]');
      if (scroll) { document.getElementById(scroll.getAttribute('data-jd-scroll')).scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      var reason = e.target.closest('.jd-reason');
      if (reason) {
        var detail = reason.querySelector('.jd-reason-detail');
        var open = detail.hasAttribute('hidden');
        if (open) detail.removeAttribute('hidden'); else detail.setAttribute('hidden', '');
        reason.setAttribute('aria-expanded', open ? 'true' : 'false');
        return;
      }
      var level = e.target.closest('#jd-levels button[data-v]');
      if (level) {
        try {
          D().writeAlertness(Number(level.getAttribute('data-v')), { nightKey: currentKey() });
          state.flash = '已记下：现在 ' + level.getAttribute('data-v') + '/5。建议已更新。';
          paint();
        } catch (err) { state.flash = err.message; paint(); }
        return;
      }
      var imp = e.target.closest('#jd-importance button[data-v]');
      if (imp) { state.important = imp.getAttribute('data-v') === 'important'; paint(); return; }
      if (e.target.closest('#jd-save-plan')) {
        try {
          if (el.firstAt.value) state.firstAt = el.firstAt.value;
          state.what = el.firstWhat.value;
          var b = build();
          D().writeNightPlan({ firstAt: b.firstAt, what: state.what, important: state.important }, { nightKey: b.input.key });
          state.flash = '已保存：明天 ' + hhmm(b.firstAt) + ' 的「' + (state.what || '这件事') + '」。';
          paint();
        } catch (err) { state.flash = err.message; paint(); }
        return;
      }
      if (e.target.closest('#jd-sleepy')) {
        try {
          D().writeAlertness(2, { nightKey: currentKey() });
          state.flash = '已记下：你现在很困。建议改为「该收工了」。';
          paint();
        } catch (err) { state.flash = err.message; paint(); }
        return;
      }
      if (e.target.closest('#jd-later')) {
        state.laterUntil = new Date(Date.now() + 20 * 60000);
        state.flash = '好，再给自己 20 分钟。只做收尾，不开新事；时间到就回来检查。';
        el.planNote.textContent = '20 分钟只做收尾：保存进度、回一条消息、摆好明天要用的东西。时间到就把屏幕关掉。';
        el.flash.textContent = state.flash;
        return;
      }
      if (e.target.closest('#jd-close')) closeNight();
    });
    el.firstAt.addEventListener('change', function () { if (this.value) { state.firstAt = this.value; paint(); } });
    el.firstWhat.addEventListener('input', function () { state.what = this.value; });
  }

  function closeNight() {
    if (state.level === 'day') { if (App.go) App.go('tonight'); return; }
    if (state.level === 'unknown') {
      el.rateBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      state.flash = '先在右侧选一个 1–5 的档位。';
      paint();
      return;
    }
    var key = currentKey();
    U.openModal('<h2>收掉这一夜</h2><p class="sub">写一句收尾，可以留空。收完后仍可回看。</p>' +
      '<textarea class="field" id="jd-close-note" rows="3" placeholder="例如：撑到 3 点，咖啡因还在压着。"></textarea>' +
      '<div class="modal-actions"><button class="btn ghost" id="jd-cancel" type="button">再等等</button>' +
      '<button class="btn primary" id="jd-ok" type="button">收下</button></div>', function (root) {
        var ta = root.querySelector('#jd-close-note');
        if (ta) ta.focus();
        root.querySelector('#jd-cancel').addEventListener('click', function () { U.closeModal(); });
        root.querySelector('#jd-ok').addEventListener('click', function () {
          try {
            var input = D().judgeInput();
            D().closeNight(ta ? ta.value : '', { nightKey: key, debtBefore: input.debt ? input.debt.hours : null });
            U.closeModal();
            state.flash = '已收掉今夜。剩下的明天再说。';
            paint();
          } catch (err) { U.toast(err.message); }
        });
      });
  }

  function render() {
    var box = document.getElementById('view-judge');
    if (!box) return;
    U = U || App.UI;
    el.box = box;
    box.innerHTML = shell();
    el.label = document.getElementById('jd-label');
    el.sub = document.getElementById('jd-sub');
    el.meter = document.getElementById('jd-meter');
    el.until = document.getElementById('jd-until');
    el.now = document.getElementById('jd-now');
    el.actionTitle = document.getElementById('jd-action-title');
    el.actionText = document.getElementById('jd-action-text');
    el.updated = document.getElementById('jd-updated');
    el.close = document.getElementById('jd-close');
    el.later = document.getElementById('jd-later');
    el.sleepy = document.getElementById('jd-sleepy');
    el.planNote = document.getElementById('jd-plan-note');
    el.flash = document.getElementById('jd-flash');
    el.reasons = document.getElementById('jd-reasons');
    el.basis = document.getElementById('jd-basis-rows');
    el.levels = document.getElementById('jd-levels');
    el.rateBox = document.getElementById('jd-rate-box');
    el.firstAt = document.getElementById('jd-first-at');
    el.firstWhat = document.getElementById('jd-first-what');
    el.savePlan = document.getElementById('jd-save-plan');
    el.importance = document.getElementById('jd-importance');
    el.bedtime = document.getElementById('jd-bedtime');
    el.latest = document.getElementById('jd-latest');
    el.prep = document.getElementById('jd-prep');
    el.planSub = document.getElementById('jd-plan-sub');
    el.timeline = document.getElementById('jd-timeline');
    el.dawnStat = document.getElementById('jd-dawn-stat');
    el.dawnSub = document.getElementById('jd-dawn-sub');
    el.awakeStat = document.getElementById('jd-awake-stat');
    el.awakeSub = document.getElementById('jd-awake-sub');
    refreshPlanFromStore();
    bind();
    paint();
  }

  function open() { if (App.go) App.go('judge'); else render(); }

  App.Night = App.Night || {};
  App.Night.judge = { render: render, bind: bind, open: open };
})(window);
