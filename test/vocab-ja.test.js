import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segments, reading, pick } from '../lib/vocab-ja.js';
import { rubyParts } from '../lib/ruby.js';

const groups = ruby => segments(rubyParts(ruby, ruby.replace(/【[^】]*】/g, '')));

test('J9: 家に帰る splits into 家 / に / 帰る with their readings', () => {
  const g = groups('家【いえ】に帰【かえ】る');
  assert.deepEqual(g.map(x => x.word), ['家', 'に', '帰る']);
  assert.deepEqual(g.map(reading), ['いえ', 'に', 'かえる']);
  assert.deepEqual(g[2].parts, [{ t: '帰', rt: 'かえ' }, { t: 'る' }]);
});

test('punctuation is a group without a word', () => {
  const g = groups('家【いえ】です。');
  assert.deepEqual(g.map(x => x.word), ['家', 'です', undefined]);
  assert.equal('word' in g[2], false);
});

test('a segmenter cut inside a ruby part is dropped: the segment joins the next', () => {
  const plain = [...new Intl.Segmenter('ja', { granularity: 'word' }).segment('東京都')].map(s => s.segment);
  assert.ok(plain.length > 1, `needs a word the segmenter cuts: ${plain}`);
  const g = segments([{ t: '東京都', rt: 'とうきょうと' }]);
  assert.deepEqual(g, [{ parts: [{ t: '東京都', rt: 'とうきょうと' }], word: '東京都' }]);
  const two = segments([{ t: '東京', rt: 'とうきょう' }, { t: '都', rt: 'と' }]);   // a cut at the part border stays
  assert.equal(two.map(x => x.word).join(), plain.join());
});

test('a kanji word without ruby refuses 400 before anything else', () => {
  const [g] = segments([{ t: '家' }]);
  assert.throws(() => reading(g), { status: 400, message: 'No reading for this word.' });
  assert.equal(reading(segments([{ t: 'カフェ' }])[0]), 'カフェ');
});

test('review finding P2: the same word twice with two readings is picked by the reading the page sends', () => {
  const before = rubyParts('人気【ひとけ】の', '人気の'), after = rubyParts('人気【にんき】だ', '人気だ');
  const data = { cards: [], sentences: [{ id: 's', gapAt: [3, 4] }] };
  const around = () => ({ before, after });
  assert.equal(pick(data, { sentence: 's', word: '人気', reading: 'にんき' }, around).reading, 'にんき');
  assert.equal(pick(data, { sentence: 's', word: '人気', reading: 'ひとけ' }, around).reading, 'ひとけ');
  assert.equal(pick(data, { sentence: 's', word: '人気' }, around).reading, 'ひとけ');
});

test('a supplementary kanji without ruby refuses 400', () => {
  assert.throws(() => reading({ parts: [{ t: '𠮟' }], word: '𠮟' }), e => e.status === 400);
});
