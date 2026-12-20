import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { ModelError } from '../lib/claude.js';
import { noPractice } from './helpers.js';

// Ticket 104: a tapped word in a text. Temp texts and data; `ask` is a stand-in that records calls.
const NOW = new Date('2026-11-09T09:00:00Z');
const qs = [0, 1, 2].map(a => ({ q: 'Q?', options: ['a', 'b', 'c'], answer: a, line: 0 }));
const story = { id: '01-uno', title: 'Uno', topic: 'sport', level: 'A2', kind: 'story', minutes: 2, lines: [{ es: 'Ana juega al fútbol.', en: 'Ana plays football.' }, { es: 'Está en casa.', en: 'She is home.' }], glosses: { fútbol: 'football (the game)' }, questions: qs };
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ data = { cards: [], log: [], sentences: [] }, reply = async () => ({ meaning: 'plays a game' }) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-textwords-'));
  const file = join(dir, 'data.json'), textsDir = join(dir, 'texts'), calls = [];
  writeFileSync(file, JSON.stringify(data));
  mkdirSync(join(textsDir, 'es'), { recursive: true });
  writeFileSync(join(textsDir, 'es', `${story.id}.json`), JSON.stringify(story));
  const ask = async r => { calls.push(r); return reply(r); };
  const server = createServer({ ...noPractice(), dataFile: file, textsDir, now: () => NOW, ask, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const post = (path, body) => new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { file, calls, tap: (line, word) => post('/api/texts/01-uno/word', { line, word }) };
}
const saved = f => JSON.parse(readFileSync(f, 'utf8'));

test('K1: a glossed word answers its gloss with no call and is saved', async () => {
  const s = await start();
  const r = await s.tap(0, 'Fútbol');
  assert.deepEqual(r, { status: 200, body: { word: 'fútbol', meaning: 'football (the game)', saved: true } });
  assert.equal(s.calls.length, 0);
});

test('K2 and K3: an unglossed word takes one call; the card and the line row have the right shape; a line is shared', async () => {
  const s = await start();
  const r = await s.tap(0, 'juega');
  assert.deepEqual(r.body, { word: 'juega', meaning: 'plays a game', saved: true });
  assert.equal(s.calls.length, 1);
  await s.tap(0, 'fútbol');
  const d = saved(s.file);
  assert.deepEqual(d.sentences, [{ id: 'text:01-uno#0', point: 'es/vocab', es: 'Ana juega al fútbol.', en: 'Ana plays football.', source: 'text' }]);
  assert.deepEqual(d.cards[0], { point: 'es/vocab', word: 'juega', meaning: 'plays a game', sentence: 'text:01-uno#0', added: NOW.toISOString(), state: null });
  assert.equal(d.cards.length, 2);
  assert.ok(d.cards.every(c => c.sentence === 'text:01-uno#0'));
});

test('K3/K4: a second tap of a word keeps one card, shows its meaning and makes no call', async () => {
  const s = await start();
  await s.tap(0, 'juega');
  const r = await s.tap(0, 'juega');
  assert.deepEqual(r.body, { word: 'juega', meaning: 'plays a game', saved: false });
  assert.equal(s.calls.length, 1);
  assert.equal(saved(s.file).cards.length, 1);
  assert.equal((await s.tap(0, 'fútbol')).body.saved, true);
  assert.equal((await s.tap(0, 'fútbol')).body.saved, false);
});

test('a word not in the line, or a bad line, gives 400 with no call', async () => {
  const s = await start();
  for (const [l, w] of [[0, 'casa'], [5, 'juega'], [-1, 'juega'], ['0', 'juega'], [0.5, 'juega'], [0, 7], [0, 'constructor']]) {
    assert.equal((await s.tap(l, w)).status, 400, `${l} ${w}`);
  }
  assert.equal(s.calls.length, 0);
});

test('a ModelError gives 502 and saves nothing', async () => {
  const s = await start({ reply: async () => { throw new ModelError('too long'); } });
  const r = await s.tap(0, 'juega');
  assert.equal(r.status, 502);
  assert.equal(typeof r.body.error, 'string');
  assert.deepEqual(saved(s.file), { cards: [], log: [], sentences: [] });
});

test('a flagged row is not reused: a fresh /<k> row takes the card', async () => {
  const flagged = { id: 'text:01-uno#0', point: 'es/vocab', es: 'Ana juega al fútbol.', en: 'Ana plays football.', source: 'text', flagged: true };   // the line's own es and en: only the flag stops the reuse (review 104)
  const s = await start({ data: { cards: [], log: [], sentences: [flagged] } });
  await s.tap(0, 'juega');
  await s.tap(0, 'fútbol');
  const d = saved(s.file);
  assert.deepEqual(d.sentences.map(x => x.id), ['text:01-uno#0', 'text:01-uno#0/1']);
  assert.ok(d.cards.every(c => c.sentence === 'text:01-uno#0/1'));
});

test('a row whose line has changed since is not reused: the new words take a fresh /<k> row (review 104)', async () => {
  const old = { id: 'text:01-uno#0', point: 'es/vocab', es: 'Luis come pan.', en: 'Luis eats bread.', source: 'text' };
  const s = await start({ data: { cards: [], log: [], sentences: [old] } });
  await s.tap(0, 'juega');
  const d = saved(s.file);
  assert.deepEqual(d.sentences[1], { id: 'text:01-uno#0/1', point: 'es/vocab', es: 'Ana juega al fútbol.', en: 'Ana plays football.', source: 'text' });
  assert.equal(d.cards[0].sentence, 'text:01-uno#0/1');
});
