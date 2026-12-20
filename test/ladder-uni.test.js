// Ticket 139: a University grammar session keeps its answers under University's own point (es/uni), so a lesson that isn't
// started stays untouched for Today, the Lessons tab and its own first session. The verb forms are the verbos fixture; no model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { review } from '../lib/fsrs.js';
import { formsEs } from '../lib/forms-es.js';
import { UNI, started, build, answer, next, flag, current, due, dueUni, today } from '../lib/ladder.js';

const forms = formsEs(fileURLToPath(new URL('./fixtures/verbos', import.meta.url)));
const NOW = new Date('2026-11-16T09:00:00'), EARLIER = new Date('2026-11-16T08:00:00'), OCTOBER = new Date('2026-10-01T09:00:00');
const OLD = review(null, 'good', OCTOBER);   // due long ago
const PRET = { mood: 'indicativo', tense: 'preterito' };
const U = (id, lesson = 16) => ({ id, name: `Name ${id}`, hint: `Hint ${id}?`, why: `Why ${id}.`, rule: `The rule of ${id}.`, tense: PRET, lesson });
const IDS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'], USAGES = IDS.map(id => U(id));
const gap = (n, usage) => ({ id: `tatoeba:${n}#gap`, lesson: 16, usage, kind: 'gap', es: `Ayer fui al sitio ${n}.`, en: `Yesterday I went to place ${n}.`, form: 'fui', verb: 'ir', person: '1s',
  source: `https://tatoeba.org/en/sentences/show/${n}`, licence: 'CC BY 2.0 FR' });
const POOL = { items: IDS.map((u, k) => gap(k + 1, u)) };   // one sentence per usage: tatoeba:1 is p1's
const SER = ['ser-identity', 'ser-origin', 'estar-location', 'estar-state'];
const drillGap = (n, usage) => ({ id: `tatoeba:${n}#gap`, lesson: 31, point: 'es/ser-estar', usage, kind: 'gap', es: 'Yo soy alguien.', en: 'I am someone.', form: 'soy', source: 'Tatoeba', licence: 'CC BY 2.0 FR' });
const rated = (point, usage, item, when = EARLIER) => ({ at: when.toISOString(), point, usage, item, kind: 'gap', typed: 'fui', verdict: 'correct', rating: 'good' });
const noModel = async () => assert.fail('the model must not be called');
const data = (cards = [], log = []) => ({ cards, log, sentences: [] });
const word = w => ({ point: 'es/vocab', word: w });
const first = (d, pool = POOL) => build(d, pool, 'es/16', { mode: 'first', usages: USAGES, random: () => 0.5 });
/** The current item answered right, and the next one asked for (which writes the answer). */
async function right(d, s, typed = 'fui') {
  ({ session: s } = await answer(s, typed, { forms, ask: noModel, now: NOW }));
  return next(d, s);
}

test('dueUni: a line\'s usages are owed though their lesson has no card, five new a day; Today owes nothing of it', () => {
  const o = dueUni(data(), POOL, NOW);
  assert.deepEqual([o.due, o.new.map(u => u.usage), o.all.map(u => u.usage)], [[], IDS.slice(0, 5), IDS]);
  assert.deepEqual(due(data(), POOL, NOW), { due: [], new: [] });
});

test('a card under es/uni is University\'s alone: due there when due, nothing for Today, and the lesson is not started', () => {
  const d = data([{ point: UNI, usage: 'p1', state: OLD }], [rated(UNI, 'p1', 'tatoeba:1#gap', OCTOBER)]);
  const o = dueUni(d, POOL, NOW);
  assert.deepEqual([o.due.map(u => u.usage), o.new.map(u => u.usage)], [['p1'], ['p2', 'p3', 'p4', 'p5', 'p6']]);
  assert.equal(o.due[0].card, d.cards[0]);
  assert.deepEqual(due(d, POOL, NOW), { due: [], new: [] });
  assert.equal(started(d, 'es/16', false), false);
  assert.equal(first(d).mode, 'first');
});

test('the lesson\'s card comes before University\'s own', () => {
  const d = data([{ point: UNI, usage: 'p1', state: review(null, 'good', NOW) }, { point: 'es/16', usage: 'p1', state: OLD }]);
  const o = dueUni(d, POOL, NOW);
  assert.deepEqual([o.due.map(u => u.usage), o.due[0].card.point], [['p1'], 'es/16']);
});

test('the day\'s five new usages: a review of a card he already has uses none, and Today\'s five and University\'s are apart', () => {
  // four ser/estar reviews in University today: those cards are the drill's, so five new are still offered
  const serCards = SER.map(usage => ({ point: 'es/ser-estar', usage, state: review(OLD, 'good', EARLIER) }));
  const serLog = SER.map((u, k) => rated(UNI, u, `tatoeba:${90 + k}#gap`));
  assert.equal(dueUni(data(serCards, serLog), POOL, NOW).new.length, 5);
  // three new usages in University today leave two there, and Today's five whole
  const three = ['p1', 'p2', 'p3'];
  const uni = data([{ point: 'es/16', usage: 'p7', state: OLD }, ...three.map(usage => ({ point: UNI, usage, state: review(null, 'good', EARLIER) }))], three.map((u, k) => rated(UNI, u, `tatoeba:${k + 1}#gap`)));
  assert.deepEqual(dueUni(uni, POOL, NOW).new.map(u => u.usage), ['p4', 'p5']);
  assert.deepEqual(due(uni, POOL, NOW).new.map(u => u.usage), ['p1', 'p2', 'p3', 'p4', 'p5']);   // the lesson is started (p7), and has no card for these
  // five new usages in Today today leave University's whole
  const five = IDS.slice(0, 5);
  const todays = data(five.map(usage => ({ point: 'es/16', usage, state: review(null, 'good', NOW) })), five.map((u, k) => rated('es/16', u, `tatoeba:${k + 1}#gap`)));
  assert.deepEqual(due(todays, POOL, NOW).new, []);
  assert.deepEqual(dueUni(todays, POOL, NOW).new.map(u => u.usage), ['p6', 'p7']);
});

test('a University session: every answer is logged under es/uni, a new usage\'s card goes there, a card he has is rated where it is', async () => {
  let d = data([word('casa'), { point: 'es/16', usage: 'p2', state: OLD }]);
  let s = today(d, POOL, { usages: USAGES, now: NOW, uni: true });
  assert.deepEqual([s.uni, s.mode, s.items.map(i => i.usage)], [true, 'today', ['p2', 'p1', 'p3', 'p4', 'p5', 'p6']]);   // what is due, then five new
  ({ data: d, session: s } = next(d, s));
  ({ data: d, session: s } = await right(d, s));   // p2: the lesson's card
  ({ data: d, session: s } = await right(d, s));   // p1: new
  assert.deepEqual(d.cards.map(c => [c.point, c.usage ?? c.word]), [['es/vocab', 'casa'], ['es/16', 'p2'], [UNI, 'p1']]);
  assert.deepEqual([d.cards[1].state.reps, d.cards[2].state.reps], [2, 1]);
  assert.deepEqual(d.log.map(e => [e.point, e.usage, e.item, e.rating, 'sentence' in e]), [[UNI, 'p2', 'tatoeba:2#gap', 'good', false], [UNI, 'p1', 'tatoeba:1#gap', 'good', false]]);
  // Today's five are untouched by the new one, and the lesson's own session would still be what it was
  assert.deepEqual(due(d, POOL, NOW).new.map(u => u.usage), ['p1', 'p3', 'p4', 'p5', 'p6']);
});

test('University\'s own card is rated again where it is', async () => {
  let d = data([{ point: UNI, usage: 'p1', state: OLD }]);
  let s = today(d, { items: [gap(1, 'p1')] }, { usages: USAGES, now: NOW, uni: true });
  ({ data: d, session: s } = next(d, s));
  ({ data: d } = await right(d, s));
  assert.deepEqual(d.cards.map(c => [c.point, c.usage, c.state.reps]), [[UNI, 'p1', 2]]);
  assert.equal(started(d, 'es/16', false), false);
});

test('a ser/estar sentence in University: the drill\'s card is rated, the entry names no sentence, and lesson 31 is not started by it', async () => {
  const pool = { items: [drillGap(90, 'ser-identity')] };
  let d = data([{ point: 'es/ser-estar', usage: 'ser-identity', state: OLD }]);
  let s = today(d, pool, { usages: [{ ...U('ser-identity', 31), tense: undefined }], now: NOW, uni: true });
  ({ data: d, session: s } = next(d, s));
  ({ data: d } = await right(d, s, 'soy'));
  assert.deepEqual(d.cards.map(c => [c.point, c.state.reps]), [['es/ser-estar', 2]]);
  assert.deepEqual([d.log.length, d.log[0].point, 'sentence' in d.log[0]], [1, UNI, false]);
  assert.equal(started(d, 'es/ser-estar', true), false);
});

test('a flag in University is logged under the sentence\'s lesson: the sentence stays out of the lesson too, and nothing is started', () => {
  const pool = { items: [gap(1, 'p1'), gap(8, 'p1')] };
  let d = data(), s = today(d, pool, { usages: USAGES, now: NOW, uni: true });
  ({ data: d, session: s } = next(d, s));
  const gone = current(s).id, kept = pool.items.find(i => i.id !== gone).id;
  ({ data: d, session: s } = flag(d, s, NOW));
  assert.deepEqual(d.log.map(e => [e.point, e.item, e.flag, 'rating' in e]), [['es/16', gone, true, false]]);
  assert.equal(current(s).id, kept, 'the usage goes on with its other sentence');
  assert.deepEqual(dueUni(d, pool, NOW).new[0].gaps.map(i => i.id), [kept]);
  assert.deepEqual(first(d, pool).items.map(i => i.id), [kept]);
  assert.equal(started(d, 'es/16', false), false);
  // and once the lesson is started, Today leaves the sentence out as well
  const begun = { ...d, cards: [{ point: 'es/16', usage: 'p2', state: OLD }] };
  assert.deepEqual(due(begun, pool, NOW).new.map(x => x.gaps.map(i => i.id)), [[kept]]);
});

test('when the lesson\'s own first session rates a usage University holds, that card moves into the lesson with its state, in its place', async () => {
  let d = data([word('a'), { point: UNI, usage: 'p1', state: OLD }, word('b')]);
  let s = first(d, { items: [gap(1, 'p1')] });
  assert.equal(s.mode, 'first');
  ({ data: d, session: s } = next(d, s));
  ({ data: d, session: s } = await right(d, s));
  assert.equal(s.mode, 'first');
  assert.deepEqual(d.cards.map(c => [c.point, c.usage ?? c.word]), [['es/vocab', 'a'], ['es/16', 'p1'], ['es/vocab', 'b']]);
  assert.equal(d.cards[1].state.reps, 2, 'its state went with it');
  assert.deepEqual(Object.keys(d.cards[1]), ['point', 'usage', 'state']);
  assert.deepEqual(d.log.map(e => [e.point, e.practice]), [['es/16', undefined]]);
});

test('in a started lesson Today offers a usage University holds as new once, and its rating moves the card into the lesson', async () => {
  let d = data([{ point: UNI, usage: 'p1', state: OLD }, { point: 'es/16', usage: 'p2', state: review(null, 'good', NOW) }]);   // University's card first: it must stay first
  let s = today(d, { items: [gap(1, 'p1'), gap(2, 'p2')] }, { usages: USAGES, now: NOW });
  assert.deepEqual([s.uni, s.items.map(i => i.usage)], [undefined, ['p1']]);
  ({ data: d, session: s } = next(d, s));
  ({ data: d } = await right(d, s));
  assert.deepEqual(d.cards.map(c => [c.point, c.usage, c.state.reps]), [['es/16', 'p1', 2], ['es/16', 'p2', 1]]);
  assert.equal(d.log[0].point, 'es/16');
});
