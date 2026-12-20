// The site's local helper: serves web/. Standard library only.
// It listens on 127.0.0.1 and answers only requests that name it as their host and, when they carry
// an Origin, come from its own pages. Every write needs that Origin.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { realpathSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal, refuse } from './lib/refusal.js';
import { load, save } from './lib/store.js';
import { Stale } from './lib/supabase.js';
import { ask as claude, ModelError } from './lib/claude.js';
import { LANGS, POINTS, kit } from './lib/points.js';
import * as S from './lib/session.js';
import { practiceDays } from './lib/calendar.js';
import { companion, mastery, zone, dayKey, GOALS, CUE_MAX } from './lib/streak.js';
import * as V from './lib/vocab.js';
import * as W from './lib/words.js';
import * as OW from './lib/own-words.js';
import * as JV from './lib/vocab-ja.js';
import { render } from './lib/markdown.js';
import * as voice from './lib/voice.js';
import { spoken, KANJI, KANA } from './lib/ruby.js';
import * as C from './lib/chat.js';
import * as D from './lib/cedict.js';
import * as CH from './lib/chars.js';
import * as COV from './lib/coverage.js';
import * as R from './lib/reading.js';
import * as T from './lib/texts.js';
import * as X from './lib/exams.js';
import * as U from './lib/university.js';
import * as UI from './lib/uni-import.js';
import * as K from './lib/lesson-kit.js';
import * as L from './lib/ladder.js';
import { gated } from './lib/own-sentence.js';
import { formsEs, VERBOS_DIR } from './lib/forms-es.js';
import { levelled, a1Lessons, subjunctiveIn } from './lib/level-es.js';
import { ics } from './lib/reminder.js';

const SELF = fileURLToPath(import.meta.url);
const WEB = join(dirname(SELF), 'web');
const GRAMMAR = join(dirname(SELF), 'grammar');
const STORIES = join(dirname(SELF), 'stories', 'zh-char.json');   // ticket E: character stories written ahead of time (G8)
const MAX_BODY = 10_000;
const CHAT_BODY = 64_000;   // ticket 31: a whole talk, up to 30 turns of 600 characters
const MAX_WORD = 20;   // a word tap's word, as in lib/vocab-ja.js
const LESSON = /^([a-z]{2})\/([1-9]\d{0,2})$/;   // a practice lesson's point, es/16: one spelling only
const TODAYS = new Map([['today', 'es'], ['today/zh', 'zh']]);   // ticket 87: each language's Today by its name in ?lesson=; they never mix
const UNI = 'uni/';   // ticket 139: a University grammar line's session, `uni/<line id>` in ?lesson=; a Today-like session of its own
const EXAM_LANG = exam => X.EXAMS[exam.split('-')[0]].lang;
const isUni = name => typeof name === 'string' && name.startsWith(UNI);
export const PORT = 4848;
export const DATA_FILE = join(homedir(), 'claude-local', 'language-site', 'data.json');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',   // web/silence.wav, the Stories player's unlock clip (ticket 105); the CSP allows no data: media
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',   // the site's icons and manifest (20261206)
};
/** The site's icon, home-screen icon and manifest (20261206): in every page's head, web/*.html and the guide pages alike. */
export const ICON_LINKS = '<link rel="icon" href="/icons/favicon.svg" type="image/svg+xml"><link rel="icon" href="/icons/favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials"><meta name="theme-color" content="#FF7A00"><meta name="apple-mobile-web-app-title" content="Cuaderno">';
export const HEADERS = {
  'content-security-policy': "default-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
};

export function send(res, status, body) {
  res.writeHead(status, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** `hosted`: the hosted site's own host names (ALLOWED_HOSTS), served over https; without them, only this Mac's 127.0.0.1 and localhost. */
export function guard(req, hosted) {
  const port = req.socket.localPort;
  const hosts = hosted ?? [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host)) refuse(403, 'Forbidden');
  const origin = req.headers.origin;
  if (origin !== undefined && !hosts.some(h => origin === `${hosted ? 'https' : 'http'}://${h}`)) refuse(403, 'Forbidden');
  if (origin === undefined && req.method !== 'GET' && req.method !== 'HEAD') refuse(403, 'Forbidden');
}

function readBody(req, most = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= most) return chunks.push(chunk);
      reject(new Refusal(413, 'Too large'));
      req.removeAllListeners('data');
      req.resume();
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** The body of a write: JSON, and a plain object. */
export async function readJson(req, most = MAX_BODY) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) refuse(415, 'Send JSON');
  let body;
  try { body = JSON.parse(await readBody(req, most)); } catch (err) { if (err instanceof Refusal) throw err; refuse(400, 'Bad request'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) refuse(400, 'Bad request');
  return body;
}

async function serveFile(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { refuse(404, 'Not found'); }
  const full = join(WEB, rel === '/' ? 'index.html' : rel);
  const type = TYPES[extname(full)];
  if (!type || rel.includes('\0') || !full.startsWith(WEB + sep)) refuse(404, 'Not found');
  let body;
  try { body = await readFile(full); } catch { refuse(404, 'Not found'); }
  res.writeHead(200, { ...HEADERS, 'content-type': type, 'cache-control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const READING = new RegExp(`([${KANJI}]+)【[${KANA}]+】`, 'gu');   // furigana as lib/markdown.js shows it on a ja guide page

const practiseButton = ({ lesson, started }) => `<p class="practise"><a class="btn btn--primary" href="/practice.html?lesson=${lesson}&amp;mode=${started ? 'free' : 'first'}"><span class="btn__face">${started ? 'Practise again' : 'Practise this lesson'}</span></a></p>`;

/** `practice`: null, or `{lesson, started}` for a guide page whose lesson has practice (ticket 69): the button that ends the page. */
function grammarPage(md, lang, notes, practice = null, university = true) {
  const h1 = /^# (.+)$/m.exec(md)?.[1] ?? 'Grammar';
  const title = escHtml((notes && lang === 'ja' ? h1.replace(READING, '$1') : h1).replace(/\*/g, '').trim());   // a bold h1 word: no stars in the tab, no furigana
  const name = escHtml(LANGS[lang].name);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${ICON_LINKS}
<title>${title} · ${name}</title>
<link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/grammar.css">
</head><body><div class="page"><header class="top"><p class="brand" lang="${lang}">${name}</p><nav aria-label="Sections"><a href="/">Today</a><a href="/lessons.html" aria-current="page">Lessons</a>${university ? '<a href="/university.html">University</a>' : ''}<a href="/stories.html">Stories</a><a href="/exams.html">Exams</a><a href="/chars.html">Characters</a><a href="/chat.html">Chat</a><a href="/words.html">Words</a></nav></header><main class="reading${notes ? ' reading--notes' : ''}">${render(md, { lang, notes })}${practice ? practiseButton(practice) : ''}</main></div></body></html>
`;
}

/** `practiceFor(lang, guideSlug)`: createServer's `{lesson, started}` or null (ticket 69). */
async function serveGrammar(req, res, lang, slug, practiceFor, university = true) {
  if (!Object.hasOwn(LANGS, lang)) refuse(404, 'Not found');
  let md;
  try { md = await readFile(join(GRAMMAR, lang, `${slug}.md`), 'utf8'); } catch { refuse(404, 'Not found'); }
  res.writeHead(200, { ...HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : grammarPage(md, lang, slug.startsWith('guide/'), slug.startsWith('guide/') ? practiceFor(lang, slug.slice(6)) : null, university));   // a guide page is an Obsidian note
}

/**
 * practiceDir: the usage files (`<lang>/<slug>.json`) and fixed sets (`<lang>/<slug>.gate.json`); practiceFile: the item pool;
 * verbosDir: verbos's verb JSONs; gateFile: the own-sentence grader's gate (ticket 68), read on each own answer and overrule.
 * The other lesson files are read on the first lesson request (ticket 67).
 * @param {{dataFile: string, log?: (message: string) => void, ask?: Function, now?: () => Date, speech?: {fetch?: Function, keyFile?: string, audioDir?: string}, chatDir?: string, cedict?: string, subtlexFile?: string, storiesFile?: string, readingFile?: string, grammarDir?: string, practiceDir?: string, practiceFile?: string, verbosDir?: string, gateFile?: string, textsDir?: string, universityDir?: string, university?: boolean}} options
 * university: false leaves University out of the grammar pages' nav (hosted, for everyone but its owner)
 */
export function createServer({ dataFile, store = null, hosts = null, log = console.error, ask = claude, now = () => new Date(), speech = {}, chatDir = join(dirname(SELF), 'chat'), cedict = D.CEDICT_FILE, subtlexFile = COV.SUBTLEX_FILE, storiesFile = STORIES, readingFile = R.READING_FILE, grammarDir = GRAMMAR,
  practiceDir = join(dirname(SELF), 'practice'), practiceFile = K.PRACTICE_FILE, verbosDir = VERBOS_DIR, gateFile = K.GATE_FILE, textsDir = join(dirname(SELF), 'texts'), examsDir = join(dirname(SELF), 'exams'), universityDir = join(dirname(SELF), 'university'), university = true }) {
  const audioDir = speech.audioDir ?? voice.AUDIO_DIR;
  // On this Mac the data is the file, read once (a damaged file fails early). Hosted, `store` (lib/supabase.js docStore) holds
  // it: read on the first request, checked for a newer version before each one, and saved once at each request's end.
  let data = store ? null : load(dataFile);
  let dirty = false;   // hosted: data changed in this request and is not saved yet
  const sessions = new Map();   // one review session per point
  let busy = false;   // ponytail: one busy flag for all points; per-point flags if two tabs ever grade at once
  const guides = async () => {   // ticket 60: read on each request; no file = no guide, a damaged one throws (500)
    const out = {};
    for (const lang of Object.keys(LANGS)) {
      try { out[lang] = JSON.parse(await readFile(join(grammarDir, lang, 'guide', 'guide.json'), 'utf8')); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    }
    return out;
  };
  /** One language's guide.json, read now; null when there is none or it can't be read (the level filter then filters nothing). */
  const guideSync = lang => { try { return JSON.parse(readFileSync(join(grammarDir, lang, 'guide', 'guide.json'), 'utf8')); } catch { return null; } };
  const chatGuides = C.loadGuides(grammarDir, Object.keys(LANGS), log);   // ticket 73: the lessons a recap files mistakes under
  const chat = C.loadChat(chatDir, Object.keys(LANGS), log, chatGuides);   // ticket 31: read once at start
  let chatting = false;   // its own flag, so a slow chat reply never blocks a review answer
  let recapWords = [];   // ticket 96: what the last recap suggested, all that /api/chat/say reads (S5)
  let dict = null;   // ticket C: CC-CEDICT, read on the first word tap; a missing file breaks only the taps
  function dictionary() {
    try { return (dict ??= D.load(cedict)); } catch (err) { if (err.code === 'ENOENT') refuse(503, 'The dictionary file is missing, so words can’t be looked up'); throw err; }
  }
  /** Grading takes CC-CEDICT when it is there and grades on MMAH alone when it isn't: a missing file never stops a review. */
  /** What a speaker needs: a clip, or the browser's voice when there is none (S3). */
  const clipFor = async (lang, text, second = false) => {
    const browser = { lang: voice.SPEECH[lang], text };
    try { return { clip: await voice.clip(lang, text, { ...speech, second }), ...browser }; } catch (err) {
      if (!(err instanceof voice.VoiceError)) throw err;
      log(`speak: ${err.message}`);   // one fixed word, never the key (S4)
      return { fallback: true, ...browser };
    }
  };
  let coverage;   // ticket 98: SUBTLEX-CH, read on the first overview; no file or a bad one = no coverage line, never an error
  const coverageIfAny = () => {
    if (coverage !== undefined) return coverage;
    try { return (coverage = COV.load(subtlexFile)); } catch (err) {
      coverage = null;
      if (err.code !== 'ENOENT') log(`The SUBTLEX file can't be read, so the overview has no coverage: ${err.message}`);
      return null;
    }
  };
  const dictionaryIfAny = () => { try { return dictionary(); } catch (err) { if (err instanceof Refusal) return null; throw err; } };
  /** Ticket 94: saves a tapped Mandarin word, unless it is saved already; the page gets all but the new data. */
  function saveZh(shown, { word, nth }, dict) {
    const { data: next, saved, ...card } = W.saveZh(data, shown, word, dict, now(), nth);
    if (saved) write(next);
    return { ...card, saved };
  }
  let pool = null;   // ticket F: the reading pile's sentences, read on the first /api/read; a missing file breaks only the pile
  function readingPool() {
    try { return (pool ??= R.load(readingFile)); } catch (err) { if (err.code === 'ENOENT') refuse(503, "The reading pile isn't built yet. Build it with the seed's --point zh/read"); throw err; }
  }
  const stories = JSON.parse(readFileSync(storiesFile, 'utf8'));   // ticket E: read once at start; a damaged file fails early
  let deck = CH.fresh();   // the character deck's one session
  const drills = new Map();   // ticket 67: one practice-lesson session per lesson, beside the review map (L8)
  let checking = false;   // one flag for every lesson handler that awaits the model; the global busy is never held (L9)
  let examGrading = false;   // the Exams tab's writing feedback, its own flag
  const pools = new Map();   // the practice pools by language (ticket 85), each read on its language's first lesson request
  let forms = null;   // the verb forms, read on the first Spanish lesson request
  /** A language's pool sits beside `practiceFile`, so a server given a temp pool can't read a real one. */
  const poolPath = lang => (lang === 'es' ? practiceFile : join(dirname(practiceFile), basename(K.poolFile(lang))));
  /** What a Mandarin item's pinyin needs (lib/ladder.js show): the deck as it is now, and CC-CEDICT. A missing dictionary only loses the word taps. */
  const reading = ({ lang }) => (lang === 'zh' ? { data, dict: dictionaryIfAny() } : undefined);
  /** `es/16` checked against the guide: `{id, lang, n, slug}`. Not a string: 400; no such lesson: 404. */
  function lessonOf(id) {
    if (typeof id !== 'string') refuse(400, 'Name the lesson');
    const m = LESSON.exec(id);
    let slug = null;
    try { slug = m && K.slug(m[1], Number(m[2]), { grammarDir }); } catch (err) { if (!(err instanceof TypeError)) throw err; }
    if (!slug) refuse(404, 'Unknown lesson');
    return { id, lang: m[1], n: Number(m[2]), slug };
  }
  const NO_PRACTICE = 'No practice for this lesson yet.';   // with its stop: a Refusal's message ends as a sentence
  /** Ticket 103: the Spanish texts, read on every Stories request. Any error or no text at all makes the Stories routes 503 and nothing else (a throw here is the caller's to catch). */
  const textsOrNull = () => {
    const { texts, errors } = T.load(join(textsDir, 'es'));
    if (errors.length) errors.forEach(e => log(`texts/es/${e.file}: ${e.reason}`));
    return errors.length || !texts.length ? null : texts;
  };
  /** Ticket 106: Chat's scenarios with the dialogues' own, built on each request. Any trouble with the texts means none. */
  const chatNow = () => { try { const { texts, errors } = T.load(join(textsDir, 'es')); return errors.length ? chat : { ...chat, scenarios: [...chat.scenarios, ...T.scenarios(texts)] }; } catch { return chat; } };   // quiet: Stories logs a broken text (review 106)
  /** Ticket 137: the course file, read and checked on every request; any trouble is a 503 for the University routes and nothing else. */
  const fileCourse = () => {
    try { return U.parse(JSON.parse(readFileSync(join(universityDir, 'course.json'), 'utf8'))); } catch (err) {
      log(`university: ${err.message}`);
      refuse(503, "The course file can't be read right now");
    }
  };
  /** 20261206: the course file's lines, then the ones imported from slides (`data.uni.imports`). A broken import costs only itself. */
  const courseOrRefuse = () => UI.withImports(fileCourse(), data, log);
  let catalog = null;   // 20261206 import: the Spanish lessons and usages the site can practise, read on the first import
  /** `[{lesson, title, usages: [{id, name}]}]` from practice/es; a file that can't be read is left out and logged. */
  const catalogOf = () => (catalog ??= (() => { try { return readdirSync(join(practiceDir, 'es')); } catch (err) { log(`university import: ${err.message}`); return []; } })().filter(f => /^\d+-[a-z0-9-]+\.json$/.test(f) && !f.endsWith('.gate.json')).sort().flatMap(f => {
    try {
      const j = JSON.parse(readFileSync(join(practiceDir, 'es', f), 'utf8'));
      const title = f.replace(/^\d+-|\.json$/g, '').replace(/-/g, ' ');
      return Number.isInteger(j.lesson) && Array.isArray(j.usages) ? [{ lesson: j.lesson, title, usages: j.usages.filter(u => typeof u?.id === 'string').map(u => ({ id: u.id, name: String(u.name ?? u.id) })) }] : [];
    } catch (err) { log(`university import: practice/es/${f}: ${err.message}`); return []; }
  }));
  /** Ticket 138: what Today's Spanish row says of University; null on any trouble with the course file, which that tab reports itself. No file is no course: Today then says nothing and logs nothing (the folder never ships). */
  const universityHome = () => {
    if (!university || !existsSync(join(universityDir, 'course.json'))) return null;
    // `uses` (ticket 139): the grammar uses up there today, which come up nowhere else; a line whose lesson files are down counts none
    try { const course = courseOrRefuse(); return { due: U.owed(data, course, now()), uses: U.owedUses(data, course, now(), uniOf), cards: data.cards.filter(c => c.list === 'class').length }; } catch (err) { if (err instanceof Refusal) return null; throw err; }
  };
  const textsOrRefuse = () => textsOrNull() ?? refuse(503, "The texts can't be read right now");
  /** The lesson's usages, the pool and the verb forms. A missing or damaged file makes every lesson route 503 and nothing else (L10). */
  function practiceOf({ lang, n, slug }) {
    if (lang !== 'es' && lang !== 'zh') refuse(503, NO_PRACTICE);   // the lesson graders know these two
    let json;
    try { json = JSON.parse(readFileSync(join(practiceDir, lang, `${slug}.json`), 'utf8')); } catch (err) {
      if (err.code === 'ENOENT') refuse(503, NO_PRACTICE);
      log(`practice: ${err.message}`);
      refuse(503, 'A practice file is damaged');
    }
    try {
      const usages = K.usages(json, { lang });
      if (json.lesson !== n) throw new TypeError(`practice/${lang}/${slug}.json is for lesson ${json.lesson}`);
      // Ticket 124: an item is its usage's lesson's, whatever number the pool stores. Read once: a moved usage needs a restart, as a new pool does.
      if (lang === 'es') forms ??= formsEs(verbosDir);
      if (!pools.has(lang)) {
        const homed = K.homed(K.loadPool(poolPath(lang), lang), join(practiceDir, lang), lang, log);
        pools.set(lang, lang === 'es' ? levelled(homed, forms, a1Lessons(guideSync('es'))) : homed);   // 20261208: A1 lessons without subjunctive sentences
      }
      return { usages, type: json.type, point: K.DRILLS[`${lang}/${n}`], pool: pools.get(lang), forms };
    } catch (err) {
      log(`practice: ${err.message}`);
      refuse(503, 'A practice file is missing or damaged');
    }
  }
  /** Ticket 69: `{lesson, started}` for a guide lesson with working practice (usage file, pool, forms), else null. Only a Refusal is "no". */
  function practiceState(lang, slug) {
    const n = Number(/^(\d{1,3})-/.exec(slug)?.[1]);
    if ((lang !== 'es' && lang !== 'zh') || !n) return null;   // ticket 86: Mandarin guides too
    try { practiceOf({ lang, n, slug }); } catch (err) { if (err instanceof Refusal) return null; throw err; }
    const drill = K.DRILLS[`${lang}/${n}`];
    return { lesson: `${lang}/${n}`, started: L.started(data, drill ?? `${lang}/${n}`, Boolean(drill)), ...(drill && { drill }) };
  }
  /** Ticket 70: one language's started lessons whose files work, together: their usages (each knowing its lesson) and the gap items of those usages. A lesson that fails, for any reason, is left out and `failed` says so: /api/home calls this, and Today must not depend on a lesson file or the guide. */
  function todayOf(lang) {
    const usages = [], items = [];
    let failed = false;
    for (const point of new Set(data.cards.map(c => c.point))) {
      const drill = Object.keys(K.DRILLS).find(id => K.DRILLS[id] === point);   // ticket 79: ser/estar's reviews are lesson 31's, on its sentences in data.json
      if (LESSON.exec(drill ?? point)?.[1] !== lang) continue;
      try {
        const lesson = lessonOf(drill ?? point), p = practiceOf(lesson);
        usages.push(...p.usages.map(u => ({ ...u, lesson: lesson.n, type: p.type })));
        const stored = drill ? L.drillItems(data, point, lesson.n) : p.pool.items;
        items.push(...stored.filter(i => (i.kind === 'gap' || i.kind === 'translate') && i.lesson === lesson.n && p.usages.some(u => u.id === i.usage)));
      } catch (err) {
        if (!(err instanceof Refusal)) log(`practice: ${err.message}`);
        failed = true;
      }
    }
    return { usages, pool: { items }, failed };
  }
  /**
   * Ticket 139: what a University grammar line practises: the usages of its lessons (each knowing its lesson, as todayOf's), and
   * the gap and translate items of the usages it lists, inside its tenses. Refuses as lessonOf and practiceOf do, and with a 503
   * when a lesson's file lacks a usage the line lists.
   */
  function uniOf(line) {
    const usages = [], items = [];
    for (const { lesson: n, usages: ids } of line.lessons) {
      const p = practiceOf(lessonOf(`es/${n}`));
      for (const id of ids) if (!p.usages.some(u => u.id === id)) refuse(503, `Lesson ${n} has no usage ${id}`);
      usages.push(...p.usages.map(u => ({ ...u, lesson: n, type: p.type })));
      const stored = p.point ? L.drillItems(data, p.point, n) : p.pool.items;
      items.push(...stored.filter(i => (i.kind === 'gap' || i.kind === 'translate') && i.lesson === n && ids.includes(i.usage) && U.inTenses(i.es, line.tenses, p.forms)));
    }
    return { usages, pool: { items } };
  }
  /** 20261206 Start today: every grammar line's usages and items as one, each once; a line whose files are down is left out. */
  function uniAll() {
    const usages = new Map(), items = new Map();
    for (const line of courseOrRefuse().lines.filter(l => l.kind === 'grammar')) {
      let p;
      try { p = uniOf(line); } catch (err) { if (err instanceof Refusal) continue; throw err; }
      for (const u of p.usages) usages.set(`${u.lesson}:${u.id}`, u);
      for (const i of p.pool.items) items.set(i.id ?? JSON.stringify(i), i);
    }
    return { usages: [...usages.values()], pool: { items: [...items.values()] } };
  }
  /**
   * 20261206 Start today: Spanish's work for the day as steps, exam material first: University's class words, University's
   * grammar, Today's sentences, then the saved words. A step is there only when it has something now. Reads, writes nothing.
   */
  async function runSteps() {
    const steps = [];
    if (university && existsSync(join(universityDir, 'course.json'))) {
      try {
        const course = courseOrRefuse();
        if (U.owed(data, course, now()) > 0) steps.push({ href: `/words.html?lang=es&line=${U.ALL}`, label: 'University words' });
        if (U.owedUses(data, course, now(), uniOf) > 0) steps.push({ href: `/practice.html?uni=${U.ALL}`, label: 'University grammar' });
      } catch (err) { if (!(err instanceof Refusal)) throw err; }
    }
    const p = await practiceHome('es');
    if (p && p.due + p.new > 0) steps.push({ href: '/practice.html?mode=today', label: 'Spanish sentences' });
    if (W.queue(data, 'es', now()).length) steps.push({ href: '/words.html?lang=es', label: 'Your words' });
    return steps;
  }
  /** A lesson's session, or null when it has nothing to serve. Refuses as practiceOf does. */
  function lessonSession(id, mode) {
    const { usages, type, point: drill, pool } = practiceOf(lessonOf(id));
    return L.build(data, pool, id, { mode, usages, type, ...(drill && { point: drill }) });
  }
  /** Ticket 80: the first lesson in guide order that isn't started and that Start lesson could really start. `chapter` is its level (ticket 123). */
  async function nextLesson(lang) {
    for (const { title: chapter, lessons: list } of (await guides())[lang]?.chapters ?? []) for (const { slug, title } of list) {
      const st = practiceState(lang, slug);
      if (st && typeof title === 'string' && !st.started && !(st.drill && data.cards.some(c => c.point === st.drill)) && lessonSession(st.lesson, 'first')) return { lesson: st.lesson, slug, title, chapter };
    }
    return null;
  }
  /** Tickets 80, 87: what Today shows for a language: what its session owes, and the next lesson. Null on any trouble, or with nothing of the practice working: the old tiles and their review link stay, and Today never depends on the guide. */
  async function practiceHome(lang) {
    try {
      const { usages, pool, failed } = todayOf(lang), next = await nextLesson(lang);
      if (failed || (!usages.length && !next)) return null;
      const owed = L.due(data, pool, now(), lang);
      return { due: owed.due.length, new: owed.new.length, next, started: usages.length > 0 };   // started (20261208): Today tells "done" from "not begun"
    } catch (err) {
      log(`practice: ${err.message}`);
      return null;
    }
  }
  /** O6: whether the lesson's own sentences may rate its cards. A missing or damaged gate means feedback only, never 503. */
  const gateOf = ({ id, lang, slug }) => gated(gateFile, id, join(practiceDir, lang, `${slug}.gate.json`));
  /** Saves first; memory follows only when the file did. */
  const write = next => {
    if (store) { data = next; dirty = true; return; }   // hosted: saved at the request's end (see `serve`)
    save(dataFile, next); data = next;
  };
  const sessionOf = point => {
    if (!sessions.has(point)) sessions.set(point, S.fresh(point));
    return sessions.get(point);
  };

  function commit(change) {
    write(change.data);
    keep(change.session);
  }
  const keep = session => sessions.set(session.point, session);
  function current(point) {
    const session = S.next(data, sessionOf(point), now());
    keep(session);
    return S.show(data, session);
  }

  async function handle(req, res) {
    guard(req, hosts);
    const url = new URL(req.url, 'http://127.0.0.1');
    const { pathname } = url;
    if (pathname.startsWith('/api/')) {
      const route = `${req.method} ${pathname}`;
      if (route === 'GET /api/export') {   // a copy of the whole data file, for a backup; reads only
        res.writeHead(200, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="data.json"' });
        return res.end(JSON.stringify(data, null, 1));
      }
      if (route === 'GET /api/chat/setup') return send(res, 200, C.setup(chatNow()));   // ticket 31: before the ?point and ?mode checks, which these ignore
      if (route === 'POST /api/chat/reply') {   // nothing here writes data.json
        const talk = C.check(chatNow(), await readJson(req, CHAT_BODY));
        if (chatting) refuse(409, 'Still writing the last reply');
        chatting = true;
        // ponytail: no abort when the tab closes; add an AbortController if a closed tab ever leaves Claude running long
        try {
          return send(res, 200, await C.reply(talk, ask, C.rubyOf(talk) === 'pinyin' ? dictionaryIfAny() : null));   // ticket G: zh pinyin checks against CC-CEDICT
        } catch (err) {
          if (!(err instanceof ModelError)) throw err;
          return send(res, 502, { error: err.message, retry: !err.fatal });
        } finally { chatting = false; }
      }
      if (route === 'POST /api/chat/say') {   // ticket 96: a word of the last recap, which has no card yet; never free text (S5)
        const { word } = await readJson(req);
        const w = recapWords.find(x => x.word === word);
        if (!w) refuse(404, 'Unknown word');
        return send(res, 200, await clipFor(w.lang, w.text));
      }
      if (route === 'POST /api/chat/word') {   // ticket 95: the one chat route that writes, a tapped word and nothing of the talk
        const body = await readJson(req);
        const tap = W.chatTap(data, body, LANGS[body.lang]?.lookup ? dictionary() : null);
        if (tap.card >= 0) return send(res, 200, W.chatSaved(data, tap));
        const meaning = tap.meaning ?? await (tap.lang === 'ja' ? JV.meaningIn(tap.line.ja, tap.word, { ask, reading: tap.reading }) : V.meaningIn(tap.line.es, tap.word, { ask }));
        const out = W.chatSave(data, tap, meaning, now());   // data as it is now
        if (out.data !== data) write(out.data);
        return send(res, 200, out.answer);
      }
      if (route === 'POST /api/chat/recap') {   // ticket 73, PL8: never rated, nothing here writes data.json
        const talk = C.check(chatNow(), await readJson(req, CHAT_BODY), { end: true });
        if (chatting) refuse(409, 'Still writing the last reply');
        chatting = true;
        try {
          const out = await C.recap(talk, ask, chatGuides.get(talk.code) ?? []);
          const words = W.suggested(data, talk.code, talk.turns.filter(t => t.who === 'partner'), out.words, LANGS[talk.code].lookup ? dictionaryIfAny() : null);
          recapWords = words.map(w => ({ word: w.word, lang: talk.code, text: talk.code === 'ja' ? w.reading : w.word }));
          return send(res, 200, { ...out, words });
        } catch (err) {
          if (!(err instanceof ModelError)) throw err;
          return send(res, 502, { error: err.message, retry: !err.fatal });
        } finally { chatting = false; }
      }
      // Ticket E: the character deck (zh/char) is no grammar point, so its routes come before the ?point check. No model call.
      if (route === 'GET /api/chars/overview') return send(res, 200, CH.overview(data, coverageIfAny(), now()));
      if (route === 'GET /api/chars/today') return send(res, 200, CH.today(data, now()));
      if (route === 'GET /api/chars/review') {
        deck = CH.next(data, deck, now());
        return send(res, 200, { item: CH.show(data, deck) });
      }
      if (route === 'POST /api/chars/answer') {
        const { char, prompt, typed } = await readJson(req);
        if (!deck.current || char !== deck.current.char || prompt !== deck.current.prompt) refuse(409, 'Load the next card first');
        const out = CH.answer(data, deck, typed, now(), dictionaryIfAny());   // synchronous: nothing can grade in between
        if (out.result.done) write(out.data);
        deck = out.session;
        return send(res, 200, out.result);
      }
      if (route === 'POST /api/chars/story/open') {
        const { char } = await readJson(req);   // first: data and deck as they are once the body is in
        const out = CH.opened(data, deck, stories, char, now());
        write(out.data);
        return send(res, 200, out.result);
      }
      if (route === 'POST /api/chars/story') {
        const { char, text } = await readJson(req);
        const out = CH.saveStory(data, deck, stories, char, text);
        write(out.data);
        return send(res, 200, out.result);
      }
      // Ticket 103: the Stories tab (G9, G14). Spanish only; no model call. The server grades: a text's answers leave it only through /answer.
      if (pathname === '/api/texts' || pathname.startsWith('/api/texts/')) {
        if ((url.searchParams.get('lang') ?? 'es') !== 'es') refuse(404, 'Unknown language');
        const texts = textsOrRefuse();
        if (route === 'GET /api/texts') return send(res, 200, T.list(texts, data));
        const [, id, action, extra] = /^\/api\/texts\/([^/]+)(?:\/([^/]+))?(\/.*)?$/.exec(pathname) ?? [];
        const text = texts.find(t => t.data.id === (() => { try { return decodeURIComponent(id ?? ''); } catch { return null; } })())?.data;
        if (!text || extra) refuse(404, 'Unknown text');
        if (route === `GET /api/texts/${id}`) return send(res, 200, T.shown(text));
        if (route === `POST /api/texts/${id}/answer`) { const { question, choice } = await readJson(req); return send(res, 200, T.answer(text, question, choice)); }
        if (route === `POST /api/texts/${id}/done`) { const body = await readJson(req); write(T.done(data, text, body, now())); return send(res, 200, {}); }   // first the body, then data as it is once the body is in (review 103)
        if (route === `POST /api/texts/${id}/word`) {   // ticket 104 (M6): a tap shows the meaning and saves the word with the line
          const { line, word } = await readJson(req);   // first the body, then data as it is
          if (!Number.isInteger(line) || line < 0 || line >= text.lines.length) refuse(400, 'Pick a line of the text');
          const w = V.wordIn(text.lines[line].es, word);
          const had = V.savedWord(data, w);
          if (had) return send(res, 200, { word: w, meaning: had.meaning, saved: false });
          const meaning = (Object.hasOwn(text.glosses, w) ? text.glosses[w] : null) ?? await V.meaningIn(text.lines[line].es, w, { ask });   // a model failure is meaningIn's 502, before anything is saved
          const out = W.textSave(data, text, line, w, meaning, now());   // data as it is now
          if (out.data !== data) write(out.data);
          return send(res, 200, { word: w, meaning: out.saved ? meaning : (V.savedWord(out.data, w)?.meaning ?? meaning), saved: out.saved });
        }
        if (route === `POST /api/texts/${id}/speak`) {   // ticket 105 (S5): only a line of the text, never free text
          const { line } = await readJson(req);
          if (!Number.isInteger(line) || line < 0 || line >= text.lines.length) refuse(400, 'Pick a line of the text');
          return send(res, 200, await clipFor('es', text.lines[line].es, text.kind === 'dialogue' && text.lines[line].speaker !== text.lines[0].speaker));
        }
        refuse(404, 'Not found');
      }
      // 20261206: the Exams tab (DELE first). The server grades: answers and deciding lines leave a set only through /answer,
      // /recall and /done. Writing feedback is the one model call; without a key the page gets the self-check alone.
      if (pathname === '/api/exams' || pathname.startsWith('/api/exams/')) {
        const { sets, errors } = X.load(examsDir);
        errors.forEach(e => log(`exams/${e.file}: ${e.reason}`));   // a broken set is left out; the others work
        if (route === 'GET /api/exams') return send(res, 200, X.overview(sets, data, now()));
        if (route === 'GET /api/exams/due') {
          const exam = url.searchParams.get('exam');
          if (!Object.hasOwn(X.FORMATS, exam ?? '')) refuse(404, 'Unknown exam');
          return send(res, 200, { due: X.due(sets, data, exam, now()) });
        }
        const [, exam, id, action, extra] = /^\/api\/exams\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/([a-z]+))?(\/.*)?$/.exec(pathname) ?? [];
        const set = sets.find(s => s.exam === exam && s.data.id === id)?.data;
        if (!set || extra) refuse(404, 'Unknown set');
        const base = `/api/exams/${exam}/${id}`;
        if (route === `GET ${base}`) return send(res, 200, X.shown(exam, set));
        const part = X.partOf(X.FORMATS[exam], set.part);
        if (route === `GET ${base}/transcript` && part.kind !== 'write') return send(res, 200, { texts: X.transcript(set) });
        if (route === `POST ${base}/answer`) { const { question, choice } = await readJson(req); return send(res, 200, X.answer(exam, set, question, choice)); }
        if (route === `POST ${base}/done`) {
          const { choices } = await readJson(req);   // first the body, then data as it is once the body is in
          const out = X.done(data, exam, set, choices, now());
          write(out.data);
          return send(res, 200, { right: out.right, total: out.total });
        }
        if (route === `POST ${base}/recall`) {
          const { question, choice } = await readJson(req);
          const { data: next, ...out } = X.recall(data, exam, set, question, choice, now());
          write(next);
          return send(res, 200, out);
        }
        if (route === `POST ${base}/speak` && part.audio) {   // a line of the set, never free text (S5)
          const { text, line } = await readJson(req);
          const t = Number.isInteger(text) ? set.texts[text] : null;
          if (!t || !Number.isInteger(line) || line < 0 || line >= t.lines.length) refuse(400, 'Pick a line of the set');
          const first = t.lines[0].speaker;
          return send(res, 200, await clipFor(EXAM_LANG(exam), t.lines[line].es, Boolean(first) && t.lines[line].speaker !== first));
        }
        if (route === `POST ${base}/write` && part.kind === 'write') {
          const { task, text } = await readJson(req);
          if (!Number.isInteger(task) || task < 0 || task >= set.tasks.length) refuse(400, 'Pick a task');
          if (typeof text !== 'string' || !text.trim()) refuse(400, 'Write your answer first');
          if (text.length > X.MAX_WRITE) refuse(413, 'That answer is too long');
          const self = X.selfCheck(exam, set, task, text);
          if (examGrading) refuse(409, 'Still rating the last answer');
          examGrading = true;
          let feedback = null, error = null;
          try {
            feedback = X.checkFeedback(await ask(X.feedbackRequest(exam, set, task, text)), text, () => new ModelError('Claude did not answer in a form the site can read.'));
          } catch (err) {
            if (!(err instanceof ModelError)) throw err;
            error = err.message;
          } finally { examGrading = false; }
          write({ ...data, log: [...data.log, { at: now().toISOString(), point: `exam/${exam}`, set: set.id, task, words: self.words, ...(feedback && { score: feedback.score }) }] });
          return send(res, 200, { self, feedback, error });
        }
        refuse(404, 'Not found');
      }
      // Ticket F: the reading pile (N9), no grammar point either. No model call.
      if (route === 'GET /api/read') return send(res, 200, R.show(data, readingPool()));
      if (route === 'POST /api/read') {
        const { sentence } = await readJson(req);
        write(R.read(data, readingPool(), sentence, now()));
        return send(res, 200, { read: sentence });
      }
      // Ticket 67: practice lessons are no grammar points either. The page names the lesson in ?lesson= after starting it.
      if (route === 'POST /api/lesson/start') {
        const { lesson: id, mode, brief: wantsBrief } = await readJson(req);
        if (mode === L.TODAY && isUni(id)) {   // ticket 139: one grammar line of the course; nothing owed is an empty session, as Today's is
          const all = id.slice(UNI.length) === U.ALL;   // 20261206 Start today: every grammar line that works, as one session
          const line = all ? { title: 'University grammar' } : courseOrRefuse().lines.find(l => l.kind === 'grammar' && l.id === id.slice(UNI.length));
          if (!line) refuse(404, 'Unknown line');
          let practice;
          if (all) practice = uniAll();
          else try { practice = uniOf(line); } catch (err) { if (err instanceof Refusal) refuse(503, "This line's lesson files can't be read right now"); throw err; }
          const session = L.today(data, practice.pool, { usages: practice.usages, now: now(), uni: true });
          drills.set(id, session);
          return send(res, 200, { total: session.items.length, mode: session.mode, title: line.title });
        }
        if (mode === L.TODAY) {   // ticket 70: every started lesson of the language; nothing due is an empty session, not an error
          const name = TODAYS.has(id) ? id : L.TODAY, lang = TODAYS.get(name);
          const { usages, pool, failed } = todayOf(lang);
          const session = L.today(data, pool, { usages, now: now(), lang });
          if (failed && !session.items.length) refuse(503, 'A practice file is missing or damaged');
          drills.set(name, session);
          return send(res, 200, { total: session.items.length, mode: session.mode });
        }
        if (mode !== 'first' && mode !== 'free') refuse(400, 'Unknown mode');
        const session = lessonSession(id, mode);
        if (!session) refuse(503, NO_PRACTICE);
        drills.set(id, session);
        // 20261208: a first session opens on a rule card: each usage's name and why, with one example from this session's own items
        const brief = session.mode === 'first' && wantsBrief === true ? session.usages.map(u => {
          const ex = session.items.find(i => i.usage === u.id && typeof i.es === 'string' && typeof i.form === 'string' && i.es.includes(i.form) && !(forms && subjunctiveIn(i.es, forms)));   // the card's one example stays plain: no subjunctive beside an indicative rule
          return { name: u.name, why: u.why, ...(ex && { example: { es: ex.es, form: ex.form, ...(typeof ex.en === 'string' && { en: ex.en }) } }) };
        }) : undefined;
        return send(res, 200, { total: session.items.length, mode: session.mode, ...(brief && { brief }) });
      }
      if (pathname.startsWith('/api/lesson/')) {
        if (!['GET /api/lesson/item', 'POST /api/lesson/answer', 'POST /api/lesson/overrule', 'POST /api/lesson/speak', 'POST /api/lesson/gap', 'POST /api/lesson/flag', 'POST /api/lesson/word', 'POST /api/lesson/skip'].includes(route)) refuse(404, 'Not found');
        const named = url.searchParams.get('lesson');   // Today (ticket 70) holds what it needs; its session exists only if the forms loaded
        const mixed = TODAYS.has(named) || isUni(named);   // and so does a University line's (ticket 139), which is Spanish
        const lesson = mixed ? { id: named, lang: TODAYS.get(named) ?? 'es' } : lessonOf(named);
        const { forms: verbs } = mixed ? { forms } : practiceOf(lesson);
        if (route === 'GET /api/lesson/item') {   // writes the pending answer, then serves the next item, or null at the end (L5)
          const session = drills.get(lesson.id);
          if (!session) refuse(409, 'Start the lesson first');
          const out = L.next(data, session);
          if (out.data !== data) write(out.data);
          drills.set(lesson.id, out.session);
          const shown = L.show(out.session, reading(lesson));
          // Ticket 74: at the end of a lesson's session, its Chat scenario, if it has one. Today has no lesson of its own.
          const scenario = shown || mixed ? undefined : chat.scenarios.find(c => c.lang === lesson.lang && c.lesson === lesson.slug)?.id;
          return send(res, 200, { item: shown, mode: out.session.mode, ...(scenario && { scenario }) });
        }
        const body = await readJson(req);   // first: the session as it is once the body is in
        if (typeof body.item !== 'string') refuse(400, 'Name the item');
        const session = drills.get(lesson.id);
        if (!session) refuse(409, 'Start the lesson first');
        const item = L.current(session);
        if (!item || body.item !== item.id) refuse(409, 'Load the next item first');
        if (route === 'POST /api/lesson/answer') {
          if (session.done) refuse(409, 'Load the next item first');
          if (checking) refuse(409, 'Still checking the last answer');
          checking = true;
          try {
            const out = await L.answer(session, body.typed, { forms: verbs, ask, now: now(), gate: item.kind === 'own' && gateOf(lesson), reading: reading(lesson) });
            // Flagged or restarted meanwhile: this answer is void. Nothing is written here; next() writes into data as it is then.
            if (drills.get(lesson.id) !== session) refuse(409, 'Load the next item first');
            drills.set(lesson.id, out.session);
            return send(res, 200, out.result);
          } finally { checking = false; }
        }
        if (route === 'POST /api/lesson/overrule') {   // O7: "Not right?" on your own sentence or a Mandarin gap or fix, which no gate holds back; after Next the item is gone (409 above)
          const out = L.overrule(session, { gate: Boolean(item.zh) || gateOf(lesson), now: now(), reading: reading(lesson) });
          drills.set(lesson.id, out.session);
          return send(res, 200, out.result);
        }
        if (route === 'POST /api/lesson/speak') {   // the current dictation's text, never the body's; none goes back (L8)
          if (item.kind !== 'dictation') refuse(400, 'Nothing to play');
          try {
            return send(res, 200, { clip: await voice.clip(lesson.lang, item.zh ?? item.es, speech) });
          } catch (err) {
            if (!(err instanceof voice.VoiceError)) throw err;
            log(`speak: ${err.message}`);   // one fixed word, never the key (S4)
            // B1: the dictation becomes the gap of the same sentence, if the lesson is still where it was after the await
            const live = drills.get(lesson.id), swapped = live && L.current(live)?.id === item.id && L.fallback(data, practiceOf(lesson).pool, live);
            if (!swapped) return send(res, 200, { fallback: true });
            drills.set(lesson.id, swapped);
            return send(res, 200, { fallback: true, item: L.show(swapped, reading(lesson)) });
          }
        }
        if (route === 'POST /api/lesson/gap') {   // the dictation as the gap of its sentence, by choice: someone may not be able to hear it
          if (item.kind !== 'dictation') refuse(400, 'Not a dictation');
          const swapped = L.fallback(data, practiceOf(lesson).pool, session);
          if (!swapped) return send(res, 200, { item: null });
          drills.set(lesson.id, swapped);
          return send(res, 200, { item: L.show(swapped, reading(lesson)) });
        }
        if (route === 'POST /api/lesson/word') {   // ticket 78: a tapped word; only what the page shows now, and the session doesn't move
          if (lesson.lang === 'zh') {   // ticket 94: from CC-CEDICT, no model
            const dict = dictionary(), shown = L.shownZh(session, dict);
            if (!shown) refuse(400, 'Pick a word from the sentence');
            return send(res, 200, saveZh(shown, body, dict));
          }
          const part = L.sentencesShown(session).find(p => typeof body.word === 'string' && V.words(p.text).includes(body.word.normalize('NFC').toLowerCase()));
          const word = V.wordIn(part?.text ?? '', body.word);
          const had = V.savedWord(data, word);
          if (had) return send(res, 200, { word, meaning: had.meaning, saved: false });
          const text = await V.meaningIn(part.text, word, { ask });
          write(V.addFrom(data, part.sentence, word, text, now()));   // data as it is now: answers may have been graded meanwhile
          return send(res, 200, { word, meaning: text, saved: true });
        }
        if (route === 'POST /api/lesson/skip') {   // 20261208: the model couldn't judge; the item waits at the end, nothing rated
          drills.set(lesson.id, L.skip(session));
          return send(res, 200, { skipped: item.id });
        }
        if (route === 'POST /api/lesson/flag') {
          const out = L.flag(data, session, now());
          write(out.data);
          drills.set(lesson.id, out.session);
          return send(res, 200, { flagged: item.id });
        }
        refuse(404, 'Not found');
      }
      // Ticket 91: the Words tab. No grammar point, no model call.
      if (route === 'GET /api/university') {   // tickets 137 to 139: the map; a grammar line also says where its first lesson is read
        const o = U.overview(data, courseOrRefuse(), now(), uniOf);
        // any trouble with the guide leaves the row without its link: the vocabulary lines must not go down with it (review 138)
        const read = n => { try { return `/grammar/es/guide/${lessonOf(`es/${n}`).slug}`; } catch (err) { if (!(err instanceof Refusal)) log(`university: ${err.message}`); return null; } };
        return send(res, 200, { ...o, parts: o.parts.map(p => ({ ...p, lines: p.lines.map(l => (l.kind === 'grammar' ? { ...l, read: read(l.lessons[0]) } : l)) })), imports: UI.importsOf(data) });
      }
      // 20261206: slides into University. The page sends the slides' text (web/pptx.js), never the file; owner-only like the rest.
      if (route === 'POST /api/university/import/draft') {
        if (!university) refuse(404, 'Not found');
        fileCourse();   // no course, no import
        const deck = UI.slidesOf(await readJson(req, UI.BODY_MAX));
        return send(res, 200, await UI.draft(deck, { ask, catalog: catalogOf(), data }));
      }
      if (route === 'POST /api/university/import/accept') {
        if (!university) refuse(404, 'Not found');
        const out = UI.accept(await readJson(req, UI.BODY_MAX), { data, course: courseOrRefuse(), catalog: catalogOf(), now: now() });
        write(out.data);
        return send(res, 200, { import: UI.importsOf(out.data).find(i => i.id === out.import.id), added: out.added, skipped: out.skipped, marked: out.marked });
      }
      if (route === 'POST /api/university/import/remove') {
        if (!university) refuse(404, 'Not found');
        const body = await readJson(req);
        write(UI.remove(data, typeof body?.id === 'string' ? body.id : '', fileCourse()));
        return send(res, 200, { imports: UI.importsOf(data) });
      }
      if (route === 'GET /api/words/overview') return send(res, 200, W.overview(data, now()));
      if (route === 'GET /api/words/queue') {
        const lang = url.searchParams.get('lang');
        if (!Object.hasOwn(LANGS, lang ?? '')) refuse(404, 'Unknown language');
        const line = url.searchParams.get('line');
        if (line === null) return send(res, 200, { cards: W.served(data, lang, now()) });
        const course = courseOrRefuse(), only = lang === course.lang ? U.wordsOf(course, line) : null;
        if (!only) refuse(404, 'Unknown line');
        return send(res, 200, { cards: W.served(data, lang, now(), only), title: line === U.ALL ? 'University words' : course.lines.find(l => l.id === line).title });
      }
      if (route === 'POST /api/words/rate') {
        const body = await readJson(req);
        const out = W.rate(data, body, now());
        write(out.data);
        return send(res, 200, out.card);
      }
      if (route === 'POST /api/words/known') {
        const body = await readJson(req);
        write(W.setKnown(data, body, now()));
        return send(res, 200, { known: body.known });
      }
      if (route === 'POST /api/words/aside') {   // ticket 138: "Not right?" on a class card
        const body = await readJson(req);
        write(W.setAside(data, body, now()));
        return send(res, 200, { aside: body.aside });
      }
      if (route === 'POST /api/words/add') {   // 20261206: your own word, typed in; no model call
        const body = await readJson(req);
        const out = OW.addOwn(data, body, now(), body.lang === 'zh' ? dictionaryIfAny() : null);
        write(out.data);
        return send(res, 200, { card: out.card, word: out.word, ...(out.reading !== undefined && { reading: out.reading }) });
      }
      if (route === 'POST /api/words/fill') {   // 20261206: suggestions for the add form, never saved here; Mandarin from CC-CEDICT, no call
        const body = await readJson(req);
        return send(res, 200, await OW.fill(body, { ask, dict: body.lang === 'zh' ? dictionaryIfAny() : null }));
      }
      if (route === 'POST /api/words/zh') {   // ticket 94: a word from a review or the reading pile; a lesson's goes through /api/lesson/word
        const body = await readJson(req);
        const dict = dictionary();
        const s = body.pile ? readingPool().find(x => x.id === body.sentence) : data.sentences.find(x => x.id === body.sentence && x.zh);   // the same Tatoeba sentence can be both, and only a review's has a blank
        if (!s) refuse(404, 'Unknown sentence');
        return send(res, 200, saveZh({ sentence: s, tokens: s.words ?? D.segment(s.zh, dict), gapAt: body.pile ? undefined : s.gapAt }, body, dict));
      }
      if (route === 'POST /api/words/speak') {   // ticket 92: a card and what to read, never free text (S5)
        const body = await readJson(req);
        const { lang, text } = W.spokenText(data, body.card, body.what);
        return send(res, 200, await clipFor(lang, text));
      }
      const point = url.searchParams.get('point') ?? S.POINT;   // from the page: check before use
      if (!Object.hasOwn(POINTS, point)) refuse(404, 'Unknown point');
      if (url.searchParams.has('mode')) refuse(400, 'Unknown mode');   // ticket 97: the practice mode is gone
      if (route === 'GET /api/home') {
        const nextText = () => { try { const t = textsOrNull(), id = t && T.list(t, data).next, x = t?.find(y => y.data.id === id)?.data; return x ? { next: { id, title: x.title, kind: x.kind, minutes: x.minutes } } : null; } catch { return null; } };   // Today never fails because of the texts
        const practice = { es: await practiceHome('es'), zh: await practiceHome('zh') };
        const charsHome = () => { try { const t = CH.today(data, now()); return { due: t.due + t.fresh }; } catch (err) { log(`chars on Today: ${err.message}`); return null; } };   // 20261206: Mandarin's third recall
        return send(res, 200, { calendar: practiceDays(data, now()), bob: { ...companion(data, now(), zone(url.searchParams.get('tz'))), mastery: mastery(data) }, rows: Object.entries(POINTS).map(([id, p]) => ({
          point: id, lang: p.lang, name: LANGS[p.lang].name, lesson: '/grammar/' + id,
          sentences: data.sentences.filter(s => p.usages.includes(s.usage)).length, ...S.today(data, now(), id), practice: practice[p.lang] ?? null, ...(p.lang === 'es' && { texts: nextText(), university: universityHome() }), ...(p.lang === 'zh' && { chars: charsHome() }), words: { due: W.queue(data, p.lang, now()).length },
        })) });
      }
      if (route === 'GET /api/goal/reminder.ics') {   // 20261208: a daily calendar reminder at the learner's time, with the goal's cue; writes nothing
        const tz = zone(url.searchParams.get('tz'));
        let body;
        try { body = ics({ time: url.searchParams.get('time'), tz, cue: data.goal?.cue, site: req.headers.host ? `${hosts ? 'https' : 'http'}://${req.headers.host}/` : undefined, now: now() }); } catch (err) { if (err instanceof RangeError) refuse(400, err.message); throw err; }
        res.writeHead(200, { ...HEADERS, 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="practice-reminder.ics"' });
        return res.end(body);
      }
      if (route === 'POST /api/goal') {   // 20261208 (Henri): the daily goal and its cue; counts from today on; days before it count with one answer
        const body = await readJson(req);
        if (body.answers === null) { const { goal: _, ...rest } = data; write(rest); return send(res, 200, { goal: null }); }
        if (!GOALS.includes(body.answers)) refuse(400, `Pick ${GOALS.join(', ')} answers a day`);
        const cue = typeof body.cue === 'string' ? body.cue.replace(/\s+/g, ' ').trim() : '';
        if (cue.length > CUE_MAX) refuse(400, `Keep the cue under ${CUE_MAX} characters`);
        const old = data.goal, today = dayKey(now(), zone(body.tz));
        // the day it is set from stays put while only the cue changes, so an edit never re-dates the goal
        const since = old?.answers === body.answers && typeof old.since === 'string' ? old.since : today;
        const goal = { answers: body.answers, since, ...(cue && { cue }) };
        write({ ...data, goal });
        return send(res, 200, { goal });
      }
      if (route === 'GET /api/goal') return send(res, 200, { goal: data.goal ?? null, choices: GOALS });
      if (route === 'GET /api/bob') return send(res, 200, { ...companion(data, now(), zone(url.searchParams.get('tz'))), mastery: mastery(data) });   // 20261206: Bob in every page's header
      if (route === 'GET /api/run') return send(res, 200, { steps: await runSteps() });   // 20261206: Start today (Spanish)
      if (route === 'GET /api/today') return send(res, 200, S.today(data, now(), point));
      if (route === 'GET /api/review') return send(res, 200, { item: current(point) });
      if (route === 'GET /api/lessons') {   // ticket 30: read-only
        const all = await guides();
        // Ticket 97 (W23): per language (a usage with no item in the pool can't get a card, so it doesn't count toward done), the lessons with practice counted and each chapter's bar. A lesson whose files fail is read-only, as in the guide.
        const overview = {};
        for (const lang of Object.keys(LANGS)) {
          let broken = false;
          const chapters = (all[lang]?.chapters ?? []).map(ch => {
            const list = ch.lessons.map(({ slug, title }) => {
              const n = Number(/^(\d{1,3})-/.exec(slug)?.[1]);
              let p = null;
              if ((lang === 'es' || lang === 'zh') && n) try { p = practiceOf({ lang, n, slug }); } catch (err) { if (!(err instanceof Refusal)) throw err; broken ||= err.message !== NO_PRACTICE; }
              return { slug, title, ...(p && L.lessonStatus(data, p.point ?? `${lang}/${n}`, p.usages.filter(u => p.point || p.pool.items.some(i => i.lesson === n && i.usage === u.id)).map(u => u.id), now(), Boolean(p.point))) };
            });
            const total = list.filter(l => l.status).length;
            return { title: ch.title, done: list.filter(l => l.status === 'done').length, total, lessons: list };
          });
          overview[lang] = { done: chapters.reduce((t, c) => t + c.done, 0), total: chapters.reduce((t, c) => t + c.total, 0), next: await nextLesson(lang), chapters, ...(broken && { broken }) };
        }
        return send(res, 200, { guides: all, overview });
      }
      if (route === 'GET /api/lookup') {   // ticket C: a tapped Mandarin word's CC-CEDICT entry; no model call, nothing saved
        if (!kit(POINTS[point].lang).lookup) refuse(400, "Words can't be looked up here");
        const word = url.searchParams.get('word');
        if (!word || word.length > MAX_WORD) refuse(400, 'Pick a word from the sentence');
        const w = word.normalize('NFC');
        return send(res, 200, { word: w, entries: D.lookup(dictionary(), w) });
      }
      if (route === 'POST /api/review/answer') {
        const body = await readJson(req);
        const item = sessionOf(point)?.current;
        if (!item || body.sentence !== item.sentence) refuse(409, 'Load the next card first');
        if (busy) refuse(409, 'Still checking the last answer');
        busy = true;
        try {
          const { retry } = sessionOf(point);
          const result = await POINTS[point].grade(S.sentenceOf(data, item.sentence), body.typed, { retry, ask });
          if (sessionOf(point).current !== item) refuse(409, 'Load the next card first');   // flagged or restarted meanwhile
          if (result.done) commit(S.finish(data, sessionOf(point), result, body.typed, now()));
          else if (result.verdict) keep(S.finish(data, sessionOf(point), result, body.typed, now()).session);   // hint given: memory only
          return send(res, 200, result);
        } finally { busy = false; }
      }
      if (route === 'POST /api/flag') {
        const body = await readJson(req);
        const change = S.flag(data, sessionOf(point), body.sentence, now());
        if (!change) refuse(404, 'Unknown sentence');
        commit(change);
        return send(res, 200, { flagged: body.sentence });
      }
      if (route === 'POST /api/vocab') {
        const { words: kind } = kit(POINTS[point].lang);
        if (!kind || (kind === 'sentence' && point !== S.POINT)) refuse(400, "Words can't be added here yet");
        const body = await readJson(req);   // first: pick must see the deck as it is once the body has arrived
        if (kind === 'ruby') {
          const { sentence, group, reading } = JV.pick(data, body, S.rubyAround);
          const text = await JV.meaning(sentence, group.word, { ask, reading });
          commit({ data: JV.add(data, sentence.id, group, reading, text, now()), session: sessionOf(point) });
          return send(res, 200, { word: group.word, reading, meaning: text });
        }
        const { sentence, word } = V.pick(data, body);
        const text = await V.meaning(sentence, word, { ask });
        commit({ data: V.add(data, sentence.id, word, text, now()), session: sessionOf(point) });   // data as it is now: answers may have been graded meanwhile
        return send(res, 200, { word, meaning: text });
      }
      if (route === 'POST /api/speak') {   // ticket 28: a sentence id only, never free text (S5)
        const body = await readJson(req);
        const { lang } = POINTS[point];
        const s = typeof body.sentence === 'string' && S.sentenceOf(data, body.sentence);
        if (!s?.[lang]) refuse(404, 'Unknown sentence');
        const text = kit(lang).ruby === 'furigana' ? spoken(s.ruby, s.ja) : s[lang];   // a voice reads kanji its own way; the readings are the ones the page shows
        const browser = { lang: voice.SPEECH[lang], text };   // for the browser's voice, also when a clip won't play (S3)
        try {
          return send(res, 200, { clip: await voice.clip(lang, text, speech), ...browser });
        } catch (err) {
          if (!(err instanceof voice.VoiceError)) throw err;
          log(`speak: ${err.message}`);   // one fixed word, never the key (S4)
          return send(res, 200, { fallback: true, ...browser });
        }
      }
      const audio = (req.method === 'GET' || req.method === 'HEAD') && /^\/api\/audio\/([0-9a-f]{32})\.mp3$/.exec(pathname);
      if (audio) {   // after kern/server.js: whole bytes, no Range; the name is a hash, so the bytes never change
        let bytes;
        try { bytes = await readFile(join(audioDir, `${audio[1]}.mp3`)); } catch {
          bytes = speech.remote ? await speech.remote.get(`${audio[1]}.mp3`).catch(() => null) : null;   // hosted: another instance made it
          if (!bytes) refuse(404, 'Not found');
          voice.keepClip(audioDir, audio[1], bytes);
        }
        res.writeHead(200, { ...HEADERS, 'content-type': 'audio/mpeg', 'content-length': bytes.length, 'cache-control': 'private, max-age=31536000, immutable' });
        return res.end(req.method === 'HEAD' ? undefined : bytes);
      }
      refuse(404, 'Not found');
    }
    const page = (req.method === 'GET' || req.method === 'HEAD') && /^\/grammar\/([a-z]{2})\/((?:guide\/)?[a-z0-9-]+)$/.exec(pathname);   // guide/: ticket 59
    if (page) return serveGrammar(req, res, page[1], page[2], practiceState, university);
    return serveFile(req, res, pathname);
  }

  const failed = (res, err) => {
    if (err instanceof Refusal) return send(res, err.status, { error: err.message });
    log(err.stack ?? String(err));
    send(res, 500, { error: 'Something went wrong inside the site.' });
  };
  if (!store) return http.createServer((req, res) => { handle(req, res).catch(err => failed(res, err)); });

  // Hosted. The sessions live in the store's `state` beside the data, since the next request may reach another instance.
  let version = null, saved = null, loading = null, saving = Promise.resolve(), inflight = 0;
  const stateOf = () => ({ sessions: [...sessions], drills: [...drills], deck, recapWords });
  const restore = row => {
    data = row.data; version = row.version;
    const st = row.state ?? {};
    sessions.clear(); (st.sessions ?? []).forEach(([k, v]) => sessions.set(k, v));
    drills.clear(); (st.drills ?? []).forEach(([k, v]) => drills.set(k, v));
    deck = st.deck ?? CH.fresh(); recapWords = st.recapWords ?? [];
    saved = JSON.stringify(stateOf());
  };
  const reload = () => (loading ??= store.load().then(restore).finally(() => { loading = null; }));
  /** Before a request: the first one reads the row; later ones re-read it only when another instance saved since, and only when no other request is in flight here. */
  async function sync() {
    if (data === null) return reload();
    if (inflight === 1 && (await store.version()) !== version) return reload();
  }
  /** After a request: what changed, saved in order. A refused save drops this instance's copy, so the next request reads the row again. */
  const flush = () => { const run = saving.then(async () => {
    const st = JSON.stringify(stateOf());
    if (!dirty && st === saved) return;
    const change = { state: JSON.parse(st), ...(dirty && { data }) };
    dirty = false;
    try { version = await store.save(change, version); saved = st; } catch (err) { data = null; throw err; }
  }); saving = run.catch(() => {}); return run; };
  /** Every write of a response waits until its change is saved, so the page never sees an answer that was lost. */
  const held = res => {
    const out = { status: 200, headers: {}, body: undefined };
    return { out, proxy: { socket: res.socket, writeHead(status, headers) { out.status = status; out.headers = headers ?? {}; return this; }, end(body) { out.body = body; } } };
  };
  async function serve(req, res) {
    inflight++;
    const { out, proxy } = held(res);
    try {
      try { await sync(); } catch (err) { log(`store: ${err.message}`); return send(res, 503, { error: "The site's data can't be reached right now." }); }
      await handle(req, proxy).catch(err => failed(proxy, err));
      try { await flush(); } catch (err) {
        log(`store: ${err.message}`);
        return send(res, 409, { error: err instanceof Stale ? err.message : "Your last step couldn't be saved. Reload the page." });
      }
      res.writeHead(out.status, out.headers);
      res.end(out.body);
    } finally { inflight--; }
  }
  return http.createServer((req, res) => { serve(req, res).catch(err => failed(res, err)); });
}

// Run directly: `node server.js [--data=/path/to/data.json]`. argv[1] can be a symlinked path, hence realpath.
let direct = false;
try { direct = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === SELF; } catch { /* hosted: argv[1] may be no file */ }
if (direct) {
  const arg = process.argv.find(a => a.startsWith('--data='));
  const dataFile = arg ? arg.slice('--data='.length) : DATA_FILE;
  // --supabase: the hosted site's data (SUPABASE_URL, SUPABASE_SECRET_KEY), so the Mac and the phone share one progress.
  const remote = process.argv.includes('--supabase') ? (await import('./lib/supabase.js')) : null;
  const settings = remote?.fromEnv();
  if (remote && !settings) { console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY to use --supabase.'); process.exit(1); }
  // since logins (20261206) the row is Henri's user id: without OWNER_USER_ID the Mac would start an empty row of its own
  const owner = process.env.OWNER_USER_ID?.trim().toLowerCase();
  if (remote && !/^[0-9a-f-]{36}$/.test(owner ?? '')) { console.error('Set OWNER_USER_ID (your Supabase user id) to use --supabase.'); process.exit(1); }
  createServer({ dataFile, ...(settings && { store: remote.docStore(remote.client(settings), owner) }) }).listen(PORT, '127.0.0.1', () => console.log(`Language site is running at http://127.0.0.1:${PORT}`));
}
