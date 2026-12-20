/** Bob on Today (20261206, Henri): today's done count and a gentle streak with one free rest day per Monday–Sunday week.
 * A day counts as the practice calendar counts it (lib/calendar.js): an entry with a rating, or a zh/read or es/text entry.
 * Days are the learner's own (`tz`, an IANA zone from the page), since the hosted server runs in UTC. */

import { POINTS } from './points.js';
import { KNOWN_DAYS } from './session.js';

const counted = e => e.rating != null || e.point === 'zh/read' || e.point === 'es/text' || (Number.isInteger(e.right) && e.point?.startsWith('exam/'));   // a finished exam set counts (20261206)

/** A zone the page sent, or undefined (the server's own) when it is missing or not a zone Intl knows. */
export function zone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return undefined;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return undefined; }
}

/** 'YYYY-MM-DD' of `d` in zone `tz`. */
export function dayKey(d, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Calendar arithmetic on keys alone, in UTC, so no zone or clock change can shift a day.
const toDate = k => new Date(`${k}T00:00:00Z`);
const toKey = d => d.toISOString().slice(0, 10);
const back = k => { const d = toDate(k); d.setUTCDate(d.getUTCDate() - 1); return toKey(d); };
const week = k => { const d = toDate(k); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return toKey(d); };   // that week's Monday

/** The daily goal (20261208, Henri): `data.goal = {answers, since, cue?}`. A day from `since` on counts once it holds `answers`
 * counted entries; a day before it, or with no goal set, counts with one, as before, so setting a goal never breaks a streak. */
export const GOALS = [10, 20, 40];
export const CUE_MAX = 60;
export function goalOf(data) {
  const g = data.goal;
  return g && GOALS.includes(g.answers) && typeof g.since === 'string' ? g : null;
}
const needs = (goal, k) => (goal && k >= goal.since ? goal.answers : 1);

/** @returns {{done: number, streak: number, restLeft: boolean, goal: number|null, met: boolean, cue?: string}} goal: today's answers
 * wanted (null when none is set); met: today holds them; done: counted entries today; streak: practised days in a row
 * up to today, where one unpractised day per week is a rest that keeps it (it doesn't add to it); today itself never breaks
 * it, since the day isn't over; restLeft: this week's rest is still free. A rest counts only once it bridges to an earlier
 * practised day, so the days before the first practice use none. */
export function companion(data, now, tz) {
  const counts = new Map(), goal = goalOf(data);
  for (const e of data.log) if (counted(e)) { const k = dayKey(new Date(e.at), tz); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const today = dayKey(now, tz);
  const done = counts.get(today) ?? 0, met = done >= needs(goal, today);
  const days = new Map([...counts].filter(([k, n]) => n >= needs(goal, k)));
  const first = [...days.keys()].sort()[0];
  const used = new Set();
  let streak = 0, pending = [], k = met ? today : back(today);
  while (first && k >= first) {
    if (days.has(k)) { streak++; for (const w of pending) used.add(w); pending = []; }
    else if (used.has(week(k)) || pending.includes(week(k))) break;
    else pending.push(week(k));
    k = back(k);
  }
  return { done, streak, restLeft: !used.has(week(today)), goal: goal?.answers ?? null, met, ...(goal?.cue && { cue: goal.cue }) };
}

/** Bob grows with mastery (20261206, Henri): what is held for good, per language. A word is known when it was marked
 * "I know this" or FSRS holds both of its sides for KNOWN_DAYS (the Words tab's "holding"); class-list words count too.
 * Mandarin characters count apart, held for KNOWN_DAYS. `total` is what Bob's items unlock on. */
export function mastery(data) {
  const words = {}, learning = {};
  for (const p of Object.values(POINTS)) if (p.vocab) { words[p.lang] = 0; learning[p.lang] = 0; }
  const lang = Object.fromEntries(Object.values(POINTS).filter(p => p.vocab).map(p => [p.vocab, p.lang]));
  let chars = 0;
  for (const c of data.cards) {
    if (c.point === 'zh/char') { if (c.state?.stability >= KNOWN_DAYS) chars++; continue; }
    const l = lang[c.point];
    if (!l) continue;
    if (c.known || (c.state?.stability >= KNOWN_DAYS && c.targetState?.stability >= KNOWN_DAYS)) words[l]++;
    else if (c.state?.reps || c.targetState?.reps) learning[l]++;   // 20261208: reviewed at least once, not held yet
  }
  return { words, learning, chars, total: Object.values(words).reduce((a, b) => a + b, 0) + chars };
}
