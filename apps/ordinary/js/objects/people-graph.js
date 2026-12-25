/**
 * people-graph.js —— 人脉图谱渲染。
 *
 * 只负责画：节点和边由 App.People.graphData() 产出，不在这里重算数据。
 * 布局与交互直接用本地开源的 Apache ECharts（vendor/echarts.min.js）graph 系列，
 * 不自己写力导向算法。
 */
(function (global) {
  'use strict';

  var App = global.App;
  if (!App) return;

  var chart = null;

  /** 图表不吃 CSS 变量，挂载时按当前日/夜主题取一次实际颜色。
   *  夜间调色板挂在 body[data-app-mode="night"] 上，必须从 body 取，不能取 documentElement。 */
  function cssVar(name, fallback) {
    try {
      var host = document.body || document.documentElement;
      var v = global.getComputedStyle(host).getPropertyValue(name);
      v = v ? v.replace(/^\s+|\s+$/g, '') : '';
      return v || fallback;
    } catch (e) {
      return fallback;
    }
  }

  function contactLine(n) {
    if (n.daysSince === null || n.daysSince === undefined) return '还没记过来往';
    if (n.daysSince === 0) return '今天有过来往';
    return n.daysSince + ' 天前来往';
  }

  function dispose() {
    if (chart) { chart.dispose(); chart = null; }
  }

  function mount(host, data) {
    if (!host || !data || !data.nodes || !data.nodes.length) return null;
    dispose();
    if (!global.echarts) {
      host.innerHTML = '<div class="pp-graph-empty">当前环境没有图表组件；关系仍可在人物详情的「关联人物」里查看。</div>';
      return null;
    }
    var ink = cssVar('--nx-ink', '#2e221d');
    var paper = cssVar('--nx-paper', '#fffdf8');
    var line = cssVar('--nx-line', 'rgba(108, 72, 56, .13)');
    var muted = cssVar('--nx-muted', '#8e786d');
    var colors = App.People.RELATION_COLORS || {};
    var nameById = {};
    data.nodes.forEach(function (n) { nameById[n.id] = n.name; });
    var neighbors = {};
    data.edges.forEach(function (e) {
      (neighbors[e.source] = neighbors[e.source] || []).push({ name: nameById[e.target] || '', role: e.role });
      (neighbors[e.target] = neighbors[e.target] || []).push({ name: nameById[e.source] || '', role: e.role });
    });
    function relationsText(id) {
      var all = neighbors[id] || [];
      if (!all.length) return '';
      var text = '关联：' + all.slice(0, 4).map(function (x) {
        return x.name + '（' + x.role + '）';
      }).join('、');
      return all.length > 4 ? text + ' 等' : text;
    }

    chart = global.echarts.init(host, null, { renderer: 'canvas' });
    chart.setOption({
      animation: false,
      backgroundColor: 'transparent',
      tooltip: {
        confine: true,
        backgroundColor: paper,
        borderColor: line,
        textStyle: { color: ink, fontSize: 12 },
        formatter: function (p) {
          if (!p || p.dataType !== 'node' || !p.data) return '';
          var n = p.data;
          return '<b>' + n.name + '</b><br>' + n.relationFull + '<br>' +
            contactLine(n) + ' · 人情 ' + n.favors + ' 笔<br>关联 ' + n.degree + ' 人' +
            (n.relations ? '<br>' + n.relations : '');
        }
      },
      series: [{
        type: 'graph',
        layout: 'force',
        roam: true,
        draggable: true,
        zoom: 1.02,
        top: 40,
        bottom: 40,
        left: 48,
        right: 48,
        force: { repulsion: 165, edgeLength: [95, 160], gravity: 0.11, friction: 0.45, layoutAnimation: false },
        symbol: 'circle',
        label: { show: true, position: 'bottom', color: ink, fontSize: 11, distance: 4 },
        labelLayout: { hideOverlap: true },
        lineStyle: { color: line, width: 1.2, curveness: 0.08 },
        edgeLabel: {
          show: false,
          fontSize: 9,
          color: muted,
          formatter: function (x) { return x && x.data && x.data.role ? x.data.role : ''; }
        },
        emphasis: {
          focus: 'adjacency',
          scale: 1.05,
          lineStyle: { width: 2 },
          edgeLabel: { show: true }
        },
        data: data.nodes.map(function (n) {
          return {
            id: n.id,
            name: n.name,
            relationFull: n.relationFull,
            daysSince: n.daysSince,
            favors: n.favors,
            degree: n.degree,
            relations: relationsText(n.id),
            symbolSize: 24 + Math.min(20, n.degree * 5),
            itemStyle: {
              color: colors[n.relation] || colors.other || '#8D7F9C',
              borderColor: paper,
              borderWidth: 2,
              opacity: n.degree ? 1 : 0.72
            }
          };
        }),
        links: data.edges.map(function (e) {
          return { source: e.source, target: e.target, role: e.role };
        })
      }]
    });
    chart.on('click', function (p) {
      if (p && p.dataType === 'node' && p.data && p.data.id) App.Person.open(p.data.id);
    });
    /* 画布在 flex 里撑开，首帧可能还没量到高度；下一帧再量一次。 */
    if (global.requestAnimationFrame) {
      global.requestAnimationFrame(function () { if (chart) chart.resize(); });
    }
    return chart;
  }

  if (global.addEventListener) {
    global.addEventListener('resize', function () { if (chart) chart.resize(); });
  }

  App.PeopleGraph = {
    mount: mount,
    dispose: dispose,
    chart: function () { return chart; }
  };
})(window);
