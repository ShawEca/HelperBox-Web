/**
 * guide.js —— 使用指南 / 深度功能地图。
 *
 * 设计目标：第一次打开不需要理解内部数据模型，
 * 只要知道“要记东西去时间线，要安排事进待办，要养护就建周期对象”。
 */
(function (global) {
  'use strict';

  var App = global.App;
  var U;
  var bound = false;

  var STEP_NAMES = {
    timer: ['选时长', '开始专注', '结束自动记账', '去回顾看投入'],
    metric: ['选一个读数工具', '填入数值', '点“记一笔”', '在趋势和回顾里看变化'],
    state: ['添加一个条目', '点圆圈改状态', '点 ◷ 设截止/重复', '点 ▶ 直接开始专注'],
    cycle: ['新建一个对象', '点对象名打开详情', '记录一次维护', '看历史决定下次时间']
  };

  function findTool(name) {
    var list = App.Store.tools(null);
    for (var i = 0; i < list.length; i++) if (list[i].name === name) return list[i];
    return null;
  }

  function toolGuide(t) {
    if (!t) return '';
    var cls = t.cls === 'timer' ? 'timer' : t.cls;
    var steps = STEP_NAMES[cls] || STEP_NAMES.metric;
    return '<section class="nx-guide-tool">' +
      '<div class="nx-guide-tool-head"><span>' + U.esc(t.emoji || '•') + '</span><div><small>当前工具</small><h3>' + U.esc(t.name) + ' 怎么用</h3></div></div>' +
      '<ol>' + steps.map(function (s) { return '<li>' + U.esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="nx-guide-tip">' + tipFor(cls) + '</p>' +
      '</section>';
  }

  function tipFor(cls) {
    if (cls === 'timer') return '专注结束后会自动写入时间线；从待办点 ▶ 进入时，还会把这一段算到那条待办上。';
    if (cls === 'metric') return '读数不计入“投入时长”，但会出现在时间线和回顾趋势里。';
    if (cls === 'state') return '“更多安排”里才有截止、重复、项目和标签。它们不影响随手加一条，只是需要时再展开。';
    return '周期对象不是闹钟本身：它记录对象、上次维护和下一次预计，到点后由提醒中心收进来。';
  }

  function openSources() {
    if (!U) U = App.UI;
    var count = App.Nutrition && App.Nutrition.foods ? App.Nutrition.foods().length : 0;
    U.openModal(
      '<div class="hb-source-modal">' +
      '<header class="hb-source-head"><span>📚</span><div><span class="hb-eyebrow">SOURCES · LICENSES</span><h2>开源依赖与数据来源</h2><p>先说实话：帮手库不是把几个开源项目整套搬进来，而是自研应用 + 明确依赖 + 能力模型参考。</p></div></header>' +
      '<div class="hb-source-grid">' +
        '<article><b>Apache ECharts</b><em>Apache-2.0 · 直接随包使用</em><p>回顾页投入图、卡路里周/月趋势、热力图和人脉图谱由本地 <code>vendor/echarts.min.js</code> 渲染。这是实际运行的开源依赖，不是口头参考。</p></article>' +
        '<article><b>中国食物成分数据</b><em>' + count + ' 条 · 来源已接入</em><p>来自 <code>Sanotsu/china-food-composition-data</code>，当前食物库包含 14 个大类、' + count + ' 条记录。上游未声明明确许可证，因此只适合当前本地演示，商用前必须替换。</p></article>' +
        '<article><b>Super Productivity · Grocy</b><em>MIT · 能力模型参考</em><p>参考项目/标签/待办联动，以及对象—周期—维护历史的产品模型；没有复制其代码。</p></article>' +
        '<article><b>OpenTracks · OpenNutriTracker</b><em>Apache-2.0 / GPL-3.0 · 能力边界参考</em><p>用于理解手动运动记录、最近食物、收藏和自定义食物的能力边界；没有复制代码或数据。</p></article>' +
      '</div>' +
      '<div class="hb-source-note"><b>关于插画：</b>当前毛绒角色、开场、卡片装饰和大部分图标由 CSS/SVG/Emoji 自绘，没有引入开源插画包。所以“艺术丰富度”仍然不足，这一点不冒充开源成果。</div>' +
      '<div class="modal-actions"><button class="btn ghost" data-source-close="1">关闭</button></div>' +
      '</div>',
      function (root) {
        root.querySelector('[data-source-close]').addEventListener('click', U.closeModal);
      }
    );
  }
  function open(t) {
    if (!U) U = App.UI;
    var title = t ? '这个工具怎么用' : '第一次用，先看这一页';
    var lead = t ? '照着四步做一遍，就知道这个工具的深度功能在哪里。' : '不用先理解 26 个工具。先记住：选工具、记一笔、看回顾。';
    U.openModal(
      '<div class="nx-guide">' +
      '<header class="nx-guide-hero"><span class="nx-guide-mascot">🧭</span><div><span class="nx-eyebrow">QUICK GUIDE</span><h2>' + title + '</h2><p>' + lead + '</p></div></header>' +
      (t ? toolGuide(t) : '<div class="nx-guide-steps">' +
        '<article><b>01</b><span>🧰</span><h3>选一个工具</h3><p>喝水、待办、衣橱、多肉……每一个都对应一种真实动作。</p></article>' +
        '<article><b>02</b><span>✍️</span><h3>记一笔</h3><p>工具里的记录最终都会进入同一本时间线，不用到处找。</p></article>' +
        '<article><b>03</b><span>📈</span><h3>看回顾</h3><p>回顾只从记录实时计算，帮助你看节奏，而不是给你打分。</p></article>' +
      '</div>') +
      '<div class="nx-guide-grid">' +
        '<article><span>⚡</span><div><h3>马上记一笔</h3><p>临时想到的事，先写进时间线。</p></div><button class="nx-btn primary" data-guide-action="record">去记录</button></article>' +
        '<article><span>✅</span><div><h3>安排一件待办</h3><p>截止、重复、项目、标签都在“更多安排”。</p></div><button class="nx-btn ghost" data-guide-action="todo">打开待办</button></article>' +
        '<article><span>🪴</span><div><h3>管理周期对象</h3><p>多肉、鱼缸、滤芯都靠对象和历史记录。</p></div><button class="nx-btn ghost" data-guide-action="cycle">看周期</button></article>' +
        '<article><span>🔔</span><div><h3>提醒与回顾</h3><p>顶部铃铛收今天的事；回顾页看本周节奏。</p></div><button class="nx-btn ghost" data-guide-action="review">去回顾</button></article>' +
      '</div>' +
      '<footer class="nx-guide-foot"><span>深度功能不用一次全学。先把一条记录完整走通。</span><div><button class="nx-btn ghost" data-guide-action="sources">开源与数据</button><button class="nx-btn ghost" data-guide-action="tools">打开工具箱</button></div></footer>' +
      '</div>',
      function (root) {
        root.addEventListener('click', function (e) {
          var b = e.target.closest('[data-guide-action]');
          if (!b) return;
          var action = b.getAttribute('data-guide-action');
          U.closeModal();
          if (action === 'record') { App.go('review'); if (App.Review && App.Review.show) App.Review.show('timeline'); setTimeout(function () { App.Timeline.openAdd(null); }, 80); return; }
          if (action === 'todo') { var todo = findTool('待办'); if (todo) App.Store.setActiveTool('state', todo.id); App.go('state'); return; }
          if (action === 'cycle') { var cycle = findTool('多肉') || App.Store.activeTool('cycle'); if (cycle) App.Store.setActiveTool('cycle', cycle.id); App.go('cycle'); return; }
          if (action === 'sources') { openSources(); return; }
          if (action === 'review') { App.go('review'); return; }
          if (action === 'tools') { App.go('tools'); }
        });
      }
    );
  }

  function bind() {
    if (bound) return;
    bound = true;
    var btn = document.getElementById('hb-guide');
    if (btn) btn.addEventListener('click', function () { open(null); });
  }

  App.Guide = {
    init: bind,
    open: open,
    openForTool: open,
    openSources: openSources
  };
})(window);
