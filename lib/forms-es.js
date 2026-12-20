// Which verb, mood, tense and person is a Spanish form? Read from verbos 0.0.3 (Jehle's verb database, CC BY-NC-SA 3.0),
// unmodified in ~/claude-local/raw/verbos-0.0.3/. Only its JSON is read, never its dist/ code.
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { misformedEs } from './misformed-es.js';

export const VERBOS_DIR = join(homedir(), 'claude-local', 'raw', 'verbos-0.0.3', 'verbs');
export const TENSES = {
  indicativo: ['presente', 'futuro', 'imperfecto', 'preterito', 'condicional'],
  subjuntivo: ['presente', 'imperfecto', 'futuro'],
};
const PERSONS = { yo: '1s', tu: '2s', ud: '3s', nosotros: '1p', vosotros: '2p', uds: '3p' };

// verbos lists 653 verbs; a verb outside them (prestar) has no entry, and its right answer must not read as the wrong tense.
// The regular endings, -ar and -er/-ir together. ponytail: an irregular verb outside verbos is missed; both presents are wide on purpose.
const PRESENT = /(o|as?|es?|[ae]mos|imos|[áé]is|ís|[ae]n)$/;
const ENDINGS = {
  indicativo: {
    presente: PRESENT,
    futuro: /r(é|ás|á|emos|éis|án)$/,
    imperfecto: /(aba|abas|ábamos|abais|aban|ía|ías|íamos|íais|ían)$/,
    preterito: /(é|ó|í|[ai]ste|[ai]steis|[ai]mos|aron|ieron)$/,
    condicional: /r(ía|ías|íamos|íais|ían)$/,
  },
  subjuntivo: {
    presente: PRESENT,
    imperfecto: /(a|á|ie|ié)(ra|ras|ramos|rais|ran|se|ses|semos|seis|sen)$/,
    futuro: /(a|á|ie|ié)(re|res|remos|reis|ren)$/,
  },
};

/**
 * Whether `word` (lower-case NFC) can be a form of that mood and tense. A word verbos lists is one only if its entries say so
 * (iba is no preterite); a word it doesn't list may be a form of a verb it lacks, so it counts when it ends like a regular one.
 */
export function isForm(forms, word, mood, tense) {
  const known = forms.get(word);
  return known ? known.some(e => e.mood === mood && e.tense === tense) : ENDINGS[mood][tense].test(word);
}

/**
 * Map: lower-case NFC form → [{verb, mood, tense, person}], single-word simple tenses only. It also carries `misformed(text)`
 * (lib/misformed-es.js): the first word that is built like a form but is none, which a Map made by hand does not have.
 */
export function formsEs(dir = VERBOS_DIR) {
  let files;
  try { files = readdirSync(dir).filter(f => f.endsWith('.json')); } catch { files = []; }
  if (!files.length) throw new Error(`verbos not found at ${dir}`);
  const map = new Map(), all = [];
  for (const f of files) {
    const data = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (typeof data?.infinitivo !== 'string') throw new TypeError(`verbos file without its infinitive: ${join(dir, f)}`);   // damaged
    all.push(data);
    for (const [mood, tenses] of Object.entries(TENSES)) {
      for (const tense of tenses) {
        // the -se forms count as the imperfect subjunctive
        const keys = mood === 'subjuntivo' && tense === 'imperfecto' ? [tense, 'imperfectoAlt'] : [tense];
        for (const key of keys) {
          for (const [who, person] of Object.entries(PERSONS)) {
            const form = data[mood]?.[key]?.[who];
            if (typeof form !== 'string' || /\s/.test(form.trim()) || !form.trim()) continue;
            const k = form.trim().normalize('NFC').toLowerCase();
            const entry = { verb: data.infinitivo, mood, tense, person };
            const list = map.get(k) ?? [];
            if (!list.some(e => e.verb === entry.verb && e.mood === mood && e.tense === tense && e.person === person)) list.push(entry);
            map.set(k, list);
          }
        }
      }
    }
  }
  map.misformed = misformedEs(all);
  return map;
}
