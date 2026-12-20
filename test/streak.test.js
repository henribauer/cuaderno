import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { companion, dayKey, mastery, zone } from '../lib/streak.js';

// Wednesday 20261021, 10:00 in Berlin. Entries at noon UTC on the given dates.
const NOW = new Date('2026-10-21T08:00:00Z');
const TZ = 'Europe/Berlin';
const rated = date => ({ at: `${date}T12:00:00Z`, point: 'es/ser-estar', usage: 'u', sentence: 's', rating: 'good' });
const run = (dates, extra = []) => companion({ log: [...dates.map(rated), ...extra], cards: [], sentences: [] }, NOW, TZ);

test('B1: no practice at all: nothing done, no streak, the rest day free', () => {
  assert.deepEqual(run([]), { done: 0, streak: 0, restLeft: true, goal: null, met: false });
});

test('B1: done counts today\'s counted entries; flags and story opens do not count', () => {
  const r = run(['2026-10-21', '2026-10-21'], [
    { at: '2026-10-21T07:00:00Z', point: 'zh/read', sentence: 'r' },
    { at: '2026-10-21T07:00:00Z', point: 'es/ser-estar', flag: 'wrong' },
    { at: '2026-10-21T07:00:00Z', point: 'zh/char', char: '好', story: 'opened' },
  ]);
  assert.equal(r.done, 3);
  assert.equal(r.streak, 1);
});

test('B2: days in a row count; today not yet practised does not break the streak', () => {
  assert.equal(run(['2026-10-19', '2026-10-20', '2026-10-21']).streak, 3);
  assert.deepEqual(run(['2026-10-19', '2026-10-20']), { done: 0, streak: 2, restLeft: true, goal: null, met: false });
});

test('B3: one missed day a week is a rest: it keeps the streak, adds nothing, and uses the week\'s rest', () => {
  assert.deepEqual(run(['2026-10-19', '2026-10-21']), { done: 1, streak: 2, restLeft: false, goal: null, met: true });   // Tue missed
  assert.equal(run(['2026-10-18', '2026-10-21']).streak, 1);                                     // Mon and Tue missed: broken
});

test('B3: each Monday-to-Sunday week has its own rest', () => {
  // Week of 1012: Thu 1015 missed. Week of 1019: Mon 1019 missed. Both rests used, one per week.
  const r = run(['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-16', '2026-10-17', '2026-10-18', '2026-10-20', '2026-10-21']);
  assert.deepEqual(r, { done: 1, streak: 8, restLeft: false, goal: null, met: true });
  // Two misses in the week of 1012 (Wed and Thu): the streak stops after the later one.
  assert.equal(run(['2026-10-12', '2026-10-13', '2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21']).streak, 6);
});

test('B3: days before the first practice use no rest', () => {
  assert.deepEqual(run(['2026-10-21']), { done: 1, streak: 1, restLeft: true, goal: null, met: true });
  assert.deepEqual(run(['2026-10-20']), { done: 0, streak: 1, restLeft: true, goal: null, met: false });
});

test('B4: days are the learner\'s: 00:30 in Berlin is the new day, not UTC\'s previous one', () => {
  const late = { at: '2026-10-20T22:30:00Z', point: 'es/ser-estar', rating: 'good' };   // 00:30 on 1021 in Berlin
  assert.equal(companion({ log: [late], cards: [], sentences: [] }, NOW, TZ).done, 1);
  assert.equal(companion({ log: [late], cards: [], sentences: [] }, NOW, 'UTC').done, 0);
  assert.equal(dayKey(new Date('2026-10-20T22:30:00Z'), TZ), '2026-10-21');
});

test('B4: zone() takes only zones Intl knows', () => {
  assert.equal(zone('Europe/Berlin'), 'Europe/Berlin');
  for (const bad of [undefined, '', 'Not/AZone', 'x'.repeat(65), 42]) assert.equal(zone(bad), undefined);
});

test('B5: the page builds Bob without innerHTML; his motion is transform and opacity only and stops under reduced motion', () => {
  for (const f of ['bob.js', 'buddy.js', 'tour.js']) assert.doesNotMatch(readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML|eval\(/, f);
  const css = readFileSync(new URL('../web/bob.css', import.meta.url), 'utf8');
  const bobCss = css;
  for (const [, body] of bobCss.matchAll(/@keyframes [\w-]+ \{([\s\S]*?\})\s*\}/g))
    for (const [, prop] of body.matchAll(/([a-z-]+):/g)) assert.ok(['transform', 'opacity'].includes(prop), prop);
  assert.match(bobCss, /prefers-reduced-motion: reduce\) \{ \.bob \* \{ animation: none !important; \} \}/);
});

test('M1: a word is known when marked known or held 21 days on both sides; characters count apart; class words count', () => {
  const held = { stability: 30 }, young = { stability: 5, reps: 2 };
  const cards = [
    { point: 'es/vocab', word: 'a', state: held, targetState: held },
    { point: 'es/vocab', word: 'b', state: held, targetState: young },          // one side only: not yet, but learning
    { point: 'es/vocab', word: 'c', known: '2026-10-01T00:00:00Z' },             // "I know this"
    { point: 'es/vocab', word: 'd', list: 'class', state: held, targetState: held },
    { point: 'ja/vocab', word: 'e', state: held, targetState: held },
    { point: 'zh/char', char: '好', state: held }, { point: 'zh/char', char: '我', state: young },
    { point: 'es/ser-estar', usage: 'ser-identity', state: held },                // grammar: not a word
  ];
  assert.deepEqual(mastery({ cards, log: [], sentences: [] }), { words: { es: 3, ja: 1, zh: 0 }, learning: { es: 1, ja: 0, zh: 0 }, chars: 1, total: 5 });
});

test('M2: Bob\'s items unlock in order at fixed milestones, and the page names the next one', () => {
  const js = readFileSync(new URL('../web/bob.js', import.meta.url), 'utf8');
  const ats = [...js.matchAll(/\{ at: (\d+), name: '([^']+)' \}/g)].map(m => Number(m[1]));
  assert.deepEqual(ats, [10, 25, 50, 100, 250]);
});

// 20261208: the daily goal.
const day = (date, n) => Array.from({ length: n }, (_, k) => ({ ...rated(date), at: `${date}T12:0${k % 10}:00Z` }));
const withGoal = (entries, goal) => companion({ log: entries, cards: [], sentences: [], goal }, NOW, TZ);

test('G1: with a goal, a day counts once it holds the goal\'s answers; days before the goal was set count with one', () => {
  const goal = { answers: 10, since: '2026-10-20' };
  // 1018 and 1019 before the goal: one answer each is enough. 1020: 10 answers. Today 1021: 3 of 10, not met yet.
  const r = withGoal([...day('2026-10-18', 1), ...day('2026-10-19', 1), ...day('2026-10-20', 10), ...day('2026-10-21', 3)], goal);
  assert.deepEqual(r, { done: 3, streak: 3, restLeft: true, goal: 10, met: false });
  assert.equal(withGoal([...day('2026-10-20', 10), ...day('2026-10-21', 10)], goal).met, true);
  assert.equal(withGoal([...day('2026-10-20', 10), ...day('2026-10-21', 10)], goal).streak, 2);
});

test('G2: a day under the goal is not a practised day: it takes the week\'s rest', () => {
  const goal = { answers: 10, since: '2026-10-01' };
  const r = withGoal([...day('2026-10-19', 10), ...day('2026-10-20', 2)], goal);
  assert.equal(r.streak, 1);
  assert.equal(r.restLeft, false);
});

test('G3: a goal that is no choice, or has no date, is no goal; the cue comes back', () => {
  assert.equal(withGoal(day('2026-10-21', 1), { answers: 7, since: '2026-10-01' }).goal, null);
  assert.equal(withGoal(day('2026-10-21', 1), { answers: 10 }).met, true);
  assert.equal(withGoal(day('2026-10-21', 1), { answers: 10, since: '2026-10-01', cue: 'after coffee' }).cue, 'after coffee');
});
