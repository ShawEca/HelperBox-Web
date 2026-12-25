/**
 * people.js —— 人物族一级页：人物 / 近期 / 来往。
 *
 * 数据只有两份：
 *   人物 entity（固定 toolId 'people'，长期对象，结档不封存）
 *   来往 event（kind 'contact'，counts:false，只记录不计时）
 *   人情 event（kind 'favor'，counts:false，只记事情不做账）
 *
 * 派生数字（上次来往 / 超期 / 生日倒计时）只在 summarize 里算一次，
 * 详情页 person.js 复用同一份结果，不各算一遍。
 */
(function (global) {
  'use strict';

  var App = global.App;
  if (!App || !App.Store || !App.Store.addEntity) return;

  App.Store.registerKind('contact', { label: '来往', counts: false, show: true });
  App.Store.registerKind('favor', { label: '人情', counts: false, show: true });

  var RELATIONS = [
    { id: 'family', name: '家人', details: ['爸爸', '妈妈', '配偶', '子女', '兄弟姐妹', '其他家人'] },
    { id: 'friend', name: '朋友', details: ['好友', '同学', '邻居', '其他朋友'] },
    { id: 'colleague', name: '同事', details: ['领导', '同事', '下属', '合作伙伴'] },
    { id: 'client', name: '客户', details: ['客户', '供应商'] },
    { id: 'other', name: '其他', details: ['其他'] }
  ];
  var LINK_ROLES = [
    { id: 'spouse', name: '配偶' },
    { id: 'parent', name: '父母' },
    { id: 'child', name: '子女' },
    { id: 'sibling', name: '兄弟姐妹' },
    { id: 'other', name: '其他' }
  ];
  var CHANNELS = [
    { id: 'meet', name: '见面' },
    { id: 'call', name: '通话' },
    { id: 'text', name: '消息' },
    { id: 'gift', name: '送礼' }
  ];
  var CADENCES = [0, 7, 14, 30, 60, 90, 180];
  var DATE_TYPES = [
    { id: 'anniversary', name: '纪念日' },
    { id: 'memorial', name: '忌日' },
    { id: 'work', name: '入职日' },
    { id: 'custom', name: '自定义' }
  ];
  var FAVOR_KINDS = [
    { id: 'wedding', name: '婚礼' },
    { id: 'baby', name: '满月' },
    { id: 'house', name: '乔迁' },
    { id: 'visit', name: '探病' },
    { id: 'birthdaygift', name: '生日礼' },
    { id: 'festival', name: '节礼' },
    { id: 'other', name: '其他' }
  ];
  var FAVOR_DIRECTIONS = [
    { id: 'give', name: '我送出' },
    { id: 'receive', name: '我收到' }
  ];
  /** 图谱节点色：只按关系大类分色，不做亲疏评分。 */
  var RELATION_COLORS = {
    family: '#E2705A',
    friend: '#5B7CD6',
    colleague: '#5E9C82',
    client: '#C2953F',
    other: '#8D7F9C'
  };
  /** 头像底色：同一色相只上一层淡底，不抢标题。 */
  var RELATION_TINTS = {
    family: 'rgba(226,112,90,.12)',
    friend: 'rgba(91,124,214,.11)',
    colleague: 'rgba(94,156,130,.12)',
    client: 'rgba(194,149,63,.13)',
    other: 'rgba(141,127,156,.12)'
  };

  var el = { root: null };
  var tab = 'list';
  var keyword = '';
  var relFilter = 'all';
  var sortMode = 'overdue';
  var contactChannel = 'all';
  var contactPerson = 'all';
  var tagFilter = 'all';
  var toolCache = null;
  var formCtx = null;
  var contactCtx = null;
  var giftCtx = null;
  var favorCtx = null;

  /** 弹窗按钮在插入后同步绑定，不依赖 onMount 或冒泡顺序。 */
  function bindOnce(id, fn) {
    var node = document.getElementById(id);
    if (!node || node.getAttribute('data-b') === '1') return;
    node.setAttribute('data-b', '1');
    node.addEventListener('click', fn);
  }

  /** 人物工具只用于给实体和事件找归属，注册后立即归档，不出现在工具箱。 */
  function tool() {
    if (toolCache && App.Store.getTool && App.Store.getTool(toolCache.id)) return toolCache;
    var list = App.Store.tools('state', true) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === '人物') { toolCache = list[i]; return toolCache; }
    }
    var made = App.Store.addTool({ cls: 'state', name: '人物', emoji: '👥', code: '0003' });
    App.Store.updateTool(made.id, { archived: true });
    toolCache = made;
    return made;
  }

  /* ---------- 基础 ---------- */

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

  function esc(s) { return App.UI.esc(s === undefined || s === null ? '' : String(s)); }

  function relName(id) {
    for (var i = 0; i < RELATIONS.length; i++) if (RELATIONS[i].id === id) return RELATIONS[i].name;
    return '其他';
  }

  function detailsOf(id) {
    for (var i = 0; i < RELATIONS.length; i++) if (RELATIONS[i].id === id) return RELATIONS[i].details;
    return RELATIONS[RELATIONS.length - 1].details;
  }

  function relDetail(meta) {
    var d = meta && meta.relationDetail;
    return d ? String(d).slice(0, 12) : '';
  }

  /** 大类 + 具体称呼；旧数据没有称呼、或称呼与大类同名时只显示大类。 */
  function relFull(meta) {
    var base = relName(meta && meta.relation);
    var d = relDetail(meta);
    return d && d !== base ? base + ' · ' + d : base;
  }

  function linkRoleName(id) {
    for (var i = 0; i < LINK_ROLES.length; i++) if (LINK_ROLES[i].id === id) return LINK_ROLES[i].name;
    return '其他';
  }

  function dateTypeName(id) {
    for (var i = 0; i < DATE_TYPES.length; i++) if (DATE_TYPES[i].id === id) return DATE_TYPES[i].name;
    return '重要日期';
  }

  function favorKindName(id) {
    for (var i = 0; i < FAVOR_KINDS.length; i++) if (FAVOR_KINDS[i].id === id) return FAVOR_KINDS[i].name;
    return '人情';
  }

  function favorDirName(id) {
    return id === 'receive' ? '我收到' : '我送出';
  }

  /** 金额是可选的事实，不是账目；没填就返回空串，不补 0。 */
  function moneyText(n) {
    if (n === null || n === undefined || n === '') return '';
    var v = Number(n);
    if (isNaN(v)) return '';
    v = Math.round(v * 100) / 100;
    return (v % 1 === 0 ? String(v) : v.toFixed(2)) + ' 元';
  }

  function favorItem(e) {
    var ex = e.extra || {};
    return {
      id: e.id,
      title: e.title || '人情',
      direction: ex.direction === 'receive' ? 'receive' : 'give',
      amount: (ex.amount === undefined || ex.amount === null || ex.amount === '') ? null : Number(ex.amount),
      date: e.startedAt,
      note: ex.note || ''
    };
  }

  /** 人情净额：net = 我送出合计 − 我收到合计。
      正数表示我这边付出得多，负数表示对方给我的多。
      没填金额的条目不进金额合计，但单独计数，避免「没写钱」被当成 0 元抹平。 */
  function favorNet(favors) {
    var give = 0, receive = 0, giveCount = 0, receiveCount = 0, blank = 0;
    favors.forEach(function (e) {
      var it = favorItem(e);
      if (it.amount === null || isNaN(it.amount)) { blank++; return; }
      if (it.direction === 'receive') { receive += it.amount; receiveCount++; }
      else { give += it.amount; giveCount++; }
    });
    return {
      give: give,
      receive: receive,
      net: give - receive,
      giveCount: giveCount,
      receiveCount: receiveCount,
      blank: blank
    };
  }

  /** 旧数据只有 {title, date}，缺的字段按「公历、每年」补齐，不迁移存储。 */
  function normalizeDate(d) {
    if (!d || !d.date) return null;
    return {
      id: d.id || ('d_' + String(d.date) + '_' + String(d.title || '')),
      type: d.type || 'custom',
      title: d.title || dateTypeName(d.type),
      date: d.date,
      lunar: !!d.lunar,
      lunarDate: d.lunarDate || null,
      repeat: d.repeat === 'once' ? 'once' : 'yearly',
      remindDays: parseInt(d.remindDays, 10) || 7
    };
  }

  function dateList(meta) {
    var out = [];
    (meta && Array.isArray(meta.dates) ? meta.dates : []).forEach(function (d) {
      var n = normalizeDate(d);
      if (n) out.push(n);
    });
    return out;
  }

  /** 下一次发生：一次性过期返回 null；农历走 LunarBirthday.nextLunar。 */
  function nextDateOccurrence(d) {
    if (!d || !d.date) return null;
    if (d.repeat === 'once') {
      var t = new Date(d.date + 'T00:00:00');
      if (isNaN(t.getTime())) return null;
      return t.getTime() >= midnight(new Date()) ? t : null;
    }
    if (d.lunar && d.lunarDate && App.LunarBirthday && App.LunarBirthday.nextLunar) {
      return App.LunarBirthday.nextLunar(d.lunarDate);
    }
    return App.LunarBirthday ? App.LunarBirthday.nextSolar(d.date) : nextBirthday(d.date);
  }

  function chName(id) {
    for (var i = 0; i < CHANNELS.length; i++) if (CHANNELS[i].id === id) return CHANNELS[i].name;
    return '来往';
  }

  function dateText(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function birthdayInYear(y, m, d) {
    var t = new Date(y, m - 1, d);
    /* 2 月 29 日在平年落到 3 月 1 日，不消失 */
    if (t.getMonth() !== m - 1) return new Date(y, 2, 1);
    return t;
  }

  function nextBirthday(birthday) {
    if (!birthday) return null;
    var p = String(birthday).split('-');
    if (p.length !== 3) return null;
    var m = parseInt(p[1], 10);
    var d = parseInt(p[2], 10);
    if (!m || !d || m > 12 || d > 31) return null;
    var now = new Date();
    var y = now.getFullYear();
    var t = birthdayInYear(y, m, d);
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (t.getTime() < today.getTime()) t = birthdayInYear(y + 1, m, d);
    return t;
  }

  function daysUntil(date) {
    if (!date) return null;
    return Math.round((midnight(date) - midnight(new Date())) / 86400000);
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function isDateStr(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false;
    var d = new Date(v + 'T00:00:00');
    return !isNaN(d.getTime());
  }

  /* ---------- 关联（存储单向，派生双向） ---------- */

  /* meta.links 只写自己这一侧，反向关系靠扫全表补。
     一次 render 内复用缓存；数据一变就作废。 */
  var reverseLinkCache = null;
  function invalidateLinks() { reverseLinkCache = null; }

  function reverseLinkMap() {
    if (reverseLinkCache) return reverseLinkCache;
    var map = {};
    var rows = App.Store.entitiesByTool(tool().id, true) || [];
    for (var i = 0; i < rows.length; i++) {
      var en = rows[i];
      var ls = (en.meta && Array.isArray(en.meta.links)) ? en.meta.links : [];
      for (var j = 0; j < ls.length; j++) {
        var l = ls[j];
        if (!l || !l.personId || l.personId === en.id) continue;
        if (!map[l.personId]) map[l.personId] = [];
        map[l.personId].push({ personId: en.id, role: l.role || 'other' });
      }
    }
    reverseLinkCache = map;
    return map;
  }

  /** 自己写的 + 别人指向我的，合成一份双向清单；同一人只留一条。 */
  function mergedLinks(en) {
    var meta = en.meta || {};
    var out = [], seen = {};
    var fwd = Array.isArray(meta.links) ? meta.links : [];
    for (var i = 0; i < fwd.length; i++) {
      var l = fwd[i];
      if (!l || !l.personId || seen[l.personId]) continue;
      seen[l.personId] = 1;
      out.push({ personId: l.personId, role: l.role || 'other', forward: true });
    }
    var rev = reverseLinkMap()[en.id] || [];
    for (var k = 0; k < rev.length; k++) {
      var r = rev[k];
      if (!r || !r.personId || seen[r.personId]) continue;
      seen[r.personId] = 1;
      out.push({ personId: r.personId, role: r.role || 'other', forward: false });
    }
    return out.slice(0, 12);
  }

  if (App.Store.on) App.Store.on(invalidateLinks);

  /* ---------- 派生（唯一口径） ---------- */

  function summarize(en) {
    var meta = en.meta || {};
    var contacts = App.Store.queryEvents({ refId: en.id, kind: 'contact' });
    var last = contacts.length ? contacts[0].startedAt : null;
    var favors = App.Store.queryEvents({ refId: en.id, kind: 'favor' });
    var favorReceived = null;
    for (var fi = 0; fi < favors.length; fi++) {
      if ((favors[fi].extra && favors[fi].extra.direction) === 'receive') { favorReceived = favors[fi]; break; }
    }
    var daysSince = null;
    if (last) daysSince = Math.round((midnight(new Date()) - midnight(new Date(last))) / 86400000);
    var cadence = Math.max(0, parseInt(meta.cadenceDays, 10) || 0);
    var nb = (App.LunarBirthday && App.LunarBirthday.nextOccurrence)
      ? App.LunarBirthday.nextOccurrence(meta)
      : nextBirthday(meta.birthday);
    var events = [];
    if (nb) events.push({ type: 'birthday', id: null, title: '生日', date: nb, days: daysUntil(nb), remindDays: parseInt(meta.remindDays, 10) || 7 });
    dateList(meta).forEach(function (d) {
      var t = nextDateOccurrence(d);
      if (!t) return;
      events.push({ type: d.type, id: d.id, title: d.title, date: t, days: daysUntil(t), remindDays: d.remindDays });
    });
    events.sort(function (a, b) { return a.days - b.days; });
    return {
      en: en,
      id: en.id,
      name: en.title,
      meta: meta,
      relation: meta.relation || 'other',
      relationName: relName(meta.relation),
      relationDetail: relDetail(meta),
      relationFull: relFull(meta),
      tags: Array.isArray(meta.tags) ? meta.tags.slice(0, 8) : [],
      links: mergedLinks(en),
      lastContactAt: last,
      daysSince: daysSince,
      cadenceDays: cadence,
      /* 设了间隔却一次都没记过来往，等于「从来没联系上」，也该进近期；
         但没有基准，不判超两倍。 */
      overdue: !!(cadence && (daysSince === null || daysSince > cadence)),
      overdueHeavy: !!(cadence && daysSince !== null && daysSince > cadence * 2),
      nextBirthday: nb,
      daysUntilBirthday: nb ? daysUntil(nb) : null,
      events: events,
      nextEvent: events[0] || null,
      lastSummary: contacts.length ? contacts[0].title : '',
      lastChannel: contacts.length ? ((contacts[0].extra && contacts[0].extra.channel) || '') : '',
      lastNote: contacts.length ? ((contacts[0].extra && contacts[0].extra.summary) || '') : '',
      favor: {
        count: favors.length,
        items: favors.slice(0, 10).map(favorItem),
        last: favors.length ? favorItem(favors[0]) : null,
        lastReceived: favorReceived ? favorItem(favorReceived) : null,
        net: favorNet(favors)
      }
    };
  }

  function allPeople(includeArchived) {
    var rows = App.Store.entitiesByTool(tool().id, !!includeArchived) || [];
    return rows.map(summarize);
  }

  /** 图谱只读：节点来自人物，边来自 meta.links；同一对人只连一条线。 */
  function graphFrom(list) {
    var nodes = [];
    var byId = {};
    list.forEach(function (p) {
      var n = {
        id: p.id,
        name: p.name,
        relation: p.relation,
        relationName: p.relationName,
        relationFull: p.relationFull,
        daysSince: p.daysSince,
        favors: p.favor ? p.favor.count : 0,
        degree: 0
      };
      byId[p.id] = n;
      nodes.push(n);
    });
    var edges = [];
    var seen = {};
    list.forEach(function (p) {
      (p.links || []).forEach(function (l) {
        var other = byId[l.personId];
        if (!other || l.personId === p.id) return;
        var key = p.id < l.personId ? p.id + '|' + l.personId : l.personId + '|' + p.id;
        if (seen[key]) return;
        seen[key] = 1;
        byId[p.id].degree++;
        other.degree++;
        edges.push({ source: p.id, target: l.personId, role: linkRoleName(l.role), roleId: l.role });
      });
    });
    return { nodes: nodes, edges: edges };
  }

  function graphData() {
    return graphFrom(allPeople(false));
  }

  /* ---------- 搜索（页面内和全局搜索共用同一份打分） ---------- */

  function normText(v) {
    return String(v === null || v === undefined ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function compactText(v) {
    return normText(v).replace(/[\s\-_/·，。,.!?！？()（）《》“”"'、:：;；]+/g, '');
  }

  function subsequenceScore(q, text) {
    var qi = 0, last = -1, gaps = 0;
    for (var i = 0; i < text.length && qi < q.length; i++) {
      if (text.charAt(i) === q.charAt(qi)) {
        if (last >= 0) gaps += i - last - 1;
        last = i;
        qi++;
      }
    }
    if (qi < q.length) return 0;
    return Math.max(8, 42 - gaps * 2);
  }

  /** 全部来往/人情的事件文本，按 refId 归并。搜索一次只扫一遍事件，不按人各扫一遍。 */
  function eventTextMap() {
    var map = {};
    ['contact', 'favor'].forEach(function (kind) {
      var rows = App.Store.queryEvents({ kind: kind }) || [];
      for (var i = 0; i < rows.length; i++) {
        var e = rows[i];
        var ex = e.extra || {};
        var bits = [e.title, ex.summary, ex.note].filter(Boolean);
        if (!bits.length) continue;
        map[e.refId] = (map[e.refId] ? map[e.refId] + ' ' : '') + bits.join(' ');
      }
    });
    return map;
  }

  /** 一个人身上能搜的字段；命中哪个字段会写进结果，列表里能说明「为什么搜到」。 */
  function searchFields(p, nameMap, evMap) {
    var meta = p.meta || {};
    var out = [
      { text: p.name, label: '称呼' },
      { text: p.relationFull, label: '关系' },
      { text: (p.tags || []).join(' '), label: '标签' },
      { text: meta.notes || '', label: '备注' },
      { text: meta.preferences || '', label: '偏好' }
    ];
    dateList(meta).forEach(function (d) {
      out.push({ text: d.title + ' ' + d.date, label: '重要日期' });
    });
    (p.links || []).forEach(function (l) {
      var name = nameMap && nameMap[l.personId];
      if (name) out.push({ text: name, label: '关联人物' });
    });
    /* 来往摘要、人情事由与备注也进搜索：记下来的事不该搜不到。 */
    var ev = evMap && evMap[p.id];
    if (ev) out.push({ text: ev, label: '来往记录' });
    return out;
  }

  function personScore(q, fields) {
    var nq = normText(q), cq = compactText(q);
    var best = 0, hit = '';
    if (!nq) return { score: 0, hit: '' };
    fields.forEach(function (f) {
      var text = normText(f.text);
      if (!text) return;
      var ct = compactText(text);
      var s = 0;
      if (text === nq || (cq && ct === cq)) s = 120;
      else if (text.indexOf(nq) === 0 || (cq && ct.indexOf(cq) === 0)) s = 92;
      else if (text.indexOf(nq) >= 0 || (cq && ct.indexOf(cq) >= 0)) s = 76;
      else s = subsequenceScore(cq || nq, ct || text);
      if (s > best) { best = s; hit = f.label; }
    });
    return { score: best, hit: hit };
  }

  /** 空关键词不出结果；结果按分数降序，同分按称呼。 */
  function searchPeople(q, limit) {
    var nq = String(q === null || q === undefined ? '' : q).trim();
    if (!nq) return [];
    var list = allPeople(false);
    var nameMap = {};
    list.forEach(function (p) { nameMap[p.id] = p.name; });
    var evMap = eventTextMap();
    var hits = [];
    list.forEach(function (p) {
      var r = personScore(nq, searchFields(p, nameMap, evMap));
      if (!r.score) return;
      hits.push({ person: p, score: r.score, hit: r.hit });
    });
    hits.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.person.name < b.person.name ? -1 : (a.person.name > b.person.name ? 1 : 0);
    });
    return limit ? hits.slice(0, limit) : hits;
  }

  function sortPeople(list, mode) {
    list.sort(function (a, b) {
      if (mode === 'birthday') {
        var da = a.daysUntilBirthday === null ? 99999 : a.daysUntilBirthday;
        var db = b.daysUntilBirthday === null ? 99999 : b.daysUntilBirthday;
        if (da !== db) return da - db;
      } else if (mode === 'recent') {
        var ra = a.daysSince === null ? 99999 : a.daysSince;
        var rb = b.daysSince === null ? 99999 : b.daysSince;
        if (ra !== rb) return ra - rb;
      } else {
        var oa = a.overdue ? a.daysSince - a.cadenceDays : -1;
        var ob = b.overdue ? b.daysSince - b.cadenceDays : -1;
        if (oa !== ob) return ob - oa;
        var na = a.daysSince === null ? 99999 : a.daysSince;
        var nb = b.daysSince === null ? 99999 : b.daysSince;
        if (na !== nb) return nb - na;
      }
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    return list;
  }

  /* ---------- 渲染 ---------- */

  function statusHTML(p) {
    if (p.overdueHeavy) return '<span class="pp-flag danger">超两倍</span>';
    if (p.overdue) return '<span class="pp-flag warn">该联系</span>';
    return '';
  }

  /** 从没记过来往时的说明。记过人情的人不该被说成「什么都没发生」。 */
  function noContactText(p) {
    var fc = (p.favor && p.favor.count) || 0;
    return fc ? '还没记过来往 · 有 ' + fc + ' 笔人情' : '还没记过来往';
  }

  /** 列表第二行：天数单独加粗，按超期档上色；其余部分仍是普通灰字。 */
  function contactLineHTML(p) {
    if (p.daysSince === null) return noContactText(p);
    if (p.daysSince === 0) return '今天有过来往';
    var cls = p.overdueHeavy ? ' heavy' : (p.overdue ? ' warn' : '');
    return '<b class="pp-days' + cls + '">' + p.daysSince + '</b> 天前来往';
  }

  function birthdayText(p) {
    if (p.daysUntilBirthday === null) return '生日未填';
    var prefix = (p.meta && p.meta.birthdayLunar && App.LunarBirthday) ? '农历 · ' : '';
    if (p.daysUntilBirthday === 0) return prefix + '今天生日';
    return prefix + p.daysUntilBirthday + ' 天后生日';
  }

  /** 页头第二行只报事实：几个人、几个该联系、几个重要日子在 30 天内。 */
  function pageHead(total, overdue, soon) {
    var line = total
      ? '<b>' + total + ' 个人</b>在你记得的范围里 · <b>' + overdue + ' 个</b>该联系 · <b>' +
        soon + ' 个</b>重要日子在 30 天内。'
      : '这里还空着。加第一个人之后，生日和久未联系都会在这里浮上来。';
    return '<header class="pp-head">' +
      '<div><span class="pp-eyebrow">PEOPLE</span><h1>人物</h1>' +
      '<p>记住重要的人；生日和久未联系时，这里会提醒你。<br>' + line + '</p></div>' +
      '<div class="pp-head-actions">' +
      '<button class="pp-btn ghost" type="button" data-pp-manage>管理</button>' +
      '<button class="pp-btn primary" type="button" data-pp-add>＋ 添加人物</button></div>' +
      '</header>';
  }

  function segmented(counts) {
    function seg(id, label, n) {
      return '<button type="button" class="pp-seg-item' + (tab === id ? ' active' : '') +
        '" data-pp-tab="' + id + '">' + label + (n ? '<b>' + n + '</b>' : '') + '</button>';
    }
    return '<div class="pp-seg">' + seg('list', '人物', counts.list) +
      seg('recent', '近期', counts.recent) + seg('contacts', '来往', counts.contacts) +
      seg('graph', '图谱', counts.graph) + '</div>';
  }

  function toolbar() {
    var rels = '<option value="all">全部关系</option>' + RELATIONS.map(function (r) {
      return '<option value="' + r.id + '"' + (relFilter === r.id ? ' selected' : '') + '>' + r.name + '</option>';
    }).join('');
    var sorts = [['overdue', '该联系优先'], ['birthday', '生日临近'], ['recent', '最近添加']].map(function (s) {
      return '<option value="' + s[0] + '"' + (sortMode === s[0] ? ' selected' : '') + '>' + s[1] + '</option>';
    }).join('');
    var tagMap = {};
    allPeople(false).forEach(function (p) {
      p.tags.forEach(function (t) { tagMap[t] = 1; });
    });
    var tagKeys = Object.keys(tagMap).sort();
    var tagSel = '<select class="pp-select" id="pp-tag"><option value="all">全部标签</option>' +
      tagKeys.map(function (t) {
        return '<option value="' + esc(t) + '"' + (tagFilter === t ? ' selected' : '') + '>' + esc(t) + '</option>';
      }).join('') + '</select>';
    return '<div class="pp-toolbar">' +
      '<label class="pp-search">' +
      '<svg class="pp-search-ico" viewBox="0 0 16 16" aria-hidden="true">' +
      '<circle cx="7" cy="7" r="4.4"></circle><path d="M10.3 10.3 13.8 13.8"></path></svg>' +
      '<input type="search" id="pp-search" placeholder="搜称呼、关系、标签、备注" value="' + esc(keyword) + '"></label>' +
      '<select class="pp-select" id="pp-rel">' + rels + '</select>' +
      tagSel +
      '<select class="pp-select" id="pp-sort">' + sorts + '</select>' +
      '</div>';
  }

  /** 状态档：'' 正常 / warn 该联系 / heavy 超两倍。列表的色阶只认这一处。 */
  function stateCls(p) {
    if (p.overdueHeavy) return 'heavy';
    if (p.overdue) return 'warn';
    return '';
  }

  /** 「生日 6 天后」里的数字单独加粗，其余原样；只在 people.js 里格式化一次。 */
  function eventHTML(p) {
    var e = p.nextEvent;
    if (!e) return '<span class="pp-next">还没记日期</span>';
    var when = e.days === 0 ? '今天' : '<b>' + e.days + '</b> 天后';
    var cls = (e.type === 'birthday' && e.days <= 30) ? ' cake' : '';
    return '<span class="pp-next' + cls + '">' + esc(e.title) + ' ' + when + '</span>';
  }

  function rowHTML(p, hit) {
    var initial = p.name ? p.name.slice(0, 1) : '?';
    var tags = p.tags.length ? '<span class="pp-tags">' + p.tags.map(function (t) {
      return '<span class="pp-tag">' + esc(t) + '</span>';
    }).join('') + '</span>' : '';
    var cls = stateCls(p);
    var pill = p.overdueHeavy ? '<span class="pp-flag danger">超两倍</span>'
      : (p.overdue ? '<span class="pp-flag warn">该联系</span>' : '');
    var pct = (p.cadenceDays > 0 && p.daysSince !== null)
      ? Math.min(100, Math.round(p.daysSince / p.cadenceDays * 100)) : 0;
    /* 节奏条：左「间隔 N 天」，右「已过 N 天」，下面一条进度。 */
    var rhythm = p.cadenceDays > 0
      ? '<span class="pp-rhythm"><span class="pp-rhythm-top"><small>间隔 ' + p.cadenceDays + ' 天</small>' +
        '<b class="' + cls + '">' + (p.daysSince === null ? '—' : p.daysSince) + '</b></span>' +
        '<span class="pp-track"><i class="' + cls + '" style="width:' + pct + '%"></i></span></span>'
      : '<span class="pp-rhythm"><span class="pp-rhythm-top"><small>未设间隔</small>' +
        '<b class="quiet">—</b></span><span class="pp-track"><i style="width:0"></i></span></span>';
    return '<button type="button" class="pp-row" data-pp-open="' + esc(p.id) + '"' +
      ' style="--rc:' + (RELATION_COLORS[p.relation] || RELATION_COLORS.other) +
      ';--rcbg:' + (RELATION_TINTS[p.relation] || RELATION_TINTS.other) + '">' +
      '<span class="pp-avatar">' + esc(initial) + '</span>' +
      '<span class="pp-main"><span class="pp-name"><b>' + esc(p.name) + '</b>' + tags + '</span>' +
      '<span class="pp-sub">' + esc(p.relationFull) + ' · ' + contactLineHTML(p) +
      (hit ? ' · 命中' + esc(hit) : '') + '</span></span>' +
      rhythm +
      '<span class="pp-side">' + pill + eventHTML(p) + '</span>' +
      '</button>';
  }

  /** 当前筛选 + 搜索 + 排序后的可见行；列表和底栏都读这一份，不各算一遍。 */
  function visibleRows() {
    var hits = keyword ? searchPeople(keyword) : null;
    var rows = hits ? hits.map(function (x) { return x.person; }) : allPeople(false);
    if (relFilter !== 'all') rows = rows.filter(function (p) { return p.relation === relFilter; });
    if (tagFilter !== 'all') rows = rows.filter(function (p) { return p.tags.indexOf(tagFilter) >= 0; });
    sortPeople(rows, sortMode);
    return rows;
  }

  function listPane() {
    var hits = keyword ? searchPeople(keyword) : null;
    var rows = visibleRows();
    var hint = hits ? '<p class="pp-search-hint">找到 ' + rows.length +
      ' 人 · 可搜称呼、关系、标签、备注、偏好、日期</p>' : '';
    if (!rows.length) {
      if (keyword) {
        return '<div id="pp-list-box">' + hint + '<div class="pp-empty"><b>没有匹配的人</b>' +
          '<p>换个称呼、标签或备注里的词试试。</p></div></div>';
      }
      return '<div id="pp-list-box"><div class="pp-blank">' +
        '<span class="pp-blank-glyph" aria-hidden="true">♧</span>' +
        '<b>还没有记录的人</b>' +
        '<p>先加一个你不想忘记生日的人。<br>之后每次见面、通话、送礼，记一笔就够。</p>' +
        '<button class="pp-btn primary" type="button" data-pp-add>＋ 添加第一个人</button>' +
        '<i class="pp-blank-rule"></i>' +
        '<div class="pp-blank-steps">' +
        '<div><b>① 建人</b><small>称呼、关系、生日，一分钟填完</small></div>' +
        '<div><b>② 记来往</b><small>见了一面、打了个电话，写一句话</small></div>' +
        '<div><b>③ 等提醒</b><small>生日前、久未联系时出现在提醒中心</small></div>' +
        '</div></div></div>';
    }
    var hitById = {};
    if (hits) hits.forEach(function (x) { hitById[x.person.id] = x.hit; });
    return '<div id="pp-list-box">' + hint +
      '<div class="pp-list">' + rows.map(function (p) {
        var hit = hitById[p.id];
        return rowHTML(p, hit === '称呼' ? '' : hit);
      }).join('') + '</div></div>';
  }

  /* ---------- 右栏：三张不随人数变化的卡 ---------- */

  /** 本月的来往按方式拆开；只统计当前月，不累加历史。 */
  function monthStats() {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth();
    var out = { total: 0, by: {}, lastAt: null };
    var events = App.Store.queryEvents({ kind: 'contact' }) || [];
    events.forEach(function (e) {
      var d = new Date(e.startedAt);
      if (isNaN(d.getTime()) || d.getFullYear() !== y || d.getMonth() !== m) return;
      var ch = (e.extra && e.extra.channel) || 'meet';
      out.by[ch] = (out.by[ch] || 0) + 1;
      out.total++;
      if (!out.lastAt || d.getTime() > new Date(out.lastAt).getTime()) out.lastAt = e.startedAt;
    });
    return out;
  }

  function monthDayText(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }

  /** 已收起 = 含归档查询减去在用；不另存计数。 */
  function archivedCount() {
    return Math.max(0, allPeople(true).length - allPeople(false).length);
  }

  function railHTML(list) {
    var ms = monthStats();
    var shown = CHANNELS.filter(function (c) { return (ms.by[c.id] || 0) > 0; });
    if (!shown.length) shown = CHANNELS.slice(0, 3);
    var bars = shown.map(function (c) {
      var n = ms.by[c.id] || 0;
      var w = ms.total ? Math.round(n / ms.total * 100) : 0;
      return '<div class="pp-bar-row"><span>' + c.name + '</span>' +
        '<span class="pp-bar"><i style="width:' + w + '%"></i></span><b>' + n + '</b></div>';
    }).join('');

    var relCount = {};
    list.forEach(function (p) { relCount[p.relation] = (relCount[p.relation] || 0) + 1; });
    var relRows = RELATIONS.filter(function (r) { return relCount[r.id]; }).map(function (r) {
      return '<div class="pp-dot-row"><i style="background:' + RELATION_COLORS[r.id] + '"></i>' +
        r.name + '<b>' + relCount[r.id] + '</b></div>';
    }).join('') || '<div class="pp-dot-row quiet">还没有人</div>';

    var noBday = list.filter(function (p) { return !p.meta.birthday; }).length;
    var noCad = list.filter(function (p) { return !p.cadenceDays; }).length;
    var noLink = list.filter(function (p) { return !p.links.length; }).length;
    var archived = archivedCount();

    return '<aside class="pp-rail">' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>这个月</h2><em>' + (new Date().getMonth() + 1) + ' 月</em></div>' +
      '<div class="pp-big"><b>' + ms.total + '</b><span>笔来往</span></div>' +
      '<div class="pp-bars">' + bars + '</div>' +
      '<div class="pp-card-foot"><span>' + (ms.lastAt ? '最近一笔 ' + monthDayText(ms.lastAt) : '这个月还没记过来往') + '</span></div>' +
      '</section>' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>关系分布</h2><em>' + list.length + ' 人</em></div>' +
      relRows +
      (list.length ? '' : '<div class="pp-card-foot"><span>加第一个人后，这里开始统计</span></div>') +
      '</section>' +
      '<section class="pp-card fill">' +
      '<div class="pp-card-h"><h2>待补全</h2><em>只报数量</em></div>' +
      '<div class="pp-check-row">没填生日<b class="' + (noBday ? '' : 'zero') + '">' + noBday + ' 人</b></div>' +
      '<div class="pp-check-row">没设联系间隔<b class="' + (noCad ? '' : 'zero') + '">' + noCad + ' 人</b></div>' +
      '<div class="pp-check-row">没关联任何人<b class="' + (noLink ? '' : 'zero') + '">' + noLink + ' 人</b></div>' +
      '<div class="pp-card-foot"><span>已收起 ' + archived + ' 人</span>' +
      '<button class="pp-link" type="button" data-pp-manage>去管理</button></div>' +
      '</section>' +
      '</aside>';
  }

  /** 列表底栏：人数、排序口径、已收起。不参与滚动，永远贴容器底。 */
  function panelFoot(list) {
    var sortName = { overdue: '该联系优先', birthday: '生日临近', recent: '最近添加' };
    var right = list.length ? ('已收起 ' + archivedCount() + ' 人') : '还没有人';
    return '<div class="pp-panel-foot">' +
      '<span>共 <b>' + list.length + '</b> 人 · 排序：<b>' + (sortName[sortMode] || '该联系优先') + '</b></span>' +
      '<span>' + right + '</span></div>';
  }

  /** 近期段的数据：该联系谁（超期排序）+ 30 天内的重要日子。 */
  function recentData() {
    var rows = allPeople(false);
    var due = rows.filter(function (p) { return p.overdue; }).sort(function (a, b) {
      return (b.daysSince - b.cadenceDays) - (a.daysSince - a.cadenceDays);
    });
    var upcoming = [];
    rows.forEach(function (p) {
      (p.events || []).forEach(function (e) {
        if (e.days <= 30) upcoming.push({ p: p, e: e });
      });
    });
    upcoming.sort(function (a, b) { return a.e.days - b.e.days; });
    return { due: due, upcoming: upcoming, total: rows.length };
  }

  /** 左列行：和人物列表同一套行卡，把「最近日期」换成「超了几天」。 */
  function recentRowHTML(p) {
    var tone = p.overdueHeavy ? 'heavy' : 'warn';
    var pct = p.cadenceDays > 0
      ? Math.min(100, Math.round(p.daysSince / (p.cadenceDays * 2) * 100))
      : 100;
    var over = Math.max(1, p.daysSince - p.cadenceDays);
    return '<button type="button" class="pp-row" data-pp-open="' + esc(p.id) + '"' +
      ' style="--rc:' + (RELATION_COLORS[p.relation] || RELATION_COLORS.other) +
      ';--rcbg:' + (RELATION_TINTS[p.relation] || RELATION_TINTS.other) + '">' +
      '<span class="pp-avatar">' + esc(p.name.slice(0, 1)) + '</span>' +
      '<span class="pp-main"><span class="pp-name"><b>' + esc(p.name) + '</b></span>' +
      '<span class="pp-sub">' + esc(p.relationFull) + ' · ' + contactLineHTML(p) + '</span></span>' +
      '<span class="pp-rhythm"><span class="pp-rhythm-top"><small>间隔 ' + p.cadenceDays + ' 天</small>' +
      '<b class="' + tone + '">' + p.daysSince + '</b></span>' +
      '<span class="pp-track"><i class="' + tone + '" style="width:' + pct + '%"></i></span></span>' +
      '<span class="pp-side">' + statusHTML(p) +
      '<span class="pp-next">超 ' + over + ' 天</span></span></button>';
  }

  function recentLeftHTML(due, total) {
    var head = '<div class="pp-recent-head"><div><h2>该联系谁</h2>' +
      '<p>按超期天数从多到少排；间隔是每个人自己的联系节奏。</p></div>' +
      '<span class="pp-recent-count">' + due.length + ' 人</span></div>';
    var list;
    if (!due.length) {
      list = '<div class="pp-recent-empty">' +
        '<span class="pp-blank-glyph pp-recent-glyph" aria-hidden="true">♧</span>' +
        '<b>现在没有超期的人</b>' +
        '<p>所有人都还在自己的节奏里。<br>想看看整体，回人物列表。</p>' +
        '<button class="pp-btn ghost" type="button" data-pp-goto="list">去人物列表</button></div>';
    } else {
      var rest = Math.max(0, total - due.length);
      list = '<div id="pp-recent-box" class="pp-recent-box"><div class="pp-list">' +
        due.map(recentRowHTML).join('') + '</div>' +
        (rest ? '<p class="pp-recent-rest">还有 ' + rest + ' 人没超期，都在自己的节奏里。</p>' : '') +
        '</div>';
    }
    return '<div class="pp-panel pp-recent-panel">' + head + list +
      (due.length ? '<div class="pp-recent-tip">记一次来往，这个人就会从名单里消失，直到下次超期。</div>' : '') +
      '<div class="pp-panel-foot"><span>共 <b>' + due.length + '</b> 人该联系 · 按超期天数排序</span>' +
      '<span>超期越久越靠前</span></div></div>';
  }

  /** 日期可能是 Date，也可能是 YYYY-MM-DD 字符串；拆出月日给徽章用。 */
  function monthDay(value) {
    if (value instanceof Date) return { m: value.getMonth() + 1, d: value.getDate() };
    var s = String(value || '');
    var hit = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (hit) return { m: Number(hit[2]), d: Number(hit[3]) };
    var dt = new Date(s);
    return { m: dt.getMonth() + 1, d: dt.getDate() };
  }

  function recentRailHTML(upcoming) {
    var cfg = reminderSettings();
    var rows = upcoming.slice(0, 5).map(function (x) {
      var md = monthDay(x.e.date);
      var days = x.e.days === 0 ? '今天' : x.e.days + ' 天后';
      var gift = x.e.days <= 7 && x.p.favor && x.p.favor.lastReceived;
      return '<button type="button" class="pp-date-row" data-pp-open="' + esc(x.p.id) + '">' +
        '<span class="pp-date-badge"><b>' + md.d + '</b><small>' + md.m + ' 月</small></span>' +
        '<span class="pp-date-main"><b>' + esc(x.p.name) + '</b>' +
        '<small>' + esc(x.e.title) + ' · ' + esc(x.p.relationFull) + '</small>' +
        (gift ? '<em>上次收到「' + esc(x.p.favor.lastReceived.title) + '」，要不要回礼</em>' : '') +
        '</span><span class="pp-date-days' + (x.e.days === 0 ? ' today' : '') + '">' + days + '</span></button>';
    }).join('');
    var datesCard = '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>30 天内的重要日子</h2><em>' + upcoming.length + ' 个</em></div>' +
      '<div class="pp-date-list">' + (rows || '<p class="pp-quiet">最近 30 天没有重要日子。</p>') + '</div>' +
      '<p class="pp-card-note">生日前 7 天、纪念日前 N 天进入这里。</p>' +
      '<div class="pp-card-foot"><span>生日与纪念日都算</span><span>点一行进详情</span></div></section>';

    function line(on, title) {
      return '<div class="pp-remind-line' + (on ? '' : ' off') + '"><i></i><span>' + title + '</span>' +
        '<em>' + (on ? '开' : '关') + '</em></div>';
    }
    var remindCard = '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>提醒</h2><em>只在首页</em></div>' +
      line(cfg.enabled && cfg.birthday, '生日') +
      line(cfg.enabled && cfg.dates, '重要日期') +
      line(cfg.enabled && cfg.overdue, '久未联系') +
      '<p class="pp-card-note">不弹系统通知，只进首页提醒中心。</p>' +
      '<div class="pp-card-foot"><span>三类提醒</span>' +
      '<button class="pp-link" type="button" data-pp-remind>提醒设置</button></div></section>';

    var ruleCard = '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>怎么算的</h2><em>自然日</em></div>' +
      '<div class="pp-rule-list">' +
      '<div class="pp-rule-row"><span>超过间隔</span><b class="warn">该联系</b></div>' +
      '<div class="pp-rule-row"><span>超过两倍</span><b class="heavy">超两倍</b></div>' +
      '<div class="pp-rule-row"><span>今天记过</span><b class="quiet">算 0 天</b></div>' +
      '</div><p class="pp-card-note">间隔和上次来往都从同一条记录算，不另存。</p></section>';

    return '<aside class="pp-rail pp-rail-recent">' + datesCard + remindCard + ruleCard + '</aside>';
  }

  function contactEvents() {
    var events = App.Store.queryEvents({ kind: 'contact' }) || [];
    if (contactPerson !== 'all') events = events.filter(function (e) { return e.refId === contactPerson; });
    if (contactChannel !== 'all') events = events.filter(function (e) { return (e.extra && e.extra.channel) === contactChannel; });
    return events;
  }

  function csvCell(v) {
    var s = String(v === undefined || v === null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportContacts() {
    var events = contactEvents();
    if (!events.length) { App.UI.toast('没有可导出的来往'); return; }
    var byId = {};
    allPeople(true).forEach(function (p) { byId[p.id] = p; });
    var lines = ['日期,时间,称呼,方式,摘要'];
    events.forEach(function (e) {
      var d = new Date(e.startedAt);
      var date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
      var time = pad(d.getHours()) + ':' + pad(d.getMinutes());
      var p = byId[e.refId];
      lines.push([date, time, p ? p.name : '已删除的人',
        chName(e.extra && e.extra.channel),
        (e.extra && e.extra.summary) || ''].map(csvCell).join(','));
    });
    var blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '帮手库-来往-' + todayStr() + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    App.UI.toast('已导出 ' + events.length + ' 条');
  }

  function whenParts(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return { d: '', t: '' };
    return {
      d: (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日',
      t: pad(d.getHours()) + ':' + pad(d.getMinutes())
    };
  }

  function ledgerRail(events, byId) {
    var ms = monthStats();
    var shown = CHANNELS.filter(function (c) { return (ms.by[c.id] || 0) > 0; });
    if (!shown.length) shown = CHANNELS.slice(0, 3);
    var bars = shown.map(function (c) {
      var n = ms.by[c.id] || 0;
      var w = ms.total ? Math.round(n / ms.total * 100) : 0;
      return '<div class="pp-bar-row"><span>' + c.name + '</span>' +
        '<span class="pp-bar"><i style="width:' + w + '%"></i></span><b>' + n + '</b></div>';
    }).join('');

    var cnt = {};
    events.forEach(function (e) { if (e.refId) cnt[e.refId] = (cnt[e.refId] || 0) + 1; });
    var top = Object.keys(cnt).map(function (id) {
      return { person: byId[id], n: cnt[id] };
    }).filter(function (x) { return !!x.person; }).sort(function (a, b) {
      return b.n - a.n || a.person.name.localeCompare(b.person.name);
    }).slice(0, 5);
    var max = top.length ? top[0].n : 0;
    var topRows = top.map(function (x, i) {
      var pct = max ? Math.round(x.n / max * 100) : 0;
      return '<button type="button" class="pp-top-row" data-pp-open="' + esc(x.person.id) + '">' +
        '<span class="pp-rank">' + (i + 1) + '</span>' +
        '<span class="pp-avatar tiny">' + esc(x.person.name.slice(0, 1)) + '</span>' +
        '<span class="pp-top-name">' + esc(x.person.name) + '</span>' +
        '<span class="pp-top-bar"><i style="width:' + pct + '%"></i></span>' +
        '<b>' + x.n + '</b></button>';
    }).join('') || '<p class="pp-quiet">还没有来往。</p>';

    return '<aside class="pp-rail pp-rail-ledger">' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>这个月</h2><em>' + (new Date().getMonth() + 1) + ' 月</em></div>' +
      '<div class="pp-big"><b>' + ms.total + '</b><span>笔来往</span></div>' +
      '<div class="pp-bars">' + bars + '</div>' +
      '<div class="pp-card-foot"><span>' + (ms.lastAt ? '最近一笔 ' + monthDayText(ms.lastAt) : '这个月还没记过来往') + '</span></div>' +
      '</section>' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>常来往的人</h2><em>前 5 位</em></div>' + topRows + '</section>' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>怎么记</h2><em>一次一条</em></div>' +
      '<p class="pp-card-note">见面、通话、消息、送礼都算一次来往；记一次，这个人的联系间隔重新计时。</p>' +
      '<div class="pp-card-foot"><span>CSV 含日期、称呼、方式、摘要</span>' +
      '<button class="pp-link" type="button" data-pc-export>导出</button></div></section>' +
      '</aside>';
  }

  function contactsPane() {
    var events = contactEvents();
    var people = allPeople(false);
    var allForName = allPeople(true);
    var byId = {};
    allForName.forEach(function (p) { byId[p.id] = p; });

    var chs = '<option value="all">全部方式</option>' + CHANNELS.map(function (c) {
      return '<option value="' + c.id + '"' + (contactChannel === c.id ? ' selected' : '') + '>' + c.name + '</option>';
    }).join('');
    var ps = '<option value="all">全部人物</option>' + people.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (contactPerson === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
    var bar = '<div class="pp-toolbar pp-ledger-bar">' +
      '<select class="pp-select" id="pc-ch">' + chs + '</select>' +
      '<select class="pp-select" id="pc-person">' + ps + '</select>' +
      '<button class="pp-btn ghost" type="button" data-pc-export>导出 CSV</button>' +
      '<span class="pp-toolbar-note">只导出当前筛选</span></div>';

    var rows = events.slice(0, 200).map(function (e) {
      var p = byId[e.refId];
      var name = p ? p.name : '已删除的人';
      var chId = (e.extra && e.extra.channel) || 'meet';
      var chLabel = chName(chId);
      var summary = (e.extra && e.extra.summary) || '';
      var when = whenParts(e.startedAt);
      return '<button type="button" class="pp-row" data-pp-open="' + esc(e.refId || '') + '">' +
        '<span class="pp-avatar pp-ch ' + esc(chId) + '">' + esc(chLabel.slice(0, 1)) + '</span>' +
        '<span class="pp-main"><span class="pp-name"><b>' + esc(name) + '</b>' +
        '<i class="pp-kind">' + esc(chLabel) + '</i></span>' +
        '<span class="pp-sub">' + esc(summary || '没有写摘要') + '</span></span>' +
        '<span class="pp-when"><b>' + esc(when.d) + '</b><small>' + esc(when.t) + '</small></span>' +
        '</button>';
    }).join('');

    /* 一条都没有 vs 被筛选掉：两种空态不能共用一句话 */
    var hasAnyContact = !!events.length ||
      (App.Store.queryEvents({ kind: 'contact' }) || []).length > 0;
    var panel = '<div class="pp-panel pp-ledger-panel">' +
      '<div class="pp-recent-head"><div><h2>来往流水</h2>' +
      '<p>按时间从新到旧；点一行进详情。</p></div>' +
      '<span class="pp-recent-count">' + events.length + ' 条</span></div>' +
      (events.length ? '<div class="pp-recent-box"><div class="pp-list">' + rows + '</div></div>' :
        '<div class="pp-recent-empty"><span class="pp-blank-glyph pp-recent-glyph" aria-hidden="true">♧</span>' +
        (hasAnyContact
          ? '<b>没有符合条件的来往</b><p>换个方式或人物试试。</p>'
          : '<b>还没有来往</b><p>记一次见面、通话或送礼，这里会按时间从新到旧排出来。</p>') +
        '</div>') +
      '<div class="pp-panel-foot"><span>共 <b>' + events.length + '</b> 条' +
      (events.length > 200 ? ' · 只显示最近 200 条' : '') + '</span>' +
      '<span>按时间从新到旧</span></div></div>';

    return bar + '<div class="pp-body">' + panel + ledgerRail(events, byId) + '</div>';
  }

  /** 图谱段：左列画布面板 + 右栏三卡，和列表 / 近期 / 来往同一套版式。 */
  function graphPane(graph) {
    var byRel = {};
    graph.nodes.forEach(function (n) {
      if (!byRel[n.relation]) byRel[n.relation] = { name: n.relationName, n: 0 };
      byRel[n.relation].n++;
    });
    var relRows = RELATIONS.filter(function (r) { return byRel[r.id]; }).map(function (r) {
      var w = graph.nodes.length ? Math.round(byRel[r.id].n / graph.nodes.length * 100) : 0;
      return '<div class="pp-bar-row"><span>' + r.name + '</span>' +
        '<span class="pp-bar"><i style="width:' + w + '%;background:' + RELATION_COLORS[r.id] + '"></i></span>' +
        '<b>' + byRel[r.id].n + '</b></div>';
    }).join('') || '<div class="pp-dot-row quiet">还没有人</div>';

    var keys = RELATIONS.filter(function (r) { return byRel[r.id]; }).map(function (r) {
      return '<span class="pp-graph-key"><i style="background:' + RELATION_COLORS[r.id] + '"></i>' +
        esc(r.name) + '</span>';
    }).join('');

    var hubs = graph.nodes.filter(function (n) { return n.degree; }).sort(function (a, b) {
      return b.degree - a.degree || a.name.localeCompare(b.name);
    }).slice(0, 5);
    var maxDeg = hubs.length ? hubs[0].degree : 0;
    var hubRows = hubs.map(function (n, i) {
      var pct = maxDeg ? Math.round(n.degree / maxDeg * 100) : 0;
      return '<button type="button" class="pp-top-row" data-pp-open="' + esc(n.id) + '">' +
        '<span class="pp-rank">' + (i + 1) + '</span>' +
        '<span class="pp-avatar tiny">' + esc(n.name.slice(0, 1)) + '</span>' +
        '<span class="pp-top-name">' + esc(n.name) + '</span>' +
        '<span class="pp-top-bar"><i style="width:' + pct + '%"></i></span>' +
        '<b>' + n.degree + '</b></button>';
    }).join('') || '<p class="pp-quiet">还没有连线。</p>';

    var lone = graph.nodes.filter(function (n) { return !n.degree; });
    var loneRows = lone.slice(0, 4).map(function (n) {
      return '<button type="button" class="pp-date-row" data-pp-open="' + esc(n.id) + '">' +
        '<span class="pp-date-badge"><b>' + esc(n.name.slice(0, 1)) + '</b><small>' + esc(n.relationName) + '</small></span>' +
        '<span class="pp-date-main"><b>' + esc(n.name) + '</b><small>' + esc(n.relationFull) + '</small></span>' +
        '</button>';
    }).join('');
    var loneMore = lone.length > 4 ? '<p class="pp-card-note">还有 ' + (lone.length - 4) + ' 人没连线。</p>' : '';

    var head = '<div class="pp-recent-head"><div><h2>关系图谱</h2>' +
      '<p>点和线都来自「关联人物」；点节点进详情。</p></div>' +
      '<span class="pp-recent-count">' + graph.edges.length + ' 条连线</span></div>';

    var canvas;
    if (graph.edges.length) {
      canvas = '<div class="pp-graph-box">' +
        '<div class="pp-graph-legend">' + keys + '</div>' +
        '<div id="pp-graph" class="pp-graph"></div></div>';
    } else {
      canvas = '<div class="pp-graph-box"><div class="pp-graph-empty">' +
        '<span class="pp-blank-glyph pp-recent-glyph" aria-hidden="true">♧</span>' +
        '<b>还没有连线</b>' +
        '<p>在人物详情的「关联人物」里把夫妻、父母子女串起来，<br>这里就会画出关系图。</p>' +
        '<button class="pp-btn ghost" type="button" data-pp-goto="list">去人物列表</button>' +
        '</div></div>';
    }

    var panel = '<div class="pp-panel pp-graph-panel">' + head + canvas +
      '<div class="pp-panel-foot"><span>共 <b>' + graph.nodes.length + '</b> 人 · <b>' +
      graph.edges.length + '</b> 条连线</span><span>点节点看详情，可拖拽缩放</span></div></div>';

    var rail = '<aside class="pp-rail pp-rail-graph">' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>关系大类</h2><em>' + graph.nodes.length + ' 人</em></div>' +
      '<div class="pp-bars">' + relRows + '</div>' +
      '<div class="pp-card-foot"><span>只按大类分色</span><span>不评亲疏</span></div>' +
      '</section>' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>连线最多的人</h2><em>前 5 位</em></div>' +
      '<div class="pp-hub-list">' + hubRows + '</div>' +
      '</section>' +
      '<section class="pp-card">' +
      '<div class="pp-card-h"><h2>还没连线的人</h2><em>' + lone.length + ' 人</em></div>' +
      '<div class="pp-date-list">' + (loneRows || '<p class="pp-quiet">' +
        (graph.nodes.length ? '每个人都连上了。' : '加一个人后，这里会标出还没连线的人。') + '</p>') + loneMore + '</div>' +
      '<div class="pp-card-foot"><span>' + (lone.length ? '在详情里加关联' : '关系都串起来了') + '</span>' +
      '<span>点节点看详情</span></div>' +
      '</section>' +
      '</aside>';

    return '<div class="pp-body">' + panel + rail + '</div>';
  }

  function render() {
    var root = document.getElementById('pp-body');
    if (!root) return;
    el.root = root;
    var people = allPeople(false);
    var graph = graphFrom(people);
    var counts = {
      list: people.length,
      recent: people.filter(function (p) { return p.overdue || (p.daysUntilBirthday !== null && p.daysUntilBirthday <= 30); }).length,
      contacts: (App.Store.queryEvents({ kind: 'contact' }) || []).length,
      graph: graph.edges.length
    };
    /* 页头那行数字与“近期”段同口径：超期 + 30 天内的生日，不各算一套。 */
    var overCount = people.filter(function (p) { return p.overdue; }).length;
    var soonCount = people.filter(function (p) {
      return !p.overdue && p.daysUntilBirthday !== null && p.daysUntilBirthday <= 30;
    }).length;
    /* 人物段：左列容器（列表 + 固定底栏）+ 右栏三卡；
       其余三段：同一个容器，内部滚动，不加右栏。
       两种都锁在同一屏高度里，底部永远齐平。 */
    var body;
    if (tab === 'list') {
      var rows = visibleRows();
      body = '<div class="pp-body">' +
        '<div class="pp-panel">' + listPane() + panelFoot(rows) + '</div>' +
        railHTML(people) +
        '</div>';
    } else if (tab === 'recent') {
      var rd = recentData();
      body = '<div class="pp-body">' + recentLeftHTML(rd.due, rd.total) + recentRailHTML(rd.upcoming) + '</div>';
    } else if (tab === 'contacts') {
      body = contactsPane();
    } else {
      body = graphPane(graph);
    }
    root.innerHTML = '<div class="pp-page">' + pageHead(counts.list, overCount, soonCount) + segmented(counts) +
      (tab === 'list' ? toolbar() : '') + body + '</div>';
    if (tab === 'graph' && App.PeopleGraph && App.PeopleGraph.mount) {
      App.PeopleGraph.mount(document.getElementById('pp-graph'), graph);
    } else if (App.PeopleGraph && App.PeopleGraph.dispose) {
      App.PeopleGraph.dispose();
    }
    /* 只有真的溢出时才渐隐最后一行，否则看起来像“还有内容” */
    var box = document.getElementById('pp-list-box');
    if (box) {
      box.classList.remove('scrollable');
      if (box.scrollHeight > box.clientHeight + 2) box.classList.add('scrollable');
    }
  }

  /* ---------- 表单 ---------- */

  function lunarPreview(meta) {
    var lb = meta && meta.lunarBirthday;
    if (!meta || !meta.birthdayLunar || !lb || !App.LunarBirthday) return '';
    var s = App.LunarBirthday.toSolar(lb.y, lb.m, lb.d, lb.leap);
    return s ? ('对应公历 ' + s) : '';
  }

  function paintLunarPreview() {
    var box = document.getElementById('pf-lpreview');
    if (!box) return;
    var y = parseInt(fieldValue('pf-ly'), 10);
    var m = parseInt(fieldValue('pf-lm'), 10);
    var d = parseInt(fieldValue('pf-ld'), 10);
    var leapEl = document.getElementById('pf-lb');
    var leap = !!(leapEl && leapEl.checked);
    if (!y || !m || !d) { box.textContent = ''; return; }
    if (!App.LunarBirthday || !App.LunarBirthday.available()) { box.textContent = '农历库没加载'; return; }
    var s = App.LunarBirthday.toSolar(y, m, d, leap);
    box.textContent = s ? ('对应公历 ' + s) : '这个农历日期不存在';
  }

  function detailOptions(relId, selected) {
    var list = detailsOf(relId);
    var html = '<option value="">不填</option>';
    if (selected && list.indexOf(selected) < 0) {
      html += '<option value="' + esc(selected) + '" selected>' + esc(selected) + '</option>';
    }
    return html + list.map(function (d) {
      return '<option value="' + esc(d) + '"' + (selected === d ? ' selected' : '') + '>' + d + '</option>';
    }).join('');
  }

  /* ---------- 弹窗骨架（外观在 css/people-modal.css） ---------- */

  function ppmHead(eyebrow, title, lead) {
    return '<div class="ppm-head">' +
      (eyebrow ? '<span class="ppm-eyebrow">' + esc(eyebrow) + '</span>' : '') +
      '<h2>' + title + '</h2>' +
      (lead ? '<p class="ppm-lead">' + lead + '</p>' : '') +
      '</div>';
  }

  function ppmSec(title, hint, inner) {
    return '<div class="ppm-sec">' +
      '<div class="ppm-sec-h"><h3>' + esc(title) + '</h3>' +
      (hint ? '<em>' + esc(hint) + '</em>' : '') + '</div>' +
      inner + '</div>';
  }

  /**
   * 多选一胶囊。值写进隐藏 input，保存逻辑继续走 fieldValue(id)，一处都不用改。
   * options 可以是字符串数组，也可以是 { value, label }。
   */
  function ppmChips(id, options, current) {
    var cur = (current === undefined || current === null) ? '' : String(current);
    var btns = (options || []).map(function (o) {
      var val = (o && typeof o === 'object') ? o.value : o;
      var lab = (o && typeof o === 'object') ? o.label : o;
      var on = String(val) === cur ? ' on' : '';
      return '<button type="button" class="ppm-chip' + on + '" data-v="' + esc(val) + '">' + esc(lab) + '</button>';
    }).join('');
    return '<div class="ppm-chips" data-ppm-for="' + esc(id) + '">' + btns + '</div>' +
      '<input type="hidden" id="' + esc(id) + '" value="' + esc(cur) + '">';
  }

  /** 具体称呼：空值对应原来的「不填」，避免胶囊组没有可选项。 */
  function ppmDetailChips(relId, current) {
    var list = [{ value: '', label: '不填' }].concat((detailsOf(relId) || []).map(function (d) {
      return { value: d, label: d };
    }));
    return ppmChips('pf-rdetail', list, current || '');
  }

  function ppmFoot(left, buttons) {
    return '<div class="ppm-foot">' +
      '<span class="ppm-hint">' + (left || '') + '</span>' +
      '<span class="ppm-acts">' + buttons + '</span></div>';
  }

  /** 编辑人物时的预览头：一眼确认改的是谁。 */
  function ppmWho(p) {
    var rel = p.relation || 'other';
    var fg = RELATION_COLORS[rel] || 'var(--nx-coral-deep)';
    var bg = RELATION_TINTS[rel] || 'var(--nx-peach)';
    var tags = (p.tags || []).slice(0, 3).map(function (tg) {
      return '<span>' + esc(tg) + '</span>';
    }).join('');
    return '<div class="ppm-who" style="--rc:' + fg + ';--rcbg:' + bg + '">' +
      '<span class="ppm-who-av">' + esc(String(p.name || '').slice(0, 1)) + '</span>' +
      '<span class="ppm-who-txt"><b>' + esc(p.name || '') + '</b>' +
      '<small>' + esc(p.relationFull || '') + '</small>' +
      (tags ? '<span class="ppm-tags">' + tags + '</span>' : '') +
      '</span></div>';
  }

  /** 胶囊点击：只改隐藏 input 的值并派发 change，原有 change 监听照旧生效。 */
  function bindChipGroups() {
    if (bindChipGroups.done) return;
    bindChipGroups.done = true;
    document.addEventListener('click', function (e) {
      var chip = (e.target && e.target.closest) ? e.target.closest('.ppm-chip') : null;
      if (!chip) return;
      var wrap = chip.parentNode;
      if (!wrap || !wrap.getAttribute) return;
      var forId = wrap.getAttribute('data-ppm-for');
      if (!forId) return;
      var input = document.getElementById(forId);
      if (!input) return;
      var v = chip.getAttribute('data-v');
      if (input.value === v) return;
      input.value = v;
      var kids = wrap.querySelectorAll('.ppm-chip');
      for (var i = 0; i < kids.length; i++) {
        kids[i].classList.toggle('on', kids[i] === chip);
      }
      var ev;
      try { ev = new Event('change', { bubbles: true }); }
      catch (err) { ev = document.createEvent('HTMLEvents'); ev.initEvent('change', true, false); }
      input.dispatchEvent(ev);
    }, true);
  }


  function personForm(id) {
    var en = id ? App.Store.getEntity(id) : null;
    var meta = (en && en.meta) || {};
    var isEdit = !!en;
    var lb = meta.lunarBirthday || {};
    var rels = RELATIONS.map(function (r) {
      return '<option value="' + r.id + '"' + ((meta.relation || 'other') === r.id ? ' selected' : '') + '>' + r.name + '</option>';
    }).join('');
    var cads = CADENCES.map(function (n) {
      var label = n === 0 ? '不提醒' : '每 ' + n + ' 天';
      return '<option value="' + n + '"' + ((parseInt(meta.cadenceDays, 10) || 0) === n ? ' selected' : '') + '>' + label + '</option>';
    }).join('');
    var relList = RELATIONS.map(function (r) { return { value: r.id, label: r.name }; });
    var cadList = CADENCES.map(function (n) { return { value: n, label: n === 0 ? '不提醒' : '每 ' + n + ' 天' }; });
    var remindList = [3, 7, 14, 30].map(function (n) { return { value: n, label: n + ' 天' }; });
    var html = '<div class="ppm">' +
      ppmHead('PEOPLE', isEdit ? '编辑人物' : '添加人物',
        '先记称呼和关系，生日、间隔以后再补。<b>一分钟就能填完。</b>') +
      (isEdit ? ppmWho({
        name: en.title,
        relation: meta.relation || 'other',
        relationFull: relFull(meta),
        tags: meta.tags || []
      }) : '') +
      ppmSec('这个人是谁', '称呼必填',
        '<div class="ppm-grid">' +
        '<label class="ppm-fld"><span>称呼</span><input class="ppm-inp" id="pf-name" maxlength="20" value="' +
        esc(en ? en.title : '') + '" placeholder="例如：妈妈、老板"></label>' +
        '<div class="ppm-fld"><span>关系</span>' + ppmChips('pf-rel', relList, meta.relation || 'other') + '</div>' +
        '<div class="ppm-fld full"><span>具体称呼 <em>（跟着关系变）</em></span>' +
        '<span id="pf-rdetail-box">' + ppmDetailChips(meta.relation || 'other', meta.relationDetail || '') + '</span></div>' +
        '</div>') +
      ppmSec('生日', '可不填',
        '<div class="ppm-grid">' +
        '<div class="ppm-fld"><span>历法</span>' +
        ppmChips('pf-cal', [{ value: 'solar', label: '公历' }, { value: 'lunar', label: '农历' }], meta.birthdayLunar ? 'lunar' : 'solar') +
        '</div>' +
        '<label class="ppm-fld' + (meta.birthdayLunar ? ' pp-hide' : '') + '" id="pf-solar-box"><span>生日</span>' +
        '<input class="ppm-inp" id="pf-bday" type="date" value="' + esc(meta.birthday || '') + '"></label>' +
        '<div class="ppm-fld full' + (meta.birthdayLunar ? '' : ' pp-hide') + '" id="pf-lunar-box"><span>农历生日</span>' +
        '<span class="ppm-lunar">' +
        '<input class="ppm-inp" id="pf-ly" type="number" min="1900" max="2100" placeholder="年" value="' + esc(lb.y || '') + '">' +
        '<input class="ppm-inp" id="pf-lm" type="number" min="1" max="12" placeholder="月" value="' + esc(lb.m || '') + '">' +
        '<input class="ppm-inp" id="pf-ld" type="number" min="1" max="30" placeholder="日" value="' + esc(lb.d || '') + '">' +
        '<label class="ppm-leap"><input id="pf-lb" type="checkbox"' + (lb.leap ? ' checked' : '') + '>闰月</label>' +
        '</span><small class="ppm-preview" id="pf-lpreview">' + lunarPreview(meta) + '</small></div>' +
        '<div class="ppm-fld full"><span>提前提醒</span>' +
        ppmChips('pf-remind', remindList, parseInt(meta.remindDays, 10) || 7) + '</div>' +
        '</div>') +
      ppmSec('联系节奏与备注', '随时可改',
        '<div class="ppm-grid">' +
        '<div class="ppm-fld full"><span>联系间隔</span>' +
        ppmChips('pf-cad', cadList, parseInt(meta.cadenceDays, 10) || 0) + '</div>' +
        '<label class="ppm-fld full"><span>标签 <em>（逗号分隔）</em></span>' +
        '<input class="ppm-inp" id="pf-tags" maxlength="60" value="' + esc((meta.tags || []).join(',')) +
        '" placeholder="逗号分隔，例如：亲戚,重要"></label>' +
        '<label class="ppm-fld full"><span>喜好 / 禁忌</span>' +
        '<textarea class="ppm-inp" id="pf-pref" rows="2" maxlength="500" placeholder="送礼参考，例如：喜欢喝茶，不吃辣">' +
        esc(meta.preferences || '') + '</textarea></label>' +
        '<label class="ppm-fld full"><span>备注</span>' +
        '<textarea class="ppm-inp" id="pf-notes" rows="2" maxlength="500">' + esc(meta.notes || '') + '</textarea></label>' +
        '</div>') +
      ppmFoot(isEdit
        ? '<button class="ppm-btn ghost danger" type="button" id="pf-del">删除</button>'
        : '只有称呼是必填',
        '<button class="ppm-btn ghost" type="button" id="pf-cancel">取消</button>' +
        '<button class="ppm-btn primary" type="button" id="pf-save">保存</button>') +
      '</div>';

    formCtx = { id: en ? en.id : null };
    App.UI.openModal(html);
    bindOnce('pf-cancel', App.UI.closeModal);
    bindOnce('pf-save', savePersonForm);
    if (isEdit) bindOnce('pf-del', deletePerson);

    var relEl = document.getElementById('pf-rel');
    if (relEl) relEl.addEventListener('change', function () {
      var box = document.getElementById('pf-rdetail-box');
      if (box) box.innerHTML = ppmDetailChips(relEl.value, '');
    });
    var calEl = document.getElementById('pf-cal');
    if (calEl) calEl.addEventListener('change', function () {
      var lunar = calEl.value === 'lunar';
      var sb = document.getElementById('pf-solar-box');
      var lbx = document.getElementById('pf-lunar-box');
      if (sb) sb.classList.toggle('pp-hide', lunar);
      if (lbx) lbx.classList.toggle('pp-hide', !lunar);
    });
    ['pf-ly', 'pf-lm', 'pf-ld'].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.addEventListener('input', paintLunarPreview);
    });
    var leapNode = document.getElementById('pf-lb');
    if (leapNode) leapNode.addEventListener('change', paintLunarPreview);
  }

  /* 表单按钮统一在 document 上委托：弹窗挂在 #mask 下，不在 view 里。 */
  function fieldValue(id) {
    var n = document.getElementById(id);
    return n ? n.value : '';
  }

  function savePersonForm() {
    try {
      var name = fieldValue('pf-name').trim();
      if (!name) { App.UI.toast('先填一个称呼'); return; }
      if (name.length > 20) { App.UI.toast('称呼最多 20 个字'); return; }
      var cal = fieldValue('pf-cal') || 'solar';
      var bday = fieldValue('pf-bday');
      var lunarBirthday = null;
      if (cal === 'lunar') {
        var ly = parseInt(fieldValue('pf-ly'), 10);
        var lm = parseInt(fieldValue('pf-lm'), 10);
        var ld = parseInt(fieldValue('pf-ld'), 10);
        var leapEl = document.getElementById('pf-lb');
        var leap = !!(leapEl && leapEl.checked);
        if (!ly && !lm && !ld) {
          bday = '';
        } else {
          if (!App.LunarBirthday || !App.LunarBirthday.available()) { App.UI.toast('农历库没加载'); return; }
          var solar = App.LunarBirthday.toSolar(ly, lm, ld, leap);
          if (!solar) { App.UI.toast('这个农历日期不存在'); return; }
          if (solar > todayStr()) { App.UI.toast('生日不能晚于今天'); return; }
          lunarBirthday = { y: ly, m: lm, d: ld, leap: leap };
          bday = solar;
        }
      } else {
        if (bday && !isDateStr(bday)) { App.UI.toast('生日格式不对'); return; }
        if (bday && bday > todayStr()) { App.UI.toast('生日不能晚于今天'); return; }
      }
      var en = formCtx && formCtx.id ? App.Store.getEntity(formCtx.id) : null;
      var oldMeta = (en && en.meta) || {};
      var tagRaw = fieldValue('pf-tags') || '';
      var tags = [];
      tagRaw.split(/[,，\s]+/).forEach(function (t) {
        t = t.trim();
        if (t && tags.indexOf(t) < 0) tags.push(t);
      });
      tags = tags.slice(0, 8);
      var nextMeta = {
        relation: fieldValue('pf-rel') || 'other',
        relationDetail: fieldValue('pf-rdetail') || null,
        tags: tags,
        links: oldMeta.links || [],
        birthday: bday || null,
        birthdayLunar: cal === 'lunar' && !!lunarBirthday,
        lunarBirthday: lunarBirthday,
        remindDays: parseInt(fieldValue('pf-remind'), 10) || 7,
        cadenceDays: parseInt(fieldValue('pf-cad'), 10) || 0,
        preferences: fieldValue('pf-pref').trim().slice(0, 500),
        notes: fieldValue('pf-notes').trim().slice(0, 500),
        dates: oldMeta.dates || []
      };
      if (en) App.Store.updateEntity(en.id, { title: name, meta: nextMeta });
      else App.Store.addEntity({ toolId: tool().id, kind: 'person', title: name, status: 'open', meta: nextMeta });
      App.UI.closeModal();
      render();
      App.UI.toast(en ? '已保存' : '已添加');
    } catch (e) {
      App.UI.toast(e.message || '保存失败');
    }
  }

  function deletePerson() {
    var en = formCtx && formCtx.id ? App.Store.getEntity(formCtx.id) : null;
    if (!en) return;
    if (!global.confirm('删除「' + en.title + '」？来往记录会保留在时间线里。')) return;
    App.Store.updateEntity(en.id, { archived: true });
    App.UI.closeModal();
    render();
    App.UI.toast('已删除');
  }

  function contactForm(id) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    var now = new Date();
    var local = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) +
      'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var prev = summarize(en);
    var lastLine = prev.daysSince === null ? '还没记过'
      : (prev.daysSince === 0 ? '今天' : prev.daysSince + ' 天前') +
        (prev.lastChannel ? ' · ' + chName(prev.lastChannel) : '');
    var html = '<div class="ppm">' +
      ppmHead('CONTACT', '记一次来往 · <span class="who">' + esc(en.title) + '</span>',
        '记一次，这个人的联系间隔重新计时。<b>只记发生了什么，不打分。</b>') +
      ppmSec('方式与时间', '时间默认此刻',
        '<div class="ppm-grid">' +
        '<div class="ppm-fld full"><span>方式</span>' +
        ppmChips('cf-ch', CHANNELS.map(function (c) { return { value: c.id, label: c.name }; }), 'meet') + '</div>' +
        '<label class="ppm-fld"><span>时间</span>' +
        '<input class="ppm-inp" id="cf-time" type="datetime-local" value="' + local + '"></label>' +
        '<label class="ppm-fld"><span>上一次</span>' +
        '<input class="ppm-inp pre" value="' + esc(lastLine) + '" readonly tabindex="-1"></label>' +
        '</div>') +
      ppmSec('一句话', '可留空',
        '<div class="ppm-grid one"><label class="ppm-fld"><span>摘要</span>' +
        '<textarea class="ppm-inp" id="cf-note" rows="2" maxlength="200" placeholder="例如：问她腰还疼不疼"></textarea></label></div>') +
      ppmFoot('不能记未来的来往',
        '<button class="ppm-btn ghost" type="button" id="cf-cancel">取消</button>' +
        '<button class="ppm-btn primary" type="button" id="cf-save">记下</button>') +
      '</div>';

    contactCtx = id;
    App.UI.openModal(html);
    bindOnce('cf-cancel', App.UI.closeModal);
    bindOnce('cf-save', saveContactForm);
  }

  function saveContactForm() {
    var chEl = document.getElementById('cf-ch');
    if (!chEl || !contactCtx) return;
    var en = App.Store.getEntity(contactCtx);
    if (!en) { App.UI.toast('这个人不在了'); return; }
    var ch = chEl.value;
    var when = document.getElementById('cf-time').value;
    var at = when ? new Date(when) : new Date();
    if (isNaN(at.getTime())) { App.UI.toast('时间格式不对'); return; }
    if (at.getTime() > Date.now() + 60000) { App.UI.toast('不能记未来的来往'); return; }
    try {
      App.Store.addEvent({
        kind: 'contact',
        toolId: tool().id,
        refId: en.id,
        code: (App.Store.getSettings().lastCode || '0003'),
        title: chName(ch),
        startedAt: at.toISOString(),
        durationS: 0,
        extra: {
          channel: ch,
          summary: (document.getElementById('cf-note').value || '').trim().slice(0, 200)
        }
      });
      App.UI.closeModal();
      render();
      if (App.Person && App.Person.refresh) App.Person.refresh();
      App.UI.toast('已记下来往');
    } catch (e) { App.UI.toast(e.message || '记录失败'); }
  }

  /* ---------- 关联待办与礼物（复用现有「待办」「买菜」工具，不新建存储） ---------- */

  function toolByName(name) {
    var list = App.Store.tools('state', true) || [];
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function personTodos(id) {
    var t = toolByName('待办');
    if (!t) return [];
    return (App.Store.entitiesByTool(t.id, true) || []).filter(function (en) {
      return en.meta && en.meta.personId === id && !en.archived;
    });
  }

  function personGifts(id) {
    var t = toolByName('买菜');
    if (!t) return [];
    return (App.Store.entitiesByTool(t.id, true) || []).filter(function (en) {
      return en.meta && en.meta.personId === id && !en.archived;
    });
  }

  /** 生日前 3 天建一条待办；同一个人已有未完成生日待办时不重复建 */
  function createBirthdayTodo(id) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    var t = toolByName('待办');
    if (!t) { App.UI.toast('没找到「待办」工具'); return; }
    var p = summarize(en);
    if (!p.nextBirthday) { App.UI.toast('先补上这个人的生日'); return; }
    var exists = personTodos(id).some(function (x) {
      return x.status !== 'done' && x.status !== 'cancelled' && x.meta.source === 'person-birthday';
    });
    if (exists) { App.UI.toast('已经有一条生日待办了'); return; }
    var due = new Date(p.nextBirthday.getTime());
    due.setDate(due.getDate() - 3);
    var dueStr = due.getFullYear() + '-' + pad(due.getMonth() + 1) + '-' + pad(due.getDate());
    if (dueStr < todayStr()) dueStr = todayStr();
    try {
      App.Store.addEntity({
        toolId: t.id,
        kind: 'item',
        title: '给' + p.name + '准备生日',
        code: t.code || (App.Store.getSettings().lastCode || '0003'),
        status: 'open',
        meta: { dueDate: dueStr, personId: id, source: 'person-birthday' }
      });
      App.UI.toast('已加入待办');
      if (App.Person && App.Person.refresh) App.Person.refresh();
    } catch (e) { App.UI.toast(e.message || '创建失败'); }
  }

  function openGiftForm(id) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    giftCtx = id;
    var html = '<div class="ppm">' +
      ppmHead('GIFT', '给<span class="who">' + esc(en.title) + '</span>加一件礼物',
        '写完就进购物清单，预算可以先不填。') +
      ppmSec('礼物', '名称必填',
        '<div class="ppm-grid">' +
        '<label class="ppm-fld"><span>礼物</span>' +
        '<input class="ppm-inp" id="gf-name" maxlength="40" placeholder="例如：围巾、茶叶"></label>' +
        '<label class="ppm-fld"><span>预算 <em>（可选）</em></span>' +
        '<input class="ppm-inp" id="gf-price" type="number" min="0" step="1" placeholder="元"></label>' +
        '</div>') +
      '<p class="ppm-note"><b>存到哪：</b>直接加进「买菜」工具的清单，标记归属这个人；礼物列表和提醒中心读同一份，不会多存一份。</p>' +
      ppmFoot('加入购物清单',
        '<button class="ppm-btn ghost" type="button" id="gf-cancel">取消</button>' +
        '<button class="ppm-btn primary" type="button" id="gf-save">加入购物</button>') +
      '</div>';
    App.UI.openModal(html);
    bindOnce('gf-cancel', App.UI.closeModal);
    bindOnce('gf-save', saveGiftForm);
  }

  function saveGiftForm() {
    var name = fieldValue('gf-name').trim();
    if (!name) { App.UI.toast('先写礼物名称'); return; }
    var t = toolByName('买菜');
    if (!t) { App.UI.toast('没找到「买菜」工具'); return; }
    var price = parseFloat(fieldValue('gf-price'));
    var meta = { personId: giftCtx };
    if (!isNaN(price) && price >= 0) meta.price = price;
    try {
      App.Store.addEntity({
        toolId: t.id,
        kind: 'item',
        title: name,
        code: t.code || (App.Store.getSettings().lastCode || '0001'),
        status: 'open',
        meta: meta
      });
      App.UI.closeModal();
      App.UI.toast('已加入购物');
      if (App.Person && App.Person.refresh) App.Person.refresh();
    } catch (e) { App.UI.toast(e.message || '保存失败'); }
  }

  /* ---------- 关联人物（单向存储，双向展示） ---------- */

  function cloneMeta(meta) {
    var next = {};
    for (var k in meta) if (Object.prototype.hasOwnProperty.call(meta, k)) next[k] = meta[k];
    return next;
  }

  /** 正向：我关联的人；反向：谁把我列为关联。同一人只出现一次。 */
  function linksOf(id) {
    var all = allPeople(true);
    var byId = {};
    all.forEach(function (p) { byId[p.id] = p; });
    var out = [];
    var seen = {};
    var me = byId[id];
    if (me) {
      me.links.forEach(function (l) {
        var p = byId[l.personId];
        if (!p) return;
        seen[l.personId] = 1;
        out.push({ person: p, role: linkRoleName(l.role), roleId: l.role, forward: true });
      });
    }
    all.forEach(function (p) {
      if (p.id === id || seen[p.id]) return;
      (p.links || []).forEach(function (l) {
        if (l.personId === id) {
          seen[p.id] = 1;
          out.push({ person: p, role: linkRoleName(l.role), roleId: l.role, forward: false });
        }
      });
    });
    return out;
  }

  function addLink(id, targetId, role) {
    var en = App.Store.getEntity(id);
    var target = App.Store.getEntity(targetId);
    if (!en || !target || id === targetId) { App.UI.toast('选一个其他人物'); return false; }
    /* 关联是双向的：对方先连过我，也算「已经关联过了」，再加会重复。 */
    var existing = mergedLinks(en);
    for (var m = 0; m < existing.length; m++) {
      if (existing[m].personId === targetId) { App.UI.toast('已经关联过了'); return false; }
    }
    var meta = cloneMeta(en.meta || {});
    var links = Array.isArray(meta.links) ? meta.links.slice() : [];
    links.push({ personId: targetId, role: role || 'other' });
    meta.links = links.slice(0, 12);
    App.Store.updateEntity(id, { meta: meta });
    invalidateLinks();
    return true;
  }

  function removeLink(id, targetId) {
    /* 用户看到的是「这两个人没有关系了」，所以两边都要断；
       只删一边会出现「解除之后又冒出来」。 */
    [[id, targetId], [targetId, id]].forEach(function (pair) {
      var en = App.Store.getEntity(pair[0]);
      if (!en) return;
      var meta = cloneMeta(en.meta || {});
      var before = Array.isArray(meta.links) ? meta.links : [];
      var after = before.filter(function (l) { return l.personId !== pair[1]; });
      if (after.length === before.length) return;
      meta.links = after;
      App.Store.updateEntity(pair[0], { meta: meta });
    });
    invalidateLinks();
  }

  function openLinkForm(id) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    var others = allPeople(false).filter(function (p) { return p.id !== id; });
    if (!others.length) { App.UI.toast('先添加其他人'); return; }
    var opts = others.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + esc(p.relationFull) + '</option>';
    }).join('');
    var html = '<div class="ppm">' +
      ppmHead('LINK', '关联人物 · <span class="who">' + esc(en.title) + '</span>',
        '把两个人串起来，图谱上就会多一条线。<b>双向显示，只存一条。</b>') +
      ppmSec('和谁', '只显示其他在用人物',
        '<div class="ppm-grid one"><label class="ppm-fld"><span>是谁</span>' +
        '<select class="ppm-inp" id="lf-person">' + opts + '</select></label></div>') +
      ppmSec('什么关系', '影响连线上的字',
        '<div class="ppm-grid one"><div class="ppm-fld"><span>关系</span>' +
        ppmChips('lf-role', LINK_ROLES.map(function (r) { return { value: r.id, label: r.name }; }), LINK_ROLES[0].id) +
        '</div></div>') +
      '<p class="ppm-note"><b>已经连着的：</b>选了已关联的人会直接提示「已关联」，不会重复连成两条线；解除时两边一起断。</p>' +
      ppmFoot('关联后图谱立即更新',
        '<button class="ppm-btn ghost" type="button" id="lf-cancel">取消</button>' +
        '<button class="ppm-btn primary" type="button" id="lf-save">关联</button>') +
      '</div>';
    App.UI.openModal(html);
    bindOnce('lf-cancel', App.UI.closeModal);
    bindOnce('lf-save', function () {
      if (addLink(id, fieldValue('lf-person'), fieldValue('lf-role') || 'other')) {
        App.UI.closeModal();
        App.UI.toast('已关联');
        render();
        if (App.Person && App.Person.refresh) App.Person.refresh();
      }
    });
  }

  /* ---------- 重要日期（生日之外的纪念日/忌日/入职日/自定义） ---------- */

  function dateRowsHTML(p) {
    var rows = dateList(p.meta).map(function (d) {
      var t = nextDateOccurrence(d);
      var tip = t ? (daysUntil(t) === 0 ? '今天' : daysUntil(t) + ' 天后') : '已过去';
      var main = (d.lunar && d.lunarDate && App.LunarBirthday) ? App.LunarBirthday.label(d.lunarDate) : fullDateText(d.date);
      return '<div class="pe-date-row"><span>' + esc(d.title) + '</span><b>' + esc(main) + '</b>' +
        '<em class="pe-quiet">' + esc(tip) + '</em>' +
        '<button class="pp-mini" type="button" data-pe-date-edit="' + esc(d.id) + '">改</button>' +
        '<button class="pp-mini" type="button" data-pe-date-del="' + esc(d.id) + '">删</button></div>';
    }).join('');
    return rows + '<div class="pe-date-row"><span></span><b></b>' +
      '<em class="pe-quiet"><button class="pp-mini" type="button" data-pe-date-add>＋ 加重要日期</button></em></div>';
  }

  function openDateForm(id, dateId) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    var list = dateList(en.meta || {});
    var item = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === dateId) item = list[i];
    if (dateId && !item) { App.UI.toast('这条日期不在了'); return; }
    var isEdit = !!item;
    var types = DATE_TYPES.map(function (x) { return { value: x.id, label: x.name }; });
    var lb = (item && item.lunarDate) || {};
    var html = '<div class="ppm">' +
      ppmHead('DATE', (isEdit ? '改重要日期' : '加重要日期') + ' · <span class="who">' + esc(en.title) + '</span>',
        '纪念日、忌日、入职日都能记。<b>每年重复或只此一次。</b>') +
      ppmSec('是什么日子', '名称可留空',
        '<div class="ppm-grid">' +
        '<div class="ppm-fld full"><span>类型</span>' +
        ppmChips('df-type', types, item ? item.type : DATE_TYPES[0].id) + '</div>' +
        '<label class="ppm-fld"><span>名称</span>' +
        '<input class="ppm-inp" id="df-title" maxlength="20" value="' + esc(item ? item.title : '') + '" placeholder="不填就用类型名"></label>' +
        '<div class="ppm-fld"><span>历法</span>' +
        ppmChips('df-cal', [{ value: 'solar', label: '公历' }, { value: 'lunar', label: '农历' }], (item && item.lunar) ? 'lunar' : 'solar') +
        '</div></div>') +
      ppmSec('什么时候', '农历切换时换输入',
        '<div class="ppm-grid">' +
        '<label class="ppm-fld' + (item && item.lunar ? ' pp-hide' : '') + '" id="df-solar-box"><span>日期</span>' +
        '<input class="ppm-inp" id="df-date" type="date" value="' + esc(item ? item.date : '') + '"></label>' +
        '<div class="ppm-fld full' + (item && item.lunar ? '' : ' pp-hide') + '" id="df-lunar-box"><span>农历日期</span>' +
        '<span class="ppm-lunar">' +
        '<input class="ppm-inp" id="df-ly" type="number" min="1900" max="2100" placeholder="年" value="' + esc(lb.y || '') + '">' +
        '<input class="ppm-inp" id="df-lm" type="number" min="1" max="12" placeholder="月" value="' + esc(lb.m || '') + '">' +
        '<input class="ppm-inp" id="df-ld" type="number" min="1" max="30" placeholder="日" value="' + esc(lb.d || '') + '">' +
        '<label class="ppm-leap"><input id="df-lb" type="checkbox"' + (lb.leap ? ' checked' : '') + '>闰月</label>' +
        '</span></div>' +
        '<div class="ppm-fld"><span>重复</span>' +
        ppmChips('df-repeat', [{ value: 'yearly', label: '每年' }, { value: 'once', label: '只此一次' }], (item && item.repeat === 'once') ? 'once' : 'yearly') +
        '</div>' +
        '<div class="ppm-fld full"><span>提前提醒</span>' +
        ppmChips('df-remind', [0, 3, 7, 14, 30].map(function (n) { return { value: n, label: n ? n + ' 天' : '当天' }; }), (item && item.remindDays !== undefined) ? item.remindDays : 7) +
        '</div></div>') +
      ppmFoot('一个人最多 10 个日期',
        '<button class="ppm-btn ghost" type="button" id="df-cancel">取消</button>' +
        '<button class="ppm-btn primary" type="button" id="df-save">保存</button>') +
      '</div>';
    App.UI.openModal(html);
    bindOnce('df-cancel', App.UI.closeModal);
    bindOnce('df-save', function () { saveDateForm(id, dateId); });
    var calEl = document.getElementById('df-cal');
    if (calEl) calEl.addEventListener('change', function () {
      var lunar = calEl.value === 'lunar';
      var sb = document.getElementById('df-solar-box');
      var lbx = document.getElementById('df-lunar-box');
      if (sb) sb.classList.toggle('pp-hide', lunar);
      if (lbx) lbx.classList.toggle('pp-hide', !lunar);
    });
  }

  function saveDateForm(id, dateId) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    var cal = fieldValue('df-cal') || 'solar';
    var date = fieldValue('df-date');
    var lunarDate = null;
    if (cal === 'lunar') {
      var ly = parseInt(fieldValue('df-ly'), 10);
      var lm = parseInt(fieldValue('df-lm'), 10);
      var ld = parseInt(fieldValue('df-ld'), 10);
      var leapEl = document.getElementById('df-lb');
      var leap = !!(leapEl && leapEl.checked);
      if (!ly || !lm || !ld) { App.UI.toast('农历日期要填完整'); return; }
      if (!App.LunarBirthday || !App.LunarBirthday.available()) { App.UI.toast('农历库没加载'); return; }
      var solar = App.LunarBirthday.toSolar(ly, lm, ld, leap);
      if (!solar) { App.UI.toast('这个农历日期不存在'); return; }
      lunarDate = { y: ly, m: lm, d: ld, leap: leap };
      date = solar;
    } else {
      if (!date) { App.UI.toast('先选一个日期'); return; }
      if (!isDateStr(date)) { App.UI.toast('日期格式不对'); return; }
    }
    var meta = cloneMeta(en.meta || {});
    var list = dateList(meta);
    var type = fieldValue('df-type') || 'custom';
    var title = fieldValue('df-title').trim().slice(0, 20) || dateTypeName(type);
    var item = {
      id: dateId || ('d_' + Date.now().toString(36)),
      type: type,
      title: title,
      date: date,
      lunar: cal === 'lunar',
      lunarDate: lunarDate,
      repeat: fieldValue('df-repeat') === 'once' ? 'once' : 'yearly',
      remindDays: parseInt(fieldValue('df-remind'), 10) || 0
    };
    if (dateId) {
      var hit = false;
      list = list.map(function (d) { if (d.id === dateId) { hit = true; return item; } return d; });
      if (!hit) list.push(item);
    } else {
      if (list.length >= 10) { App.UI.toast('一个人最多记 10 个日期'); return; }
      list.push(item);
    }
    meta.dates = list;
    App.Store.updateEntity(en.id, { meta: meta });
    App.UI.closeModal();
    App.UI.toast('已保存');
    if (App.Person && App.Person.refresh) App.Person.refresh();
    render();
  }

  function deleteDate(id, dateId) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    if (!global.confirm('删掉这个日期？')) return;
    var meta = cloneMeta(en.meta || {});
    meta.dates = dateList(meta).filter(function (d) { return d.id !== dateId; });
    App.Store.updateEntity(en.id, { meta: meta });
    App.UI.toast('已删除');
    if (App.Person && App.Person.refresh) App.Person.refresh();
    render();
  }

  /* ---------- 人情往来（只记事情：事由、方向、可选金额；不做账本） ---------- */

  function fullDateText(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function favorRowsHTML(p) {
    var f = p.favor || { count: 0, items: [] };
    var rows = f.items.map(function (x) {
      return '<div class="pe-date-row"><span>' + esc(favorDirName(x.direction)) + '</span>' +
        '<b>' + esc(x.title) + '</b>' +
        '<em class="pe-quiet">' + esc(moneyText(x.amount) || '没记金额') + ' · ' + esc(fullDateText(x.date)) + '</em>' +
        '<button class="pp-mini" type="button" data-pe-favor-del="' + esc(x.id) + '">删</button></div>';
    }).join('');
    return (rows || '<p class="pe-quiet">还没记过人情。婚礼、满月、探病，记一笔就好。</p>') +
      '<div class="pe-date-row"><span></span><b></b>' +
      '<em class="pe-quiet">共 ' + f.count + ' 笔 · 只记事情，不做账本</em></div>' +
      '<button class="pp-mini" type="button" data-pe-favor>＋ 记一笔人情</button>';
  }

  function openFavorForm(id) {
    var en = App.Store.getEntity(id);
    if (!en) return;
    var html = '<div class="ppm">' +
      ppmHead('FAVOR', '记一笔人情 · <span class="who">' + esc(en.title) + '</span>',
        '婚礼、满月、探病 —— 记一件事就行，<b>金额是事实，不是账目。</b>') +
      ppmSec('什么事', '方向 + 事由',
        '<div class="ppm-grid">' +
        '<div class="ppm-fld full"><span>方向</span>' +
        ppmChips('fm-dir', FAVOR_DIRECTIONS.map(function (d) { return { value: d.id, label: d.name }; }), 'give') + '</div>' +
        '<div class="ppm-fld full"><span>事由</span>' +
        ppmChips('fm-title', FAVOR_KINDS.map(function (k) { return { value: k.id, label: k.name }; }), 'wedding') + '</div>' +
        '</div>') +
      ppmSec('细节', '金额可留空',
        '<div class="ppm-grid">' +
        '<label class="ppm-fld"><span>金额 <em>（不填就不记）</em></span>' +
        '<input class="ppm-inp" id="fm-amount" type="number" min="0" max="100000" step="0.01" placeholder="元"></label>' +
        '<label class="ppm-fld"><span>日期</span>' +
        '<input class="ppm-inp" id="fm-date" type="date" value="' + todayStr() + '" max="' + todayStr() + '"></label>' +
        '<label class="ppm-fld full"><span>备注</span>' +
        '<input class="ppm-inp" id="fm-note" maxlength="60" placeholder="例如：二舅家儿子结婚"></label>' +
        '</div>') +
      ppmFoot('不能记未来的人情',
        '<button class="ppm-btn ghost" type="button" id="fm-cancel">取消</button>' +
        '<button class="ppm-btn primary" type="button" id="fm-save">记下</button>') +
      '</div>';
    favorCtx = id;
    App.UI.openModal(html);
    bindOnce('fm-cancel', App.UI.closeModal);
    bindOnce('fm-save', saveFavorForm);
  }

  function saveFavorForm() {
    var en = favorCtx ? App.Store.getEntity(favorCtx) : null;
    if (!en) { App.UI.toast('这个人不在了'); return; }
    var kindId = fieldValue('fm-title') || 'other';
    var dir = fieldValue('fm-dir') === 'receive' ? 'receive' : 'give';
    var date = fieldValue('fm-date');
    if (!isDateStr(date)) { App.UI.toast('先选一个日期'); return; }
    if (date > todayStr()) { App.UI.toast('不能记未来的人情'); return; }
    var amount = null;
    var raw = fieldValue('fm-amount').trim();
    if (raw) {
      var n = parseFloat(raw);
      if (isNaN(n) || n < 0 || n > 100000) { App.UI.toast('金额填 0 到 100000 之间'); return; }
      amount = Math.round(n * 100) / 100;
    }
    try {
      App.Store.addEvent({
        kind: 'favor',
        toolId: tool().id,
        refId: en.id,
        code: (App.Store.getSettings().lastCode || '0003'),
        title: favorKindName(kindId),
        startedAt: new Date(date + 'T12:00:00').toISOString(),
        durationS: 0,
        extra: {
          direction: dir,
          amount: amount,
          note: (fieldValue('fm-note') || '').trim().slice(0, 60)
        }
      });
      App.UI.closeModal();
      render();
      if (App.Person && App.Person.refresh) App.Person.refresh();
      App.UI.toast('已记下');
    } catch (e) { App.UI.toast(e.message || '记录失败'); }
  }

  function deleteFavor(id, eventId) {
    if (!App.Store.removeEvent) return;
    if (!global.confirm('删掉这笔人情？')) return;
    App.Store.removeEvent(eventId);
    App.UI.toast('已删除');
    if (App.Person && App.Person.refresh) App.Person.refresh();
    render();
  }

  /* ---------- 人脉提醒（只产出清单项，通知由 reminder.js 统一发） ---------- */

  function reminderSettings() {
    var s = App.Store.getSettings ? App.Store.getSettings() : {};
    var r = (s && s.reminderPeople) || {};
    return {
      enabled: r.enabled !== false,
      birthday: r.birthday !== false,
      dates: r.dates !== false,
      overdue: r.overdue !== false
    };
  }

  function setReminderSetting(key, value) {
    if (!App.Store.setSettings) return;
    var s = App.Store.getSettings ? App.Store.getSettings() : {};
    var cur = (s && s.reminderPeople) || {};
    var next = {};
    for (var k in cur) if (Object.prototype.hasOwnProperty.call(cur, k)) next[k] = cur[k];
    next[key] = !!value;
    App.Store.setSettings({ reminderPeople: next });
  }

  /** 给提醒中心用：生日、重要日期、久未联系三类，受开关控制。 */
  function reminderItems() {
    var cfg = reminderSettings();
    if (!cfg.enabled) return [];
    var out = [];
    allPeople(false).forEach(function (p) {
      (p.events || []).forEach(function (e) {
        var lead = isNaN(e.remindDays) ? 7 : e.remindDays;
        if (e.days > lead || e.days < 0) return;
        if (e.type === 'birthday') {
          if (!cfg.birthday) return;
          var bsub = '提前 ' + lead + ' 天提醒 · ' + p.relationFull;
          if (e.days <= 7 && p.favor && p.favor.lastReceived) {
            bsub += ' · 上次收到过「' + p.favor.lastReceived.title + '」，要不要回礼';
          }
          out.push({
            icon: '🎂',
            title: (e.days === 0 ? '今天是 ' + p.name + ' 的生日' : p.name + ' 的生日还有 ' + e.days + ' 天'),
            sub: bsub,
            severity: e.days === 0 ? 0 : 2,
            view: 'people',
            personId: p.id
          });
        } else {
          if (!cfg.dates) return;
          out.push({
            icon: '📅',
            title: (e.days === 0 ? '今天是 ' : '') + e.title + (e.days === 0 ? '' : ' 还有 ' + e.days + ' 天'),
            sub: p.name + ' · ' + p.relationFull + ' · 提前 ' + lead + ' 天提醒',
            severity: e.days === 0 ? 1 : 3,
            view: 'people',
            personId: p.id
          });
        }
      });
      if (cfg.overdue && p.overdue) {
        out.push({
          icon: '👤',
          title: p.name + ' 已经 ' + p.daysSince + ' 天没联系',
          sub: '设置的间隔是 ' + p.cadenceDays + ' 天 · 超 ' + (p.daysSince - p.cadenceDays) + ' 天',
          severity: p.overdueHeavy ? 1 : 3,
          view: 'people',
          personId: p.id
        });
      }
    });
    return out;
  }

  function openReminderSettings() {
    var cfg = reminderSettings();
    function row(key, title, sub, disabled) {
      return '<label class="ppm-switch-row">' +
        '<span class="ppm-switch-txt"><b>' + title + '</b><small>' + sub + '</small></span>' +
        '<input type="checkbox" class="ppm-switch-input" data-pr-key="' + key + '"' +
        (cfg[key] ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="ppm-switch" aria-hidden="true"></span></label>';
    }
    var html = '<div class="ppm">' +
      ppmHead('REMINDER', '人脉提醒',
        '只出现在首页的提醒中心，<b>不弹系统通知</b>。关掉任何一项都立即生效。') +
      ppmSec('总开关', '关掉后下面三项都不出现',
        row('enabled', '人脉提醒', '关掉后，三类提醒都不进首页提醒中心', false)) +
      ppmSec('提醒哪几类', cfg.enabled ? '可单独关' : '需先打开总开关',
        row('birthday', '生日', '按每个人设置的提前天数（3 / 7 / 14 / 30 天）', !cfg.enabled) +
        row('dates', '重要日期', '纪念日、忌日、入职日等，按各自的提前天数', !cfg.enabled) +
        row('overdue', '久未联系', '超过设定的联系间隔后提醒一次', !cfg.enabled)) +
      '<p class="ppm-note"><b>只提醒一次：</b>一条提醒在当天只出现一次，次日仍超期才会重新出现。提醒中心里点一条会直接进那个人的详情。</p>' +
      ppmFoot('改动即时生效，不用保存',
        '<button class="ppm-btn primary" type="button" id="pr-close">知道了</button>') +
      '</div>';
    App.UI.openModal(html, function (root) {
      root.addEventListener('change', function (e) {
        var key = e.target && e.target.getAttribute && e.target.getAttribute('data-pr-key');
        if (!key) return;
        setReminderSetting(key, e.target.checked);
        var fresh = reminderSettings();
        [].forEach.call(root.querySelectorAll('[data-pr-key]'), function (x) {
          if (x.getAttribute('data-pr-key') !== 'enabled') x.disabled = !fresh.enabled;
        });
        if (App.Hub && App.Hub.refresh) App.Hub.refresh();
      });
    });
    bindOnce('pr-close', function () {
      App.UI.closeModal();
      render();
    });
  }

  /* ---------- 人脉管理（回收站 / 体检 / 导出；不做彻底删除） ---------- */

  function archivedPeople() {
    var rows = App.Store.entitiesByTool(tool().id, true) || [];
    return rows.filter(function (en) { return !!en.archived; }).map(summarize);
  }

  function peopleCSV() {
    var lines = ['称呼,状态,关系,标签,生日,最近来往,人情笔数,备注'];
    allPeople(true).forEach(function (p) {
      var meta = p.meta || {};
      var birthday = meta.birthday || '';
      if (birthday && meta.birthdayLunar) birthday += '（农历）';
      lines.push([
        p.name,
        p.en && p.en.archived ? '已收起' : '在用',
        p.relationFull,
        (p.tags || []).join(' '),
        birthday,
        p.daysSince === null ? noContactText(p) : p.daysSince + ' 天前',
        String(p.favor ? p.favor.count : 0),
        meta.notes || ''
      ].map(csvCell).join(','));
    });
    return lines.join('\n');
  }

  function exportPeople() {
    var rows = allPeople(true);
    if (!rows.length) { App.UI.toast('还没有人物可导出'); return; }
    var blob = new Blob(['\uFEFF' + peopleCSV()], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '帮手库-人物-' + todayStr() + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    App.UI.toast('已导出 ' + rows.length + ' 人');
  }

  function restorePerson(id) {
    var en = App.Store.getEntity(id);
    if (!en) { App.UI.toast('这个人不在了'); return; }
    App.Store.updateEntity(en.id, { archived: false });
    App.UI.toast('已恢复「' + en.title + '」');
    render();
    openManage();
  }

  function openManage() {
    var people = allPeople(false);
    var archived = archivedPeople();
    var graph = graphFrom(people);
    var noBirthday = people.filter(function (p) { return !(p.meta && p.meta.birthday); }).length;
    var noCadence = people.filter(function (p) { return !p.cadenceDays; }).length;
    var isolated = graph.nodes.filter(function (n) { return !n.degree; }).length;
    var monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    var monthCount = (App.Store.queryEvents({ kind: 'contact', from: monthStart }) || []).length;
    var dueCount = people.filter(function (p) { return p.overdue; }).length;
    var soonBday = people.filter(function (p) {
      return p.daysUntilBirthday !== null && p.daysUntilBirthday <= 30;
    }).length;
    var stats = '<div class="ppm-stats">' +
      '<div class="ppm-stat"><b>' + people.length + '</b><small>在用的人</small></div>' +
      '<div class="ppm-stat' + (dueCount ? ' warn' : '') + '"><b>' + dueCount + '</b><small>该联系</small></div>' +
      '<div class="ppm-stat"><b>' + soonBday + '</b><small>30 天内生日</small></div>' +
      '<div class="ppm-stat' + (archived.length ? ' danger' : '') + '"><b>' + archived.length + '</b><small>已收起</small></div>' +
      '</div>' +
      '<div class="ppm-stats" style="margin-top:10px">' +
      '<div class="ppm-stat"><b>' + noBirthday + '</b><small>没填生日</small></div>' +
      '<div class="ppm-stat"><b>' + noCadence + '</b><small>没设联系间隔</small></div>' +
      '<div class="ppm-stat"><b>' + isolated + '</b><small>没关联任何人</small></div>' +
      '<div class="ppm-stat"><b>' + monthCount + '</b><small>本月来往</small></div>' +
      '</div>';
    var archivedRows = archived.length ? archived.map(function (p) {
      var rel = p.relation || 'other';
      var fg = RELATION_COLORS[rel] || 'var(--nx-coral-deep)';
      var bg = RELATION_TINTS[rel] || 'var(--nx-peach)';
      return '<div class="ppm-row">' +
        '<span class="ppm-row-av" style="--rc:' + fg + ';--rcbg:' + bg + '">' +
        esc(String(p.name).slice(0, 1)) + '</span>' +
        '<span class="ppm-row-txt"><b>' + esc(p.name) + '</b>' +
        '<small>' + esc(p.relationFull) + ' · ' +
        esc(p.daysSince === null ? noContactText(p) : p.daysSince + ' 天前来往') + '</small></span>' +
        '<button class="ppm-btn ghost sm" type="button" data-pm-restore="' + esc(p.id) + '">恢复</button></div>';
    }).join('') : '<div class="ppm-row"><span class="ppm-row-txt"><b>还没有收起的人。</b>' +
      '<small>删除人物后会先放到这里，来往和人情记录不会丢。</small></span></div>';
    var html = '<div class="ppm ppm-wide">' +
      ppmHead('MANAGE', '人脉管理',
        '删除只是收起，<b>来往和人情记录一直保留</b>；这里可以把人放回来。') +
      ppmSec('概览与体检', '只报数量，不评分', stats) +
      ppmSec('已收起的人', archived.length ? archived.length + ' 位 · 可一键恢复' : '0 位',
        '<div class="ppm-list">' + archivedRows + '</div>') +
      ppmFoot('CSV 含称呼、关系、标签、生日、最近来往',
        '<button class="ppm-btn ghost" type="button" data-pm-export>导出人物 CSV</button>' +
        '<button class="ppm-btn primary" type="button" data-pm-close>关闭</button>') +
      '</div>';
    var root = App.UI.openModal(html, function (root) {
      root.addEventListener('click', function (e) {
        var t = e.target;
        var restore = t.closest('[data-pm-restore]');
        if (restore) { restorePerson(restore.getAttribute('data-pm-restore')); return; }
        if (t.closest('[data-pm-export]')) { exportPeople(); return; }
        if (t.closest('[data-pm-close]')) {
          App.UI.closeModal();
          render();
        }
      });
    });
    if (root && root.classList) root.classList.add('pp-manage-modal');
  }

  /* ---------- 绑定 ---------- */

  function bind() {
    bindChipGroups();
    var view = document.getElementById('view-people');
    if (!view || view.getAttribute('data-pp-bound') === '1') return;
    view.setAttribute('data-pp-bound', '1');

    view.addEventListener('click', function (e) {
      var t = e.target;
      var add = t.closest('[data-pp-add]');
      if (add) { personForm(null); return; }
      if (t.closest('[data-pp-manage]')) { openManage(); return; }
      var seg = t.closest('[data-pp-tab]');
      if (seg) { tab = seg.getAttribute('data-pp-tab'); render(); return; }
      var goto = t.closest('[data-pp-goto]');
      if (goto) { tab = goto.getAttribute('data-pp-goto'); render(); return; }
      var open = t.closest('[data-pp-open]');
      if (open) {
        var id = open.getAttribute('data-pp-open');
        if (id) App.Person.open(id);
        return;
      }
      if (t.closest('[data-pc-export]')) { exportContacts(); }
      if (t.closest('[data-pp-remind]')) { openReminderSettings(); }
    });

    view.addEventListener('input', function (e) {
      if (e.target.id === 'pp-search') {
        keyword = e.target.value.trim();
        var listBox = view.querySelector('#pp-list-box');
        var fresh = document.createElement('div');
        fresh.innerHTML = listPane();
        if (listBox && fresh.firstChild) listBox.parentNode.replaceChild(fresh.firstChild, listBox);
      }
    });

    view.addEventListener('change', function (e) {
      if (e.target.id === 'pp-rel') { relFilter = e.target.value; render(); }
      if (e.target.id === 'pp-tag') { tagFilter = e.target.value; render(); }
      if (e.target.id === 'pp-sort') { sortMode = e.target.value; render(); }
      if (e.target.id === 'pc-ch') { contactChannel = e.target.value; render(); }
      if (e.target.id === 'pc-person') { contactPerson = e.target.value; render(); }
    });
  }

  App.People = {
    init: bind,
    render: function () { bind(); render(); },
    openForm: personForm,
    addContact: contactForm,
    summarize: summarize,
    allPeople: allPeople,
    personTodos: personTodos,
    personGifts: personGifts,
    contactRows: contactEvents,
    noContactText: noContactText,
    exportContacts: exportContacts,
    createBirthdayTodo: createBirthdayTodo,
    openGiftForm: openGiftForm,
    nextBirthday: nextBirthday,
    daysUntil: daysUntil,
    relName: relName,
    relDetail: relDetail,
    relFull: relFull,
    detailsOf: detailsOf,
    linkRoleName: linkRoleName,
    linksOf: linksOf,
    addLink: addLink,
    removeLink: removeLink,
    openLinkForm: openLinkForm,
    dateList: dateList,
    nextDateOccurrence: nextDateOccurrence,
    dateRowsHTML: dateRowsHTML,
    openDateForm: openDateForm,
    deleteDate: deleteDate,
    reminderSettings: reminderSettings,
    setReminderSetting: setReminderSetting,
    reminderItems: reminderItems,
    openReminderSettings: openReminderSettings,
    favorRowsHTML: favorRowsHTML,
    openFavorForm: openFavorForm,
    deleteFavor: deleteFavor,
    favorKindName: favorKindName,
    favorDirName: favorDirName,
    moneyText: moneyText,
    graphData: graphData,
    graphFrom: graphFrom,
    search: searchPeople,
    searchFields: searchFields,
    archivedPeople: archivedPeople,
    restorePerson: restorePerson,
    openManage: openManage,
    peopleCSV: peopleCSV,
    exportPeople: exportPeople,
    RELATION_COLORS: RELATION_COLORS,
    FAVOR_KINDS: FAVOR_KINDS,
    FAVOR_DIRECTIONS: FAVOR_DIRECTIONS,
    DATE_TYPES: DATE_TYPES,
    dateTypeName: dateTypeName,
    RELATIONS: RELATIONS,
    LINK_ROLES: LINK_ROLES,
    chName: chName,
    tool: tool
  };
})(window);
