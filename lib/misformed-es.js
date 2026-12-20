// Forms that don't exist (the gate run of 20261102 let comeron, escribido, sacé, piensamos, incluyimos, sintiría, abrido and
// pidid through as right): a word is wrong without a model call when it is built like a form of a verb verbos knows, that
// verb's root plus an ending of its class, and is no form of any verb. So is a participle that agrees after he, has, ha,
// hemos, habéis or han (he vista). Built from the parsed verbos files alone, no word list.
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '');
const tokens = s => s.normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean);
const CLASSES = { ar: 'ar', er: 'er', ir: 'ir', ír: 'ir' };
const AUX = new Set(['he', 'has', 'ha', 'hemos', 'habéis', 'han']);   // the others (había, haya) are also the existential haber: había comida
const MIN_ROOT = 3;
// A plain ending of one or two letters is no evidence: sola, esto, sala, mente, leyes are words, and the verbs they would be a
// form of (soler, estar, salir, mentir, leer) all have a different one. The long and the accented ones are only ever forms.
const SHORT = new Set(['o', 'a', 'e', 'as', 'es', 'an', 'en']);
// Real words that are built like a form of a verb in the list: found by checking every such word against Tatoeba's 442,728
// Spanish sentences (20261102), where they are all there and a form of a verb verbos lacks (digerir, distar, superar) or a noun (andares).
// A word of this kind that Tatoeba lacks would still be called wrong: add it here.
const REAL = new Set(['podrido', 'encías', 'encía', 'recado', 'despiste', 'digiere', 'digiera', 'distaba', 'superé', 'cupido', 'andares']);

/** The cells of a verb's file that hold one word: [mood.tense.person, form], imperatives, gerund and participle included. */
const cells = d => [
  ...['indicativo', 'subjuntivo'].flatMap(m => Object.entries(d[m] ?? {}).flatMap(([t, ps]) => Object.entries(ps ?? {}).map(([p, f]) => [`${m}.${t}.${p}`, f]))),
  ...Object.entries(d.afirmativo ?? {}).map(([p, f]) => [`afirmativo.${p}`, f]),
  ['gerundio', d.gerundio],
  ...String(d.participioPasado ?? '').split(',').map(f => ['participioPasado', f]),   // "imprimido, impreso"
].map(([cell, f]) => [cell, typeof f === 'string' ? f.trim().toLowerCase() : '']).filter(([, f]) => f && !/\s/.test(f));

/**
 * @param {object[]} verbs the parsed verbos files
 * @returns {(text: string) => null | {word: string, verb: string} | {word: string, aux: string}} the first word of `text` that is
 *   no form of `verb` though built like one, or a participle that agrees after `aux`; null when there is none
 */
export function misformedEs(verbs) {
  const known = new Set(), participles = new Set(), ends = { ar: new Map(), er: new Map(), ir: new Map() }, roots = new Map();
  const add = o => (typeof o === 'string' ? tokens(o).forEach(w => known.add(w)) : o && typeof o === 'object' && Object.values(o).forEach(add));
  const kinds = new Map();
  for (const d of verbs) {
    add([d.indicativo, d.subjuntivo, d.afirmativo, d.negativo, d.gerundio, d.participioPasado, d.infinitivo]);
    tokens(String(d.participioPasado ?? '')).forEach(w => participles.add(w));
    const m = /^[a-záéíóúñü]+(ar|er|ir|ír)$/.exec(d.infinitivo);
    if (m) kinds.set(d, { cls: CLASSES[m[1]], root: d.infinitivo.slice(0, -2) });
  }
  // The regular endings, per class and cell: what the regular verbs add to their root.
  for (const [d, { cls, root }] of kinds) {
    if (d.regular !== true) continue;
    for (const [cell, f] of cells(d)) if (f.startsWith(root) && f.length > root.length && !ends[cls].has(cell)) ends[cls].set(cell, f.slice(root.length));
  }
  // The roots of every verb: its forms minus the regular ending of their cell. The -ar/-er mix comeron is an ending as well.
  for (const [d, { cls, root }] of kinds) {
    known.add(root + { ar: 'á', er: 'é', ir: 'í' }[cls]);   // the voseo imperative: hablá, comé, vení
    for (const [cell, f] of cells(d)) {
      const e = ends[cls].get(cell);
      if (e && f.length > e.length && f.endsWith(e) && !roots.has(cls + f.slice(0, -e.length))) roots.set(cls + f.slice(0, -e.length), d.infinitivo);
    }
  }
  const built = Object.fromEntries(Object.entries(ends).map(([cls, cs]) => [cls, [...new Set(cs.values())].concat(cls === 'ar' ? [] : 'eron').filter(e => !SHORT.has(e))]));
  const knownPlain = new Set([...known].map(plain));

  /** The verb `w` is built like a form of, though it is none; null for a word that is a form, a real word or built like none. */
  const formOf = w => {
    if (known.has(w) || REAL.has(w) || knownPlain.has(plain(w))) return null;
    for (const [cls, list] of Object.entries(built)) {
      for (const e of list) {
        const verb = w.length - e.length >= MIN_ROOT && w.endsWith(e) && roots.get(cls + w.slice(0, -e.length));
        if (verb) return verb;
      }
    }
    return null;
  };
  /** The participle `w` is the feminine or plural of, if it is. */
  const agrees = w => {
    const masculine = /(as|os)$/.test(w) ? `${w.slice(0, -2)}o` : w.endsWith('a') ? `${w.slice(0, -1)}o` : null;
    return masculine !== null && participles.has(masculine);
  };

  // A pause (comma, full stop, quote) ends the clause: he, vista is no he vista.
  return text => {
    for (const clause of text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}\s]+/u)) {
      const ws = clause.split(/\s+/).filter(Boolean);
      for (let k = 0; k < ws.length; k++) {
        const verb = formOf(ws[k]);
        if (verb) return { word: ws[k], verb };
        if (k && AUX.has(ws[k - 1]) && agrees(ws[k])) return { word: ws[k], aux: ws[k - 1] };
      }
    }
    return null;
  };
}
