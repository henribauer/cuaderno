// Lists the sentences of the lessons' fixed sets (practice/es/*.gate.json) that the form check (lib/misformed-es.js) calls
// wrong without a model call. Run after editing a set or the check's list of real words: a correct or acceptable sentence on
// the list is a false alarm (exit 1); a wrong one is the check doing its work.
//   node scripts/check-misformed.js
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERBOS_DIR, formsEs } from '../lib/forms-es.js';
import { formCheck } from '../lib/own-sentence.js';

const SELF = fileURLToPath(import.meta.url);
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** `stopped`: correct or acceptable sentences the check calls wrong; `caught`: wrong ones it calls wrong, each with its hint. */
export function check({ root = ROOT, verbosDir = VERBOS_DIR } = {}) {
  const forms = formsEs(verbosDir), stopped = [], caught = [];
  const dir = join(root, 'practice', 'es');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.gate.json')).sort()) {
    for (const s of JSON.parse(readFileSync(join(dir, f), 'utf8'))) {
      const hint = formCheck(s.sentence, forms);
      if (hint) (s.expected === 'wrong' ? caught : stopped).push(`practice/es/${f}: ${s.sentence} (${hint})`);
    }
  }
  return { stopped, caught };
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) {
  const { stopped, caught } = check();
  if (caught.length) console.log(`Caught:\n${caught.join('\n')}`);
  if (stopped.length) console.log(`False alarms:\n${stopped.join('\n')}`);
  console.log(`${caught.length} wrong sentences caught without a model call, ${stopped.length} false alarms.`);
  if (stopped.length) process.exitCode = 1;
}
