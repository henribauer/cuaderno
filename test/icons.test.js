import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, ICON_LINKS } from '../server.js';
import { noPractice } from './helpers.js';

// The site's icons (20261206): favicon, home-screen icon and manifest, in every page's head.
const WEB = new URL('../web/', import.meta.url);
let server, port;
before(async () => {
  server = createServer({ ...noPractice(), dataFile: join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json') });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

const get = path => new Promise((resolve, reject) => {
  http.request({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
  }).on('error', reject).end();
});

/** A PNG's width and height from its IHDR. */
const size = b => (assert.equal(b.toString('latin1', 1, 4), 'PNG'), [b.readUInt32BE(16), b.readUInt32BE(20)]);

test('every page links the icons, once, in its head', () => {
  for (const f of readdirSync(WEB).filter(f => f.endsWith('.html'))) {
    const html = readFileSync(new URL(f, WEB), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    assert.equal(head.split(ICON_LINKS).length, 2, f);
  }
});

test('the guide pages link the icons too', async () => {
  const r = await get('/grammar/es/ser-estar');
  assert.equal(r.status, 200);
  assert.ok(r.body.toString().includes(ICON_LINKS));
});

test('every icon the links and the manifest name is served with its type and size', async () => {
  const m = await get('/manifest.webmanifest');
  assert.equal(m.status, 200);
  assert.equal(m.type, 'application/manifest+json');
  const manifest = JSON.parse(m.body);
  assert.equal(manifest.start_url, '/');
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable' && i.sizes === '512x512'));
  const wanted = [
    ...manifest.icons.map(i => [i.src, i.type, i.sizes]),
    ...[...ICON_LINKS.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"(?:[^>]*sizes="([^"]+)")?/g)]
      .map(([, src, sizes]) => [src, src.endsWith('.svg') ? 'image/svg+xml' : 'image/png', sizes ?? (src.includes('apple') ? '180x180' : 'any')]),
  ];
  for (const [src, type, sizes] of wanted) {
    const r = await get(src);
    assert.equal(r.status, 200, src);
    assert.equal(r.type, type, src);
    if (type === 'image/png') assert.deepEqual(size(r.body).join('x'), sizes, src);
  }
});
