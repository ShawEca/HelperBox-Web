/**
 * lunar-birthday.js —— 农历生日的唯一换算入口。
 *
 * 依赖 vendor/lunar.js（6tail/lunar-javascript，MIT License）。
 * 只做日期换算，不碰存储和视图；people.js 调这里，calendar 逻辑不散落。
 */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  function LunarC() { return global.Lunar; }
  function SolarC() { return global.Solar; }
  function available() { return !!(LunarC() && SolarC()); }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function midnight(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function isValid(y, m, d, leap) {
    if (!available()) return false;
    if (!y || !m || !d) return false;
    if (y < 1900 || y > 2100) return false;
    if (m < 1 || m > 12 || d < 1 || d > 30) return false;
    try {
      var lunar = LunarC().fromYmd(y, leap ? -m : m, d);
      return lunar.getYear() === y && Math.abs(lunar.getMonth()) === m && lunar.getDay() === d;
    } catch (e) {
      return false;
    }
  }

  /** 农历 → 公历 'YYYY-MM-DD'；不存在返回 null */
  function toSolar(y, m, d, leap) {
    if (!isValid(y, m, d, leap)) return null;
    var solar = LunarC().fromYmd(y, leap ? -m : m, d).getSolar();
    return solar.getYear() + '-' + pad(solar.getMonth()) + '-' + pad(solar.getDay());
  }

  /** '农历四月十八' / '农历闰四月初一' */
  function label(lb) {
    if (!lb || !available()) return '';
    var dayName = '';
    try {
      dayName = LunarC().fromYmd(lb.y, lb.leap ? -lb.m : lb.m, lb.d).getDayInChinese();
    } catch (e) {
      dayName = lb.d + '日';
    }
    var names = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
    return '农历' + (lb.leap ? '闰' : '') + names[lb.m - 1] + '月' + dayName;
  }

  /** 农历生日下一次对应的公历日期（本地零点）；闰月年份没有该闰月时按同名普通月 */
  function nextLunar(lb, today) {
    if (!available() || !lb) return null;
    var base = midnight(today || new Date());
    var lunarYear = SolarC().fromDate(base).getLunar().getYear();
    for (var i = 0; i < 3; i++) {
      var y = lunarYear + i;
      var lunar = null;
      try { lunar = LunarC().fromYmd(y, lb.leap ? -lb.m : lb.m, lb.d); } catch (e) { lunar = null; }
      if (!lunar || lunar.getDay() !== lb.d || Math.abs(lunar.getMonth()) !== lb.m) {
        try { lunar = LunarC().fromYmd(y, lb.m, lb.d); } catch (e2) { lunar = null; }
      }
      /* 该农历月没有三十：退到廿九 */
      if (!lunar || lunar.getDay() !== lb.d) {
        try { lunar = LunarC().fromYmd(y, lb.leap ? -lb.m : lb.m, Math.min(lb.d, 29)); } catch (e3) { lunar = null; }
      }
      if (!lunar) continue;
      var s = lunar.getSolar();
      var date = new Date(s.getYear(), s.getMonth() - 1, s.getDay());
      if (date.getTime() >= base.getTime()) return date;
    }
    return null;
  }

  function solarInYear(y, m, d) {
    var t = new Date(y, m - 1, d);
    if (t.getMonth() !== m - 1) return new Date(y, 2, 1); /* 2/29 平年按 3/1 */
    return t;
  }

  /** 公历生日下一次对应日期（本地零点） */
  function nextSolar(birthday, today) {
    if (!birthday) return null;
    var p = String(birthday).split('-');
    if (p.length !== 3) return null;
    var m = parseInt(p[1], 10);
    var d = parseInt(p[2], 10);
    if (!m || !d) return null;
    var base = midnight(today || new Date());
    var y = base.getFullYear();
    var t = solarInYear(y, m, d);
    if (t.getTime() < base.getTime()) t = solarInYear(y + 1, m, d);
    return t;
  }

  /** 统一入口：按 meta.birthdayLunar 决定走农历还是公历 */
  function nextOccurrence(meta, today) {
    if (!meta) return null;
    if (meta.birthdayLunar && meta.lunarBirthday) return nextLunar(meta.lunarBirthday, today);
    return nextSolar(meta.birthday, today);
  }

  App.LunarBirthday = {
    available: available,
    isValid: isValid,
    toSolar: toSolar,
    label: label,
    nextOccurrence: nextOccurrence,
    nextSolar: nextSolar,
    nextLunar: nextLunar
  };
})(window);
