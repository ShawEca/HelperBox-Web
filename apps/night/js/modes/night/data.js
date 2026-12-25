/**
 * data.js —— 熬夜模式的读写层。
 *
 * 上层是四个专属卡，下层是同一本账。这里只做两件事：
 *   把一件事写成一条 events 记录；把一串 events 读成图上要的形状。
 *
 * 三条纪律：
 *   1. 写入只走 App.Store.addEvent，不碰 store.js 内核、不建第二份存储。
 *   2. 三个新 kind 都 counts:false（在 kinds.js 里登记），所以 durationS 一律 0。
 *      写成 counts:true 就会被算进「投入时长」，凌晨三点的自查变成两小时工作量。
 *   3. 所有时刻计算读 profile 的 nightStartHour / dawnHour，不写死 22 和 7。
 */
(function (global) {
  'use strict';

  var App = global.App || (global.App = {});

  /* profile 还没加载时的兜底，与 NIGHT 的配置保持一致。 */
  var FALLBACK = { nightStartHour: 22, dawnHour: 7 };
  /* 熬夜记录默认归「身体」。不跟 settings.lastCode 漂移——
     否则用户在「穿」板块待过一会儿，回来记清醒度就归到穿衣去了。 */
  var CODE_BODY = '0005';

  function S() { return App.Store || null; }
  /**
   * 夜窗口永远取 NIGHT 的配置，不看当前是哪个模式。
   *
   * 用 App.Modes.profile() 会拿到「当前模式」——白天时是 DAY，它没有这两个字段，
   * 算出来全是 null。而夜里 02:00 在普通模式打开页面，也仍然属于昨晚那个夜：
   * 窗口是熬夜模式的概念，不是「现在开着哪个模式」的属性。
   */
  function P() {
    var n = (App.Modes && App.Modes.NIGHT) || null;
    if (n && n.nightStartHour != null && n.dawnHour != null) return n;
    return FALLBACK;
  }
  /**
   * 睡眠这台工具。store 里的 id 是运行时生成的（实测 `t_8`），不是注册表里的 'sleep'，
   * 所以按名字找。toolDisplayName 的注释写明「旧工具名继续用于查找」，名字是稳定的锚点。
   */
  function sleepTool() {
    var s = S();
    if (!s || !s.tools) return null;
    var list = s.tools() || [];
    for (var i = 0; i < list.length; i++) if (list[i].name === '睡眠') return list[i];
    return null;
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function stamp(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function parse(dateLike) {
    var d = dateLike instanceof Date ? dateLike : new Date(dateLike == null ? Date.now() : dateLike);
    if (isNaN(d.getTime())) throw new Error('时间不合法');
    return d;
  }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }

  /* ───────────────────────── 夜的边界 ───────────────────────── */

  /**
   * 这一刻属于哪个「夜」。夜是 22:00 到次日 07:00，不是自然日。
   *
   *   23:40 → 当天的夜
   *   04:30 → 前一天的夜（凌晨还属于昨晚）
   *   14:00 → null（白天不在任何夜里）
   *
   * 返回 null 不是异常，是事实：白天打开熬夜模式，页面该说「还没到夜里」。
   */
  function nightKeyOf(when) {
    var d = parse(when);
    var p = P();
    var h = d.getHours() + d.getMinutes() / 60;
    if (h >= p.nightStartHour) return stamp(d);
    if (h < p.dawnHour) return stamp(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
    return null;
  }

  /** 某个夜的起止时刻。key 是「这一夜从哪天开始」的那一天。 */
  function windowOf(nightKey) {
    var p = P();
    var y = Number(nightKey.slice(0, 4));
    var m = Number(nightKey.slice(5, 7));
    var day = Number(nightKey.slice(8, 10));
    return {
      start: new Date(y, m - 1, day, p.nightStartHour, 0, 0, 0),
      end: new Date(y, m - 1, day + 1, p.dawnHour, 0, 0, 0)
    };
  }

  /** 从今天往回数 N 个夜，最新在前。 */
  function recentNightKeys(count) {
    var now = new Date();
    var p = P();
    /* 锚点只看「今天这一夜开始了没有」，不看到没到天亮：
     *   22:00 之后 → 今天
     *   22:00 之前（含白天、含凌晨） → 昨天
     * 原来按「< dawnHour」判断，白天 14:00 会取到今天——那一夜还没开始，
     * 于是「刚过去那一夜」永远查到一个空窗口。 */
    var h = now.getHours() + now.getMinutes() / 60;
    var anchor = h >= p.nightStartHour ? 0 : -1;
    var out = [];
    for (var i = 0; i < (count || 7); i++) {
      out.push(stamp(new Date(now.getFullYear(), now.getMonth(), now.getDate() + anchor - i)));
    }
    return out;
  }

  /* ───────────────────────── 读 ───────────────────────── */

  function findEvent(id) {
    if (!id || !S()) return null;
    var list = S().allEvents ? S().allEvents() : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /** 某一夜里发生的事，最新在前。时间轴和「今夜记录」都读它。 */
  function nightEvents(nightKey) {
    if (!S() || !nightKey) return [];
    var w = windowOf(nightKey);
    return S().queryEvents({ from: w.start, to: w.end });
  }

  /**
   * 这一夜的进食，按发生时刻升序，转成夜宵页要的形状。
   *
   * 形状转换一律走 feed.intakesIn，不在这里另写一遍筛选——那边已经是
   * 「kind:sample + 时间窗 + kcal/caffeineMg 字段」的唯一口径。这里只多带
   * 一个 id 回去，供撤一笔用（feed.intakesIn 故意不认 id，它是纯取数层）。
   *
   * 热量字段两种写法都认：新写盘用 extra.value（和卡路里工具同口径），
   * 老记录可能是 extra.energyKcal / extra.kcal，由 feed.kcalOf 兜底。
   */
  function intakesOf(nightKey) {
    if (!S() || !App.Models || !App.Models.feed || !nightKey) return [];
    var w = windowOf(nightKey);
    var all = nightEvents(nightKey);
    var rows = App.Models.feed.intakesIn(all, w.start, w.end);
    var used = {};
    return rows.map(function (r) {
      var iso = r.at.toISOString(), id = null;
      for (var i = 0; i < all.length; i++) {
        if (!used[all[i].id] && all[i].startedAt === iso) { id = all[i].id; used[id] = true; break; }
      }
      return {
        id: id,
        at: r.at,
        title: r.title,
        kcal: r.kcal,
        caffeineMg: r.caffeineMg
      };
    });
  }

  /** 最近一次清醒度自查。 */
  function lastAlertness() {
    if (!S()) return null;
    var list = S().queryEvents({ kind: 'alertness' });
    return list.length ? list[0] : null;
  }

  /**
   * 这一夜的清醒度自查，按时刻升序，转成页面要的形状。
   *
   * 形状转换在这里做，页面不碰事件结构。归夜跟 napsOf 同一个坑：白天记的那次
   * startedAt 落在 22:00–07:00 窗口外，nightKeyOf 直接给 null，按窗口查永远查不到。
   * 所以新记录写 extra.nightKey（见 writeAlertness），老记录退回按时刻算。
   */
  function alertnessOf(nightKey) {
    if (!S() || !nightKey) return [];
    var all = S().queryEvents({ kind: 'alertness' });
    var rows = [];
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (!e.extra) continue;
      var key = e.extra.nightKey || nightKeyOf(e.startedAt);
      if (key !== nightKey) continue;
      rows.push({ id: e.id, at: e.startedAt, level: Number(e.extra.level) || 0 });
    }
    rows.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });
    return rows;
  }

  /**
   * 决策口径：同一夜出现过的自评里，取最低档作为风险依据。
   *
   * 用户后来补填更高档，可以保留为原始事件，但不能抹掉此前已经出现的
   * 低自评警报；同一分钟内的改写仍由 writeAlertness 覆盖原事件，用于纠正
   * 刚记错的一次输入。若本夜尚无自评，才沿用此前最近一条。
   */
  function alertnessForDecision(nightKey, to) {
    if (!S()) return null;
    var opts = { kind: 'alertness' };
    if (to) opts.to = to;
    var list = S().queryEvents(opts) || [];
    var same = [];
    var fallback = null;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !e.extra) continue;
      var level = Number(e.extra.level);
      if (!(level >= 1 && level <= 5)) continue;
      if (!fallback) fallback = e;
      var key = e.extra.nightKey || nightKeyOf(e.startedAt);
      if (key === nightKey) same.push({ event: e, level: level });
    }
    if (!same.length) {
      if (!fallback) return null;
      return {
        event: fallback,
        level: Number(fallback.extra.level),
        ratingCount: 1,
        lowestLocked: false,
        priorNightFallback: true
      };
    }
    same.sort(function (a, b) {
      return new Date(a.event.startedAt).getTime() - new Date(b.event.startedAt).getTime();
    });
    var lowest = same[0];
    for (var j = 1; j < same.length; j++) {
      if (same[j].level < lowest.level) lowest = same[j];
    }
    return {
      event: lowest.event,
      level: lowest.level,
      ratingCount: same.length,
      lowestLocked: same.length > 1 && same.some(function (x) { return x.level > lowest.level; }),
      priorNightFallback: false
    };
  }

  /** 最近几夜各记了几次、首末各是几档。没有记录的夜 count 为 0，不是缺字段。 */
  function alertnessRecent(count) {
    if (!S()) return [];
    var keys = recentNightKeys(count || 5);
    var out = [];
    for (var i = 0; i < keys.length; i++) {
      var list = alertnessOf(keys[i]);
      out.push({
        nightKey: keys[i],
        count: list.length,
        first: list.length ? list[0] : null,
        last: list.length ? list[list.length - 1] : null
      });
    }
    return out;
  }

  /** 还没完成的那条补觉计划（最近的）。 */
  function pendingNap() {
    if (!S()) return null;
    var list = S().queryEvents({ kind: 'napPlan' });
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!(e.extra && e.extra.doneEventId)) return e;
    }
    return null;
  }

  /** 这一夜收尾了没有。 */
  function nightReviewOf(nightKey) {
    if (!S() || !nightKey) return null;
    var list = S().queryEvents({ kind: 'nightReview' });
    for (var i = 0; i < list.length; i++) {
      if (list[i].extra && list[i].extra.nightKey === nightKey) return list[i];
    }
    return null;
  }

  /* ───────────────────────── 写 ───────────────────────── */

  /**
   * 记一次清醒度自查。1–5 档，没有时长。
   * 用 extra.level 而不是 extra.value：后者会触发 insertEvent 的量程校验，
   * 挂在睡眠工具下 1–5 会被当成 1–5 小时拦掉。
   *
   * 写 extra.nightKey 的原因同 planNap：白天记的那次不在夜的窗口里，
   * nightKeyOf 给 null，之后按夜查就永远查不到。
   * 同一分钟已经记过则改写那一条——反复点几下不该在曲线上变成一排点。
   */
  function writeAlertness(level, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    var v = Math.round(Number(level));
    if (!(v >= 1 && v <= 5)) throw new Error('清醒度是 1–5 档');
    var at = opts.at ? parse(opts.at) : new Date();
    var nk = opts.nightKey || nightKeyOf(at) || recentNightKeys(1)[0];
    var extra = { level: v };
    if (nk) extra.nightKey = nk;

    var list = S().queryEvents({ kind: 'alertness' });
    for (var i = 0; i < list.length; i++) {
      var old = list[i];
      if (Math.abs(new Date(old.startedAt).getTime() - at.getTime()) < 60000) {
        S().updateEvent(old.id, {
          title: '清醒度 ' + v + '/5',
          extra: Object.assign({}, old.extra, extra),
          startedAt: at.toISOString()
        });
        return findEvent(old.id) || old;
      }
    }

    return S().addEvent({
      code: opts.code || CODE_BODY,
      kind: 'alertness',
      toolId: null,
      durationS: 0,
      title: '清醒度 ' + v + '/5',
      extra: extra,
      startedAt: at.toISOString()
    });
  }

  /**
   * 记这一夜的入睡三段：几点上床、几点真正闭眼、几点醒、几点离床。
   *
   * 为什么不并进 closeNight：收尾是「这一夜结束了，写句感想」，而入睡时刻是
   * 可以事后补、也可以改的事实，两者发生的时间也不同——人是早上补昨晚几点睡的。
   *
   * 写进的是睡眠工具的事件（toolId = 睡眠工具），因为 sleep.js 的 compute() 正是
   * 从这几个字段算 TIB / SOL / WASO / 效率和睡眠中点。这里刻意不自己算小时数：
   * 时长口径只留 compute 一处，两边各算一遍迟早会打架。
   *
   * 但 compute 有个前提——它只在 latencyMin 与 wasoMin 都有值时才会由时刻推导时长，
   * 否则 hours 是 null，整条记录会被 eventEntry 当成「没有时长」丢掉。所以缺拆分项
   * 时补一个 value（闭眼到起床），保证这条记录一定进得了统计。
   */
  function writeSleepTimes(times, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    var tool = sleepTool();
    if (!tool) throw new Error('还没有睡眠这台工具');

    times = times || {};
    var bed = times.bedAt ? parse(times.bedAt) : null;
    var attempt = times.attemptAt ? parse(times.attemptAt) : bed;
    var wake = times.wakeAt ? parse(times.wakeAt) : null;
    var out = times.outOfBedAt ? parse(times.outOfBedAt) : wake;
    if (!bed) throw new Error('至少要给上床时间');
    if (!wake) throw new Error('至少要给醒来时间');
    if (out.getTime() <= bed.getTime()) throw new Error('醒来时间要晚于上床时间');
    if (attempt.getTime() < bed.getTime()) throw new Error('闭眼时刻不能早于上床');
    if (attempt.getTime() > out.getTime()) throw new Error('闭眼时刻不能晚于起床');

    var key = opts.nightKey || nightKeyOf(bed);
    if (!key) throw new Error('这个上床时间算不出属于哪一夜');

    var extra = {
      nightKey: key,
      bedAt: bed.toISOString(),
      attemptAt: attempt.toISOString(),
      wakeAt: wake.toISOString(),
      outOfBedAt: out.toISOString()
    };
    if (times.latencyMin != null) extra.latencyMin = Math.max(0, Math.round(Number(times.latencyMin)) || 0);
    if (times.wasoMin != null) extra.wasoMin = Math.max(0, Math.round(Number(times.wasoMin)) || 0);
    if (times.awakenings != null) extra.awakenings = Math.max(0, Math.round(Number(times.awakenings)) || 0);
    /* 手表给的实睡：单独存一份精确到分钟的数。
     * 不能只靠 hours（一位小数）还原——6h50 会变成 6.8h，回头显示成 6h48，
     * 同一条记录的头和数对不上，用户第一眼就会怀疑哪个是真的。 */
    if (times.tstMin != null) extra.tstMin = Math.max(0, Math.round(Number(times.tstMin)) || 0);
    if (times.quality != null) extra.quality = Math.round(Number(times.quality));
    if (times.restedness != null) extra.restedness = Math.round(Number(times.restedness));

    /* 时长：给了就直接用；拆分项齐全就交给 compute 推；否则用闭眼到起床兜底。 */
    var hasSplit = extra.latencyMin != null && extra.wasoMin != null;
    var hours = times.hours != null
      ? round1(times.hours)
      : (hasSplit ? null : round1((out.getTime() - attempt.getTime()) / 3600000));
    if (hours != null) extra.value = hours;

    /* 标题必须和统计用同一个口径。有 SOL/WASO 时，compute 算的是
     * 「在床 − 入睡潜伏 − 夜醒」，标题就不能拿「闭眼到起床」去写——
     * 否则同一条记录的头和数字对不上，用户第一眼就会怀疑哪个是真的。 */
    var titleHours = hours;
    if (titleHours == null) {
      var tibMin = Math.round((out.getTime() - bed.getTime()) / 60000);
      titleHours = round1(Math.max(0, tibMin - extra.latencyMin - extra.wasoMin) / 60);
    }
    var title = '睡眠 ' + titleHours + 'h';

    var existing = null;
    var list = S().toolEvents(tool.id) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      /* 同一夜可能挂着两类记录：补觉（带 planEventId）和只记了小时数的快捷记录。
       * 它们都不是「主睡」，不能被这条入睡时段覆盖掉——补觉是另一笔账，
       * 而且 sleep.js 的 selectPrimary 本来就会优先选有完整作息的那条。 */
      if (e.extra && e.extra.planEventId) continue;
      if (!(e.extra && e.extra.bedAt)) continue;
      var k = e.extra.nightKey || (e.startedAt ? nightKeyOf(parse(e.startedAt)) : null);
      if (k === key) { existing = e; break; }
    }

    if (existing) {
      /* 同一夜再记一次是修正，不是又睡了一觉。合并而不是新增，否则统计会重复。 */
      var merged = Object.assign({}, existing.extra || {}, extra);
      return S().updateEvent(existing.id, { title: title, note: opts.note != null ? String(opts.note) : existing.note, extra: merged });
    }
    return S().addEvent({
      code: opts.code || CODE_BODY,
      kind: 'sample',
      toolId: tool.id,
      durationS: 0,
      title: title,
      note: opts.note != null ? String(opts.note) : '',
      startedAt: bed.toISOString(),
      extra: extra
    });
  }

  /**
   * 记一笔夜宵。写的是普通饮食事件（kind:sample），和白天吃的东西同一本账，
   * 所以热量会一起进卡路里统计——这是有意的，不是漏了隔离。
   *
   * 热量写进 extra.value（卡路里工具的口径），同时写 extra.name 和
   * caffeineMg；feed.intakesIn 认得这几样，页面残留曲线读到的就是它。
   * 咖啡因没有就留空不写，不用 0 顶——0 mg 和「没记」在口径上不同。
   *
   * 归属「身体」（CODE_BODY），不跟 lastCode 漂移到别的板块。
   */
  function writeIntake(entry, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    entry = entry || {};
    var kcal = Math.round(Number(entry.kcal));
    if (!(kcal > 0 && kcal <= 9000)) throw new Error('热量要在 1–9000 kcal 之间');
    var title = String(entry.title || '').trim().slice(0, 80);
    if (!title) throw new Error('先写吃了什么');
    var at = entry.at ? parse(entry.at) : new Date();

    /* energyKcal 是 feed.kcalOf 的第一优先字段，value 给卡路里统计口径，
       两份都在写入时算好存快照，读取层不再重算。 */
    var extra = { value: kcal, energyKcal: kcal, unit: 'kcal', name: title, meal: 'snack', source: 'nightFeed' };
    if (entry.caffeineMg != null && entry.caffeineMg !== '') {
      var mg = Math.round(Number(entry.caffeineMg) * 10) / 10;
      if (!(mg >= 0 && mg <= 1000)) throw new Error('咖啡因要在 0–1000 mg 之间');
      if (mg > 0) extra.caffeineMg = mg;
    }
    var nk = opts.nightKey || nightKeyOf(at);
    if (nk) extra.nightKey = nk;

    return S().addEvent({
      code: opts.code || CODE_BODY,
      kind: 'sample',
      toolId: null,
      durationS: 0,
      title: title,
      note: '',
      startedAt: at.toISOString(),
      extra: extra
    });
  }

  /** 撤掉一笔夜宵。只删显式传进来的那一条，不按名字批量删。 */
  function removeIntake(eventId) {
    if (!S() || !eventId) return false;
    var e = findEvent(eventId);
    if (!e || e.kind !== 'sample') return false;
    S().removeEvent(eventId);
    return true;
  }

  /**
   * 排一次补觉。targetAt 是打算躺下的时刻，minutes 是打算睡多久。
   * 这是「计划」，不是「已经睡了」——所以不写 sleep 事件，也不进睡眠统计。
   *
   * extra.nightKey 是补觉的归夜：补觉可能发生在白天（下午补），那一刻
   * nightKeyOf 返回 null，白天的补觉就归到「刚过去那一夜」——它是为昨夜
   * 欠下的债补的。没有这一笔，页面按窗口查就永远查不到白天的补觉。
   */
  function planNap(targetAt, minutes, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    var min = Math.round(Number(minutes));
    if (!(min > 0 && min <= 480)) throw new Error('补觉时长要在 1–480 分钟之间');
    var at = parse(targetAt);
    var ends = new Date(at.getTime() + min * 60000);
    var nk = nightKeyOf(at) || recentNightKeys(1)[0] || null;
    return S().addEvent({
      code: opts.code || CODE_BODY,
      kind: 'napPlan',
      toolId: null,
      durationS: 0,
      title: '补觉 ' + min + ' 分钟',
      extra: {
        targetAt: at.toISOString(),
        minutes: min,
        endsAt: ends.toISOString(),
        nightKey: nk
      },
      startedAt: opts.at ? parse(opts.at).toISOString() : new Date().toISOString()
    });
  }

  /**
   * 补觉真的睡了。写一条正常的睡眠读数（kind: 'sample'，和睡眠工具的记录同款）。
   *
   * 它带 extra.nap = true，sleep.js 归夜时会把这类读数排除掉：
   * 补觉记的是「补的觉」，不是那一夜的睡眠。混进去的话，一夜没记入睡三段时
   * 20 分钟就成了整夜，欠账凭空少一大截。
   *
   * 关联用 extra.planEventId，不用 refId：refId 只接受 entity，
   * 指向事件会在 insertEvent 里抛「关联对象不存在」。
   *
   * opts.actualMinutes 是真正睡了多久。不传就沿用计划分钟——那是旧行为，
   * 只在没有任何实际读数时才该发生，页面上必须逼用户填。
   */
  function completeNap(planEventId, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    var plan = findEvent(planEventId);
    if (!plan || plan.kind !== 'napPlan') throw new Error('这条补觉计划不存在');
    if (plan.extra && plan.extra.doneEventId) throw new Error('这条补觉已经记过了');
    var planMin = Number(plan.extra && plan.extra.minutes) || 0;
    if (!(planMin > 0)) throw new Error('这条计划没有时长，无法完成');

    var actual = opts.actualMinutes == null ? planMin : Math.round(Number(opts.actualMinutes));
    if (!isFinite(actual) || actual < 0 || actual > 480) throw new Error('实际时长要在 0–480 分钟之间');

    var st = sleepTool();
    var startedAt = (plan.extra && plan.extra.targetAt) || new Date().toISOString();
    var extra = {
      value: round1(actual / 60),
      planEventId: plan.id,
      nap: true,
      plannedMinutes: planMin,
      actualMinutes: actual
    };
    var nk = (plan.extra && plan.extra.nightKey) || nightKeyOf(startedAt);
    if (nk) extra.nightKey = nk;

    var ev = S().addEvent({
      code: plan.code || CODE_BODY,
      kind: 'sample',
      toolId: st ? st.id : null,
      durationS: 0,
      title: '补觉 ' + actual + ' 分钟',
      extra: extra,
      startedAt: startedAt
    });
    S().updateEvent(plan.id, {
      extra: Object.assign({}, plan.extra, { doneEventId: ev.id, doneAt: new Date().toISOString() })
    });
    return ev;
  }

  /**
   * 这一夜的补觉，按躺下时刻升序，转成页面要的形状。
   *
   * 形状转换在这里做，页面不碰事件结构、也不自己判断「打没打卡」。
   *
   * 为什么不按夜的窗口查（nightEvents）：补觉可能发生在白天，下午那一条的
   * startedAt 根本不在 22:00–07:00 的窗口里，按窗口查就会把它漏掉。
   * 所以这里查全部 napPlan，再按归夜过滤——归夜优先认 extra.nightKey
   * （cap 住白天那一条），老记录没有这个字段就退回按 targetAt 算。
   */
  function napsOf(nightKey) {
    if (!S() || !nightKey) return [];
    var all = S().queryEvents({ kind: 'napPlan' });
    var rows = [];
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (!e.extra || !e.extra.targetAt) continue;
      var key = e.extra.nightKey || nightKeyOf(e.extra.targetAt);
      if (key !== nightKey) continue;
      rows.push(e);
    }
    rows.sort(function (a, b) {
      return String(a.extra.targetAt).localeCompare(String(b.extra.targetAt));
    });
    return rows.map(function (e) {
      var ex = e.extra;
      var doneEv = ex.doneEventId ? findEvent(ex.doneEventId) : null;
      var actual = doneEv && doneEv.extra ? Number(doneEv.extra.actualMinutes) : null;
      if (!(actual >= 0)) actual = null;
      return {
        id: e.id,
        at: ex.targetAt,
        minutes: Number(ex.minutes) || 0,
        endsAt: ex.endsAt || null,
        done: !!ex.doneEventId,
        doneEventId: ex.doneEventId || null,
        actualMinutes: actual
      };
    });
  }

  /**
   * 最近几夜各自补了多少。没补过的夜是 null，不是 0——「没补」和「补了 0 分钟」
   * 不是一回事，图上一个空着、一个写 0，读起来完全不同。
   */
  function napRecent(count) {
    var keys = recentNightKeys(count || 3);
    return keys.map(function (k) {
      var list = napsOf(k);
      var sum = 0, any = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i].actualMinutes != null) { sum += list[i].actualMinutes; any = true; }
      }
      /* 有计划但没有实际读数（旧记录、或还没打卡）→ 不知道，给 null。 */
      return { key: k, minutes: any ? sum : null, planned: list.length ? true : false };
    });
  }

  /**
   * 收掉这一夜，写一句收尾。
   *
   * dawnAt 在这里算好存下来是「快照」：以后改 dawnHour 不会篡改历史记录。
   * 收尾不封档——封档由 ensureLedger 按日切点做，两件事不能混。
   */
  function closeNight(note, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    var now = new Date();
    /* 白天收尾是「补收昨夜」，不能拿今天当 key——那会给一个还没到的夜写收尾。
     * 调用方（今夜页）白天传 collect().key，也就是刚过去那一夜。 */
    var key = opts.nightKey || nightKeyOf(now) || stamp(now);
    if (nightKeyOf(now) == null && !opts.nightKey) {
      throw new Error('现在是白天，今夜页收的是刚过去那一夜，需要指定 nightKey');
    }
    if (nightReviewOf(key)) throw new Error('这一夜已经收过了');
    var w = windowOf(key);
    return S().addEvent({
      code: opts.code || CODE_BODY,
      kind: 'nightReview',
      toolId: null,
      durationS: 0,
      title: '收尾',
      note: String(note || '').trim(),
      extra: {
        nightKey: key,
        dawnAt: w.end.toISOString(),
        debtBefore: opts.debtBefore == null ? null : round1(opts.debtBefore)
      },
      startedAt: now.toISOString()
    });
  }

  /**
   * 次日代价：这一夜之后的那一天，人被拖成了什么样。
   *
   * 为什么单独记：睡眠账算「欠了多少」，这个记「欠了之后出了什么事」。债是连续的、
   * 能还的；代价是一次性的、会留在记忆里的。分开记，才看得出「欠 4 小时」和
   * 「欠 4 小时且把报表写错了」不是同一件事。
   *
   * 只留四个字段，多了没人填：
   *   drowsy   1–5，和清醒度同一把尺子，可以对账
   *   mistake  今天有没有因为困而出错
   *   napMin   白天补了多久，能直接和 nap.js 的建议比
   *   note     自由备注
   *
   * 归属：白天记的时候归「刚过去那一夜」，夜里记的时候归「当前这一夜」——
   * 用的是 recentNightKeys 的锚点，和「补收这一夜」同一套判断。
   */
  function writeDayCost(input, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    input = input || {};

    var key = opts.nightKey || (recentNightKeys(1)[0] || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error('算不出这是哪一夜的代价');

    var drowsy = null;
    if (input.drowsy != null && input.drowsy !== '') {
      drowsy = Math.round(Number(input.drowsy));
      if (!(drowsy >= 1 && drowsy <= 5)) throw new Error('困倦程度是 1–5 档');
    }
    var napMin = (input.napMin == null || input.napMin === '') ? 0 : Math.round(Number(input.napMin));
    if (!(napMin >= 0 && napMin <= 1440)) throw new Error('补觉时长要在 0–1440 分钟之间');
    var mistake = (input.mistake === true || input.mistake === 1 || input.mistake === '1') ? 1 : 0;
    var note = String(input.note == null ? '' : input.note).trim().slice(0, 200);

    var extra = { nightKey: key, drowsy: drowsy, mistake: mistake, napMin: napMin, note: note };
    var title = dayCostTitle(extra);

    /* 同一夜写两次是修正，不是两份代价。 */
    var list = S().queryEvents({ kind: 'dayCost' });
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.extra && e.extra.nightKey === key) {
        return S().updateEvent(e.id, { title: title, extra: Object.assign({}, e.extra, extra) });
      }
    }
    return S().addEvent({
      code: opts.code || CODE_BODY,
      kind: 'dayCost',
      toolId: null,
      durationS: 0,
      title: title,
      note: '',
      startedAt: new Date().toISOString(),
      extra: extra
    });
  }

  function dayCostTitle(c) {
    var bits = [];
    if (c.drowsy != null) bits.push('困 ' + c.drowsy + '/5');
    if (c.mistake) bits.push('出过错');
    if (c.napMin > 0) bits.push('补觉 ' + c.napMin + ' 分钟');
    return '次日代价' + (bits.length ? ' · ' + bits.join(' · ') : '');
  }

  /** 某一夜的次日代价。没有就是 null，不返回一个全是默认值的空壳。 */
  function dayCostOf(nightKey) {
    if (!S() || !nightKey) return null;
    var list = S().queryEvents({ kind: 'dayCost' });
    for (var i = 0; i < list.length; i++) {
      if (list[i].extra && list[i].extra.nightKey === nightKey) return list[i];
    }
    return null;
  }

  /* ───────────────────── 明天安排与判断输入 ───────────────────── */

  var PLAN_PREP = { important: 70, normal: 40 };

  /** 同一夜的「明天第一件事」只留一条；修改是覆盖，不堆积历史。 */
  function writeNightPlan(input, opts) {
    opts = opts || {};
    if (!S()) throw new Error('数据层还没准备好');
    input = input || {};
    var firstAt = parse(input.firstAt);
    if (firstAt.getTime() <= Date.now()) throw new Error('明天第一件事要晚于现在');
    var key = opts.nightKey || nightKeyOf(new Date()) || recentNightKeys(1)[0];
    if (!key) throw new Error('算不出这是哪一夜的安排');
    var important = input.important === true;
    var what = String(input.what || '').trim().slice(0, 16);
    var extra = {
      nightKey: key, firstAt: firstAt.toISOString(), what: what,
      important: important, prepMinutes: PLAN_PREP[important ? 'important' : 'normal']
    };
    var list = S().queryEvents({ kind: 'nightPlan' });
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.extra && e.extra.nightKey === key) {
        return S().updateEvent(e.id, { title: '明日安排 · ' + (what || '未填写'), extra: extra });
      }
    }
    return S().addEvent({
      code: CODE_BODY, kind: 'nightPlan', toolId: null, durationS: 0,
      title: '明日安排 · ' + (what || '未填写'), note: '', startedAt: new Date().toISOString(), extra: extra
    });
  }

  function nightPlanOf(nightKey) {
    if (!S() || !nightKey) return null;
    var list = S().queryEvents({ kind: 'nightPlan' });
    for (var i = 0; i < list.length; i++) {
      if (list[i].extra && list[i].extra.nightKey === nightKey) return list[i];
    }
    return null;
  }

  /**
   * 今夜判断的唯一取数入口。首页、工具箱、判断页都调它，
   * 再交给 App.Models.forecast.judge；任何一侧都不自己写判断阈值。
   */
  function judgeInput(options) {
    options = options || {};
    var d = App.Night && App.Night.data;
    if (!d) return null;
    var now = new Date();
    var live = !!nightKeyOf(now);
    var upcoming = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' +
      ('0' + now.getDate()).slice(-2);
    var planning = !!options.planning && !live;
    var key = live ? nightKeyOf(now) : (planning ? upcoming : recentNightKeys(1)[0]);
    if (planning) live = true;
    var win = key ? windowOf(key) : null;
    var debt = rollingDebt({ days: 14 });
    var tool = sleepTool();
    var summary = tool && App.Sleep && App.Sleep.summarize ? App.Sleep.summarize(tool, { days: 14 }) : null;
    var nights = (summary && summary.nights) || [];
    var segments = [];
    for (var i = 0; i < nights.length; i++) {
      var m = nights[i] && nights[i].metrics;
      if (!m) continue;
      var bed = m.bedAt ? new Date(m.bedAt) : null;
      var wake = m.outOfBedAt ? new Date(m.outOfBedAt) : (m.wakeAt ? new Date(m.wakeAt) : null);
      if (bed && wake && !isNaN(bed.getTime()) && !isNaN(wake.getTime()) && wake > bed && wake <= now) {
        segments.push({ sleepAt: bed, wakeAt: wake });
      }
    }
    var selfDecision = alertnessForDecision(key, now);
    /* 咖啡因跨夜影响：不按 22–07 窗口截断，回看至少 36 小时。
       17:23 的咖啡与 02:00 的咖啡都进入今晚推演；原始发生时间不改。 */
    var fromCaffeine = App.Models && App.Models.feed && App.Models.feed.caffeineFrom
      ? App.Models.feed.caffeineFrom(now, { windowHours: 36 }) : new Date(now.getTime() - 36 * 3600000);
    var caffeineEvents = S() && S().queryEvents ? S().queryEvents({ from: fromCaffeine, to: now }) : [];
    var doses = App.Models && App.Models.feed && App.Models.feed.dosesFrom
      ? App.Models.feed.dosesFrom(caffeineEvents, { from: fromCaffeine, to: now }) : [];
    var goal = tool && App.Sleep && App.Sleep.goal ? (App.Sleep.goal(tool) || {}).value : 0;
    return {
      now: now, atDawn: win ? win.end : null, live: live, key: key, win: win,
      nights: nights, segments: segments, shift: App.Baseline && App.Baseline.chronotypeShift ? App.Baseline.chronotypeShift().value : 0,
      alertnessSelf: selfDecision ? selfDecision.level : null,
      alertnessAt: selfDecision ? selfDecision.event.startedAt : null,
      alertnessRatingCount: selfDecision ? selfDecision.ratingCount : 0,
      alertnessLowestLocked: selfDecision ? !!selfDecision.lowestLocked : false,
      alertnessPriorNightFallback: selfDecision ? !!selfDecision.priorNightFallback : false,
      caffeineDoses: doses, goal: goal, debt: debt.nights && debt.nights.length ? debt : null,
      review: key ? nightReviewOf(key) : null, plan: key ? nightPlanOf(key) : null
    };
  }

  /* ───────────────────────── 汇总 ───────────────────────── */

  /**
   * 滚动未清偿睡眠债。
   *
   * 口径：从最近一夜往前逐夜累加缺口，遇到「睡够了」的夜就清零并停下。
   * 与 sleep.js 的 debtHours 不同，那个是区间累计，睡够的夜不会抵消之前的欠。
   * 两种口径都保留，这里只给今夜页用。
   */
  function rollingDebt(opts) {
    opts = opts || {};
    var empty = { hours: 0, nights: [], clearedAt: null, goal: 0 };
    if (!S() || !App.Sleep) return empty;
    if (!App.Models || !App.Models.debt) return empty;
    var tool = sleepTool();
    if (!tool) return empty;
    var goal = (App.Sleep.goal(tool) || {}).value || 0;
    if (!(goal > 0)) return empty;

    var sum = App.Sleep.summarize(tool, { days: opts.days || 14 });
    /* 累加口径交给 js/models/debt.js 的 rolling，这里只负责取数。
     * 这二十行原本是它的第二份实现；两份一模一样的时候是重复，
     * 改一处忘一处的时候就是对不上账。 */
    return App.Models.debt.rolling({
      nights: (sum && sum.nights) || [],
      goal: goal,
      window: opts.days || 14
    });
  }

  /**
   * 本夜在最近几夜里排第几。
   *
   * 只数「有记录」的夜，不奖励连续——熬夜不该被累积成可以刷的数字。
   * index 从 1 开始；今夜还没落任何事件时 index 是 0，调用方据此决定显不显示。
   */
  function nightIndex(days) {
    var span = days || 7;
    var keys = recentNightKeys(span);
    if (!S()) return { count: 0, index: 0, keys: [] };
    var oldest = windowOf(keys[keys.length - 1]).start;
    var list = S().queryEvents({ from: oldest, to: new Date() });
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var k = nightKeyOf(list[i].startedAt);
      if (k) seen[k] = true;
    }
    var withData = keys.filter(function (k) { return seen[k]; });
    var cur = nightKeyOf(new Date());
    var at = withData.indexOf(cur);
    return {
      count: withData.length,
      index: at >= 0 ? at + 1 : 0,
      keys: withData
    };
  }

  App.Night = App.Night || {};
  App.Night.data = {
    CODE_BODY: CODE_BODY,
    nightKeyOf: nightKeyOf,
    windowOf: windowOf,
    recentNightKeys: recentNightKeys,
    nightEvents: nightEvents,
    intakesOf: intakesOf,
    writeIntake: writeIntake,
    removeIntake: removeIntake,
    lastAlertness: lastAlertness,
    alertnessForDecision: alertnessForDecision,
    alertnessOf: alertnessOf,
    alertnessRecent: alertnessRecent,
    pendingNap: pendingNap,
    nightReviewOf: nightReviewOf,
    findEvent: findEvent,
    writeAlertness: writeAlertness,
    writeSleepTimes: writeSleepTimes,
    writeDayCost: writeDayCost,
    dayCostOf: dayCostOf,
    PLAN_PREP: PLAN_PREP,
    writeNightPlan: writeNightPlan,
    nightPlanOf: nightPlanOf,
    judgeInput: judgeInput,
    planNap: planNap,
    completeNap: completeNap,
    napsOf: napsOf,
    napRecent: napRecent,
    closeNight: closeNight,
    rollingDebt: rollingDebt,
    nightIndex: nightIndex
  };
})(window);
