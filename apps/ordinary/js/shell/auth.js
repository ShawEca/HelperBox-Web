/**
 * auth.js —— 本地档案 / 首次登录 / 个人化向导。
 *
 * 这不是云账号，也不会把数据上传。它解决的是另一件更实际的事：
 * 在用户看到 25 个工具之前，先知道他是什么样的人、想先管什么。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var KEY = 'helperbox.profile.v1';
  var SESSION_KEY = 'helperbox.session.v1';
  var AVATARS = ['🦊', '🐼', '🐸', '🐱', '🌱', '⭐'];
  var FOCUS = [
    { id: 'student', emoji: '📚', title: '学业成长', sub: '考试、阅读、专注', order: ['0007', '0006', '0005', '0001', '0003', '0008', '0004', '0002'] },
    { id: 'work', emoji: '💻', title: '工作节奏', sub: '项目、待办、复盘', order: ['0006', '0007', '0005', '0001', '0004', '0003', '0002', '0008'] },
    { id: 'health', emoji: '🌿', title: '身心健康', sub: '睡眠、喝水、运动', order: ['0005', '0001', '0004', '0003', '0006', '0007', '0008', '0002'] },
    { id: 'home', emoji: '🏡', title: '家庭生活', sub: '采购、养护、家务', order: ['0003', '0001', '0002', '0005', '0006', '0007', '0008', '0004'] },
    { id: 'balance', emoji: '🌈', title: '均衡生活', sub: '每一样都顾一点', order: ['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008'] }
  ];
  var GOALS = [
    { id: 'focus', emoji: '🍅', title: '专注' },
    { id: 'todo', emoji: '✅', title: '待办' },
    { id: 'water', emoji: '💧', title: '喝水' },
    { id: 'sleep', emoji: '🌙', title: '睡眠' },
    { id: 'read', emoji: '📖', title: '阅读' },
    { id: 'move', emoji: '🏃', title: '运动' }
  ];
  var FEEDBACK = [
    { id: 'gentle', emoji: '🌱', title: '温和提醒', sub: '先肯定，再给一步建议' },
    { id: 'balanced', emoji: '⚖️', title: '直接但不催促', sub: '把事实、差距和下一步说清楚' },
    { id: 'strict', emoji: '🎯', title: '严格对照目标', sub: '更明确地指出未达标之处' }
  ];

  var gate = null;
  var done = null;
  var seed = { name: '', avatar: '🦊', focus: 'balance', goals: ['focus', 'todo', 'water'] };

  function nowIso() { return new Date().toISOString(); }

  function markSession() {
    try { global.sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) { /* 忽略不可用会话存储 */ }
  }
  function hasSession() {
    try { return global.sessionStorage.getItem(SESSION_KEY) === '1'; } catch (e) { return false; }
  }
  function clearSession() {
    try { global.sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* 忽略 */ }
  }

  function readProfile() {
    /* V11.6：有档案注册表时，注册表就是唯一事实来源。
       空白档案必须保持 profile = null，否则会回退到旧全局档案，
       用户点“新建档案”后会被误判成已有档案，卡在档案选择页。 */
    if (App.Accounts && App.Accounts.profile) {
      if (!App.Accounts.activeId()) return null;
      return App.Accounts.profile();
    }
    /* 仅兼容没有注册表的极老数据。 */
    try {
      var raw = global.localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* 忽略损坏档案 */ }
    var s = App.Store && App.Store.getSettings ? App.Store.getSettings() : null;
    return (s && s.profile) || null;
  }

  function numberIn(v, min, max) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    if (!isFinite(n)) return null;
    return Math.max(min, Math.min(max, n));
  }

  /* ---------- 生活基准（全部选填） ----------
     baseline 按六组存放，字段缺省为 null，不往存储里塞假默认值。
     未知键、未知分组、旧档案缺失 baseline 都原样保留。
     所有字段在任何目标方向、任何性别下都可见可填：差异化只靠排序、提示语和推荐默认值，
     不隐藏、不删除、不回退功能。front 是该字段在对应目标下的排序权重（越小越靠前）。 */
  var BASELINE_GROUPS = [
    { id: 'body', icon: '🧍', title: '身体', sub: '估算热量与喝水的基础', fields: [
      { key: 'sex', label: '生理性别', type: 'select', options: [['male', '男'], ['female', '女'], ['other', '其他']] },
      { key: 'birthYear', label: '出生年份', type: 'number', unit: '年', min: 1900, max: 2020, step: 1, placeholder: '例如 1998' },
      { key: 'heightCm', label: '身高', type: 'number', unit: 'cm', min: 80, max: 250, step: 0.5, placeholder: '例如 170' },
      { key: 'weightKg', label: '体重', type: 'number', unit: 'kg', min: 20, max: 300, step: 0.1, placeholder: '例如 60' },
      { key: 'bodyFatPct', label: '体脂率', type: 'number', unit: '%', min: 3, max: 70, step: 0.1, placeholder: '有体脂秤再填', front: { lose: 1 } },
      { key: 'waistCm', label: '腰围', type: 'number', unit: 'cm', min: 30, max: 200, step: 0.5, placeholder: '例如 72', front: { lose: 2 } },
      { key: 'cycleTracking', label: '是否追踪生理周期', type: 'select', options: [['yes', '追踪'], ['no', '不追踪']], note: '可选，不填不影响', hint: '只用于在记录里标注周期，不做健康判断' }
    ] },
    { id: 'activity', icon: '🏃', title: '活动', sub: '决定热量系数与步数建议', fields: [
      { key: 'activityLevel', label: '日常活动量', type: 'select', options: [['sedentary', '久坐为主'], ['light', '轻度活动'], ['moderate', '中等活动'], ['high', '高强度']] },
      { key: 'workoutsPerWeek', label: '每周运动', type: 'number', unit: '次', min: 0, max: 30, step: 1, placeholder: '例如 3', front: { gain: 1 } },
      { key: 'focusArea', label: '主要训练部位', type: 'select', options: [['chest', '胸'], ['back', '背'], ['legs', '腿'], ['shoulders', '肩臂'], ['core', '核心'], ['fullbody', '全身'], ['cardio', '有氧']], front: { gain: 2 } },
      { key: 'mainExercise', label: '主要运动', type: 'text', maxlength: 40, placeholder: '例如 慢跑、力量训练' },
      { key: 'avgSteps', label: '日均步数', type: 'number', unit: '步', min: 0, max: 200000, step: 100, placeholder: '例如 6000' }
    ] },
    { id: 'schedule', icon: '🌙', title: '作息', sub: '睡眠目标与晚间节奏', fields: [
      { key: 'bedTime', label: '入睡时间', type: 'time', front: { routine: 1 } },
      { key: 'wakeTime', label: '起床时间', type: 'time', front: { routine: 2 } },
      { key: 'sleepHours', label: '睡眠时长', type: 'number', unit: '小时', min: 0, max: 24, step: 0.5, placeholder: '例如 7.5', front: { routine: 3 } },
      { key: 'nap', label: '是否午睡', type: 'select', options: [['yes', '会午睡'], ['no', '不午睡']] },
      { key: 'chronotype', label: '时型', type: 'select', options: [['early', '早型 · 偏早睡早起'], ['middle', '中间型'], ['late', '晚型 · 偏晚睡晚起']], note: '只改清醒度曲线的相位，不改睡眠目标', hint: '早起就困、晚上精神，选晚型；岔不准就留空，按中间型算' }
    ] },
    { id: 'goal', icon: '🎯', title: '目标', sub: '工具默认目标从这里推导', fields: [
      { key: 'goalType', label: '目标方向', type: 'select', options: [['lose', '减脂'], ['maintain', '保持'], ['gain', '增肌'], ['routine', '规律作息']], front: { lose: 1 } },
      { key: 'targetWeightKg', label: '目标体重', type: 'number', unit: 'kg', min: 20, max: 300, step: 0.1, placeholder: '只用于对比展示', front: { lose: 2 } },
      { key: 'waterTargetMl', label: '饮水目标', type: 'number', unit: 'ml', min: 500, max: 10000, step: 50, placeholder: '留空按体重估算' },
      { key: 'stepTarget', label: '步数目标', type: 'number', unit: '步', min: 0, max: 200000, step: 500, placeholder: '留空按活动量推荐' }
    ] },
    { id: 'diet', icon: '🍚', title: '饮食', sub: '只记录偏好，不做评判', fields: [
      { key: 'dietPref', label: '饮食偏好', type: 'select', options: [['omnivore', '荤素都吃'], ['vegetarian', '素食'], ['vegan', '纯素'], ['halal', '清真'], ['other', '其他']] },
      { key: 'drinkType', label: '常喝饮品', type: 'select', options: [['coffee', '咖啡'], ['tea', '茶'], ['energy', '功能饮料'], ['none', '基本不喝']] },
      { key: 'caffeineCups', label: '每天几杯', type: 'number', unit: '杯', min: 0, max: 20, step: 1, placeholder: '例如 1' },
      { key: 'drinkSugar', label: '是否加糖', type: 'select', options: [['no', '不加糖'], ['yes', '加糖']] },
      { key: 'alcohol', label: '是否饮酒', type: 'select', options: [['yes', '会喝'], ['no', '不喝']] },
      { key: 'allergies', label: '忌口或过敏', type: 'text', maxlength: 100, placeholder: '例如 花生、乳糖' }
    ] },
    { id: 'health', icon: '🩺', title: '健康', sub: '只记录，不做诊断', fields: [
      { key: 'conditions', label: '已知情况', type: 'text', maxlength: 200, placeholder: '例如 高血压，按医嘱控制' },
      { key: 'waterLimitMl', label: '饮水上限', type: 'number', unit: 'ml', min: 500, max: 10000, step: 50, placeholder: '医生有上限时再填' },
      { key: 'avoidActions', label: '不宜做的动作', type: 'text', maxlength: 200, placeholder: '例如 避免长时间憋气训练' }
    ] }
  ];

  var BASELINE_TOTAL = BASELINE_GROUPS.reduce(function (n, g) { return n + g.fields.length; }, 0);

  /* 目标方向只改变排序与提示语，不改变字段集合。 */
  var GOAL_HINTS = {
    lose: { title: '减脂', text: '体脂率、腰围、目标体重会排到各组前面；卡路里目标按 TDEE × 0.85。' },
    maintain: { title: '保持', text: '所有字段都保留，顺序不变，按需填写即可。' },
    gain: { title: '增肌', text: '每周运动次数、主要训练部位会排到前面；卡路里目标按 TDEE × 1.10。' },
    routine: { title: '规律作息', text: '入睡、起床、睡眠时长会排到前面；睡眠默认目标直接取这里的时长。' },
    _default: { title: '未选择', text: '先选一个目标方向，对应的记录项会自动展开。' }
  };

  /* 活动量不是同一句话：久坐的人需要的起步步数和提醒完全不同。 */
  var ACTIVITY_HINTS = {
    sedentary: { title: '久坐为主', tip: '每小时起身走 2 分钟，比一次走很久更容易坚持。', steps: 6000 },
    light: { title: '轻度活动', tip: '日常以走动为主，通勤里多走一段就够。', steps: 8000 },
    moderate: { title: '中等活动', tip: '已经有固定活动，重点是把节奏稳住。', steps: 10000 },
    high: { title: '高强度', tip: '训练量已经不小，留意恢复和补水。', steps: 12000 },
    _default: { title: '还没选', tip: '选一个活动量，步数建议会跟着变。', steps: 8000 }
  };
  var ACTIVITY_STEPS = { sedentary: 6000, light: 8000, moderate: 10000, high: 12000 };

  function goalHint(p) {
    var gt = p && p.baseline && p.baseline.goal ? p.baseline.goal.goalType : null;
    return GOAL_HINTS[gt] || GOAL_HINTS._default;
  }
  function activityHint(p) {
    var lv = p && p.baseline && p.baseline.activity ? p.baseline.activity.activityLevel : null;
    return ACTIVITY_HINTS[lv] || ACTIVITY_HINTS._default;
  }

  function cloneObject(v) {
    var out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = v[k];
    return out;
  }

  function baseEnum(v, list) {
    return typeof v === 'string' && list.indexOf(v) >= 0 ? v : null;
  }
  function baseNumber(v, min, max) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    if (!isFinite(n)) return null;
    if (n < min || n > max) return null;
    return Math.round(n * 100) / 100;
  }
  function baseText(v, max) {
    var s = String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
    return s || null;
  }
  function baseTime(v) {
    var s = String(v == null ? '' : v).trim();
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
  }
  function baseBool(v) {
    return v === true ? true : (v === false ? false : null);
  }

  function sanitizeBaselineField(field, v) {
    if (field.key === 'sex') return baseEnum(v, ['male', 'female', 'other']);
    if (field.key === 'activityLevel') return baseEnum(v, ['sedentary', 'light', 'moderate', 'high']);
    if (field.key === 'goalType') return baseEnum(v, ['lose', 'maintain', 'gain', 'routine']);
    if (field.key === 'dietPref') return baseEnum(v, ['omnivore', 'vegetarian', 'vegan', 'halal', 'other']);
    if (field.key === 'drinkType') return baseEnum(v, ['coffee', 'tea', 'energy', 'none']);
    if (field.key === 'drinkSugar') return baseEnum(v, ['yes', 'no']);
    if (field.key === 'cycleTracking') return baseEnum(v, ['yes', 'no']);
    if (field.key === 'focusArea') return baseEnum(v, ['chest', 'back', 'legs', 'shoulders', 'core', 'fullbody', 'cardio']);
    if (field.key === 'nap' || field.key === 'alcohol') return baseBool(v);
    if (field.key === 'chronotype') return baseEnum(v, ['early', 'middle', 'late']);
    if (field.key === 'bedTime' || field.key === 'wakeTime') return baseTime(v);
    if (field.type === 'number') return baseNumber(v, field.min, field.max);
    if (field.type === 'text') return baseText(v, field.maxlength || 100);
    return null;
  }

  function normalizeBaseline(raw) {
    var src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    var out = cloneObject(src);
    BASELINE_GROUPS.forEach(function (g) {
      var groupSrc = (src[g.id] && typeof src[g.id] === 'object' && !Array.isArray(src[g.id])) ? src[g.id] : {};
      var group = cloneObject(groupSrc);
      g.fields.forEach(function (f) {
        var v = groupSrc[f.key];
        /* 兼容早期可能写在 baseline 根上的平铺字段 */
        if (v === undefined && src[f.key] !== undefined) v = src[f.key];
        group[f.key] = sanitizeBaselineField(f, v);
      });
      out[g.id] = group;
    });
    return out;
  }

  function normalize(p) {
    var src = (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    /* 先原样接住旧字段和未知键，再覆盖已知字段——normalize 不许丢历史。 */
    var out = cloneObject(src);
    var focus = FOCUS.filter(function (x) { return x.id === src.focus; })[0] || FOCUS[4];
    out.name = (App.safeName ? App.safeName(src.name) : String(src.name || '').trim().slice(0, 20)) || '小伙伴';
    out.avatar = AVATARS.indexOf(src.avatar) >= 0 ? src.avatar : '🦊';
    out.focus = focus.id;
    out.focusTitle = focus.title;
    out.goals = Array.isArray(src.goals) && src.goals.length ? src.goals : ['focus', 'todo', 'water'];
    out.boardOrder = Array.isArray(src.boardOrder) && src.boardOrder.length ? src.boardOrder : focus.order.slice();
    out.sex = ['unspecified', 'female', 'male'].indexOf(src.sex) >= 0 ? src.sex : 'unspecified';
    out.age = numberIn(src.age, 12, 100);
    out.heightCm = numberIn(src.heightCm, 100, 230);
    out.weightKg = numberIn(src.weightKg, 25, 250);
    out.activity = ['low', 'medium', 'high'].indexOf(src.activity) >= 0 ? src.activity : 'low';
    out.sleepTarget = numberIn(src.sleepTarget, 4, 12) || 8;
    out.feedbackStyle = ['gentle', 'balanced', 'strict'].indexOf(src.feedbackStyle) >= 0 ? src.feedbackStyle : 'balanced';
    out.baselineNotes = String(src.baselineNotes || '').trim().slice(0, 300);
    out.guest = !!src.guest;
    out.createdAt = src.createdAt || nowIso();
    out.updatedAt = src.updatedAt || nowIso();
    out.localOnly = true;
    out.baseline = normalizeBaseline(src.baseline);
    return out;
  }

  function baselineSummary(p) {
    p = normalize(p);
    var h = p.heightCm || p.baseline.body.heightCm || null;
    var w = p.weightKg || p.baseline.body.weightKg || null;
    var sex = p.sex !== 'unspecified' ? p.sex : (p.baseline.body.sex || 'unspecified');
    var age = p.age || ageOf(p);
    var count = [sex !== 'unspecified', !!age, !!h, !!w].filter(Boolean).length;
    var bmi = h && w ? w / Math.pow(h / 100, 2) : null;
    var bmiLabel = bmi == null ? '待补充' : (bmi < 18.5 ? '偏低' : bmi < 24 ? '常用正常区间' : bmi < 28 ? '偏高' : '较高');
    var tdee = App.Nutrition && App.Nutrition.tdee ? App.Nutrition.tdee(p) : null;
    return {
      count: count,
      complete: !!(age && h && w),
      bmi: bmi,
      bmiLabel: bmiLabel,
      tdee: tdee,
      waterMl: w ? Math.round(w * 33 / 50) * 50 : null
    };
  }

  function saveProfile(p) {
    var next = normalize(p);
    next.updatedAt = nowIso();
    if (App.Accounts && App.Accounts.saveProfile) {
      next = App.Accounts.saveProfile(next) || next;
    }
    /* 兼容旧版本：只有 default 档案允许写全局 profile key。
       其他档案的个人基准只存在自己的注册项和数据 key 里，避免跨档案覆盖。 */
    if (!App.Accounts || App.Accounts.activeId() === 'default') {
      try { global.localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* 存储失败不影响本次使用 */ }
    }
    if (App.Store && App.Store.setSettings) App.Store.setSettings({ profile: next, personalized: true });
    seed = next;
    return next;
  }

  /* ---------- 基准推导：全站唯一的默认目标来源 ----------
     工具页、首页水卡都从这里取，不再各算一份。 */
  var ACTIVITY_FACTOR = { sedentary: 1.2, light: 1.375, moderate: 1.55, high: 1.725 };
  var LEGACY_FACTOR = { low: 1.2, medium: 1.375, high: 1.55 };

  function meProfile() { return normalize(readProfile() || seed); }

  function baselineFieldFilled(v) {
    return v !== null && v !== undefined && v !== '';
  }

  /** 所有字段始终可见。目标方向只改变顺序：命中 front 的字段提前，其余保持声明顺序。 */
  function baselineFieldsOf(group, baseline) {
    var gt = baseline && baseline.goal ? baseline.goal.goalType : null;
    return group.fields.slice().sort(function (a, b) {
      var ra = a.front && a.front[gt] != null ? a.front[gt] : 999;
      var rb = b.front && b.front[gt] != null ? b.front[gt] : 999;
      return ra - rb;
    });
  }

  function baselineStats(p) {
    p = p ? normalize(p) : meProfile();
    var b = p.baseline;
    var filled = 0;
    var total = 0;
    var groups = BASELINE_GROUPS.map(function (g) {
      var fields = baselineFieldsOf(g, b);
      var n = 0;
      fields.forEach(function (f) { if (baselineFieldFilled(b[g.id][f.key])) n++; });
      filled += n;
      total += fields.length;
      return { id: g.id, icon: g.icon, title: g.title, filled: n, total: fields.length };
    });
    return { filled: filled, total: total, groups: groups, pct: total ? Math.round(filled / total * 100) : 0 };
  }

  function bodyValue(p, key) {
    var v = p.baseline.body[key];
    if (baselineFieldFilled(v)) return v;
    /* 旧档案只有 sex / heightCm / weightKg / age，作为兜底，不写回存储 */
    if (key === 'heightCm' || key === 'weightKg') return typeof p[key] === 'number' ? p[key] : null;
    if (key === 'sex') return p.sex === 'male' || p.sex === 'female' ? p.sex : null;
    return null;
  }

  /**
   * 热量/喝水估算使用的体重：最近一次体重工具记录优先，档案静态值兜底。
   * 事件统一按 kg 读取；没有记录时不猜，也不把旧的 65kg 默认目标当体重。
   */
  function latestWeightKg() {
    var tool = findTool('体重');
    if (tool && App.Store && App.Store.toolEvents && App.Weight && App.Weight.eventKg) {
      var events = App.Store.toolEvents(tool.id);
      for (var i = 0; i < events.length; i++) {
        var kg = App.Weight.eventKg(events[i], tool.params && tool.params.unit);
        if (kg != null) {
          return { value: kg, source: '最近称重', at: events[i].startedAt, eventId: events[i].id };
        }
      }
    }
    var p = meProfile();
    var saved = bodyValue(p, 'weightKg');
    return saved ? { value: saved, source: '个人档案', at: null, eventId: null }
      : { value: null, source: '未填写', at: null, eventId: null };
  }

  function ageOf(p) {
    var by = p.baseline.body.birthYear;
    if (by) {
      var a = new Date().getFullYear() - by;
      if (a >= 10 && a <= 110) return a;
    }
    return p.age || null;
  }

  function activityFactor(p) {
    var lv = p.baseline.activity.activityLevel;
    if (ACTIVITY_FACTOR[lv]) return ACTIVITY_FACTOR[lv];
    if (p.activity === 'high') return LEGACY_FACTOR.high;
    if (p.activity === 'medium') return LEGACY_FACTOR.medium;
    return LEGACY_FACTOR.low;
  }

  function manualTarget(tool) {
    var v = tool && tool.params ? tool.params.personalTarget : null;
    if (v === undefined || v === null || v === '') return null;
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : null;
  }

  /** 喝水目标（ml）：工具手动 > 基准目标 > 体重×33 > 2000；最后受医生上限约束。 */
  function waterTargetMl(tool) {
    var p = meProfile();
    var per = Number(tool && tool.params && tool.params.mlPerUnit) || 250;
    var manual = manualTarget(tool);
    var out;
    if (manual != null) {
      out = { value: Math.round(manual * per), source: '手动设置' };
    } else if (p.baseline.goal.waterTargetMl) {
      out = { value: p.baseline.goal.waterTargetMl, source: '手动设置' };
    } else {
      var weight = latestWeightKg();
      var w = weight.value;
      if (w) {
        out = { value: Math.max(1200, Math.min(3500, Math.round(w * 33))), source: '按体重估算', weightSource: weight.source, weightAt: weight.at };
      } else {
        out = { value: 2000, source: '系统默认' };
      }
    }
    var limit = p.baseline.health.waterLimitMl;
    if (limit && out.value > limit) {
      out = { value: limit, source: out.source, limited: true };
    }
    return out;
  }

  /** 卡路里目标：手动 > Mifflin-St Jeor × 活动系数（按目标方向调整）；资料不全返回 null。 */
  function calorieTarget(tool) {
    var p = meProfile();
    var manual = manualTarget(tool);
    if (manual != null) return { value: Math.round(manual), source: '手动设置' };
    var w = latestWeightKg().value;
    var h = bodyValue(p, 'heightCm');
    var age = ageOf(p);
    if (!w || !h || !age) return { value: null, source: '系统默认' };
    var sex = bodyValue(p, 'sex') || 'other';
    var bmr = 10 * w + 6.25 * h - 5 * age + (sex === 'male' ? 5 : (sex === 'female' ? -161 : -78));
    var t = bmr * activityFactor(p);
    var gt = p.baseline.goal.goalType;
    if (gt === 'lose') t *= 0.85;
    else if (gt === 'gain') t *= 1.10;
    return { value: Math.round(t), source: '按 TDEE 估算' };
  }

  function sleepTarget(tool) {
    var p = meProfile();
    var manual = manualTarget(tool);
    if (manual != null) return { value: manual, source: '手动设置' };
    var h = p.baseline.schedule.sleepHours;
    if (baselineFieldFilled(h)) return { value: h, source: '手动设置' };
    return { value: 8, source: '系统默认' };
  }

  /* 时型 → 相位偏移，全站只在这处换算。页面只拿小时数，
     不要各自再写一遍 -1.5 / 0 / 1.5 —— 改一处忘另一处会静默走偏。 */
  var CHRONOTYPE_SHIFT = { early: -1.5, middle: 0, late: 1.5 };

  function chronotypeShift() {
    var p = meProfile();
    var key = p.baseline.schedule.chronotype;
    if (!Object.prototype.hasOwnProperty.call(CHRONOTYPE_SHIFT, key)) {
      return { value: 0, key: 'middle', source: '未设置，按中间型' };
    }
    return { value: CHRONOTYPE_SHIFT[key], key: key, source: '生活基准' };
  }

  function stepTarget(tool) {
    var p = meProfile();
    var manual = manualTarget(tool);
    if (manual != null) return { value: manual, source: '手动设置' };
    var s = p.baseline.goal.stepTarget;
    if (baselineFieldFilled(s)) return { value: s, source: '手动设置' };
    var lv = p.baseline.activity.activityLevel;
    if (ACTIVITY_STEPS[lv]) return { value: ACTIVITY_STEPS[lv], source: '按活动量推荐' };
    return { value: 8000, source: '系统默认' };
  }

  function weightTarget(tool) {
    var p = meProfile();
    if (tool && App.Weight) {
      var tp = tool.params || {};
      if (tp.personalTarget != null && Number(tp.personalTarget) > 0) {
        var unit = tp.goalUnit === 'kg' || tp.weightGoalMigrated === true ? 'kg' : (tp.unit || 'kg');
        return { value: App.Weight.toKg(tp.personalTarget, unit), source: '手动设置' };
      }
    }
    var t = p.baseline.goal.targetWeightKg;
    return baselineFieldFilled(t) ? { value: t, source: '个人档案' } : { value: null, source: '未设置' };
  }

  function findTool(name) {
    var list = (App.Store && App.Store.tools) ? App.Store.tools(null) : [];
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function allTargets() {
    var waterTool = findTool('喝水');
    var calTool = findTool('卡路里');
    var sleepTool = findTool('睡眠');
    var stepTool = findTool('步数');
    var per = Number(waterTool && waterTool.params && waterTool.params.mlPerUnit) || 250;
    var water = waterTargetMl(waterTool);
    return {
      water: { value: water.value, source: water.source, unit: 'ml', cups: Math.round(water.value / per * 10) / 10, limited: !!water.limited },
      calorie: calorieTarget(calTool),
      sleep: sleepTarget(sleepTool),
      steps: stepTarget(stepTool),
      weight: weightTarget(findTool('体重'))
    };
  }

  function mascot(cls) {
    return '<div class="hb-mascot ' + (cls || '') + '" aria-hidden="true">' +
      '<svg viewBox="0 0 180 180" role="img">' +
      '<defs><linearGradient id="hb-mascot-body" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#FF9D7A"/><stop offset="1" stop-color="#FF6A5B"/></linearGradient></defs>' +
      '<path d="M53 53 C34 31 46 17 66 31 C75 22 105 22 114 31 C134 17 146 31 127 53 C145 76 147 120 126 140 C106 160 74 160 54 140 C33 120 35 76 53 53Z" fill="url(#hb-mascot-body)" stroke="#382B32" stroke-width="5" stroke-linejoin="round"/>' +
      '<path d="M53 54 C42 41 48 33 60 41" fill="#FFD2B0" stroke="#382B32" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M127 54 C138 41 132 33 120 41" fill="#FFD2B0" stroke="#382B32" stroke-width="4" stroke-linecap="round"/>' +
      '<ellipse cx="74" cy="86" rx="8" ry="10" fill="#382B32"/><ellipse cx="108" cy="86" rx="8" ry="10" fill="#382B32"/>' +
      '<circle cx="71" cy="83" r="2.5" fill="#fff"/><circle cx="105" cy="83" r="2.5" fill="#fff"/>' +
      '<path d="M91 96 C88 101 88 104 91 106 C94 104 94 101 91 96Z" fill="#382B32"/>' +
      '<path d="M82 114 Q91 122 100 114" fill="none" stroke="#382B32" stroke-width="4" stroke-linecap="round"/>' +
      '<ellipse cx="62" cy="108" rx="9" ry="5" fill="#FFB2A3" opacity=".8"/><ellipse cx="120" cy="108" rx="9" ry="5" fill="#FFB2A3" opacity=".8"/>' +
      '<path d="M55 129 Q38 140 55 151" fill="none" stroke="#382B32" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M125 129 Q142 140 125 151" fill="none" stroke="#382B32" stroke-width="4" stroke-linecap="round"/>' +
      '<path d="M88 160 L92 174 M92 160 L88 174" stroke="#FFD166" stroke-width="5" stroke-linecap="round"/>' +
      '</svg></div>';
  }

  function dots() {
    return '<div class="hb-doodle-dots" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
  }

  function accountChooserHTML() {
    var accounts = (App.Accounts && App.Accounts.list ? App.Accounts.list() : []).filter(function (a) {
      return a.hasProfile && !a.syntheticDemo && a.name !== '演示工作区';
    });
    var rows = accounts.map(function (a) {
      return '<button type="button" class="hb-account-row" data-account="' + App.UI.esc(a.id) + '">' +
        '<span class="hb-account-avatar">' + App.UI.esc(a.avatar) + '</span>' +
        '<span class="hb-account-main"><b>' + App.UI.esc(a.name) + '</b><small>' + App.UI.esc(a.focusTitle) + ' · 本地档案</small></span>' +
        '<em>进入 →</em></button>';
    }).join('');
    return '<div class="nx-auth-bg">' +
      '<div class="nx-auth">' +
      '<section class="nx-auth-story">' +
      '<div class="nx-auth-brand"><span class="nx-auth-logo">帮</span><span class="nx-auth-wordmark">帮手库<small>LIFE TOOLBOX</small></span><span data-hb-clock class="hb-clock hb-auth-clock" aria-label="当前本地时间"></span></div>' +
      '<div class="nx-auth-mascot">' + mascot('big') + '<span class="nx-auth-float fc1">🛡 数据留在本机</span><span class="nx-auth-float fc2">🧩 档案互相隔离</span><span class="nx-auth-float fc3">📈 各自独立回顾</span></div>' +
      '<div class="nx-auth-copy"><span class="nx-eyebrow">本地档案登录</span><h1>选择一个<br><em>你的帮手库</em></h1><p>退出登录不会删除记录。每个本地档案有自己的工具设置、目标和账本数据。</p></div>' +
      '<div class="nx-auth-features"><span>🛡 本地保存</span><span>👤 多人档案</span><span>📦 可单独备份</span></div></section>' +
      '<section class="nx-auth-card"><span class="nx-eyebrow">PROFILES</span><h2>选择本地档案</h2><p class="nx-auth-sub">这里没有云账号，也不需要密码。点一下就可以回到自己的数据。</p>' +
      '<button class="nx-auth-demo nx-judge-entry" type="button" id="hb-judge-entry">🏁 评委入口 · 苏晴一日验收</button>' +
      '<div class="nx-account-list">' + rows + '</div>' +
      '<button class="nx-auth-new" type="button" id="hb-new-account">＋ 新建一个本地档案</button>' +
      '<button class="nx-auth-demo" type="button" id="hb-demo-normal-baseline">▶ 进入苏晴 · 正常一日验收</button>' +
      '<p class="nx-auth-foot">数据只保存在这台设备，不上传云端；导出文件含个人信息，请妥善保管 · v12.0.0</p></section></div></div>';
  }
  function gateHTML(hasSaved) {
    var known = (App.Accounts && App.Accounts.list ? App.Accounts.list() : []).filter(function (a) {
      return a.hasProfile && !a.syntheticDemo;
    });
    if (!hasSaved && known.length && App.Accounts && !App.Accounts.activeId()) return accountChooserHTML();
    var focusHTML = FOCUS.map(function (f, i) {
      return '<button type="button" class="hb-focus-opt' + (i === 4 ? ' active' : '') + '" data-focus="' + f.id + '">' +
        '<span>' + f.emoji + '</span><b>' + f.title + '</b><small>' + f.sub + '</small></button>';
    }).join('');
    var goalHTML = GOALS.map(function (g) {
      var on = seed.goals.indexOf(g.id) >= 0;
      return '<button type="button" class="hb-goal-opt' + (on ? ' active' : '') + '" data-goal="' + g.id + '">' +
        '<span>' + g.emoji + '</span>' + g.title + '</button>';
    }).join('');
    var avatarHTML = AVATARS.map(function (a) {
      return '<button type="button" class="hb-avatar-opt' + (a === seed.avatar ? ' active' : '') + '" data-avatar="' + a + '">' + a + '</button>';
    }).join('');
    return '<div class="nx-auth-bg">' +
      '<div class="nx-auth">' +
      '<section class="nx-auth-story">' +
      '<div class="nx-auth-brand"><span class="nx-auth-logo">帮</span><span class="nx-auth-wordmark">帮手库<small>LIFE TOOLBOX</small></span><span data-hb-clock class="hb-clock hb-auth-clock" aria-label="当前本地时间"></span></div>' +
      '<div class="nx-auth-mascot">' + mascot('big') + '<span class="nx-auth-float fc1">本地档案</span><span class="nx-auth-float fc2">数据不上云</span><span class="nx-auth-float fc3">随手记 · 自动回顾</span></div>' +
      '<div class="nx-auth-copy"><span class="nx-eyebrow">第一次使用</span><h1>把你的生活<br><em>收进一个工具箱</em></h1><p>先建立一张只保存在这台电脑上的档案，再决定首页先照顾什么。</p></div>' +
      '<div class="nx-auth-features"><span>本地保存</span><span>多档案隔离</span><span>可导出备份</span></div>' +
      '</section>' +
      '<section class="nx-auth-card">' +
      '<div class="nx-auth-kicker" id="hb-auth-kicker">本地档案 · 第 1 步 / 共 3 步</div>' +
      '<div class="nx-auth-progress" id="hb-auth-progress"><i class="on"></i><i></i><i></i></div>' +
      '<h2 id="hb-auth-title">开始使用帮手库</h2>' +
      '<p class="nx-auth-sub" id="hb-auth-subtitle">先给自己起个名字、选一个头像。大约 20 秒。</p>' +
      '<button class="nx-auth-demo nx-judge-entry" type="button" id="hb-judge-entry">🏁 评委入口 · 苏晴一日验收</button>' +
      '<form id="hb-auth-form">' +
      '<div class="hb-auth-step" id="hb-auth-step1">' +
      '<label class="hb-field-label">怎么称呼你？</label>' +
      '<div class="hb-name-wrap"><input id="hb-auth-name" maxlength="20" autocomplete="nickname" placeholder="例如：小潇" value="' + (seed.name || '') + '"><span>✎</span></div>' +
      '<label class="hb-field-label">选一个你的小伙伴</label><div class="hb-avatars" id="hb-avatars">' + avatarHTML + '</div>' +
      '<div class="hb-auth-name-error" id="hb-auth-name-error">先写一个称呼，档案才有名字。</div>' +
      '<button class="hb-auth-submit" type="button" id="hb-auth-next"><span>继续设置生活重心</span><b>→</b></button>' +
      '<div class="hb-auth-foot"><button type="button" id="hb-demo-normal-baseline">苏晴 · 正常一日验收</button><span>·</span><span>v14.0.0</span></div>' +
      (known.length && App.Accounts.activeId() ? '<div class="hb-auth-back-line"><button type="button" id="hb-auth-cancel-new">← 返回档案选择</button></div>' : '') +
      '</div>' +
      '<div class="hb-auth-step" id="hb-auth-step2" hidden>' +
      '<label class="hb-field-label">最近更想把哪一块过好？</label><div class="hb-focus-grid" id="hb-focus-grid">' + focusHTML + '</div>' +
      '<label class="hb-field-label">今天最想先看到什么？</label><div class="hb-goals" id="hb-goals">' + goalHTML + '</div>' +
      '<div class="hb-auth-step-actions"><button class="hb-auth-back" type="button" id="hb-auth-back">← 返回</button><button class="hb-auth-submit" type="submit"><span>继续填写生活基准</span><b>→</b></button></div>' +
      '</div>' +
      '<div class="hb-auth-step" id="hb-auth-step3" hidden>' +
      '<div class="nx-auth-note"><span>🎯</span><div><b>为什么还要填这些？</b><small>卡路里、喝水、睡眠和每周判断需要基准。资料只保存在本机，可留空。</small></div></div>' +
      '<div class="hb-baseline-grid">' +
      '<label><span>生理性别</span><select id="hb-auth-sex"><option value="unspecified">不填</option><option value="female">女</option><option value="male">男</option></select></label>' +
      '<label><span>年龄</span><input id="hb-auth-age" type="number" min="12" max="100" placeholder="例如 24"></label>' +
      '<label><span>身高 cm</span><input id="hb-auth-height" type="number" min="100" max="230" placeholder="例如 170"></label>' +
      '<label><span>体重 kg</span><input id="hb-auth-weight" type="number" min="25" max="250" step="0.1" placeholder="例如 60"></label>' +
      '<label><span>日常活动量</span><select id="hb-auth-activity"><option value="low">久坐为主</option><option value="medium">经常走动</option><option value="high">高强度活动</option></select></label>' +
      '<label><span>睡眠目标（小时）</span><input id="hb-auth-sleep" type="number" min="4" max="12" step="0.5" value="8"></label>' +
      '</div>' +
      '<label class="hb-field-label">希望工具怎样反馈你？</label><div class="hb-feedback-grid" id="hb-auth-feedback">' +
      FEEDBACK.map(function (f, i) { return '<button type="button" class="hb-feedback-opt' + (i === 1 ? ' active' : '') + '" data-feedback="' + f.id + '"><span>' + f.emoji + '</span><b>' + f.title + '</b><small>' + f.sub + '</small></button>'; }).join('') +
      '</div>' +
      '<label class="hb-field-label">还有什么希望工具知道？<small>选填</small></label><textarea class="field hb-auth-notes" id="hb-auth-notes" maxlength="300" placeholder="例如：久坐上班族，晚上容易熬夜，健身目标以稳定为主，不希望被催。"></textarea>' +
      '<div class="hb-auth-step-actions"><button class="hb-auth-back" type="button" id="hb-auth-back2">← 返回</button><button class="hb-auth-submit" type="submit"><span>生成我的帮手库</span><b>→</b></button></div>' +
      '</div>' +
      '</form>' +
      '</section></div></div>';
  }

  function selectedValues(root) {
    var avatar = root.querySelector('.hb-avatar-opt.active');
    var focus = root.querySelector('.hb-focus-opt.active');
    var goals = [].map.call(root.querySelectorAll('.hb-goal-opt.active'), function (b) { return b.getAttribute('data-goal'); });
    var feedback = root.querySelector('.hb-feedback-opt.active');
    function val(id) { var el = root.querySelector('#' + id); return el ? el.value : ''; }
    return {
      avatar: avatar ? avatar.getAttribute('data-avatar') : '🦊',
      focus: focus ? focus.getAttribute('data-focus') : 'balance',
      goals: goals,
      sex: val('hb-auth-sex') || 'unspecified',
      age: val('hb-auth-age'),
      heightCm: val('hb-auth-height'),
      weightKg: val('hb-auth-weight'),
      activity: val('hb-auth-activity') || 'low',
      sleepTarget: val('hb-auth-sleep') || 8,
      feedbackStyle: feedback ? feedback.getAttribute('data-feedback') : 'balanced',
      baselineNotes: val('hb-auth-notes')
    };
  }

  function bindGate() {
    function showStep(n) {
      var steps = [gate.querySelector('#hb-auth-step1'), gate.querySelector('#hb-auth-step2'), gate.querySelector('#hb-auth-step3')];
      if (!steps[0] || !steps[1] || !steps[2]) return;
      steps.forEach(function (step, i) { step.hidden = n !== i + 1; });
      var kicker = ['本地档案 · 第 1 步 / 共 3 步', '个人化 · 第 2 步 / 共 3 步', '生活基准 · 第 3 步 / 共 3 步'];
      gate.querySelector('#hb-auth-kicker').textContent = kicker[n - 1];
      var progress = gate.querySelector('#hb-auth-progress');
      if (progress) {
        [].forEach.call(progress.children, function (dot, i) { dot.classList.toggle('on', i < n); });
      }
      gate.querySelector('#hb-auth-title').textContent = n === 1 ? '开始使用帮手库' : n === 2 ? '先照顾你最在意的那一块' : '给指标一个判断基准';
      gate.querySelector('#hb-auth-subtitle').textContent = n === 1 ? '先给自己起个名字、选一个头像。大约 20 秒。' : n === 2 ? '这些选择只会决定首页推荐和工具顺序，以后可以随时修改。' : '不用填得很专业；有体重、身高、年龄，卡路里和喝水估算才会真正工作。';
      if (n === 2) gate.querySelector('#hb-focus-grid').scrollIntoView({ block: 'nearest' });
      if (n === 3) gate.querySelector('#hb-auth-step3').scrollIntoView({ block: 'nearest' });
    }

    gate.addEventListener('click', function (e) {
      var account = e.target.closest('[data-account]');
      if (account) {
        App.Accounts.switchTo(account.getAttribute('data-account'));
        markSession();
        global.location.reload();
        return;
      }
      if (e.target.closest('#hb-judge-entry')) {
        if (App.Demo && App.Demo.prepareNormalBaseline) App.Demo.prepareNormalBaseline(true);
        return;
      }
      if (e.target.closest('#hb-demo-normal-baseline')) {
        if (App.Demo && App.Demo.prepareNormalBaseline) App.Demo.prepareNormalBaseline(false);
        return;
      }
      if (e.target.closest('#hb-new-account')) {
        App.Accounts.createBlank();
        clearSession();
        global.location.reload();
      }
    });
    if (!gate) return;
    var form = gate.querySelector('#hb-auth-form');
    var avBox = gate.querySelector('#hb-avatars');
    var focusBox = gate.querySelector('#hb-focus-grid');
    var goalBox = gate.querySelector('#hb-goals');
    if (avBox) avBox.addEventListener('click', function (e) {
      var b = e.target.closest('[data-avatar]'); if (!b) return;
      [].forEach.call(avBox.children, function (x) { x.classList.remove('active'); });
      b.classList.add('active');
    });
    if (focusBox) focusBox.addEventListener('click', function (e) {
      var b = e.target.closest('[data-focus]'); if (!b) return;
      [].forEach.call(focusBox.children, function (x) { x.classList.remove('active'); });
      b.classList.add('active');
    });
    if (goalBox) goalBox.addEventListener('click', function (e) {
      var b = e.target.closest('[data-goal]'); if (!b) return;
      b.classList.toggle('active');
      if (!goalBox.querySelector('.hb-goal-opt.active')) b.classList.add('active');
    });
    var feedbackBox = gate.querySelector('#hb-auth-feedback');
    if (feedbackBox) feedbackBox.addEventListener('click', function (e) {
      var b = e.target.closest('[data-feedback]'); if (!b) return;
      [].forEach.call(feedbackBox.children, function (x) { x.classList.remove('active'); });
      b.classList.add('active');
    });
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!requireName()) return;
      var name = gate.querySelector('#hb-auth-name').value.trim();
      var step2 = gate.querySelector('#hb-auth-step2');
      var step3 = gate.querySelector('#hb-auth-step3');
      if (step2 && !step2.hidden) { showStep(3); return; }
      if (step3 && step3.hidden) { showStep(2); return; }
      var v = selectedValues(gate);
      enter(Object.assign({ name: name }, v, { goals: v.goals.length ? v.goals : ['focus'] }));
    });
    var nameInput = gate.querySelector('#hb-auth-name');
    function requireName() {
      var ok = !!(nameInput && nameInput.value.trim());
      var err = gate.querySelector('#hb-auth-name-error');
      if (nameInput) nameInput.classList.toggle('is-error', !ok);
      if (err) err.classList.toggle('show', !ok);
      if (!ok && nameInput) nameInput.focus();
      return ok;
    }
    if (nameInput) nameInput.addEventListener('input', function () {
      nameInput.classList.remove('is-error');
      var err = gate.querySelector('#hb-auth-name-error');
      if (err) err.classList.remove('show');
    });
    var cancelNew = gate.querySelector('#hb-auth-cancel-new');
    if (cancelNew) cancelNew.addEventListener('click', function () {
      App.Accounts.logout();
      clearSession();
      global.location.reload();
    });
    var next = gate.querySelector('#hb-auth-next');
    if (next) next.addEventListener('click', function () {
      if (!requireName()) return;
      var name = gate.querySelector('#hb-auth-name').value.trim();
      showStep(2);
    });
    var prev = gate.querySelector('#hb-auth-back');
    if (prev) prev.addEventListener('click', function () { showStep(1); });
    var prev2 = gate.querySelector('#hb-auth-back2');
    if (prev2) prev2.addEventListener('click', function () { showStep(2); });

  }

  function enter(data) {
    var p = saveProfile(data);
    markSession();
    seed = p;
    if (gate) {
      gate.classList.add('leaving');
      setTimeout(function () { gate.hidden = true; gate.classList.remove('leaving'); }, 260);
    }
    document.body.classList.remove('hb-auth-locked');
    document.body.classList.add('hb-ready');
    if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    if (done) done(p);
    if (App.UI) App.UI.toast('欢迎回来，' + p.name);
  }

  var settingsBound = false;

  function init(onDone) {
    done = onDone;
    var existing = readProfile();
    var settingsProfile = App.Store && App.Store.getSettings ? App.Store.getSettings().profile : null;
    var saved = existing || settingsProfile;
    seed = saved ? normalize(saved) : {
      name: '', avatar: '🦊', focus: 'balance',
      goals: ['focus', 'todo', 'water'], boardOrder: FOCUS[4].order.slice()
    };

    if (!settingsBound && App.Store && App.Store.on) {
      settingsBound = true;
      App.Store.on(function (type) {
        if (type !== 'settings') return;
        var p = App.Store.getSettings().profile;
        if (p && App.Accounts && App.Accounts.activeId()) {
          App.Accounts.saveProfile(p);
          seed = normalize(p);
        }
      });
    }

    gate = document.getElementById('hb-auth-gate');
    if (existing && hasSession()) {
      seed = normalize(existing);
      if (App.Accounts && !App.Accounts.profile()) saveProfile(seed);
      if (gate) gate.hidden = true;
      document.body.classList.remove('hb-auth-locked');
      document.body.classList.add('hb-ready');
      if (done) done(seed);
      return;
    }

    document.body.classList.add('hb-auth-locked');
    if (!gate) return;
    gate.hidden = false;
    if (existing) {
      seed = normalize(existing);
      gate.innerHTML = accountChooserHTML();
    } else {
      gate.innerHTML = gateHTML(false);
    }
    bindGate();
    if (App.Clock && App.Clock.mountAll) App.Clock.mountAll(gate);
  }

  /* ---------- 生活基准二级面板 ----------
     全站唯一的基准编辑入口：页面里的「打开档案」、顶部档案弹窗里的
     「编辑详细情况」都打开它，不再保留第二套表单。
     面板里改的是一份 draft，只有点「保存」才写回档案；取消、Esc、点遮罩都直接丢弃。 */

  var BP_REFRESH_KEYS = { goalType: 1, sex: 1, activityLevel: 1 };

  function panelFormHTML(group, baseline) {
    var fields = baselineFieldsOf(group, baseline);
    return '<div class="hb-base-grid">' + fields.map(function (f) {
      return baselineFieldHTML(group, f, baseline);
    }).join('') + '</div>';
  }

  function panelTipHTML(groupId, baseline) {
    var gt = baseline.goal.goalType;
    if (groupId === 'goal') {
      var gh = GOAL_HINTS[gt] || GOAL_HINTS._default;
      return '<b>' + gh.title + '</b><span>' + gh.text + '</span>';
    }
    if (groupId === 'activity') {
      var ah = ACTIVITY_HINTS[baseline.activity.activityLevel] || ACTIVITY_HINTS._default;
      var extra = gt === 'gain' ? '增肌期先填每周运动次数和主要训练部位，已排到前面。' : '';
      return '<b>' + ah.title + '</b><span>' + ah.tip + ' 建议从 ' + ah.steps + ' 步起步。' + extra + '</span>';
    }
    if (groupId === 'body') {
      if (gt === 'lose') return '<b>身体</b><span>减脂期建议每周记录一次体脂和腰围，这两项已排到最前面。生理周期追踪对所有性别都保留。</span>';
      return '<b>身体</b><span>身高、体重、出生年份决定热量与喝水估算的可靠程度；生理周期追踪可选，不填不影响。</span>';
    }
    if (groupId === 'diet') {
      return '<b>饮食</b><span>饮品分开记：咖啡 / 茶 / 功能饮料 + 每天几杯 + 是否加糖，比只记「几杯咖啡因」更接近实际。</span>';
    }
    if (groupId === 'schedule') {
      if (gt === 'routine') return '<b>作息</b><span>规律作息时先填入睡、起床与睡眠时长，已排到前面；睡眠默认目标直接取这里的时长。</span>';
      return '<b>作息</b><span>入睡、起床、睡眠时长一直都在，填了就会成为睡眠默认目标；没填时按 8 小时。</span>';
    }
    return '<b>健康</b><span>只做记录，不做诊断；医生给了饮水上限就填在这里。</span>';
  }

  function openBaselinePanel(p, onSave, startGroup) {
    var base = normalize(p || readProfile() || seed);
    var draft = JSON.parse(JSON.stringify(base.baseline));
    var active = startGroup || 'body';
    var extra = { feedbackStyle: base.feedbackStyle, baselineNotes: base.baselineNotes };
    var dirty = false;
    var saved = false;

    function statsOf() {
      return baselineStats(Object.assign({}, base, { baseline: draft }));
    }

    function paintPct() {
      var stats = statsOf();
      var pct = document.getElementById('hb-bp-pct');
      if (pct) pct.textContent = '完成度 ' + stats.pct + '%';
      var sub = document.getElementById('hb-bp-sub');
      if (sub) sub.textContent = '当前显示 ' + stats.total + ' 项 · 全部选填，缺项时工具会用默认值。';
    }

    function paintTabs() {
      var stats = statsOf();
      var box = document.getElementById('hb-bp-tabs');
      if (!box) return;
      box.innerHTML = BASELINE_GROUPS.map(function (g) {
        var meta = stats.groups.filter(function (x) { return x.id === g.id; })[0];
        return '<button type="button" class="hb-bp-tab' + (g.id === active ? ' active' : '') + '" data-bptab="' + g.id + '">' +
          '<span class="hb-bp-tab-ico">' + g.icon + '</span><b>' + g.title + '</b><em>' + meta.filled + '/' + meta.total + '</em></button>';
      }).join('');
    }

    function paintForm() {
      var group = BASELINE_GROUPS.filter(function (x) { return x.id === active; })[0];
      var form = document.getElementById('hb-bp-form');
      var tip = document.getElementById('hb-bp-tip');
      if (tip) tip.innerHTML = panelTipHTML(active, draft);
      if (form) form.innerHTML = panelFormHTML(group, draft);
      paintPct();
    }

    function writeField(el) {
      var gid = el.getAttribute('data-bgroup');
      var key = el.getAttribute('data-bkey');
      if (!gid || !key || !draft[gid]) return;
      var raw = el.value;
      var val;
      if (el.tagName === 'SELECT' && (key === 'nap' || key === 'alcohol')) {
        val = raw === 'yes' ? true : (raw === 'no' ? false : null);
      } else if (el.type === 'number') {
        val = raw === '' ? null : Number(raw);
      } else {
        val = String(raw).trim() === '' ? null : String(raw).trim();
      }
      if (draft[gid][key] === val) return;
      draft[gid][key] = val;
      dirty = true;
    }

    function onEdit(e) {
      var el = e.target.closest ? e.target.closest('[data-bgroup]') : null;
      if (!el) return;
      writeField(el);
      var key = el.getAttribute('data-bkey');
      if (e.type === 'change' && BP_REFRESH_KEYS[key]) { paintTabs(); paintForm(); return; }
      paintPct();
    }

    function commit() {
      saved = true;
      var next = Object.assign({}, base, { baseline: draft });
      if (extra.feedbackStyle) next.feedbackStyle = extra.feedbackStyle;
      next.baselineNotes = extra.baselineNotes;
      App.UI.closeModal();
      if (onSave) onSave(next);
    }

    var feedbackHTML = FEEDBACK.map(function (f) {
      return '<button type="button" class="hb-feedback-opt' + (base.feedbackStyle === f.id ? ' active' : '') + '" data-feedback="' + f.id + '"><span>' + f.emoji + '</span><b>' + f.title + '</b><small>' + f.sub + '</small></button>';
    }).join('');

    var panelRoot = App.UI.openModal(
      '<div class="nx-bp">' +
        '<header class="nx-bp-head">' +
          '<div><span class="nx-eyebrow">LIFE BASELINE</span><h2>生活基准</h2>' +
            '<p id="hb-bp-sub">全部选填，缺项时工具会用默认值。</p></div>' +
          '<div class="nx-bp-head-side"><span class="nx-bp-pct" id="hb-bp-pct"></span>' +
            '<button type="button" class="nx-bp-x" id="hb-bp-close" aria-label="关闭档案">×</button></div>' +
        '</header>' +
        '<div class="nx-bp-body">' +
          '<nav class="hb-bp-tabs nx-bp-tabs" id="hb-bp-tabs" aria-label="生活基准分组"></nav>' +
          '<div class="nx-bp-main">' +
            '<div class="hb-bp-tip nx-bp-tip" id="hb-bp-tip"></div>' +
            '<div class="hb-bp-form nx-bp-form" id="hb-bp-form"></div>' +
            '<div class="hb-bp-extra nx-bp-extra" id="hb-bp-extra">' +
              '<label class="nx-bp-extra-label">希望工具怎样反馈你？</label>' +
              '<div class="hb-feedback-grid" id="hb-base-feedback">' + feedbackHTML + '</div>' +
              '<label class="nx-bp-extra-label">补充说明<small>选填，最多 300 字</small></label>' +
              '<textarea class="field hb-auth-notes" id="hb-base-notes" maxlength="300" placeholder="例如：久坐上班族，晚上容易熬夜，希望提醒直接但不催促。">' + App.UI.esc(base.baselineNotes || '') + '</textarea>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<footer class="nx-bp-foot"><span>只保存在这台电脑的档案里，导出备份时会一起带走。</span>' +
          '<div><button type="button" class="btn ghost" id="hb-bp-cancel">取消</button>' +
          '<button type="button" class="btn primary" id="hb-bp-save">保存</button></div></footer>' +
      '</div>',
      function (root) {
        root.querySelector('#hb-bp-close').addEventListener('click', App.UI.closeModal);
        root.querySelector('#hb-bp-cancel').addEventListener('click', App.UI.closeModal);
        root.querySelector('#hb-bp-save').addEventListener('click', commit);
        root.querySelector('#hb-bp-tabs').addEventListener('click', function (e) {
          var b = e.target.closest('[data-bptab]');
          if (!b) return;
          active = b.getAttribute('data-bptab');
          paintTabs();
          paintForm();
        });
        root.querySelector('#hb-bp-form').addEventListener('input', onEdit);
        root.querySelector('#hb-bp-form').addEventListener('change', onEdit);
        var extraBox = root.querySelector('#hb-bp-extra');
        if (extraBox) {
          extraBox.addEventListener('input', function (e) {
            var notes = e.target.closest('#hb-base-notes');
            if (!notes) return;
            extra.baselineNotes = notes.value.slice(0, 300);
            dirty = true;
          });
          extraBox.addEventListener('click', function (e) {
            var b = e.target.closest('[data-feedback]');
            if (!b) return;
            [].forEach.call(root.querySelectorAll('#hb-base-feedback .hb-feedback-opt'), function (x) { x.classList.remove('active'); });
            b.classList.add('active');
            extra.feedbackStyle = b.getAttribute('data-feedback');
            dirty = true;
          });
        }
        paintTabs();
        paintForm();
      },
      function () {
        document.removeEventListener('keydown', onEsc, true);
        if (!saved && dirty) App.UI.toast('未保存的修改已丢弃');
      }
    );

    function onEsc(e) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      App.UI.closeModal();
    }
    if (panelRoot) document.addEventListener('keydown', onEsc, true);
  }

  function openBaselineEditor(p, onSave, startGroup) {
    openBaselinePanel(p, onSave, startGroup);
  }

  function openProfile() {
    var p = normalize(readProfile() || seed);
    var avatars = AVATARS.map(function (a) { return '<button type="button" class="hb-avatar-opt' + (a === p.avatar ? ' active' : '') + '" data-avatar="' + a + '">' + a + '</button>'; }).join('');
    var focus = FOCUS.map(function (f) { return '<button type="button" class="hb-focus-opt' + (f.id === p.focus ? ' active' : '') + '" data-focus="' + f.id + '"><span>' + f.emoji + '</span><b>' + f.title + '</b><small>' + f.sub + '</small></button>'; }).join('');
    var goals = GOALS.map(function (g) { return '<button type="button" class="hb-goal-opt' + (p.goals.indexOf(g.id) >= 0 ? ' active' : '') + '" data-goal="' + g.id + '"><span>' + g.emoji + '</span>' + g.title + '</button>'; }).join('');
    var summary = baselineSummary(p);
    var detail = '<div class="hb-profile-baseline-card"><div class="hb-profile-baseline-copy"><b>我的生活基准</b><span>' + (summary.complete ? '卡路里、喝水和睡眠会按你的资料估算' : '补全身高、体重、年龄后，估算才会更可靠') + '</span></div><div class="hb-profile-baseline-nums"><span><b>' + summary.count + '/4</b>基础资料</span><span><b>' + (summary.bmi == null ? '—' : summary.bmi.toFixed(1)) + '</b>BMI 参考</span><span><b>' + (summary.tdee || '—') + '</b>估算 TDEE</span></div><button type="button" id="hb-profile-baseline">编辑详细情况 →</button></div>';
    var demoReset = App.Store.getSettings().demoWorkspace ? '<button type="button" id="hb-profile-reset-demo">↻ 重置演示数据</button>' : '';
    App.UI.openModal(
      '<div class="nx-profile">' +
      '<header class="nx-profile-hero"><span class="nx-profile-avatar">' + App.UI.esc(p.avatar) + '</span><div><span class="nx-eyebrow">LOCAL PROFILE</span><h2>' + App.UI.esc(p.name) + '</h2><p>只存在这台设备；换电脑请用备份导出。</p></div></header>' +
      '<section class="nx-profile-base"><div><b>我的生活基准</b><span>' + (summary.complete ? '卡路里、喝水和睡眠会按你的资料估算' : '补全身高、体重、年龄后，估算才会更可靠') + '</span></div>' +
        '<div class="nx-profile-nums"><span><b>' + summary.count + '/4</b>基础资料</span><span><b>' + (summary.bmi == null ? '—' : summary.bmi.toFixed(1)) + '</b>BMI 参考</span><span><b>' + (summary.tdee || '—') + '</b>估算 TDEE</span></div>' +
        '<button type="button" class="nx-btn ghost" id="hb-profile-baseline">编辑详细情况 →</button></section>' +
      '<section class="nx-profile-body">' +
        '<label class="nx-profile-name"><span>昵称</span><input class="field" id="hb-profile-name" maxlength="20" value="' + App.UI.esc(p.name) + '"></label>' +
        '<div class="nx-profile-block"><span>头像</span><div class="hb-avatars" id="hb-profile-avatars">' + avatars + '</div></div>' +
        '<div class="nx-profile-block"><span>首页优先项</span><div class="hb-goals" id="hb-profile-goals">' + goals + '</div></div>' +
        '<div class="nx-profile-block"><span>生活重心</span><div class="hb-focus-grid compact" id="hb-profile-focus">' + focus + '</div></div>' +
        '<div class="nx-profile-block"><span>人脉提醒</span><button type="button" class="nx-btn ghost" id="hb-profile-people-remind">生日、纪念日、久未联系 →</button></div>' +
      '</section>' +
      '<div class="nx-profile-actions"><button type="button" id="hb-profile-switch">↪ 切换档案</button><button type="button" id="hb-profile-new">＋ 新建档案</button><button type="button" id="hb-profile-export">⇩ 导出档案</button><button type="button" id="hb-profile-logout">退出登录</button>' + demoReset + '<button type="button" id="hb-profile-delete">删除档案</button></div>' +
      '<div class="modal-actions nx-profile-save"><button class="btn primary" id="hb-profile-save">保存并更新首页</button></div>' +
      '</div>',
      function (root) {
        root.querySelector('#hb-profile-avatars').addEventListener('click', function (e) {
          var b = e.target.closest('[data-avatar]'); if (!b) return;
          [].forEach.call(root.querySelectorAll('#hb-profile-avatars .hb-avatar-opt'), function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        });
        root.querySelector('#hb-profile-focus').addEventListener('click', function (e) {
          var b = e.target.closest('[data-focus]'); if (!b) return;
          [].forEach.call(root.querySelectorAll('#hb-profile-focus .hb-focus-opt'), function (x) { x.classList.remove('active'); });
          b.classList.add('active');
        });
        root.querySelector('#hb-profile-goals').addEventListener('click', function (e) {
          var b = e.target.closest('[data-goal]'); if (!b) return;
          b.classList.toggle('active');
          if (!root.querySelector('#hb-profile-goals .hb-goal-opt.active')) b.classList.add('active');
        });
        root.querySelector('#hb-profile-baseline').addEventListener('click', function () {
          App.UI.closeModal();
          setTimeout(function () {
            openBaselineEditor(p, function (next) {
              saveProfile(Object.assign({}, p, next, { name: p.name, avatar: p.avatar, focus: p.focus, goals: p.goals, createdAt: p.createdAt }));
              App.UI.toast('生活基准已更新');
              if (App.Hub && App.Hub.refresh) App.Hub.refresh();
              openProfile();
            });
          }, 40);
        });
        root.querySelector('#hb-profile-people-remind').addEventListener('click', function () {
          App.UI.closeModal();
          setTimeout(function () {
            if (App.People && App.People.openReminderSettings) App.People.openReminderSettings();
          }, 40);
        });
        root.querySelector('#hb-profile-save').addEventListener('click', function () {
          var v = selectedValues(root);
          saveProfile(Object.assign({}, p, { name: root.querySelector('#hb-profile-name').value.trim() || p.name, avatar: v.avatar, focus: v.focus, goals: v.goals, createdAt: p.createdAt }));
          App.UI.closeModal();
          App.UI.toast('档案已更新');
          if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        });
        root.querySelector('#hb-profile-export').addEventListener('click', function () {
          var text = App.Store.exportJSON();
          var blob = new Blob([text], { type: 'application/json' });
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = '帮手库-' + p.name + '-' + new Date().toISOString().slice(0, 10) + '.json';
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(url); }, 800);
          App.UI.toast('当前档案已导出');
        });
        root.querySelector('#hb-profile-delete').addEventListener('click', function () {
          App.UI.closeModal();
          App.UI.openModal('<h2>删除本地档案？</h2><p class="sub">会删除档案「' + App.UI.esc(p.name) + '」和它的全部本地数据。这个操作不能撤销，建议先导出备份。</p><div class="modal-actions"><button class="btn ghost" id="hb-cancel-delete">取消</button><button class="btn primary" id="hb-confirm-delete" style="background:#D9534F">确认删除</button></div>', function (m) {
            m.querySelector('#hb-cancel-delete').addEventListener('click', App.UI.closeModal);
            m.querySelector('#hb-confirm-delete').addEventListener('click', function () {
              App.Accounts.remove(App.Accounts.activeId());
              clearSession();
              global.location.reload();
            });
          });
        });
        var resetDemo = root.querySelector('#hb-profile-reset-demo');
        if (resetDemo) {
          if (App.Demo && App.Demo.isGoldenProfile && App.Demo.isGoldenProfile()) {
            resetDemo.textContent = '↻ 一键重置林默黄金演示';
          }
          resetDemo.addEventListener('click', function () {
            App.UI.closeModal();
            if (App.Demo && App.Demo.isGoldenProfile && App.Demo.isGoldenProfile()) App.Demo.resetGolden();
            else App.Demo.reset();
          });
        }
        root.querySelector('#hb-profile-switch').addEventListener('click', function () {
          App.Accounts.logout();
          clearSession();
          global.location.reload();
        });
        root.querySelector('#hb-profile-new').addEventListener('click', function () {
          App.Accounts.createBlank();
          clearSession();
          global.location.reload();
        });
        root.querySelector('#hb-profile-logout').addEventListener('click', function () {
          App.UI.closeModal();
          App.UI.openModal('<h2>退出当前登录？</h2><p class="sub">当前档案和记录不会删除。退出后可以在登录页重新选择或新建档案。</p><div class="modal-actions"><button class="btn ghost" id="hb-cancel-logout">取消</button><button class="btn primary" id="hb-confirm-logout">退出登录</button></div>', function (m) {
            m.querySelector('#hb-cancel-logout').addEventListener('click', App.UI.closeModal);
            m.querySelector('#hb-confirm-logout').addEventListener('click', function () {
              App.Accounts.logout();
              clearSession();
              global.location.reload();
            });
          });
        });
      }
    );
  }

  /* ---------- 「我的」页 ----------
   * 和顶部头像弹窗读的是同一份档案，改完立刻写回；
   * 弹窗仍然保留，这里只是把常改的几项摊开成一页。
   */

  var ME_QUOTES = [
    '今天不用满分，能往前走一点就好。',
    '先把水喝了，再处理难的那件事。',
    '慢一点也算在前进。',
    '把今天过成自己能接受的样子。',
    '留一点力气给晚上。',
    '记录不是为了考核，是为了看清。',
    '好好吃饭，慢慢来。'
  ];

  function meQuote(p) {
    var seedNum = 0;
    for (var i = 0; i < String(p.name || '').length; i++) seedNum += p.name.charCodeAt(i);
    return ME_QUOTES[(new Date().getDate() + seedNum) % ME_QUOTES.length];
  }

  /** Q 版小动物：完成度越高，颜色越暖、表情越有精神。 */
  function baselinePet(stats) {
    var stage = stats.pct >= 100 ? 3 : (stats.pct >= 40 ? 2 : 1);
    var fur = stage === 3 ? '#F2A65A' : (stage === 2 ? '#F7C08C' : '#FBE3C8');
    var ear = stage === 3 ? '#E2905A' : '#EFC4A0';
    var face = stagesFace(stage);
    return '<div class="hb-me-pet" id="hb-me-pet" aria-label="' + (stage === 3 ? '长成大只的小动物' : (stage === 2 ? '小动物在长大' : '小动物刚睡醒')) + '">' +
      '<svg viewBox="0 0 128 128" role="img">' +
      '<ellipse cx="64" cy="118" rx="30" ry="5" fill="#F0E6D8"/>' +
      '<path d="M32 52 C20 30 32 20 48 30 C56 22 72 22 80 30 C96 20 108 30 96 52 C110 70 108 102 88 112 C76 118 52 118 40 112 C20 102 18 70 32 52Z" fill="' + fur + '" stroke="#4F3C42" stroke-width="4" stroke-linejoin="round"/>' +
      '<path d="M32 53 C24 39 31 33 42 40" fill="' + ear + '" stroke="#4F3C42" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M96 53 C104 39 97 33 86 40" fill="' + ear + '" stroke="#4F3C42" stroke-width="3" stroke-linecap="round"/>' +
      face +
      '</svg>' +
      '<span class="hb-me-pet-tag">' + (stage === 3 ? '长大啦' : (stage === 2 ? '在长大' : '睡眼惺忪')) + '</span>' +
      '<p class="hb-me-pet-status">' + petStatus(stats) + '</p></div>';
  }

  function stagesFace(stage) {
    if (stage === 3) {
      return '<path d="M48 62 l5 -6 l5 6 l-5 6Z" fill="#4F3C42"/><path d="M70 62 l5 -6 l5 6 l-5 6Z" fill="#4F3C42"/>' +
        '<path d="M56 76 Q64 84 72 76" fill="none" stroke="#4F3C42" stroke-width="3" stroke-linecap="round"/>' +
        '<ellipse cx="40" cy="74" rx="6" ry="3.5" fill="#F6A8A0" opacity=".7"/><ellipse cx="88" cy="74" rx="6" ry="3.5" fill="#F6A8A0" opacity=".7"/>' +
        '<path d="M101 34 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2Z" fill="#8FBF9F"/>';
    }
    if (stage === 2) {
      return '<ellipse cx="50" cy="62" rx="4" ry="5" fill="#4F3C42"/><ellipse cx="78" cy="62" rx="4" ry="5" fill="#4F3C42"/>' +
        '<path d="M57 75 Q64 81 71 75" fill="none" stroke="#4F3C42" stroke-width="3" stroke-linecap="round"/>' +
        '<ellipse cx="38" cy="72" rx="5" ry="3" fill="#F6A8A0" opacity=".6"/><ellipse cx="90" cy="72" rx="5" ry="3" fill="#F6A8A0" opacity=".6"/>';
    }
    return '<path d="M45 63 Q50 58 55 63" fill="none" stroke="#4F3C42" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M73 63 Q78 58 83 63" fill="none" stroke="#4F3C42" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M59 74 Q64 77 69 74" fill="none" stroke="#4F3C42" stroke-width="2.5" stroke-linecap="round"/>';
  }

  function baselineFieldHTML(g, f, b) {
    var id = 'hb-bf-' + g.id + '-' + f.key;
    var raw = b[g.id][f.key];
    var attrs = ' class="field" id="' + id + '" data-bgroup="' + g.id + '" data-bkey="' + f.key + '"';
    var labelTitle = f.hint ? ' title="' + App.UI.esc(f.hint) + '"' : '';
    var noteSelect = f.note || '选填';
    var value = '';
    if (f.type === 'select') {
      if (f.key === 'nap' || f.key === 'alcohol') value = raw === true ? 'yes' : (raw === false ? 'no' : '');
      else value = raw == null ? '' : String(raw);
      var opts = '<option value="">不填</option>' + f.options.map(function (o) {
        return '<option value="' + o[0] + '"' + (value === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('');
      return '<label class="hb-base-field" for="' + id + '"' + labelTitle + '><span>' + f.label + '<em>' + noteSelect + '</em></span><select' + attrs + '>' + opts + '</select></label>';
    }
    if (f.type === 'number') {
      value = raw == null ? '' : String(raw);
      return '<label class="hb-base-field" for="' + id + '"' + labelTitle + '><span>' + f.label + '<em>' + (f.note || (f.unit + ' · 选填')) + '</em></span>' +
        '<input' + attrs + ' type="number" inputmode="decimal" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + App.UI.esc(value) + '" placeholder="' + App.UI.esc(f.placeholder || '') + '"></label>';
    }
    if (f.type === 'time') {
      value = raw == null ? '' : String(raw);
      return '<label class="hb-base-field" for="' + id + '"' + labelTitle + '><span>' + f.label + '<em>' + noteSelect + '</em></span>' +
        '<input' + attrs + ' type="time" value="' + App.UI.esc(value) + '"></label>';
    }
    value = raw == null ? '' : String(raw);
    return '<label class="hb-base-field wide" for="' + id + '"' + labelTitle + '><span>' + f.label + '<em>' + noteSelect + '</em></span>' +
      '<input' + attrs + ' type="text" maxlength="' + (f.maxlength || 100) + '" value="' + App.UI.esc(value) + '" placeholder="' + App.UI.esc(f.placeholder || '') + '"></label>';
  }

  /** 卡片上只留六个分组标签，点任意一个直接打开二级档案面板。
      入参是已经算好的 stats，绝不在这里另算一套，保证与头部数字同源。 */
  function baselineGroupsHTML(stats) {
    return stats.groups.map(function (g) {
      return '<button type="button" class="hb-me-chip" data-open-group="' + g.id + '" title="打开' + g.title + '档案">' +
        '<span class="hb-me-chip-ico">' + g.icon + '</span>' +
        '<b>' + g.title + '</b>' +
        '<em data-gcount="' + g.id + '">' + g.filled + '/' + g.total + '</em></button>';
    }).join('');
  }

  function fmtTargetValue(key, t) {
    if (key === 'water') return t.water.value + ' ml';
    if (key === 'calorie') return t.calorie.value == null ? '资料不全' : t.calorie.value + ' kcal';
    if (key === 'sleep') return t.sleep.value + ' 小时';
    if (key === 'steps') return t.steps.value + ' 步';
    if (key === 'weight') return t.weight.value == null ? '未设置' : t.weight.value + ' kg';
    return '—';
  }

  function targetRowsHTML() {
    var t = allTargets();
    var rows = [
      { key: 'water', icon: '💧', label: '喝水', unit: 'ml', extra: '≈ ' + t.water.cups + ' 杯' + (t.water.limited ? ' · 已按医生上限' : '') },
      { key: 'calorie', icon: '🍚', label: '卡路里', unit: 'kcal', extra: t.calorie.value == null ? '补全身高、体重、出生年份后估算' : '按 Mifflin-St Jeor 估算' },
      { key: 'sleep', icon: '🌙', label: '睡眠', unit: '小时', extra: '记录时用作对照' },
      { key: 'steps', icon: '👟', label: '步数', unit: '步', extra: '按活动量推荐，首页与工具共用' },
      { key: 'weight', icon: '⚖️', label: '体重目标', unit: 'kg', extra: '只用于对比展示' }
    ];
    return rows.map(function (r) {
      var res = t[r.key === 'weight' ? 'weight' : r.key];
      return '<div class="hb-target-row t-' + r.key + '" data-target="' + r.key + '">' +
        '<div class="hb-target-top"><span class="hb-target-ico">' + r.icon + '</span>' +
          '<div class="hb-target-main"><b>' + r.label + '</b><small class="hb-target-extra">' + r.extra + '</small></div></div>' +
        '<div class="hb-target-value"><strong data-tval="' + r.key + '">' + fmtTargetValue(r.key, t) + '</strong>' +
          '<span class="hb-target-src">' + (res.source || '系统默认') + '</span></div>' +
        '<div class="hb-target-edit">' +
          '<input class="field hb-target-input" data-tg="' + r.key + '" type="number" inputmode="decimal" placeholder="' + (r.unit || '数值') + '" aria-label="' + r.label + '覆盖值">' +
          '<button type="button" class="hb-target-reset" data-treset="' + r.key + '">恢复默认</button>' +
        '</div></div>';
    }).join('');
  }

  function dayKeyLocal(d) {
    var x = new Date(d); x.setHours(0, 0, 0, 0);
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return x.getFullYear() + '-' + p2(x.getMonth() + 1) + '-' + p2(x.getDate());
  }

  function useStreakDays() {
    if (!App.Store || !App.Store.dailyActivity) return 0;
    var rows = App.Store.dailyActivity(null, 30);
    var n = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].future) continue;
      if (!rows[i].count) break;
      n++;
    }
    return n;
  }

  function waterStreakDays() {
    var tool = findTool('喝水');
    if (!tool || !App.Store) return 0;
    var days = {};
    App.Store.queryEvents({ toolId: tool.id }).forEach(function (e) {
      if (e.extra && e.extra.value > 0) days[dayKeyLocal(e.startedAt)] = true;
    });
    var d = new Date(); d.setHours(0, 0, 0, 0);
    if (!days[dayKeyLocal(d)]) d.setDate(d.getDate() - 1);
    var n = 0;
    while (days[dayKeyLocal(d)] && n < 400) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function achievements(p, stats) {
    var focus = 0;
    try { focus = App.Store.queryEvents({ kind: 'focus' }).length; } catch (e) { focus = 0; }
    var ledger = {};
    try { ledger = App.Store.getLedger() || {}; } catch (e) { ledger = {}; }
    var closed = !!(ledger.lastManualClose || ledger.lastAutoClose || ledger.closedCount);
    var use = useStreakDays();
    var water = waterStreakDays();
    return [
      { id: 'baseline', icon: '📋', title: '填完基准', desc: '生活基准全部填完', unlocked: stats.filled >= stats.total, cur: stats.filled, goal: stats.total, unit: '项' },
      { id: 'use3', icon: '🌱', title: '连续使用 3 天', desc: '连续 3 天有任意记录', unlocked: use >= 3, cur: use, goal: 3, unit: '天' },
      { id: 'water7', icon: '💧', title: '连续喝水 7 天', desc: '连续 7 天记过喝水', unlocked: water >= 7, cur: water, goal: 7, unit: '天' },
      { id: 'focus1', icon: '🍅', title: '第一次专注', desc: '完成一段专注计时', unlocked: focus >= 1, cur: Math.min(focus, 1), goal: 1, unit: '次' },
      { id: 'review1', icon: '🔍', title: '第一次复盘', desc: '完成一次结档，回看这一档', unlocked: closed, cur: closed ? 1 : 0, goal: 1, unit: '次' },
      { id: 'pet', icon: '🐾', title: '养出小动物', desc: '生活基准填满 10 项', unlocked: stats.filled >= 10, cur: stats.filled, goal: 10, unit: '项' }
    ];
  }

  function stickersHTML(p, stats) {
    return achievements(p, stats).map(function (a) {
      var prog = a.unlocked ? '已解锁' : (Math.min(a.cur, a.goal) + '/' + a.goal + (a.unit || ''));
      return '<div class="hb-sticker ' + (a.unlocked ? 'on' : 'locked') + '" data-sticker="' + a.id + '" title="' + App.UI.esc(a.desc) + '">' +
        '<span class="hb-sticker-ico">' + a.icon + '</span>' +
        '<b>' + a.title + '</b>' +
        '<small class="hb-sticker-prog">' + prog + '</small>' +
        '<small class="hb-sticker-desc">' + a.desc + '</small></div>';
    }).join('');
  }

  function petStatus(stats) {
    if (stats.pct >= 100) return '档案填满了，它已经长成大只。';
    if (stats.pct >= 40) return '正在长大，再填几项就更有精神。';
    return '刚睡醒，填一点档案它就精神了。';
  }

  function meHTML(p) {
    var stats = baselineStats(p);
    var gh = goalHint(p);
    var ah = activityHint(p);
    var avatars = AVATARS.map(function (a) {
      return '<button type="button" class="hb-avatar-opt' + (a === p.avatar ? ' active' : '') + '" data-avatar="' + a + '">' + a + '</button>';
    }).join('');
    var focus = FOCUS.map(function (f) {
      return '<button type="button" class="hb-focus-opt' + (f.id === p.focus ? ' active' : '') + '" data-focus="' + f.id + '"><span>' + f.emoji + '</span><b>' + f.title + '</b><small>' + f.sub + '</small></button>';
    }).join('');
    var goals = GOALS.map(function (g) {
      return '<button type="button" class="hb-goal-opt' + (p.goals.indexOf(g.id) >= 0 ? ' active' : '') + '" data-goal="' + g.id + '"><span>' + g.emoji + '</span>' + g.title + '</button>';
    }).join('');
    var demoReset = App.Store.getSettings().demoWorkspace ? '<button type="button" id="hb-me-reset-demo">↻ 重置演示数据</button>' : '';
    return '<div class="nx-me">' +
      '<div class="nx-me-head"><div><span class="nx-eyebrow">ME</span><h1>我的</h1><p>档案、生活基准和工具默认目标，所有信息只留在这台设备。</p></div>' +
        '<div class="nx-me-head-actions"><button class="nx-btn ghost" type="button" id="nx-me-export">导出备份</button>' +
        '<button class="nx-btn primary" type="button" id="nx-me-archive">打开档案</button></div></div>' +
      '<section class="nx-me-hero">' +
        '<div class="nx-me-profile-top">' +
          '<span class="nx-me-avatar">' + p.avatar + '</span>' +
          '<div class="nx-me-ident">' +
            '<span class="nx-eyebrow">本地档案 · 不上传</span>' +
            '<h2>' + App.UI.esc(p.name) + '</h2>' +
            '<p class="nx-me-quote">“' + meQuote(p) + '”</p>' +
            '<div class="nx-me-name"><input class="field" id="hb-me-name" maxlength="20" aria-label="昵称" value="' + App.UI.esc(p.name) + '"><button class="nx-btn primary" type="button" id="hb-me-save">保存昵称</button></div>' +
          '</div>' +
          '<div class="nx-me-pet">' + baselinePet(stats) + '</div>' +
        '</div>' +
        '<div class="nx-me-profile-foot">' +
          '<div class="nx-me-progress">' +
            '<div class="nx-me-progress-head"><b>生活基准完成度</b><span id="hb-me-filled">已填 ' + stats.filled + '/' + stats.total + ' 项</span></div>' +
            '<div class="nx-me-progress-track"><i id="hb-me-progress-bar" style="width:' + stats.pct + '%"></i></div>' +
            '<small>全部选填，不会因为你没填而弹提示。</small>' +
          '</div>' +
          '<div class="nx-me-avatars-wrap"><label>换一个头像</label><div class="hb-avatars" id="hb-me-avatars">' + avatars + '</div></div>' +
        '</div>' +
      '</section>' +
      '<section class="nx-me-block nx-me-targets"><div class="nx-me-card-head"><h2>🎯 工具默认目标</h2><span>手动覆盖 → 基准 → 估算 → 默认</span></div>' +
        '<div class="nx-me-targets-body" id="hb-me-targets">' + targetRowsHTML() + '</div></section>' +
      '<div class="nx-me-duo">' +
        '<section class="nx-panel nx-me-focus"><div class="nx-me-card-head"><h2>🧭 生活重心</h2><span>单选</span></div>' +
          '<div class="hb-focus-grid" id="hb-me-focus">' + focus + '</div></section>' +
        '<section class="nx-panel nx-me-goals"><div class="nx-me-card-head"><h2>⭐ 首页优先项</h2><span>至少保留一个</span></div>' +
          '<div class="hb-goals" id="hb-me-goals">' + goals + '</div></section>' +
      '</div>' +
      '<section class="nx-panel nx-me-baseline"><div class="nx-me-card-head"><h2>🌿 生活基准</h2><span id="hb-me-pct">' + stats.pct + '%</span></div>' +
        '<p>' + gh.title + ' · ' + gh.text + '</p>' +
        '<div class="nx-me-chips" id="hb-me-groups">' + baselineGroupsHTML(stats) + '</div>' +
        '<div class="nx-me-baseline-foot"><span>' + ah.tip + '</span><button class="nx-btn ghost small" type="button" id="hb-me-baseline">打开档案 →</button></div></section>' +
      '<section class="nx-panel nx-me-stickers"><div class="nx-me-card-head"><h2>🏅 成就贴纸</h2><span>只从这台电脑已有的记录判定，没有云端成就</span></div>' +
        '<div class="hb-stickers" id="hb-me-stickers">' + stickersHTML(p, stats) + '</div>' +
      '</section>' +
      '<section class="nx-me-account"><div class="nx-me-account-copy"><b>📦 档案与数据</b><span>切换、新建、导出、退出或删除；退出登录不会删除记录</span></div>' +
        '<div class="hb-profile-account-bar"><button type="button" id="hb-me-switch">↪ 切换档案</button><button type="button" id="hb-me-new">＋ 新建档案</button><button type="button" id="hb-me-export">⇩ 导出档案</button><button type="button" id="hb-me-logout">退出登录</button>' + demoReset + '<button type="button" id="hb-me-delete">删除档案</button></div>' +
      '</section>' +
    '</div>';
  }

  /** 只重画会随基准变化的部分（完成度、贴纸、目标行、小动物）。
      头部、分组标签、小动物、贴纸都吃同一个 stats 对象，避免出现两套分母。 */
  function paintMeDerived(host, p) {
    var stats = baselineStats(p);
    var filled = host.querySelector('#hb-me-filled');
    if (filled) filled.textContent = '已填 ' + stats.filled + '/' + stats.total + ' 项';
    var bar = host.querySelector('#hb-me-progress-bar');
    if (bar) bar.style.width = stats.pct + '%';
    var pct = host.querySelector('#hb-me-pct');
    if (pct) pct.textContent = stats.pct + '%';
    var groups = host.querySelector('#hb-me-groups');
    if (groups) groups.innerHTML = baselineGroupsHTML(stats);
    var pet = host.querySelector('#hb-me-pet');
    if (pet) pet.outerHTML = baselinePet(stats);
    var targets = host.querySelector('#hb-me-targets');
    if (targets) targets.innerHTML = targetRowsHTML();
    var stickers = host.querySelector('#hb-me-stickers');
    if (stickers) stickers.innerHTML = stickersHTML(p, stats);
  }

  function renderMePage() {
    var host = document.getElementById('hb-me-cells');
    if (!host) return;
    var p = normalize(readProfile() || seed);
    host.innerHTML = meHTML(p);
    var nxExport = host.querySelector('#nx-me-export');
    if (nxExport) nxExport.addEventListener('click', function () {
      var b = host.querySelector('#hb-me-export');
      if (b) b.click();
    });
    var nxArchive = host.querySelector('#nx-me-archive');
    if (nxArchive) nxArchive.addEventListener('click', function () { openArchive(); });

    function persist(patch) {
      p = saveProfile(Object.assign({}, p, patch, { createdAt: p.createdAt }));
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
      renderMePage();
    }

    var nameInput = host.querySelector('#hb-me-name');
    function saveName() {
      var name = nameInput.value.trim();
      if (!name) { App.UI.toast('先写一个称呼，档案才有名字'); nameInput.focus(); return; }
      persist({ name: name });
      App.UI.toast('昵称已保存');
    }
    host.querySelector('#hb-me-save').addEventListener('click', saveName);
    nameInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') saveName(); });

    host.querySelector('#hb-me-avatars').addEventListener('click', function (e) {
      var b = e.target.closest('[data-avatar]');
      if (b) persist({ avatar: b.getAttribute('data-avatar') });
    });

    host.querySelector('#hb-me-focus').addEventListener('click', function (e) {
      var b = e.target.closest('[data-focus]');
      if (b) persist({ focus: b.getAttribute('data-focus') });
    });

    host.querySelector('#hb-me-goals').addEventListener('click', function (e) {
      var b = e.target.closest('[data-goal]');
      if (!b) return;
      var id = b.getAttribute('data-goal');
      var next = p.goals.slice();
      var at = next.indexOf(id);
      if (at >= 0) { if (next.length <= 1) return; next.splice(at, 1); }
      else next.push(id);
      persist({ goals: next });
    });

    host.querySelector('#hb-me-baseline').addEventListener('click', function () {
      openArchive();
    });

    /* 六个分组标签：点哪个就直接打开面板的那个分组。 */
    host.querySelector('#hb-me-groups').addEventListener('click', function (e) {
      var chip = e.target.closest('[data-open-group]');
      if (chip) openArchive(chip.getAttribute('data-open-group'));
    });

    function openArchive(groupId) {
      openBaselinePanel(p, function (next) {
        p = saveProfile(Object.assign({}, p, next, { name: p.name, avatar: p.avatar, focus: p.focus, goals: p.goals, createdAt: p.createdAt }));
        App.UI.toast('生活基准已更新');
        if (App.Hub && App.Hub.refresh) App.Hub.refresh();
        renderMePage();
      }, groupId);
    }

    /* 目标覆盖：用 onchange 指派人，重绘不会叠加监听。 */
    host.onchange = function (e) {
      var tEl = e.target.closest('[data-tg]');
      if (tEl) applyTargetOverride(tEl.getAttribute('data-tg'), tEl.value);
    };

    host.onclick = function (e) {
      var btn = e.target.closest('[data-treset]');
      if (btn) resetTarget(btn.getAttribute('data-treset'));
    };

    function applyTargetOverride(key, raw) {
      var v = Number(raw);
      if (raw === '' || !isFinite(v) || v <= 0) { App.UI.toast('先填一个大于 0 的数'); return; }
      if (key === 'weight') {
        var baseline = JSON.parse(JSON.stringify(p.baseline));
        baseline.goal.targetWeightKg = Math.round(v * 10) / 10;
        p = saveProfile(Object.assign({}, p, { baseline: baseline, createdAt: p.createdAt }));
      } else {
        var nameMap = { water: '喝水', calorie: '卡路里', sleep: '睡眠', steps: '步数' };
        var tool = findTool(nameMap[key]);
        if (!tool) { App.UI.toast('没找到这个工具'); return; }
        var params = Object.assign({}, tool.params);
        if (key === 'water') {
          var per = Number(params.mlPerUnit) || 250;
          params.personalTarget = Math.round(v / per * 100) / 100;
        } else {
          params.personalTarget = Math.round(v * 10) / 10;
        }
        try { App.Store.updateTool(tool.id, { params: params }); }
        catch (err) { App.UI.toast(err.message); return; }
      }
      paintMeDerived(host, p);
      App.UI.toast('默认目标已更新');
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    }

    function resetTarget(key) {
      if (key === 'weight') {
        var baseline = JSON.parse(JSON.stringify(p.baseline));
        baseline.goal.targetWeightKg = null;
        p = saveProfile(Object.assign({}, p, { baseline: baseline, createdAt: p.createdAt }));
      } else {
        var nameMap = { water: '喝水', calorie: '卡路里', sleep: '睡眠', steps: '步数' };
        var tool = findTool(nameMap[key]);
        if (!tool) return;
        var params = Object.assign({}, tool.params);
        params.personalTarget = null;
        try { App.Store.updateTool(tool.id, { params: params }); }
        catch (err) { App.UI.toast(err.message); return; }
      }
      paintMeDerived(host, p);
      App.UI.toast('已恢复默认目标');
      if (App.Hub && App.Hub.refresh) App.Hub.refresh();
    }

    host.querySelector('#hb-me-export').addEventListener('click', function () {
      var text = App.Store.exportJSON();
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '帮手库-' + p.name + '-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 800);
      App.UI.toast('当前档案已导出');
    });

    host.querySelector('#hb-me-delete').addEventListener('click', function () {
      App.UI.openModal('<h2>删除本地档案？</h2><p class="sub">会删除档案「' + App.UI.esc(p.name) + '」和它的全部本地数据。这个操作不能撤销，建议先导出备份。</p><div class="modal-actions"><button class="btn ghost" id="hb-me-cancel-delete">取消</button><button class="btn primary" id="hb-me-confirm-delete" style="background:#D9534F">确认删除</button></div>', function (m) {
        m.querySelector('#hb-me-cancel-delete').addEventListener('click', App.UI.closeModal);
        m.querySelector('#hb-me-confirm-delete').addEventListener('click', function () {
          App.Accounts.remove(App.Accounts.activeId());
          clearSession();
          global.location.reload();
        });
      });
    });

    host.querySelector('#hb-me-switch').addEventListener('click', function () {
      App.Accounts.logout();
      clearSession();
      global.location.reload();
    });
    host.querySelector('#hb-me-new').addEventListener('click', function () {
      App.Accounts.createBlank();
      clearSession();
      global.location.reload();
    });
    host.querySelector('#hb-me-logout').addEventListener('click', function () {
      App.UI.openModal('<h2>退出当前登录？</h2><p class="sub">当前档案和记录不会删除。退出后可以在登录页重新选择或新建档案。</p><div class="modal-actions"><button class="btn ghost" id="hb-me-cancel-logout">取消</button><button class="btn primary" id="hb-me-confirm-logout">退出登录</button></div>', function (m) {
        m.querySelector('#hb-me-cancel-logout').addEventListener('click', App.UI.closeModal);
        m.querySelector('#hb-me-confirm-logout').addEventListener('click', function () {
          App.Accounts.logout();
          clearSession();
          global.location.reload();
        });
      });
    });
    var resetDemo = host.querySelector('#hb-me-reset-demo');
    if (resetDemo) {
      if (App.Demo && App.Demo.isGoldenProfile && App.Demo.isGoldenProfile()) {
        resetDemo.textContent = '↻ 一键重置林默黄金演示';
      }
      resetDemo.addEventListener('click', function () {
        if (App.Demo && App.Demo.isGoldenProfile && App.Demo.isGoldenProfile()) App.Demo.resetGolden();
        else App.Demo.reset();
      });
    }
  }

  App.Auth = {
    init: init,
    getProfile: function () { return normalize(readProfile() || seed); },
    saveProfile: saveProfile,
    openProfile: openProfile,
    renderMePage: renderMePage,
    openBaselineEditor: function (p, onSave, startGroup) {
      if (typeof p === 'function') { startGroup = onSave; onSave = p; p = null; }
      var base = p || normalize(readProfile() || seed);
      openBaselineEditor(base, onSave || function (next) {
        saveProfile(Object.assign({}, readProfile() || seed, next));
        App.UI.toast('生活基准已更新');
        if (App.Hub && App.Hub.refresh) App.Hub.refresh();
      }, startGroup);
    },
    baselineSummary: baselineSummary,
    normalizeProfile: normalize,
    mascot: mascot,
    focusOptions: FOCUS,
    goalOptions: GOALS
  };

  /* 全站唯一的基准推导入口：工具页、首页水卡都从这里取值。 */
  App.Baseline = {
    groups: BASELINE_GROUPS,
    total: BASELINE_TOTAL,
    normalize: normalizeBaseline,
    stats: baselineStats,
    waterTargetMl: waterTargetMl,
    calorieTarget: calorieTarget,
    sleepTarget: sleepTarget,
    chronotypeShift: chronotypeShift,
    stepTarget: stepTarget,
    weightTarget: weightTarget,
    latestWeightKg: latestWeightKg,
    all: allTargets
  };
})(window);





