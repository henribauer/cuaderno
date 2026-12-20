import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ts from 'ts-fsrs';
import { VERSION, WEIGHTS, PARAMS, review, retrievability } from '../lib/fsrs.js';

const NOW = new Date('2026-10-18T10:00:00Z');
const plus = (d, ms) => new Date(d.getTime() + ms).toISOString();
const MIN = 60000;

test('weights and version are pinned', () => {
  assert.deepEqual(WEIGHTS, [...ts.default_w]);
  assert.equal(WEIGHTS.length, 21);
  assert.equal(VERSION, 'v5.4.2 using FSRS-6.0');
});

test('PARAMS carries the Q11 settings', () => {
  assert.deepEqual([...PARAMS.w], WEIGHTS);
  assert.equal(PARAMS.request_retention, 0.9);
  assert.equal(PARAMS.maximum_interval, 36500);
  assert.equal(PARAMS.enable_fuzz, true);
  assert.equal(PARAMS.enable_short_term, true);
  assert.deepEqual(PARAMS.learning_steps, ['1m', '10m']);
  assert.deepEqual(PARAMS.relearning_steps, ['10m']);
});

test('new card steps', () => {
  for (const [r, m] of [['again', 1], ['hard', 6], ['good', 10]]) {
    const s = review(null, r, NOW);
    assert.equal(s.due, plus(NOW, m * MIN), r);
    assert.equal(s.state, 'learning');
  }
});

test('new -> good -> good graduates to review', () => {
  const a = review(null, 'good', NOW);
  const b = review(a, 'good', new Date(a.due));
  assert.equal(b.state, 'review');
  assert.equal(b.scheduledDays, 2);
});

function longCard() {
  let s = review(null, 'good', NOW);
  let t = new Date(s.due);
  for (let i = 0; i < 6; i++) {
    s = review(s, 'good', t);
    t = new Date(s.due);
  }
  return { s, t };
}

test('lapse sends a review card to relearning', () => {
  const { s, t } = longCard();
  assert.equal(s.state, 'review');
  const l = review(s, 'again', t);
  assert.equal(l.state, 'relearning');
  assert.equal(l.due, plus(t, 10 * MIN));
  assert.equal(l.lapses, s.lapses + 1);
});

test('easy on a new card graduates to review with WEIGHTS[3]', () => {
  const s = review(null, 'easy', NOW);
  assert.equal(s.state, 'review');
  assert.equal(s.stability, WEIGHTS[3]);
  assert.equal(s.scheduledDays, 10);
  assert.equal(s.due, plus(NOW, 10 * 24 * 60 * MIN));
});

test('only again/hard/good/easy are accepted', () => {
  for (const r of ['Easy', 4, undefined, ['good'], 'toString', '__proto__']) assert.throws(() => review(null, r, NOW), Error);
});

test('snapshot survives JSON', () => {
  const s = review(null, 'good', NOW);
  const parsed = JSON.parse(JSON.stringify(s));
  assert.deepEqual(parsed, s);
  const t = new Date(s.due);
  assert.deepEqual(review(parsed, 'good', t), review(s, 'good', t));
});

test('fuzz is deterministic and on', () => {
  const { s, t } = longCard();
  assert.ok(s.scheduledDays >= 10, `interval ${s.scheduledDays}`);
  assert.equal(review(s, 'good', t).due, review(s, 'good', t).due);
  const days = new Set();
  for (let i = 0; i < 20; i++) days.add(review(s, 'good', new Date(t.getTime() + i * 7)).scheduledDays);
  assert.ok(days.size > 1, 'fuzz should vary scheduledDays');
});

test('retrievability', () => {
  assert.equal(retrievability(null, NOW), 1);
  const s = review(null, 'good', NOW);
  const r = retrievability(s, new Date(plus(NOW, 86400000)));
  assert.ok(r > 0 && r <= 1);
});
