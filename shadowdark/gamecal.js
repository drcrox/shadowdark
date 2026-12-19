/*
 * gamecal.js: in-world calendar for the Western Reaches site.
 * No dependencies. Works in a browser (window.GameCal) or Node (require).
 *
 * Model
 *   One real week = one game week (10 days). Time only moves at the end of
 *   the real week, so the site only ever needs the game WEEK.
 *   Real week n = Monday through Sunday; it advances at midnight Sunday
 *   night, matching the site's calendar. Session 1 starts on the Monday of
 *   the start date (any date works; it is moved back to its Monday).
 *   Year = 52 game weeks (520 days), starting on the Monday nearest 1 January.
 *   Each quarter block is 13 weeks: month, month, month, then one festival week
 *   (Awakening after March, Midnight Sun after June, Harvest after September,
 *   Long Dark after December, which closes the year). Festival days belong to no month.
 *
 * Settings the GM controls (store in wm_state, not in code):
 *   start: 'YYYY-MM-DD', a real date in the week that begins week 1 (DB.gamecal.start)
 */
(function (root) {
  'use strict';

  var NAMES = {
    month: ['January','February','March','April','May','June','July','August','September','October','November','December'],
    season: ['Spring','Summer','Fall','Winter'],
    festival: ['Awakening','Midnight Sun','Harvest','Long Dark'] // after Mar, Jun, Sep, Dec
  };

  var DAY = 86400000;

  function parseDate(s) {            // 'YYYY-MM-DD' -> UTC midnight ms
    var p = String(s).split('-').map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2]);
  }
  function fmt(ms) {                 // ms -> 'Fri 18 Dec 2026'
    return new Date(ms).toLocaleDateString('en-GB',
      { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function mondayOf(ms) {            // back to the Monday of that week (UTC ms)
    return ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
  }

  // Week number for a real date. Week = Mon..Sun starting on that week's Monday.
  // Returns 0 or less for dates before the campaign's first week.
  function sessionOf(date, startDate) {
    var d = typeof date === 'string' ? parseDate(date) : Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var diff = Math.round((d - mondayOf(parseDate(startDate))) / DAY);
    return Math.floor(diff / 7) + 1;
  }

  // Real Monday..Sunday span of a week.
  function realWeek(session, startDate) {
    var mon = mondayOf(parseDate(startDate)) + (session - 1) * 7 * DAY;
    return { start: mon, end: mon + 6 * DAY, monday: mon };
  }

  // Everything about one game week. Session 1 = day count 0.
  function week(session, names) {
    names = names || NAMES;
    var D = (session - 1) * 10;
    var doy = D % 520, s = D % 130, q = Math.floor(doy / 130);
    var isFest = s >= 120;            // the last 10 days of each 130-day quarter
    var mq = isFest ? 2 : Math.floor(s / 40);          // month within the quarter (a festival follows the quarter's last month)
    var mi = q * 3 + mq;
    var sn = (mi <= 1 || mi === 11) ? 3 : Math.floor((mi - 2) / 3);   // Winter Dec-Feb, Spring Mar-May, Summer Jun-Aug, Fall Sep-Nov
    var wk = isFest ? null : Math.floor((s - mq * 40) / 10) + 1;       // week 1..4 within the month

    var c = D % 1560, sky = [];       // 3-year cycle; a week matches if it contains the day
    if (c >= 1296 && c <= 1305) sky.push("Blood Moon");
    if (c >= 900 && c <= 909) sky.push("Ord's Chariot");     // Year 2's Harvest week
    if (D % 60 === 0) sky.push('Dark night');

    var year = Math.floor(D / 520) + 1;
    var period = isFest ? names.festival[q] : names.month[mi];
    return {
      session: session, dayCount: D, year: year, festival: isFest,
      period: period, weekOfMonth: isFest ? null : wk,
      season: names.season[sn], weekOfYear: Math.floor(doy / 10) + 1, sky: sky,
      label: isFest ? period.toUpperCase() + ' (festival)'
                    : period.toUpperCase() + ' wk ' + wk + '/4',
      long: isFest ? period + ' festival week, Year ' + year
                   : period + ', week ' + wk + ' of 4, Year ' + year
    };
  }

  // Real date -> game week (or null before the campaign).
  // rate = game weeks per real week (default 1). With rate 2, real week n covers
  // game weeks 2n-1 and 2n; the first is returned, and w.span lists them all.
  function forDate(date, startDate, names, rate) {
    rate = Math.max(1, Math.floor(rate || 1));
    var n = sessionOf(date, startDate);
    if (n < 1) return null;
    var first = (n - 1) * rate + 1, span = [];
    for (var i = 0; i < rate; i++) span.push(week(first + i, names));
    var w = week(first, names);
    w.realWeek = n; w.rate = rate; w.span = span;
    w.sky = span.reduce(function (a, x) { x.sky.forEach(function (k) { if (a.indexOf(k) < 0) a.push(k); }); return a; }, []);
    var r = realWeek(n, startDate);
    w.real = { start: r.start, end: r.end, monday: r.monday,
               text: fmt(r.start).replace(/ \d{4}$/, '') + ' to ' + fmt(r.end).replace(/ \d{4}$/, '') };
    return w;
  }

  // A character at `currentSession` jumps `weeks` game weeks ahead.
  function lock(currentSession, weeks, startDate, names) {
    var back = currentSession + weeks;
    var r = realWeek(back, startDate);
    return {
      locked: weeks > 0,
      backAtSession: back,
      sessionsLocked: weeks,
      backOnMonday: r.monday,
      backOnMondayText: fmt(r.monday),
      returnsInWorld: week(back, names)
    };
  }

  var api = { NAMES: NAMES, sessionOf: sessionOf, realWeek: realWeek, week: week, forDate: forDate, lock: lock, fmt: fmt, mondayOf: mondayOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameCal = api;
})(typeof window !== 'undefined' ? window : this);