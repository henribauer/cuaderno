import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { check } from '../scripts/check-texts.js';
import { BandMissing } from '../lib/band-es.js';
import { load, scenarios } from '../lib/texts.js';

const F = fileURLToPath(new URL('./fixtures/', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../scripts/check-texts.js', import.meta.url));
const opts = texts => ({ texts, guide: F + 'texts/guide', tatoeba: F + 'texts/tatoeba.tsv', verbos: F + 'verbos-wide', freq: F + 'band-es/freq.txt', lemmas: F + 'band-es/lemmas.txt' });
const base = () => JSON.parse(readFileSync(F + 'texts/ok.json', 'utf8'));
/** writes text objects (id = file name) into a fresh folder; returns the folder */
const dirOf = (...objs) => {
  const d = mkdtempSync(join(tmpdir(), 'texts-'));
  for (const o of objs) writeFileSync(join(d, `${o.id}.json`), JSON.stringify(o));
  return d;
};
const run = (mod, expect) => {
  const t = base(); mod(t);
  const d = mkdtempSync(join(tmpdir(), 'texts-')); writeFileSync(join(d, 'ok.json'), JSON.stringify(t));
  const out = check(opts(d));
  assert.ok(out.some(l => l.includes(expect)), `${expect} not in ${JSON.stringify(out)}`);
  return out;
};
const story = t => { t.kind = 'story'; delete t.scenario; t.lines.forEach(l => delete l.speaker); };

test('the fixture text passes, as a dialogue and as a story', () => {
  assert.deepEqual(check(opts(dirOf(base()))), []);
  const t = base(); story(t); assert.deepEqual(check(opts(dirOf(t))), []);
});

test('format: each refusal names file, line and reason', () => {
  run(t => { t.lines[2].speaker = undefined; }, 'ok.json:3: a dialogue line needs a speaker');
  run(t => { t.lines[2].speaker = 'Zoe'; }, 'exactly two speakers');
  run(t => { story(t); t.lines[0].speaker = 'A'; }, 'ok.json:1: a story line has no speaker');
  run(t => { delete t.scenario; }, 'needs a scenario');
  run(t => { story(t); t.scenario = base().scenario; }, 'a story has no scenario');
  run(t => { t.scenario.register = 'informal'; }, 'register must be casual or polite');   // Chat takes no other (review 106)
  run(t => { t.questions[0].options.push('x'); }, 'exactly three distinct');
  run(t => { t.questions[0].options[1] = 'la casa'; }, 'exactly three distinct');
  run(t => { t.questions[0].answer = 3; }, 'answer must be');
  run(t => { t.questions[0].line = 5; }, 'line must be an index');
  run(t => { t.minutes = 0; }, 'minutes');
  run(t => { t.level = 'C1'; }, 'level');
  run(t => { t.extra = 1; }, 'unknown field extra');
  run(t => { t.lines[0].foo = 1; }, 'ok.json:1: unknown field in line: foo');
  run(t => { t.id = 'other'; }, 'is not the file name');
});

test('ids are unique and a bad file is named', () => {
  const d = dirOf(base());
  const t = base(); t.id = 'ok'; writeFileSync(join(d, 'dup.json'), JSON.stringify(t)); writeFileSync(join(d, 'broken.json'), '{');
  const { errors } = load(d);
  assert.ok(errors.some(e => e.file === 'broken.json' && /JSON/.test(e.reason)));
  assert.ok(errors.some(e => e.file === 'dup.json' && /not the file name/.test(e.reason)));
});

test('coverage: an unglossed outside word stops, a glossed one passes but never counts toward the share', () => {
  run(t => { t.lines[3].es = 'Hablo de la casa, del perro.'; }, 'ok.json:4: "del" is outside');
  const t = base(); t.lines[3].es = 'Hablo de la casa, de el perro.'; t.glosses = { perro: 'dog' };
  assert.deepEqual(check(opts(dirOf(t))), []);
  // 10 words, 2 outside and glossed: the share is 80%, so the glosses don't rescue it
  const u = base(); u.lines = [{ speaker: 'A', es: 'Hablo de la casa gato perro.', en: 'x' }, { speaker: 'B', es: 'Hablo.', en: 'y' }]; delete u.names; u.glosses = { gato: 'cat', perro: 'dog' }; u.questions.forEach(q => { q.line = 0; });
  assert.ok(check(opts(dirOf(u))).some(l => /coverage .*% is under 95%/.test(l)));
});

test('names: listed or capitalised mid-sentence; a name only at a sentence start is outside', () => {
  const t = base(); t.names = ['Marta']; // Marta stands mid-sentence in line 2; Lucía only starts line 3
  const out = check(opts(dirOf(t)));
  assert.ok(out.some(l => l.includes('"lucía"')) && !out.some(l => l.includes('"marta"')), out.join('\n'));
  
});

test('questions and options: outside words must be glossed, English is refused', () => {
  run(t => { t.questions[0].options[2] = 'el perro'; }, 'in a question or option is outside');
  run(t => { t.questions[0].q = t.lines[0].en; }, "is a line's English");
  run(t => { t.glosses = { perro: 'dog' }; }, 'gloss "perro" stands in no line');
  // review 104: a tap looks the gloss up by the lower-case NFC word, so any other key would never be found
  run(t => { t.glosses = { Casa: 'house' }; }, 'gloss key "Casa" must be lower-case NFC');
  run(t => { t.glosses = { ['canción'.normalize('NFD')]: 'song' }; }, 'must be lower-case NFC');
});

test('forms: escribido, and a copied note line or Tatoeba line', () => {
  const bad = run(t => { t.lines[3].es = 'Hablo de la casa he escribido.'; }, 'ok.json:4: "escribido"');
  assert.ok(bad.length);
  run(t => { t.names = ['Lucía']; t.lines[1].es = 'Hablo de la serpiente y de la casa.'; }, 'ok.json:2: line is in a guide note');
  run(t => { t.names = ['Lucía']; t.lines[1].es = '¡Hablas de la casa!'; }, 'ok.json:2: line is a Tatoeba sentence');
  run(t => { t.names = ['Lucía']; t.lines[1].es = '—¡Hablas de la casa!'; }, 'ok.json:2: line is a Tatoeba sentence');
  run(t => { t.names = ['Lucía']; t.lines[1].es = '«Hablas de la casa.»'; }, 'ok.json:2: line is a Tatoeba sentence');
  run(t => { t.names = ['Lucía']; t.lines[1].es = '—Hablo de la serpiente y de la casa.'; }, 'ok.json:2: line is in a guide note');
  const out = check(opts(dirOf((() => { const t = base(); t.names = ['Lucía']; t.lines[1].es = '...'; return t; })())));
  assert.ok(!out.some(l => l.includes('ok.json:2: line is in')), out.join('\n'));
});

test('missing band files stop; an empty or missing folder stops', () => {
  assert.throws(() => check({ ...opts(dirOf(base())), freq: F + 'nope.txt' }), BandMissing);
  assert.deepEqual(check(opts(join(tmpdir(), 'no-such-texts'))).length, 1);
  assert.match(check(opts(mkdtempSync(join(tmpdir(), 'texts-'))))[0], /no texts found/);
});

test('exit codes and messages', () => {
  const args = d => ['--texts', d, '--guide', F + 'texts/guide', '--tatoeba', F + 'texts/tatoeba.tsv', '--verbos', F + 'verbos-wide', '--freq', F + 'band-es/freq.txt', '--lemmas', F + 'band-es/lemmas.txt'];
  const ok = spawnSync('node', [SCRIPT, ...args(dirOf(base()))], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  const t = base(); t.lines[2].speaker = undefined;
  const no = spawnSync('node', [SCRIPT, ...args(dirOf(t))], { encoding: 'utf8' });
  assert.equal(no.status, 1); assert.match(no.stdout, /ok\.json:3/);
  const miss = spawnSync('node', [SCRIPT, ...args(dirOf(base())).slice(0, -2), '--lemmas', F + 'nope.txt'], { encoding: 'utf8' });
  assert.equal(miss.status, 1); assert.match(miss.stdout, /download the Spanish word lists first \(ticket 100\)/);
  const none = spawnSync('node', [SCRIPT, ...args(join(tmpdir(), 'none-xyz'))], { encoding: 'utf8' });
  assert.equal(none.status, 1);
  const bogus = spawnSync('node', [SCRIPT, '--bogus'], { encoding: 'utf8' });
  assert.equal(bogus.status, 1); assert.doesNotMatch(bogus.stderr, /at /);
});

test('main session, verifier 101: a capital mid-sentence excuses only the name, never the same word written lower-case', () => {
  const t = base(); story(t);
  t.questions[0].options[0] = 'la Zapatería';
  t.lines[0].es = 'Hablo de la zapatería.';
  const out = check(opts(dirOf(t)));
  assert.ok(out.some(l => l.includes('ok.json:1: "zapatería" is outside')), JSON.stringify(out));
  t.lines[0].es = 'Hablo de la casa.';   // written only as a name, it stays a name
  assert.ok(!check(opts(dirOf(t))).some(l => l.includes('zapatería')));
});

test('main session, verifier 101: the note check ignores lines under 4 words, and catches 4 or more', () => {
  const g = mkdtempSync(join(tmpdir(), 'guide-'));
  writeFileSync(join(g, 'n.md'), '- Es mi casa.\n- Hablo de la casa hoy.\n');
  const t = base(); story(t); t.names = ['Lucía'];
  t.lines[0].es = 'Es mi casa.';
  t.lines[1].es = '—Hablo de la casa hoy.';
  const out = check({ ...opts(dirOf(t)), guide: g });
  assert.ok(!out.some(l => l.includes('ok.json:1: line is in a guide note')), JSON.stringify(out));
  assert.ok(out.some(l => l.includes('ok.json:2: line is in a guide note')), JSON.stringify(out));
});

test('review 101: exactly three questions; options distinct ignoring case; every name stands capitalised in a line', () => {
  run(t => { t.questions.pop(); }, 'exactly three questions');
  run(t => { t.questions.push(t.questions[0]); }, 'exactly three questions');
  run(t => { t.questions[0].options[1] = 'La casa'; }, 'exactly three distinct');
  run(t => { t.names = ['gato']; }, 'name "gato" never stands capitalised in a line');
});

test('review 101: an empty or garbled Tatoeba file stops the check; a line under 4 words is never called a Tatoeba copy', () => {
  const d = mkdtempSync(join(tmpdir(), 'tat-')); writeFileSync(join(d, 'empty.tsv'), '');
  assert.throws(() => check({ ...opts(dirOf(base())), tatoeba: join(d, 'empty.tsv') }), /Tatoeba/);
  const t = base(); story(t); t.lines[0].es = 'Habló la serpiente.';
  assert.ok(!check(opts(dirOf(t))).some(l => l.includes('Tatoeba')));
});

test('review 101: run through a symlink, the script still checks (no silent exit 0)', () => {
  const d = mkdtempSync(join(tmpdir(), 'link-'));
  symlinkSync(SCRIPT, join(d, 'check-texts.js'));
  const fixtures = ['--guide', F + 'texts/guide', '--tatoeba', F + 'texts/tatoeba.tsv', '--verbos', F + 'verbos-wide', '--freq', F + 'band-es/freq.txt', '--lemmas', F + 'band-es/lemmas.txt'];   // never the downloaded lists (S8; the check gate's sandbox can't read them)
  const r = spawnSync(process.execPath, [join(d, 'check-texts.js'), '--texts', join(d, 'none'), ...fixtures], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no texts found/);
});

test('review 101b: a listed name the text also writes lower-case excuses nothing; NFD text gives the same verdict as NFC', () => {
  const t = base(); story(t);
  t.names = ['Lucía', 'Zapatería'];
  t.lines[0].es = 'Zapatería cerrada, dijo Lucía.';
  t.lines[1].es = 'Hablo de la zapatería.';
  assert.ok(check(opts(dirOf(t))).some(l => l.includes('"zapatería" is outside')));
  const u = base(); story(u);
  u.lines[0].es = '¿Qué pasó? Zapatería de la casa.';
  const nfc = check(opts(dirOf(u))), nfd = (() => { const v = structuredClone(u); v.lines[0].es = v.lines[0].es.normalize('NFD'); return check(opts(dirOf(v))); })();
  assert.ok(nfc.some(l => l.includes('"zapatería"')), JSON.stringify(nfc));
  assert.deepEqual(nfd.map(l => l.normalize('NFC')), nfc);
});

test('review 101b: missing band lists say so first; a guide folder with no notes stops; a level must be a string', () => {
  assert.throws(() => check({ ...opts(join(tmpdir(), 'none-' + process.pid)), freq: '/nonexistent/freq.txt' }), BandMissing);
  const g = mkdtempSync(join(tmpdir(), 'guide-'));
  assert.throws(() => check({ ...opts(dirOf(base())), guide: g }), /guide notes/);
  run(t => { t.level = ['A2']; }, 'level must be');
});

test('review 101c: a copied sentence inside a longer line still stops it', () => {
  run(t => { t.names = ['Lucía']; t.lines[1].es = 'Hablo de la casa. Hablas de la casa.'; }, 'ok.json:2: line is a Tatoeba sentence');
  run(t => { t.names = ['Lucía']; t.lines[1].es = '¡Hablo de la casa! Hablo de la serpiente y de la casa.'; }, 'ok.json:2: line is in a guide note');
});

test('106: scenarios() gives a dialogue its first speaker as partner and the other as learner, and a story nothing', () => {
  const d = base(), s = base(); s.id = 'story'; story(s);
  const out = scenarios(load(dirOf(d, s)).texts);
  assert.deepEqual(out, [{ id: 'text:ok', label: 'The house', scene: 'a chat at home', goal: 'talk about the house', register: 'casual', lang: 'es', text: 'ok',
    partner: { id: 'text:ok', name: 'Marta', learner: 'Juan' } }]);
});
