import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, lemma, rank, coverage, BandMissing } from '../lib/band-es.js';

const dir = fileURLToPath(new URL('./fixtures/band-es/', import.meta.url));
const files = { freq: dir + 'freq.txt', lemmas: dir + 'lemmas.txt' };

test('forms map to their lemma; unknown forms to themselves; case and BOM/CRLF are handled', () => {
  for (const w of ['hablo', 'hablas', 'habló', 'HABLÓ', 'Habló']) assert.equal(lemma(w, files), 'hablar');
  assert.equal(lemma('perro', files), 'perro');
  assert.equal(lemma('Juan', files), 'juan');
  assert.equal(load(files).lemmas.get('hablo').length, 1);
});

test('ranks sum per lemma, split over a form\'s lemmas', () => {
  assert.deepEqual(['de', 'hablar', 'el', 'lo', 'ir', 'ser'].map(l => rank(l, files)), [1, 2, 3, 4, 5, 6]);
  assert.equal(rank('perro', files), undefined);
});

test('20 words, one outside the band: share 0.95 and the word listed', () => {
  const text = 'hablo '.repeat(19) + 'serpiente';
  const r = coverage(text, 3, new Set(), files);
  assert.equal(r.share, 0.95);
  assert.deepEqual(r.outside, [{ word: 'serpiente', lemma: 'serpiente' }]);
});

test('multi-lemma forms count when any lemma is in the band', () => {
  assert.equal(coverage('fue', 5, new Set(), files).share, 1); // ir is rank 5, ser 6
  assert.equal(coverage('fue', 4, new Set(), files).share, 0);
  assert.equal(coverage('la', 3, new Set(), files).share, 1); // el
});

test('names mid-sentence, numbers, extra, punctuation, empty text', () => {
  assert.deepEqual(coverage('Serpiente hablo Pedro, 12 ÉL.', 2, new Set(), files).outside.map(o => o.word), ['serpiente', 'él']);
  assert.equal(coverage('hablo, serpiente.', 2, new Set(['serpiente']), files).share, 1);
  assert.deepEqual(coverage('', 5, new Set(), files), { share: 1, outside: [] });
  assert.deepEqual(coverage('¡Pedro! ¿Él?', 2, new Set(), files).outside.map(o => o.word), ['pedro', 'él']);
});

test('a sentence start behind a quote, dash, bracket or line break is not a name; 1º is one number', () => {
  const out = t => coverage(t, 2, new Set(), files).outside.map(o => o.word);
  for (const t of ['Fin. "Serpiente".', 'Fin. — Serpiente', 'Fin. (Serpiente)', 'Dijo: "Serpiente', 'Título\nSerpiente', 'Fin.\n\n«Serpiente'])
    assert.ok(out(t).includes('serpiente'), t);
  assert.equal(out('hablo "Serpiente"').includes('serpiente'), false);
  assert.deepEqual(coverage('1º', 2, new Set(), files), { share: 1, outside: [] });
});

test('missing files throw BandMissing', () => {
  const t = mkdtempSync(join(tmpdir(), 'band-'));
  assert.throws(() => load({ freq: join(t, 'nope'), lemmas: files.lemmas }), BandMissing);
});

test('band-es: titles, EE. UU., separated numbers, array extra', () => {
  for (const t of ['Hablé con el Sr. García ayer.', 'Vi a la Dra. García.']) assert.equal(coverage(t, 1500, new Set(), files).outside.some(o => o.word === 'garcía'), false);
  assert.equal(coverage('EE. UU.', 1500, new Set(), files).outside.length, 0);
  assert.equal(coverage('3,5 y 1.000 12/05/2026', 1500, new Set(['y']), files).share, 0.25 + 0.75);
  assert.equal(coverage('zzz', 1, ['zzz'], files).share, 1);
});

test('main session, verifier 100: a form that is itself a lemma counts as one too (casa: casar and casa); a missing text is empty', () => {
  assert.equal(lemma('casa', files), 'casa');
  assert.deepEqual(load(files).lemmas.get('casa'), ['casa', 'casar']);
  assert.ok(rank('casa', files) < rank('casar', files), 'casa takes casas and half of casa');
  assert.deepEqual(coverage(null, 5, new Set(), files), { share: 1, outside: [] });
  assert.deepEqual(coverage(undefined, 5, new Set(), files), { share: 1, outside: [] });
});

test('review 100: 1.º and 2.ª are one number; an empty or unreadable list throws BandMissing, not a share of 0', () => {
  assert.deepEqual(coverage('el 1.º día y la 2.ª vez', 1500, new Set(['día', 'y', 'vez']), files).outside, []);
  const d = mkdtempSync(join(tmpdir(), 'band-'));
  writeFileSync(join(d, 'empty.txt'), '');
  assert.throws(() => load({ freq: join(d, 'empty.txt'), lemmas: files.lemmas }), BandMissing);
  assert.throws(() => load({ freq: files.freq, lemmas: join(d, 'empty.txt') }), BandMissing);
});
