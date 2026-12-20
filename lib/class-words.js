// Class words (tickets 135, 136; 20261206 import): a checked list of Spanish words becomes University's cards, each with the
// example sentence it comes with. Pure: no file IO, no clock. Used by scripts/add-words.js and the slide import (lib/uni-import.js).
import { line } from './grade.js';
import { VOCAB, MEANING_MAX, norm, whole, words } from './vocab.js';
import { gloss } from './words.js';

export const LIST = 'class';   // the cards' `list` (University's cards, never the Words tab's: lib/words.js queue) and their sentences' `source`
export const WORD_MAX = 60, LINE_MAX = 200;
const FIELDS = 'en,es,meaning,word';

/** The list as the Words tab can take it: every entry NFC and trimmed. Throws a TypeError naming the first entry it can't take. Pure. */
export function check(list) {
  if (!Array.isArray(list) || !list.length) throw new TypeError('The list is no array, or empty.');
  const seen = new Set();
  return list.map((e, i) => {
    const bad = why => { throw new TypeError(`Entry ${i + 1} (${typeof e?.word === 'string' ? e.word : '?'}): ${why}.`); };
    if (!e || typeof e !== 'object' || Object.keys(e).sort().join() !== FIELDS) bad('needs word, meaning, es and en, and nothing else');
    if (Object.values(e).some(v => typeof v !== 'string')) bad('every field is text');
    const [word, meaning, es, en] = [e.word, e.meaning, e.es, e.en].map(v => v.normalize('NFC').trim());
    if (!line(word, WORD_MAX)) bad(`the word is one line of at most ${WORD_MAX} characters`);
    if (!line(meaning, MEANING_MAX)) bad(`the meaning is one line of at most ${MEANING_MAX} characters`);
    if (!line(es, LINE_MAX) || !line(en, LINE_MAX)) bad(`the sentence and its translation are one line each, at most ${LINE_MAX} characters`);
    const parts = words(word);
    if (!parts.length) bad('the word has no letters');
    if (parts.length === 1 && word !== parts[0]) bad('a single word stands bare and in lower case, as a tap saves it');   // or a later tap on it makes a second card
    const front = gloss(meaning, word);
    if (!front.trim() || front.includes('___')) bad('the meaning before its first ";", brackets aside, is the English-first front: it is empty or holds the word itself');
    if (!whole(word).test(es)) bad('the sentence does not hold the word as it is written');   // the card marks it there and blanks it
    if (seen.has(norm(word))) bad('stands twice in the list');
    seen.add(norm(word));
    return { word, meaning, es, en };
  });
}

/**
 * A new data copy with a card and its sentence for each entry, at the end of `cards` and `sentences`; never mutates `data`.
 * A word saved already (any spelling of capitals) keeps its card, its sentence and its schedule: one tapped before becomes the
 * list's (`marked`, ticket 136: the Words tab no longer serves it), one of the list already is named in `skipped`.
 */
export function add(data, entries, now) {
  const copy = structuredClone(data), added = [], skipped = [], marked = [];
  for (const { word, meaning, es, en } of entries) {
    const had = copy.cards.find(c => c.point === VOCAB && norm(c.word) === norm(word));
    if (had) {
      if (had.list) skipped.push(word); else { had.list = LIST; marked.push(word); }
      continue;
    }
    const id = `${LIST}:${norm(word)}`;
    if (copy.sentences.some(s => s.id === id)) throw new Error(`A sentence ${id} is there already, with no card for “${word}”. Nothing was written.`);
    copy.sentences.push({ id, point: VOCAB, es, en, source: LIST });
    copy.cards.push({ point: VOCAB, word, meaning, sentence: id, list: LIST, added: now.toISOString(), state: null });
    added.push(word);
  }
  return { data: copy, added, skipped, marked };
}
