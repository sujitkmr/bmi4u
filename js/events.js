/* =========================================================
   EVENTS.JS
   Events page UI: loads data/events.json, filters (region,
   sport, city), groups into Today / This week / Later this
   month, and runs the event details popup (deep links like
   events.html#tata-mumbai-marathon-2027, calendar, WhatsApp
   share). Needs js/events-data.js first.
   ========================================================= */

(function () {
  'use strict';

  var E = window.BMI4UEvents;
  var DATA_URL = 'data/events.json';
  var LOAD_TIMEOUT_MS = 10000;
  var SITE_URL = 'https://bmi4u.com/events.html';

  var BMI_TIPS = {
    running:   'Running this race? Check your BMI and get a runner-friendly diet plan.',
    cycling:   'Riding this event? Check your BMI and plan your fuel for the ride.',
    cricket:   'Watching the match? Check your BMI and try a healthy snack swap.',
    football:  'Watching the match? Check your BMI and try a healthy snack swap.',
    tennis:    'Inspired by the pros? Check your BMI and get your free health report.',
    yoga:      'Starting yoga? Get your free health report before you begin.',
    fitness:   'Getting fitter? Check your BMI and track your progress for free.',
    health:    'Going to the camp? Check your BMI first and take your free report along.',
    other:     'Feeling inspired? Check your BMI and get your free health report.'
  };

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    raw: [],          // every valid event in the file
    scores: {},       // valid scores by event id
    all: [],          // valid events inside the 30-day window (never past ones)
    today: E.todayIST(),
    region: 'all',
    sport: 'all',
    stateName: 'all',
    openId: null,
    pushed: false,
    lastFocus: null
  };

  var groups = {
    today: $('evGroupToday'),
    week: $('evGroupWeek'),
    later: $('evGroupLater')
  };

  /* ---------- Analytics (GA4, optional) ---------- */
  function track(name, params) {
    try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) { /* ignore */ }
  }

  /* ---------- Formatting ---------- */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function parts(s) {
    var p = s.split('-').map(Number);
    return { y: p[0], m: p[1], d: p[2], dow: new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() };
  }

  function fmtDate(s) {
    var p = parts(s);
    return DAYS[p.dow] + ', ' + p.d + ' ' + MONTHS[p.m - 1] + ' ' + p.y;
  }

  function fmtTime(t) {
    var h = Number(t.slice(0, 2)), m = t.slice(3, 5);
    var ap = h < 12 ? 'AM' : 'PM';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return (h12 < 10 ? '0' : '') + h12 + ':' + m + ' ' + ap + ' IST';
  }

  function chipText(e) {
    var s = parts(e.start);
    if (!e.end || e.end === e.start) return MONTHS[s.m - 1] + ' ' + s.d;
    var en = parts(e.end);
    if (en.m === s.m) return MONTHS[s.m - 1] + ' ' + s.d + '–' + en.d;
    return MONTHS[s.m - 1] + ' ' + s.d + ' – ' + MONTHS[en.m - 1] + ' ' + en.d;
  }

  function dateLine(e) {
    var txt = fmtDate(e.start);
    if (e.end && e.end !== e.start) txt += ' to ' + fmtDate(e.end);
    return txt + (e.time ? ' • ' + fmtTime(e.time) : '');
  }

  function whenTag(e) {
    var t = E.timing(e, state.today);
    if (t.ongoing) return { text: 'On now', live: true };
    if (t.daysUntil === 0) return { text: 'Today', live: true };
    if (t.daysUntil === 1) return { text: 'Tomorrow', live: false };
    return { text: 'In ' + t.daysUntil + ' days', live: false };
  }

  function cityLine(e) {
    return e.city + ', ' + (e.state && e.state !== e.city ? e.state : e.country);
  }

  function placeLine(e) {
    var parts = [e.venue, e.city, e.state !== e.city ? e.state : null, e.country].filter(Boolean);
    return parts.join(', ');
  }

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ---------- Cards ---------- */
  function card(e) {
    var sport = E.SPORTS[e.sport];
    var c = el('article', 'ev-card');
    c.setAttribute('data-id', e.id);

    var thumb = el('div', 'ev-thumb');
    thumb.style.background = sport.bg;
    thumb.setAttribute('aria-hidden', 'true');
    thumb.appendChild(document.createTextNode(sport.icon));
    thumb.appendChild(el('span', 'ev-date-chip', chipText(e)));
    c.appendChild(thumb);

    var body = el('div', 'ev-body');
    body.appendChild(el('h3', 'ev-name', e.name));

    var d = el('p', 'ev-line');
    d.appendChild(el('span', null, '📅'));
    d.appendChild(el('span', null, dateLine(e)));
    d.firstChild.setAttribute('aria-hidden', 'true');
    body.appendChild(d);

    var l = el('p', 'ev-line');
    l.appendChild(el('span', null, '📍'));
    l.appendChild(el('span', null, cityLine(e)));
    l.firstChild.setAttribute('aria-hidden', 'true');
    body.appendChild(l);

    var sc = scoreFor(e);
    if (sc) {
      c.classList.add('has-score');
      var strip = el('a', 'ev-score' + (S.isLive(sc) ? ' is-live' : ''));
      strip.href = scoreUrl(e);
      strip.setAttribute('data-ev-track', 'tile_score');
      strip.setAttribute('aria-label', S.STATUSES[sc.status].label + ': ' + S.tileLine(sc) + '. Open score page');
      var lab = el('span', 'ev-score-label');
      if (S.isLive(sc)) lab.appendChild(el('span', 'ev-score-dot'));
      lab.appendChild(document.createTextNode(S.STATUSES[sc.status].label));
      strip.appendChild(lab);
      strip.appendChild(el('span', 'ev-score-text', S.tileLine(sc)));
      strip.appendChild(el('span', 'ev-score-go', '→'));
      strip.lastChild.setAttribute('aria-hidden', 'true');
      body.appendChild(strip);
    } else if (e.description) body.appendChild(el('p', 'ev-desc', e.description));

    var foot = el('div', 'ev-card-foot');
    var w = whenTag(e);
    foot.appendChild(el('span', 'ev-tag' + (w.live ? ' is-live' : ''), sport.label + ' • ' + w.text));
    var btn = el('button', 'ev-view');
    btn.type = 'button';
    btn.setAttribute('data-open', e.id);
    btn.setAttribute('aria-label', 'View details: ' + e.name);
    btn.innerHTML = 'View details <span aria-hidden="true">→</span>';
    foot.appendChild(btn);
    body.appendChild(foot);

    c.appendChild(body);
    return c;
  }

  /* ---------- Scores (data/scores.json, kept by BMI4U) ---------- */
  var S = window.BMI4UScores;
  var SCORES_URL = 'data/scores.json';
  var SCORES_REFRESH_MS = 5 * 60 * 1000; // re-read our scores file every 5 minutes

  /* Scores show only for events that are on today (never past ones). */
  function scoreFor(e) {
    var s = state.scores[e.id];
    return s && E.timing(e, state.today).bucket === 'today' ? s : null;
  }

  function scoreUrl(e) { return 'score.html?e=' + encodeURIComponent(e.id); }

  function loadScores() {
    var known = {};
    state.raw.forEach(function (e) { known[e.id] = true; });
    return fetch(SCORES_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (data) {
        var res = S.parseScores(data, known);
        if (res.errors.length && window.console) console.warn('[BMI4U scores] skipped invalid entries:', res.errors);
        var before = JSON.stringify(state.scores);
        state.scores = res.scores;
        if (JSON.stringify(state.scores) !== before) render();
      })
      .catch(function () { /* scores are optional; tiles work without them */ });
  }

  /* Tap anywhere on a tile that has a score opens the score page. */
  function bindScoreTiles() {
    document.addEventListener('click', function (ev) {
      if (ev.defaultPrevented || ev.button !== 0) return;
      var c = ev.target.closest('.ev-card.has-score');
      if (!c || ev.target.closest('a, button')) return;
      var e = findEvent(c.getAttribute('data-id'));
      if (e) { track('events_click', { action: 'tile_score', event_id: e.id }); location.href = scoreUrl(e); }
    });
    setInterval(function () {
      if (!document.hidden && state.all.some(function (e) { return E.timing(e, state.today).bucket === 'today'; })) loadScores();
    }, SCORES_REFRESH_MS);
  }

  /* ---------- Render ---------- */
  function filtered() {
    return state.all.filter(function (e) {
      return E.matches(e, { region: state.region, sport: state.sport, state: state.stateName });
    });
  }

  function render() {
    var list = filtered();
    var g = E.groupEvents(list, state.today);
    Object.keys(groups).forEach(function (k) {
      var sec = groups[k];
      var grid = sec.querySelector('.ev-grid');
      grid.textContent = '';
      g[k].forEach(function (e) { grid.appendChild(card(e)); });
      sec.querySelector('.ev-group-count').textContent = plural(g[k].length, 'event');
      sec.hidden = g[k].length === 0;
    });

    var total = state.all.length;
    var shown = list.length;
    $('evResults').textContent = total ? 'Showing ' + plural(shown, 'event') + (shown !== total ? ' of ' + total : '') + ' in the next ' + E.WINDOW_DAYS + ' days.' : '';

    if (!total) {
      showEmpty('No events right now', 'Please check back soon. New events are added regularly.', null);
    } else if (!shown) {
      showEmpty('No events match your filters', state.stateName !== 'all' ? 'No events in ' + state.stateName + ' in the next ' + E.WINDOW_DAYS + ' days yet. Try another state or sport, or show all events.' : 'Try another sport, or show all events.', 'reset');
    } else {
      $('evEmpty').hidden = true;
    }
  }

  function showEmpty(title, text, action) {
    $('evEmptyTitle').textContent = title;
    $('evEmptyText').textContent = text;
    var b = $('evEmptyAction');
    b.hidden = !action;
    b.textContent = action === 'retry' ? 'Try again' : 'Show all events';
    b.setAttribute('data-action', action || '');
    $('evEmpty').hidden = false;
  }

  function fillSportSelect() {
    var sel = $('evSport');
    while (sel.options.length > 1) sel.remove(1);
    var present = {};
    state.all.forEach(function (e) { present[e.sport] = true; });
    Object.keys(present)
      .sort(function (a, b) { return E.SPORTS[a].label.localeCompare(E.SPORTS[b].label); })
      .forEach(function (k) {
        var o = document.createElement('option');
        o.value = k;
        o.textContent = E.SPORTS[k].icon + ' ' + E.SPORTS[k].label;
        sel.appendChild(o);
      });
    if (!present[state.sport]) state.sport = 'all';
    sel.value = state.sport;
  }

  /* ---------- Filters ---------- */
  function setRegion(r) {
    if (['india', 'world', 'all'].indexOf(r) === -1) r = 'all';
    state.region = r;
    document.querySelectorAll('.ev-chip').forEach(function (b) {
      var on = b.getAttribute('data-region') === r;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }

  /* ---------- State dropdown (searchable) ---------- */
  var stateUI = { open: false, options: [], active: -1 };

  function stateCounts() {
    var c = {};
    state.all.forEach(function (e) {
      if (e.state && E.matches(e, { sport: state.sport })) c[e.state] = (c[e.state] || 0) + 1;
    });
    return c;
  }

  function renderStateList() {
    var list = $('evStateList');
    var text = $('evStateSearch').value;
    var counts = stateCounts();
    var names = E.searchStates(text);
    var items = (text.trim() ? [] : ['all']).concat(names);
    list.textContent = '';
    stateUI.options = items;
    items.forEach(function (name, i) {
      var li = el('li', 'ev-state-opt');
      li.id = 'evStateOpt' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('data-value', name);
      li.setAttribute('aria-selected', name === state.stateName ? 'true' : 'false');
      li.appendChild(el('span', 'ev-state-name', name === 'all' ? 'All states' : name));
      var n = name === 'all' ? 0 : (counts[name] || 0);
      if (n) li.appendChild(el('span', 'ev-state-count', plural(n, 'event')));
      else if (name !== 'all') li.classList.add('is-empty');
      list.appendChild(li);
    });
    $('evStateNone').hidden = items.length > 0;
    var sel = items.indexOf(state.stateName);
    setActive(text.trim() ? 0 : (sel > -1 ? sel : 0));
  }

  function setActive(i) {
    var opts = $('evStateList').children;
    if (!opts.length) { stateUI.active = -1; $('evStateSearch').removeAttribute('aria-activedescendant'); return; }
    i = Math.max(0, Math.min(i, opts.length - 1));
    if (stateUI.active > -1 && opts[stateUI.active]) opts[stateUI.active].classList.remove('is-active');
    stateUI.active = i;
    opts[i].classList.add('is-active');
    $('evStateSearch').setAttribute('aria-activedescendant', opts[i].id);
    var list = $('evStateList'), o = opts[i];
    if (o.offsetTop < list.scrollTop) list.scrollTop = o.offsetTop;
    else if (o.offsetTop + o.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = o.offsetTop + o.offsetHeight - list.clientHeight;
  }

  function openStates() {
    if (stateUI.open) return;
    stateUI.open = true;
    $('evStatePanel').hidden = false;
    $('evStateBtn').setAttribute('aria-expanded', 'true');
    $('evStateSearch').value = '';
    renderStateList();
    $('evStateSearch').focus();
  }

  function closeStates(focusBtn) {
    if (!stateUI.open) return;
    stateUI.open = false;
    $('evStatePanel').hidden = true;
    $('evStateBtn').setAttribute('aria-expanded', 'false');
    if (focusBtn) $('evStateBtn').focus();
  }

  /* Only names from the list are accepted; anything else falls back to All states. */
  function setStateFilter(name) {
    if (name !== 'all' && !E.isState(name)) name = 'all';
    state.stateName = name;
    $('evStateLabel').textContent = name === 'all' ? 'All states' : name;
    $('evStateBtn').classList.toggle('is-set', name !== 'all');
  }

  function chooseState(name) {
    setStateFilter(name);
    if (name !== 'all' && state.region === 'world') setRegion('india');
    closeStates(true);
    render();
    track('events_filter', { filter: 'state', value: state.stateName });
  }

  function bindStates() {
    $('evStateBtn').addEventListener('click', function () {
      if (stateUI.open) closeStates(true); else openStates();
    });
    $('evStateBtn').addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); openStates(); }
    });
    $('evStateSearch').addEventListener('input', renderStateList);
    $('evStateSearch').addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(stateUI.active + 1); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(stateUI.active - 1); }
      else if (ev.key === 'Home') { ev.preventDefault(); setActive(0); }
      else if (ev.key === 'End') { ev.preventDefault(); setActive(stateUI.options.length - 1); }
      else if (ev.key === 'Enter') {
        ev.preventDefault();
        if (stateUI.active > -1) chooseState(stateUI.options[stateUI.active]);
      } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeStates(true); }
      else if (ev.key === 'Tab') closeStates(false);
    });
    $('evStateList').addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    $('evStateList').addEventListener('click', function (ev) {
      var li = ev.target.closest('.ev-state-opt');
      if (li) chooseState(li.getAttribute('data-value'));
    });
    $('evStateList').addEventListener('mousemove', function (ev) {
      var li = ev.target.closest('.ev-state-opt');
      if (li) { var i = Array.prototype.indexOf.call(this.children, li); if (i !== stateUI.active) setActive(i); }
    });
    document.addEventListener('click', function (ev) {
      if (stateUI.open && !$('evState').contains(ev.target)) closeStates(false);
    });
  }

  function resetFilters() {
    setRegion('all');
    state.sport = 'all';
    $('evSport').value = 'all';
    setStateFilter('all');
    render();
  }

  function bindFilters() {
    var chips = Array.prototype.slice.call(document.querySelectorAll('.ev-chip'));
    chips.forEach(function (b, i) {
      b.addEventListener('click', function () {
        setRegion(b.getAttribute('data-region'));
        if (state.region === 'world') setStateFilter('all');
        render();
        track('events_filter', { filter: 'region', value: state.region });
      });
      b.addEventListener('keydown', function (ev) {
        var d = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        ev.preventDefault();
        var next = chips[(i + d + chips.length) % chips.length];
        next.focus();
        next.click();
      });
    });

    $('evSport').addEventListener('change', function () {
      var v = this.value;
      state.sport = v === 'all' || Object.prototype.hasOwnProperty.call(E.SPORTS, v) ? v : 'all';
      render();
      track('events_filter', { filter: 'sport', value: state.sport });
    });

    $('evFilters').addEventListener('submit', function (ev) { ev.preventDefault(); });

    $('evEmptyAction').addEventListener('click', function () {
      if (this.getAttribute('data-action') === 'retry') load();
      else resetFilters();
    });
  }

  /* ---------- Calendar and share links ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function compact(s) { return s.replace(/-/g, ''); }
  function nextDay(s) {
    var d = new Date(E.dayNumber(s) * 86400000 + 86400000);
    return d.toISOString().slice(0, 10);
  }
  function utcStamp(dateStr, time, addHours) {
    var p = parts(dateStr);
    var ms = Date.UTC(p.y, p.m - 1, p.d, Number(time.slice(0, 2)), Number(time.slice(3, 5))) - 330 * 60000 + (addHours || 0) * 3600000;
    var d = new Date(ms);
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z';
  }

  /* Timed single-day events get a 3-hour slot; everything else is all-day. */
  function calRange(e) {
    if (e.time && (!e.end || e.end === e.start)) {
      return { allDay: false, start: utcStamp(e.start, e.time, 0), end: utcStamp(e.start, e.time, 3) };
    }
    return { allDay: true, start: compact(e.start), end: compact(nextDay(e.end || e.start)) };
  }

  function eventLink(e) { return SITE_URL + '#' + e.id; }

  function googleCalUrl(e) {
    var r = calRange(e);
    var q = new URLSearchParams({
      action: 'TEMPLATE',
      text: e.name,
      dates: r.start + '/' + r.end,
      details: (e.description ? e.description + '\n\n' : '') + 'Official site: ' + e.url + '\nVia BMI4U: ' + eventLink(e),
      location: placeLine(e)
    });
    return 'https://calendar.google.com/calendar/render?' + q.toString();
  }

  function icsEscape(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }

  function buildIcs(e) {
    var r = calRange(e);
    var now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BMI4U//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + e.id + '@bmi4u.com',
      'DTSTAMP:' + now,
      r.allDay ? 'DTSTART;VALUE=DATE:' + r.start : 'DTSTART:' + r.start,
      r.allDay ? 'DTEND;VALUE=DATE:' + r.end : 'DTEND:' + r.end,
      'SUMMARY:' + icsEscape(e.name),
      'LOCATION:' + icsEscape(placeLine(e)),
      'DESCRIPTION:' + icsEscape((e.description ? e.description + '\n\n' : '') + 'Official site: ' + e.url),
      'URL:' + e.url,
      'END:VEVENT', 'END:VCALENDAR'
    ];
    return lines.join('\r\n') + '\r\n';
  }

  function downloadIcs(e) {
    var blob = new Blob([buildIcs(e)], { type: 'text/calendar;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = e.id + '.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function whatsappUrl(e) {
    var msg = e.name + '\n📅 ' + dateLine(e) + '\n📍 ' + cityLine(e) + '\n' + eventLink(e);
    return 'https://wa.me/?text=' + encodeURIComponent(msg);
  }

  function mapsUrl(e) {
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(placeLine(e));
  }

  /* ---------- Popup ---------- */
  var modal = $('evModal');
  var dialog = modal.querySelector('.ev-modal');

  function findEvent(id) {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id)) return null;
    for (var i = 0; i < state.all.length; i++) if (state.all[i].id === id) return state.all[i];
    return null;
  }

  function fillModal(e) {
    var sport = E.SPORTS[e.sport];
    var icon = $('evmIcon');
    icon.textContent = sport.icon;
    icon.style.background = sport.bg;

    var w = whenTag(e);
    var tag = $('evmWhen');
    tag.textContent = w.text;
    tag.className = 'ev-tag' + (w.live ? ' is-live' : '');
    $('evmTitle').textContent = e.name;

    $('evmDate').textContent = dateLine(e);
    var t = E.timing(e, state.today);
    $('evmLeft').textContent = t.ongoing ? 'Happening now' : t.daysUntil === 0 ? 'Happening today' : plural(t.daysUntil, 'day') + ' to go';
    $('evmLeft').hidden = false;

    $('evmPlace').textContent = placeLine(e);
    $('evmMap').href = mapsUrl(e);

    $('evmAboutRow').hidden = !e.description;
    $('evmAbout').textContent = e.description || '';

    var tags = $('evmTags');
    tags.textContent = '';
    tags.appendChild(el('span', 'ev-tag', sport.label));
    (e.tags || []).forEach(function (x) { tags.appendChild(el('span', 'ev-tag', x)); });

    $('evmGcal').href = googleCalUrl(e);
    $('evmWa').href = whatsappUrl(e);
    $('evmOfficial').href = e.url;
    $('evmBmiText').textContent = BMI_TIPS[e.sport] || BMI_TIPS.other;
  }

  function openModal(e, opts) {
    opts = opts || {};
    if (!inWindow(e)) return;
    if (!modal.hidden && state.openId === e.id) return;
    if (modal.hidden) state.lastFocus = opts.trigger || document.activeElement;
    state.openId = e.id;
    fillModal(e);
    modal.hidden = false;
    document.body.classList.add('ev-modal-open');
    dialog.scrollTop = 0;
    dialog.focus();
    if (opts.push) {
      history.pushState({ evModal: e.id }, '', '#' + e.id);
      state.pushed = true;
    }
    track('event_popup_open', { event_id: e.id, sport: e.sport });
  }

  function hideModal() {
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('ev-modal-open');
    state.openId = null;
    if (state.lastFocus && document.contains(state.lastFocus)) state.lastFocus.focus();
    state.lastFocus = null;
  }

  /* User closed the popup (X, Esc, outside tap). */
  function requestClose() {
    if (modal.hidden) return;
    if (state.pushed) {
      state.pushed = false;
      history.back(); // popstate hides the popup
    } else {
      history.replaceState(null, '', location.pathname + location.search);
      hideModal();
    }
  }

  function bindModal() {
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-open]');
      if (b) {
        var e = findEvent(b.getAttribute('data-open'));
        if (e) openModal(e, { push: true, trigger: b });
      }
      var tr = ev.target.closest('[data-ev-track]');
      if (tr) track('events_click', { action: tr.getAttribute('data-ev-track'), event_id: state.openId || '' });
    });

    $('evmClose').addEventListener('click', requestClose);
    modal.addEventListener('click', function (ev) { if (ev.target === modal) requestClose(); });
    $('evmIcs').addEventListener('click', function () {
      var e = findEvent(state.openId);
      if (e) downloadIcs(e);
    });

    document.addEventListener('keydown', function (ev) {
      if (modal.hidden) return;
      if (ev.key === 'Escape') { ev.preventDefault(); requestClose(); return; }
      if (ev.key !== 'Tab') return;
      var f = Array.prototype.filter.call(
        dialog.querySelectorAll('a[href], button:not([disabled])'),
        function (n) { return !n.hidden && n.offsetParent !== null; }
      );
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });

    window.addEventListener('popstate', syncFromHash);
  }

  /* Opens or closes the popup to match the URL hash (Back button, shared links). */
  function syncFromHash() {
    var id = decodeURIComponent(location.hash.slice(1));
    var e = id ? findEvent(id) : null;
    if (e) {
      openModal(e, { push: false });
    } else {
      state.pushed = false;
      hideModal();
    }
  }

  /* ---------- 30-day window (past events never show) ---------- */
  function inWindow(e) {
    var b = E.timing(e, state.today).bucket;
    return b === 'today' || b === 'week' || b === 'later';
  }

  function applyWindow() {
    state.today = E.todayIST();
    state.all = state.raw.filter(inWindow);
    writeStructuredData();
  }

  /* If the page stays open past midnight IST, drop events that have ended. */
  function checkNewDay() {
    if (!state.raw.length || E.todayIST() === state.today) return;
    applyWindow();
    fillSportSelect();
    render();
    if (state.openId && !findEvent(state.openId)) requestClose();
  }

  /* ---------- SEO: Event structured data (v1.18) ----------
     Adds a schema.org Event list for the upcoming events so Google
     can show them as event results. Invisible on the page. */
  function writeStructuredData() {
    try {
      var tz = '+05:30';
      var items = state.all.slice(0, 50).map(function (ev) {
        var start = ev.time ? ev.start + 'T' + ev.time + ':00' + tz : ev.start;
        var addr = { '@type': 'PostalAddress', addressCountry: ev.country };
        if (ev.city) addr.addressLocality = ev.city;
        if (ev.state) addr.addressRegion = ev.state;
        var item = {
          '@type': 'SportsEvent',
          name: ev.name,
          startDate: start,
          eventStatus: 'https://schema.org/EventScheduled',
          eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
          location: { '@type': 'Place', name: ev.venue || ev.city || ev.country, address: addr },
          description: ev.description,
          url: 'https://bmi4u.com/events.html#' + encodeURIComponent(ev.id)
        };
        if (ev.end) item.endDate = ev.end;
        if (ev.url) item.sameAs = ev.url;
        return item;
      });
      var el = document.getElementById('evStructuredData');
      if (!items.length) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement('script');
        el.type = 'application/ld+json';
        el.id = 'evStructuredData';
        document.head.appendChild(el);
      }
      el.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': items });
    } catch (e) { /* never break the page for SEO data */ }
  }

  /* ---------- Loading ---------- */
  function setLoading(on) {
    $('evLoading').hidden = !on;
    $('evLists').setAttribute('aria-busy', on ? 'true' : 'false');
  }

  function showUpdated(data) {
    var u = data && typeof data.updated === 'string' && E.isRealDate(data.updated) ? data.updated : null;
    $('evUpdated').textContent = u ? 'List updated ' + fmtDate(u).slice(5) + '.' : '';
  }

  function load() {
    setLoading(true);
    $('evEmpty').hidden = true;
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, LOAD_TIMEOUT_MS);

    fetch(DATA_URL + '?t=' + Date.now(), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        clearTimeout(timer);
        var res = E.parseEvents(data);
        if (res.errors.length && window.console) console.warn('[BMI4U events] skipped invalid entries:', res.errors);
        state.raw = res.events;
        applyWindow();
        showUpdated(data);
        setLoading(false);
        fillSportSelect();
        render();
        loadScores();
        if (location.hash) {
          syncFromHash();
          if (state.openId) history.replaceState({ evModal: state.openId }, '', location.href);
          else history.replaceState(null, '', location.pathname + location.search);
        }
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (window.console) console.warn('[BMI4U events] could not load events:', err);
        state.all = [];
        setLoading(false);
        Object.keys(groups).forEach(function (k) { groups[k].hidden = true; });
        $('evResults').textContent = '';
        showEmpty('We couldn’t load events', 'Please check your internet connection and try again.', 'retry');
      });
  }

  setRegion('all');
  bindFilters();
  bindStates();
  setInterval(checkNewDay, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkNewDay(); });
  bindModal();
  bindScoreTiles();
  load();
})();
