import { test } from 'node:test';
import assert from 'node:assert/strict';
import { USAGES } from '../lib/grade.js';
import { review } from '../lib/fsrs.js';
import { fresh, next, finish, flag, today, POINT } from '../lib/session.js';

const T0 = new Date('2026-10-18T09:00:00Z');
const at = min => new Date(T0.getTime() + min * 60_000);
const sent = (id, usage, extra = {}) => ({ id, usage, es: 'Yo soy.', en: 'x', form: 'soy', source: 's', licence: 'l', ...extra });
const data = (sentences, cards = [], log = []) => ({ sentences, cards, log });
const two = USAGES.flatMap(u => [sent(`${u}-1`, u), sent(`${u}-2`, u)]);

test('new usages come in grammar-page order, then nothing resets the session', () => {
  let d = data(two), s = fresh();
  for (const u of USAGES) {
    s = next(d, s, T0);
    assert.equal(s.current.usage, u);
    ({ data: d, session: s } = finish(d, s, { verdict: 'correct', rating: 'good', done: true }, 'soy', T0));
  }
  s = next(d, s, T0);   // cards are due in 1m+, not yet
  assert.equal(s.current, null);
  assert.equal(s.finished, 0);
});

test('rotation: never-logged first, then oldest, never the one just seen', () => {
  const d = data(two.slice(0, 2), [], [{ usage: USAGES[0], sentence: 'ser-identity-1', at: '2026-10-17T00:00:00Z' }]);
  assert.equal(next(d, fresh(), T0).current.sentence, 'ser-identity-2');
  d.log.push({ usage: USAGES[0], sentence: 'ser-identity-2', at: '2026-10-17T01:00:00Z' });
  assert.equal(next(d, fresh(), T0).current.sentence, 'ser-identity-1');
});

test('flagged sentences are never picked; a usage with none left is gone', () => {
  const d = data([sent('a', USAGES[0], { flagged: 'x' }), sent('b', USAGES[1])]);
  assert.equal(next(d, fresh(), T0).current.sentence, 'b');
  assert.deepEqual(today(d, T0).next, { point: POINT, usages: 1, total: 1 });
});

test('flag keeps the first date, clears the current item, rejects unknown ids', () => {
  const d = data(two);
  const s = next(d, fresh(), T0);
  const a = flag(d, s, s.current.sentence, T0);
  assert.equal(a.session.current, null);
  const b = flag(a.data, a.session, s.current.sentence, at(60));
  assert.equal(b.data.sentences.find(x => x.id === s.current.sentence).flagged, T0.toISOString());
  assert.equal(flag(d, s, 'nope', T0), null);
});

test('Q12: again adds one practice item 3 cards later; practice leaves the card alone', () => {
  let d = data(two), s = next(d, fresh(), T0);
  const first = s.current.usage;
  ({ data: d, session: s } = finish(d, s, { verdict: 'wrong', rating: 'again', done: true }, 'x', T0));
  assert.equal(d.cards.length, 1);
  const order = [];
  for (let i = 0; i < 4; i++) {
    s = next(d, s, T0);
    order.push([s.current.usage, s.current.practice]);
    ({ data: d, session: s } = finish(d, s, { verdict: 'correct', rating: 'good', done: true }, 'soy', T0));
  }
  assert.deepEqual(order.map(o => o[1]), [false, false, false, true]);
  assert.equal(order[3][0], first);
  assert.equal(d.cards.find(c => c.usage === first).state.reps, 1);   // untouched by the practice
  assert.equal(d.log.at(-1).practice, true);
  // a missed practice item adds no new practice item
  let e = data(two), p = { ...fresh(), finished: 5, practice: [{ usage: first, at: 5 }] };
  p = next(e, p, T0);
  assert.equal(p.current.practice, true);
  ({ session: p } = finish(e, p, { verdict: 'wrong', rating: 'again', done: true }, 'x', T0));
  assert.deepEqual(p.practice, []);
});

test('a hint keeps the item and sets retry; no verdict changes nothing', () => {
  const d = data(two), s = next(d, fresh(), T0);
  const hint = finish(d, s, { verdict: 'wrong', rating: null, done: false, hint: 'h' }, 'x', T0);
  assert.equal(hint.session.retry, true);
  assert.equal(hint.data, d);
  assert.equal(finish(d, s, { verdict: null, rating: null, done: false }, 'x', T0).session, s);
});

test('due cards come back earliest first; today counts and ranks them', () => {
  const [u0, u1, u2] = USAGES;
  const c = (usage, state) => ({ point: POINT, usage, state });
  const soon = review(null, 'again', T0);                                          // due in 1m
  const far = review(review(null, 'good', T0), 'good', at(10));                    // days ahead
  const d = data(two, [c(u0, far), c(u1, soon), c(u2, review(null, 'good', at(-5)))]);
  const now = at(30);
  assert.equal(next(d, fresh(), now).current.usage, u1);   // due 09:01 comes before 09:05
  const t = today(d, now);
  assert.equal(t.due, 2);
  assert.deepEqual(t.next, { point: POINT, usages: 3, total: 6 });
  assert.equal(t.weakest.length, 3);
  assert.ok(t.weakest[0].retrievability <= t.weakest[1].retrievability);
  assert.deepEqual(t.weakest.map(w => w.usage).sort(), [u0, u1, u2].sort());
  assert.equal(today(data(two, USAGES.map(u => c(u, far))), now).next, null);
});
