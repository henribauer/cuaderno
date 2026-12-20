import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripRuby, rubyParts } from '../lib/ruby.js';

const plain = '家に帰る';

test('each kanji run carries its reading, the rest stays plain, in order', () => {
  assert.equal(stripRuby('家【いえ】に帰【かえ】る'), plain);
  assert.deepEqual(rubyParts('家【いえ】に帰【かえ】る', plain), [{ t: '家', rt: 'いえ' }, { t: 'に' }, { t: '帰', rt: 'かえ' }, { t: 'る' }]);
});

test('a ruby that does not strip back to the sentence gives null', () => {
  for (const ruby of ['家【いえ】へ帰【かえ】る', '家【いえ】に帰【かえ】る。', '家【いえ】に']) assert.equal(rubyParts(ruby, plain), null, ruby);
});

test('a reading with a kanji or a Latin letter gives null; katakana and ー are kana', () => {
  for (const ruby of ['家【家】に帰【かえ】る', '家【ie】に帰【かえ】る', '家【いえ】に帰【かえa】る']) assert.equal(rubyParts(ruby, plain), null, ruby);
  assert.deepEqual(rubyParts('珈琲【コーヒー】を飲【の】む', '珈琲を飲む').map(p => p.rt), ['コーヒー', undefined, 'の', undefined]);
});

test('no brackets at all gives null', () => {
  assert.equal(rubyParts(plain, plain), null);
});

test('a full-width bracket inside the reading gives null', () => {
  for (const ruby of ['家【い【え】に帰【かえ】る', '家【い】え】に帰【かえ】る', '家【いえ】】に帰【かえ】る']) assert.equal(rubyParts(ruby, plain), null, ruby);
});

test('both sides are compared in NFC; a ruby that is not a string gives null', () => {
  const ja = '電車で来た';
  assert.deepEqual(rubyParts('電車【でんしゃ】で来【き】た'.normalize('NFD'), ja.normalize('NFD'))[0], { t: '電車', rt: 'でんしゃ' });
  for (const ruby of [undefined, null, 42, {}]) assert.equal(rubyParts(ruby, ja), null, String(ruby));
});

test('pinyin: one Han character per group, one lowercase syllable', () => {
  assert.deepEqual(rubyParts('我【wǒ】不【bù】', '我不', 'pinyin'), [{ t: '我', rt: 'wǒ' }, { t: '不', rt: 'bù' }]);
  for (const [ruby, p] of [['老师【lǎoshī】', '老师'], ['我【wo3】', '我'], ['我【わ】', '我'], ['我【Wǒ】', '我']]) assert.equal(rubyParts(ruby, p, 'pinyin'), null, ruby);
  assert.throws(() => rubyParts('我【wǒ】', '我', 'bogus'), TypeError);
});
