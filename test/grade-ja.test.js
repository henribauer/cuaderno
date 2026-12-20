import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeJa, RULES_JA } from '../lib/grade-ja.js';

const s = (accepted, usage = 'ni-destination', form = accepted[0] === 'de' ? 'で' : 'に') => ({ id: 'j1', usage, form, accepted });
const good = { verdict: 'correct', rating: 'good', done: true };
const [hint, why] = RULES_JA['ni-destination'];

test('kana, katakana, romaji, full-width and padding all pass', () => {
  for (const typed of ['ni', 'に', 'ニ', 'ｎｉ', ' NI。', 'N I']) assert.deepEqual(gradeJa(s(['ni']), typed), good, typed);
});

test('で passes: NFD would split it into て plus a mark', () => {
  for (const typed of ['で', 'デ', 'de']) assert.deepEqual(gradeJa(s(['de'], 'de-means'), typed), good, typed);
});

test('he and へ pass only when accepted', () => {
  for (const typed of ['he', 'へ']) {
    assert.equal(gradeJa(s(['ni', 'he']), typed).verdict, 'correct', typed);
    assert.deepEqual(gradeJa(s(['ni']), typed), { verdict: 'wrong', rating: null, done: false, hint }, typed);
  }
});

test('a correct answer after a hint is Hard', () => {
  assert.deepEqual(gradeJa(s(['ni']), 'に', { retry: true }), { verdict: 'correct', rating: 'hard', done: true });
});

test('wrong then wrong on retry is Again with a correction', () => {
  assert.deepEqual(gradeJa(s(['ni']), 'で'), { verdict: 'wrong', rating: null, done: false, hint });
  assert.deepEqual(gradeJa(s(['ni']), 'で', { retry: true }), { verdict: 'wrong', rating: 'again', done: true, reason: why, correction: `に: ${why}` });
});

test('other kana or letters are wrong, not refused', () => {
  for (const typed of ['xyz', 'のに', 'ヲ', 'ni de', 'のゝ', 'ゞ']) assert.equal(gradeJa(s(['ni']), typed).verdict, 'wrong', typed);
});

test('not kana or romaji: 400 and no verdict', () => {
  for (const typed of ['二', '2', 'ní', 'に二', 'ni!', '＠']) {
    assert.throws(() => gradeJa(s(['ni']), typed), { status: 400, message: 'Type the particle in kana or romaji.' }, typed);
  }
});

test('nothing typed: 400', () => {
  for (const typed of ['', '  ', '。', 42, null, undefined, ['ni']]) {
    assert.throws(() => gradeJa(s(['ni']), typed), { status: 400, message: 'Type an answer first.' }, String(typed));
  }
});

test('a bad accepted set or usage is a TypeError', () => {
  for (const accepted of [undefined, [], 'ni', ['wo'], ['ni', 1], [''] ]) assert.throws(() => gradeJa(s(accepted, 'ni-destination', 'に'), 'ni'), TypeError, JSON.stringify(accepted));
  assert.throws(() => gradeJa(s(['ni'], 'nope'), 'ni'), TypeError);
  assert.throws(() => gradeJa(s(['ni'], 'toString'), 'ni'), TypeError);
});
