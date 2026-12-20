// The review session: which card comes next, how sentences rotate, what finishing and flagging change.
// Pure functions over (data, session, now): no HTTP, no file IO. They never mutate their arguments;
// changes come back as new objects so the server can save first and swap in afterwards.
import { gapped } from './grade.js';
import { kit, POINTS } from './points.js';
import { review, retrievability } from './fsrs.js';
import { words, inDeck } from './vocab.js';
import { rubyParts } from './ruby.js';
import { sandhi } from './sandhi.js';
import { HAN } from './pinyin.js';
import { segments, JA_VOCAB } from './vocab-ja.js';
import { CHARS } from './chars.js';

export const POINT = 'es/ser-estar';
export const GAP = 3;   // Q9: a missed card is practised again after this many other cards

/** The registered point, or a TypeError: callers check user input before it gets here. */
function pointOf(point) {
  if (!Object.hasOwn(POINTS, point)) throw new TypeError(`Unknown grammar point: ${point}`);
  return POINTS[point];
}

/** A new session on one grammar point: nothing finished, no practice pending, no current item. */
export function fresh(point = POINT) {
  pointOf(point);
  return { point, finished: 0, practice: [], current: null, retry: false };
}

const available = (data, usage) => data.sentences.some(s => s.usage === usage && !s.flagged);
const cardOf = (data, point, usage) => data.cards.find(c => c.point === point && c.usage === usage);
export const sentenceOf = (data, id) => data.sentences.find(s => s.id === id);

/** How many words had their first review on now's calendar day (local time), from the log. `counts` picks the entries that count: class words and tapped words have a cap each (ticket 136). */
export function newToday(data, vocab, now, counts = () => true) {
  const first = new Map();
  for (const e of data.log) {   // log is append-only: first wins. A word and its reading name a card (人気 has two).
    const key = `${e.word}\0${e.reading ?? ''}`;
    if (e.point === vocab && counts(e) && !first.has(key)) first.set(key, e.at);
  }
  return [...first.values()].filter(at => new Date(at).toDateString() === now.toDateString()).length;
}

/** The available sentences of the usage, the one whose latest log entry is oldest first; never-logged ones first, ties in data order. */
function order(data, usage) {
  const last = new Map();
  for (const e of data.log) if (e.usage === usage) last.set(e.sentence, e.at);   // log is append-only: later wins
  return data.sentences.filter(s => s.usage === usage && !s.flagged)
    .map(s => ({ s, at: last.get(s.id) ?? '' })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map(x => x.s);
}
const rotate = (data, usage) => order(data, usage)[0];

/** @returns {{due: number, next: {point: string, usages: number}|null, weakest: {usage: string, retrievability: number}[]}} `due` counts sentences; saved words are the Words tab's (ticket 93). */
export function today(data, now, point = POINT) {
  const usages = pointOf(point).usages.filter(u => available(data, u));
  const cards = usages.map(u => cardOf(data, point, u)).filter(c => c?.state);
  const unseen = usages.filter(u => !cardOf(data, point, u)).length;
  return {
    due: cards.filter(c => new Date(c.state.due) <= now).length,
    next: unseen > 0 ? { point, usages: unseen, total: usages.length } : null,
    // sort is stable and cards are in the point's usage order, so ties keep that order
    weakest: cards.map(c => ({ usage: c.usage, retrievability: retrievability(c.state, now) }))
      .sort((a, b) => a.retrievability - b.retrievability).slice(0, 3),
  };
}

/**
 * Picks the current item if there is none. Returns the new session; `session.current` is a sentence
 * `{usage, sentence: id, practice}` or null (and then the session is reset).
 */
export function next(data, session, now) {
  if (session.current) return session;
  const practice = session.practice.filter(p => available(data, p.usage));
  const pick = (usage, isPractice, list = practice) => ({ ...session, practice: list, retry: false, current: { usage, sentence: rotate(data, usage).id, practice: isPractice } });

  const turn = practice.findIndex(p => session.finished >= p.at);
  if (turn >= 0) return pick(practice[turn].usage, true, practice.filter((_, i) => i !== turn));
  const due = data.cards
    .filter(c => c.point === session.point && c.state && new Date(c.state.due) <= now && available(data, c.usage))
    .sort((a, b) => (a.state.due < b.state.due ? -1 : a.state.due > b.state.due ? 1 : 0))[0];
  if (due) return pick(due.usage, false);
  const unseen = POINTS[session.point].usages.find(u => available(data, u) && !cardOf(data, session.point, u));
  if (unseen) return pick(unseen, false);
  if (practice.length) return pick(practice[0].usage, true, practice.slice(1));
  return fresh(session.point);
}

/** A whole Japanese sentence as word groups (ticket 91), cut where a review cuts it so a word saved there is found again; the gap's text is filled in, with no word. */
export function rubyWhole(data, s) {
  const gapAt = s.gapAt ?? [s.ja.length, s.ja.length];
  const { before, after } = fade(data, wordsAround({ ...s, gapAt }));
  return [...before, ...(gapAt[0] < gapAt[1] ? [{ parts: [{ t: s.ja.slice(...gapAt) }] }] : []), ...after];
}

/** The ruby parts of a Japanese sentence on each side of the gap [a, b): the gapped text is in neither. A ruby part across a cut is a data bug. */
export function rubyAround(s, lang = 'ja') {
  const [a, b] = s.gapAt, text = s[lang];
  let parts = rubyParts(s.ruby, text, kit(lang).ruby);
  if (!parts || parts.map(p => p.t).join('') !== text) parts = [{ t: text }];   // rubyParts is NFC: offsets of a non-NFC sentence would drift
  const before = [], after = [];
  let at = 0;
  for (const p of parts) {
    const end = at + p.t.length;
    const straddles = (cut) => at < cut && cut < end;
    if (p.rt && (straddles(a) || straddles(b))) throw new TypeError(`Ruby crosses the gap in ${s.id}`);
    for (const [list, from, to] of [[before, 0, a], [after, b, Infinity]]) {
      const x = Math.max(at, from), y = Math.min(end, to);
      if (x < y) list.push(p.rt ? p : { t: p.t.slice(x - at, y - at) });
    }
    at = end;
  }
  return { before, after };
}

/** The two halves as word groups (ticket 22): a group with a `word` can be tapped. */
const wordsAround = s => { const { before, after } = rubyAround(s); return { before: segments(before), after: segments(after) }; };

/** Ruby parts (`t` with `rt`) of the ja/vocab cards FSRS holds for at least this long are "known" (ticket 24), and so are zh/char characters (N8). */
export const KNOWN_DAYS = 21;   // ponytail: fixed 21-day threshold; make it a setting if it feels wrong in use.
const keyOf = (point, p) => (point === CHARS ? p.t : `${p.t}\0${p.rt}`);
/** The keys of `point`'s mature cards: a zh/char card's character (also the reading pile's known characters, ticket F), a ja/vocab card's ruby parts. */
export const known = (data, point = JA_VOCAB) => new Set(data.cards.filter(c => c.point === point && c.state?.stability >= KNOWN_DAYS)
  .flatMap(c => (point === CHARS ? [c.char] : c.parts.filter(p => p.rt).map(p => keyOf(point, p)))));
/** Marks `known: true` on each ruby part of the word groups whose key a mature card of `point` has: a ja/vocab card's ruby parts, a zh/char card's character. Nothing else changes. */
function fade(data, { before, after }, point = JA_VOCAB) {
  const have = known(data, point);
  if (!have.size) return { before, after };
  const mark = list => list.map(g => ({ ...g, parts: g.parts.map(p => (p.rt && have.has(keyOf(point, p)) ? { ...p, known: true } : p)) }));
  return { before: mark(before), after: mark(after) };
}

/**
 * One half's pinyin parts, covering [from, to) of the sentence, as the seed's CEDICT words (ticket C): one group per word,
 * `word` on a group with Han. A pinyin part holds one character; a text part is split into its characters first.
 */
export function inWords(parts, words, from, to, id) {
  const units = parts.flatMap(p => (p.rt ? [p] : [...p.t].map(t => ({ t }))));
  const groups = [];
  let at = 0, u = 0, o = from;   // at: where the word starts in the sentence; o: where units[u] does
  for (const w of words) {
    const end = at + w.length;
    if (at >= from && end <= to) {
      const own = [];
      for (; o < end; o += units[u++].t.length) own.push(units[u]);
      groups.push({ parts: own, ...(HAN.test(w) && { word: w }) });
    } else if (at < to && end > from) throw new TypeError(`A word crosses the gap in ${id}`);
    at = end;
  }
  return groups;
}

/**
 * The pinyin halves with 不 and 一 as spoken (G10), in word groups where the seed saved the words. The gap goes in as Han
 * without a reading, so a 不 or 一 next to it keeps its citation tone and never tells the answer's.
 */
function spokenAround(s, lang) {
  const { before, after } = rubyAround(s, lang), all = sandhi([...before, { t: s[lang].slice(...s.gapAt) }, ...after], s.words);
  const [a, b] = s.gapAt, front = all.slice(0, before.length), back = all.slice(before.length + 1);
  if (!s.words) return { before: [{ parts: front }], after: [{ parts: back }] };
  if (s.words.join('') !== s[lang]) throw new TypeError(`Bad words in ${s.id}`);
  return { before: inWords(front, s.words, 0, a, s.id), after: inWords(back, s.words, b, s[lang].length, s.id) };
}

/** A Mandarin gap's two halves as a review shows them (ticket 85): 不 and 一 as spoken, known characters faded, the gap's own readings in neither. */
export const spokenHalves = (data, s) => fade(data, spokenAround(s, 'zh'), CHARS);
/** A whole Mandarin sentence as a review half shows (ticket F): its CEDICT word groups, 不 and 一 as spoken, known characters faded. An empty gap at the end leaves it all before. */
export const spokenWhole = (data, s) => fade(data, spokenAround({ ...s, gapAt: [s.zh.length, s.zh.length] }, 'zh'), CHARS).before;

/** What the page may see of an item: never the answer (`form`). */
export function show(data, session) {
  const c = session.current;
  if (!c) return null;
  const s = sentenceOf(data, c.sentence);
  const { lang } = POINTS[session.point], k = kit(lang), gl = lang === 'zh' ? lang : undefined;   // es/ja: gapped() reads the sentence's own shape, as before
  const shown = k.words ? words(gapped(s, gl)) : [];
  const suggested = (s.newWords ?? []).filter(w => shown.includes(w) && !inDeck(data, w));
  const ruby = !k.ruby || !s.gapAt ? null : k.ruby === 'pinyin' ? fade(data, spokenAround(s, lang), CHARS) : fade(data, wordsAround(s));
  return { point: session.point, lang, name: kit(lang).name, usage: c.usage, sentence: { id: s.id, gap: gapped(s, gl), en: s.en, source: s.source, licence: s.licence }, practice: c.practice, retry: session.retry, suggested, ...(ruby && { ruby }), ...(k.lookup && { lookup: true }) };
}

/** After a grade() result: `{data, session}` changed, or the inputs themselves when nothing is final yet. */
export function finish(data, session, result, typed, now) {
  const { current } = session;
  if (!result.done) return { data, session: result.verdict ? { ...session, retry: true } : session };
  const copy = structuredClone(data);
  const s = sentenceOf(copy, current.sentence);
  if (!current.practice) {
    const card = cardOf(copy, session.point, current.usage);
    const state = review(card?.state ?? null, result.rating, now);
    if (card) card.state = state; else copy.cards.push({ point: session.point, usage: current.usage, state });
  }
  copy.log.push({ at: now.toISOString(), point: session.point, usage: current.usage, sentence: s.id, typed, verdict: result.verdict, rating: result.rating, practice: current.practice });
  const finished = session.finished + 1;
  const missed = result.rating === 'again' && !current.practice;
  const practice = missed ? [...session.practice, { usage: current.usage, sentence: current.sentence, at: finished + GAP }] : session.practice;
  return { data: copy, session: { ...session, finished, practice, current: null, retry: false } };
}

/** Flags a sentence for good (keeps the first date). Null when the id is unknown or belongs to another point. */
export function flag(data, session, id, now) {
  const found = sentenceOf(data, id);
  if (!found || !POINTS[session.point].usages.includes(found.usage)) return null;
  const copy = structuredClone(data);
  const s = sentenceOf(copy, id);
  s.flagged ??= now.toISOString();
  const hit = session.current?.sentence === id;
  return { data: copy, session: hit ? { ...session, current: null, retry: false } : session };
}
