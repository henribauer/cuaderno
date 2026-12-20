import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { POINTS } from '../lib/points.js';
import { USAGES } from '../lib/grade.js';

const TT = 'tt/test';
const ES = 'es/ser-estar';
const NOW = new Date('2026-10-18T09:00:00Z');
const sent = (id, usage) => ({ id, usage, es: 'Yo soy alguien.', en: 'I am someone.', form: 'soy', source: 'Tatoeba', licence: 'CC BY 2.0 FR' });
const data = { cards: [], log: [], sentences: [...USAGES, 't-a', 't-b'].flatMap(u => [sent(`${u}-1`, u), sent(`${u}-2`, u)]) };
const open = [];

// Registered here only: each test file runs in its own process.
before(() => { POINTS[TT] = { lang: 'es', usages: ['t-a', 't-b'], grade: async () => ({ verdict: 'correct', rating: 'good', done: true }) }; });
after(() => { delete POINTS[TT]; open.forEach(s => s.close()); });

async function start() {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  writeFileSync(file, JSON.stringify(data));
  const server = createServer({ ...noPractice(), dataFile: file, ask: async () => ({ verdict: 'wrong', reason: 'x', hint: 'y' }), now: () => NOW, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: {
      host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
    res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { get: p => call('GET', p), post: (p, b) => call('POST', p, b) };
}
const q = point => `?point=${encodeURIComponent(point)}`;

test('an unknown point is refused on every route', async () => {
  const { get, post } = await start();
  for (const point of ['xx/none', '', '__proto__', 'constructor', 'es/ser-estar/']) {
    for (const [method, path, body] of [['GET', '/api/today'], ['GET', '/api/review'], ['POST', '/api/review/answer', {}], ['POST', '/api/flag', {}], ['POST', '/api/vocab', {}]]) {
      const r = method === 'GET' ? await get(path + q(point)) : await post(path + q(point), body);
      assert.deepEqual([r.status, r.body], [404, { error: 'Unknown point.' }], `${method} ${path} ${point}`);
    }
  }
});

test('no point means Spanish', async () => {
  const a = await start(), b = await start();
  assert.deepEqual(await a.get('/api/today'), await b.get('/api/today' + q(ES)));
  const plain = await a.get('/api/review'), named = await b.get('/api/review' + q(ES));
  assert.equal(plain.body.item.point, ES);
  assert.deepEqual(plain, named);
});

test('two points keep independent sessions', async () => {
  const { get, post } = await start();
  const es = (await get('/api/review' + q(ES))).body.item;
  assert.equal((await post('/api/review/answer' + q(TT), { sentence: es.sentence.id, typed: 'soy' })).body.error, 'Load the next card first.');
  const t = (await get('/api/review' + q(TT))).body.item;
  assert.equal(t.point, TT);
  assert.ok(t.usage.startsWith('t-'));
  assert.equal((await get('/api/review' + q(ES))).body.item.sentence.id, es.sentence.id);   // untouched by the other point
  assert.equal((await post('/api/review/answer' + q(TT), { sentence: t.sentence.id, typed: 'soy' })).status, 200);
  assert.equal((await get('/api/review' + q(TT))).body.item.point, TT);   // next card of the test point
  assert.equal((await get('/api/review' + q(ES))).body.item.sentence.id, es.sentence.id);
  // answering a point whose session has no current card
  const fresh = await start();
  await fresh.get('/api/review' + q(ES));
  assert.deepEqual((await fresh.post('/api/review/answer' + q(TT), { sentence: 'x', typed: 'x' })).body, { error: 'Load the next card first.' });
});

test("a sentence of another point can't be flagged here", async () => {
  const { post } = await start();
  assert.deepEqual((await post('/api/flag' + q(TT), { sentence: `${USAGES[0]}-1` })).body, { error: 'Unknown sentence.' });
  assert.deepEqual((await post('/api/flag' + q(ES), { sentence: 't-a-1' })).body, { error: 'Unknown sentence.' });
  assert.equal((await post('/api/flag' + q(TT), { sentence: 't-a-1' })).status, 200);
});

test('words can only be added on Spanish for now', async () => {
  const { post } = await start();
  assert.deepEqual(await post('/api/vocab' + q(TT), { sentence: 't-a-1', word: 'alguien' }), { status: 400, body: { error: "Words can't be added here yet." } });
});
