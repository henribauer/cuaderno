import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { POINTS } from '../lib/points.js';
import { review } from '../lib/fsrs.js';
import { fresh, next, finish, show, today, POINT } from '../lib/session.js';

const TT = 'tt/test';
const T0 = new Date('2026-10-18T09:00:00Z');
const now = new Date(T0.getTime() + 10 * 60_000);
const sent = (id, usage) => ({ id, usage, es: 'Yo soy.', en: 'x', form: 'soy', source: 's', licence: 'l' });

// Registered here only: each test file runs in its own process.
before(() => { POINTS[TT] = { lang: 'es', usages: ['t-a', 't-b'], grade: async () => ({ verdict: 'correct', rating: 'good', done: true }) }; });
after(() => { delete POINTS[TT]; });

const es = () => POINTS[POINT].usages;
const tt = () => POINTS[TT].usages;
const due = (point, usage) => ({ point, usage, state: review(null, 'again', T0) });   // due 09:01, before `now`
const data = () => ({
  sentences: [...es(), ...tt()].flatMap(u => [sent(`${u}-1`, u), sent(`${u}-2`, u)]),
  cards: [due(POINT, es()[0]), due(TT, tt()[0])],
  log: [],
});

/** Every sentence a session serves until it runs dry; every first try is missed, so practice comes up too. */
function served(d, point) {
  const out = [];
  let s = fresh(point);
  for (let i = 0; i < 50; i++) {
    s = next(d, s, now);
    if (!s.current) return out;
    out.push({ usage: s.current.usage, practice: s.current.practice });
    ({ data: d, session: s } = finish(d, s, { verdict: 'wrong', rating: 'again', done: true }, 'x', now));
  }
  assert.fail('session never ran dry');
}

test('a session serves only its own point: due cards, new usages and practice', () => {
  const a = served(data(), TT), b = served(data(), POINT);
  assert.ok(a.every(x => tt().includes(x.usage)), JSON.stringify(a));
  assert.ok(b.every(x => es().includes(x.usage)), JSON.stringify(b));
  assert.deepEqual(new Set(a.map(x => x.usage)), new Set(tt()));
  assert.deepEqual(new Set(b.map(x => x.usage)), new Set(es()));
  assert.ok(a.some(x => x.practice) && b.some(x => x.practice));
});

test('today counts and reports only the given point', () => {
  const d = data();
  const t = today(d, now, TT);
  assert.equal(t.due, 1);
  assert.deepEqual(t.next, { point: TT, usages: 1, total: 2 });
  assert.deepEqual(t.weakest.map(w => w.usage), [tt()[0]]);
  const e = today(d, now);
  assert.equal(e.due, 1);
  assert.deepEqual(e.next, { point: POINT, usages: es().length - 1, total: es().length });
  assert.deepEqual(e.weakest.map(w => w.usage), [es()[0]]);
});

test('finish writes the point on the new card and the log entry; show names it', () => {
  const d = { ...data(), cards: [] };
  const s = next(d, fresh(TT), now);
  const { point, lang, name, usage } = show(d, s);
  assert.deepEqual({ point, lang, name, usage }, { point: TT, lang: 'es', name: 'Español', usage: 't-a' });
  const { data: e, session } = finish(d, s, { verdict: 'correct', rating: 'good', done: true }, 'soy', now);
  assert.deepEqual(e.cards.map(c => [c.point, c.usage]), [[TT, 't-a']]);
  assert.deepEqual(e.log.map(l => [l.point, l.usage]), [[TT, 't-a']]);
  assert.equal(session.point, TT);
  assert.equal(next(e, session, now).current.usage, 't-b');
});

test('a run-dry session restarts on its own point', () => {
  const d = { sentences: [], cards: [], log: [] };
  assert.equal(next(d, fresh(TT), now).point, TT);
});

test('fresh and today refuse a point that is not registered', () => {
  for (const p of ['xx/none', 'constructor', '__proto__']) {
    assert.throws(() => fresh(p), TypeError, p);
    assert.throws(() => today(data(), now, p), TypeError, p);
  }
  assert.equal(fresh().point, POINT);
});
