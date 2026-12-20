// Ticket 68 (PL5, O9): runs the own-sentence grader (lib/own-sentence.js) over a lesson's fixed set of sentences,
// practice/<lang>/<slug>.gate.json, and writes the lesson's gate entry {agreement, n, at, hash}. Until an entry with
// agreement ≥ 0.9 and the running grader's hash is there, own sentences get feedback only. The real run calls Claude once
// per sentence (30 calls at most, a few minutes) and waits for Henri's go. Rerun it after any change to the grader's prompt.
//   node scripts/check-grader.js --lesson es/16 [--gate <file>]
import { readFileSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ask as claude } from '../lib/claude.js';
import { line } from '../lib/grade.js';
import { TENSES, VERBOS_DIR, formsEs } from '../lib/forms-es.js';
import { GATE_FILE, gateFile as gateOf, slug, targetWord, usages as usagesOf } from '../lib/lesson-kit.js';
import { AGREEMENT, agrees, hashOf, judge, ruleCheck } from '../lib/own-sentence.js';
import { save } from '../lib/store.js';

const SELF = fileURLToPath(import.meta.url);
const ROOT = join(dirname(SELF), '..');
const FIELDS = ['expected', 'needs', 'prompt', 'sentence', 'usage', 'why'];   // why: our note for Henri, never sent
const EXPECTED = ['correct', 'acceptable', 'wrong'];

/**
 * The fixed set's shape: a list of {usage, prompt, needs, sentence, expected, why}, each usage from the usage file. A word
 * lesson's sentence adds words, and its needs may then be empty (ticket 75), as an own item of the pool.
 */
export function checkSet(set, usages) {
  if (!Array.isArray(set) || !set.length) throw new TypeError('The fixed set is not a list of sentences');
  set.forEach((s, k) => {
    const ok = s && typeof s === 'object' && Object.keys(s).filter(f => f !== 'words').sort().join() === FIELDS.join() && usages.some(u => u.id === s.usage)
      && line(s.prompt, 400) && line(s.sentence, 300) && line(s.why, 200) && EXPECTED.includes(s.expected)
      && Array.isArray(s.needs) && s.needs.every(t => Object.hasOwn(TENSES, t?.mood) && TENSES[t.mood].includes(t.tense))
      && (s.words === undefined ? s.needs.length > 0 : Array.isArray(s.words) && s.words.length > 0 && s.words.every(targetWord));
    if (!ok) throw new TypeError(`The fixed set's sentence ${k + 1} is not {${FIELDS.join(', ')}} with a known usage`);
  });
  return set;
}

/**
 * O9: grades every sentence of the lesson's fixed set as the site would and writes the gate entry, other lessons' kept.
 * A sentence the rule check would stop never reaches the grader on the site, so one in the set stops the run before any
 * call. A damaged gate file is left untouched.
 */
export async function checkGrader({ lesson, root = ROOT, gateFile = gateOf(root), verbosDir = VERBOS_DIR, ask = claude, now = new Date() }) {
  const m = /^es\/([1-9]\d{0,2})$/.exec(lesson);
  if (!m) throw new TypeError(`Not a Spanish lesson: ${lesson}`);   // the rule check knows Spanish forms only
  const n = Number(m[1]);
  const base = join(root, 'practice', 'es', slug('es', n, { root }));
  const usages = usagesOf(JSON.parse(readFileSync(`${base}.json`, 'utf8')));
  const set = checkSet(JSON.parse(readFileSync(`${base}.gate.json`, 'utf8')), usages);
  const forms = formsEs(verbosDir);
  set.forEach((s, k) => {
    const hint = ruleCheck(s.sentence, s.needs, forms, s.words);
    if (hint) throw new TypeError(`The fixed set's sentence ${k + 1} fails the rule check (${hint}): ${s.sentence}`);
  });
  let gate = {};
  try { gate = JSON.parse(readFileSync(gateFile, 'utf8')); } catch (err) { if (err.code !== 'ENOENT') gate = null; }
  if (!gate || typeof gate !== 'object' || Array.isArray(gate)) throw new Error(`The gate file is damaged and was left untouched: ${gateFile}`);
  const results = [];
  for (const s of set) {   // ponytail: one call at a time; up to 30 calls take a few minutes, once per grader change
    // retry: true, so a wrong verdict comes back with its correction for the report; the verdict is the same either way
    const out = await judge({ ...s, lesson: n }, s.sentence, usages.find(u => u.id === s.usage), { forms, ask, retry: true });
    results.push({ ...s, verdict: out.verdict, reason: out.reason ?? null, corrected: out.corrected ?? null });
  }
  const entry = { agreement: results.filter(r => agrees(r.expected, r.verdict)).length / results.length, n: results.length, at: now.toISOString(), hash: hashOf(lesson) };
  save(gateFile, { ...gate, [lesson]: entry });
  return { entry, results };
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) {
  let values = {};
  try { ({ values } = parseArgs({ options: { lesson: { type: 'string' }, gate: { type: 'string' } } })); } catch {}
  if (!values.lesson) {
    console.error('Usage: node scripts/check-grader.js --lesson es/16 [--gate <file>]');
    process.exitCode = 1;
  } else {
    checkGrader({ lesson: values.lesson, gateFile: values.gate }).then(({ entry, results }) => {
      for (const r of results) {
        console.log(`${agrees(r.expected, r.verdict) ? '  ' : '✗ '}${r.expected} → ${r.verdict ?? 'no verdict'}: ${r.sentence}`);
        if (r.verdict !== r.expected) console.log(`    ${r.reason}${r.corrected ? ` → ${r.corrected}` : ''}`);
      }
      console.log(`${values.lesson}: ${Math.round(entry.agreement * 1000) / 10}% of ${entry.n} agree; the gate ${entry.agreement >= AGREEMENT ? 'holds' : 'does not hold'}. Written to ${values.gate ?? GATE_FILE}.`);
    }, err => { console.error(err.message); process.exitCode = 1; });
  }
}
