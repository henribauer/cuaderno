import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seed, usages, GRAMMAR } from '../scripts/seed.js';
import { save } from '../lib/store.js';
import { ModelError } from '../lib/claude.js';
import { fake, ok } from './helpers.js';

const SPA = {
  1: 'Mi madre es médica.',
  2: 'El libro está en la mesa.',
  3: 'Ella es de México.',
  4: 'Es lo que es.',                     // two forms: the gap would be unclear
  5: 'Hola, buenos días.',                // no ser or estar
  6: 'Estamos comiendo ahora.',
  7: 'Son las tres.',
  8: 'Está ‮mal.',                   // a bidi override, never shown
  9: 'Fue a la tienda.',                  // "went": the model says none
  10: 'Él está muy cansado hoy.',         // no English translation
  11: 'Esta frase es demasiado larga para una tarjeta de repaso corta.',
  12: 'Estoy en casa.',
  13: 'Soy profesor de música.',          // linked to an English id that is not in the file
  14: 'Su casa está siendo remodelada.',  // estar and ser
  15: 'Si yo fuera tú, no iría.',
  16: 'Ese niño es incapaz de estarse quieto.',   // ser and estar with a pronoun attached
  17: 'Estoy cansado de estárselo repitiendo.',
  18: 'Donde estuvieres, estaré contigo.',
};
const LINKS = [[1, 101], [1, 111], [2, 102], [3, 103], [4, 104], [6, 106], [7, 107], [9, 109], [11, 111], [12, 112], [13, 113], [14, 114], [15, 115], [16, 116], [17, 117], [18, 118]];
const ENG = { 101: 'My mother is a doctor.', 102: 'The book is on the table.', 103: 'She is from Mexico.', 104: 'It is what it is.',
  106: 'We are eating now.', 107: 'It is three o\'clock.', 109: 'He went to the shop.', 111: 'My mom is a doctor.', 112: 'I am at home.',
  114: 'Their house is being remodelled.', 115: 'If I were you, I would not go.',
  116: 'That boy cannot keep still.', 117: 'I am tired of repeating it to him.', 118: 'Wherever you are, I will be with you.' };

// The stand-in model's answer to the first batch; it skips 12 and 15.
const ANSWER = { sentences: [
  { id: 1, usage: 'ser-identity', new_words: ['médica', 'doctor', 'es'] },
  { id: 2, usage: 'estar-location', new_words: ['Mesa'] },
  { id: 3, usage: 'ser-origin', new_words: [] },
  { id: 6, usage: 'estar-progressive', new_words: ['comiendo', 'comiendo'] },
  { id: 7, usage: 'ser-time', new_words: [] },
  { id: 9, usage: 'none', new_words: [] },
] };

function files() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-'));
  const write = (name, rows) => { writeFileSync(join(dir, name), rows.map(r => r.join('\t')).join('\n') + '\n'); return join(dir, name); };
  return {
    spa: write('spa.tsv', Object.entries(SPA).map(([id, text]) => [id, 'spa', text])),
    links: write('links.tsv', LINKS),
    eng: write('eng.tsv', Object.entries(ENG).map(([id, text]) => [id, 'eng', text])),
    dataFile: join(dir, 'data', 'data.json'),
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
const record = (n, usage, form, en, newWords) => ({ id: `tatoeba:${n}`, point: 'es/ser-estar', usage, es: SPA[n], form, en,
  source: `https://tatoeba.org/en/sentences/show/${n}`, licence: 'CC BY 2.0 FR', newWords });

test('sorted sentences are saved with Tatoeba\'s text, source and licence, and only what the model may decide', async () => {
  const { options } = await setup();
  const added = await seed(options);
  const expected = [
    record(1, 'ser-identity', 'es', 'My mother is a doctor.', ['médica']),
    record(2, 'estar-location', 'está', 'The book is on the table.', ['mesa']),
    record(3, 'ser-origin', 'es', 'She is from Mexico.', []),
    record(6, 'estar-progressive', 'Estamos', 'We are eating now.', ['comiendo']),
    record(7, 'ser-time', 'Son', 'It is three o\'clock.', []),
  ];
  assert.deepEqual(saved(options.dataFile), expected);
  assert.deepEqual(added, expected);
});

test('the model is sent short sentences with exactly one ser or estar form and their English, nothing else', async () => {
  const { cli, options } = await setup();
  await seed(options);
  const batch = asked(cli);
  assert.deepEqual(batch.map(s => s.id), [1, 2, 3, 6, 7, 9, 12, 15]);
  assert.deepEqual(batch[0], { id: 1, es: SPA[1], en: ENG[101] }, 'the first English link is used');
  const args = readFileSync(join(cli.dir, 'args'), 'utf8');
  for (const { id } of usages(readFileSync(GRAMMAR, 'utf8'))) assert.ok(args.includes(id), `the prompt names ${id}`);
});

test('a second run adds nothing twice and never brings back a sentence already in the file', async () => {
  const { cli, options } = await setup(ok({ sentences: ANSWER.sentences.filter(s => s.id !== 3) }));
  const flagged = { ...record(3, 'ser-origin', 'es', 'She is from Mexico.', []), flagged: true };
  save(options.dataFile, { cards: [], log: [], sentences: [flagged] });
  await seed(options);
  assert.ok(!asked(cli).some(s => s.id === 3), 'a sentence in the file is not sent again');
  const second = fake(ok({ sentences: [{ id: 12, usage: 'estar-location', new_words: [] }] }));
  await seed({ ...options, bin: second.bin, cwd: second.cwd });
  assert.deepEqual(asked(second).map(s => s.id), [9, 12, 15], 'only sentences the model has not placed yet');
  const ids = saved(options.dataFile).map(s => s.id);
  assert.deepEqual(ids, ['tatoeba:3', 'tatoeba:1', 'tatoeba:2', 'tatoeba:6', 'tatoeba:7', 'tatoeba:12']);
  assert.deepEqual(saved(options.dataFile)[0], flagged, 'what was there is kept as it was');
});

test('a batch is split between ser and estar sentences, spread through the file', async () => {
  const { cli, options } = await setup(ok({ sentences: [] }));
  await seed({ ...options, size: 4 });
  assert.deepEqual(asked(cli).map(s => s.id), [1, 2, 6, 7]);
});

test('a model error saves nothing', async () => {
  const { options } = await setup('exit 3');
  save(options.dataFile, { cards: [], log: [], sentences: [] });
  const before = readFileSync(options.dataFile, 'utf8');
  await assert.rejects(seed(options), ModelError);
  assert.equal(readFileSync(options.dataFile, 'utf8'), before);
});

test('an answer that does not line up with the batch saves nothing, not even its good parts', async () => {
  const bad = {
    'an id it was not sent': { id: 4, usage: 'ser-identity', new_words: [] },
    'an id answered twice': { id: 1, usage: 'estar-state', new_words: [] },
    'a usage the page does not list': { id: 12, usage: 'ser-banana', new_words: [] },
  };
  for (const [why, item] of Object.entries(bad)) {
    const { options } = await setup(ok({ sentences: [...ANSWER.sentences, item] }));
    save(options.dataFile, { cards: [], log: [], sentences: [] });
    const before = readFileSync(options.dataFile, 'utf8');
    await assert.rejects(seed(options), ModelError, why);
    assert.equal(readFileSync(options.dataFile, 'utf8'), before, why);
  }
});

test('the seed refuses while the site is running, before asking the model', async t => {
  const { cli, options } = await setup();
  const site = createServer(socket => socket.end());
  await new Promise(r => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  await assert.rejects(seed({ ...options, port: site.address().port }), /Stop the site/);
  assert.ok(!existsSync(join(cli.dir, 'args')), 'the model was not asked');
  assert.ok(!existsSync(options.dataFile));
});

test('the grammar page lists the six usages once each and credits Tatoeba', () => {
  const page = readFileSync(GRAMMAR, 'utf8');
  assert.deepEqual(usages(page).map(u => u.id),
    ['ser-identity', 'ser-origin', 'ser-time', 'estar-location', 'estar-state', 'estar-progressive']);
  assert.match(page, /Tatoeba/);
  assert.match(page, /CC BY 2\.0 FR/);
  assert.match(page, /https:\/\/tatoeba\.org/);
});

test('run without its files, the script says how to use it', async () => {
  const script = fileURLToPath(new URL('../scripts/seed.js', import.meta.url));
  const err = await new Promise(r => execFile(process.execPath, [script], (e, stdout, stderr) => r({ code: e?.code, stderr })));
  assert.equal(err.code, 1);
  assert.match(err.stderr, /--spa/);
});
