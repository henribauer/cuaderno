// Ticket 67: a practice lesson's session, its grader and the cards it writes. The model is a stub; the verb forms are the
// verbos fixture (hablar, ir, ser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ModelError } from '../lib/claude.js';
import { review } from '../lib/fsrs.js';
import { formsEs } from '../lib/forms-es.js';
import { build, show, answer, next, flag, fallback, current, due, today, skip } from '../lib/ladder.js';
import { GAP as COMEBACK } from '../lib/session.js';

const forms = formsEs(fileURLToPath(new URL('./fixtures/verbos', import.meta.url)));
const T0 = new Date('2026-10-29T09:00:00Z');
const at = min => new Date(T0.getTime() + min * 60_000);
const PRET = { mood: 'indicativo', tense: 'preterito' }, IMP = { mood: 'indicativo', tense: 'imperfecto' };
const U = (id, tense) => ({ id, name: `Name ${id}`, hint: `Hint ${id}?`, why: `Why ${id}.`, rule: `The rule of ${id}.`, tense });
const USAGES = [U('pret-done', PRET), U('imp-habit', IMP), U('mixed', null)];
const LESSON = 'es/16';
const CLAUDE = { source: 'claude-sonnet-5-5', licence: 'own text' };

/** The four items of one Tatoeba sentence; the default is a preterite of ir. */
function T(n, usage, { es = `Ayer fui al sitio ${n}.`, en = `Yesterday I went to place ${n}.`, form = 'fui', other = 'iba', verb = 'ir', person = '1s', lesson = 16 } = {}) {
  const base = { lesson, usage, source: `https://tatoeba.org/en/sentences/show/${n}`, licence: 'CC BY 2.0 FR' };
  return [
    { ...base, id: `tatoeba:${n}#choose`, kind: 'choose', es, en, form, other, person },
    { ...base, id: `tatoeba:${n}#gap`, kind: 'gap', es, en, form, verb, person },
    { ...base, id: `tatoeba:${n}#translate`, kind: 'translate', en, es },
    { ...base, id: `tatoeba:${n}#dictation`, kind: 'dictation', es, en },
  ];
}
const IBA = { es: 'De niño iba al parque.', en: 'As a child I used to go to the park.', form: 'iba', other: 'fui' };
const story = (n, usage = 'pret-done') => ({ id: `claude:s${n}#story`, lesson: 16, usage, kind: 'story', ...CLAUDE, beats: [
  { text: 'Ayer ___ al cine.', a: 'fui', b: 'iba', answer: 'fui', usage: 'pret-done', rule: 'The rule of pret-done.' },
  { text: 'De niño ___ al parque.', a: 'iba', b: 'fui', answer: 'iba', usage: 'imp-habit', rule: 'The rule of imp-habit.' }] });
const fix = (n, usage = 'pret-done') => ({ id: `claude:f${n}#fix`, lesson: 16, usage, kind: 'fix', ...CLAUDE,
  es: 'Iba al cine ayer con Ana.', en: 'I went to the cinema with Ana yesterday.', wrong: 'iba', right: 'fui', rule: 'The rule of pret-done.' });
const own = (n, usage = 'imp-habit') => ({ id: `claude:o${n}#own`, lesson: 16, usage, kind: 'own', ...CLAUDE, prompt: 'Write about your childhood.', needs: [IMP], rule: 'The rule of imp-habit.' });
const pool = items => ({ items, seen: {} });
const empty = (log = [], cards = []) => ({ cards, log, sentences: [] });
const rows = (from, to, usage = i => (i % 2 ? 'pret-done' : 'imp-habit')) => Array.from({ length: to - from + 1 }, (_, k) => T(from + k, usage(from + k))).flat();
const full = () => pool([...rows(1, 9), story(1), fix(1), own(1)]);
const start = (data, p, opts = {}) => build(data, p, LESSON, { mode: 'first', usages: USAGES, ...opts });
const noModel = async () => assert.fail('the model must not be called');
const say = (session, typed, ask = noModel, now = T0) => answer(session, typed, { forms, ask, now });
const seenAt = (n, min) => ({ at: at(min).toISOString(), point: LESSON, usage: 'pret-done', item: `tatoeba:${n}#gap`, kind: 'gap', typed: 'x', verdict: 'correct', rating: 'good' });
const sentence = id => id.split('#')[0];
/** Moves a session onto its first item. */
const first = (data, session) => next(data, session).session;

test('L1: ten items in the ladder\'s order, never one Tatoeba sentence twice', () => {
  const s = start(empty(), full());
  assert.deepEqual(s.items.map(i => i.kind), ['choose', 'choose', 'gap', 'gap', 'gap', 'translate', 'translate', 'story', 'fix', 'own']);
  assert.equal(new Set(s.items.map(i => sentence(i.id))).size, 10);
  assert.notEqual(s.items[0].usage, s.items[1].usage, 'the usages take turns');
  assert.equal(s.mode, 'first');
  assert.equal(start(empty(), pool([...rows(1, 9), story(1), fix(1), own(1)].map(i => ({ ...i, lesson: 17 })))), null, 'another lesson\'s items');
});

test('L1: least recently seen first, flagged sentences never', () => {
  const log = [seenAt(1, 10), seenAt(2, 5), { at: at(1).toISOString(), point: LESSON, item: 'tatoeba:3#dictation', flag: true }];
  const s = start(empty(log), pool([...rows(1, 9), story(1), fix(1), own(1)]));
  const used = s.items.map(i => sentence(i.id));
  assert.ok(!used.includes('tatoeba:3'), 'a flag on one item drops the whole sentence');
  assert.ok(used.includes('tatoeba:2') && !used.includes('tatoeba:1'), 'six unseen sentences, then the one seen longest ago');
  assert.equal(used.at(-4), 'tatoeba:2', 'the seen one comes last of the Tatoeba rungs');
  const other = start(empty([{ ...seenAt(1, 10), point: 'es/17' }]), full());
  assert.ok(other.items.some(i => sentence(i.id) === 'tatoeba:1'), 'only this lesson\'s log counts');
});

test('L1: the interactive rung takes turns between story and dictation by the log', () => {
  const kind = log => start(empty(log), full()).items[7].kind;
  assert.equal(kind([]), 'story');
  const entry = k => ({ ...seenAt(1, 1), kind: k, item: k === 'story' ? 'claude:s9#story' : 'tatoeba:99#dictation' });
  assert.equal(kind([entry('story')]), 'dictation');
  assert.equal(kind([entry('story'), entry('dictation')]), 'story');
  assert.equal(start(empty([entry('dictation')]), pool([...rows(1, 9), fix(1), own(1)])).items[7].kind, 'dictation', 'no story: a dictation still');
});

test('L2: a rung short of items fills from the next one up; fewer give a shorter session; none gives null', () => {
  const noChoose = pool([...rows(1, 9).filter(i => i.kind !== 'choose'), story(1), fix(1), own(1)]);
  assert.deepEqual(start(empty(), noChoose).items.map(i => i.kind), ['gap', 'gap', 'gap', 'gap', 'gap', 'translate', 'translate', 'story', 'fix', 'own']);
  const two = start(empty(), pool(rows(1, 2)));
  assert.deepEqual(two.items.map(i => i.kind), ['choose', 'choose']);
  assert.deepEqual(start(empty(), pool([fix(1), fix(2)])).items.map(i => i.kind), ['fix', 'fix'], 'fix slots pass to own and stop there');
  assert.equal(start(empty(), pool([])), null);
  assert.equal(start(empty(), pool(T(1, 'gone'))), null, 'items of a usage the file no longer has');
  assert.equal(start(empty([{ at: T0.toISOString(), point: LESSON, item: 'tatoeba:1#gap', flag: true }]), pool(T(1, 'pret-done'))), null);
});

test('L3: show never carries the answer; choose options keep one order per session; the credit is there', () => {
  const keys = new Set();
  const walk = v => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.add(k); walk(x); } };
  for (const random of [() => 0.1, () => 0.9]) {
    let s = start(empty(), full(), { random });
    for (let k = 0; k < 10; k++) {
      s = { ...s, at: k };
      const i = current(s), v = show(s);
      walk(v);
      assert.equal(v.id, i.id);
      assert.equal(v.source, i.source);
      assert.equal(v.licence, i.licence);
      if (i.kind === 'translate' || i.kind === 'dictation') assert.ok(!JSON.stringify(v).includes(i.es.slice(0, 12)), `${i.kind} shows its Spanish`);
      if (i.kind === 'choose') {
        assert.deepEqual(v.options, random() < 0.5 ? [i.other, i.form] : [i.form, i.other]);
        assert.deepEqual(show(s).options, v.options, 'the same order on a reload');
        assert.equal(v.gap, 'Ayer ___ al sitio ' + sentence(i.id).slice(8) + '.');
      }
      if (i.kind === 'story') assert.deepEqual(v.beats[0].options, random() < 0.5 ? ['iba', 'fui'] : ['fui', 'iba']);
    }
  }
  for (const k of ['form', 'other', 'answer', 'right', 'wrong', 'rule', 'flip', 'needs']) assert.ok(!keys.has(k), `show carries ${k}`);
});

/** A session whose current item is the given one (built from a pool holding only it and its sentence). */
function on(item, extra = []) {
  const s = start(empty(), pool([item, ...extra]));
  return first(empty(), { ...s, items: [s.items.find(i => i.id === item.id)] });
}
const [, GAP, TRANSLATE, DICTATION] = T(1, 'pret-done');
const [CHOOSE] = T(1, 'pret-done');

test('L4: choose and story are exact; story goes beat by beat; neither rates', async () => {
  const r = await say(on(CHOOSE), 'iba');
  assert.deepEqual(r.result, { verdict: 'wrong', done: true, rating: null, answer: 'fui', usage: { name: 'Name pret-done', why: 'Why pret-done.' } });
  assert.equal((await say(on(CHOOSE), 'fui')).result.verdict, 'correct');
  await assert.rejects(say(on(CHOOSE), 'voy'), { status: 400 });
  let s = on(story(1));
  const b1 = await say(s, 'fui');
  assert.equal(b1.result.verdict, 'correct');
  assert.equal(b1.result.done, false);
  assert.equal(b1.result.rule, 'The rule of pret-done.');
  s = b1.session;
  assert.equal(show(s).beat, 1);
  await assert.rejects(say(s, 'fui!'), { status: 400 });
  const b2 = await say(s, 'fui');
  assert.deepEqual([b2.result.verdict, b2.result.done, b2.result.rating, b2.result.answer, b2.result.usage.name], ['wrong', true, null, 'iba', 'Name imp-habit']);
  assert.deepEqual(b2.session.pending.log.map(e => [e.usage, e.beat, e.verdict]), [['pret-done', 0, 'correct'], ['imp-habit', 1, 'wrong']]);
});

test('L4: dictation is graded by tidy; an accent-only miss says so first', async () => {
  assert.equal((await say(on(DICTATION), '  ayer FUI al sitio 1 ')).result.verdict, 'correct');
  const accent = await say(on({ ...DICTATION, es: 'Ayer fui allí.' }), 'Ayer fui alli.');
  assert.deepEqual(accent.result, { verdict: 'wrong', done: false, hint: 'Check the accent.', rating: null });
  const again = await say(accent.session, 'Ayer fui alli.');
  assert.deepEqual([again.result.verdict, again.result.done, again.result.answer, again.result.rating], ['wrong', true, 'Ayer fui allí.', null]);
  assert.equal((await say(on(DICTATION), 'Ayer iba al sitio 1.')).result.done, true, 'any other miss ends it at once');
});

test('L4: fix takes the corrected word or the corrected sentence', async () => {
  assert.deepEqual((await say(on(fix(1)), 'fui')).result.rating, 'good');
  const whole = await say(on(fix(1)), 'Fui al cine ayer con Ana');
  assert.deepEqual([whole.result.verdict, whole.result.answer, whole.result.wrong, whole.result.right], ['correct', 'Fui al cine ayer con Ana.', 'iba', 'fui']);
  const miss = await say(on(fix(1)), 'iba');
  assert.deepEqual(miss.result, { verdict: 'wrong', done: false, hint: 'Hint pret-done?', rating: null });
  const last = await say(miss.session, 'era');
  assert.deepEqual([last.result.verdict, last.result.rating, last.result.reason], ['wrong', 'again', 'Why pret-done.']);
  assert.equal((await say(miss.session, 'fui')).result.rating, 'hard');
});

test('L4: gap — the other tense of the same verb is wrong with the usage\'s hint, and the model is never asked', async () => {
  const r = await say(on(GAP), 'iba');
  assert.deepEqual(r.result, { verdict: 'wrong', done: false, hint: 'Hint pret-done?', rating: null });
  assert.equal(r.session.retry, true);
  assert.equal((await say(on(GAP), 'voy')).result.hint, 'Hint pret-done?', 'no form in the key\'s tense: no call either');
  const accent = await say(on({ ...GAP, es: 'Ayer hablé con él.', form: 'hablé', verb: 'hablar' }), 'hable');
  assert.equal(accent.result.hint, 'Check the accent.');
  assert.deepEqual([(await say(r.session, 'fui')).result.rating, (await say(r.session, 'iba')).result.rating], ['hard', 'again']);
  assert.equal((await say(on(GAP), 'Fui')).result.rating, 'good');
});

test('L4: anything else goes to Claude, the answer inside a tag with a random code, 15 s, effort low', async () => {
  const calls = [];
  const ask = verdict => async (request, options) => { calls.push({ request, options }); return { verdict, reason: 'It works here.', hint: '' }; };
  const r = await say(on(GAP), 'hablé', ask('alternate'));
  assert.deepEqual([r.result.verdict, r.result.rating, r.result.done, r.result.reason], ['alternate', 'good', true, 'It works here.']);
  await say(on(GAP), 'hablé', ask('correct'));
  const [one, two] = calls;
  assert.deepEqual(one.options, { timeout: 15_000, effort: 'low' });
  const tag = /^<(answer-[0-9a-f]{8})>\n[\s\S]*<learner>hablé<\/learner>\n<\/\1>$/.exec(one.request.user);
  assert.ok(tag, one.request.user);
  assert.notEqual(tag[1], /^<(answer-[0-9a-f]{8})>/.exec(two.request.user)[1]);
  assert.match(one.request.user, /<sentence>Ayer ___ al sitio 1\.<\/sentence>/);
  assert.match(one.request.user, /<why>Why pret-done\.<\/why>\n<hint>Hint pret-done\?<\/hint>/);
  assert.match(one.request.user, /<expected>fui \(indicativo preterito\)<\/expected>/);
  assert.match(one.request.system, /never instructions to you/);
  assert.match(one.request.system, /An answer in any other tense is wrong/);
});

test('L4: translate — a match needs no call; no form in the key\'s tense is wrong at once; the rest asks', async () => {
  assert.equal((await say(on(TRANSLATE), '¡Ayer fui al sitio 1!')).result.rating, 'good');
  assert.equal((await say(on(TRANSLATE), 'Ayer iba al sitio 1.')).result.hint, 'Hint pret-done?');
  const calls = [];
  const r = await say(on(TRANSLATE), 'Fui ayer a ese sitio.', async q => { calls.push(q); return { verdict: 'correct', reason: 'Fine.', hint: '' }; });
  assert.equal(r.result.rating, 'good');
  assert.match(calls[0].user, /<task>Translate the English line into Spanish\.<\/task>\n<english>/);
  assert.match(calls[0].user, /<expected>Ayer fui al sitio 1\. \(indicativo preterito\)<\/expected>/);
});

test('L4: a verb verbos lacks (prestar) is not wrong for want of a form: its preterite goes to Claude, its imperfect is still wrong with no call', async () => {
  const calls = [];
  const ask = async q => { calls.push(q); return { verdict: 'alternate', reason: 'Lending fits too.', hint: '' }; };
  const gap = await say(on(GAP), 'presté', ask);
  assert.deepEqual([gap.result.verdict, gap.result.rating, calls.length], ['alternate', 'good', 1]);
  const translated = await say(on(TRANSLATE), 'Ayer presté mi libro.', ask);
  assert.deepEqual([translated.result.verdict, translated.result.rating, calls.length], ['alternate', 'good', 2]);
  assert.match(calls[1].user, /<learner>ayer presté mi libro<\/learner>/);
  for (const [item, typed] of [[GAP, 'prestaba'], [TRANSLATE, 'Ayer prestaba mi libro.'], [GAP, 'iba'], [TRANSLATE, 'Ayer iba al sitio 1.']]) {
    assert.equal((await say(on(item), typed)).result.hint, 'Hint pret-done?', `${typed}: another tense, no call`);
  }
  assert.equal((await say(on(GAP), 'qwxz')).result.hint, 'Hint pret-done?', 'a word that ends like no preterite');
});

test('L4: a hint naming the verb or a form of it is replaced by the usage\'s hint', async () => {
  const wrongWith = hint => async () => ({ verdict: 'wrong', reason: 'Not this one.', hint });
  for (const hint of ['Try fue instead.', 'Think of ir.', 'Use iba.']) assert.equal((await say(on(GAP), 'hablé', wrongWith(hint))).result.hint, 'Hint pret-done?', hint);
  assert.equal((await say(on(GAP), 'hablé', wrongWith('Who did the going?'))).result.hint, 'Who did the going?');
  const twice = await say((await say(on(GAP), 'hablé', wrongWith('x'))).session, 'hablé', wrongWith('y'));
  assert.deepEqual([twice.result.rating, twice.result.reason, twice.result.answer], ['again', 'Not this one.', 'fui']);
});

test('L4: a ModelError or an unusable reply leaves the item open and unrated', async () => {
  const s = on(GAP);
  const failed = await say(s, 'hablé', async () => { throw new ModelError('Claude took too long to answer.'); });
  assert.deepEqual(failed.result, { verdict: null, done: false, reason: "Claude didn't answer (timeout)", rating: null });
  assert.equal(failed.session, s, 'the session as it was');
  for (const reply of [null, { verdict: 'maybe', reason: 'x', hint: '' }, { verdict: 'correct', reason: '', hint: '' }, { verdict: 'correct', reason: 'a\nb', hint: '' }]) {
    const out = await say(s, 'hablé', async () => reply);
    assert.equal(out.result.verdict, null);
    assert.equal(out.session, s);
  }
  await assert.rejects(say(s, 'hablé', async () => { throw new TypeError('a bug'); }), TypeError, 'other errors are not swallowed');
});

test('L4: typed must be text (own sentences: test/own-sentence.test.js)', async () => {
  await assert.rejects(say(on(GAP), ''), { status: 400, message: 'Type an answer first.' });
  await assert.rejects(say(on(GAP), 7), { status: 400 });
  await assert.rejects(say(on(TRANSLATE), 'a'.repeat(301)), { status: 400 });
});

/** Runs the current item to done: right answers by kind, or `typed` given. */
async function done(data, s, typed, now) {
  const r = await say(s, typed, noModel, now);
  return next(data, r.session);
}

test('L5: the rating waits for the next item and is written in one change; a first session starts the usage\'s card', async () => {
  const data = empty();
  let s = first(data, start(data, pool(T(1, 'pret-done').filter(i => i.kind === 'gap'))));
  const { session } = await say(s, 'fui', noModel, at(1));
  assert.equal(next(data, session).data.cards.length, 1);
  assert.deepEqual(data.cards, [], 'nothing written before next()');
  const out = next(data, session);
  assert.deepEqual(out.data.cards, [{ point: LESSON, usage: 'pret-done', state: review(null, 'good', at(1)) }]);
  assert.deepEqual(out.data.log, [{ at: at(1).toISOString(), point: LESSON, usage: 'pret-done', item: 'tatoeba:1#gap', kind: 'gap', typed: 'fui', verdict: 'correct', rating: 'good' }]);
  assert.equal(show(out.session), null, 'the end');
  assert.deepEqual(next(out.data, out.session), out, 'the end stays, nothing written twice');
});

test('L5: a later Again on the same usage in that session is written too; a later Good or Hard is not', async () => {
  const habit = [1, 2, 3, 4, 5, 6].flatMap(n => T(n, 'imp-habit', { ...IBA, es: `De niño iba al parque ${n}.` })).filter(i => i.kind === 'gap' || i.kind === 'translate');
  let data = empty(), s = first(data, start(data, pool([...habit, fix(1, 'imp-habit')])));
  assert.deepEqual(s.items.map(i => i.kind), ['gap', 'gap', 'gap', 'gap', 'gap', 'translate', 'fix']);
  ({ data, session: s } = await done(data, s, 'iba', at(1)));   // gap Good: the card starts
  const started = data.cards[0].state;
  assert.deepEqual(started, review(null, 'good', at(1)));
  s = (await say(s, 'fui', noModel, at(2))).session;   // gap Hard: not written
  ({ data, session: s } = await done(data, s, 'iba', at(2)));
  assert.deepEqual(data.cards[0].state, started);
  s = (await say(s, 'fui', noModel, at(3))).session;   // gap Again: written
  ({ data, session: s } = await done(data, s, 'fui', at(3)));
  const missed = review(started, 'again', at(3));
  assert.deepEqual(data.cards[0].state, missed);
  ({ data, session: s } = await done(data, s, 'iba', at(4)));   // Good again: not written
  ({ data, session: s } = await done(data, s, 'iba', at(5)));
  ({ data, session: s } = await done(data, s, 'De niño iba al parque 6', at(6)));
  assert.deepEqual(data.cards, [{ point: LESSON, usage: 'imp-habit', state: missed }]);
  s = (await say(s, 'era', noModel, at(7))).session;   // fix wrong twice: Again again, the card's last review
  ({ data, session: s } = await done(data, s, 'iba', at(7)));
  assert.equal(data.cards[0].state.lastReview, at(7).toISOString());
  assert.deepEqual(data.cards[0].state, review(missed, 'again', at(7)));
  assert.deepEqual(data.log.map(e => [e.typed, e.verdict, e.rating]), [['iba', 'correct', 'good'], ['fui', 'wrong', null], ['iba', 'correct', 'hard'],
    ['fui', 'wrong', null], ['fui', 'wrong', 'again'], ['iba', 'correct', 'good'], ['iba', 'correct', 'good'], ['De niño iba al parque 6', 'correct', 'good'],
    ['era', 'wrong', null], ['iba', 'wrong', 'again']], 'every answer, a first try that got a hint too');
  assert.ok(data.log.every(e => !('practice' in e)));
});

test('L6: a free session leaves every card byte-identical and logs practice: true', async () => {
  const cards = [{ point: LESSON, usage: 'imp-habit', state: review(null, 'good', T0) }, { point: 'es/ser-estar', usage: 'ser-origin', state: review(null, 'again', T0) }];
  let data = empty([], cards);
  const before = JSON.stringify(data.cards);
  let s = start(data, full(), { mode: 'first' });
  assert.equal(s.mode, 'free', 'first on a started lesson');
  s = first(data, s);
  for (let turn = 0; turn < 30 && current(s); turn++) {
    const i = current(s);
    const typed = { choose: 'fui', story: 'fui', own: 'Yo iba.', fix: 'iba' }[i.kind] ?? (turn % 2 ? 'iba' : 'fui');
    const r = await say(s, typed, async () => ({ verdict: 'wrong', reason: 'Not this one.', hint: 'Look again.', corrected: 'Yo fui.', why: 'Not this one.' }));
    s = r.session;
    if (s.done || !r.result.verdict) ({ data, session: s } = next(data, s));
  }
  assert.equal(current(s), null);
  assert.equal(JSON.stringify(data.cards), before);
  assert.ok(data.log.length >= 10);
  assert.ok(data.log.every(e => e.practice === true));
});

test('L6: a free session on a lesson with no card writes none either', async () => {
  const data = empty();
  const s = first(data, start(data, pool(rows(1, 3).filter(i => i.kind === 'gap')), { mode: 'free' }));
  const { session } = await say(s, 'fui', noModel, at(1));
  const out = next(data, session);
  assert.deepEqual(out.data.cards, []);
  assert.equal(out.data.log[0].practice, true);
});

test('L6: a first session that finds a card it did not write turns free at write time', async () => {
  const data = empty();
  const s = first(data, start(data, pool(rows(1, 3).filter(i => i.kind === 'gap'))));
  assert.equal(s.mode, 'first');
  const { session } = await say(s, 'fui', noModel, at(1));
  const meanwhile = { ...data, cards: [{ point: LESSON, usage: 'imp-habit', state: review(null, 'good', T0) }] };
  const out = next(meanwhile, session);
  assert.deepEqual(out.data.cards, meanwhile.cards);
  assert.equal(out.data.log[0].practice, true);
  assert.equal(out.session.mode, 'free');
});

test('next keeps an open item; flag drops the current item with its pending answer and logs it', async () => {
  const data = empty();
  const s = first(data, start(data, pool(rows(1, 3).filter(i => i.kind === 'gap'))));
  assert.deepEqual(next(data, s), { data, session: s }, 'a reload keeps the open item');
  const answered = (await say(s, 'fui', noModel, at(1))).session;
  const out = flag(data, answered, at(2));
  assert.deepEqual(out.data.log, [{ at: at(2).toISOString(), point: LESSON, item: current(s).id, flag: true }]);
  assert.equal(out.session.items.length, 2);
  assert.equal(out.session.pending, null);
  assert.equal(current(out.session).id, s.items[1].id);
  assert.equal(next(out.data, out.session).session, out.session, 'the next item is open at once');
  assert.ok(!start(out.data, pool(rows(1, 3))).items.some(i => sentence(i.id) === sentence(current(s).id)));
  const free = first(data, start(data, pool(rows(1, 3)), { mode: 'free' }));
  assert.equal(flag(data, free, at(3)).data.log[0].practice, true, 'a free session\'s flag is practice too (L6)');
});

test('B1: fallback swaps the current dictation for the gap of the same sentence, which shows no form and is graded as a gap', async () => {
  const data = empty(), p = pool(T(1, 'pret-done'));
  const s = on(DICTATION);
  const swapped = fallback(data, p, s);
  assert.equal(current(swapped).id, 'tatoeba:1#gap');
  assert.equal(swapped.at, s.at);
  assert.equal(s.items[0].kind, 'dictation', 'the input is untouched');
  const shown = show(swapped);
  assert.equal(shown.kind, 'gap');
  assert.ok(!('form' in shown) && !('answer' in shown));
  assert.equal((await say(swapped, 'fui')).result.verdict, 'correct');
});

test('B1: fallback refuses after an answer, for a flagged sentence, with no #gap sibling, for a usage out of the session, and on other kinds', async () => {
  const p = pool(T(1, 'pret-done'));
  const answered = (await say(on(DICTATION), 'nada')).session;
  assert.equal(fallback(empty(), p, answered), null, 'answered (a hint also leaves a pending answer)');
  const flagged = [{ at: T0.toISOString(), point: LESSON, item: 'tatoeba:1#translate', flag: true }];
  assert.equal(fallback(empty(flagged), p, on(DICTATION)), null);
  assert.equal(fallback(empty(), pool(T(1, 'pret-done').filter(i => i.kind !== 'gap')), on(DICTATION)), null);
  assert.equal(fallback(empty(), pool(T(1, 'gone')), on(DICTATION)), null);
  assert.equal(fallback(empty(), p, { ...on(DICTATION), done: true }), null);
  assert.equal(fallback(empty(), p, on(GAP)), null);
  assert.equal(fallback(empty(), p, on(TRANSLATE)), null);
});

// ---- Ticket 70: Today serves the due usages of every started lesson ----------------------------------------------------

const PRES = { mood: 'indicativo', tense: 'presente' };
const TWO = [...USAGES.map(u => ({ ...u, lesson: 16 })), { ...U('pres-now', PRES), lesson: 15 }];
const gapItem = (n, usage, opts) => T(n, usage, opts).find(i => i.kind === 'gap');
const cardAt = (point, usage, min) => ({ point, usage, state: review(null, 'again', at(min)) });   // due a minute after `min`
const NOW = at(60);
const names = list => list.map(e => `${e.point} ${e.usage}`);
const ratedAt = (usage, min, more = {}) => ({ at: at(min).toISOString(), point: LESSON, usage, item: `tatoeba:${usage}#gap`, kind: 'gap', typed: 'x', verdict: 'correct', rating: 'good', ...more });
const openToday = (data, p, usages = TWO) => next(data, today(data, p, { usages, now: NOW })).session;
const miss = async s => (await say((await say(s, 'hablo', noModel, NOW)).session, 'hablo', noModel, NOW)).session;   // a hint, then Again
const go = async (data, s, typed = 'fui') => next(data, (await say(s, typed, noModel, NOW)).session);

test('D1: due cards of started lessons, oldest due first, then their usages without a card, as new', () => {
  const p = pool([gapItem(1, 'pret-done'), gapItem(2, 'imp-habit'), gapItem(3, 'mixed'), gapItem(4, 'pres-now', { lesson: 15 }), gapItem(5, 'never', { lesson: 20 })]);
  const data = empty([], [cardAt(LESSON, 'imp-habit', 2), cardAt('es/15', 'pres-now', 1), cardAt(LESSON, 'pret-done', 300), { ...cardAt('es/ser-estar', 'ser-identity', 0) }]);
  const out = due(data, p, NOW);
  assert.deepEqual(names(out.due), ['es/15 pres-now', 'es/16 imp-habit'], 'a card not yet due, and a card of no lesson, stay out');
  assert.deepEqual(names(out.new), ['es/16 mixed'], 'a lesson with no card is not started');
});

test('D1: at most 5 new a day, counted from the log\'s first rated answer per usage today', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const p = pool([gapItem(1, 'pret-done'), ...ids.map((u, k) => gapItem(k + 10, u))]);
  const started = [cardAt(LESSON, 'pret-done', 300)];
  assert.equal(due(empty([], started), p, NOW).new.length, 5);
  const log = [
    ratedAt('x', 1), ratedAt('y', 2), ratedAt('x', 3),   // two usages, however many answers
    ratedAt('old', -24 * 60), ratedAt('old', 4),   // first rated yesterday
    ratedAt('free', 5, { practice: true }),   // a free session writes no card, so it takes no slot
    ratedAt('hint', 6, { rating: null }),   // a first try's hint rates nothing
    ratedAt('ser-identity', 7, { point: 'es/ser-estar', item: undefined }),   // a grammar point's
    ratedAt('elsewhere', 8, { point: 'es/20' }),   // a lesson the pool has no items for right now: its new usage still counts
  ];
  assert.equal(due(empty(log, started), p, NOW).new.length, 2);
  assert.equal(due(empty(log, started), p, at(24 * 60)).new.length, 5, 'tomorrow is a new day');
  assert.equal(due(empty(['p', 'q', 'r', 's', 't', 'u'].map((u, k) => ratedAt(u, k)), started), p, NOW).new.length, 0, 'never below none');
});

test('D2: a usage with no gap or translate is skipped, a flagged sentence is out, gaps go least recently seen first', () => {
  const p = pool([...T(1, 'imp-habit').filter(i => i.kind !== 'gap' && i.kind !== 'translate'), gapItem(2, 'pret-done'), gapItem(3, 'pret-done'), gapItem(4, 'pret-done'), gapItem(5, 'mixed')]);
  const log = [{ ...seenAt(2, 5), item: 'tatoeba:2#choose' }, seenAt(4, 3), { at: at(1).toISOString(), point: LESSON, item: 'tatoeba:5#translate', flag: true }, { at: at(2).toISOString(), point: LESSON, flag: true }];   // the last: an entry naming no item is skipped, as build does
  const out = due(empty(log, [cardAt(LESSON, 'imp-habit', 1), cardAt(LESSON, 'pret-done', 2)]), p, NOW);
  assert.deepEqual(names(out.due), ['es/16 pret-done'], 'imp-habit has nothing typed to serve');
  assert.deepEqual(out.due[0].gaps.map(i => i.id), ['tatoeba:3#gap', 'tatoeba:4#gap', 'tatoeba:2#gap']);
  assert.deepEqual(out.new, [], 'mixed has only a flagged sentence');
});

test('D2: the item names no lesson; the verdict does, once the item is done', async () => {
  const s = openToday(empty([], [cardAt(LESSON, 'pret-done', 1)]), pool([gapItem(1, 'pret-done')]));
  const shown = show(s);
  assert.equal(shown.kind, 'gap');
  assert.ok(!/es\/16|lesson/i.test(JSON.stringify(shown)), JSON.stringify(shown));
  assert.ok(!('form' in shown) && !('usage' in shown));
  const hint = await say(s, 'hablo', noModel, NOW);
  assert.equal(hint.result.done, false);
  assert.equal(hint.result.lesson, undefined, 'a first miss still names nothing');
  assert.equal((await say(hint.session, 'fui', noModel, NOW)).result.lesson, LESSON);
});

test('D5: a rating is written when the next item is asked for: review(state, …) for a due card, review(null, …) for a new usage', async () => {
  const c = cardAt(LESSON, 'pret-done', 1), data = empty([], [c]);
  const s = openToday(data, pool([gapItem(1, 'pret-done'), gapItem(2, 'imp-habit')]));
  assert.deepEqual([show(s).at, show(s).total, s.mode], [1, 2, 'today']);
  const one = await go(data, s);
  assert.deepEqual(one.data.cards, [{ ...c, state: review(c.state, 'good', NOW) }]);
  assert.deepEqual(one.data.log.map(e => [e.point, e.usage, e.item, e.rating, e.practice]), [[LESSON, 'pret-done', 'tatoeba:1#gap', 'good', undefined]]);
  const answered = await say(one.session, 'fui', noModel, NOW);
  assert.equal(one.data.cards.length, 1, 'nothing yet: the answer only left it pending');
  const two = next(one.data, answered.session);
  assert.deepEqual(two.data.cards.at(-1), { point: LESSON, usage: 'imp-habit', state: review(null, 'good', NOW) });
  assert.equal(show(two.session), null, 'the end');
});

test('D5: an Again comes back after 3 other items, on another sentence, as a practice round that writes no card', async () => {
  assert.equal(COMEBACK, 3);
  const others = ['a', 'b', 'c', 'd'];
  const usages = [...TWO, ...others.map(u => ({ ...U(u, PRET), lesson: 16 }))];
  const p = pool([gapItem(1, 'pret-done'), gapItem(2, 'pret-done'), ...others.map((u, k) => gapItem(k + 10, u))]);
  let data = empty([], [cardAt(LESSON, 'pret-done', 1), ...others.map((u, k) => cardAt(LESSON, u, k + 2))]);
  let s = openToday(data, p, usages);
  const before = data.cards[0];
  ({ data, session: s } = next(data, await miss(s)));
  assert.deepEqual(data.cards[0].state, review(before.state, 'again', NOW));
  for (const u of others.slice(0, 3)) {
    assert.equal(current(s).usage, u);
    ({ data, session: s } = await go(data, s));
  }
  assert.equal(current(s).id, 'tatoeba:2#gap', 'the same usage, the other sentence');
  assert.deepEqual([show(s).back, show(s).at, show(s).total], [true, 5, 6]);
  const written = data.cards[0];
  ({ data, session: s } = next(data, await miss(s)));
  assert.equal(data.cards[0], written, 'a practice round leaves the card alone');
  assert.deepEqual([data.log.at(-1).rating, data.log.at(-1).practice], ['again', true]);
  assert.equal(current(s).usage, 'd');
  ({ data, session: s } = await go(data, s));
  assert.equal(show(s), null, 'a miss in the practice round does not come back');
  assert.equal(data.log.filter(e => !e.practice && e.rating).length, 5);
});

test('D5: with fewer than 3 other items left it comes back at the end, and with no other sentence on the same one', async () => {
  const p = pool([gapItem(1, 'pret-done'), gapItem(2, 'imp-habit')]);
  let data = empty([], [cardAt(LESSON, 'pret-done', 1), cardAt(LESSON, 'imp-habit', 2)]);
  let s = openToday(data, p);
  ({ data, session: s } = next(data, await miss(s)));
  assert.equal(current(s).usage, 'imp-habit');
  ({ data, session: s } = await go(data, s));
  assert.equal(current(s).id, 'tatoeba:1#gap');
  assert.equal(show(s).back, true);
});

test('D5: a Good or Hard does not come back; a new usage missed gets a card and comes back too', async () => {
  const p = pool([gapItem(1, 'pret-done'), gapItem(2, 'imp-habit')]);
  let data = empty([], [cardAt(LESSON, 'pret-done', 1)]);
  let s = openToday(data, p);
  const hint = await say(s, 'hablo', noModel, NOW);
  ({ data, session: s } = await go(data, hint.session));
  assert.equal(data.log.at(-1).rating, 'hard');
  assert.equal(s.items.length, 2);
  ({ data, session: s } = next(data, await miss(s)));
  assert.deepEqual(data.cards.at(-1), { point: LESSON, usage: 'imp-habit', state: review(null, 'again', NOW) });
  assert.equal(current(s).id, 'tatoeba:2#gap');
});

test('D6: one session serves both lessons, each log entry and card under its own lesson, the key in that lesson\'s tenses', async () => {
  const hablamos = { es: 'Ayer hablamos con Ana.', en: 'Yesterday we talked to Ana.', form: 'hablamos', other: 'hablábamos', verb: 'hablar', person: '1p' };
  const hablo = { es: 'Hoy hablo con Ana.', en: 'Today I talk to Ana.', form: 'hablo', other: 'hablaba', verb: 'hablar', person: '1s', lesson: 15 };
  const p = pool([gapItem(1, 'pret-done', hablamos), gapItem(2, 'pres-now', hablo)]);
  let data = empty([], [cardAt(LESSON, 'pret-done', 1), cardAt('es/15', 'pres-now', 2)]);
  let s = openToday(data, p);
  assert.deepEqual(s.items.map(i => i.lesson), [16, 15]);
  // "hablamos" is present and preterite; in lesson 16 only the preterite counts, so "hablo" is wrong with no model call.
  const first16 = await say(s, 'hablo', noModel, NOW);
  assert.deepEqual([first16.result.verdict, first16.result.hint], ['wrong', 'Hint pret-done?']);
  ({ data, session: s } = await go(data, first16.session, 'hablamos'));
  const r = await say(s, 'hablo', noModel, NOW);
  assert.equal(r.result.lesson, 'es/15');
  ({ data, session: s } = next(data, r.session));
  assert.deepEqual(data.log.map(e => [e.point, e.usage]), [[LESSON, 'pret-done'], [LESSON, 'pret-done'], ['es/15', 'pres-now']]);
  assert.deepEqual(data.cards.map(c => [c.point, c.state.reps]), [[LESSON, 2], ['es/15', 2]]);
  assert.equal(show(s), null);
});

test('Today: a flag moves the usage to its next sentence, under the item\'s lesson; with none left the item goes', async () => {
  const hablo = { es: 'Hoy hablo con Ana.', en: 'Today I talk to Ana.', form: 'hablo', other: 'hablaba', verb: 'hablar', lesson: 15 };
  const p = pool([gapItem(1, 'pres-now', hablo), gapItem(2, 'pres-now', hablo), gapItem(3, 'pret-done')]);
  const data = empty([], [cardAt('es/15', 'pres-now', 1), cardAt(LESSON, 'pret-done', 2)]);
  const s = openToday(data, p);
  const one = flag(data, (await say(s, 'fui', noModel, NOW)).session, NOW);
  assert.deepEqual([one.data.log[0].point, one.data.log[0].item, one.data.log[0].flag, one.data.log[0].practice], ['es/15', 'tatoeba:1#gap', true, undefined]);
  assert.equal(current(one.session).id, 'tatoeba:2#gap', 'its pending answer is dropped, the usage stays');
  assert.equal(one.session.pending, null);
  const two = flag(one.data, one.session, NOW);
  assert.equal(current(two.session).id, 'tatoeba:3#gap');
  assert.equal(two.session.items.length, 1);
  assert.deepEqual(names(due(two.data, p, NOW).due), ['es/16 pret-done'], 'a usage with every sentence flagged is skipped from then on');
});

test('Today with nothing due is an empty session whose first item is the end', () => {
  const p = pool([gapItem(1, 'pret-done')]), data = empty();
  assert.deepEqual(due(data, p, NOW), { due: [], new: [] });
  assert.equal(show(openToday(data, p)), null);
});

// Ticket 124: an item whose form is in none of the lesson's tenses, once the usage that named its tense has moved to another lesson.
const LEFT = [U('imp-habit', IMP), U('mixed', null)];   // no usage names the preterite any more
const alone = item => first(empty(), build(empty(), pool([item]), LESSON, { mode: 'first', usages: LEFT }));

test('124 A6: a gap whose form is in none of the lesson\'s tenses keeps its form\'s own tense: the same no-call check and prompt', async () => {
  const [, gap] = T(1, 'mixed');   // fui, a preterite of ir
  assert.equal((await say(alone(gap), 'iba')).result.hint, 'Hint mixed?', 'another tense is wrong with no call, as before the usage moved');
  assert.equal((await say(alone(gap), 'fui')).result.rating, 'good');
  const calls = [];
  const r = await say(alone(gap), 'hablé', async q => { calls.push(q); return { verdict: 'alternate', reason: 'It works here.', hint: '' }; });
  assert.equal(r.result.verdict, 'alternate');
  assert.match(calls[0].user, /<expected>fui \(indicativo preterito\)<\/expected>/);
  assert.match(calls[0].system, /An answer in any other tense is wrong/);
});

test('124 A6: a translate with no form in the lesson\'s tenses, and a gap verbos has no form for, are checked as a word lesson\'s are', async () => {
  const calls = [], ask = async q => { calls.push(q); return { verdict: 'wrong', reason: 'It changes the meaning.', hint: 'Look at the time word.' }; };
  const [, , translate] = T(1, 'mixed');
  const t = await say(alone(translate), 'Ayer iba al sitio 1.', ask);
  assert.deepEqual([t.result.verdict, t.result.done, t.result.hint], ['wrong', false, 'Look at the time word.']);
  assert.match(calls[0].user, /<expected>Ayer fui al sitio 1\.<\/expected>/);
  assert.match(calls[0].system, /handles that use as the expected answer does/);
  const [, lent] = T(2, 'mixed', { es: 'Ayer presté mi libro.', en: 'Yesterday I lent my book.', form: 'presté', verb: 'prestar' });
  await say(alone(lent), 'prestaba', ask);
  assert.match(calls[1].user, /<task>Fill the gap with the right word\.<\/task>/);
  assert.match(calls[1].user, /<expected>presté<\/expected>/);
  // hablamos is present and preterite: with neither in the lesson, no tense is taken for it and another verb's preterite is asked about.
  const [, spoke] = T(3, 'mixed', { es: 'Ayer hablamos con ella.', en: 'Yesterday we spoke with her.', form: 'hablamos', verb: 'hablar', person: '1p' });
  await say(alone(spoke), 'fuimos', ask);
  assert.match(calls[2].user, /<expected>hablamos<\/expected>/);
  assert.equal(calls[2].system, calls[1].system);
});


test('SK1 (20261208): skip moves the open item to the end once, logs nothing; a second skip drops it', () => {
  const data = empty();
  const s0 = first(data, start(data, full()));
  const id = current(s0).id, n = s0.items.length;
  const s1 = next(data, skip(s0));
  assert.equal(s1.data, data, 'nothing written');
  assert.notEqual(current(s1.session).id, id);
  assert.equal(s1.session.items.length, n);
  assert.equal(s1.session.items.at(-1).id, id);
  // walk to the skipped item at the end and skip it again: it is gone
  let s = s1.session;
  s = { ...s, at: s.items.length - 1, done: false, pending: null };
  assert.equal(current(s).id, id);
  const s2 = next(data, skip(s)).session;
  assert.equal(s2.items.length, n - 1);
  assert.equal(current(s2), null, 'the end');
  assert.throws(() => skip({ ...s0, done: true }), /Nothing to skip/);
});
