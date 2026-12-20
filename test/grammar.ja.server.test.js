import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { usages } from '../scripts/seed.js';

const PAGE = readFileSync(new URL('../grammar/ja/ni-de.md', import.meta.url), 'utf8');
const IDS = ['ni-place-exists', 'ni-destination', 'de-place-action', 'de-means'];

let server, port;
before(async () => {
  server = createServer({ ...noPractice(), dataFile: join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json') });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

const get = path => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
  }).on('error', reject);
});

test('the に vs で page is served under its own language', async () => {
  const r = await get('/grammar/ja/ni-de');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('<html lang="en">'));
  assert.ok(r.body.includes('<title>に vs で · 日本語</title>'));
  assert.ok(r.body.includes('<p class="brand" lang="ja">日本語</p>'));
  const shown = [...r.body.matchAll(/<li><code>([a-z-]+)<\/code>/g)].map(m => m[1]).filter(id => IDS.includes(id));
  assert.deepEqual(shown, IDS);
});

test('its usage lines are the four ids the seed and the grader use, in order', () => {
  assert.deepEqual(usages(PAGE).map(u => u.id), IDS);
});

test('no paragraph wraps: the renderer would put a space into the Japanese', () => {
  for (const block of PAGE.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean)) {
    const lines = block.split('\n');
    assert.ok(lines.length === 1 || lines.every(l => l.startsWith('- ')), block);
  }
});

test('an unknown language or page is not found', async () => {
  for (const p of ['/grammar/xx/ni-de', '/grammar/ja/nope']) assert.equal((await get(p)).status, 404, p);
});
