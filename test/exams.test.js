import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { ModelError } from '../lib/claude.js';
import * as X from '../lib/exams.js';
import { practiceDays } from '../lib/calendar.js';
import { companion } from '../lib/streak.js';

// 20261206: the Exams tab. The repo's DELE A2 sets are content, read here as they ship; the data file is always a temp one.
const EXAMS = fileURLToPath(new URL('../exams/', import.meta.url));
const NOW = new Date('2026-12-06T10:00:00Z');
const set = id => JSON.parse(readFileSync(join(EXAMS, 'dele-a2', `${id}.json`), 'utf8'));
const errs = (o, id = o.id) => X.validate(o, id, 'dele-a2');
const has = (list, bit) => assert.ok(list.some(e => e.includes(bit)), `${bit} not in ${JSON.stringify(list)}`);

test('every shipped set is valid, and DELE A2 has a set for each of its ten parts', () => {
  const { sets, errors } = X.load(EXAMS);
  assert.deepEqual(errors, []);
  const parts = X.FORMATS['dele-a2'].sections.flatMap(s => s.parts.map(p => p.id));
  assert.equal(parts.length, 10);
  for (const p of parts) assert.ok(sets.some(s => s.exam === 'dele-a2' && s.part === p), p);
});

test('the validator holds a set to its part\'s official shape', () => {
  let o = set('lectura-1-01'); o.questions[0].options.push('d'); has(errs(o), 'three distinct');
  o = set('lectura-1-01'); o.questions.pop(); has(errs(o), 'has 5 questions');
  o = set('lectura-1-01'); o.texts[0].lines = o.texts[0].lines.slice(0, 3); has(errs(o), 'texts have 250 to 300');
  o = set('lectura-1-01'); o.questions[0].answer = 3; has(errs(o), 'answer must be 0, 1 or 2');
  o = set('lectura-1-01'); o.questions[0].line = 99; has(errs(o), 'the line that decides');
  o = set('lectura-1-01'); o.extra = 1; has(errs(o), 'unknown field extra');
  o = set('lectura-1-01'); has(errs(o, 'other'), 'is not the file name');
  o = set('lectura-1-01'); o.part = 'lectura-9'; has(errs(o), 'is not one of dele-a2');
  o = set('auditiva-1-01'); o.questions[0].options[0] = 'Pan'; has(errs(o), 'starts with its picture');
  o = set('auditiva-4-01'); o.questions[1].answer = o.questions[0].answer; has(errs(o), 'one message at most');
  o = set('auditiva-4-01'); o.choices.pop(); has(errs(o), 'choices must be 10');
  o = set('auditiva-3-01'); o.texts[0].lines[0].speaker = 'Eva'; has(errs(o), 'exactly two speakers');
  o = set('lectura-3-01'); o.questions.forEach(q => { q.answer = 0; q.line = 0; }); has(errs(o), 'every text answers');
  o = set('escrita-1-01'); o.tasks[0].model = 'Hola.'; has(errs(o), 'answers have 60 to 70');
  o = set('escrita-2-01'); o.tasks.pop(); has(errs(o), 'has 2 task(s)');
  assert.deepEqual(X.validate({}, 'x', 'dele-b1'), ['no format for dele-b1']);
});

const open = [];
after(() => open.forEach(s => s.close()));
async function start({ ask = async () => assert.fail('no model call'), data = { cards: [], log: [], sentences: [] } } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-exams-'));
  const file = join(dir, 'data.json');
  writeFileSync(file, JSON.stringify(data));
  let now = NOW;
  const server = createServer({ ...noPractice(), dataFile: file, now: () => now, ask, log: () => {}, speech: { keyFile: join(dir, 'none'), audioDir: join(dir, 'audio') } });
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
  return { file, saved: () => JSON.parse(readFileSync(file, 'utf8')), get: p => call('GET', p), post: (p, b) => call('POST', p, b), later: d => { now = new Date(now.getTime() + d); } };
}

test('the list names every exam and level; only DELE A2 is ready', async () => {
  const s = await start();
  const { status, body } = await s.get('/api/exams');
  assert.equal(status, 200);
  assert.deepEqual(body.exams.map(x => x.id), ['dele', 'jlpt', 'hsk']);
  assert.deepEqual(body.exams.flatMap(x => x.levels.filter(l => l.ready).map(l => l.id)), ['dele-a2']);
  assert.equal(body.exams[2].levels.length, 7);
  const a2 = body.exams[0].levels[1];
  assert.deepEqual(a2.sections.map(x => x.id), ['lectura', 'auditiva', 'escrita']);
  assert.equal(a2.sections[0].parts[0].sets[0].done, null);
});

test('a set leaves without answers; listening leaves without its lines until the transcript', async () => {
  const s = await start();
  const r = (await s.get('/api/exams/dele-a2/lectura-1-01')).body;
  assert.ok(r.questions.every(q => !('answer' in q) && !('line' in q)));
  assert.equal(typeof r.texts[0].lines[0].es, 'string');
  const a = (await s.get('/api/exams/dele-a2/auditiva-3-01')).body;
  assert.equal(typeof a.texts[0].lines, 'number');
  assert.deepEqual(a.choices, ['Laura', 'Daniel', 'Ninguno de los dos']);
  assert.equal((await s.get('/api/exams/dele-a2/auditiva-3-01/transcript')).body.texts[0].lines[0].speaker, 'Laura');
  assert.equal((await s.get('/api/exams/dele-a2/nope')).status, 404);
  assert.equal((await s.get('/api/exams/dele-b1/lectura-1-01')).status, 404);
});

test('an answer says right or not and quotes the deciding line; it writes nothing', async () => {
  const s = await start();
  const right = await s.post('/api/exams/dele-a2/lectura-1-01/answer', { question: 0, choice: 1 });
  assert.equal(right.body.right, true);
  assert.match(right.body.quote, /feria de turismo/);
  const match = await s.post('/api/exams/dele-a2/lectura-3-01/answer', { question: 0, choice: 1 });
  assert.deepEqual([match.body.right, match.body.answer, match.body.text], [false, 2, 2]);
  assert.equal((await s.post('/api/exams/dele-a2/lectura-1-01/answer', { question: 0, choice: 3 })).status, 400);
  assert.equal((await s.post('/api/exams/dele-a2/auditiva-4-01/answer', { question: 0, choice: 9 })).status, 200);
  assert.equal(s.saved().log.length, 0);
});

test('done scores the set, logs it, and missed questions come back through FSRS until recalled', async () => {
  const s = await start();
  const done = await s.post('/api/exams/dele-a2/lectura-1-01/done', { choices: [1, 0, 0, 0, 0] });   // 3 and 4 wrong
  assert.deepEqual(done.body, { right: 3, total: 5 });
  let d = s.saved();
  assert.deepEqual(d.log.map(e => [e.point, e.set, e.right]), [['exam/dele-a2', 'lectura-1-01', 3]]);
  assert.deepEqual(d.exam.cards.map(c => c.q), [3, 4]);
  assert.equal((await s.get('/api/exams')).body.exams[0].levels[1].sections[0].parts[0].sets[0].done.right, 3);
  s.later(15 * 60_000);
  assert.deepEqual((await s.get('/api/exams/due?exam=dele-a2')).body.due, [{ set: 'lectura-1-01', q: 3 }, { set: 'lectura-1-01', q: 4 }]);
  assert.equal((await s.post('/api/exams/dele-a2/lectura-1-01/recall', { question: 0, choice: 1 })).status, 404);   // not missed
  const r = await s.post('/api/exams/dele-a2/lectura-1-01/recall', { question: 3, choice: 1 });
  assert.equal(r.body.right, true);
  d = s.saved();
  assert.equal(d.log.at(-1).rating, 'good');
  assert.ok(new Date(d.exam.cards[0].state.due) > new Date(NOW.getTime() + 20 * 60_000));
  assert.deepEqual((await s.get('/api/exams/due?exam=dele-a2')).body.due, [{ set: 'lectura-1-01', q: 4 }]);
  assert.equal((await s.post('/api/exams/dele-a2/lectura-1-01/done', { choices: [1, 0] })).status, 400);
  assert.equal((await s.get('/api/exams/due?exam=nope')).status, 404);
});

test('a finished set counts as a practised day for the calendar and Bob', () => {
  const data = { cards: [], log: [{ at: NOW.toISOString(), point: 'exam/dele-a2', set: 'x', right: 2, total: 5 }], sentences: [] };
  assert.equal(practiceDays(data, NOW).at(-1).count, 1);
  assert.equal(companion(data, NOW, 'UTC').done, 1);
});

test('speak takes a line of a listening set only, never free text', async () => {
  const s = await start();
  assert.equal((await s.post('/api/exams/dele-a2/auditiva-2-01/speak', { text: 0, line: 5 })).status, 400);
  assert.equal((await s.post('/api/exams/dele-a2/auditiva-2-01/speak', { text: 'hola' })).status, 400);
  assert.equal((await s.post('/api/exams/dele-a2/lectura-1-01/speak', { text: 0, line: 0 })).status, 404);
  const r = await s.post('/api/exams/dele-a2/auditiva-2-01/speak', { text: 0, line: 0 });
  assert.equal(r.status, 200);
  assert.equal(r.body.fallback, true);   // no key in the test: the page shows the transcript
});

const good = { score: 2, criteria: Object.fromEntries(X.CRITERIA.map(c => [c, { score: 2, note: 'Fine.' }])), corrections: [{ wrong: 'llevo una tarta', right: 'voy a llevar una tarta', why: 'Future plan.' }, { wrong: 'not in the text', right: 'x', why: 'y' }], summary: 'Answer every step.' };
const answer = 'Hola Sara, felicidades. Voy a ir a la fiesta y llevo una tarta.';

test('writing: Claude\'s feedback is checked, a correction that quotes nothing is dropped, the self-check always comes', async () => {
  let asked = null;
  const s = await start({ ask: async req => { asked = req; return good; } });
  const r = await s.post('/api/exams/dele-a2/escrita-1-01/write', { task: 0, text: answer });
  assert.equal(r.status, 200);
  assert.equal(r.body.feedback.score, 2);
  assert.deepEqual(r.body.feedback.corrections.map(c => c.wrong), ['llevo una tarta']);
  assert.equal(r.body.self.words, 13);
  assert.match(r.body.self.model, /Sara/);
  assert.match(asked.user, /<<<ANSWER\nHola Sara/);
  assert.equal(s.saved().log.at(-1).score, 2);
});

test('writing without a working model: no feedback, the error, and the self-check', async () => {
  const s = await start({ ask: async () => { throw new ModelError('Add your own API key in Settings to use this.', true); } });
  const r = await s.post('/api/exams/dele-a2/escrita-2-01/write', { task: 1, text: answer });
  assert.equal(r.body.feedback, null);
  assert.match(r.body.error, /API key/);
  assert.equal(r.body.self.steps.length, 3);
  const bad = await start({ ask: async () => ({ ...good, score: 7 }) });
  assert.equal((await bad.post('/api/exams/dele-a2/escrita-1-01/write', { task: 0, text: answer })).body.feedback, null);
  assert.equal((await s.post('/api/exams/dele-a2/escrita-1-01/write', { task: 0, text: ' ' })).status, 400);
  assert.equal((await s.post('/api/exams/dele-a2/escrita-1-01/write', { task: 1, text: answer })).status, 400);
  assert.equal((await s.post('/api/exams/dele-a2/escrita-1-01/write', { task: 0, text: 'a'.repeat(1501) })).status, 413);
});
