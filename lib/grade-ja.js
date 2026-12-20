// Grades one typed answer to a に/で/へ gap sentence on the server alone: no Claude call.
// Trust boundary: `typed` comes from the page; `sentence` is the seed's data (a bad one is a bug, not a user error).
import { refuse } from './refusal.js';

// The hint and the one-line correction per usage of ja/ni-de (grammar/ja/ni-de.md), in the page's order.
export const RULES_JA = {
  'ni-place-exists': ['Something simply is somewhere here. Which particle marks that place?', 'に marks where someone or something is (いる, ある, 住む).'],
  'ni-destination': ['Someone goes or comes somewhere here. Which particle marks where they end up?', 'に marks where a movement ends (行く, 来る, 帰る); へ works too.'],
  'de-place-action': ['Something is done at this place. Which particle marks where an action happens?', 'で marks the place where an action happens.'],
  'de-means': ['This is the tool, vehicle or language used. Which particle marks the means?', 'で marks the means: a tool, a vehicle, a language.'],
};

const PARTICLE = { に: 'ni', ni: 'ni', で: 'de', de: 'de', へ: 'he', he: 'he' };
/** NFKC (full-width to plain), lowercase, no spaces or 。、., katakana to hiragana. Not plain() from grade.js: NFD would split で. */
const normalise = typed => typed.normalize('NFKC').toLowerCase().replace(/[\s。、.]/gu, '')
  .replace(/[ァ-ヶ]/gu, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

/**
 * @param {{form: string, usage: string, accepted: string[]}} sentence `accepted`: the particles that fit, as 'ni', 'de' or 'he'
 * @param {unknown} typed what the learner wrote, in kana or romaji
 * @param {{retry?: boolean}} options retry: a hint was shown for this card already
 * @returns {{verdict: 'correct'|'wrong', rating: 'good'|'hard'|'again'|null, done: boolean, hint?: string, reason?: string, correction?: string}}
 */
export function gradeJa(sentence, typed, { retry = false } = {}) {
  const { id, usage, accepted, form } = sentence;
  if (!Array.isArray(accepted) || !accepted.length || !accepted.every(a => ['ni', 'de', 'he'].includes(a))) throw new TypeError(`Bad accepted set in ${id}`);
  if (!Object.hasOwn(RULES_JA, usage)) throw new TypeError(`No rule for the usage ${usage}.`);
  const [hint, why] = RULES_JA[usage];
  const given = typeof typed === 'string' ? normalise(typed) : '';
  if (!given) refuse(400, 'Type an answer first');
  const mapped = Object.hasOwn(PARTICLE, given) ? PARTICLE[given] : null;
  if (mapped && accepted.includes(mapped)) return { verdict: 'correct', rating: retry ? 'hard' : 'good', done: true };
  if (!mapped && !/^[ぁ-ゖゝゞa-z]+$/u.test(given)) refuse(400, 'Type the particle in kana or romaji');
  return retry
    ? { verdict: 'wrong', rating: 'again', done: true, reason: why, correction: `${form}: ${why}` }
    : { verdict: 'wrong', rating: null, done: false, hint };
}
