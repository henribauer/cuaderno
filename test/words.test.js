import { test } from 'node:test';
import assert from 'node:assert/strict';
import { review, preview, reviewSeeded } from '../lib/fsrs.js';
import { queue, served, rate, setKnown, setAside, gloss, overview, span, NEW_PER_DAY } from '../lib/words.js';

// Ticket 91: saved words as flashcards with two sides. Pure, over plain data.
const T0 = new Date('2026-11-02T09:00:00');
const DAY = 86_400_000;
const later = (d, n = 1) => new Date(d.getTime() + n * DAY);
const sentence = (id, es, en = 'English.') => ({ id, point: 'es/vocab', es, en, form: 'x', source: 'Tatoeba', licence: 'CC BY 2.0 FR' });
const word = (w, extra = {}) => ({ point: 'es/vocab', word: w, meaning: `${w} meaning`, sentence: `s-${w}`, added: new Date(T0 - DAY).toISOString(), state: null, ...extra });
const deck = (cards, log = []) => ({ cards, log, sentences: cards.map(c => sentence(c.sentence, `Veo ${c.word} aquí.`)) });
const names = list => list.map(u => [u.card.word, u.side]);

test('A1: at most 20 new words a day, target side first, in saved order; words first reviewed today count', () => {
  const cards = Array.from({ length: 22 }, (_, i) => word(`w${i}`));
  assert.equal(NEW_PER_DAY, 20);   // 10 until ticket 135
  assert.deepEqual(names(queue(deck(cards), 'es', T0)).slice(0, 2), [['w0', 'target'], ['w1', 'target']]);
  assert.equal(queue(deck(cards), 'es', T0).length, 20);
  const log = ['a', 'b', 'c'].map(w => ({ at: T0.toISOString(), point: 'es/vocab', word: w, rating: 'good' }));
  assert.equal(queue(deck(cards, log), 'es', T0).length, 17);
  const yesterday = [{ at: new Date(T0 - DAY).toISOString(), point: 'es/vocab', word: 'a', rating: 'good' }];
  assert.equal(queue(deck(cards, yesterday), 'es', T0).length, 20);
});

test('A1 (ticket 136, 20261206): class words have a queue of their own, share one cap of 20 new a day with the Words tab and go first; the Words tab never serves, counts or lists one', () => {
  const tapped = Array.from({ length: 22 }, (_, i) => word(`t${i}`)), listed = Array.from({ length: 25 }, (_, i) => word(`c${i}`, { list: 'class' }));
  const line = new Set(listed.slice(0, 23).map(c => c.word)), data = deck([...tapped, ...listed]);
  const up = (d, only) => queue(d, 'es', T0, only).map(u => u.card.word);
  assert.deepEqual(up(data), []);   // 25 class words still new hold the whole day's budget
  assert.deepEqual(up(data, line), listed.slice(0, 20).map(c => c.word));
  assert.deepEqual(up(deck([...tapped, ...listed.slice(0, 5)])), tapped.slice(0, 15).map(c => c.word));   // five waiting leave fifteen
  assert.deepEqual(up(deck(tapped)), tapped.slice(0, 20).map(c => c.word));
  assert.deepEqual(up(data, new Set(['c24', 't0', 'nope'])), ['c24']);   // a tapped word is on no line, whatever the set says
  assert.deepEqual(up(deck([word('Hacienda', { list: 'class' })]), new Set(['hacienda'])), ['Hacienda']);   // a line names its words in lower case
  assert.deepEqual(served(data, 'es', T0, new Set(['c24'])).map(c => [c.word, c.side, c.isNew]), [['c24', 'target', true]]);
  // one count over both: 20 first reviews today, of either kind, leave no new word anywhere; yesterday's count for nothing
  const first = (cards, at = T0) => cards.map(c => ({ at: at.toISOString(), point: 'es/vocab', word: c.word, sentence: c.sentence, side: 'target', rating: 'good' }));
  const seen = cards => cards.map(c => ({ ...c, targetState: review(null, 'good', T0) }));
  const classDay = deck([...tapped, ...seen(listed.slice(0, 20)), ...listed.slice(20)], first(listed.slice(0, 20)));
  assert.deepEqual(up(classDay), []);
  assert.deepEqual(up(classDay, line), []);
  const tappedDay = deck([...seen(tapped.slice(0, 20)), ...tapped.slice(20), ...listed], first(tapped.slice(0, 20)));
  assert.deepEqual(up(tappedDay), []);
  assert.deepEqual(up(tappedDay, line), []);
  const tenEach = deck([...seen(tapped.slice(0, 10)), ...tapped.slice(10)], first(tapped.slice(0, 10)));
  assert.equal(up(tenEach).length, 10);
  assert.equal(up(deck([...tapped, ...listed], first(listed.slice(0, 20), new Date(T0 - DAY))), line).length, 20);
  // a due class word comes before the new ones of its line, and is never due in the Words tab
  const old = review(null, 'good', new Date(T0 - 30 * DAY)), due = word('c-due', { list: 'class', targetState: old, state: old });
  assert.deepEqual(up(deck([...listed.slice(0, 2), due]), new Set(['c0', 'c1', 'c-due'])), ['c-due', 'c0', 'c1']);
  assert.deepEqual(up(deck([...listed.slice(0, 2), due])), []);
  const es = overview(deck([...tapped, ...listed, due]), T0).langs.find(l => l.lang === 'es');
  assert.deepEqual(es.counts, { due: 0, new: 22, learning: 0, holding: 0, known: 0 });
  assert.deepEqual(es.words.map(w => w.word), tapped.map(c => c.word));
});

test('A2: a word seen target-first yesterday comes up English-first today, once, and its other side waits', () => {
  const yesterday = new Date(T0 - DAY);
  const seen = word('a', { targetState: review(null, 'good', yesterday) });
  assert.deepEqual(names(queue(deck([seen]), 'es', T0)), [['a', 'english']]);
  // the same day it is withheld, even though the English side has never been reviewed (10 minutes on, its own learning step is up: next test)
  const same = word('b', { targetState: review(null, 'good', T0) });
  assert.deepEqual(queue(deck([same]), 'es', later(T0, 0.001)), []);
  // both sides due: the older one, and only that one
  const both = word('c', { targetState: review(null, 'good', new Date(T0 - 5 * DAY)), state: review(null, 'good', new Date(T0 - 4 * DAY)) });
  assert.deepEqual(names(queue(deck([both]), 'es', T0)), [['c', 'target']]);
  // reviewed today on one side: the other is held even when due
  const today = word('d', { targetState: review(null, 'good', T0), state: review(null, 'good', new Date(T0 - 4 * DAY)) });
  assert.deepEqual(queue(deck([today]), 'es', later(T0, 0.001)), []);
});

test('A2: one side alone may come back the same day when its learning step is due', () => {
  const again = word('a', { targetState: review(null, 'again', T0) });
  assert.deepEqual(names(queue(deck([again]), 'es', later(T0, 0.01))), [['a', 'target']]);
});

test('A3: a word with a schedule from typing starts its target side uncapped, and the rating leaves its English side alone', () => {
  const typed = review(null, 'good', new Date(T0 - 2 * DAY));
  const old = word('old', { state: typed });
  const news = Array.from({ length: 10 }, (_, i) => word(`n${i}`));
  const data = deck([...news, old]);
  const up = queue(data, 'es', T0);
  assert.equal(up.length, 11);
  assert.deepEqual(names(up)[0], ['old', 'target']);   // not new, so before the new ones
  const out = rate(data, { card: 10, side: 'target', reps: 0, rating: 'good' }, T0);
  assert.deepEqual(out.data.cards[10].state, typed);
  assert.ok(out.data.cards[10].targetState);
  assert.equal(data.cards[10].targetState, undefined);   // never mutates
});

test('A4: due before new, oldest due first; known, flagged and sentence-less words are not served', () => {
  const dueOld = word('old', { targetState: review(null, 'good', new Date(T0 - 40 * DAY)), state: review(null, 'good', new Date(T0 - 39 * DAY)) });
  const dueNew = word('newer', { targetState: review(null, 'good', new Date(T0 - 20 * DAY)), state: review(null, 'good', new Date(T0 - 19 * DAY)) });
  const fresh = word('fresh');
  assert.deepEqual(names(queue(deck([fresh, dueNew, dueOld]), 'es', T0)), [['old', 'target'], ['newer', 'target'], ['fresh', 'target']]);
  const data = deck([word('k', { known: T0.toISOString() }), word('f'), word('gone', { sentence: 'nowhere' })]);
  data.sentences.find(s => s.id === 's-f').flagged = T0.toISOString();
  data.sentences = data.sentences.filter(s => s.id !== 'nowhere');
  assert.deepEqual(queue(data, 'es', T0), []);
});

test('A5: a rating saves the side, logs one entry and returns the card; bad input refuses, a stale press refuses', () => {
  const data = deck([word('a')]);
  const out = rate(data, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0);
  assert.equal(out.data.log.length, 1);
  assert.deepEqual(out.data.log[0], { at: T0.toISOString(), point: 'es/vocab', word: 'a', sentence: 's-a', side: 'target', rating: 'good' });
  assert.equal(out.data.cards[0].targetState.reps, 1);
  assert.equal(out.data.cards[0].state, null);
  assert.equal(out.card.reps, 1);
  const status = fn => { try { fn(); return 200; } catch (err) { return err.status; } };
  for (const bad of [
    { card: 9, side: 'target', reps: 0, rating: 'good' }, { card: 'x', side: 'target', reps: 0, rating: 'good' },
    { card: 0, side: 'left', reps: 0, rating: 'good' }, { card: 0, side: 'target', reps: 0, rating: 'perfect' },
    { card: 0, side: 'target', reps: 'x', rating: 'good' }, { card: 0, side: 'toString', reps: 0, rating: 'toString' },
  ]) assert.equal(status(() => rate(data, bad, T0)), 400, JSON.stringify(bad));
  assert.equal(status(() => rate(out.data, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0)), 409);
  const other = { ...data, cards: [{ point: 'es/ser-estar', usage: 'x', state: null }] };
  assert.equal(status(() => rate(other, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0)), 400);
  const known = deck([word('k', { known: T0.toISOString() })]);
  assert.equal(status(() => rate(known, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0)), 409);
  const flagged = deck([word('f')]);
  flagged.sentences[0].flagged = T0.toISOString();
  assert.equal(status(() => rate(flagged, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0)), 409);
});

test('A1: two readings of one Japanese spelling are two new words on the daily cap', () => {
  const ja = (word, reading, id) => ({ point: 'ja/vocab', word, reading, parts: [{ t: word, rt: reading }], meaning: 'm', sentence: id, added: T0.toISOString(), state: null });
  const s = id => ({ id, ja: `${id}です。`, en: 'e', source: 'Tatoeba', licence: 'x' });
  const cards = Array.from({ length: 22 }, (_, i) => ja(`語${i}`, `ご${i}`, `j${i}`));
  const log = [{ reading: 'にんき' }, { reading: 'ひとけ' }].map(e => ({ at: T0.toISOString(), point: 'ja/vocab', word: '人気', rating: 'good', ...e }));
  assert.equal(queue({ cards, log, sentences: cards.map(c => s(c.sentence)) }, 'ja', T0).length, 18);
});

test('A6: labels read as a person would, and each is what that rating saves', () => {
  assert.deepEqual([span(60_000), span(600_000), span(3_600_000), span(4 * DAY), span(90 * DAY), span(400 * DAY)], ['1m', '10m', '1h', '4d', '3mo', '1y']);
  assert.equal(span(1000), '1m');
  const state = review(review(null, 'good', new Date(T0 - 30 * DAY)), 'good', new Date(T0 - 20 * DAY));
  const seed = 'word/english';
  const shown = preview(state, T0, seed);
  for (const r of ['again', 'hard', 'good', 'easy']) assert.equal(reviewSeeded(state, r, T0, seed).due, shown[r]);
  // the clock no longer moves the fuzz: seconds later a press still saves what the button said
  const soon = new Date(T0.getTime() + 20_000);
  for (const r of ['hard', 'good', 'easy']) assert.equal(new Date(reviewSeeded(state, r, soon, seed).due).getTime() - soon.getTime(), new Date(shown[r]).getTime() - T0.getTime());
  const data = deck([word('a', { state })]);
  const [card] = served(data, 'es', T0);
  assert.deepEqual(Object.keys(card.next), ['again', 'hard', 'good', 'easy']);
  const out = rate(data, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0);
  assert.equal(span(new Date(out.data.cards[0].targetState.due) - T0), card.next.good);
});

test('A7: the gloss drops brackets and what follows a semicolon, blanks the word itself, and is never empty', () => {
  assert.equal(gloss('clouds (plural of nube)', 'nubes'), 'clouds');
  assert.equal(gloss('how (to what degree); used before an adjective, like "how wide"', 'cuán'), 'how');
  assert.equal(gloss('God, in the set phrase "si Dios quiere" meaning "God willing"', 'dios'), 'God, in the set phrase "si ___ quiere" meaning "God willing"');
  assert.equal(gloss('net (after costs); feminine plural of neto (neto)', 'netas'), 'net');
  assert.equal(gloss('(only a bracket)', 'x'), '(only a bracket)');
});

test('ticket 138: "Not right?" sets a class card aside and back: out of its line, no rating taken, no log entry, the sentence untouched', () => {
  const shared = word('pagar', { list: 'class', sentence: 's-shared' }), other = word('vender', { list: 'class', sentence: 's-shared' });
  const data = { cards: [shared, other, word('tapped')], log: [], sentences: [sentence('s-shared', 'Quiero pagar y vender.'), sentence('s-tapped', 'Veo tapped aquí.')] };
  const line = new Set(['pagar', 'vender']), up = d => queue(d, 'es', T0, line).map(u => u.card.word);
  const out = setAside(data, { card: 0, aside: true }, T0);
  assert.equal(out.cards[0].aside, T0.toISOString());
  assert.deepEqual(up(out), ['vender']);   // the word that shares its sentence stays up
  assert.deepEqual([out.log, out.sentences], [[], data.sentences]);
  assert.equal(data.cards[0].aside, undefined);   // never the input
  assert.throws(() => rate(out, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0), { status: 409 });
  assert.equal(setAside(out, { card: 0, aside: true }, later(T0)).cards[0].aside, T0.toISOString());   // the first time stays
  const back = setAside(out, { card: 0, aside: false }, T0);
  assert.deepEqual(back, data);
  assert.deepEqual(up(back), ['pagar', 'vender']);
  assert.throws(() => setAside(data, { card: 2, aside: true }, T0), { status: 400 });   // a tapped word has "I know this already"
  assert.throws(() => setAside(data, { card: 0, aside: 'yes' }, T0), { status: 400 });
  assert.throws(() => setAside(data, { card: 9, aside: true }, T0), { status: 400 });
});

test('A8: known takes both sides out and back, keeps the history, writes no log entry', () => {
  const state = review(null, 'good', new Date(T0 - 9 * DAY));
  const data = deck([word('a', { state, targetState: state })]);
  const out = setKnown(data, { card: 0, known: true }, T0);
  assert.equal(out.cards[0].known, T0.toISOString());
  assert.deepEqual(out.cards[0].state, state);
  assert.equal(out.log.length, 0);
  assert.deepEqual(queue(out, 'es', T0), []);
  const back = setKnown(out, { card: 0, known: false }, T0);
  assert.equal('known' in back.cards[0], false);
  assert.equal(queue(back, 'es', T0).length, 1);
  assert.throws(() => setKnown(data, { card: 0, known: 'yes' }, T0), { status: 400 });
  assert.throws(() => setKnown(data, { card: 7, known: true }, T0), { status: 400 });
});

test('A9: a Spanish sentence comes as parts with its own word marked, however it is written', () => {
  const data = { cards: [word('nubes', { sentence: 's1' })], log: [], sentences: [sentence('s1', 'Las Nubes son blancas, nubes.')] };
  const [card] = served(data, 'es', T0);
  assert.deepEqual(card.sentence.parts, [{ t: 'Las ' }, { t: 'Nubes', own: true }, { t: ' son blancas, ' }, { t: 'nubes', own: true }, { t: '.' }]);
  assert.equal(card.sentence.en, 'English.');
  assert.equal(card.gloss, 'nubes meaning'.replace('nubes', '___'));
  const none = { cards: [word('sol', { sentence: 's1' })], log: [], sentences: [sentence('s1', 'Las nubes son blancas.')] };
  assert.deepEqual(served(none, 'es', T0)[0].sentence.parts, [{ t: 'Las nubes son blancas.' }]);
});

test('A9: a Japanese sentence comes as parts with readings, its own word by word and reading, the particle gap filled', () => {
  const s = { id: 'j1', usage: 'ni-place', ja: '学校に行きます。', ruby: '学校【がっこう】に行【い】きます。', en: 'I go to school.', gapAt: [2, 3], form: 'に', source: 'Tatoeba', licence: 'CC BY 2.0 FR' };
  const card = { point: 'ja/vocab', word: '学校', reading: 'がっこう', parts: [{ t: '学校', rt: 'がっこう' }], meaning: 'school', sentence: 'j1', added: T0.toISOString(), state: null };
  const [view] = served({ cards: [card], log: [], sentences: [s] }, 'ja', T0);
  assert.equal(view.reading, 'がっこう');
  assert.deepEqual(view.sentence.parts.map(p => p.t).join(''), '学校に行きます。');
  assert.deepEqual(view.sentence.parts[0], { t: '学校', rt: 'がっこう', own: true });
  assert.ok(view.sentence.parts.some(p => p.t === '行' && p.rt === 'い' && !p.own));
});

test('A10: the overview counts each language, and every word has its status', () => {
  const held = review(review(null, 'easy', new Date(T0 - 400 * DAY)), 'easy', new Date(T0 - 200 * DAY));
  const data = deck([word('new1'), word('learn', { targetState: review(null, 'good', new Date(T0 - DAY)) }), word('hold', { state: held, targetState: held }), word('k', { known: T0.toISOString() })]);
  assert.ok(held.stability >= 21);
  const { langs } = overview(data, T0);
  const es = langs.find(l => l.lang === 'es');
  assert.deepEqual(es.counts, { due: queue(data, 'es', T0).length, new: 1, learning: 1, holding: 1, known: 1 });
  assert.deepEqual(es.words.map(w => [w.word, w.status]), [['new1', 'new'], ['learn', 'learning'], ['hold', 'holding'], ['k', 'known']]);
  assert.equal(es.words[0].sentence, 'Veo new1 aquí.');
  assert.equal(es.words[0].en, 'English.');
  assert.deepEqual(langs.map(l => l.lang), ['es', 'ja', 'zh']);
  assert.equal(langs.find(l => l.lang === 'ja').words.length, 0);
});
