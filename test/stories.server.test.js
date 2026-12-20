import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { practiceDays } from '../lib/calendar.js';

// Ticket 103: the Stories routes. Two small texts of our own in a temp folder; the repo's texts are never read.
const NOW = new Date('2026-11-09T09:00:00Z');
const qs = (a, b, c) => [{ q: 'Who?', options: ['Ana', 'Luis', 'Eva'], answer: a, line: 0 }, { q: 'Where?', options: ['Home', 'Park', 'Lake'], answer: b, line: 1 }, { q: 'When?', options: ['Now', 'Soon', 'Late'], answer: c, line: 1 }];
const story = { id: '01-uno', title: 'Uno', topic: 'sport', level: 'A2', kind: 'story', minutes: 2, lines: [{ es: 'Ana juega.', en: 'Ana plays.' }, { es: 'Está en casa.', en: 'She is home.' }], glosses: {}, questions: qs(0, 1, 2) };
const talk = { id: '02-dos', title: 'Dos', topic: 'weird', level: 'B1', kind: 'dialogue', minutes: 3, lines: [{ speaker: 'A', es: 'Hola.', en: 'Hi.' }, { speaker: 'B', es: 'Adiós.', en: 'Bye.' }], glosses: {}, scenario: { label: 'l', scene: 's', goal: 'g', register: 'casual' }, questions: qs(2, 2, 2) };
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ texts = [story, talk], broken = false, missing = false, log = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-stories-'));
  const file = join(dir, 'data.json'), textsDir = join(dir, 'texts');
  writeFileSync(file, JSON.stringify({ cards: [], log, sentences: [] }));
  if (!missing) {
    mkdirSync(join(textsDir, 'es'), { recursive: true });
    for (const t of texts) writeFileSync(join(textsDir, 'es', `${t.id}.json`), JSON.stringify(t));
    if (broken) writeFileSync(join(textsDir, 'es', '03-bad.json'), '{');
  }
  const server = createServer({ ...noPractice(), dataFile: file, textsDir, now: () => NOW, ask: async () => assert.fail('no model call'), log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body, origin = true) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...(origin && { origin: `http://127.0.0.1:${port}` }), ...(payload && { 'content-type': 'application/json' }) } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  return { file, get: p => call('GET', p), post: (p, b, o) => call('POST', p, b, o) };
}
const saved = f => JSON.parse(readFileSync(f, 'utf8'));

test('P1: the list has a row per text with read and next; done marks it read and moves next', async () => {
  const s = await start();
  let { status, body } = await s.get('/api/texts?lang=es');
  assert.equal(status, 200);
  assert.deepEqual(body.texts[0], { id: '01-uno', title: 'Uno', topic: 'sport', level: 'A2', kind: 'story', minutes: 2, read: false });
  assert.equal(body.next, '01-uno');
  assert.equal((await s.post('/api/texts/01-uno/done', { verdict: 'right', choices: [0, 1, 2] })).status, 200);
  ({ body } = await s.get('/api/texts'));
  assert.equal(body.texts[0].read, true);
  assert.equal(body.next, '02-dos');
  await s.post('/api/texts/02-dos/done', { verdict: 'hard', choices: [0, 0, 0] });
  assert.equal((await s.get('/api/texts')).body.next, null);
});

test('P1: a text comes without answer and line; glosses and scenario stay', async () => {
  const s = await start();
  const { status, body } = await s.get('/api/texts/02-dos');
  assert.equal(status, 200);
  assert.deepEqual(body.questions[0], { q: 'Who?', options: ['Ana', 'Luis', 'Eva'] });
  assert.deepEqual(body.glosses, {});
  assert.equal(body.scenario.label, 'l');
  assert.equal(body.lines[1].speaker, 'B');
});

test('P1: answer says right or wrong with the line and the right option, and writes nothing', async () => {
  const s = await start();
  const before = readFileSync(s.file, 'utf8');
  assert.deepEqual((await s.post('/api/texts/01-uno/answer', { question: 1, choice: 1 })).body, { right: true, line: 1, answer: 1 });
  assert.deepEqual((await s.post('/api/texts/01-uno/answer', { question: 0, choice: 2 })).body, { right: false, line: 0, answer: 0 });
  assert.equal(readFileSync(s.file, 'utf8'), before);
  for (const b of [{ question: 3, choice: 0 }, { question: 0, choice: 3 }, { question: '0', choice: 0 }, {}]) assert.equal((await s.post('/api/texts/01-uno/answer', b)).status, 400);
});

test('P1: done counts right from the choices and writes one entry', async () => {
  const s = await start();
  assert.equal((await s.post('/api/texts/01-uno/done', { verdict: 'easy', choices: [0, 1, 0] })).status, 200);
  assert.deepEqual(saved(s.file).log, [{ at: NOW.toISOString(), point: 'es/text', text: '01-uno', right: 2, verdict: 'easy' }]);
});

test('P1: done refuses a bad verdict or bad choices with 400 and writes nothing', async () => {
  const s = await start();
  for (const b of [{ verdict: 'meh', choices: [0, 0, 0] }, { verdict: 'easy' }, { verdict: 'easy', choices: [0, 0] }, { verdict: 'easy', choices: [0, 0, 3] }, { verdict: 'easy', choices: [0, 0, '1'] }])
    assert.equal((await s.post('/api/texts/01-uno/done', b)).status, 400);
  assert.deepEqual(saved(s.file).log, []);
});

test('P1: 404 for an unknown id and for lang=ja; a write without Origin is refused', async () => {
  const s = await start();
  assert.equal((await s.get('/api/texts/nope')).status, 404);
  assert.equal((await s.post('/api/texts/nope/done', { verdict: 'easy', choices: [0, 0, 0] })).status, 404);
  assert.equal((await s.get('/api/texts?lang=ja')).status, 404);
  assert.equal((await s.post('/api/texts/01-uno/done', { verdict: 'easy', choices: [0, 0, 0] }, false)).status, 403);
});

test('P1: a missing folder or one broken file is a 503 for Stories alone', async () => {
  for (const o of [{ missing: true }, { broken: true }]) {
    const s = await start(o);
    assert.equal((await s.get('/api/texts')).status, 503);
    assert.equal((await s.get('/api/texts/01-uno')).status, 503);
    assert.equal((await s.post('/api/texts/01-uno/done', { verdict: 'easy', choices: [0, 0, 0] })).status, 503);
    assert.equal((await s.get('/api/home')).status, 200);
  }
});

test('P5: /api/home carries the next text in the Spanish row, null when missing or all read', async () => {
  const s = await start();
  const es = body => body.rows.find(r => r.lang === 'es');
  assert.deepEqual(es((await s.get('/api/home')).body).texts, { next: { id: '01-uno', title: 'Uno', kind: 'story', minutes: 2 } });
  assert.equal(es((await (await start({ missing: true })).get('/api/home')).body).texts, null);
  const all = await start({ log: [story, talk].map(t => ({ at: NOW.toISOString(), point: 'es/text', text: t.id, right: 3, verdict: 'right' })) });
  assert.equal(es((await all.get('/api/home')).body).texts, null);
  assert.equal((await all.get('/api/lessons')).status, 200);
  assert.equal((await all.get('/api/chars/overview')).status, 200);
});

test('P2: the calendar counts an es/text entry', () => {
  const days = practiceDays({ log: [{ at: NOW.toISOString(), point: 'es/text', text: 'x', right: 3, verdict: 'right' }] }, NOW);
  assert.equal(days.at(-1).count, 1);
});
