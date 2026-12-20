import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedChars } from '../scripts/seed.js';
import { CHARS } from '../lib/chars.js';
import { save } from '../lib/store.js';

// Made-up entries in MMAH's dictionary.txt shape (one JSON object a line); no MMAH data in the repo.
const MMAH = [
  { character: '我', definition: 'I, me', pinyin: ['wǒ'], decomposition: '⿰扌戈', radical: '戈' },
  { character: '扌', definition: 'hand', pinyin: ['shǒu'], decomposition: '？', radical: '扌' },
  { character: '戈', definition: 'spear', pinyin: ['gē'], decomposition: '？', radical: '戈' },
  { character: '清', definition: 'clean', pinyin: ['qīng'], decomposition: '⿰氵青', radical: '氵', etymology: { type: 'pictophonetic', phonetic: '青', semantic: '氵', hint: 'water' } },
  { character: '氵', definition: 'water', pinyin: ['shuǐ'], decomposition: '⿱？？', radical: '氵' },
  { character: '青', definition: 'blue, green', pinyin: ['qīng'], decomposition: '⿱龶月', radical: '青' },
  { character: '龶', pinyin: [], decomposition: '？', radical: '龶' },   // no definition: no card, counted as unnamed
  { character: '月', definition: 'moon', pinyin: ['yuè'], decomposition: '？', radical: '月' },
  { character: '不', definition: 'no, not', pinyin: ['bù'], decomposition: '⿱一？', radical: '一' },
  { character: '一', definition: 'one', pinyin: ['yī'], decomposition: '？', radical: '一' },
  { character: '好', definition: 'good', pinyin: ['hǎo'], decomposition: '⿰女子', radical: '女' },
  { character: '女', definition: 'woman', pinyin: ['nǚ'], decomposition: '？', radical: '女' },
  { character: '子', definition: 'child', pinyin: ['zǐ'], decomposition: '？', radical: '子' },
  { character: '是', pinyin: ['shì'], decomposition: '⿱日疋', radical: '日' },   // no definition: dropped (meaning)
  { character: '儿', definition: 'son', pinyin: ['ér r'], decomposition: '？', radical: '儿' },   // not one syllable: dropped (reading)
  { character: '他', definition: 'he', pinyin: ['tā'], decomposition: '⿰亻也', radical: '亻' },
  { character: '亻', definition: 'person', pinyin: ['rén'], decomposition: '？', radical: '亻' },
  { character: '也', definition: 'also', pinyin: ['yě'], decomposition: '⿱毌？', radical: '乙' },
  { character: '毌', definition: 'old form of 貫', pinyin: ['guàn'], decomposition: '？', radical: '毋' },   // a cross-reference only: no card, unnamed
  { character: '谁', definition: 'who', pinyin: ['shuí'], decomposition: '？', radical: '讠' },   // MMAH's reading; the seed teaches shéi
];
// Order A: HSK level first (hsk30-chars.csv), then SUBTLEX count. 他 is in no list: it ranks last, and only the sentence brings it in.
const HSK = { 我: 1, 不: 1, 是: 1, 好: 1, 清: 2, 儿: 2, 月: 2, 一: 1, 么: 1 };   // 么: not in MMAH (missing)
const COUNTS = { 我: 900, 不: 800, 一: 700, 是: 600, 好: 500, 么: 50, 清: 300, 月: 200, 儿: 100 };
// SUBTLEX-CH-CHR is GB18030; as in seed.zh.test.js, the made-up counts are encoded through a table of every two-byte code.
const gb = new TextDecoder('gb18030'), GBK = new Map();
for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) if (b !== 0x7f) GBK.set(gb.decode(Uint8Array.of(a, b)), [a, b]);
const gb18030 = text => Buffer.from([...text].flatMap(c => (c.charCodeAt(0) < 0x80 ? [c.charCodeAt(0)] : GBK.get(c))));

async function setup(sentences = [{ id: 'tatoeba:1', point: 'zh/bu-mei', usage: 'bu-other', zh: '他不好。', ruby: '', gapAt: [1, 2], form: '不', en: 'He is not well.' }]) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-chars-'));
  writeFileSync(join(dir, 'mmah.txt'), MMAH.map(e => JSON.stringify(e)).join('\n') + '\n');
  writeFileSync(join(dir, 'hsk.csv'), ['Hanzi,Level,WritingLevel,Traditional,Freq,Examples', ...Object.entries(HSK).map(([c, l]) => `${c},${l},1,${c},1,${c}`)].join('\n') + '\n');
  writeFileSync(join(dir, 'subtlex'), gb18030(['"Total character count: 0"\t\t\t\t\t\t', 'Character\tCHRCount\tCHR/million\tlogCHR\tCHR-CD\tCHR-CD%\tlogCHR-CD',
    ...Object.entries(COUNTS).map(([c, n]) => `${c}\t${n}\t0\t0\t0\t0\t0`)].join('\r\n') + '\r\n'));
  const dataFile = join(dir, 'data', 'data.json');
  save(dataFile, { cards: [], log: [], sentences });
  const server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  await new Promise(r => server.close(r));
  return { mmah: join(dir, 'mmah.txt'), hsk: join(dir, 'hsk.csv'), subtlex: join(dir, 'subtlex'), dataFile, port };
}
const cards = file => JSON.parse(readFileSync(file, 'utf8')).cards;

test('ticket 94: a saved word\'s sentence adds no card to the deck', async () => {
  const options = await setup([{ id: 'vocab:tatoeba:2', point: 'zh/vocab', zh: '谁。', ruby: '', en: 'Who.' }]);
  await seedChars({ ...options, top: 2 });
  assert.equal(cards(options.dataFile).some(c => c.char === '谁'), false);
});

test('D12: the deck: the first characters in order A and the sentence ones, every named part below them, parts ranked first', async () => {
  const options = await setup();
  const { added, dropped, unnamed } = await seedChars({ ...options, top: 7 });
  const saved = cards(options.dataFile);
  assert.deepEqual(saved, added);
  // order A: 我 不 一 是 好 么 (level 1, by count), then 清 (level 2); 是 has no definition, 么 is missing, 儿 (8th) is outside top 7
  assert.deepEqual(saved.map(c => c.char).join(''), '扌戈我一不女子好氵月青清亻也他');
  assert.deepEqual(saved.map(c => c.rank), saved.map((_, i) => i));
  assert.deepEqual(saved.filter(c => c.component).map(c => c.char).join(''), '扌戈女子氵月青亻也');
  assert.deepEqual(saved.find(c => c.char === '清'), { point: CHARS, char: '清', rank: 11, component: false, components: ['氵', '青'], definition: 'clean', pinyin: ['qīng'],
    etymology: { type: 'pictophonetic', phonetic: '青', semantic: '氵', hint: 'water' }, radical: '氵', state: null });
  assert.deepEqual(saved.find(c => c.char === '青').components, ['龶', '月'], '龶 shows as a part and has no card');
  assert.deepEqual(saved.find(c => c.char === '不').components, ['一', null]);
  assert.deepEqual(saved.find(c => c.char === '也').components, ['毌', null], '毌 shows as a part and has no card');
  assert.deepEqual(dropped, { missing: 1, meaning: 1, reading: 0 });
  assert.equal(unnamed, 2, '龶 (no definition) and 毌 (old form of 貫)');
});

test('D12: a second run changes nothing; a bigger one keeps every state and only renumbers (月 is asked now, so no component)', async () => {
  const options = await setup();
  await seedChars({ ...options, top: 7 });
  const file = JSON.parse(readFileSync(options.dataFile, 'utf8'));
  file.cards[0].state = { due: '2026-10-22T00:00:00.000Z', stability: 8.3 };
  file.cards[9].state = { due: '2026-10-23T00:00:00.000Z', stability: 2.3 };
  save(options.dataFile, file);
  const before = readFileSync(options.dataFile, 'utf8');
  const again = await seedChars({ ...options, top: 7 });
  assert.deepEqual([again.added, again.updated], [[], []]);
  assert.equal(readFileSync(options.dataFile, 'utf8'), before, 'nothing written');
  const more = await seedChars({ ...options, top: 9 });
  assert.deepEqual(more.added.map(c => c.char), []);
  assert.deepEqual(more.updated, ['月']);
  assert.equal(more.dropped.reading, 1, '儿 (8th) is not one syllable');
  const saved = cards(options.dataFile);
  assert.deepEqual(saved[0].state, { due: '2026-10-22T00:00:00.000Z', stability: 8.3 });
  assert.deepEqual({ ...saved[9], component: true }, { ...file.cards[9] }, '月: only component changed, its state kept');
  assert.equal(saved[9].component, false);
});

test('D12: a character card never turns back into a component, and ranks stay unique when cards drop out of the walk', async () => {
  const options = await setup();
  await seedChars({ ...options, top: 7 });
  const smaller = await seedChars({ ...options, top: 0 });   // only the sentence's 他 不 好 are asked now
  assert.deepEqual(smaller.added, []);
  const saved = cards(options.dataFile);
  for (const c of ['我', '清', '一']) assert.equal(saved.find(x => x.char === c).component, false, c);
  const ranks = saved.map(c => c.rank);
  assert.equal(new Set(ranks).size, ranks.length, `unique ranks: ${ranks}`);
  assert.deepEqual(saved.filter(c => ['不', '一', '好'].includes(c.char)).map(c => c.char).sort(), ['一', '不', '好'].sort());
  assert.ok(Math.max(...saved.filter(c => ['扌', '戈', '我'].includes(c.char)).map(c => c.rank)) > Math.max(...saved.filter(c => c.char === '他').map(c => c.rank)), 'cards out of the walk go last');
});

test('D12: MMAH readings that CC-CEDICT and HSK contradict are corrected: 谁 is taught shéi', async () => {
  const options = await setup([{ id: 'tatoeba:2', point: 'zh/bu-mei', usage: 'bu-shi', zh: '谁不好？', ruby: '', gapAt: [1, 2], form: '不', en: 'Who is not well?' }]);
  const { added } = await seedChars({ ...options, top: 0 });
  assert.deepEqual(added.find(c => c.char === '谁').pinyin, ['shéi', 'shuí']);
});

test('D12: the char seed refuses while the site is running, before writing anything', async t => {
  const options = await setup();
  const before = readFileSync(options.dataFile, 'utf8');
  const site = createServer(socket => socket.end());
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  await assert.rejects(seedChars({ ...options, port: site.address().port }), /Stop the site/);
  assert.equal(readFileSync(options.dataFile, 'utf8'), before);
});

test('D12: zh/char without one of its files prints the usage and touches nothing', async () => {
  const script = fileURLToPath(new URL('../scripts/seed.js', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-chars-cli-'));
  const missing = name => join(dir, name);
  const all = ['--mmah', missing('m'), '--hsk', missing('h'), '--subtlex', missing('s')];
  for (const drop of ['--mmah', '--hsk', '--subtlex']) {
    const i = all.indexOf(drop), argv = ['--point', 'zh/char', ...all.slice(0, i), ...all.slice(i + 2), '--data', missing('d.json')];
    const run = await new Promise(r => execFile(process.execPath, [script, ...argv], (e, stdout, stderr) => r({ code: e?.code, stderr })));
    assert.equal(run.code, 1, drop);
    assert.match(run.stderr, /--point zh\/char --mmah/, drop);
    assert.ok(!existsSync(missing('d.json')), 'no data file was created');
  }
});
