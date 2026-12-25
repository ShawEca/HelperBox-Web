/**
 * intake.js —— 咖啡 / 饮料共享记录层与唯一的液体聚合口径。
 *
 * 白水按每笔 extra.unitMl 折算；咖啡、饮料只写自己的事件，并在写入时保存
 * volumeMl / waterFactor / waterMl 与营养快照。喝水页、首页水卡、提醒只读
 * fluidDay()，不回写喝水事件，也不把同一笔复制到第二个工具。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var CALC_VERSION = 1;

  function round(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  function round1(v) { return Math.round((Number(v) || 0) * 10) / 10; }
  /* 按日聚合一律走 Store 的统一日切点；Store 不在时（单文件测试）退回自然日。 */
  function localDay(d) {
    if (App.Store && App.Store.dayKey) return App.Store.dayKey(d);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' +
      ('0' + d.getDate()).slice(-2);
  }
  function startOfDay(d) {
    var x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }
  function toolByName(name, includeArchived) {
    if (!App.Store || !App.Store.tools) return null;
    var list = App.Store.tools(null, !!includeArchived) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].name === name) return list[i];
    }
    return null;
  }
  function eventsOf(tool, day) {
    if (!tool || !App.Store) return [];
    var list = App.Store.allEvents ? App.Store.allEvents()
      : (App.Store.toolEvents ? App.Store.toolEvents(tool.id) : []);
    var key = localDay(day);
    return (list || []).filter(function (e) {
      return e && e.toolId === tool.id && e.startedAt && localDay(new Date(e.startedAt)) === key;
    });
  }
  function waterEventMl(entry, waterTool) {
    var x = (entry && entry.extra) || {};
    if (x.volumeMl != null && Number(x.volumeMl) >= 0 && x.waterFactor != null) {
      var f = Number(x.waterFactor);
      return f >= 0 ? Number(x.volumeMl) * f : Number(x.volumeMl);
    }
    if (x.ml != null && Number(x.ml) >= 0 && x.unitMl == null) return Number(x.ml);
    var value = Number(x.value);
    if (!isFinite(value)) return 0;
    var unitMl = Number(x.unitMl);
    if (!(unitMl > 0)) unitMl = Number(waterTool && waterTool.params && waterTool.params.mlPerUnit) || 250;
    return value * unitMl;
  }
  function intakeEventMl(entry) {
    var x = (entry && entry.extra) || {};
    if (x.syncWater === false) return 0;
    var volume = Number(x.volumeMl);
    if (!(volume >= 0)) volume = Number(x.waterMl) || 0;
    var factor = Number(x.waterFactor);
    if (!(factor >= 0)) factor = 1;
    return volume * factor;
  }

  /**
   * @param {Object|Date|String} tool 喝水工具；也可直接传日期（兼容旧测试）。
   * @param {Date|String|Number} at 自然日内任一时刻。
   * @returns {{ownMl:number, coffeeMl:number, beverageMl:number, otherMl:number,
   *            totalMl:number, sources:Object}}
   */
  function fluidDay(tool, at) {
    if (tool instanceof Date || typeof tool === 'string' || typeof tool === 'number') {
      at = tool;
      tool = null;
    }
    var day = at == null ? new Date() : new Date(at);
    if (isNaN(day.getTime())) day = new Date();
    day = startOfDay(day);
    var water = tool && tool.params && tool.params.mlPerUnit != null ? tool : toolByName('喝水');
    var coffee = toolByName('咖啡', true);
    var beverage = toolByName('饮料', true);

    var own = 0, ownCount = 0;
    eventsOf(water, day).forEach(function (e) {
      var x = e.extra || {};
      if (!isFinite(Number(x.value)) && x.volumeMl == null) return;
      own += waterEventMl(e, water);
      ownCount++;
    });

    function source(id, label) {
      var ml = 0, count = 0;
      eventsOf(id, day).forEach(function (e) {
        var x = e.extra || {};
        if (x.volumeMl == null && x.waterMl == null && !isFinite(Number(x.caffeineMg)) &&
            !isFinite(Number(x.sugarG))) return;
        ml += intakeEventMl(e);
        count++;
      });
      return { toolId: id ? id.id : null, name: label, ml: Math.round(ml), count: count };
    }
    var c = source(coffee, '咖啡');
    var b = source(beverage, '饮料');
    var ownR = Math.round(own);
    return {
      ownMl: ownR,
      coffeeMl: c.ml,
      beverageMl: b.ml,
      otherMl: b.ml,
      totalMl: ownR + c.ml + b.ml,
      sources: {
        water: { toolId: water ? water.id : null, ml: ownR, count: ownCount },
        coffee: c,
        beverage: b,
        other: b
      }
    };
  }

  /* ---------------- 写入校验与快照 ---------------- */

  function numIn(raw, min, max, label, errors) {
    if (raw === '' || raw == null) return 0;
    var n = Number(raw);
    if (!isFinite(n) || n < min || n > max) {
      errors.push(label + '需在 ' + min + '–' + max + ' 之间');
      return 0;
    }
    return n;
  }

  function normalizeRecord(tool, input) {
    input = input || {};
    var errors = [];
    var isCoffee = tool && tool.name === '咖啡';
    var volumeMl = numIn(input.volumeMl, 1, 1500, '容量', errors);
    var per100Input = input.per100 || {};
    var caffeineMg, caffeineConcentration;
    if (input.caffeineMode === 'per100') {
      caffeineConcentration = numIn(input.caffeinePer100 != null ? input.caffeinePer100 : per100Input.caffeineMg,
        0, 100, '每 100ml 咖啡因', errors);
      caffeineMg = caffeineConcentration * volumeMl / 100;
    } else if (!isCoffee) {
      caffeineConcentration = numIn(per100Input.caffeineMg, 0, 100, '每 100ml 咖啡因', errors);
      caffeineMg = caffeineConcentration * volumeMl / 100;
    } else {
      caffeineMg = numIn(input.caffeineMg, 0, 1000, '每份咖啡因', errors);
      caffeineConcentration = volumeMl > 0 ? caffeineMg / volumeMl * 100 : 0;
    }
    var per100 = {
      sugarG: numIn(per100Input.sugarG, 0, 100, '每 100ml 糖', errors),
      sodiumMg: numIn(per100Input.sodiumMg, 0, 5000, '每 100ml 钠', errors),
      energyKcal: numIn(per100Input.energyKcal, 0, 1000, '每 100ml 能量', errors),
      caffeineMg: Math.round(caffeineConcentration * 10) / 10
    };
    if (errors.length) throw new Error(errors[0]);
    if (!(volumeMl >= 1)) throw new Error('容量需在 1–1500ml 之间');
    var factor = Number(tool && tool.params && tool.params.waterFactor);
    if (!(factor >= 0)) factor = 1;
    var f = volumeMl / 100;
    var extra = {
      schema: 'intake-v1',
      calcVersion: CALC_VERSION,
      volumeMl: Math.round(volumeMl * 10) / 10,
      waterFactor: factor,
      waterMl: Math.round(volumeMl * factor),
      syncWater: true,
      itemId: input.itemId || null,
      itemName: String(input.itemName || '').trim().slice(0, 80) || (isCoffee ? '咖啡' : '饮料'),
      per100: per100,
      caffeineMg: Math.round(caffeineMg * 10) / 10,
      sugarG: round1(per100.sugarG * f),
      sodiumMg: Math.round(per100.sodiumMg * f),
      energyKcal: Math.round(per100.energyKcal * f),
      sugarType: input.sugarType === 'added' ? 'added' : (input.sugarType === 'total' ? 'total' : 'unknown'),
      estimate: input.estimate !== false,
      value: Math.round(volumeMl * 10) / 10,
      unit: 'ml',
      basis: (!isCoffee || input.caffeineMode === 'per100') ? '100ml' : 'serving',
      servings: Number(input.servings) || 1
    };
    if (input.editedAt) extra.editedAt = input.editedAt;
    return extra;
  }

  function titleOf(extra) {
    var x = extra || {};
    var bits = [x.itemName || '饮品', Math.round(Number(x.volumeMl) || 0) + 'ml'];
    if (Number(x.caffeineMg) > 0) bits.push(Math.round(x.caffeineMg) + 'mg 咖啡因');
    else if (Number(x.sugarG) > 0) bits.push(round1(x.sugarG) + 'g 糖');
    return bits.join(' · ');
  }

  function save(tool, input, eventId) {
    if (!tool) throw new Error('工具不存在');
    var extra = normalizeRecord(tool, input);
    var code = tool.code || (App.Store.getSettings && App.Store.getSettings().lastCode) || '0001';
    var payload = {
      code: code,
      kind: 'sample',
      toolId: tool.id,
      durationS: 0,
      title: titleOf(extra),
      extra: extra,
      startedAt: input.startedAt || new Date().toISOString()
    };
    if (eventId) return App.Store.updateEvent(eventId, payload);
    return App.Store.addEvent(payload);
  }

  function remove(eventId) { return App.Store.removeEvent(eventId); }
  function findEvent(eventId) {
    var list = App.Store.allEvents ? App.Store.allEvents() : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === eventId) return list[i];
    return null;
  }

  App.Intake = {
    CALC_VERSION: CALC_VERSION,
    fluidDay: fluidDay,
    waterEventMl: waterEventMl,
    intakeEventMl: intakeEventMl,
    localDay: localDay,
    round: round,
    normalizeRecord: normalizeRecord,
    titleOf: titleOf,
    save: save,
    remove: remove,
    findEvent: findEvent,
    toolByName: toolByName
  };
})(window);
