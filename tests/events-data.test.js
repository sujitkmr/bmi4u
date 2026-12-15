/* Unit tests for js/events-data.js. Run: node --test tests/*.test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/events-data.js');

const good = () => ({
  id: 'sample-run-2027', name: 'Sample Run', sport: 'running', region: 'india',
  start: '2027-01-10', city: 'Pune', state: 'Maharashtra', country: 'India', url: 'https://example.org/'
});

test('valid event passes', () => assert.deepStrictEqual(E.validateEvent(good()), []));

test('rejects bad fields', () => {
  const cases = {
    id: ['Bad ID', 'a--b', '', 'x'.repeat(81)],
    name: ['', '   ', 'x'.repeat(101), 5],
    sport: ['golfing', undefined],
    region: ['asia', undefined],
    start: ['2027-02-30', '10-01-2027', '2027-1-1', undefined],
    city: ['', undefined],
    country: [''],
    url: ['http://example.org', 'javascript:alert(1)', 'not a url', 'https://user:pw@example.org/', undefined]
  };
  for (const [k, vals] of Object.entries(cases)) {
    for (const v of vals) {
      const e = good(); e[k] = v;
      assert.ok(E.validateEvent(e).length > 0, `${k}=${JSON.stringify(v)} should fail`);
    }
  }
  assert.ok(E.validateEvent(null).length);
  assert.ok(E.validateEvent([]).length);
});

test('optional fields are checked when present', () => {
  const bad = [['time', '25:00'], ['time', '7:30'], ['end', '2027-01-09'], ['end', '2027-05-01'],
    ['description', 'x'.repeat(241)], ['tags', ['a', '']], ['tags', 'a'], ['venue', '']];
  for (const [k, v] of bad) { const e = good(); e[k] = v; assert.ok(E.validateEvent(e).length, k + ' ' + v); }
  const ok = good(); ok.time = '19:30'; ok.end = '2027-01-12'; ok.tags = ['10K']; ok.venue = 'Stadium';
  assert.deepStrictEqual(E.validateEvent(ok), []);
});

test('region and country must agree', () => {
  const a = good(); a.country = 'Australia';
  assert.ok(E.validateEvent(a).length);
  const b = good(); b.region = 'world';
  assert.ok(E.validateEvent(b).length);
});

test('parseEvents keeps valid, drops invalid and duplicates', () => {
  const r = E.parseEvents({ events: [good(), good(), Object.assign(good(), { id: 'other', sport: 'x' }), Object.assign(good(), { id: 'ok-2' })] });
  assert.strictEqual(r.events.length, 2);
  assert.strictEqual(r.errors.length, 2);
  assert.ok(E.parseEvents({}).errors.length);
  assert.ok(E.parseEvents(null).errors.length);
});

test('IST today rolls over at 18:30 UTC', () => {
  assert.strictEqual(E.todayIST(new Date('2026-12-15T18:29:00Z')), '2026-12-15');
  assert.strictEqual(E.todayIST(new Date('2026-12-15T18:30:00Z')), '2026-12-16');
});

test('timing buckets', () => {
  const t = '2026-12-15';
  const at = (start, end) => E.timing(Object.assign(good(), { start, end }), t).bucket;
  assert.strictEqual(at('2026-12-14'), 'past');
  assert.strictEqual(at('2026-12-15'), 'today');
  assert.strictEqual(at('2026-12-10', '2026-12-16'), 'today');
  assert.strictEqual(at('2026-12-16'), 'week');
  assert.strictEqual(at('2026-12-21'), 'week');
  assert.strictEqual(at('2026-12-22'), 'later');
  assert.strictEqual(at('2027-01-14'), 'later');
  assert.strictEqual(at('2027-01-15'), 'future');
  assert.ok(E.timing(Object.assign(good(), { start: '2026-12-14', end: '2026-12-16' }), t).ongoing);
});

test('groupEvents sorts by date then time', () => {
  const a = Object.assign(good(), { id: 'a', start: '2026-12-17', time: '19:30' });
  const b = Object.assign(good(), { id: 'b', start: '2026-12-17', time: '17:00' });
  const c = Object.assign(good(), { id: 'c', start: '2026-12-16' });
  const g = E.groupEvents([a, b, c], '2026-12-15');
  assert.deepStrictEqual(g.week.map((e) => e.id), ['c', 'b', 'a']);
});

test('state list and search', () => {
  assert.strictEqual(E.STATES.length, 36);
  assert.deepStrictEqual(E.searchStates('  west   BENGAL '), ['West Bengal']);
  assert.strictEqual(E.searchStates('pradesh').length, 5);
  assert.strictEqual(E.searchStates('').length, 36);
  assert.deepStrictEqual(E.searchStates('<script>'), []);
  assert.ok(E.isState('Kerala'));
  assert.ok(!E.isState('kerala'));
  assert.ok(!E.isState('Mumbai'));
});

test('state is required for India events and only allowed for India', () => {
  const a = good(); delete a.state;
  assert.ok(E.validateEvent(a).length);
  const b = good(); b.state = 'Bombay';
  assert.ok(E.validateEvent(b).length);
  const c = Object.assign(good(), { region: 'world', country: 'Australia', state: 'Victoria' });
  assert.ok(E.validateEvent(c).length);
  delete c.state;
  assert.deepStrictEqual(E.validateEvent(c), []);
});

test('matches filters by region, sport and state', () => {
  const e = good();
  assert.ok(E.matches(e, { region: 'all', sport: 'all', state: 'all' }));
  assert.ok(E.matches(e, { region: 'india', sport: 'running', state: 'Maharashtra' }));
  assert.ok(!E.matches(e, { region: 'world' }));
  assert.ok(!E.matches(e, { sport: 'cricket' }));
  assert.ok(!E.matches(e, { state: 'Kerala' }));
});

test('shipped data/events.json is valid', () => {
  const r = E.parseEvents(require('../data/events.json'));
  assert.deepStrictEqual(r.errors, []);
  assert.ok(r.events.length > 0);
});
