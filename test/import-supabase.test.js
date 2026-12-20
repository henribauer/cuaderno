import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { importAll } from '../scripts/import-to-supabase.js';

// The one-time move to Supabase, against a stand-in Supabase in memory. Temp files only; never the real data file.
function fakeSupabase() {
  const db = { row: null, buckets: new Map() };
  const json = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetch = async (url, init) => {
    const u = new URL(url), method = init.method;
    if (u.pathname === '/rest/v1/docs') {
      if (method === 'GET') return json(db.row ? [db.row] : []);
      if (method === 'POST') { db.row ??= { ...JSON.parse(init.body) }; return json(null, 201); }
      if (method === 'PATCH') {
        const v = Number(u.searchParams.get('version').slice(3));
        if (!db.row || db.row.version !== v) return json([]);
        Object.assign(db.row, JSON.parse(init.body)); return json([db.row]);
      }
    }
    if (u.pathname === '/storage/v1/bucket') { const { id } = JSON.parse(init.body); if (db.buckets.has(id)) return json({ message: 'exists' }, 409); db.buckets.set(id, new Map()); return json({ name: id }); }
    const list = /^\/storage\/v1\/object\/list\/(\w+)$/.exec(u.pathname);
    if (list) return json([...db.buckets.get(list[1]).keys()].map(name => ({ name })));
    const obj = /^\/storage\/v1\/object\/(\w+)\/(.+)$/.exec(u.pathname);
    if (obj && method === 'POST') { db.buckets.get(obj[1]).set(decodeURIComponent(obj[2]), Buffer.from(init.body)); return json({ Key: obj[2] }); }
    return json({ message: 'unexpected' }, 500);
  };
  return { db, fetch };
}

const ENV = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test' };
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const CLIP = 'a'.repeat(32);

function files() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-import-'));
  const dataFile = join(dir, 'data.json'), audioDir = join(dir, 'audio');
  writeFileSync(dataFile, JSON.stringify({ cards: [{ point: 'x', usage: 'u' }], log: [{ point: 'x' }], sentences: [] }));
  mkdirSync(audioDir);
  writeFileSync(join(audioDir, `${CLIP}.mp3`), 'mp3');
  writeFileSync(join(audioDir, `.${CLIP}.1.part`), 'half');   // never sent
  return { dataFile, audioDir };
}

test('moves the data, the raw files and the clips; a second run without --force refuses to replace progress', async () => {
  const s = fakeSupabase(), f = files(), port = await freePort(), said = [];
  await importAll({ env: ENV, ...f, port, fetch: s.fetch, raw: () => [{ name: 'cedict_ts.u8.gz', bytes: Buffer.from('gz') }], say: m => said.push(m) });
  assert.equal(s.db.row.version, 1);
  assert.deepEqual(s.db.row.data.cards, [{ point: 'x', usage: 'u' }]);
  assert.deepEqual([...s.db.buckets.get('raw').keys()], ['cedict_ts.u8.gz']);
  assert.deepEqual([...s.db.buckets.get('audio').keys()], [`${CLIP}.mp3`]);
  assert.match(said.join('\n'), /1 cards, 1 log entries/);
  await assert.rejects(importAll({ env: ENV, ...f, port, fetch: s.fetch, raw: () => [], say: () => {} }), /already has 1 cards/);
  await importAll({ env: ENV, ...f, port, fetch: s.fetch, raw: () => [], force: true, say: m => said.push(m) });
  assert.equal(s.db.row.version, 2);
  assert.match(said.at(-1), /0 clips sent, 1 already there/);
  assert.equal(readFileSync(f.dataFile, 'utf8').includes('"usage":"u"'), true);   // the Mac's file is untouched
});

test('refuses while the site runs here, and without the settings', async () => {
  const site = net.createServer().listen(0, '127.0.0.1');
  await new Promise(r => site.once('listening', r));
  await assert.rejects(importAll({ env: ENV, ...files(), port: site.address().port, fetch: fakeSupabase().fetch, raw: () => [], say: () => {} }), /Stop the site first/);
  site.close();
  await assert.rejects(importAll({ env: {}, ...files(), port: await freePort(), say: () => {} }), /Set SUPABASE_URL/);
});
