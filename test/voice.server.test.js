import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { VOICES, SECOND, MODELS, clipName, clip, VoiceError, KEY_FILE } from '../lib/voice.js';
import { homedir } from 'node:os';

// ticket 28 over HTTP: Speak after answering, made once per sentence, the browser's voice when ElevenLabs can't.
// fetch is a stub and the audio dir a temp one: no test calls ElevenLabs or writes ~/claude-local.
const KEY = 'sk_test_0123456789abcdefghij';
const base = { source: 'Tatoeba', licence: 'CC BY 2.0 FR' };
const e1 = { id: 'e1', usage: 'ser-identity', es: 'Yo soy la casa de Ana.', en: 'I am the house of Ana.', form: 'soy', ...base };
const j1 = { id: 'j1', usage: 'ni-location', ja: '猫は家にいる。', ruby: [], en: 'The cat is at home.', form: 'に', ...base };
const j2 = { id: 'j2', usage: 'ni-location', ja: '彼の家の前には松の木が立っている。', ruby: '彼【かれ】の家【いえ】の前【まえ】には松【まつ】の木【き】が立【た】っている。', en: 'There is a pine tree in front of his house.', form: 'に', ...base };
const j3 = { ...j2, id: 'j3', ruby: '松【しょう】の木【き】' };   // does not strip back to its sentence
const z1 = { id: 'z1', usage: 'bu-shi', zh: '我不是老师。', ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。', en: 'I am not a teacher.', form: '不', gapAt: [1, 2], ...base };
const MP3 = Buffer.from('ID3 fake mp3 bytes');
const open = [];
after(() => open.forEach(s => s.close()));

/** reply: what the stub answers (a Response, or a function that throws) */
async function start({ key = KEY, reply = () => new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  const file = join(dir, 'data.json'), keyFile = join(dir, 'key'), audioDir = join(dir, 'audio');
  writeFileSync(file, JSON.stringify({ cards: [], log: [], sentences: [e1, j1, j2, j3, z1] }));
  if (key !== null) writeFileSync(keyFile, `${key}\n`);
  const calls = [], logs = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return reply(url, init); };
  const ask = async () => assert.fail('the model must not be called');
  const server = createServer({ ...noPractice(), dataFile: file, ask, log: m => logs.push(m), speech: { fetch, keyFile, audioDir } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
      res => { const c = []; res.on('data', d => c.push(d)); res.on('end', () => { const raw = Buffer.concat(c); resolve({ status: res.statusCode, headers: res.headers, raw, text: raw.toString() }); }); });
    req.on('error', reject);
    req.end(payload);
  });
  const speak = (sentence, point) => call('POST', `/api/speak${point ? `?point=${point}` : ''}`, { sentence });
  return { call, speak, calls, logs, audioDir };
}

test('S1, S2: Speak makes the clip once, in the language\'s voice; the second press asks ElevenLabs nothing', async () => {
  const { call, speak, calls, audioDir } = await start();
  const first = await speak('e1');
  assert.equal(first.status, 200);
  const { clip } = JSON.parse(first.text);
  assert.match(clip, /^[0-9a-f]{32}$/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://api.elevenlabs.io/v1/text-to-speech/${VOICES.es}?output_format=mp3_44100_128`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { text: e1.es, model_id: MODELS.es, language_code: 'es' });
  assert.equal(calls[0].init.redirect, 'error');
  assert.deepEqual(readdirSync(audioDir), [`${clip}.mp3`], 'no part file left behind');

  const got = await call('GET', `/api/audio/${clip}.mp3`);
  assert.deepEqual([got.status, got.headers['content-type'], got.headers['cache-control']], [200, 'audio/mpeg', 'private, max-age=31536000, immutable']);
  assert.deepEqual(got.raw, MP3);
  const head = await call('HEAD', `/api/audio/${clip}.mp3`);
  assert.deepEqual([head.status, head.headers['content-length'], head.raw.length], [200, String(MP3.length), 0]);

  assert.deepEqual(JSON.parse((await speak('e1')).text), { clip, lang: 'es-ES', text: e1.es }, 'the sentence too, for the browser\'s voice if the clip won\'t play');
  assert.equal(calls.length, 1, 'the clip on disk is used');
});

test('S3: a reply over 5 MB is cut off while it streams in, not read whole first', async () => {
  let pulled = 0;
  const reply = () => new Response(new ReadableStream({ pull(c) { if (++pulled > 8) c.close(); else c.enqueue(new Uint8Array(1_000_000)); } }),
    { headers: { 'content-type': 'audio/mpeg' } });
  const { speak, logs, audioDir } = await start({ reply });
  assert.deepEqual(JSON.parse((await speak('e1')).text), { fallback: true, lang: 'es-ES', text: e1.es });
  assert.deepEqual(logs.filter(l => l.startsWith('speak:')), ['speak: sound']);
  assert.ok(!existsSync(audioDir), 'nothing saved');
  assert.ok(pulled < 8, `read ${pulled} MB`);
});

test('S2: two presses at once pay for one clip', async () => {
  const { speak, calls } = await start({ reply: async () => { await new Promise(r => setTimeout(r, 30)); return new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }); } });
  const [a, b] = await Promise.all([speak('e1'), speak('e1')]);
  assert.equal(JSON.parse(a.text).clip, JSON.parse(b.text).clip);
  assert.equal(calls.length, 1);
});

test('the Japanese point speaks the plain sentence in the Japanese voice', async () => {
  const { speak, calls } = await start();
  assert.equal((await speak('j1', 'ja/ni-de')).status, 200);
  assert.ok(calls[0].url.includes(VOICES.ja));
  assert.deepEqual(JSON.parse(calls[0].init.body), { text: j1.ja, model_id: MODELS.ja, language_code: 'ja' });
});

test('a Japanese sentence is spoken in its checked readings, so 松の木 is まつのき; an unchecked reading speaks the plain sentence', async () => {
  const { speak, calls } = await start();
  await speak('j2', 'ja/ni-de');
  await speak('j3', 'ja/ni-de');
  assert.deepEqual(calls.map(c => JSON.parse(c.init.body).text), ['かれのいえのまえにはまつのきがたっている。', j3.ja]);
  const none = await start({ key: null });
  assert.equal(JSON.parse((await none.speak('j2', 'ja/ni-de')).text).text, 'かれのいえのまえにはまつのきがたっている。', 'the browser\'s voice too');
});

test('S3: no key or a failing API falls back to the browser\'s voice, with the sentence and its language', async () => {
  const fallback = { fallback: true, lang: 'es-ES', text: e1.es };
  const none = await start({ key: null });
  assert.deepEqual(JSON.parse((await none.speak('e1')).text), fallback);
  assert.equal(none.calls.length, 0);
  assert.deepEqual(none.logs.filter(l => l.startsWith('speak:')), ['speak: key']);
  const cases = [
    [() => new Response('{}', { status: 401 }), 'refused'],
    [() => new Response('{}', { status: 429 }), 'busy'],
    [() => new Response('{}', { status: 500 }), 'sound'],
    [() => new Response('<html>', { headers: { 'content-type': 'text/html' } }), 'sound'],
    [() => new Response(Buffer.alloc(0), { headers: { 'content-type': 'audio/mpeg' } }), 'sound'],
    [() => { throw new TypeError('fetch failed'); }, 'away'],
  ];
  for (const [reply, word] of cases) {
    const s = await start({ reply });
    const r = await s.speak('e1');
    assert.deepEqual([r.status, JSON.parse(r.text)], [200, fallback], word);
    assert.deepEqual(s.logs.filter(l => l.startsWith('speak:')), [`speak: ${word}`]);
    assert.deepEqual(existsSync(s.audioDir) ? readdirSync(s.audioDir) : [], [], 'nothing saved');
  }
  const ja = await start({ key: null });
  assert.equal(JSON.parse((await ja.speak('j1', 'ja/ni-de')).text).lang, 'ja-JP');
});

test('S4: the key reaches only the request header, never a reply or a log line', async () => {
  for (const reply of [
    () => new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }),
    () => new Response(`bad key ${KEY}`, { status: 401 }),
    () => { throw new Error(`refused ${KEY}`); },
  ]) {
    const { speak, calls, logs } = await start({ reply });
    const r = await speak('e1');
    assert.equal(calls[0].init.headers['xi-api-key'], KEY);
    assert.ok(!JSON.stringify([r.text, r.headers, logs]).includes(KEY));
  }
  const bad = await start({ key: 'short' });
  assert.deepEqual(JSON.parse((await bad.speak('e1')).text).fallback, true, 'a malformed key is not sent');
  assert.equal(bad.calls.length, 0);
});

test('S5: only a sentence id of the point\'s language is spoken, never free text', async () => {
  const { call, speak, calls } = await start();
  for (const sentence of ['nope', 'Hola, ¿qué tal?', 42, null, ['e1']]) {
    assert.equal((await speak(sentence)).status, 404, String(sentence));
  }
  assert.equal((await speak('j1')).status, 404, 'a Japanese sentence on the Spanish point');
  assert.equal((await speak('e1', 'ja/ni-de')).status, 404, 'a Spanish sentence on the Japanese point');
  assert.equal((await call('POST', '/api/speak', { text: 'free text' })).status, 404);
  assert.equal(calls.length, 0);
});

test('the audio route serves only a 32-hex clip name from the audio dir', async () => {
  const { call } = await start();
  for (const path of ['/api/audio/0123456789abcdef0123456789abcdef.mp3', '/api/audio/0123456789ABCDEF0123456789ABCDEF.mp3',
    '/api/audio/0123.mp3', '/api/audio/..%2Fdata.json', '/api/audio/../data.json', '/api/audio/0123456789abcdef0123456789abcdef.mp3.part']) {
    assert.equal((await call('GET', path)).status, 404, path);
  }
  assert.equal((await call('POST', '/api/audio/0123456789abcdef0123456789abcdef.mp3', {})).status, 404);
});

test('the key file stays where it is: Speak reads it and writes nothing beside it', async () => {
  const { speak } = await start();
  await speak('e1');
  assert.ok(!readFileSync(new URL('../lib/voice.js', import.meta.url), 'utf8').includes('Kern/elevenlabs.key'));
});

// Ticket G (old 54, 7a and G5): the Mandarin voice.
test('the Mandarin point speaks the characters in the zh voice and model, and falls back to the browser\'s zh-CN voice', async () => {
  assert.deepEqual([VOICES.zh, MODELS.zh], ['hkfHEbBvdQFNX4uWHqRF', 'eleven_v4'], 'G5: Stacy on eleven_v4 (Henri, 20261022)');
  const { speak, calls } = await start();
  const r = JSON.parse((await speak('z1', 'zh/bu-mei')).text);
  assert.equal(calls[0].url, `https://api.elevenlabs.io/v1/text-to-speech/${VOICES.zh}?output_format=mp3_44100_128`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { text: z1.zh, model_id: MODELS.zh, language_code: 'zh' });
  assert.deepEqual(r, { clip: clipName('zh', z1.zh), lang: 'zh-CN', text: z1.zh });
  const none = await start({ key: null });
  assert.deepEqual(JSON.parse((await none.speak('z1', 'zh/bu-mei')).text), { fallback: true, lang: 'zh-CN', text: z1.zh });
  assert.equal((await speak('z1')).status, 404, 'a Mandarin sentence on the Spanish point');
});

test('a model that refuses language_code gets none, and a clip made with another model is never reused', async () => {
  const was = MODELS.zh;
  const first = clipName('zh', z1.zh);
  MODELS.zh = 'eleven_multilingual_v2';
  try {
    assert.notEqual(clipName('zh', z1.zh), first);
    const { speak, calls } = await start();
    await speak('z1', 'zh/bu-mei');
    assert.deepEqual(JSON.parse(calls[0].init.body), { text: z1.zh, model_id: 'eleven_multilingual_v2' });
  } finally { MODELS.zh = was; }
});

test('the key is the student account\'s file in ~/claude-local, outside iCloud (~/claude) and the repo', () => {
  assert.equal(KEY_FILE, join(homedir(), 'claude-local', 'language-site', '.elevenlabs-key'));
  const repo = new URL('..', import.meta.url).pathname;
  for (const inside of [join(homedir(), 'claude') + '/', join(homedir(), 'Library', 'Mobile Documents') + '/', repo]) assert.ok(!KEY_FILE.startsWith(inside), inside);
});

// Ticket 106: a dialogue's second voice.
test('106: clipName keeps its old name for the default voice, and the second voice has its own', () => {
  assert.equal(clipName('es', 'Hola'), clipName('es', 'Hola', VOICES.es));
  assert.notEqual(clipName('es', 'Hola'), clipName('es', 'Hola', SECOND.es));
});

test('106: clip with second fetches the second voice; a language with none is asked, with no fetch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-second-')), keyFile = join(dir, 'key'), audioDir = join(dir, 'audio'), urls = [];
  writeFileSync(keyFile, `${KEY}\n`);
  const fetch = async url => { urls.push(url); return new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }); };
  const name = await clip('es', 'Hola, Lucía', { fetch, keyFile, audioDir, second: true });
  assert.equal(name, clipName('es', 'Hola, Lucía', SECOND.es));
  assert.equal(urls.length, 1);
  assert.ok(urls[0].includes(`/v1/text-to-speech/${SECOND.es}?`));
  await assert.rejects(clip('ja', 'こんにちは', { fetch, keyFile, audioDir, second: true }), e => e instanceof VoiceError && e.message === 'asked');
  assert.equal(urls.length, 1);
});

// Hosted (Vercel): the key comes from the environment and clips live in a Storage bucket as well as on the instance's disk.
test('hosted: a clip in the bucket costs no ElevenLabs call; a new one goes to the bucket too; the key can be handed in', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  const bucket = new Map(), puts = [];
  const remote = { get: async name => bucket.get(name) ?? null, put: async (name, bytes) => { puts.push(name); bucket.set(name, bytes); } };
  const calls = [];
  const fetch = async (url, init) => { calls.push(init.headers['xi-api-key']); return new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } }); };
  const name = await clip('es', 'Hola.', { fetch, key: KEY, keyFile: join(dir, 'none'), audioDir: join(dir, 'a'), remote });
  assert.deepEqual(calls, [KEY]);
  assert.deepEqual(puts, [`${name}.mp3`]);
  // a fresh instance: empty disk, the bucket has it
  const again = await clip('es', 'Hola.', { fetch, key: KEY, keyFile: join(dir, 'none'), audioDir: join(dir, 'b'), remote });
  assert.equal(again, name);
  assert.equal(calls.length, 1);
  assert.deepEqual(readFileSync(join(dir, 'b', `${name}.mp3`)), MP3);
});

test('hosted: a bucket that fails never fails the clip', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  const remote = { get: async () => { throw new Error('down'); }, put: async () => { throw new Error('down'); } };
  const fetch = async () => new Response(MP3, { headers: { 'content-type': 'audio/mpeg' } });
  const name = await clip('es', 'Adiós.', { fetch, key: KEY, keyFile: join(dir, 'none'), audioDir: join(dir, 'a'), remote });
  assert.equal(existsSync(join(dir, 'a', `${name}.mp3`)), true);
});
