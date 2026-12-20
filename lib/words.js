// Saved words as flashcards (ticket 91, W13–W17). A word has two schedules on its one card: `state` English-first, `targetState`
// target-first; a missing one was never reviewed, so there is no migration. Pure over (data, now): no model, no audio, no file IO.
import { randomUUID } from 'node:crypto';
import { LANGS, POINTS } from './points.js';
import { preview, reviewSeeded } from './fsrs.js';
import { newToday, rubyWhole, spokenWhole, KNOWN_DAYS } from './session.js';
import { blanked, norm, savedWord, whole, wordIn, MEANING_MAX } from './vocab.js';
import { reading as readingOf } from './vocab-ja.js';
import { entryFor, segment, senses } from './cedict.js';
import { said, wordGroups } from './chat.js';
import { line as oneLine } from './grade.js';
import { HAN, parse } from './pinyin.js';
import { refuse, Refusal } from './refusal.js';
import { rubyParts, spoken } from './ruby.js';

export const NEW_PER_DAY = 20;   // W10: per language; 10 until ticket 135 (Henri, 20261112)
const FIELD = { target: 'targetState', english: 'state' };
const RATING_NAMES = ['again', 'hard', 'good', 'easy'];

const vocabOf = lang => Object.values(POINTS).find(p => p.lang === lang)?.vocab;
const langOf = point => Object.values(POINTS).find(p => p.vocab === point)?.lang;
const seedOf = (c, side) => `${c.word}/${c.reading ?? ''}/${side}`;
const sentenceOf = (data, c) => data.sentences.find(s => s.id === c.sentence);
const nameOf = e => `${e.word}\0${e.reading ?? ''}`;   // a card's, or a log entry's: a word and its reading name a card
/** Whether a card can be served: its sentence is there and not flagged, or it is one of your own words added with no sentence (lib/own-words.js). */
const servable = (data, c) => (c.own && !c.sentence) || Boolean(sentenceOf(data, c) && !sentenceOf(data, c).flagged);

/** The side up at `now`, or null. A side never reviewed goes first, so a new word starts target-first and turns English-first the next day; then the older due side. The other side reviewed today holds a side back (W16). */
function upNext(c, now) {
  const today = s => s?.lastReview && new Date(s.lastReview).toDateString() === now.toDateString();
  const isDue = s => new Date(s.due) <= now;
  if (!c.targetState && !c.state) return { side: 'target', at: c.added, isNew: true };
  if (!c.targetState) return today(c.state) ? null : { side: 'target', at: c.added };
  if (!c.state) {
    if (!today(c.targetState)) return { side: 'english', at: c.added };
    return isDue(c.targetState) ? { side: 'target', at: c.targetState.due } : null;
  }
  const up = ['target', 'english'].filter(side => {
    const other = side === 'target' ? c.state : c.targetState;
    return isDue(c[FIELD[side]]) && !today(other);
  }).map(side => ({ side, at: c[FIELD[side]].due }));
  return up.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))[0] ?? null;
}

/**
 * What's up today in one language: due first, oldest first, then new words in saved order, as many as today's cap leaves (W10, W16).
 * A list's cards (`list`, a class list from scripts/add-words.js) are learned in University and have a queue of their own (ticket 136):
 * `only`, a set of words in lower case (`norm`), serves the list cards among them and nothing else; without it no list card is ever up.
 * 20261206 (Henri): the two share one cap of NEW_PER_DAY new words a day, counted over all the language's first reviews, and
 * University goes first: the Words tab gets only what the class words still new leave. Due reviews are never capped.
 */
export function queue(data, lang, now, only = null) {
  const vocab = vocabOf(lang);
  if (!vocab) return [];
  const mine = c => (only ? Boolean(c.list) && only.has(norm(c.word)) : !c.list);
  const up = data.cards.flatMap((card, i) => {
    if (card.point !== vocab || card.known || card.aside || !mine(card)) return [];
    const next = servable(data, card) ? upNext(card, now) : null;
    return next ? [{ card, i, ...next }] : [];
  });
  const due = up.filter(u => !u.isNew).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const left = Math.max(0, NEW_PER_DAY - newToday(data, vocab, now));
  const fresh = [...up.filter(u => u.isNew && u.card.own), ...up.filter(u => u.isNew && !u.card.own)];   // your own words first: you met them, so they matter now
  if (only) return [...due, ...fresh.slice(0, left)];
  // University first: the class words still new and servable keep their share of today's budget
  const waiting = data.cards.filter(c => c.point === vocab && c.list && !c.known && !c.aside && !c.state && !c.targetState && servable(data, c)).length;
  return [...due, ...fresh.slice(0, Math.max(0, left - waiting))];
}

/** A wait as a button says it: 1m, 10m, 2h, 4d, 3mo, 1y. */
export function span(ms) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min}m`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  return months < 12 ? `${months}mo` : `${Math.round(days / 365)}y`;
}

/** The English-first front (W15): the meaning before its first `;`, no brackets, the word itself blanked. Never empty. */
export function gloss(meaning, word) {
  const first = meaning.split(';')[0];
  return blanked(first.replace(/\s*\([^)]*\)/g, '').trim() || first, word);   // a sense all in brackets (了: completed action marker) keeps them
}

/** The ruby's reading of [at, end) of a Mandarin sentence, in citation tones. */
function rubyIn({ zh, ruby }, at, end) {
  let o = 0;
  return (rubyParts(ruby, zh, 'pinyin') ?? []).flatMap(p => { const here = o; o += p.t.length; return p.rt && here >= at && here < end ? [p.rt] : []; }).join('');
}

/**
 * A Mandarin sentence's parts: the word by its word group and reading, so neither 是 in 是的 nor hái beside a saved huán is it.
 * A word tapped beside a gap can be no word of the whole sentence (有 in 没有): then by the place it was tapped at.
 */
/** Whether a sentence's ruby reads as a card's reading: syllable by syllable, a neutral tone on either side passing (xǐhuān, CC-CEDICT's xǐhuan), other tones not (hǎo, hào). */
function readsAs(ruby, reading) {
  const a = parse(ruby), b = parse(reading), soft = t => t === 0 || t === 5;
  return Boolean(a && b) && a.length === b.length && a.every((s, i) => s.base === b[i].base && (s.tone === b[i].tone || soft(s.tone) || soft(b[i].tone)));
}

function partsZh(data, c, s) {
  const groups = spokenWhole(data, s);
  let end = 0;
  const own = groups.map(g => {
    const from = end;
    end += g.parts.reduce((n, p) => n + p.t.length, 0);
    const read = rubyIn(s, from, end);
    return g.word === c.word && (!read || readsAs(read, c.reading));   // a plain chat line has no readings to tell them apart
  });
  if (own.some(Boolean)) return groups.flatMap((g, k) => (own[k] ? g.parts.map(p => ({ ...p, own: true })) : g.parts));
  let at = 0;
  return groups.flatMap(g => g.parts).map(p => {
    const own = at >= c.at && at < c.at + c.word.length;
    at += p.t.length;
    return own ? { ...p, own: true } : p;
  });
}

/** The sentence as flat parts `{t, rt?, known?, own?}`. No `own` part means the word isn't found in it. */
function partsOf(data, lang, c, s) {
  if (s.source === 'own' && lang !== 'es') {   // your own sentence: plain text with no ruby, the word marked wherever it is written
    const text = s[lang].normalize('NFC');
    return text.split(c.word).flatMap((t, k) => [...(k ? [{ t: c.word, own: true }] : []), ...(t ? [{ t }] : [])]);
  }
  if (lang === 'ja') {
    const own = g => g.word === c.word && g.parts.map(p => p.rt ?? p.t).join('') === c.reading;
    return rubyWhole(data, s).flatMap(g => (own(g) ? g.parts.map(p => ({ ...p, own: true })) : g.parts));
  }
  if (lang === 'zh') return partsZh(data, c, s);
  const text = s[lang].normalize('NFC'), parts = [];
  let at = 0;
  for (const m of text.matchAll(whole(c.word, 'giu'))) {
    if (m.index > at) parts.push({ t: text.slice(at, m.index) });
    parts.push({ t: m[0], own: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ t: text.slice(at) });
  return parts;
}

/** Both faces of one side of a card; the flip stays in the page. */
function view(data, i, side, now) {
  const c = data.cards[i], lang = langOf(c.point), s = sentenceOf(data, c);
  const state = c[FIELD[side]] ?? null;
  const shown = preview(state, now, seedOf(c, side));
  return {
    card: i, side, lang, word: c.word, ...(c.reading !== undefined && { reading: c.reading }), meaning: c.meaning, gloss: gloss(c.meaning, c.word), ...(c.note && { note: c.note }),
    sentence: s ? { id: s.id, parts: partsOf(data, lang, c, s), en: s.en, source: s.source, licence: s.licence } : null,
    reps: state?.reps ?? 0, isNew: !c.state && !c.targetState,
    next: Object.fromEntries(RATING_NAMES.map(r => [r, span(new Date(shown[r]) - now)])),
  };
}

export const served = (data, lang, now, only) => queue(data, lang, now, only).map(u => view(data, u.i, u.side, now));

const wordCard = (data, i) => {
  const c = Number.isInteger(i) ? data.cards[i] : undefined;
  if (!c || !langOf(c.point)) refuse(400, 'Unknown word');
  return c;
};

/** One rating. `reps` is what the page was showing: another press got there first if they differ, and nothing is written. Don't check that the side is up, since Again re-rates within a minute. */
export function rate(data, { card, side, reps, rating }, now) {
  const c = wordCard(data, card);
  if (typeof side !== 'string' || !Object.hasOwn(FIELD, side) || !RATING_NAMES.includes(rating) || !Number.isInteger(reps)) refuse(400, 'Bad rating');
  const state = c[FIELD[side]] ?? null;
  if (c.known || c.aside || !servable(data, c) || (state?.reps ?? 0) !== reps) refuse(409, 'This card has moved on. Reload the page.');
  const copy = structuredClone(data);
  copy.cards[card][FIELD[side]] = reviewSeeded(state, rating, now, seedOf(c, side));
  copy.log.push({ at: now.toISOString(), point: c.point, word: c.word, ...(c.reading !== undefined && { reading: c.reading }), sentence: c.sentence, side, rating });
  return { data: copy, card: view(copy, card, side, now) };
}

/** Where a tapped word stands, the `nth` of its like outside the gap [a, b) (还 can be hái and huán in one sentence), and its reading there in citation tones, as the ruby has it ('' with none). Null when it stands nowhere. */
function placeOf(s, tokens, [a, b], word, nth) {
  let at = 0, left = nth;
  for (const t of tokens) {
    const end = at + t.length;
    if (t === word && (end <= a || at >= b) && left-- === 0) {
      return { at, reading: rubyIn(s, at, end) };
    }
    at = end;
  }
  return null;
}

/**
 * Ticket 94: a Mandarin word saved from the dictionary, with no model call. `tokens` is the sentence's words as the page splits them,
 * `gapAt` what it blanks, `nth` which of the word's places was tapped. A sentence not in the data (a pool's) is copied under the language's
 * vocab point as `vocab:<id>`, as Spanish's are. A word and its reading name a card: saved already, nothing changes.
 * @returns {{data: object, word: string, reading: string, meaning: string, saved: boolean}}
 */
export function saveZh(data, { sentence: s, tokens, gapAt }, word, dict, now, nth = 0) {
  const place = typeof word === 'string' ? placeOf(s, tokens, gapAt ?? [s.zh.length, s.zh.length], word, nth) : null;
  if (!place?.reading) refuse(400, 'Pick a word from the sentence');
  const { at } = place, reading = entryFor(dict, word, place.reading)?.pinyin;   // CC-CEDICT's, so xǐhuān and xǐhuan are one card
  const vocab = vocabOf('zh');
  const had = data.cards.find(c => c.point === vocab && c.word === word && c.reading === reading);
  if (had) return { data, word, reading, meaning: had.meaning, saved: false };
  const meaning = senses(dict, word, reading, MEANING_MAX);
  if (!meaning) refuse(404, `“${word}” isn't in the dictionary`);
  const copy = structuredClone(data);
  const mine = copy.sentences.some(x => x.id === s.id && !x.flagged) ? s.id : `vocab:${s.id}`;
  if (!copy.sentences.some(x => x.id === mine)) copy.sentences.push({ id: mine, point: vocab, zh: s.zh, en: s.en, ruby: s.ruby, words: s.words ?? segment(s.zh, dict), source: s.source, licence: s.licence });
  copy.cards.push({ point: vocab, word, reading, meaning, sentence: mine, at, added: now.toISOString(), state: null });
  return { data: copy, word, reading, meaning, saved: true };
}

const LINE_MOST = 600;
const NOT_THERE = 'Pick a word from the message';
const sameCard = (data, { line, word, reading }) => data.cards.findIndex(c => c.point === line.point && c.word === word && c.reading === reading);

/**
 * Ticket 95: a word tapped in a partner's line, checked before any model call: the word must stand in the line (`nth`, of its like:
 * a line can hold it twice with two readings) and both texts be chat lines. `ruby` is what the reply came with; a bad one is dropped.
 * `meaning` is the recap's, which saves the call (ticket 96); Mandarin's is CC-CEDICT's whatever is sent.
 * @returns what `chatSave` takes; `card` is the saved word's index, -1 for a new one, and `meaning` is there when no model call is needed
 */
export function chatTap(data, { lang, word, text, en, ruby, nth = 0, meaning }, dict) {
  const point = typeof lang === 'string' && Object.hasOwn(LANGS, lang) ? vocabOf(lang) : null;
  if (!point) refuse(400, 'This language has no saved words');
  if (typeof word !== 'string' || !said(text, LINE_MOST) || !said(en, LINE_MOST) || !Number.isInteger(nth) || nth < 0) refuse(400, NOT_THERE);
  if (meaning !== undefined && !oneLine(meaning, MEANING_MAX)) refuse(400, 'Bad meaning');
  meaning = meaning?.trim();
  const plain = text.normalize('NFC'), kind = LANGS[lang].ruby, parts = kind ? rubyParts(ruby, plain, kind) : null;
  const line = { point, [lang]: plain, en, source: 'chat', ...(parts && { ruby }) };
  const done = tap => ({ ...tap, line, card: sameCard(data, { ...tap, line }) });
  if (lang === 'es') return done({ lang, word: wordIn(plain, word), meaning });
  const nfc = word.normalize('NFC');
  if (lang === 'ja') {
    const group = wordGroups(lang, plain, parts, null).filter(g => g.word === nfc)[nth];
    if (!group) refuse(400, NOT_THERE);
    return done({ lang, word: nfc, reading: readingOf(group), parts: group.parts, meaning });
  }
  const tokens = segment(plain, dict), place = HAN.test(nfc) ? placeOf({ zh: plain, ruby }, tokens, [plain.length, plain.length], nfc, nth) : null;
  if (!place) refuse(400, NOT_THERE);
  const reading = entryFor(dict, nfc, place.reading)?.pinyin;   // CC-CEDICT's, as in saveZh
  const own = reading && senses(dict, nfc, reading, MEANING_MAX);
  if (!own) refuse(404, `“${nfc}” isn't in the dictionary`);
  line.words = tokens;
  return done({ lang, word: nfc, reading, at: place.at, meaning: own });
}

const chatAnswer = (data, card, saved) => {
  const { word, reading, meaning } = data.cards[card];
  return { word, ...(reading !== undefined && { reading }), meaning, saved, card };
};
/** The page's answer for a word saved already, with no call (C4). */
export const chatSaved = (data, tap) => chatAnswer(data, tap.card, false);

/**
 * Ticket 104: saves a word tapped in a text. The card's sentence is the line, `text:<id>#<n>`, shared by the line's words; a flagged
 * row (Words skips its cards) or one whose line has changed since is never reused, so a fresh one takes `text:<id>#<n>/<k>`.
 * @returns {{data: object, saved: boolean}} `data` unchanged and `saved` false when the word arrived meanwhile
 */
export function textSave(data, text, n, word, meaning, now) {
  const w = word.normalize('NFC');
  if (savedWord(data, w)) return { data, saved: false };
  const copy = structuredClone(data), base = `text:${text.id}#${n}`, { es, en } = text.lines[n];
  let row = copy.sentences.find(s => s.id.startsWith(base) && s.source === 'text' && !s.flagged && s.es === es && s.en === en && (s.id === base || /^\/\d+$/.test(s.id.slice(base.length))));   // a line edited since keeps its old row for its old cards (review 104)
  if (!row) {
    let k = 1, id = base;
    while (copy.sentences.some(s => s.id === id)) id = `${base}/${k++}`;
    copy.sentences.push(row = { id, point: 'es/vocab', es, en, source: 'text' });
  }
  copy.cards.push({ point: 'es/vocab', word: w, meaning, sentence: row.id, added: now.toISOString(), state: null });
  return { data: copy, saved: true };
}

/**
 * Saves a `chatTap`, on the data as it is now: another tap may have got there during the model call. Turns stay in the page; a line
 * comes in as a sentence only with a word, `chat:<uuid>`, and two words of one line share it.
 * @returns {{data: object, answer: object}} `data` unchanged when the word arrived meanwhile
 */
export function chatSave(data, tap, meaning, now) {
  const had = sameCard(data, tap);
  if (had >= 0) return { data, answer: chatAnswer(data, had, false) };
  const { lang, word, reading, parts, at, line } = tap, copy = structuredClone(data);
  let row = copy.sentences.find(s => s.source === 'chat' && s.point === line.point && s[lang] === line[lang] && s.ruby === line.ruby && !s.flagged);   // the same words read another way are another row
  if (!row) copy.sentences.push(row = { id: `chat:${randomUUID()}`, ...line });
  copy.cards.push({ point: line.point, word, ...(reading !== undefined && { reading }), ...(parts && { parts }), meaning, sentence: row.id, ...(at !== undefined && { at }), added: now.toISOString(), state: null });
  return { data: copy, answer: chatAnswer(copy, copy.cards.length - 1, true) };
}

/**
 * Ticket 96: the recap's words a tap would take, in the model's order: each standing in a partner line as a button does, not saved yet, once.
 * Anything else is dropped with no error (R2). `text` is its line, which the page sends back on a tick. Writes nothing (PL8).
 */
export function suggested(data, lang, lines, words, dict) {
  if (LANGS[lang].lookup && !dict) return [];
  const out = [];
  for (const { word, meaning } of words) {
    for (const { text, ruby } of lines) {
      let tap;
      try { tap = chatTap(data, { lang, word, text, en: text, ruby }, dict); } catch (err) {
        if (err instanceof Refusal) continue;
        throw err;
      }
      if (tap.card >= 0) continue;   // a later line may read it another way
      const m = tap.meaning ?? meaning;
      if (oneLine(m, MEANING_MAX) && !out.some(w => w.word === tap.word && w.reading === tap.reading))
        out.push({ word: tap.word, ...(tap.reading !== undefined && { reading: tap.reading }), meaning: m.trim(), text });
      break;
    }
  }
  return out;
}

/** The text a voice reads (ticket 92, P6): a ja word by its reading, a ja sentence as the page's readings spell it, the rest as written. */
export function spokenText(data, card, what) {
  const c = wordCard(data, card), lang = langOf(c.point), s = sentenceOf(data, c);
  if (what === 'word') return { lang, text: lang === 'ja' ? c.reading : c.word };
  if (what !== 'sentence' || !s?.[lang]) refuse(400, 'Bad request');
  return { lang, text: lang === 'ja' ? spoken(s.ruby, s.ja) : s[lang] };
}

/** "I know this already" (W17): takes both sides out or back. History stays, and no log entry, so it is no practice day. */
export function setKnown(data, { card, known }, now) {
  wordCard(data, card);
  if (typeof known !== 'boolean') refuse(400, 'Bad request');
  const copy = structuredClone(data), c = copy.cards[card];
  if (known) c.known ??= now.toISOString(); else delete c.known;
  return copy;
}

/**
 * "Not right?" on a class card (ticket 138): out of its line, or back. The mark is on the card and never on its sentence, which a
 * word saved by a tap and made a class word later can share with others. No log entry: it is no practice.
 */
export function setAside(data, { card, aside }, now) {
  if (!wordCard(data, card).list || typeof aside !== 'boolean') refuse(400, 'Bad request');
  const copy = structuredClone(data), c = copy.cards[card];
  if (aside) c.aside ??= now.toISOString(); else delete c.aside;
  return copy;
}

function status(c) {
  if (c.known) return 'known';
  if (!c.state && !c.targetState) return 'new';
  return c.state?.stability >= KNOWN_DAYS && c.targetState?.stability >= KNOWN_DAYS ? 'holding' : 'learning';
}

/** Every language: counts, and every word with its status. Holding is the fade's test, on both sides. A list's cards are University's and not here (ticket 136). */
export function overview(data, now) {
  return {
    langs: Object.keys(LANGS).map(lang => {
      const vocab = vocabOf(lang), counts = { due: queue(data, lang, now).length, new: 0, learning: 0, holding: 0, known: 0 };
      const words = !vocab ? [] : data.cards.flatMap((c, card) => {
        if (c.point !== vocab || c.list) return [];
        const s = sentenceOf(data, c), st = status(c);
        counts[st]++;
        const due = st === 'known' ? [] : [c.state?.due, c.targetState?.due].filter(Boolean).sort();
        return [{ card, word: c.word, ...(c.reading !== undefined && { reading: c.reading }), meaning: c.meaning, ...(c.own && { own: true }), ...(c.note && { note: c.note }), sentence: s?.[lang] ?? '', en: s?.en ?? '', status: st, due: due[0] ?? null }];
      });
      return { lang, name: LANGS[lang].name, counts, words };
    }),
  };
}
