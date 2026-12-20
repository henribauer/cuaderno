// Ticket 135: a list of Spanish words Henri asked for (his class lists) becomes saved-word cards, each with the example sentence
// the list gives. No model call: meanings and sentences are written ahead and read by Henri. Run it with the site stopped.
//   node scripts/add-words.js --list words.json [--data data.json] [--dry]
// The list is an array of {word, meaning, es, en}. --dry says what a run would do, writes nothing and may run beside the site.
// ponytail: Spanish only; a ja or zh card needs its reading (lib/words.js saveZh, chatSave), add that when a list in them comes.
import { readFileSync, copyFileSync, existsSync, realpathSync, constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { load, save } from '../lib/store.js';
import { PORT, DATA_FILE } from '../server.js';
import { siteStopped } from './seed.js';
import { check, add } from '../lib/class-words.js';

export { LIST, check, add } from '../lib/class-words.js';   // moved to lib/ on 20261206 for the slide import

const SELF = fileURLToPath(import.meta.url);
const two = n => String(n).padStart(2, '0');
const stamp = d => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;   // local time, as the other backups' dates

/**
 * The run. The list is checked whole before anything else, the site must be stopped (it keeps the data in memory and would write
 * its own copy back), and the data file is copied beside itself before the one write. A missing data file is an error: `load` would make an empty one.
 * @returns {Promise<{added: string[], skipped: string[], marked: string[], backup: string|null}>}
 */
export async function addWords({ list, dataFile = DATA_FILE, port = PORT, dry = false, now = new Date() }) {
  const entries = check(JSON.parse(readFileSync(list, 'utf8')));
  if (!existsSync(dataFile)) throw new Error(`No data file at ${dataFile}.`);
  if (!dry) await siteStopped(port, 'the new words');
  const { data, added, skipped, marked } = add(load(dataFile), entries, now);
  if (dry || !(added.length || marked.length)) return { added, skipped, marked, backup: null };
  const backup = `${dataFile}.bak-${stamp(now)}-before-words`;
  copyFileSync(dataFile, backup, constants.COPYFILE_EXCL);   // never over an older copy
  save(dataFile, data);
  return { added, skipped, marked, backup };
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) {
  let values;
  try { ({ values } = parseArgs({ options: { list: { type: 'string' }, data: { type: 'string' }, dry: { type: 'boolean' } } })); } catch {}
  if (!values?.list) { console.error('Usage: node scripts/add-words.js --list words.json [--data data.json] [--dry]'); process.exit(2); }
  try {
    const { added, skipped, marked, backup } = await addWords({ list: values.list, dataFile: values.data, dry: values.dry });
    console.log(`${values.dry ? 'Would add' : 'Added'} ${added.length} ${added.length === 1 ? 'word' : 'words'}.`);
    if (marked.length) console.log(`Saved before by a tap, ${values.dry ? 'would become' : 'now'} class words with their card as it was (${marked.length}): ${marked.join(', ')}`);
    if (skipped.length) console.log(`Class words already, left as they are (${skipped.length}): ${skipped.join(', ')}`);
    if (backup) console.log(`The data file as it was: ${backup}\nStart the site again to serve them.`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
