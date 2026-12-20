import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, statSync, lstatSync, utimesSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { slug, links, importGuide } from '../scripts/import-guide.js';

// Ticket 58: the vault's grammar notes copied into grammar/<lang>/guide/. A made-up vault in a tmp folder.
const ES_INDEX = `# Spanish Grammar — Index

**Quick lookup:** [[00 Spanish Conjugation Cheat Sheet]]: every tense.
**Practice log:** [[Language Lab/spanish/Progress|Progress]]

> [!tip] Relearning path
> 1. [[02 Nouns - Gender & Plural]]

## Sounds and **spelling** (Ch. 1)
1. [[01 Pronunciation, Stress & Accents]]: the stress rules
> [!note] Jump ahead to [[02 Nouns - Gender & Plural]]

## Nouns (Ch. 2–6)
2. [[02 Nouns - Gender & Plural]]: gender by ending, see also [[01 Pronunciation, Stress & Accents]]

## Notes to self
Nothing linked here.
`;
const NOTE_01 = `# 01 Pronunciation, Stress & Accents

[[00 Spanish Grammar Index|← Grammar Index]] · next → [[02 Nouns - Gender & Plural]]

| Form | See |
|---|---|
| *el agua* | [[02 Nouns - Gender & Plural|nouns]] |
`;
const NOTE_02 = `# 02 Nouns - Gender & Plural

Back to [[01 Pronunciation, Stress & Accents#Stress|stress]], or [[01 Pronunciation, Stress & Accents]]. Log: [[Language Lab/spanish/Progress|Progress]], [[Missing Note]].
`;
const JA_NOTE = '# 05 Verb Particles (を に へ で) & Transitivity\n\n猫は部屋にいる。\n';
const ZH_INDEX = '# Mandarin Grammar — Index\n\n**Quick lookup:** [[00 Mandarin Grammar Cheat Sheet]]\n\n## A1 — First Sentences\n5. [[05 Negation (不 没)]] — 不 and 没\n';
const ZH_NOTE = '# 05 Negation (不 没)\n\n[[00 Mandarin Grammar Index|← Grammar Index]] · A1\n\n- 我**不**去。 *Wǒ **bù** qù.* — I\'m not going.\n';

function vault() {
  const root = mkdtempSync(join(tmpdir(), 'guide-vault-'));
  const es = join(root, 'spanish', 'grammar');
  const ja = join(root, 'japanese', 'grammar');
  mkdirSync(es, { recursive: true });
  mkdirSync(ja, { recursive: true });
  writeFileSync(join(es, '00 Spanish Grammar Index.md'), ES_INDEX);
  writeFileSync(join(es, '00 Spanish Conjugation Cheat Sheet.md'), '# Spanish Conjugation Cheat Sheet\n\nhablo\n');
  writeFileSync(join(es, '01 Pronunciation, Stress & Accents.md'), NOTE_01);
  writeFileSync(join(es, '02 Nouns - Gender & Plural.md'), NOTE_02);
  writeFileSync(join(ja, '00 Japanese Grammar Index.md'), '# Japanese Grammar — Index\n\n## Ch. 3 — Basic Grammar\n5. [[05 Verb Particles (を に へ で) & Transitivity]]\n');
  // macOS may hand back a decomposed file name; the link in the index is composed.
  writeFileSync(join(ja, '05 Verb Particles (を に へ で) & Transitivity.md'.normalize('NFD')), JA_NOTE);
  const zh = join(root, 'mandarin', 'grammar');   // ticket 63
  mkdirSync(zh, { recursive: true });
  writeFileSync(join(zh, '00 Mandarin Grammar Index.md'), ZH_INDEX);
  writeFileSync(join(zh, '00 Mandarin Grammar Cheat Sheet.md'), '# Mandarin Grammar Cheat Sheet\n\n不 / 没\n');
  writeFileSync(join(zh, '05 Negation (不 没).md'), ZH_NOTE);
  const out = mkdtempSync(join(tmpdir(), 'guide-out-'));
  mkdirSync(join(out, 'es', 'guide'), { recursive: true });
  writeFileSync(join(out, 'es', 'ser-estar.md'), '# ser vs estar\n');
  writeFileSync(join(out, 'es', 'guide', 'stale-note.md'), 'old\n');
  return { root, out };
}
const read = (out, lang, file) => readFileSync(join(out, lang, 'guide', file), 'utf8');

test('I1: a slug is the file name, lowercased, with every other run turned into one dash', () => {
  assert.equal(slug('31 Ser vs Estar'), '31-ser-vs-estar');
  assert.equal(slug('05 Verb Particles (を に へ で) & Transitivity'), '05-verb-particles-transitivity');
  assert.equal(slug('09 Pronoun Position & Order (se lo, leísmo)'), '09-pronoun-position-order-se-lo-leismo');
  assert.equal(slug('15 なる & する with に'), '15-with');
});

test('I2: wikilinks become site links; a note outside the folder keeps only its text', () => {
  const notes = new Map([['01 Pronunciation, Stress & Accents', '01-pronunciation-stress-accents'], ['00 Spanish Grammar Index', '00-spanish-grammar-index']]);
  assert.equal(links('[[01 Pronunciation, Stress & Accents]]', 'es', notes), '[Pronunciation, Stress & Accents](/grammar/es/guide/01-pronunciation-stress-accents)');
  assert.equal(links('[[00 Spanish Grammar Index|← Grammar Index]]', 'es', notes), '[← Grammar Index](/grammar/es/guide/00-spanish-grammar-index)');
  assert.equal(links('[[Language Lab/spanish/01 Pronunciation, Stress & Accents#Stress|stress]]', 'es', notes), '[stress](/grammar/es/guide/01-pronunciation-stress-accents)');
  assert.equal(links('[[Language Lab/spanish/Progress|Progress]] and [[Missing Note]]', 'es', notes), 'Progress and Missing Note');
  assert.equal(links('| a | [[01 Pronunciation, Stress & Accents|b]] |', 'es', notes), '| a | [b](/grammar/es/guide/01-pronunciation-stress-accents) |');
});

test('A2 (ticket 122): a zh link label keeps its number', () => {
  assert.equal(links('[[05 Negation (不 没)]]', 'zh', new Map([['05 Negation (不 没)', '05-negation']])), '[05 Negation (不 没)](/grammar/zh/guide/05-negation)');
});

test('A1 (ticket 122): a ja lesson link loses its number; a note outside the guide keeps its own text (review 122)', () => {
  const notes = new Map([['27 Honorific & Humble (敬語)', '27-honorific-humble']]);
  assert.equal(links('→ [[27 Honorific & Humble (敬語)]]', 'ja', notes), '→ [Honorific & Humble (敬語)](/grammar/ja/guide/27-honorific-humble)');
  assert.equal(links('[[12 Monkeys]] and [[2024 Plan|the plan]]', 'es', notes), '12 Monkeys and the plan');
});

test('I1, I2, I4: every note becomes a page under guide/ with its links rewritten; nothing else is touched', () => {
  const { root, out } = vault();
  const counts = importGuide({ vault: root, out });
  assert.deepEqual(counts, { es: 4, ja: 2, zh: 3 });
  assert.deepEqual(readdirSync(join(out, 'es', 'guide')).sort(), ['00-spanish-conjugation-cheat-sheet.md', '00-spanish-grammar-index.md',
    '01-pronunciation-stress-accents.md', '02-nouns-gender-plural.md', 'guide.json']);
  assert.equal(read(out, 'es', '01-pronunciation-stress-accents.md'), `# Pronunciation, Stress & Accents

[← Grammar Index](/grammar/es/guide/00-spanish-grammar-index) · next → [Nouns - Gender & Plural](/grammar/es/guide/02-nouns-gender-plural)

| Form | See |
|---|---|
| *el agua* | [nouns](/grammar/es/guide/02-nouns-gender-plural) |
`);
  assert.match(read(out, 'es', '02-nouns-gender-plural.md'), /Log: Progress, Missing Note\.$/m);
  assert.equal(read(out, 'ja', '05-verb-particles-transitivity.md'), JA_NOTE.replace('# 05 ', '# '));   // A1
  assert.equal(read(out, 'zh', '05-negation.md'), ZH_NOTE.replace('[[00 Mandarin Grammar Index|← Grammar Index]]', '[← Grammar Index](/grammar/zh/guide/00-mandarin-grammar-index)'));   // S1
  assert.equal(readFileSync(join(out, 'es', 'ser-estar.md'), 'utf8'), '# ser vs estar\n');   // a drill page stays
  assert.equal(existsSync(join(out, 'es', 'guide', 'stale-note.md')), false);              // a renamed note leaves nothing behind
});

test('I3: guide.json holds the index chapters, Quick lookup first, empty chapters left out', () => {
  const { root, out } = vault();
  importGuide({ vault: root, out });
  assert.deepEqual(JSON.parse(read(out, 'es', 'guide.json')), {
    lang: 'es', index: '00-spanish-grammar-index',
    chapters: [
      { title: 'Quick lookup', lessons: [{ slug: '00-spanish-conjugation-cheat-sheet', title: 'Spanish Conjugation Cheat Sheet' }] },
      { title: 'Sounds and spelling (Ch. 1)', lessons: [{ slug: '01-pronunciation-stress-accents', title: 'Pronunciation, Stress & Accents' }] },
      { title: 'Nouns (Ch. 2–6)', lessons: [{ slug: '02-nouns-gender-plural', title: 'Nouns - Gender & Plural' }] },
    ],
  });
  assert.deepEqual(JSON.parse(read(out, 'zh', 'guide.json')), {   // S1
    lang: 'zh', index: '00-mandarin-grammar-index',
    chapters: [
      { title: 'Quick lookup', lessons: [{ slug: '00-mandarin-grammar-cheat-sheet', title: 'Mandarin Grammar Cheat Sheet' }] },
      { title: 'A1 — First Sentences', lessons: [{ slug: '05-negation', title: '05 Negation (不 没)' }] },
    ],
  });
  assert.deepEqual(JSON.parse(read(out, 'ja', 'guide.json')).chapters, [
    { title: 'Ch. 3 — Basic Grammar', lessons: [{ slug: '05-verb-particles-transitivity', title: 'Verb Particles (を に へ で) & Transitivity' }] },
  ]);
});

test('I5: a second run gives byte-identical files', () => {
  const { root, out } = vault();
  importGuide({ vault: root, out });
  const first = readdirSync(join(out, 'es', 'guide')).map(f => read(out, 'es', f));
  importGuide({ vault: root, out });
  assert.deepEqual(readdirSync(join(out, 'es', 'guide')).map(f => read(out, 'es', f)), first);
});

test('I6: a rerun leaves an unchanged page alone, rewrites a changed one and removes whatever the import did not write', () => {
  const { root, out } = vault();
  importGuide({ vault: root, out });
  const same = join(out, 'es', 'guide', '02-nouns-gender-plural.md');
  const changed = join(out, 'es', 'guide', '01-pronunciation-stress-accents.md');
  const old = new Date(2020, 0, 1);
  for (const f of [same, changed, join(out, 'es', 'guide', 'guide.json')]) utimesSync(f, old, old);
  writeFileSync(join(out, 'es', 'guide', 'guide 2.json'), '{}');   // an iCloud conflict copy
  writeFileSync(join(root, 'spanish', 'grammar', '01 Pronunciation, Stress & Accents.md'), `${NOTE_01}\nMore.\n`);
  importGuide({ vault: root, out });
  assert.equal(statSync(same).mtimeMs, old.getTime(), 'iCloud re-syncs every rewritten file, and reads stall meanwhile');
  assert.equal(statSync(join(out, 'es', 'guide', 'guide.json')).mtimeMs, old.getTime());
  assert.notEqual(statSync(changed).mtimeMs, old.getTime());
  assert.match(read(out, 'es', '01-pronunciation-stress-accents.md'), /\nMore\.\n$/);
  assert.equal(existsSync(join(out, 'es', 'guide', 'guide 2.json')), false);
});

test('I6 (review 123): a page name that is a link or a folder, and a guide folder that is a link, become real ones; nothing is written through a link', () => {
  const { root, out } = vault();
  importGuide({ vault: root, out });
  const drill = join(out, 'es', 'ser-estar.md');
  const linked = join(out, 'ja', 'guide', 'guide.json');
  rmSync(linked);
  symlinkSync(drill, linked);   // a write through it would replace the drill page
  const folder = join(out, 'es', 'guide', '02-nouns-gender-plural.md');
  const page = readFileSync(folder, 'utf8');
  rmSync(folder);
  mkdirSync(folder);
  const elsewhere = mkdtempSync(join(tmpdir(), 'guide-elsewhere-'));
  rmSync(join(out, 'zh', 'guide'), { recursive: true });
  symlinkSync(elsewhere, join(out, 'zh', 'guide'));
  importGuide({ vault: root, out });
  assert.equal(readFileSync(drill, 'utf8'), '# ser vs estar\n');
  assert.ok(lstatSync(linked).isFile());
  assert.equal(JSON.parse(readFileSync(linked, 'utf8')).lang, 'ja');
  assert.equal(readFileSync(folder, 'utf8'), page);
  assert.ok(lstatSync(join(out, 'zh', 'guide')).isDirectory());
  assert.deepEqual(readdirSync(elsewhere), []);
  assert.equal(readdirSync(join(out, 'zh', 'guide')).length, 4);
});

test('I6 (review 123): a page is compared byte for byte, so a damaged one is rewritten', () => {
  const { root, out } = vault();
  writeFileSync(join(root, 'spanish', 'grammar', '02 Nouns - Gender & Plural.md'), '# 02 Nouns - Gender & Plural\n\n�\n');
  importGuide({ vault: root, out });
  const file = join(out, 'es', 'guide', '02-nouns-gender-plural.md');
  const right = readFileSync(file);
  writeFileSync(file, Buffer.concat([right.subarray(0, right.length - 4), Buffer.from([0xff, 0x0a])]));   // decodes to the same text
  importGuide({ vault: root, out });
  assert.ok(readFileSync(file).equals(right));
});

test('I4: a missing vault folder or two notes with one slug throw before anything is deleted', () => {
  const { root, out } = vault();
  assert.throws(() => importGuide({ vault: join(root, 'nowhere'), out }), /ENOENT/);
  const bare = vault();   // S1: a vault without mandarin/grammar/ throws too, and deletes nothing
  rmSync(join(bare.root, 'mandarin'), { recursive: true });
  assert.throws(() => importGuide({ vault: bare.root, out: bare.out }), /ENOENT/);
  assert.equal(read(bare.out, 'es', 'stale-note.md'), 'old\n');
  writeFileSync(join(root, 'spanish', 'grammar', '02 Nouns, Gender & Plural.md'), '# twin\n');
  assert.throws(() => importGuide({ vault: root, out }), /same slug 02-nouns-gender-plural/);
  assert.equal(read(out, 'es', 'stale-note.md'), 'old\n');
});
