// 20261206 Start today: Spanish's day as one run of steps, exam material first (GET /api/run), and the 'all' line that
// lets University's words and grammar each be one step.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { parse, wordsOf } from '../lib/university.js';

const T0 = new Date('2026-12-06T09:00:00');
const course = {
  course: 'Spanish', lang: 'es',
  exams: [{ id: 'written', name: 'Written', date: '2027-03-01', confirmed: false }],
  lines: [
    { id: 'v1', part: 'S1', title: 'V1', kind: 'vocab', from: 'p. 1', words: ['casa'] },
    { id: 'v2', part: 'S1', title: 'V2', kind: 'vocab', from: 'p. 2', words: ['perro', 'gato'] },
    { id: 'g1', part: 'S1', title: 'Verbs', kind: 'grammar', from: 'p. 3', lessons: [{ lesson: 11, usages: ['a'] }] },
  ],
};
const card = (w, list) => ({ point: 'es/vocab', word: w, meaning: w, sentence: `${list ?? 'vocab'}:${w}`, ...(list && { list }), added: T0.toISOString(), state: null });
const sentence = (w, list) => ({ id: `${list ?? 'vocab'}:${w}`, point: 'es/vocab', es: `La ${w} está aquí.`, en: w, source: list ?? 'tap' });
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ university = true, saved = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-')), file = join(dir, 'data.json'), universityDir = join(dir, 'university');
  const cls = ['casa', 'perro', 'gato'];
  writeFileSync(file, JSON.stringify({ cards: [...cls.map(w => card(w, 'class')), ...saved.map(w => card(w))], log: [], sentences: [...cls.map(w => sentence(w, 'class')), ...saved.map(w => sentence(w))] }));
  mkdirSync(universityDir); writeFileSync(join(universityDir, 'course.json'), JSON.stringify(course));
  const server = createServer({ ...noPractice(), universityDir, university, dataFile: file, now: () => T0, log: () => {}, ask: async () => assert.fail('no model') });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const { port } = server.address();
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { get: p => call('GET', p), post: (p, b) => call('POST', p, b), bytes: () => readFileSync(file, 'utf8') };
}

test('the run is University first, then the saved words, and writes nothing', async () => {
  const s = await start({ saved: ['mesa'] });
  const before = s.bytes();
  const r = await s.get('/api/run');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.steps, [
    { href: '/words.html?lang=es&line=all', label: 'University words' },
    { href: '/words.html?lang=es', label: 'Your words' },
  ]);   // no practice on this server: no grammar or sentence step
  assert.equal(s.bytes(), before);
});

test('without University (everyone but its owner, hosted) the run has no University step', async () => {
  const s = await start({ university: false, saved: ['mesa'] });
  assert.deepEqual((await s.get('/api/run')).body.steps.map(x => x.label), ['Your words']);
});

test("line 'all' is every vocab line at once in the word queue, under its own title", async () => {
  const s = await start();
  const q = await s.get('/api/words/queue?lang=es&line=all');
  assert.equal(q.status, 200);
  assert.equal(q.body.title, 'University words');
  assert.deepEqual(q.body.cards.map(c => c.word).sort(), ['casa', 'gato', 'perro']);
  assert.deepEqual([...wordsOf(parse(course), 'all')].sort(), ['casa', 'gato', 'perro']);
});

test("'uni/all' runs every grammar line that works as one session, and an empty one is no error", async () => {
  const s = await start();
  const r = await s.post('/api/lesson/start', { lesson: 'uni/all', mode: 'today' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { total: 0, mode: 'today', title: 'University grammar' });   // its one line's files are down here
});

test("a course line can't be called 'all'", () => {
  assert.throws(() => parse({ ...course, lines: [{ ...course.lines[0], id: 'all' }] }), /kept for every line/);
});

test('run.js and the Today page keep the site rules', () => {
  const file = n => readFileSync(new URL(`../web/${n}`, import.meta.url), 'utf8');
  for (const js of ['run.js', 'home.js']) assert.doesNotMatch(file(js), /innerHTML|outerHTML|insertAdjacentHTML|eval\(/, js);
  assert.match(file('run.js'), /sessionStorage/);   // the run stays in this tab
});

test('Today (20261206): University only for its owner, Characters on the Mandarin row, and one language picked on the page', async () => {
  const rows = (await (await start()).get('/api/home')).body.rows, es = rows.find(r => r.lang === 'es');
  assert.deepEqual(es.university, { due: 3, uses: 0, cards: 3 });   // the grammar line's files are down here
  assert.deepEqual(Object.keys(rows.find(r => r.lang === 'zh').chars), ['due']);
  assert.equal(rows.find(r => r.lang === 'ja').chars, undefined);
  const others = (await (await start({ university: false })).get('/api/home')).body.rows;
  assert.equal(others.find(r => r.lang === 'es').university, null);
  const file = n => readFileSync(new URL(`../web/${n}`, import.meta.url), 'utf8');
  assert.doesNotMatch(file('home.js'), /\/api\/run|weakest|calendar/);   // Start today, Weakest uses and the calendar left Today
  assert.match(file('home.js'), /localStorage\.(get|set)Item\(KEY/);
  assert.match(file('auth.js'), /'\/chars\.html': 'zh', '\/university\.html': 'es'/);
  assert.match(file('index.html'), /<div id="switch"><\/div>/);
});
