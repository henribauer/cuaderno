import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedLessonZh, report } from '../scripts/seed-lesson-zh.js';
import { seedLesson } from '../scripts/seed-lesson.js';
import { loadPool, savePool } from '../lib/lesson-kit.js';
import { gradeGap, gradeDictation } from '../lib/grade-zh.js';
import { answers, fake, requests, sorter } from './helpers.js';

// Ticket 83. No real model (a stand-in CLI), no real files: a tmp root with its own guide, a tmp pool, Tatoeba exports and a small CC-CEDICT.
const SCRIPT = fileURLToPath(new URL('../scripts/seed-lesson-zh.js', import.meta.url));
const SLUG = '04-possession-existence';
const NOTE = `# 04 Possession & Existence (的 有 在)

有 says what you have or what there is.

在 says where someone or something is.

The owner comes first, and 的 links the owner to the thing.

- 这是我**的**手机。 *Zhè shì wǒ **de** shǒujī.* — This is my phone.
`;
const USAGES = { lesson: 4, type: 'contrast', usages: [
  { id: 'you-have', name: 'Having', hint: 'Which word says you have it?', why: 'This word says what you have.', rule: '有 says what you have or what there is', words: ['有'] },
  { id: 'zai-at', name: 'Being at', hint: 'Which word says where it is?', why: 'This word says where it is.', rule: '在 says where someone or something is', words: ['在'] },
  { id: 'de-owner', name: 'Owner', hint: 'Which word links the owner?', why: 'This word links an owner to a thing.', rule: '的 links the owner to the thing', words: ['的'] },
] };
const WORDS = `我 wo3|有 you3|书 shu1|没 mei2|没有 mei2 you3|所 suo3|所有 suo3 you3|人 ren2|他 ta1|也 ye3|笔 bi3|的 de5|的 di2|在 zai4|再 zai4|家 jia1|老 lao3|师 shi1|老师 lao3 shi1|这 zhe4|是 shi4|手 shou3|机 ji1|手机 shou3 ji1|得 de2|得 de5|得 dei3|去 qu4|汤 tang1|姆 mu3|猫 mao1|狗 gou3|鱼 yu2|钱 qian2|不 bu4|要 yao4|不要 bu4 yao4|很 hen3|好 hao3|吗 ma5|龙 long2|东 dong1|西 xi1|东西 dong1 xi1|东西 dong1 xi5|谁 shei2|没谁 mei2 sei2|多 duo1|工 gong1|作 zuo4|工作 gong1 zuo4|多工 duo1 gong1|这不 zhe4 bu4`.split('|');
const CEDICT = WORDS.map(w => { const [zh, ...py] = w.split(' '); return `${zh} ${zh} [${py.join(' ')}] /${/^(有|去|是)$/.test(zh) ? 'to ' : ''}${zh}/`; }).join('\n') + '\n';
const LEVELS = { 狗: 2, 猫: 3, 鱼: 7 };   // the rest level 1; 龙 on no list

function setup({ cmn = {}, traditional = [], usages = USAGES, chapter = 'A1 — First Sentences', note = NOTE } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'seed-zh-')), root = join(dir, 'root'), guide = join(root, 'grammar', 'zh', 'guide');
  mkdirSync(guide, { recursive: true });
  writeFileSync(join(guide, 'guide.json'), JSON.stringify({ lang: 'zh', index: '00', chapters: [{ title: chapter, lessons: [{ slug: SLUG, title: '04' }] }] }));
  writeFileSync(join(guide, `${SLUG}.md`), note);
  if (usages) {
    mkdirSync(join(root, 'practice', 'zh'), { recursive: true });
    writeFileSync(join(root, 'practice', 'zh', `${SLUG}.json`), JSON.stringify(usages));
  }
  const write = (name, rows) => { writeFileSync(join(dir, name), rows.map(r => r.join('\t')).join('\n') + '\n'); return join(dir, name); };
  const all = Object.entries(cmn), chars = [...new Set(WORDS.flatMap(w => [...w.split(' ')[0]]))].filter(c => c !== '龙');
  writeFileSync(join(dir, 'cedict'), CEDICT);
  writeFileSync(join(dir, 'subtlex'), '');
  writeFileSync(join(dir, 'hsk.csv'), ['Hanzi,Level', ...chars.map(c => `${c},${LEVELS[c] === 7 ? '7-9' : LEVELS[c] ?? 1}`)].join('\n') + '\n');
  return {
    n: 4, root, pool: join(dir, 'practice-zh.json'), cedict: join(dir, 'cedict'), hsk: join(dir, 'hsk.csv'), subtlex: join(dir, 'subtlex'),
    cmn: write('cmn.tsv', all.map(([id, [zh]]) => [id, 'cmn', zh])),
    transcriptions: write('tr.tsv', [...all.map(([id, [, latn]]) => [id, 'cmn', 'Latn', '', latn]), ...traditional.map(id => [id, 'cmn', 'Hans', '', cmn[id][0]])]),
    links: write('links.tsv', all.filter(([, r]) => r[2]).map(([id]) => [id, 1000 + Number(id)])),
    eng: write('eng.tsv', all.filter(([, r]) => r[2]).map(([id, r]) => [1000 + Number(id), 'eng', r[2]])),
  };
}
const run = (o, cli, extra = {}) => seedLessonZh({ ...o, bin: cli.bin, cwd: cli.cwd, ...extra });
const asked = cli => requests(cli).flatMap(r => r.sentences.map(s => s.id));
const pooled = o => loadPool(o.pool, 'zh');
const never = () => fake('exit 1');
const HAVE = { usage: 'you-have', other: '在' };

const PROPOSED = { type: 'contrast', usages: USAGES.usages };
test('S1 no usage file: one call, the file written and the run stopped; every rule quoted, words in Han', async () => {
  const o = setup({ usages: null }), cli = answers(PROPOSED), file = join(o.root, 'practice', 'zh', `${SLUG}.json`);
  const out = await run(o, cli);
  assert.equal(out.proposed, file);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { lesson: 4, ...PROPOSED });
  assert.match(report(out), /Read it, then run again/);
  assert.equal(existsSync(o.pool), false);
  const args = readFileSync(join(cli.dir, 'args'), 'utf8');   // ticket 88: lesson 04's first list had nouns as words and rules no blank can test
  assert.match(args, /a blank on it tests vocabulary/);
  assert.match(args, /usually stand in one sentence with another of the lesson's words/);
  assert.match(args, /no blank can test a word that is not there/);
  assert.match(args, /Leave out a comparison of two other usages/);
});

test('S1 an empty words list is left out; an order lesson may name none', async () => {
  const o = setup({ usages: null });
  await run(o, answers({ type: 'order', usages: USAGES.usages.map(u => ({ ...u, words: [] })) }));
  const json = JSON.parse(readFileSync(join(o.root, 'practice', 'zh', `${SLUG}.json`), 'utf8'));
  assert.equal(json.type, 'order');
  assert.ok(json.usages.every(u => u.words === undefined));
});

test('S1 a rule not word for word, or a list of the wrong shape, saves nothing', async () => {
  const bad = [
    { ...PROPOSED, usages: USAGES.usages.map((u, i) => (i ? u : { ...u, rule: 'this sentence is nowhere in the note' })) },
    { ...PROPOSED, usages: USAGES.usages.slice(0, 2) },
    { ...PROPOSED, type: 'forms' },
    { usages: USAGES.usages },
    { ...PROPOSED, usages: USAGES.usages.map((u, i) => (i ? u : { ...u, words: ['you'] })) },
    { ...PROPOSED, usages: USAGES.usages.map(u => ({ ...u, words: [] })) },
    { ...PROPOSED, usages: USAGES.usages.map((u, i) => (i ? u : { ...u, tense: null })) },
    { ...PROPOSED, usages: USAGES.usages.map(u => ({ ...u, id: 'none' })) },
    { type: 'other' },
  ];
  for (const answer of bad) {
    const o = setup({ usages: null });
    await assert.rejects(run(o, answers(answer)), /Nothing was saved/, JSON.stringify(answer).slice(0, 80));
    assert.equal(existsSync(join(o.root, 'practice', 'zh', `${SLUG}.json`)), false);
  }
});

test('S2 the usage file is never overwritten', async () => {
  const o = setup({ cmn: { 1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'] } }), file = join(o.root, 'practice', 'zh', `${SLUG}.json`), before = readFileSync(file, 'utf8');
  await run(o, sorter({ 1: HAVE }));
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('S3 only what reads and checks out is sent: simplified, plain, in CC-CEDICT, pinyin lining up and agreeing, no doubtful 得, no name, English, not in a note', async () => {
  const cmn = {
    1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'],
    2: ['我有笔。', 'wo3 you3 bi3 .', 'I have a pen.'],             // written in traditional: it has a Hans transcription
    3: ['這有书。', 'zhe4 you3 shu1 .', 'Here is a book.'],          // a traditional character
    4: ['我有Tom。', 'wo3 you3 Tom .', 'I have Tom.'],               // Latin
    5: ['他有书。', 'ta1 you3 .', 'He has a book.'],                 // a syllable short
    6: ['老师有书。', 'lao2shi1 you3 shu1 .', 'The teacher has a book.'],   // CC-CEDICT has lao3 shi1
    7: ['我有钱。', 'wo3 you4 qian2 .', 'I have money.'],            // CC-CEDICT has you3: the word asked for is read wrong
    13: ['他有书。', 'ma1 you3 shu1 .', 'He has a book.'],           // a word of one character read wrong
    8: ['他得有书。', 'ta1 de5 you3 shu1 .', 'He must have a book.'],   // 得 after a pronoun, before a verb
    9: ['汤姆有书。', 'Tang1mu3 you3 shu1 .', 'Tom has a book.'],     // a name
    10: ['他有笔。', 'ta1 you3 bi3 .'],                               // no English
    11: ['这是我的手机。', 'zhe4 shi4 wo3 de5 shou3ji1 .', 'This is my phone.'],   // in the note
    12: ['他有钱。', 'ta1 you3 qian2 .', 'He has money.'],
  };
  const o = setup({ cmn, traditional: [2] }), cli = sorter({});
  const out = await run(o, cli);
  assert.deepEqual(asked(cli).sort((a, b) => a - b), [1, 12]);
  assert.deepEqual(out.filtered, { script: 1, align: 1, reading: 3, de: 1, english: 1 });
});

test('S3 不 and 一 go by the rule (G10): Tatoeba writing bu2yao4 is no disagreement', async () => {
  const usages = { lesson: 4, type: 'other', usages: USAGES.usages.map((u, i) => (i ? { ...u, words: ['的'] } : { ...u, words: ['不要'] })) };
  const o = setup({ usages, cmn: { 1: ['我不要书。', 'wo3 bu2yao4 shu1 .', "I don't want a book."] } }), cli = sorter({});
  await run(o, cli);
  assert.deepEqual(asked(cli), [1]);
});

test('S4 exactly one word of the lesson, as a CC-CEDICT word', async () => {
  const cmn = {
    1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'],
    2: ['我没有书。', 'wo3 mei2you3 shu1 .', 'I have no book.'],
    3: ['所有人。', 'suo3you3 ren2 .', 'Everyone.'],
    4: ['他有书，也有笔。', 'ta1 you3 shu1 , ye3 you3 bi3 .', 'He has a book and a pen.'],
    5: ['他的笔在家。', 'ta1 de5 bi3 zai4 jia1 .', 'His pen is at home.'],   // two of the lesson's words
    7: ['我有书，他没有书。', 'wo3 you3 shu1 , ta1 mei2you3 shu1 .', "I have a book, he doesn't."],   // 有 stands once as a word, but twice in the sentence
    6: ['他在家。', 'ta1 zai4 jia1 .', 'He is at home.'],
  };
  const o = setup({ cmn }), cli = sorter({});
  await run(o, cli);
  assert.deepEqual(asked(cli).sort(), [1, 6]);
  assert.deepEqual(requests(cli)[0].sentences.find(s => s.id === 6), { id: 6, zh: '他在家。', en: 'He is at home.', form: '在' });
});

test('S5 the chapter sets the level, one character above it is out, and at most 14 Han characters', async () => {
  const cmn = {
    1: ['我有狗。', 'wo3 you3 gou3 .', 'I have a dog.'],       // HSK 2
    2: ['我有猫。', 'wo3 you3 mao1 .', 'I have a cat.'],       // HSK 3
    3: ['我有鱼。', 'wo3 you3 yu2 .', 'I have a fish.'],       // HSK 7-9
    4: ['我有龙。', 'wo3 you3 long2 .', 'I have a dragon.'],   // on no list
    5: [`我有${'书'.repeat(12)}。`, `wo3 you3 ${'shu1 '.repeat(12)}.`, 'Fourteen.'],
    6: [`我有${'书'.repeat(13)}。`, `wo3 you3 ${'shu1 '.repeat(13)}.`, 'Fifteen.'],
    7: ['有书。', 'you3 shu1 .', 'Two characters: nothing left around a gap.'],
  };
  const sent = async chapter => { const cli = sorter({}); await run(setup({ cmn, chapter }), cli); return asked(cli).sort((a, b) => a - b); };
  assert.deepEqual(await sent('A1 — First Sentences'), [1, 5]);
  assert.deepEqual(await sent('A2 — Everyday Grammar'), [1, 2, 5]);
  assert.deepEqual(await sent('B1 — Intermediate'), [1, 2, 5]);
  assert.deepEqual(await sent('B2 — Upper Intermediate'), [1, 2, 5]);
  assert.deepEqual(await sent('C1 — Advanced & Written Chinese'), [1, 2, 3, 4, 5]);
  const cli = never();
  await assert.rejects(run(setup({ cmn, chapter: 'Quick lookup' }), cli), /no known level/);
  assert.equal(existsSync(join(cli.dir, 'stdin')), false);
});

test('S6 easiest first, the same share per word; a rerun takes the next ones', async () => {
  const cmn = {
    1: ['我有狗。', 'wo3 you3 gou3 .', 'I have a dog.'],     // HSK 2: the hardest character decides
    2: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'],
    3: ['他有笔。', 'ta1 you3 bi3 .', 'He has a pen.'],
    4: ['他在家。', 'ta1 zai4 jia1 .', 'He is at home.'],
    5: ['我在家。', 'wo3 zai4 jia1 .', 'I am at home.'],
  };
  const o = setup({ cmn }), table = Object.fromEntries(Object.keys(cmn).map(id => [id, { usage: 'none', other: '在' }]));
  const first = sorter(table);
  await run(o, first, { size: 3, batches: 1 });
  const sent = asked(first).sort((a, b) => a - b);
  assert.equal(sent.length, 2);   // one per word that has any
  assert.ok(sent.every(id => id !== 1));
  assert.deepEqual(pooled(o).seen[4], sent);
  const second = sorter(table);
  await run(o, second, { size: 3, batches: 2 });
  const rest = asked(second);
  assert.ok(rest.every(id => !sent.includes(id)));
  assert.deepEqual([...sent, ...rest].sort((a, b) => a - b), [1, 2, 3, 4, 5]);
});

test('S7 an id not sent, sent twice or a usage not in the file saves nothing of the batch and stops the run; earlier batches stay', async () => {
  const cmn = { 1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'], 2: ['他有笔。', 'ta1 you3 bi3 .', 'He has a pen.'] };
  for (const sentences of [[{ id: 99, usage: 'you-have' }], [{ id: 1, usage: 'nope', other: '在' }], [{ id: 1, ...HAVE }, { id: 1, ...HAVE }]]) {
    const o = setup({ cmn });
    const out = await run(o, answers({ sentences }), { size: 3, batches: 1 });
    assert.match(out.failed, /Nothing of this batch was saved/);
    assert.equal(existsSync(o.pool), false);
  }
  const o = setup({ cmn });   // one per batch: a fixed answer fits the first and lies about the second
  const out = await run(o, answers({ sentences: [{ id: 1, ...HAVE }] }), { size: 3, batches: 2 });
  assert.match(out.failed, /Nothing of this batch was saved/);
  assert.deepEqual([...new Set(pooled(o).items.map(i => i.id.split('#')[0]))], ['tatoeba:1']);
  assert.deepEqual(pooled(o).seen[4], [1]);
});

test('S8 none is counted; an other that is no word of the lesson, or the form, keeps the row with no choose; a word not its usage\'s is dropped', async () => {
  const cmn = {
    1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'],
    2: ['他有笔。', 'ta1 you3 bi3 .', 'He has a pen.'],
    3: ['他有钱。', 'ta1 you3 qian2 .', 'He has money.'],
    4: ['我有狗。', 'wo3 you3 gou3 .', 'I have a dog.'],
    5: ['他在家。', 'ta1 zai4 jia1 .', 'He is at home.'],
  };
  const o = setup({ cmn });
  const out = await run(o, sorter({ 1: { usage: 'none', other: '在' }, 2: { usage: 'you-have', other: '是' }, 3: { usage: 'you-have', other: '有' }, 4: HAVE, 5: { usage: 'you-have', other: '有' } }));
  assert.equal(out.none, 1);
  const kinds = id => pooled(o).items.filter(i => i.id.startsWith(`tatoeba:${id}#`)).map(i => i.kind);
  assert.deepEqual(kinds(1), []);
  assert.deepEqual(kinds(2), ['gap', 'tiles', 'dictation']);
  assert.deepEqual(kinds(3), ['gap', 'tiles', 'dictation']);
  assert.deepEqual(kinds(4), ['choose', 'gap', 'tiles', 'dictation']);
  assert.deepEqual(kinds(5), []);
  assert.deepEqual(out.stats['you-have'].dropped, { choose: 2, word: 1 });
});

test('S8 a usage with no words of its own takes any of the lesson\'s, as in Spanish', async () => {
  const usages = { ...USAGES, usages: USAGES.usages.map(({ words, ...u }, i) => (i ? { ...u, words } : u)) };
  const o = setup({ usages, cmn: { 1: ['他在家。', 'ta1 zai4 jia1 .', 'He is at home.'] } });
  await run(o, sorter({ 1: { usage: 'you-have', other: '的' } }));
  assert.deepEqual([...new Set(pooled(o).items.map(i => i.usage))], ['you-have']);
});

test('S9 one row gives four items the pool and the grader take', async () => {
  const o = setup({ cmn: { 1: ['他的书很好。', 'ta1 de5 shu1 hen3 hao3 .', 'His book is good.'] } });
  const out = await run(o, sorter({ 1: { usage: 'de-owner', other: '在' } }));
  const base = { lesson: 4, usage: 'de-owner', zh: '他的书很好。', ruby: '他【tā】的【de】书【shū】很【hěn】好【hǎo】。', en: 'His book is good.', source: 'https://tatoeba.org/en/sentences/show/1', licence: 'CC BY 2.0 FR' };
  const pool = pooled(o);
  assert.deepEqual(pool.items, [
    { id: 'tatoeba:1#choose', kind: 'choose', ...base, form: '的', gapAt: [1, 2], other: '在' },
    { id: 'tatoeba:1#gap', kind: 'gap', ...base, form: '的', gapAt: [1, 2] },
    { id: 'tatoeba:1#tiles', kind: 'tiles', ...base, words: ['他', '的', '书', '很', '好'] },
    { id: 'tatoeba:1#dictation', kind: 'dictation', ...base },
  ]);
  assert.equal(out.added.length, 4);
  assert.equal(gradeGap(pool.items[1], 'de5', { hint: 'h', why: 'w' }).verdict, 'correct');
  assert.equal(gradeDictation(pool.items[3], 'ta1 de5 shu1 hen3 hao3').verdict, 'correct');
});

test('S9 tiles only for 3 to 12 words', async () => {
  const cmn = {
    1: ['老师有。', 'lao3shi1 you3 .', 'The teacher has one.'],   // two words
    2: [`我有${'书'.repeat(12)}。`, `wo3 you3 ${'shu1 '.repeat(12)}.`, 'Fourteen words.'],
  };
  const o = setup({ cmn });
  const out = await run(o, sorter({ 1: HAVE, 2: HAVE }));
  assert.deepEqual(pooled(o).items.map(i => i.kind), ['choose', 'gap', 'dictation', 'choose', 'gap', 'dictation']);
  assert.equal(out.stats['you-have'].dropped.tiles, 2);
});

test('S9 no tiles on a doubtful split: the two directions differ, or a word of SPLITS', async () => {
  const cmn = {
    1: ['我有多工作。', 'wo3 you3 duo1 gong1 zuo4 .', 'I have more work.'],   // 多工|作 left to right, 多|工作 right to left
    2: ['这不在家。', 'zhe4 bu4 zai4 jia1 .', 'This is not at home.'],       // 这不|在|家 both ways
    3: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'],
  };
  const o = setup({ cmn });
  const out = await run(o, sorter({ 1: HAVE, 2: { usage: 'zai-at', other: '有' }, 3: HAVE }));
  assert.deepEqual(pooled(o).items.filter(i => i.kind === 'tiles').map(i => i.id), ['tatoeba:3#tiles']);
  assert.equal(pooled(o).items.filter(i => i.kind === 'dictation').length, 3);
  assert.equal(out.stats['you-have'].dropped.split, 1);
  assert.equal(out.stats['zai-at'].dropped.split, 1);
});

test('S10 homophones: a lesson naming both 在 and 再 makes no gap of either, by syllables without tone; the row keeps its choose', async () => {
  const usages = { lesson: 4, type: 'contrast', usages: [USAGES.usages[0], { ...USAGES.usages[1], words: ['在', '再'] }, USAGES.usages[2]] };
  const cmn = { 1: ['他在家。', 'ta1 zai4 jia1 .', 'He is at home.'], 2: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'] };
  const o = setup({ cmn, usages });
  const out = await run(o, sorter({ 1: { usage: 'zai-at', other: '再' }, 2: HAVE }));
  const kinds = id => pooled(o).items.filter(i => i.id.startsWith(`tatoeba:${id}#`)).map(i => i.kind);
  assert.deepEqual(kinds(1), ['choose', 'tiles', 'dictation']);
  assert.deepEqual(kinds(2), ['choose', 'gap', 'tiles', 'dictation']);
  assert.equal(out.stats['zai-at'].dropped.homophone, 1);
});

test('S11 an order lesson: 4 to 12 words, one of its words if it names any; tiles and dictation only', async () => {
  const none = USAGES.usages.map(({ words, ...u }) => u);
  const cmn = {
    1: ['我有书。', 'wo3 you3 shu1 .', 'Three words.'],
    2: ['他很好吗？', 'ta1 hen3 hao3 ma5 ?', 'Is he well?'],
    3: ['我的笔在家。', 'wo3 de5 bi3 zai4 jia1 .', 'My pen is at home.'],
    4: [`我有${'书'.repeat(11)}。`, `wo3 you3 ${'shu1 '.repeat(11)}.`, 'Thirteen words.'],
  };
  let o = setup({ cmn, usages: { lesson: 4, type: 'order', usages: none } }), cli = sorter({ 2: { usage: 'you-have' }, 3: { usage: 'none' } });
  const out = await run(o, cli);
  assert.deepEqual(asked(cli).sort(), [2, 3]);
  assert.deepEqual(pooled(o).items.map(i => i.id), ['tatoeba:2#tiles', 'tatoeba:2#dictation']);
  assert.equal(out.none, 1);
  assert.equal(requests(cli)[0].sentences[0].form, undefined);

  o = setup({ cmn, usages: { lesson: 4, type: 'order', usages: USAGES.usages.map((u, i) => (i === 1 ? u : { ...u, words: undefined })) } }); cli = sorter({});
  await run(o, cli);
  assert.deepEqual(asked(cli), [3]);   // the one that holds 在
});

test('S12 one writer at a time; a damaged pool is never replaced, and the lock goes', async () => {
  const cmn = { 1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'] };
  let o = setup({ cmn });
  writeFileSync(`${o.pool}.lock`, '12345');
  await assert.rejects(run(o, never()), /12345/);
  assert.equal(existsSync(o.pool), false);

  o = setup({ cmn });
  writeFileSync(o.pool, '{"items": [{"id": "broken"}]');
  await assert.rejects(run(o, never()));
  assert.equal(readFileSync(o.pool, 'utf8'), '{"items": [{"id": "broken"}]');
  assert.equal(existsSync(`${o.pool}.lock`), false);

  o = setup({ cmn });
  savePool(o.pool, { items: [], seen: { 7: [5] } }, 'zh');
  await run(o, sorter({ 1: HAVE }));
  assert.deepEqual(pooled(o).seen, { 4: [1], 7: [5] });   // what was there stays
  assert.equal(existsSync(`${o.pool}.lock`), false);
});

test('S13 the report: per usage kept and dropped with the reason, none, and the usages with fewer than 6 gaps', async () => {
  const cmn = { 1: ['我有书。', 'wo3 you3 shu1 .', 'I have a book.'], 2: ['他有笔。', 'ta1 you3 bi3 .', 'He has a pen.'], 3: ['他有钱。', 'ta1 you3 qian2 .', 'He has money.'] };
  const out = await run(setup({ cmn }), sorter({ 1: { usage: 'none', other: '在' }, 2: HAVE, 3: { usage: 'you-have', other: '书' } }));
  const text = report(out);
  assert.match(text, /Lesson 4 \(contrast\)/);
  assert.match(text, /you-have: choose 1, gap 2, tiles 2, dictation 2; dropped: no second option for a choose 1/);
  assert.match(text, /none 1/);
  assert.match(text, /Fewer than 6 gaps: you-have, zai-at, de-owner/);
  assert.equal(new RegExp('Stopped').test(text), false);
});

test('S14 the Spanish seed still refuses Mandarin, and the script prints its usage without --lesson', async () => {
  await assert.rejects(seedLesson({ lang: 'zh', n: 4 }), /Only Spanish/);
  const cli = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /--lesson <n>/);
});

// Ticket 84.
const LINES = `# 04 Possession & Existence (的 有 在)

有 says what you have or what there is.

在 says where someone or something is.

The owner comes first, and 的 links the owner to the thing.

- 我**有**书。 *Wǒ **yǒu** shū.* — I have a book.
- ***有**书。 ***Yǒu** shū.* — Unmarked trap.
- **他**很好。 ***Tā** hěn hǎo.* — He is well.
- **他在家**。 ***Tā zài jiā**.* — He is at home.
- 我**在**家。 *Wǒ **zài** jiā.* — I am at home.
- 他**有**笔，也**有**书。 *Tā **yǒu** bǐ, yě **yǒu** shū.* — He has a pen and a book.
- 他很好吗？ *Tā hěn hǎo ma?* — No mark.
- 老师**有**笔。 *Lǎoshī **yǒu**.* — A syllable short.
- 老师**在**家。 *Láoshī **zài** jiā.* — The teacher reads wrong.
- 他**有**钱。 *Tā **yòu** qián.* — The word asked for reads wrong.
- 他**有**笔。 *Mā **yǒu** bǐ.* — A word of one character reads wrong.
- 他**有**东西。 *Tā **yǒu** māmā.* — A word of several readings reads wrong.
- 我**有**没谁。 *Wǒ **yǒu** méi mā.* — CC-CEDICT's reading of a word can't be read, so nothing can agree with it.
- 他**的**老师是我的老师。 *Tā **de** lǎoshī shì wǒ de lǎoshī.* — The word asked for stands twice.
- 你**在**吗？ *Nǐ **zài** ma?* — Are you there? Answer: 在。 *Zài.*
- ✗ 我**是**家。 *Wǒ **shì** jiā.* — wrong: use 在.
- 有**书**。 *Yǒu **shū**.* — Too short.
- [A link](https://example.com) with 有 in it

有 is a verb: 我有书 *Wǒ yǒu shū*, not ✗ 我是有书 *Wǒ shì yǒu shū*.

- ✗ 我不有书。 *Wǒ bù yǒu shū.* — wrong: 有 is negated with 没.
`;
const gapsFor = (usage, k) => Array.from({ length: k }, (_, i) => ({ id: `tatoeba:${500 + i}#gap`, lesson: 4, usage, kind: 'gap', zh: '我有书。', ruby: '我【wǒ】有【yǒu】书【shū】。', en: 'I have a book.', form: '有', gapAt: [1, 2], source: 'https://tatoeba.org', licence: 'CC BY 2.0 FR' }));
const KINDS_ZAI = ['choose', 'gap', 'tiles', 'dictation'].map(k => ['zai-at', k]);
const noted = (o, cli, extra) => run(o, cli, { notes: true, ...extra });

test('N1 a short usage takes the note\'s line: the marked run is the form, source and licence are the note\'s', async () => {
  const o = setup({ note: LINES }), cli = sorter({ 1: HAVE });
  const out = await noted(o, cli);
  assert.deepEqual(requests(cli)[0].sentences[0], { id: 1, zh: '我有书。', en: 'I have a book.', form: '有' });
  const items = pooled(o).items, key = items[0].id.split('#')[0];
  assert.match(key, /^note:[0-9a-f]{12}$/);
  const base = { lesson: 4, usage: 'you-have', zh: '我有书。', ruby: '我【wǒ】有【yǒu】书【shū】。', en: 'I have a book.', source: `/grammar/zh/guide/${SLUG}`, licence: 'own text' };
  assert.deepEqual(items, [
    { id: `${key}#choose`, kind: 'choose', ...base, form: '有', gapAt: [1, 2], other: '在' },
    { id: `${key}#gap`, kind: 'gap', ...base, form: '有', gapAt: [1, 2] },
    { id: `${key}#tiles`, kind: 'tiles', ...base, words: ['我', '有', '书'] },
    { id: `${key}#dictation`, kind: 'dictation', ...base },
  ]);
  assert.equal(out.added.length, 4);
  assert.deepEqual(pooled(o).seen, {});   // seen is Tatoeba's
});

test('N1 a marked run at the start, or of several characters, keeps its place; a usage with no words takes it', async () => {
  const usages = { ...USAGES, usages: [{ ...USAGES.usages[0], words: undefined }, USAGES.usages[1], USAGES.usages[2]] };
  const o = setup({ note: LINES, usages }), cli = sorter({ 2: { usage: 'you-have', other: '在' }, 3: { usage: 'you-have', other: '在' } });
  await noted(o, cli);
  const gaps = pooled(o).items.filter(i => i.kind === 'gap');
  assert.deepEqual(gaps.map(g => [g.zh, g.form, g.gapAt]), [['他很好。', '他', [0, 1]], ['他在家。', '他在家', [0, 3]]]);
});

test('N2 a usage with 6 or more takes none of its lines; a line with no or two marked runs is skipped and counted', async () => {
  const o = setup({ note: LINES });
  savePool(o.pool, { items: gapsFor('you-have', 6), seen: {} }, 'zh');
  const cli = sorter({ 1: HAVE, 4: { usage: 'zai-at', other: '有' } });
  const out = await noted(o, cli);
  assert.equal(out.skipped.marks, 3);
  assert.equal(out.skipped.full, 1);
  const sent = requests(cli)[0].sentences.map(s => s.zh);
  assert.ok(sent.includes('我有书。') && !sent.some(z => z.includes('也')), 'both usages are in the sort, the two-run line not');
  assert.deepEqual(pooled(o).items.filter(i => i.id.startsWith('note:')).map(i => [i.usage, i.kind]), KINDS_ZAI);
  assert.match(report(out), /no or several marked words 3.*their usage has enough 1/);
});

test('N2 every usage with 6 or more: no call', async () => {
  const o = setup({ note: LINES });
  savePool(o.pool, { items: USAGES.usages.flatMap(u => gapsFor(u.id, 6).map(i => ({ ...i, id: `${u.id}${i.id}` }))), seen: {} }, 'zh');
  const cli = never();
  const out = await noted(o, cli);
  assert.equal(existsSync(join(cli.dir, 'stdin')), false);
  assert.deepEqual(out.added, []);
});

test('N3 pinyin that doesn\'t line up or agree drops the line and counts it; ✗ lines, replies and links never go', async () => {
  const o = setup({ note: LINES }), cli = sorter({});
  const out = await noted(o, cli);
  assert.equal(out.skipped.align, 1);
  assert.equal(out.skipped.reading, 5);
  assert.equal(out.skipped.short, 1);
  assert.deepEqual(requests(cli)[0].sentences.map(s => s.zh), ['我有书。', '他很好。', '他在家。', '我在家。']);
});

test('N a sentence twice in the note goes once; a copy that fails its checks doesn\'t take the place of a good one', async () => {
  const o = setup({ note: `${LINES}\n- 我**有**书。 *Wǒ **yǒu** shū.* — I have a book.\n` }), cli = sorter({});
  await noted(o, cli);
  assert.equal(requests(cli)[0].sentences.filter(s => s.zh === '我有书。').length, 1);
  const p = setup({ note: `${NOTE}\n- 我有书。 *Wǒ yǒu shū.* — No mark.\n- 我**有**书。 *Wǒ **yòu** shū.* — Read wrong.\n- 我**有**书。 *Wǒ **yǒu** shū.* — I have a book.\n` }), second = sorter({});
  await noted(p, second);
  assert.deepEqual(requests(second)[0].sentences.filter(x => x.zh === '我有书。').map(x => x.en), ['I have a book.']);
});

test('N a rerun adds nothing twice and doesn\'t ask again for what it holds; an order lesson needs no mark and is short of tiles', async () => {
  let o = setup({ note: LINES });
  await noted(o, sorter({ 1: HAVE }));
  const before = pooled(o).items.length, cli = sorter({});
  await noted(o, cli);
  assert.ok(requests(cli)[0].sentences.every(s => s.zh !== '我有书。'));
  assert.equal(pooled(o).items.length, before);

  o = setup({ note: LINES, usages: { lesson: 4, type: 'order', usages: USAGES.usages.map(({ words, ...u }) => u) } });
  const out = await noted(o, sorter({ 4: { usage: 'you-have' } }));
  assert.deepEqual(pooled(o).items.map(i => i.kind), ['tiles', 'dictation']);
  assert.equal(out.skipped.marks, 0);
  assert.match(report(out), /Fewer than 6 tiles: you-have/);
});

const FIXED = { usage: 'you-have', wrong: '我是有书', wrong_pinyin: 'wǒ shì yǒu shū', right: '我有书。', right_pinyin: 'wǒ yǒu shū', en: 'I have a book.', rule: '有 says what you have or what there is' };
const fixes = (o, cli) => run(o, cli, { fixes: true });

test('F1 F5 a fix from a line inside prose: the item, and every kept fix in full', async () => {
  const o = setup({ note: LINES }), out = await fixes(o, answers({ items: [FIXED] }));
  const [item] = pooled(o).items;
  assert.match(item.id, /^claude:[0-9a-f]{12}#fix$/);
  const { id, source, ...rest } = item;
  assert.deepEqual(rest, { lesson: 4, usage: 'you-have', kind: 'fix', zh: '我是有书', ruby: '我【wǒ】是【shì】有【yǒu】书【shū】', en: 'I have a book.', right: { zh: '我有书。', ruby: '我【wǒ】有【yǒu】书【shū】。' }, rule: FIXED.rule, licence: 'own text' });
  assert.ok(source);
  assert.equal(gradeDictation(item.right && { id: 'r', ...item.right }, 'wo3 you3 shu1').verdict, 'correct');
  const text = report(out);
  for (const part of ['Fix (you-have): 我是有书 wǒ shì yǒu shū', '→ 我有书。 wǒ yǒu shū — I have a book.', `Rule: "${FIXED.rule}"`]) assert.ok(text.includes(part), part);
});

test('F2 each bad answer is dropped with its reason; the good one stays', async () => {
  const bad = [
    [{ wrong: '我是书' }, /not in a ✗ line/],
    [{ wrong: '我，是有书？', wrong_pinyin: 'wǒ shì yǒu shū' }, /not in a ✗ line/],
    [{ rule: 'this sentence is nowhere in the note' }, /rule not word for word/],
    [{ wrong_pinyin: 'wǒ shì yǒu' }, /wrong_pinyin/],
    [{ right_pinyin: 'wǒ yòu shū kàn' }, /right_pinyin/],
    [{ right_pinyin: 'wǒ yǒu shǔ', right: '老师有书。' }, /right_pinyin/],
    [{ right_pinyin: 'mā yǒu shū' }, /right_pinyin/],
    [{ right: '我是有书。', right_pinyin: 'wǒ shì yǒu shū' }, /same as wrong/],
    [{ right: `我有${'书'.repeat(13)}。`, right_pinyin: `wǒ yǒu ${'shū '.repeat(13)}` }, /over 14/],
    [{ usage: 'nope' }, /usage not in/],
    [{ en: '' }, /en missing/],
  ];
  const good = { ...FIXED, usage: 'zai-at', wrong: '我不有书。', wrong_pinyin: 'wǒ bù yǒu shū', right: '我没有书。', right_pinyin: 'wǒ méi yǒu shū' };
  const o = setup({ note: LINES });
  const out = await fixes(o, answers({ items: [...bad.map(([over]) => ({ ...FIXED, ...over })), good] }));
  assert.equal(out.dropped.length, bad.length);
  bad.forEach(([, why], k) => assert.match(out.dropped[k].why, why, String(why)));
  assert.deepEqual(pooled(o).items.map(i => i.zh), ['我不有书。']);
  assert.match(report(out), /Dropped: 我是书: wrong is not in a ✗ line/);
});

test('F5 a full stop added to the mistake is no difference; a fix written anew after it was taken out has its own id, and a second answer for the same mistake isn\'t added', async () => {
  const o = setup({ note: LINES }), twice = { ...FIXED, wrong: '我是有书。', right: '他有书。', right_pinyin: 'tā yǒu shū' };
  const out = await fixes(o, answers({ items: [{ ...FIXED, wrong: '我是有书。' }, twice] }));
  assert.deepEqual(out.dropped, [{ wrong: '我是有书。', why: 'already in the pool' }]);
  const first = pooled(o).items.map(i => i.id);
  assert.equal(first.length, 1);
  savePool(o.pool, { items: [], seen: {} }, 'zh');
  await fixes(o, answers({ items: [twice] }));
  const [{ id, right }] = pooled(o).items;
  assert.equal(right.zh, '他有书。');
  assert.notEqual(id, first[0]);
});

test('F3 an unknown field or the wrong shape saves nothing of this run and stops it', async () => {
  const { usage, ...lacking } = FIXED;
  for (const answer of [{ items: [{ ...FIXED, extra: 'x' }] }, { items: [FIXED], more: 1 }, { items: [lacking] }, { items: [{ ...FIXED, en: 3 }] }, { items: 'no' }, []]) {
    const o = setup({ note: LINES }), out = await fixes(o, answers(answer));
    assert.match(out.failed, /Nothing of them was saved/, JSON.stringify(answer));
    assert.equal(existsSync(o.pool), false);
  }
});

test('F4 the prompt says to leave out two corrections and to write only what the line shows, and lists the marked sentences', async () => {
  const o = setup({ note: LINES }), cli = fake(`d=$(dirname "$0"); cp "$d/stdin" "$d/asked0"; cp "$d/args" "$d/argv0"; ${"echo '" + JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { items: [] } }) + "'"}`);
  await fixes(o, cli);
  const args = readFileSync(join(cli.dir, 'args'), 'utf8'), asked = readFileSync(join(cli.dir, 'stdin'), 'utf8');
  assert.match(args, /Leave out a mistake with two possible corrections/);
  assert.match(args, /Write only what the note's line shows/);
  assert.match(args, /Mandarin/);
  assert.deepEqual(JSON.parse(asked.slice(asked.lastIndexOf('\n\n') + 2)), { mistakes: ['我是家', '我是有书', '我不有书'] });
});

test('F5 a rerun asks only for the mistakes with no fix yet and adds only new ones; none left, no call', async () => {
  const o = setup({ note: LINES });
  await fixes(o, answers({ items: [FIXED] }));
  const again = fake(`d=$(dirname "$0"); cp "$d/stdin" "$d/asked0"; ${"echo '" + JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { items: [FIXED] } }) + "'"}`);
  const out = await fixes(o, again);
  const asked = readFileSync(join(again.dir, 'stdin'), 'utf8');
  assert.deepEqual(JSON.parse(asked.slice(asked.lastIndexOf('\n\n') + 2)).mistakes, ['我是家', '我不有书']);
  assert.deepEqual(out.dropped, [{ wrong: '我是有书', why: 'already in the pool' }]);
  assert.equal(pooled(o).items.length, 1);

  const p = setup({ note: `${NOTE}\nNot ✗ 我是有书 *Wǒ shì yǒu shū*.\n` });
  await fixes(p, answers({ items: [FIXED] }));
  const cli = never(), last = await fixes(p, cli);
  assert.equal(existsSync(join(cli.dir, 'stdin')), false);
  assert.match(report(last), /every ✗ line has its fix/);
});
