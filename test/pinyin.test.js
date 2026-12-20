import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HAN, parse, mark, marked, key } from '../lib/pinyin.js';

const s = (base, tone) => ({ base, tone });

test('P1: number, mark, case, padding and full-width all read the same', () => {
  for (const typed of ['xing2', 'xíng', 'XING2', ' xing2 ', 'ｘｉｎｇ２']) assert.deepEqual(parse(typed), [s('xing', 2)], typed);
});

test('P2: v, u: and ü are one letter, apart from u', () => {
  for (const typed of ['nv3', 'nu:3', 'nü3', 'nǚ']) assert.deepEqual(parse(typed), [s('nü', 3)], typed);
  assert.deepEqual(parse('nu3'), [s('nu', 3)]);
  assert.deepEqual(parse('nù'), [s('nu', 4)]);
});

test('P3: runs, punctuation and apostrophes split into syllables', () => {
  assert.deepEqual(parse('ni3hao3'), [s('ni', 3), s('hao', 3)]);
  assert.deepEqual(parse('xue2sheng5'), [s('xue', 2), s('sheng', 5)]);
  assert.deepEqual(parse('Wo3 bu4 shi4 lao3shi1.'), [s('wo', 3), s('bu', 4), s('shi', 4), s('lao', 3), s('shi', 1)]);
  assert.deepEqual(parse('lu:4 se4'), [s('lü', 4), s('se', 4)]);
  assert.deepEqual(parse("xi1'an1"), [s('xi', 1), s('an', 1)]);
});

test('P4: no digit and no mark is tone 0', () => {
  assert.deepEqual(parse('xing'), [s('xing', 0)]);
  assert.deepEqual(parse('peng2you'), [s('peng', 2), s('you', 0)]);
});

test('P5: not pinyin I can read is null', () => {   // ticket 41 (old 43): nǐhǎo and péngyou now parse, see G7
  for (const typed of ['', '   ', '行', 'xing 行', 'xing6', 'xing0', 'xinng2', 'xíng2', 'xīān', 'hǎǒ', 'xyz', 'ng2', 'ê', 'r2', 'er5r2', 'ŕ', 'rr2']) assert.equal(parse(typed), null, typed);
});

test('G7: joined runs split by the syllable table, longest first, backing off', () => {
  assert.deepEqual(parse('nǐhǎo'), [s('ni', 3), s('hao', 3)]);
  assert.deepEqual(parse('péngyou'), [s('peng', 2), s('you', 0)]);
  assert.deepEqual(parse('nihao'), [s('ni', 0), s('hao', 0)]);
  assert.deepEqual(parse('xinian'), [s('xi', 0), s('nian', 0)]);
  assert.deepEqual(parse('xian'), [s('xian', 0)]);
  assert.deepEqual(parse('fangan'), [s('fan', 0), s('gan', 0)]);   // a, o and e start a syllable only after an apostrophe
  assert.deepEqual(parse('mei2you3'), [s('mei', 2), s('you', 3)]);
  assert.deepEqual(parse('nihao3'), [s('ni', 0), s('hao', 3)]);   // a digit belongs to the syllable it follows
  assert.deepEqual(parse('nar3'), [s('na', 3), s('r', 0)]);   // erhua: one syllable per character, as Tatoeba writes it
  assert.deepEqual(parse('nǎr'), parse('na3r5').map(x => ({ ...x, tone: x.tone === 5 ? 0 : x.tone })));
  assert.deepEqual(parse('yi1dianr3'), [s('yi', 1), s('dian', 3), s('r', 0)]);
});

test('G8: marked writes the apostrophe, so key(marked(x)) round-trips', () => {
  assert.equal(marked('xi1an1'), "xī'ān");
  assert.equal(marked('nv3er2'), "nǚ'ér");
  assert.equal(marked('e2r5'), "é'r");   // review 1055 [P2]: é + r would read back as ér, one syllable
  for (const x of ['peng2you5', 'ni3hao3', 'xi1an1', 'nv3er2', 'fang1an4', 'fan4gan1', 'Wo3 bu4 shi4 lao3shi1.', 'Da4jia1 dou1 zai4 na3r5 ?', 'e2r5', 'he2r5']) assert.equal(key(marked(x)), key(x), x);
});

test('P6: mark places the tone mark', () => {
  const cases = [['xing', 2, 'xíng'], ['hao', 3, 'hǎo'], ['lüe', 4, 'lüè'], ['liu', 4, 'liù'], ['gui', 4, 'guì'], ['zhou', 1, 'zhōu'], ['nü', 3, 'nǚ'], ['er', 2, 'ér'], ['de', 5, 'de'], ['de', 0, 'de']];
  for (const [base, tone, out] of cases) assert.equal(mark(s(base, tone)), out, `${base}${tone}`);
});

test('P7: marked writes whole runs in marks', () => {
  assert.equal(marked('xing2'), 'xíng');
  assert.equal(marked('ni3 hao3'), 'nǐ hǎo');
  assert.equal(marked('peng2you5'), 'péngyou');
  assert.equal(marked('行'), null);
});

test('P8: key is one comparison form', () => {
  for (const typed of ['péng you', 'peng2 you5', 'peng2you5', 'Peng2 you']) assert.equal(key(typed), 'peng2 you5', typed);
  assert.equal(key('nǚ'), 'nü3');
  assert.equal(key('nù'), 'nu4');
  assert.equal(key('行'), null);
});

test('P9: HAN matches Han only', () => {
  assert.equal(HAN.test('行'), true);
  assert.equal(HAN.test('xing2'), false);
  assert.equal(HAN.test('ｘ'), false);
});

test('P10, G9: marking and splitting stay linear', () => {   // node:test's timeout can't stop a synchronous call: time it
  const start = Date.now();   // assert.ok, not equal: a failing equal would diff 100,000 items and hang
  assert.ok(mark(s('i'.repeat(200000), 1)) === 'i'.repeat(199999) + 'ī');
  assert.ok(parse('i'.repeat(200000) + '1') === null);
  assert.ok(parse('zhuang'.repeat(1500))?.length === 1500);
  assert.ok(parse('ni'.repeat(100000) + 'q') === null);
  assert.ok(parse('ā'.repeat(100000)) === null);
  assert.ok(Date.now() - start < 1000, `took ${Date.now() - start} ms`);
});
