import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';

let server, port;
before(async () => {
  server = createServer({ ...noPractice(), dataFile: join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json') });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

const get = (path, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}` } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
  });
  req.on('error', reject);
  req.end();
});

test('the grammar page is served', async () => {
  const r = await get('/grammar/es/ser-estar');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^text\/html/);
  assert.ok(r.headers['content-security-policy']);
  const links = [...r.body.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(links, ['/fonts.css', '/tokens.css', '/base.css', '/grammar.css']);
  assert.ok(r.body.includes('<html lang="en">'));
  assert.ok(!/<style|\sstyle=|<script/.test(r.body));
  assert.ok(r.body.includes('<title>ser vs estar · Español</title>'));
});
test('HEAD has no body', async () => {
  const r = await get('/grammar/es/ser-estar', 'HEAD');
  assert.equal(r.status, 200);
  assert.equal(r.body, '');
});
test('unknown or odd slugs are not found', async () => {
  for (const p of ['/grammar/es/nope', '/grammar/es/Ser-Estar', '/grammar/es/..%2fx']) assert.equal((await get(p)).status, 404, p);
});
test('static assets are served', async () => {
  assert.match((await get('/tokens.css')).headers['content-type'], /^text\/css/);
  assert.match((await get('/fonts.css')).headers['content-type'], /^text\/css/);
  const f = await get('/fonts/Literata-roman.woff2');
  assert.equal(f.status, 200);
  assert.equal(f.headers['content-type'], 'font/woff2');
});
