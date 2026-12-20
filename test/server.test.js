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

const get = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } },
    res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  req.on('error', reject);
  req.end();
});

test('the page is served for the right Host', async () => assert.equal(await get('/'), 200));
test('a wrong Host is refused', async () => assert.equal(await get('/', { host: 'evil.example' }), 403));
test('a foreign Origin is refused', async () => assert.equal(await get('/', { origin: 'http://evil.example' }), 403));
test('a POST without Origin is refused', async () => assert.equal(await get('/', {}, 'POST'), 403));
test('paths out of web/ are not found', async () => {
  assert.equal(await get('/../package.json'), 404);
  assert.equal(await get('/%2e%2e/server.js'), 404);
});
test('an unknown extension is not found', async () => assert.equal(await get('/index.exe'), 404));
