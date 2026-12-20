import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { POINTS } from '../lib/points.js';

// ticket 37: the server reads the kit for zh. Temp data file, temp key/audio dir, stub fetch: no model, no real files.
const ZT = 'zh/test';
const NOW = new Date('2026-10-21T09:00:00Z');
const KEY = 'sk_test_0123456789abcdefghij';
const z = (id, usage) => ({ id, usage, zh: '我不是老师', form: '不', gapAt: [1, 2], ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】', en: "I'm not a teacher.", source: 'Tatoeba', licence: 'CC BY 2.0 FR' });
const data = { cards: [], log: [], sentences: ['t-a', 't-b'].flatMap(u => [z(u === 't-a' ? 'z1' : 'z3', u), z(`${u}-2`, u)]) };
const open = [];
const graded = [];

before(() => { POINTS[ZT] = { lang: 'zh', usages: ['t-a', 't-b'], grade: async (s, typed) => { graded.push([s.id, typed]); return { verdict: 'correct', rating: 'good', done: true }; } }; });
after(() => { delete POINTS[ZT]; open.forEach(s => s.close()); });

async function start({ key = KEY } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  const file = join(dir, 'data.json'), keyFile = join(dir, 'key'), audioDir = join(dir, 'audio');
  writeFileSync(file, JSON.stringify(data));
  if (key !== null) writeFileSync(keyFile, `${key}\n`);
  const bodies = [], logs = [];
  const fetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response(Buffer.from('ID3 fake'), { headers: { 'content-type': 'audio/mpeg' } }); };
  const ask = async () => assert.fail('the model must not be called');
  const server = createServer({ ...noPractice(), dataFile: file, ask, now: () => NOW, log: m => logs.push(m), speech: { fetch, keyFile, audioDir } });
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
  return { get: p => call('GET', p), post: (p, b) => call('POST', p, b), bodies, logs };
}
const q = `?point=${encodeURIComponent(ZT)}`;

test('V2, V3: a zh point is reviewed and an answer reaches the point\'s grade', async () => {
  const { get, post } = await start();
  const r = await get(`/api/review${q}`);
  assert.equal(r.status, 200);
  const { item } = r.body;
  assert.equal(item.sentence.gap, '我___是老师');
  assert.deepEqual(item.suggested, []);
  assert.deepEqual(item.ruby.before, [{ parts: [{ t: '我', rt: 'wǒ' }] }]);
  const id = item.sentence.id;
  const ok = await post(`/api/review/answer${q}`, { sentence: id, typed: '不' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.verdict, 'correct');
  assert.deepEqual(graded, [[id, '不']]);
});

test('V4: zh refuses saved words before any model call', async () => {
  const { post } = await start();
  const r = await post(`/api/vocab${q}`, { sentence: 'z1', word: '老师' });
  assert.deepEqual([r.status, r.body], [400, { error: "Words can't be added here yet." }]);
});

test('V5: Speak sends the Han text with zh-CN, never the pinyin', async () => {
  const { post, bodies } = await start();
  const r = await post(`/api/speak${q}`, { sentence: 'z1' });
  assert.equal(r.status, 200);
  assert.match(r.body.clip, /^[0-9a-f]{32}$/);
  assert.equal(r.body.lang, 'zh-CN');
  assert.equal(r.body.text, '我不是老师');
  assert.equal(bodies[0].text, '我不是老师');
});

test('V5: with no key the browser voice gets the Han text and one speak: line is logged', async () => {
  const { post, logs } = await start({ key: null });
  const r = await post(`/api/speak${q}`, { sentence: 'z1' });
  assert.deepEqual(r.body, { fallback: true, lang: 'zh-CN', text: '我不是老师' });
  assert.equal(logs.filter(m => m.startsWith('speak:')).length, 1);
});
