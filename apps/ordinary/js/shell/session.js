/**
 * session.js —— 本地档案注册表与数据命名空间。
 *
 * V10 的“登录”其实是本地档案，但之前所有档案共用 helperbox.v1。
 * 这会导致：退出后重新建档仍看到旧数据；导入备份后档案名不跟着变；
 * 多个人共用一台电脑时无法真正隔离。这个文件在任何 Store 之前执行，
 * 根据当前档案决定 Store 应该读写哪一个 localStorage key。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var REG_KEY = 'helperbox.accounts.v1';
  var LEGACY_PROFILE_KEY = 'helperbox.profile.v1';
  var LEGACY_DATA_KEY = 'helperbox.v1';
  var LOGIN_KEY = 'helperbox.v1.__login__';
  var FOCUS_TITLE = { student: '学业成长', work: '工作节奏', health: '身心健康', home: '家庭生活', balance: '均衡生活' };
  var FOCUS_ORDER = {
    student: ['0007', '0006', '0005', '0001', '0003', '0008', '0004', '0002'],
    work: ['0006', '0007', '0005', '0001', '0004', '0003', '0002', '0008'],
    health: ['0005', '0001', '0004', '0003', '0006', '0007', '0008', '0002'],
    home: ['0003', '0001', '0002', '0005', '0006', '0007', '0008', '0004'],
    balance: ['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008']
  };

  function readJson(key) {
    try { var raw = global.localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
    catch (e) { return null; }
  }
  function writeJson(key, value) {
    try { global.localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  function numberIn(v, min, max) {
    if (v === '' || v === null || v === undefined) return null;
    var n = Number(v);
    if (!isFinite(n)) return null;
    return Math.max(min, Math.min(max, n));
  }
  /** 昵称/档案名：去掉控制字符和尖括号，避免存进注册表后再被当成 HTML。 */
  function safeName(v) {
    return String(v == null ? '' : v)
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .trim().slice(0, 20);
  }
  App.safeName = safeName;
  function normalizeProfile(p) {
    if (!p) return null;
    var focus = FOCUS_TITLE[p.focus] ? p.focus : 'balance';
    /* 先接住旧字段和未知键（含 baseline），再覆盖已知字段：注册表也不能丢历史。 */
    var out = {};
    for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) out[k] = p[k];
    out.name = safeName(p.name) || '小伙伴';
    out.avatar = p.avatar || '🦊';
    out.focus = focus;
    out.focusTitle = String(p.focusTitle || FOCUS_TITLE[focus]).slice(0, 30);
    out.goals = Array.isArray(p.goals) && p.goals.length ? p.goals.slice() : ['focus', 'todo', 'water'];
    out.boardOrder = Array.isArray(p.boardOrder) && p.boardOrder.length ? p.boardOrder.slice() : FOCUS_ORDER[focus].slice();
    out.sex = ['unspecified', 'female', 'male'].indexOf(p.sex) >= 0 ? p.sex : 'unspecified';
    out.age = numberIn(p.age, 12, 100);
    out.heightCm = numberIn(p.heightCm, 100, 230);
    out.weightKg = numberIn(p.weightKg, 25, 250);
    out.activity = ['low', 'medium', 'high'].indexOf(p.activity) >= 0 ? p.activity : 'low';
    out.sleepTarget = numberIn(p.sleepTarget, 4, 12) || 8;
    out.feedbackStyle = ['gentle', 'balanced', 'strict'].indexOf(p.feedbackStyle) >= 0 ? p.feedbackStyle : 'balanced';
    out.baselineNotes = String(p.baselineNotes || '').trim().slice(0, 300);
    out.createdAt = p.createdAt || new Date().toISOString();
    out.updatedAt = new Date().toISOString();
    out.guest = !!p.guest;
    out.localOnly = true;
    return out;
  }
  function accountId() { return 'a_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
  function newBlankAccount(profile) {
    return { id: accountId(), profile: normalizeProfile(profile), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  }
  function loadRegistry() {
    var reg = readJson(REG_KEY);
    if (reg && Array.isArray(reg.accounts) && reg.accounts.length) return reg;
    var profile = readJson(LEGACY_PROFILE_KEY);
    var data = readJson(LEGACY_DATA_KEY);
    if (!profile && data && data.settings) profile = data.settings.profile || null;
    var account = {
      id: 'default', profile: normalizeProfile(profile),
      createdAt: (profile && profile.createdAt) || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    reg = { version: 1, activeId: 'default', accounts: [account] };
    writeJson(REG_KEY, reg);
    return reg;
  }

  function pruneBlankAccounts(reg) {
    if (!reg || !Array.isArray(reg.accounts)) return reg;
    var before = reg.accounts.length;
    /* 只有“当前正在建档的空白账号”需要保留；其他一次性空白账号不应永久堆积。 */
    reg.accounts = reg.accounts.filter(function (a) {
      return !!a.profile || a.id === reg.activeId;
    });
    if (reg.accounts.length !== before) writeJson(REG_KEY, reg);
    return reg;
  }

  var registry = pruneBlankAccounts(loadRegistry());
  var active = null;
  for (var i = 0; i < registry.accounts.length; i++) {
    if (registry.accounts[i].id === registry.activeId) { active = registry.accounts[i]; break; }
  }
  var storageKey = '';
  function syncSession() {
    storageKey = !active ? LOGIN_KEY : (active.id === 'default' ? LEGACY_DATA_KEY : 'helperbox.v1.account.' + active.id);
    global.HELPERBOX_STORAGE_KEY = storageKey;
    global.HELPERBOX_ACCOUNT_ID = active ? active.id : null;
  }
  syncSession();

  function persistRegistry() { writeJson(REG_KEY, registry); }
  function isSyntheticProfile(p) {
    if (!p) return false;
    if (p.syntheticDemo || p.syntheticTarget) return true;
    return [
      '演示工作区',
      '林默·合成演示',
      '林默·普通模式演示',
      '苏晴·一日验收（合成基准）'
    ].indexOf(safeName(p.name)) >= 0;
  }
  function find(id) {
    for (var i = 0; i < registry.accounts.length; i++) if (registry.accounts[i].id === id) return registry.accounts[i];
    return null;
  }
  function list() {
    return registry.accounts.map(function (a) {
      var p = a.profile || {};
      return { id: a.id, name: safeName(p.name) || '未命名档案', avatar: p.avatar || '🦊', focus: p.focus || 'balance', focusTitle: String(p.focusTitle || FOCUS_TITLE[p.focus || 'balance']).slice(0, 30), hasProfile: !!a.profile, syntheticDemo: isSyntheticProfile(p), createdAt: a.createdAt };
    });
  }
  function saveProfile(profile) {
    if (!active) {
      active = newBlankAccount(profile);
      registry.accounts.push(active);
      registry.activeId = active.id;
    }
    active.profile = normalizeProfile(profile);
    active.updatedAt = new Date().toISOString();
    persistRegistry();
    return active.profile;
  }
  function switchTo(id) {
    var a = find(id);
    if (!a) throw new Error('档案不存在');
    active = a;
    registry.activeId = id;
    persistRegistry();
    syncSession();
    return a;
  }
  function logout() { active = null; registry.activeId = null; persistRegistry(); syncSession(); }
  function createBlank(profile) {
    var a = newBlankAccount(profile || null);
    active = a; registry.accounts.push(a); registry.activeId = a.id; persistRegistry(); syncSession(); return a;
  }
  function currentProfile() { return active && active.profile ? active.profile : null; }
  function dataKeyFor(id) {
    return id === 'default' ? LEGACY_DATA_KEY : 'helperbox.v1.account.' + id;
  }

  function remove(id) {
    var idx = -1;
    for (var i = 0; i < registry.accounts.length; i++) {
      if (registry.accounts[i].id === id) { idx = i; break; }
    }
    if (idx < 0) throw new Error('档案不存在');
    try {
      global.localStorage.removeItem(dataKeyFor(id));
      global.localStorage.removeItem(dataKeyFor(id) + '.bak');
    } catch (e) { /* 存储失败时仍移除注册记录 */ }
    registry.accounts.splice(idx, 1);
    if (registry.activeId === id) registry.activeId = null;
    if (active && active.id === id) active = null;
    if (!registry.accounts.length) registry.activeId = null;
    persistRegistry();
    syncSession();
  }


  App.Accounts = {
    list: list,
    active: function () { return active; },
    activeId: function () { return active ? active.id : null; },
    profile: currentProfile,
    saveProfile: saveProfile,
    switchTo: switchTo,
    logout: logout,
    createBlank: createBlank,
    remove: remove,
    dataKeyFor: dataKeyFor,
    storageKey: function () { return storageKey; },
    loginKey: LOGIN_KEY,
    registryKey: REG_KEY
  };
})(window);

