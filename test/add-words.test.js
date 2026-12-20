import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addWords, check, add, LIST } from '../scripts/add-words.js';
import { queue, served, rate } from '../lib/words.js';

// Ticket 135: a list of words becomes saved-word cards with their sentences. Temp files only: no model, no real data, no real site.
const NOW = new Date('2026-11-12T10:00:00');
const entry = (word, es, extra = {}) => ({ word, meaning: 'an English meaning', es, en: 'English.', ...extra });
const LISTED = [
  entry('pagar', 'Quiero pagar con tarjeta.'),
  entry('carnet de identidad', 'Aquí tiene mi Carnet de Identidad.'),
  entry('¿Qué haces?', '¿Qué haces? Soy estudiante.', { meaning: 'What do you do?; What are you doing?' }),
];
const OLD = {
  cards: [
    { point: 'es/vocab', word: 'acuerdo', meaning: 'agreement, accord', sentence: 's1', added: '2026-11-01T10:00:00.000Z', state: null },
    { point: 'es/ser-estar', usage: 'ser-identity', state: null },
  ],
  log: [{ at: '2026-11-01T10:00:00.000Z', point: 'es/ser-estar', usage: 'ser-identity', rating: 'good' }],
  sentences: [{ id: 's1', point: 'es/vocab', es: 'Estoy de acuerdo.', en: 'I agree.', source: 'text' }],
};
async function freePort() {
  const server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  await new Promise(r => server.close(r));
  return port;
}
async function files(list = LISTED, data = OLD) {
  const dir = mkdtempSync(join(tmpdir(), 'lang-words-'));
  const listFile = join(dir, 'list.json'), dataFile = join(dir, 'data.json');
  writeFileSync(listFile, JSON.stringify(list));
  if (data) writeFileSync(dataFile, JSON.stringify(data));
  return { dir, dataFile, options: { list: listFile, dataFile, port: await freePort(), now: NOW } };
}
const backups = dir => readdirSync(dir).filter(f => f.includes('.bak-'));

test('a run adds a card and its sentence per entry at the end, leaves the rest as it was, and keeps the old file beside it', async () => {
  const { dir, dataFile, options } = await files();
  const before = readFileSync(dataFile);
  const out = await addWords(options);
  assert.deepEqual(out.added, ['pagar', 'carnet de identidad', '¿Qué haces?']);
  assert.deepEqual([out.skipped, out.marked], [[], []]);
  const data = JSON.parse(readFileSync(dataFile, 'utf8'));
  assert.deepEqual(data.cards.slice(0, 2), OLD.cards);
  assert.deepEqual(data.log, OLD.log);
  assert.deepEqual(data.sentences.slice(0, 1), OLD.sentences);
  assert.deepEqual(data.cards.slice(2), [
    { point: 'es/vocab', word: 'pagar', meaning: 'an English meaning', sentence: 'class:pagar', list: 'class', added: NOW.toISOString(), state: null },
    { point: 'es/vocab', word: 'carnet de identidad', meaning: 'an English meaning', sentence: 'class:carnet de identidad', list: 'class', added: NOW.toISOString(), state: null },
    { point: 'es/vocab', word: '¿Qué haces?', meaning: 'What do you do?; What are you doing?', sentence: 'class:¿qué haces?', list: 'class', added: NOW.toISOString(), state: null },
  ]);
  assert.deepEqual(data.sentences.slice(1), [
    { id: 'class:pagar', point: 'es/vocab', es: 'Quiero pagar con tarjeta.', en: 'English.', source: 'class' },
    { id: 'class:carnet de identidad', point: 'es/vocab', es: 'Aquí tiene mi Carnet de Identidad.', en: 'English.', source: 'class' },
    { id: 'class:¿qué haces?', point: 'es/vocab', es: '¿Qué haces? Soy estudiante.', en: 'English.', source: 'class' },
  ]);
  assert.equal(LIST, 'class');
  assert.deepEqual(backups(dir), ['data.json.bak-20261112-100000-before-words']);
  assert.deepEqual(readFileSync(out.backup), before);
});

test('a word saved already becomes a class word and keeps the rest of its card (ticket 136); a second run adds nothing, writes nothing and makes no second copy', async () => {
  const { dir, dataFile, options } = await files([...LISTED, entry('acuerdo', 'Tenemos un acuerdo.')]);
  const out = await addWords(options);
  assert.deepEqual([out.marked, out.skipped], [['acuerdo'], []]);
  assert.equal(out.added.length, 3);
  const data = JSON.parse(readFileSync(dataFile, 'utf8'));
  assert.deepEqual(data.cards[0], { ...OLD.cards[0], list: 'class' });
  assert.equal(data.sentences.some(s => s.id === 'class:acuerdo'), false);
  const after = readFileSync(dataFile);
  const again = await addWords({ ...options, now: new Date(NOW.getTime() + 60_000) });
  assert.deepEqual(again, { added: [], skipped: ['pagar', 'carnet de identidad', '¿Qué haces?', 'acuerdo'], marked: [], backup: null });
  assert.deepEqual(readFileSync(dataFile), after);
  assert.equal(backups(dir).length, 1);
});

test('a run that only marks a saved word still writes, with the old file kept beside it', async () => {
  const { dir, dataFile, options } = await files([entry('acuerdo', 'Tenemos un acuerdo.')]);
  const before = readFileSync(dataFile);
  const out = await addWords(options);
  assert.deepEqual([out.added, out.marked, out.skipped], [[], ['acuerdo'], []]);
  assert.deepEqual(readFileSync(out.backup), before);
  const data = JSON.parse(readFileSync(dataFile, 'utf8'));
  assert.deepEqual(data, { ...OLD, cards: [{ ...OLD.cards[0], list: 'class' }, OLD.cards[1]] });
  assert.equal(backups(dir).length, 1);
});

test('the run refuses while the site is up and writes nothing; a dry run may run beside it and writes nothing either', async t => {
  const { dir, dataFile, options } = await files();
  const before = readFileSync(dataFile);
  const site = createServer(socket => socket.end());
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  await assert.rejects(addWords({ ...options, port: site.address().port }), /Stop the site first.*the new words/);
  const dry = await addWords({ ...options, port: site.address().port, dry: true });
  assert.deepEqual(dry, { added: ['pagar', 'carnet de identidad', '¿Qué haces?'], skipped: [], marked: [], backup: null });
  assert.deepEqual(readFileSync(dataFile), before);
  assert.deepEqual(backups(dir), []);
});

test('one bad entry stops the run before anything is written, and the error names it', async () => {
  const good = LISTED[0];
  const bad = [
    [{ ...good, note: 'x' }, /Entry 2 \(pagar\).*nothing else/],
    [{ word: 'pagar', meaning: 'to pay', es: good.es }, /Entry 2 \(pagar\).*nothing else/],
    [{ ...good, meaning: 7 }, /Entry 2 \(pagar\).*text/],
    [{ ...good }, /Entry 2 \(pagar\).*twice/],
    [{ ...good, word: 'PAGAR' }, /Entry 2 \(PAGAR\).*lower case/],
    [entry('Hacienda', 'Trabaja en Hacienda.'), /Entry 2 \(Hacienda\).*lower case/],
    [entry('¿quién?', '¿Quién? No sé.'), /Entry 2 \(¿quién\?\).*bare/],
    [entry('vender', 'Queremos vender más.', { meaning: 'x'.repeat(121) }), /Entry 2 \(vender\).*120/],
    [entry('vender', 'Queremos vender más.', { meaning: 'to sell\nto trade' }), /Entry 2 \(vender\).*one line/],
    [entry('sector', 'Es un sector nuevo.', { meaning: 'sector; branch' }), /Entry 2 \(sector\).*English-first front/],
    [entry('sector', 'Es un sector nuevo.', { meaning: '; branch' }), /Entry 2 \(sector\).*English-first front/],
    [entry('vender', 'Vendemos coches.'), /Entry 2 \(vender\).*does not hold the word/],
    [entry('vender', 'Queremos revender coches.'), /Entry 2 \(vender\).*does not hold the word/],
    [entry('vender', 'Queremos vender más.', { en: '' }), /Entry 2 \(vender\).*one line each/],
    [entry('¿?', '¿? No sé.'), /Entry 2 \(¿\?\).*no letters/],
    ['vender', /Entry 2 \(\?\).*nothing else/],
  ];
  for (const [e, why] of bad) assert.throws(() => check([good, e]), why, JSON.stringify(e));
  assert.throws(() => check([]), /empty/);
  assert.throws(() => check({ word: 'pagar' }), /no array/);
  const { dir, dataFile, options } = await files([good, { ...good, note: 'x' }]);
  const before = readFileSync(dataFile);
  await assert.rejects(addWords(options), /Entry 2/);
  assert.deepEqual(readFileSync(dataFile), before);
  assert.deepEqual(backups(dir), []);
});

test('the list is taken as NFC and trimmed, and a saved word matches whatever its capitals', () => {
  const [e] = check([{ word: ' Buenos días ', meaning: ' good morning ', es: 'Buenos días, señora.', en: ' Good morning, madam. ' }]);
  assert.deepEqual(e, { word: 'Buenos días', meaning: 'good morning', es: 'Buenos días, señora.', en: 'Good morning, madam.' });
  const had = { cards: [{ point: 'es/vocab', word: 'buenos días', meaning: 'm', sentence: 's', added: 'x', state: { due: 'd', reps: 3 }, targetState: { due: 't', reps: 2 }, known: '2026-11-01T10:00:00.000Z' }], log: [], sentences: [] };
  const before = structuredClone(had);
  const out = add(had, [e], NOW);
  assert.deepEqual(had, before);   // review 136: the mark is on the copy, and a reviewed card keeps both schedules and its known mark
  assert.deepEqual([out.marked, out.skipped, out.added], [['Buenos días'], [], []]);
  assert.deepEqual(out.data, { ...had, cards: [{ ...had.cards[0], list: 'class' }] });
  assert.deepEqual(add(out.data, [e], NOW), { data: out.data, added: [], skipped: ['Buenos días'], marked: [] });
  const ja = { cards: [{ point: 'ja/vocab', word: 'pagar', reading: 'x', meaning: 'm', sentence: 's', added: 'x', state: null }], log: [], sentences: [] };
  assert.deepEqual(add(ja, check([LISTED[0]]), NOW).added, ['pagar']);   // another language's word is no match
});

test('a missing data file is an error and none is made; a sentence id in use stops the run', async () => {
  const { dataFile, options } = await files(LISTED, null);
  await assert.rejects(addWords(options), /No data file/);
  assert.equal(existsSync(dataFile), false);
  const taken = { cards: [], log: [], sentences: [{ id: 'class:pagar', point: 'es/vocab', es: 'x', en: 'y', source: 'class' }] };
  assert.throws(() => add(taken, check(LISTED), NOW), /class:pagar is there already/);
  const second = await files(LISTED, taken);
  const before = readFileSync(second.dataFile);
  await assert.rejects(addWords(second.options), /class:pagar/);
  assert.deepEqual(readFileSync(second.dataFile), before);
});

test('a listed word is served on its line and never in the Words tab: new, marked in its sentence, and a rating saves it', async () => {
  const { dataFile, options } = await files();
  await addWords(options);
  const data = JSON.parse(readFileSync(dataFile, 'utf8')), later = new Date(NOW.getTime() + 3_600_000);
  const line = new Set(['pagar', 'carnet de identidad', '¿qué haces?']);
  assert.deepEqual(queue(data, 'es', later).map(u => u.card.word), ['acuerdo']);
  assert.deepEqual(queue(data, 'es', later, line).map(u => u.card.word), ['pagar', 'carnet de identidad', '¿Qué haces?']);
  const [pagar, carnet, haces] = served(data, 'es', later, line);
  assert.deepEqual(pagar.sentence, { id: 'class:pagar', parts: [{ t: 'Quiero ' }, { t: 'pagar', own: true }, { t: ' con tarjeta.' }], en: 'English.', source: 'class', licence: undefined });
  assert.deepEqual(carnet.sentence.parts, [{ t: 'Aquí tiene mi ' }, { t: 'Carnet de Identidad', own: true }, { t: '.' }]);
  assert.deepEqual(haces.sentence.parts, [{ t: '¿Qué haces?', own: true }, { t: ' Soy estudiante.' }]);
  assert.equal(haces.gloss, 'What do you do?');
  const out = rate(data, { card: pagar.card, side: 'target', reps: 0, rating: 'good' }, later);
  assert.ok(out.data.cards[pagar.card].targetState);
  assert.deepEqual(out.data.log.at(-1), { at: later.toISOString(), point: 'es/vocab', word: 'pagar', sentence: 'class:pagar', side: 'target', rating: 'good' });
});
