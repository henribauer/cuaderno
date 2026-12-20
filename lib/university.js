// University (ticket 137): the course file and the numbers the map shows. Pure: no file IO, no clock of its own.
import { norm, words as wordsIn, VOCAB } from './vocab.js';
import { retrievability } from './fsrs.js';
import { queue } from './words.js';
import { dueUni } from './ladder.js';
import { TENSES } from './forms-es.js';

const ID = /^[a-z0-9-]+$/;
const bad = (path, why) => { throw new TypeError(`${path}: ${why}`); };
const exact = (o, keys, path) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) bad(path, 'must be an object');
  for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`${path}.${k}`, 'unknown field');
  for (const k of keys) if (!(k in o)) bad(`${path}.${k}`, 'missing');
};
const text = (v, path) => { if (typeof v !== 'string' || !v.trim()) bad(path, 'must be a non-empty string'); };
const list = (v, path) => { if (!Array.isArray(v) || !v.length) bad(path, 'must be a non-empty list'); };
const realDate = s => {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === s;
};

/** The course, or a TypeError naming the path of the first thing wrong. */
export function parse(json) {
  exact(json, ['course', 'lang', 'exams', 'lines'], 'course');
  text(json.course, 'course.course');
  if (json.lang !== 'es') bad('course.lang', "must be 'es'");
  list(json.exams, 'course.exams');
  const ids = new Set();
  json.exams.forEach((e, i) => {
    const p = `exams[${i}]`;
    exact(e, ['id', 'name', 'date', 'confirmed'], p);
    if (typeof e.id !== 'string' || !ID.test(e.id)) bad(`${p}.id`, 'must match [a-z0-9-]+');
    if (ids.has(e.id)) bad(`${p}.id`, 'duplicate');
    ids.add(e.id);
    text(e.name, `${p}.name`);
    if (!realDate(e.date)) bad(`${p}.date`, 'must be a real YYYY-MM-DD date');
    if (typeof e.confirmed !== 'boolean') bad(`${p}.confirmed`, 'must be a boolean');
  });
  if (!Array.isArray(json.lines)) bad('lines', 'must be a list');
  const lineIds = new Set();
  json.lines.forEach((l, i) => {
    const p = `lines[${i}]`;
    if (!l || typeof l !== 'object') bad(p, 'must be an object');
    exact(l, ['id', 'part', 'title', 'kind', 'from', ...(l.kind === 'grammar' ? ['lessons', ...(l.tenses === undefined ? [] : ['tenses'])] : ['words'])], p);
    if (l.kind !== 'vocab' && l.kind !== 'grammar') bad(`${p}.kind`, "must be 'vocab' or 'grammar'");
    if (typeof l.id !== 'string' || !ID.test(l.id)) bad(`${p}.id`, 'must match [a-z0-9-]+');
    if (l.id === 'all') bad(`${p}.id`, "'all' is kept for every line at once");
    if (lineIds.has(l.id)) bad(`${p}.id`, 'duplicate');
    lineIds.add(l.id);
    text(l.part, `${p}.part`); text(l.title, `${p}.title`); text(l.from, `${p}.from`);
    if (l.kind === 'vocab') {
      list(l.words, `${p}.words`);
      const seen = new Set();
      l.words.forEach((w, j) => {
        text(w, `${p}.words[${j}]`);
        if (w !== w.normalize('NFC')) bad(`${p}.words[${j}]`, 'must be NFC');
        if (seen.has(norm(w))) bad(`${p}.words[${j}]`, 'twice on this line');
        seen.add(norm(w));
      });
    } else {
      list(l.lessons, `${p}.lessons`);
      const seen = new Set(), u = new Set();   // a usage id is one lesson's: twice on a line, under one lesson or two, is a slip
      l.lessons.forEach((x, j) => {
        const q = `${p}.lessons[${j}]`;
        exact(x, ['lesson', 'usages'], q);
        if (!Number.isInteger(x.lesson) || x.lesson < 1 || x.lesson > 999) bad(`${q}.lesson`, 'must be an integer from 1 to 999');
        if (seen.has(x.lesson)) bad(`${q}.lesson`, 'twice on this line');
        seen.add(x.lesson);
        list(x.usages, `${q}.usages`);
        x.usages.forEach((id, k) => {
          if (typeof id !== 'string' || !id) bad(`${q}.usages[${k}]`, 'must be a non-empty string');
          if (u.has(id)) bad(`${q}.usages[${k}]`, 'twice');
          u.add(id);
        });
      });
      if (l.tenses !== undefined) {   // ticket 139: the tenses its sentences stay inside, each as a usage file names one
        list(l.tenses, `${p}.tenses`);
        l.tenses.forEach((t, j) => {
          const q = `${p}.tenses[${j}]`;
          exact(t, ['mood', 'tense'], q);
          if (!Object.hasOwn(TENSES, t.mood) || !TENSES[t.mood].includes(t.tense)) bad(q, `unknown tense ${String(t.mood)} ${String(t.tense)}`);
        });
      }
    }
  });
  return json;
}

export const ALL = 'all';   // 20261206 Start today: every vocab line, or every grammar line, as one session
export function wordsOf(course, id) {
  if (id === ALL) { const v = course.lines.filter(x => x.kind === 'vocab'); return v.length ? new Set(v.flatMap(x => x.words.map(norm))) : null; }
  const l = course.lines.find(x => x.id === id);
  return l?.kind === 'vocab' ? new Set(l.words.map(norm)) : null;
}

export const recall = (state, at) => (state ? retrievability(state, at) : 0);

/**
 * Ticket 139: whether a sentence stays inside a line's tenses: none of its words is a verb form that verbos (`forms`, lib/forms-es.js)
 * reads only outside them. A participle is no simple form, so the perfect is as far as its haber. No tenses named: every sentence.
 * ponytail: a noun that is also such a form and not in PLAIN (vino, traje, fuera) costs its sentence; tag the items if that takes too many.
 */
export const inTenses = (es, tenses, forms) => !tenses
  || wordsIn(es).every(w => PLAIN.has(w) || !forms.has(w) || forms.get(w).some(e => tenses.some(t => t.mood === e.mood && t.tense === e.tense)));

/**
 * Words verbos reads as a subjunctive of some verb (una of unir, tarde of tardar, cosa of coser) that are nearly always another
 * word: never a reason to drop a sentence. Measured over the pool's 4,763 sentences (20261118): of the words read only as a
 * subjunctive, the plain non-verbs that stand in 7 sentences or more. `una` alone cost the Spanish 1 lines 13 of their sentences.
 */
const PLAIN = new Set(['una', 'unas', 'tarde', 'cosa', 'cosas', 'entre', 'viaje', 'nieve', 'calle', 'caliente']);

const dayOf = now => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
export function examDay(course, now) {
  const dates = course.exams.map(e => e.date).sort();
  return dates.find(d => d >= dayOf(now)) ?? dates[dates.length - 1];
}
export function daysTo(date, now) {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
}

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function vocabLine(data, line, now, exam) {
  const cards = new Map(data.cards.filter(c => c.point === VOCAB && c.list).map(c => [norm(c.word), c]));
  // set aside: "Not right?" on the card (ticket 138), or its sentence flagged. Out of the line's numbers, and named.
  const out = w => cards.has(w) && Boolean(cards.get(w).aside || data.sentences.find(s => s.id === cards.get(w).sentence)?.flagged);
  const words = line.words.map(norm), aside = words.filter(out).map(w => cards.get(w).word), kept = words.filter(w => !out(w));
  // the ones "Not right?" took out can be put back from the map, by their card; a flagged sentence is not undone there
  const restore = words.filter(w => cards.get(w)?.aside).map(w => ({ word: cards.get(w).word, card: data.cards.indexOf(cards.get(w)) }));
  const side = c => (c.known ? 1 : (recall(c.targetState, exam) + recall(c.state, exam)) / 2);
  const held = queue(data, 'es', now, new Set(words));
  return {
    id: line.id, title: line.title, kind: 'vocab', from: line.from, total: kept.length,
    started: kept.filter(w => cards.get(w)?.state || cards.get(w)?.targetState).length,
    ready: kept.length ? mean(kept.map(w => (cards.has(w) ? side(cards.get(w)) : 0))) : 0,
    due: held.filter(u => !u.isNew).length, new: held.filter(u => u.isNew).length, aside, restore,
  };
}

/**
 * Ticket 139: a grammar line by what University can practise of it. `uses` is what the line lists; `total` those with a sentence
 * (inside the line's tenses, not flagged), which alone are in `started` and `ready`: a use nothing can ask is no part of the bar.
 * `due` and `new` are what its session would hold now. `practice(line)` is the server's (uniOf): it throws when a lesson's files
 * are down or lack a listed usage, and the line is then `broken`.
 */
function grammarLine(data, line, now, exam, practice) {
  const base = { id: line.id, title: line.title, kind: 'grammar', from: line.from, lessons: line.lessons.map(x => x.lesson), uses: line.lessons.reduce((n, x) => n + x.usages.length, 0) };
  let owes;
  try { owes = dueUni(data, practice(line).pool, now); } catch { return { ...base, total: 0, started: 0, ready: 0, due: 0, new: 0, broken: true }; }
  const cards = owes.all.map(u => u.card);
  return { ...base, total: cards.length, started: cards.filter(c => c?.state).length, ready: mean(cards.map(c => recall(c?.state, exam))), due: owes.due.length, new: owes.new.length };
}

/** Today's row (ticket 138): the class words up today over every vocab line, under the one cap. */
export const owed = (data, course, now) => queue(data, course.lang, now, new Set(course.lines.flatMap(l => (l.kind === 'vocab' ? l.words.map(norm) : [])))).length;

/** Today's row (ticket 139): the grammar uses up today over every grammar line, under the one allowance of new ones. A line that is down counts nothing. */
export function owedUses(data, course, now, practice) {
  const items = course.lines.flatMap(l => { if (l.kind !== 'grammar') return []; try { return practice(l).pool.items; } catch { return []; } });
  const owes = dueUni(data, { items }, now);
  return owes.due.length + owes.new.length;
}

export function overview(data, course, now, practice) {
  // 09:00 on the exam day, and never before now: a date behind a card's last review reads as full recall (review 137)
  const exam = new Date(Math.max(new Date(`${examDay(course, now)}T09:00:00`), now));
  const made = course.lines.map(l => ({ part: l.part, line: l.kind === 'vocab' ? vocabLine(data, l, now, exam) : grammarLine(data, l, now, exam, practice) }));
  const parts = [];
  for (const { part } of made) if (!parts.some(p => p.title === part)) parts.push({ title: part, lines: [] });
  const order = (a, b) => a.line.ready - b.line.ready;   // Array.sort is stable: ties keep the file's order
  for (const m of [...made].sort(order)) parts.find(p => p.title === m.part).lines.push(m.line);
  // where to start: what is due comes before what is new (ticket 138), the weakest line of each first, words or grammar (ticket 139)
  const work = [...made].sort(order).map(m => m.line);
  const next = (work.find(l => l.due > 0) ?? work.find(l => l.new > 0))?.id ?? null;
  return {
    course: course.course,
    exams: course.exams.map(e => ({ ...e, days: daysTo(e.date, now) })),
    parts, next,
  };
}
