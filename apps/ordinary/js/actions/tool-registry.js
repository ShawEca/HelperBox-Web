/**
 * tool-registry.js —— 旧工具到新架构的薄映射层。
 *
 * 不改工具 ID、不搬历史数据、不控制导航。
 * 工作流以后只认这里的 node id；旧页面仍可按原名称打开。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  var NODES = [
    {
      id: 'focus', name: '专注', family: 'focus', tier: 'core', cost: 'session', workflow: true,
      legacy: ['番茄', '深度', '喘息', '正计时'],
      modes: [
        { id: 'pomodoro', name: '番茄', legacy: '番茄' },
        { id: 'deep', name: '深度', legacy: '深度' },
        { id: 'breathe', name: '喘息', legacy: '喘息' },
        { id: 'countup', name: '正计时', legacy: '正计时' }
      ],
      actions: ['start', 'pause', 'finish', 'skipSave'],
      completion: 'focus_saved_or_skipped'
    },
    {
      id: 'todo', name: '待办', family: 'action', tier: 'today', cost: 'variable', workflow: true,
      legacy: ['待办'], actions: ['startFocus', 'complete', 'defer'], completion: 'entity_done_or_focus_saved'
    },
    {
      id: 'habit', name: '习惯打卡', family: 'action', tier: 'today', cost: '2m', workflow: true,
      legacy: ['每日打卡'], actions: ['done', 'skip'], completion: 'care_or_skip_event'
    },
    {
      id: 'water', name: '喝水', family: 'action', tier: 'today', cost: '2m', workflow: true,
      legacy: ['喝水', '咖啡', '饮料'], actions: ['drink', 'recordCoffee', 'recordBeverage', 'skip', 'muteToday'], completion: 'sample_event',
      modes: [
        { id: 'water', name: '喝水', legacy: '喝水' },
        { id: 'coffee', name: '咖啡', legacy: '咖啡' },
        { id: 'beverage', name: '饮料', legacy: '饮料' }
      ]
    },
    {
      id: 'activity', name: '活动', family: 'action', tier: 'today', cost: '30m', workflow: true,
      legacy: ['步数', '里程'],
      modes: [
        { id: 'steps', name: '步数', legacy: '步数' },
        { id: 'distance', name: '里程', legacy: '里程' }
      ],
      actions: ['start', 'record', 'skip'], completion: 'activity_event'
    },
    {
      id: 'temperature', name: '体温', family: 'body', tier: 'longtail', cost: '2m', workflow: false,
      legacy: ['体温'], actions: ['record'], completion: 'sample_event'
    },
    {
      id: 'weight', name: '体重', family: 'body', tier: 'longtail', cost: '2m', workflow: false,
      legacy: ['体重'], actions: ['record'], completion: 'sample_event'
    },
    {
      id: 'sleep', name: '睡眠', family: 'body', tier: 'longtail', cost: '2m', workflow: false,
      legacy: ['睡眠'], actions: ['record'], completion: 'sample_event'
    },
    {
      id: 'mood', name: '心情', family: 'body', tier: 'longtail', cost: '2m', workflow: false,
      legacy: ['心情'], actions: ['record'], completion: 'sample_event'
    },
    {
      id: 'calories', name: '卡路里', family: 'body', tier: 'longtail', cost: '30m', workflow: false,
      legacy: ['卡路里'], actions: ['recordMeal'], completion: 'sample_event'
    },
    {
      id: 'reading', name: '阅读', family: 'reading', tier: 'daily', cost: '30m', workflow: false,
      legacy: ['书单', '阅读页数'],
      modes: [{ id: 'pages', name: '记页数', legacy: '阅读页数' }],
      actions: ['recordPages', 'complete', 'startFocus'], completion: 'pages_event_or_book_done'
    },
    {
      id: 'media', name: '影单', family: 'reading', tier: 'longtail', cost: '2h', workflow: false,
      legacy: ['影单'], actions: ['record', 'complete'], completion: 'entity_status'
    },
    {
      id: 'wardrobe', name: '衣物', family: 'things', tier: 'daily', cost: '10m', workflow: false,
      legacy: ['衣橱', '换洗'],
      modes: [{ id: 'wash', name: '洗护', legacy: '换洗' }],
      actions: ['wear', 'wash', 'organize'], completion: 'care_event_or_status'
    },
    {
      id: 'shopping', name: '购物', family: 'things', tier: 'daily', cost: '30m', workflow: false,
      legacy: ['想买', '买菜', '买衣'],
      modes: [
        { id: 'want', name: '想买', legacy: '想买' },
        { id: 'grocery', name: '买菜', legacy: '买菜' },
        { id: 'clothes', name: '买衣', legacy: '买衣' }
      ],
      actions: ['add', 'buy', 'defer', 'cancel', 'undoPurchase'], completion: 'purchase_event_or_entity_status'
    },
    {
      id: 'care', name: '照料', family: 'care', tier: 'daily', cost: '10m', workflow: false,
      legacy: ['多肉', '鱼缸', '猫砂', '滤芯'],
      modes: [
        { id: 'plant', name: '多肉', legacy: '多肉' },
        { id: 'aquarium', name: '鱼缸', legacy: '鱼缸' },
        { id: 'litter', name: '猫砂', legacy: '猫砂' },
        { id: 'filter', name: '滤芯', legacy: '滤芯' }
      ],
      actions: ['maintain', 'skip', 'muteToday'], completion: 'care_event_or_skip'
    }
  ];

  var byId = {};
  var byLegacy = {};
  NODES.forEach(function (node) {
    byId[node.id] = node;
    node.legacy.forEach(function (name) {
      var mode = null;
      if (node.modes) {
        node.modes.forEach(function (m) { if (m.legacy === name) mode = m.id; });
      }
      byLegacy[name] = { nodeId: node.id, mode: mode, legacy: name };
    });
  });

  function resolve(tool) {
    if (!tool) return null;
    var name = typeof tool === 'string' ? tool : tool.name;
    return byLegacy[name] || null;
  }

  function resolveId(toolId) {
    if (!toolId || !App.Store || !App.Store.getTool) return null;
    return resolve(App.Store.getTool(toolId));
  }

  function get(id) { return byId[id] || null; }
  function all() { return NODES.slice(); }
  function workflowNodes() { return NODES.filter(function (n) { return n.workflow; }); }

  App.ToolRegistry = {
    all: all,
    get: get,
    resolve: resolve,
    resolveId: resolveId,
    workflowNodes: workflowNodes
  };
})(window);
