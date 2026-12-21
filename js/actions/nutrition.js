/**
 * nutrition.js —— 健康与营养领域模块。
 *
 * 数据来源（不是随口编的数字）：
 *   食物库：js/facts/data/foods-cn.js，《中国食物成分表标准版(第6版)》，
 *           由 Sanotsu/china-food-composition-data 整理为 JSON，本模块只做检索和换算。
 *   BMR：Mifflin-St Jeor 公式（1990，公开公式）
 *         男 10W + 6.25H - 5A + 5；女 10W + 6.25H - 5A - 161。
 *   TDEE：BMR × 活动系数（1.2 / 1.375 / 1.55，常用公开取值）。
 *   饮水目标：30–35 ml/kg 的常用估算区间，这里取 33 ml/kg，可在工具参数里改。
 *   发热分档与就医红线：固定文案，不做诊断，不生成医疗建议。
 *   咖啡/饮料小表：常见饮品的近似估算值；饮料数据参考 USDA FoodData Central
 *           （CC0）与常见包装标签的数量级，不是任何品牌的精确配方，以实际标签为准。
 *
 * 这里只放纯函数和只读统计；写记录仍然必须走 App.Store.addEvent / updateEvent。
 */
(function (global) {
  'use strict';

  var App = global.App;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  function round2(v) { return Math.round(v * 100) / 100; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function toNum(v) {
    if (v === '' || v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function localDayKey(d) {
    d = d instanceof Date ? d : new Date(d);
    if (isNaN(d.getTime())) return '';
    /* 日切点统一走 Store；Store 不在时（单文件测试）退回自然日。 */
    if (App.Store && App.Store.dayKey) return App.Store.dayKey(d);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function parseDay(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    return localDayKey(d) === key ? d : null;
  }
  function addDays(d, n) {
    var x = d instanceof Date ? new Date(d) : parseDay(d);
    if (!x) return null;
    x.setHours(12, 0, 0, 0);
    x.setDate(x.getDate() + n);
    return x;
  }
  function daySeries(startKey, endKey) {
    var out = [];
    var d = parseDay(startKey), end = parseDay(endKey);
    if (!d || !end || d > end) return out;
    for (var guard = 0; guard < 3700 && d <= end; guard++) {
      out.push(localDayKey(d));
      d = addDays(d, 1);
    }
    return out;
  }
  function weekStart(key) {
    var d = parseDay(key || localDayKey(new Date()));
    if (!d) return null;
    return addDays(d, -((d.getDay() + 6) % 7));
  }

  /* ---------------- 食物库 ---------------- */

  var FOODS = (global.AppFoodsCN || []).map(function (f) {
    return {
      name: f.n, per100: f.k, protein: f.p, fat: f.f, carbs: f.c,
      fiber: f.d, edible: f.e, group: f.g, code: f.code
    };
  });

  function customFoods() {
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    return (s.customFoods || []).map(function (f) {
      var out = {};
      for (var k in f) if (Object.prototype.hasOwnProperty.call(f, k)) out[k] = f[k];
      out.name = String(f.name || '').trim();
      out.per100 = Math.max(0, toNum(f.per100) || 0);
      ['protein', 'fat', 'carbs', 'fiber'].forEach(function (key) {
        var n = toNum(f[key]);
        out[key] = n == null || n < 0 ? null : n;
      });
      out.edible = 100;
      out.group = f.group || (f.source === 'Open Food Facts' ? '包装食品' : '自定义');
      out.code = f.code || 'custom';
      out.custom = true;
      return out;
    }).filter(function (f) { return !!f.name; });
  }

  function favoriteFoods() {
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    return (s.foodFavorites || []).map(findByName).filter(Boolean);
  }

  function recentFoods() {
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    return (s.foodRecent || []).map(findByName).filter(Boolean);
  }

  var COMMON_KEYS = ['米饭', '面条', '馒头', '鸡蛋', '牛奶', '酸奶', '鸡胸', '猪肉', '牛肉',
    '鱼', '虾', '豆腐', '豆浆', '苹果', '香蕉', '橙', '西瓜', '黄瓜', '番茄', '西红柿',
    '土豆', '红薯', '玉米', '燕麦', '花生', '核桃', '白菜', '油菜'];

  function better(a, b) {
    if (!b) return a;
    var ar = /代表值/.test(a.name) ? 0 : 1;
    var br = /代表值/.test(b.name) ? 0 : 1;
    if (ar !== br) return ar < br ? a : b;
    return a.name.length <= b.name.length ? a : b;
  }

  /** 常用食物：每个关键词挑一个最像「日常会吃」的条目。 */
  function common(limit) {
    var out = [], seen = {};
    COMMON_KEYS.forEach(function (k) {
      var best = null;
      for (var i = 0; i < FOODS.length; i++) {
        if (FOODS[i].name.indexOf(k) < 0) continue;
        best = better(FOODS[i], best);
      }
      if (best && !seen[best.name]) { seen[best.name] = 1; out.push(best); }
    });
    return out.slice(0, limit || 40);
  }

  var SEARCH_ALIASES = {
    '鸡胸': '鸡胸肉', '鸡脯': '鸡胸肉', '红薯': '甘薯',
    '地瓜': '甘薯', '番薯': '甘薯', '土豆': '马铃薯', '洋芋': '马铃薯',
    '西红柿': '番茄', '圣女果': '番茄', '西兰花': '花椰菜', '菜花': '花椰菜',
    '牛油果': '鳄梨', '奇异果': '猕猴桃', '提子': '葡萄', '酸奶': '酸乳',
    '牛奶': '牛乳', '豆腐脑': '豆腐花', '豆浆': '豆奶', '米饭': '米饭'
  };

  function normalizeSearch(v) {
    return String(v == null ? '' : v).toLowerCase().replace(/[\s\-_·()（）\[\]【】/\\,，.。]+/g, '');
  }

  /** 搜索：支持空格分关键词、常见别名、食物编码；完全/开头命中优先。 */
  function search(q, limit) {
    var raw = String(q || '').trim();
    if (!raw) return common(limit || 40);
    var tokenGroups = raw.split(/\s+/).filter(Boolean).map(function (x) {
      var variants = [x];
      if (SEARCH_ALIASES[x]) variants.push(SEARCH_ALIASES[x]);
      return variants.map(normalizeSearch).filter(Boolean).filter(function (v, i, list) {
        return list.indexOf(v) === i;
      });
    }).filter(function (g) { return g.length; });
    var out = [];
    var pool = customFoods().concat(FOODS);
    for (var i = 0; i < pool.length; i++) {
      var f = pool[i];
      var hay = normalizeSearch(f.name + ' ' + (f.group || '') + ' ' + (f.code || ''));
      var matched = true, first = -1;
      for (var ti = 0; ti < tokenGroups.length; ti++) {
        var at = -1;
        for (var vi = 0; vi < tokenGroups[ti].length; vi++) {
          at = hay.indexOf(tokenGroups[ti][vi]);
          if (at >= 0) break;
        }
        if (at < 0) { matched = false; break; }
        if (first < 0 || at < first) first = at;
      }
      if (!matched) continue;
      var exact = normalizeSearch(f.name) === tokenGroups.map(function (g) { return g[0]; }).join('') ? -5000 : 0;
      var score = exact + (first === 0 ? 0 : 1000) + f.name.length * 2 +
        (/代表值/.test(f.name) ? 0 : 30) + (f.custom ? -80 : 0);
      out.push({ f: f, score: score });
    }
    out.sort(function (a, b) { return a.score - b.score || a.f.name.localeCompare(b.f.name, 'zh-CN'); });
    return out.slice(0, limit || 80).map(function (x) { return x.f; });
  }

  function findByName(name) {
    var custom = customFoods();
    for (var i = 0; i < custom.length; i++) if (custom[i].name === name) return custom[i];
    for (var j = 0; j < FOODS.length; j++) if (FOODS[j].name === name) return FOODS[j];
    return null;
  }

  function findFood(ref) {
    if (!ref) return null;
    if (typeof ref === 'object') return findByName(ref.name || ref.id || ref.code);
    var key = String(ref);
    var custom = customFoods();
    for (var i = 0; i < custom.length; i++) {
      if (custom[i].name === key || custom[i].code === key || custom[i].id === key) return custom[i];
    }
    for (var j = 0; j < FOODS.length; j++) {
      if (FOODS[j].name === key || String(FOODS[j].code) === key) return FOODS[j];
    }
    return findByName(key);
  }

  /** 可食部换算：库值是每 100g 可食部，用户买的/称的可能是毛重。 */
  function scaleFood(food, grams, edibleBasis) {
    var g = Math.max(0, toNum(grams) || 0);
    var factor = g / 100;
    if (edibleBasis === 'raw' && food && toNum(food.edible) > 0) factor *= Number(food.edible) / 100;
    function scaled(key) {
      var n = toNum(food && food[key]);
      return n == null ? null : round1(n * factor);
    }
    var kcal = toNum(food && food.per100);
    return {
      grams: g,
      kcal: kcal == null ? 0 : Math.round(kcal * factor),
      protein: scaled('protein'), fat: scaled('fat'), carbs: scaled('carbs'), fiber: scaled('fiber'),
      ediblePct: edibleBasis === 'raw' && food && toNum(food.edible) ? Number(food.edible) : 100
    };
  }

  /** 一份常见份量；grams 为可食部克数，ml 仅作展示。 */
  var SERVINGS = [
    { key: 'bowl', name: '碗', grams: 200 },
    { key: 'small-bowl', name: '小碗', grams: 150 },
    { key: 'plate', name: '盘', grams: 250 },
    { key: 'cup', name: '杯', grams: 250 },
    { key: 'piece', name: '个/份', grams: 100 },
    { key: 'slice', name: '片', grams: 30 },
    { key: 'spoon', name: '勺', grams: 15 }
  ];

  function servingsFor(food) {
    var name = food && food.name || '';
    if (/米饭|粥|面条|粉/.test(name)) return [SERVINGS[1], SERVINGS[0], SERVINGS[2]];
    if (/牛奶|酸奶|豆浆|果汁|饮料|咖啡/.test(name)) return [SERVINGS[3], { key: 'carton', name: '盒', grams: 250 }];
    if (/鸡蛋|苹果|橙|梨|桃|香蕉|番茄|西红柿/.test(name)) return [{ key: 'piece', name: '个', grams: 100 }, SERVINGS[0]];
    if (/面包|吐司/.test(name)) return [SERVINGS[5], { key: 'piece', name: '个', grams: 80 }];
    return SERVINGS.slice(0, 5);
  }

  /* ---------------- 餐次模板与食谱 ---------------- */

  var MEALS = ['早餐', '午餐', '晚餐', '加餐'];

  function mealTemplates() {
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    return Array.isArray(s.mealTemplates) ? s.mealTemplates.filter(function (x) {
      return x && x.name && Array.isArray(x.items) && x.items.length;
    }) : [];
  }

  function recipes() {
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    return Array.isArray(s.recipes) ? s.recipes.filter(function (x) {
      return x && x.name && Array.isArray(x.items) && x.items.length;
    }) : [];
  }

  /**
   * 食谱按 items[].grams 汇总整份营养。每个 item 可以直接带快照，
   * 也可以只有 name，此时从当前食物库解析；解析不到的条目不计营养并标 missing。
   */
  function recipeNutrition(recipe) {
    var total = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, known: 0, missing: [] };
    (recipe && recipe.items || []).forEach(function (item) {
      /* 从某一天的明细创建的食谱直接保留营养快照，避免以后食物库修订影响旧配方。 */
      if (item.extra && isNum(item.extra.value)) {
        total.kcal += item.extra.value;
        ['protein', 'fat', 'carbs', 'fiber'].forEach(function (k) {
          if (isNum(item.extra[k])) total[k] += item.extra[k];
        });
        total.known++;
        return;
      }
      var food = item.food || findFood(item.ref || item.name);
      if (!food) { total.missing.push(item.name || item.ref || '未知食物'); return; }
      var n = scaleFood(food, item.grams, item.edibleBasis);
      total.kcal += n.kcal;
      ['protein', 'fat', 'carbs', 'fiber'].forEach(function (k) {
        if (n[k] != null) total[k] += n[k];
      });
      total.known++;
    });
    total.kcal = Math.round(total.kcal);
    ['protein', 'fat', 'carbs', 'fiber'].forEach(function (k) { total[k] = round1(total[k]); });
    total.servings = Math.max(1, toNum(recipe && recipe.servings) || 1);
    total.perServing = {
      kcal: Math.round(total.kcal / total.servings),
      protein: round1(total.protein / total.servings),
      fat: round1(total.fat / total.servings),
      carbs: round1(total.carbs / total.servings),
      fiber: round1(total.fiber / total.servings)
    };
    return total;
  }

  /** 把一条历史记录复制到另一天/餐次，保留当时的营养快照与数据来源。 */
  function duplicateEventExtra(entry, patch) {
    var x = {};
    var old = (entry && entry.extra) || {};
    for (var k in old) if (Object.prototype.hasOwnProperty.call(old, k)) x[k] = old[k];
    if (patch) for (var j in patch) if (Object.prototype.hasOwnProperty.call(patch, j)) x[j] = patch[j];
    x.copiedFrom = entry && entry.id ? entry.id : (x.copiedFrom || null);
    return x;
  }

  /* ---------------- 身体档案与目标 ---------------- */

  function profile() {
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    var p = (s && s.profile) || {};
    /* 最近称重优先于建档时的静态体重；Baseline 不可用时保留旧行为。 */
    if (App.Baseline && App.Baseline.latestWeightKg) {
      var latest = App.Baseline.latestWeightKg();
      if (latest && latest.value != null) return Object.assign({}, p, { weightKg: latest.value });
    }
    return p;
  }

  /** Mifflin-St Jeor。缺档案返回 null，不假装能算。 */
  function bmr(p) {
    p = p || profile();
    if (!isNum(p.weightKg) || !isNum(p.heightCm) || !isNum(p.age)) return null;
    var base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
    if (p.sex === 'female') return Math.round(base - 161);
    if (p.sex === 'male') return Math.round(base + 5);
    return Math.round(base - 78); /* 未填性别时取两性中值，并标注为估算 */
  }

  function tdee(p) {
    p = p || profile();
    var b = bmr(p);
    if (b == null) return null;
    var factor = p.activity === 'high' ? 1.55 : (p.activity === 'medium' ? 1.375 : 1.2);
    return Math.round(b * factor);
  }

  /**
   * 卡路里目标：档案齐全用 TDEE，否则用工具里的默认参照值。
   * estimated=true 表示这是公式估算，不是医嘱。
   */
  function calorieTarget(tool) {
    var p = (tool && tool.params) || {};
    var personal = toNum(p.personalTarget);
    if (personal != null && personal > 0 && personal <= 9000) {
      return { value: Math.round(personal), estimated: false, source: '本工具手动目标', manual: true };
    }
    /* 基准齐全时按 Mifflin-St Jeor × 活动系数推导；资料不全才回退工具默认值。 */
    if (App.Baseline && App.Baseline.calorieTarget) {
      var b = App.Baseline.calorieTarget(tool);
      if (b && isNum(b.value) && b.value > 0) {
        return {
          value: Math.round(b.value),
          estimated: b.source === '按 TDEE 估算',
          source: b.source === '按 TDEE 估算' ? 'Mifflin-St Jeor × 活动系数' : b.source
        };
      }
    }
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : {};
    if (s && s.useTdee) {
      var t = tdee();
      if (t != null) return { value: t, estimated: true, source: 'Mifflin-St Jeor × 活动系数' };
    }
    var explicit = toNum(p.target);
    if (explicit != null && explicit > 0 && explicit <= 9000) {
      return { value: Math.round(explicit), estimated: false, source: '工具目标', manual: true };
    }
    return { value: 1800, estimated: false, source: '默认参照值', manual: false };
  }

  /** 宏量目标：可按供能比例或克数设置；缺省比例仅用于记录对照，不是医学处方。 */
  function macroTargets(tool, kcalTarget) {
    var p = (tool && tool.params) || {};
    var kcal = Number(kcalTarget) || calorieTarget(tool).value;
    var out = { mode: p.macroMode === 'grams' ? 'grams' : 'percent', protein: null, fat: null, carbs: null, fiber: null };
    if (out.mode === 'grams') {
      var g = p.macroG || {};
      ['protein', 'fat', 'carbs'].forEach(function (key) {
        var n = toNum(g[key]);
        out[key] = n != null && n >= 0 && n <= 1000 ? round1(n) : null;
      });
    } else {
      var pct = p.macroPct || { protein: 20, fat: 30, carbs: 50 };
      var rates = {};
      ['protein', 'fat', 'carbs'].forEach(function (key) {
        var n = toNum(pct[key]);
        rates[key] = n == null ? null : clamp(n, 0, 100);
      });
      ['protein', 'fat', 'carbs'].forEach(function (key) {
        if (rates[key] == null) return;
        var divisor = key === 'fat' ? 9 : 4;
        out[key] = round1(kcal * rates[key] / 100 / divisor);
      });
      out.pct = rates;
    }
    var fiber = toNum(p.fiberTarget);
    out.fiber = fiber != null && fiber >= 0 && fiber <= 200 ? fiber : null;
    return out;
  }

  /* ---------------- 异常值的「系统分析」 ---------------- */

  /**
   * 把抽象热量换算成具体东西。5000 kcal 不再只是「超了」，
   * 而是「约等于 21 碗米饭 / 2.8 天的目标摄入量」——用户自己能判断是不是手滑。
   */
  function equivalence(kcal, targetKcal) {
    var rice = null;
    for (var i = 0; i < FOODS.length; i++) {
      if (FOODS[i].name.indexOf('米饭') >= 0) { rice = better(FOODS[i], rice); }
    }
    var per100 = rice ? rice.per100 : 116;
    var bowlKcal = per100 * 2; /* 一碗按 200g 计 */
    var bowls = kcal / bowlKcal;
    var parts = [];
    if (bowls >= 0.5) parts.push('约等于 ' + round1(bowls) + ' 碗米饭（每碗 200g）');
    if (targetKcal && kcal >= targetKcal * 0.5) {
      parts.push('约为 ' + round1(kcal / targetKcal) + ' 天的目标摄入量');
    }
    return parts.join('，') || ('相当于 ' + Math.round(kcal / per100 * 100) + 'g 米饭');
  }

  /** 中性状态文案。只描述事实和下一步，不评价人；区间与图表共用同一设置。 */
  function statusText(sum, target, range) {
    var t = Number(target) || 1800;
    var r = range || { lo: 0.9, hi: 1.1 };
    if (!sum) return '今天还没记。先记一餐，这里会给出热量、营养素和剩余额度。';
    var ratio = sum / t;
    if (ratio < 0.5) return '已记 ' + Math.round(sum) + ' kcal，离目标还早。如果刚起步，继续记就好。';
    if (ratio < r.lo) return '已记 ' + Math.round(sum) + ' kcal，剩余约 ' + Math.round(t - sum) + ' kcal。';
    if (ratio <= r.hi) return '在目标区间内（' + Math.round(t * r.lo) + '–' + Math.round(t * r.hi) + ' kcal）。';
    return '已超过目标约 ' + Math.round(sum - t * r.hi) + ' kcal（按当前上限）。下一餐清淡一些即可，不需要补偿性节食。';
  }

  function mealByTime(d) {
    var h = (d instanceof Date ? d : new Date(d)).getHours();
    if (h < 10) return '早餐';
    if (h < 15) return '午餐';
    if (h < 20) return '晚餐';
    return '加餐';
  }

  /** 当日汇总：热量 + 宏量 + 餐次 + 数据完整度。at 用于区分今天与历史补看。 */
  function analyze(entries, tool, at) {
    var t = calorieTarget(tool);
    var r = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, count: entries.length,
              macroKnown: 0, meals: {}, mealEntries: {}, target: t.value, targetSource: t.source,
              estimated: t.estimated, macroTargets: macroTargets(tool, t.value) };
    entries.forEach(function (e) {
      var x = e.extra || {};
      if (isNum(x.value)) r.kcal += x.value;
      var hasMacro = isNum(x.protein) || isNum(x.fat) || isNum(x.carbs);
      if (hasMacro) {
        r.macroKnown++;
        r.protein += isNum(x.protein) ? x.protein : 0;
        r.fat += isNum(x.fat) ? x.fat : 0;
        r.carbs += isNum(x.carbs) ? x.carbs : 0;
        if (isNum(x.fiber)) r.fiber += x.fiber;
      }
      var meal = MEALS.indexOf(x.meal) >= 0 ? x.meal : mealByTime(e.startedAt);
      r.meals[meal] = (r.meals[meal] || 0) + (isNum(x.value) ? x.value : 0);
      if (!r.mealEntries[meal]) r.mealEntries[meal] = [];
      r.mealEntries[meal].push(e);
    });
    r.kcal = Math.round(r.kcal);
    r.protein = round1(r.protein); r.fat = round1(r.fat);
    r.carbs = round1(r.carbs); r.fiber = round1(r.fiber);
    r.remaining = Math.round(t.value - r.kcal);
    r.pct = t.value ? Math.round(r.kcal / t.value * 100) : 0;
    r.hints = [];
    if (r.count && r.macroKnown < r.count) {
      r.hints.push((r.count - r.macroKnown) + ' 笔只有热量、没有营养素数据；从食物库选择可以自动带出蛋白质/脂肪/碳水。');
    }
    if (r.pct > 120) {
      r.hints.push('这一天已超目标 20% 以上。下一餐优先蔬菜和蛋白质，不必少吃到补偿。');
    }
    var d = at ? new Date(at) : new Date();
    var isToday = localDayKey(d) === localDayKey(new Date());
    if (isToday && r.pct > 0 && r.pct < 50 && new Date().getHours() >= 20) {
      r.hints.push('今天记录偏少：如果是漏记，补上；如果真没吃够，睡前补一点蛋白质和主食。');
    }
    if (r.macroKnown && r.protein > 0) {
      var p = profile();
      var mt = r.macroTargets && r.macroTargets.protein;
      if (mt != null && r.protein < mt * 0.6) {
        r.hints.push('蛋白质目前 ' + r.protein + 'g，约为当前目标 ' + mt + 'g 的一半；可按自己的情况安排蛋、奶、鱼、豆制品或瘦肉。');
      } else if (isNum(p.weightKg) && r.protein < p.weightKg * 0.8) {
        r.hints.push('蛋白质目前 ' + r.protein + 'g；按体重粗算，常见参考是 ' +
          Math.round(p.weightKg * 0.8) + '–' + Math.round(p.weightKg * 1.2) + 'g。');
      }
    }
    return r;
  }

  function bar(label, value, color, goal) {
    var pct = goal > 0 ? Math.min(100, Math.round(Number(value) / goal * 100)) : 0;
    return '<div class="nu-row' + (goal ? ' has-goal' : '') + '"><span class="nu-k">' + esc(label) + '</span>' +
      '<b class="nu-v">' + esc(value) + ' g' + (goal ? ' / ' + goal + ' g' : '') + '</b>' +
      (goal ? '<i class="nu-progress"><em style="width:' + pct + '%;background:' + color + '"></em></i>'
            : '<i class="nu-dot" style="background:' + color + '"></i>') + '</div>';
  }

  /** 当日分析区的 HTML。calorie.js 只负责把它放进页面。 */
  function analysisHTML(entries, tool, at) {
    var a = analyze(entries, tool, at);
    if (!a.count) return '';
    var meals = MEALS.filter(function (m) { return a.meals[m]; })
      .map(function (m) {
        return '<span class="nu-chip">' + m + ' ' + Math.round(a.meals[m]) + ' kcal</span>';
      }).join('');
    var mt = a.macroTargets || {};
    var macros = a.macroKnown ?
      '<div class="nu-grid">' +
      bar('蛋白质', a.protein, '#7C9EF0', mt.protein) +
      bar('脂肪', a.fat, '#F2A65A', mt.fat) +
      bar('碳水', a.carbs, '#56C596', mt.carbs) +
      (a.fiber || mt.fiber != null ? bar('膳食纤维', a.fiber, '#8B7BD8', mt.fiber) : '') +
      '</div>' : '';
    var hints = a.hints.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('');
    var heading = at && localDayKey(new Date(at)) !== localDayKey(new Date()) ? '当日营养分析' : '今日分析';
    return '<div class="cal-sec nu-sec">' +
      '<div class="cal-sec-h"><span class="cal-sec-t">' + heading + '</span>' +
      '<span class="cal-sec-n">剩余 ' + a.remaining + ' kcal</span></div>' +
      '<div class="nu-target">目标 ' + a.target + ' kcal · ' + esc(a.targetSource) +
      (a.estimated ? '（估算，不是医嘱）' : '') + '</div>' +
      macros +
      (meals ? '<div class="nu-meals">' + meals + '</div>' : '') +
      (hints ? '<ul class="nu-hints">' + hints + '</ul>' : '') +
      '</div>';
  }

  /* ---------------- 卡路里按日索引与报告 ---------------- */

  function validCalorieEvent(e, toolId) {
    return e && (!toolId || e.toolId === toolId) && e.extra && isNum(e.extra.value) &&
      e.extra.value >= 0 && isFinite(new Date(e.startedAt).getTime());
  }

  function emptyDay(key) {
    return { day: key, value: 0, kcal: 0, count: 0, entries: [], protein: 0, fat: 0, carbs: 0, fiber: 0 };
  }

  /**
   * 一次扫描建立 dayKey 索引。周/月/日历都读同一份结果，
   * 不再为每一天调用 queryEvents 并遍历全部历史。
   */
  function diaryIndex(events, toolId) {
    var byDay = {};
    (events || []).forEach(function (e) {
      if (!validCalorieEvent(e, toolId)) return;
      var key = localDayKey(new Date(e.startedAt));
      var rec = byDay[key] || (byDay[key] = emptyDay(key));
      rec.entries.push(e);
      rec.count++;
      rec.value += e.extra.value;
      rec.kcal += e.extra.value;
      ['protein', 'fat', 'carbs', 'fiber'].forEach(function (k) {
        if (isNum(e.extra[k])) rec[k] += e.extra[k];
      });
    });
    Object.keys(byDay).forEach(function (key) {
      var rec = byDay[key];
      rec.value = Math.round(rec.value);
      rec.kcal = rec.value;
      rec.protein = round1(rec.protein); rec.fat = round1(rec.fat);
      rec.carbs = round1(rec.carbs); rec.fiber = round1(rec.fiber);
      rec.entries.sort(function (a, b) { return new Date(b.startedAt) - new Date(a.startedAt); });
    });
    return byDay;
  }

  function storeEventsForCalorie(toolId, todayOnly) {
    if (!App.Store) return [];
    if (todayOnly && App.Store.statEvents) return App.Store.statEvents();
    if (App.Store.queryEvents) return App.Store.queryEvents({ toolId: toolId });
    return App.Store.allEvents ? App.Store.allEvents() : [];
  }

  function dayRecord(byDay, key) {
    var rec = byDay && byDay[key];
    return rec || emptyDay(key);
  }

  function targetRange(tool) {
    var r = tool && tool.params && tool.params.range;
    if (Array.isArray(r) && r.length === 2 && isFinite(Number(r[0])) && isFinite(Number(r[1]))) {
      return { lo: Math.max(0, Number(r[0])), hi: Math.max(0, Number(r[1])) };
    }
    return { lo: 0.9, hi: 1.1 };
  }

  function rangeHit(value, target, range) {
    if (!(value > 0) || !(target > 0)) return false;
    return value >= target * range.lo && value <= target * range.hi;
  }

  /**
   * 区间报告。endKey 可以是月末/周末；未来日只返回日历占位，
   * 不进入 total / avg / hit / recorded 的分母。
   */
  function rangeReport(byDay, tool, startKey, endKey, nowKey) {
    var today = nowKey || localDayKey(new Date());
    var target = calorieTarget(tool).value;
    var range = targetRange(tool);
    var keys = daySeries(startKey, endKey);
    var days = keys.map(function (key) {
      var rec = dayRecord(byDay, key);
      var future = key > today;
      var hit = !future && rangeHit(rec.value, target, range);
      var over = !future && rec.count > 0 && rec.value > target * range.hi;
      var under = !future && rec.count > 0 && rec.value < target * range.lo;
      return { day: key, date: parseDay(key), value: rec.value, kcal: rec.value, count: rec.count,
        entries: rec.entries, protein: rec.protein, fat: rec.fat, carbs: rec.carbs, fiber: rec.fiber,
        future: future, hit: hit, over: over, under: under, recorded: rec.count > 0 };
    });
    var elapsed = days.filter(function (d) { return !d.future; });
    var total = elapsed.reduce(function (n, d) { return n + d.value; }, 0);
    var recordedDays = elapsed.filter(function (d) { return d.recorded; }).length;
    var hitDays = elapsed.filter(function (d) { return d.hit; }).length;
    var overDays = elapsed.filter(function (d) { return d.over; }).length;
    return {
      days: days, elapsedDays: elapsed.length, futureDays: days.length - elapsed.length,
      total: total, avg: elapsed.length ? Math.round(total / elapsed.length) : 0,
      recordedAvg: recordedDays ? Math.round(total / recordedDays) : 0,
      recordedDays: recordedDays, hitDays: hitDays, overDays: overDays,
      target: target, range: range, start: startKey, end: endKey
    };
  }

  function weekReport(byDay, tool, anchorKey, nowKey) {
    var start = weekStart(anchorKey || localDayKey(new Date()));
    var end = addDays(start, 6);
    return rangeReport(byDay, tool, localDayKey(start), localDayKey(end), nowKey);
  }

  function previousWeekReport(byDay, tool, report, nowKey) {
    var start = addDays(parseDay(report.start), -7);
    var end = addDays(start, 6);
    var prev = rangeReport(byDay, tool, localDayKey(start), localDayKey(end), nowKey);
    /* 本周只过了 n 天，就只与上周同一组 n 天比较，避免拿 7 天对比 2 天。 */
    prev.days = prev.days.slice(0, report.elapsedDays);
    prev.total = prev.days.reduce(function (n, d) { return n + d.value; }, 0);
    prev.comparisonDays = report.elapsedDays;
    return prev;
  }

  function monthRange(anchorKey) {
    var d = parseDay(anchorKey || localDayKey(new Date())) || new Date();
    var first = new Date(d.getFullYear(), d.getMonth(), 1, 12);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
    return { start: localDayKey(first), end: localDayKey(last), label: d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月' };
  }

  function monthReport(byDay, tool, anchorKey, nowKey) {
    var range = monthRange(anchorKey);
    var report = rangeReport(byDay, tool, range.start, range.end, nowKey);
    report.label = range.label;
    return report;
  }

  /** 导出当前工具的全部记录；CSV 含 UTF-8 BOM，Excel 直接打开不乱码。 */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    /* 防止菜名/来源以 = + - @ 开头时被电子表格解释为公式。 */
    if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function eventsCSV(events) {
    var headers = ['日期', '时间', '菜名', '餐次', '热量(kcal)', '蛋白质(g)', '脂肪(g)', '碳水(g)', '膳食纤维(g)', '克数(g)', '数据来源', '估算'];
    var lines = [headers.map(csvCell).join(',')];
    (events || []).filter(function (e) { return e && e.extra && isNum(e.extra.value); })
      .sort(function (a, b) { return new Date(a.startedAt) - new Date(b.startedAt); })
      .forEach(function (e) {
        var d = new Date(e.startedAt), x = e.extra;
        lines.push([
          localDayKey(d), pad2(d.getHours()) + ':' + pad2(d.getMinutes()),
          x.name || e.title || '', x.meal || mealByTime(e.startedAt), x.value,
          x.protein, x.fat, x.carbs, x.fiber, x.grams,
          x.source || (x.estimate ? '手动估算' : '食物库'), x.estimate ? '是' : '否'
        ].map(csvCell).join(','));
      });
    return '\uFEFF' + lines.join('\r\n');
  }

  function downloadCSV(events, filename) {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
    var blob = new Blob([eventsCSV(events)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || ('卡路里记录-' + localDayKey(new Date()) + '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return true;
  }

  /* ---------------- Open Food Facts（用户主动查询） ---------------- */

  var OFF_FIELDS = 'code,product_name,product_name_zh,generic_name_zh,brands,quantity,serving_size,nutriments,last_modified_t';

  function offNumber(nutriments, key) {
    var n = toNum(nutriments && nutriments[key]);
    return n != null && n >= 0 ? n : null;
  }

  /** 包装食品按每 100g/ml 规范化；缺失营养保留 null，绝不把缺失当成 0。 */
  function normalizeOffProduct(p) {
    if (!p || !p.code) return null;
    var n = p.nutriments || {};
    var kcal = offNumber(n, 'energy-kcal_100g');
    if (kcal == null) {
      var kj = offNumber(n, 'energy_100g');
      if (kj != null) kcal = Math.round(kj / 4.184);
    }
    if (kcal == null || kcal > 1000) return null;
    var name = p.product_name_zh || p.product_name || p.generic_name_zh || p.generic_name ||
      ((p.brands ? p.brands + ' ' : '') + '包装食品 ' + p.code);
    return {
      id: 'off:' + p.code, code: 'off:' + p.code, offCode: String(p.code),
      name: String(name).trim().slice(0, 80), per100: Math.round(kcal * 10) / 10,
      protein: offNumber(n, 'proteins_100g'), fat: offNumber(n, 'fat_100g'),
      carbs: offNumber(n, 'carbohydrates_100g'), fiber: offNumber(n, 'fiber_100g'),
      sugars: offNumber(n, 'sugars_100g'), sodiumMg: offNumber(n, 'sodium_100g') == null ? null : Math.round(offNumber(n, 'sodium_100g') * 1000),
      salt: offNumber(n, 'salt_100g'), brands: p.brands || '', quantity: p.quantity || '',
      servingSize: p.serving_size || '', group: '包装食品', source: 'Open Food Facts',
      sourceUrl: 'https://world.openfoodfacts.org/product/' + encodeURIComponent(p.code),
      lastModified: p.last_modified_t || null, custom: true, external: true, edible: 100
    };
  }

  function offFetch(url, timeoutMs) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('当前环境不支持联网查询'));
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, timeoutMs || 9000) : null;
    return fetch(url, {
      method: 'GET', headers: { Accept: 'application/json' }, signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('食品数据服务暂时不可用（' + res.status + '）');
      return res.json();
    }).catch(function (err) {
      if (err && err.name === 'AbortError') throw new Error('查询超时，请检查网络后重试');
      throw err;
    }).then(function (json) {
      if (timer) clearTimeout(timer);
      return json;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function searchOpenFoodFacts(query, limit) {
    var q = String(query || '').trim();
    if (!q) return Promise.resolve([]);
    var params = new URLSearchParams({
      search_terms: q, search_simple: '1', action: 'process', json: '1',
      page_size: String(limit || 24), fields: OFF_FIELDS, sort_by: 'popularity'
    });
    return offFetch('https://world.openfoodfacts.org/cgi/search.pl?' + params.toString())
      .then(function (json) {
        return (json.products || []).map(normalizeOffProduct).filter(Boolean);
      });
  }

  function lookupOpenFoodFacts(code) {
    var value = String(code || '').replace(/\D/g, '');
    if (value.length < 6) return Promise.reject(new Error('条码至少 6 位数字'));
    var params = new URLSearchParams({ fields: OFF_FIELDS });
    return offFetch('https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(value) + '.json?' + params.toString())
      .then(function (json) {
        if (json.status !== 1 || !json.product) throw new Error('没有找到这个条码，可改用名称搜索或自定义食物');
        var food = normalizeOffProduct(json.product);
        if (!food) throw new Error('这个商品缺少可用的每 100g 热量数据');
        return food;
      });
  }

  /* ---------------- 喝水 ---------------- */

  function waterGoalMl(tool) {
    /* 全站统一口径：工具手动目标 > 基准目标 > 体重×33 > 2000，且受医生上限约束。
       这里不再自己算，只保留无 Baseline 模块时的旧逻辑兜底。 */
    if (App.Baseline && App.Baseline.waterTargetMl) {
      var r = App.Baseline.waterTargetMl(tool);
      if (r && isNum(r.value)) return r.value;
    }
    var p = (tool && tool.params) || {};
    var prof = profile();
    var per = Number(p.mlPerUnit) || 250;
    if (Number(p.personalTarget) > 0) return Number(p.personalTarget) * per;
    if (isNum(prof.weightKg)) {
      var ml = prof.weightKg * (Number(p.goalPerKgMl) || 33);
      return Math.max(1200, Math.min(3500, Math.round(ml / 50) * 50));
    }
    var cups = App.Store && App.Store.targetOf ? App.Store.targetOf(tool, 8) : (Number(p.personalTarget) || Number(p.target) || 8);
    return cups * per;
  }

  /** 当前单杯容量。参数缺失时回到 250ml，老档案不会算出 NaN。 */
  function waterUnitMl(tool) {
    var p = (tool && tool.params) || {};
    var n = Number(p.mlPerUnit);
    return n > 0 ? n : 250;
  }

  /**
   * 一笔记录折算多少 ml。优先用这笔自己的 unitMl——
   * 以后把杯子从 250 改成 500，历史记录的 ml 不会被改写；
   * 老记录没有 unitMl 时才回落到当前设置。
   */
  function waterEventMl(entry, tool) {
    if (App.Intake && App.Intake.waterEventMl) {
      return Math.round(App.Intake.waterEventMl(entry, tool));
    }
    var x = (entry && entry.extra) || {};
    var v = Number(x.value);
    if (!isFinite(v)) return 0;
    var u = Number(x.unitMl);
    return Math.round(v * (u > 0 ? u : waterUnitMl(tool)));
  }

  /** 某一天（本地自然日）的喝水事件，按时间倒序。口径与工具页一致：全史记录。 */
  function waterDayEvents(tool, at) {
    if (!tool || !App.Store) return [];
    var d = at instanceof Date ? at : new Date(at || Date.now());
    var a = new Date(d); a.setHours(0, 0, 0, 0);
    var b = new Date(a); b.setDate(b.getDate() + 1);
    var list = App.Store.toolEvents ? App.Store.toolEvents(tool.id) : App.Store.allEvents();
    return (list || []).filter(function (e) {
      if (e.toolId !== tool.id) return false;
      var t = new Date(e.startedAt);
      if (t < a || t >= b) return false;
      return e.extra && isNum(e.extra.value);
    }).sort(function (x, y) { return new Date(y.startedAt) - new Date(x.startedAt); });
  }

  /** 当天合计：杯数、ml、笔数、逐笔明细。 */
  function waterDayStats(tool, at) {
    var events = waterDayEvents(tool, at);
    var cups = 0, ml = 0;
    events.forEach(function (e) {
      cups += e.extra.value;
      ml += waterEventMl(e, tool);
    });
    return { cups: round1(cups), ml: ml, count: events.length, events: events };
  }

  /**
   * 最近 n 天每天的完成度。目标优先用这笔记录写入时的 goalMl（当天口径），
   * 取不到就按当前目标——不新增存储，老记录也能画出来。
   */
  function waterTrend(tool, days, now) {
    if (!tool) return [];
    var n = days || 7;
    var goalNow = waterGoalMl(tool);
    var byDay = {};
    var list = App.Store && App.Store.toolEvents ? App.Store.toolEvents(tool.id)
      : (App.Store && App.Store.allEvents ? App.Store.allEvents() : []);
    (list || []).forEach(function (e) {
      if (e.toolId !== tool.id || !e.extra || !isNum(e.extra.value)) return;
      var k = localDayKey(new Date(e.startedAt));
      var rec = byDay[k] || (byDay[k] = { cups: 0, ml: 0, goalMl: 0, count: 0 });
      rec.cups += e.extra.value;
      rec.ml += waterEventMl(e, tool);
      rec.count++;
      var g = Number(e.extra.goalMl);
      if (isFinite(g) && g > 0) rec.goalMl = g;
    });
    var end = now instanceof Date ? now : new Date(now || Date.now());
    end.setHours(0, 0, 0, 0);
    var out = [];
    for (var i = n - 1; i >= 0; i--) {
      var d = new Date(end); d.setDate(d.getDate() - i);
      var key = localDayKey(d), rec = byDay[key];
      var goal = rec && rec.goalMl > 0 ? rec.goalMl : goalNow;
      var ml = rec ? rec.ml : 0;
      out.push({
        day: key, ml: ml, cups: rec ? round1(rec.cups) : 0, count: rec ? rec.count : 0,
        goalMl: goal, pct: goal ? Math.round(ml / goal * 100) : 0,
        done: goal > 0 && ml >= goal, isToday: i === 0
      });
    }
    return out;
  }

  /** 近 n 天汇总：达标天数 / 总天数、平均每天杯数。 */
  function waterSummary(tool, days, now) {
    var n = days || 30;
    var rows = waterTrend(tool, n, now);
    var hit = 0, cups = 0;
    rows.forEach(function (r) { if (r.done) hit++; cups += r.cups; });
    return { totalDays: n, hitDays: hit, avgCups: n ? Math.round(cups / n * 10) / 10 : 0, rows: rows };
  }

  /**
   * 喝水节奏。窗口默认 8:00–22:00：
   * 到下午 3 点只喝了 500ml，不再只是「3/8 杯」，而是「落后进度约 700ml，现在补 250ml」。
   */
  function waterPace(tool, now) {
    var p = (tool && tool.params) || {};
    var per = waterUnitMl(tool);
    var goal = waterGoalMl(tool);
    var d = now instanceof Date ? now : new Date();
    var stats = waterDayStats(tool, d);
    var consumed = stats.cups;
    var fluid = App.Intake ? App.Intake.fluidDay(tool, d) : { totalMl: stats.ml };
    var consumedMl = fluid.totalMl;
    var from = (p.remind && p.remind.from) || 8;
    var to = (p.remind && p.remind.to) || 22;
    var start = new Date(d); start.setHours(from, 0, 0, 0);
    var end = new Date(d); end.setHours(to, 0, 0, 0);
    var elapsed = Math.max(0, Math.min(1, (d - start) / (end - start)));
    var expectedMl = Math.round(goal * elapsed);
    var diff = consumedMl - expectedMl;
    var nextMl = Math.max(0, Math.min(per, goal - consumedMl));
    var text;
    if (consumedMl >= goal) text = '今天已到目标（' + consumedMl + ' / ' + goal + ' ml）。';
    else if (diff < -300) text = '现在已落后时间进度约 ' + Math.abs(diff) + ' ml，这一小时补 ' + nextMl + ' ml 就能跟上。';
    else if (diff > 300) text = '比时间进度多 ' + diff + ' ml，保持分散饮用即可。';
    else text = '节奏正常：已喝 ' + consumedMl + ' / ' + goal + ' ml，剩余 ' + (goal - consumedMl) + ' ml。';
    return { goalMl: goal, consumedMl: consumedMl, cups: round1(consumed),
      expectedMl: expectedMl, diffMl: diff, nextMl: nextMl, pct: Math.round(consumedMl / goal * 100), text: text };
  }

  /* ---------------- 咖啡 / 饮料：共享液体聚合 ----------------
   *
   * 口径只有一份：白水事件折算 ml + 咖啡/饮料写入时快照的 extra.waterMl。
   * 喝水页、首页水卡、提醒和趋势都读 fluidDay()，不再各自算一套。
   * 这里只读 events，不回写、不改喝水记录。
   */

  var COFFEE_CATALOG = [
    /* 数值为常见估算，允许在记录前调整。mg 不是医学剂量。 */
    { id: 'americano', name: '美式', basis: '100ml', per100CaffeineMg: 60, defaultVolumeMl: 240, emoji: '☕' },
    { id: 'latte', name: '拿铁', basis: 'shot', mgPerServing: 75, servingMl: 30, defaultVolumeMl: 300, emoji: '🥛' },
    { id: 'cappuccino', name: '卡布奇诺', basis: 'shot', mgPerServing: 75, servingMl: 30, defaultVolumeMl: 250, emoji: '☕' },
    { id: 'espresso', name: '浓缩', basis: 'shot', mgPerServing: 63, servingMl: 30, defaultVolumeMl: 30, emoji: '⚫' },
    { id: 'instant', name: '速溶', basis: 'cup', mgPerServing: 60, servingMl: 200, defaultVolumeMl: 200, emoji: '🥄' },
    { id: 'coldbrew', name: '冷萃', basis: '100ml', per100CaffeineMg: 60, defaultVolumeMl: 300, emoji: '🧊' },
    { id: 'blacktea', name: '红茶', basis: '100ml', per100CaffeineMg: 20, defaultVolumeMl: 240, emoji: '🍵' },
    { id: 'greentea', name: '绿茶', basis: '100ml', per100CaffeineMg: 15, defaultVolumeMl: 240, emoji: '🍵' },
    { id: 'cola', name: '可乐', basis: '100ml', per100CaffeineMg: 10, defaultVolumeMl: 330, emoji: '🥤' },
    { id: 'energy', name: '能量饮料', basis: '100ml', per100CaffeineMg: 32, defaultVolumeMl: 250, emoji: '⚡' }
  ];

  var BEVERAGE_CATALOG = [
    { name: '可乐', per100: { sugarG: 10.6, sodiumMg: 12, energyKcal: 43, caffeineMg: 10 }, sugarType: 'added', defaultVolumeMl: 330, emoji: '🥤' },
    { name: '雪碧', per100: { sugarG: 10.0, sodiumMg: 20, energyKcal: 42, caffeineMg: 0 }, sugarType: 'added', defaultVolumeMl: 330, emoji: '🥤' },
    { name: '橙汁', per100: { sugarG: 9.0, sodiumMg: 3, energyKcal: 45, caffeineMg: 0 }, sugarType: 'total', defaultVolumeMl: 300, emoji: '🍊' },
    { name: '苹果汁', per100: { sugarG: 10.0, sodiumMg: 4, energyKcal: 46, caffeineMg: 0 }, sugarType: 'total', defaultVolumeMl: 300, emoji: '🍎' },
    { name: '牛奶', per100: { sugarG: 4.8, sodiumMg: 55, energyKcal: 65, caffeineMg: 0 }, sugarType: 'total', defaultVolumeMl: 250, emoji: '🥛' },
    { name: '酸奶饮品', per100: { sugarG: 11.0, sodiumMg: 45, energyKcal: 75, caffeineMg: 0 }, sugarType: 'total', defaultVolumeMl: 250, emoji: '🥛' },
    { name: '奶茶', per100: { sugarG: 8.0, sodiumMg: 30, energyKcal: 75, caffeineMg: 18 }, sugarType: 'added', defaultVolumeMl: 500, emoji: '🧋' },
    { name: '运动饮料', per100: { sugarG: 6.0, sodiumMg: 45, energyKcal: 25, caffeineMg: 0 }, sugarType: 'added', defaultVolumeMl: 500, emoji: '🏃' },
    { name: '苏打水', per100: { sugarG: 0, sodiumMg: 8, energyKcal: 0, caffeineMg: 0 }, sugarType: 'total', defaultVolumeMl: 330, emoji: '🫧' },
    { name: '无糖茶', per100: { sugarG: 0, sodiumMg: 2, energyKcal: 0, caffeineMg: 12 }, sugarType: 'total', defaultVolumeMl: 500, emoji: '🍵' }
  ];

  function toolByName(name) {
    if (!App.Store) return null;
    var list = App.Store.tools ? App.Store.tools(null) : [];
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function eventsOf(tool) {
    if (!tool || !App.Store) return [];
    var list = App.Store.allEvents ? App.Store.allEvents()
      : (App.Store.toolEvents ? App.Store.toolEvents(tool.id) : []);
    return (list || []).filter(function (e) { return e.toolId === tool.id; });
  }

  /** 某个自然日（本地）这个工具的记录，按时间倒序。 */
  function dayEvents(tool, at) {
    var d = at instanceof Date ? at : new Date(at || Date.now());
    var a = new Date(d); a.setHours(0, 0, 0, 0);
    var b = new Date(a); b.setDate(b.getDate() + 1);
    return eventsOf(tool).filter(function (e) {
      var t = new Date(e.startedAt);
      return t >= a && t < b && e.extra && isNum(e.extra.value);
    }).sort(function (x, y) { return new Date(y.startedAt) - new Date(x.startedAt); });
  }

  function customOf(tool) {
    var list = (tool && tool.params && tool.params.custom) || [];
    return Array.isArray(list) ? list : [];
  }

  function coffeeCatalog(tool) {
    var custom = customOf(tool).map(function (c) {
      var basis = c.basis === '100ml' ? '100ml' : (c.basis === 'cup' ? 'cup' : 'shot');
      return {
        name: c.name, basis: basis,
        mgPerServing: c.mgPerServing == null ? null : Number(c.mgPerServing),
        per100CaffeineMg: c.per100CaffeineMg == null ? null : Number(c.per100CaffeineMg),
        servingMl: Number(c.servingMl) || 30,
        defaultVolumeMl: Number(c.defaultVolumeMl) || 250,
        custom: true
      };
    }).filter(function (c) { return !!c.name; });
    return COFFEE_CATALOG.concat(custom);
  }

  function beverageCatalog(tool) {
    var custom = customOf(tool).map(function (c) {
      var p = c.per100 || {};
      return {
        name: c.name,
        per100: {
          sugarG: Number(p.sugarG) || 0, sodiumMg: Number(p.sodiumMg) || 0,
          energyKcal: Number(p.energyKcal) || 0, caffeineMg: Number(p.caffeineMg) || 0
        },
        sugarType: c.sugarType === 'added' ? 'added' : 'total',
        defaultVolumeMl: Number(c.defaultVolumeMl) || 330,
        custom: true
      };
    }).filter(function (c) { return !!c.name; });
    return BEVERAGE_CATALOG.concat(custom);
  }

  /**
   * 一杯咖啡的咖啡因。两种基准分开算：
   *   100ml 基准：mg/100ml × 容量
   *   份 / shot 基准：mg/份 × 份数
   * 不能一律用「容量 × 浓度」，拿铁和浓缩会算错。
   */
  function caffeineOf(item, amount) {
    amount = amount || {};
    if (!item) return { volumeMl: 0, servings: 0, caffeineMg: 0 };
    if (item.basis === '100ml') {
      var vol = Number(amount.volumeMl) || Number(item.defaultVolumeMl) || 250;
      return {
        volumeMl: Math.round(vol), servings: 0,
        caffeineMg: Math.round((Number(item.per100CaffeineMg) || 0) * vol / 100)
      };
    }
    var servings = Number(amount.servings);
    if (!(servings > 0)) servings = 1;
    var servingMl = Number(item.servingMl) || 250;
    var volume = Number(amount.volumeMl);
    if (!(volume > 0)) volume = Number(item.defaultVolumeMl) || Math.round(servings * servingMl);
    return {
      volumeMl: Math.round(volume), servings: round1(servings),
      caffeineMg: Math.round((Number(item.mgPerServing) || 0) * servings)
    };
  }

  /** 统一折算成每 100ml 的咖啡因，写入快照用。 */
  function caffeinePer100(item) {
    if (!item) return 0;
    if (item.basis === '100ml') return Number(item.per100CaffeineMg) || 0;
    var ml = Number(item.servingMl) || 250;
    return ml > 0 ? Math.round((Number(item.mgPerServing) || 0) / ml * 100) : 0;
  }

  /** 饮料按容量折算糖 / 钠 / 能量 / 咖啡因。 */
  function beverageNutrients(item, volumeMl) {
    var p = (item && item.per100) || {};
    var vol = Number(volumeMl) || Number(item && item.defaultVolumeMl) || 0;
    var f = vol / 100;
    return {
      volumeMl: Math.round(vol),
      sugarG: round1((Number(p.sugarG) || 0) * f),
      sodiumMg: Math.round((Number(p.sodiumMg) || 0) * f),
      energyKcal: Math.round((Number(p.energyKcal) || 0) * f),
      caffeineMg: Math.round((Number(p.caffeineMg) || 0) * f)
    };
  }

  /** 统一入口在 intake.js；这里只保留兼容转发，不维护第二套折算。 */
  function fluidDay(tool, at) {
    if (tool instanceof Date || typeof tool === 'number' || typeof tool === 'string') {
      at = tool;
      tool = null;
    }
    if (App.Intake && App.Intake.fluidDay) return App.Intake.fluidDay(tool, at);
    var d = at instanceof Date ? at : new Date(at || Date.now());
    var water = tool && tool.params ? tool : toolByName('喝水');
    var stats = waterDayStats(water, d);
    return { ownMl: stats.ml, coffeeMl: 0, otherMl: 0, totalMl: stats.ml,
      sources: { water: { ml: stats.ml }, coffee: { ml: 0 }, other: { ml: 0 } } };
  }

  /* ---- 咖啡因残留：单室一级消除 C(t)=Σ D_i·0.5^((t-t_i)/t½) ---- */

  function dosesOf(events) {
    var out = [];
    (events || []).forEach(function (e) {
      var mg = Number(e.extra && e.extra.caffeineMg);
      if (!isFinite(mg) || mg <= 0) return;
      out.push({ at: new Date(e.startedAt), mg: mg });
    });
    return out;
  }

  function halfLifeOf(h) {
    var v = Number(h);
    return isFinite(v) && v >= 2 && v <= 8 ? v : 5;
  }

  function residualAt(doses, at, halfLifeH) {
    var hl = halfLifeOf(halfLifeH);
    var t = at instanceof Date ? at : new Date(at);
    var sum = 0;
    doses.forEach(function (dose) {
      var hours = (t - dose.at) / 3600000;
      if (hours >= 0) sum += dose.mg * Math.pow(0.5, hours / hl);
    });
    return Math.round(sum * 10) / 10;
  }

  /** 只使用「我的」里已填写的入睡时间；取不到就不估算睡前项。 */
  function bedTimeOf(now) {
    var p = profile();
    var s = p && p.baseline && p.baseline.schedule;
    if ((!s || !s.bedTime) && p && p.sleep) s = p.sleep;
    var raw = s && s.bedTime;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw || ''))) {
      return { at: null, label: null, fromBaseline: false };
    }
    var parts = String(raw).split(':');
    var d = new Date(now);
    d.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    if (d < now) d.setDate(d.getDate() + 1);
    return { at: d, label: raw, fromBaseline: true };
  }

  function coffeeCurve(events, now, halfLifeH, hours) {
    var doses = dosesOf(events);
    var t = now instanceof Date ? now : new Date(now || Date.now());
    if (!doses.length) return { points: [], maxMg: 0, start: t, end: t };
    var start = doses.reduce(function (a, d) { return d.at < a ? d.at : a; }, doses[0].at);
    var end = new Date(t.getTime() + (hours || 12) * 3600000);
    var span = Math.max(3600000, end - start);
    var step = Math.max(300000, Math.ceil(span / 80 / 300000) * 300000);
    var points = [];
    for (var s = start.getTime(); s <= end.getTime(); s += step) {
      points.push({ at: new Date(s), mg: residualAt(doses, new Date(s), halfLifeH) });
    }
    var maxMg = 0;
    points.forEach(function (p) { if (p.mg > maxMg) maxMg = p.mg; });
    return { points: points, maxMg: maxMg, start: start, end: end };
  }

  /** 体内残留、降到 50mg 以下的时间、睡前残留、曲线。全部是模型估算。 */
  function coffeeResidual(events, now, halfLifeH) {
    var t = now instanceof Date ? now : new Date(now || Date.now());
    var hl = halfLifeOf(halfLifeH);
    var doses = dosesOf(events);
    var nowMg = residualAt(doses, t, hl);
    var belowAt = null;
    if (doses.length) {
      for (var m = 0; m <= 72 * 60; m += 5) {
        var probe = new Date(t.getTime() + m * 60000);
        if (residualAt(doses, probe, hl) < 50) { belowAt = probe; break; }
      }
    }
    var bed = bedTimeOf(t);
    return {
      nowMg: nowMg,
      belowAt: belowAt,
      sleepMg: bed.at ? residualAt(doses, bed.at, hl) : null,
      sleepAt: bed.at,
      sleepLabel: bed.label,
      sleepFromBaseline: bed.fromBaseline,
      halfLifeH: hl,
      doses: doses,
      curve: coffeeCurve(events, t, hl, 12)
    };
  }

  function coffeeDay(tool, at) {
    var events = dayEvents(tool, at);
    var mg = 0;
    events.forEach(function (e) { mg += Number(e.extra && e.extra.caffeineMg) || 0; });
    return { events: events, caffeineMg: Math.round(mg) };
  }

  /** 饮料里的咖啡因只读汇总，给咖啡页的「其他来源」看，不重复计入总量。 */
  function beverageDay(tool, at) {
    var events = dayEvents(tool, at);
    var sugarG = 0, addedSugarG = 0, sodiumMg = 0, energyKcal = 0, caffeineMg = 0, sugaryCups = 0, unknownAdded = 0;
    events.forEach(function (e) {
      var x = e.extra || {};
      var s = Number(x.sugarG) || 0;
      sugarG += s;
      sodiumMg += Number(x.sodiumMg) || 0;
      energyKcal += Number(x.energyKcal) || 0;
      caffeineMg += Number(x.caffeineMg) || 0;
      if (x.sugarType === 'added') addedSugarG += s;
      else if (s > 0) unknownAdded++;
      if (s > 0) sugaryCups++;
    });
    return {
      events: events,
      sugarG: round1(sugarG),
      addedSugarG: round1(addedSugarG),
      sodiumMg: Math.round(sodiumMg),
      energyKcal: Math.round(energyKcal),
      caffeineMg: Math.round(caffeineMg),
      sugaryCups: sugaryCups,
      unknownAdded: unknownAdded
    };
  }

  /** 最近 n 天逐日汇总，供两个新工具的 7 / 30 天趋势使用。 */
  function drinkTrend(tool, days, now, valueOf) {
    var n = days || 7;
    var end = now instanceof Date ? now : new Date(now || Date.now());
    end.setHours(0, 0, 0, 0);
    var out = [];
    for (var i = n - 1; i >= 0; i--) {
      var d = new Date(end); d.setDate(d.getDate() - i);
      out.push({
        day: localDayKey(d),
        isToday: i === 0,
        value: valueOf ? valueOf(tool, d) : 0
      });
    }
    return out;
  }

  function coffeeTrend(tool, days, now, limitMg) {
    var limit = Number(limitMg) || 400;
    var rows = drinkTrend(tool, days, now, function (t, d) {
      return coffeeDay(t, d).caffeineMg;
    });
    var over = 0, sum = 0;
    rows.forEach(function (r) { sum += r.value; if (r.value > limit) over++; });
    return { rows: rows, limitMg: limit, overDays: over, avgMg: Math.round(sum / (rows.length || 1)) };
  }

  function beverageTrend(tool, days, now) {
    var rows = drinkTrend(tool, days, now, function (t, d) {
      var s = beverageDay(t, d);
      return { sugarG: s.sugarG, sodiumMg: s.sodiumMg, sugaryCups: s.sugaryCups };
    });
    var sugar = 0, sodium = 0, cups = 0;
    rows.forEach(function (r) {
      sugar += r.value.sugarG; sodium += r.value.sodiumMg; cups += r.value.sugaryCups;
    });
    return {
      rows: rows,
      avgSugarG: round1(sugar / (rows.length || 1)),
      avgSodiumMg: Math.round(sodium / (rows.length || 1)),
      sugaryCups: cups
    };
  }

  /* ---------------- 体温 ---------------- */

  var RED_FLAGS = ['发热持续 3 天以上', '呼吸困难、胸痛', '意识模糊、抽搐', '剧烈头痛或颈部僵硬',
    '皮疹快速扩散', '明显脱水（尿量很少、口干的厉害）', '婴幼儿、孕妇、免疫低下人群发热'];

  /**
   * 发热分档。测量部位不同阈值不同：腋温偏低，耳温/肛温偏高。
   * 只给固定分级和就医红线，不做诊断。
   */
  function feverAssess(value, site) {
    /* 新页面优先使用 temperature.js 的统一规则；单独加载 nutrition.js 时
       （例如旧测试或缓存页面）仍保留下面的原实现作为兼容兜底。 */
    if (App.Temperature && App.Temperature.assess) return App.Temperature.assess(value, site);
    var v = Number(value);
    if (!isFinite(v)) return null;
    var s = site || 'axillary';
    var feverLine = s === 'ear' ? 38.0 : (s === 'oral' ? 37.5 : 37.3);
    var normalHigh = s === 'ear' ? 37.7 : (s === 'oral' ? 37.2 : 37.0);
    var level, label, advice;
    if (v < 36.0) { level = 'low'; label = '偏低'; advice = '先确认测量方法：夹紧腋下、测够时间，搓热后复测一次；持续偏低或伴乏力、意识变化要就医。'; }
    else if (v <= normalHigh) { level = 'normal'; label = '正常'; advice = '在正常区间。有症状就继续观察并记录，不需要因为单次读数紧张。'; }
    else if (v < feverLine) { level = 'border'; label = '临界'; advice = '处在正常与发热的边界。隔 1–2 小时复测，记录症状变化。'; }
    else if (v < 38.0) { level = 'lowFever'; label = '低热'; advice = '低热。补水、休息、观察；把症状和用药一起记上，方便复盘。'; }
    else if (v < 39.0) { level = 'midFever'; label = '中热'; advice = '中热。补水休息，必要时按说明用退烧药；持续超过 3 天或出现红线症状就就医。'; }
    else if (v < 41.0) { level = 'highFever'; label = '高热'; advice = '高热。建议尽快就医评估，尤其是儿童、老人、孕妇或有基础病的人。'; }
    else { level = 'critical'; label = '超高热'; advice = '超过 41°C 属于紧急情况，请立即就医。'; }
    return { level: level, label: label, advice: advice, redFlags: RED_FLAGS,
      feverLine: feverLine, disclaimer: '以上只是分级和就医提示，不是诊断。' };
  }

  App.Nutrition = {
    foods: function () { return FOODS; },
    common: common,
    search: search,
    normalizeSearch: normalizeSearch,
    findByName: findByName,
    findFood: findFood,
    customFoods: customFoods,
    favoriteFoods: favoriteFoods,
    recentFoods: recentFoods,
    scaleFood: scaleFood,
    servingsFor: servingsFor,
    MEALS: MEALS,
    mealTemplates: mealTemplates,
    recipes: recipes,
    recipeNutrition: recipeNutrition,
    duplicateEventExtra: duplicateEventExtra,
    profile: profile,
    bmr: bmr,
    tdee: tdee,
    calorieTarget: calorieTarget,
    macroTargets: macroTargets,
    equivalence: equivalence,
    statusText: statusText,
    mealByTime: mealByTime,
    analyze: analyze,
    analysisHTML: analysisHTML,
    localDayKey: localDayKey,
    parseDay: parseDay,
    addDays: addDays,
    daySeries: daySeries,
    weekStart: weekStart,
    diaryIndex: diaryIndex,
    storeEventsForCalorie: storeEventsForCalorie,
    dayRecord: dayRecord,
    targetRange: targetRange,
    rangeHit: rangeHit,
    rangeReport: rangeReport,
    weekReport: weekReport,
    previousWeekReport: previousWeekReport,
    monthRange: monthRange,
    monthReport: monthReport,
    eventsCSV: eventsCSV,
    downloadCSV: downloadCSV,
    normalizeOffProduct: normalizeOffProduct,
    searchOpenFoodFacts: searchOpenFoodFacts,
    lookupOpenFoodFacts: lookupOpenFoodFacts,
    waterGoalMl: waterGoalMl,
    waterUnitMl: waterUnitMl,
    waterEventMl: waterEventMl,
    waterDayEvents: waterDayEvents,
    waterDayStats: waterDayStats,
    waterTrend: waterTrend,
    waterSummary: waterSummary,
    waterPace: waterPace,
    COFFEE_CATALOG: COFFEE_CATALOG,
    BEVERAGE_CATALOG: BEVERAGE_CATALOG,
    coffeeCatalog: coffeeCatalog,
    beverageCatalog: beverageCatalog,
    caffeineOf: caffeineOf,
    caffeinePer100: caffeinePer100,
    beverageNutrients: beverageNutrients,
    coffeeDay: coffeeDay,
    beverageDay: beverageDay,
    residualAt: residualAt,
    coffeeResidual: coffeeResidual,
    coffeeTrend: coffeeTrend,
    beverageTrend: beverageTrend,
    drinkTrend: drinkTrend,
    dayEvents: dayEvents,
    feverAssess: feverAssess,
    RED_FLAGS: RED_FLAGS
  };
})(window);

