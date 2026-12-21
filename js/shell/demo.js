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

  function tool(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }
  function at(daysAgo, hour, minute) {
    var d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hour || 9, minute || 0, 0, 0); return d;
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
    var existing = null;
    var list = App.Accounts.list();
    for (var i = 0; i < list.length; i++) if (list[i].name === '演示工作区') { existing = list[i]; break; }
    if (existing) App.Accounts.switchTo(existing.id);
    if (existing) {
      try { localStorage.removeItem(App.Accounts.dataKeyFor(existing.id)); } catch (e) {}
      App.Accounts.switchTo(existing.id);
    }
    else App.Accounts.createBlank({ name: '演示工作区', avatar: '⭐', focus: 'balance', goals: ['focus', 'todo', 'water', 'read'] });
    try { global.localStorage.setItem(PENDING, '1'); } catch (e) {}
    try { global.sessionStorage.setItem('helperbox.session.v1', '1'); } catch (e) {}
    global.location.reload();
  }

  function reset() {
    var key = App.Accounts && App.Accounts.storageKey ? App.Accounts.storageKey() : 'helperbox.v1';
    try { global.localStorage.removeItem(key); global.localStorage.setItem(PENDING, '1'); } catch (e) {}
    global.location.reload();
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

  function init() {
    var pending = false;
    try { pending = global.localStorage.getItem(PENDING) === '1'; } catch (e) {}
    if (!pending) return;
    try { seed(); global.localStorage.removeItem(PENDING); }
    catch (e) { if (global.console && global.console.error) global.console.error('Demo seed failed', e); }
  }
  App.Demo = { init: init, prepare: prepare, reset: reset, seedAll: seed };
})(window);
