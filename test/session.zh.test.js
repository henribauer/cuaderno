import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { POINTS } from '../lib/points.js';
import { gapped } from '../lib/grade.js';
import { rubyAround, show, next, fresh } from '../lib/session.js';

const ZT = 'zh/test';
const now = new Date('2026-10-21T09:00:00Z');
const s = { id: 'z1', usage: 'u1', zh: '我不是老师', en: 'I am not a teacher.', form: '不', gapAt: [1, 2], source: 's', licence: 'l',
  ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】' };

before(() => { POINTS[ZT] = { lang: 'zh', usages: ['u1', 'u2'], grade: async () => ({ verdict: 'correct', rating: 'good', done: true }) }; });
after(() => { delete POINTS[ZT]; });

test('S1: gapped reads zh offsets; bad or missing offsets throw', () => {
  assert.equal(gapped(s, 'zh'), '我___是老师');
  assert.throws(() => gapped({ ...s, gapAt: [0, 1] }, 'zh'), { name: 'TypeError', message: 'Bad gap in z1' });
  const { gapAt, ...bare } = s;
  assert.throws(() => gapped(bare, 'zh'), { name: 'TypeError', message: 'Bad gap in z1' });
});

test('S3: rubyAround cuts the pinyin ruby around the gap', () => {
  assert.deepEqual(rubyAround(s, 'zh'), { before: [{ t: '我', rt: 'wǒ' }], after: [{ t: '是', rt: 'shì' }, { t: '老', rt: 'lǎo' }, { t: '师', rt: 'shī' }] });
});

test('S4: show gives a zh grammar item without the answer', () => {
  const d = { sentences: [s], cards: [], log: [] };
  const out = show(d, next(d, fresh(ZT), now));
  assert.equal(out.lang, 'zh');
  assert.equal(out.name, '中文');
  assert.equal(out.sentence.gap, '我___是老师');
  assert.deepEqual(out.suggested, []);
  assert.deepEqual(out.ruby.before, [{ parts: [{ t: '我', rt: 'wǒ' }] }]);
  assert.equal(out.ruby.after[0].parts.length, 3);
  assert.ok(!JSON.stringify(out).includes('不'));
});

test('S6 (ticket 41): the ruby shows 不 sandhi, but never next to the gap', () => {
  const item = (form, gapAt) => { const d = { sentences: [{ ...s, form, gapAt }], cards: [], log: [] }; return show(d, next(d, fresh(ZT), now)).ruby; };
  assert.deepEqual(item('我', [0, 1]).after[0].parts.slice(0, 2), [{ t: '不', rt: 'bù' }, { t: '是', rt: 'shì' }]);
  assert.deepEqual(item('是', [2, 3]).before, [{ parts: [{ t: '我', rt: 'wǒ' }, { t: '不', rt: 'bù' }] }]);
  assert.deepEqual(item('师', [4, 5]).before[0].parts[1], { t: '不', rt: 'bú' });
  const around = (zh, ruby, gapAt) => { const d = { sentences: [{ ...s, zh, ruby, form: zh.slice(...gapAt), gapAt }], cards: [], log: [] }; return show(d, next(d, fresh(ZT), now)).ruby; };
  assert.deepEqual(around('他说他不去', '他【tā】说【shuō】他【tā】不【bù】去【qù】', [1, 2]).after[0].parts[1], { t: '不', rt: 'bú' });
  assert.deepEqual(around('十一个人', '十【shí】一【yī】个【gè】人【rén】', [0, 1]).after[0].parts[0], { t: '一', rt: 'yī' });   // review 1055 [P1]
  assert.deepEqual(around('是不是', '是【shì】不【bù】是【shì】', [0, 1]).after[0].parts[0], { t: '不', rt: 'bù' });
});

test('C10 (ticket C): with the seed\'s words, each half comes in word groups; a group with Han can be tapped, and the item says taps look up', () => {
  const w = { ...s, zh: '我不是老师。', ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。', words: ['我', '不', '是', '老师', '。'] };
  const d = { sentences: [w], cards: [], log: [] };
  const out = show(d, next(d, fresh(ZT), now));
  assert.deepEqual(out.ruby.before, [{ parts: [{ t: '我', rt: 'wǒ' }], word: '我' }]);
  assert.deepEqual(out.ruby.after, [{ parts: [{ t: '是', rt: 'shì' }], word: '是' }, { parts: [{ t: '老', rt: 'lǎo' }, { t: '师', rt: 'shī' }], word: '老师' }, { parts: [{ t: '。' }] }]);
  assert.equal(out.lookup, true);
  assert.ok(!JSON.stringify(out).includes('不'));
});

test('C10: the sandhi still shows in word groups, never next to the gap; punctuation runs split by word; a word across the gap is a data bug', () => {
  const item = (zh, ruby, words, gapAt) => { const d = { sentences: [{ ...s, zh, ruby, words, form: zh.slice(...gapAt), gapAt }], cards: [], log: [] }; return show(d, next(d, fresh(ZT), now)).ruby; };
  assert.deepEqual(item('他说他不去', '他【tā】说【shuō】他【tā】不【bù】去【qù】', ['他', '说', '他', '不', '去'], [1, 2]).after,
    [{ parts: [{ t: '他', rt: 'tā' }], word: '他' }, { parts: [{ t: '不', rt: 'bú' }], word: '不' }, { parts: [{ t: '去', rt: 'qù' }], word: '去' }]);
  assert.deepEqual(item('不去？！', '不【bù】去【qù】？！', ['不', '去', '？', '！'], [0, 1]).after,
    [{ parts: [{ t: '去', rt: 'qù' }], word: '去' }, { parts: [{ t: '？' }] }, { parts: [{ t: '！' }] }]);
  assert.throws(() => item('我没有钱', '我【wǒ】没【méi】有【yǒu】钱【qián】', ['我', '没有', '钱'], [1, 2]), { name: 'TypeError', message: 'A word crosses the gap in z1' });
  assert.throws(() => item('我不是老师', s.ruby, ['我', '不', '是'], [1, 2]), { name: 'TypeError', message: 'Bad words in z1' });
});

test('E6 (N8): a character whose zh/char card FSRS holds for 21 days has its pinyin marked known; the gap and other parts never', () => {
  const w = { ...s, zh: '我不是老师。', ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。', words: ['我', '不', '是', '老师', '。'] };
  const card = (char, stability) => ({ point: 'zh/char', char, state: stability === undefined ? null : { stability, due: '2027-01-01T00:00:00Z' } });
  const item = cards => { const d = { sentences: [w], cards, log: [] }; return show(d, next(d, fresh(ZT), now)).ruby; };
  const known = r => [...r.before, ...r.after].flatMap(g => g.parts).filter(p => p.known).map(p => p.t);
  assert.deepEqual(known(item([card('我', 21), card('老', 30), card('师', 20.9), card('不', 40), card('是')])), ['我', '老']);
  assert.deepEqual(item([card('我', 21)]).before, [{ parts: [{ t: '我', rt: 'wǒ', known: true }], word: '我' }]);
  assert.ok(!JSON.stringify(item([card('我', 20.9), { point: 'ja/vocab', word: '我', parts: [{ t: '我', rt: 'wǒ' }], state: { stability: 99 } }])).includes('known'), 'young, or not a zh/char card');
});
