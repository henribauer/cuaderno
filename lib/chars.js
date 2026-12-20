// The character deck (ticket D, G4, G6): one card per hanzi under zh/char, built on WaniKani's mechanism with FSRS doing the
// scheduling. A character asks its meaning, then its pinyin; a component asks the meaning alone. No model call (Direction 20261020).
// Pure functions over (data, session, now), as in session.js: changes come back as new objects. Trust boundary: `typed` comes from
// the page; the cards are the seed's data.
//
// Character data (components, etymology, definition, pinyin, radical) is extracted and modified from dictionary.txt of Make Me a
// Hanzi, https://github.com/skishore/makemeahanzi, licensed under the GNU Lesser General Public License v3 or any later version.
// It is derived from Unihan (Copyright © 1991-2009 Unicode, Inc.) and CJKlib. Only selected fields were copied; the data has
// been modified. (Before the site is published: ship the LGPL text with this notice and link the unmodified source, ticket 42.)
import { refuse } from './refusal.js';
import { review } from './fsrs.js';
import { HAN, parse, mark } from './pinyin.js';
import { lookup } from './cedict.js';
import { KNOWN_DAYS } from './session.js';
import { share } from './coverage.js';

export const CHARS = 'zh/char';
/** G4: a part unlocks the cards built on it once its FSRS stability reaches this many days. KNOWN_DAYS (21) is another matter. */
export const UNLOCK_DAYS = 7;
/** At most this many characters learned a day; a test-out pass is not counted (G6). */
export const NEW_PER_DAY = 10;   // ponytail: fixed, like Spanish words (D3); make it a setting if it feels wrong in use

const IDS = /[⿰-⿿㇯]/u;   // ideographic description characters: ⿰ ⿱ … say how the parts sit, they are no part
/** The first-level parts of an MMAH decomposition, `？` as null; none for an atom (`？` alone). Unnamed sub-shapes (⿰彳⿱旦寸) are flattened. */
export const parts = decomposition => (decomposition === '？' ? [] : [...decomposition].filter(c => !IDS.test(c)).map(c => (c === '？' ? null : c)));

const words = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/gu, ' ').trim().split(' ').filter(Boolean);
const LEAD = new Set(['to', 'a', 'an', 'the']);
const STOP = new Set([...LEAD, 'of', 'for', 'and', 'or', 'in', 'on', 'at', 'by', 'with', 'some']);
const lead = list => { let i = 0; while (i < list.length - 1 && LEAD.has(list[i])) i++; return list.slice(i); };
/** The typed word `a` is the meaning's word `b`, or one letter added, dropped or changed when `b` has five letters or more. */
function near(a, b) {
  if (a === b) return true;
  if (b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
const lower = e => !/^[A-Z]/u.test(e.pinyin);   // a capital reading is a name (Huán, surname)

/**
 * The card's meanings as word lists: MMAH's definition, plus CC-CEDICT's senses of the character when the server has it.
 * A cross-reference (old form of 貫) is none; the seed gives a part without meanings no card, so it never locks anything.
 */
export function meanings(card, dict) {
  const senses = dict ? lookup(dict, card.char).filter(lower).flatMap(e => e.senses) : [];
  const pieces = (t, on) => {
    const bare = t.replace(/\([^()]*\)/gu, ' ');   // (bound form) individual → individual; a sense that is all brackets keeps its words
    return (/\p{L}/u.test(bare) ? bare : t).split(on);
  };
  // MMAH separates synonyms with commas (clean, pure); a CC-CEDICT sense only with semicolons, its commas join one clause
  // (plural marker for pronouns, and nouns …), so a piece cut there is no meaning. kwukyel: MMAH's label for 丷 and 乛, no English.
  return [...pieces(card.definition, /[,;]/u), ...senses.flatMap(t => pieces(t, /;/u))]
    .filter(p => !HAN.test(p) && !p.includes('[') && !/^\s*surname\b|\bkwukyel\b/iu.test(p)).map(p => lead(words(p))).filter(w => w.length);
}

/** The card's readings, one syllable each, the one it teaches first: MMAH's, then CC-CEDICT's other lowercase ones. */
function readings(card, dict) {
  const all = [...card.pinyin, ...(dict ? lookup(dict, card.char).filter(lower).map(e => e.pinyin) : [])]
    .map(r => parse(r)).filter(s => s?.length === 1).map(([s]) => ({ base: s.base, tone: s.tone || 5 }));
  return all.filter((r, i) => all.findIndex(o => o.base === r.base && o.tone === r.tone) === i);
}

const filled = typed => typeof typed === 'string' && /[\p{L}\p{N}]/u.test(typed);

/**
 * The meaning prompt. Passes when the answer is one of the meanings, or starts one word for word once leading small words
 * are set aside on both sides (future for "in the future"); small words inside count, so come on is not come in.
 * ponytail: no user synonyms; add WaniKani's "add a synonym" if this proves too strict in use.
 * @returns {{verdict: 'correct'|'wrong', reason: string}} shakes (nothing rated) are 400 refusals
 */
export function gradeMeaning(card, typed, dict) {
  if (!filled(typed)) refuse(400, 'Type an answer first');
  if (HAN.test(typed)) refuse(400, 'Switch to ABC and type the meaning');
  const said = lead(words(typed));
  const bare = list => { const i = list.findIndex(w => !STOP.has(w)); return i < 0 ? [] : list.slice(i); };   // in the future → future
  const starts = (a, m) => a.length > 0 && a.length <= m.length && a.every((w, i) => near(w, m[i]));
  const fits = m => (said.length === m.length && starts(said, m)) || starts(bare(said), bare(m));
  const reason = `${card.char} means ${card.definition}.`;
  if (meanings(card, dict).some(fits)) return { verdict: 'correct', reason };
  const syllable = parse(typed);
  if (syllable?.length === 1 && readings(card, dict).some(r => r.base === syllable[0].base)) refuse(400, 'That is the reading. Type the meaning in English');   // R16
  return { verdict: 'wrong', reason };
}

// G4, G10: 不 and 一 are asked in their citation tone, and their spoken (sandhi) tones pass too.
const SANDHI = { 不: [2], 一: [2, 4] };

/**
 * The reading prompt (G4, G7): the reading taught first, any tone when it is neutral; another reading of the character passes
 * with a warning, in its own tone only; the right syllable in a wrong tone is wrong. No tone typed counts as neutral.
 * @returns {{verdict: 'correct'|'alternate'|'wrong', reason: string}} shakes (nothing rated) are 400 refusals
 */
export function gradeReading(card, typed, dict) {
  if (!filled(typed)) refuse(400, 'Type an answer first');
  if (HAN.test(typed)) refuse(400, 'Switch to ABC and type the pinyin');
  const given = parse(typed);
  if (!given) refuse(400, 'Type the pinyin with a tone number, like hao3');
  const [taught, ...others] = readings(card, dict), said = mark(taught), one = given.length === 1 ? given[0] : null;
  if (one?.base === taught.base && (taught.tone === 5 || [taught.tone, ...(SANDHI[card.char] ?? [])].includes(one.tone || 5))) return { verdict: 'correct', reason: `${card.char} is read ${said}.` };
  // Exactly as typed: a neutral other reading (头 tou5) must not let tou1, or a bare tou, through.
  if (one && others.some(r => r.base === one.base && r.tone === one.tone)) return { verdict: 'alternate', reason: `${card.char} has more than one reading; this card asks for ${said}.` };
  if (given.every(s => !s.tone)) refuse(400, 'Add the tone as a number, like hao3');   // a fixed example: the card's own would tell the answer
  return { verdict: 'wrong', reason: one?.base === taught.base ? `Right syllable, wrong tone: ${said}.` : `${card.char} is read ${said}.` };
}

const deck = data => data.cards.filter(c => c.point === CHARS);
const cardOf = (data, char) => data.cards.find(c => c.point === CHARS && c.char === char);
const passed = c => c?.state?.stability >= UNLOCK_DAYS;

/** How many characters had their first review today (local calendar day) and were not tested out (G6: Easy is only a test-out). */
function learnedToday(data, now) {
  const first = new Map();
  for (const e of data.log) if (e.point === CHARS && e.rating && !first.has(e.char)) first.set(e.char, e);   // log is append-only: first wins; a story open is no review
  return [...first.values()].filter(e => e.rating !== 'easy' && new Date(e.at).toDateString() === now.toDateString()).length;
}

/** The cards due now, oldest due first. */
const dueOf = (cards, now) => cards.filter(c => c.state && new Date(c.state.due) <= now).sort((a, b) => (a.state.due < b.state.due ? -1 : a.state.due > b.state.due ? 1 : 0));

/** The new cards whose parts passed, lowest rank first. */
function opening(cards) {
  const byChar = new Map(cards.map(c => [c.char, c]));
  // A ？ part, a part without a card (MMAH gives it no definition) and the card itself never gate: else 不 一 人 有 stay locked.
  const open = c => c.components.every(p => !p || p === c.char || !byChar.has(p) || passed(byChar.get(p)));
  return cards.filter(c => !c.state && open(c)).sort((a, b) => a.rank - b.rank);
}

/** The next card: due ones, oldest due first; then, while the day's limit allows, the lowest-ranked new card whose parts passed. */
function pick(data, now) {
  const cards = deck(data);
  const due = dueOf(cards, now)[0];
  if (due) return due.char;
  if (learnedToday(data, now) >= NEW_PER_DAY) return null;
  return opening(cards)[0]?.char ?? null;
}

/** For the page's progress (ticket E): the cards due now, and the new ones open now up to what the day's limit leaves. Test-outs don't count, so more may come. */
export function today(data, now) {
  const cards = deck(data);
  return { due: dueOf(cards, now).length, fresh: Math.min(Math.max(0, NEW_PER_DAY - learnedToday(data, now)), opening(cards).length) };
}

/**
 * The overview (ticket 98): every card in learning order with its band, the counts, the next 5 new cards in the order the review
 * would serve them (a card locked behind a part isn't offered; `tomorrow` once the day's limit is reached), and what the held and reviewed characters cover of a subtitle
 * corpus when `cov` (lib/coverage.js load()) is there. Reads only: no card or log is written.
 */
export function overview(data, cov, now = new Date()) {
  const cards = deck(data).sort((a, b) => a.rank - b.rank);
  const band = c => (!c.state ? 'not-started' : c.state.stability >= KNOWN_DAYS ? 'holding' : 'learning');
  const cells = cards.map(c => ({ char: c.char, band: band(c), rank: c.rank, pinyin: c.pinyin[0] ?? null, definition: c.definition, components: c.components.filter(Boolean), ...(c.component && { component: true }) }));
  const of = b => cells.filter(c => c.band === b).map(c => c.char);
  const out = {
    total: cards.length,
    counts: { notStarted: of('not-started').length, learning: of('learning').length, holding: of('holding').length },
    next: opening(cards).slice(0, 5).map(c => ({ char: c.char, pinyin: c.pinyin[0] ?? null, definition: c.definition })),
    ...(learnedToday(data, now) >= NEW_PER_DAY && { tomorrow: true }),
    cells,
  };
  const seen = [...of('learning'), ...of('holding')];
  if (cov) out.coverage = { deck: share(cov, cards.map(c => c.char)), ...(seen.length && { seen: share(cov, seen) }), held: share(cov, of('holding')) };
  return out;
}

/** A new session on the deck: no current card. */
export const fresh = () => ({ point: CHARS, current: null });

/** Picks the current card if there is none: `{char, prompt: 'meaning', typed, verdicts}`, or null when nothing is due or new. */
export function next(data, session, now) {
  if (session.current) return session;
  const char = pick(data, now);
  return { ...session, current: char ? { char, prompt: 'meaning', typed: {}, verdicts: {} } : null };
}

/** What the page may see: the character and which prompt, never an answer. `testOut`: a new card asks before it teaches (G6). */
export function show(data, session) {
  const c = session.current;
  if (!c) return null;
  const card = cardOf(data, c.char);
  return { point: CHARS, char: c.char, prompt: c.prompt, component: card.component, testOut: !card.state };
}

/** What a new card teaches (G8): its first-level parts and the etymology's type and parts, never MMAH's free-text hint. */
export function lesson(data, char) {
  const card = cardOf(data, char), e = card.etymology;
  return {
    char, definition: card.definition, pinyin: card.pinyin[0] ?? null,
    components: card.components.map(p => p && { char: p, definition: cardOf(data, p)?.definition ?? null }),
    etymology: e ? { type: e.type, ...(e.semantic && { semantic: e.semantic }), ...(e.phonetic && { phonetic: e.phonetic }) } : null,
  };
}

/**
 * Grades the current prompt. After the last one the card is rated: wrong on either → Again; else Easy on a new card (the test-out
 * pass, G6) and Good on a reviewed one. A new card rated Again also hands back its lesson. A shake throws and changes nothing.
 * @param {Map} [dict] CC-CEDICT (lib/cedict.js load()): more readings and senses that pass; never copied into the data
 * @returns {{data, session, result: {prompt, verdict, reason, done: boolean, rating?: 'again'|'good'|'easy', lesson?: object}}}
 */
export function answer(data, session, typed, now, dict) {
  const c = session.current;
  if (!c) throw new TypeError('No card to answer');
  const card = cardOf(data, c.char);
  const graded = c.prompt === 'meaning' ? gradeMeaning(card, typed, dict) : gradeReading(card, typed, dict);
  const current = { ...c, typed: { ...c.typed, [c.prompt]: typed }, verdicts: { ...c.verdicts, [c.prompt]: graded.verdict } };
  if (c.prompt === 'meaning' && !card.component) return { data, session: { ...session, current: { ...current, prompt: 'reading' } }, result: { prompt: c.prompt, ...graded, done: false } };
  const wrong = Object.values(current.verdicts).includes('wrong');
  const rating = wrong ? 'again' : card.state ? 'good' : 'easy';
  const copy = structuredClone(data);
  cardOf(copy, c.char).state = review(card.state, rating, now);
  copy.log.push({ at: now.toISOString(), point: CHARS, char: c.char, typed: current.typed, verdicts: current.verdicts, rating });
  return { data: copy, session: { ...session, current: null }, result: { prompt: c.prompt, ...graded, done: true, rating, ...(!card.state && wrong && { lesson: lesson(data, c.char) }) } };
}

/** At most this many characters in a story of Henri's own. */
export const STORY_MAX = 500;

/**
 * The card's story (G8): Henri's own (`card.story`), else the one written ahead of time (`stories`, from stories/zh-char.json),
 * else null. Never generated (Direction 20261020).
 */
export function story(data, stories, char) {
  const card = cardOf(data, char);
  if (!card) refuse(404, 'Unknown character');
  const own = typeof card.story === 'string';
  return { char, story: own ? card.story : Object.hasOwn(stories, char) ? stories[char] : null, own };
}

/** A story waits until its card is answered: it would tell the answer. */
function answered(session, char) {
  if (session.current?.char === char) refuse(409, 'Answer the card first');
}

/** Opens a card's story and logs the open, so retention with and without a story can be compared (P2). */
export function opened(data, session, stories, char, now) {
  const result = story(data, stories, char);
  answered(session, char);
  return { data: { ...data, log: [...data.log, { at: now.toISOString(), point: CHARS, char, story: 'opened' }] }, result };
}

/** Saves Henri's own story on the card; an empty one removes it, so the written one shows again. */
export function saveStory(data, session, stories, char, text) {
  if (typeof text !== 'string') refuse(400, 'Send the story as text');
  const mine = text.trim();
  if ([...mine].length > STORY_MAX) refuse(400, `Keep the story to ${STORY_MAX} characters`);
  story(data, stories, char);
  answered(session, char);
  const copy = structuredClone(data);
  const card = cardOf(copy, char);
  if (mine) card.story = mine; else delete card.story;
  return { data: copy, result: story(copy, stories, char) };
}
