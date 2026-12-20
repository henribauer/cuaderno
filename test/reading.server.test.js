import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { CHARS } from '../lib/chars.js';

// Ticket F (old 57): the reading pile's routes. Temp data and pool files, no model.
const NOW = new Date('2026-10-21T09:00:00Z');
const known = char => ({ point: CHARS, char, state: { stability: 30, due: '2027-01-01T00:00:00Z' } });
const POOL = [
  { id: 'tatoeba:1', zh: '我是老师，他是学生。', ruby: '我【wǒ】是【shì】老【lǎo】师【shī】，他【tā】是【shì】学【xué】生【shēng】。', words: ['我', '是', '老师', '，', '他', '是', '学生', '。'], en: 'I am a teacher, he is a student.', source: 'https://tatoeba.org/en/sentences/show/1', licence: 'CC BY 2.0 FR' },
  { id: 'tatoeba:2', zh: '他是老师，我是学生。', ruby: '他【tā】是【shì】老【lǎo】师【shī】，我【wǒ】是【shì】学【xué】生【shēng】。', words: ['他', '是', '老师', '，', '我', '是', '学生', '。'], en: 'He is a teacher, I am a student.', source: 'https://tatoeba.org/en/sentences/show/2', licence: 'CC BY 2.0 FR' },
];
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ pool = POOL } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-read-'));
  const file = join(dir, 'data.json'), readingFile = join(dir, 'reading-zh.json');
  writeFileSync(file, JSON.stringify({ cards: ['我', '是', '老', '师', '他', '学'].map(known), log: [], sentences: [] }));
  if (pool) writeFileSync(readingFile, JSON.stringify(pool));
  const server = createServer({ ...noPractice(), dataFile: file, readingFile, now: () => NOW, ask: async () => assert.fail('the model must not be called'), log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body, origin = true) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: {
      host: `127.0.0.1:${port}`, ...(origin && { origin: `http://127.0.0.1:${port}` }), ...(payload && { 'content-type': 'application/json' }) } },
    res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { file, get: p => call('GET', p), post: (p, b, origin) => call('POST', p, b, origin) };
}
const saved = file => JSON.parse(readFileSync(file, 'utf8'));

test('F7: GET /api/read serves the top of the pile as word groups, with the count; it writes nothing', async () => {
  const { get, file } = await start();
  const before = readFileSync(file, 'utf8');
  const { status, body } = await get('/api/read');
  assert.equal(status, 200);
  assert.equal(body.count, 2);
  assert.equal(body.item.id, 'tatoeba:1');
  assert.equal(body.item.unknown, '生');
  assert.deepEqual(body.item.groups[6], { parts: [{ t: '学', rt: 'xué', known: true }, { t: '生', rt: 'shēng', unknown: true }], word: '学生' });
  assert.equal(body.item.en, 'I am a teacher, he is a student.');
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('F8: POST /api/read logs the sentence and the next one comes up; unknown ids are 404, writes without our Origin 403', async () => {
  const { get, post, file } = await start();
  assert.deepEqual(await post('/api/read', { sentence: 'tatoeba:1' }), { status: 200, body: { read: 'tatoeba:1' } });
  assert.deepEqual(saved(file).log, [{ at: NOW.toISOString(), point: 'zh/read', sentence: 'tatoeba:1' }]);
  const { body } = await get('/api/read');
  assert.deepEqual([body.item.id, body.count], ['tatoeba:2', 1]);
  const before = readFileSync(file, 'utf8');
  assert.deepEqual(await post('/api/read', { sentence: 'tatoeba:9' }), { status: 404, body: { error: 'Unknown sentence.' } });
  assert.deepEqual(await post('/api/read', {}), { status: 404, body: { error: 'Unknown sentence.' } });
  assert.equal((await post('/api/read', { sentence: 'tatoeba:2' }, false)).status, 403);
  assert.equal(readFileSync(file, 'utf8'), before);
  await post('/api/read', { sentence: 'tatoeba:2' });
  assert.deepEqual((await get('/api/read')).body, { item: null, count: 0 });
});

test('F9: without the pool file the pile is 503 and the rest of the site still answers', async () => {
  const { get, post } = await start({ pool: null });
  assert.deepEqual(await get('/api/read'), { status: 503, body: { error: "The reading pile isn't built yet. Build it with the seed's --point zh/read." } });
  assert.equal((await post('/api/read', { sentence: 'tatoeba:1' })).status, 503);
  assert.equal((await get('/api/chars/today')).status, 200);
  assert.equal((await get('/api/home')).status, 200);
});
