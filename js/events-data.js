/* =========================================================
   EVENTS-DATA.JS
   Pure helpers for the Events page: data validation, IST
   date maths, grouping and search. No DOM access, so the
   same file runs in the browser (window.BMI4UEvents) and in
   Node (scripts/validate-events.js, tests).
   ========================================================= */

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BMI4UEvents = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SPORTS = {
    running:   { label: 'Running',     icon: '🏃', color: '#e6483a', bg: '#fdecea' },
    cricket:   { label: 'Cricket',     icon: '🏏', color: '#123a7a', bg: '#e8eef8' },
    football:  { label: 'Football',    icon: '⚽', color: '#16a34a', bg: '#dcfce7' },
    tennis:    { label: 'Tennis',      icon: '🎾', color: '#ca8a04', bg: '#fef9c3' },
    cycling:   { label: 'Cycling',     icon: '🚴', color: '#ea580c', bg: '#ffedd5' },
    yoga:      { label: 'Yoga',        icon: '🧘', color: '#7c3aed', bg: '#ede9fe' },
    sailing:   { label: 'Sailing',     icon: '⛵', color: '#0e7490', bg: '#cffafe' },
    kabaddi:   { label: 'Kabaddi',     icon: '🤼', color: '#b45309', bg: '#fef3c7' },
    hockey:    { label: 'Hockey',      icon: '🏑', color: '#0f766e', bg: '#ccfbf1' },
    badminton: { label: 'Badminton',   icon: '🏸', color: '#db2777', bg: '#fce7f3' },
    fitness:   { label: 'Fitness',     icon: '💪', color: '#2563eb', bg: '#dbeafe' },
    health:    { label: 'Health camp', icon: '🩺', color: '#dc2626', bg: '#fee2e2' },
    other:     { label: 'Other',       icon: '🏅', color: '#374151', bg: '#f3f4f6' }
  };

  var REGIONS = ['india', 'world'];

  /* All 28 states and 8 union territories, A to Z */
  var STATES = [
    'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
    'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
    'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
    'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
    'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
    'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'
  ];
  var WINDOW_DAYS = 30;
  var ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  /* ---------- Dates (all calendar dates are IST) ---------- */

  function isRealDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  /* Day number (days since 1970-01-01) of a YYYY-MM-DD string */
  function dayNumber(s) {
    var p = s.split('-').map(Number);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
  }

  /* Today's date in India as YYYY-MM-DD, whatever the device time zone */
  function todayIST(now) {
    var t = (now ? now.getTime() : Date.now()) + 330 * 60000; // UTC+05:30, no DST
    return new Date(t).toISOString().slice(0, 10);
  }

  /* ---------- Validation ---------- */

  function isNonEmptyString(v, max) {
    return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  }

  function isSafeUrl(v) {
    if (typeof v !== 'string' || v.length > 300) return false;
    try {
      var u = new URL(v);
      return u.protocol === 'https:' && !u.username && !u.password;
    } catch (e) { return false; }
  }

  /* Returns a list of problems; an empty list means the event is valid. */
  function validateEvent(e) {
    var errs = [];
    if (!e || typeof e !== 'object' || Array.isArray(e)) return ['event is not an object'];
    if (typeof e.id !== 'string' || !ID_RE.test(e.id) || e.id.length > 80) errs.push('id must be lowercase-with-dashes, max 80 chars');
    if (!isNonEmptyString(e.name, 100)) errs.push('name is required (max 100 chars)');
    if (!Object.prototype.hasOwnProperty.call(SPORTS, e.sport)) errs.push('sport must be one of: ' + Object.keys(SPORTS).join(', '));
    if (REGIONS.indexOf(e.region) === -1) errs.push('region must be "india" or "world"');
    if (!isRealDate(e.start)) errs.push('start must be a real date YYYY-MM-DD');
    if (e.end !== undefined) {
      if (!isRealDate(e.end)) errs.push('end must be a real date YYYY-MM-DD');
      else if (isRealDate(e.start) && dayNumber(e.end) < dayNumber(e.start)) errs.push('end is before start');
      else if (isRealDate(e.start) && dayNumber(e.end) - dayNumber(e.start) > 60) errs.push('event longer than 60 days');
    }
    if (e.time !== undefined && (typeof e.time !== 'string' || !TIME_RE.test(e.time))) errs.push('time must be HH:MM (24h, IST)');
    if (e.venue !== undefined && !isNonEmptyString(e.venue, 100)) errs.push('venue must be text (max 100 chars)');
    if (!isNonEmptyString(e.city, 60)) errs.push('city is required (max 60 chars)');
    if (!isNonEmptyString(e.country, 60)) errs.push('country is required (max 60 chars)');
    if (e.region === 'india' && typeof e.country === 'string' && e.country !== 'India') errs.push('region "india" needs country "India"');
    if (e.region === 'world' && e.country === 'India') errs.push('event in India must use region "india"');
    if (e.region === 'india' && STATES.indexOf(e.state) === -1) errs.push('state must be an Indian state or union territory name, e.g. "Maharashtra"');
    if (e.region === 'world' && e.state !== undefined) errs.push('state is only for events in India');
    if (e.description !== undefined && !isNonEmptyString(e.description, 240)) errs.push('description must be text (max 240 chars)');
    if (e.tags !== undefined) {
      if (!Array.isArray(e.tags) || e.tags.length > 6 || e.tags.some(function (t) { return !isNonEmptyString(t, 30); })) {
        errs.push('tags must be up to 6 short texts');
      }
    }
    if (!isSafeUrl(e.url)) errs.push('url must be an https:// link');
    return errs;
  }

  /* Validates a whole file. Returns { events, errors } with only the valid, de-duplicated events. */
  function parseEvents(data) {
    var out = { events: [], errors: [] };
    var list = data && Array.isArray(data.events) ? data.events : (Array.isArray(data) ? data : null);
    if (!list) { out.errors.push('file has no "events" list'); return out; }
    var seen = {};
    list.forEach(function (e, i) {
      var errs = validateEvent(e);
      var label = '#' + (i + 1) + (e && typeof e.id === 'string' ? ' (' + e.id + ')' : '');
      if (!errs.length && seen[e.id]) errs.push('duplicate id');
      if (errs.length) { out.errors.push(label + ': ' + errs.join('; ')); return; }
      seen[e.id] = true;
      out.events.push(e);
    });
    return out;
  }

  /* ---------- Timing and grouping ---------- */

  /* Where an event sits relative to today (IST). */
  function timing(e, today) {
    var t = dayNumber(today);
    var s = dayNumber(e.start);
    var end = e.end ? dayNumber(e.end) : s;
    var bucket;
    if (end < t) bucket = 'past';
    else if (s <= t) bucket = 'today';
    else if (s - t <= 6) bucket = 'week';
    else if (s - t <= WINDOW_DAYS) bucket = 'later';
    else bucket = 'future';
    return { bucket: bucket, daysUntil: s - t, ongoing: s < t && end >= t, multiDay: end > s };
  }

  function sortEvents(list) {
    return list.slice().sort(function (a, b) {
      if (a.start !== b.start) return a.start < b.start ? -1 : 1;
      var ta = a.time || '99:99', tb = b.time || '99:99';
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  function groupEvents(list, today) {
    var g = { today: [], week: [], later: [] };
    sortEvents(list).forEach(function (e) {
      var b = timing(e, today).bucket;
      if (g[b]) g[b].push(e);
    });
    return g;
  }

  /* ---------- Filters ---------- */

  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /* States whose name contains the typed text (case and spacing ignored) */
  function searchStates(text) {
    var q = fold(text).slice(0, 40);
    if (!q) return STATES.slice();
    return STATES.filter(function (st) { return fold(st).indexOf(q) !== -1; });
  }

  function isState(v) { return STATES.indexOf(v) !== -1; }

  function matches(e, f) {
    if (f.region && f.region !== 'all' && e.region !== f.region) return false;
    if (f.sport && f.sport !== 'all' && e.sport !== f.sport) return false;
    if (f.state && f.state !== 'all' && e.state !== f.state) return false;
    return true;
  }

  return {
    SPORTS: SPORTS,
    REGIONS: REGIONS,
    WINDOW_DAYS: WINDOW_DAYS,
    STATES: STATES,
    isRealDate: isRealDate,
    dayNumber: dayNumber,
    todayIST: todayIST,
    validateEvent: validateEvent,
    parseEvents: parseEvents,
    timing: timing,
    sortEvents: sortEvents,
    groupEvents: groupEvents,
    searchStates: searchStates,
    isState: isState,
    matches: matches
  };
});
