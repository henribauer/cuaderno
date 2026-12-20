import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHARS, UNLOCK_DAYS, NEW_PER_DAY, parts, meanings, gradeMeaning, gradeReading, fresh, next, show, answer, today, story, opened, saveStory } from '../lib/chars.js';
import { review, WEIGHTS } from '../lib/fsrs.js';
import { Refusal } from '../lib/refusal.js';

const NOW = new Date(2026, 9, 21, 12);   // local noon: the daily limit counts local calendar days
const DAY = 86_400_000;
// Made-up card data in MMAH's shape (no MMAH text in the repo); the definitions follow the ticket's examples.
const CARDS = {
  氵: { component: true, components: [null, null], definition: 'water', pinyin: ['shuǐ'] },
  青: { components: ['龶', '月'], definition: 'blue, green', pinyin: ['qīng'] },
  清: { components: ['氵', '青'], definition: 'clean, pure; clear, distinct; peaceful', pinyin: ['qīng'], etymology: { type: 'pictophonetic', phonetic: '青', semantic: '氵', hint: 'water' } },
  行: { components: ['彳', '亍'], definition: 'to go, to walk', pinyin: ['xíng'] },
  了: { components: ['乛', '亅'], definition: 'clear; to finish', pinyin: ['le', 'liǎo'] },
  们: { components: ['亻', '门'], definition: 'plural marker for pronouns and some nouns', pinyin: ['men'] },
  的: { components: ['白', '勺'], definition: 'aim, goal; of; possessive particle', pinyin: ['de'] },
  吗: { components: ['口', '马'], definition: 'final interrogative particle', pinyin: ['ma'] },
  还: { components: ['辶', '不'], definition: 'to return', pinyin: ['huán'] },
  不: { components: ['一', null], definition: 'no, not', pinyin: ['bù'] },
  一: { components: [], definition: 'one', pinyin: ['yī'] },
  头: { components: ['大', null], definition: 'head', pinyin: ['tóu'] },
};
const card = (char, extra = {}) => ({ point: CHARS, char, rank: Object.keys(CARDS).indexOf(char), component: false, ...CARDS[char], radical: char, state: null, ...extra });
// CC-CEDICT's shape: simplified headword → entries with numbered pinyin, as lib/cedict.js load() gives them.
const DICT = new Map([
  ['行', [{ pinyin: 'xing2', senses: ['to walk'] }, { pinyin: 'hang2', senses: ['row; line'] }]],
  ['吗', [{ pinyin: 'ma5', senses: ['(question particle for "yes-no" questions)'] }, { pinyin: 'ma3', senses: ['used in 吗啡[ma3 fei1]'] }]],
  ['还', [{ pinyin: 'hai2', senses: ['still', 'also'] }, { pinyin: 'huan2', senses: ['to pay back'] }, { pinyin: 'Huan2', senses: ['surname Huan'] }]],
  ['们', [{ pinyin: 'men5', senses: ['plural marker for pronouns, and nouns referring to individuals'] }]],
  ['头', [{ pinyin: 'tou2', senses: ['head'] }, { pinyin: 'tou5', senses: ['suffix for nouns'] }]],
]);
const shake = message => err => err instanceof Refusal && err.status === 400 && err.message === message;
const passed = () => review(null, 'easy', NOW);   // a test-out pass: stability 8.3, due in about 8 days

test('D9: parts reads the first level of the IDS: ？ is null, unnamed shapes are flattened', () => {
  assert.deepEqual(parts('⿰氵青'), ['氵', '青']);
  assert.deepEqual(parts('⿰彳⿱旦寸'), ['彳', '旦', '寸']);
  assert.deepEqual(parts('⿱一？'), ['一', null]);
  assert.deepEqual(parts('？'), []);
});

test('D4: a meaning passes when it is listed, or its words start a listed one; one-letter typos in long words', () => {
  const ok = (char, typed, dict) => gradeMeaning(card(char), typed, dict).verdict;
  for (const typed of ['clean', 'Clear', ' pure ', 'peacefull', 'clen', 'the peaceful']) assert.equal(ok('清', typed), 'correct', typed);
  assert.equal(ok('行', 'wakl'), 'wrong', 'walk has four letters: no typo allowed');
  assert.deepEqual(gradeMeaning(card('清'), 'water'), { verdict: 'wrong', reason: '清 means clean, pure; clear, distinct; peaceful.' });
  assert.equal(ok('们', 'plural'), 'correct');
  assert.equal(ok('们', 'plural marker'), 'correct');
  assert.equal(ok('们', 'nouns'), 'wrong');
  assert.equal(ok('们', 'nouns', DICT), 'wrong', 'a CEDICT sense is cut at semicolons only: "and nouns …" is half a clause');
  assert.equal(ok('们', 'plural', DICT), 'correct');
  assert.equal(ok('的', 'of'), 'correct');
  assert.equal(ok('的', 'water'), 'wrong', 'a meaning of stop words alone (of) never matches every answer');
  assert.equal(ok('的', 'possessive'), 'correct');
  assert.equal(ok('行', 'walk'), 'correct');
  assert.equal(ok('行', 'to go'), 'correct');
  assert.equal(ok('吗', 'question particle', DICT), 'correct');
  assert.equal(ok('吗', 'question particle'), 'wrong');
  assert.equal(ok('还', 'still', DICT), 'correct');
  assert.equal(ok('还', 'still'), 'wrong');
  assert.equal(ok('还', 'surname', DICT), 'wrong');
  assert.equal(ok('吗', 'used', DICT), 'wrong');
  assert.equal(ok('氵', 'water'), 'correct');
  const into = { ...card('一'), char: '入', definition: 'to come in, to enter; in the future' };
  for (const [typed, verdict] of [['come in', 'correct'], ['come', 'correct'], ['enter', 'correct'], ['come on', 'wrong'], ['future', 'correct'], ['the future', 'correct'], ['in', 'wrong']])
    assert.equal(gradeMeaning(into, typed).verdict, verdict, typed);   // a preposition inside a meaning counts: come on is not come in
  assert.equal(gradeMeaning({ ...card('一'), char: '也', definition: 'also, too' }, 'also').verdict, 'correct');
  assert.equal(gradeMeaning(card('的'), 'pr', new Map([['的', [{ pinyin: 'de5', senses: ['also pr. [di4]'] }]]])).verdict, 'wrong', 'a sense with a bracket is no meaning');
});

test('D4, D12: a cross-reference or MMAH\'s kwukyel label is no meaning (the seed then gives the part no card)', () => {
  assert.deepEqual(meanings({ char: '毌', definition: 'old form of 貫' }), []);
  assert.deepEqual(meanings({ char: '丷', definition: 'kwukyel' }), []);
  assert.deepEqual(meanings({ char: '清', definition: 'clean, pure' }), [['clean'], ['pure']]);
});

test('D4: meaning shakes: empty, Han, or a reading of the card', () => {
  assert.throws(() => gradeMeaning(card('清'), ''), shake('Type an answer first.'));
  assert.throws(() => gradeMeaning(card('清'), 42), shake('Type an answer first.'));
  assert.throws(() => gradeMeaning(card('清'), '清'), shake('Switch to ABC and type the meaning.'));
  for (const typed of ['qing1', 'qing']) assert.throws(() => gradeMeaning(card('清'), typed), shake('That is the reading. Type the meaning in English.'), typed);
  assert.throws(() => gradeMeaning(card('行'), 'hang2', DICT), shake('That is the reading. Type the meaning in English.'));
});

test('D5: the reading: taught first, another known reading with a warning, a wrong tone is wrong', () => {
  const r = (char, typed, dict) => gradeReading(card(char), typed, dict);
  assert.deepEqual(r('行', 'xing2'), { verdict: 'correct', reason: '行 is read xíng.' });
  assert.equal(r('行', 'xíng').verdict, 'correct');
  assert.deepEqual(r('行', 'hang2', DICT), { verdict: 'alternate', reason: '行 has more than one reading; this card asks for xíng.' });
  assert.equal(r('行', 'hang2').verdict, 'wrong');   // without CEDICT only MMAH's readings count
  assert.deepEqual(r('行', 'xing4'), { verdict: 'wrong', reason: 'Right syllable, wrong tone: xíng.' });
  assert.deepEqual(r('行', 'shi4'), { verdict: 'wrong', reason: '行 is read xíng.' });
  assert.equal(r('行', 'xing2 hang2', DICT).verdict, 'wrong');
  for (const typed of ['le', 'le5', 'le3']) assert.equal(r('了', typed).verdict, 'correct', typed);
  assert.equal(r('了', 'liao3').verdict, 'alternate');
  for (const typed of ['bu4', 'bu2']) assert.equal(r('不', typed).verdict, 'correct', typed);
  assert.deepEqual(r('不', 'bu3'), { verdict: 'wrong', reason: 'Right syllable, wrong tone: bù.' });
  for (const typed of ['yi1', 'yi2', 'yi4']) assert.equal(r('一', typed).verdict, 'correct', typed);
  assert.equal(r('一', 'yi3').verdict, 'wrong');
  // another reading counts in its own tone only: 头's neutral tou5 (木头) must not let a wrong or missing tone through
  assert.equal(r('头', 'tou5', DICT).verdict, 'alternate');
  assert.deepEqual(r('头', 'tou1', DICT), { verdict: 'wrong', reason: 'Right syllable, wrong tone: tóu.' });
  assert.throws(() => r('头', 'tou', DICT), shake('Add the tone as a number, like hao3.'));
});

test('D5: reading shakes: no tone, Han, not pinyin, empty', () => {
  assert.throws(() => gradeReading(card('行'), 'xing'), shake('Add the tone as a number, like hao3.'));
  assert.throws(() => gradeReading(card('行'), 'shi'), shake('Add the tone as a number, like hao3.'));   // the shake never tells the syllable
  assert.throws(() => gradeReading(card('行'), '行'), shake('Switch to ABC and type the pinyin.'));
  assert.throws(() => gradeReading(card('行'), 'walk'), shake('Type the pinyin with a tone number, like hao3.'));
  assert.throws(() => gradeReading(card('行'), '  '), shake('Type an answer first.'));
});

const deck = (...cards) => ({ cards, log: [], sentences: [] });
/** Answers every prompt of the current card in turn; returns the last step. */
function run(data, typed, now = NOW, dict) {
  let session = next(data, fresh(), now), step;
  for (const t of typed) { step = answer(data, session, t, now, dict); ({ data, session } = step); }
  return step;
}

test('D6: a character asks the meaning, then the reading; both right is Good, one entry in the log', () => {
  const state = { ...passed(), due: new Date(NOW - DAY).toISOString() };
  const data = deck(card('清', { state }));
  const session = next(data, fresh(), NOW);
  assert.deepEqual(show(data, session), { point: CHARS, char: '清', prompt: 'meaning', component: false, testOut: false });
  const first = answer(data, session, 'clean', NOW);
  assert.equal(first.data, data, 'nothing saved after the meaning');
  assert.deepEqual(first.result, { prompt: 'meaning', verdict: 'correct', reason: '清 means clean, pure; clear, distinct; peaceful.', done: false });
  assert.equal(show(first.data, first.session).prompt, 'reading');
  const last = answer(first.data, first.session, 'qing1', NOW);
  assert.equal(last.result.done, true);
  assert.equal(last.result.rating, 'good');
  assert.equal(last.session.current, null);
  assert.deepEqual(last.data.log, [{ at: NOW.toISOString(), point: CHARS, char: '清', typed: { meaning: 'clean', reading: 'qing1' }, verdicts: { meaning: 'correct', reading: 'correct' }, rating: 'good' }]);
  assert.ok(new Date(last.data.cards[0].state.due) > NOW);
  assert.equal(data.cards[0].state, state, 'the input is never mutated');
});

test('D6: a wrong meaning still asks the reading and rates Again; a component asks the meaning alone', () => {
  const state = { ...passed(), due: new Date(NOW - DAY).toISOString() };
  const wrong = run(deck(card('清', { state })), ['water', 'qing1']);
  assert.equal(wrong.result.rating, 'again');
  assert.deepEqual(wrong.data.log[0].verdicts, { meaning: 'wrong', reading: 'correct' });
  const comp = run(deck(card('氵', { state })), ['water']);
  assert.equal(comp.result.done, true);
  assert.equal(comp.result.rating, 'good');
  assert.deepEqual(comp.data.log[0].typed, { meaning: 'water' });
});

test('D6: a shake changes nothing', () => {
  const data = deck(card('行'));
  const session = next(data, fresh(), NOW);
  assert.throws(() => answer(data, session, '', NOW), Refusal);
  const half = answer(data, session, 'walk', NOW);
  assert.throws(() => answer(half.data, half.session, 'xing', NOW), shake('Add the tone as a number, like hao3.'));
  assert.equal(half.data.log.length, 0);
  assert.equal(show(half.data, half.session).prompt, 'reading');
});

test('D7: a new card right on both prompts tests out as Easy and unlocks what is built on it at once', () => {
  const data = deck(card('氵'), card('青'), card('清'));
  const session = next(data, fresh(), NOW);
  assert.deepEqual(show(data, session), { point: CHARS, char: '氵', prompt: 'meaning', component: true, testOut: true });
  const out = answer(data, session, 'water', NOW);
  assert.equal(out.result.rating, 'easy');
  assert.equal(out.result.lesson, undefined);
  const s = out.data.cards[0].state;
  assert.equal(s.stability, WEIGHTS[3]);
  assert.ok(s.stability >= UNLOCK_DAYS);
  assert.ok(new Date(s.due) - NOW >= 6 * DAY && new Date(s.due) - NOW <= 10 * DAY, s.due);   // about 8 days: ts-fsrs fuzz spans 6–10 for 8.3
  assert.equal(next(out.data, fresh(), NOW).current.char, '青', '清 still waits for 青');
  const both = run(out.data, ['green', 'qing1']);
  assert.equal(both.result.rating, 'easy');
  assert.equal(next(both.data, fresh(), NOW).current.char, '清');
});

test('D7: a new card wrong on either prompt is Again, due in a minute, and the result carries the lesson', () => {
  const data = deck(card('氵', { state: passed() }), card('青', { state: passed() }), card('清'));
  const { result, data: after } = run(data, ['clean', 'qing4']);
  assert.equal(result.rating, 'again');
  const s = after.cards[2].state;
  assert.equal(s.state, 'learning');
  assert.equal(new Date(s.due) - NOW, 60_000);
  assert.deepEqual(result.lesson, {
    char: '清', definition: 'clean, pure; clear, distinct; peaceful', pinyin: 'qīng',
    components: [{ char: '氵', definition: 'water' }, { char: '青', definition: 'blue, green' }],
    etymology: { type: 'pictophonetic', semantic: '氵', phonetic: '青' },
  });
  const noParts = run(deck(card('不')), ['yes', 'bu4']).result.lesson;
  assert.deepEqual(noParts.components, [{ char: '一', definition: null }, null]);
  assert.equal(noParts.etymology, null);
});

test('D8: due cards first, then new ones until 10 were learned today; test-outs leave the slots free', () => {
  const chars = Array.from({ length: 12 }, (_, i) => String.fromCodePoint(0x4e00 + 0x100 + i));
  const fill = extra => deck(...chars.map((c, i) => ({ point: CHARS, char: c, rank: i, component: true, components: [], definition: 'x', pinyin: [], radical: c, state: null, ...extra(c, i) })));
  const today = (c, rating) => ({ at: new Date(NOW - 3_600_000).toISOString(), point: CHARS, char: c, typed: {}, verdicts: {}, rating });
  const learned = fill(() => ({}));
  learned.log = chars.slice(0, NEW_PER_DAY).map(c => today(c, 'again'));
  learned.cards.slice(0, NEW_PER_DAY).forEach(c => { c.state = { ...review(null, 'again', NOW), due: new Date(+NOW + DAY).toISOString() }; });
  assert.equal(next(learned, fresh(), NOW).current, null, 'ten learned today: no new card');
  learned.cards[3].state = { ...learned.cards[3].state, due: new Date(NOW - 1).toISOString() };
  assert.equal(next(learned, fresh(), NOW).current.char, chars[3], 'a due card still comes');
  const tested = fill(() => ({}));
  tested.log = chars.slice(0, NEW_PER_DAY).map(c => today(c, 'easy'));
  tested.cards.slice(0, NEW_PER_DAY).forEach(c => { c.state = { ...review(null, 'easy', NOW), due: new Date(+NOW + 8 * DAY).toISOString() }; });
  assert.equal(next(tested, fresh(), NOW).current.char, chars[NEW_PER_DAY], 'test-outs do not count');
  const yesterday = fill(() => ({}));
  yesterday.log = chars.slice(0, NEW_PER_DAY).map(c => ({ ...today(c, 'again'), at: new Date(NOW - DAY).toISOString() }));
  yesterday.cards.slice(0, NEW_PER_DAY).forEach(c => { c.state = { ...review(null, 'again', NOW), due: new Date(+NOW + DAY).toISOString() }; });
  assert.equal(next(yesterday, fresh(), NOW).current.char, chars[NEW_PER_DAY], 'yesterday’s new cards do not count today');
});

test('D10, D11: new cards wait for their parts; ？ and parts without a card never gate; lowest rank first', () => {
  const data = deck(card('清', { rank: 0 }), card('氵', { rank: 5 }), card('不', { rank: 1 }));
  assert.equal(next(data, fresh(), NOW).current.char, '不', '不: 一 has no card, ？ is null');
  data.cards[2].state = passed();
  assert.equal(next(data, fresh(), NOW).current.char, '氵', '清 waits: 氵 is new, 青 has no card');
  data.cards[1].state = { ...review(null, 'good', NOW), due: new Date(+NOW + DAY).toISOString() };
  assert.equal(next(data, fresh(), NOW).current, null, '氵 below 7 days still locks 清');
  data.cards[1].state = { ...passed(), due: new Date(+NOW + DAY).toISOString() };
  assert.equal(next(data, fresh(), NOW).current.char, '清');
  const lapsed = deck(card('氵', { state: { ...review(null, 'good', NOW), due: new Date(+NOW + DAY).toISOString() } }), card('清', { state: { ...passed(), due: new Date(NOW - 1).toISOString() } }));
  assert.equal(next(lapsed, fresh(), NOW).current.char, '清', 'a reviewed card is served when due, locked or not');
});

test('show and next: no answer on the page, and a session with a card keeps it', () => {
  const data = deck(card('清'));
  const session = next(data, fresh(), NOW);
  assert.equal(next(data, session, NOW), session);
  const seen = JSON.stringify(show(data, session));
  for (const secret of ['clean', 'qīng', 'water', '氵']) assert.ok(!seen.includes(secret), secret);
  assert.equal(show(data, fresh()), null);
  assert.throws(() => answer(data, fresh(), 'clean', NOW), TypeError);
});

test('E1: today counts the due cards and the new ones open now, up to what the daily limit leaves', () => {
  assert.deepEqual(today(deck(), NOW), { due: 0, fresh: 0 });
  const data = deck(card('氵'), card('青'), card('清'), card('不'), card('一', { state: { ...passed(), due: new Date(NOW - 1).toISOString() } }));
  assert.deepEqual(today(data, NOW), { due: 1, fresh: 3 }, '清 waits for 氵 and 青');
  const at = NOW.toISOString();
  data.log = Array.from({ length: NEW_PER_DAY - 2 }, (_, i) => ({ at, point: CHARS, char: String(i), rating: 'again' }));
  assert.deepEqual(today(data, NOW), { due: 1, fresh: 2 });
  data.log.push(...['氵', '青', '不'].map(char => ({ at, point: CHARS, char, story: 'opened' })));
  assert.deepEqual(today(data, NOW), { due: 1, fresh: 2 }, 'a story open is no review: it takes no slot');
});

const STORIES = { 清: 'Water so clear you see the green stones under it.' };
const refused = (status, message) => err => err instanceof Refusal && err.status === status && err.message === message;

test('E9: a story is Henri\'s own, else the written one, else null; each open is logged; never for the card still to answer', () => {
  const data = deck(card('清', { state: passed() }), card('行'));
  const session = next(data, fresh(), NOW);
  assert.equal(session.current.char, '行');
  assert.deepEqual(story(data, STORIES, '清'), { char: '清', story: STORIES.清, own: false });
  assert.deepEqual(story(data, STORIES, '行'), { char: '行', story: null, own: false });
  const out = opened(data, session, STORIES, '清', NOW);
  assert.deepEqual(out.result, { char: '清', story: STORIES.清, own: false });
  assert.deepEqual(out.data.log, [{ at: NOW.toISOString(), point: CHARS, char: '清', story: 'opened' }]);
  assert.equal(data.log.length, 0, 'the input is not changed');
  assert.throws(() => opened(data, session, STORIES, '行', NOW), refused(409, 'Answer the card first.'));
  assert.throws(() => opened(data, session, STORIES, '水', NOW), refused(404, 'Unknown character.'));
  assert.throws(() => opened(data, session, STORIES, '__proto__', NOW), refused(404, 'Unknown character.'));
  assert.equal(opened(data, fresh(), STORIES, '行', NOW).result.story, null, 'once answered, the new card opens too');
});

test('E10: Henri\'s own story replaces the written one; an empty one brings it back; too long or not text is refused', () => {
  const data = deck(card('清', { state: passed() }), card('行'));
  const session = next(data, fresh(), NOW);
  const own = saveStory(data, session, STORIES, '清', '  Three drops of water by a green plant.  ');
  assert.deepEqual(own.result, { char: '清', story: 'Three drops of water by a green plant.', own: true });
  assert.equal(own.data.cards[0].story, 'Three drops of water by a green plant.');
  assert.equal(data.cards[0].story, undefined, 'the input is not changed');
  assert.deepEqual(story(own.data, STORIES, '清'), own.result);
  const back = saveStory(own.data, session, STORIES, '清', ' ');
  assert.deepEqual(back.result, { char: '清', story: STORIES.清, own: false });
  assert.ok(!('story' in back.data.cards[0]));
  assert.equal(saveStory(data, session, STORIES, '清', 'x'.repeat(500)).result.story.length, 500);
  assert.throws(() => saveStory(data, session, STORIES, '清', 'x'.repeat(501)), refused(400, 'Keep the story to 500 characters.'));
  assert.throws(() => saveStory(data, session, STORIES, '清', 5), refused(400, 'Send the story as text.'));
  assert.throws(() => saveStory(data, session, STORIES, '行', 'mine'), refused(409, 'Answer the card first.'));
  assert.throws(() => saveStory(data, session, STORIES, '水', 'mine'), refused(404, 'Unknown character.'));
});

test('E8: the written stories: one character each, a trimmed story of at most 300 characters, the first 100 of the deck', async () => {
  const { readFileSync } = await import('node:fs');
  const stories = JSON.parse(readFileSync(new URL('../stories/zh-char.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(stories).length, 100);
  for (const [char, text] of Object.entries(stories)) {
    assert.equal([...char].length, 1, char);
    assert.ok(typeof text === 'string' && text === text.trim() && text.length > 0 && [...text].length <= 300, char);
  }
});
