/**
 * store.js —— 账本。全项目唯一的写入口。
 *
 * 铁律：任何模块想记东西，只能调 Store.addEvent()。
 * 不允许任何模块自己建存储、自己拼 localStorage。
 * 这一条守住，后面加待办、养护、日志都不用改这一层。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var KEY = global.HELPERBOX_STORAGE_KEY || 'helperbox.v1';
  var VERSION = 14;

  /* ---------- kind 登记 ---------- */

  /**
   * 每个 kind 必须回答三个问题，否则统计口径会乱：
   *   counts  false = 只算一个事件，不计入「总投入时长」
   *                  （完成待办、浇花，都不是时间投入）
   *   show    false = 不出现在时间线（内部记录用）
   *   label   界面上怎么叫它
   *
   * 新模块要加自己的 kind，调 Store.registerKind() 注册，
   * 不要改这里，也不要改 store.js 其它地方。
   */
  var KINDS = {
    focus: { label: '专注', counts: true, show: true },
    manual: { label: '补记', counts: true, show: true },
    todoDone: { label: '完成待办', counts: false, show: true },
    itemDone: { label: '勾选', counts: false, show: true },
    /* 买菜的一次购买。估价快照只用于回看，不是实际消费或财务统计。 */
    purchase: { label: '采购', counts: false, show: true },
    groceryStatus: { label: '采购状态', counts: false, show: true },
    /* 影单的一次实际观看。与「条目当前是想看还是看过」分开，允许重看和补记。 */
    watch: { label: '观看', counts: false, show: true },
    care: { label: '养护', counts: false, show: true },
    wear: { label: '穿着', counts: false, show: true },
    laundry: { label: '洗护', counts: false, show: true },
    /* 读数：体温、体重、心情……它们没有时长，也不该算进「投入」 */
    sample: { label: '读数', counts: false, show: true },
    /* 书单当前页码的人工校正；不代表读了多少页，因此没有 extra.value。 */
    readingAdjustment: { label: '页码校正', counts: false, show: true },
    /* 体温工具下的用药事实：只记录药名、剂量和时间，不参与投入统计。 */
    medication: { label: '用药', counts: false, show: true },
    /* 跳过：抄 habit-tracker 的三态。跳过不算完成，但也不打断连续记录。 */
    skip: { label: '跳过', counts: false, show: false }
  };

  /** 未登记的 kind 怎么算：当成普通投入，不静默丢弃 */
  var DEFAULT_KIND = { label: '其他', counts: true, show: true };

  function registerKind(name, opts) {
    if (!name) throw new Error('kind 必须有名字');
    opts = opts || {};
    KINDS[name] = {
      label: opts.label || name,
      counts: opts.counts !== false,
      show: opts.show !== false
    };
    return KINDS[name];
  }

  function kindInfo(kind) {
    return KINDS[kind] || DEFAULT_KIND;
  }

  function kindCounts(kind) {
    return kindInfo(kind).counts;
  }

  /**
   * 编码 = 生活板块。这是导航栏本身，不是分类标签。
   *
   * v3 之前这里放的是「专注学习 / 运动自律 / 阅读沉淀」这类词。那些是评价，
   * 不是生活：没人会在周五晚上说「我今天干了两小时自律」。v4 换成衣食住行，
   * 一个词对应一段真实生活，打开就知道该往哪记。
   *
   * 想加板块：加一行。导航栏、板块页、统计条形图会一起长出来。
   */
  var DEFAULT_CODES = [
    { code: '0001', label: '吃', emoji: '🍚', color: '#D9A441', archived: false, sort: 1 },
    { code: '0002', label: '穿', emoji: '👕', color: '#C77DA8', archived: false, sort: 2 },
    { code: '0003', label: '住', emoji: '🏠', color: '#56C596', archived: false, sort: 3 },
    { code: '0004', label: '行', emoji: '🚌', color: '#4FB3B3', archived: false, sort: 4 },
    { code: '0005', label: '身体', emoji: '💪', color: '#F07C7C', archived: false, sort: 5 },
    { code: '0006', label: '工作', emoji: '💼', color: '#5B8FF9', archived: false, sort: 6 },
    { code: '0007', label: '学习', emoji: '📚', color: '#8B7BD8', archived: false, sort: 7 },
    { code: '0008', label: '玩乐', emoji: '🎮', color: '#F2A65A', archived: false, sort: 8 }
  ];

  /**
   * 工具模板表 —— 工具箱里到底有哪些器具。
   *
   * 一行 = 一个工具。cls 决定用哪台渲染器，params 决定这台工具的性格。
   *   timer   计时：圆环，产出一段时长（计入投入）
   *   metric  仪表：大数字 + 趋势线，产出一个读数（不计入投入）
   *   state   清单：列表 + 状态圈，产出一批条目的状态
   *   cycle   周期：卡片 + 倒数，产出「该做了 / 做过了」
   *
   * 加工具 = 加一行。想改「体温」的量程，只改 params，不动代码。
   */
  /**
   * 常见食物热量表。每 100g 的千卡数。
   *
   * 抄「没吃多少」（Iorlchoate/not-that-much，MIT）的食物库思路：
   * 记住的是「每 100 克多少」，不是「这一份多少」——
   * 一碗米饭是 116，但半碗是 58。记的是份量，不是食物本身。
   *
   * 放在工具的 params 里，跟着这一个工具走：换工具、导出备份、换台电脑，
   * 这张表都跟着走，不会变成第二张业务表。
   */
  var FOOD_LIBRARY = [
    { name: '米饭', per100: 116, emoji: '🍚' },
    { name: '面条', per100: 110, emoji: '🍜' },
    { name: '馒头', per100: 223, emoji: '🥟' },
    { name: '全麦面包', per100: 250, emoji: '🍞' },
    { name: '包子（肉）', per100: 227, emoji: '🥠' },
    { name: '鸡蛋', per100: 144, emoji: '🥚' },
    { name: '牛奶', per100: 65, emoji: '🥛' },
    { name: '豆浆', per100: 31, emoji: '🥛' },
    { name: '鸡胸肉', per100: 133, emoji: '🍗' },
    { name: '牛肉（瘦）', per100: 106, emoji: '🥩' },
    { name: '猪肉（瘦）', per100: 143, emoji: '🥓' },
    { name: '三文鱼', per100: 139, emoji: '🐟' },
    { name: '虾仁', per100: 48, emoji: '🍤' },
    { name: '西兰花', per100: 34, emoji: '🥦' },
    { name: '豆腐', per100: 76, emoji: '🧊' },
    { name: '苹果', per100: 52, emoji: '🍎' },
    { name: '香蕉', per100: 89, emoji: '🍌' },
    { name: '橙子', per100: 47, emoji: '🍊' },
    { name: '薯条', per100: 312, emoji: '🍟' },
    { name: '奶茶（全糖）', per100: 90, emoji: '🧋' },
    { name: '蛋糕', per100: 347, emoji: '🍰' },
    { name: '巧克力', per100: 546, emoji: '🍫' },
    { name: '可乐', per100: 43, emoji: '🥤' },
    { name: '啤酒', per100: 43, emoji: '🍺' },
    { name: '坚果', per100: 607, emoji: '🥜' }
  ];

  var DEFAULT_TOOLS = [
    /* ---- 计时类：一行是一个时长档位，不是一件事 ----
     * 「多久」永远由这里决定，「做什么」由外部递进来（startWith）。
     * 所以这里没有「做饭」「阅读」这种名字，只有时长。 */
    { cls: 'timer', name: '番茄', emoji: '🍅', code: '0006', params: { work: 25, rest: 5 } },
    { cls: 'timer', name: '深度', emoji: '🎧', code: '0006', params: { work: 50, rest: 10 } },
    { cls: 'timer', name: '喘息', emoji: '☕', code: '0005', params: { work: 5, rest: 0 } },
    { cls: 'timer', name: '正计时', emoji: '⏱', code: '0006', params: { work: 0, rest: 0 } },

    /* ---- 仪表类：一行是一个指标 ----
     * mode 决定这个数怎么判：
     *   range 有正常区间，超出就红（体温、睡眠、心情）
     *   goal  有目标，没到只是提醒，不报红（喝水、页数）
     *   plain 只记录不评判（体重、卡路里）
     */
    /* 37.5 是「发烧」线，抄宝宝护理记录：超过就说发烧，不再含糊说偏高。
       normal 是日常区间，两条线分开——区间外不等于发烧。 */
    /* bounds 是「这个器具能量到什么」，不是「正常值是多少」。
       体温 36–37.3 是正常区间，34–42 才是人。... 分开：超区间只提示，超边界直接拒收。 */
    { cls: 'metric', name: '体温', emoji: '🌡', code: '0005',
      params: { unit: '°C', step: 0.1, mode: 'range', low: 36.0, high: 37.3,
                fever: 37.5, bounds: [34, 42], pastOnly: true, color: '#F07C7C' } },
    { cls: 'metric', name: '体重', emoji: '⚖️', code: '0005',
      /* 内部统计统一 kg；unit 只决定显示与输入。旧 target:65 保留作历史字段，
         但只有用户显式开启 useDefaultTarget 才作为参考，不冒充个人目标。 */
      params: { unit: 'kg', step: 0.1, mode: 'weight', target: 65, goalUnit: 'kg',
                useDefaultTarget: false, maintainToleranceKg: 1, range: '3m',
                pastOnly: true, bounds: [2, 400], color: '#7C9EF0' } },
    { cls: 'metric', name: '心情', emoji: '🌤', code: '0005',
      params: { unit: '分', step: 1, mode: 'range', low: 3, high: 5, bounds: [1, 5], color: '#F2A65A',
                pastOnly: true, customEmotions: [], customFactors: [] } },
    { cls: 'metric', name: '睡眠', emoji: '🌙', code: '0005',
      params: { unit: 'h', step: 0.5, mode: 'range', target: 8, low: 7, high: 9,
                judgeLow: null, judgeHigh: null, bounds: [0, 24], color: '#8B7BD8',
                ageBand: 'auto', sleepRemind: { enabled: false, evening: '22:30', morning: '09:00' } } },
    /* dayMax 是「一天最多记多少」，管累计，和 bounds（单次量程）是两回事。
       一杯按 250ml 折算：dayMax 20 杯 = 5L，hourMax 4 杯 = 1L/小时。
       上限按自然日统计，结档不清零——结档是账本动作，不是生理重置。 */
    { cls: 'metric', name: '喝水', emoji: '💧', code: '0001',
      /* remind：到点提醒「还差几杯」，由 reminder.js 读，别处不许自己 new 定时器。
         from/to 是几点到几点之间才提醒（半夜不喊人），every 是两次提醒的最小间隔（分钟）。 */
      params: { unit: '杯', step: 1, mode: 'goal', target: 8, bounds: [0, 30], dayMax: 20, hourMax: 4,
                mlPerUnit: 250, goalPerKgMl: 33, color: '#4FB3B3',
                maxWhy: '20 杯约 5L，已远超一般成年人一天的合理饮水量；有心肾疾病请按医生建议。',
                hourWhy: '4 杯约 1L。短时间内大量饮水会增加低钠风险，分散到下一小时再喝。',
                remind: { from: 9, to: 21, every: 90 } } },
    { cls: 'metric', name: '阅读页数', emoji: '📖', code: '0007',
      params: { unit: '页', step: 1, mode: 'goal', target: 30, bounds: [0, 2000], dayMax: 2000, color: '#56C596' } },
    /* 卡路里抄「没吃多少」（Iorlchoate/not-that-much，MIT 单文件网页应用）：
       十档色带扫一眼就知道今天怎样；每日目标与达标范围可调；
       食物库按每 100g 自动换算；当日明细可改可删；
       本周柱状图、本月日历热力图、分享卡片。
       目标 1800 只是默认参照，不是医嘱——参数里改一行就换。 */
    /* 咖啡、饮料各自独立记事件，不回写喝水，也不使用 mode:'sum'。
       metric.js 按 mode:'intake' 和工具名分发到独立页面；喝水页只读聚合。
       两者用 defaultVolumeMl，刻意不用 mlPerUnit，避免被识别成喝水。 */
    { id: 't_coffee', cls: 'metric', name: '咖啡', emoji: '☕', code: '0001',
      params: { unit: 'ml', step: 10, mode: 'intake', defaultVolumeMl: 250,
                caffeineHalfLifeH: 5, dailyLimitMg: 400, bounds: [1, 1500],
                waterFactor: 1.0, color: '#8B6B4A', custom: [] } },
    { id: 't_beverage', cls: 'metric', name: '饮料', emoji: '🧃', code: '0001',
      params: { unit: 'ml', step: 10, mode: 'intake', defaultVolumeMl: 330,
                sugarLimitG: 50, idealSugarG: 25, sodiumLimitMg: 2000,
                bounds: [1, 1500], waterFactor: 1.0,
                color: '#D9825F', custom: [] } },
    { cls: 'metric', name: '卡路里', emoji: '🍚', code: '0001',
      params: { unit: 'kcal', step: 10, mode: 'sum', target: 1800, bounds: [0, 5000], dayMax: 9000,
                /* 达标范围：目标 ±10% 算达标。低于下限是「吃太少」，高于上限是「超了」，
                   两件事分开——不然 2000 和 1600 会被同一句话骂。 */
                range: [0.9, 1.1],
                foods: FOOD_LIBRARY,
                texts: ['今天还一口没动', '开张了，还算克制', '稳住了，问题不大',
                        '一切正常，继续保持', '到这儿都还说得过去', '一半了……',
                        '手有点不听使唤了', '快了，就差最后一哆嗦', '就差这一口了',
                        '今天真的没吃多少', '没吃多少，就是有点多', '这个数字，建议直接报警'],
                color: '#D9A441' } },
    { cls: 'metric', name: '步数', emoji: '👟', code: '0004',
      params: { unit: '步', step: 500, mode: 'goal', target: 8000, bounds: [0, 200000], dayMax: 200000, color: '#56C596', activity: 'steps' } },
    /* 步数记「走了多少」，里程记「去了多远」。两件事，一个在屋里绕，一个真的出门。 */
    { cls: 'metric', name: '里程', emoji: '🛣', code: '0004',
      params: { unit: 'km', step: 1, mode: 'goal', target: 20, bounds: [0, 500], dayMax: 500, color: '#4FB3B3', activity: 'distance' } },

    /* ---- 清单类：一行是一份清单 ----
     * daily 标记这一份是不是「每日型清单」：
     *   待办是今天的事，结档后离开当前工作区。
     *   买菜是持续采购清单，没买完、暂缓以及已买条目都不按日档清空；
     *   书单、影单、想买等长期对象同样保留。 */
    { cls: 'state', name: '待办', emoji: '✅', code: '0006',
      params: { words: ['未做', '', '做了'], add: '加一件事', daily: true } },
    { cls: 'state', name: '书单', emoji: '📚', code: '0007',
      params: { words: ['想读', '在读', '读完'], add: '加一本书' } },
    { cls: 'state', name: '影单', emoji: '🎬', code: '0008',
      params: { words: ['想看', '', '看过'], add: '加一部' } },
    { cls: 'state', name: '想买', emoji: '🛒', code: '0003',
      params: { words: ['想要', '', '买了'], add: '想买什么' } },
    { cls: 'state', name: '买菜', emoji: '🥬', code: '0001',
      params: { words: ['要买', '', '买了'], add: '加一样', grocery: true, daily: false } },
    { cls: 'state', name: '买衣', emoji: '👕', code: '0002',
      params: { words: ['想买', '看中', '买了'], add: '缺哪件' } },

    /* ---- 周期类：一行是一种对象模板 ---- */
    { cls: 'cycle', name: '多肉', emoji: '🪴', code: '0003', params: { cycleDays: 7, action: '浇水' } },
    { cls: 'cycle', name: '鱼缸', emoji: '🐟', code: '0003', params: { cycleDays: 3, action: '换水' } },
    { cls: 'cycle', name: '猫砂', emoji: '🐱', code: '0003', params: { cycleDays: 14, action: '全换' } },
    { cls: 'cycle', name: '滤芯', emoji: '🚰', code: '0003', params: { cycleDays: 30, action: '更换' } },
    { cls: 'cycle', name: '每日打卡', emoji: '🔥', code: '0005', params: { cycleDays: 1, action: '打卡' } },
    { cls: 'cycle', name: '换洗', emoji: '🧺', code: '0002', params: { cycleDays: 7, action: '洗衣' } },
    /* 衣橱不是「买什么」，而是「已经有什么、穿了几次、什么时候洗过」。
       参考衣物库存与洗护台账的成熟模式；无许可证风险的代码复制，字段与交互独立实现。 */
    { cls: 'state', name: '衣橱', emoji: '🧥', code: '0002',
      params: { words: ['在穿', '待洗', '收纳'], add: '加一件衣服', wardrobe: true } }
  ];

  /* 字段级上限：1 亿只是兜底，这里才是「这个字段能填多大」。
     没列的字段不校验，列的字段按 [min, max] 卡住。 */
  var CYCLE_LIMITS = { cycleDays: [1, 3650], qty: [0, 100000], low: [0, 100000] };
  var TOOL_LIMITS = {
    '待办': { estimate: [0, 1440] },
    '书单': { pagesRead: [0, 100000], pagesTotal: [0, 200000], price: [0, 1000000], quantity: [0, 100000], rating: [0, 5], year: [1000, 2100], estimate: [0, 1440] },
    '影单': { rating: [0, 5], year: [1888, 2100], estimate: [0, 1440] },
    '想买': { price: [0, 1000000], quantity: [0, 100000] },
    '买菜': { price: [0, 1000000], quantity: [0, 100000] },
    '买衣': { price: [0, 1000000], quantity: [0, 100000] },
    '衣橱': { price: [0, 1000000], quantity: [0, 100000], worn: [0, 100000], washes: [0, 100000] }
  };
  ['多肉', '鱼缸', '猫砂', '滤芯', '每日打卡', '换洗'].forEach(function (n) { TOOL_LIMITS[n] = CYCLE_LIMITS; });

  function cloneTool(t, i) {
    var params = JSON.parse(JSON.stringify(t.params || {}));
    if (!params.limits && TOOL_LIMITS[t.name]) {
      params.limits = JSON.parse(JSON.stringify(TOOL_LIMITS[t.name]));
    }
    return {
      id: t.id || ('t_' + (i + 1)),
      cls: t.cls,
      name: t.name,
      emoji: t.emoji,
      code: t.code || null,
      params: params,
      archived: false,
      sort: i + 1
    };
  }

  /** v10：幂等补入咖啡与饮料；同名归档工具也算已存在。 */
  function ensureIntakeTools(s) {
    s.tools = s.tools || [];
    var maxId = 0;
    s.tools.forEach(function (t) {
      var n = Number(String((t && t.id) || '').replace('t_', ''));
      if (isFinite(n) && n > maxId) maxId = n;
    });
    var changed = false;
    ['咖啡', '饮料'].forEach(function (name) {
      var known = s.tools.some(function (t) { return t && t.name === name; });
      if (known) return;
      var def = null;
      DEFAULT_TOOLS.forEach(function (d) { if (d.name === name) def = d; });
      var nt = cloneTool(def, 0);
      var stableId = name === '咖啡' ? 't_coffee' : 't_beverage';
      var idUsed = s.tools.some(function (t) { return t && t.id === stableId; });
      nt.id = idUsed ? 't_' + (++maxId) : stableId;
      nt.sort = s.tools.length + 1;
      nt.code = '0001';
      if (!(s.codes || []).some(function (c) { return c.code === '0001' && !c.archived; })) {
        var firstLive = (s.codes || []).filter(function (c) { return !c.archived; })[0];
        nt.code = firstLive ? firstLive.code : ((s.codes || [])[0] || {}).code || null;
      }
      s.tools.push(nt);
      changed = true;
    });
    return changed;
  }

  /** 幂等补齐后续版本新增的默认工具；同名归档工具也算已存在。 */
  function ensureMissingDefaultTools(s) {
    s.tools = s.tools || [];
    var known = {};
    var maxId = 0;
    s.tools.forEach(function (t) {
      if (!t) return;
      known[t.name] = true;
      var n = Number(String(t.id || '').replace('t_', ''));
      if (isFinite(n) && n > maxId) maxId = n;
    });
    var changed = false;
    DEFAULT_TOOLS.forEach(function (d) {
      if (known[d.name]) return;
      var nt = cloneTool(d, s.tools.length);
      nt.id = d.id || ('t_' + (++maxId));
      nt.sort = s.tools.length + 1;
      s.tools.push(nt);
      known[d.name] = true;
      changed = true;
    });
    return changed;
  }

  /** v11：只给“有明确完成时间、且没有任何完成事件”的旧影单补一条历史。 */
  function ensureLegacyMediaHistory(s) {
    s.tools = s.tools || [];
    var media = s.tools.filter(function (t) { return t && t.name === '影单'; })[0];
    if (!media || !Array.isArray(s.entities) || !Array.isArray(s.events)) return false;
    var hasHistory = {};
    s.events.forEach(function (e) {
      if (e && e.refId && (e.kind === 'watch' || e.kind === 'itemDone')) hasHistory[e.refId] = true;
    });
    var changed = false;
    s.entities.forEach(function (en) {
      if (!en || en.toolId !== media.id || en.status !== 'done' || hasHistory[en.id]) return;
      var doneAt = en.meta && en.meta.doneAt;
      if (!doneAt || isNaN(new Date(doneAt).getTime())) return;
      var at = new Date(doneAt).toISOString();
      var b = s.settings || {};
      s.events.push({
        id: uid('e'), code: en.code || media.code, kind: 'watch', toolId: media.id,
        refId: en.id, startedAt: at, durationS: 0, title: '看过：' + en.title, note: '',
        extra: { source: 'legacyDoneAt' }, createdAt: en.createdAt || at,
        demo: !!en.demo, sessionId: en.sessionId || null,
        dayKey: en.dayKey || b.openDay || dayKey(new Date()),
        batch: en.batch || b.openBatch || 1, closedAt: en.closedAt || null
      });
      hasHistory[en.id] = true;
      changed = true;
    });
    return changed;
  }

  var state = null;
  var storageOK = true;
  var storageError = false;
  var listeners = [];
  /* 单条记录/单个字段的硬上限：几亿这种数一定是手滑或导入异常 */
  var MAX_NUM = 100000000;
  var MAX_DURATION_S = 86400;

  function uid(prefix) {
    return (prefix || 'e') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  /* ---------- 数据节奏：演示会话 / 正式日档 ----------
   * 用户要的是「适应版每次刷新都重新更新，正式版按天留档」。
   * 两件事都不许变成第二张业务表：
   *   - 演示数据仍写在 events，但带 demo:true 和 sessionId；刷新换了 sessionId，
   *     旧数据就从界面消失，导出备份里还留着，不是真删。
   *   - 正式日档仍写在 events，但带 dayKey/batch/closedAt；结档只是盖印章，
   *     历史仍在 events 里，汇总照旧实时算。
   */
  function isSession() {
    return !!(state && state.settings && state.settings.dataMode === 'session');
  }

  /**
   * 三把尺子。这是 v9 最重要的一次改动。
   *
   *   eventLive   工作区的记录。只认「当前这一档、还没封存」。
   *                结档之后这里立刻查不到旧档——这就是「恢复初始状态」。
   *
   *   entityLive  工作区的对象。书、多肉、鱼缸是长期物品，不随档位消失；
   *                只有「每日型清单」（如待办）结档时会被封存；买菜持续保留。
   *
   *   all         全史。含已封存的档。时间线、周回顾、连续天数、趋势线用这把，
   *                所以结档只擦工作台，历史一点没丢。
   *
   * 演示模式下没有历史：live 和 all 都只认本次会话。
   */
  function scopeAll(x) {
    if (!x) return false;
    if (isSession()) return x.demo === true && x.sessionId === state.settings.sessionId;
    return !x.demo;
  }

  function scopeEventLive(e) {
    if (!e) return false;
    if (isSession()) return e.demo === true && e.sessionId === state.settings.sessionId;
    if (e.demo || e.closedAt) return false;
    var b = openBatch();
    return e.dayKey === b.day && (Number(e.batch) || 1) === b.batch;
  }

  function scopeEntityLive(en) {
    if (!en) return false;
    if (isSession()) return en.demo === true && en.sessionId === state.settings.sessionId;
    if (en.demo || en.closedAt) return false;
    var t = getTool(en.toolId);
    if (t && t.params && t.params.daily) {
      /* 每日型清单（如待办）：只认当前这一档。
         上一档的条目在结档时就该清空——这是「恢复初始状态」的一部分。
         封存时也盖了章，但这里再判一次：即便漏盖，界面也清干净。 */
      var b = openBatch();
      return en.dayKey === b.day && (Number(en.batch) || 1) === b.batch;
    }
    /* 长期物品：书单、多肉、鱼缸。结档不清——它们本来就不按天算。 */
    return true;
  }

  /** 当前开放的档：日期 + 当天第几批 */
  function openBatch() {
    var s = state.settings || {};
    return {
      day: s.openDay || dayKey(new Date()),
      batch: Number(s.openBatch) || 1
    };
  }

  /** 工作区的记录 */
  function liveEvents() {
    return (state.events || []).filter(scopeEventLive);
  }

  /** 工作区的对象 */
  function liveEntities() {
    return (state.entities || []).filter(scopeEntityLive);
  }

  /**
   * 全史（含已封存的档）。时间线、周回顾用这把尺子。
   */
  function allEvents() {
    return (state.events || []).filter(scopeAll);
  }

  function allEntities() {
    return (state.entities || []).filter(scopeAll);
  }

  /**
   * 统计口径：全史，但「今天已被封存的记录」不算今天的。
   *
   * 这条规则解决的是「结档后归零」和「历史不丢」这对矛盾：
   *   - 昨天封存的记录，还算昨天的（连续天数、7 日格子、趋势线都对）
   *   - 今天封存的记录，今天就不算了（今日合计、今日打卡归零）
   *   - 时间线不受影响，它看的是原原本本的全史
   */
  function statEvents() {
    var today = dayKey(new Date());
    return (state.events || []).filter(function (e) {
      if (!scopeAll(e)) return false;
      if (!e.closedAt) return true;
      /* 已封存：只有「封存的那天就是今天」才需要从今天的统计里剔掉 */
      return dayKey(new Date(e.startedAt)) !== today;
    });
  }

  /** 工作区的对象：长期物品保留，每日型清单由各自工具决定 */
  /** 当前日档的写权限。结档会立刻开新的一档，所以正常情况下永远不锁。 */
  function writeProblem() {
    if (isSession()) return null;
    var s = state.settings || {};
    if (s.dayClosed) return '这一档已经结了。点「撤销结档」把它放回来，或去「编码」页切回演示模式。';
    return null;
  }
  function ensureWritable() {
    var p = writeProblem();
    if (p) throw new Error(p);
  }

  /** 页面一直开着跨午夜时，写记录前先换日档；只在正式日档模式生效。 */
  function rollDayIfNeeded() {
    if (!state || !state.settings || state.settings.dataMode !== 'day') return false;
    var cut = Number(state.settings.dayCutoverHour) || 0;
    var today = dayKey(new Date(), cut);
    if (!state.settings.openDay || state.settings.openDay === today) return false;
    var changed = ensureLedger(state, false);
    if (changed) {
      persist();
      emit('ledger'); emit('events'); emit('entities');
    }
    return changed;
  }

  /** 每次 load 后校准节奏状态；跨天自动给旧档盖章并开新的一天。 */
  function ensureLedger(s, rotateSession) {
    s.settings = s.settings || {};
    var changed = false;

    /* 日切点：默认 0 点，老档案补 0 后行为与旧版完全一致。
       openDayCutover 记录「当前这一档是按几点切的」，切换模式时用来避免误封档。 */
    if (s.settings.dayCutoverHour === undefined) { s.settings.dayCutoverHour = 0; changed = true; }
    var cut = Number(s.settings.dayCutoverHour);
    if (!(cut > 0) || cut > 12) { cut = 0; if (s.settings.dayCutoverHour !== 0) { s.settings.dayCutoverHour = 0; changed = true; } }
    if (s.settings.openDayCutover === undefined) { s.settings.openDayCutover = cut; changed = true; }

    var today = dayKey(new Date(), cut);

    if (!s.settings.dataMode) {
      /* 新档案默认正式账：用户正常记录后，第二天不能因为刷新像“丢了”。
         只有主动点“载入演示工作区”或手动切到演示模式，才使用 session。 */
      s.settings.dataMode = 'day';
      changed = true;
    }
    if (s.settings.dataMode === 'session') {
      /* 演示模式每次「加载页面」都换会话号。这是刷新即清的开关。
         注意不是每次写记录都换，否则自己刚记的东西会立刻消失。 */
      if (!s.settings.sessionId || rotateSession) {
        s.settings.sessionId = uid('s');
        changed = true;
      }
      return changed;
    }

    /* 正式模式：openDay 是当天日期，openBatch 是当天第几档。
       手动结档不换日期，只换 batch；跨天才换日期并把 batch 归 1。 */
    if (!s.settings.openDay) { s.settings.openDay = today; changed = true; }
    if (!s.settings.openBatch) { s.settings.openBatch = 1; changed = true; }
    if (s.settings.dayClosed === undefined) { s.settings.dayClosed = false; changed = true; }

    /* 封档只认两套口径里更早的那一天。
       刚切到熬夜模式时，按 4 点算「今天」还是昨天，不能因为切了一下就把昨天封掉。
       反过来说，封档只会更晚、不会更早——宁可多留一会儿，不误清清单。 */
    var openCut = Number(s.settings.openDayCutover);
    if (!(openCut >= 0) || openCut > 12) openCut = cut;
    var todayByMode = dayKey(new Date(), cut);
    var todayByOpen = dayKey(new Date(), openCut);
    var sealDay = todayByMode < todayByOpen ? todayByMode : todayByOpen;

    if (s.settings.openDay < sealDay) {
      var oldDay = s.settings.openDay;
      var oldBatch = Number(s.settings.openBatch) || 1;
      var stampedAt = new Date().toISOString();
      /* 跨天也走同一套封存：给旧档盖章，每日型清单一起清掉。 */
      sealBatch(s, oldDay, oldBatch, stampedAt, 'auto');
      s.settings.lastAutoClose = { day: oldDay, batch: oldBatch, at: stampedAt, cutover: openCut };
      s.settings.openDay = todayByMode;
      s.settings.openBatch = 1;
      s.settings.dayClosed = false;
      s.settings.openDayCutover = cut;
      changed = true;
    }
    return changed;
  }

  function seed() {
    return {
      version: VERSION,
      codes: DEFAULT_CODES.map(function (c) {
        return { code: c.code, label: c.label, emoji: c.emoji, color: c.color, archived: c.archived, sort: c.sort };
      }),
      tools: DEFAULT_TOOLS.map(cloneTool),
      entities: [],
      events: [],
      settings: {
        focusMin: 25, breakMin: 5, lastCode: '0001', activeTool: {},
        dataMode: 'day', sessionId: uid('s'),
        openDay: dayKey(new Date()), openBatch: 1, dayClosed: false,
        dayCutoverHour: 0, openDayCutover: 0
      }
    };
  }

  /**
   * 按 version 补齐老数据。新增字段只允许在这里补，
   * 不许在业务代码里写「这个字段可能没有」的判空——那样每加一次字段就脏一处。
   */
  function migrate(s) {
    var from = s.version || 1;
    if (from < 2) {
      if (!Array.isArray(s.entities)) s.entities = [];
      s.events.forEach(function (e) {
        if (e.refId === undefined) e.refId = null;
      });
      s.version = 2;
    }
    if (from < 3) {
      /* v3：工具从「写死的页面」变成「表里的一行」 */
      if (!Array.isArray(s.tools) || !s.tools.length) s.tools = DEFAULT_TOOLS.map(cloneTool);
      s.events.forEach(function (e) { if (e.toolId === undefined) e.toolId = null; });
      if (!Array.isArray(s.entities)) s.entities = [];
      s.entities.forEach(function (en) { if (en.toolId === undefined) en.toolId = null; });
      s.settings = s.settings || {};
      if (!s.settings.activeTool) s.settings.activeTool = {};
      s.version = 3;
    }
    if (from < 4) {
      /* v4：编码从「科目」改成「生活板块」。
       *
       * 坑在这里：旧编号是 0001-0007，新编号也是 0001-0008。直接换表，
       * 旧的「专注学习」记录会显示成「吃」。所以老编码整体挪到 9xxx 段，
       * 编码表、工具、记录、实体四处的引用一起改，历史一条不丢。
       *
       * 空库就简单了：直接换成新表，没有历史要照顾。
       */
      var hasData = (s.events && s.events.length) || (s.entities && s.entities.length);
      if (hasData) {
        var remap = {};
        s.codes = s.codes || [];
        s.codes.forEach(function (c, i) {
          var fresh = '9' + ('00' + (i + 1)).slice(-3);
          remap[c.code] = fresh;
          c.code = fresh;
          c.archived = true;
        });
        function moveCode(rec) {
          if (rec && rec.code && remap[rec.code]) rec.code = remap[rec.code];
        }
        (s.events || []).forEach(moveCode);
        (s.entities || []).forEach(moveCode);
        (s.tools || []).forEach(moveCode);
        /* 上次用的科目也要搬，否则它会指向一个已经归档的旧编号 */
        if (s.settings && s.settings.lastCode && remap[s.settings.lastCode]) {
          s.settings.lastCode = remap[s.settings.lastCode];
        }
      } else {
        s.codes = [];
      }

      /* 新板块补进来（编号 0001-0008 这时一定没被占用） */
      var have = {};
      (s.codes || []).forEach(function (c) { have[c.code] = true; });
      DEFAULT_CODES.forEach(function (d) {
        if (have[d.code]) return;
        s.codes.push({
          code: d.code, label: d.label, emoji: d.emoji,
          color: d.color, archived: false, sort: d.sort
        });
      });

      /* 工具按名字重挂板块。id 一个不动，实体和记录不会错位。 */
      var byName = {};
      DEFAULT_TOOLS.forEach(function (d) { byName[d.name] = d; });
      var known = {};
      s.tools = s.tools || [];
      s.tools.forEach(function (t) {
        known[t.name] = true;
        if (byName[t.name]) t.code = byName[t.name].code;
      });

      /* v4 新加的三件（里程、买衣、换洗）补进已有库，id 接着往后排 */
      var maxId = 0;
      s.tools.forEach(function (t) {
        var n = Number(String(t.id || '').replace('t_', ''));
        if (isFinite(n) && n > maxId) maxId = n;
      });
      DEFAULT_TOOLS.forEach(function (d) {
        if (known[d.name]) return;
        var nt = cloneTool(d, 0);
        maxId++;
        nt.id = 't_' + maxId;
        s.tools.push(nt);
      });

      s.settings = s.settings || {};
      if (!s.settings.lastCode || !have0(s.codes, s.settings.lastCode)) {
        s.settings.lastCode = '0001';
      }
      s.version = 4;
    }
    if (from < 5) {
      /* v5：工具的办法（params）也纳入升级。
       * 之前只升级编码和工具名，params 留在老库里不动。结果就是代码里加了
       * 卡路里的十档和体温的发烧线，老用户打开却什么都没变——因为他的库
       * 还留着旧 params。这里按工具名把新键补进去，用户改过的值不动。 */
      s.version = 5;
    }
    if (from < 6) {
      /* v6：工具有了量程 bounds。实际补齐在 refreshParams() 里做，
       * 这里只推进版本号——版本不推进，测试的落盘断言会误报。 */
      s.version = 6;
    }
    if (from < 7) {
      /* v7：加了当日上限 dayMax。补齐同样在 refreshParams() 里。 */
      s.version = 7;
    }
    if (from < 8) {
      /* v8：数据节奏。events/entities 加节奏标签，settings 加当前档位；
         旧数据不带 demo，正式模式下照常显示；演示模式下自动隐藏，不删除。 */
      s.version = 8;
    }
    if (from < 9) {
      /* v9：结档 = 封存。两件事一起改：
       *
       * 1. events/entities 补 closedAt（没封存过 = null）。
       * 2. 老记录补上档位标签。v8 之前的记录没有 dayKey/batch，
       *    不补的话升版后它们会从工作区消失——用户看着像数据被吞了。
       *    这里一律归到「当前开放的那一档」，行为和升级前一致。
       *
       * 3. dayKey 的含义改了：它是「这条记录写进哪一档」，
       *    不再是「事情发生在哪一天」。事情发生在哪天，看 startedAt。
       *    补记昨天的事也是记在今天这一档里，不然跨天盖章会漏掉它。
       */
      var s2 = s.settings || {};
      var openD = s2.openDay || dayKey(new Date());
      var openB = Number(s2.openBatch) || 1;
      (s.events || []).forEach(function (e) {
        if (e.closedAt === undefined) e.closedAt = null;
        if (!e.dayKey) { e.dayKey = openD; e.batch = openB; }
        if (e.batch === undefined) e.batch = openB;
      });
      (s.entities || []).forEach(function (en) {
        if (en.closedAt === undefined) en.closedAt = null;
        if (!en.dayKey) { en.dayKey = openD; en.batch = openB; }
        if (en.batch === undefined) en.batch = openB;
      });
      s.version = 9;
    }
    if (from < 10) {
      /* v10：新增独立「咖啡」「饮料」工具。
       * 按名称和稳定 id 双重幂等检查，已归档的同名工具也视为存在；
       * 已存在工具的参数完全不在这里覆盖，refreshParams 只补缺失键。
       */
      ensureIntakeTools(s);
      s.version = 10;
    }
    if (from < 11) {
      /* v11：影单观看历史独立于当前状态；旧 itemDone 保留，不重写、不删除。 */
      ensureLegacyMediaHistory(s);
      s.version = 11;
    }
    if (from < 12) {
      /* v12：书单当前页码与阅读事件分开。旧书以升级时的 pagesRead 为锚点，
         旧页数事件缺少起止/增量语义，不擅自重放或倒推。 */
      ensureReadingAnchors(s);
      s.version = 12;
    }
    if (from < 13) {
      /* v13：买菜是持续采购清单，不是每日型待办。只改工具参数，
         不批量恢复过去已封存的条目，也不删除任何历史事件。 */
      (s.tools || []).forEach(function (t) {
        if (t && t.name === '买菜') {
          t.params = Object.assign({}, t.params || {}, { grocery: true, daily: false });
        }
      });
      s.version = 13;
    }
    if (from < 14) {
      /* v14：旧档案补齐后续新增的默认工具（当前为“衣橱”）。
         按名称幂等检查，同名归档工具同样视为存在。 */
      ensureMissingDefaultTools(s);
      s.version = 14;
    }

    /* v14 之后补的 settings 键。这些是「缺了就用默认值」的开关，不是结构变化，
       所以不升 VERSION；每次 load 幂等补齐，业务代码里不写判空。 */
    var st = s.settings || (s.settings = {});
    if (st.dayCutoverHour === undefined) st.dayCutoverHour = 0;
    if (st.openDayCutover === undefined) st.openDayCutover = st.dayCutoverHour;
    return s;
  }

  /**
   * 把默认工具里新增的 params 键补进已有库。
   *
   * 只补「缺的键」，不覆盖用户改过的值——目标、单位这些是他自己的选择。
   * 每次 load 都跑一遍，幂等：以后再加新做法，不用再升一次版本号。
   * 这就是「代码改了、前端也要跟着变」的保证。
   */
  function refreshParams(s) {
    var byName = {};
    DEFAULT_TOOLS.forEach(function (d) { byName[d.name] = d.params || {}; });
    /* 少数键不是「缺了」而是「旧值本身就是错的」，补缺失解决不了。
       卡路里以前按 plain 取最后一条，现在按 sum 当日累计；不改 mode，
       前面补进去的十档文案永远不会被显示。这里定向改，别的值仍然不动。 */
    var FIX = { '卡路里': { mode: 'sum' }, '咖啡': { mode: 'intake' }, '饮料': { mode: 'intake' } };
    var changed = false;
    (s.tools || []).forEach(function (t) {
      var d = byName[t.name];
      if (!d) return;
      if (!t.params) { t.params = {}; changed = true; }
      /* 旧体重工具的 target:65 是初始参考，不是用户目标。首次迁移到体重专项时
         标记为 legacyDefaultTarget；之后用户显式开启 65kg 参考不受影响。 */
      if (t.name === '体重' && t.params.weightGoalMigrated !== true) {
        if (t.params.personalTarget == null && Number(t.params.target) === 65 && t.params.useDefaultTarget === undefined) {
          t.params.useDefaultTarget = false;
        }
        if (t.params.personalTarget != null && t.params.goalUnit !== 'kg' && t.params.unit === 'lb') {
          t.params.personalTarget = Math.round(Number(t.params.personalTarget) * 0.45359237 * 10000) / 10000;
        }
        if (t.params.personalTarget != null) t.params.goalUnit = 'kg';
        t.params.weightGoalMigrated = true;
        changed = true;
      }
      Object.keys(d).forEach(function (k) {
        if (t.params[k] === undefined) {
          t.params[k] = Array.isArray(d[k]) ? d[k].slice() : d[k];
          changed = true;
        }
      });
      var fix = FIX[t.name] || {};
      Object.keys(fix).forEach(function (k) {
        if (t.params[k] !== fix[k]) { t.params[k] = fix[k]; changed = true; }
      });
      if (t.name === '买菜' && (t.params.daily !== false || t.params.grocery !== true)) {
        /* 即使版本号已是 v13，也不允许异常参数把买菜重新变成每日清空清单。 */
        t.params.daily = false;
        t.params.grocery = true;
        changed = true;
      }
      if (!t.params.limits && TOOL_LIMITS[t.name]) {
        t.params.limits = JSON.parse(JSON.stringify(TOOL_LIMITS[t.name]));
        changed = true;
      }
    });
    return changed;
  }

  /** 旧书没有可重放的新阅读事件，锚点就是迁移时看到的当前页。 */
  function ensureReadingAnchors(s) {
    if (!s || !Array.isArray(s.tools) || !Array.isArray(s.entities)) return false;
    var bookToolIds = Object.create(null);
    s.tools.forEach(function (t) {
      if (t && t.name === '书单') bookToolIds[t.id] = true;
    });
    var changed = false;
    s.entities.forEach(function (en) {
      if (!en || !bookToolIds[en.toolId] ||
          (en.meta && en.meta.readingProgressVersion === 1 && isFinite(Number(en.meta.readingAnchor)))) return;
      var meta = Object.assign({}, en.meta || {});
      var pages = Number(meta.pagesRead);
      meta.readingAnchor = isFinite(pages) && pages > 0 ? Math.floor(pages) : 0;
      meta.readingProgressVersion = 1;
      if (en.status === 'done' && meta.autoDone !== true) meta.manualStatus = true;
      en.meta = meta;
      changed = true;
    });
    return changed;
  }

  function bookToolIds() {
    var ids = Object.create(null);
    (state.tools || []).forEach(function (t) {
      if (t && t.name === '书单') ids[t.id] = true;
    });
    return ids;
  }

  function isBookEntity(en) {
    return !!(en && en.toolId && bookToolIds()[en.toolId]);
  }

  /**
   * 新版阅读事件把“阅读量”和“当前页推进”分开：
   * - advance：本次页数计入统计，并推进当前页；
   * - reread：本次页数仍计入阅读量，但不改变当前页；
   * - readingAdjustment：只校准页码，没有 value，不计入阅读量。
   * 旧 sample 没有 readingVersion，保持旧数据语义，不参与重放。
   */
  function prepareReadingExtra(tool, kind, refId, extra, bookEntity) {
    var isReadingTool = !!(tool && tool.name === '阅读页数');
    var isBook = typeof bookEntity === 'boolean' ? bookEntity : (refId ? isBookEntity(getEntity(refId)) : false);
    if (kind === 'readingAdjustment') {
      if (!tool || tool.name !== '书单') throw new Error('页码校正只能挂在书单工具下');
      if (!refId || !isBook) throw new Error('页码校正必须关联同一书单里的具体书籍');
      if (!extra || extra.readingVersion !== 1) throw new Error('页码校正记录缺少版本标记');
      var adjustmentBook = refId ? getEntity(refId) : null;
      if (adjustmentBook && adjustmentBook.toolId !== tool.id) {
        throw new Error('页码校正必须关联同一书单里的具体书籍');
      }
      var toPage = Number(extra.toPage);
      if (extra.toPage === '' || !isFinite(toPage) || toPage < 0 || Math.floor(toPage) !== toPage) {
        throw new Error('校正后的当前页必须是不小于 0 的整数');
      }
      if (toPage > 100000) throw new Error('当前页不能超过 100000');
      return Object.assign({}, extra, { toPage: toPage, source: 'manual' });
    }
    if (extra && extra.readingVersion === 1 && !isReadingTool) {
      throw new Error('新版页数记录只能挂在阅读页数工具下');
    }
    if (!isReadingTool || kind !== 'sample' || !extra || extra.readingVersion !== 1) return extra || null;
    if (extra.value === '' || extra.value == null) throw new Error('先填本次阅读页数');
    var pages = Number(extra.value);
    if (!isFinite(pages) || pages <= 0 || pages > 2000 || Math.floor(pages) !== pages) {
      throw new Error('每次阅读页数必须是 1–2000 之间的整数');
    }
    if (refId && !isBook) throw new Error('阅读记录必须关联书单中的书籍');
    if (extra.chapter !== undefined && extra.chapter !== null && String(extra.chapter).length > 80) {
      throw new Error('章节/位置不能超过 80 字');
    }
    var hasStart = extra.startPage !== undefined && extra.startPage !== '' && extra.startPage != null;
    var hasEnd = extra.endPage !== undefined && extra.endPage !== '' && extra.endPage != null;
    if (hasStart !== hasEnd) throw new Error('起始页和结束页要一起填写，或都留空');
    if (hasStart && hasEnd) {
      var startPage = Number(extra.startPage), endPage = Number(extra.endPage);
      if (!isFinite(startPage) || !isFinite(endPage) || startPage < 0 || endPage > 100000 ||
          Math.floor(startPage) !== startPage || Math.floor(endPage) !== endPage || endPage <= startPage) {
        throw new Error('起止页应为 0–100000 的整数，且结束页大于起始页');
      }
      pages = endPage - startPage;
    }
    var mode = extra.progressMode === 'reread' ? 'reread' : 'advance';
    return Object.assign({}, extra, {
      value: pages,
      unit: '页',
      progressMode: mode,
      pageDelta: mode === 'reread' ? 0 : pages,
      toPage: hasEnd ? endPage : undefined
    });
  }

  function checkReadingEvent(tool, kind, refId, extra, bookEntity) {
    try { prepareReadingExtra(tool, kind, refId, extra, bookEntity); return null; }
    catch (err) { return err.message; }
  }

  /**
   * 按实际发生时间重放一本书的位置事件。删除、改量、改时间、改关联书后都调用，
   * 不做“旧值减回去”，因此不会因补记或乱序记录产生正负漂移。
   */
  function rebuildReadingProgress() {
    if (!state || !Array.isArray(state.entities) || !Array.isArray(state.events)) return;
    var ids = bookToolIds();
    var eventsByBook = Object.create(null);
    state.events.forEach(function (e, index) {
      if (!e || !e.refId) return;
      var isAdjustment = e.kind === 'readingAdjustment';
      var isNewReading = e.kind === 'sample' && e.extra && e.extra.readingVersion === 1;
      if (!isAdjustment && !isNewReading) return;
      if (!eventsByBook[e.refId]) eventsByBook[e.refId] = [];
      eventsByBook[e.refId].push({ event: e, index: index });
    });
    state.entities.forEach(function (book) {
      if (!book || !ids[book.toolId]) return;
      var meta = Object.assign({}, book.meta || {});
      if (meta.readingProgressVersion !== 1) {
        var current = Number(meta.pagesRead);
        meta.readingAnchor = isFinite(current) && current > 0 ? Math.floor(current) : 0;
        meta.readingProgressVersion = 1;
      }
      var page = Math.max(0, Number(meta.readingAnchor) || 0);
      var total = Math.max(0, Number(meta.pagesTotal) || 0);
      var reachedAt = null;
      var list = eventsByBook[book.id] || [];
      list.sort(function (a, b) {
        var diff = new Date(a.event.startedAt).getTime() - new Date(b.event.startedAt).getTime();
        if (diff) return diff;
        var created = String(a.event.createdAt || '').localeCompare(String(b.event.createdAt || ''));
        return created || a.index - b.index;
      });
      list.forEach(function (item) {
        var e = item.event;
        var sameDataScope = book.demo
          ? (e.demo === true && e.sessionId === book.sessionId)
          : !e.demo;
        if (!sameDataScope) return;
        if (e.kind === 'readingAdjustment') {
          page = Math.max(0, Number(e.extra && e.extra.toPage) || 0);
        } else if (e.extra.progressMode !== 'reread') {
          if (e.extra.toPage != null && isFinite(Number(e.extra.toPage))) {
            /* 有明确结束页时，它是“读到哪里”的绝对位置；重叠补记不重复累加。 */
            page = Math.max(page, Math.max(0, Number(e.extra.toPage)));
          } else {
            page += Math.max(0, Number(e.extra.pageDelta != null ? e.extra.pageDelta : e.extra.value) || 0);
          }
        }
        if (total > 0 && page >= total && !reachedAt) reachedAt = e.startedAt;
      });
      meta.pagesRead = page;
      if (total > 0 && page >= total && !meta.manualStatus) {
        if (book.status !== 'done' || meta.autoDone) {
          book.status = 'done';
          meta.autoDone = true;
          meta.doneAt = reachedAt || meta.doneAt || new Date().toISOString();
        }
      } else if (meta.autoDone && !(total > 0 && page >= total)) {
        book.status = page > 0 ? 'doing' : 'open';
        delete meta.autoDone;
        delete meta.doneAt;
      }
      book.meta = meta;
    });
  }

  /** 书单详情保存页数时，把人工修改单独记为位置事件；其他资料仍走通用校验。 */
  function saveBookProgress(id, patch) {
    var book = getEntity(id);
    if (!book || !isBookEntity(book)) throw new Error('书籍不存在');
    patch = patch || {};
    var nextTitle = patch.title === undefined ? book.title : String(patch.title).trim();
    if (!nextTitle) throw new Error('书名不能为空');
    var badTitle = checkText(nextTitle, '书名');
    if (badTitle) throw new Error(badTitle);
    var nextMeta = Object.assign({}, book.meta || {}, patch.meta || {});
    var badNumbers = checkBigNumbers(nextMeta, '这个对象的数值');
    if (badNumbers) throw new Error(badNumbers);
    var badLimits = checkMetaLimits(getTool(book.toolId), nextMeta);
    if (badLimits) throw new Error(badLimits);
    var oldPages = Math.max(0, Number(book.meta && book.meta.pagesRead) || 0);
    var newPages = nextMeta.pagesRead === '' || nextMeta.pagesRead == null
      ? oldPages : Number(nextMeta.pagesRead);
    if (!isFinite(newPages) || newPages < 0 || Math.floor(newPages) !== newPages) {
      throw new Error('已读页数必须是不小于 0 的整数');
    }
    if (newPages !== oldPages) {
      var code = book.code || (getTool(book.toolId) || {}).code || state.settings.lastCode;
      addEvent({
        code: code,
        kind: 'readingAdjustment',
        toolId: book.toolId,
        refId: book.id,
        startedAt: patch.startedAt || new Date().toISOString(),
        title: '校正《' + book.title + '》当前页：' + oldPages + ' → ' + newPages + ' 页',
        extra: { readingVersion: 1, fromPage: oldPages, toPage: newPages }
      });
    }
    var metaForEntity = Object.assign({}, nextMeta, { pagesRead: newPages });
    if (patch.status !== undefined && patch.status === book.status) metaForEntity.manualStatus = book.meta ? !!book.meta.manualStatus : false;
    if (patch.manualStatus !== undefined) metaForEntity.manualStatus = !!patch.manualStatus;
    updateEntity(id, {
      title: nextTitle,
      status: patch.status === undefined ? book.status : patch.status,
      meta: metaForEntity
    });
    rebuildReadingProgress();
    persist();
    emit('entities');
    return getEntity(id);
  }

  /** 这个编号是不是一个还活着的编码 */
  function have0(codes, code) {
    for (var i = 0; i < codes.length; i++) {
      if (codes[i].code === code && !codes[i].archived) return true;
    }
    return false;
  }

  function load() {
    var raw = null;
    try {
      raw = global.localStorage.getItem(KEY);
    } catch (e) {
      storageOK = false;
      storageError = true;
    }
    if (raw) {
      try {
        state = JSON.parse(raw);
      } catch (e) {
        state = null;
      }
    } else {
      /* 同页重置会先删当前账本键再 init；不能沿用闭包里上一份 state。 */
      state = null;
    }
    if (!state || !state.codes || !state.events) {
      state = seed();
      persist();
    }
    var verBefore = state.version || 1;
    state = migrate(state);
    var intakeChanged = ensureIntakeTools(state);
    var defaultToolsChanged = ensureMissingDefaultTools(state);
    var paramsChanged = refreshParams(state);
    var mediaHistoryChanged = ensureLegacyMediaHistory(state);
    var readingAnchorsChanged = ensureReadingAnchors(state);
    rebuildReadingProgress();
    var ledgerChanged = ensureLedger(state, true);
    if ((state.version || 1) !== verBefore || intakeChanged || defaultToolsChanged || paramsChanged || mediaHistoryChanged || readingAnchorsChanged || ledgerChanged) persist();
    state.settings = state.settings || { focusMin: 25, breakMin: 5, lastCode: '0001' };
    if (!state.settings.lastCode) state.settings.lastCode = state.codes[0] ? state.codes[0].code : '0001';
    return state;
  }

  function persist() {
    if (!storageOK) return;
    try {
      global.localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      storageOK = false;
      storageError = true;
      emit('storage-error');
    }
  }

  function emit(type) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](type); } catch (e) { if (global.console) console.error(e); }
    }
  }

  /* ---------- 编码 ---------- */

  function codes(includeArchived) {
    return state.codes
      .filter(function (c) { return includeArchived || !c.archived; })
      .sort(function (a, b) { return a.sort - b.sort; });
  }

  function getCode(code) {
    for (var i = 0; i < state.codes.length; i++) {
      if (state.codes[i].code === code) return state.codes[i];
    }
    return null;
  }

  /** 找第一个未被占用的空号，格式化成 4 位 */
  function nextCode() {
    var used = {};
    state.codes.forEach(function (c) { used[c.code] = true; });
    for (var i = 1; i <= 9999; i++) {
      var s = ('000' + i).slice(-4);
      if (!used[s]) return s;
    }
    return '9999';
  }

  function addCode(data) {
    var code = data.code || nextCode();
    if (getCode(code)) throw new Error('编码 ' + code + ' 已存在');
    var item = {
      code: code,
      label: data.label || '未命名科目',
      emoji: data.emoji || '⬤',
      color: data.color || '#A0A4B8',
      archived: false,
      sort: state.codes.length + 1
    };
    state.codes.push(item);
    persist();
    emit('codes');
    return item;
  }

  /** 注意：code 号本身不允许修改，只改展示信息。历史记录靠 code 关联，改了号历史就断。 */
  function updateCode(code, patch) {
    var c = getCode(code);
    if (!c) return null;
    if (patch.label !== undefined) c.label = patch.label;
    if (patch.emoji !== undefined) c.emoji = patch.emoji;
    if (patch.color !== undefined) c.color = patch.color;
    if (patch.archived !== undefined) c.archived = !!patch.archived;
    persist();
    emit('codes');
    return c;
  }

  /** 只归档不删除，保证历史记录永远能显示 */
  function archiveCode(code) {
    return updateCode(code, { archived: true });
  }

  function codeUsage(code) {
    var total = 0, count = 0;
    allEvents().forEach(function (e) {
      if (e.code !== code) return;
      if (!kindCounts(e.kind)) return;
      total += e.durationS;
      count++;
    });
    return { totalS: total, count: count };
  }

  /* ---------- 事件（唯一写入口） ---------- */

  /**
   * @param {Object} data
   *   code        4 位编码，必须已存在
   *   kind        'focus' | 'manual' | 模块自己 registerKind 过的值
   *   startedAt   Date 或 ISO 字符串
   *   durationS   秒，必须 > 0
   *   title       一句话内容
   *   note        备注（可选）
   *   refId       关联的实体 id（可选，待办 / 植物 / 书…）
   *   extra       模块自定义字段（可选，存 JSON）
   */
  /* ---------- 写入前的两道闸 ----------
   * 器具和输入框的区别就在这里：输入框什么都收，体温计收到 999 会拒收。
   * 这两道闸只认「这在物理上是不是一个读数」「这是不是一条记录」，
   * 不评价用词——你的私有账本里写什么，工具不管，也管不了。
   */

  /** 读数和对象里的数字，先过一道「像不像人手输的」硬上限。 */
  function checkBigNumbers(value, label) {
    if (typeof value === 'number') {
      if (!isFinite(value)) return (label || '数字') + '不是有效数字';
      if (Math.abs(value) > MAX_NUM) {
        return (label || '数字') + '里的 ' + value + ' 太大了，先确认是不是手滑';
      }
      return null;
    }
    if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) {
      var n = Number(value);
      if (isFinite(n) && Math.abs(n) > MAX_NUM) {
        return (label || '数字') + '里的 ' + value + ' 太大了，先确认是不是手滑';
      }
      return null;
    }
    if (value && typeof value === 'object') {
      for (var k in value) {
        if (!Object.prototype.hasOwnProperty.call(value, k)) continue;
        var bad = checkBigNumbers(value[k], label);
        if (bad) return bad;
      }
    }
    return null;
  }

  var FIELD_NAMES = {
    pagesRead: '已读页数', pagesTotal: '总页数', price: '价格', quantity: '数量',
    rating: '评分', year: '年份', estimate: '预计时长', cycleDays: '周期天数',
    qty: '库存', low: '低库存阈值', worn: '穿过次数', washes: '洗涤次数'
  };

  /**
   * 待办子任务是主对象 meta 内的有序数组，不另建一套实体表。
   * 最多 50 条、每条 80 字；id 只在主对象内稳定，供勾选和删除使用。
   * 历史备份里的缺失字段在这里规范化，旧待办不需要迁移。
   */
  function normalizeSubtasks(list) {
    if (list == null) return [];
    if (!Array.isArray(list)) throw new Error('子任务列表格式不正确');
    if (list.length > 50) throw new Error('每条待办最多 50 个子任务');
    return list.map(function (item, index) {
      if (typeof item === 'string') item = { title: item };
      if (!item || typeof item !== 'object') throw new Error('第 ' + (index + 1) + ' 个子任务格式不正确');
      var title = String(item.title == null ? '' : item.title).trim();
      if (!title) throw new Error('第 ' + (index + 1) + ' 个子任务没有名称');
      if (title.length > 80) throw new Error('子任务名称不能超过 80 字');
      var badTitle = checkText(title, '子任务名称');
      if (badTitle) throw new Error(badTitle);
      return {
        id: String(item.id || ('s_' + Date.now().toString(36) + '_' + index)),
        title: title,
        done: !!(item.done || item.status === 'done'),
        doneAt: item.doneAt || null
      };
    });
  }

  function subtaskProgress(entityOrList) {
    var list = Array.isArray(entityOrList) ? entityOrList : ((entityOrList && entityOrList.meta && entityOrList.meta.subtasks) || []);
    var done = 0;
    list.forEach(function (x) { if (x && (x.done || x.status === 'done')) done++; });
    return { total: list.length, done: done, left: list.length - done, pct: list.length ? Math.round(done / list.length * 100) : 0 };
  }

  /** 影单的文本资料也走统一写入口，避免表单之外的备份导入绕过长度和内容检查。 */
  function checkMediaMeta(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
    var textFields = [
      ['type', '影视类型', 20], ['genre', '流派', 40], ['note', '短评', 200],
      ['review', '长评', 10000], ['watchLocation', '观看地点', 40],
      ['companions', '同行人', 80]
    ];
    for (var i = 0; i < textFields.length; i++) {
      var key = textFields[i][0], label = textFields[i][1], max = textFields[i][2];
      var value = meta[key];
      if (value === undefined || value === null || value === '') continue;
      if (typeof value !== 'string') return '影单的' + label + '格式不正确';
      if (value.length > max) return '影单的' + label + '不能超过 ' + max + ' 字';
      if (key !== 'review') {
        var bad = checkText(value, label);
        if (bad) return bad;
      }
    }
    if (meta.tags !== undefined) {
      /* 新界面写数组；旧档案可能是逗号/空格分隔的字符串，状态更新不能因此失败。 */
      if (typeof meta.tags === 'string') {
        if (meta.tags.length > 200) return '影单标签不能超过 200 字';
        return checkText(meta.tags, '标签');
      }
      if (!Array.isArray(meta.tags)) return '影单标签格式不正确';
      if (meta.tags.length > 12) return '一部影视最多 12 个标签';
      for (var j = 0; j < meta.tags.length; j++) {
        var tag = meta.tags[j];
        if (typeof tag !== 'string' || !tag.trim()) return '影单标签不能为空';
        if (tag.length > 16) return '每个影单标签不能超过 16 字';
        var badTag = checkText(tag, '标签');
        if (badTag) return badTag;
      }
    }
    return null;
  }

  function checkMetaLimits(tool, meta) {
    if (!tool || !meta) return null;
    if (tool.name === '待办' && meta.subtasks !== undefined) normalizeSubtasks(meta.subtasks);
    if (tool.name === '影单') {
      var mediaProblem = checkMediaMeta(meta);
      if (mediaProblem) return mediaProblem;
    }
    var limits = (tool.params && tool.params.limits) || TOOL_LIMITS[tool.name];
    if (!limits) return null;
    for (var k in limits) {
      if (!Object.prototype.hasOwnProperty.call(limits, k)) continue;
      var raw = meta[k];
      if (raw === undefined || raw === null || raw === '') continue;
      var n = Number(raw);
      if (!isFinite(n)) continue;
      var r = limits[k];
      if (n < r[0] || n > r[1]) {
        return '「' + tool.name + '」里的' + (FIELD_NAMES[k] || k) + '超出范围 ' + r[0] + '–' + r[1];
      }
    }
    return null;
  }

  /** 工具参数（目标、步长、关注区间）也走同一套字段上限。 */
  function checkToolParams(params, toolName) {
    if (!params) return null;
    var ranges = {
      target: [0, 1000000], personalTarget: [0, 1000000], step: [0.01, 100000], low: [0, 1000000], high: [0, 1000000],
      judgeLow: [0, 1000000], judgeHigh: [0, 1000000],
      cycleDays: [1, 3650], work: [0, 180], rest: [0, 60], longRest: [0, 120],
      /* 咖啡/饮料：容量、半衰期、每日参考线。缺省的键不校验，老档案照常打开。 */
      defaultVolumeMl: [1, 1500], caffeineHalfLifeH: [2, 8], halfLifeH: [2, 8],
      dailyLimitMg: [200, 600], sugarLimitG: [0, 200], idealSugarG: [0, 100],
      sodiumLimitMg: [0, 10000]
    };
    if (toolName !== '咖啡') {
      delete ranges.caffeineHalfLifeH;
      delete ranges.halfLifeH;
      delete ranges.dailyLimitMg;
    }
    for (var k in ranges) {
      if (params[k] === undefined || params[k] === null || params[k] === '') continue;
      var n = Number(params[k]);
      if (!isFinite(n)) return '设置里的 ' + k + ' 不是有效数字';
      if (n < ranges[k][0] || n > ranges[k][1]) {
        return '设置里的 ' + k + ' 超出范围 ' + ranges[k][0] + '–' + ranges[k][1];
      }
    }
    if (params.low !== undefined && params.high !== undefined &&
        Number(params.low) > Number(params.high)) {
      return '关注下限不能高于上限';
    }
    if (params.judgeLow !== undefined && params.judgeLow !== null && params.judgeLow !== '' &&
        params.judgeHigh !== undefined && params.judgeHigh !== null && params.judgeHigh !== '' &&
        Number(params.judgeLow) > Number(params.judgeHigh)) {
      return '自定义关注下限不能高于上限';
    }
    /* 提醒参数（喝水这类目标型工具）：开始/结束是 0–23 点，间隔 30–240 分钟。
       上下限放在这里，任何写入路径都绕不过去；缺省的键不校验，老档案照常打开。 */
    var remind = params.remind;
    if (remind && typeof remind === 'object') {
      var remindRanges = { from: [0, 23], to: [0, 23], every: [30, 240] };
      var remindNames = { from: '提醒开始时间', to: '提醒结束时间', every: '提醒间隔' };
      for (var rk in remindRanges) {
        if (remind[rk] === undefined || remind[rk] === null || remind[rk] === '') continue;
        var rn = Number(remind[rk]);
        if (!isFinite(rn)) return remindNames[rk] + '不是有效数字';
        if (rn < remindRanges[rk][0] || rn > remindRanges[rk][1]) {
          return remindNames[rk] + '超出范围 ' + remindRanges[rk][0] + '–' +
            remindRanges[rk][1] + (rk === 'every' ? ' 分钟' : ' 点');
        }
      }
      if (remind.from !== undefined && remind.from !== null && remind.from !== '' &&
          remind.to !== undefined && remind.to !== null && remind.to !== '' &&
          Number(remind.from) >= Number(remind.to)) {
        return '提醒开始时间要早于结束时间';
      }
    }
    var sleepRemind = params.sleepRemind;
    if (sleepRemind && typeof sleepRemind === 'object') {
      if (sleepRemind.evening !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(sleepRemind.evening))) {
        return '睡前提醒时间格式应为 HH:MM';
      }
      if (sleepRemind.morning !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(sleepRemind.morning))) {
        return '睡眠补记提醒时间格式应为 HH:MM';
      }
    }
    if (params.ageBand !== undefined && ['auto', 'under18', 'adult', 'older'].indexOf(params.ageBand) < 0) {
      return '睡眠年龄参考档不合法';
    }
    if (toolName === '体重') {
      if (params.unit !== undefined && ['kg', 'lb'].indexOf(params.unit) < 0) return '体重单位只能是 kg 或 lb';
      if (params.range !== undefined && ['1m', '3m', '6m', '1y', 'all'].indexOf(params.range) < 0) return '体重趋势范围不合法';
      if (params.goalUnit !== undefined && params.goalUnit !== 'kg') return '体重目标必须统一按 kg 保存';
      if (params.maintainToleranceKg !== undefined && params.maintainToleranceKg !== null) {
        var tolerance = Number(params.maintainToleranceKg);
        if (!isFinite(tolerance) || tolerance < 0 || tolerance > 20) return '体重保持区间需在 0–20 kg 之间';
      }
      ['personalTarget', 'target'].forEach(function (key) {
        if (params[key] === undefined || params[key] === null || params[key] === '') return;
        var n = Number(params[key]);
        if (!isFinite(n) || n < 2 || n > 400) return '体重目标需在 2–400 kg 之间';
      });
    }
    if (toolName === '心情' && App.Mood && App.Mood.validateTags) {
      var customFields = { customEmotions: '自定义情绪标签', customFactors: '自定义影响因素' };
      for (var customKey in customFields) {
        if (params[customKey] === undefined) continue;
        if (!Array.isArray(params[customKey])) return customFields[customKey] + '必须是数组';
        var moodTagProblem = App.Mood.validateTags(params[customKey], customFields[customKey]);
        if (moodTagProblem) return moodTagProblem;
      }
    }
    return null;
  }

  function checkSettings(patch) {
    if (!patch) return null;
    var ranges = { focusMin: [1, 180], breakMin: [0, 60] };
    for (var k in ranges) {
      if (patch[k] === undefined || patch[k] === null || patch[k] === '') continue;
      var n = Number(patch[k]);
      if (!isFinite(n)) return '设置里的 ' + k + ' 不是有效数字';
      if (n < ranges[k][0] || n > ranges[k][1]) {
        return '设置里的 ' + k + ' 超出范围 ' + ranges[k][0] + '–' + ranges[k][1];
      }
    }
    return null;
  }

  /** 咖啡/饮料快照的字段级校验；备份导入也走这里，不能绕过容量与营养上限。 */
  function checkIntakeNumbers(tool, extra) {
    if (!extra || typeof extra !== 'object') return null;
    var isIntake = !!(tool && tool.params && tool.params.mode === 'intake');
    if (!isIntake && extra.schema !== 'intake-v1') return null;
    function range(value, min, max, label) {
      if (value === undefined || value === null || value === '') return null;
      var n = Number(value);
      if (!isFinite(n) || n < min || n > max) return label + '需在 ' + min + '–' + max + ' 之间';
      return null;
    }
    var bad = range(extra.volumeMl, 1, 1500, '容量');
    if (bad) return bad;
    var p = extra.per100 || {};
    bad = range(p.sugarG, 0, 100, '每 100ml 糖') ||
      range(p.sodiumMg, 0, 5000, '每 100ml 钠') ||
      range(p.energyKcal, 0, 1000, '每 100ml 能量');
    if (bad) return bad;
    if (extra.basis === '100ml') return range(p.caffeineMg, 0, 100, '每 100ml 咖啡因');
    return range(extra.caffeineMg, 0, 1000, '每份咖啡因');
  }

  /** 单条事件的硬线：时长不超过 24 小时，活动分钟数不超过一天，读数不超过 MAX_NUM。 */
  function checkEventNumbers(dur, extra, tool, kind) {
    if (kind === 'medication' && (!tool || tool.name !== '体温')) return '用药记录只能挂在体温工具下';
    if (kind === 'medication' && Number(dur) !== 0) return '用药记录不计算投入时长';
    if (kind === 'groceryStatus') {
      if (!tool || tool.name !== '买菜') return '采购状态只能挂在买菜工具下';
      if (Number(dur) !== 0) return '采购状态不计算专注时长';
      if (!extra || ['open', 'deferred', 'cancelled', 'done'].indexOf(extra.to) < 0) return '采购目标状态不合法';
    }
    if (kind === 'purchase') {
      if (!tool || tool.name !== '买菜') return '采购记录只能挂在买菜工具下';
      if (Number(dur) !== 0) return '采购记录不计算专注时长';
      extra = extra || {};
      var quantity = Number(extra.quantity);
      var unitPrice = Number(extra.plannedUnitPrice);
      var total = Number(extra.estimatedTotal);
      if (!isFinite(quantity) || quantity < 1 || quantity > 100000) return '采购数量需在 1–100000 之间';
      if (!isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000) return '计划单价需在 0–1000000 之间';
      if (!isFinite(total) || total < 0 || total > 100000000000) return '采购估价超出合理范围';
    }
    if (Number(dur) > MAX_DURATION_S) return '单条记录不能超过 24 小时';
    if (extra && extra.durationMin !== undefined && extra.durationMin !== null && extra.durationMin !== '') {
      var mins = Number(extra.durationMin);
      if (!isFinite(mins) || mins < 0 || mins > 1440) {
        return '活动时长需在 0–1440 分钟之间';
      }
    }
    if (extra && extra.value !== undefined) {
      var v = Number(extra.value);
      if (!isFinite(v)) return '这不是一个数';
      if (Math.abs(v) > MAX_NUM) return '这个数字太大了，先确认是不是手滑';
    }
    if (tool && tool.name === '睡眠' && App.Sleep && App.Sleep.validateExtra) {
      try { App.Sleep.validateExtra(extra); }
      catch (sleepError) { return sleepError.message; }
    }
    var intakeProblem = checkIntakeNumbers(tool, extra);
    if (intakeProblem) return intakeProblem;
    if (tool && tool.name === '体温' && App.Temperature && App.Temperature.validateRecord) {
      var temperatureProblem = App.Temperature.validateRecord(tool, kind || 'sample', extra);
      if (temperatureProblem) return temperatureProblem;
    }
    if (tool && tool.name === '体重' && App.Weight && App.Weight.validateRecord) {
      var weightProblem = App.Weight.validateRecord(tool, kind || 'sample', extra);
      if (weightProblem) return weightProblem;
    }
    if (tool && tool.name === '心情' && App.Mood && App.Mood.validateRecord) {
      var moodProblem = App.Mood.validateRecord(tool, kind || 'sample', extra);
      if (moodProblem) return moodProblem;
    }
    return checkBigNumbers(extra, '这条记录');
  }

  /** 读数过不过得了器具的量程。返回 null 表示通过，否则返回给用户的原话。 */
  function checkValue(tool, value) {
    if (!tool) return null;
    var p = tool.params || {};
    var b = p.bounds;
    if (!b) return null;
    var v = Number(value);
    if (!isFinite(v)) return '这不是一个数';
    /* 体重的 bounds 固定为 kg；lb 输入先换算，不能拿 2–400 直接卡磅数。 */
    var comparable = tool.name === '体重' && App.Weight && p.unit === 'lb'
      ? App.Weight.toKg(v, 'lb') : v;
    if (comparable == null || comparable < Number(b[0]) || comparable > Number(b[1])) {
      var shown = tool.name === '体重' && p.unit === 'lb'
        ? Math.round(Number(b[0]) * 2.2046226218 * 10) / 10 + '–' +
          Math.round(Number(b[1]) * 2.2046226218 * 10) / 10
        : b[0] + '–' + b[1];
      return tool.name + '只量 ' + shown + (p.unit || '') +
        '，' + v + ' 不在这个范围。多半是手滑了？';
    }
    return null;
  }

  /**
   * 某个自然日内、某件器具已经记下的累计值。
   * 刻意用 allEvents 而不是 statEvents：日上限是生理/物理上限，
   * 结档只是账本的归档动作，不能把「今天已经喝了多少」清零。
   * excludeId 用于编辑场景：改一条记录时先把它自己的旧值剔掉再校验。
   */
  function sumInRange(tool, from, to, excludeId) {
    var sum = 0;
    allEvents().forEach(function (e) {
      if (e.toolId !== tool.id) return;
      if (excludeId && e.id === excludeId) return;
      var t = new Date(e.startedAt);
      if (t < from || t >= to) return;
      if (e.extra && typeof e.extra.value === 'number' && isFinite(e.extra.value)) sum += e.extra.value;
    });
    return Math.round(sum * 100) / 100;
  }

  /**
   * 当日累计上限。和 checkValue 的「单次量程」是两回事：
   * 喝水单次 +1 合法，但连点 231 次就不合法——这是累加工具特有的问题。
   * 按记录自己的日期算，补记昨天不会算进今天；结档不重置。
   */
  function checkDay(tool, value, at, excludeId) {
    if (!tool) return null;
    var ledger = writeProblem();
    if (ledger) return ledger;
    var p = tool.params || {};
    if (p.dayMax == null) return null;
    var d = at instanceof Date ? at : new Date(at || Date.now());
    var a = new Date(d); a.setHours(0, 0, 0, 0);
    var b = new Date(a); b.setDate(b.getDate() + 1);
    var sum = sumInRange(tool, a, b, excludeId);
    var next = Math.round((sum + Number(value)) * 100) / 100;
    if (next > Number(p.dayMax)) {
      return tool.name + '按自然日最多 ' + p.dayMax + (p.unit || '') +
        '，这一天已记 ' + sum + '，再加 ' + value + ' 会到 ' + next + '。' +
        (p.maxWhy || '这个量已经超出一天的合理范围，先确认是不是记错了。');
    }
    return null;
  }

  /**
   * 每小时累计上限。日上限管总量，小时上限管「短时间猛灌」——
   * 喝水的风险恰恰在一小时之内，日上限拦不住这件事。
   */
  function checkHour(tool, value, at, excludeId) {
    if (!tool) return null;
    var p = tool.params || {};
    if (p.hourMax == null) return null;
    var d = at instanceof Date ? at : new Date(at || Date.now());
    var a = new Date(d); a.setMinutes(0, 0, 0);
    var b = new Date(a); b.setHours(b.getHours() + 1);
    var sum = sumInRange(tool, a, b, excludeId);
    var next = Math.round((sum + Number(value)) * 100) / 100;
    if (next > Number(p.hourMax)) {
      return tool.name + '这一小时最多 ' + p.hourMax + (p.unit || '') +
        '，当前小时已记 ' + sum + '，再加 ' + value + ' 会到 ' + next + '。' +
        (p.hourWhy || '短时间集中记录这个量不合理，分散到下一小时再记。');
    }
    return null;
  }

  /**
   * 明显不是记录的内容：只有符号、一个字刷屏、长到不像手打、或一串骂人的话。
   * 前三条是「形态」，第四条是用户明确要求的「内容边界」——
   * 不是替用户审查措辞，是工具不收与自己无关的东西：
   * 把骂人的话写成菜名，买菜清单不该收。只挡最露骨的侮辱，日常吐槽照收。
   */
  var INSULT = ['傻逼', '煞笔', '沙比', '傻叉', '狗东西', '去死', '滚蛋', '妈的', '尼玛', '草泥马'];
  function checkText(text, field) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return null; /* 空值由各调用方自己决定怎么处理 */
    if (s.length > 200) return (field || '内容') + '太长了（超过 200 字），这不是一条随手记';
    /* 把 Emoji、标点、空白都剔掉，还剩字符才算写了东西 */
    if (!/[\u3400-\u9FFF\u3040-\u30FFa-zA-Z0-9]/.test(s)) return '写的全是符号，看不出记了什么';
    var first = s.charAt(0);
    var repeat = 0;
    for (var i = 0; i < s.length; i++) if (s.charAt(i) === first) repeat++;
    if (repeat === s.length && s.length >= 5) return '同一个字刷了一屏，这不是一条记录';
    for (var j = 0; j < INSULT.length; j++) {
      if (s.indexOf(INSULT[j]) >= 0) {
        return '这话不像能记进' + (field || '记录') + '里的，换个说法';
      }
    }
    return null;
  }

  function checkWatchDate(start) {
    if (!start || isNaN(start.getTime())) return '观看日期不合法';
    if (start.getFullYear() < 1888) return '观看年份不能早于 1888 年';
    if (dayKey(start) > dayKey(new Date())) return '观看日期不能晚于今天';
    return null;
  }

  /**
   * 实际发生时间的通用闸口。只有显式声明 pastOnly 的工具启用，
   * 避免影响饮食计划、历史测试等允许未来时间的既有场景。
   * 不允许未来时间；界面精确到分钟，由调用方将当前分钟对齐后再提交。
   */
  function checkOccurredAt(tool, start) {
    if (!tool || (!(tool.params || {}).pastOnly && tool.name !== '体温' && tool.name !== '体重')) return null;
    if (!start || isNaN(start.getTime())) return '发生时间不合法，请重新选择';
    if (start.getFullYear() < 1900) return '发生年份不能早于 1900 年';
    if (start.getTime() > Date.now()) return '发生时间不能晚于现在；请检查日期和时间';
    return null;
  }

  /* 恢复身份只能由 restoreEventSnapshot 内部传入，公开 addEvent 不接受
     第二参数，也不允许调用方覆盖 ID、createdAt 或日档字段。 */
  function addEvent(data) {
    return insertEvent(data, null);
  }

  function restoreEventSnapshot(data, snapshot) {
    return insertEvent(data, snapshot);
  }

  function insertEvent(data, restoreSnapshot) {
    rollDayIfNeeded();
    ensureWritable();
    if (!data || !data.code) throw new Error('记录必须绑定一个编码');
    if (!getCode(data.code)) throw new Error('编码 ' + data.code + ' 不存在');
    var kind = data.kind || 'manual';
    var dur = Math.round(Number(data.durationS) || 0);
    if (dur < 0) throw new Error('时长不能为负');
    if (dur > MAX_DURATION_S) throw new Error('单条记录不能超过 24 小时');
    /* 只有「算时间投入」的 kind 才强制要求时长；读数、勾选、浇水都没有时长 */
    if (kindCounts(kind) && dur <= 0) throw new Error('这条记录需要大于 0 的时长');
    var start = data.startedAt instanceof Date ? data.startedAt : new Date(data.startedAt || Date.now());
    if (isNaN(start.getTime())) {
      if (kind === 'watch' && data.startedAt) throw new Error('观看日期不合法');
      var invalidTimeTool = data.toolId ? getTool(data.toolId) : null;
      if (invalidTimeTool && ((invalidTimeTool.params || {}).pastOnly || invalidTimeTool.name === '体温' || invalidTimeTool.name === '体重')) {
        throw new Error('发生时间不合法，请重新选择');
      }
      start = new Date();
    }
    var refId = data.refId || null;
    if (refId && !getEntity(refId)) throw new Error('关联对象 ' + refId + ' 不存在');
    var toolId = data.toolId || null;
    var writingTool = toolId ? getTool(toolId) : null;
    if (toolId && !writingTool) throw new Error('工具 ' + toolId + ' 不存在');
    if (kind === 'watch') {
      if (!writingTool || writingTool.name !== '影单') throw new Error('观看记录只能挂在影单工具下');
      if (!refId) throw new Error('观看记录必须关联具体影视条目');
      if (getEntity(refId).toolId !== writingTool.id) throw new Error('观看记录必须关联同一影单里的条目');
      var badWatchDate = checkWatchDate(start);
      if (badWatchDate) throw new Error(badWatchDate);
    }
    if (kind === 'purchase' || kind === 'groceryStatus') {
      if (!writingTool || writingTool.name !== '买菜') throw new Error('采购记录只能挂在买菜工具下');
      if (!refId || !getEntity(refId) || getEntity(refId).toolId !== writingTool.id) {
        throw new Error('采购记录必须关联同一买菜清单里的条目');
      }
    }
    var badOccurredAt = checkOccurredAt(writingTool, start);
    if (badOccurredAt) throw new Error(badOccurredAt);
    var eventExtra;
    try { eventExtra = prepareReadingExtra(writingTool, kind, refId, data.extra); }
    catch (readingError) { throw new Error(readingError.message); }

    data.extra = eventExtra;
    /* 闸一：读数必须在器具量程内。所有写入路径都走这里，没有第二条路。 */
    if (data.extra && data.extra.value !== undefined) {
      var bad = checkValue(writingTool, data.extra.value);
      if (bad) throw new Error(bad);
      var badDay = checkDay(writingTool, data.extra.value, start);
      if (badDay) throw new Error(badDay);
      var badHour = checkHour(writingTool, data.extra.value, start);
      if (badHour) throw new Error(badHour);
    }
    var badNum = checkEventNumbers(dur, data.extra, writingTool, kind);
    if (badNum) throw new Error(badNum);
    /* 闸二：明显不是记录的内容 */
    var badTitle = checkText(data.title, '标题');
    if (badTitle) throw new Error(badTitle);
    var badNote = checkText(data.note, '备注');
    if (badNote) throw new Error(badNote);

    var b = openBatch();
    var item = {
      id: uid('e'),
      code: data.code,
      kind: kind,
      toolId: toolId,
      refId: refId,
      startedAt: start.toISOString(),
      durationS: dur,
      title: (data.title || '').trim() || '未填写内容',
      note: (data.note || '').trim(),
      extra: eventExtra || null,
      createdAt: new Date().toISOString(),
      /* 数据节奏标签：演示模式换 sessionId 就等于换新账；
         正式模式用 dayKey + batch 认领当天第几档，结档只盖 closedAt。
         dayKey 是「写进哪一档」，不是「事情发生在哪一天」——
         补记昨天的事也记在今天这一档里，否则跨天盖章会漏掉它。 */
      demo: isSession(),
      sessionId: state.settings.sessionId || null,
      dayKey: b.day,
      batch: b.batch,
      closedAt: null
    };
    if (restoreSnapshot && typeof restoreSnapshot === 'object') {
      /* 仅 restoreDeletedEvent 的本次调用传入。保留完整原事件字段，
         避免以后新增审计字段时再次漏恢复；校验仍在上面统一执行。 */
      for (var restoreKey in restoreSnapshot) {
        if (Object.prototype.hasOwnProperty.call(restoreSnapshot, restoreKey)) {
          item[restoreKey] = restoreSnapshot[restoreKey];
        }
      }
    }
    state.events.push(item);
    if (kind === 'sample' && item.extra && item.extra.readingVersion === 1 && item.refId) {
      var activeBook = getEntity(item.refId);
      if (activeBook && item.extra.progressMode !== 'reread' && activeBook.status !== 'done') {
        var readingMeta = Object.assign({}, activeBook.meta || {}, { manualStatus: false });
        activeBook.meta = readingMeta;
        if (activeBook.status === 'open') activeBook.status = 'doing';
      }
    }
    rebuildReadingProgress();
    state.settings.lastCode = data.code;
    persist();
    emit('events');
    emit('entities');
    return item;
  }

  /* 删除恢复只保存在当前页面会话的内存里，不进备份、不跨刷新。
     token 指向删除时的可信快照，调用方不能直接塞一个自定义事件来恢复。 */
  var deletedEventSnapshots = Object.create(null);
  var deletedEventTokens = [];

  function removeEvent(id) {
    ensureWritable();
    var matches = (state.events || []).filter(function (e) { return e.id === id; });
    if (matches.length > 1) throw new Error('发现重复记录 ID，为避免一次删除多条，已停止操作；请先导出备份并检查数据');
    var target = matches[0] || null;
    if (!target) return null;
    if (target.kind === 'purchase' && target.refId) {
      var purchaseEntity = getEntity(target.refId);
      if (purchaseEntity && purchaseEntity.meta && purchaseEntity.meta.purchaseEventId === target.id) {
        throw new Error('这笔采购正绑定当前已买状态，请回到买菜清单使用「撤销本次」，不要直接删除时间线记录');
      }
    }
    var snapshot = JSON.parse(JSON.stringify(target));
    var publicSnapshot = JSON.parse(JSON.stringify(target));
    state.events = state.events.filter(function (e) { return e.id !== id; });
    rebuildReadingProgress();
    var token = uid('undo');
    deletedEventSnapshots[token] = snapshot;
    deletedEventTokens.push(token);
    while (deletedEventTokens.length > 20) {
      var oldToken = deletedEventTokens.shift();
      delete deletedEventSnapshots[oldToken];
    }
    persist();
    emit('events');
    emit('entities');
    return { undoToken: token, event: publicSnapshot };
  }

  /** 撤销本次会话内的一次删除；重复使用同一 token 不会产生重复 ID。 */
  function restoreDeletedEvent(token) {
    ensureWritable();
    var snapshot = deletedEventSnapshots[token];
    if (!snapshot) throw new Error('这条记录的撤销快照已失效；刷新页面后不能再撤销删除');
    if ((state.events || []).some(function (e) { return e.id === snapshot.id; })) {
      throw new Error('原记录 ID 已存在，不能重复恢复');
    }
    /* 走完整 addEvent 校验，再用快照覆盖新事件的身份和档位字段。
       若恢复时撞上后续记录造成的上限，addEvent 会拒绝，原快照仍保留。 */
    var restored = restoreEventSnapshot({
      code: snapshot.code,
      kind: snapshot.kind,
      toolId: snapshot.toolId,
      refId: snapshot.refId,
      startedAt: snapshot.startedAt,
      durationS: snapshot.durationS,
      title: snapshot.title,
      note: snapshot.note,
      extra: snapshot.extra
    }, snapshot);
    rebuildReadingProgress();
    persist();
    emit('entities');
    delete deletedEventSnapshots[token];
    deletedEventTokens = deletedEventTokens.filter(function (x) { return x !== token; });
    return restored;
  }

  /**
   * 改一条已有记录。id / createdAt 不可改，其余字段走与 addEvent 相同的校验。
   * 以前改记录只能删了重建，会丢掉原始时间，这个函数补的就是这个洞。
   */
  function updateEvent(id, patch) {
    ensureWritable();
    var target = null;
    for (var i = 0; i < state.events.length; i++) {
      if (state.events[i].id === id) { target = state.events[i]; break; }
    }
    if (!target) throw new Error('记录不存在');
    patch = patch || {};

    /* 先在副本上合并，再过与 addEvent 完全相同的三道闸。
       以前这里直接 target.extra = patch.extra，改记录就能绕过量程和日上限。 */
    var next = {};
    for (var key in target) next[key] = target[key];

    if (patch.code !== undefined) {
      if (!getCode(patch.code)) throw new Error('编码 ' + patch.code + ' 不存在');
      next.code = patch.code;
    }
    if (patch.kind !== undefined) next.kind = patch.kind || 'manual';
    if (patch.toolId !== undefined) {
      if (patch.toolId && !getTool(patch.toolId)) throw new Error('工具不存在');
      next.toolId = patch.toolId || null;
    }
    if (patch.refId !== undefined) {
      if (patch.refId && !getEntity(patch.refId)) throw new Error('关联对象不存在');
      next.refId = patch.refId || null;
    }
    if (patch.startedAt !== undefined) {
      var s = patch.startedAt instanceof Date ? patch.startedAt : new Date(patch.startedAt);
      var editTimeTool = getTool(next.toolId);
      if (isNaN(s.getTime()) && editTimeTool && ((editTimeTool.params || {}).pastOnly || editTimeTool.name === '体温')) {
        throw new Error('发生时间不合法，请重新选择');
      }
      if (!isNaN(s.getTime())) next.startedAt = s.toISOString();
    }
    if (patch.durationS !== undefined) {
      var d = Math.round(Number(patch.durationS) || 0);
      if (d < 0) throw new Error('时长不能为负');
      next.durationS = d;
    }
    if (kindCounts(next.kind) && next.durationS <= 0) throw new Error('这条记录需要大于 0 的时长');
    if (patch.title !== undefined) next.title = (patch.title || '').trim() || '未填写内容';
    if (patch.note !== undefined) next.note = (patch.note || '').trim();
    if (patch.extra !== undefined) next.extra = patch.extra || null;

    if (next.kind === 'watch') {
      var watchTool = getTool(next.toolId);
      var watchEntity = next.refId ? getEntity(next.refId) : null;
      if (!watchTool || watchTool.name !== '影单' || !watchEntity || watchEntity.toolId !== watchTool.id) {
        throw new Error('观看记录必须关联同一影单中的具体条目');
      }
      var badEditedWatchDate = checkWatchDate(new Date(next.startedAt));
      if (badEditedWatchDate) throw new Error(badEditedWatchDate);
    }
    var badEditedOccurredAt = checkOccurredAt(getTool(next.toolId), new Date(next.startedAt));
    if (badEditedOccurredAt) throw new Error(badEditedOccurredAt);
    var badEditedReading = checkReadingEvent(getTool(next.toolId), next.kind, next.refId, next.extra);
    if (badEditedReading) throw new Error(badEditedReading);
    if (next.extra && next.extra.readingVersion === 1 && next.kind === 'sample') {
      next.extra = prepareReadingExtra(getTool(next.toolId), next.kind, next.refId, next.extra);
    }
    var badNum = checkEventNumbers(next.durationS, next.extra, getTool(next.toolId), next.kind);
    if (badNum) throw new Error(badNum);

    /* 三道闸：单次量程、自然日上限、小时上限；日/时校验先剔除本条旧值 */
    if (next.extra && next.extra.value !== undefined) {
      var wt = getTool(next.toolId);
      var bad = checkValue(wt, next.extra.value);
      if (bad) throw new Error(bad);
      var badDay = checkDay(wt, next.extra.value, new Date(next.startedAt), id);
      if (badDay) throw new Error(badDay);
      var badHour = checkHour(wt, next.extra.value, new Date(next.startedAt), id);
      if (badHour) throw new Error(badHour);
    }
    var badTitle = checkText(next.title, '标题');
    if (badTitle) throw new Error(badTitle);
    var badNote = checkText(next.note, '备注');
    if (badNote) throw new Error(badNote);

    for (var k in next) target[k] = next[k];
    rebuildReadingProgress();
    persist();
    emit('events');
    emit('entities');
    return target;
  }

  /** 时间相同时，后写入的排前面；快捷记录连点也不会把最新一条埋到下面。 */
  function newestFirst(a, b) {
    var byStart = new Date(b.startedAt) - new Date(a.startedAt);
    if (byStart) return byStart;
    var byCreated = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    if (byCreated) return byCreated;
    return state.events.indexOf(b) - state.events.indexOf(a);
  }

  function queryEvents(opts) {
    opts = opts || {};
    var from = opts.from ? new Date(opts.from).getTime() : -Infinity;
    var to = opts.to ? new Date(opts.to).getTime() : Infinity;
    var list = allEvents().filter(function (e) {
      if (opts.code && e.code !== opts.code) return false;
      if (opts.kind && e.kind !== opts.kind) return false;
      if (opts.refId && e.refId !== opts.refId) return false;
      if (opts.toolId && e.toolId !== opts.toolId) return false;
      var t = new Date(e.startedAt).getTime();
      return t >= from && t <= to;
    });
    list.sort(newestFirst);
    return list;
  }

  /** 工作区口径的查询。结档后这里查不到旧档的数据——这就是「恢复初始状态」。 */
  function queryLive(opts) {
    opts = opts || {};
    var from = opts.from ? new Date(opts.from).getTime() : -Infinity;
    var to = opts.to ? new Date(opts.to).getTime() : Infinity;
    var list = liveEvents().filter(function (e) {
      if (opts.code && e.code !== opts.code) return false;
      if (opts.kind && e.kind !== opts.kind) return false;
      if (opts.refId && e.refId !== opts.refId) return false;
      if (opts.toolId && e.toolId !== opts.toolId) return false;
      var t = new Date(e.startedAt).getTime();
      return t >= from && t <= to;
    });
    list.sort(newestFirst);
    return list;
  }

  /* ---------- 实体（待办 / 植物 / 鱼缸 / 书…） ---------- */

  /**
   * 实体 = 有生命周期、会被反复引用的东西。
   *
   * 关键区分：
   *   - 实体自己不产生时间，时间来自挂在它身上的 events（refId 指向它）
   *   - 实体里不许存汇总数字（比如「累计投入 3h」），必须实时从 events 聚合，
   *     否则一条记录改了，实体上的数字就变成假账
   *
   * 待办、养护、读书，全都用这一张表。这就是「加模块不改底层」的支点。
   */
  function entities(kindName, includeArchived) {
    return liveEntities()
      .filter(function (en) {
        if (!includeArchived && en.archived) return false;
        if (kindName && en.kind !== kindName) return false;
        return true;
      })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  }

  /** 某个工具下的全部对象（清单的条目、台账的花盆…） */
  function entitiesByTool(toolId, includeArchived) {
    return liveEntities()
      .filter(function (en) {
        if (!includeArchived && en.archived) return false;
        return en.toolId === toolId;
      })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  }

  function getEntity(id) {
    for (var i = 0; i < state.entities.length; i++) {
      if (state.entities[i].id === id) return state.entities[i];
    }
    return null;
  }

  function addEntity(data) {
    rollDayIfNeeded();
    if (!data || !data.title || !String(data.title).trim()) throw new Error('对象必须有名字');
    var badName = checkText(data.title, '名字');
    if (badName) throw new Error(badName);
    var badMeta = checkBigNumbers(data.meta, '这个对象的数值');
    if (badMeta) throw new Error(badMeta);
    var tool = data.toolId ? getTool(data.toolId) : null;
    var badLimit = checkMetaLimits(tool, data.meta);
    if (badLimit) throw new Error(badLimit);
    var meta = data.meta || {};
    if (tool && tool.name === '待办' && meta.subtasks !== undefined) {
      meta = Object.assign({}, meta, { subtasks: normalizeSubtasks(meta.subtasks) });
    }
    if (tool && tool.name === '书单') {
      var initialPage = Math.max(0, Number(meta.pagesRead) || 0);
      meta = Object.assign({}, meta, {
        pagesRead: initialPage,
        readingAnchor: meta.readingProgressVersion === 1 && isFinite(Number(meta.readingAnchor))
          ? Number(meta.readingAnchor) : initialPage,
        readingProgressVersion: 1,
        manualStatus: data.status === 'done' ? true : !!meta.manualStatus
      });
    }
    var code = data.code || null;
    if (code && !getCode(code)) throw new Error('编码 ' + code + ' 不存在');
    var b = openBatch();
    var item = {
      id: uid('n'),
      kind: data.kind || 'todo',
      toolId: data.toolId || null,
      title: String(data.title).trim(),
      code: code,
      status: data.status || 'open',
      meta: meta,
      createdAt: new Date().toISOString(),
      archived: false,
      /* 清单条目也分节奏。演示模式新建的条目，切回正式模式后不混进正式账。
         每日型清单（如待办）在结档时会被封存；买菜和长期物品不会。 */
      demo: isSession(),
      sessionId: state.settings.sessionId || null,
      dayKey: b.day,
      batch: b.batch,
      closedAt: null
    };
    state.entities.push(item);
    persist();
    emit('entities');
    return item;
  }

  function updateEntity(id, patch) {
    var en = getEntity(id);
    if (!en) throw new Error('对象不存在');
    patch = patch || {};
    if (patch.title !== undefined) {
      if (!String(patch.title).trim()) throw new Error('对象必须有名字');
      var badPatch = checkText(patch.title, '名字');
      if (badPatch) throw new Error(badPatch);
      en.title = String(patch.title).trim();
    }
    if (patch.code !== undefined) {
      if (patch.code && !getCode(patch.code)) throw new Error('编码 ' + patch.code + ' 不存在');
      en.code = patch.code || null;
    }
    var tool = en.toolId ? getTool(en.toolId) : null;
    if (patch.status !== undefined) {
      if (tool && tool.name === '书单' && patch.status !== en.status) {
        patch.meta = Object.assign({}, en.meta || {}, patch.meta || {}, { manualStatus: true });
        delete patch.meta.autoDone;
        if (patch.status !== 'done') delete patch.meta.doneAt;
      }
      en.status = patch.status;
    }
    if (patch.meta !== undefined) {
      var badMeta = checkBigNumbers(patch.meta, '这个对象的数值');
      if (badMeta) throw new Error(badMeta);
      var badLimit = checkMetaLimits(tool, patch.meta);
      if (badLimit) throw new Error(badLimit);
      var nextMeta = patch.meta || {};
      if (tool && tool.name === '书单' && en.meta && en.meta.readingProgressVersion === 1 &&
          nextMeta.readingProgressVersion !== 1) {
        nextMeta = Object.assign({}, nextMeta, {
          readingAnchor: en.meta.readingAnchor,
          readingProgressVersion: 1
        });
      }
      if (tool && tool.name === '待办' && nextMeta.subtasks !== undefined) {
        nextMeta = Object.assign({}, nextMeta, { subtasks: normalizeSubtasks(nextMeta.subtasks) });
        var progress = subtaskProgress(nextMeta.subtasks);
        nextMeta.subtaskDone = progress.done;
        nextMeta.subtaskTotal = progress.total;
      }
      en.meta = nextMeta;
    }
    if (patch.archived !== undefined) en.archived = !!patch.archived;
    persist();
    emit('entities');
    return en;
  }

  /** 停用而非删除：历史记录还要靠 id 挂在它身上 */
  function archiveEntity(id) {
    return updateEntity(id, { archived: true });
  }

  function restoreEntity(id) {
    return updateEntity(id, { archived: false });
  }

  /** 影单：记一次实际观看，并把当前条目标为看过；历史允许重看与补记。 */
  function recordMediaWatch(entityId, opts) {
    opts = opts || {};
    var en = getEntity(entityId);
    if (!en) throw new Error('影视条目不存在');
    var tool = en.toolId ? getTool(en.toolId) : null;
    if (!tool || tool.name !== '影单') throw new Error('这条对象不属于影单');
    var at = opts.startedAt instanceof Date ? new Date(opts.startedAt) : new Date(opts.startedAt || Date.now());
    if (isNaN(at.getTime())) throw new Error('观看日期不合法');
    var oldStatus = en.status || 'open';
    var oldDoneAt = en.meta && en.meta.doneAt ? en.meta.doneAt : null;
    var nextMeta = Object.assign({}, en.meta || {});
    if (oldStatus !== 'done' || !oldDoneAt) nextMeta.doneAt = at.toISOString();
    var badMeta = checkMetaLimits(tool, nextMeta);
    if (badMeta) throw new Error(badMeta);
    var hasPrevious = state.events.some(function (e) {
      return e && e.refId === en.id && (e.kind === 'watch' || e.kind === 'itemDone');
    });
    var event = addEvent({
      code: en.code || tool.code, kind: 'watch', toolId: tool.id, refId: en.id,
      durationS: 0, startedAt: at.toISOString(), title: '看过：' + en.title,
      note: opts.note || '',
      extra: {
        source: 'manual', rewatch: hasPrevious || !!opts.rewatch,
        previousStatus: oldStatus, previousDoneAt: oldDoneAt
      }
    });
    if (oldStatus !== 'done') {
      try {
        updateEntity(en.id, { status: 'done', meta: nextMeta });
      } catch (err) {
        /* 状态写入失败时撤掉刚写入的事件，避免出现“有观看记录却没看过”的半完成状态。 */
        try { removeEvent(event.id); } catch (ignore) { /* 保留原错误 */ }
        throw err;
      }
    }
    return event;
  }

  /** 只撤销最近一次观看动作；若之后又看过或手动改过状态，则拒绝覆盖新状态。 */
  function undoMediaWatch(eventId) {
    var event = null;
    for (var i = 0; i < state.events.length; i++) {
      if (state.events[i].id === eventId) { event = state.events[i]; break; }
    }
    if (!event || event.kind !== 'watch') throw new Error('观看记录不存在');
    var en = getEntity(event.refId);
    if (!en) throw new Error('影视条目不存在');
    var eventIndex = state.events.indexOf(event);
    for (var j = eventIndex + 1; j < state.events.length; j++) {
      var other = state.events[j];
      if (other.refId === event.refId && other.kind === 'watch') {
        throw new Error('之后已有新的观看记录，请在详情历史中单独删除');
      }
    }
    if (en.status !== 'done') throw new Error('条目状态已改变，不能覆盖当前状态');
    var extra = event.extra || {};
    if (!extra.previousStatus) throw new Error('这条历史没有可撤销的状态快照');
    var nextMeta = Object.assign({}, en.meta || {});
    if (extra.previousDoneAt) nextMeta.doneAt = extra.previousDoneAt;
    else delete nextMeta.doneAt;
    removeEvent(event.id);
    return updateEntity(en.id, { status: extra.previousStatus, meta: nextMeta });
  }

  /* ---------------- 买菜：持续清单与采购事实 ---------------- */

  function isGroceryEntity(en) {
    if (!en || !en.toolId) return false;
    var tool = getTool(en.toolId);
    return !!(tool && tool.name === '买菜');
  }

  function grocerySnapshot(en) {
    var meta = en.meta || {};
    var quantity = Number(meta.quantity);
    if (!isFinite(quantity) || quantity <= 0) quantity = 1;
    var unitPrice = Number(meta.price);
    if (!isFinite(unitPrice) || unitPrice < 0) unitPrice = 0;
    return {
      quantity: quantity,
      plannedUnitPrice: unitPrice,
      estimatedTotal: Math.round(quantity * unitPrice * 100) / 100,
      priceBasis: 'planned'
    };
  }

  function groceryStatusEvent(en, status, previousStatus, at) {
    return addEvent({
      code: en.code || getTool(en.toolId).code,
      kind: 'groceryStatus',
      toolId: en.toolId,
      refId: en.id,
      durationS: 0,
      startedAt: at || new Date().toISOString(),
      title: '采购状态：' + en.title,
      extra: { from: previousStatus || 'open', to: status }
    });
  }

  /**
   * 完成一次采购并绑定事件。重复点击已购条目不会再写一条 purchase。
   * 估价来自点击时的清单字段；实际成交价与采购批次留待后续版本。
   */
  function recordGroceryPurchase(entityId, opts) {
    opts = opts || {};
    var en = getEntity(entityId);
    if (!en) throw new Error('买菜条目不存在');
    if (!isGroceryEntity(en)) throw new Error('这条对象不属于买菜');
    if (en.status === 'done' && en.meta && en.meta.purchaseEventId) {
      var existing = state.events.filter(function (e) { return e.id === en.meta.purchaseEventId; })[0];
      if (existing && existing.kind === 'purchase') return existing;
    }
    var at = opts.startedAt instanceof Date ? new Date(opts.startedAt) : new Date(opts.startedAt || Date.now());
    if (isNaN(at.getTime())) throw new Error('购买时间不合法');
    var previousStatus = en.status || 'open';
    var previousDoneAt = en.meta && en.meta.doneAt ? en.meta.doneAt : null;
    var snapshot = grocerySnapshot(en);
    var event = addEvent({
      code: en.code || getTool(en.toolId).code,
      kind: 'purchase',
      toolId: en.toolId,
      refId: en.id,
      durationS: 0,
      startedAt: at.toISOString(),
      title: '已买：' + en.title,
      note: opts.note || '',
      extra: Object.assign({
        source: 'manual',
        previousStatus: previousStatus,
        previousDoneAt: previousDoneAt
      }, snapshot)
    });
    var nextMeta = Object.assign({}, en.meta || {}, {
      doneAt: at.toISOString(),
      purchasedAt: at.toISOString(),
      purchaseEventId: event.id,
      lastPurchaseAt: at.toISOString()
    });
    try {
      updateEntity(en.id, { status: 'done', meta: nextMeta });
    } catch (err) {
      try { removeEvent(event.id); } catch (ignore) { /* 保留原错误 */ }
      throw err;
    }
    return event;
  }

  /** 撤销绑定的那一次购买；若之后重新购买或状态已变，则拒绝覆盖。 */
  function undoGroceryPurchase(entityId, eventId) {
    var en = getEntity(entityId);
    if (!en || !isGroceryEntity(en)) throw new Error('买菜条目不存在');
    var meta = en.meta || {};
    var purchaseId = eventId || meta.purchaseEventId;
    if (!purchaseId || meta.purchaseEventId !== purchaseId) {
      throw new Error('这次购买不是条目当前绑定的记录，请从完整历史处理');
    }
    var event = state.events.filter(function (e) { return e.id === purchaseId; })[0];
    if (!event || event.kind !== 'purchase' || event.refId !== en.id) throw new Error('采购记录不存在或不属于这条菜');
    var laterPurchase = state.events.some(function (e) {
      return e && e.refId === en.id && e.kind === 'purchase' &&
        new Date(e.createdAt || e.startedAt).getTime() > new Date(event.createdAt || event.startedAt).getTime();
    });
    if (laterPurchase) throw new Error('之后已有新的购买记录，不能撤销旧购买');
    if (en.status !== 'done') throw new Error('条目状态已改变，不能覆盖当前状态');
    var previousStatus = (event.extra && event.extra.previousStatus) || 'open';
    if (['open', 'deferred', 'cancelled'].indexOf(previousStatus) < 0) previousStatus = 'open';
    /* 只恢复状态与购买绑定，不回滚名称、价格、数量、备注等后续编辑。 */
    var nextMeta = Object.assign({}, en.meta || {});
    delete nextMeta.purchaseEventId;
    delete nextMeta.purchasedAt;
    delete nextMeta.lastPurchaseAt;
    if (previousStatus === 'done') {
      if (event.extra && event.extra.previousDoneAt) nextMeta.doneAt = event.extra.previousDoneAt;
      else delete nextMeta.doneAt;
    } else {
      delete nextMeta.doneAt;
    }
    /* 先解绑再删：removeEvent 会拦截“仍绑定当前已买状态”的采购记录。 */
    var oldStatus = en.status;
    var oldMeta = en.meta;
    var updated = updateEntity(en.id, { status: previousStatus, meta: nextMeta });
    try {
      removeEvent(event.id);
    } catch (err) {
      updateEntity(en.id, { status: oldStatus, meta: oldMeta });
      throw err;
    }
    return updated;
  }

  /** 暂缓、不买了、重新待买；这些动作不产生 purchase。 */
  function setGroceryStatus(entityId, status, opts) {
    opts = opts || {};
    var en = getEntity(entityId);
    if (!en || !isGroceryEntity(en)) throw new Error('买菜条目不存在');
    if (['open', 'deferred', 'cancelled'].indexOf(status) < 0) throw new Error('未知的采购状态');
    var previousStatus = en.status || 'open';
    if (previousStatus === status) return en;
    var at = opts.startedAt instanceof Date ? new Date(opts.startedAt) : new Date();
    var nextMeta = Object.assign({}, en.meta || {});
    delete nextMeta.purchaseEventId;
    delete nextMeta.purchasedAt;
    if (status === 'open') delete nextMeta.lastPurchaseAt;
    if (status === 'open' || status === 'deferred') delete nextMeta.doneAt;
    if (status === 'cancelled') {
      nextMeta.cancelledAt = at.toISOString();
      delete nextMeta.doneAt;
    }
    if (status !== 'cancelled') delete nextMeta.cancelledAt;
    var statusEvent = groceryStatusEvent(en, status, previousStatus, at.toISOString());
    try {
      return updateEntity(en.id, { status: status, meta: nextMeta });
    } catch (err) {
      try { removeEvent(statusEvent.id); } catch (ignore) { /* 保留原错误 */ }
      throw err;
    }
  }

  function entityEvents(id) {
    return queryEvents({ refId: id });
  }

  /** 某个对象的累计投入（只算计入时长的 kind） */
  function entityUsage(id) {
    var total = 0, count = 0;
    queryEvents({ refId: id }).forEach(function (e) {
      if (!kindCounts(e.kind)) return;
      total += e.durationS;
      count++;
    });
    return { totalS: total, count: count };
  }

  /* ---------- 工具模板（配置表，不是数据） ---------- */

  /**
   * 工具是「一类东西的模板」，不是一条具体的事。
   * 加工具 = 往这张表里加一行；删工具 = 归档（历史记录还要靠 id 找回来）。
   */
  function tools(cls, includeArchived) {
    return (state.tools || [])
      .filter(function (t) {
        if (!includeArchived && t.archived) return false;
        if (cls && t.cls !== cls) return false;
        return true;
      })
      .slice()
      .sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
  }

  function getTool(id) {
    if (!id) return null;
    var list = state.tools || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /** 只改显示名；旧工具名继续用于查找、演示数据、映射和历史关联。 */
  function toolDisplayName(tool) {
    if (!tool) return '';
    return tool.name === '每日打卡' ? '习惯打卡' : tool.name;
  }

  function addTool(data) {
    if (!data || !data.name || !String(data.name).trim()) throw new Error('工具必须有名字');
    if (!data.cls) throw new Error('工具必须属于一个类');
    if (data.code && !getCode(data.code)) throw new Error('编码 ' + data.code + ' 不存在');
    var item = {
      id: uid('t'),
      cls: data.cls,
      name: String(data.name).trim(),
      emoji: data.emoji || '⬤',
      code: data.code || null,
      params: data.params || {},
      archived: false,
      sort: (state.tools || []).length + 1
    };
    state.tools.push(item);
    persist();
    emit('tools');
    return item;
  }

  function updateTool(id, patch) {
    var t = getTool(id);
    if (!t) throw new Error('工具不存在');
    patch = patch || {};
    if (patch.name !== undefined) {
      if (!String(patch.name).trim()) throw new Error('工具必须有名字');
      t.name = String(patch.name).trim();
    }
    if (patch.emoji !== undefined) t.emoji = patch.emoji || '⬤';
    if (patch.code !== undefined) {
      if (patch.code && !getCode(patch.code)) throw new Error('编码不存在');
      t.code = patch.code || null;
    }
    if (patch.params !== undefined) {
      var badParams = checkToolParams(patch.params, t.name);
      if (badParams) throw new Error(badParams);
      t.params = patch.params || {};
      if (t.name === '买菜') {
        /* 买菜不能被改回每日清空模式，否则未买完的条目会在结档时离开清单。 */
        t.params.daily = false;
        t.params.grocery = true;
      }
    }
    if (patch.archived !== undefined) t.archived = !!patch.archived;
    if (patch.sort !== undefined) t.sort = patch.sort;
    persist();
    emit('tools');
    return t;
  }

  function archiveTool(id) {
    return updateTool(id, { archived: true });
  }

  /** 当前选中的工具；记录的 id 不在这个类里就退回第一个 */
  function activeTool(cls) {
    var list = tools(cls);
    if (!list.length) return null;
    var want = (state.settings.activeTool || {})[cls];
    for (var i = 0; i < list.length; i++) if (list[i].id === want) return list[i];
    return list[0];
  }

  function setActiveTool(cls, id) {
    state.settings.activeTool = state.settings.activeTool || {};
    state.settings.activeTool[cls] = id;
    persist();
    emit('tools');
  }

  /**
   * 工具的有效目标：工作区里设置的 personalTarget 优先，留空时沿用旧 target。
   * 只认正数；0、空值和非数字都回退到调用方给的默认值，避免进度除以 0。
   */
  function targetOf(tool, fallback) {
    var p = (tool && tool.params) || {};
    var candidates = [p.personalTarget, p.target];
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i] === undefined || candidates[i] === null || candidates[i] === '') continue;
      var n = Number(candidates[i]);
      if (isFinite(n) && n > 0) return n;
    }
    return fallback == null ? 0 : fallback;
  }

  /* ---------- 统计（全部从 events 聚合，不另存） ---------- */

  function statsByCode(from, to) {
    var rows = codes(true).map(function (c) {
      return { code: c.code, label: c.label, emoji: c.emoji, color: c.color, totalS: 0, count: 0 };
    });
    var index = {};
    rows.forEach(function (r) { index[r.code] = r; });
    queryEvents({ from: from, to: to }).forEach(function (e) {
      if (!kindCounts(e.kind)) return;
      var r = index[e.code];
      if (!r) {
        r = { code: e.code, label: '已移除科目', emoji: '⬤', color: '#A0A4B8', totalS: 0, count: 0 };
        index[e.code] = r;
        rows.push(r);
      }
      r.totalS += e.durationS;
      r.count++;
    });
    return rows;
  }

  /** 区间统计：只统计计入时长的 kind，否则「完成 8 条待办」会污染总投入 */
  function rangeStats(from, to) {
    var list = queryEvents({ from: from, to: to }).filter(function (e) {
      return kindCounts(e.kind);
    });
    var total = 0, days = {};
    list.forEach(function (e) {
      total += e.durationS;
      var d = new Date(e.startedAt);
      var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
      days[key] = true;
    });
    return { totalS: total, count: list.length, dayCount: Object.keys(days).length };
  }

  /**
   * 某个工具产生的全部记录，按时间倒序。
   * 用全史口径：趋势线、周回顾要能翻到已结档的记录。
   */
  function toolEvents(toolId, limit) {
    var list = queryEvents({ toolId: toolId });
    return limit ? list.slice(0, limit) : list;
  }

  /** 仪表要的序列：最近 n 条读数，按时间升序（画线从左到右） */
  function metricSeries(toolId, n) {
    var list = toolEvents(toolId, n || 14).filter(function (e) {
      return e.extra && typeof e.extra.value === 'number' && isFinite(e.extra.value);
    });
    return list.reverse().map(function (e) {
      return {
        id: e.id, at: e.startedAt, value: e.extra.value,
        site: e.extra.site, symptoms: e.extra.symptoms || [], note: e.note || ''
      };
    });
  }

  /**
   * 某一天某个工具的读数合计。
   * 卡路里这类「一天记很多次」的数要用它——每次记的是一餐，
   * 卡片上要看的是今天一共吃了多少。取最后一条是错的。
   */
  /** 阅读统计与“当前页码”分开：阅读量来自事件，页码由重放得到。 */
  function readingStats(toolId, at) {
    var day = metricDaySum(toolId, at);
    var from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - 6);
    var weekPages = 0, weekCount = 0, activeDays = Object.create(null);
    statEvents().forEach(function (e) {
      if (e.toolId !== toolId || e.kind !== 'sample' || !e.extra || !isFinite(Number(e.extra.value))) return;
      var t = new Date(e.startedAt);
      if (t >= from) {
        weekPages += Number(e.extra.value) || 0;
        weekCount++;
        activeDays[dayKey(t)] = true;
      }
    });
    return {
      todayPages: day.value,
      todayCount: day.count,
      weekPages: weekPages,
      weekCount: weekCount,
      activeDays: Object.keys(activeDays).length
    };
  }

  function metricDaySum(toolId, at) {
    var d = at ? new Date(at) : new Date();
    var a = new Date(d); a.setHours(0, 0, 0, 0);
    var b = new Date(a); b.setDate(b.getDate() + 1);
    var sum = 0, count = 0;
    /* 统计口径：全史，但剔除「今天已封存」的记录。
       结档后今天的合计归零，而昨天的合计量不动。 */
    statEvents().forEach(function (e) {
      if (e.toolId !== toolId) return;
      var t = new Date(e.startedAt);
      if (t < a || t >= b) return;
      if (e.extra && typeof e.extra.value === 'number' && isFinite(e.extra.value)) {
        sum += e.extra.value;
        count++;
      }
    });
    return { value: sum, count: count };
  }

  /**
   * 连续天数：从今天往回数，每天至少有一条读数，且这条读数通过 test。
   * 今天还没记不算断，从昨天接着数——抄 Streak 的做法，
   * 免得早上还没量体温就把连续记录清零。
   */
  function metricStreak(toolId, test) {
    var byDay = {};
    statEvents().forEach(function (e) {
      if (e.toolId !== toolId || !e.extra || typeof e.extra.value !== 'number') return;
      var k = dayKey(new Date(e.startedAt));
      var cur = byDay[k];
      if (!cur || new Date(e.startedAt) > new Date(cur.at)) {
        byDay[k] = { value: e.extra.value, at: e.startedAt };
      }
    });
    var d = new Date(); d.setHours(0, 0, 0, 0);
    if (!byDay[dayKey(d)]) d.setDate(d.getDate() - 1);
    var n = 0;
    while (byDay[dayKey(d)]) {
      var hit = byDay[dayKey(d)];
      if (test && !test(hit.value)) break;
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }

  /**
   * 统一日切口径。全站只有这一处定义「一天从几点算起」。
   *
   * cutoverHour = 0（默认）就是本地自然日，与旧版一字不差；
   * cutoverHour = 4 时，凌晨 0:00–3:59 算前一天——熬夜/倒时差模式靠它。
   *
   * 不传第二个参数时读档案里的 settings.dayCutoverHour，
   * 所以切换模式后，所有按日聚合的地方自动跟着换口径。
   */
  function dayKey(d, cutoverHour) {
    var x = d instanceof Date ? d : new Date(d);
    var cut = cutoverHour === undefined ? activeCutover() : Number(cutoverHour);
    if (!(cut > 0) || cut > 12) cut = 0;
    if (cut > 0 && x.getHours() < cut) {
      x = new Date(x.getFullYear(), x.getMonth(), x.getDate() - 1);
    }
    return x.getFullYear() + '-' +
      String(x.getMonth() + 1).padStart(2, '0') + '-' +
      String(x.getDate()).padStart(2, '0');
  }

  /** 当前档案的日切点。没设置过、或值不合法时一律按 0 点，保证老档案行为不变。 */
  function activeCutover() {
    var h = state && state.settings ? Number(state.settings.dayCutoverHour) : 0;
    return h > 0 && h <= 12 ? h : 0;
  }

  /**
   * 最近 n 天这个工具哪几天有动作。给板块卡片画一行小格子。
   * 抄 Jeet1994/Local-Habit-Tracker 的一致性矩阵，压扁成一行带在卡片上。
   * 跳过是第三种状态：不算完成，但也不算缺席。
   */
  function dayDots(toolId, n, refId) {
    var byDay = {};
    statEvents().slice().sort(newestFirst).forEach(function (e) {
      if (e.toolId !== toolId) return;
      /* 传 refId 时只看这个习惯自己的记录；不传则保留工具汇总口径。 */
      if (refId && e.refId !== refId) return;
      if (e.kind !== 'care' && e.kind !== 'skip' && e.kind !== 'sample') return;
      var k = dayKey(new Date(e.startedAt));
      /* 事件按时间倒序读取，只接受当天第一条，也就是最后一次操作；
         先跳过再补打卡时，不能让旧 skip 盖住新完成。 */
      if (!byDay[k]) byDay[k] = e.kind === 'skip' ? 'skip' : 'done';
    });
    var out = [], d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (n - 1));
    for (var i = 0; i < n; i++) {
      out.push({ day: dayKey(d), state: byDay[dayKey(d)] || 'none' });
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  /**
   * 一格一天的全局活动，给回顾页画热力图（GitHub 那种）。
   *
   * 两把尺子：
   *   1. 口径 = statEvents：已封存的今天不算今天，历史一天不丢。
   *   2. 分档 = 活动量相对「有活动的日子」的中位数（不到中位 / 2 倍 / 4 倍）。
   *      不按最高一天分档——不然一次八小时马拉松，其它格子全被压成灰。
   *
   * 活动量 = 时长 + 条数 × 15 分钟。勾两条待办、量一次体温的日子也算有活动，
   * 但一小时专注理应比勾一条更重。纯计数的工具不会因此永远是 0。
   *
   * @param {Date} from  起点（取当天 00:00）。缺省 = 今天往前 n-1 天
   * @param {Number} n   天数，缺省 28（四周）
   * @returns [{ day:'YYYY-MM-DD', count, totalS, level:0-4, future }]
   *          level 0 没记录，1-4 越深越重；future = 还没到的日子
   */
  function dailyActivity(from, n) {
    n = Number(n) > 0 ? Math.floor(Number(n)) : 28;
    var start = new Date(from || Date.now());
    start.setHours(0, 0, 0, 0);
    if (from == null) start.setDate(start.getDate() - (n - 1));
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var end = new Date(start); end.setDate(end.getDate() + n);

    var byDay = {};
    statEvents().forEach(function (e) {
      var t = new Date(e.startedAt);
      if (isNaN(t.getTime()) || t < start || t >= end) return;
      var k = dayKey(t);
      var d = byDay[k] || (byDay[k] = { count: 0, totalS: 0 });
      d.count++;
      if (kindCounts(e.kind)) d.totalS += e.durationS;
    });

    /* 中位数只看有活动的日子，空日子不参与，否则全是 1 级 */
    var vals = [];
    Object.keys(byDay).forEach(function (k) {
      vals.push(byDay[k].totalS + byDay[k].count * 900);
    });
    vals.sort(function (a, b) { return a - b; });
    var med = 0;
    if (vals.length) {
      var mid = Math.floor(vals.length / 2);
      med = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
    }

    var out = [], d = new Date(start);
    for (var i = 0; i < n; i++) {
      var hit = byDay[dayKey(d)];
      var level = 0;
      if (hit && med > 0) {
        var v = hit.totalS + hit.count * 900;
        level = v < med ? 1 : (v < med * 2 ? 2 : (v < med * 4 ? 3 : 4));
      }
      out.push({
        day: dayKey(d),
        count: hit ? hit.count : 0,
        totalS: hit ? hit.totalS : 0,
        level: level,
        future: d.getTime() > today.getTime()
      });
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  /**
   * 习惯三件套：当前连续 / 最佳连续 / 近 7 天完成率。
   * 抄 krishnakanthb13/habit-tracker：Skip 不破连续，今天还没做不算断。
   */
  /**
   * 习惯统计中的区间日志汇总。日均算法移植自 iotawise（MIT）
   * components/activity/../lib/api/logs.ts 的 getDailyAverage：
   * 总次数 ÷ 从第一次记录到截止日的自然日跨度，保留两位小数。
   * 与原项目的区别：这里按本地日期键去重，不用 UTC/24 小时差。
   */
  function habitRangeStats(toolId, days, refId) {
    days = Number(days) > 0 ? Math.floor(Number(days)) : 30;
    var from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - (days - 1));
    var list = statEvents().filter(function (e) {
      if (e.toolId !== toolId) return false;
      if (refId && e.refId !== refId) return false;
      if (e.kind !== 'care' && e.kind !== 'skip') return false;
      return new Date(e.startedAt) >= from;
    });
    var completed = list.filter(function (e) { return e.kind === 'care'; }).length;
    var skipped = list.filter(function (e) { return e.kind === 'skip'; }).length;
    var activeDays = {};
    list.forEach(function (e) { activeDays[dayKey(new Date(e.startedAt))] = true; });
    var total = completed + skipped;
    var dailyAverage = total / days;
    dailyAverage = Number(dailyAverage.toFixed(2));
    return { days: days, total: total, completed: completed, skipped: skipped, activeDays: Object.keys(activeDays).length, dailyAverage: dailyAverage };
  }

  function habitStreak(toolId, refId) {
    var dots = dayDots(toolId, 120, refId);
    var start = dots.length - 1;
    if (dots[start] && dots[start].state === 'none') start--;
    var cur = 0;
    for (var i = start; i >= 0; i--) {
      if (dots[i].state === 'none') break;
      if (dots[i].state === 'done') cur++;
      /* skip 透明：既不加上去，也不打断往回数 */
    }
    var best = 0, run = 0;
    dots.forEach(function (x) {
      if (x.state === 'none') run = 0;
      else if (x.state === 'done') { run++; if (run > best) best = run; }
      /* skip 保持 run 不变 */
    });
    var done7 = dots.slice(-7).filter(function (x) { return x.state === 'done'; }).length;
    var skipped7 = dots.slice(-7).filter(function (x) { return x.state === 'skip'; }).length;
    var totalDone = dots.filter(function (x) { return x.state === 'done'; }).length;
    var range30 = habitRangeStats(toolId, 30, refId);
    return {
      current: cur, best: best, done7: done7, skipped7: skipped7,
      rate7: Math.round(done7 / 7 * 100), totalDone: totalDone,
      range30: range30
    };
  }

  /**
   * 个人基线：最近 n 天读数的中位数，样本不够就返回 null。
   * 抄 Rhiks/sleep-rhythm：这是「你自己的近期水平」，不是医学正常范围。
   * 之所以不用平均数：一晚 12 小时会把基线整个拉高，中位数不会被带跑。
   */
  function metricBaseline(toolId, n, min) {
    var vals = metricSeries(toolId, n || 28).map(function (x) { return x.value; })
      .filter(function (v) { return isFinite(v) && v > 0; })
      .sort(function (a, b) { return a - b; });
    if (vals.length < (min || 5)) return { median: null, count: vals.length };
    var mid = Math.floor(vals.length / 2);
    return {
      median: vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2,
      count: vals.length
    };
  }

  /** 一次把「每个对象身上的累计投入」算出来，清单页用，避免逐个全表扫 */
  function usageByRef(from, to) {
    var map = {};
    queryEvents({ from: from, to: to }).forEach(function (e) {
      if (!e.refId) return;
      if (!kindCounts(e.kind)) return;
      var r = map[e.refId] || (map[e.refId] = { totalS: 0, count: 0 });
      r.totalS += e.durationS;
      r.count++;
    });
    return map;
  }

  /* ---------- 数据节奏：对外 ---------- */

  /** 界面上那块「演示 / 日档」状态，全从这里取，不许各页自己算 */
  function ledgerInfo() {
    var s = state.settings || {};
    var live = liveEvents();
    var day = s.openDay || dayKey(new Date());
    var batch = Number(s.openBatch) || 1;
    var open = 0, closed = 0;
    /* openCount 数当前这一档的活记录；closedCount 数今天被封存的记录数。
       两者都按「记录写进哪一档」算，跟封存时间无关——封存只是盖章，
       不改记录属于哪一档。 */
    (state.events || []).forEach(function (e) {
      if (e.demo) return;
      if (e.dayKey !== day || (Number(e.batch) || 1) !== batch) return;
      if (e.closedAt) closed++; else open++;
    });
    return {
      mode: s.dataMode || 'session',
      day: day,
      today: dayKey(new Date()),
      batch: batch,
      closed: !!s.dayClosed,
      sessionId: s.sessionId || null,
      openCount: open,
      closedCount: closed,
      totalCount: live.length,
      lastManualClose: s.lastManualClose || null,
      lastAutoClose: s.lastAutoClose || null
    };
  }

  /**
   * 切模式。演示模式会立刻换一个 sessionId——当前界面立刻清空，
   * 但旧数据仍以 demo:true 留在导出备份里，不是删除。
   */
  function setDataMode(mode) {
    if (mode !== 'session' && mode !== 'day') throw new Error('数据模式只能是演示或按天');
    var s = state.settings;
    s.dataMode = mode;
    if (mode === 'session') {
      s.sessionId = uid('s');
    } else {
      s.openDay = dayKey(new Date());
      s.openBatch = 1;
      s.dayClosed = false;
    }
    persist();
    emit('ledger');
    emit('events');
    emit('entities');
    return ledgerInfo();
  }

  /**
   * 封存一档：给该档的记录盖 closedAt 章。
   *
   * 盖的是「这一批结束了」，不是「这一批消失了」——
   * 记录还在 events 里，时间线、回顾仍能翻到。
   * 真正让它从工作区消失的，是 scopeEventLive 认 closedAt。
   *
   * 实体分两种：
   *   每日型清单（如待办）→ 一起封存，结档后离开当前工作区
   *   买菜与长期物品（书单、多肉、鱼缸）→ 不封，不按天清空
   */
  function sealBatch(s, day, batch, at, reason) {
    var n = 0;
    (s.events || []).forEach(function (e) {
      if (!e || e.demo || e.closedAt) return;
      if (e.dayKey !== day || (Number(e.batch) || 1) !== batch) return;
      e.closedAt = at;
      e.closeReason = reason || 'manual';
      n++;
    });
    (s.entities || []).forEach(function (en) {
      if (!en || en.demo || en.closedAt || en.archived) return;
      if (en.dayKey !== day || (Number(en.batch) || 1) !== batch) return;
      var t = toolOf(s, en.toolId);
      if (!t || !(t.params && t.params.daily)) return;   /* 长期物品不封 */
      en.closedAt = at;
      en.closeReason = reason || 'manual';
    });
    return n;
  }

  /** 在指定的 state 上找工具。sealBatch 要能对还没挂到全局 state 的数据用。 */
  function toolOf(s, id) {
    if (!id) return null;
    var list = (s && s.tools) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /**
   * 强制结档 = 封存当前档 + 立刻开新的一档。
   *
   * 一步到位，不留「已结档锁定」的中间态：结完之后整个工作区回到初始状态，
   * 用户马上就能继续记，不用再点一次「开新档」。
   *
   * 结完之后的界面：
   *   读数归零、今日累计归零、今日打卡清空、每日型清单清空
   * 而历史一条不丢（时间线、周回顾仍能翻到）。
   */
  function closeDay(reason) {
    if (isSession()) throw new Error('演示模式每次刷新已经重开，不用结档');
    var day = state.settings.openDay || dayKey(new Date());
    var batch = Number(state.settings.openBatch) || 1;
    var at = new Date().toISOString();
    var n = sealBatch(state, day, batch, at, reason || 'manual');
    state.settings.lastManualClose = { day: day, batch: batch, at: at, count: n };
    state.settings.openBatch = batch + 1;      /* 立刻开新的一档 */
    state.settings.dayClosed = false;
    persist();
    emit('ledger'); emit('events'); emit('entities');
    return { day: day, batch: batch, count: n, at: at, newBatch: batch + 1 };
  }

  /**
   * 撤销上一次结档：把刚封存的那一档放回工作区。
   *
   * 「强制」的操作必须留后门。手滑点错了、或者封早了，
   * 一键就能把这一档拉回来——包括被清掉的每日型清单。
   */
  function undoClose() {
    var s = state.settings.lastManualClose;
    if (!s) throw new Error('没有可以撤销的结档');
    var n = 0;
    (state.events || []).forEach(function (e) {
      if (!e || e.closedAt !== s.at) return;
      e.closedAt = null; e.closeReason = null; n++;
    });
    (state.entities || []).forEach(function (en) {
      if (!en || en.closedAt !== s.at) return;
      en.closedAt = null; en.closeReason = null;
    });
    /* 结档之后又记的东西，也要一起回到工作区。
       不并回来的话：那一批的记录既不封存、也不在当前档——
       界面上直接消失，等于「撤销」反而把新数据弄丢了。
       并回原来那一档，撤销就等于「从没结过」+ 保留结档后新增的。 */
    (state.events || []).forEach(function (e) {
      if (!e || e.closedAt || e.demo) return;
      if (e.dayKey !== s.day) return;
      if ((Number(e.batch) || 1) >= s.batch) e.batch = s.batch;
    });
    (state.entities || []).forEach(function (en) {
      if (!en || en.closedAt || en.demo || en.archived) return;
      if (en.dayKey !== s.day) return;
      if ((Number(en.batch) || 1) >= s.batch) en.batch = s.batch;
    });
    state.settings.openDay = s.day;
    state.settings.openBatch = s.batch;
    state.settings.dayClosed = false;
    state.settings.lastManualClose = null;
    persist();
    emit('ledger'); emit('events'); emit('entities');
    return { day: s.day, batch: s.batch, count: n };
  }

  /* ---------- 备份 ---------- */

  function exportJSON() {
    return JSON.stringify(state, null, 2);
  }

  /**
   * 导入前先验证结构。校验不通过就抛错，一个字节都不覆盖——
   * 以前这里直接 state = obj，导入一个错文件就把全部记录冲掉了。
   */
  function validateBackup(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('不是有效的备份文件');
    if (!Array.isArray(obj.codes) || !obj.codes.length) throw new Error('备份里没有编码表');
    if (!Array.isArray(obj.events)) throw new Error('备份里没有记录列表');
    for (var i = 0; i < obj.codes.length; i++) {
      var c = obj.codes[i];
      if (!c || !c.code || !c.label) throw new Error('第 ' + (i + 1) + ' 个编码缺少编号或名称');
    }
    var toolsById = Object.create(null);
    var defaultByName = Object.create(null);
    DEFAULT_TOOLS.forEach(function (d) { defaultByName[d.name] = d; });
    var currentByName = Object.create(null);
    tools().forEach(function (t) { currentByName[t.name] = t; });
    var toolIds = Object.create(null);
    (obj.tools || []).forEach(function (t) {
      if (!t || !t.id) return;
      if (toolIds[t.id]) throw new Error('备份中的工具 ID 重复：' + t.id + '；请先修正备份，避免事件关联到错误工具');
      toolIds[t.id] = true;
      toolsById[t.id] = t;
    });
    var entitiesById = Object.create(null);
    (obj.entities || []).forEach(function (en) { if (en && en.id) entitiesById[en.id] = en; });
    /* 累计上限只在待导入备份内部计算，不能混入当前档案的记录。
       key = 工具 + 自然日 / 小时；旧备份缺少参数时补用默认工具参数。 */
    var importDaySums = Object.create(null);
    var importHourSums = Object.create(null);
    var importEventIds = Object.create(null);
    function materializeCurrentTool(toolId) {
      var currentTool = getTool(toolId);
      if (!currentTool) return null;
      var copy = JSON.parse(JSON.stringify(currentTool));
      var def = defaultByName[copy.name];
      if (def) {
        ['bounds', 'dayMax', 'hourMax', 'pastOnly'].forEach(function (key) {
          if (def.params && def.params[key] !== undefined) copy.params[key] = def.params[key];
        });
      }
      toolsById[copy.id] = copy;
      obj.tools = Array.isArray(obj.tools) ? obj.tools : [];
      if (!obj.tools.some(function (t) { return t && t.id === copy.id; })) obj.tools.push(copy);
      return copy;
    }

    function inferLegacyTool(e) {
      var legacyKey = e.extra && (e.extra.toolId || e.extra.tool);
      var aliases = { temp: '体温', temperature: '体温', weight: '体重', mood: '心情', sleep: '睡眠', water: '喝水' };
      var name = aliases[legacyKey] || legacyKey;
      if (!name && /体温/.test(e.title || '')) name = '体温';
      if (!name && /体重/.test(e.title || '')) name = '体重';
      if (!name && /心情/.test(e.title || '')) name = '心情';
      if (!name && /睡眠/.test(e.title || '')) name = '睡眠';
      if (!name && /喝水/.test(e.title || '')) name = '喝水';
      var candidate = currentByName[name];
      if (candidate) return materializeCurrentTool(candidate.id);
      return null;
    }

    for (var ti = 0; ti < (obj.tools || []).length; ti++) {
      var importTool0 = obj.tools[ti];
      var defaultTool0 = defaultByName[importTool0.name];
      if (importTool0 && defaultTool0) {
        /* 安全阈值不能被备份中的 null / 放大值覆盖。用户目标、提醒、
           食物库等非阈值参数仍以备份为准；缺少的新参数用默认值补齐。 */
        var mergedParams = Object.assign({}, defaultTool0.params || {}, importTool0.params || {});
        ['bounds', 'dayMax', 'hourMax', 'pastOnly'].forEach(function (key) {
          if (defaultTool0.params && defaultTool0.params[key] !== undefined) {
            mergedParams[key] = defaultTool0.params[key];
          }
        });
        importTool0.params = mergedParams;
      }
    }
    for (var j = 0; j < obj.events.length; j++) {
      var e = obj.events[j];
      if (!e || !e.code || !e.startedAt) throw new Error('第 ' + (j + 1) + ' 条记录缺少编码或时间');
      if (!e.id || typeof e.id !== 'string') throw new Error('第 ' + (j + 1) + ' 条记录缺少唯一 ID');
      if (importEventIds[e.id]) throw new Error('第 ' + (j + 1) + ' 条记录的 ID 与备份中其他记录重复；为避免删除时误伤，已拒绝导入');
      importEventIds[e.id] = true;
      var importTool = e.toolId ? toolsById[e.toolId] : null;
      if (e.toolId && !importTool) importTool = materializeCurrentTool(e.toolId);
      if (!importTool && e.extra && e.extra.value !== undefined) {
        importTool = inferLegacyTool(e);
        if (importTool) e.toolId = importTool.id;
        else if (e.extra.toolId || e.extra.tool) {
          throw new Error('第 ' + (j + 1) + ' 条记录引用了无法识别的工具；请先检查备份中的工具映射');
        }
        /* 完全没有工具信息的早期通用读数继续允许导入，checkEventNumbers 仍执行。 */
      }
      if (e.toolId && !importTool) throw new Error('第 ' + (j + 1) + ' 条记录引用了不存在的工具');
      if (e.code && !obj.codes.some(function (c) { return c.code === e.code; })) {
        throw new Error('第 ' + (j + 1) + ' 条记录引用了不存在的板块编码');
      }
      var d = Number(e.durationS);
      if (!isFinite(d) || d < 0) throw new Error('第 ' + (j + 1) + ' 条记录时长不合法');
      if (d > MAX_DURATION_S) throw new Error('第 ' + (j + 1) + ' 条记录超过 24 小时');
      var badNum = checkEventNumbers(d, e.extra, importTool, e.kind);
      if (badNum) throw new Error('第 ' + (j + 1) + ' 条记录：' + badNum);
      var eventDate = new Date(e.startedAt);
      var badOccurredAt = checkOccurredAt(importTool, eventDate);
      if (badOccurredAt) throw new Error('第 ' + (j + 1) + ' 条记录：' + badOccurredAt);
      if (importTool && e.extra && e.extra.value !== undefined) {
        var badImportValue = checkValue(importTool, e.extra.value);
        if (badImportValue) throw new Error('第 ' + (j + 1) + ' 条记录：' + badImportValue);
        var importValue = Number(e.extra.value) || 0;
        var toolKey = importTool.id || importTool.name;
        if ((importTool.params || {}).dayMax != null) {
          var dayStart = new Date(eventDate); dayStart.setHours(0, 0, 0, 0);
          var dayKey = toolKey + '|' + dayStart.getTime();
          var dayTotal = (importDaySums[dayKey] || 0) + importValue;
          if (dayTotal > Number(importTool.params.dayMax)) {
            throw new Error('第 ' + (j + 1) + ' 条记录：' + importTool.name + '按备份中的自然日累计超过 ' + importTool.params.dayMax + (importTool.params.unit || ''));
          }
          importDaySums[dayKey] = dayTotal;
        }
        if ((importTool.params || {}).hourMax != null) {
          var hourStart = new Date(eventDate); hourStart.setMinutes(0, 0, 0, 0);
          var hourKey = toolKey + '|' + hourStart.getTime();
          var hourTotal = (importHourSums[hourKey] || 0) + importValue;
          if (hourTotal > Number(importTool.params.hourMax)) {
            throw new Error('第 ' + (j + 1) + ' 条记录：' + importTool.name + '按备份中的小时累计超过 ' + importTool.params.hourMax + (importTool.params.unit || ''));
          }
          importHourSums[hourKey] = hourTotal;
        }
      }
      if (e.kind === 'purchase' || e.kind === 'groceryStatus') {
        var purchaseEntity = e.refId ? entitiesById[e.refId] : null;
        if (!importTool || importTool.name !== '买菜' || !purchaseEntity || purchaseEntity.toolId !== importTool.id) {
          throw new Error('第 ' + (j + 1) + ' 条采购记录没有关联到同一买菜清单的有效条目');
        }
        if (e.kind === 'purchase' && (!e.extra || e.extra.priceBasis !== 'planned')) {
          throw new Error('第 ' + (j + 1) + ' 条采购记录缺少估价快照标记');
        }
      }
      if (e.kind === 'watch') {
        var watchEntity = e.refId ? entitiesById[e.refId] : null;
        if (!importTool || importTool.name !== '影单' || !watchEntity || watchEntity.toolId !== importTool.id) {
          throw new Error('第 ' + (j + 1) + ' 条观看记录没有关联到同一影单的有效条目');
        }
        var importWatchDate = new Date(e.startedAt);
        var badDate = checkWatchDate(importWatchDate);
        if (badDate) throw new Error('第 ' + (j + 1) + ' 条记录：' + badDate);
        var badWatchText = checkText(e.note, '备注') || checkText(e.title, '标题');
        if (badWatchText) throw new Error('第 ' + (j + 1) + ' 条记录：' + badWatchText);
      }
      if (e.kind === 'readingAdjustment' || (e.extra && e.extra.readingVersion === 1)) {
        var readingEntity = e.refId ? entitiesById[e.refId] : null;
        var readingEntityTool = readingEntity ? toolsById[readingEntity.toolId] : null;
        var importIsBook = !!(readingEntity && readingEntityTool && readingEntityTool.name === '书单');
        if (e.kind === 'readingAdjustment' && (!readingEntity || !importTool || readingEntity.toolId !== importTool.id)) {
          throw new Error('第 ' + (j + 1) + ' 条页码校正没有关联到同一书单的有效书籍');
        }
        var badReading = checkReadingEvent(importTool, e.kind, e.refId, e.extra, importIsBook);
        if (badReading) throw new Error('第 ' + (j + 1) + ' 条记录：' + badReading);
      }
    }
    if (Array.isArray(obj.entities)) {
      for (var k = 0; k < obj.entities.length; k++) {
        var ent = obj.entities[k];
        var badMeta = checkBigNumbers(ent && ent.meta, '第 ' + (k + 1) + ' 个对象的数值');
        if (badMeta) throw new Error(badMeta);
        var entTool = toolsById[ent.toolId];
        var badLimit = checkMetaLimits(entTool, ent.meta);
        if (badLimit) throw new Error('第 ' + (k + 1) + ' 个对象：' + badLimit);
        if (entTool && entTool.name === '待办' && ent.meta && ent.meta.subtasks !== undefined) {
          ent.meta.subtasks = normalizeSubtasks(ent.meta.subtasks);
        }
        if (entTool && entTool.name === '买菜' && ['open', 'doing', 'done', 'deferred', 'cancelled'].indexOf(ent.status || 'open') < 0) {
          throw new Error('第 ' + (k + 1) + ' 个买菜条目的状态不合法');
        }
      }
    }
    return true;
  }

  function previewJSON(text) {
    var obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      throw new Error('不是合法的 JSON 文件');
    }
    validateBackup(obj);
    var profile = obj.settings && obj.settings.profile;
    var dates = (obj.events || []).map(function (e) { return new Date(e.startedAt).getTime(); }).filter(function (n) { return isFinite(n); });
    return {
      codes: obj.codes.length,
      events: obj.events.length,
      entities: Array.isArray(obj.entities) ? obj.entities.length : 0,
      tools: Array.isArray(obj.tools) ? obj.tools.length : 0,
      profileName: profile && profile.name ? profile.name : '',
      firstAt: dates.length ? new Date(Math.min.apply(null, dates)).toISOString() : null,
      lastAt: dates.length ? new Date(Math.max.apply(null, dates)).toISOString() : null
    };
  }


  function importJSON(text) {
    var obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      throw new Error('不是合法的 JSON 文件');
    }
    validateBackup(obj);
    obj.entities = Array.isArray(obj.entities) ? obj.entities : [];
    obj = migrate(obj);
    /* 与正常启动相同：纠正最新版本备份里可能残留的危险买菜日档参数。 */
    refreshParams(obj);
    obj.settings = obj.settings || { focusMin: 25, breakMin: 5, lastCode: obj.codes[0].code };
    ensureLedger(obj);

    /* 覆盖前把当前数据留一份，误操作还能捞回来 */
    try {
      global.localStorage.setItem(KEY + '.bak', JSON.stringify(state));
    } catch (e) { /* 存不下就跳过，不影响导入 */ }

    state = obj;
    ensureReadingAnchors(state);
    rebuildReadingProgress();
    persist();
    emit('settings');
    emit('events');
    emit('codes');
    emit('entities');
    emit('ledger');
  }

  /* ---------- 对外 ---------- */

  App.Store = {
    init: function () { return load(); },
    storageKey: function () { return KEY; },
    isStorageOK: function () { return storageOK; },
    on: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },

    codes: codes,
    getCode: getCode,
    nextCode: nextCode,
    addCode: addCode,
    updateCode: updateCode,
    archiveCode: archiveCode,
    codeUsage: codeUsage,

    addEvent: addEvent,
    updateEvent: updateEvent,
    removeEvent: removeEvent,
    restoreDeletedEvent: restoreDeletedEvent,
    queryEvents: queryEvents,

    /* 实体：清单条目 / 花盆 / 书… 新模块从这里入手 */
    entities: entities,
    entitiesByTool: entitiesByTool,
    getEntity: getEntity,
    addEntity: addEntity,
    updateEntity: updateEntity,
    normalizeSubtasks: normalizeSubtasks,
    subtaskProgress: subtaskProgress,
    habitRangeStats: habitRangeStats,
    archiveEntity: archiveEntity,
    restoreEntity: restoreEntity,
    recordMediaWatch: recordMediaWatch,
    undoMediaWatch: undoMediaWatch,
    recordGroceryPurchase: recordGroceryPurchase,
    undoGroceryPurchase: undoGroceryPurchase,
    setGroceryStatus: setGroceryStatus,
    grocerySnapshot: grocerySnapshot,
    isGroceryEntity: isGroceryEntity,
    saveBookProgress: saveBookProgress,
    rebuildReadingProgress: rebuildReadingProgress,
    readingStats: readingStats,
    entityEvents: entityEvents,
    entityUsage: entityUsage,

    /* 工具模板：加一个工具 = 这里加一行数据，不是加一个页面 */
    tools: tools,
    getTool: getTool,
    toolDisplayName: toolDisplayName,
    addTool: addTool,
    updateTool: updateTool,
    archiveTool: archiveTool,
    activeTool: activeTool,
    setActiveTool: setActiveTool,
    targetOf: targetOf,

    /* kind 登记：模块自己注册统计口径，不用回来改 store */
    KINDS: KINDS,
    kindInfo: kindInfo,
    kindCounts: kindCounts,
    registerKind: registerKind,

    /* 全站唯一的日切入口：其它模块按日聚合都该走这里，不要自己拼日期串。 */
    dayKey: dayKey,
    activeCutover: activeCutover,

    statsByCode: statsByCode,
    rangeStats: rangeStats,
    toolEvents: toolEvents,
    metricSeries: metricSeries,
    metricDaySum: metricDaySum,
    metricStreak: metricStreak,
    dayDots: dayDots,
    dailyActivity: dailyActivity,
    habitStreak: habitStreak,
    metricBaseline: metricBaseline,
    checkValue: checkValue,
    checkDay: checkDay,
    checkHour: checkHour,
    checkText: checkText,
    usageByRef: usageByRef,

    /* 数据节奏：演示会话 / 正式日档 / 手动结档 */
    getLedger: ledgerInfo,
    refreshDay: rollDayIfNeeded,
    setDataMode: setDataMode,
    closeDay: closeDay,
    undoClose: undoClose,
    queryLive: queryLive,
    liveEvents: liveEvents,
    liveEntities: liveEntities,
    allEvents: allEvents,
    statEvents: statEvents,

    getSettings: function () { return state.settings; },
    storageError: function () { return storageError; },
    setSettings: function (patch) {
      var badSet = checkSettings(patch);
      if (badSet) throw new Error(badSet);
      for (var k in patch) state.settings[k] = patch[k];
      persist();
      emit('settings');
    },

    exportJSON: exportJSON,
    previewJSON: previewJSON,
    importJSON: importJSON,
  };
})(window);


