// Ticket 94: Mandarin word cards, saved from the dictionary with no model call. Temp files, the CC-CEDICT sample, a model that fails the test.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import * as W from '../lib/words.js';
import { senses } from '../lib/cedict.js';

const CEDICT = fileURLToPath(new URL('./fixtures/cedict.sample.u8', import.meta.url));
const T0 = new Date('2026-11-02T09:00:00Z');
const EMPTY = { cards: [], log: [], sentences: [] };
const dict = new Map(Object.entries({
  我: [{ pinyin: 'wo3', senses: ['I; me; my'] }],
  朋友: [{ pinyin: 'peng2 you5', senses: ['friend', 'CL:個|个[ge4],位[wei4]'] }],
  了: [{ pinyin: 'le5', senses: ['(completed action marker)', '(modal particle)'] }, { pinyin: 'liao3', senses: ['to finish', 'to understand', 'to know', 'to end'] }],
  好: [{ pinyin: 'hao3', senses: ['good', 'well', 'CL:個|个[ge4]', 'all right', 'very'] }, { pinyin: 'hao4', senses: ['to be fond of'] }],
  长: [{ pinyin: 'chang2', senses: [`${'long '.repeat(30)}x`, 'length'] }],
  喜欢: [{ pinyin: 'xi3 huan5', senses: ['to like'] }],
  是: [{ pinyin: 'shi4', senses: ['to be'] }],
  是的: [{ pinyin: 'shi4 de5', senses: ['yes'] }],
}));
const sentence = (id, zh, ruby, words, more) => ({ id, zh, ruby, words, en: 'An English line.', source: `https://tatoeba.org/en/sentences/show/${id}`, licence: 'CC BY 2.0 FR', ...more });
const FRIEND = sentence('tatoeba:1', '我有朋友。', '我【wǒ】有【yǒu】朋【péng】友【you】。', ['我', '有', '朋友', '。']);
const save = (data, s, word, { tokens = s.words, gapAt, now = T0, nth } = {}) => W.saveZh(data, { sentence: s, tokens, gapAt }, word, dict, now, nth);
const refusedWith = status => err => err.status === status;

test('Z1: a card with the word, the reading the sentence shows, its first senses and the sentence', () => {
  const out = save(EMPTY, FRIEND, '朋友');
  assert.deepEqual([out.word, out.reading, out.meaning, out.saved], ['朋友', 'péngyou', 'friend', true]);
  assert.deepEqual(out.data.cards, [{ point: 'zh/vocab', word: '朋友', reading: 'péngyou', meaning: 'friend', sentence: 'vocab:tatoeba:1', at: 2, added: T0.toISOString(), state: null }]);
  assert.deepEqual(EMPTY, { cards: [], log: [], sentences: [] }, 'never mutates');
});

test('Z1: the reading goes by the word\'s place, and picks that reading\'s senses: no CL line, at most 3, under the limit', () => {
  const s = sentence('t:2', '我了解了好。', '我【wǒ】了【liǎo】解【jiě】了【le】好【hǎo】。', ['我', '了解', '了', '好', '。']);
  assert.deepEqual([save(EMPTY, s, '了').reading, save(EMPTY, s, '了').meaning], ['le', '(completed action marker); (modal particle)']);
  assert.equal(save(EMPTY, s, '好').meaning, 'good; well; all right');
  assert.equal(senses(dict, '了', 'liǎo'), 'to finish; to understand; to know');
  const cut = senses(dict, '长', 'cháng');
  assert.ok(cut.length <= 120 && cut.endsWith('long…'), 'one sense too long is cut at a word');
  assert.equal(senses(dict, '喜欢', 'xǐhuān'), 'to like', 'a neutral tone in the entry still finds it');
  assert.equal(senses(dict, '好', 'hǎ'), 'good; well; all right', 'a reading no entry has takes the first');
  const variants = new Map([['个', [{ pinyin: 'ge4', senses: ['variant of 个[ge4]', 'individual'] }]], ['从', [{ pinyin: 'cong2', senses: ['variant of 從[cong2]'] }]]]);
  assert.equal(senses(variants, '个', 'gè'), 'individual');
  assert.equal(senses(variants, '从', 'cóng'), 'variant of 從[cong2]', 'nothing else to say');
  assert.equal(senses(dict, '没有的', 'x'), '', 'no entry, no meaning');
});

test('Z1: a word standing twice takes the reading of the place tapped; the blank doesn\'t count', () => {
  const s = sentence('t:8', '好了好。', '好【hǎo】了【le】好【hào】。', ['好', '了', '好', '。']);
  assert.equal(save(EMPTY, s, '好').reading, 'hǎo');
  assert.deepEqual([save(EMPTY, s, '好', { nth: 1 }).reading, save(EMPTY, s, '好', { nth: 1 }).meaning], ['hào', 'to be fond of']);
  assert.equal(save(EMPTY, s, '好', { nth: 1 }).data.cards[0].at, 2);
  assert.equal(save(EMPTY, s, '好', { gapAt: [0, 1] }).reading, 'hào', 'the first is blanked');
  for (const nth of [2, -1, 'x', 0.5]) assert.throws(() => save(EMPTY, s, '好', { nth }), refusedWith(400), String(nth));
});

test('Z1: the same word and reading is no second card; another reading is', () => {
  const one = save(EMPTY, FRIEND, '朋友');
  const again = save(one.data, FRIEND, '朋友');
  assert.equal(again.saved, false);
  assert.equal(again.data, one.data, 'nothing written');
  assert.equal(again.meaning, 'friend');
  const hao = sentence('t:3', '好', '好【hǎo】', ['好']), hao4 = sentence('t:4', '好', '好【hào】', ['好']);
  const both = save(save(EMPTY, hao, '好').data, hao4, '好');
  assert.deepEqual(both.data.cards.map(c => [c.reading, c.meaning]), [['hǎo', 'good; well; all right'], ['hào', 'to be fond of']]);
});

test('Z3: a pool sentence is copied under zh/vocab with its zh, en, ruby and words; a second word shares it', () => {
  const noWords = { ...FRIEND, words: undefined };
  const one = W.saveZh(EMPTY, { sentence: noWords, tokens: FRIEND.words }, '朋友', dict, T0);
  assert.deepEqual(one.data.sentences, [{ id: 'vocab:tatoeba:1', point: 'zh/vocab', zh: FRIEND.zh, en: FRIEND.en, ruby: FRIEND.ruby, words: ['我', '有', '朋友', '。'], source: FRIEND.source, licence: FRIEND.licence }]);
  const two = save(one.data, FRIEND, '我');
  assert.equal(two.data.sentences.length, 1);
  assert.equal(two.data.cards[1].sentence, 'vocab:tatoeba:1');
});

test('Z3: a sentence already in the data is used as it is, unless it is flagged', () => {
  const own = { ...FRIEND, point: 'zh/bu-mei', usage: 'u' };
  assert.equal(save({ ...EMPTY, sentences: [own] }, own, '我').data.cards[0].sentence, 'tatoeba:1');
  const flagged = { ...own, flagged: T0.toISOString() };
  const out = save({ ...EMPTY, sentences: [flagged] }, flagged, '我').data;
  assert.equal(out.cards[0].sentence, 'vocab:tatoeba:1');
  assert.equal(out.sentences.length, 2);
});

test('Z1: only a word the page shows: not the blank, not another text, not one the dictionary lacks', () => {
  const gapped = { tokens: ['我', '有', '朋友', '。'], gapAt: [1, 2] };
  assert.throws(() => save(EMPTY, FRIEND, '有', gapped), refusedWith(400));
  assert.equal(save(EMPTY, FRIEND, '我', gapped).saved, true);
  for (const word of ['它', '', 7, null, '。']) assert.throws(() => save(EMPTY, FRIEND, word), refusedWith(400), String(word));
  assert.throws(() => save(EMPTY, FRIEND, '有'), refusedWith(404), 'the dictionary here has no 有');
});

const upFirst = (data, lang = 'zh') => W.served(data, lang, T0)[0];

test('Z4: the card comes up in the Words tab, target-first, its word bare and the rest with pinyin; then English-first', () => {
  const { data } = save(EMPTY, FRIEND, '朋友');
  const c = upFirst(data);
  assert.deepEqual([c.lang, c.side, c.word, c.reading, c.gloss, c.isNew], ['zh', 'target', '朋友', 'péngyou', 'friend', true]);
  assert.deepEqual(c.sentence.parts, [{ t: '我', rt: 'wǒ' }, { t: '有', rt: 'yǒu' }, { t: '朋', rt: 'péng', own: true }, { t: '友', rt: 'you', own: true }, { t: '。' }]);
});

test('Z4: the English-first front says the first sense; one all in brackets keeps them', () => {
  assert.equal(W.gloss('(pronoun) this; these', '这'), 'this');
  assert.equal(W.gloss('(completed action marker); (modal particle)', '了'), '(completed action marker)');
});

test('Z4: 是 in 是的 is not the word 是, by its place; 是 standing alone is', () => {
  const s = sentence('t:5', '是的，他是我的朋友。', '是【shì】的【de】，他【tā】是【shì】我【wǒ】的【de】朋【péng】友【you】。', ['是的', '，', '他', '是', '我', '的', '朋友', '。']);
  const c = upFirst(save(EMPTY, s, '是').data);
  assert.deepEqual(c.sentence.parts.filter(p => p.own).map(p => p.t), ['是']);
  assert.equal(c.sentence.parts.findIndex(p => p.own), 4, 'the second 是');
});

test('Z4: a word standing twice with two readings: only the saved one is the word; twice with one reading, both are', () => {
  const local = new Map([...dict, ['还', [{ pinyin: 'hai2', senses: ['still'] }, { pinyin: 'huan2', senses: ['to return'] }]]]);
  const s = sentence('t:9', '你还没还我。', '你【nǐ】还【hái】没【méi】还【huán】我【wǒ】。', ['你', '还', '没', '还', '我', '。']);
  const { parts } = upFirst(W.saveZh(EMPTY, { sentence: s, tokens: s.words }, '还', local, T0, 1).data).sentence;
  assert.deepEqual(parts.slice(1, 4), [{ t: '还', rt: 'hái' }, { t: '没', rt: 'méi' }, { t: '还', rt: 'huán', own: true }]);
  const same = sentence('t:10', '好好。', '好【hǎo】好【hǎo】。', ['好', '好', '。']);
  assert.deepEqual(upFirst(save(EMPTY, same, '好').data).sentence.parts.map(p => !!p.own), [true, true, false]);
});

test('Z4: a word tapped beside a gap, where the gap\'s cut split the sentence\'s own word, is still found at that place', () => {
  const s = sentence('t:6', '所有人没有钱。', '所【suǒ】有【yǒu】人【rén】没【méi】有【yǒu】钱【qián】。', ['所有', '人', '没有', '钱', '。']);
  const local = new Map([...dict, ['有', [{ pinyin: 'you3', senses: ['to have'] }]]]);
  const { data, reading } = W.saveZh(EMPTY, { sentence: s, tokens: ['所有', '人', '没', '有', '钱', '。'], gapAt: [3, 4] }, '有', local, T0);
  assert.equal(reading, 'yǒu');
  const { parts } = upFirst(data).sentence;
  assert.deepEqual(parts.filter(p => p.own).map(p => p.t), ['有']);
  assert.equal(parts.findIndex(p => p.own), 4, 'the 有 of 没有, not of 所有');
});

test('Z4: the rest keeps the fade (a character held 21 days), and 不 shows as spoken while the card keeps its citation', () => {
  const s = sentence('t:7', '我不是朋友。', '我【wǒ】不【bù】是【shì】朋【péng】友【you】。', ['我', '不', '是', '朋友', '。']);
  const local = new Map([...dict, ['不', [{ pinyin: 'bu4', senses: ['not'] }]]]);
  const { data } = W.saveZh({ ...EMPTY, cards: [{ point: 'zh/char', char: '我', state: { stability: 30, due: '2027-01-01T00:00:00Z' } }] }, { sentence: s, tokens: s.words }, '不', local, T0);
  const c = upFirst(data);
  assert.equal(c.reading, 'bù');
  assert.deepEqual(c.sentence.parts.slice(0, 2), [{ t: '我', rt: 'wǒ', known: true }, { t: '不', rt: 'bú', own: true }]);
});

test('Z6: the voice reads the word as written and the sentence as written', () => {
  const { data } = save(EMPTY, FRIEND, '朋友');
  assert.deepEqual(W.spokenText(data, 0, 'word'), { lang: 'zh', text: '朋友' });
  assert.deepEqual(W.spokenText(data, 0, 'sentence'), { lang: 'zh', text: '我有朋友。' });
});

// ---- over HTTP --------------------------------------------------------------------------------------------------------------

const SLUG = '04-possession-existence', Q = '?lesson=zh/4';
const U = (id, words) => ({ id, name: `Name ${id}`, hint: `Hint ${id}?`, why: `Why ${id}.`, rule: `The rule of ${id}.`, words });
const base = { lesson: 4, usage: 'has-you', zh: FRIEND.zh, ruby: FRIEND.ruby, en: FRIEND.en, source: FRIEND.source, licence: FRIEND.licence };
const GAP = { ...base, id: 'tatoeba:1#gap', kind: 'gap', form: '有', gapAt: [1, 2] };
const TILES = { ...base, id: 'tatoeba:1#tiles', kind: 'tiles', words: ['我', '有', '朋友'] };
const FIX = { ...base, zh: '我是有朋友。', ruby: '我【wǒ】是【shì】有【yǒu】朋【péng】友【you】。', id: 'own:1#fix', kind: 'fix', right: { zh: FRIEND.zh, ruby: FRIEND.ruby }, rule: 'The rule of has-you.', source: `/grammar/zh/guide/${SLUG}`, licence: 'own text' };
const open = [];
after(() => open.forEach(s => s.close()));

async function start({ items = [GAP], data = EMPTY, cedict = CEDICT, pool } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  const dataFile = join(dir, 'data.json'), practiceDir = join(dir, 'practice'), practiceFile = join(dir, 'practice-es.json'), keyFile = join(dir, 'key'), readingFile = join(dir, 'reading-zh.json');
  writeFileSync(dataFile, JSON.stringify(data));
  mkdirSync(join(practiceDir, 'zh'), { recursive: true });
  mkdirSync(join(practiceDir, 'es'), { recursive: true });
  writeFileSync(join(practiceDir, 'zh', `${SLUG}.json`), JSON.stringify({ lesson: 4, type: 'other', usages: [U('has-you', ['有'])] }));
  writeFileSync(join(dir, 'practice-zh.json'), JSON.stringify({ items, seen: {} }));
  writeFileSync(keyFile, 'sk_test_0123456789abcdefghij\n');
  if (pool) writeFileSync(readingFile, JSON.stringify(pool));
  const spoken = [];
  const fetch = async (url, init) => { spoken.push(JSON.parse(init.body)); return new Response(Buffer.from('ID3 fake'), { headers: { 'content-type': 'audio/mpeg' } }); };
  const server = createServer({ ...noPractice(), dataFile, practiceDir, practiceFile, readingFile, cedict, gateFile: join(dir, 'gate.json'), now: () => T0, log: () => {},
    ask: async () => assert.fail('the model must not be called'), speech: { fetch, keyFile, audioDir: join(dir, 'audio') } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: encodeURI(path), method, headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, ...(payload && { 'content-type': 'application/json' }) } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t ? JSON.parse(t) : null })); });
    req.on('error', reject);
    req.end(payload);
  });
  const get = p => call('GET', p), post = (p, b) => call('POST', p, b);
  const begin = async () => { assert.equal((await post('/api/lesson/start', { lesson: 'zh/4', mode: 'first' })).status, 200); return (await get(`/api/lesson/item${Q}`)).body.item; };
  return { get, post, begin, spoken, read: () => JSON.parse(readFileSync(dataFile, 'utf8')) };
}

test('Z1, Z2: a word on a lesson\'s gap is saved with no model call; the blank is refused until answered, and the card is in the tab', async () => {
  const s = await start();
  const item = await s.begin();
  assert.equal((await s.post(`/api/lesson/word${Q}`, { item: item.id, word: '有' })).status, 400);
  const r = await s.post(`/api/lesson/word${Q}`, { item: item.id, word: '朋友' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { word: '朋友', reading: 'péngyou', meaning: 'friend', saved: true });
  assert.deepEqual(s.read().sentences.map(x => x.id), ['vocab:tatoeba:1']);
  assert.deepEqual((await s.post(`/api/lesson/word${Q}`, { item: item.id, word: '朋友' })).body, { word: '朋友', reading: 'péngyou', meaning: 'friend', saved: false });
  assert.equal(s.read().cards.length, 1);
  const { cards } = (await s.get('/api/words/queue?lang=zh')).body;
  assert.deepEqual(cards.map(c => [c.word, c.side]), [['朋友', 'target']]);
  const row = (await s.get('/api/home')).body.rows.find(x => x.lang === 'zh');
  assert.deepEqual(row.words, { due: 1 });
  assert.equal((await s.get('/api/words/overview')).body.langs.find(x => x.lang === 'zh').counts.new, 1);
});

test('Z1: nothing to tap on tiles or a fix until the answer; then the sentence shown, the fix\'s right one', async () => {
  const a = await start({ items: [TILES] });
  const t = await a.begin();
  assert.equal((await a.post(`/api/lesson/word${Q}`, { item: t.id, word: '朋友' })).status, 400);
  assert.equal((await a.post(`/api/lesson/answer${Q}`, { item: t.id, typed: '我有朋友' })).body.done, true);
  assert.equal((await a.post(`/api/lesson/word${Q}`, { item: t.id, word: '朋友' })).status, 200);
  const b = await start({ items: [FIX] });
  const f = await b.begin();
  assert.equal((await b.post(`/api/lesson/word${Q}`, { item: f.id, word: '我' })).status, 400);
  assert.equal((await b.post(`/api/lesson/answer${Q}`, { item: f.id, typed: 'wo3 you3 peng2 you5' })).body.done, true);
  assert.equal((await b.post(`/api/lesson/word${Q}`, { item: f.id, word: '我' })).status, 200);
  assert.equal(b.read().sentences[0].zh, FRIEND.zh);
});

test('Z1, Z3: a review\'s sentence is used as it is, its blank refused; a reading pile\'s is copied; an unknown one is a 404', async () => {
  const own = { ...FRIEND, point: 'zh/bu-mei', usage: 'bu-habit', gapAt: [1, 2], form: '有' };
  const s = await start({ data: { ...EMPTY, sentences: [own] }, pool: [{ ...FRIEND, id: 'tatoeba:9' }] });
  assert.equal((await s.post('/api/words/zh', { sentence: 'tatoeba:1', word: '有' })).status, 400);
  assert.equal((await s.post('/api/words/zh', { sentence: 'tatoeba:1', word: '朋友' })).body.saved, true);
  assert.equal(s.read().cards[0].sentence, 'tatoeba:1');
  assert.equal(s.read().sentences.length, 1);
  assert.equal((await s.post('/api/words/zh', { sentence: 'tatoeba:9', word: '我', pile: true })).body.saved, true);
  assert.deepEqual(s.read().sentences.map(x => x.id), ['tatoeba:1', 'vocab:tatoeba:9']);
  assert.equal((await s.post('/api/words/zh', { sentence: 'nope', word: '我' })).status, 404);
  assert.equal((await s.post('/api/words/zh', { sentence: 'tatoeba:9', word: '朋友' })).status, 404, 'a pile sentence is not a review\'s');
  assert.equal((await s.post('/api/words/zh', { sentence: 'nope', word: '我', pile: true })).status, 404);
});

test('Z1: the same Tatoeba sentence in a review and the pile: the pile\'s has no blank, and the card uses the review\'s sentence', async () => {
  const own = { ...FRIEND, point: 'zh/bu-mei', usage: 'bu-habit', gapAt: [0, 1], form: '我' };
  const s = await start({ data: { ...EMPTY, sentences: [own] }, pool: [FRIEND] });
  assert.equal((await s.post('/api/words/zh', { sentence: FRIEND.id, word: '我' })).status, 400, 'blank in the review');
  assert.equal((await s.post('/api/words/zh', { sentence: FRIEND.id, word: '我', pile: true })).body.saved, true, 'plain in the pile');
  assert.deepEqual([s.read().cards[0].sentence, s.read().sentences.length], [FRIEND.id, 1]);
});

test('Z1: a word standing twice on a lesson\'s item: the page says which', async () => {
  const twice = { ...base, zh: '好了好有。', ruby: '好【hǎo】了【le】好【hào】有【yǒu】。', id: 'tatoeba:2#gap', kind: 'gap', form: '有', gapAt: [3, 4] };
  const s = await start({ items: [twice] });
  const item = await s.begin();
  assert.equal((await s.post(`/api/lesson/word${Q}`, { item: item.id, word: '好', nth: 1 })).body.reading, 'hào');
});

test('Z5: without the dictionary a save refuses with a clear message and the lesson goes on; a word CC-CEDICT lacks has no entries', async () => {
  const s = await start({ cedict: join(tmpdir(), 'no-such-cedict.u8') });
  const item = await s.begin();
  const r = await s.post(`/api/lesson/word${Q}`, { item: item.id, word: '朋友' });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /dictionary file is missing/);
  assert.equal((await s.post('/api/words/zh', { sentence: 'x', word: '朋友' })).status, 503);
  assert.equal((await s.post('/api/words/zh', { sentence: 'x', word: '朋友', pile: true })).status, 503);
  assert.deepEqual(s.read(), EMPTY);
  assert.equal((await s.get(`/api/lesson/item${Q}`)).status, 200);
  assert.deepEqual((await (await start()).get('/api/lookup?point=zh/bu-mei&word=乜乜')).body.entries, []);
});

test('Z6: POST /api/words/speak reads the word through the zh voice', async () => {
  const s = await start();
  const item = await s.begin();
  await s.post(`/api/lesson/word${Q}`, { item: item.id, word: '朋友' });
  const r = await s.post('/api/words/speak', { card: 0, what: 'word' });
  assert.equal(r.status, 200);
  assert.equal(r.body.lang, 'zh-CN');
  assert.equal(r.body.text, '朋友');
  assert.equal(s.spoken[0].text, '朋友');
});
