(function (global) {
  'use strict';

  var prefix = 'helperbox.app.ordinary.v1:';
  var HANDOFF = 'helperbox.handoff:';

  /*
   * 线上旧版把数据直接写在 helperbox.* 下；新版统一放进共享账前缀。
   * 这里只复制、不删除原文，并且不覆盖已经存在的新账，保证首次升级不丢档案。
   */
  function migrateLegacyUnprefixedStorage() {
    try {
      var raw = global.localStorage;
      if (!raw) return;
      var marker = prefix + 'helperbox.migration.unprefixed.v1';
      if (raw.getItem(marker) === '1') return;
      var keys = [];
      for (var i = 0; i < raw.length; i++) {
        var key = String(raw.key(i) || '');
        if (!key || key.indexOf('helperbox.') !== 0) continue;
        if (key.indexOf(prefix) === 0) continue;
        if (key.indexOf('helperbox.app.night.v1:') === 0) continue;
        keys.push(key);
      }
      keys.forEach(function (key) {
        var target = prefix + key;
        if (raw.getItem(target) == null) raw.setItem(target, raw.getItem(key));
      });
      raw.setItem(marker, '1');
    } catch (error) {}
  }

  function migrateOldNightStorage() {
    try {
      var raw = global.localStorage;
      if (!raw) return;
      var marker = prefix + 'helperbox.shared.migration.v1';
      if (raw.getItem(marker) === '1') return;
      var oldPrefix = 'helperbox.app.night.v1:';
      var oldRegistryKey = oldPrefix + 'helperbox.accounts.v1';
      var sharedRegistryKey = prefix + 'helperbox.accounts.v1';
      var oldRegistry = JSON.parse(raw.getItem(oldRegistryKey) || 'null');
      var sharedRegistry = JSON.parse(raw.getItem(sharedRegistryKey) || 'null');
      if (oldRegistry && Array.isArray(oldRegistry.accounts)) {
        sharedRegistry = sharedRegistry || { version: 1, activeId: null, accounts: [] };
        sharedRegistry.accounts = sharedRegistry.accounts || [];
        var known = {};
        sharedRegistry.accounts.forEach(function (account) { known[account.id] = true; });
        oldRegistry.accounts.forEach(function (account) {
          if (account && account.id && !known[account.id]) {
            sharedRegistry.accounts.push(account);
            known[account.id] = true;
          }
        });
        raw.setItem(sharedRegistryKey, JSON.stringify(sharedRegistry));
      }
      var copies = [];
      for (var i = 0; i < raw.length; i++) {
        var key = raw.key(i);
        if (key && key.indexOf(oldPrefix) === 0) copies.push(key);
      }
      copies.forEach(function (key) {
        var target = prefix + key.slice(oldPrefix.length);
        if (raw.getItem(target) == null) raw.setItem(target, raw.getItem(key));
      });
      raw.setItem(marker, '1');
    } catch (error) {}
  }

  function dedupeSharedRegistry() {
    try {
      var raw = global.localStorage;
      if (!raw) return;
      var marker = prefix + 'helperbox.registry.dedupe.v2';
      if (raw.getItem(marker) === '1') return;
      var key = prefix + 'helperbox.accounts.v1';
      var registry = JSON.parse(raw.getItem(key) || 'null');
      if (!registry || !Array.isArray(registry.accounts)) return;
      var byName = {};
      registry.accounts.forEach(function (account) {
        var name = String((account && account.profile && account.profile.name) || '').trim();
        if (!name) return;
        var old = byName[name];
        var score = Number(account.updatedAt && new Date(account.updatedAt).getTime()) || 0;
        var oldScore = old ? (Number(old.updatedAt && new Date(old.updatedAt).getTime()) || 0) : -1;
        if (!old || score > oldScore) byName[name] = account;
      });
      var seen = {};
      registry.accounts = registry.accounts.filter(function (account) {
        var name = String((account && account.profile && account.profile.name) || '').trim();
        if (!name) return !!account && account.id === registry.activeId;
        if (seen[name]) return false;
        if (byName[name] && byName[name].id !== account.id) return false;
        seen[name] = true;
        return true;
      });
      if (!registry.accounts.some(function (account) { return account.id === registry.activeId; })) {
        registry.activeId = registry.accounts.length ? registry.accounts[0].id : null;
      }
      raw.setItem(key, JSON.stringify(registry));
      raw.setItem(marker, '1');
    } catch (error) {}
  }

  function namespacedStorage(proto) {
    ['getItem', 'setItem', 'removeItem'].forEach(function (method) {
      var original = proto[method];
      if (typeof original !== 'function') return;
      proto[method] = function (key) {
        var namespaced = arguments.length ? prefix + String(key) : key;
        if (method === 'setItem') {
          arguments[0] = namespaced;
          return original.apply(this, arguments);
        }
        return original.call(this, namespaced);
      };
    });
  }

  function consumeHandoff() {
    var raw = String(global.name || '');
    if (raw.indexOf(HANDOFF) !== 0) return null;
    global.name = '';
    try { return JSON.parse(decodeURIComponent(raw.slice(HANDOFF.length))); }
    catch (error) { return null; }
  }

  function captureHandoff() {
    if (!global.App || !global.App.Accounts || !global.App.Accounts.profile) return;
    var profile = global.App.Accounts.profile();
    if (!profile) return;
    var payload = profile.id === 'demo_night_worker_v1' || profile.name === '林默·合成演示'
      ? { type: 'demo', target: 'ordinary' }
      : { type: 'profile', profile: JSON.parse(JSON.stringify(profile)) };
    global.name = HANDOFF + encodeURIComponent(JSON.stringify(payload));
  }

  function restoreProfile(profile) {
    var accounts = global.App.Accounts;
    var list = accounts.list() || [];
    var account = list.find(function (item) {
      return item.id === profile.id || item.name === profile.name;
    });
    if (!account) account = accounts.createBlank(profile);
    else {
      accounts.switchTo(account.id);
      accounts.saveProfile(Object.assign({}, accounts.profile() || {}, profile));
    }
    try { global.sessionStorage.setItem('helperbox.session.v1', '1'); } catch (error) {}
    global.location.reload();
  }

  migrateLegacyUnprefixedStorage();
  migrateOldNightStorage();
  dedupeSharedRegistry();
  if (global.Storage && global.Storage.prototype) namespacedStorage(global.Storage.prototype);
  var handoff = consumeHandoff();

  global.document.addEventListener('click', function (event) {
    var chip = event.target && event.target.closest ? event.target.closest('#hb-mode') : null;
    if (!chip) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    global.location.href = '../night/index.html';
  }, true);

  global.document.addEventListener('DOMContentLoaded', function () {
    global.setTimeout(function () {
      if (!global.App || !global.App.Modes || !global.App.Store) return;
      if (handoff && handoff.type === 'demo' && global.App.Demo && global.App.Demo.prepareOrdinaryLinMo) {
        global.App.Demo.prepareOrdinaryLinMo();
        return;
      }
      if (handoff && handoff.type === 'profile' && handoff.profile && global.App.Accounts) {
        restoreProfile(handoff.profile);
        return;
      }
      try {
        if (global.sessionStorage.getItem('helperbox.judge-entry.pending') === '1' &&
            !global.document.body.classList.contains('hb-auth-locked')) {
          global.sessionStorage.removeItem('helperbox.judge-entry.pending');
          global.location.href = '../night/index.html';
          return;
        }
      } catch (error) {}
      global.App.Modes.set('day');
      if (global.App.go && !global.document.body.classList.contains('hb-auth-locked')) {
        global.App.go('home');
      }
      var chip = global.document.getElementById('hb-mode');
      if (!chip) return;
      var label = chip.querySelector('b');
      if (label) label.textContent = '熬夜模式';
      chip.setAttribute('aria-label', '点击进入熬夜模式');
      chip.setAttribute('title', '点击进入熬夜模式');
    }, 0);
  });
})(window);
