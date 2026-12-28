/*
 * skycal.js: moon phases and holidays of the Western Reaches.
 * No dependencies, no DOM. Works in a browser (window.SkyCal) or Node (require).
 *
 * Moon phases are computed, not stored: Meeus, Astronomical Algorithms, 2nd ed.,
 * chapter 49 (true phases), so any year works. Only new and full moons are used.
 *
 * Every date is a Denver date (America/Denver, the GM's time zone), so every player
 * sees the same date for the same event. A phase at 11:50 PM Denver time lands on that
 * day, not the next one in UTC. Dates are plain 'YYYY-MM-DD' strings. A Date object is
 * read by its local year, month and day, the way the calendar page already does.
 *
 *   phasesInRange(start, end)  new and full moons from start to end (both included)
 *   holidaysOn(date)           the holidays that fall on one date
 *   dayInfo(date)              { holidays, moons } for one date (the calendar day marks)
 *   upcoming(from, days)       holidays and moons for `days` days, starting on `from`, sorted
 *   seasonOn(date)             'Winter' | 'Spring' | 'Summer' | 'Fall' by the fixed start dates
 */
(function (root) {
  'use strict';

  var TZ = 'America/Denver';
  var DAY = 86400000;
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  /* ---- holiday data. desc is left blank until the GM writes the lines. ---- */
  var FIXED = [
    { m: 1,  d: 15, name: 'Bloodletting',          whose: 'The Lost' },
    { m: 2,  d: 18, name: 'The Pale',              whose: 'Gede' },
    { m: 2,  d: 28, name: 'The Ascension',         whose: 'Saint Terragnis' },
    { m: 3,  d: 20, name: "Ram's Run",             whose: 'Ramlaat' },
    { m: 3,  d: 23, name: 'Awakening',             whose: 'Gede' },
    { m: 3,  d: 26, name: 'Feast of the Covenant', whose: 'Madeera' },
    { m: 4,  d: 1,  name: 'Three-Moon',            whose: 'The Lost', days: 3 },
    { m: 5,  d: 1,  name: 'Maytide',               whose: 'City of Masks' },
    { m: 7,  d: 7,  name: 'Binding Day',           whose: 'Ord' },
    { m: 7,  d: 14, name: "The Duke's Ball",       whose: 'City of Masks' },
    { m: 7,  d: 21, name: 'Chainbreak',            whose: 'Memnon' },
    { m: 8,  d: 4,  name: 'Remembrance',           whose: 'Saint Terragnis' },
    { m: 9,  d: 24, name: 'Night of Mourning',     whose: 'Saint Terragnis' },
    { m: 10, d: 8,  name: 'Merry-Make',            whose: 'Gede' },
    { m: 10, d: 20, name: 'Laying of the Stone',   whose: 'Madeera' },
    { m: 10, d: 31, name: 'Night of St. Anton',    whose: 'City of Masks' },
    { m: 11, d: 22, name: 'March of Bones',        whose: 'Shune' },
    { m: 12, d: 21, name: 'The Razing',            whose: 'Memnon' },
    { m: 12, d: 28, name: 'Forgefire',             whose: 'Madeera' }
  ];
  /* Holidays with no fixed date: the GM sets the day (db.trig = { name: ['YYYY-MM-DD', ...] }). */
  var SPECIAL = [
    { name: 'Six-Lash',      whose: 'Memnon',   trigger: 'The first summer storm. Summer starts Jun 21.' },
    { name: 'Imprisonment',  whose: 'The Lost', trigger: 'The priest picks a day each year.' },
    { name: 'Catterghat',    whose: 'Ramlaat',  trigger: 'The priest picks a day each year.' },
    { name: "Ord's Chariot", whose: 'Ord',      trigger: 'Every three years.', every: 3 },
    { name: 'Blood Moon',    whose: 'Ramlaat',  trigger: 'Every three years. A full moon.', every: 3, moon: true }
  ];
  var setDates = {};
  function setSpecial(map) { setDates = map && typeof map === 'object' ? map : {}; }

  /* Start of each season (month, day): fixed every year. */
  var SEASONS = [[12, 21, 'Winter'], [9, 22, 'Fall'], [6, 21, 'Summer'], [3, 20, 'Spring']];

  /* ---- small date helpers (pure arithmetic on UTC days, so no DST surprises) ---- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function norm(x) {                       // string or Date -> 'YYYY-MM-DD'
    if (typeof x === 'string') return x.slice(0, 10);
    return ymd(x.getFullYear(), x.getMonth() + 1, x.getDate());
  }
  function parts(s) { var p = s.split('-'); return { y: +p[0], m: +p[1], d: +p[2] }; }
  function toDay(s) { var p = parts(s); return Math.round(Date.UTC(p.y, p.m - 1, p.d) / DAY); }
  function fromDay(n) { var t = new Date(n * DAY); return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
  function addDays(s, n) { return fromDay(toDay(s) + n); }
  function weekday(s) { return new Date(toDay(s) * DAY).getUTCDay(); }   // 0 = Sunday

  /* ---- Denver wall clock for an instant ---- */
  var fmt = null;
  function denver(ms) {
    if (!fmt) fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    var o = {}; fmt.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    var h = +o.hour === 24 ? 0 : +o.hour;
    return { date: o.year + '-' + o.month + '-' + o.day, h: h, mi: +o.minute };
  }
  function label12(h, mi) { return (h % 12 === 0 ? 12 : h % 12) + ':' + pad(mi) + ' ' + (h < 12 ? 'AM' : 'PM'); }

  /* ---- Meeus ch. 49 ---- */
  var RAD = Math.PI / 180;
  function sin(deg) { return Math.sin(deg * RAD); }

  // JDE (dynamical time) of the phase with index k: integer = new moon, +0.5 = full moon.
  function phaseJDE(k, full) {
    var T = k / 1236.85, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
    var JDE = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.000000150 * T3 + 0.00000000073 * T4;
    var E = 1 - 0.002516 * T - 0.0000074 * T2;
    var M = 2.5534 + 29.10535670 * k - 0.0000014 * T2 - 0.00000011 * T3;
    var Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4;
    var F = 160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4;
    var O = 124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3;
    var E2 = E * E;
    var c;
    if (!full) {
      c = -0.40720 * sin(Mp) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * Mp) + 0.01039 * sin(2 * F)
        + 0.00739 * E * sin(Mp - M) - 0.00514 * E * sin(Mp + M) + 0.00208 * E2 * sin(2 * M)
        - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F) + 0.00056 * E * sin(2 * Mp + M)
        - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
        - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(O) - 0.00007 * sin(Mp + 2 * M)
        + 0.00004 * sin(2 * Mp - 2 * F) + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
        + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F) + 0.00003 * sin(Mp - M + 2 * F)
        - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp);
    } else {
      c = -0.40614 * sin(Mp) + 0.17302 * E * sin(M) + 0.01614 * sin(2 * Mp) + 0.01043 * sin(2 * F)
        + 0.00734 * E * sin(Mp - M) - 0.00515 * E * sin(Mp + M) + 0.00209 * E2 * sin(2 * M)
        - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F) + 0.00056 * E * sin(2 * Mp + M)
        - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
        - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(O) - 0.00007 * sin(Mp + 2 * M)
        + 0.00004 * sin(2 * Mp - 2 * F) + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
        + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F) + 0.00003 * sin(Mp - M + 2 * F)
        - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp);
    }
    // planetary arguments (additional corrections)
    var A = [
      [299.77 + 0.107408 * k - 0.009173 * T2, 0.000325], [251.88 + 0.016321 * k, 0.000165],
      [251.83 + 26.651886 * k, 0.000164], [349.42 + 36.412478 * k, 0.000126],
      [84.66 + 18.206239 * k, 0.000110], [141.74 + 53.303771 * k, 0.000062],
      [207.14 + 2.453732 * k, 0.000060], [154.84 + 7.306860 * k, 0.000056],
      [34.52 + 27.261239 * k, 0.000047], [207.19 + 0.121824 * k, 0.000042],
      [291.34 + 1.844379 * k, 0.000040], [161.72 + 24.198154 * k, 0.000037],
      [239.56 + 25.513099 * k, 0.000035], [331.55 + 3.592518 * k, 0.000023]
    ];
    for (var i = 0; i < A.length; i++) c += A[i][1] * sin(A[i][0]);
    return JDE + c;
  }

  // Delta T (TD - UT) in seconds, Espenak and Meeus polynomial for 2005 to 2050.
  function deltaT(year) { var t = year - 2000; return 62.92 + 0.32217 * t + 0.005589 * t * t; }

  // Instant (ms since 1970, UT) of phase k.
  function phaseMs(k, full) {
    var jde = phaseJDE(k + (full ? 0.5 : 0), full);
    var year = 2000 + (k + (full ? 0.5 : 0)) / 12.3685;
    var ms = (jde - 2440587.5) * DAY - deltaT(year) * 1000;
    return Math.round(ms / 60000) * 60000;           // whole minutes
  }

  /* ---- phases, cached per calendar year (Denver year) ---- */
  var yearCache = {};
  function yearMoons(Y) {
    if (yearCache[Y]) return yearCache[Y];
    var k0 = Math.floor((Y - 2000) * 12.3685) - 2, k1 = Math.ceil((Y + 1 - 2000) * 12.3685) + 2, out = [];
    for (var k = k0; k <= k1; k++) {
      [false, true].forEach(function (full) {
        var ms = phaseMs(k, full), dn = denver(ms);
        if (+dn.date.slice(0, 4) !== Y) return;
        out.push({ type: full ? 'full' : 'new', name: full ? 'Full moon' : 'New moon',
          ms: ms, date: dn.date, time: pad(dn.h) + ':' + pad(dn.mi), timeLabel: label12(dn.h, dn.mi) });
      });
    }
    out.sort(function (a, b) { return a.ms - b.ms; });
    return (yearCache[Y] = out);
  }

  function phasesInRange(start, end) {
    var s = norm(start), e = norm(end), out = [];
    for (var Y = +s.slice(0, 4); Y <= +e.slice(0, 4); Y++)
      yearMoons(Y).forEach(function (p) { if (p.date >= s && p.date <= e) out.push(p); });
    return out;
  }

  /* ---- holidays ---- */
  function hol(h, date, extra) {
    var o = { name: h.name, whose: h.whose, desc: h.desc || '', date: date };
    for (var k in extra) o[k] = extra[k];
    return o;
  }
  function moonHol(name, whose, date) { return { name: name, whose: whose, desc: '', date: date, moon: true }; }

  function holidaysOn(date) {
    var D = norm(date), p = parts(D), out = [], y = p.y;
    // fixed dates
    FIXED.forEach(function (h) {
      var n = h.days || 1;
      for (var i = 0; i < n; i++) {
        if (ymd(y, h.m, h.d + i) === D) out.push(n > 1 ? hol(h, D, { day: i + 1, of: n }) : hol(h, D, {}));
      }
    });
    var moons = yearMoons(y).filter(function (m) { return m.date === D; });
    var full = moons.some(function (m) { return m.type === 'full'; });
    var nw = moons.some(function (m) { return m.type === 'new'; });

    // Equilibrium (Ord): the first new moon on or after Dec 21
    [y - 1, y].forEach(function (Y) {
      var from = ymd(Y, 12, 21), to = addDays(from, 40);
      var first = phasesInRange(from, to).filter(function (m) { return m.type === 'new'; })[0];
      if (first && first.date === D) out.push(moonHol('Equilibrium', 'Ord', D));
    });
    // Candle-Burn (Shune): every full moon from Dec 21 through Mar 19
    if (full && ((p.m === 12 && p.d >= 21) || p.m === 1 || p.m === 2 || (p.m === 3 && p.d <= 19)))
      out.push(moonHol('Candle-Burn', 'Shune', D));
    // Night of Whispers (Shune): the first new moon of June, July and August
    if (nw && p.m >= 6 && p.m <= 8) {
      var inMonth = yearMoons(y).filter(function (m) { return m.type === 'new' && +m.date.slice(5, 7) === p.m; })[0];
      if (inMonth && inMonth.date === D) out.push(moonHol('Night of Whispers', 'Shune', D));
    }
    // Lastmoon (City of Masks): the last full moon of the calendar year
    if (full) {
      var fulls = yearMoons(y).filter(function (m) { return m.type === 'full'; });
      if (fulls[fulls.length - 1].date === D) out.push(moonHol('Lastmoon', 'City of Masks', D));
    }
    SPECIAL.forEach(function (h) {
      var l = setDates[h.name];
      if (Array.isArray(l) && l.indexOf(D) >= 0) out.push({ name: h.name, whose: h.whose, desc: '', date: D });
    });
    return out;
  }

  function dayInfo(date) {
    var D = norm(date);
    return { date: D, holidays: holidaysOn(D), moons: yearMoons(+D.slice(0, 4)).filter(function (m) { return m.date === D; }) };
  }

  function upcoming(from, days) {
    var f = norm(from), out = [];
    for (var i = 0; i < days; i++) {
      var D = addDays(f, i), info = dayInfo(D);
      info.holidays.forEach(function (h) {
        out.push({ date: D, kind: 'holiday', name: h.name, whose: h.whose, desc: h.desc, day: h.day, of: h.of, inDays: i });
      });
      info.moons.forEach(function (m) {
        out.push({ date: D, kind: 'moon', phase: m.type, name: m.name, whose: '', desc: '',
          time: m.time, timeLabel: m.timeLabel, ms: m.ms, inDays: i });
      });
    }
    return out;   // already in date order; on one day holidays come before the moon
  }

  function seasonOn(date) {
    var D = norm(date), p = parts(D);
    for (var i = 0; i < SEASONS.length; i++) if (D >= ymd(p.y, SEASONS[i][0], SEASONS[i][1])) return SEASONS[i][2];
    return 'Winter';   // Jan 1 to Mar 19
  }

  var api = { SPECIAL: SPECIAL, setSpecial: setSpecial, phasesInRange: phasesInRange, holidaysOn: holidaysOn, dayInfo: dayInfo, upcoming: upcoming,
    seasonOn: seasonOn, addDays: addDays, weekday: weekday, daysBetween: function (a, b) { return toDay(norm(b)) - toDay(norm(a)); },
    MONTHS: MONTHS, TZ: TZ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkyCal = api;
})(typeof window !== 'undefined' ? window : this);
