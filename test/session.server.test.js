import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { ModelError } from '../lib/claude.js';
import { USAGES } from '../lib/grade.js';
import { review } from '../lib/fsrs.js';

const T0 = new Date('2026-10-18T09:00:00Z');
const DAY = 86_400_000;
const POINT = 'es/ser-estar';
// Every sentence's gap is "soy"; 'ser-identity' is judged by the stub unless typed exactly.
const sent = (id, usage) => ({ id, usage, es: 'Yo soy alguien.', en: 'I am someone.', form: 'soy', source: 'Tatoeba', licence: 'CC BY 2.0 FR' });
const sentences = USAGES.flatMap(u => [sent(`${u}-1`, u), sent(`${u}-2`, u)]);
const open = [];
after(() => open.forEach(s => s.close()));

async function start(data, { ask = async () => ({ verdict: 'wrong', reason: 'Not it.', hint: 'Look again.' }), now = T0, file } = {}) {
  file ??= join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  if (data) writeFileSync(file, JSON.stringify(data));
  const server = createServer({ ...noPractice(), dataFile: file, ask, now: () => now, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: {
      host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }), ...headers } },
    res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { server, file, get: p => call('GET', p), post: (p, b, h) => call('POST', p, b, h) };
}
const full = (cards = [], log = []) => ({ cards, log, sentences });
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const right = id => ({ sentence: id, typed: 'soy' });

test('A6: only due usages come back, each with a different sentence than last time', async () => {
  const y = USAGES[1], x = USAGES[0];
  const cards = [{ point: POINT, usage: x, state: review(review(null, 'good', T0), 'good', new Date(T0.getTime() + 600_000)) },
    { point: POINT, usage: y, state: review(null, 'again', T0) }];
  // the other four usages have no card: fill them so only x and y are candidates
  const others = USAGES.slice(2).map(u => ({ point: POINT, usage: u, state: review(review(null, 'good', T0), 'good', new Date(T0.getTime() + 600_000)) }));
  const log = [{ at: T0.toISOString(), usage: y, sentence: `${y}-1` }, { at: T0.toISOString(), usage: x, sentence: `${x}-1` }];
  const { get, post } = await start(full([...cards, ...others], log), { now: new Date(T0.getTime() + DAY) });
  const { body } = await get('/api/review');
  assert.equal(body.item.usage, y);
  assert.equal(body.item.sentence.id, `${y}-2`);
  assert.equal((await get('/api/review')).body.item.sentence.id, `${y}-2`);   // a reload keeps it
  assert.equal(body.item.sentence.gap, 'Yo ___ alguien.');
  assert.ok(!('form' in body.item.sentence));
  assert.equal((await post('/api/review/answer', right(`${y}-2`))).status, 200);
  assert.equal((await get('/api/review')).body.item, null);   // x is not due
});

test('A7: a flagged sentence never returns, also after a restart', async () => {
  const s1 = await start(full());
  const flagged = (await s1.get('/api/review')).body.item.sentence.id;
  assert.deepEqual((await s1.post('/api/flag', { sentence: flagged })).body, { flagged });
  assert.equal(read(s1.file).sentences.find(s => s.id === flagged).flagged, T0.toISOString());
  for (const s of [s1, await start(null, { file: s1.file })]) {
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 20; i++) {
        const { item } = (await s.get('/api/review')).body;
        if (!item) break;
        assert.notEqual(item.sentence.id, flagged);
        await s.post('/api/review/answer', right(item.sentence.id));
      }
    }
  }
  assert.equal((await s1.post('/api/flag', { sentence: 'nope' })).status, 404);
});

test('Q12: missed twice is one Again, practice returns after 3 cards and leaves the card alone', async () => {
  const { get, post, file } = await start(full());
  const first = (await get('/api/review')).body.item;
  let r = await post('/api/review/answer', { sentence: first.sentence.id, typed: 'es' });
  assert.equal(r.body.done, false);
  assert.equal((await get('/api/review')).body.item.retry, true);
  r = await post('/api/review/answer', { sentence: first.sentence.id, typed: 'es' });
  assert.equal(r.body.rating, 'again');
  const card = () => read(file).cards.find(c => c.usage === first.usage);
  assert.equal(card().state.reps, 1);
  const seen = [];
  let before;
  for (let i = 0; i < 4; i++) {
    const { item } = (await get('/api/review')).body;
    seen.push(item);
    if (i === 3) before = structuredClone(card().state);
    await post('/api/review/answer', right(item.sentence.id));
  }
  assert.deepEqual(seen.map(i => i.practice), [false, false, false, true]);
  assert.equal(seen[3].usage, first.usage);
  assert.deepEqual(card().state, before);
  const log = read(file).log;
  assert.equal(log.at(-1).practice, true);
  assert.equal(log.at(-1).usage, first.usage);
  assert.equal(card().state.reps, 1);
});

test('D5: no answer from Claude changes nothing', async () => {
  const { get, post, file } = await start(full(), { ask: async () => { throw new ModelError('Claude took too long to answer.'); } });
  const item = (await get('/api/review')).body.item;
  const bytes = readFileSync(file);
  const r = await post('/api/review/answer', { sentence: item.sentence.id, typed: 'es' });
  assert.equal(r.body.verdict, null);
  assert.deepEqual(readFileSync(file), bytes);
  const again = (await get('/api/review')).body.item;
  assert.equal(again.sentence.id, item.sentence.id);
  assert.equal(again.retry, false);
});

test('today: due, next point, weakest three', async () => {
  const good = new Date(T0.getTime() - 600_000);
  const cards = USAGES.slice(0, 4).map((usage, i) => ({ point: POINT, usage, state: review(null, i ? 'good' : 'again', good) }));
  const { get } = await start(full(cards), { now: T0 });
  const t = (await get('/api/today')).body;
  assert.equal(t.due, 4);
  assert.deepEqual(t.next, { point: POINT, usages: 2, total: 6 });
  assert.equal(t.weakest.length, 3);
  assert.equal(t.weakest[0].usage, USAGES[0]);
  assert.ok(t.weakest.every((w, i, a) => !i || a[i - 1].retrievability <= w.retrievability));
  const all = USAGES.map(usage => ({ point: POINT, usage, state: review(null, 'good', T0) }));
  assert.equal((await (await start(full(all))).get('/api/today')).body.next, null);
});

test('guards: wrong sentence, concurrent answers, bad bodies, unknown routes', async () => {
  let release;
  const gate = new Promise(r => (release = r));
  const { get, post } = await start(full(), { ask: async () => { await gate; return { verdict: 'wrong', reason: 'No.', hint: 'Hm.' }; } });
  assert.equal((await post('/api/review/answer', right('x'))).body.error, 'Load the next card first.');
  const item = (await get('/api/review')).body.item;
  assert.equal((await post('/api/review/answer', right('other'))).status, 409);
  const slow = post('/api/review/answer', { sentence: item.sentence.id, typed: 'es sí' });
  await new Promise(r => setTimeout(r, 50));
  const second = await post('/api/review/answer', { sentence: item.sentence.id, typed: 'es sí' });
  assert.equal(second.status, 409);
  assert.equal(second.body.error, 'Still checking the last answer.');
  release();
  assert.equal((await slow).status, 200);
  assert.equal((await post('/api/review/answer', 'x', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('/api/flag', [1])).status, 400);
  assert.equal((await post('/api/flag', '{nope')).status, 400);
  assert.equal((await post('/api/review/answer', { sentence: item.sentence.id, typed: '' })).status, 400);
  assert.equal((await get('/api/nope')).status, 404);
});

test('ticket 97: the practice mode and its route are gone', async () => {
  const { get, post } = await start(full());
  assert.equal((await post('/api/practice', {})).status, 404);
  assert.equal((await get('/api/review?mode=practice')).status, 400);
  assert.equal((await get('/api/review?mode=drill')).status, 400);
});
