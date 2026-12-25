/**
 * intro.js —— V11.6 触感开场。
 *
 * 目标不是做一段不可跳过的广告，而是用 1.5 秒建立产品触感：
 * 呼吸、轻压回弹、柔和的进度。点击任意位置可以立即跳过。
 * 不使用动画库，file:// 和 Electron 离线运行都可用。
 */
(function (global) {
  'use strict';

  var node = document.getElementById('hb-touch-intro');
  if (!node) return;

  var reduce = false;
  try { reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* ignore */ }
  var leaving = false;
  var timer = null;

  document.body.classList.add('hb-intro-lock');

  function finish(fast) {
    if (leaving) return;
    leaving = true;
    if (timer) clearTimeout(timer);
    node.classList.add('is-out');
    document.body.classList.remove('hb-intro-lock');
    setTimeout(function () {
      if (node.parentNode) node.parentNode.removeChild(node);
      node = null;
    }, fast || reduce ? 180 : 460);
  }

  function schedule() {
    if (reduce) { finish(true); return; }
    timer = setTimeout(function () { finish(false); }, 1450);
  }

  node.addEventListener('pointerdown', function (event) {
    event.preventDefault();
    node.classList.add('is-patted');
    setTimeout(function () { finish(true); }, 210);
  }, { passive: false });

  if (document.readyState === 'complete') schedule();
  else global.addEventListener('load', schedule, { once: true });

  /* 万一别的脚本阻塞了 load，也不能永远挡住登录页。 */
  setTimeout(function () { finish(true); }, 3800);

  global.App = global.App || {};
  global.App.Intro = { finish: finish };
})(window);