import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGS, POINTS, kit } from '../lib/points.js';
import { usages } from '../scripts/seed.js';
import { USES, TITLES } from '../web/uses.js';

const points = Object.entries(POINTS);

test('usage ids are unique across all points', () => {
  const all = points.flatMap(([, p]) => p.usages);
  assert.equal(new Set(all).size, all.length);
});

test("each point's usages are the ones its grammar page lists, in its order", () => {
  for (const [point, p] of points) {
    const page = readFileSync(new URL(`../grammar/${point}.md`, import.meta.url), 'utf8');
    assert.deepEqual(p.usages, usages(page).map(u => u.id), point);
  }
});

test("each point's language is known and it has a grader", () => {
  for (const [point, p] of points) {
    assert.ok(Object.hasOwn(LANGS, p.lang), point);
    assert.equal(typeof p.grade, 'function', point);
  }
});

test('each language has its kit: name, ruby, word cards and, for zh, dictionary taps', () => {
  assert.deepEqual(LANGS, {
    es: { name: 'Español', ruby: false, words: 'sentence' },
    ja: { name: '日本語', ruby: 'furigana', words: 'ruby' },
    zh: { name: '中文', ruby: 'pinyin', words: null, lookup: true },
  });
});

test('kit() returns a known language and throws TypeError for anything else', () => {
  assert.equal(kit('zh'), LANGS.zh);
  for (const bad of ['fr', '__proto__', 'toString', undefined]) {
    assert.throws(() => kit(bad), { name: 'TypeError', message: `Unknown language: ${String(bad)}` });
  }
});

test('LANGS lists es, ja and zh in that order', () => {
  assert.deepEqual(Object.keys(LANGS), ['es', 'ja', 'zh']);
});

test('each point has a title on the pages and each usage a name (web/uses.js)', () => {
  for (const [point, p] of points) {
    assert.ok(Object.hasOwn(TITLES, point), point);
    for (const u of p.usages) assert.ok(Object.hasOwn(USES, u), u);
  }
});
