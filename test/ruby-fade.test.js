import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, next, show } from '../lib/session.js';
import { review } from '../lib/fsrs.js';

const T0 = new Date('2026-10-19T09:00:00Z');
const POINT = 'ja/ni-de';
const j1 = { id: 'j1', usage: 'ni-destination', ja: '家に帰る', gapAt: [1, 2], form: 'に', accepted: ['ni'], ruby: '家【いえ】に帰【かえ】る', en: 'x', source: 'T', licence: 'L' };
const KAERU = { point: 'ja/vocab', word: '帰る', reading: 'かえる', parts: [{ t: '帰', rt: 'かえ' }, { t: 'る' }], meaning: 'to return', sentence: 'j1', added: T0.toISOString() };
const stable = days => ({ ...review(null, 'good', T0), stability: days, due: '2027-01-01T00:00:00Z' });   // not due: the sentence is served, not the word
const payload = (cards, s = j1) => {
  const data = { sentences: [s], cards, log: [] };
  return show(data, next(data, fresh(POINT), T0));
};
const known = item => [...item.ruby.before, ...item.ruby.after].flatMap(g => g.parts).filter(p => p.known);

test('a mature card marks its reading known in other sentences', () => {
  const item = payload([{ ...KAERU, state: stable(30) }]);
  assert.deepEqual(known(item), [{ t: '帰', rt: 'かえ', known: true }]);
  assert.equal(item.ruby.before.flatMap(g => g.parts).find(p => p.t === '家').known, undefined);
});

test('a young card marks nothing', () => {
  const young = payload([{ ...KAERU, state: stable(20.9) }]);
  assert.deepEqual(known(young), []);
  assert.ok(!JSON.stringify(young).includes('known'));
});

test('the same kanji with another reading is not marked', () => {
  const other = payload([{ ...KAERU, state: stable(30) }], { ...j1, ruby: '家【いえ】に帰【き】る' });
  assert.deepEqual(known(other), []);
});

test('Spanish payloads are unchanged', () => {
  const es = { id: 'e1', usage: 'ser-identity', es: 'Yo soy alguien.', form: 'soy', en: 'x', source: 'T', licence: 'L' };
  const data = { sentences: [es], cards: [{ ...KAERU, state: stable(30) }], log: [] };
  const item = show(data, next(data, fresh(), T0));
  assert.equal(item.ruby, undefined);
  assert.ok(!JSON.stringify(item).includes('known'));
});
