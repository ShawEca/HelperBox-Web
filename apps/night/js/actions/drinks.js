/**
 * drinks.js —— 咖啡与饮料的独立页面。
 * 复用现有工具页结构；记录统一经 App.Intake 写快照，不在此另建存储。
 * 所有营养数值均为参考估算，不输出医学安全结论。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var TOOL = null;
  var el = { body: null, tools: null };
  var mode = 'coffee';
  var range = 7;
  var trendMetric = 'sugar';
  var selected = null;
  var editingId = null;
  var bound = false;

  function esc(v) { return U.esc(v); }
  function round(v, digits) {
    var n = Number(v) || 0;
    var k = Math.pow(10, digits == null ? 0 : digits);
    return Math.round(n * k) / k;
  }
  function pad(n) { return ('0' + n).slice(-2); }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function localDateTimeValue(value) {
    var d = value instanceof Date ? value : (value ? new Date(value) : new Date());
    if (isNaN(d.getTime())) d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function dayLabel(key) { return key.slice(5).replace('-', '/'); }
  function isCoffee() { return mode === 'coffee'; }
  function N() { return App.Nutrition; }
  function catalog() {
    return isCoffee() ? N().coffeeCatalog(TOOL) : N().beverageCatalog(TOOL);
  }
  function byName(name) {
    var list = catalog();
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }
  function currentItem() {
    var list = catalog();
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) if (list[i].name === selected) return list[i];
    return list[0];
  }
  function defaultVolume(item) { return Number(item && item.defaultVolumeMl) || (isCoffee() ? 250 : 330); }

  function timeOptions() {
    return [
      { key: 'now', label: '现在', ms: 0 },
      { key: '10m', label: '10 分钟前', ms: 10 * 60000 },
      { key: '30m', label: '30 分钟前', ms: 30 * 60000 },
      { key: '1h', label: '1 小时前', ms: 60 * 60000 }
    ];
  }
  function startedAtFromChoice(choice) {
    var hit = timeOptions().filter(function (x) { return x.key === choice; })[0] || timeOptions()[0];
    return new Date(Date.now() - hit.ms).toISOString();
  }
  function timeChoiceFromEvent(e) {
    var age = Date.now() - new Date(e.startedAt).getTime();
    if (age > 50 * 60000) return '1h';
    if (age > 20 * 60000) return '30m';
    if (age > 5 * 60000) return '10m';
    return 'now';
  }

  /* ---------------- 记录表单 ---------------- */

  function itemOptions(item) {
    return catalog().map(function (x) {
      return '<option value="' + esc(x.name) + '"' + (x.name === item.name ? ' selected' : '') + '>' +
        esc((x.emoji || '') + ' ' + x.name) + '</option>';
    }).join('');
  }

  function formHTML() {
    var item = currentItem();
    var vol = defaultVolume(item);
    var coffeeAmount = item && item.basis === '100ml'
      ? N().caffeineOf(item, { volumeMl: vol })
      : N().caffeineOf(item, { volumeMl: vol, servings: 1 });
    var nutrient = N().beverageNutrients(item, vol);
    return '<section class="dk-card dk-form-card">' +
      '<div class="dk-sec-h"><div><b id="dk-form-title">' + (editingId ? '修改这一笔' : '记一笔') + '</b>' +
      '<span>数值可改，保存时按当时容量折算</span></div>' +
      (editingId ? '<button class="btn ghost sm" id="dk-cancel-edit">取消修改</button>' : '') + '</div>' +
      '<div class="dk-form-grid">' +
        '<label>饮品<select class="field" id="dk-item">' + itemOptions(item) + '</select></label>' +
        '<label>或手动输入名称<input class="field" id="dk-custom-name" maxlength="40" placeholder="选填，例如：瓶装乌龙茶"></label>' +
        '<label>容量（ml）<input class="field" id="dk-volume" type="number" min="1" max="1500" step="10" value="' + vol + '"></label>' +
        (isCoffee()
          ? '<label>份数<input class="field" id="dk-servings" type="number" min="0.5" max="20" step="0.5" value="1"' +
            (item.basis === '100ml' ? ' disabled' : '') + '></label>' +
            '<label>喝下的时刻<input class="field" id="dk-time" type="datetime-local" value="' +
              localDateTimeValue(new Date()) + '"></label>' +
            '<label>咖啡因算法<select class="field" id="dk-caf-mode"><option value="serving"' +
              (item.basis !== '100ml' ? ' selected' : '') + '>按份 / shot</option>' +
              '<option value="per100"' + (item.basis === '100ml' ? ' selected' : '') + '>按 mg/100ml</option></select></label>' +
            '<label id="dk-caf-serving-wrap">每份咖啡因（mg）<input class="field" id="dk-caf-serving" type="number" min="0" max="1000" step="1" value="' +
              (item.mgPerServing == null ? 0 : item.mgPerServing) + '"></label>' +
            '<label id="dk-caf100-wrap">每 100ml 咖啡因（mg）<input class="field" id="dk-caf100" type="number" min="0" max="100" step="1" value="' +
              (item.per100CaffeineMg == null ? 0 : item.per100CaffeineMg) + '"></label>'
          : '<label>记录时间<select class="field" id="dk-time">' + timeOptions().map(function (x) {
              return '<option value="' + x.key + '">' + x.label + '</option>';
            }).join('') + '</select></label>' +
            '<label>总糖 / 100ml（g）<input class="field" id="dk-sugar" type="number" min="0" max="100" step="0.1" value="' + item.per100.sugarG + '"></label>' +
            '<label>钠 / 100ml（mg）<input class="field" id="dk-sodium" type="number" min="0" max="5000" step="1" value="' + item.per100.sodiumMg + '"></label>' +
            '<label>能量 / 100ml（kcal）<input class="field" id="dk-energy" type="number" min="0" max="1000" step="1" value="' + item.per100.energyKcal + '"></label>' +
            '<label>咖啡因 / 100ml（mg，可选）<input class="field" id="dk-caf100" type="number" min="0" max="100" step="1" value="' + item.per100.caffeineMg + '"></label>' +
            '<label>糖类型<select class="field" id="dk-sugar-type"><option value="total"' + (item.sugarType !== 'added' ? ' selected' : '') + '>总糖，添加糖未知</option>' +
              '<option value="added"' + (item.sugarType === 'added' ? ' selected' : '') + '>已知为添加糖</option></select></label>') +
      '</div>' +
      '<div class="dk-preview" id="dk-preview"></div>' +
      '<div class="dk-form-actions"><button class="btn primary" id="dk-save">' + (editingId ? '保存修改' : '记一笔') + '</button>' +
      (isCoffee() && !editingId ? '<button class="btn ghost" id="dk-plan-save">先记入准备清单</button>' : '') +
      '<span class="dk-est">通用参考值与模型估算，以包装标签和个人感受为准</span></div>' +
      '<div class="bd-err" id="dk-error"></div>' +
      '</section>';
  }

  function syncItemFields() {
    var item = currentItem();
    if (!item) return;
    var vol = el.body.querySelector('#dk-volume');
    if (document.activeElement !== vol) vol.value = defaultVolume(item);
    if (isCoffee()) {
      var per100 = el.body.querySelector('#dk-caf100');
      var serving = el.body.querySelector('#dk-caf-serving');
      var modeSel = el.body.querySelector('#dk-caf-mode');
      var servings = el.body.querySelector('#dk-servings');
      if (document.activeElement !== per100) per100.value = item.per100CaffeineMg == null ? N().caffeinePer100(item) : item.per100CaffeineMg;
      if (document.activeElement !== serving) serving.value = item.mgPerServing == null ? 0 : item.mgPerServing;
      modeSel.value = item.basis === '100ml' ? 'per100' : 'serving';
      servings.disabled = modeSel.value === 'per100';
      toggleCafFields();
    } else {
      ['sugar', 'sodium', 'energy', 'caf100'].forEach(function (key) {
        var input = el.body.querySelector('#dk-' + key);
        if (document.activeElement === input) return;
        var map = { sugar: 'sugarG', sodium: 'sodiumMg', energy: 'energyKcal', caf100: 'caffeineMg' };
        input.value = item.per100[map[key]];
      });
      var type = el.body.querySelector('#dk-sugar-type');
      type.value = item.sugarType === 'added' ? 'added' : 'total';
    }
    paintPreview();
  }

  function toggleCafFields() {
    if (!isCoffee()) return;
    var modeSel = el.body.querySelector('#dk-caf-mode');
    var per100Wrap = el.body.querySelector('#dk-caf100-wrap');
    var servingWrap = el.body.querySelector('#dk-caf-serving-wrap');
    var servings = el.body.querySelector('#dk-servings');
    var per100 = modeSel.value === 'per100';
    per100Wrap.hidden = !per100;
    servingWrap.hidden = per100;
    servings.disabled = per100;
  }

  function readForm() {
    var item = currentItem();
    var volumeMl = el.body.querySelector('#dk-volume').value;
    var manualNameEl = el.body.querySelector('#dk-custom-name');
    var manualName = manualNameEl ? manualNameEl.value.trim() : '';
    var input = {
      itemId: manualName ? 'manual' : (item.id || item.name),
      itemName: manualName || item.name,
      volumeMl: volumeMl,
      startedAt: editingId ? (isCoffee() ? undefined : startedAtFromChoice(el.body.querySelector('#dk-time').value))
        : (isCoffee()
            ? new Date(el.body.querySelector('#dk-time').value || Date.now()).toISOString()
            : startedAtFromChoice(el.body.querySelector('#dk-time').value)),
      estimate: true
    };
    if (isCoffee()) {
      input.caffeineMode = el.body.querySelector('#dk-caf-mode').value;
      input.caffeinePer100 = el.body.querySelector('#dk-caf100').value;
      var servingMg = Number(el.body.querySelector('#dk-caf-serving').value) || 0;
      var servingCount = Number(el.body.querySelector('#dk-servings').value) || 1;
      input.caffeineMg = servingMg * servingCount;
      input.servings = servingCount;
    } else {
      input.per100 = {
        sugarG: el.body.querySelector('#dk-sugar').value,
        sodiumMg: el.body.querySelector('#dk-sodium').value,
        energyKcal: el.body.querySelector('#dk-energy').value,
        caffeineMg: el.body.querySelector('#dk-caf100').value
      };
      input.sugarType = el.body.querySelector('#dk-sugar-type').value;
    }
    return input;
  }

  function paintPreview() {
    var box = el.body.querySelector('#dk-preview');
    if (!box) return;
    try {
      var x = App.Intake.normalizeRecord(TOOL, readForm());
      box.innerHTML = isCoffee()
        ? '<b>' + round(x.caffeineMg) + ' mg 咖啡因</b><span>' + round(x.volumeMl) +
          ' ml · 按 1.0 系数约计 ' + x.waterMl + ' ml 补水</span>'
        : '<b>糖 ' + round(x.sugarG, 1) + ' g · 钠 ' + x.sodiumMg + ' mg · ' + x.energyKcal + ' kcal</b>' +
          '<span>咖啡因 ' + round(x.caffeineMg) + ' mg · 约计 ' + x.waterMl + ' ml 补水</span>';
    } catch (e) {
      box.textContent = e.message;
    }
  }

  function saveRecord() {
    var err = el.body.querySelector('#dk-error');
    err.textContent = '';
    try {
      var input = readForm();
      if (isCoffee() && !editingId && new Date(input.startedAt).getTime() > Date.now() + 60000) {
        throw new Error('未来时刻请点“先记入准备清单”，真正喝下后再转成记录');
      }
      if (editingId) {
        var old = App.Intake.findEvent(editingId);
        input.startedAt = old ? old.startedAt : new Date().toISOString();
      }
      App.Intake.save(TOOL, input, editingId);
      U.toast(editingId ? '已保存修改，历史汇总已同步' : '已记下' + TOOL.name);
      editingId = null;
      selected = input.itemName;
      render();
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    } catch (e) {
      err.textContent = e.message;
    }
  }

  function coffeePlans() {
    var s = App.Store.getSettings ? (App.Store.getSettings() || {}) : {};
    return Array.isArray(s.coffeePlansV1) ? s.coffeePlansV1.slice() : [];
  }

  function setCoffeePlans(list) {
    App.Store.setSettings({ coffeePlansV1: list });
  }

  function addCoffeePlan() {
    var err = el.body.querySelector('#dk-error');
    err.textContent = '';
    try {
      if (!isCoffee() || editingId) throw new Error('只有新建咖啡记录时可以加入准备清单');
      var input = readForm();
      var planned = new Date(input.startedAt);
      if (isNaN(planned.getTime())) throw new Error('先选准备喝的时刻');
      delete input.startedAt;
      var preview = App.Intake.normalizeRecord(TOOL, Object.assign({}, input, {
        startedAt: planned.toISOString()
      }));
      var plans = coffeePlans();
      plans.push({
        id: 'coffee_plan_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        plannedAt: planned.toISOString(),
        input: input,
        title: preview.itemName || '咖啡',
        volumeMl: preview.volumeMl,
        caffeineMg: preview.caffeineMg
      });
      setCoffeePlans(plans);
      U.toast('已加入准备清单，还没有算作已经喝下');
      render();
    } catch (e) {
      err.textContent = e.message;
    }
  }

  function completeCoffeePlan(id) {
    var plans = coffeePlans();
    var plan = plans.filter(function (item) { return item.id === id; })[0];
    if (!plan) return;
    try {
      App.Intake.save(TOOL, Object.assign({}, plan.input, { startedAt: new Date().toISOString() }));
      setCoffeePlans(plans.filter(function (item) { return item.id !== id; }));
      U.toast('已转为实际咖啡记录');
      render();
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    } catch (e) {
      var err = el.body.querySelector('#dk-error');
      if (err) err.textContent = e.message;
    }
  }

  function removeCoffeePlan(id) {
    setCoffeePlans(coffeePlans().filter(function (item) { return item.id !== id; }));
    render();
  }

  function coffeePlansHTML() {
    if (!isCoffee()) return '';
    var plans = coffeePlans();
    if (!plans.length) return '';
    return '<section class="dk-card dk-plans"><div class="dk-sec-h"><div><b>准备喝的咖啡</b>' +
      '<span>这里只是计划，不会进入今日摄入和残留；真正喝下后再转为实际记录。</span></div></div>' +
      plans.map(function (plan) {
        return '<div class="dk-plan-row"><div><b>' + esc(plan.title) + '</b><small>' +
          esc(localDateTimeValue(plan.plannedAt).replace('T', ' ')) + ' · ' +
          round(plan.volumeMl) + 'ml · ' + round(plan.caffeineMg) + 'mg 咖啡因</small></div>' +
          '<button class="btn primary sm" type="button" data-dk-plan-done="' + esc(plan.id) + '">已经喝了</button>' +
          '<button class="btn ghost sm" type="button" data-dk-plan-del="' + esc(plan.id) + '">移除</button></div>';
      }).join('') + '</section>';
  }

  function startEdit(id) {
    var e = App.Intake.findEvent(id);
    if (!e) return;
    var x = e.extra || {};
    editingId = id;
    selected = x.itemName;
    range = 7;
    render();
    var item = currentItem();
    if (!item) return;
    el.body.querySelector('#dk-volume').value = x.volumeMl;
    var nameInput = el.body.querySelector('#dk-custom-name');
    if (nameInput && x.itemId === 'manual') nameInput.value = x.itemName || '';
    if (isCoffee()) {
      el.body.querySelector('#dk-caf-mode').value = x.basis === '100ml' ? 'per100' : 'serving';
      el.body.querySelector('#dk-caf100').value = x.per100 && x.per100.caffeineMg;
      var oldServings = Number(x.servings) || 1;
      el.body.querySelector('#dk-caf-serving').value = x.basis === '100ml'
        ? (x.per100 && x.per100.caffeineMg) : (Number(x.caffeineMg) || 0) / oldServings;
      el.body.querySelector('#dk-servings').value = oldServings;
      el.body.querySelector('#dk-time').value = localDateTimeValue(e.startedAt);
      toggleCafFields();
    } else {
      el.body.querySelector('#dk-sugar').value = x.per100 && x.per100.sugarG;
      el.body.querySelector('#dk-sodium').value = x.per100 && x.per100.sodiumMg;
      el.body.querySelector('#dk-energy').value = x.per100 && x.per100.energyKcal;
      el.body.querySelector('#dk-caf100').value = x.per100 && x.per100.caffeineMg;
      el.body.querySelector('#dk-sugar-type').value = x.sugarType || 'total';
    }
    el.body.scrollIntoView({ block: 'start', behavior: 'smooth' });
    paintPreview();
  }

  function confirmDelete(id) {
    var e = App.Intake.findEvent(id);
    if (!e) return;
    var x = e.extra || {};
    U.openModal(
      '<h2>删掉这一笔？</h2><p class="sub">' + esc(hhmm(new Date(e.startedAt))) + ' · ' +
      esc(x.itemName || TOOL.name) + ' · ' + esc(x.volumeMl || 0) +
      ' ml。删除后本工具汇总、趋势和喝水聚合会同步回退，且只删除这一笔。</p>' +
      '<div class="modal-actions"><button class="btn ghost" id="dk-del-cancel">取消</button>' +
      '<button class="btn primary" id="dk-del-ok" style="background:#D9534F">删除这一笔</button></div>',
      function (root) {
        root.querySelector('#dk-del-cancel').addEventListener('click', U.closeModal);
        root.querySelector('#dk-del-ok').addEventListener('click', function () {
          App.Intake.remove(id);
          U.closeModal();
          if (editingId === id) editingId = null;
          U.toast('已删除，喝水聚合已同步');
          render();
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
      }
    );
  }

  /* ---------------- 汇总 / 曲线 / 明细 / 趋势 ---------------- */

  function metricBar(label, valueText, ratio, note, color) {
    var pct = Math.max(0, Math.min(100, Math.round((Number(ratio) || 0) * 100)));
    return '<div class="dk-metric"><div><span>' + esc(label) + '</span><b>' + esc(valueText) + '</b></div>' +
      '<div class="dk-track"><i style="width:' + pct + '%;background:' + (color || '#8B6B4A') + '"></i></div>' +
      '<small>' + esc(note) + '</small></div>';
  }

  function coffeeSummary(day) {
    var p = TOOL.params || {};
    var limit = Number(p.dailyLimitMg) || 400;
    var residual = N().coffeeResidual(day.events, new Date(), p.caffeineHalfLifeH);
    var below = residual.belowAt ? hhmm(residual.belowAt) : '72 小时内未降到 50mg 以下';
    var sleep = residual.sleepAt
      ? '预计 ' + hhmm(residual.sleepAt) + ' 睡前约剩 ' + round(residual.sleepMg) + ' mg（按已填写入睡时间估算）'
      : '未在「我的」填写入睡时间，不估算睡前残留';
    return '<section class="dk-card dk-summary">' +
      '<div class="dk-total"><span>今日咖啡因（估算）</span><b>' + day.caffeineMg + '<small>mg</small></b>' +
      '<em>参考线 400mg/天 · 健康成人参考，不是个人处方</em></div>' +
      metricBar('今日累计 / 400mg', day.caffeineMg + ' / ' + limit + ' mg', day.caffeineMg / limit,
        day.caffeineMg > limit ? '已超过参考线，仅作事实记录；不代表安全或不安全。' : '只记录与对照，不输出医学结论。', '#8B6B4A') +
      '<div class="dk-residual"><div><span>现在体内约剩</span><b>' + round(residual.nowMg) + ' mg</b></div>' +
      '<div><span>预计降到 50mg 以下</span><b>' + esc(below) + '</b></div></div>' +
      '<p class="dk-note">单室一级消除模型：C(t)=Σ Dᵢ·0.5^((t−tᵢ)/' + residual.halfLifeH +
      'h)。50mg 仅为模型观察阈值；个体差异很大。</p>' +
      '<p class="dk-note">' + esc(sleep) + '</p>' +
      curveSVG(residual.curve) +
      '</section>';
  }

  function beverageSummary(day) {
    var p = TOOL.params || {};
    var sugarLimit = Number(p.sugarLimitG) || 50;
    var ideal = Number(p.idealSugarG) || 25;
    var sodiumLimit = Number(p.sodiumLimitMg) || 2000;
    return '<section class="dk-card dk-summary">' +
      '<div class="dk-total"><span>今日饮料汇总（估算）</span><b>' + day.sugarG + '<small>g 糖</small></b>' +
      '<em>总糖，添加糖未知；50g 为人群参考上限，25g 为理想参考</em></div>' +
      '<div class="dk-metrics3">' +
        metricBar('总糖', day.sugarG + ' / ' + sugarLimit + ' g', day.sugarG / sugarLimit,
          '理想参考 ' + ideal + 'g；' + (day.unknownAdded ? '添加糖无法判定' : '按记录类型统计'), '#D9825F') +
        metricBar('钠', day.sodiumMg + ' / ' + sodiumLimit + ' mg', day.sodiumMg / sodiumLimit,
          '2000mg/天为人群参考值，不是个人处方', '#7A9CC6') +
        metricBar('能量', day.energyKcal + ' kcal', day.energyKcal / 2000,
          '能量不设统一目标；2000kcal 仅作图形刻度', '#C5A24B') +
      '</div>' +
      '<p class="dk-note">今日含糖饮料 ' + day.sugaryCups + ' 笔；' +
      (day.unknownAdded ? '总糖记录中添加糖未知，不能据此计算添加糖总量。' : '糖类型按你选择的记录口径汇总。') +
      (day.caffeineMg ? ' 饮料中的咖啡因约 ' + day.caffeineMg + 'mg，只计入本工具，不并入咖啡曲线。' : '') + '</p>' +
      '</section>';
  }

  function curveSVG(curve) {
    var points = curve.points || [];
    if (points.length < 2) return '<div class="dk-curve-empty">记下咖啡后，这里会出现估算残留曲线。</div>';
    var w = 640, h = 150, padL = 34, padR = 12, padT = 14, padB = 24;
    var max = Math.max(100, curve.maxMg || 0);
    var start = points[0].at.getTime(), end = points[points.length - 1].at.getTime();
    function x(at) { return padL + (w - padL - padR) * ((at - start) / Math.max(1, end - start)); }
    function y(mg) { return padT + (h - padT - padB) * (1 - mg / max); }
    var d = points.map(function (p, i) { return (i ? 'L' : 'M') + x(p.at).toFixed(1) + ' ' + y(p.mg).toFixed(1); }).join(' ');
    var nowX = x(Date.now());
    return '<div class="dk-curve"><div class="dk-sec-h"><b>未来 12 小时估算曲线</b><span>单位：mg · 非实测</span></div>' +
      '<svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="咖啡因体内残留估算曲线">' +
      '<line x1="' + padL + '" y1="' + y(50) + '" x2="' + (w - padR) + '" y2="' + y(50) + '" stroke="#c9a58d" stroke-dasharray="4 4"/>' +
      '<text x="' + (padL + 3) + '" y="' + (y(50) - 4) + '" font-size="10" fill="#927a6c">50mg</text>' +
      '<path d="' + d + '" fill="none" stroke="#8B6B4A" stroke-width="2.5"/>' +
      '<line x1="' + nowX + '" y1="' + padT + '" x2="' + nowX + '" y2="' + (h - padB) + '" stroke="#4FB3B3" stroke-dasharray="3 3"/>' +
      '<text x="' + padL + '" y="' + (h - 6) + '" font-size="10" fill="#888">首次记录</text>' +
      '<text x="' + (w - padR) + '" y="' + (h - 6) + '" text-anchor="end" font-size="10" fill="#888">12 小时后</text>' +
      '</svg></div>';
  }

  function detailHTML(day) {
    var rows = day.events.map(function (e) {
      var x = e.extra || {};
      var main = isCoffee()
        ? '<b>' + esc(x.itemName || '咖啡') + '</b><small>' + round(x.volumeMl) + 'ml · ' +
          round(x.caffeineMg) + 'mg 咖啡因</small>'
        : '<b>' + esc(x.itemName || '饮料') + '</b><small>' + round(x.volumeMl) + 'ml · 糖 ' +
          round(x.sugarG, 1) + 'g · 钠 ' + x.sodiumMg + 'mg · ' + x.energyKcal + 'kcal</small>';
      return '<div class="dk-row" data-eid="' + esc(e.id) + '">' +
        '<time>' + hhmm(new Date(e.startedAt)) + '</time>' +
        '<span class="dk-row-main">' + main + '</span>' +
        '<button class="btn ghost sm" data-dk-edit="' + esc(e.id) + '">修改</button>' +
        '<button class="btn ghost sm" data-dk-del="' + esc(e.id) + '">删除</button></div>';
    }).join('');
    return '<section class="dk-card"><div class="dk-sec-h"><b>今日明细</b><span>' + day.events.length + ' 笔 · 仅列' +
      (isCoffee() ? '咖啡' : '饮料') + '，白水仍在喝水页</span></div>' +
      (rows || '<div class="dk-empty">今天还没有记录。</div>') + '</section>';
  }

  function trendHTML() {
    var p = TOOL.params || {};
    if (isCoffee()) {
      var t = N().coffeeTrend(TOOL, range, new Date(), p.dailyLimitMg || 400);
      var max = Math.max(400, Math.max.apply(null, t.rows.map(function (r) { return r.value; })));
      var bars = t.rows.map(function (r) {
        var height = Math.max(2, Math.round(r.value / max * 100));
        return '<div class="dk-bar-day' + (r.isToday ? ' is-today' : '') + '" title="' + r.day + ' · ' + r.value + 'mg">' +
          '<span>' + r.value + '</span><i style="height:' + height + '%"></i><small>' + (r.isToday ? '今天' : dayLabel(r.day)) + '</small></div>';
      }).join('');
      return '<section class="dk-card dk-trend"><div class="dk-sec-h"><b>咖啡因趋势</b>' + rangeSwitch() + '</div>' +
        '<div class="dk-bars">' + bars + '</div><p class="dk-note">近 ' + range + ' 天日均 ' + t.avgMg +
        'mg · 超过 400mg 参考线 ' + t.overDays + ' 天</p></section>';
    }
    var bt = N().beverageTrend(TOOL, range, new Date());
    var conf = {
      sugar: { label: '总糖', unit: 'g', max: 50, get: function (v) { return v.sugarG; }, avg: bt.avgSugarG },
      sodium: { label: '钠', unit: 'mg', max: 2000, get: function (v) { return v.sodiumMg; }, avg: bt.avgSodiumMg },
      cups: { label: '含糖饮料杯数', unit: '杯', max: 3, get: function (v) { return v.sugaryCups; }, avg: '' }
    }[trendMetric] || { label: '总糖', unit: 'g', max: 50, get: function (v) { return v.sugarG; }, avg: bt.avgSugarG };
    var maxValue = Math.max(conf.max, Math.max.apply(null, bt.rows.map(function (r) { return conf.get(r.value); })));
    var bars = bt.rows.map(function (r) {
      var value = conf.get(r.value);
      var height = Math.max(2, Math.round(value / maxValue * 100));
      return '<div class="dk-bar-day' + (r.isToday ? ' is-today' : '') + '" title="' + r.day + ' · ' + conf.label + ' ' + value + conf.unit + '">' +
        '<span>' + value + conf.unit + '</span><i style="height:' + height + '%"></i><small>' + (r.isToday ? '今天' : dayLabel(r.day)) + '</small></div>';
    }).join('');
    var metricSwitch = '<span class="dk-range dk-metric-switch">' +
      [['sugar', '糖'], ['sodium', '钠'], ['cups', '杯数']].map(function (x) {
        return '<button class="btn ghost sm' + (trendMetric === x[0] ? ' is-on' : '') + '" data-dk-trend="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</span>';
    return '<section class="dk-card dk-trend"><div class="dk-sec-h"><b>饮料趋势 · ' + conf.label + '</b>' +
      '<span class="dk-trend-controls">' + metricSwitch + rangeSwitch() + '</span></div>' +
      '<div class="dk-bars">' + bars + '</div><p class="dk-note">近 ' + range + ' 天日均糖 ' + bt.avgSugarG +
      'g · 日均钠 ' + bt.avgSodiumMg + 'mg · 含糖饮料 ' + bt.sugaryCups + ' 杯（按笔数估算）</p></section>';
  }

  function rangeSwitch() {
    return '<span class="dk-range"><button class="btn ghost sm' + (range === 7 ? ' is-on' : '') + '" data-dk-range="7">7 天</button>' +
      '<button class="btn ghost sm' + (range === 30 ? ' is-on' : '') + '" data-dk-range="30">30 天</button></span>';
  }

  function settingsHTML() {
    var p = TOOL.params || {};
    return '<details id="dk-settings" class="dk-card dk-settings"><summary>高级设置与自定义饮品</summary>' +
      '<div class="dk-settings-grid">' +
      (isCoffee()
        ? '<label>半衰期（2–8 小时）<input class="field" id="dk-half-life" type="number" min="2" max="8" step="0.5" value="' + (p.caffeineHalfLifeH || 5) + '"></label>' +
          '<label>每日参考线（mg）<input class="field" id="dk-caf-limit" type="number" min="200" max="600" step="10" value="' + (p.dailyLimitMg || 400) + '"></label>'
        : '<label>总糖参考线（g）<input class="field" id="dk-sugar-limit" type="number" min="0" max="200" step="1" value="' + (p.sugarLimitG || 50) + '"></label>' +
          '<label>理想糖参考（g）<input class="field" id="dk-ideal-sugar" type="number" min="0" max="100" step="1" value="' + (p.idealSugarG || 25) + '"></label>' +
          '<label>钠参考线（mg）<input class="field" id="dk-sodium-limit" type="number" min="0" max="10000" step="100" value="' + (p.sodiumLimitMg || 2000) + '"></label>') +
      '</div>' +
      '<button class="btn ghost sm" id="dk-save-settings">保存设置</button>' +
      '<div class="dk-custom"><b>自定义饮品</b><p>只保存在本工具档案中；历史记录仍使用自己的快照。</p>' +
      '<div class="dk-custom-grid">' +
      '<label>名称<input class="field" id="dk-preset-name" maxlength="40" placeholder="例如：手冲"></label>' +
      '<label>默认容量 ml<input class="field" id="dk-custom-volume" type="number" min="1" max="1500" value="250"></label>' +
      (isCoffee()
        ? '<label>基准<select class="field" id="dk-custom-basis"><option value="serving">mg/份</option><option value="per100">mg/100ml</option></select></label>' +
          '<label>咖啡因数值<input class="field" id="dk-custom-caf" type="number" min="0" max="1000" value="0"></label>'
        : '<label>糖 g/100ml<input class="field" id="dk-custom-sugar" type="number" min="0" max="100" step="0.1" value="0"></label>' +
          '<label>钠 mg/100ml<input class="field" id="dk-custom-sodium" type="number" min="0" max="5000" value="0"></label>' +
          '<label>能量 kcal/100ml<input class="field" id="dk-custom-energy" type="number" min="0" max="1000" value="0"></label>' +
          '<label>咖啡因 mg/100ml<input class="field" id="dk-custom-caf" type="number" min="0" max="100" value="0"></label>') +
      '</div><button class="btn ghost sm" id="dk-add-custom">添加自定义饮品</button><div id="dk-custom-list"></div></div>' +
      '<div class="bd-err" id="dk-settings-error"></div></details>';
  }

  function renderCustomList() {
    var box = el.body.querySelector('#dk-custom-list');
    if (!box) return;
    var list = (TOOL.params && TOOL.params.custom) || [];
    box.innerHTML = list.length ? list.map(function (x, i) {
      return '<div class="dk-custom-row"><span>' + esc(x.name) + '</span><small>' +
        (isCoffee() ? (x.basis === '100ml' ? x.per100CaffeineMg + 'mg/100ml' : x.mgPerServing + 'mg/份')
          : '糖 ' + x.per100.sugarG + 'g/100ml') + '</small>' +
        '<button class="btn ghost sm" data-dk-custom-del="' + i + '">删除</button></div>';
    }).join('') : '';
  }

  /* ---------------- 渲染与事件 ---------------- */

  function render() {
    if (!U || !el.body || !el.tools) init();
    if (!TOOL) return;
    mode = TOOL.name === '咖啡' ? 'coffee' : 'beverage';
    // 工具条由 Metric.render 统一管理，避免切换读数后继续使用饮品表单。
    var day = isCoffee() ? N().coffeeDay(TOOL, new Date()) : N().beverageDay(TOOL, new Date());
    if (!selected || !byName(selected)) selected = currentItem() && currentItem().name;
    var p = TOOL.params || {};
    var limit = isCoffee() ? (Number(p.dailyLimitMg) || 400) : (Number(p.sugarLimitG) || 50);
    var todayValue = isCoffee() ? day.caffeineMg : day.sugarG;
    var pct = limit > 0 ? Math.min(100, Math.round(todayValue / limit * 100)) : 0;
    el.body.innerHTML = '<div class="nx-metric nx-drinks ' + (isCoffee() ? 'theme-coffee' : 'theme-beverage') + '">' +
      '<article class="nx-metric-hero">' +
        '<div class="nx-mh-copy"><button class="nx-metric-back" type="button" data-ws-back="1">← 板块</button>' +
          '<span class="nx-eyebrow">' + (isCoffee() ? 'CAFFEINE LOG' : 'DRINK LOG') + '</span>' +
          '<h2>' + (isCoffee() ? '☕ 咖啡' : '🥤 饮料') + '</h2>' +
          '<p>' + (isCoffee()
            ? '按杯或容量记录；残留只做模型估算，不做医学判断。'
            : '内置小表为通用参考值，以包装标签为准；不联网、不查条码。') + '</p>' +
          '<div class="nx-metric-actions"><button type="button" data-ws-guide="1">? 怎么用</button><button type="button" data-ws-insight="1">📊 本周摘要</button><button type="button" data-ws-history="1">🕘 历史记录</button><button type="button" data-ws-settings="1">🎯 判断基准</button></div></div>' +
        '<div class="nx-mh-big nx-drinks-big"><b>' + todayValue + '</b><span>' + (isCoffee() ? 'mg 咖啡因 · 今日估算' : 'g 糖 · 今日估算') + '</span>' +
          '<em>' + pct + '%</em><div class="nx-mh-track"><i style="width:' + pct + '%"></i></div>' +
          '<small>参考线 ' + limit + (isCoffee() ? ' mg/天' : ' g/天') + ' · 今日 ' + day.events.length + ' 笔记录</small></div>' +
        '<div class="nx-mh-quick"><span>快捷记录</span>' +
          '<button type="button" data-dk-focus>＋ 记一杯</button>' +
          '<button type="button" data-dk-open-settings>参考线设置</button>' +
          '<button type="button" data-ws-history="1">🕘 历史记录</button></div>' +
      '</article>' +
      '<div class="nx-metric-grid"><div class="nx-metric-main">' +
        formHTML() + coffeePlansHTML() + detailHTML(day) + trendHTML() +
      '</div><aside class="nx-metric-rail">' +
        (isCoffee() ? coffeeSummary(day) : beverageSummary(day)) +
        settingsHTML() +
        '<section class="nx-panel nx-metric-tips"><span class="nx-eyebrow">TIPS</span><h3>记录建议</h3><ul>' +
          (isCoffee()
            ? '<li>容量和份数按实际填写，浓缩、拿铁可以分开记。</li><li>参考线是人群参考，孕期、服药或基础疾病请按专业建议。</li><li>残留曲线来自单一模型，仅用于回看作息，不是测量值。</li>'
            : '<li>优先看包装标签；这里内置的是通用参考值。</li><li>总糖和添加糖口径不同，记录时选对糖类型。</li><li>饮料中的糖和能量只进本工具，不重复计入饮水杯数。</li>') +
        '</ul></section>' +
      '</aside></div>' +
      '<p class="dk-disclaimer">参考值/估算仅供记录与复盘。400mg 咖啡因、50g 总糖（理想 25g）和 2000mg 钠均为健康人群参考，不是个人处方；孕期、基础疾病或正在服药者请按专业建议调整。</p>' +
      '</div>';
    bind();
    renderCustomList();
    toggleCafFields();
    paintPreview();
  }

  function saveSettings() {
    var p = Object.assign({}, TOOL.params || {});
    var err = el.body.querySelector('#dk-settings-error');
    try {
      if (isCoffee()) {
        p.caffeineHalfLifeH = Number(el.body.querySelector('#dk-half-life').value);
        p.dailyLimitMg = Number(el.body.querySelector('#dk-caf-limit').value);
      } else {
        p.sugarLimitG = Number(el.body.querySelector('#dk-sugar-limit').value);
        p.idealSugarG = Number(el.body.querySelector('#dk-ideal-sugar').value);
        p.sodiumLimitMg = Number(el.body.querySelector('#dk-sodium-limit').value);
      }
      App.Store.updateTool(TOOL.id, { params: p });
      TOOL = App.Store.getTool(TOOL.id);
      U.toast('设置已保存，只影响之后的估算与展示');
      render();
    } catch (e) { err.textContent = e.message; }
  }

  function addCustom() {
    var err = el.body.querySelector('#dk-settings-error');
    var name = el.body.querySelector('#dk-preset-name').value.trim();
    var volume = Number(el.body.querySelector('#dk-custom-volume').value);
    var custom = (TOOL.params.custom || []).slice();
    if (!name) { err.textContent = '先填自定义饮品名称'; return; }
    if (name.length > 40) { err.textContent = '名称不能超过 40 字'; return; }
    if (!(volume >= 1 && volume <= 1500)) { err.textContent = '默认容量需在 1–1500ml 之间'; return; }
    var item = { name: name, defaultVolumeMl: volume, custom: true };
    if (isCoffee()) {
      var basis = el.body.querySelector('#dk-custom-basis').value;
      var caf = Number(el.body.querySelector('#dk-custom-caf').value);
      if (!(caf >= 0) || caf > (basis === 'per100' ? 100 : 1000)) {
        err.textContent = basis === 'per100' ? '咖啡因需在 0–100mg/100ml' : '咖啡因需在 0–1000mg/份'; return;
      }
      item.basis = basis === 'per100' ? '100ml' : 'serving';
      if (item.basis === '100ml') item.per100CaffeineMg = caf;
      else { item.mgPerServing = caf; item.servingMl = 30; }
    } else {
      item.per100 = {
        sugarG: Number(el.body.querySelector('#dk-custom-sugar').value),
        sodiumMg: Number(el.body.querySelector('#dk-custom-sodium').value),
        energyKcal: Number(el.body.querySelector('#dk-custom-energy').value),
        caffeineMg: Number(el.body.querySelector('#dk-custom-caf').value)
      };
      var vals = item.per100;
      if (vals.sugarG < 0 || vals.sugarG > 100 || vals.sodiumMg < 0 || vals.sodiumMg > 5000 ||
          vals.energyKcal < 0 || vals.energyKcal > 1000 || vals.caffeineMg < 0 || vals.caffeineMg > 100) {
        err.textContent = '请检查糖/钠/能量/咖啡因的每 100ml 上限'; return;
      }
      item.sugarType = 'total';
    }
    custom.push(item);
    var p = Object.assign({}, TOOL.params, { custom: custom });
    try {
      App.Store.updateTool(TOOL.id, { params: p });
      TOOL = App.Store.getTool(TOOL.id);
      selected = name;
      err.textContent = '';
      U.toast('已添加自定义饮品');
      render();
    } catch (e) { err.textContent = e.message; }
  }

  function bind() {
    if (el.body.__dkBound) return;
    el.body.__dkBound = true;
    el.body.addEventListener('click', function (e) {
      var edit = e.target.closest('[data-dk-edit]');
      if (edit) { startEdit(edit.getAttribute('data-dk-edit')); return; }
      var del = e.target.closest('[data-dk-del]');
      if (del) { confirmDelete(del.getAttribute('data-dk-del')); return; }
      var rangeBtn = e.target.closest('[data-dk-range]');
      if (rangeBtn) { range = Number(rangeBtn.getAttribute('data-dk-range')); render(); return; }
      var trendBtn = e.target.closest('[data-dk-trend]');
      if (trendBtn) { trendMetric = trendBtn.getAttribute('data-dk-trend'); render(); return; }
      if (e.target.closest('#dk-save')) { saveRecord(); return; }
  if (e.target.closest('#dk-plan-save')) { addCoffeePlan(); return; }
  var planDone = e.target.closest('[data-dk-plan-done]');
  if (planDone) { completeCoffeePlan(planDone.getAttribute('data-dk-plan-done')); return; }
  var planDel = e.target.closest('[data-dk-plan-del]');
  if (planDel) { removeCoffeePlan(planDel.getAttribute('data-dk-plan-del')); return; }
      if (e.target.closest('[data-dk-focus]')) {
        var itemField = el.body.querySelector('#dk-item');
        if (itemField) { itemField.scrollIntoView({ block: 'center', behavior: 'smooth' }); itemField.focus(); }
        return;
      }
      if (e.target.closest('[data-dk-open-settings]')) {
        var settings = el.body.querySelector('#dk-settings');
        if (settings) { settings.open = true; settings.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        return;
      }
      if (e.target.closest('#dk-cancel-edit')) { editingId = null; render(); return; }
      if (e.target.closest('#dk-save-settings')) { saveSettings(); return; }
      if (e.target.closest('#dk-add-custom')) { addCustom(); return; }
      var customDel = e.target.closest('[data-dk-custom-del]');
      if (customDel) {
        var idx = Number(customDel.getAttribute('data-dk-custom-del'));
        var custom = (TOOL.params.custom || []).slice();
        custom.splice(idx, 1);
        App.Store.updateTool(TOOL.id, { params: Object.assign({}, TOOL.params, { custom: custom }) });
        TOOL = App.Store.getTool(TOOL.id);
        render();
      }
    });
    el.body.addEventListener('change', function (e) {
      if (e.target.id === 'dk-item') {
        selected = e.target.value;
        editingId = null;
        syncItemFields();
        return;
      }
      if (e.target.id === 'dk-caf-mode') {
        toggleCafFields();
        paintPreview();
      }
    });
    el.body.addEventListener('input', function (e) {
      if (e.target.closest('.dk-form-card')) paintPreview();
    });
  }

  function init() {
    U = App.UI;
    el.body = document.getElementById('mv-body');
    el.tools = document.getElementById('mv-tools');
    if (bound) return;
    bound = true;
    App.Store.on(function (type) {
      if (type === 'events' && TOOL && el.body.querySelector('.dk-wrap')) {
        /* 外部修改/删除也同步；正在填写表单时不重建，避免输入丢失。 */
        if (!el.body.querySelector('#dk-volume') || document.activeElement === document.body) render();
      }
    });
  }

  App.Drinks = {
    init: init,
    render: function (id) {
      TOOL = App.Store.getTool(id);
      if (!TOOL) return;
      editingId = null;
      selected = null;
      render();
    },
    isIntake: function (tool) {
      return !!(tool && tool.params && tool.params.mode === 'intake' &&
        (tool.name === '咖啡' || tool.name === '饮料'));
    }
  };
})(window);
