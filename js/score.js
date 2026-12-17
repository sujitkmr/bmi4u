/* =========================================================
   SCORE.JS
   Score page (score.html?e=<event-id>): shows the score,
   result and key stats for one of today's events, from
   data/scores.json. View only. Past events are never shown.
   Needs js/events-data.js and js/scores-data.js first.
   ========================================================= */

(function () {
  'use strict';

  var E = window.BMI4UEvents;
  var S = window.BMI4UScores;
  var REFRESH_MS = 5 * 60 * 1000; // re-read our scores file every 5 minutes
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var $ = function (id) { return document.getElementById(id); };
  var timer = null;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtDate(s) {
    var p = s.split('-').map(Number);
    return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0];
  }

  function fmtTime(t) {
    var h = Number(t.slice(0, 2));
    return ((h % 12) || 12) + ':' + t.slice(3, 5) + (h < 12 ? ' AM' : ' PM') + ' IST';
  }

  function eventId() {
    var id = new URLSearchParams(location.search).get('e') || '';
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && id.length <= 80 ? id : '';
  }

  function track(name, params) {
    try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) { /* ignore */ }
  }

  function getJson(url) {
    return fetch(url + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function showEmpty(title, text) {
    $('scLoading').hidden = true;
    $('scCard').hidden = true;
    $('scEmptyTitle').textContent = title;
    $('scEmptyText').textContent = text;
    $('scEmpty').hidden = false;
    document.title = title + ' - BMI4U Events';
  }

  function renderBoard(s) {
    var board = $('scBoard');
    board.textContent = '';
    if (!s.teams) { board.hidden = true; return; }
    board.hidden = false;
    s.teams.forEach(function (t, i) {
      if (i === 1) board.appendChild(el('span', 'sc-vs', 'vs'));
      var box = el('div', 'sc-team' + (t.batting ? ' is-batting' : ''));
      var name = el('p', 'sc-team-name', t.name);
      if (t.batting) {
        var b = el('span', 'sc-bat', 'batting');
        name.appendChild(document.createTextNode(' '));
        name.appendChild(b);
      }
      box.appendChild(name);
      box.appendChild(el('p', 'sc-team-score', t.score || '–'));
      if (t.detail) box.appendChild(el('p', 'sc-team-detail', t.detail));
      board.appendChild(box);
    });
  }

  function render(ev, s) {
    var sport = E.SPORTS[ev.sport];
    $('scIcon').textContent = sport.icon;
    $('scIcon').style.background = sport.bg;
    $('scTitle').textContent = ev.name;
    document.title = ev.name + ' - Score - BMI4U';
    var place = [ev.venue, ev.city, ev.state || ev.country].filter(Boolean).join(', ');
    $('scMeta').textContent = fmtDate(ev.start) + (ev.end && ev.end !== ev.start ? ' to ' + fmtDate(ev.end) : '') + (ev.time ? ' • ' + fmtTime(ev.time) : '') + ' • ' + place;

    var st = S.STATUSES[s.status];
    var badge = $('scStatus');
    badge.className = 'sc-status' + (S.isLive(s) ? ' is-live' : '');
    badge.textContent = '';
    if (S.isLive(s)) badge.appendChild(el('span', 'sc-dot'));
    badge.appendChild(document.createTextNode(st.label));

    renderBoard(s);
    $('scSummary').textContent = s.summary || '';
    $('scSummary').hidden = !s.summary;

    var dl = $('scStats');
    dl.textContent = '';
    (s.highlights || []).forEach(function (h) {
      var row = el('div', 'sc-stat');
      row.appendChild(el('dt', null, h.label));
      row.appendChild(el('dd', null, h.value));
      dl.appendChild(row);
    });
    $('scStatsWrap').hidden = !(s.highlights && s.highlights.length);

    $('scUpdated').textContent = 'Updated ' + S.agoText(s.updatedAt) + (s.source ? ' • Source: ' + s.source : '');
    $('scStale').hidden = !S.isStale(s);
    $('scOfficial').href = ev.url;
    $('scDetails').href = 'events.html#' + ev.id;

    $('scLoading').hidden = true;
    $('scEmpty').hidden = true;
    $('scCard').hidden = false;
  }

  // Free live widget from SportScore (no key, no signup; their terms ask for the visible
  // "Powered by SportScore" link kept in score.html). Only for cricket on match day.
  var WIDGET_BASE = 'https://sportscore.com/embed/';
  function showLiveWidget(ev, s) {
    var box = $('scLive');
    if (ev.sport !== 'cricket') { box.hidden = true; return; }
    var slug = s && s.widget;
    var src = WIDGET_BASE + (slug ? 'match/cricket/' + slug + '/' : 'tracker/cricket/live/') + '?theme=light';
    var frame = box.querySelector('iframe');
    if (!frame || frame.getAttribute('src') !== src) {
      var holder = $('scLiveFrame');
      holder.textContent = '';
      frame = document.createElement('iframe');
      frame.setAttribute('src', src);
      frame.setAttribute('title', 'Live cricket score for ' + ev.name);
      frame.setAttribute('loading', 'lazy');
      frame.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
      holder.appendChild(frame);
    }
    box.hidden = false;
  }

  function load(first) {
    var id = eventId();
    if (!id) { showEmpty('No event chosen', 'Pick a match from the events page to see its score.'); return; }

    Promise.all([getJson('data/events.json'), getJson('data/scores.json').catch(function () { return { scores: {} }; })])
      .then(function (res) {
        var events = E.parseEvents(res[0]).events;
        var today = E.todayIST();
        var ev = null;
        events.forEach(function (e) { if (e.id === id) ev = e; });
        var t = ev ? E.timing(ev, today) : null;

        if (!ev || t.bucket === 'past' || t.bucket === 'future') {
          showEmpty('This event isn’t available', 'It has ended or isn’t on our list of upcoming events. See what’s coming up next.');
          return;
        }
        var known = {}; known[ev.id] = true;
        var s = S.parseScores(res[1], known).scores[id];
        if (!s || t.bucket !== 'today') {
          var when = t.bucket === 'today' ? 'It’s on today' + (ev.time ? ' from ' + fmtTime(ev.time) : '') + '. The score shows here once play starts.' : 'It starts on ' + fmtDate(ev.start) + (ev.time ? ' at ' + fmtTime(ev.time) : '') + '. The score shows here on match day.';
          showEmpty(ev.name, when);
          if (t.bucket === 'today') showLiveWidget(ev, s);
          clearTimeout(timer);
          if (t.bucket === 'today') timer = setTimeout(function () { load(false); }, REFRESH_MS);
          return;
        }
        render(ev, s);
        showLiveWidget(ev, s);
        if (first) track('score_page_view', { event_id: id, status: s.status });
        clearTimeout(timer);
        timer = setTimeout(function () { load(false); }, REFRESH_MS);
      })
      .catch(function () {
        if (first || $('scCard').hidden) showEmpty('We couldn’t load the score', 'Please check your internet connection and try again.');
      });
  }

  load(true);
})();
