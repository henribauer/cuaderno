import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practiceDays } from '../lib/calendar.js';

process.env.TZ = 'Pacific/Auckland';   // far from UTC, so a day taken from UTC would fail D5 wherever this runs

// Local parts only, so the day is the same in any zone the test runs in.
const local = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const rated = at => ({ at: at.toISOString(), point: 'es/ser-estar', usage: 'ser-identity', sentence: 's1', rating: 'good' });
const at = days => Object.fromEntries(days.map(({ date, count }) => [date, count]));

test('D1: counts rated entries and zh/read entries per local day; flags and story opens do not count', () => {
  const now = local(2026, 10, 21);   // a Wednesday
  const log = [
    rated(local(2026, 10, 21, 8)),
    rated(local(2026, 10, 21, 9)),
    { at: local(2026, 10, 21, 10).toISOString(), point: 'zh/read', sentence: 'r1' },
    { at: local(2026, 10, 20, 10).toISOString(), point: 'es/ser-estar', flag: 'wrong' },
    { at: local(2026, 10, 19, 10).toISOString(), point: 'zh/char', char: '好', story: 'opened' },
    { at: local(2026, 10, 18, 10).toISOString(), point: 'es/ser-estar', usage: 'ser-identity', sentence: 's2' },
  ];
  const days = at(practiceDays({ log, sentences: [], cards: [] }, now));
  assert.equal(days['2026-10-21'], 3);
  assert.equal(days['2026-10-20'], 0);
  assert.equal(days['2026-10-19'], 0);
  assert.equal(days['2026-10-18'], 0);
});

test('D1: the last 91 days ending today, across a clock change, missing days 0', () => {
  const days = practiceDays({ log: [], sentences: [], cards: [] }, local(2026, 11, 2));
  assert.equal(days.length, 91);
  assert.equal(days[0].date, '2026-08-04');
  assert.equal(days.at(-1).date, '2026-11-02');
  assert.equal(new Set(days.map(d => d.date)).size, 91);
  assert.ok(days.every(d => d.count === 0));
});

test('D1: an empty log still returns the days, all 0', () => {
  const days = practiceDays({ log: [], sentences: [], cards: [] }, local(2026, 10, 2));
  assert.ok(days.length > 0);
  assert.ok(days.every(d => d.count === 0));
});

test('D5: local midnight ends the day, a 00:30 local check sees yesterday\'s late entry', () => {
  const now = local(2026, 10, 18, 0, 30);
  const log = [rated(local(2026, 10, 17, 23, 55)), rated(local(2026, 10, 18, 0, 5))];
  const days = at(practiceDays({ log, sentences: [], cards: [] }, now));
  assert.equal(days['2026-10-17'], 1);
  assert.equal(days['2026-10-18'], 1);
  assert.ok(!('2026-10-19' in days));
});
