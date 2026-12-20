import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { CHARS } from '../lib/chars.js';
import { review } from '../lib/fsrs.js';

// Ticket E (old 49, 52): the zh/char deck's routes. Temp data and stories files, the fixture dictionary, no model.
const CEDICT = fileURLToPath(new URL('./fixtures/cedict.sample.u8', import.meta.url));
const NOW = new Date(2026, 9, 21, 12);
const DAY = 86_400_000;
// Made-up card data in MMAH's shape; 们's definition is made up so that "plural marker" passes only with CEDICT.
const card = (char, rank, extra = {}) => ({ point: CHARS, char, rank, component: false, components: [], definition: 'x', pinyin: [], radical: char, state: null, ...extra });
const CARDS = [
  card('氵', 0, { component: true, definition: 'water', pinyin: ['shuǐ'] }),
  card('青', 1, { definition: 'blue, green', pinyin: ['qīng'] }),
  card('清', 2, { components: ['氵', '青'], definition: 'clean, pure', pinyin: ['qīng'], etymology: { type: 'pictophonetic', phonetic: '青', semantic: '氵', hint: 'water' } }),
  card('们', 3, { definition: 'people of a kind', pinyin: ['men'] }),
];
const STORY = 'Water so clear you see the green stones under it.';
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ cards = CARDS, cedict = CEDICT, now = NOW } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  const file = join(dir, 'data.json'), storiesFile = join(dir, 'stories.json');
  writeFileSync(file, JSON.stringify({ cards, log: [], sentences: [] }));
  writeFileSync(storiesFile, JSON.stringify({ 清: STORY }));
  const server = createServer({ ...noPractice(), dataFile: file, cedict, storiesFile, now: () => now, ask: async () => assert.fail('the model must not be called'), log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: encodeURI(path), method, headers: {
      host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
    res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  const page = path => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve(t)); }).on('error', reject);
  });
  return { file, page, port, get: p => call('GET', p), post: (p, b) => call('POST', p, b) };
}
const read = file => JSON.parse(readFileSync(file, 'utf8'));

test('E1, E2: today counts due and open new cards; review serves the current card without its answer, and keeps it on reload', async () => {
  const { get } = await start();
  assert.deepEqual((await get('/api/chars/today')).body, { due: 0, fresh: 3 }, '清 waits for 氵 and 青');
  const { body } = await get('/api/chars/review');
  assert.deepEqual(body, { item: { point: CHARS, char: '氵', prompt: 'meaning', component: true, testOut: true } });
  assert.deepEqual((await get('/api/chars/review')).body, body);
  const empty = await start({ cards: [] });
  assert.deepEqual((await empty.get('/api/chars/today')).body, { due: 0, fresh: 0 });
  assert.deepEqual((await empty.get('/api/chars/review')).body, { item: null });
});

test('E3: the meaning is graded in memory, the reading rates and saves; shakes and stale answers change nothing', async () => {
  const { get, post, file } = await start({ cards: [CARDS[1]] });
  await get('/api/chars/review');
  const before = readFileSync(file, 'utf8');
  assert.deepEqual(await post('/api/chars/answer', { char: '青', prompt: 'meaning', typed: '' }), { status: 400, body: { error: 'Type an answer first.' } });
  assert.deepEqual(await post('/api/chars/answer', { char: '青', prompt: 'meaning' }), { status: 400, body: { error: 'Type an answer first.' } });
  assert.deepEqual(await post('/api/chars/answer', { char: '青', prompt: 'reading', typed: 'qing1' }), { status: 409, body: { error: 'Load the next card first.' } });
  assert.deepEqual(await post('/api/chars/answer', { char: '清', prompt: 'meaning', typed: 'green' }), { status: 409, body: { error: 'Load the next card first.' } });
  const meaning = await post('/api/chars/answer', { char: '青', prompt: 'meaning', typed: 'green' });
  assert.deepEqual(meaning, { status: 200, body: { prompt: 'meaning', verdict: 'correct', reason: '青 means blue, green.', done: false } });
  assert.equal(readFileSync(file, 'utf8'), before, 'nothing written before the card is rated');
  assert.equal((await get('/api/chars/review')).body.item.prompt, 'reading');
  assert.equal((await post('/api/chars/answer', { char: '青', prompt: 'reading', typed: 'qing' })).status, 400);
  const reading = await post('/api/chars/answer', { char: '青', prompt: 'reading', typed: 'qing1' });
  assert.equal(reading.status, 200);
  assert.equal(reading.body.done, true);
  assert.equal(reading.body.rating, 'easy');
  const saved = read(file);
  assert.equal(saved.cards[0].state.state, 'review');
  assert.deepEqual(saved.log.map(e => [e.char, e.rating]), [['青', 'easy']]);
  assert.deepEqual((await get('/api/chars/review')).body, { item: null });
  assert.deepEqual(await post('/api/chars/answer', { char: '青', prompt: 'meaning', typed: 'green' }), { status: 409, body: { error: 'Load the next card first.' } });
});

test('E3: a failed test-out hands back the lesson, never the hint', async () => {
  const cards = CARDS.map(c => (c.char === '氵' || c.char === '青' ? { ...c, state: { ...review(null, 'easy', NOW), due: new Date(+NOW + 8 * DAY).toISOString() } } : c));
  const { get, post } = await start({ cards });
  assert.equal((await get('/api/chars/review')).body.item.char, '清');
  await post('/api/chars/answer', { char: '清', prompt: 'meaning', typed: 'water' });
  const { body } = await post('/api/chars/answer', { char: '清', prompt: 'reading', typed: 'qing1' });
  assert.equal(body.rating, 'again');
  assert.deepEqual(body.lesson.components, [{ char: '氵', definition: 'water' }, { char: '青', definition: 'blue, green' }]);
  assert.deepEqual(body.lesson.etymology, { type: 'pictophonetic', semantic: '氵', phonetic: '青' });
});

test('E3: CC-CEDICT widens the answers when the file is there; without it MMAH alone grades, no 503', async () => {
  const only = [CARDS[3]];
  const meaning = async cedict => {
    const { get, post } = await start({ cards: only, cedict });
    await get('/api/chars/review');
    return post('/api/chars/answer', { char: '们', prompt: 'meaning', typed: 'plural marker' });
  };
  assert.equal((await meaning(CEDICT)).body.verdict, 'correct');
  const missing = await meaning(join(tmpdir(), 'no-such-cedict.u8'));
  assert.equal(missing.status, 200);
  assert.equal(missing.body.verdict, 'wrong');
});

test('E9, E10: a story opens only once its card is answered, each open is logged; Henri\'s own replaces the written one', async () => {
  const { get, post, file } = await start();
  await get('/api/chars/review');   // current: 氵, still to answer
  assert.deepEqual(await post('/api/chars/story/open', { char: '氵' }), { status: 409, body: { error: 'Answer the card first.' } });
  assert.deepEqual(await post('/api/chars/story', { char: '氵', text: 'mine' }), { status: 409, body: { error: 'Answer the card first.' } });
  assert.deepEqual(await post('/api/chars/story/open', { char: '水' }), { status: 404, body: { error: 'Unknown character.' } });
  assert.deepEqual(await post('/api/chars/story/open', { char: ['清'] }), { status: 404, body: { error: 'Unknown character.' } });
  assert.deepEqual(await post('/api/chars/story/open', { char: '清' }), { status: 200, body: { char: '清', story: STORY, own: false } });
  assert.deepEqual(await post('/api/chars/story/open', { char: '青' }), { status: 200, body: { char: '青', story: null, own: false } });
  assert.deepEqual(read(file).log.map(e => ({ ...e, at: undefined })), [{ at: undefined, point: CHARS, char: '清', story: 'opened' }, { at: undefined, point: CHARS, char: '青', story: 'opened' }]);
  assert.deepEqual(await post('/api/chars/story', { char: '清', text: ' My own story. ' }), { status: 200, body: { char: '清', story: 'My own story.', own: true } });
  assert.equal(read(file).cards.find(c => c.char === '清').story, 'My own story.');
  assert.equal((await post('/api/chars/story/open', { char: '清' })).body.story, 'My own story.');
  assert.deepEqual(await post('/api/chars/story', { char: '清', text: '' }), { status: 200, body: { char: '清', story: STORY, own: false } });
  assert.equal((await post('/api/chars/story', { char: '清', text: 'x'.repeat(501) })).status, 400);
  assert.equal((await post('/api/chars/story', { char: '清' })).status, 400);
  assert.equal((await get('/api/chars/today')).body.fresh, 3, 'story opens take no new-card slot');
});

test('E4: every page names the Characters tab, current on its own page; the grammar page too', async () => {
  const navOf = text => text.match(/<nav aria-label="Sections">.*?<\/nav>/s)[0];
  for (const page of ['index.html', 'lessons.html', 'chat.html', 'review.html', 'chars.html', 'practice.html']) {
    const nav = navOf(readFileSync(fileURLToPath(new URL(`../web/${page}`, import.meta.url)), 'utf8'));
    assert.match(nav, /<a href="\/chars\.html"( aria-current="page")?>Characters<\/a>/, page);
    assert.equal(/href="\/chars\.html" aria-current="page"/.test(nav), page === 'chars.html', page);
  }
  const { page } = await start();
  assert.match(navOf(await page('/grammar/zh/bu-mei')), /<a href="\/chars\.html">Characters<\/a>/);
});

test('E9: a story open reads the data only once its body is in, so a story saved meanwhile survives', async () => {
  const { get, post, file, port } = await start();
  await get('/api/chars/review');
  const body = JSON.stringify({ char: '清' });
  const slow = new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/chars/story/open', method: 'POST', headers: {
      host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } },
    res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve(JSON.parse(t))); });
    req.on('error', reject);
    req.write(body.slice(0, 5));
    setTimeout(async () => { await post('/api/chars/story', { char: '青', text: 'Mine.' }); req.end(body.slice(5)); }, 50);
  });
  assert.equal((await slow).story, STORY);
  const saved = read(file);
  assert.equal(saved.cards.find(c => c.char === '青').story, 'Mine.', 'the save in between is kept');
  assert.equal(saved.log.length, 1);
});
