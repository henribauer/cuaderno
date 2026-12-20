import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formsEs, isForm, TENSES } from '../lib/forms-es.js';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('./fixtures/verbos', import.meta.url));
const forms = formsEs(DIR);

test('fui is ir and ser, preterite 1s', () => {
  const e = forms.get('fui');
  assert.ok(e.some(x => x.verb === 'ir' && x.mood === 'indicativo' && x.tense === 'preterito' && x.person === '1s'));
  assert.ok(e.some(x => x.verb === 'ser' && x.mood === 'indicativo' && x.tense === 'preterito' && x.person === '1s'));
});

test('iba is ir imperfect 1s and 3s', () => {
  const e = forms.get('iba');
  for (const person of ['1s', '3s']) assert.ok(e.some(x => x.verb === 'ir' && x.tense === 'imperfecto' && x.mood === 'indicativo' && x.person === person));
});

test('hablase is the imperfect subjunctive of hablar', () => {
  assert.ok(forms.get('hablase').some(x => x.verb === 'hablar' && x.mood === 'subjuntivo' && x.tense === 'imperfecto'));
});

test('habláis is present 2p; no compound forms, no duplicates', () => {
  assert.ok(forms.get('habláis').some(x => x.verb === 'hablar' && x.tense === 'presente' && x.person === '2p'));
  assert.equal(forms.has('he ido'), false);
  for (const list of forms.values()) assert.equal(new Set(list.map(e => JSON.stringify(e))).size, list.length);
  assert.deepEqual(Object.keys(TENSES), ['indicativo', 'subjuntivo']);
});

test('a missing dir throws', () => {
  assert.throws(() => formsEs('/nonexistent/verbos'), /verbos not found at \/nonexistent\/verbos/);
});

test('a verb file without its infinitive is damaged and throws (ticket 67)', async () => {
  const { mkdtempSync, writeFileSync, copyFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'lang-verbos-'));
  copyFileSync(join(DIR, 'ser.json'), join(dir, 'ser.json'));
  writeFileSync(join(dir, 'hablar.json'), '{}');
  assert.throws(() => formsEs(dir), /verbos file without its infinitive: .*hablar\.json/);
});

test('isForm: a listed word is a form of exactly its tenses; one verbos lacks (prestar) is by its regular ending', () => {
  const PRET = ['indicativo', 'preterito'], IMP = ['indicativo', 'imperfecto'];
  assert.equal(isForm(forms, 'fui', ...PRET), true);
  assert.equal(isForm(forms, 'iba', ...PRET), false, 'a listed word never falls back on its ending: iba is no preterite');
  assert.equal(isForm(forms, 'voy', ...PRET), false);
  assert.equal(isForm(forms, 'presté', ...PRET), true);
  assert.equal(isForm(forms, 'prestaron', ...PRET), true);
  assert.equal(isForm(forms, 'prestaba', ...PRET), false, 'the other tense of an unlisted verb is no preterite either');
  assert.equal(isForm(forms, 'prestaba', ...IMP), true);
  for (const w of ['ayer', 'libro', 'cine', 'fuente', 'niño']) assert.equal(isForm(forms, w, ...PRET), false, w);
  for (const [mood, tenses] of Object.entries(TENSES)) for (const tense of tenses) assert.equal(typeof isForm(forms, 'xyz', mood, tense), 'boolean', `${mood} ${tense}`);
});

test('isForm: every tense verbos knows has its regular endings (a regular -ar and -er verb, all six persons)', () => {
  const regular = { // prestar / vender; the subjunctive's -se forms count as the imperfect
    'indicativo presente': ['presto', 'prestas', 'presta', 'prestamos', 'prestáis', 'prestan', 'vendo', 'vendes', 'vende', 'vendemos', 'vendéis', 'venden'],
    'indicativo futuro': ['prestaré', 'prestarás', 'prestará', 'prestaremos', 'prestaréis', 'prestarán'],
    'indicativo imperfecto': ['prestaba', 'prestabas', 'prestábamos', 'prestabais', 'prestaban', 'vendía', 'vendías', 'vendíamos', 'vendíais', 'vendían'],
    'indicativo preterito': ['presté', 'prestaste', 'prestó', 'prestamos', 'prestasteis', 'prestaron', 'vendí', 'vendiste', 'vendió', 'vendimos', 'vendisteis', 'vendieron'],
    'indicativo condicional': ['prestaría', 'prestarías', 'prestaríamos', 'prestaríais', 'prestarían'],
    'subjuntivo presente': ['preste', 'prestes', 'prestemos', 'prestéis', 'presten', 'venda', 'vendas', 'vendamos', 'vendáis', 'vendan'],
    'subjuntivo imperfecto': ['prestara', 'prestaras', 'prestáramos', 'prestarais', 'prestaran', 'prestase', 'prestásemos', 'vendiera', 'vendiéramos', 'vendiese', 'vendiésemos'],
    'subjuntivo futuro': ['prestare', 'prestares', 'prestáremos', 'prestareis', 'prestaren', 'vendiere', 'vendiéremos'],
  };
  for (const [name, list] of Object.entries(regular)) {
    const [mood, tense] = name.split(' ');
    for (const w of list) assert.equal(isForm(forms, w, mood, tense), true, `${w} is ${name}`);
  }
});
