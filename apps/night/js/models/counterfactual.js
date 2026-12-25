/**
 * counterfactual.js —— 反事实「最小改变条件」纯函数（大纲工作包五第 5 节）。
 *
 * 回答：改变哪个最小条件，会让最终裁决发生变化？
 *   - 与沙盒同源：本模块不读 Store、不碰 DOM、不自建模型，评估函数由调用方
 *     注入（通常为 Case.forNight 的封装），因此反事实与真实裁决同口径、
 *     同输入同版本同结果。
 *   - 不写死结论：每个候选改变都真实调用 evaluate 重算，返回「已测试候选中
 *     最先找到的翻转条件」。这不是数学意义上的全局最小，也不拿不同量纲的
 *     改动步数假装能直接比较。
 *   - 只把现实干预作为改善候选；补录自评属于补充证据，不包装成改善条件。
 *   - 证据不足时不允许靠伪造一个假设值把 verdict 改成通过。
 *   - 缺失不猜：evaluate 返回 insufficient_data 时如实呈现，不伪造翻转。
 */
(function (global) {
  'use strict';

  var App = global.App;

  /* 往「可执行」方向的好转顺序；safety_stop 比 denied 更严，排在其前。 */
  var RANK = {
    safety_stop: 1,
    denied: 2,
    approved_with_cut: 3,
    approved: 4
  };
  var VERDICT_LABEL = {
    approved: '按原计划通过',
    approved_with_cut: '附条件通过（只留最低交付）',
    denied: '否决',
    safety_stop: '安全停止',
    insufficient_data: '证据不足，不裁决'
  };

  function rank(v) { return RANK[v] == null ? -1 : RANK[v]; }
  function better(a, b) {
    if (a === 'insufficient_data' || b === 'insufficient_data') return false;
    return rank(a) > rank(b);
  }
  function label(v) { return VERDICT_LABEL[v] || v; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function copyTasks(tasks) {
    return (tasks || []).map(function (t) {
      var o = {};
      for (var k in t) if (Object.prototype.hasOwnProperty.call(t, k)) o[k] = t[k];
      return o;
    });
  }

  function applyTaskField(tasks, key, value) {
    return copyTasks(tasks).map(function (t) { t[key] = value; return t; });
  }

  function firstTask(tasks) {
    return tasks && tasks.length ? tasks[0] : null;
  }

  /**
   * 生成有限现实干预候选。每项：{ kind, key, label, order, overrides, tasks }
   * order 只决定展示/搜索顺序，不跨量纲宣称干预成本可比较。
   */
  function singleCandidates(controls, tasks) {
    var out = [];
    var c = controls || {};
    var baseSleep = num(c.sleepHours);
    var baseCaf = num(c.caffeineMg);
    var t = firstTask(tasks);
    var baseMin = t ? num(t.minimumMinutes) : 0;

    var hasSleepRecord = c.hasSleepRecord == null ? baseSleep > 0 : !!c.hasSleepRecord;
    var hasCaffeineRecord = c.hasCaffeineRecord == null ? baseCaf > 0 : !!c.hasCaffeineRecord;

    /* 睡眠：现实干预。仅对已有睡眠记录的场景推演，不凭空造出一夜睡眠。 */
    var sleepTargets = [5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9];
    if (hasSleepRecord) sleepTargets.forEach(function (h) {
      if (h > baseSleep) {
        out.push({
          kind: 'intervention',
          key: 'sleepHours',
          label: '昨夜睡眠增加到 ' + h + ' 小时',
          order: 1,
          overrides: { sleepHours: h },
          tasks: copyTasks(tasks)
        });
      }
    });

    /* 咖啡因：现实干预。只对已有咖啡因记录的夜晚推演。 */
    var caf = baseCaf;
    var cafGuard = 0;
    while (hasCaffeineRecord && caf > 0 && cafGuard < 20) {
      caf = Math.max(0, caf - 20);
      cafGuard++;
      out.push({
        kind: 'intervention',
        key: 'caffeineMg',
        label: '咖啡因降到 ' + caf + 'mg',
        order: 2,
        overrides: { caffeineMg: caf },
        tasks: copyTasks(tasks)
      });
    }

    /* 最低交付：5 分钟一格，向 5 分钟下限枚举 */
    if (t) {
      var minTargets = [30, 20, 10, 5];
      minTargets.forEach(function (m) {
        if (m < baseMin) {
          out.push({
            kind: 'intervention',
            key: 'minimumMinutes',
            label: '仅把最低交付降到 ' + m + ' 分钟',
            order: 3,
            overrides: {},
            tasks: applyTaskField(tasks, 'minimumMinutes', m)
          });
        }
      });
    }

    return out;
  }

  function sortCandidates(list) {
    return list.slice().sort(function (a, b) {
      return a.order - b.order || a.label.localeCompare(b.label);
    });
  }

  /**
   * 反事实分析主入口。
   * @param {Object} opts
   *   - baseline: 当前 decision（含 verdict / triggeredRules）
   *   - controls: 当前沙盒输入 { sleepHours, alertness, caffeineMg, plannedMinutes, minimumMinutes, safetySensitive }
   *   - tasks: 当前任务数组
   *   - evaluate: function(overrides, tasks) -> decision（注入，保证与真实裁决同源）
   * @returns {Object} { baseline, steps, firstFlip, escalation, searched }
   */
  function analyze(opts) {
    opts = opts || {};
    var baseline = opts.baseline || {};
    var controls = opts.controls || {};
    var tasks = copyTasks(opts.tasks);
    var evaluate = opts.evaluate;
    if (typeof evaluate !== 'function') throw new Error('反事实分析需要注入 evaluate 函数');
    var baseVerdict = baseline.verdict || 'insufficient_data';

    var singles = sortCandidates(singleCandidates(controls, tasks));
    var searched = 0;

    function run(cand) {
      searched++;
      var d = evaluate(cand.overrides, cand.tasks) || {};
      return {
        key: cand.key, label: cand.label, kind: cand.kind,
        verdict: d.verdict || 'insufficient_data',
        changed: d.verdict !== baseVerdict,
        improved: better(d.verdict, baseVerdict),
        triggeredRules: d.triggeredRules || [],
        overrides: cand.overrides || {},
        tasks: copyTasks(cand.tasks)
      };
    }

    /* 1. 只在已列出的现实干预中找第一个翻转；证据不足时不伪造通过。 */
    var firstFlip = null;
    var i;
    if (baseVerdict !== 'insufficient_data') {
      for (i = 0; i < singles.length; i++) {
        var r = run(singles[i]);
        if (r.improved) { firstFlip = r; break; }
      }
    }

    /* 2. 阶梯对照：按原计划 → 仅降最低交付 → 首个候选翻转 → 安全开关 */
    var steps = [{ key: 'baseline', label: '按原计划', verdict: baseVerdict, changed: false, improved: false }];
    var t = firstTask(tasks);
    var baseMin = t ? num(t.minimumMinutes) : 0;
    var cutTarget = baseMin > 30 ? 30 : Math.max(5, baseMin - 5);
    if (t) {
      var cutResult = run({
        key: 'minimumMinutes',
        label: '仅把最低交付降到 ' + cutTarget + ' 分钟',
        kind: 'intervention', overrides: {},
        tasks: applyTaskField(tasks, 'minimumMinutes', cutTarget)
      });
      steps.push(cutResult);
    }
    if (firstFlip) {
      if (!steps.some(function (s) { return s.label === firstFlip.label; })) steps.push(firstFlip);
    } else if (baseVerdict === 'insufficient_data') {
      steps.push({
        key: 'evidence_gap',
        label: '证据不足：先记录真实睡眠或自评，不用假设值伪造通过',
        verdict: baseVerdict, changed: false, improved: false
      });
    } else {
      steps.push({
        key: 'none', label: '在已测试的现实干预中，没有找到可翻转的候选',
        verdict: baseVerdict, changed: false, improved: false
      });
    }

    /* 3. 安全敏感开关：只展示「打开 / 保持安全敏感」的风险升级方向，
       绝不把「关闭安全开关」包装成改善条件（那等于放松安全约束）。 */
    var escalation = null;
    if (t) {
      var escResult = run({
        key: 'safetySensitive',
        label: t.safetySensitive ? '保持安全敏感开关（已是最高保护）' : '打开安全敏感开关',
        kind: 'risk', overrides: {},
        tasks: applyTaskField(tasks, 'safetySensitive', true)
      });
      escalation = escResult;
      steps.push(escResult);
    }

    return {
      baseline: { verdict: baseVerdict, label: label(baseVerdict) },
      steps: steps,
      firstFlip: firstFlip,
      evidenceLimited: baseVerdict === 'insufficient_data',
      escalation: escalation,
      searched: searched
    };
  }

  App.Models = App.Models || {};
  App.Models.counterfactual = {
    RANK: RANK,
    VERDICT_LABEL: VERDICT_LABEL,
    rank: rank,
    better: better,
    label: label,
    analyze: analyze
  };
})(window);
