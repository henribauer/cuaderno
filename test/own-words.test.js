// Your own words (20261206): a word typed in becomes a card in the Words deck, with or without a sentence; Fill in suggests and
// saves nothing. Temp files only, a stand-in model, a tiny dictionary.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { ModelError } from '../lib/claude.js';
import { Refusal } from '../lib/refusal.js';
import { addOwn, fill } from '../lib/own-words.js';
import * as W from '../lib/words.js';
import { noPractice } from './helpers.js';

const T0 = new Date('2026-12-06T09:00:00');
const EMPTY = { cards: [], log: [], sentences: [] };
const dict = new Map(Object.entries({
  地铁: [{ pinyin: 'di4 tie3', senses: ['subway', 'metro'] }],
  喜欢: [{ pinyin: 'xi3 huan5', senses: ['to like'] }],
}));
const refused = status => err => err instanceof Refusal && err.status === status;

test('a Spanish word with a sentence becomes a card and a sentence row of its own, served target-first with the word marked', () => {
  const out = addOwn(EMPTY, { lang: 'es', word: '  Madrugar ', meaning: 'to get up early', sentence: 'Mañana tengo que madrugar.', en: 'Tomorrow I have to get up early.', note: 'heard at work' }, T0);
  assert.equal(out.word, 'madrugar');
  const [card] = out.data.cards, [row] = out.data.sentences;
  assert.deepEqual(card, { point: 'es/vocab', word: 'madrugar', meaning: 'to get up early', note: 'heard at work', sentence: row.id, own: true, added: T0.toISOString(), state: null });
  assert.match(row.id, /^own:[0-9a-f-]{36}$/);
  assert.deepEqual({ ...row, id: undefined }, { id: undefined, point: 'es/vocab', es: 'Mañana tengo que madrugar.', en: 'Tomorrow I have to get up early.', source: 'own' });
  assert.deepEqual(EMPTY.cards, [], 'never mutates');
  const [shown] = W.served(out.data, 'es', T0);
  assert.equal(shown.side, 'target');
  assert.equal(shown.note, 'heard at work');
  assert.deepEqual(shown.sentence.parts, [{ t: 'Mañana tengo que ' }, { t: 'madrugar', own: true }, { t: '.' }]);
});

test('a word with no sentence is served and rated, both sides, with no sentence on the card', () => {
  const { data } = addOwn(EMPTY, { lang: 'es', word: 'la grúa', meaning: 'the tow truck' }, T0);
  assert.equal(data.sentences.length, 0);
  assert.equal(data.cards[0].sentence, undefined);
  const [shown] = W.served(data, 'es', T0);
  assert.equal(shown.sentence, null);
  const rated = W.rate(data, { card: 0, side: 'target', reps: 0, rating: 'good' }, T0);
  assert.equal(rated.data.cards[0].targetState.reps, 1);
  const next = new Date('2026-12-07T09:00:00');
  assert.equal(W.served(rated.data, 'es', next)[0].side, 'english');
  const es = W.overview(rated.data, T0).langs.find(l => l.lang === 'es');
  assert.deepEqual(es.words.map(w => [w.word, w.own, w.sentence]), [['la grúa', true, '']]);
});

test('your own new words come before the older backlog of new words', () => {
  const backlog = { cards: [{ point: 'es/vocab', word: 'viejo', meaning: 'old', sentence: 's1', added: '2026-11-01T00:00:00.000Z', state: null }], log: [], sentences: [{ id: 's1', point: 'es/vocab', es: 'Es viejo.', en: 'He is old.' }] };
  const { data } = addOwn(backlog, { lang: 'es', word: 'nuevo', meaning: 'new' }, T0);
  assert.deepEqual(W.queue(data, 'es', T0).map(u => u.card.word), ['nuevo', 'viejo']);
});

test('Japanese: kana reading required for kanji, taken from the word when it is all kana; the word is marked in a plain sentence', () => {
  assert.throws(() => addOwn(EMPTY, { lang: 'ja', word: '駅', meaning: 'station' }, T0), refused(400));
  assert.throws(() => addOwn(EMPTY, { lang: 'ja', word: '駅', reading: 'eki', meaning: 'station' }, T0), refused(400));
  assert.throws(() => addOwn(EMPTY, { lang: 'ja', word: 'すし', reading: 'すしや', meaning: 'sushi' }, T0), refused(400));
  const kana = addOwn(EMPTY, { lang: 'ja', word: 'すし', meaning: 'sushi' }, T0);
  assert.equal(kana.data.cards[0].reading, 'すし');
  const { data } = addOwn(EMPTY, { lang: 'ja', word: '駅', reading: 'えき', meaning: 'station', sentence: '駅はどこですか。', en: 'Where is the station?' }, T0);
  assert.equal(data.cards[0].reading, 'えき');
  const [shown] = W.served(data, 'ja', T0);
  assert.deepEqual(shown.sentence.parts, [{ t: '駅', own: true }, { t: 'はどこですか。' }]);
  assert.throws(() => addOwn(data, { lang: 'ja', word: '駅', reading: 'えき', meaning: 'again' }, T0), refused(409));
});

test('Mandarin: pinyin typed with numbers is kept with tone marks; none takes the dictionary\'s; the same word read alike is one card', () => {
  const typed = addOwn(EMPTY, { lang: 'zh', word: '地铁', reading: 'di4 tie3', meaning: 'subway' }, T0);
  assert.equal(typed.data.cards[0].reading, 'dìtiě');
  const fromDict = addOwn(EMPTY, { lang: 'zh', word: '喜欢', meaning: 'to like' }, T0, dict);
  assert.equal(fromDict.data.cards[0].reading, 'xǐhuan');
  assert.throws(() => addOwn(fromDict.data, { lang: 'zh', word: '喜欢', reading: 'xi3huan5', meaning: 'to like' }, T0), refused(409));
  assert.throws(() => addOwn(EMPTY, { lang: 'zh', word: '地铁', meaning: 'subway' }, T0), refused(400), 'no pinyin and no dictionary');
  assert.throws(() => addOwn(EMPTY, { lang: 'zh', word: 'ditie', reading: 'di4tie3', meaning: 'subway' }, T0), refused(400), 'characters only');
  assert.throws(() => addOwn(EMPTY, { lang: 'zh', word: '地铁', reading: 'hello', meaning: 'subway' }, T0), refused(400));
});

test('bad input is refused before anything is written', () => {
  for (const body of [
    { lang: 'fr', word: 'x', meaning: 'x' }, { lang: '__proto__', word: 'x', meaning: 'x' }, { word: 'x', meaning: 'x' },
    { lang: 'es', word: '', meaning: 'x' }, { lang: 'es', word: 'a'.repeat(41), meaning: 'x' }, { lang: 'es', word: 'a\nb', meaning: 'x' },
    { lang: 'es', word: 'casa' }, { lang: 'es', word: 'casa', meaning: 'm'.repeat(121) },
    { lang: 'es', word: 'casa', meaning: 'house', sentence: 's'.repeat(201) }, { lang: 'es', word: 'casa', meaning: 'house', en: 'only English' },
    { lang: 'es', word: 'casa', meaning: 'house', note: 42 },
  ]) assert.throws(() => addOwn(EMPTY, body, T0), refused(400), JSON.stringify(body).slice(0, 60));
  const had = addOwn(EMPTY, { lang: 'es', word: 'casa', meaning: 'house' }, T0).data;
  assert.throws(() => addOwn(had, { lang: 'es', word: 'Casa', meaning: 'home' }, T0), refused(409));
});

test('Fill in: Mandarin from the dictionary with no call; Spanish and Japanese from one checked call', async () => {
  const never = async () => assert.fail('no model call for Mandarin');
  assert.deepEqual(await fill({ lang: 'zh', word: '地铁' }, { ask: never, dict }), { reading: 'dìtiě', meaning: 'subway; metro' });
  await assert.rejects(fill({ lang: 'zh', word: '电脑' }, { ask: never, dict }), refused(404));
  await assert.rejects(fill({ lang: 'zh', word: '电脑' }, { ask: never, dict: null }), refused(503));

  const seen = [];
  const answer = reply => async req => { seen.push(req); return reply; };
  const es = await fill({ lang: 'es', word: 'Madrugar' }, { ask: answer({ meaning: 'to get up early', reading: '', sentence: 'Odio madrugar.', en: 'I hate getting up early.' }) });
  assert.deepEqual(es, { meaning: 'to get up early', sentence: 'Odio madrugar.', en: 'I hate getting up early.' });
  assert.match(seen[0].user, /^<word-[0-9a-f]{8}>madrugar<\/word-[0-9a-f]{8}>$/);
  assert.match(seen[0].system, /Spanish/);
  const ja = await fill({ lang: 'ja', word: '駅' }, { ask: answer({ meaning: 'station', reading: 'えき', sentence: '駅まで歩きます。', en: 'I walk to the station.' }) });
  assert.equal(ja.reading, 'えき');

  for (const bad of [
    null, 'text', { meaning: 'x', reading: '', sentence: 'Odio madrugar.' },
    { meaning: 'x', reading: '', sentence: 'Odio levantarme.', en: 'x' },   // the word isn't in it
    { meaning: '', reading: '', sentence: 'Odio madrugar.', en: 'x' },
    { meaning: 'x', reading: '', sentence: 'Odio madrugar.', en: 'x', extra: 1 },
  ]) await assert.rejects(fill({ lang: 'es', word: 'madrugar' }, { ask: answer(bad) }), refused(502), JSON.stringify(bad));
  await assert.rejects(fill({ lang: 'ja', word: '駅' }, { ask: answer({ meaning: 'station', reading: 'eki', sentence: '駅です。', en: 'x' }) }), refused(502));
  const noKey = async () => { throw new ModelError('This needs your own Anthropic API key. Add it in Settings.', true); };
  await assert.rejects(fill({ lang: 'es', word: 'casa' }, { ask: noKey }), err => err.status === 502 && /Settings/.test(err.message));
});

/* ---------- over HTTP ---------- */
const open = [];
after(() => open.forEach(s => s.close()));
async function start(ask = async () => assert.fail('the model must not be called')) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-own-')), file = join(dir, 'data.json'), cedict = join(dir, 'cedict.u8');
  writeFileSync(file, JSON.stringify(EMPTY));
  writeFileSync(cedict, '地鐵 地铁 [di4 tie3] /subway/metro/\n');
  const server = createServer({ ...noPractice(), dataFile: file, ask, cedict, now: () => T0, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const { port } = server.address();
  const call = (method, path, body, origin = `http://127.0.0.1:${port}`) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...(origin && { origin }), ...(payload && { 'content-type': 'application/json' }) } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { call, read: () => JSON.parse(readFileSync(file, 'utf8')) };
}

test('POST /api/words/add saves the card and the queue serves it; a repeat is 409 and writes nothing; no Origin, no write', async () => {
  const { call, read } = await start();
  const r = await call('POST', '/api/words/add', { lang: 'zh', word: '地铁', meaning: 'subway', sentence: '我坐地铁。' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { card: 0, word: '地铁', reading: 'dìtiě' }, 'the pinyin came from the dictionary');
  const saved = read();
  assert.equal(saved.cards.length, 1);
  assert.equal(saved.sentences[0].source, 'own');
  const q = await call('GET', '/api/words/queue?lang=zh');
  assert.deepEqual(q.body.cards[0].sentence.parts, [{ t: '我坐' }, { t: '地铁', own: true }, { t: '。' }]);
  assert.equal((await call('POST', '/api/words/add', { lang: 'zh', word: '地铁', meaning: 'metro' })).status, 409);
  assert.equal((await call('POST', '/api/words/add', { lang: 'es', word: 'casa', meaning: 'house' }, null)).status, 403);
  assert.deepEqual(read(), saved);
});

test('POST /api/words/fill answers suggestions and writes nothing', async () => {
  const { call, read } = await start(async () => ({ meaning: 'house', reading: '', sentence: 'Mi casa es pequeña.', en: 'My house is small.' }));
  const zh = await call('POST', '/api/words/fill', { lang: 'zh', word: '地铁' });
  assert.deepEqual(zh.body, { reading: 'dìtiě', meaning: 'subway; metro' });
  const es = await call('POST', '/api/words/fill', { lang: 'es', word: 'casa' });
  assert.deepEqual(es.body, { meaning: 'house', sentence: 'Mi casa es pequeña.', en: 'My house is small.' });
  assert.deepEqual(read(), EMPTY);
});
