/* Unit tests for js/scores-data.js. Run: node --test tests/*.test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/scores-data.js');

const ok = () => ({ status: 'live', summary: 'India 245/4', teams: [{ name: 'India', short: 'IND', score: '245/4', detail: '42.1 ov', batting: true }, { name: 'Sri Lanka' }], updatedAt: '2026-12-16T10:30:00+05:30' });

test('valid score passes', () => assert.deepStrictEqual(S.validateScore(ok()), []));

test('rejects bad scores', () => {
  const bad = [['status', 'playing'], ['updatedAt', 'today'], ['updatedAt', undefined], ['summary', 'x'.repeat(121)],
    ['teams', []], ['teams', [{ name: 'A' }, { name: 'B' }, { name: 'C' }]], ['teams', [{ score: '1' }]],
    ['highlights', [{ label: 'x' }]], ['sourceUrl', 'http://x.org'], ['sourceUrl', 'javascript:alert(1)']];
  for (const [k, v] of bad) { const s = ok(); s[k] = v; assert.ok(S.validateScore(s).length, k + '=' + JSON.stringify(v)); }
  assert.ok(S.validateScore({ status: 'live', updatedAt: '2026-12-16T10:30:00Z' }).length, 'needs content');
  assert.ok(S.validateScore(null).length);
});

test('parseScores keeps only known, valid ids', () => {
  const r = S.parseScores({ scores: { 'a-b': ok(), 'c-d': ok(), 'Bad Id': ok(), 'e-f': { status: 'x' } } }, { 'a-b': true, 'e-f': true });
  assert.deepStrictEqual(Object.keys(r.scores), ['a-b']);
  assert.strictEqual(r.errors.length, 3);
  assert.ok(S.parseScores({}).errors.length);
});

test('tile line and live/stale', () => {
  assert.strictEqual(S.tileLine(ok()), 'IND 245/4 (42.1 ov) v Sri Lanka');
  assert.strictEqual(S.tileLine({ status: 'result', summary: 'India won by 5 wickets', updatedAt: '2026-12-16T10:30:00Z' }), 'India won by 5 wickets');
  assert.ok(S.isLive(ok()));
  assert.ok(!S.isStale(ok(), new Date('2026-12-16T06:00:00Z')));
  assert.ok(S.isStale(ok(), new Date('2026-12-16T09:00:00Z')));
});

test('shipped data/scores.json is valid', () => {
  const r = S.parseScores(require('../data/scores.json'), Object.fromEntries(require('../data/events.json').events.map((e) => [e.id, true])));
  assert.deepStrictEqual(r.errors, []);
});

test('widget slug is optional and must be a safe slug', () => {
  const base = { status: 'live', summary: 'x', updatedAt: '2026-12-16T10:00:00Z' };
  assert.deepStrictEqual(S.validateScore(Object.assign({}, base, { widget: 'india-vs-sri-lanka-2nd-odi' })), []);
  assert.ok(S.validateScore(Object.assign({}, base, { widget: '../evil' })).length);
  assert.ok(S.validateScore(Object.assign({}, base, { widget: 'a"onload' })).length);
});
