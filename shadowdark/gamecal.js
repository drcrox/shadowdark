/*
 * gamecal.js: in-world calendar for the Western Reaches site.
 * No dependencies. Works in a browser (window.GameCal) or Node (require).
 *
 * Model
 *   One real week = one game week (10 days). Time only moves at the end of
 *   the real week, so the site only ever needs the game WEEK.
 *   Real week n = Friday through Thursday; it advances at midnight Thursday
 *   night, matching the site's calendar. Session 1 starts on startFriday.
 *   Year = 52 game weeks (520 days), starting 1 January.
 *   Each quarter block is 13 weeks: month, month, month, plus one festival week
 *   that falls after week 2 of the first month (Jan, Apr, Jul, Oct).
 *
 * Settings the GM controls (store in wm_state, not in code):
 *   startFriday: 'YYYY-MM-DD', the real Friday that begins week 1 (DB.gamecal.start)
 */
(function (root) {
  'use strict';

  var NAMES = {
    month: ['January','February','March','April','May','June','July','August','September','October','November','December'],
    season: ['Spring','Summer','Fall','Winter'],
    festival: ['Long Dark','Awakening','Midnight Sun','Harvest'] // Jan, Apr, Jul, Oct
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

  // Week number for a real date. Week = Fri..Thu starting on that week's Friday.
  // Returns 0 or less for dates before the campaign's first week.
  function sessionOf(date, startFriday) {
    var d = typeof date === 'string' ? parseDate(date) : Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var diff = Math.round((d - parseDate(startFriday)) / DAY);
    return Math.floor(diff / 7) + 1;
  }

  // Real Friday..Thursday span of a week.
  function realWeek(session, startFriday) {
    var fri = parseDate(startFriday) + (session - 1) * 7 * DAY;
    return { start: fri, end: fri + 6 * DAY, friday: fri };
  }

  // Everything about one game week. Session 1 = day count 0.
  function week(session, names) {
    names = names || NAMES;
    var D = (session - 1) * 10;
    var doy = D % 520, s = D % 130, q = Math.floor(doy / 130);
    var isFest = s >= 20 && s < 30;
    var mi = q * 3 + (s < 50 ? 0 : s < 90 ? 1 : 2);
    var sn = (mi <= 1 || mi === 11) ? 3 : Math.floor((mi - 2) / 3);
    var wk;                           // week 1..4 within the month
    if (s < 20) wk = Math.floor(s / 10) + 1;
    else if (s < 50) wk = Math.floor((s - 30) / 10) + 3;
    else if (s < 90) wk = Math.floor((s - 50) / 10) + 1;
    else wk = Math.floor((s - 90) / 10) + 1;

    var c = D % 1560, sky = [];       // 3-year cycle; a week matches if it contains the day
    if (c >= 1296 && c <= 1305) sky.push("Blood Moon");
    if (c >= 921 && c <= 939) sky.push("Ord's Chariot");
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
  function forDate(date, startFriday, names, rate) {
    rate = Math.max(1, Math.floor(rate || 1));
    var n = sessionOf(date, startFriday);
    if (n < 1) return null;
    var first = (n - 1) * rate + 1, span = [];
    for (var i = 0; i < rate; i++) span.push(week(first + i, names));
    var w = week(first, names);
    w.realWeek = n; w.rate = rate; w.span = span;
    w.sky = span.reduce(function (a, x) { x.sky.forEach(function (k) { if (a.indexOf(k) < 0) a.push(k); }); return a; }, []);
    var r = realWeek(n, startFriday);
    w.real = { start: r.start, end: r.end, friday: r.friday,
               text: fmt(r.start).replace(/ \d{4}$/, '') + ' to ' + fmt(r.end).replace(/ \d{4}$/, '') };
    return w;
  }

  // A character at `currentSession` jumps `weeks` game weeks ahead.
  function lock(currentSession, weeks, startFriday, names) {
    var back = currentSession + weeks;
    var r = realWeek(back, startFriday);
    return {
      locked: weeks > 0,
      backAtSession: back,
      sessionsLocked: weeks,
      backOnFriday: r.friday,
      backOnFridayText: fmt(r.friday),
      returnsInWorld: week(back, names)
    };
  }

  var api = { NAMES: NAMES, sessionOf: sessionOf, realWeek: realWeek, week: week, forDate: forDate, lock: lock, fmt: fmt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameCal = api;
})(typeof window !== 'undefined' ? window : this);