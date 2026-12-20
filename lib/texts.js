// Graded texts (ticket 101): the format of a file in texts/es/ and its structural validation. Coverage, form and copy checks live in
// scripts/check-texts.js. A file is served as written or stopped; nothing here repairs one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { refuse } from './refusal.js';

export const LEVELS = { A2: 2000, B1: 3000 };   // lemmas assumed known; A2 2,000 (Henri, 20261109: 1,500 left sábado and fútbol out)
const TOP = ['id', 'title', 'topic', 'level', 'kind', 'minutes', 'names', 'lines', 'glosses', 'questions', 'scenario'];
const str = v => typeof v === 'string' && v.trim() !== '';
const plainObj = v => v && typeof v === 'object' && !Array.isArray(v);
const unknown = (o, ok, where) => Object.keys(o).filter(k => !ok.includes(k)).map(k => ({ reason: `unknown field ${where}${k}` }));

/** @returns {{line?: number, reason: string}[]} what stops this text; `line` is 0-based into `lines`. `file` is the name without .json. */
export function validate(t, file) {
  if (!plainObj(t)) return [{ reason: 'not an object' }];
  const e = unknown(t, TOP, '');
  const bad = reason => e.push({ reason });
  if (t.id !== file) bad(`id "${t.id}" is not the file name "${file}"`);
  for (const k of ['title', 'topic']) if (!str(t[k])) bad(`${k} must be a non-empty string`);
  if (typeof t.level !== 'string' || !Object.hasOwn(LEVELS, t.level)) bad(`level must be one of ${Object.keys(LEVELS).join(', ')}`);
  if (t.kind !== 'story' && t.kind !== 'dialogue') bad('kind must be story or dialogue');
  if (!(typeof t.minutes === 'number' && t.minutes > 0 && Number.isFinite(t.minutes))) bad('minutes must be a positive number');
  if (t.names !== undefined && !(Array.isArray(t.names) && t.names.every(str))) bad('names must be a list of strings');
  // a name must stand as one in the text, or `names` could excuse any word from the band (review 101)
  else for (const w of (t.names ?? []).flatMap(n => n.normalize('NFC').split(/\s+/u)).filter(Boolean))
    if (!(Array.isArray(t.lines) && t.lines.some(l => typeof l?.es === 'string' && new RegExp(`(?<![\\p{L}\\p{M}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'u').test(l.es.normalize('NFC')) && /^\p{Lu}/u.test(w))))
      bad(`name "${w.toLowerCase()}" never stands capitalised in a line`);
  const lines = Array.isArray(t.lines) && t.lines.length ? t.lines : (bad('lines must be a non-empty list'), []);
  const speakers = new Set();
  lines.forEach((l, i) => {
    const at = reason => e.push({ line: i, reason });
    if (!plainObj(l)) return at('line is not an object');
    for (const u of unknown(l, ['speaker', 'es', 'en'], 'in line: ')) at(u.reason);
    for (const k of ['es', 'en']) if (!str(l[k])) at(`${k} must be a non-empty string`);
    if (t.kind === 'dialogue') { if (!str(l.speaker)) at('a dialogue line needs a speaker'); else speakers.add(l.speaker); }
    else if (t.kind === 'story' && l.speaker !== undefined) at('a story line has no speaker');
  });
  if (t.kind === 'dialogue' && speakers.size !== 2 && lines.every(l => plainObj(l) && str(l.speaker))) bad(`a dialogue has exactly two speakers, not ${speakers.size}`);
  if (!plainObj(t.glosses) || !Object.entries(t.glosses).every(([k, v]) => str(k) && str(v))) bad('glosses must be an object of word: meaning');
  else for (const k of Object.keys(t.glosses)) if (k !== k.normalize('NFC').toLowerCase()) bad(`gloss key "${k}" must be lower-case NFC`);   // a tap looks it up by the lower-case NFC word (review 104)
  if (!Array.isArray(t.questions) || t.questions.length !== 3) bad('a text has exactly three questions');   // G8, S5: the verdict comes after the third
  else t.questions.forEach((q, i) => {
    const at = reason => e.push({ reason: `question ${i + 1}: ${reason}` });
    if (!plainObj(q)) return at('not an object');
    for (const u of unknown(q, ['q', 'options', 'answer', 'line'], '')) at(u.reason);
    if (!str(q.q)) at('q must be a non-empty string');
    if (!(Array.isArray(q.options) && q.options.length === 3 && q.options.every(str) && new Set(q.options.map(o => o.normalize('NFC').trim().toLowerCase())).size === 3)) at('options must be exactly three distinct strings');
    if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 2)) at('answer must be an integer 0 to 2');
    if (!(Number.isInteger(q.line) && q.line >= 0 && q.line < lines.length)) at('line must be an index into lines');
  });
  const sc = t.scenario;
  if (t.kind === 'dialogue') {
    if (!plainObj(sc) || !['label', 'scene', 'goal', 'register'].every(k => str(sc[k]))) bad('a dialogue needs a scenario of label, scene, goal and register strings');
    else {
      for (const u of unknown(sc, ['label', 'scene', 'goal', 'register'], 'in scenario: ')) e.push(u);
      if (!['casual', 'polite'].includes(sc.register)) bad('scenario register must be casual or polite');   // Chat takes no other (review 106)
    }
  } else if (t.kind === 'story' && sc !== undefined) bad('a story has no scenario');
  return e;
}

/** Reads every .json of the folder. A missing folder is an empty one. @returns {{texts: {file: string, data: object}[], errors: {file: string, line?: number, reason: string}[]}} */
export function load(dir) {
  let names;
  try { names = readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch { names = []; }
  const texts = [], errors = [], ids = new Map();
  for (const f of names) {
    const id = f.slice(0, -5);
    let data;
    try { data = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (x) { errors.push({ file: f, reason: `not valid JSON (${x.message})` }); continue; }
    const found = validate(data, id);
    errors.push(...found.map(x => ({ file: f, ...x })));
    if (data?.id !== undefined) { if (ids.has(data.id) && ids.get(data.id) !== f) errors.push({ file: f, reason: `id "${data.id}" is also in ${ids.get(data.id)}` }); ids.set(data.id, f); }
    if (!found.length) texts.push({ file: f, data });
  }
  return { texts, errors };
}

// Ticket 103: the Stories tab. Pure helpers over what load() returned; the server grades, so a text's answers never leave it before an answer is posted.
const isRead = (data, id) => data.log.some(e => e.point === 'es/text' && e.text === id);
/** @returns {{texts: {id, title, topic, level, kind, minutes, read}[], next: string|null}} next is the first unread text in file order. */
export function list(texts, data) {
  const rows = texts.map(({ data: t }) => ({ id: t.id, title: t.title, topic: t.topic, level: t.level, kind: t.kind, minutes: t.minutes, read: isRead(data, t.id) }));
  return { texts: rows, next: rows.find(r => !r.read)?.id ?? null };
}
/** The text without each question's `answer` and `line` (the line would point at the answer). */
export const shown = t => ({ ...t, questions: t.questions.map(({ q, options }) => ({ q, options })) });
const pick = v => Number.isInteger(v) && v >= 0 && v <= 2;
/** @returns {{right: boolean, line: number, answer: number}} writes nothing. */
export function answer(t, question, choice) {
  if (!(pick(question)) || !pick(choice)) refuse(400, 'Pick one of the three options');
  const q = t.questions[question];
  return { right: choice === q.answer, line: q.line, answer: q.answer };
}
const VERDICTS = ['easy', 'right', 'hard'];
/** @returns the data with one log entry; `right` is counted here from the three picked option indexes. */
export function done(data, t, body, now) {
  const { verdict, choices } = body ?? {};
  if (!VERDICTS.includes(verdict)) refuse(400, 'Pick Too easy, Right or Too hard');
  if (!(Array.isArray(choices) && choices.length === 3 && choices.every(pick))) refuse(400, 'Three answers are needed');
  const right = choices.filter((c, i) => c === t.questions[i].answer).length;
  return { ...data, log: [...data.log, { at: now.toISOString(), point: 'es/text', text: t.id, right, verdict }] };
}

/** Ticket 106: a dialogue's scenario for Chat, read from the text itself. The learner plays the second speaker, the partner is the first. A story gives nothing. */
export const scenarios = texts => texts.filter(({ data: t }) => t.kind === 'dialogue').map(({ data: t }) => {
  const [first, second] = [t.lines[0].speaker, t.lines.find(l => l.speaker !== t.lines[0].speaker).speaker];
  const { label, scene, goal, register } = t.scenario;
  return { id: `text:${t.id}`, label, scene, goal, register, lang: 'es', text: t.id, partner: { id: `text:${t.id}`, name: first, learner: second } };
});
