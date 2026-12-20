import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedZh, classify } from '../scripts/seed.js';
import { load } from '../lib/cedict.js';
import { save } from '../lib/store.js';
import { gradeZh } from '../lib/grade-zh.js';

const CEDICT = fileURLToPath(new URL('./fixtures/cedict.sample.u8', import.meta.url));
// SUBTLEX-CH-CHR is GB18030. Node decodes it but can't encode it, so the made-up counts below are turned into its bytes
// through a table of every two-byte code, decoded once.
const gb = new TextDecoder('gb18030'), GBK = new Map();
for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) if (b !== 0x7f) GBK.set(gb.decode(Uint8Array.of(a, b)), [a, b]);
const gb18030 = text => Buffer.from([...text].flatMap(c => (c.charCodeAt(0) < 0x80 ? [c.charCodeAt(0)] : GBK.get(c))));
const COUNTS = { 我: 1000, 不: 900, 是: 800, 他: 700, 有: 600, 没: 500, 去: 400, 她: 300, 好: 290, 很: 280, 你: 270, 了: 260, 得: 250, 对: 240,
  过: 230, 起: 220, 天: 210, 钱: 200, 喝: 150, 冷: 120, 茶: 110, 昨: 100, 哥: 70, 师: 60, 友: 50, 老: 40, 朋: 10, 咖: 5, 啡: 4 };
const dict = load(CEDICT);

// id: [sentence, Tatoeba's pinyin, English (none: no link)]
const CMN = {
  1: ['我不是老师。', 'wo3 bu4 shi4 lao3shi1 .', 'I am not a teacher.'],
  2: ['他不喝咖啡。', 'ta1 bu4 he1 ka1fei1 .', "He doesn't drink coffee."],
  3: ['我没有钱。', 'wo3 mei2you3 qian2 .', 'I have no money.'],
  4: ['他没有去。', 'ta1 mei2you3 qu4 .', "He didn't go."],
  5: ['我没去。', 'Wo3 mei2 qu4.', 'I did not go.'],
  6: ['我昨天没有去。', 'wo3 zuo2tian1 mei2you3 qu4 .', 'I stayed home yesterday.'],   // mei-past, but the English has no past negation
  7: ['对不起。', 'dui4bu5qi3 .', "I'm sorry."],                  // 不 inside a word
  8: ['是不是？', 'shi4 bu5 shi4 ?', 'Is it?'],                    // A-不-A
  9: ['不过我很好。', 'bu4guo4 wo3 hen3 hao3 .', "But I'm fine."],   // a stop-listed word
  10: ['我没钱。', 'wo3 mei2 qian2 .', 'I have no money.'],          // 没 before a thing
  11: ['這不是茶。', 'zhe4 bu4 shi4 cha2 .', 'This is not tea.'],     // a traditional character
  12: ['我不是你。', 'wo3 bu4 shi4 ni3 .', 'I am not you.'],          // written in traditional: it has a Hans transcription
  13: ['我不喝茶。', 'wo3 bu4 he1 .', "I don't drink tea."],         // a syllable short
  14: ['他不是朋友。', 'ta1 bu4 shi4 peng2you3 .', 'He is not a friend.'],   // CEDICT has peng2 you5: a neutral tone passes
  15: ['你不是老师。', 'ni3 bu4 shi4 lao2shi1 .', 'You are not a teacher.'],   // CEDICT has lao3 shi1
  16: ['我不去。', 'wo3 pu4 qu4 .', "I won't go."],                  // the gap read as pu
  17: ['我得去，他不去。', 'wo3 de5 qu4 , ta1 bu4 qu4 .', "I must go; he won't."],   // 得 after a pronoun, before a verb
  18: ['他得了钱，不去。', 'ta1 de2 le5 qian2 , bu4 qu4 .', "He got money and won't go."],   // dé on its own
  19: ['你不冷。', 'ni3 bu4 leng3 .'],                              // no English
  20: ['她不是老师。', 'ta1 bu4 shi4 lao3shi1 .', 'She is not a teacher.'],   // already in the file, flagged
  21: ['她不冷。', 'ta1 bu4 leng3 .', 'She is not cold.'],
  22: ['我不是你哥哥。', 'wo3 bu4 shi4 ni3 ge1ge5 .', 'I am not your brother.'],
  23: ['不去。', 'bu4 qu4 .', 'Not going.'],                          // too short
  24: ['我不是Tom。', 'wo3 bu4 shi4 Tom .', 'I am not Tom.'],          // Latin
  25: ['您们得去，他不去。', 'nin2men5 dei3 qu4 , ta1 bu4 qu4 .', "You must go; he won't."],   // CEDICT has no 您们: 您 and 们 split
  26: ['我从不喝茶。', 'wo3 cong1 bu4 he1 cha2 .', 'I never drink tea.'],   // CEDICT has cong2 bu4, though the gap cuts 从不
  27: ['他不要咖啡。', 'ta1 bu2yao4 ka1fei1 .', "He doesn't want coffee."],   // CEDICT has bu4 yao4: the gap's tone is the rule's
};
// HSK 3.0 level per character: 咖 啡 哥 are level 2, the rest level 1; 這 is in neither list.
const LEVEL_2 = '咖啡哥';
const FLAGGED = { id: 'tatoeba:20', point: 'zh/bu-mei', usage: 'bu-shi', zh: '她不是老师。', ruby: '她【tā】不【bù】是【shì】老【lǎo】师【shī】。',
  gapAt: [1, 2], form: '不', en: 'She is not a teacher.', source: 'https://tatoeba.org/en/sentences/show/20', licence: 'CC BY 2.0 FR', flagged: true };

function files() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-zh-'));
  const write = (name, rows) => { writeFileSync(join(dir, name), rows.map(r => r.join('\t')).join('\n') + '\n'); return join(dir, name); };
  const dataFile = join(dir, 'data', 'data.json');
  save(dataFile, { cards: [], log: [], sentences: [FLAGGED] });
  const entries = Object.entries(CMN);
  const chars = [...new Set(entries.flatMap(([, [zh]]) => [...zh].filter(c => /\p{Script=Han}/u.test(c) && c !== '這')))];
  writeFileSync(join(dir, 'subtlex'), gb18030(['"Total character count: 0"\t\t\t\t\t\t', 'Character\tCHRCount\tCHR/million\tlogCHR\tCHR-CD\tCHR-CD%\tlogCHR-CD',
    ...Object.entries(COUNTS).map(([c, n]) => `${c}\t${n}\t0\t0\t0\t0\t0`)].join('\r\n') + '\r\n'));
  writeFileSync(join(dir, 'hsk.csv'), ['Hanzi,Level,WritingLevel,Traditional,Freq,Examples', ...chars.map(c => `${c},${LEVEL_2.includes(c) ? 2 : 1},1,${c},1,${c}`)].join('\n') + '\n');
  return {
    cmn: write('cmn.tsv', entries.map(([id, [zh]]) => [id, 'cmn', zh])),
    transcriptions: write('tr.tsv', [...entries.map(([id, [, latn]]) => [id, 'cmn', 'Latn', '', latn]), [12, 'cmn', 'Hans', '', CMN[12][0]]]),
    links: write('links.tsv', entries.filter(([, [, , en]]) => en).map(([id]) => [id, 100 + Number(id)])),
    eng: write('eng.tsv', entries.filter(([, [, , en]]) => en).map(([id, [, , en]]) => [100 + Number(id), 'eng', en])),
    hsk: join(dir, 'hsk.csv'), subtlex: join(dir, 'subtlex'), cedict: CEDICT, dataFile,
  };
}
async function freePort() {
  const server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  await new Promise(r => server.close(r));
  return port;
}
const setup = async () => ({ ...files(), port: await freePort() });
const saved = file => JSON.parse(readFileSync(file, 'utf8')).sentences;
const ids = list => list.map(s => s.id);

test('C1, C3: a sorted sentence is saved with its ruby, word split, gap, English, source and licence; the grader takes it', async () => {
  const options = await setup();
  const { added } = await seedZh(options);
  assert.deepEqual(added[0], { id: 'tatoeba:1', point: 'zh/bu-mei', usage: 'bu-shi', zh: '我不是老师。', ruby: '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。',
    words: ['我', '不', '是', '老师', '。'], gapAt: [1, 2], form: '不', en: 'I am not a teacher.', source: 'https://tatoeba.org/en/sentences/show/1', licence: 'CC BY 2.0 FR' });
  assert.deepEqual(saved(options.dataFile), [FLAGGED, ...added]);
  assert.equal(added.find(s => s.id === 'tatoeba:5').ruby, '我【wǒ】没【méi】去【qù】。', 'capitals and punctuation in the pinyin fall away');
  assert.equal(added.find(s => s.id === 'tatoeba:22').ruby, '我【wǒ】不【bù】是【shì】你【nǐ】哥【gē】哥【ge】。', 'a neutral syllable is bare');
  for (const s of added) assert.equal(gradeZh(s, { 不: 'bu4', 没: 'mei2', 没有: 'mei2you3' }[s.form]).verdict, 'correct', s.id);
});

test('C2, C4, C5, C6: what is added, dropped and sent for review', async () => {
  const options = await setup();
  const { added, dropped, review } = await seedZh(options);
  assert.deepEqual(ids(added), ['tatoeba:1', 'tatoeba:2', 'tatoeba:3', 'tatoeba:4', 'tatoeba:5', 'tatoeba:14', 'tatoeba:21', 'tatoeba:22', 'tatoeba:27']);
  assert.deepEqual(dropped, { script: 1, usage: 5, align: 1, reading: 3, english: 1 });
  assert.deepEqual(review, [
    { id: 17, zh: CMN[17][0], pinyin: CMN[17][1], why: '得 after a pronoun, before a verb (děi?)' },
    { id: 18, zh: CMN[18][0], pinyin: CMN[18][1], why: '得 read dé outside a word' },
    { id: 25, zh: CMN[25][0], pinyin: CMN[25][1], why: '得 after a pronoun, before a verb (děi?)' },
  ]);
  const by = Object.fromEntries(added.map(s => [s.id, s]));
  assert.deepEqual([by['tatoeba:2'].usage, by['tatoeba:3'].usage, by['tatoeba:4'].usage, by['tatoeba:5'].usage], ['bu-other', 'mei-you', 'mei-past', 'mei-past']);
  assert.deepEqual([by['tatoeba:3'].form, by['tatoeba:4'].form, by['tatoeba:5'].form], ['没', '没有', '没']);
  assert.deepEqual(by['tatoeba:3'].words, ['我', '没', '有', '钱', '。'], 'mei-you: 有 stands alone, never 有钱');
  assert.deepEqual(by['tatoeba:4'].words, ['他', '没有', '去', '。']);
});

test('C6: classify reads what follows the negation; unsure is null', () => {
  const sort = zh => classify(zh, dict);
  assert.deepEqual(sort('我不是老师'), { usage: 'bu-shi', gapAt: [1, 2] });
  assert.deepEqual(sort('我从不喝茶'), { usage: 'bu-other', gapAt: [2, 3] }, 'at the end of a word (从不) the negation is a gap');
  assert.deepEqual(sort('他没有去'), { usage: 'mei-past', gapAt: [1, 3] });
  assert.deepEqual(sort('我没有钱'), { usage: 'mei-you', gapAt: [1, 2] });
  for (const zh of ['对不起', '我听不懂', '是不是', '你去不去？', '你去没去过？', '你知道不知道？', '你认识不认识这个女孩？', '这本书有意思不有意思？', '不过我很好', '我没钱', '你去了吗？没有。', '我不']) {
    assert.equal(sort(zh), null, zh);
  }
});

test('C7: each usage takes its easiest sentences: HSK level first, then SUBTLEX count', async () => {
  const options = await setup();
  const { added } = await seedZh({ ...options, size: 4 });
  // bu-shi: 1 over 14 (its rarest, 老, beats 朋, both level 1; by code point 朋 would come first) and 22 (哥 is level 2);
  // bu-other: 21 over 2 (咖啡 is level 2); mei-past: 4 and 5 tie on 去, lower id first.
  assert.deepEqual(ids(added), ['tatoeba:1', 'tatoeba:3', 'tatoeba:4', 'tatoeba:21']);
  const second = await seedZh({ ...options, size: 4 });
  assert.deepEqual(ids(second.added), ['tatoeba:2', 'tatoeba:5', 'tatoeba:14'], 'a second run takes the next easiest, never one already there');
  assert.equal(saved(options.dataFile).length, 1 + 4 + 3);
});

test('C1: the zh seed refuses while the site is running, before writing anything', async t => {
  const options = await setup();
  const before = readFileSync(options.dataFile, 'utf8');
  const site = createServer(socket => socket.end());
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  await assert.rejects(seedZh({ ...options, port: site.address().port }), /Stop the site/);
  assert.equal(readFileSync(options.dataFile, 'utf8'), before);
});

test('C8: zh/bu-mei without one of its files prints the usage and touches nothing', async () => {
  const script = fileURLToPath(new URL('../scripts/seed.js', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-zh-cli-'));
  const missing = name => join(dir, name);
  const all = ['--cmn', missing('c'), '--transcriptions', missing('t'), '--links', missing('l'), '--eng', missing('e'), '--hsk', missing('h'), '--subtlex', missing('s')];
  for (const drop of ['--transcriptions', '--hsk', '--subtlex']) {
    const i = all.indexOf(drop), argv = ['--point', 'zh/bu-mei', ...all.slice(0, i), ...all.slice(i + 2), '--data', missing('d.json')];
    const run = await new Promise(r => execFile(process.execPath, [script, ...argv], (e, stdout, stderr) => r({ code: e?.code, stderr })));
    assert.equal(run.code, 1, drop);
    assert.match(run.stderr, /--point zh\/bu-mei --cmn/, drop);
    assert.ok(!existsSync(missing('d.json')), 'no data file was created');
  }
});
