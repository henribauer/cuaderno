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
import { VOCAB, add, words } from '../lib/vocab.js';

const T0 = new Date('2026-10-18T09:00:00Z');
const sent = (id, usage, extra = {}) => ({ id, usage, es: 'Yo soy la casa de Ana.', en: 'I am the house of Ana.', form: 'soy', source: 'Tatoeba', licence: 'CC BY 2.0 FR', ...extra });
const sentences = USAGES.map(u => sent(`${u}-1`, u, u === USAGES[0] ? { newWords: ['casa', 'soy', 'nada', 'ana'] } : {}));
const S = sentences[0].id;
const open = [];
after(() => open.forEach(s => s.close()));

const good = async () => ({ meaning: 'house' });
async function start(data, { ask = good } = {}) {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  writeFileSync(file, JSON.stringify(data ?? { cards: [], log: [], sentences }));
  const server = createServer({ ...noPractice(), dataFile: file, ask, now: () => T0, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { file, port, get: p => call('GET', p), post: (p, b) => call('POST', p, b) };
}
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const tap = (post, word, sentence = S) => post('/api/vocab', { sentence, word });

test('A8: a tapped word is saved with one model call, the word inside a random tag', async () => {
  const calls = [];
  const { post, file } = await start(null, { ask: async r => { calls.push(r); return { meaning: ' house ' }; } });
  const r = await tap(post, 'casa');
  assert.deepEqual([r.status, r.body], [200, { word: 'casa', meaning: 'house' }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].user, /^<(word-[0-9a-f]{8})>\n<sentence>Yo ___ la casa de Ana\.<\/sentence>\n<word>casa<\/word>\n<\/\1>$/);
  assert.deepEqual(read(file).cards, [{ point: VOCAB, word: 'casa', meaning: 'house', sentence: S, added: T0.toISOString(), state: null }]);
});

test('refused before any model call: duplicate (any case), foreign word, hidden gap form, unknown sentence', async () => {
  let n = 0;
  const { post } = await start(null, { ask: async () => { n++; return { meaning: 'house' }; } });
  assert.equal((await tap(post, 'Casa')).status, 200);
  n = 0;
  const dup = await tap(post, 'casa');
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, '“casa” is already in your words.');
  assert.equal((await tap(post, 'CASA')).status, 409);
  for (const word of ['perro', 'soy', 'Soy', 7, 'a'.repeat(41), undefined]) assert.equal((await tap(post, word)).status, 400, String(word));
  assert.equal((await tap(post, 'ana', 'nope')).status, 404);
  assert.equal(n, 0);
});

test('a word saved while the body is still arriving is refused before the model call', async () => {
  let n = 0;
  const { post, port } = await start(null, { ask: async () => { n++; return { meaning: 'house' }; } });
  const payload = JSON.stringify({ sentence: S, word: 'casa' });
  const req = http.request({ host: '127.0.0.1', port, path: '/api/vocab', method: 'POST', headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } });
  const status = new Promise((resolve, reject) => { req.on('response', res => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); });
  req.write(payload.slice(0, 5));
  await new Promise(r => setTimeout(r, 50));   // the slow request is in the server now, waiting for its body
  assert.equal((await tap(post, 'casa')).status, 200);
  req.end(payload.slice(5));
  assert.equal(await status, 409);
  assert.equal(n, 1);
});

test('a bad answer is 502 and the file stays byte for byte the same', async () => {
  for (const reply of [new ModelError('Claude took too long to answer.'), { meaning: 'one\ntwo' }, { meaning: 'x'.repeat(500) }, { meaning: 'house', extra: 1 }, { meaning: '  ' }, null]) {
    const { post, file } = await start(null, { ask: async () => { if (reply instanceof Error) throw reply; return reply; } });
    const bytes = readFileSync(file);
    const r = await tap(post, 'casa');
    assert.equal(r.status, 502);
    assert.match(r.body.error, /^Claude didn't answer \(.+\)\. Nothing was saved; tap the word again\.$/);
    assert.deepEqual(readFileSync(file), bytes);
  }
});

test('ticket 93: a saved word waits in the Words tab; the review and its count stay', async () => {
  const { get, post } = await start();
  const before = [(await get('/api/today')).body, (await get('/api/review')).body];
  await tap(post, 'casa');
  assert.deepEqual([(await get('/api/today')).body, (await get('/api/review')).body.item.sentence], [before[0], before[1].item.sentence]);
  assert.deepEqual((await get('/api/words/queue?lang=es')).body.cards.map(c => c.word), ['casa']);
});

test('suggested: only shown words, never the form, never one already in the deck', async () => {
  const { get, post } = await start();
  assert.deepEqual((await get('/api/review')).body.item.suggested, ['casa', 'ana']);
  await tap(post, 'casa');
  assert.deepEqual((await get('/api/review')).body.item.suggested, ['ana']);
  assert.deepEqual(words('Casa, ¿qué?'), ['casa', 'qué']);
});

test('lost update: a tap in flight while an answer is graded keeps both', async () => {
  let release;
  const gate = new Promise(r => (release = r));
  const { get, post, file } = await start(null, { ask: async () => { await gate; return { meaning: 'house' }; } });
  const item = (await get('/api/review')).body.item;
  const slow = tap(post, 'casa', item.sentence.id);
  await new Promise(r => setTimeout(r, 50));
  const typed = (await post('/api/review/answer', { sentence: item.sentence.id, typed: 'soy' }));
  assert.equal(typed.status, 200);
  release();
  assert.equal((await slow).status, 200);
  const saved = read(file);
  assert.equal(saved.log.length, 1);
  assert.equal(saved.cards.filter(c => c.point === VOCAB).length, 1);
});

test('add never mutates its input and refuses a word that arrived meanwhile', () => {
  const data = { cards: [], log: [], sentences };
  const next = add(data, S, 'casa', 'house', T0);
  assert.equal(data.cards.length, 0);
  assert.throws(() => add(next, S, 'Casa', 'house', T0), { status: 409 });
});
