import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { CHARS } from '../lib/chars.js';
import { Stale, RemoteError, client, docStore, fromEnv } from '../lib/supabase.js';

// The hosted site (Vercel + Supabase): the data and the sessions live in a store, not a file. Here the store is in memory.
const NOW = new Date(2026, 11, 5, 12);
const card = (char, rank) => ({ point: CHARS, char, rank, component: false, components: [], definition: `def ${char}`, pinyin: ['yī'], radical: char, state: null });
const HOST = 'cuaderno.example.app';

/** One row, as Supabase keeps it: a save names the version it read. `calls` counts what reached it. */
function memoryStore(data = { cards: [card('一', 0), card('二', 1)], log: [], sentences: [] }) {
  const row = { version: 0, data: structuredClone(data), state: {} };
  const calls = { version: 0, load: 0, save: 0 };
  return {
    row, calls, fail: false,
    async version() { calls.version++; return row.version; },
    async load() { calls.load++; return structuredClone(row); },
    async save(change, version) {
      calls.save++;
      if (this.fail) throw new RemoteError('down');
      if (version !== row.version) throw new Stale('Your progress changed in another tab or device. Reload the page.');
      Object.assign(row, structuredClone(change), { version: version + 1 });
      return row.version;
    },
  };
}

const open = [];
after(() => open.forEach(s => s.close()));

async function start(store, hosts = [HOST]) {
  const logs = [];
  const server = createServer({ ...noPractice(), store, hosts, now: () => NOW, ask: async () => assert.fail('no model'), log: m => logs.push(m) });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: Object.fromEntries(Object.entries({ host: HOST, ...(method !== 'GET' && { origin: `https://${HOST}`, 'content-type': 'application/json' }), ...headers }).filter(([, v]) => v !== '')) },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: t && res.headers['content-type']?.startsWith('application/json') ? JSON.parse(t) : t })); });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { call, logs };
}

test('a write is saved to the store before the page hears back, and the version moves on', async () => {
  const store = memoryStore(), s = await start(store);
  const res = await s.call('POST', '/api/chars/story', { char: '一', text: 'one line' });
  assert.equal(res.status, 200);
  assert.equal(store.row.version, 1);
  assert.equal(store.row.data.cards[0].story, 'one line');
});

test('a read saves nothing; a second instance sees the first one\'s writes and sessions', async () => {
  const store = memoryStore(), a = await start(store), b = await start(store);
  assert.equal((await a.call('GET', '/api/chars/today')).status, 200);
  assert.equal(store.calls.save, 0);
  const shown = await a.call('GET', '/api/chars/review');   // the deck moves: its session is saved as state
  assert.equal(shown.status, 200);
  assert.equal(store.calls.save, 1);
  assert.equal(store.row.state.deck.current.char, shown.body.item.char);
  // instance b never served the deck, yet answers on it: the session came with the row
  const answer = await b.call('POST', '/api/chars/answer', { char: shown.body.item.char, prompt: shown.body.item.prompt, typed: 'nothing like it' });
  assert.equal(answer.status, 200);
  await a.call('POST', '/api/chars/story', { char: '二', text: 'two lines' });
  assert.equal((await b.call('GET', '/api/export')).body.cards[1].story, 'two lines');
});

test('a save over a newer version is refused with 409, and the instance reads the row again', async () => {
  const store = memoryStore(), s = await start(store);
  await s.call('GET', '/api/chars/today');
  store.row.version = 7;   // another device saved meanwhile; this instance's check comes before its request, so make the save race it
  const realVersion = store.version;
  store.version = async () => 0;
  const res = await s.call('POST', '/api/chars/story', { char: '一', text: 'lost' });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /another tab or device/);
  assert.equal(store.row.data.cards[0].story, undefined);
  store.version = realVersion;
  const again = await s.call('POST', '/api/chars/story', { char: '一', text: 'kept' });
  assert.equal(again.status, 200);
  assert.equal(store.row.version, 8);
  assert.equal(store.row.data.cards[0].story, 'kept');
});

test('a store that is down: 503 before the request, 409 after it; nothing is half saved', async () => {
  const down = memoryStore();
  down.load = async () => { throw new RemoteError("Supabase can't be reached"); };
  const s = await start(down);
  const res = await s.call('GET', '/api/chars/today');
  assert.equal(res.status, 503);
  const store = memoryStore(), t = await start(store);
  store.fail = true;
  const write = await t.call('POST', '/api/chars/story', { char: '一', text: 'x' });
  assert.equal(write.status, 409);
  assert.equal(store.row.version, 0);
  assert.match(t.logs.join('\n'), /store: down/);
});

test('hosted, only the named hosts over https: another host or an http origin is refused', async () => {
  const s = await start(memoryStore());
  assert.equal((await s.call('GET', '/api/chars/today', undefined, { host: 'evil.example' })).status, 403);
  assert.equal((await s.call('POST', '/api/chars/story', { char: '一', text: 'x' }, { origin: `http://${HOST}` })).status, 403);
  assert.equal((await s.call('POST', '/api/chars/story', { char: '一', text: 'x' }, { origin: '' })).status, 403);
});

test('export: the whole data as a download', async () => {
  const s = await start(memoryStore());
  const res = await s.call('GET', '/api/export');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-disposition'], /attachment; filename="data.json"/);
  assert.deepEqual(Object.keys(res.body), ['cards', 'log', 'sentences']);
});

// lib/supabase.js against a stand-in fetch: what goes out, and what a refusal becomes.
function fakeFetch(answer) {
  const sent = [];
  const fetch = async (url, init) => { sent.push({ url, ...init }); return answer(url, init); };
  return { fetch, sent };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('docStore: a save names the version it read and sends the key only in its two headers', async () => {
  const f = fakeFetch((url, init) => (init.method === 'PATCH' ? json([{ version: 4 }]) : json([{ version: 3, data: { cards: [], log: [], sentences: [] }, state: {} }])));
  const store = docStore(client({ url: 'https://abc.supabase.co', key: 'sb_secret_test', fetch: f.fetch }));
  assert.equal((await store.load()).version, 3);
  assert.equal(await store.save({ state: {} }, 3), 4);
  const patch = f.sent.find(r => r.method === 'PATCH');
  assert.equal(patch.url, 'https://abc.supabase.co/rest/v1/docs?id=eq.main&version=eq.3');
  assert.equal(JSON.parse(patch.body).version, 4);
  assert.equal(patch.headers.apikey, 'sb_secret_test');
  assert.equal(patch.redirect, 'error');
  for (const r of f.sent) assert.equal(r.url.includes('sb_secret'), false);
});

test('docStore: no row updated is Stale; a refusal is a RemoteError without the key', async () => {
  const stale = docStore(client({ url: 'https://abc.supabase.co', key: 'sb_secret_test', fetch: async () => json([]) }));
  await assert.rejects(stale.save({ state: {} }, 1), Stale);
  const refused = docStore(client({ url: 'https://abc.supabase.co', key: 'sb_secret_test', fetch: async () => json({ message: 'no' }, 401) }));
  await assert.rejects(refused.load(), err => err instanceof RemoteError && /401/.test(err.message) && !err.message.includes('sb_secret'));
  const away = docStore(client({ url: 'https://abc.supabase.co', key: 'sb_secret_test', fetch: async () => { throw new Error('ECONNRESET sb_secret_test'); } }));
  await assert.rejects(away.version(), err => err instanceof RemoteError && !err.message.includes('sb_secret'));
});

test('docStore: a missing row is created empty, once', async () => {
  let rows = [];
  const f = fakeFetch((url, init) => {
    if (init.method === 'POST') { rows = [{ version: 0, ...JSON.parse(init.body) }]; return new Response(null, { status: 201 }); }
    return json(rows);
  });
  const row = await docStore(client({ url: 'https://abc.supabase.co', key: 'k', fetch: f.fetch })).load();
  assert.deepEqual(row.data, { cards: [], log: [], sentences: [] });
  assert.equal(f.sent.filter(r => r.method === 'POST').length, 1);
});

test('fromEnv: both values or none; a URL that is not https is refused', () => {
  assert.equal(fromEnv({}), null);
  assert.equal(fromEnv({ SUPABASE_URL: 'https://abc.supabase.co' }), null);
  assert.deepEqual(fromEnv({ SUPABASE_URL: 'https://abc.supabase.co/', SUPABASE_SECRET_KEY: ' k ' }), { url: 'https://abc.supabase.co', key: 'k' });
  assert.throws(() => fromEnv({ SUPABASE_URL: 'http://abc.supabase.co', SUPABASE_SECRET_KEY: 'k' }), RemoteError);
});
