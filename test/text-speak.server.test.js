import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { VOICES, SECOND } from '../lib/voice.js';

// Ticket 105: a line's clip. Temp texts, data and speech stand-ins; the real key, audio folder and ElevenLabs are never touched.
const qs = [0, 1, 2].map(a => ({ q: 'Q?', options: ['a', 'b', 'c'], answer: a, line: 0 }));
const story = { id: '01-uno', title: 'Uno', topic: 'sport', level: 'A2', kind: 'story', minutes: 2, lines: [{ es: 'Ana juega al fútbol.', en: 'Ana plays football.' }, { es: 'Está en casa.', en: 'She is home.' }], glosses: {}, questions: qs };
const dialogue = { ...story, id: '02-dos', kind: 'dialogue', lines: [{ speaker: 'Lucía', es: 'Hola, Jonas.', en: 'Hi, Jonas.' }, { speaker: 'Jonas', es: 'Hola, Lucía.', en: 'Hi, Lucía.' }, { speaker: 'Lucía', es: '¿Qué tal?', en: 'How are you?' }],
  scenario: { label: 'Hola', scene: 'you meet Lucía', goal: 'say hello', register: 'casual' } };
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ key = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-textspeak-'));
  const file = join(dir, 'data.json'), textsDir = join(dir, 'texts'), keyFile = join(dir, 'key'), audioDir = join(dir, 'audio'), texts = [], voices = [];
  writeFileSync(file, JSON.stringify({ cards: [], log: [], sentences: [] }));
  mkdirSync(join(textsDir, 'es'), { recursive: true });
  writeFileSync(join(textsDir, 'es', `${story.id}.json`), JSON.stringify(story));
  writeFileSync(join(textsDir, 'es', `${dialogue.id}.json`), JSON.stringify(dialogue));
  if (key) writeFileSync(keyFile, 'sk_test_0123456789abcdefghij\n');
  const fetch = async (url, init) => { texts.push(JSON.parse(init.body).text); voices.push(url.split('/text-to-speech/')[1].split('?')[0]); return new Response(Buffer.from('ID3 fake'), { headers: { 'content-type': 'audio/mpeg' } }); };
  const server = createServer({ ...noPractice(), dataFile: file, textsDir, speech: { fetch, keyFile, audioDir }, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const speak = (body, id = '01-uno') => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: `/api/texts/${id}/speak`, method: 'POST', headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
  return { texts, voices, speak, port };
}

test('A1: a line answers its clip, and a second request is cached', async () => {
  const s = await start();
  const a = await s.speak({ line: 1 });
  assert.equal(a.status, 200);
  assert.match(a.body.clip, /^[0-9a-f]{32}$/);
  assert.deepEqual([a.body.lang, a.body.text], ['es-ES', 'Está en casa.']);
  assert.deepEqual((await s.speak({ line: 1 })).body, a.body);
  assert.deepEqual(s.texts, ['Está en casa.']);
});

test('a bad line is 400 with no fetch', async () => {
  const s = await start();
  for (const bad of [{ line: 2 }, { line: -1 }, { line: '0' }, { line: 0.5 }, {}]) assert.equal((await s.speak(bad)).status, 400);
  assert.deepEqual(s.texts, []);
});

test('a text in the body is ignored: the line is spoken', async () => {
  const s = await start();
  const r = await s.speak({ line: 0, text: 'anything else' });
  assert.equal(r.body.text, 'Ana juega al fútbol.');
  assert.deepEqual(s.texts, ['Ana juega al fútbol.']);
});

test('no key answers {fallback} with no fetch; the page plays nothing then, never the browser voice (Henri, 20261109)', async () => {
  const s = await start({ key: false });
  assert.deepEqual((await s.speak({ line: 0 })).body, { fallback: true, lang: 'es-ES', text: 'Ana juega al fútbol.' });
  assert.deepEqual(s.texts, []);
});

test('review 105: the silent unlock clip is served from the site itself, as the CSP asks (no data: media)', async () => {
  const s = await start();
  const r = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: s.port, path: '/silence.wav', headers: { host: `127.0.0.1:${s.port}` } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], csp: res.headers['content-security-policy'], bytes: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  assert.equal(r.status, 200);
  assert.equal(r.type, 'audio/wav');
  assert.equal(r.bytes.length, 44);
  assert.equal(r.bytes.subarray(0, 4).toString(), 'RIFF');
  assert.doesNotMatch(r.csp, /data:/);
});

test('106: a dialogue\'s first speaker has the first voice and the other the second; a story line the first', async () => {
  const s = await start();
  for (const line of [0, 1, 2]) assert.equal((await s.speak({ line }, '02-dos')).status, 200);
  await s.speak({ line: 0 });
  assert.deepEqual(s.voices, [VOICES.es, SECOND.es, VOICES.es, VOICES.es]);
});
