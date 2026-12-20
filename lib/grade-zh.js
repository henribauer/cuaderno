// Grades one pinyin answer to a zh gap sentence on the server alone (5b): no Claude call.
// Trust boundary: `typed` comes from the page; `sentence` is the seed's data (a bad one is a bug, not a user error).
// Tone and syllable are judged apart (G4): a wrong syllable gets the usage's hint first; the right syllable in a wrong tone is Again.
import { refuse } from './refusal.js';
import { gapped } from './grade.js';
import { rubyParts, stripRuby } from './ruby.js';
import { HAN, parse, marked } from './pinyin.js';
import { sandhi, CITATION } from './sandhi.js';

/** The hint and the one-line correction per usage of zh/bu-mei (grammar/zh/bu-mei.md), in the page's order; [hint, why] as in RULES_JA. */
export const RULES_ZH = {
  'bu-shi': ['The verb after the gap is 是. Which negation does 是 take?', '是 only ever takes 不, even about the past.'],
  'bu-other': ['This is about a habit, a plan, a wish or how something is. Which negation fits?', '不 negates habits, the present, plans, wishes and adjectives.'],
  'mei-past': ['This action did not happen, or has not happened yet. Which negation says so?', '没 or 没有 says an action did not happen or has not happened yet.'],
  'mei-you': ['The verb after the gap is 有. Which negation does 有 take?', '有 only ever takes 没: 没有, never 不有.'],
};
// mei-past: 没 and 没有 before a verb say the same, so a gap of either takes the other as an alternate.
// meiyou-dont-have (lesson 04): 我没钱 says what 我没有钱 says; its gaps are all 没有.
const SWAP = { 'mei-past': { 没: '没【méi】有【yǒu】', 没有: '没【méi】' }, 'meiyou-dont-have': { 没有: '没【méi】' } };

// F2: the sentence alone can't settle these readings, so another reading of the character is never marked wrong.
const READINGS = { 了: ['le5', 'liao3'], 得: ['de5', 'de2', 'dei3'], 地: ['de5', 'di4'] };
// ponytail: any full tone passes on a neutral syllable; CC-CEDICT (ticket C) knows the one full tone it has.
const ANY = [1, 2, 3, 4, 5];

/** One ruby reading as { base, tone } with the neutral tone as 5, or null. */
const one = rt => { const s = parse(rt); return s?.length === 1 ? { base: s[0].base, tone: s[0].tone || 5 } : null; };
/** Syllables in marks, as one run (méiyǒu, xī'ān). */
const read = syllables => marked(syllables.map(s => s.base + (s.tone || 5)).join(''));

const badRuby = ({ id }) => new TypeError(`Bad ruby in ${id}`);

function partsOf(sentence) {
  const parts = rubyParts(sentence.ruby, sentence.zh, 'pinyin');
  if (!parts || parts.map(p => p.t).join('') !== sentence.zh) throw badRuby(sentence);   // rubyParts is NFC: offsets of a non-NFC sentence would drift
  return parts;
}

/** One syllable: the reading as written, the tones that pass, and the spoken form the ruby shows (G10). */
function syllable(p, i, parts, shown) {
  const own = one(p.rt), next = one(parts[i + 1]?.rt);
  const spoken = one(shown[i].rt), ruled = shown[i] !== p;   // sandhi hands back a new part only for a 不 or 一 it rewrote
  const tones = new Set(ruled ? [CITATION[p.t], spoken.tone] : own.tone === 5 ? ANY : [own.tone]);   // the rule decides, not the tone the source wrote
  if (own.tone === 3 && next?.tone === 3) tones.add(2);   // P7: a third tone before a third tone is spoken as the 2nd (ní hǎo)
  return { t: p.t, base: own.base, tones, spoken };
}

/** The gap's syllables. */
function gapOf(sentence) {
  gapped(sentence, 'zh');   // a bad gap throws
  const parts = partsOf(sentence), shown = sandhi(parts), [a, b] = sentence.gapAt, gap = [];
  let at = 0;
  parts.forEach((p, i) => {
    const end = at + p.t.length;
    if (end > a && at < b) {
      if (!one(p.rt) || at < a || end > b) throw badRuby(sentence);   // every character of the gap has its own reading
      gap.push(syllable(p, i, parts, shown));
    }
    at = end;
  });
  return gap;
}

/** How the gap's word reads in its sentence, in marks: what a lesson's feedback shows (ticket 85). */
export const readingOf = sentence => read(gapOf(sentence).map(g => g.spoken));

/** The whole sentence's syllables, punctuation left out. */
function wholeOf(sentence) {
  const parts = partsOf(sentence), shown = sandhi(parts);
  return parts.flatMap((p, i) => {
    if (p.rt === undefined ? HAN.test(p.t) : !one(p.rt)) throw badRuby(sentence);
    return p.rt === undefined ? [] : [syllable(p, i, parts, shown)];
  });
}

/** The sentence with its 没 or 没有 gap swapped for the other (SWAP), or null. Run after gapOf, which checks the ruby. */
function swapped(sentence) {
  const { usage, form, zh, ruby, gapAt: [a, b] } = sentence;
  const other = Object.hasOwn(SWAP, usage) && Object.hasOwn(SWAP[usage], form) ? SWAP[usage][form] : null;
  if (!other || zh[b] === '有') return null;   // 没 before 有 is already 没有
  let at = 0, before = '', after = '';
  for (const p of rubyParts(ruby, zh, 'pinyin')) {
    const s = p.rt === undefined ? p.t : `${p.t}【${p.rt}】`;
    if (at < a) before += s; else if (at >= b) after += s;
    at += p.t.length;
  }
  const t = stripRuby(other);
  return { ...sentence, form: t, zh: zh.slice(0, a) + t + zh.slice(b), ruby: before + other + after, gapAt: [a, a + t.length] };
}

/** 'ok', 'alt' (another reading of 了, 得 or 地), 'tone' (right syllable, wrong tone) or 'bad'. A typed tone 0 counts as neutral. */
function judge(g, s) {
  const tone = s.tone || 5;
  if (s.base === g.base && g.tones.has(tone)) return 'ok';
  if (Object.hasOwn(READINGS, g.t) && READINGS[g.t].includes(s.base + tone)) return 'alt';
  return s.base === g.base ? 'tone' : 'bad';
}

/** The typed syllables. The shakes (G4, G7) are 400s: nothing is rated, and the answer stays for another go. */
function pinyinOf(typed) {
  if (typeof typed !== 'string' || !/[\p{L}\p{N}]/u.test(typed)) refuse(400, 'Type an answer first');
  if (HAN.test(typed)) refuse(400, 'Switch to ABC and type the pinyin');
  const given = parse(typed);
  if (!given) refuse(400, 'Type pinyin with tone numbers, like ni3 hao3');
  return given;
}

const TONELESS = 'Add the tones as numbers, like ni3 hao3';

/**
 * @param {{zh: string, ruby: string, form: string, gapAt: [number, number], usage: string}} sentence `ruby`: one pinyin reading per character
 * @param {unknown} typed what the learner wrote: tone numbers or marks (G7)
 * @param {{retry?: boolean}} options retry: a hint was shown for this card already
 * @returns {{verdict: 'correct'|'alternate'|'wrong', rating: 'good'|'hard'|'again'|null, done: boolean, hint?: string, reason?: string, correction?: string}}
 */
export function gradeZh(sentence, typed, { retry = false } = {}) {
  const { usage } = sentence;
  if (!Object.hasOwn(RULES_ZH, usage)) throw new TypeError(`No rule for the usage ${usage}.`);
  const [hint, why] = RULES_ZH[usage];
  return gradeGap(sentence, typed, { hint, why, retry });
}

/**
 * A gap: a lesson's, whose usage brings its own hint and why, or a drill's through gradeZh. Its return is gradeZh's.
 * @param {{zh: string, ruby: string, form: string, gapAt: [number, number], usage: string}} sentence
 * @param {unknown} typed
 * @param {{hint: string, why: string, retry?: boolean}} options
 */
export function gradeGap(sentence, typed, { hint, why, retry = false }) {
  const { form } = sentence;
  const gap = gapOf(sentence), shown = read(gap.map(g => g.spoken));
  const swap = swapped(sentence), other = swap && gapOf(swap);
  const given = pinyinOf(typed);
  // An answer as long as the swapped gap is judged against it: 没有 for 没 is an alternate, its tones count as usual.
  const [g, f] = other && given.length === other.length ? [other, swap.form] : [gap, form], said = g === gap ? shown : read(g.map(x => x.spoken));
  const seen = given.length === g.length ? given.map((s, i) => judge(g[i], s)) : ['bad'];
  const rating = retry ? 'hard' : 'good';
  if (seen.every(v => v === 'ok')) return g === gap
    ? { verdict: 'correct', rating, done: true, reason: `${form} is read ${shown}.` }
    : { verdict: 'alternate', rating, done: true, reason: `${f} says the same here; this sentence has ${form} ${shown}.` };
  if (seen.every(v => v === 'ok' || v === 'alt')) return { verdict: 'alternate', rating, done: true, reason: `${form} can also be read ${read(given)}; this sentence has ${shown}.` };
  if (given.every(s => !s.tone)) refuse(400, TONELESS);   // not right as it stands, so the tones decide
  if (!seen.includes('bad')) return { verdict: 'wrong', rating: 'again', done: true, reason: `Right syllable, wrong tone: ${said}.`, correction: `${f} ${said}: right syllable, wrong tone` };
  return retry
    ? { verdict: 'wrong', rating: 'again', done: true, reason: why, correction: `${form} ${shown}: ${why}` }
    : { verdict: 'wrong', rating: null, done: false, hint };
}

/** A whole sentence typed: what each syllable came to, the slips by character and its place among the sentence's syllables (none when the count is off), and the sentence's pinyin. */
function typedWhole(sentence, typed) {
  const g = wholeOf(sentence), given = pinyinOf(typed), same = given.length === g.length;
  const seen = same ? given.map((s, i) => judge(g[i], s)) : ['bad'];
  const fine = v => v === 'ok' || v === 'alt';
  if (!seen.every(fine) && given.every(s => !s.tone)) refuse(400, TONELESS);
  const slips = same ? g.flatMap((x, i) => (fine(seen[i]) ? [] : [{ t: x.t, at: i, said: read([given[i]]), right: read([x.spoken]) }])) : [];
  return { seen, fine, slips, pinyin: g.map(x => read([x.spoken])).join(' ') };
}

/** A dictation shows what slipped and never rates (PL4). @param {{id: string, zh: string, ruby: string}} sentence */
export function gradeDictation(sentence, typed) {
  const { seen, fine, slips, pinyin } = typedWhole(sentence, typed);
  return { verdict: seen.every(fine) ? 'correct' : 'wrong', rating: null, done: true, slips, pinyin };
}

/**
 * A fix: the whole corrected sentence retyped. Its syllables decide the rating; a wrong tone is marked at no cost (PZ8).
 * @param {{id: string, zh: string, ruby: string}} right the corrected sentence
 * @param {unknown} typed
 * @param {{hint: string, why: string, retry?: boolean}} options
 */
export function gradeFix(right, typed, { hint, why, retry = false }) {
  const { seen, slips, pinyin } = typedWhole(right, typed);
  if (!seen.includes('bad')) return { verdict: 'correct', rating: retry ? 'hard' : 'good', done: true, slips, pinyin };
  return retry
    ? { verdict: 'wrong', rating: 'again', done: true, reason: why, slips, pinyin }
    : { verdict: 'wrong', rating: null, done: false, hint };
}

/** Word tiles: the words in order, spaces aside; one retry, never a rating (PL4). @param {{words: string[]}} item */
export function gradeTiles({ words }, typed, { hint, why, retry = false }) {
  if (typeof typed !== 'string' || !typed.trim()) refuse(400, 'Type an answer first');
  if (typed.replace(/\s/gu, '') === words.join('')) return { verdict: 'correct', rating: null, done: true };
  return retry
    ? { verdict: 'wrong', rating: null, done: true, reason: why }
    : { verdict: 'wrong', rating: null, done: false, hint };
}

/** Choose: one of the two options, never a rating (PL4). @param {{form: string, other: string}} item */
export function gradeChoose({ form, other }, typed) {
  if (typed !== form && typed !== other) refuse(400, 'Pick one of the two');
  return { verdict: typed === form ? 'correct' : 'wrong', rating: null, done: true };
}
