import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { grade } from '../lib/grade.js';
import { ask } from '../lib/claude.js';
import { Refusal } from '../lib/refusal.js';
import { fake, ok } from './helpers.js';

const MADRE = { es: 'Mi madre es médica.', en: 'My mother is a doctor.', form: 'es', usage: 'ser-identity' };
const LIBRO = { es: 'El libro está en la mesa.', en: 'The book is on the table.', form: 'está', usage: 'estar-location' };
const MEXICO = { es: 'Ella es de México.', en: 'She is from Mexico.', form: 'es', usage: 'ser-origin' };
const never = async () => assert.fail('the server should have graded this without Claude');
/** A stand-in model that gives the same reply every time and keeps what it was asked. */
const says = reply => { const f = async request => { f.asked.push(request); return reply; }; f.asked = []; return f; };

test('A1: the expected form is correct on the spot, without Claude, and rated Good', async () => {
  for (const typed of ['es', ' Es ', 'es.'])
    assert.deepEqual(await grade(MADRE, typed, { ask: never }), { verdict: 'correct', rating: 'good', done: true }, typed);
});

test('A2: a missing accent gets "Check the accent", and the right answer after it is rated Hard', async () => {
  assert.deepEqual(await grade(LIBRO, 'esta', { ask: never }), { verdict: 'wrong', rating: null, done: false, hint: 'Check the accent.' });
  assert.deepEqual(await grade(LIBRO, 'está', { retry: true, ask: never }), { verdict: 'correct', rating: 'hard', done: true });
  const again = await grade(LIBRO, 'Esta', { retry: true, ask: never });
  assert.equal(again.rating, 'again', 'still no accent after the hint');
});

test('A3: the other verb gets the usage hint first, then the correction, rated Again, and Claude is never asked', async () => {
  const first = await grade(MEXICO, 'está', { ask: never });
  assert.equal(first.done, false);
  assert.equal(first.rating, null);
  assert.match(first.hint, /think origin/i);
  assert.equal(first.reason, undefined, 'the hint comes alone: a reason would give the answer away');
  const second = await grade(MEXICO, 'está', { retry: true, ask: never });
  assert.deepEqual(second, { verdict: 'wrong', rating: 'again', done: true, reason: 'origin takes ser', correction: 'es: origin takes ser' });
  assert.equal((await grade(MEXICO, 'esta', { ask: never })).hint, first.hint, 'the other verb without its accent is still the other verb');
});

test('A4: another form the sentence allows is an accepted alternate with Claude\'s reason, rated Good', async () => {
  const cli = fake(ok({ verdict: 'alternate', reason: 'Estaba also says where the book is, only in the past.', hint: '' }));
  const result = await grade(LIBRO, 'Estaba', { ask: request => ask(request, cli) });
  assert.deepEqual(result, { verdict: 'alternate', rating: 'good', done: true, reason: 'Estaba also says where the book is, only in the past.' });
  const stdin = readFileSync(join(cli.dir, 'stdin'), 'utf8');
  assert.match(stdin, /<sentence>El libro ___ en la mesa\.<\/sentence>/, 'the gap, not the answer');
  assert.match(stdin, /<learner>estaba<\/learner>/);
  assert.match(stdin, /^<answer-[0-9a-f]{8}>/, 'inside a tag the learner cannot guess');
  assert.equal((await grade(LIBRO, 'estaba', { retry: true, ask: request => ask(request, cli) })).rating, 'hard');
});

test('A5: when Claude times out the answer stays, with the reason, and nothing is rated', async () => {
  const slow = { ...fake('sleep 30'), timeout: 150 };
  assert.deepEqual(await grade(LIBRO, 'estaba', { ask: request => ask(request, slow) }),
    { verdict: null, rating: null, done: false, reason: "Claude didn't answer (timeout)" });
  const missing = await grade(LIBRO, 'estaba', { ask: request => ask(request, { bin: '/nonexistent/claude' }) });
  assert.equal(missing.rating, null);
  assert.match(missing.reason, /^Claude didn't answer \(Claude Code was not found/);
});

test('a reply that is not one usable verdict rates nothing', async () => {
  for (const reply of [null, {}, { verdict: 'maybe', reason: 'x', hint: '' }, { verdict: 'correct', reason: ' ', hint: '' },
    { verdict: 'correct', reason: 'One line.\nAnd another.', hint: '' }, { verdict: 'correct', reason: 'x'.repeat(201), hint: '' },
    { verdict: 'correct', reason: 'Fine‮.', hint: '' }, { verdict: 'correct', reason: 'One line.\u2028And another.', hint: '' }, { verdict: 'wrong', reason: 'No.' }]) {
    const result = await grade(LIBRO, 'estaba', { ask: says(reply) });
    assert.deepEqual(result, { verdict: null, rating: null, done: false, reason: "Claude didn't answer (the reply was not usable)" }, JSON.stringify(reply));
  }
});

test('Claude\'s hint is kept unless it names the answer; the correction carries Claude\'s reason', async () => {
  const subject = says({ verdict: 'wrong', reason: 'The subject is el libro, not tú.', hint: 'Check who the subject is.' });
  assert.deepEqual(await grade(LIBRO, 'estás', { ask: subject }), { verdict: 'wrong', rating: null, done: false, hint: 'Check who the subject is.' });
  assert.equal(subject.asked.length, 1);
  for (const hint of ['Use está here.', 'Use ESTA with an accent.', 'Think of estar.', 'Two\nlines.', 'x'.repeat(121), ''])
    assert.equal((await grade(LIBRO, 'estás', { ask: says({ verdict: 'wrong', reason: 'No.', hint }) })).hint, 'Think location.', hint);
  assert.deepEqual(await grade(LIBRO, 'estás', { retry: true, ask: subject }),
    { verdict: 'wrong', rating: 'again', done: true, reason: 'The subject is el libro, not tú.', correction: 'está: The subject is el libro, not tú.' });
});

test('an answer far too long for the gap is wrong without asking Claude', async () => {
  assert.equal((await grade(LIBRO, 'está '.repeat(20), { ask: never })).hint, 'Think location.');
});

test('an empty answer is refused, not graded: the first try is not used up', async () => {
  for (const typed of ['', '   ', '¿?', undefined, 3])
    await assert.rejects(grade(LIBRO, typed, { ask: never }), err => err instanceof Refusal && err.status === 400, String(typed));
});

test('a fault that is not Claude\'s is not hidden as "Claude didn\'t answer"', async () => {
  await assert.rejects(grade(LIBRO, 'estaba', { ask: async () => { throw new TypeError('bug'); } }), TypeError);
});
