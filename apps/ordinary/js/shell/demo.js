/**
 * demo.js —— 黑客松演示工作区。
 *
 * 演示数据必须和正式数据隔离，所以它运行在独立的本地档案里；
 * 所有样例仍然只通过 Store.addEvent / addEntity 写入，不绕过真实业务入口。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var PENDING = 'helperbox.demo.pending.v1';
  var NIGHT_PENDING = 'helperbox.demo.night-worker.pending.v1';
  var ORDINARY_PENDING = 'helperbox.demo.ordinary-linmo.pending.v1';
  var ORDINARY_ID = 'demo_ordinary_linmo_v1';
  var NORMAL_PENDING = 'helperbox.demo.normal-baseline.pending.v1';
  var NORMAL_ID = 'demo_normal_baseline_v1';

  function tool(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }
  function at(daysAgo, hour, minute) {
    var d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour || 9, minute || 0, 0, 0); return d;
  }
  function safePast(daysAgo, hour, minute) {
    var d = at(daysAgo, hour, minute);
    var now = new Date();
    if (d.getTime() > now.getTime() - 60000) d = new Date(now.getTime() - 5 * 60000);
    return d;
  }
  function dateOnly(daysAgo) {
    var d = new Date(); d.setDate(d.getDate() - daysAgo);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function add(name, data) {
    var t = tool(name); if (!t) return null;
    data.toolId = t.id; data.code = data.code || t.code || App.Store.getSettings().lastCode;
    return App.Store.addEvent(data);
  }
  function entity(name, data) {
    var t = tool(name); if (!t) return null;
    data.toolId = t.id; data.code = data.code || t.code || App.Store.getSettings().lastCode;
    return App.Store.addEntity(data);
  }
  function prepare() {
    prepareOrdinaryLinMo();
  }

  function reset() {
    var key = App.Accounts && App.Accounts.storageKey ? App.Accounts.storageKey() : 'helperbox.v1';
    try { global.localStorage.removeItem(key); global.localStorage.setItem(ORDINARY_PENDING, '1'); } catch (e) {}
    global.location.reload();
  }
  /** 一键重置林默 14 天黄金演示：删当前档案数据并标记重建，不退回通用演示工作区。 */
  function resetGolden() {
    var key = App.Accounts && App.Accounts.storageKey ? App.Accounts.storageKey() : 'helperbox.v1';
    try {
      global.localStorage.removeItem(key);
      global.localStorage.removeItem(key + '.bak');
      global.localStorage.removeItem(PENDING);
      global.localStorage.setItem(NIGHT_PENDING, '1');
      sessionStorage.setItem('helperbox.session.v1', '1');
    } catch (e) {}
    global.location.reload();
  }
  function isGoldenProfile() {
    var p = App.Accounts && App.Accounts.profile ? App.Accounts.profile() : null;
    return !!(p && (p.syntheticDemo || p.name === '林默·合成演示'));
  }
  function seed(options) {
    options = options || {};
    var asDemo = options.demo !== false;
    App.Store.setDataMode('day');
    App.Store.setSettings({ dataMode: 'day', demoWorkspace: asDemo, showcaseSeedV1: true });

    /* 待办：覆盖未开始、进行中、已完成、逾期和重复任务。 */
    var todo = tool('待办');
    var t1 = null, t2 = null, t3 = null;
    if (todo) {
      t1 = entity('待办', { kind: 'item', title: '完成黑客松现场演示脚本', status: 'open', meta: { estimate: 45, dueDate: dateOnly(0), repeat: 'weekdays', project: '黑客松', tags: ['答辩', '演示'] } });
      t2 = entity('待办', { kind: 'item', title: '整理项目截图与 README', status: 'done', meta: { estimate: 30, dueDate: dateOnly(1), doneAt: at(1, 17, 0).toISOString(), project: '黑客松', tags: ['文档'] } });
      t3 = entity('待办', { kind: 'item', title: '补一版衣橱说明', status: 'doing', meta: { estimate: 60, dueDate: dateOnly(2), project: '验收', tags: ['穿', '文档'] } });
      entity('待办', { kind: 'item', title: '检查桌面快捷方式', status: 'open', meta: { estimate: 15, dueDate: dateOnly(-1), project: '验收', tags: ['运行'] } });
      entity('待办', { kind: 'item', title: '整理下一周饮食计划', status: 'open', meta: { estimate: 25, dueDate: dateOnly(3), project: '生活', tags: ['吃'] } });
      App.Store.updateEntity(t1.id, { meta: Object.assign({}, t1.meta, { seriesId: t1.id }) });
      App.Store.addEvent({ code: todo.code, kind: 'itemDone', toolId: todo.id, refId: t2.id, durationS: 0, startedAt: at(1, 17, 0), title: '完成：整理项目截图与 README' });
    }

    /* 书单与阅读页数形成真实联动。 */
    var book1 = entity('书单', { kind: 'item', title: '《原则》', status: 'doing', meta: { pagesRead: 186, pagesTotal: 350, rating: 4, note: '第二遍读，重点看决策与复盘。' } });
    var book2 = entity('书单', { kind: 'item', title: '《夜晚的潜水艇》', status: 'done', meta: { pagesRead: 210, pagesTotal: 210, rating: 5, note: '短篇里最喜欢《竹峰寺》。', doneAt: at(3, 22, 0).toISOString() } });
    var book3 = entity('书单', { kind: 'item', title: '《设计中的设计》', status: 'open', meta: { pagesRead: 0, pagesTotal: 280, rating: 0, note: '准备从第三章开始读。' } });
    var book4 = entity('书单', { kind: 'item', title: '《芯片战争》', status: 'doing', meta: { pagesRead: 96, pagesTotal: 420, rating: 4, note: '配合播客一起看。' } });
    add('阅读页数', { kind: 'sample', startedAt: at(0, 21, 10), durationS: 0, refId: book1.id, code: book1.code, title: '阅读《原则》32 页', extra: { value: 32, unit: '页', bookTitle: book1.title } });
    add('阅读页数', { kind: 'sample', startedAt: at(1, 20, 40), durationS: 0, refId: book1.id, code: book1.code, title: '阅读《原则》24 页', extra: { value: 24, unit: '页', bookTitle: book1.title } });
    add('阅读页数', { kind: 'sample', startedAt: at(2, 13, 20), durationS: 0, refId: book4.id, code: book4.code, title: '阅读《芯片战争》18 页', extra: { value: 18, unit: '页', bookTitle: book4.title } });
    add('阅读页数', { kind: 'sample', startedAt: at(3, 22, 5), durationS: 0, refId: book2.id, code: book2.code, title: '读完《夜晚的潜水艇》40 页', extra: { value: 40, unit: '页', bookTitle: book2.title } });
    add('阅读页数', { kind: 'sample', startedAt: at(4, 19, 30), durationS: 0, refId: book3.id, code: book3.code, title: '阅读《设计中的设计》16 页', extra: { value: 16, unit: '页', bookTitle: book3.title } });

    /* 影单、想买、买菜、买衣：让每份清单都有不同状态、价格、尺码和备注。 */
    entity('影单', { kind: 'item', title: '《沙丘 2》', status: 'done', meta: { year: 2024, rating: 5, note: '大银幕效果非常好。', doneAt: at(4, 22, 0).toISOString() } });
    entity('影单', { kind: 'item', title: '《你想活出怎样的人生》', status: 'done', meta: { year: 2023, rating: 4, note: '需要再看一遍。' } });
    entity('影单', { kind: 'item', title: '《周处除三害》', status: 'open', meta: { year: 2023, rating: 0, note: '周末候选。' } });
    entity('影单', { kind: 'item', title: '《机器人之梦》', status: 'open', meta: { year: 2023, rating: 0, note: '朋友推荐。' } });
    entity('想买', { kind: 'item', title: '电动牙刷', status: 'open', meta: { price: 299, quantity: 1, priority: '高', note: '替换旧款，等活动。' } });
    entity('想买', { kind: 'item', title: '桌面台灯', status: 'open', meta: { price: 159, quantity: 1, priority: '中', note: '暖光、可调亮度。' } });
    entity('想买', { kind: 'item', title: 'USB-C 扩展坞', status: 'done', meta: { price: 229, quantity: 1, priority: '高', note: '已买，主要接显示器和网线。' } });
    entity('买菜', { kind: 'item', title: '西兰花', status: 'open', meta: { price: 8.5, quantity: 2, priority: '高', note: '晚餐用' } });
    entity('买菜', { kind: 'item', title: '鸡胸肉', status: 'open', meta: { price: 16.8, quantity: 2, priority: '高', note: '分装冷冻' } });
    entity('买菜', { kind: 'item', title: '牛奶', status: 'done', meta: { price: 12, quantity: 1, priority: '中' } });
    entity('买菜', { kind: 'item', title: '苹果', status: 'open', meta: { price: 9.9, quantity: 1, priority: '低' } });
    entity('买衣', { kind: 'item', title: '轻量羽绒服', status: 'doing', meta: { price: 499, quantity: 1, priority: '高', size: 'L', note: '看中燕麦色，等尺码。' } });
    entity('买衣', { kind: 'item', title: '白色运动鞋', status: 'open', meta: { price: 349, quantity: 1, priority: '中', size: '42' } });
    entity('买衣', { kind: 'item', title: '通勤衬衫', status: 'done', meta: { price: 199, quantity: 2, priority: '中', size: 'M', note: '白色和浅蓝各一件。' } });

    /* 计时类：四种计时工具都有真实记录，并绑定待办、书和衣橱。 */
    add('番茄', { kind: 'focus', startedAt: at(0, 9, 10), durationS: 25 * 60, title: '整理答辩提纲', extra: { mode: 'focus' } });
    add('深度', { kind: 'focus', startedAt: at(0, 10, 0), durationS: 50 * 60, title: '完成产品原型说明', extra: { mode: 'deep' } });
    add('喘息', { kind: 'focus', startedAt: at(0, 15, 20), durationS: 5 * 60, title: '下午短暂休息', extra: { mode: 'break' } });
    add('正计时', { kind: 'focus', startedAt: at(1, 19, 10), durationS: 37 * 60, title: '整理衣橱搭配', extra: { mode: 'open' } });
    add('番茄', { kind: 'focus', startedAt: at(1, 9, 30), durationS: 25 * 60, title: '背单词', extra: { mode: 'focus' } });
    add('深度', { kind: 'focus', startedAt: at(2, 14, 0), durationS: 50 * 60, title: '写实验报告', extra: { mode: 'deep' } });
    add('正计时', { kind: 'focus', startedAt: at(3, 10, 15), durationS: 65 * 60, title: '拍摄演示素材', extra: { mode: 'open' } });
    add('番茄', { kind: 'focus', startedAt: at(4, 20, 0), durationS: 25 * 60, title: '准备答辩问答', extra: { mode: 'focus' } });
    if (t1) add('深度', { kind: 'focus', startedAt: at(5, 9, 0), durationS: 50 * 60, refId: t1.id, code: t1.code, title: '推进：完成黑客松现场演示脚本', extra: { mode: 'deep' } });
    if (book1) add('番茄', { kind: 'focus', startedAt: at(6, 21, 0), durationS: 25 * 60, refId: book1.id, code: book1.code, title: '阅读《原则》', extra: { mode: 'focus' } });

    /* 读数类：每个指标都有连续数据，图表和本周摘要不会空白。 */
    var temps = [36.4, 36.7, 36.6, 36.9, 36.5, 36.8, 36.6];
    var weights = [64.2, 64.0, 63.9, 64.1, 63.8, 63.7, 63.6];
    var moods = [4, 3, 5, 4, 3, 4, 4];
    var sleeps = [7.2, 7.8, 6.8, 8.1, 7.4, 7.0, 7.6];
    var steps = [6200, 8100, 5400, 9600, 7300, 10200, 8800];
    temps.forEach(function (v, d) { add('体温', { kind: 'sample', startedAt: at(d, 8, 5), durationS: 0, title: '晨起体温', extra: { value: v, unit: '°C', site: '腋温' } }); });
    weights.forEach(function (v, d) { add('体重', { kind: 'sample', startedAt: at(d, 7, 40), durationS: 0, title: '晨起体重', extra: { value: v, unit: 'kg' } }); });
    var moodContexts = [
      { emotions: ['平静', '满足'], factors: ['家人', '睡眠'], note: '晚上和家人吃了饭。' },
      { emotions: ['疲惫', '压力大'], factors: ['工作'], note: '会议比较多。' },
      { emotions: ['开心', '期待'], factors: ['朋友', '运动'], note: '下班后走了走，和朋友聊了一会儿。' },
      { emotions: ['平静'], factors: ['阅读', '独处'], note: '读了一会儿书。' },
      { emotions: ['焦虑'], factors: ['工作', '学习'], note: '事情有点多，一件一件来。' },
      { emotions: ['满足', '感激'], factors: ['朋友', '饮食'], note: '和朋友吃了一顿饭。' },
      { emotions: ['开心', '有活力'], factors: ['运动', '睡眠'], note: '睡得不错，白天散步了。' }
    ];
    moods.forEach(function (v, d) {
      var when = d === 0 ? new Date(Math.min(at(0, 21, 30).getTime(), Date.now() - 60000)) : at(d, 21, 30);
      var context = moodContexts[d] || {};
      add('心情', { kind: 'sample', startedAt: when, durationS: 0, title: '心情 ' + v + '分 · ' + (v >= 4 ? '不错' : v === 3 ? '一般' : '偏低'), note: context.note || '', extra: { value: v, unit: '分', schema: 'mood-v1', emotions: context.emotions || [], factors: context.factors || [] } });
    });
    sleeps.forEach(function (v, d) { add('睡眠', { kind: 'sample', startedAt: at(d + 1, 23, 10), durationS: 0, title: '睡眠记录', extra: { value: v, unit: 'h' } }); });
    steps.forEach(function (v, d) { add('步数', { kind: 'sample', startedAt: at(d, 19, 20), durationS: 0, title: '步行活动', extra: { value: v, unit: '步', activity: d % 2 ? '快走' : '步行', durationMin: 38 + d * 3 } }); });
    for (var wd = 0; wd < 7; wd++) {
      [2, 3, 2].forEach(function (v, i) {
        add('喝水', { kind: 'sample', startedAt: at(wd, 8 + i * 4, 15), durationS: 0, title: '喝水 ' + v + ' 杯', extra: { value: v, unit: '杯', ml: v * 250 } });
      });
    }
    /* 咖啡 / 饮料也属于读数工具，演示目录不能出现“有工具但无示例”。 */
    add('咖啡', { kind: 'sample', startedAt: at(0, 9, 10), durationS: 0, title: '美式 240ml', extra: { value: 1, unit: '杯', volumeMl: 240, waterMl: 240, caffeineMg: 144, source: 'catalog' } });
    add('咖啡', { kind: 'sample', startedAt: at(2, 10, 0), durationS: 0, title: '拿铁 300ml', extra: { value: 1, unit: '杯', volumeMl: 300, waterMl: 300, caffeineMg: 75, source: 'catalog' } });
    add('饮料', { kind: 'sample', startedAt: at(1, 15, 20), durationS: 0, title: '橙汁 300ml', extra: { value: 300, unit: 'ml', waterMl: 300, energyKcal: 135, sugarG: 27, sodiumMg: 9, caffeineMg: 0, sugarType: 'total' } });
    add('饮料', { kind: 'sample', startedAt: at(4, 16, 10), durationS: 0, title: '无糖茶 500ml', extra: { value: 500, unit: 'ml', waterMl: 500, energyKcal: 0, sugarG: 0, sodiumMg: 10, caffeineMg: 60, sugarType: 'added' } });
    add('里程', { kind: 'sample', startedAt: at(0, 18, 30), durationS: 0, title: '傍晚慢跑', extra: { value: 5.2, unit: 'km', activity: '跑步', durationMin: 34 } });
    add('里程', { kind: 'sample', startedAt: at(2, 7, 50), durationS: 0, title: '骑车通勤', extra: { value: 11.4, unit: 'km', activity: '骑行', durationMin: 42 } });
    add('里程', { kind: 'sample', startedAt: at(4, 19, 0), durationS: 0, title: '公园散步', extra: { value: 3.8, unit: 'km', activity: '步行', durationMin: 51 } });
    add('里程', { kind: 'sample', startedAt: at(6, 9, 10), durationS: 0, title: '周末骑行', extra: { value: 18.6, unit: 'km', activity: '骑行', durationMin: 66 } });
    var meals = [
      [['燕麦牛奶', 315, '早餐', 14, 9, 45, 5], ['鸡胸饭', 620, '午餐', 43, 16, 68, 4], ['番茄鸡蛋面', 540, '晚餐', 24, 15, 72, 4]],
      [['全麦面包', 250, '早餐', 10, 5, 40, 6], ['牛肉饭', 680, '午餐', 38, 20, 76, 3], ['三文鱼沙拉', 460, '晚餐', 32, 24, 28, 6]],
      [['豆浆油条', 410, '早餐', 13, 18, 48, 2], ['鸡肉卷', 560, '午餐', 31, 17, 62, 4], ['虾仁豆腐', 390, '晚餐', 29, 14, 32, 3]],
      [['牛奶燕麦', 330, '早餐', 15, 10, 42, 5], ['食堂套餐', 720, '午餐', 34, 25, 82, 4], ['蔬菜汤面', 430, '晚餐', 18, 11, 61, 4]],
      [['鸡蛋三明治', 360, '早餐', 19, 13, 39, 3], ['咖喱鸡饭', 700, '午餐', 36, 22, 84, 3], ['清蒸鱼', 420, '晚餐', 35, 12, 28, 2]],
      [['酸奶坚果', 290, '早餐', 12, 15, 28, 4], ['牛肉面', 650, '午餐', 33, 18, 78, 3], ['蔬菜火锅', 510, '晚餐', 26, 20, 45, 7]],
      [['煎蛋吐司', 340, '早餐', 16, 14, 36, 3], ['寿司拼盘', 590, '午餐', 27, 13, 78, 2], ['家常炒菜', 480, '晚餐', 22, 18, 49, 5]]
    ];
    meals.forEach(function (dayMeals, d) {
      dayMeals.forEach(function (m, i) {
        add('卡路里', { kind: 'sample', startedAt: at(d, [8, 12, 18][i], [10, 30, 40][i]), durationS: 0, title: m[0] + ' 100g', extra: { value: m[1], unit: 'kcal', name: m[0], grams: 100, meal: m[2], protein: m[3], fat: m[4], carbs: m[5], fiber: m[6], source: 'food-db' } });
      });
    });

    /* 周期工具：每个对象都有位置、周期、历史，部分带库存。 */
    var plant = entity('多肉', { kind: 'track', title: '窗台乙女心', status: 'open', meta: { cycleDays: 7, action: '浇水', location: '南阳台', notes: '夏季控水，避免暴晒', quantity: 1, unit: '盆', lowStock: 1 } });
    var plant2 = entity('多肉', { kind: 'track', title: '书桌生石花', status: 'open', meta: { cycleDays: 14, action: '浇水', location: '书房', notes: '干透再浇' } });
    add('多肉', { kind: 'care', startedAt: at(12, 9, 0), durationS: 0, refId: plant.id, code: plant.code, title: '浇水 · 窗台乙女心', note: '浇透，盆底出水' });
    add('多肉', { kind: 'care', startedAt: at(5, 9, 15), durationS: 0, refId: plant.id, code: plant.code, title: '浇水 · 窗台乙女心', note: '只补了少量水' });
    add('多肉', { kind: 'care', startedAt: at(9, 10, 0), durationS: 0, refId: plant2.id, code: plant2.code, title: '浇水 · 书桌生石花', note: '沿盆边少量给水' });
    var fish = entity('鱼缸', { kind: 'track', title: '客厅草缸', status: 'open', meta: { cycleDays: 3, action: '换水', location: '客厅', notes: '每次换三分之一，水温接近原缸', quantity: 2, unit: '桶', lowStock: 1 } });
    [7, 4, 1].forEach(function (d, i) { add('鱼缸', { kind: 'care', startedAt: at(d, 20, 0), durationS: 0, refId: fish.id, code: fish.code, title: '换水 · 客厅草缸', note: i === 2 ? '状态稳定，过滤棉也冲洗了' : '换水三分之一' }); });
    var litter = entity('猫砂', { kind: 'track', title: '猫砂盆 A', status: 'doing', meta: { cycleDays: 14, action: '全换', location: '卫生间', notes: '豆腐砂，两袋刚好', quantity: 1, unit: '袋', lowStock: 2 } });
    add('猫砂', { kind: 'care', startedAt: at(15, 21, 0), durationS: 0, refId: litter.id, code: litter.code, title: '全换 · 猫砂盆 A', note: '清洗盆体并晾干' });
    var filter = entity('滤芯', { kind: 'track', title: '厨房净水器', status: 'open', meta: { cycleDays: 30, action: '更换', location: '厨房水槽下', notes: '型号 A3-800G', quantity: 0, unit: '支', lowStock: 1 } });
    add('滤芯', { kind: 'care', startedAt: at(36, 10, 0), durationS: 0, refId: filter.id, code: filter.code, title: '更换 · 厨房净水器', note: '更换后放水 10 分钟' });
    var stretch = entity('每日打卡', { kind: 'track', title: '晨间拉伸', status: 'open', meta: { cycleDays: 1, action: '打卡', location: '卧室', notes: '10 分钟肩颈和髋部' } });
    var walk = entity('每日打卡', { kind: 'track', title: '晚饭后散步', status: 'open', meta: { cycleDays: 1, action: '打卡', location: '小区', notes: '至少 20 分钟' } });
    for (var day = 0; day < 7; day++) add('每日打卡', { kind: 'care', startedAt: at(day, 7, 20), durationS: 0, refId: stretch.id, code: stretch.code, title: '打卡 · 晨间拉伸', note: day % 2 ? '肩颈明显松了一点' : '完成 10 分钟' });
    [0, 1, 3, 5].forEach(function (d) { add('每日打卡', { kind: 'care', startedAt: at(d, 19, 40), durationS: 0, refId: walk.id, code: walk.code, title: '打卡 · 晚饭后散步', note: '绕小区两圈' }); });
    var bedding = entity('换洗', { kind: 'track', title: '主卧床单', status: 'open', meta: { cycleDays: 7, action: '洗衣', location: '主卧', notes: '浅色床单，40℃ 洗涤' } });
    var towel = entity('换洗', { kind: 'track', title: '浴室毛巾', status: 'doing', meta: { cycleDays: 3, action: '换洗', location: '浴室', notes: '白色毛巾单独洗' } });
    add('换洗', { kind: 'care', startedAt: at(9, 11, 0), durationS: 0, refId: bedding.id, code: bedding.code, title: '洗衣 · 主卧床单', note: '已换洗并晾晒' });
    add('换洗', { kind: 'care', startedAt: at(4, 20, 30), durationS: 0, refId: towel.id, code: towel.code, title: '换洗 · 浴室毛巾', note: '旧毛巾转入清洁区' });

    /* 衣橱：在穿、待洗、收纳三种状态都有样本。 */
    var coat = entity('衣橱', { kind: 'item', title: '米色风衣', status: 'open', meta: { category: '外套', size: 'M', season: '春秋', color: '米白', wears: 6, wearsSinceWash: 2, washes: 1, lastWorn: at(2, 8, 30).toISOString(), lastWashed: at(9, 20, 0).toISOString(), outfit: '白衬衫 + 直筒牛仔裤' } });
    var knit = entity('衣橱', { kind: 'item', title: '深蓝针织衫', status: 'doing', meta: { category: '上衣', size: 'M', season: '冬季', color: '深蓝', wears: 11, wearsSinceWash: 3, washes: 2, lastWorn: at(1, 9, 20).toISOString(), lastWashed: at(6, 21, 0).toISOString(), outfit: '灰西裤 / 半身裙' } });
    entity('衣橱', { kind: 'item', title: '白色运动鞋', status: 'open', meta: { category: '鞋履', size: '42', season: '四季', color: '白色', wears: 18, wearsSinceWash: 4, washes: 3, lastWorn: at(0, 8, 10).toISOString(), lastWashed: at(5, 18, 0).toISOString(), outfit: '牛仔裤 / 运动裤' } });
    entity('衣橱', { kind: 'item', title: '黑色西裤', status: 'done', meta: { category: '裤装', size: 'M', season: '四季', color: '黑色', wears: 9, wearsSinceWash: 0, washes: 4, lastWorn: at(18, 9, 0).toISOString(), lastWashed: at(17, 19, 0).toISOString(), outfit: '白衬衫 + 乐福鞋', doneAt: at(10, 20, 0).toISOString() } });
    entity('衣橱', { kind: 'item', title: '羊毛围巾', status: 'open', meta: { category: '配饰', size: '均码', season: '冬季', color: '驼色', wears: 3, wearsSinceWash: 1, washes: 1, lastWorn: at(12, 7, 45).toISOString(), lastWashed: at(20, 16, 0).toISOString(), outfit: '深色大衣' } });
    add('衣橱', { kind: 'wear', startedAt: at(2, 8, 30), durationS: 0, refId: coat.id, code: coat.code, title: '穿着：米色风衣', note: '搭配：白衬衫 + 直筒牛仔裤' });
    add('衣橱', { kind: 'wear', startedAt: at(1, 9, 20), durationS: 0, refId: knit.id, code: knit.code, title: '穿着：深蓝针织衫', note: '搭配：灰西裤' });
    add('衣橱', { kind: 'laundry', startedAt: at(6, 21, 0), durationS: 0, refId: knit.id, code: knit.code, title: '洗护：深蓝针织衫', note: '冷水手洗' });

    App.Store.setSettings({ dataMode: 'day', demoWorkspace: asDemo, showcaseSeedV1: true });
  }

  function ymd(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function nightWorkerProfile() {
    return {
      name: '林默·合成演示', avatar: '🛠️', focus: 'work', focusTitle: '工作节奏',
      goals: ['sleep', 'todo', 'focus', 'water'],
      boardOrder: ['0006', '0007', '0005', '0001', '0004', '0003', '0002', '0008'],
      sex: 'unspecified', age: 27, heightCm: 175, weightKg: 70, activity: 'low',
      sleepTarget: 8, feedbackStyle: 'balanced',
      baselineNotes: '人工合成演示档案：用于展示连续加班、睡眠债、咖啡因、补觉、裁决与结果回流，不是真人数据。',
      syntheticDemo: true
    };
  }

  function findNightWorker() {
    var list = App.Accounts.list();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === 'demo_night_worker_v1' || list[i].name === '林默·合成演示') return list[i];
    }
    return null;
  }

  /** 打开或重建 14 天合成演示档案；原有“演示工作区”流程保持不变。 */
  function prepareNightWorker(exclusive) {
    if (exclusive && App.Accounts && App.Accounts.remove) {
      App.Accounts.list().slice().forEach(function (a) {
        try { App.Accounts.remove(a.id); } catch (e) {}
      });
    }
    var existing = findNightWorker();
    var account;
    if (existing) {
      account = existing;
      App.Accounts.switchTo(existing.id);
      try { localStorage.removeItem(App.Accounts.dataKeyFor(existing.id)); } catch (e) {}
    } else {
      account = App.Accounts.createBlank(nightWorkerProfile());
    }
    try {
      localStorage.removeItem(PENDING);
      localStorage.setItem(NIGHT_PENDING, '1');
      sessionStorage.setItem('helperbox.session.v1', '1');
    } catch (e) {}
    try {
      if (global.history && global.history.replaceState) global.history.replaceState(null, '', '/index.html');
    } catch (e) {}
    global.location.reload();
  }

  /**
   * 连续 14 天的合成生活轨迹：
   * 普通模式有饮水、专注、心情、待办；熬夜模式有主睡、自评、咖啡因、
   * 补觉、次日代价、收尾、当前真实裁决、采用方案和实际结果。
   */
  function seedNightWorkerDemo() {
    /* 14 天演示锚定到「截至昨天」的完整历史，而非「今天」：
       若以今天为锚点，凌晨/上午重置时「今天」的主睡醒来、补觉、清醒度、
       当前裁决以及白天的专注/心情都晚于「现在」，会被账本判为未来记录拒收，
       或钳到 now 后与主睡重叠，导致一键重置失败（P0-10 全天不成立）。
       把基准整体前移一天后，14 夜与全部事件严格落在「现在」之前；
       局部同名函数遮蔽全局 at/safePast/dateOnly，使函数内所有调用同口径。 */
    var anchor = new Date();
    anchor.setDate(anchor.getDate() - 1);
    function at(daysAgo, hour, minute) {
      var d = new Date(anchor.getTime());
      d.setDate(d.getDate() - daysAgo);
      d.setHours(hour || 9, minute || 0, 0, 0);
      return d;
    }
    function safePast(daysAgo, hour, minute) {
      var d = at(daysAgo, hour, minute);
      var now = new Date();
      if (d.getTime() > now.getTime() - 60000) d = new Date(now.getTime() - 5 * 60000);
      return d;
    }
    function dateOnly(daysAgo) {
      var d = new Date(anchor.getTime());
      d.setDate(d.getDate() - daysAgo);
      return ymd(d);
    }
    if (!App.Store || !App.Night || !App.Night.data) throw new Error('夜间演示数据所需模块尚未就绪');
    var N = App.Night.data;
    var currentProfile = App.Accounts && App.Accounts.profile ? App.Accounts.profile() : null;
    if (currentProfile && currentProfile.name === '林默·合成演示' && !currentProfile.syntheticDemo &&
      App.Accounts && App.Accounts.saveProfile) {
      App.Accounts.saveProfile(Object.assign({}, currentProfile, { syntheticDemo: true }));
    }
    App.Store.setDataMode('day');
    App.Store.setSettings({
      dataMode: 'day', activeMode: 'day', dayCutoverHour: 0,
      demoWorkspace: true, syntheticDemo: true, syntheticDays: 14
    });

    var durations = [8.2, 7.8, 7.4, 7.0, 6.6, 6.2, 5.8, 5.4, 5.0, 4.8, 8.1, 6.0, 5.5, 6.3];
    var bedMinutes = [10, 20, 25, 30, 40, 50, 55, 45, 35, 25, 5, 20, 30, 40];
    var alerts = [4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 4, 3, 2, 2];
    var caffeine = [0, 80, 100, 120, 140, 160, 180, 200, 220, 240, 0, 160, 200, 240];
    var drowsy = [1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 2, 3, 4, 4];
    var mistakes = [0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 0];
    var naps = [0, 0, 0, 0, 0, 0, 20, 0, 20, 20, 30, 20, 15, 10];
    var nightKeys = [];

    for (var i = 0; i < 14; i++) {
      var daysAgo = 13 - i;
      var wakeDay = new Date(anchor.getTime());
      wakeDay.setHours(0, 0, 0, 0);
      wakeDay.setDate(wakeDay.getDate() - daysAgo);
      var bed = new Date(wakeDay.getTime());
      bed.setDate(bed.getDate() - 1);
      bed.setHours(23, bedMinutes[i], 0, 0);
      var wake = new Date(bed.getTime() + durations[i] * 3600000);
      var key = ymd(bed);
      nightKeys.push(key);

      N.writeSleepTimes({
        bedAt: bed, attemptAt: bed, wakeAt: wake, outOfBedAt: wake,
        hours: durations[i], latencyMin: 15, wasoMin: i > 8 ? 25 : 10, awakenings: i > 8 ? 2 : 1
      }, { nightKey: key });
      N.writeAlertness(alerts[i], { at: wake, nightKey: key });

      if (caffeine[i] > 0) {
        var doseAt = new Date(bed.getTime() - 40 * 60000);
        N.writeIntake({
          title: i < 7 ? '晚间美式' : (i < 11 ? '双份浓缩' : '深夜能量饮料'),
          kcal: 10, caffeineMg: caffeine[i], at: doseAt
        }, { nightKey: key });
      }

      N.writeDayCost({
        drowsy: drowsy[i], mistake: mistakes[i] === 1,
        napMin: naps[i] || 0,
        note: drowsy[i] >= 4 ? '下午明显脑雾，评审时反应变慢。' : '按计划推进，晚上继续收尾。'
      }, { nightKey: key });

      if (naps[i]) {
        var napAt = new Date(wakeDay.getTime());
        napAt.setHours(14, 0, 0, 0);
        var napEnd = new Date(napAt.getTime() + naps[i] * 60000);
        var plan = App.Store.addEvent({
          code: '0005', kind: 'napPlan', toolId: null, durationS: 0,
          title: '补觉 ' + naps[i] + ' 分钟', startedAt: napAt.toISOString(),
          extra: { targetAt: napAt.toISOString(), minutes: naps[i], endsAt: napEnd.toISOString(), nightKey: key }
        });
        N.completeNap(plan.id, { actualMinutes: Math.max(5, naps[i] - (i % 3 === 0 ? 5 : 0)) });
      }

      if (i < 13) {
        var reviewAt = new Date(wakeDay.getTime());
        reviewAt.setHours(9, 0, 0, 0);
        App.Store.addEvent({
          code: '0005', kind: 'nightReview', toolId: null, durationS: 0,
          title: '收尾', note: drowsy[i] >= 4 ? '这一夜靠咖啡硬顶，第二天代价很重。' : '按收尾时间离开工作。',
          startedAt: reviewAt.toISOString(),
          extra: { nightKey: key, dawnAt: new Date(wakeDay).toISOString(), debtBefore: Math.max(0, 8 - durations[i]) }
        });
      }

      add('深度', { kind: 'focus', startedAt: at(daysAgo, 10, 0), durationS: 50 * 60, title: '版本开发与代码审查', extra: { mode: 'deep' } });
      add('番茄', { kind: 'focus', startedAt: daysAgo === 0 ? at(0, 8, 50) : at(daysAgo, 15, 20), durationS: 25 * 60, title: '缺陷修复', extra: { mode: 'focus' } });
      add('喝水', { kind: 'sample', startedAt: at(daysAgo, 11, 10), durationS: 0, title: '上午喝水 2 杯', extra: { value: 2, unit: '杯', ml: 500 } });
      add('心情', { kind: 'sample', startedAt: daysAgo === 0 ? at(0, 11, 30) : at(daysAgo, 20, 30), durationS: 0, title: '心情 ' + alerts[i] + ' 分', note: drowsy[i] >= 4 ? '疲惫，但版本还没发。' : '节奏基本可控。', extra: { value: alerts[i], unit: '分', schema: 'mood-v1', emotions: drowsy[i] >= 4 ? ['疲惫'] : ['平静'], factors: ['工作', '睡眠'] } });
    }

    /* 普通模式横向覆盖：连续指标、四种专注、咖啡/饮料、饮食与活动。 */
    var weights14 = [70.4, 70.3, 70.2, 70.2, 70.1, 70.0, 70.0, 69.9, 69.9, 69.8, 69.8, 69.7, 69.7, 69.6];
    var temps14 = [36.5, 36.4, 36.6, 36.5, 36.7, 36.6, 36.6, 36.7, 36.5, 36.6, 36.4, 36.5, 36.6, 36.5];
    var steps14 = [6840, 7420, 8120, 9150, 7680, 6230, 5580, 4910, 4360, 3880, 9040, 5420, 4730, 6110];
    var distance14 = [4.8, 5.4, 6.1, 7.0, 5.9, 4.5, 4.0, 3.6, 3.2, 2.8, 7.3, 3.9, 3.4, 4.4];
    var morningCoffee14 = [0, 0, 80, 90, 100, 120, 150, 160, 120, 100, 0, 90, 120, 140];
    for (var md = 0; md < 14; md++) {
      var mi = 13 - md;
      add('喘息', { kind: 'focus', startedAt: safePast(md, 9, 20), durationS: 5 * 60, title: '站起来走动与闭眼休息', extra: { mode: 'break' } });
      add('正计时', { kind: 'focus', startedAt: safePast(md, 9, 40), durationS: (28 + md % 5) * 60, title: '自由处理零散问题', extra: { mode: 'open' } });
      add('体重', { kind: 'sample', startedAt: safePast(md, 7, 40), durationS: 0, title: '晨起体重', extra: { value: weights14[md], unit: 'kg' } });
      add('体温', { kind: 'sample', startedAt: safePast(md, 8, 0), durationS: 0, title: '晨起体温', extra: { value: temps14[md], unit: '°C', site: '腋温' } });
      add('步数', { kind: 'sample', startedAt: safePast(md, 18, 0), durationS: 0, title: '当日步数', extra: { value: steps14[md], unit: '步', activity: '快走', durationMin: 35 } });
      add('里程', { kind: 'sample', startedAt: safePast(md, 18, 10), durationS: 0, title: md % 3 === 0 ? '通勤骑行' : '傍晚散步', extra: { value: distance14[md], unit: 'km', activity: md % 3 === 0 ? '骑行' : '步行', durationMin: 42 } });
      if (morningCoffee14[md]) {
        add('咖啡', {
          kind: 'sample', startedAt: safePast(md, 9, 10), durationS: 0,
          title: md % 2 ? '美式 240ml' : '拿铁 300ml',
          extra: { value: 1, unit: '杯', volumeMl: md % 2 ? 240 : 300, waterMl: md % 2 ? 240 : 300, caffeineMg: morningCoffee14[md], source: 'catalog' }
        });
      }
      if (md % 3 === 0) {
        add('饮料', {
          kind: 'sample', startedAt: safePast(md, 15, 10), durationS: 0,
          title: md % 2 ? '无糖茶 500ml' : '橙汁 300ml',
          extra: { value: md % 2 ? 500 : 300, unit: 'ml', waterMl: md % 2 ? 500 : 300, energyKcal: md % 2 ? 0 : 135, sugarG: md % 2 ? 0 : 27, sodiumMg: 10, caffeineMg: md % 2 ? 60 : 0, sugarType: md % 2 ? 'added' : 'total' }
        });
      }
      add('卡路里', { kind: 'sample', startedAt: safePast(md, 8, 10), durationS: 0, title: md % 2 ? '燕麦牛奶' : '鸡蛋吐司', extra: { value: md % 2 ? 315 : 340, unit: 'kcal', name: md % 2 ? '燕麦牛奶' : '鸡蛋吐司', grams: 100, meal: '早餐', protein: 15, fat: 10, carbs: 42, fiber: 4, source: 'synthetic-food-db' } });
      add('卡路里', { kind: 'sample', startedAt: safePast(md, 11, 50), durationS: 0, title: md % 2 ? '鸡胸饭' : '牛肉饭', extra: { value: md % 2 ? 620 : 680, unit: 'kcal', name: md % 2 ? '鸡胸饭' : '牛肉饭', grams: 100, meal: '午餐', protein: 36, fat: 18, carbs: 72, fiber: 4, source: 'synthetic-food-db' } });
      if (md > 0) {
        add('卡路里', { kind: 'sample', startedAt: at(md, 18, 30), durationS: 0, title: md % 2 ? '番茄鸡蛋面' : '清蒸鱼配蔬菜', extra: { value: md % 2 ? 540 : 420, unit: 'kcal', name: md % 2 ? '番茄鸡蛋面' : '清蒸鱼配蔬菜', grams: 100, meal: '晚餐', protein: 28, fat: 12, carbs: 48, fiber: 5, source: 'synthetic-food-db' } });
      }
    }

    /* 阅读与影音：既有对象，也有历史。 */
    var book1 = entity('书单', { kind: 'item', title: '《系统之美》', status: 'doing', meta: { pagesRead: 168, pagesTotal: 320, rating: 4, note: '重点看反馈回路与延迟。' } });
    var book2 = entity('书单', { kind: 'item', title: '《深度工作》', status: 'done', meta: { pagesRead: 268, pagesTotal: 268, rating: 5, note: '熟悉的观点很多，但案例可读。', doneAt: at(8, 22, 0).toISOString() } });
    var book3 = entity('书单', { kind: 'item', title: '《设计心理学》', status: 'open', meta: { pagesRead: 24, pagesTotal: 360, rating: 0, note: '下一本接着读。' } });
    [1, 3, 5, 7, 9, 11, 13].forEach(function (d, idx) {
      add('阅读页数', { kind: 'sample', startedAt: at(d, 21, 20), durationS: 0, refId: idx % 3 === 2 ? book2.id : book1.id, code: idx % 3 === 2 ? book2.code : book1.code, title: '阅读 ' + (18 + idx * 2) + ' 页', extra: { value: 18 + idx * 2, unit: '页', bookTitle: idx % 3 === 2 ? book2.title : book1.title } });
    });
    entity('影单', { kind: 'item', title: '《沙丘 2》', status: 'done', meta: { year: 2024, rating: 5, note: '大银幕体验很好。', doneAt: at(10, 22, 0).toISOString() } });
    entity('影单', { kind: 'item', title: '《机器人之梦》', status: 'open', meta: { year: 2023, rating: 0, note: '周末候选。' } });
    entity('影单', { kind: 'item', title: '《周处除三害》', status: 'done', meta: { year: 2023, rating: 4, note: '节奏很稳。' } });

    /* 购物与衣物：待买、在穿、待洗、完成都存在。 */
    entity('想买', { kind: 'item', title: '显示器支架', status: 'open', meta: { price: 329, quantity: 1, priority: '高', note: '想把桌面抬高。' } });
    entity('想买', { kind: 'item', title: '护腕鼠标垫', status: 'done', meta: { price: 79, quantity: 1, priority: '中', note: '已买，缓解手腕压力。', doneAt: at(6, 20, 0).toISOString() } });
    entity('买菜', { kind: 'item', title: '鸡胸肉', status: 'open', meta: { price: 16.8, quantity: 2, priority: '高', note: '分装冷冻' } });
    entity('买菜', { kind: 'item', title: '牛奶', status: 'open', meta: { price: 12, quantity: 1, priority: '中' } });
    entity('买菜', { kind: 'item', title: '西兰花', status: 'done', meta: { price: 8.5, quantity: 1, priority: '中' } });
    entity('买衣', { kind: 'item', title: '连帽卫衣', status: 'done', meta: { price: 199, quantity: 1, priority: '中', size: 'M', note: '居家办公常穿。', doneAt: at(12, 18, 0).toISOString() } });
    entity('买衣', { kind: 'item', title: '通勤衬衫', status: 'open', meta: { price: 229, quantity: 1, priority: '中', size: 'M' } });
    var hoodie = entity('衣橱', { kind: 'item', title: '灰色连帽卫衣', status: 'doing', meta: { category: '上衣', size: 'M', season: '四季', color: '灰色', wears: 8, wearsSinceWash: 2, washes: 2, lastWorn: at(1, 9, 0).toISOString(), lastWashed: at(5, 21, 0).toISOString(), outfit: '居家办公' } });
    var shirt = entity('衣橱', { kind: 'item', title: '浅蓝通勤衬衫', status: 'open', meta: { category: '上衣', size: 'M', season: '春秋', color: '浅蓝', wears: 5, wearsSinceWash: 1, washes: 1, lastWorn: at(2, 9, 0).toISOString(), lastWashed: at(4, 20, 0).toISOString() } });
    entity('衣橱', { kind: 'item', title: '黑色长裤', status: 'done', meta: { category: '裤装', size: 'M', season: '四季', color: '黑色', wears: 12, washes: 4 } });
    entity('衣橱', { kind: 'item', title: '深蓝防风外套', status: 'open', meta: { category: '外套', size: 'L', season: '秋冬', color: '深蓝', wears: 7, wearsSinceWash: 1, washes: 2, lastWorn: at(4, 8, 30).toISOString() } });
    entity('衣橱', { kind: 'item', title: '白色运动鞋', status: 'doing', meta: { category: '鞋履', size: '42', season: '四季', color: '白色', wears: 16, wearsSinceWash: 4, washes: 3, lastWorn: at(0, 8, 20).toISOString() } });
    entity('衣橱', { kind: 'item', title: '灰色家居套装', status: 'open', meta: { category: '家居', size: 'L', season: '四季', color: '灰色', wears: 9, wearsSinceWash: 2, washes: 3 } });
    add('衣橱', { kind: 'wear', startedAt: at(1, 9, 0), durationS: 0, refId: hoodie.id, code: hoodie.code, title: '穿着：灰色连帽卫衣', note: '居家办公' });
    add('衣橱', { kind: 'wear', startedAt: at(2, 9, 0), durationS: 0, refId: shirt.id, code: shirt.code, title: '穿着：浅蓝通勤衬衫' });
    add('衣橱', { kind: 'laundry', startedAt: at(5, 21, 0), durationS: 0, refId: hoodie.id, code: hoodie.code, title: '洗护：灰色连帽卫衣', note: '冷水机洗' });

    /* 照料、周期、习惯与换洗。 */
    var plant = entity('多肉', { kind: 'track', title: '窗台乙女心', status: 'open', meta: { cycleDays: 7, action: '浇水', location: '南阳台', quantity: 1, unit: '盆', lowStock: 1 } });
    add('多肉', { kind: 'care', startedAt: at(9, 9, 0), durationS: 0, refId: plant.id, code: plant.code, title: '浇水 · 窗台乙女心', note: '沿盆边浇透' });
    add('多肉', { kind: 'care', startedAt: at(2, 9, 0), durationS: 0, refId: plant.id, code: plant.code, title: '浇水 · 窗台乙女心', note: '少量补水' });
    var fish = entity('鱼缸', { kind: 'track', title: '客厅草缸', status: 'open', meta: { cycleDays: 7, action: '换水', location: '客厅', notes: '每次换三分之一', quantity: 2, unit: '桶', lowStock: 1 } });
    add('鱼缸', { kind: 'care', startedAt: at(10, 20, 0), durationS: 0, refId: fish.id, code: fish.code, title: '换水 · 客厅草缸', note: '水温保持一致' });
    add('鱼缸', { kind: 'care', startedAt: at(3, 20, 0), durationS: 0, refId: fish.id, code: fish.code, title: '换水 · 客厅草缸', note: '换水三分之一' });
    var litter = entity('猫砂', { kind: 'track', title: '猫砂盆 A', status: 'doing', meta: { cycleDays: 14, action: '全换', location: '卫生间', quantity: 1, unit: '袋', lowStock: 2 } });
    add('猫砂', { kind: 'care', startedAt: at(11, 21, 0), durationS: 0, refId: litter.id, code: litter.code, title: '全换 · 猫砂盆 A', note: '清洗后晾干' });
    add('猫砂', { kind: 'care', startedAt: at(3, 21, 10), durationS: 0, refId: litter.id, code: litter.code, title: '全换 · 猫砂盆 A', note: '周末清理' });
    var filter = entity('滤芯', { kind: 'track', title: '厨房净水器', status: 'open', meta: { cycleDays: 30, action: '更换', location: '厨房水槽下', quantity: 0, unit: '支', lowStock: 1 } });
    add('滤芯', { kind: 'care', startedAt: at(13, 10, 0), durationS: 0, refId: filter.id, code: filter.code, title: '更换 · 厨房净水器', note: '更换后冲洗十分钟' });
    var habit = entity('每日打卡', { kind: 'track', title: '下班后拉伸', status: 'open', meta: { cycleDays: 1, action: '打卡', location: '卧室', notes: '肩颈和髋部十分钟' } });
    [0, 1, 2, 3, 4, 5, 6, 7, 9, 11].forEach(function (d) {
      add('每日打卡', { kind: 'care', startedAt: d === 0 ? safePast(0, 9, 5) : at(d, 19, 40), durationS: 0, refId: habit.id, code: habit.code, title: '打卡 · 下班后拉伸', note: d % 2 ? '完成十分钟' : '肩颈松了一点' });
    });
    var bedding = entity('换洗', { kind: 'track', title: '主卧床单', status: 'open', meta: { cycleDays: 7, action: '洗衣', location: '主卧', notes: '每周换一次' } });
    var towel = entity('换洗', { kind: 'track', title: '浴室毛巾', status: 'doing', meta: { cycleDays: 3, action: '换洗', location: '浴室', notes: '高温洗涤' } });
    add('换洗', { kind: 'care', startedAt: at(8, 11, 0), durationS: 0, refId: bedding.id, code: bedding.code, title: '洗衣 · 主卧床单' });
    add('换洗', { kind: 'care', startedAt: at(2, 20, 30), durationS: 0, refId: towel.id, code: towel.code, title: '换洗 · 浴室毛巾' });
    add('换洗', { kind: 'care', startedAt: at(12, 11, 15), durationS: 0, refId: bedding.id, code: bedding.code, title: '洗衣 · 主卧床单' });
    add('换洗', { kind: 'care', startedAt: at(6, 20, 20), durationS: 0, refId: towel.id, code: towel.code, title: '换洗 · 浴室毛巾' });

    var todo = tool('待办');
    if (todo) {
      entity('待办', { kind: 'item', title: '完成版本热修复说明', status: 'open', meta: { estimate: 60, dueDate: ymd(new Date()), project: '版本冲刺', tags: ['高优', '发布'] } });
      entity('待办', { kind: 'item', title: '整理上线复盘初稿', status: 'doing', meta: { estimate: 45, dueDate: ymd(new Date()), project: '版本冲刺', tags: ['复盘'] } });
      entity('待办', { kind: 'item', title: '准备明天早会材料', status: 'open', meta: { estimate: 25, dueDate: dateOnly(-1), project: '协作', tags: ['会议'] } });
      entity('待办', { kind: 'item', title: '提交发布检查表', status: 'done', meta: { estimate: 20, dueDate: dateOnly(8), doneAt: at(8, 17, 30).toISOString(), project: '版本冲刺', tags: ['发布'] } });
      entity('待办', { kind: 'item', title: '更新支付回调接口文档', status: 'open', meta: { estimate: 35, dueDate: dateOnly(2), project: '版本冲刺', tags: ['文档', '逾期'] } });
    }

    /* 人物族：关系、生日、联系节奏、来往、人情和关系图谱都非空。 */
    App.Store.registerKind('contact', { label: '来往', counts: false, show: true });
    App.Store.registerKind('favor', { label: '人情', counts: false, show: true });
    var peopleTool = null;
    (App.Store.tools('state', true) || []).some(function (t) {
      if (t.name === '人物') { peopleTool = t; return true; }
      return false;
    });
    if (!peopleTool) {
      peopleTool = App.Store.addTool({ cls: 'state', name: '人物', emoji: '👥', code: '0003' });
      App.Store.updateTool(peopleTool.id, { archived: true });
    }
    function birthNear(daysAhead, year) {
      var d = new Date();
      d.setDate(d.getDate() + daysAhead);
      return year + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    function person(title, meta) {
      return App.Store.addEntity({ kind: 'item', toolId: peopleTool.id, title: title, meta: meta || {} });
    }
    function contact(enId, daysAgo, channel, summary) {
      return App.Store.addEvent({
        kind: 'contact', toolId: peopleTool.id, refId: enId.id,
        code: peopleTool.code || '0003', title: channel, startedAt: at(daysAgo, 20, 10).toISOString(),
        durationS: 0, extra: { channel: channel, summary: summary || '' }
      });
    }
    function favor(enId, daysAgo, direction, amount, note) {
      return App.Store.addEvent({
        kind: 'favor', toolId: peopleTool.id, refId: enId.id,
        code: peopleTool.code || '0003', title: direction, startedAt: at(daysAgo, 19, 30).toISOString(),
        durationS: 0, extra: { direction: direction, amount: amount, note: note || '' }
      });
    }
    var mom = person('妈妈', { relation: 'family', details: '妈妈', cadenceDays: 7, birthday: birthNear(18, 1968), remindDays: 14, notes: '最近也在催我别总熬夜。', preferences: '喜欢清淡口味' });
    var dad = person('爸爸', { relation: 'family', details: '爸爸', cadenceDays: 14, birthday: birthNear(32, 1965), remindDays: 7, notes: '周末常一起散步。' });
    var zhou = person('周航', { relation: 'friend', details: '大学室友', cadenceDays: 14, birthday: birthNear(5, 1999), remindDays: 10, notes: '现在也在互联网公司做后端，最近刚换工作。', preferences: '喜欢手冲咖啡和徒步' });
    var chen = person('陈雨桐', { relation: 'colleague', details: '技术负责人', cadenceDays: 7, notes: '版本冲刺期间的主要协作人。', preferences: '沟通喜欢先看结论和证据' });
    var wang = person('王阿姨', { relation: 'other', details: '邻居', cadenceDays: 30, birthday: birthNear(21, 1972), remindDays: 7, notes: '帮忙照看楼上的猫。', preferences: '喜欢水果，不吃辣' });
    var shen = person('沈墨', { relation: 'friend', details: '摄影朋友', cadenceDays: 30, notes: '周末偶尔一起拍照。' });
    App.Store.updateEntity(zhou.id, {
      meta: Object.assign({}, zhou.meta || {}, { links: [{ personId: chen.id, role: 'other' }] })
    });
    contact(mom, 1, 'text', '提醒我这周记得休息');
    contact(mom, 4, 'call', '聊了十分钟近况');
    contact(dad, 6, 'meet', '周末回家吃饭');
    contact(zhou, 5, 'meet', '一起吃午饭，聊了新工作');
    contact(zhou, 18, 'call', '讨论换工作的取舍');
    contact(chen, 2, 'text', '同步版本修复优先级');
    contact(chen, 8, 'meet', '发布复盘会');
    contact(wang, 12, 'text', '确认周末帮忙喂猫');
    contact(shen, 20, 'meet', '去江边拍夜景');
    favor(zhou, 10, 'receive', 300, '搬家时来帮忙');
    favor(zhou, 40, 'give', 500, '他结婚时随礼');
    favor(wang, 12, 'give', 120, '旅行带回的伴手礼');

    function decisionAt(nightKey, hour, minute) {
      var d = new Date(nightKey + 'T00:00:00');
      if (hour < 12) d.setDate(d.getDate() + 1);
      d.setHours(hour, minute || 0, 0, 0);
      return d;
    }

    /*
     * 历史与当前案件全部通过 Case.forNight 从同一事件账重建。
     * 不再为案件另造睡眠债、自评或咖啡因夹具；保存下来的只是当时裁决快照。
     */
    function saveLedgerCase(spec) {
      var when = spec.at;
      var deadline = new Date(when.getTime() + spec.deadlineMinutes * 60000);
      var ledgerBundle = App.Night.Case.forNight(spec.nightKey, {
        at: when,
        tasks: [{
          taskId: spec.taskId, title: spec.title,
          plannedMinutes: spec.plannedMinutes, minimumMinutes: spec.minimumMinutes,
          deadline: deadline.toISOString(), movable: spec.movable !== false,
          safetySensitive: spec.safetySensitive === true, cognitiveDemand: 'high'
        }]
      });
      var ledgerSaved = App.Night.Case.saveDecision(ledgerBundle);
      App.Night.Case.choosePlan(ledgerSaved.id, spec.choice);
      App.Night.Case.recordOutcome(ledgerSaved.id, {
        actualStopAt: new Date(when.getTime() + spec.stopAfterMinutes * 60000).toISOString(),
        nextDayRating: spec.nextDayRating,
        note: spec.note
      });
      return ledgerBundle;
    }

    saveLedgerCase({
      nightKey: nightKeys[12], at: decisionAt(nightKeys[12], 23, 30),
      taskId: 'history_task_review', title: '版本评审前夜整理材料',
      plannedMinutes: 80, minimumMinutes: 25, deadlineMinutes: 240,
      choice: 'minimum_viable', stopAfterMinutes: 20, nextDayRating: 3,
      note: '只保留最低交付，按计划提前收工。'
    });
    saveLedgerCase({
      nightKey: nightKeys[13], at: decisionAt(nightKeys[13], 1, 30),
      taskId: 'history_task_development', title: '连续短睡后继续开发',
      plannedMinutes: 90, minimumMinutes: 30, deadlineMinutes: 240,
      choice: 'recovery_first', stopAfterMinutes: 25, nextDayRating: 2,
      note: '采纳恢复优先，没有继续硬撑。'
    });
    saveLedgerCase({
      nightKey: nightKeys[13], at: decisionAt(nightKeys[13], 2, 0),
      taskId: 'history_task_safety', title: '凌晨操作实验设备',
      plannedMinutes: 40, minimumMinutes: 40, deadlineMinutes: 120,
      movable: false, safetySensitive: true,
      choice: 'recovery_first', stopAfterMinutes: 30, nextDayRating: 2,
      note: '安全任务停止执行，由同事接班。'
    });

    /* 当前真实案件同样从最后几夜的事件账现场重建。 */
    var latestNow = decisionAt(nightKeys[13], 2, 0);
    saveLedgerCase({
      nightKey: nightKeys[13], at: latestNow,
      taskId: 'demo_worker_release', title: '继续完成版本热修复说明',
      plannedMinutes: 90, minimumMinutes: 30, deadlineMinutes: 240,
      choice: 'recovery_first', stopAfterMinutes: 20, nextDayRating: 2,
      note: '采用恢复优先，只保留最低进度；没有继续硬撑到天亮。'
    });

    App.Store.setSettings({
      activeMode: 'day', dayCutoverHour: 0, demoWorkspace: true,
      syntheticDemo: true, syntheticDays: 14,
      syntheticSeedVersion: 5,
      syntheticScenarioNights: {
        approved: nightKeys[3],
        approved_with_cut: nightKeys[12],
        denied: nightKeys[13],
        safety_stop: nightKeys[13],
        unknown: '2019-12-31'
      }
    });
    var validation = validateNightWorkerDemo();
    if (!validation.ok) throw new Error('14天演示数据验收失败：' + validation.errors.join('；'));
    return {
      account: '林默·合成演示', days: 14,
      events: App.Store.queryEvents({}).length,
      entities: App.Store.entities().length,
      validation: validation
    };
  }

  /** 数据生成后的硬验收：28 工具非空、剧情最低密度、时间合法、裁决覆盖。 */
  function validateNightWorkerDemo() {
    var errors = [];
    var events = App.Store.queryEvents({}) || [];
    var entities = App.Store.entities() || [];
    var tools = (App.Store.tools() || []).filter(function (t) { return !t.archived; });
    var byName = {};
    tools.forEach(function (t) { byName[t.name] = t; });
    var eventCounts = {};
    var entityCounts = {};
    events.forEach(function (e) { if (e.toolId) eventCounts[e.toolId] = (eventCounts[e.toolId] || 0) + 1; });
    entities.forEach(function (e) { if (e.toolId) entityCounts[e.toolId] = (entityCounts[e.toolId] || 0) + 1; });

    var minimums = {
      '番茄': 8, '深度': 8, '喘息': 8, '正计时': 8, '待办': 5, '每日打卡': 10,
      '体温': 7, '体重': 7, '心情': 14, '睡眠': 14, '卡路里': 20, '喝水': 14,
      '咖啡': 8, '饮料': 4, '步数': 14, '里程': 8,
      '想买': 2, '买菜': 3, '买衣': 2, '衣橱': 5,
      '多肉': 3, '鱼缸': 3, '猫砂': 3, '滤芯': 2, '换洗': 6,
      '阅读页数': 6, '书单': 3, '影单': 3
    };
    var covered = [];
    Object.keys(minimums).forEach(function (name) {
      var tool = byName[name];
      if (!tool) { errors.push('缺少工具：' + name); return; }
      var count = (eventCounts[tool.id] || 0) + (entityCounts[tool.id] || 0);
      if (count < minimums[name]) errors.push(name + ' 仅 ' + count + ' 条，低于 ' + minimums[name]);
      else covered.push(name);
    });

    var mainSleep = events.filter(function (e) {
      return e.kind === 'sample' && e.extra && e.extra.bedAt && e.extra.wakeAt && !e.extra.nap;
    });
    var alertness = events.filter(function (e) { return e.kind === 'alertness'; });
    var caffeine = events.filter(function (e) { return e.extra && Number(e.extra.caffeineMg) > 0; });
    var napPlans = events.filter(function (e) { return e.kind === 'napPlan'; });
    var costs = events.filter(function (e) { return e.kind === 'dayCost'; });
    var decisions = events.filter(function (e) { return e.kind === 'decisionRecord'; });
    if (mainSleep.length !== 14) errors.push('主睡应为 14 夜，实际 ' + mainSleep.length);
    if (alertness.length < 14) errors.push('夜间自评少于 14 次');
    if (caffeine.length < 18) errors.push('咖啡因暴露记录过少：' + caffeine.length);
    if (napPlans.length < 5) errors.push('补觉计划少于 5 次');
    if (costs.length !== 14) errors.push('次日代价应为 14 条，实际 ' + costs.length);
    var peopleTool = null;
    (App.Store.tools('state', true) || []).forEach(function (t) {
      if (t.name === '人物') peopleTool = t;
    });
    var peopleEntities = peopleTool ? entities.filter(function (e) { return e.toolId === peopleTool.id; }) : [];
    var contactEvents = events.filter(function (e) { return e.kind === 'contact'; });
    var favorEvents = events.filter(function (e) { return e.kind === 'favor'; });
    var linkCount = peopleEntities.reduce(function (sum, e) {
      return sum + ((e.meta && Array.isArray(e.meta.links)) ? e.meta.links.length : 0);
    }, 0);
    if (peopleEntities.length < 5) errors.push('人物对象少于 5 个');
    if (contactEvents.length < 8) errors.push('人物来往少于 8 条');
    if (favorEvents.length < 2) errors.push('人情记录少于 2 条');
    if (linkCount < 1) errors.push('人物关系图谱没有连线');

    var verdicts = {};
    decisions.forEach(function (d) {
      if (d.extra && d.extra.verdict) verdicts[d.extra.verdict] = true;
      var source = d.extra && d.extra.evidence || {};
      var refs = source.provenance || {};
      if (source.sourceKind !== 'account-ledger') errors.push('裁决未绑定统一事件账：' + (d.extra && d.extra.taskId || d.id));
      if (!Array.isArray(refs.sleepEventIds) || !refs.sleepEventIds.length) {
        errors.push('裁决缺少睡眠来源事件：' + (d.nightKey || d.id));
      }
      if (!refs.alertnessEventId) errors.push('裁决缺少自评来源事件：' + (d.nightKey || d.id));
      if (!Array.isArray(refs.caffeineEventIds) || !refs.caffeineEventIds.length) {
        errors.push('裁决缺少咖啡因来源事件：' + (d.nightKey || d.id));
      }
    });
    ['approved_with_cut', 'denied', 'safety_stop'].forEach(function (v) {
      if (!verdicts[v]) errors.push('缺少历史裁决：' + v);
    });

    var latest = new Date().getTime() + 5 * 60000;
    events.forEach(function (e) {
      var t = new Date(e.startedAt || 0).getTime();
      if (isFinite(t) && t > latest) errors.push('发现未来记录：' + (e.title || e.kind));
    });

    var focus = events.filter(function (e) { return e.kind === 'focus'; }).map(function (e) {
      var a = new Date(e.startedAt).getTime(), len = 0;
      return { a: a, b: a + (Number(e.durationS) || 0) * 1000, title: e.title || '专注' };
    });
    mainSleep.forEach(function (s) {
      var a = new Date(s.extra.bedAt).getTime(), b = new Date(s.extra.wakeAt).getTime();
      focus.forEach(function (f) {
        if (f.a < b && f.b > a) errors.push('专注与主睡重叠：' + f.title);
      });
    });

    if (!App.Night || !App.Night.data) errors.push('夜间数据层未加载');
    else if (App.Night.data.rollingDebt().hours < 6) errors.push('当前剧情未形成停止级滚动债');

    return {
      ok: errors.length === 0,
      errors: errors,
      coveredTools: covered.length,
      totalTools: tools.length,
      mainSleep: mainSleep.length,
      alertness: alertness.length,
      caffeineExposure: caffeine.length,
      napPlans: napPlans.length,
      dayCost: costs.length,
      decisions: decisions.length,
      verdicts: Object.keys(verdicts),
      people: peopleEntities.length,
      contacts: contactEvents.length,
      favors: favorEvents.length,
      links: linkCount
    };
  }

  function ordinaryLinMoProfile() {
    return {
      name: '林默·普通模式演示',
      avatar: '🛠️',
      focus: 'work',
      focusTitle: '普通生活',
      goals: ['sleep', 'todo', 'focus', 'water'],
      boardOrder: ['0006', '0007', '0005', '0001', '0004', '0003', '0002', '0008'],
      sex: 'unspecified',
      age: 27,
      heightCm: 175,
      weightKg: 70,
      activity: 'low',
      sleepTarget: 8,
      feedbackStyle: 'balanced',
      baselineNotes: '普通模式独立合成演示数据，与熬夜模式演示数据库分开保存。',
      syntheticDemo: true,
      syntheticTarget: 'ordinary'
    };
  }

  function prepareOrdinaryLinMo() {
    var list = App.Accounts.list() || [];
    var existing = list.find(function (item) {
      return item.id === ORDINARY_ID || item.name === '林默·普通模式演示';
    });
    if (existing) {
      App.Accounts.switchTo(existing.id);
      try { localStorage.removeItem(App.Accounts.dataKeyFor(existing.id)); } catch (e) {}
    } else {
      App.Accounts.createBlank(ordinaryLinMoProfile());
    }
    try {
      localStorage.setItem(ORDINARY_PENDING, '1');
      sessionStorage.setItem('helperbox.session.v1', '1');
    } catch (e) {}
    try {
      if (global.history && global.history.replaceState) {
        global.history.replaceState(null, '', global.location.pathname);
      }
    } catch (e) {}
    global.location.reload();
  }

  function seedOrdinaryLinMoDemo() {
    var anchor = new Date();
    anchor.setDate(anchor.getDate() - 1);
    function localAt(daysAgo, hour, minute) {
      var value = new Date(anchor.getTime());
      value.setDate(value.getDate() - daysAgo);
      value.setHours(hour || 9, minute || 0, 0, 0);
      return value;
    }
    function localSafePast(daysAgo, hour, minute) {
      var value = localAt(daysAgo, hour, minute);
      var now = new Date();
      if (value.getTime() > now.getTime() - 60000) value = new Date(now.getTime() - 5 * 60000);
      return value;
    }
    function localDateOnly(daysAgo) {
      var value = new Date(anchor.getTime());
      value.setDate(value.getDate() - daysAgo);
      return value.getFullYear() + '-' + ('0' + (value.getMonth() + 1)).slice(-2) + '-' + ('0' + value.getDate()).slice(-2);
    }
    function localYmd(value) {
      return value.getFullYear() + '-' + ('0' + (value.getMonth() + 1)).slice(-2) + '-' + ('0' + value.getDate()).slice(-2);
    }

    App.Store.setDataMode('day');
    App.Store.setSettings({
      dataMode: 'day',
      activeMode: 'day',
      dayCutoverHour: 0,
      demoWorkspace: true,
      syntheticDemo: true,
      syntheticDays: 14,
      syntheticTarget: 'ordinary',
      syntheticSeedVersion: 1
    });

    var durations = [8.2, 7.8, 7.4, 7.0, 6.6, 6.2, 5.8, 5.4, 5.0, 4.8, 8.1, 6.0, 5.5, 6.3];
    var bedMinutes = [10, 20, 25, 30, 40, 50, 55, 45, 35, 25, 5, 20, 30, 40];
    var moodScores = [4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 4, 3, 2, 2];
    var morningCoffee = [0, 0, 80, 90, 100, 120, 150, 160, 120, 100, 0, 90, 120, 140];
    var weights = [70.4, 70.3, 70.2, 70.2, 70.1, 70.0, 70.0, 69.9, 69.9, 69.8, 69.8, 69.7, 69.7, 69.6];
    var temperatures = [36.5, 36.4, 36.6, 36.5, 36.7, 36.6, 36.6, 36.7, 36.5, 36.6, 36.4, 36.5, 36.6, 36.5];
    var steps = [6840, 7420, 8120, 9150, 7680, 6230, 5580, 4910, 4360, 3880, 9040, 5420, 4730, 6110];
    var distances = [4.8, 5.4, 6.1, 7.0, 5.9, 4.5, 4.0, 3.6, 3.2, 2.8, 7.3, 3.9, 3.4, 4.4];

    for (var i = 0; i < 14; i++) {
      var daysAgo = 13 - i;
      var wakeDay = new Date(anchor.getTime());
      wakeDay.setHours(0, 0, 0, 0);
      wakeDay.setDate(wakeDay.getDate() - daysAgo);
      var bed = new Date(wakeDay.getTime());
      bed.setDate(bed.getDate() - 1);
      bed.setHours(23, bedMinutes[i], 0, 0);
      var wake = new Date(bed.getTime() + durations[i] * 3600000);
      var nightKey = localYmd(bed);

      add('睡眠', {
        kind: 'sample',
        startedAt: bed,
        durationS: 0,
        title: '睡眠 ' + durations[i] + 'h',
        extra: {
          value: durations[i],
          nightKey: nightKey,
          bedAt: bed.toISOString(),
          attemptAt: bed.toISOString(),
          wakeAt: wake.toISOString(),
          outOfBedAt: wake.toISOString(),
          latencyMin: 15,
          wasoMin: i > 8 ? 25 : 10,
          awakenings: i > 8 ? 2 : 1
        }
      });
      add('深度', { kind: 'focus', startedAt: localAt(daysAgo, 10, 0), durationS: 50 * 60, title: '版本开发与代码审查', extra: { mode: 'deep' } });
      add('番茄', { kind: 'focus', startedAt: localAt(daysAgo, 15, 20), durationS: 25 * 60, title: '缺陷修复', extra: { mode: 'focus' } });
      add('喝水', { kind: 'sample', startedAt: localAt(daysAgo, 11, 10), durationS: 0, title: '上午喝水 2 杯', extra: { value: 2, unit: '杯', ml: 500 } });
      add('心情', {
        kind: 'sample',
        startedAt: localSafePast(daysAgo, 20, 30),
        durationS: 0,
        title: '心情 ' + moodScores[i] + ' 分',
        note: moodScores[i] <= 2 ? '连续加班，有些疲惫。' : '节奏基本可控。',
        extra: { value: moodScores[i], unit: '分', schema: 'mood-v1', emotions: moodScores[i] <= 2 ? ['疲惫'] : ['平静'], factors: ['工作', '睡眠'] }
      });
      add('体重', { kind: 'sample', startedAt: localSafePast(daysAgo, 7, 40), durationS: 0, title: '晨起体重', extra: { value: weights[i], unit: 'kg' } });
      add('体温', { kind: 'sample', startedAt: localSafePast(daysAgo, 8, 0), durationS: 0, title: '晨起体温', extra: { value: temperatures[i], unit: '°C', site: '腋温' } });
      add('步数', { kind: 'sample', startedAt: localSafePast(daysAgo, 18, 0), durationS: 0, title: '当日步数', extra: { value: steps[i], unit: '步', activity: '快走', durationMin: 35 } });
      add('里程', { kind: 'sample', startedAt: localSafePast(daysAgo, 18, 10), durationS: 0, title: i % 3 === 0 ? '通勤骑行' : '傍晚散步', extra: { value: distances[i], unit: 'km', activity: i % 3 === 0 ? '骑行' : '步行', durationMin: 42 } });
      if (morningCoffee[i]) {
        add('咖啡', {
          kind: 'sample',
          startedAt: localSafePast(daysAgo, 9, 10),
          durationS: 0,
          title: i % 2 ? '美式 240ml' : '拿铁 300ml',
          extra: { value: 1, unit: '杯', volumeMl: i % 2 ? 240 : 300, waterMl: i % 2 ? 240 : 300, caffeineMg: morningCoffee[i], source: 'catalog' }
        });
      }
      add('卡路里', { kind: 'sample', startedAt: localSafePast(daysAgo, 8, 10), durationS: 0, title: i % 2 ? '燕麦牛奶' : '鸡蛋吐司', extra: { value: i % 2 ? 315 : 340, unit: 'kcal', name: i % 2 ? '燕麦牛奶' : '鸡蛋吐司', grams: 100, meal: '早餐', protein: 15, fat: 10, carbs: 42, fiber: 4, source: 'ordinary-linmo-demo' } });
      add('卡路里', { kind: 'sample', startedAt: localSafePast(daysAgo, 11, 50), durationS: 0, title: i % 2 ? '鸡胸饭' : '牛肉饭', extra: { value: i % 2 ? 620 : 680, unit: 'kcal', name: i % 2 ? '鸡胸饭' : '牛肉饭', grams: 100, meal: '午餐', protein: 36, fat: 18, carbs: 72, fiber: 4, source: 'ordinary-linmo-demo' } });
    }

    var book = entity('书单', { kind: 'item', title: '《系统之美》', status: 'doing', meta: { pagesRead: 168, pagesTotal: 320, rating: 4, note: '重点看反馈回路与延迟。' } });
    [1, 3, 5, 8].forEach(function (d, index) {
      add('阅读页数', { kind: 'sample', startedAt: localAt(d, 21, 20), durationS: 0, refId: book.id, code: book.code, title: '阅读 ' + (18 + index * 4) + ' 页', extra: { value: 18 + index * 4, unit: '页', bookTitle: book.title } });
    });
    entity('想买', { kind: 'item', title: '显示器支架', status: 'open', meta: { price: 329, quantity: 1, priority: '高', note: '想把桌面抬高。' } });
    entity('买菜', { kind: 'item', title: '鸡胸肉', status: 'open', meta: { price: 16.8, quantity: 2, priority: '高' } });
    entity('买菜', { kind: 'item', title: '牛奶', status: 'open', meta: { price: 12, quantity: 1, priority: '中' } });
    entity('衣橱', { kind: 'item', title: '灰色连帽卫衣', status: 'doing', meta: { category: '上衣', size: 'M', season: '四季', color: '灰色', wears: 8, wearsSinceWash: 2, washes: 2, lastWorn: localAt(1, 9, 0).toISOString(), lastWashed: localAt(5, 21, 0).toISOString(), outfit: '居家办公' } });
    var plant = entity('多肉', { kind: 'track', title: '窗台乙女心', status: 'open', meta: { cycleDays: 7, action: '浇水', location: '南阳台', quantity: 1, unit: '盆', lowStock: 1 } });
    add('多肉', { kind: 'care', startedAt: localAt(2, 9, 0), durationS: 0, refId: plant.id, code: plant.code, title: '浇水 · 窗台乙女心', note: '少量补水' });

    entity('待办', { kind: 'item', title: '完成版本热修复说明', status: 'open', meta: { estimate: 60, dueDate: localDateOnly(0), project: '版本冲刺', tags: ['高优', '发布'] } });
    entity('待办', { kind: 'item', title: '整理上线复盘初稿', status: 'doing', meta: { estimate: 45, dueDate: localDateOnly(0), project: '版本冲刺', tags: ['复盘'] } });
    entity('待办', { kind: 'item', title: '准备明天早会材料', status: 'open', meta: { estimate: 25, dueDate: localDateOnly(-1), project: '协作', tags: ['会议'] } });
    entity('待办', { kind: 'item', title: '提交发布检查表', status: 'done', meta: { estimate: 20, dueDate: localDateOnly(8), doneAt: localAt(8, 17, 30).toISOString(), project: '版本冲刺', tags: ['发布'] } });
  }

  function normalBaselineProfile() {
    return {
      name: '苏晴·一日验收（合成基准）',
      avatar: '🌤️',
      focus: 'balance',
      focusTitle: '正常学生节奏',
      goals: ['sleep', 'todo', 'focus', 'water'],
      boardOrder: ['0001', '0005', '0006', '0007', '0004', '0003', '0002', '0008'],
      sex: 'female',
      age: 22,
      heightCm: 165,
      weightKg: 55,
      activity: 'medium',
      sleepTarget: 8,
      feedbackStyle: 'gentle',
      baselineNotes: '合成验收基准人物：只预置截至昨晚的普通生活事实，不预置今晚判断、今晚咖啡或任何决定。',
      syntheticDemo: true,
      syntheticTarget: 'normal-baseline'
    };
  }

  function prepareNormalBaseline(judgeEntry) {
    var list = App.Accounts.list() || [];
    var existing = list.find(function (item) {
      return item.id === NORMAL_ID || item.name === '苏晴·一日验收（合成基准）';
    });
    if (existing) {
      App.Accounts.switchTo(existing.id);
      try { localStorage.removeItem(App.Accounts.dataKeyFor(existing.id)); } catch (e) {}
    } else {
      App.Accounts.createBlank(normalBaselineProfile());
    }
    try {
      localStorage.setItem(NORMAL_PENDING, '1');
      sessionStorage.setItem('helperbox.session.v1', '1');
      if (judgeEntry) sessionStorage.setItem('helperbox.judge-entry.pending', '1');
      else sessionStorage.removeItem('helperbox.judge-entry.pending');
    } catch (e) {}
    global.location.reload();
  }

  function seedNormalBaseline() {
    var anchor = new Date();
    anchor.setDate(anchor.getDate() - 1);
    function localAt(daysAgo, hour, minute) {
      var value = new Date(anchor.getTime());
      value.setDate(value.getDate() - daysAgo);
      value.setHours(hour || 0, minute || 0, 0, 0);
      return value;
    }
    function dateOnly(daysAgo) {
      var value = new Date(anchor.getTime());
      value.setDate(value.getDate() - daysAgo);
      return value.getFullYear() + '-' + ('0' + (value.getMonth() + 1)).slice(-2) + '-' + ('0' + value.getDate()).slice(-2);
    }

    App.Store.setDataMode('day');
    App.Store.setSettings({
      dataMode: 'day', activeMode: 'day', dayCutoverHour: 0,
      normalBaseline: true, syntheticDemo: true,
      syntheticTarget: 'normal-baseline', syntheticSeedVersion: 2
    });

    var durations = [8.0, 7.8, 7.9, 7.5, 7.7, 8.0, 7.9, 7.8, 7.6, 6.3];
    var bedHours = [22, 23, 23, 23, 23, 22, 23, 23, 0, 1];
    var bedMinutes = [50, 10, 20, 0, 30, 40, 15, 5, 10, 10];
    for (var i = 0; i < 10; i++) {
      var daysAgo = 9 - i;
      var nightDay = new Date(anchor.getTime());
      nightDay.setDate(nightDay.getDate() - daysAgo);
      nightDay.setHours(0, 0, 0, 0);
      var nightKey = nightDay.getFullYear() + '-' + ('0' + (nightDay.getMonth() + 1)).slice(-2) +
        '-' + ('0' + nightDay.getDate()).slice(-2);
      var bed = new Date(nightDay.getTime());
      /*
       * 22:00 以后仍算 nightKey 当天；00:00–07:00 属于同一夜，
       * 日期必须进到下一自然日。否则“12 月 24 日晚”的睡眠会被写成
       * 12 月 24 日凌晨，普通模式看着有数，熬夜模式却查不到。
       */
      if (bedHours[i] < 18) bed.setDate(bed.getDate() + 1);
      bed.setHours(bedHours[i], bedMinutes[i], 0, 0);
      var wake = new Date(bed.getTime() + durations[i] * 3600000);
      add('睡眠', {
        kind: 'sample', startedAt: bed, durationS: 0,
        title: '睡眠 ' + durations[i] + 'h',
        extra: {
          value: durations[i], nightKey: nightKey,
          bedAt: bed.toISOString(), attemptAt: new Date(bed.getTime() + 10 * 60000).toISOString(),
          wakeAt: wake.toISOString(), outOfBedAt: new Date(wake.getTime() + 8 * 60000).toISOString(),
          latencyMin: 10, wasoMin: i === 9 ? 20 : 8, awakenings: i === 9 ? 1 : 0
        }
      });
      add('喝水', {
        kind: 'sample', startedAt: localAt(daysAgo, 10, 20), durationS: 0,
        title: '上午喝水 2 杯', extra: { value: 2, unit: '杯', ml: 400 }
      });
      if (i === 4 || i === 7) {
        add('咖啡', {
          kind: 'sample', startedAt: localAt(daysAgo, 9, 15), durationS: 0,
          title: '雀巢三合一速溶咖啡一袋（估算）',
          extra: { value: 1, unit: '杯', volumeMl: 180, waterMl: 180, caffeineMg: 50, itemName: '雀巢三合一速溶咖啡一袋（估算）', schema: 'intake-v1' }
        });
      }
      add('心情', {
        kind: 'sample', startedAt: localAt(daysAgo, 20, 10), durationS: 0,
        title: '今天整体平稳', extra: { value: i === 9 ? 3 : 4, unit: '分', schema: 'mood-v1', emotions: ['平静'], factors: ['学习'] }
      });
    }

    entity('待办', {
      kind: 'item', title: '整理明天小组汇报', status: 'open',
      meta: { estimate: 45, dueDate: dateOnly(0), project: '课程', tags: ['明天'] }
    });
    entity('待办', {
      kind: 'item', title: '提交选修课结课作业', status: 'open',
      meta: { estimate: 60, dueDate: dateOnly(-1), project: '课程', tags: ['截止'] }
    });
  }

  function init() {
    var normalPending = false;
    try { normalPending = global.localStorage.getItem(NORMAL_PENDING) === '1'; } catch (e) {}
    if (normalPending) {
      try {
        seedNormalBaseline();
        global.localStorage.removeItem(NORMAL_PENDING);
      } catch (e) {
        if (global.console && global.console.error) global.console.error('Normal baseline seed failed', e);
      }
      return;
    }
    var profile = App.Accounts && App.Accounts.profile ? App.Accounts.profile() : null;
    if (profile && profile.syntheticTarget === 'normal-baseline' && App.Store) {
      var settings = App.Store.getSettings ? App.Store.getSettings() || {} : {};
      var eventCount = App.Store.queryEvents ? App.Store.queryEvents({}).length : 0;
      if (settings.syntheticSeedVersion !== 2 || eventCount < 30) {
        try {
          var dataKey = App.Store.storageKey ? App.Store.storageKey() : App.Accounts.storageKey();
          global.localStorage.removeItem(dataKey);
          global.localStorage.removeItem(dataKey + '.bak');
          App.Store.init();
          seedNormalBaseline();
        } catch (e) {
          if (global.console && global.console.error) global.console.error('Normal baseline repair failed', e);
        }
      }
      return;
    }
    var pending = false;
    try { pending = global.localStorage.getItem(ORDINARY_PENDING) === '1'; } catch (e) {}
    if (!pending) return;
    try {
      seedOrdinaryLinMoDemo();
      global.localStorage.removeItem(ORDINARY_PENDING);
    } catch (e) {
      if (global.console && global.console.error) global.console.error('Ordinary Lin Mo seed failed', e);
    }
  }
  App.Demo = {
    init: init, prepare: prepare, reset: reset,
    prepareOrdinaryLinMo: prepareOrdinaryLinMo,
    prepareNormalBaseline: prepareNormalBaseline
  };
})(window);
