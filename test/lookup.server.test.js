import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';

// Ticket C (old 53): a zh word tap shows the word's CC-CEDICT entry. Temp data file, the fixture dictionary, no model.
const CEDICT = fileURLToPath(new URL('./fixtures/cedict.sample.u8', import.meta.url));
const sentence = { id: 'tatoeba:1', point: 'zh/bu-mei', usage: 'bu-shi', zh: '我不是老师。', ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。',
  words: ['我', '不', '是', '老师', '。'], gapAt: [1, 2], form: '不', en: 'I am not a teacher.', source: 'https://tatoeba.org/en/sentences/show/1', licence: 'CC BY 2.0 FR' };
const open = [];
after(() => open.forEach(s => s.close()));

async function start(cedict = CEDICT) {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  writeFileSync(file, JSON.stringify({ cards: [], log: [], sentences: [sentence] }));
  const logs = [];
  const server = createServer({ ...noPractice(), dataFile: file, cedict, ask: async () => assert.fail('the model must not be called'), log: m => logs.push(m) });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const get = path => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: encodeURI(path), headers: { host: `127.0.0.1:${port}` } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(t) })); }).on('error', reject);
  });
  return { get, file, logs };
}

test('C11: a zh word comes back with every CEDICT entry, readings in marks; nothing is written', async () => {
  const { get, file } = await start();
  const before = readFileSync(file, 'utf8');
  assert.deepEqual((await get('/api/lookup?point=zh/bu-mei&word=老师')).body, { word: '老师', entries: [{ pinyin: 'lǎoshī', senses: ['teacher'] }] });
  const r = await get('/api/lookup?point=zh/bu-mei&word=不是');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.entries.map(e => e.pinyin), ['bùshì', 'bùshi']);
  assert.deepEqual((await get('/api/lookup?point=zh/bu-mei&word=不存在')).body, { word: '不存在', entries: [] });
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('C11: es and ja points, and a missing or long word, are refused', async () => {
  const { get } = await start();
  for (const path of ['/api/lookup?point=es/ser-estar&word=老师', '/api/lookup?point=ja/ni-de&word=老师', '/api/lookup?word=老师',
    '/api/lookup?point=zh/bu-mei', '/api/lookup?point=zh/bu-mei&word=', `/api/lookup?point=zh/bu-mei&word=${'老'.repeat(21)}`]) {
    assert.equal((await get(path)).status, 400, path);
  }
});

test('C11: without the dictionary file a tap is 503, and the review still works', async () => {
  const { get, logs } = await start(join(tmpdir(), 'no-such-cedict.u8'));
  const r = await get('/api/lookup?point=zh/bu-mei&word=老师');
  assert.equal(r.status, 503);
  assert.match(r.body.error, /dictionary/);
  const review = await get('/api/review?point=zh/bu-mei');
  assert.equal(review.status, 200);
  assert.equal(review.body.item.lookup, true);
  assert.deepEqual(review.body.item.ruby.after.map(g => g.word), ['是', '老师', undefined]);
  assert.ok(!logs.some(l => /Error|ENOENT|cedict/.test(l)), 'a missing dictionary is a 503, not a crash');
});
