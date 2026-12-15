#!/usr/bin/env node
/* Checks data/events.json with the same rules the Events page uses.
   Usage: node scripts/validate-events.js [--min-upcoming N]
   Exits 1 if any event is invalid, or if fewer than N events
   (default 0 = no check) fall inside the next 30 days. */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../js/events-data.js');

const file = path.join(__dirname, '..', 'data', 'events.json');
const argIdx = process.argv.indexOf('--min-upcoming');
const minUpcoming = argIdx > -1 ? Number(process.argv[argIdx + 1]) || 0 : 0;

let data;
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
  console.error('✗ data/events.json is missing or not valid JSON: ' + err.message);
  process.exit(1);
}

const res = E.parseEvents(data);
let failed = false;
if (res.errors.length) {
  failed = true;
  console.error('✗ ' + res.errors.length + ' invalid event(s):');
  res.errors.forEach((e) => console.error('  - ' + e));
}
if (typeof data.updated !== 'string' || !E.isRealDate(data.updated)) {
  failed = true;
  console.error('✗ "updated" must be a date YYYY-MM-DD');
}

const today = E.todayIST();
const g = E.groupEvents(res.events, today);
const upcoming = g.today.length + g.week.length + g.later.length;
const past = res.events.filter((e) => E.timing(e, today).bucket === 'past').length;
console.log(`✓ ${res.events.length} valid event(s). As of ${today} IST: today ${g.today.length}, this week ${g.week.length}, later ${g.later.length}, already over ${past}.`);

if (minUpcoming && upcoming < minUpcoming) {
  failed = true;
  console.error(`✗ Only ${upcoming} event(s) in the next ${E.WINDOW_DAYS} days (want at least ${minUpcoming}). Please add new events to data/events.json.`);
}
process.exit(failed ? 1 : 0);
