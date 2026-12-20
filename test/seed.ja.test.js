import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedJa, usages, GRAMMAR_JA } from '../scripts/seed.js';
import { save } from '../lib/store.js';
import { ModelError } from '../lib/claude.js';
import { gapped } from '../lib/grade.js';
import { fake, ok } from './helpers.js';

const JPN = {
  1: '私は毎日学校に行きます。',
  2: '図書館で本を読みました。',
  3: '公園で友達に会った。',                 // に and で: the gap would be unclear
  4: '駅は学校の近くにあるんです。',         // に plus the で inside です
  5: '家に帰る。',                           // too short
  6: '昨日の夜は遅く寝たから、今朝はとても眠くて大変だったけれど、走って駅に行った。',   // too long
  7: '彼は学校‮に行く。',               // a bidi override, never shown
  8: '猫は机の下にいます。',                 // no English translation
  9: '私たちはバスで行きます。',             // already in the data file, flagged
  10: '電車で来ました。',           // で as て plus a combining mark: NFC makes it one character
  11: 'これは私の本です。',                  // the で of です: the model says none
  12: 'ここに名前を書いてください。',        // either particle fits: the model says both
  13: '父は台所にいます。',
  14: '彼女は銀行に勤めています。',          // the model leaves it out
};
const LINKS = [[1, 101], [1, 111], [2, 102], [3, 103], [4, 104], [6, 106], [7, 107], [9, 109], [10, 110], [11, 111], [12, 112], [13, 113], [14, 114]];
const ENG = { 101: 'I go to school every day.', 102: 'I read a book at the library.', 103: 'I met a friend in the park.',
  104: 'The station is near the school.', 106: 'I was very sleepy this morning, but I ran to the station.', 107: 'He goes to school.',
  109: 'We go by bus.', 110: 'I came by train.', 111: 'This is my book.', 112: 'Please write your name here.',
  113: 'My father is in the kitchen.', 114: 'She works at a bank.' };

const RUBY = {
  1: '私【わたし】は毎日【まいにち】学校【がっこう】に行【い】きます。',
  2: '図書館【としょかん】で本【ほん】を読【よ】みました。',
  10: '電車【でんしゃ】で来【き】ました。',
  11: 'これは私【わたし】の本【ほん】です。',
  12: 'ここに名前【なまえ】を書【か】いてください。',
  13: '父【ちち】は台所【だいどころ】にいます。',
};
// The stand-in model's answer. It tries to set accepted and the text itself; neither is taken.
const ANSWER = { sentences: [
  { id: 1, usage: 'ni-destination', accepted: ['de'], ja: '何か' },
  { id: 2, usage: 'de-place-action' },
  { id: 10, usage: 'de-means' },
  { id: 11, usage: 'none' },
  { id: 12, usage: 'both' },
  { id: 13, usage: 'ni-place-exists' },
].map(s => ({ ...s, ruby: RUBY[s.id] })) };
const INDICES = fileURLToPath(new URL('./fixtures/jpn_indices.sample.tsv', import.meta.url));
const answer = rubies => ok({ sentences: ANSWER.sentences.map(s => Object.hasOwn(rubies, s.id) ? { ...s, ruby: rubies[s.id] } : s) });
const NO_DROPS = { none: 0, both: 0, unanswered: 0, ruby: 0, indices: 0 };

const FLAGGED = { id: 'tatoeba:9', point: 'ja/ni-de', usage: 'de-means', ja: JPN[9], gapAt: [6, 7], form: 'で', accepted: ['de'],
  en: 'We go by bus.', source: 'https://tatoeba.org/en/sentences/show/9', licence: 'CC BY 2.0 FR', flagged: true };

function files() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-ja-'));
  const write = (name, rows) => { writeFileSync(join(dir, name), rows.map(r => r.join('\t')).join('\n') + '\n'); return join(dir, name); };
  const dataFile = join(dir, 'data', 'data.json');
  save(dataFile, { cards: [], log: [], sentences: [FLAGGED] });
  return {
    jpn: write('jpn.tsv', Object.entries(JPN).map(([id, text]) => [id, 'jpn', text])),
    links: write('links.tsv', LINKS),
    eng: write('eng.tsv', Object.entries(ENG).map(([id, text]) => [id, 'eng', text])),
    dataFile,
  };
}
async function freePort() {
  const server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  await new Promise(r => server.close(r));
  return port;
}
async function setup(script = ok(ANSWER)) {
  const cli = fake(script);
  return { cli, options: { ...files(), bin: cli.bin, cwd: cli.cwd, port: await freePort() } };
}
const asked = cli => JSON.parse(readFileSync(join(cli.dir, 'stdin'), 'utf8')).sentences;
const saved = file => JSON.parse(readFileSync(file, 'utf8')).sentences;
const record = (n, usage, gapAt, accepted, en) => {
  const ja = JPN[n].normalize('NFC');
  return { id: `tatoeba:${n}`, point: 'ja/ni-de', usage, ja, ruby: RUBY[n], gapAt, form: ja[gapAt[0]], accepted, en,
    source: `https://tatoeba.org/en/sentences/show/${n}`, licence: 'CC BY 2.0 FR' };
};

test('sorted Japanese sentences are saved with the gap, a derived accepted set, source and licence', async () => {
  const { options } = await setup();
  const { added, dropped } = await seedJa(options);
  const expected = [
    record(1, 'ni-destination', [6, 7], ['ni', 'he'], ENG[101]),
    record(2, 'de-place-action', [3, 4], ['de'], ENG[102]),
    record(10, 'de-means', [2, 3], ['de'], ENG[110]),
    record(13, 'ni-place-exists', [4, 5], ['ni'], ENG[113]),
  ];
  assert.deepEqual(added, expected);
  assert.deepEqual(saved(options.dataFile), [FLAGGED, ...expected]);
  assert.equal(expected[2].ja, '電車で来ました。', 'the text is saved in NFC');
  assert.deepEqual(added.map(gapped), ['私は毎日学校___行きます。', '図書館___本を読みました。', '電車___来ました。', '父は台所___います。']);
  assert.deepEqual(dropped, { ...NO_DROPS, none: 1, both: 1, unanswered: 1 });
});

test('the model is sent short sentences with exactly one に or で, their gap and English, nothing else', async () => {
  const { cli, options } = await setup();
  await seedJa(options);
  const batch = asked(cli);
  assert.deepEqual(batch.map(s => s.id), [1, 2, 10, 11, 12, 13, 14]);
  assert.deepEqual(batch[0], { id: 1, ja: JPN[1], gapAt: [6, 7], en: ENG[101] }, 'the first English link is used');
  const args = readFileSync(join(cli.dir, 'args'), 'utf8');
  const ids = usages(readFileSync(GRAMMAR_JA, 'utf8')).map(u => u.id);
  assert.deepEqual(ids, ['ni-place-exists', 'ni-destination', 'de-place-action', 'de-means']);
  for (const id of [...ids, 'none', 'both']) assert.ok(args.includes(id), `the prompt names ${id}`);
  assert.match(args, /data to sort/);
});

test('a batch is split between に and で sentences, spread through the file', async () => {
  const { cli, options } = await setup(ok({ sentences: [] }));
  const { added, dropped } = await seedJa({ ...options, size: 4 });
  assert.deepEqual(asked(cli).map(s => s.id), [1, 2, 10, 13]);
  assert.deepEqual(added, []);
  assert.deepEqual(dropped, { ...NO_DROPS, unanswered: 4 });
});

test('a second run never sends a sentence already in the file', async () => {
  const { options } = await setup();
  await seedJa(options);
  const second = fake(ok({ sentences: [] }));
  await seedJa({ ...options, bin: second.bin, cwd: second.cwd });
  assert.deepEqual(asked(second).map(s => s.id), [11, 12, 14], 'only the ones dropped last time');
});

test('an answer that does not line up with the batch saves nothing, not even its good parts', async () => {
  const bad = {
    'an id it was not sent': { id: 3, usage: 'de-place-action' },
    'an id answered twice': { id: 1, usage: 'ni-place-exists' },
    'a usage the page does not list': { id: 14, usage: 'ni-banana' },
    'a に usage on a で sentence': { id: 2, usage: 'ni-destination', replace: true },
    'a で usage on a に sentence': { id: 1, usage: 'de-means', replace: true },
  };
  for (const [why, { replace, ...item }] of Object.entries(bad)) {
    const rest = replace ? ANSWER.sentences.filter(s => s.id !== item.id) : ANSWER.sentences;
    const { options } = await setup(ok({ sentences: [...rest, item] }));
    const before = readFileSync(options.dataFile, 'utf8');
    await assert.rejects(seedJa(options), ModelError, why);
    assert.equal(readFileSync(options.dataFile, 'utf8'), before, why);
  }
});

test('the model is asked for one ruby per sentence: every kanji run with its reading in brackets', async () => {
  const { cli, options } = await setup();
  await seedJa(options);
  const args = readFileSync(join(cli.dir, 'args'), 'utf8');
  assert.match(args, /"required":\["id","usage","ruby"\]/);
  assert.match(args, /"ruby":\{"type":"string","maxLength":200\}/);
  assert.match(args, /【】/);
});

test('a ruby that is missing, too long, not the sentence, leaves a kanji unread or reads one in romaji drops only that sentence (ruby)', async () => {
  const bad = {
    'no ruby': undefined,
    'too long': `図書館【${'と'.repeat(200)}】で本【ほん】を読【よ】みました。`,
    'another sentence': '図書館【としょかん】で本【ほん】を読【よ】んだ。',
    'a kanji left unread': '図書館【としょかん】で本を読【よ】みました。',
    'a reading in romaji': '図書館【としょかん】で本【hon】を読【よ】みました。',
  };
  for (const [why, ruby] of Object.entries(bad)) {
    const { options } = await setup(answer({ 2: ruby }));
    const { added, dropped } = await seedJa(options);
    assert.deepEqual(added.map(s => s.id), ['tatoeba:1', 'tatoeba:10', 'tatoeba:13'], why);
    assert.deepEqual(dropped, { ...NO_DROPS, none: 1, both: 1, unanswered: 1, ruby: 1 }, why);
    assert.ok(!saved(options.dataFile).some(s => s.id === 'tatoeba:2'), why);
  }
});

test('with the indices file, a reading it confirms is kept, one it contradicts drops (indices), a sentence it lacks is kept', async () => {
  const { options } = await setup(answer({ 13: '父【とう】は台所【だいどころ】にいます。' }));
  const { added, dropped } = await seedJa({ ...options, indices: INDICES });
  // 1 carries 私(わたし); 2 has no entry; 10 has only inflected 来る(くる){来ました} and {来}, which read き here.
  assert.deepEqual(added, [
    record(1, 'ni-destination', [6, 7], ['ni', 'he'], ENG[101]),
    record(2, 'de-place-action', [3, 4], ['de'], ENG[102]),
    record(10, 'de-means', [2, 3], ['de'], ENG[110]),
  ]);
  assert.deepEqual(dropped, { ...NO_DROPS, none: 1, both: 1, unanswered: 1, indices: 1 });
});

test('the indices check goes word by word, in hiragana, and every index line of a sentence counts', async () => {
  for (const [why, ruby, kept] of [
    ['katakana, and one bracket per kanji of a word', '父【チチ】は台【だい】所【どころ】にいます。', true],
    ['only the second index line reads 台所', '父【ちち】は台所【だいところ】にいます。', false],
  ]) {
    const { options } = await setup(answer({ 13: ruby }));
    const { added, dropped } = await seedJa({ ...options, indices: INDICES });
    assert.equal(added.some(s => s.id === 'tatoeba:13'), kept, why);
    assert.equal(dropped.indices, kept ? 0 : 1, why);
  }
});

test('an index word with a particle attached ({私の}) or inflected ({行きます}) is checked on the kanji it shares with the headword, a respelt one ({名前}) on its own kanji', async () => {
  const usage = { 11: 'de-means', 12: 'ni-destination' };
  for (const [id, ruby, kept] of [
    [11, 'これは私【わたし】の本【ほん】です。', true],
    [11, 'これは私【ぼく】の本【ほん】です。', false],
    [1, '私【わたし】は毎日【まいにち】学校【がっこう】に行【おこな】きます。', false],
    [12, 'ここに名前【なまえ】を書【か】いてください。', true],
    [12, 'ここに名前【めいぜん】を書【か】いてください。', false],
  ]) {
    const { options } = await setup(ok({ sentences: ANSWER.sentences.map(s => ({ ...s, ...(usage[s.id] && { usage: usage[s.id] }), ...(s.id === id && { ruby }) })) }));
    const { added, dropped } = await seedJa({ ...options, indices: INDICES });
    assert.equal(added.some(s => s.id === `tatoeba:${id}`), kept, ruby);
    assert.equal(dropped.indices, kept ? 0 : 1, ruby);
  }
});

test('the Japanese seed refuses while the site is running, before asking the model', async t => {
  const { cli, options } = await setup();
  const site = createServer(socket => socket.end());
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  await assert.rejects(seedJa({ ...options, port: site.address().port }), /Stop the site/);
  assert.ok(!existsSync(join(cli.dir, 'args')), 'the model was not asked');
});

test('an unknown point, or ja/ni-de without its files, prints the usage and touches nothing', async () => {
  const script = fileURLToPath(new URL('../scripts/seed.js', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-cli-'));
  // Paths that do not exist: had the script gone on, it would fail reading them, never reach Claude.
  const missing = name => join(dir, name);
  for (const argv of [
    ['--point', 'xx/yy', '--jpn', missing('j'), '--spa', missing('s'), '--links', missing('l'), '--eng', missing('e'), '--data', missing('d.json')],
    ['--point', 'ja/ni-de', '--spa', missing('s'), '--links', missing('l'), '--eng', missing('e'), '--data', missing('d.json')],
  ]) {
    const run = await new Promise(r => execFile(process.execPath, [script, ...argv], (e, stdout, stderr) => r({ code: e?.code, stderr })));
    assert.equal(run.code, 1, argv[1]);
    assert.match(run.stderr, /^Usage: .*--point ja\/ni-de --jpn/ms, argv[1]);
    assert.ok(!existsSync(missing('d.json')), 'no data file was created');
  }
});
