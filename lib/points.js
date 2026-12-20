// The grammar points the site teaches, one row per language (Q6). Usage ids are unique across points,
// so a sentence's point follows from its usage. The lesson URL is /grammar/<point>, its page grammar/<point>.md.
import { USAGES, grade } from './grade.js';
import { RULES_JA, gradeJa } from './grade-ja.js';
import { RULES_ZH, gradeZh } from './grade-zh.js';

/**
 * Per-language kit. ruby: which ruby a sentence carries (false, 'furigana', 'pinyin'). words: how word cards work
 * ('sentence' = a word picked from the sentence, 'ruby' = a word picked by its ruby group, null = no card written by the model).
 * lookup: a tapped word shows its CC-CEDICT entry (ticket C), and its Save makes a card from it with no model call (ticket 94).
 */
export const LANGS = {
  es: { name: 'Español', ruby: false, words: 'sentence' },
  ja: { name: '日本語', ruby: 'furigana', words: 'ruby' },
  zh: { name: '中文', ruby: 'pinyin', words: null, lookup: true },
};

/** The language's kit. Throws on anything LANGS does not own itself (so '__proto__' or 'toString' never resolve). */
export function kit(lang) {
  if (Object.hasOwn(LANGS, lang)) return LANGS[lang];
  throw new TypeError(`Unknown language: ${String(lang)}`);
}

/**
 * usages: in the grammar page's order, the order new cards come in. grade: checks one typed answer.
 * vocab: the point of the language's saved-word cards, reviewed in the Words tab (ticket 93).
 */
export const POINTS = {
  'es/ser-estar': { lang: 'es', usages: USAGES, grade, vocab: 'es/vocab' },
  'ja/ni-de': { lang: 'ja', usages: Object.keys(RULES_JA), grade: gradeJa, vocab: 'ja/vocab' },
  'zh/bu-mei': { lang: 'zh', usages: Object.keys(RULES_ZH), grade: gradeZh, vocab: 'zh/vocab' },
};
