/* =========================================================
   SCORES-DATA.JS
   Pure helpers for live scores / results shown on the Events
   tiles and the score page (score.html). Validates
   data/scores.json so a bad entry is skipped, never shown.
   Runs in the browser (window.BMI4UScores) and in Node.
   ========================================================= */

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BMI4UScores = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATUSES = {
    live:      { label: 'LIVE',        live: true },
    break:     { label: 'Break',       live: true },
    delayed:   { label: 'Delayed',     live: true },
    result:    { label: 'Result',      live: false },
    abandoned: { label: 'Abandoned',   live: false }
  };
  var STALE_MS = 3 * 60 * 60 * 1000; // a "live" score older than 3 hours is flagged

  function str(v, max) { return typeof v === 'string' && v.trim().length > 0 && v.length <= max; }
  function optStr(v, max) { return v === undefined || str(v, max); }

  function isIsoTime(v) {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !isNaN(Date.parse(v));
  }

  function isHttps(v) {
    if (typeof v !== 'string' || v.length > 300) return false;
    try { var u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch (e) { return false; }
  }

  /* Returns a list of problems; empty means the score entry is valid. */
  function validateScore(s) {
    var errs = [];
    if (!s || typeof s !== 'object' || Array.isArray(s)) return ['score is not an object'];
    if (!Object.prototype.hasOwnProperty.call(STATUSES, s.status)) errs.push('status must be one of: ' + Object.keys(STATUSES).join(', '));
    if (!optStr(s.summary, 120)) errs.push('summary must be text (max 120 chars)');
    if (s.teams !== undefined) {
      if (!Array.isArray(s.teams) || s.teams.length < 1 || s.teams.length > 2) errs.push('teams must list 1 or 2 teams');
      else s.teams.forEach(function (t, i) {
        if (!t || typeof t !== 'object') { errs.push('team ' + (i + 1) + ' is not an object'); return; }
        if (!str(t.name, 40)) errs.push('team ' + (i + 1) + ' name is required (max 40)');
        if (!optStr(t.short, 6)) errs.push('team ' + (i + 1) + ' short name max 6');
        if (!optStr(t.score, 20)) errs.push('team ' + (i + 1) + ' score max 20');
        if (!optStr(t.detail, 30)) errs.push('team ' + (i + 1) + ' detail max 30');
        if (t.batting !== undefined && typeof t.batting !== 'boolean') errs.push('team ' + (i + 1) + ' batting must be true/false');
      });
    }
    if (s.highlights !== undefined) {
      if (!Array.isArray(s.highlights) || s.highlights.length > 8) errs.push('highlights must be a list of up to 8');
      else s.highlights.forEach(function (h, i) {
        if (!h || !str(h.label, 30) || !str(h.value, 80)) errs.push('highlight ' + (i + 1) + ' needs label (max 30) and value (max 80)');
      });
    }
    if (!isIsoTime(s.updatedAt)) errs.push('updatedAt must be a date-time like 2026-12-16T10:30:00+05:30');
    if (!optStr(s.source, 40)) errs.push('source must be text (max 40)');
    if (s.sourceUrl !== undefined && !isHttps(s.sourceUrl)) errs.push('sourceUrl must be an https:// link');
    if (s.widget !== undefined && (typeof s.widget !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.widget) || s.widget.length > 120)) errs.push('widget must be a SportScore match slug (lowercase letters, digits, dashes)');
    if (!s.summary && !s.teams && !s.highlights) errs.push('needs a summary, teams or highlights');
    return errs;
  }

  /* Validates the whole file. Only ids of known events are kept. */
  function parseScores(data, knownIds) {
    var out = { scores: {}, errors: [] };
    var map = data && data.scores && typeof data.scores === 'object' && !Array.isArray(data.scores) ? data.scores : null;
    if (!map) { out.errors.push('file has no "scores" object'); return out; }
    Object.keys(map).forEach(function (id) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 80) { out.errors.push(id + ': bad event id'); return; }
      if (knownIds && !knownIds[id]) { out.errors.push(id + ': no such event in events.json'); return; }
      var errs = validateScore(map[id]);
      if (errs.length) { out.errors.push(id + ': ' + errs.join('; ')); return; }
      out.scores[id] = map[id];
    });
    return out;
  }

  function isLive(s) { return !!(s && STATUSES[s.status] && STATUSES[s.status].live); }

  function isStale(s, now) {
    return isLive(s) && ((now ? now.getTime() : Date.now()) - Date.parse(s.updatedAt) > STALE_MS);
  }

  /* One short line for a tile, e.g. "IND 245/4 (42.1) v SL" or the result summary. */
  function tileLine(s) {
    if (!isLive(s) && s.summary) return s.summary;
    if (s.teams && s.teams.length) {
      return s.teams.map(function (t) {
        var n = t.short || t.name;
        return t.score ? n + ' ' + t.score + (t.detail ? ' (' + t.detail + ')' : '') : n;
      }).join(' v ');
    }
    return s.summary || '';
  }

  function agoText(iso, now) {
    var mins = Math.max(0, Math.round(((now ? now.getTime() : Date.now()) - Date.parse(iso)) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + ' min ago';
    var h = Math.floor(mins / 60);
    return h + (h === 1 ? ' hour' : ' hours') + ' ago';
  }

  return {
    STATUSES: STATUSES,
    validateScore: validateScore,
    parseScores: parseScores,
    isLive: isLive,
    isStale: isStale,
    tileLine: tileLine,
    agoText: agoText
  };
});
