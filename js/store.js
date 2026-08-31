/* store.js — state shape, persistence, date helpers, daily rollover. */
window.AM = window.AM || {};
(function (AM) {
  'use strict';

  var KEY = 'almoaleg.v1';
  var SCHEMA = 1;
  var MAX_EVENTS = 200;

  /* ---------- date / time helpers ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function today() { return dayKey(new Date()); }

  function keyToDate(k) {
    var p = k.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function shiftKey(k, days) {
    var d = keyToDate(k);
    d.setDate(d.getDate() + days);
    return dayKey(d);
  }
  function daysBetween(a, b) { // b - a, in whole days
    return Math.round((keyToDate(b) - keyToDate(a)) / 86400000);
  }
  /* "HH:MM" -> minutes since midnight */
  function toMin(hhmm) {
    var p = String(hhmm).split(':');
    return (+p[0]) * 60 + (+p[1]);
  }
  function toHHMM(min) {
    min = Math.max(0, Math.round(min));
    return pad(Math.floor(min / 60) % 24) + ':' + pad(min % 60);
  }
  function nowMin(d) { d = d || new Date(); return d.getHours() * 60 + d.getMinutes(); }

  function fmtDur(mins) {
    mins = Math.max(0, Math.round(mins));
    var h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + 'h ' + m + 'm' : m + 'm';
  }
  function fmtCountdown(secs) {
    secs = Math.max(0, Math.round(secs));
    var m = Math.floor(secs / 60), s = secs % 60;
    return pad(m) + ':' + pad(s);
  }
  function prettyDay(k) {
    var d = keyToDate(k), t = today();
    if (k === t) return 'Today';
    if (k === shiftKey(t, -1)) return 'Yesterday';
    if (k === shiftKey(t, 1)) return 'Tomorrow';
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- default state ---------- */
  function newPillar() {
    return { xp: 0, bank: 0, streak: 0, bestStreak: 0 };
  }
  function defaults() {
    return {
      schemaVersion: SCHEMA,
      createdDay: today(),
      lastRollover: today(),
      settings: {
        roastTier: 'harsh',
        strict: true,
        graceMinutes: 10,
        sound: true,
        notifications: false
      },
      pillars: { calm: newPillar(), time: newPillar(), discipline: newPillar() },
      days: {},          // "YYYY-MM-DD" -> { blocks:[], locked:false, settled:false }
      templates: [],
      goals: [],
      angerLog: [],
      rewards: [
        { id: uid(), name: '2 hours of screen time, guilt-free', cost: 150, pillar: 'any', redeemed: 0 },
        { id: uid(), name: 'Order the food you actually want', cost: 250, pillar: 'any', redeemed: 0 },
        { id: uid(), name: 'A full evening off, no plans', cost: 500, pillar: 'any', redeemed: 0 }
      ],
      redemptions: [],
      events: [],
      marks: { calm: {}, time: {}, discipline: {} }, // day -> true/false, for the 30-day dot strip
      dailyCounts: { day: today(), calmSessions: 0 },
      cooldownUntil: null
    };
  }

  /* ---------- persistence ---------- */
  var state = defaults();

  function migrate(raw) {
    // Fill in anything a newer build expects but an older save lacks.
    var base = defaults();
    Object.keys(base).forEach(function (k) {
      if (raw[k] === undefined || raw[k] === null) raw[k] = base[k];
    });
    Object.keys(base.settings).forEach(function (k) {
      if (raw.settings[k] === undefined) raw.settings[k] = base.settings[k];
    });
    ['calm', 'time', 'discipline'].forEach(function (p) {
      if (!raw.pillars[p]) raw.pillars[p] = newPillar();
      if (!raw.marks[p]) raw.marks[p] = {};
    });
    raw.schemaVersion = SCHEMA;
    return raw;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      state = raw ? migrate(JSON.parse(raw)) : defaults();
    } catch (e) {
      console.warn('Al-Moaleg: could not read saved data, starting fresh.', e);
      state = defaults();
    }
    AM.store.state = state;
    return state;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Al-Moaleg: could not save.', e);
    }
  }

  function reset() {
    state = defaults();
    AM.store.state = state;
    save();
  }

  function replace(next) {
    state = migrate(next);
    AM.store.state = state;
    save();
  }

  /* ---------- day access ---------- */
  function day(key) {
    key = key || today();
    if (!state.days[key]) state.days[key] = { blocks: [], locked: false, settled: false };
    return state.days[key];
  }
  function hasDay(key) { return !!state.days[key]; }

  /* ---------- event feed ---------- */
  function logEvent(type, pillar, text, xp) {
    state.events.unshift({ ts: Date.now(), type: type, pillar: pillar || null, text: text, xp: xp || 0 });
    if (state.events.length > MAX_EVENTS) state.events.length = MAX_EVENTS;
  }

  /* ---------- daily counters ---------- */
  function counts() {
    if (state.dailyCounts.day !== today()) {
      state.dailyCounts = { day: today(), calmSessions: 0 };
    }
    return state.dailyCounts;
  }

  AM.store = {
    KEY: KEY, SCHEMA: SCHEMA,
    state: state,
    load: load, save: save, reset: reset, replace: replace, defaults: defaults,
    day: day, hasDay: hasDay, logEvent: logEvent, counts: counts,
    // helpers reused everywhere
    pad: pad, uid: uid, esc: esc,
    today: today, dayKey: dayKey, keyToDate: keyToDate, shiftKey: shiftKey,
    daysBetween: daysBetween, prettyDay: prettyDay,
    toMin: toMin, toHHMM: toHHMM, nowMin: nowMin,
    fmtDur: fmtDur, fmtCountdown: fmtCountdown
  };
})(window.AM);
