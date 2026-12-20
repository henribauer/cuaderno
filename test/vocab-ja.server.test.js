import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { ModelError } from '../lib/claude.js';

const T0 = new Date('2026-10-18T09:00:00Z');
const JA = '?point=ja/ni-de';
const base = { en: 'x', source: 'Tatoeba', licence: 'CC BY 2.0 FR' };
const sentences = [
  { id: 'j1', usage: 'ni-destination', ja: '家に帰る', gapAt: [1, 2], form: 'に', accepted: ['ni', 'he'], ruby: '家【いえ】に帰【かえ】る', ...base },
  { id: 'j2', usage: 'de-place-action', ja: '学校で勉強する', gapAt: [2, 3], form: 'で', accepted: ['de'], ...base },   // kanji, no ruby
  { id: 'e1', usage: 'ser-identity', es: 'Yo soy la casa de Ana.', form: 'soy', ...base },
];
const open = [];
after(() => open.forEach(s => s.close()));

async function start(ask) {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  writeFileSync(file, JSON.stringify({ cards: [], log: [], sentences }));
  const server = createServer({ ...noPractice(), dataFile: file, ask, now: () => T0, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { file, get: p => call('GET', p), tap: (word, sentence = 'j1', q = JA) => call('POST', '/api/vocab' + q, { sentence, word }) };
}
const cards = file => JSON.parse(readFileSync(file, 'utf8')).cards;

test('J9: a tap on 帰る adds one card with word, reading and parts; a second tap is a 409', async () => {
  const calls = [];
  const { tap, file } = await start(async r => { calls.push(r); return { meaning: ' to return (home) ' }; });
  const r = await tap('帰る');
  assert.deepEqual([r.status, r.body], [200, { word: '帰る', reading: 'かえる', meaning: 'to return (home)' }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].user, /^<(word-[0-9a-f]{8})>\n<sentence>家___帰る<\/sentence>\n<word>帰る<\/word>\n<reading>かえる<\/reading>\n<\/\1>$/);
  assert.deepEqual(cards(file), [{ point: 'ja/vocab', word: '帰る', reading: 'かえる', parts: [{ t: '帰', rt: 'かえ' }, { t: 'る' }], meaning: 'to return (home)', sentence: 'j1', added: T0.toISOString(), state: null }]);
  const again = await tap('帰る');
  assert.deepEqual([again.status, again.body.error], [409, '“帰る” is already in your words.']);
  assert.equal(calls.length, 1);
  assert.equal(cards(file).length, 1);
});

test('refused before any model call: a word not in the sentence, the gapped particle, a long or odd word, an unknown sentence, a kanji without ruby', async () => {
  let n = 0;
  const { tap } = await start(async () => { n++; return { meaning: 'x' }; });
  for (const word of ['犬', 'に', '帰', '家に', '', 7, undefined, '帰'.repeat(21)]) assert.equal((await tap(word)).status, 400, String(word));
  assert.equal((await tap('帰る', 'nope')).status, 404);
  const noRuby = await tap('勉強', 'j2');
  assert.deepEqual([noRuby.status, noRuby.body.error], [400, 'No reading for this word.']);
  assert.equal(n, 0);
});

test('the review payload carries word groups, and none holds the gapped particle', async () => {
  const { get } = await start(async () => assert.fail('no model call'));
  const { ruby } = (await get('/api/review' + JA + '&x=1')).body.item;
  assert.deepEqual(ruby.before, [{ parts: [{ t: '家', rt: 'いえ' }], word: '家' }]);
  assert.deepEqual(ruby.after, [{ parts: [{ t: '帰', rt: 'かえ' }, { t: 'る' }], word: '帰る' }]);
});

test('a bad model answer is a 502 and the data file is unchanged', async () => {
  for (const reply of [{ meaning: '' }, { meaning: 'x', extra: 1 }, { meaning: 7 }, null, 'text', { meaning: 'x'.repeat(121) }]) {
    const { tap, file } = await start(async () => reply);
    const before = readFileSync(file, 'utf8');
    assert.equal((await tap('帰る')).status, 502, JSON.stringify(reply));
    assert.equal(readFileSync(file, 'utf8'), before);
  }
  const { tap, file } = await start(async () => { throw new ModelError('Claude took too long.'); });
  const before = readFileSync(file, 'utf8');
  const r = await tap('帰る');
  assert.deepEqual([r.status, /timeout/.test(r.body.error)], [502, true]);
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('Spanish taps still work, in their own deck', async () => {
  const { tap, file } = await start(async () => ({ meaning: 'house' }));
  const r = await tap('casa', 'e1', '');
  assert.deepEqual([r.status, r.body], [200, { word: 'casa', meaning: 'house' }]);
  assert.deepEqual(cards(file).map(c => c.point), ['es/vocab']);
  assert.equal((await tap('帰る')).status, 200);
  assert.deepEqual(cards(file).map(c => c.point), ['es/vocab', 'ja/vocab']);
});
