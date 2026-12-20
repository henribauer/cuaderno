import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';

const T0 = new Date('2026-10-18T09:00:00Z');
const POINT = 'ja/ni-de';
const base = { en: 'x', source: 'Tatoeba', licence: 'CC BY 2.0 FR' };
const sentences = [
  { id: 'j1', usage: 'ni-destination', ja: '家に帰る', gapAt: [1, 2], form: 'に', accepted: ['ni', 'he'], ...base },
  { id: 'j2', usage: 'de-place-action', ja: '学校で勉強する', gapAt: [2, 3], form: 'で', accepted: ['de'], ...base },
  { id: 'e1', usage: 'ser-identity', es: 'Yo soy alguien.', form: 'soy', ...base },
];
const open = [];
after(() => open.forEach(s => s.close()));

async function start() {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  writeFileSync(file, JSON.stringify({ cards: [], log: [], sentences }));
  const ask = async () => assert.fail('the Japanese grader must not call Claude');
  const server = createServer({ ...noPractice(), dataFile: file, ask, now: () => T0, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: {
      host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
    res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, text: t, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { file, get: p => call('GET', p), post: (p, b) => call('POST', p, b) };
}
const answer = (s, typed, id = 'j1') => s.post(`/api/review/answer?point=${POINT}`, { sentence: id, typed });

test('J3: the gap shows, the answer never leaves the server', async () => {
  const s = await start();
  const { body, text } = await s.get(`/api/review?point=${POINT}`);
  assert.equal(body.item.sentence.gap, '家___帰る');
  assert.equal(body.item.lang, 'ja');
  assert.ok(!/"form"|"accepted"/.test(text));
});

test('J4: romaji is graded Good and the card is saved', async () => {
  const s = await start();
  await s.get(`/api/review?point=${POINT}`);
  const r = await answer(s, 'ni');
  assert.deepEqual(r.body, { verdict: 'correct', rating: 'good', done: true });
  assert.equal(JSON.parse(readFileSync(s.file, 'utf8')).cards[0].usage, 'ni-destination');
});

test('J5: two wrong answers are Again with a correction', async () => {
  const s = await start();
  await s.get(`/api/review?point=${POINT}`);
  const first = await answer(s, 'で');
  assert.equal(first.body.done, false);
  assert.ok(first.body.hint);
  const second = await answer(s, 'で');
  assert.equal(second.body.rating, 'again');
  assert.match(second.body.correction, /^に: /);
});

test('J6: a kanji answer is refused and uses no attempt', async () => {
  const s = await start();
  await s.get(`/api/review?point=${POINT}`);
  const bad = await answer(s, '二');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error ?? bad.body.message, 'Type the particle in kana or romaji.');
  const next = await answer(s, 'で');
  assert.equal(next.body.done, false);   // still the first attempt: a hint, not a correction
  assert.ok(next.body.hint);
});

test('the Spanish default point still serves Spanish', async () => {
  const s = await start();
  const { body } = await s.get('/api/review');
  assert.equal(body.item.point, 'es/ser-estar');
  assert.equal(body.item.sentence.gap, 'Yo ___ alguien.');
});
