// Practice lessons (tickets 64–70): which guide lessons have a usage file, and the usage file's shape.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kit } from './points.js';
import { TENSES } from './forms-es.js';
import { save } from './store.js';
import { rubyParts } from './ruby.js';
import { HAN, parse } from './pinyin.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIELDS = ['id', 'name', 'hint', 'why', 'rule', 'tense', 'words'];
/** What a lesson is about (PL3, ticket 75). Optional in the file: a lesson without one, as 16 is, stays valid. */
export const TYPES = ['forms', 'contrast', 'order', 'other'];

function guideLessons(lang, grammarDir) {
  const file = join(grammarDir, lang, 'guide', 'guide.json');
  if (!existsSync(file)) return [];
  return JSON.parse(readFileSync(file, 'utf8')).chapters
    .flatMap(c => c.lessons.map(l => l.slug))
    .map(slug => ({ slug, n: Number(/^(\d+)-/.exec(slug)?.[1]) }))
    .filter(l => l.n >= 1);
}

/** Ticket 72 (PL7): a guide lesson whose practice is an existing grammar point: its usages, sentences, cards and log stay. */
export const DRILLS = { 'es/31': 'es/ser-estar' };

function build(lang, { slug, n }, root) {
  const file = `practice/${lang}/${slug}.json`;
  return existsSync(join(root, file)) ? { lang, n, slug, point: DRILLS[`${lang}/${n}`] ?? `${lang}/${n}`, file } : null;
}

/** The guide lesson's slug (`16-preterite-vs-imperfect`), usage file or not. Throws TypeError like lesson(). */
export function slug(lang, n, { root = ROOT, grammarDir = join(root, 'grammar') } = {}) {
  kit(lang);
  const found = Number.isInteger(n) && n >= 1 && guideLessons(lang, grammarDir).find(l => l.n === n);
  if (!found) throw new TypeError(`Unknown lesson: ${lang} ${String(n)}`);
  return found.slug;
}

/** The lesson's practice entry, or null without a usage file. Throws TypeError for an unknown language or lesson number. */
export function lesson(lang, n, { root = ROOT } = {}) {
  return build(lang, { slug: slug(lang, n, { root }), n }, root);
}

/** Every lesson with a usage file, in guide order. */
export function lessons(lang, { root = ROOT } = {}) {
  kit(lang);
  return guideLessons(lang, join(root, 'grammar')).map(l => build(lang, l, root)).filter(Boolean);
}

/** A fix item's sentence with its one wrong word replaced, a capital kept (ticket 66; the lesson grader's key, ticket 67). */
export function corrected(es, wrong, right) {
  return es.replace(whole(wrong, 'iu'), w => (w[0] === w[0].toLowerCase() ? right : right[0].toUpperCase() + right.slice(1)));
}
/** How many times `wrong`, one word or a run of them (letters and single spaces only), stands in the sentence (ticket 75). */
export const occurrences = (es, wrong) => (es.match(whole(wrong, 'giu')) ?? []).length;
function whole(wrong, flags) {
  return new RegExp(`(?<![\\p{L}\\p{M}])${wrong}(?![\\p{L}\\p{M}])`, flags);
}

/** Markdown-light text flattened for comparison: NFC, no list or quote markers, no emphasis, links as their text. */
export function flatten(text) {
  return String(text).normalize('NFC')
    .split('\n').map(l => l.replace(/^\s*(?:>\s*)*(?:[-*]\s+)?/, '')).join(' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ').trim();
}

/** A sentence in the plain form notes and Tatoeba are compared in: flattened, lower-case, no edge ¿¡ or .!?… */
export const plainEs = es => flatten(es).toLowerCase().replace(/^[¿¡]+|[.!?…]+$/gu, '');

/** `es => boolean`: is the sentence in any guide note of the folder (a B&M example, a table cell, prose)? Ticket 101 moved it here from seed-lesson. */
export function inNotesOf(guide, minWords = 0) {
  const notes = flatten(readdirSync(guide).filter(f => f.endsWith('.md')).map(f => readFileSync(join(guide, f), 'utf8')).join('\n')).toLowerCase();
  // minWords: a shorter sentence is never called a copy (a dialogue reply like "La casa." sits inside any note)
  return es => { const p = plainEs(es); return p.split(/\s+/u).length >= minWords && notes.includes(p); };
}

/** True when the rule is word for word in the note (after flattening both) and has at least 12 letters. */
export function quoted(rule, note) {
  const r = flatten(rule);
  if ((r.match(/\p{L}/gu) ?? []).length < 12) return false;
  return flatten(note).includes(r);
}

const bad = (path, why) => { throw new TypeError(`${path}: ${why}`); };
const text = v => typeof v === 'string' && v.trim() !== '';
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
/** One lower-case word with its accents, or one run of Han (ticket 81): a lesson's target word, matched whole against a sentence's tidied words. */
export const targetWord = v => typeof v === 'string' && (/^\p{Ll}[\p{Ll}\p{M}]*$/u.test(v) || /^\p{Script=Han}+$/u.test(v)) && v === v.normalize('NFC');
const targetWords = v => Array.isArray(v) && v.length > 0 && v.every(targetWord);

/** Checks a usage file's shape only (never the note). Returns json.usages or throws TypeError naming the field. */
export function usages(json, { taken = new Set(), own = new Set(), lang = 'es' } = {}) {
  if (!plain(json)) bad('file', 'not an object');
  for (const k of Object.keys(json)) if (!['lesson', 'type', 'usages'].includes(k)) bad(k, 'unknown field');
  if (!Number.isInteger(json.lesson) || json.lesson < 1) bad('lesson', 'not an integer of at least 1');
  if (json.type !== undefined && !TYPES.includes(json.type)) bad('type', `not one of ${TYPES.join(', ')}`);
  if (lang === 'zh' && json.type === 'forms') bad('type', 'forms is for tenses, and Mandarin has none');
  if (!Array.isArray(json.usages) || !json.usages.length) bad('usages', 'not a non-empty list');
  const seen = new Set();
  json.usages.forEach((u, i) => {
    const p = `usages[${i}]`;
    if (!plain(u)) bad(p, 'not an object');
    for (const k of Object.keys(u)) if (!FIELDS.includes(k)) bad(`${p}.${k}`, 'unknown field');
    for (const k of ['id', 'name', 'hint', 'why', 'rule']) if (!text(u[k])) bad(`${p}.${k}`, 'missing or empty');
    if (!/^[a-z]+(-[a-z]+)*$/.test(u.id)) bad(`${p}.id`, 'only lower-case letters and hyphens');
    if (u.id === 'none') bad(`${p}.id`, 'none is reserved: it is the answer for no usage');
    if (seen.has(u.id)) bad(`${p}.id`, `duplicate id ${u.id}`);
    if (taken.has(u.id) && !own.has(u.id)) bad(`${p}.id`, `id ${u.id} is used by another point or lesson`);
    seen.add(u.id);
    if (u.hint.length > 120) bad(`${p}.hint`, 'longer than 120 characters');
    if (u.why.length > 200) bad(`${p}.why`, 'longer than 200 characters');
    if (lang === 'zh' && u.tense !== undefined) bad(`${p}.tense`, 'Mandarin has no tenses');
    if (u.tense !== undefined && u.tense !== null) {
      const t = u.tense;
      if (!plain(t) || Object.keys(t).sort().join() !== 'mood,tense') bad(`${p}.tense`, 'not exactly {mood, tense}');
      if (typeof t.mood !== 'string' || !Object.hasOwn(TENSES, t.mood)) bad(`${p}.tense.mood`, `unknown mood ${String(t.mood)}`);
      if (!TENSES[t.mood].includes(t.tense)) bad(`${p}.tense.tense`, `unknown tense ${String(t.tense)}`);
    }
    if (u.words !== undefined && !targetWords(u.words)) bad(`${p}.words`, 'not a list of lower-case single words');
    if (lang === 'zh' && u.words?.some(w => !/^\p{Script=Han}+$/u.test(w))) bad(`${p}.words`, 'not Han: a Latin word would match no sentence');
  });
  return json.usages;
}

/** Ticket 124: `item => boolean`, the item is one of these usages': its usage is in the list and, for a story, every beat's too. */
export function listed(usages) {
  const ids = new Set(usages.map(u => u.id));
  return i => ids.has(i.usage) && (i.kind !== 'story' || i.beats.every(b => ids.has(b.usage)));
}

/**
 * Ticket 124 (U1 of spec-upper-levels): the pool with each item's `lesson` set to the lesson whose usage file lists its usage,
 * whatever number the pool stores. So a usage can move to another lesson's usage file and its items follow, the pool file
 * untouched. A file counts if it parses, passes usages() and is for the lesson its name starts with; any other is skipped and
 * logged. An item whose usage no file lists, or two files list, keeps its stored lesson. A story goes by its own usage.
 * Never writes, and never throws on a usage file: the server calls it where a throw would be a 503 for every lesson.
 */
export function homed(pool, dir, lang = 'es', log = () => {}) {
  const owner = new Map(), twice = new Set();
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json') && !f.endsWith('.gate.json')).sort()) {
    try {
      const json = JSON.parse(readFileSync(join(dir, f), 'utf8')), list = usages(json, { lang });
      if (json.lesson !== Number.parseInt(f, 10)) throw new TypeError(`it is for lesson ${json.lesson}`);
      for (const { id } of list) { if (owner.has(id)) twice.add(id); else owner.set(id, json.lesson); }
    } catch (err) { log(`practice: ${f} is left out of the lessons' usages: ${err.message}`); }
  }
  for (const id of twice) { owner.delete(id); log(`practice: usage ${id} is in two usage files; its items stay with the lesson the pool names`); }
  return { ...pool, items: pool.items.map(i => (owner.has(i.usage) && owner.get(i.usage) !== i.lesson ? { ...i, lesson: owner.get(i.usage) } : i)) };
}

// The item pool (tickets 65–66): in the repo under pools/ (20261205, so cloud threads have it), written by scripts/seed-lesson.js
// only and never part of data.json. `items` are `{id, lesson, usage, kind, …, source, licence}`; `seen` lists per lesson number the
// Tatoeba ids Claude has sorted, kept or not, so a rerun takes the next candidates.
/** A language's pool file, `pools/practice-<lang>.json` under the repo `root` (ticket 81). */
export const poolFile = (lang, root = ROOT) => join(root, 'pools', `practice-${lang}.json`);
export const PRACTICE_FILE = poolFile('es');
/** The own-sentence grader's gate (PL5), per lesson, written by scripts/check-grader.js (ticket 68). */
export const gateFile = (root = ROOT) => join(root, 'pools', 'grader-gate.json');
export const GATE_FILE = gateFile();

// The fields each kind of item carries besides {id, lesson, usage, kind, source, licence}: text, except a story's beats
// (each with its own usage, ticket 66) and an own prompt's needs ({mood, tense} each). A word lesson's gap and choose have no
// verb or person, and its own prompt has words in place of needs (ticket 75).
const ITEM = { choose: ['es', 'en', 'form', 'other'], gap: ['es', 'en', 'form'], translate: ['en', 'es'], dictation: ['es', 'en'],
  story: ['beats'], fix: ['es', 'en', 'wrong', 'right', 'rule'], own: ['prompt', 'needs', 'rule'] };
export const BEAT = ['text', 'a', 'b', 'answer', 'usage', 'rule'];
const field = (i, f) => (f === 'beats' ? Array.isArray(i.beats) && i.beats.length > 0 && i.beats.every(b => plain(b) && BEAT.every(k => text(b[k])))
  : f === 'needs' ? Array.isArray(i.needs) && i.needs.every(t => plain(t) && Object.hasOwn(TENSES, t.mood) && TENSES[t.mood].includes(t.tense))
    : text(i[f]));
const together = (i, ...fields) => fields.every(f => i[f] === undefined) || fields.every(f => text(i[f]));
const extras = i => (i.kind === 'gap' ? together(i, 'verb', 'person') : i.kind === 'choose' ? together(i, 'person')
  : i.kind === 'own' ? (i.words === undefined ? i.needs.length > 0 : targetWords(i.words)) : true);
const item = i => plain(i) && Number.isInteger(i.lesson) && text(i.kind) && Object.hasOwn(ITEM, i.kind)
  && ['id', 'usage', 'source', 'licence'].every(f => text(i[f])) && ITEM[i.kind].every(f => field(i, f)) && extras(i);

// Mandarin's pool (ticket 81, PZ1/PZ4/PZ5): items carry `zh` and `ruby` (a reading per Han character) and no story, own, translate
// or transform. A gap's `gapAt` is [from, to) in `zh`; tiles' words join to the sentence's Han characters.
const han = zh => (zh.match(/\p{Script=Han}/gu) ?? []).join('');
/** What grade-zh's gapOf needs (the grader's key): the sentence by rubyParts, with one pinyin syllable on every Han character. */
const read = (zh, ruby) => {
  const parts = rubyParts(ruby, zh, 'pinyin');
  return Boolean(parts) && parts.map(p => p.t).join('') === zh && parts.every(p => (p.rt === undefined ? !HAN.test(p.t) : parse(p.rt)?.length === 1));
};
const span = i => Array.isArray(i.gapAt) && i.gapAt.length === 2 && Number.isInteger(i.gapAt[0]) && Number.isInteger(i.gapAt[1])
  && i.gapAt[0] >= 0 && i.gapAt[0] < i.gapAt[1] && i.gapAt[1] <= i.zh.length && text(i.form) && i.zh.slice(i.gapAt[0], i.gapAt[1]) === i.form;
const ZH = {
  gap: span,
  choose: i => span(i) && text(i.other) && i.other !== i.form,
  tiles: i => Array.isArray(i.words) && i.words.length >= 3 && i.words.length <= 12 && i.words.every(text) && i.words.join('') === han(i.zh),
  dictation: () => true,
  fix: i => text(i.rule) && plain(i.right) && text(i.right.zh) && text(i.right.ruby) && i.right.zh !== i.zh && read(i.right.zh, i.right.ruby),
};
const itemZh = i => plain(i) && Number.isInteger(i.lesson) && text(i.kind) && Object.hasOwn(ZH, i.kind)
  && ['id', 'usage', 'zh', 'ruby', 'en', 'source', 'licence'].every(f => text(i[f])) && read(i.zh, i.ruby) && ZH[i.kind](i);

function checkPool(json, file, lang = 'es') {
  const no = why => { throw new TypeError(`The practice pool ${why}: ${file}`); };
  if (!plain(json) || Object.keys(json).sort().join() !== 'items,seen') no('is not {items, seen}');
  if (!Array.isArray(json.items)) no('has no item list');
  const at = json.items.findIndex(i => !(lang === 'zh' ? itemZh : item)(i));
  if (at >= 0) no(`has a damaged item (items[${at}]: a field its kind needs is missing or empty)`);
  if (!plain(json.seen) || !Object.values(json.seen).every(ids => Array.isArray(ids) && ids.every(Number.isInteger))) no('has a bad seen list');
  return json;
}

/** The pool file. A missing file throws (ENOENT); a damaged or wrongly shaped one throws and is left untouched. */
export function loadPool(file = PRACTICE_FILE, lang = 'es') {
  return checkPool(JSON.parse(readFileSync(file, 'utf8')), file, lang);
}

/** Writes the whole pool through store.js (temp file, fsync, rename). */
export function savePool(file, pool, lang = 'es') {
  save(file, checkPool(pool, file, lang));
}
