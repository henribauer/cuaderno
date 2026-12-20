import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync, sign, createHmac, randomBytes } from 'node:crypto';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { CHARS } from '../lib/chars.js';
import { Stale, client, docStore } from '../lib/supabase.js';
import { AuthError, checkToken, authClient, cookies, sessionCookies, ACCESS, REFRESH } from '../lib/auth.js';
import { seal, open, tidyKey, masterKey, keyStore, KeyError, DAILY_CALLS } from '../lib/keys.js';
import { createSite } from '../lib/site.js';
import { askFor } from '../api/index.js';
import { ModelError } from '../lib/claude.js';
import { password, run as users } from '../scripts/users.js';

// Logins (20261206): who someone is comes only from a verified token; each user reaches only their own row; keys are
// sealed and never come back; the owner alone has the env keys and University.
const NOW = new Date(2026, 11, 6, 12);
const HOST = 'cuaderno.example.app';
const ISS = 'https://abc.supabase.co/auth/v1';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', OWNER = '33333333-3333-4333-8333-333333333333';

// --- tokens -------------------------------------------------------------------------------------------------------
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const JWKS = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'ES256', use: 'sig' }] };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims = {}, header = { alg: 'ES256', kid: 'k1', typ: 'JWT' }, key = privateKey) {
  const body = { sub: A, email: 'a@example.com', aud: 'authenticated', role: 'authenticated', iss: ISS, exp: Math.floor(NOW / 1000) + 3600, ...claims };
  const signed = `${b64(header)}.${b64(body)}`;
  return `${signed}.${sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
const at = { issuer: ISS, now: NOW.getTime() };

test('checkToken: a good ES256 token is the user; anything else is AuthError', () => {
  assert.deepEqual(checkToken(token(), JWKS, at), { id: A, email: 'a@example.com' });
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  const bad = [
    token({}, undefined, other),   // signed by someone else
    token({ exp: Math.floor(NOW / 1000) - 120 }),   // expired
    token({ iss: 'https://evil.supabase.co/auth/v1' }),
    token({ aud: 'anon' }),
    token({ role: 'service_role' }),
    token({ sub: 'not-a-uuid' }),
    token({}, { alg: 'ES256', kid: 'unknown' }),
    'a.b', '', 'x'.repeat(9000),
  ];
  for (const t of bad) assert.throws(() => checkToken(t, JWKS, at), AuthError, t.slice(0, 40));
  // HS256 with a guessed secret, or alg none, never passes the local check
  const hs = `${b64({ alg: 'HS256', kid: 'k1' })}.${b64({ sub: A, aud: 'authenticated', role: 'authenticated', iss: ISS, exp: 9e9 })}`;
  assert.throws(() => checkToken(`${hs}.${createHmac('sha256', 'x').update(hs).digest('base64url')}`, JWKS, at), AuthError);
  assert.throws(() => checkToken(`${b64({ alg: 'none', kid: 'k1' })}.${b64({ sub: A })}.`, JWKS, at), AuthError);
  // a payload swapped under a valid signature
  const [h, , s] = token().split('.');
  assert.throws(() => checkToken(`${h}.${b64({ sub: B, aud: 'authenticated', role: 'authenticated', iss: ISS, exp: 9e9 })}.${s}`, JWKS, at), AuthError);
});

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function fakeFetch(answer) {
  const sent = [];
  return { sent, fetch: async (url, init = {}) => { sent.push({ url, ...init }); return answer(url, init); } };
}

test('authClient: checks tokens with the JWKS (fetched once), signs in, and never puts a token or password in an error', async () => {
  const f = fakeFetch((url, init) => {
    if (url.endsWith('/.well-known/jwks.json')) return json(JWKS);
    if (url.includes('grant_type=password')) return JSON.parse(init.body).password === 'right' ? json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 }) : json({ msg: 'Invalid login credentials' }, 400);
    if (url.includes('grant_type=refresh_token')) return json({ msg: 'bad' }, 400);
    return json({}, 404);
  });
  const auth = authClient({ url: 'https://abc.supabase.co', key: 'sb_secret_x', fetch: f.fetch, now: () => NOW.getTime() });
  assert.equal((await auth.user(token())).id, A);
  assert.equal((await auth.user(token({ sub: B }))).id, B);
  assert.equal(f.sent.filter(r => r.url.endsWith('jwks.json')).length, 1);
  assert.deepEqual(await auth.signIn('a@example.com', 'right'), { access_token: 'at', refresh_token: 'rt', expires_in: 3600 });
  await assert.rejects(auth.signIn('a@example.com', 'wrong-secret'), err => err instanceof AuthError && err.status === 401 && !err.message.includes('wrong-secret'));
  await assert.rejects(auth.refresh('rt-secret'), err => err instanceof AuthError && !err.message.includes('rt-secret'));
  for (const r of f.sent) assert.equal(r.redirect, 'error');
});

test('cookies: HttpOnly, Secure, SameSite and __Host-; a sign-out clears both', () => {
  const lines = sessionCookies({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 });
  for (const l of lines) assert.match(l, /^__Host-ls_(access|refresh)=\S+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=\d+$/);
  for (const l of sessionCookies(null)) assert.match(l, /Max-Age=0$/);
  assert.deepEqual(cookies(`${ACCESS}=at; other=1; ${REFRESH}=rt`), { [ACCESS]: 'at', other: '1', [REFRESH]: 'rt' });
});

// --- keys ---------------------------------------------------------------------------------------------------------
test('keys: sealed per user (a row copied to another user does not open), shapes checked, master key from env', () => {
  const master = randomBytes(32), key = `sk-ant-api03-${'x'.repeat(40)}`;
  const box = seal(key, master, A);
  assert.equal(JSON.stringify(box).includes(key), false);
  assert.equal(open(box, master, A), key);
  assert.throws(() => open(box, master, B));
  assert.throws(() => open(box, randomBytes(32), A));
  assert.equal(tidyKey('anthropic', `  ${key}\n`), key);
  assert.throws(() => tidyKey('anthropic', 'hello'), KeyError);
  assert.throws(() => tidyKey('openai', key), err => err.status === 404);
  assert.equal(masterKey({ KEY_ENCRYPTION_KEY: master.toString('base64') }).length, 32);
  assert.equal(masterKey({ KEY_ENCRYPTION_KEY: 'c2hvcnQ=' }), null);
  assert.equal(masterKey({}), null);
});

test('keyStore: Supabase sees only ciphertext and the last four; the daily cap stops at its limit', async () => {
  const rows = [], usage = new Map();
  const db = {
    async rest(method, path, { body } = {}) {
      if (path.startsWith('user_keys')) {
        if (method === 'POST') { rows.splice(0, rows.length, ...rows.filter(r => !(r.user_id === body.user_id && r.provider === body.provider)), body); return null; }
        if (method === 'DELETE') { rows.length = 0; return null; }
        return rows.filter(r => path.includes(r.user_id));
      }
      if (path.startsWith('ai_usage')) {
        if (method === 'POST') { usage.set(body.user_id, body.calls); return null; }
        return usage.has(A) ? [{ calls: usage.get(A) }] : [];
      }
    },
  };
  const master = randomBytes(32), store = keyStore(db, master), key = `sk-ant-api03-${'y'.repeat(40)}abcd`;
  await store.put(A, 'anthropic', key);
  assert.equal(JSON.stringify(rows).includes(key), false);
  assert.deepEqual(await store.shown(A), { anthropic: '…abcd', elevenlabs: null });
  assert.deepEqual(await store.keys(A), { anthropic: key });
  assert.deepEqual(await keyStore(db, randomBytes(32)).keys(A), {});   // another master key: as if none, never an error
  for (let i = 0; i < 3; i++) assert.equal(await store.spend(A, '2026-12-06', 3), true);
  assert.equal(await store.spend(A, '2026-12-06', 3), false);
});

test('askFor: no key is a ModelError the page can show; others are capped, the owner is not; the key goes only to the API', async () => {
  const made = [], make = ({ apiKey }) => async () => { made.push(apiKey); return { ok: true }; };
  let left = 1;
  const keys = { spend: async () => left-- > 0 };
  await assert.rejects(askFor({ id: A, owner: false }, { keys: {} }, keys, { make })({}), err => err instanceof ModelError && /your own Anthropic API key/.test(err.message));
  const ask = askFor({ id: A, owner: false }, { keys: { anthropic: 'sk-ant-a' } }, keys, { make });
  assert.deepEqual(await ask({}), { ok: true });
  await assert.rejects(ask({}), err => err instanceof ModelError && err.message.includes(String(DAILY_CALLS)));
  const owner = askFor({ id: OWNER, owner: true }, { keys: { anthropic: 'sk-ant-owner' } }, { spend: async () => assert.fail('the owner is not capped') }, { make });
  await owner({});
  assert.deepEqual(made, ['sk-ant-a', 'sk-ant-owner']);
});

// --- docStore per user ----------------------------------------------------------------------------------------------
test('docStore: a user\'s row is named by their id; a new one starts with the seed\'s sentences and no cards; bad ids throw', async () => {
  const f = fakeFetch((url, init) => (init.method === 'POST' ? json(null, 201) : json(f.sent.some(r => r.method === 'POST') ? [{ version: 0, data: JSON.parse(f.sent.find(r => r.method === 'POST').body).data, state: {} }] : [])));
  const store = docStore(client({ url: 'https://abc.supabase.co', key: 'k', fetch: f.fetch }), A, { seed: async () => [{ id: 'tatoeba:1' }] });
  const row = await store.load();
  assert.deepEqual(row.data, { cards: [], log: [], sentences: [{ id: 'tatoeba:1' }] });
  const made = JSON.parse(f.sent.find(r => r.method === 'POST').body);
  assert.equal(made.id, A);
  assert.equal(made.user_id, A);
  assert.ok(f.sent.every(r => r.method === 'POST' || r.url.includes(`docs?id=eq.${A}&`)));
  for (const id of ['', 'main;drop', `${A}&id=eq.${B}`, 'A'.repeat(65)]) assert.throws(() => docStore({}, id), TypeError);
});

// --- the site -------------------------------------------------------------------------------------------------------
const card = (char, rank) => ({ point: CHARS, char, rank, component: false, components: [], definition: `def ${char}`, pinyin: ['yī'], radical: char, state: null });
function memoryStore() {
  const row = { version: 0, data: { cards: [card('一', 0), card('二', 1)], log: [], sentences: [] }, state: {} };
  return {
    row,
    async version() { return row.version; },
    async load() { return structuredClone(row); },
    async save(change, version) {
      if (version !== row.version) throw new Stale('stale');
      Object.assign(row, structuredClone(change), { version: version + 1 });
      return row.version;
    },
  };
}
const SESSIONS = { 'tok-a': { id: A, email: 'a@example.com' }, 'tok-b': { id: B, email: 'b@example.com' }, 'tok-owner': { id: OWNER, email: 'henri@example.com' }, 'tok-a2': { id: A, email: 'a@example.com' } };
function fakeAuth() {
  const calls = { deleted: [], signedOut: 0 };
  return {
    calls,
    async user(t) { if (SESSIONS[t]) return SESSIONS[t]; throw new AuthError('Your sign-in has expired.'); },
    async signIn(email, pw) {
      if (email === 'a@example.com' && pw === 'right-pass') return { access_token: 'tok-a', refresh_token: 'ref-a', expires_in: 3600 };
      if (calls.created?.some(c => c.email === email && c.pw === pw)) return { access_token: `tok-${email}`, refresh_token: 'ref-new', expires_in: 3600 };
      throw new AuthError('That email and password don’t match.');
    },
    async refresh(r) { if (r === 'ref-a') return { access_token: 'tok-a2', refresh_token: 'ref-a2', expires_in: 3600 }; throw new AuthError('Please sign in.'); },
    async signOut() { calls.signedOut++; },
    async setPassword() {},
    async deleteUser(id) { calls.deleted.push(id); },
    users: [{ id: OWNER, email: 'henri@example.com' }],
    async listUsers() { return this.users; },
    async createUser(email, pw) {
      if (this.users.some(u => u.email === email)) throw new AuthError('An account with this email already exists. Sign in instead.', 409);
      const u = { id: '44444444-4444-4444-8444-44444444444' + this.users.length, email };
      this.users.push(u); calls.created = [...(calls.created ?? []), { email, pw }];
      SESSIONS[`tok-${email}`] = u;
      return u;
    },
  };
}
function fakeKeys() {
  const saved = new Map();   // `${user}/${provider}` → key
  return {
    saved,
    async keys(u) { return Object.fromEntries([...saved].filter(([k]) => k.startsWith(`${u}/`)).map(([k, v]) => [k.split('/')[1], v])); },
    async shown(u) { const k = await this.keys(u); return { anthropic: k.anthropic ? `…${k.anthropic.slice(-4)}` : null, elevenlabs: k.elevenlabs ? `…${k.elevenlabs.slice(-4)}` : null }; },
    async put(u, p, v) { saved.set(`${u}/${p}`, v); },
    async remove(u, p) { saved.delete(`${u}/${p}`); },
  };
}

const open_ = [];
after(() => open_.forEach(s => s.close()));
async function site({ check = async () => {}, signup = false } = {}) {
  const stores = {}, seen = [], auth = fakeAuth(), keys = fakeKeys();
  const server = createSite({
    auth, keys, ownerId: OWNER, hosts: [HOST], check, signup, log: () => {},
    ownerKeys: { anthropic: 'sk-ant-env-owner', elevenlabs: '' },
    serverFor: (user, ctx) => {
      seen.push({ user, ctx });
      stores[user.id] ??= memoryStore();
      return createServer({ ...noPractice(), store: stores[user.id], hosts: [HOST], now: () => NOW, ask: async () => assert.fail('no model'), log: () => {}, university: user.owner });
    },
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open_.push(server);
  const port = server.address().port;
  const call = (method, path, body, { as, headers = {} } = {}) => new Promise((resolve, reject) => {
    const cookie = as ? `${ACCESS}=${as}` : headers.cookie;
    const data = body === undefined ? undefined : JSON.stringify(body);   // with its length: Node sends a DELETE's body unframed otherwise
    const h = { host: HOST, ...(method !== 'GET' && { origin: `https://${HOST}`, 'content-type': 'application/json' }), ...(data && { 'content-length': Buffer.byteLength(data) }), ...headers, ...(cookie && { cookie }) };
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: h }, res => {
      let t = ''; res.on('data', c => (t += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t, body: t && res.headers['content-type']?.startsWith('application/json') ? JSON.parse(t) : t }));
    });
    req.on('error', reject);
    req.end(data);
  });
  return { call, stores, seen, auth, keys };
}

test('signed out: the API is 401, a grammar page sends you to sign in; host and origin rules still hold', async () => {
  const s = await site();
  assert.equal((await s.call('GET', '/api/chars/today')).status, 401);
  assert.equal((await s.call('GET', '/api/export')).status, 401);
  assert.equal((await s.call('GET', '/api/chars/today', undefined, { as: 'forged' })).status, 401);
  const page = await s.call('GET', '/grammar/es/ser-estar');
  assert.equal(page.status, 302);
  assert.equal(page.headers.location, '/login.html');
  assert.equal((await s.call('GET', '/api/me', undefined, { as: 'tok-a', headers: { host: 'evil.example' } })).status, 403);
  assert.equal((await s.call('POST', '/api/auth/login', { email: 'a@example.com', password: 'right-pass' }, { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.deepEqual(s.seen, []);   // no user's server was made
});

test('sign-in sets the session cookies; a wrong password is 401 and sets none; sign-out clears them', async () => {
  const s = await site();
  const bad = await s.call('POST', '/api/auth/login', { email: 'a@example.com', password: 'nope' });
  assert.equal(bad.status, 401);
  assert.equal(bad.headers['set-cookie'], undefined);
  const good = await s.call('POST', '/api/auth/login', { email: ' A@example.com ', password: 'right-pass' });
  assert.equal(good.status, 200);
  assert.ok(good.headers['set-cookie'].some(c => c.startsWith(`${ACCESS}=tok-a;`) && c.includes('HttpOnly')));
  assert.equal(good.text.includes('tok-a'), false);   // the token never reaches the page's script
  const out = await s.call('POST', '/api/auth/logout', {}, { as: 'tok-a' });
  assert.ok(out.headers['set-cookie'].every(c => c.endsWith('Max-Age=0')));
  assert.equal(s.auth.calls.signedOut, 1);
});

test('an expired access token is refreshed from the refresh cookie, and the request goes through with the new cookies', async () => {
  const s = await site();
  const res = await s.call('GET', '/api/chars/today', undefined, { headers: { cookie: `${ACCESS}=old; ${REFRESH}=ref-a` } });
  assert.equal(res.status, 200);
  assert.ok(res.headers['set-cookie'].some(c => c.startsWith(`${ACCESS}=tok-a2;`)));
  const gone = await s.call('GET', '/api/chars/today', undefined, { headers: { cookie: `${REFRESH}=revoked` } });
  assert.equal(gone.status, 401);
  assert.ok(gone.headers['set-cookie'].every(c => c.endsWith('Max-Age=0')));
});

test('isolation: each user reaches only their own row, whatever the request names', async () => {
  const s = await site();
  assert.equal((await s.call('POST', '/api/chars/story', { char: '一', text: 'A wrote this' }, { as: 'tok-a' })).status, 200);
  assert.equal((await s.call('POST', `/api/chars/story?user=${A}`, { char: '一', text: 'B wrote this', user: A, id: A }, { as: 'tok-b' })).status, 200);
  assert.equal(s.stores[A].row.data.cards[0].story, 'A wrote this');
  assert.equal(s.stores[B].row.data.cards[0].story, 'B wrote this');
  assert.equal((await s.call('GET', '/api/export', undefined, { as: 'tok-b' })).body.cards[0].story, 'B wrote this');
  assert.equal((await s.call('GET', '/api/export', undefined, { as: 'tok-a' })).body.cards[0].story, 'A wrote this');
});

test('the owner alone gets the env keys and University; others get only their own keys', async () => {
  const s = await site();
  const me = (await s.call('GET', '/api/me', undefined, { as: 'tok-a' })).body;
  assert.deepEqual(me, { email: 'a@example.com', owner: false, keys: { anthropic: null, elevenlabs: null }, ai: false, voice: false });
  const owner = (await s.call('GET', '/api/me', undefined, { as: 'tok-owner' })).body;
  assert.equal(owner.owner, true);
  assert.equal(owner.ai, true);
  assert.equal(JSON.stringify(owner).includes('sk-ant-env-owner'), false);
  assert.equal(s.seen.find(x => x.user.id === A).ctx.keys.anthropic, undefined);
  assert.equal(s.seen.find(x => x.user.id === OWNER).ctx.keys.anthropic, 'sk-ant-env-owner');
  assert.equal((await s.call('GET', '/api/university', undefined, { as: 'tok-a' })).status, 404);
  assert.notEqual((await s.call('GET', '/api/university', undefined, { as: 'tok-owner' })).status, 404);
  assert.doesNotMatch((await s.call('GET', '/grammar/es/ser-estar', undefined, { as: 'tok-a' })).text, /university\.html/);
  assert.match((await s.call('GET', '/grammar/es/ser-estar', undefined, { as: 'tok-owner' })).text, /university\.html/);
});

test('a key: checked before it is saved, shown only by its last four, used at once, and removable', async () => {
  const checked = [];
  const s = await site({ check: async (p, k) => { checked.push(p); if (k.endsWith('BAD0')) throw new KeyError('The provider refused this key.'); } });
  const key = `sk-ant-api03-${'z'.repeat(40)}wxyz`;
  await s.call('GET', '/api/me', undefined, { as: 'tok-a' });
  const put = await s.call('PUT', '/api/keys/anthropic', { key }, { as: 'tok-a' });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body, { keys: { anthropic: '…wxyz', elevenlabs: null } });
  assert.equal(put.text.includes(key), false);
  assert.equal(s.seen.find(x => x.user.id === A).ctx.keys.anthropic, key);   // the user's server has it without waiting
  assert.equal((await s.call('GET', '/api/me', undefined, { as: 'tok-a' })).body.ai, true);
  const refused = await s.call('PUT', '/api/keys/anthropic', { key: `sk-ant-api03-${'z'.repeat(40)}BAD0` }, { as: 'tok-a' });
  assert.equal(refused.status, 400);
  assert.equal(s.keys.saved.get(`${A}/anthropic`), key);   // a refused key replaces nothing
  assert.equal((await s.call('PUT', '/api/keys/anthropic', { key: 'hello' }, { as: 'tok-a' })).status, 400);
  assert.equal((await s.call('PUT', '/api/keys/openai', { key }, { as: 'tok-a' })).status, 404);
  assert.deepEqual(checked, ['anthropic', 'anthropic']);
  assert.equal((await s.call('DELETE', '/api/keys/anthropic', undefined, { as: 'tok-a' })).status, 200);
  assert.equal(s.seen.find(x => x.user.id === A).ctx.keys.anthropic, undefined);
  assert.equal(s.keys.saved.size, 0);
});

test('deleting an account: typed email needed, never the owner\'s', async () => {
  const s = await site();
  const own = await s.call('DELETE', '/api/account', { confirm: 'henri@example.com' }, { as: 'tok-owner' }); assert.equal(own.status, 403, JSON.stringify(own.body));
  assert.equal((await s.call('DELETE', '/api/account', { confirm: 'b@example.com' }, { as: 'tok-a' })).status, 400);
  const done = await s.call('DELETE', '/api/account', { confirm: 'A@example.com' }, { as: 'tok-a' });
  assert.equal(done.status, 200);
  assert.deepEqual(s.auth.calls.deleted, [A]);
  assert.equal((await s.call('POST', '/api/account/password', { password: 'short' }, { as: 'tok-b' })).status, 400);
});

// --- scripts/users.js -------------------------------------------------------------------------------------------------
test('users.js: passwords are long and plain; the owner is never deleted', async () => {
  const pw = password();
  assert.equal(pw.length, 20);
  assert.match(pw, /^[A-HJ-NP-Za-km-np-z2-9]+$/);
  assert.notEqual(password(), pw);
  const f = fakeFetch(url => (url.includes('/admin/users?') ? json({ users: [{ id: OWNER, email: 'henri@example.com' }] }) : json({}, 500)));
  const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x', OWNER_USER_ID: OWNER };
  await assert.rejects(users(['delete', 'henri@example.com'], { env, fetch: f.fetch, say: () => {} }), /owner/);
  assert.equal(f.sent.some(r => r.method === 'DELETE'), false);
});

// --- open sign-up (Henri, 20261206) -----------------------------------------------------------------------------------
test('sign-up: off unless turned on; makes the account, signs it in, and it reaches only its own new row', async () => {
  const closed = await site();
  assert.equal((await closed.call('POST', '/api/auth/signup', { email: 'new@example.com', password: 'long-enough-pw' })).status, 404);
  const s = await site({ signup: { maxUsers: 10, perAddress: 3 } });
  const res = await s.call('POST', '/api/auth/signup', { email: ' New@Example.com ', password: 'long-enough-pw' });
  assert.equal(res.status, 200);
  assert.ok(res.headers['set-cookie'].some(c => c.startsWith(`${ACCESS}=tok-new@example.com;`) && c.includes('HttpOnly')));
  assert.equal(res.text.includes('long-enough-pw'), false);
  const me = await s.call('GET', '/api/me', undefined, { as: 'tok-new@example.com' });
  assert.equal(me.status, 200);
  assert.equal(me.body.owner, false);
  assert.equal(me.body.ai, false);   // never the owner's env key
  assert.equal((await s.call('GET', '/api/university', undefined, { as: 'tok-new@example.com' })).status, 404);
});

test('sign-up: bad input, a taken email, too many from one address, and a full site are refused', async () => {
  const s = await site({ signup: { maxUsers: 4, perAddress: 2 } });
  assert.equal((await s.call('POST', '/api/auth/signup', { email: 'x@example.com', password: 'short' })).status, 400);
  assert.equal((await s.call('POST', '/api/auth/signup', { email: 'not an email', password: 'long-enough-pw' })).status, 400);
  assert.equal((await s.call('POST', '/api/auth/signup', { email: 'henri@example.com', password: 'long-enough-pw' })).status, 409);
  assert.equal((await s.call('POST', '/api/auth/signup', { email: 'one@example.com', password: 'long-enough-pw' })).status, 200);
  const third = await s.call('POST', '/api/auth/signup', { email: 'two@example.com', password: 'long-enough-pw' });
  assert.equal(third.status, 429);   // this address already made two tries count: henri@ (taken) and one@
  assert.equal((await s.call('POST', '/api/auth/signup', { email: 'two@example.com', password: 'long-enough-pw' }, { headers: { 'x-real-ip': '203.0.113.9' } })).status, 200);
  assert.equal((await s.call('POST', '/api/auth/signup', { email: 'three@example.com', password: 'long-enough-pw' }, { headers: { 'x-real-ip': '203.0.113.10' } })).status, 200);
  const full = await s.call('POST', '/api/auth/signup', { email: 'four@example.com', password: 'long-enough-pw' }, { headers: { 'x-real-ip': '203.0.113.11' } });
  assert.equal(full.status, 403);
  assert.equal(s.auth.users.length, 4);
});

test('authClient.createUser: a taken email or a weak password is a clear AuthError', async () => {
  for (const [body, status, pattern] of [[{ error_code: 'email_exists', msg: 'x' }, 409, /already exists/], [{ error_code: 'weak_password', msg: 'x' }, 422, /too weak/]]) {
    const f = fakeFetch(() => json(body, 422));
    const auth = authClient({ url: 'https://abc.supabase.co', key: 'sb_secret_x', fetch: f.fetch });
    await assert.rejects(auth.createUser('a@example.com', 'secret-pass-123'), err => err instanceof AuthError && err.status === status && pattern.test(err.message) && !err.message.includes('secret-pass-123'));
  }
});
