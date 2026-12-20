import { test } from 'node:test';
import assert from 'node:assert/strict';
import { READ, NAMES, pile, show, read } from '../lib/reading.js';
import { CHARS } from '../lib/chars.js';

// Ticket F (old 57): the reading pile over a made-up pool. Known means a zh/char card FSRS holds for 21 days (G4).
const NOW = new Date('2026-10-21T09:00:00Z');
const PY = { 我: 'wǒ', 不: 'bù', 是: 'shì', 老: 'lǎo', 师: 'shī', 他: 'tā', 也: 'yě', 学: 'xué', 生: 'shēng', 你: 'nǐ' };
const entry = (n, words) => {
  const zh = words.join('');
  return { id: `tatoeba:${n}`, zh, ruby: [...zh].map(c => (PY[c] ? `${c}【${PY[c]}】` : c)).join(''), words, en: `English ${n}`, source: `https://tatoeba.org/en/sentences/show/${n}`, licence: 'CC BY 2.0 FR' };
};
const POOL = [
  entry(1, ['我', '是', '老师', '，', '他', '是', '学生', '。']),             // 8 Han, 生 unknown once: 7/8
  entry(2, ['我', '不', '是', '老师', '，', '他', '也', '是', '老师', '。']), // 10 Han, 也 unknown once: 9/10
  entry(3, ['他', '是', '学生', '，', '学生', '是', '我', '。']),             // 8 Han, 生 twice: 6/8
  entry(4, ['我', '是', '老师', '，', '他', '是', '老师', '。']),             // none unknown
  entry(5, ['我', '是', '老师', '，', '你', '是', '学生', '。']),             // 你 and 生: two unknown
  entry(6, ['他', '是', '老师', '，', '我', '是', '学生', '。']),             // 7/8, ties with 1, later in the pool
];
const card = (char, stability) => ({ point: CHARS, char, state: stability === undefined ? null : { stability, due: '2027-01-01T00:00:00Z' } });
const CARDS = ['我', '不', '是', '老', '师', '他', '学'].map(c => card(c, 21)).concat(card('生', 20.9), card('你'));
const data = (log = [], cards = CARDS) => ({ cards, log, sentences: [] });
const ids = list => list.map(p => p.s.id);

test('F4, F5: one unknown character (once or more) joins; none or two different ones don\'t; 20.9 days, no state or no card is unknown', () => {
  const list = pile(data(), POOL);
  assert.deepEqual(ids(list).sort(), ['tatoeba:1', 'tatoeba:2', 'tatoeba:3', 'tatoeba:6']);
  assert.deepEqual(Object.fromEntries(list.map(p => [p.s.id, p.unknown])), { 'tatoeba:1': '生', 'tatoeba:2': '也', 'tatoeba:3': '生', 'tatoeba:6': '生' });
  const grown = data([], CARDS.map(c => (c.char === '生' ? card('生', 21) : c)));
  assert.deepEqual(ids(pile(grown, POOL)), ['tatoeba:2', 'tatoeba:5'], 'at 21 days 生 is known: 4 and 1 have no unknown left, 5 has one (你)');
  assert.deepEqual(pile(data([], []), POOL), [], 'no deck: every sentence has many unknown characters');
  assert.deepEqual(pile(data([], CARDS.map(c => ({ ...c, point: 'ja/vocab' }))), POOL), [], 'only zh/char cards count');
});

test('F6: ranked by coverage, highest first, no cut-off; an unknown twice ranks below once; ties keep pool order', () => {
  const list = pile(data(), POOL);
  assert.deepEqual(ids(list), ['tatoeba:2', 'tatoeba:1', 'tatoeba:6', 'tatoeba:3']);
  assert.deepEqual(list.map(p => p.coverage), [0.9, 0.875, 0.875, 0.75]);
  const many = Array.from({ length: 300 }, (_, i) => ({ ...POOL[0], id: `tatoeba:${1000 + i}` }));
  assert.equal(pile(data(), many).length, 300, 'no cap on the pile');
});

test('F7: show gives the top sentence as word groups: known pinyin faded, the new character marked, 不 as spoken; the count is the whole pile', () => {
  const { item, count } = show(data(), POOL);
  assert.equal(count, 4);
  assert.deepEqual(Object.keys(item), ['id', 'groups', 'unknown', 'en', 'source', 'licence']);
  assert.equal(item.id, 'tatoeba:2');
  assert.equal(item.unknown, '也');
  assert.deepEqual(item.groups.slice(0, 3), [
    { parts: [{ t: '我', rt: 'wǒ', known: true }], word: '我' },
    { parts: [{ t: '不', rt: 'bú', known: true }], word: '不' },
    { parts: [{ t: '是', rt: 'shì', known: true }], word: '是' },
  ]);
  assert.deepEqual(item.groups[6], { parts: [{ t: '也', rt: 'yě', unknown: true }], word: '也' });
  assert.deepEqual(item.groups.at(-1), { parts: [{ t: '。' }] });
  assert.equal(item.groups.flatMap(g => g.parts.map(p => p.t)).join(''), POOL[1].zh);
  assert.deepEqual([item.en, item.source, item.licence], ['English 2', 'https://tatoeba.org/en/sentences/show/2', 'CC BY 2.0 FR']);
  assert.deepEqual(show(data([], []), POOL), { item: null, count: 0 });
});

test('F8: reading a sentence logs it and it leaves the pile for good; an id not in the pool is 404 and changes nothing', () => {
  const before = data();
  const after = read(before, POOL, 'tatoeba:2', NOW);
  assert.deepEqual(after.log, [{ at: NOW.toISOString(), point: READ, sentence: 'tatoeba:2' }]);
  assert.deepEqual(before.log, [], 'the input is not changed');
  assert.equal(show(after, POOL).item.id, 'tatoeba:1');
  assert.equal(show(after, POOL).count, 3);
  for (const id of ['tatoeba:99', 2, null, undefined]) assert.throws(() => read(before, POOL, id, NOW), { status: 404 }, String(id));
  assert.equal(READ, 'zh/read');
});

test('F2 (names): the list holds person names only, two characters or more, no country or language', () => {
  for (const name of ['汤姆', '玛丽', '约翰', '萨米', '田中']) assert.ok(NAMES.includes(name), name);
  for (const place of ['中国', '英语', '波士顿', '日本', '王', '小明']) assert.ok(!NAMES.includes(place), place);
  assert.ok(NAMES.every(n => /^\p{Script=Han}{2,}$/u.test(n)), 'Han only, at least two characters');
  assert.equal(new Set(NAMES).size, NAMES.length, 'no repeats');
  assert.ok(NAMES.every(n => !NAMES.some(m => m !== n && n.includes(m))), 'no name inside another: the shorter one already matches');
});
