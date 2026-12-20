// Checks every graded text in texts/es/ (ticket 101): format, 95% coverage at the level's band with every outside word glossed,
// forms, copies of guide notes or Tatoeba, English in the questions. Exit 0 when all pass, 1 naming file, line and reason.
//   node scripts/check-texts.js [--texts dir] [--guide dir] [--tatoeba file] [--verbos dir] [--freq file] [--lemmas file]
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { BandMissing, FREQ_FILE, LEMMA_FILE, coverage, load as loadBand } from '../lib/band-es.js';
import { VERBOS_DIR, formsEs } from '../lib/forms-es.js';
import { inNotesOf, plainEs } from '../lib/lesson-kit.js';
import { LEVELS, load } from '../lib/texts.js';
import { words } from '../lib/vocab.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TATOEBA = join(homedir(), 'claude-local', 'raw', 'tatoeba-20261017', 'spa_sentences', 'spa_sentences.tsv');
const SHARE = 0.95;
const norm = s => s.normalize('NFC').trim().toLowerCase();

/** The words a text may treat as names, lower-case: its `names` and the words it capitalises mid-sentence (a line break is a start).
 *  A word the text also writes lower-case is never one (la Zapatería … la zapatería): it needs the band or a gloss (verifier and review
 *  101). Lines must be NFC: the sentence-start test slices the string the matches come from. */
function namesOf(lines, listed = []) {
  const mid = new Set(listed.flatMap(n => norm(n).split(/\s+/u)).filter(Boolean)), lower = new Set();
  for (const l of lines) for (const m of l.matchAll(/[\p{L}\p{M}]+/gu)) {
    if (!/^\p{Lu}/u.test(m[0])) { lower.add(norm(m[0])); continue; }
    const before = l.slice(0, m.index).replace(/[\s"'«»“”‘’()[\]—–-]*$/u, '');
    if (before && !/[.!?¿¡…:]$/u.test(before) && m[0] !== m[0].toUpperCase()) mid.add(norm(m[0]));
  }
  return new Set([...mid].filter(w => !lower.has(w)));
}

/** @returns {string[]} one `file[:line]: reason` per stop; line is 1-based. Throws BandMissing or an Error for a missing private file. */
export function check({ texts = join(ROOT, 'texts', 'es'), guide = join(ROOT, 'grammar', 'es', 'guide'), tatoeba = TATOEBA, verbos = VERBOS_DIR, freq = FREQ_FILE, lemmas = LEMMA_FILE } = {}) {
  const files = { freq, lemmas };
  loadBand(files);   // missing lists say so before anything else (C4)
  if (!existsSync(guide) || !readdirSync(guide).some(f => f.endsWith('.md'))) throw new Error(`no guide notes in ${guide}`);   // review 101b: never a silent pass
  const { texts: ok, errors } = load(texts);
  const out = errors.map(e => `${e.file}${e.line === undefined ? '' : `:${e.line + 1}`}: ${e.reason}`);
  if (!ok.length && !errors.length) return [`${texts}: no texts found`];
  if (!ok.length) return out;
  if (!existsSync(tatoeba)) throw new Error(`Tatoeba Spanish sentences missing: ${tatoeba}`);
  const EDGE = '—–\\-«»"“”\'‘’\\s¿¡.!?…';
  const tidy = es => plainEs(es).replace(new RegExp(`^[${EDGE}]+|[${EDGE}]+$`, 'gu'), '');
  const forms = formsEs(verbos), inNotes = inNotesOf(guide, 4);
  const copies = new Set(readFileSync(tatoeba, 'utf8').split(/\r?\n/u).map(r => tidy(r.split('\t')[2] ?? '')).filter(Boolean));
  if (!copies.size) throw new Error(`Tatoeba Spanish sentences unreadable (no id<TAB>lang<TAB>text rows): ${tatoeba}`);   // review 101: never a silent pass
  for (const { file, data: t } of ok) {
    const stop = (line, reason) => out.push(`${file}${line === undefined ? '' : `:${line + 1}`}: ${reason}`);
    const n = LEVELS[t.level], es = t.lines.map(l => l.es.normalize('NFC')), glosses = new Set(Object.keys(t.glosses).map(k => k.normalize('NFC').toLowerCase()));
    const strings = t.questions.flatMap(q => [q.q, ...q.options]).map(x => x.normalize('NFC'));
    const lineOf = (w, list) => list.findIndex(s => words(s).includes(w));
    const extra = namesOf([...es, ...strings], t.names);
    // glossed words never count toward the share; they only excuse an outside word afterwards
    const { share, outside } = coverage(es.join('\n'), n, extra, files);
    if (share < SHARE) stop(undefined, `coverage ${(share * 100).toFixed(1)}% is under 95% at ${t.level} (${n} lemmas)`);
    for (const o of new Map(outside.map(o => [o.word, o])).values()) if (!glosses.has(o.word)) stop(lineOf(o.word, es), `"${o.word}" is outside the ${t.level} band and not glossed`);
    for (const o of new Map(coverage(strings.join('\n'), n, extra, files).outside.map(o => [o.word, o])).values()) if (!glosses.has(o.word)) stop(undefined, `"${o.word}" in a question or option is outside the ${t.level} band and not glossed`);
    const shown = new Set([...es, ...strings].flatMap(words));
    for (const g of glosses) if (!shown.has(g)) stop(undefined, `gloss "${g}" stands in no line, question or option`);
    const ens = new Set(t.lines.map(l => norm(l.en)));
    for (const s of strings) if (ens.has(norm(s))) stop(undefined, `question or option "${s}" is a line's English`);
    es.forEach((l, i) => {
      const bad = forms.misformed(l);
      if (bad) stop(i, `"${bad.word}" is built like a form of ${bad.verb ?? bad.aux} but is none`);
      // each sentence on its own and the whole line (review 101c); dialogue dashes and quotes at the edges don't make a copy new;
      // a sentence with no letters, or under 4 words (¡Hola, Marta!), is never a copy
      const parts = [l, ...l.split(/(?<=[.!?…»"”])\s+/u)].map(tidy).filter(t => /\p{L}/u.test(t) && t.split(/\s+/u).length >= 4);
      if (parts.some(t => inNotes(t))) stop(i, 'line is in a guide note');
      if (parts.some(t => copies.has(t))) stop(i, 'line is a Tatoeba sentence');
    });
  }
  return out;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {   // argv[1] can be a symlinked path, hence realpath
  try {
    const { values: v } = parseArgs({ options: Object.fromEntries(['texts', 'guide', 'tatoeba', 'verbos', 'freq', 'lemmas'].map(k => [k, { type: 'string' }])) });
    const out = check(Object.fromEntries(Object.entries(v)));
    if (out.length) { console.log(out.join('\n')); process.exitCode = 1; } else console.log('All texts pass.');
  } catch (e) {
    console.log(e instanceof BandMissing ? 'download the Spanish word lists first (ticket 100)' : e.message);
    process.exitCode = 1;
  }
}
