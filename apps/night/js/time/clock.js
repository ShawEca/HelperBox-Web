/**
 * clock.js —— 全局复古本地时钟。
 * 只显示设备当前时间，不参与账本、不做授时、不改任何记录。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});
  var timer = null;
  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad(n) { return String(n).padStart(2, '0'); }

  function read(now) {
    var d = now instanceof Date ? now : new Date();
    return {
      hours: d.getHours(),
      minutes: d.getMinutes(),
      seconds: d.getSeconds(),
      time: pad(d.getHours()) + ':' + pad(d.getMinutes()),
      fullTime: pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()),
      date: pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + WEEK[d.getDay()],
      title: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
        ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + ' 本地时间',
      hourDeg: (d.getHours() % 12) * 30 + d.getMinutes() * 0.5,
      minuteDeg: d.getMinutes() * 6 + d.getSeconds() * 0.1,
      secondDeg: d.getSeconds() * 6
    };
  }

  function markup() {
    return '<span class="hb-clock-face" aria-hidden="true">' +
      '<svg viewBox="0 0 40 40">' +
      '<circle class="hb-clock-ring" cx="20" cy="20" r="17.5"></circle>' +
      '<path class="hb-clock-tick" d="M20 4.8v2.2M20 33v2.2M4.8 20h2.2M33 20h2.2"></path>' +
      '<path class="hb-clock-hand hb-clock-hour" d="M20 20V12.5"></path>' +
      '<path class="hb-clock-hand hb-clock-minute" d="M20 20L26 16.5"></path>' +
      '<path class="hb-clock-second" d="M20 21.5V8"></path>' +
      '<circle class="hb-clock-dot" cx="20" cy="20" r="1.7"></circle>' +
      '</svg></span>' +
      '<span class="hb-clock-meta"><b class="hb-clock-time">--:--</b><small class="hb-clock-date">--/-- 周-</small></span>';
  }

  function render(root, now) {
    if (!root) return;
    var t = read(now);
    var time = root.querySelector('.hb-clock-time, #hb-clock-time');
    var date = root.querySelector('.hb-clock-date, #hb-clock-date');
    if (time) time.textContent = t.time;
    if (date) date.textContent = t.date;
    root.title = t.title;
    root.setAttribute('aria-label', t.title);
    var hour = root.querySelector('.hb-clock-hour');
    var minute = root.querySelector('.hb-clock-minute');
    var second = root.querySelector('.hb-clock-second');
    if (hour) hour.style.transform = 'rotate(' + t.hourDeg + 'deg)';
    if (minute) minute.style.transform = 'rotate(' + t.minuteDeg + 'deg)';
    if (second) second.style.transform = 'rotate(' + t.secondDeg + 'deg)';
  }

  function mount(root) {
    if (!root) return null;
    if (!root.querySelector('.hb-clock-face')) root.innerHTML = markup();
    render(root);
    return root;
  }

  function mountAll(scope) {
    var rootScope = scope || global.document;
    if (!rootScope) return;
    var roots = rootScope.querySelectorAll('[data-hb-clock], #hb-clock');
    Array.prototype.forEach.call(roots, mount);
  }

  function init() {
    var doc = global.document;
    if (!doc) return;
    mountAll(doc);
    if (timer) global.clearInterval(timer);
    timer = global.setInterval(function () { mountAll(doc); }, 1000);
    doc.addEventListener('visibilitychange', function () {
      if (!doc.hidden) mountAll(doc);
    });
  }

  App.Clock = { read: read, mount: mount, mountAll: mountAll, init: init };

  if (global.document) {
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})(window);
