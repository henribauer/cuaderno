// Practice page (ticket 69): one lesson session, one render function per kind, keyboard first.
// Everything from the server (sentences, hints, reasons, rules) goes in through textContent or DOM nodes, never as HTML.
// Known limit: a reload starts a fresh session (the page always POSTs /api/lesson/start first).
// Ticket 86: a Mandarin lesson (zh/N) runs the same page; every Mandarin behaviour sits behind `zh` or the *_ZH tables, Spanish stays as it was.
import { revealReadings, rubyPart, rubyOf, saveButton, nthWord } from '/ruby.js';
import * as RUN from '/run.js';   // 20261206: Start today's next step on the done screen
import { wrapUp } from '/wrap.js';   // 20261208: the done screen's summary
const $ = id => document.getElementById(id);
const el = {
  review: $('review'), progress: $('progress'), card: $('card'), label: $('label'), body: $('body'), lookup: $('lookup'), answer: $('answer'), own: $('own'),
  verdict: $('verdict'), extra: $('extra'), explain: $('explain'), keys: $('keys'), submit: $('submit'), submitLabel: $('submit-label'),
  overrule: $('overrule'), flag: $('flag'), source: $('source'), done: $('done'), doneTitle: $('done-title'), doneNote: $('done-note'),
  doneBack: $('done-back'), doneAgain: $('done-again'), doneChat: $('done-chat'), faded: $('faded'), brand: document.querySelector('.brand'), skip: $('skip'),
};
const ACCENTS = { KeyA: 'á', KeyE: 'é', KeyI: 'í', KeyO: 'ó', KeyU: 'ú', KeyN: 'ñ', Digit1: '¡', Digit2: '¿' };
const ACCENT_HINT = 'Check the accent.';
const TYPED = new Set(['gap', 'transform', 'translate', 'dictation', 'fix', 'own']);
const WRITTEN = new Set(['translate', 'dictation', 'fix', 'own']);   // sentence-length answers: they wrap in the text box
const SLOW = 400;   // ms before a waiting answer says so; most answers come back sooner and show nothing
const CHOICE = new Set(['choose', 'story']);
const FLAG_LABEL = el.flag.textContent;
const query = new URLSearchParams(location.search);
const uni = query.get('uni');   // ticket 139: one grammar line of the University course; it runs as Today's session does, on that line alone
const today = Boolean(uni) || query.get('mode') === 'today';   // ticket 70: the due usages of every started lesson, mixed
const lesson = uni ? `uni/${uni}` : today ? (query.get('lang') === 'zh' ? 'today/zh' : 'today') : query.get('lesson');   // ticket 87: each language's own Today
const zh = lesson === 'today/zh' || Boolean(lesson?.startsWith('zh/'));   // ticket 86
const lang = zh ? 'zh' : 'es';
const TONES = 'Pinyin with tone numbers, like ni3 hao3';
const wanted = today ? 'today' : query.get('mode') === 'first' ? 'first' : 'free';
const fromToday = today || query.get('from') === 'today';   // ticket 80: Esc, Back and the done screen go back where it started
const HOME = uni ? '/university.html' : fromToday ? '/' : '/lessons.html';

let item = null;            // the item from GET /api/lesson/item
let mode = wanted;          // the session's effective mode (a first session on a started lesson runs free)
let state = 'busy';         // 'answer' | 'busy' | 'beat' | 'next' | 'end'
let view = {};              // the nodes the current kind's render made
let guides = [];            // the guide's lessons (Spanish or Mandarin), for "Read the lesson" and Today's lesson names
let total = 0;              // the items the session started with
let lineTitle = '';         // University: the line this session practises, from the server
let playing = null;         // the clip being played
let clip = null;            // the dictation's clip name once /api/lesson/speak has answered
let wantPlay = null;        // a press before the clip arrived: false = normal, true = slow
let looking = null;         // the word being looked up: one lookup at a time
let lookups = 0;            // Mandarin taps: only the latest one's answer shows
const added = new Set();    // the words saved or found saved on this page
const tally = { settled: 0, first: 0, missed: [] };   // 20261208: this session so far, for the done screen
let retyping = null;        // 20261208: after a miss, the answer to type once before moving on

const hush = () => { playing?.pause(); playing = null; };

async function api(path, body) {
  try {
    const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? data : { error: data.error || 'Something went wrong inside the site.', status: res.status };
  } catch {
    return { error: "The site isn't answering. Check that the server is still running." };
  }
}
const lessonApi = (path, body) => api(`${path}?lesson=${encodeURIComponent(lesson)}`, body);

function replay(node) { node.classList.remove('is-in'); void node.offsetWidth; node.classList.add('is-in'); }
const sentence = s => (s && !/[.!?。！？]$/.test(s) ? `${s}.` : s ?? '');
const h = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
const spanish = (tag, text) => Object.assign(h(tag, '', text), { lang });   // the lesson's language
const bold = text => spanish('b', text);
const wordKey = word => word.normalize('NFC').toLowerCase();
/** Ticket 78: a word as a button that saves it. pointerdown keeps focus, and the caret, in the answer. */
function wordButton(word) {
  const b = h('button', `word${added.has(wordKey(word)) ? ' is-added' : ''}`, word);
  b.type = 'button';
  b.title = 'Add to your words';
  b.dataset.word = word;
  b.addEventListener('pointerdown', e => e.preventDefault());
  b.addEventListener('click', () => addWord(word));
  return b;
}
/** Text as nodes: its words to tap, what stands between them as text. */
const tappable = text => zh ? [text] : text.split(/([\p{L}\p{M}]+)/u).map((part, k) => (k % 2 ? wordButton(part) : part));
const boldTap = text => Object.assign(h('b', '', ...tappable(text)), { lang });
const kbd = (text, alt) => { const k = h('kbd', '', text); k.setAttribute('aria-hidden', 'true'); if (alt) k.dataset.alt = ''; return k; };
const field = () => (WRITTEN.has(item?.kind) ? el.own : el.answer);
const takesText = it => TYPED.has(it?.kind) || (it?.kind === 'tap' && it.tapped);   // a tap is typed once its word is found
/** Focus lands on the field or the options, past the question, so they carry it: the instruction, where we are, then `ids`. */
const describe = (node, ...ids) => node.setAttribute('aria-describedby', ['label', 'progress', ...ids].join(' '));

/** Shows the verdict tile: kind is correct | accent | wrong | none; parts are strings or nodes. */
function say(kind, ...parts) {
  el.verdict.replaceChildren(...parts.flatMap(p => (typeof p === 'string' ? mixed(p) : [p])));
  el.verdict.dataset.verdict = kind;
  el.verdict.hidden = false;
  replay(el.verdict);
}
function mark(kind) {
  delete el.answer.dataset.verdict;
  delete el.own.dataset.verdict;
  if (kind) field().dataset.verdict = kind;
}
function setState(next, label) { state = next; if (label) el.submitLabel.textContent = label; }
function disarm() { delete el.flag.dataset.armed; el.flag.textContent = FLAG_LABEL; }
function showProgress() {
  const step = RUN.stepLabel();   // 20261206: where this sits in Start today
  let text = `${step ? `${step}\u00A0· ` : ''}${lineTitle ? `${lineTitle}\u00A0· ` : ''}Item ${item.at} of ${item.total}`;   // University says which line it is, as its word review does
  if (total && item.total > total) text += ` (${item.total - total} back for another try)`;   // 20261208: a missed item comes back, so the total grows; say why
  if (item.retry) text += ', second try';
  if (mode === 'free') text += ', not scheduled';
  if (item.back) text += ', practice round (not rated)';
  el.progress.textContent = text;
}

/** The Tatoeba credit as review shows it; a written item (its source is no URL) shows none. */
function showSource({ source, licence }) {
  let where = null;
  try {
    const url = new URL(source);
    if (url.protocol === 'https:' || url.protocol === 'http:') where = Object.assign(document.createElement('a'), { href: url.href, textContent: url.hostname.replace(/^www\./, '') });
  } catch { /* not a URL */ }
  el.source.replaceChildren(...(where ? ['Sentence from ', where, licence ? `, ${licence}.` : '.'] : []));
}

function blank() { const mid = h('span', 'blank'); mid.setAttribute('role', 'img'); mid.setAttribute('aria-label', 'blank'); return mid; }
/** "Ayer ___ al cine." as nodes: the blank drawn as an underlined gap, or filled with `fill` in bold. */
function blanked(text, fill) {
  const [a, b = ''] = text.split('___');
  return [...tappable(a), fill == null ? blank() : boldTap(fill), ...tappable(b)];
}

/** Ticket 78: the tapped word's meaning, saved as a word card. The item stays open and the answer keeps its focus. */
async function addWord(word) {
  if (!item) return;
  const note = (...parts) => { el.lookup.replaceChildren(...parts); el.lookup.hidden = false; };
  if (looking) return note('Looking up ', spanish('span', looking), '… You can add another word when this finishes.');
  looking = word;
  const mine = item, key = wordKey(word);
  // re-queried each time: an answer redraws the sentence
  const same = () => [...el.card.querySelectorAll('.word')].filter(b => wordKey(b.dataset.word) === key);
  // aria-disabled, not disabled: disabling the focused button would drop keyboard focus to the page
  const wait = on => same().forEach(b => (on ? b.setAttribute('aria-disabled', 'true') : b.removeAttribute('aria-disabled')));
  wait(true);
  note('Looking up ', spanish('span', word), '…');
  const r = await lessonApi('/api/lesson/word', { item: mine.id, word });
  looking = null;
  wait(false);
  if (item !== mine) { el.lookup.hidden = true; return; }   // a new item cleared the line: leave it clear
  if (r.error) return note(spanish('span', word), " wasn't added. ", sentence(r.error));
  added.add(key);
  for (const b of same()) b.classList.add('is-added');
  note(spanish('span', r.word), `: ${sentence(r.meaning)} ${r.saved ? 'Added to Words.' : 'Already saved.'}`);
}

// ---- Mandarin helpers (ticket 86) -------------------------------------------------------------------------------------

/** A string's toned pinyin words as <span lang="zh-Latn">, set in Literata: Atkinson has no ǎ ǐ ǒ ǔ ǖ ǘ ǚ ǜ (as in review.js). */
const TONED = /([\p{Script=Latin}'’]*[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ][\p{Script=Latin}'’]*)/u;
const pinyin = s => s.split(TONED).map((t, i) => (i % 2 ? Object.assign(h('span', '', t), { lang: 'zh-Latn' }) : t));
const reading = text => Object.assign(h('span', '', text), { lang: 'zh-Latn' });
const han = (tag, ...kids) => Object.assign(h(tag, '', ...kids), { lang: 'zh' });
/** A server string on a Mandarin page: its Han lang="zh" for the voice and the glyphs, its toned pinyin as above. Spanish stays one string. */
const mixed = s => (zh ? s.split(/(\p{Script=Han}+(?:[\s…]+\p{Script=Han}+)*)/u).flatMap((t, i) => (i % 2 ? [han('span', t)] : pinyin(t))) : [s]);
/** A group of the server's sentence with a word: a button that looks the word up (a faded reading shows first). pointerdown keeps the caret in the answer. */
function zhWord(g) {
  const b = h('button', 'word', ...g.parts.map(p => rubyPart(p, true, 'zh-Latn')));
  b.type = 'button';
  b.lang = 'zh';
  b.dataset.word = g.word;
  b.title = 'Look up';
  b.setAttribute('aria-label', b.querySelector('ruby[data-known]') ? `${g.word}, show the reading` : g.word);   // the ruby inside would be read as part of the name
  b.addEventListener('pointerdown', e => e.preventDefault());
  b.addEventListener('click', () => { if (b.querySelector('ruby[data-known]')) revealReadings(b, 'Look up'); else lookUp(g.word, nthWord(b)); });
  return b;
}
/** A sentence half from the server's groups, as review.js does: a word is a button, the rest its parts. */
const groups = list => list.flatMap(g => (g.word ? [zhWord(g)] : g.parts.map(p => rubyPart(p, false, 'zh-Latn'))));
/** Groups again, no buttons, the syllables at `slips` (their `at`: the nth part with a reading) in <mark class="slip">: a wavy line and a written line say it, not colour alone. */
function slipped(list, slips) {
  const at = new Set(slips.map(x => x.at));
  let n = 0;
  return list.flatMap(g => g.parts.map(p => {
    const node = rubyPart(p, false, 'zh-Latn');
    if (!p.rt) return node;
    return at.has(n++) ? h('mark', 'slip', node) : node;
  }));
}
const slipLines = slips => slips.map(x => h('p', 'note', han('b', x.t), ': you typed ', reading(x.said), ", it's ", reading(x.right), '.'));
const formatNote = text => Object.assign(h('p', 'note', text), { id: 'format' });
/** The faded-readings line shows while the sentence holds one (not for tiles: a tap there places the tile). */
const fadedLine = () => { el.faded.hidden = !el.body.querySelector('ruby[data-known]'); };
function shake(node) { node.classList.remove('shake'); void node.offsetWidth; node.classList.add('shake'); }
/** The answer's reading and the word the item asks for, drawn as one ruby over the whole form. */
const formNode = r => han('b', rubyOf(document.createElement('ruby'), r.answer, r.reading, 'zh-Latn'));
/** An item settled: every reading shows and the hint about faded ones goes. */
function settleZh() { revealReadings(el.card, 'Look up'); el.faded.hidden = true; el.card.querySelector('#format')?.remove(); }

/** A tapped Mandarin word: CC-CEDICT readings and senses in the lookup line, and a Save if it has any (ticket 94). The latest tap wins. */
async function lookUp(word, nth) {
  if (state === 'answer' && !['gap', 'choose'].includes(item?.kind)) return;   // P10: never what the item asks
  const n = ++lookups, mine = item;
  const r = await api(`/api/lookup?point=zh/bu-mei&word=${encodeURIComponent(word)}`);   // the point is required: the default is Spanish
  if (n !== lookups || item !== mine) return;
  const entries = r.entries?.map(e => `${e.pinyin}: ${e.senses.join('; ')}`).join(' · ');
  el.lookup.replaceChildren(han('b', word), ...pinyin(r.error ? ` couldn't be looked up. ${sentence(r.error)}` : entries ? ` ${sentence(entries)}` : ': not in the dictionary.'),
    ...(entries ? [saveButton(() => lessonApi('/api/lesson/word', { item: mine.id, word, nth }))] : []));
  el.lookup.hidden = false;
}

/** Everything the last item left behind goes; the common parts of the card are set for `it`. */
function reset(it, label, { keys = false, typed = false } = {}) {
  hush();
  clip = null;
  wantPlay = null;
  mark(null);
  el.verdict.hidden = true;
  el.lookup.hidden = true;
  el.extra.replaceChildren();
  el.explain.hidden = true;
  el.overrule.hidden = true;
  el.submit.removeAttribute('aria-describedby');
  disarm();
  el.label.textContent = label;
  el.body.replaceChildren();
  el.answer.value = el.own.value = '';
  el.answer.readOnly = el.own.readOnly = false;
  el.own.hidden = false;
  el.answer.removeAttribute('aria-describedby');
  el.own.removeAttribute('aria-describedby');
  el.keys.hidden = !keys || zh;   // no accent keys in Mandarin
  el.faded.hidden = true;
  el.submit.hidden = !typed;   // choose and story answer on the option buttons; Next comes after
  el.skip.hidden = true;
  el.skip.textContent = 'Skip for now';
  retyping = null;
  el.answer.placeholder = '';
  showSource(it.kind === 'transform' ? {} : it);   // 20261208: a bare form drill shows no sentence, so it credits none
  showProgress();
  replay(el.card);
}

// ---- one render function per kind -------------------------------------------------------------------------------------

function choice(it, label, text, list, en) {
  reset(it, label);
  const p = h('p', 'sentence', ...blanked(text));
  p.lang = lang;
  p.id = 'sentence';
  const buttons = list.map((option, i) => {
    const b = h('button', 'btn option');
    b.type = 'button';
    b.dataset.text = option;
    b.setAttribute('aria-keyshortcuts', String(i + 1));
    b.append(h('span', 'btn__face', kbd(String(i + 1)), h('span', 'mark'), spanish('span', option)));
    b.addEventListener('click', () => { if (state === 'answer') check(option); });
    return b;
  });
  const box = h('div', 'options', ...buttons);
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Choose one');
  box.tabIndex = -1;   // focus lands on the group, not on an option: a stray Enter must not pick one
  describe(box, 'sentence', ...(en ? ['en'] : []));
  view = { sentence: p, text, buttons };
  el.body.append(p, ...(en ? [Object.assign(h('p', 'en', en), { id: 'en' })] : []), box);
  setState('answer');
  box.focus();
}

function wide(node, label) { node.className = 'wide'; node.setAttribute('aria-label', label); }
function typedReady() {
  setState('answer', 'Check');
  field().focus();
}

const RENDER = {
  choose: it => choice(it, 'Choose the form', it.gap, it.options, it.en),
  story: it => choice(it, `Story, part ${it.beat + 1} of ${it.beats.length}`, it.beats[it.beat].text, it.beats[it.beat].options),
  gap(it) {
    reset(it, today ? `What decides this ${it.verb ? 'form' : 'word'}? Fill the gap.` : 'Fill the gap', { keys: true, typed: true });   // N2: Today names no lesson before the answer
    el.answer.className = 'gap';
    el.answer.setAttribute('aria-label', 'Missing word');
    describe(el.answer, 'sentence', ...(it.verb ? ['verb'] : []), 'en');
    const [a, b = ''] = it.gap.split('___');
    const p = h('p', 'sentence', ...tappable(a), el.answer, ...tappable(b));   // R2: the gap typed inside the sentence
    p.lang = lang;
    p.id = 'sentence';
    view = { sentence: p, before: a, after: b };
    el.body.append(p, ...(it.verb ? [Object.assign(h('p', 'verb', `Verb: ${it.verb}`), { id: 'verb' })] : []), Object.assign(h('p', 'en', it.en), { id: 'en' }));
    typedReady();
  },
  transform(it) {
    reset(it, 'Write the form', { keys: true, typed: true });
    wide(el.answer, 'The form');
    describe(el.answer, 'prompt');
    view = {};
    el.body.append(Object.assign(h('p', 'prompt', `Write ${it.tense} of `, bold(it.verb), ' for ', bold(it.person), '.'), { id: 'prompt' }), el.answer);
    typedReady();
  },
  translate(it) {
    reset(it, 'Translate into Spanish', { keys: true, typed: true });
    wide(el.own, 'Your translation in Spanish');
    describe(el.own, 'en');
    view = {};
    el.body.append(Object.assign(h('p', 'prompt', it.en), { id: 'en' }), el.own);
    typedReady();
  },
  tiles(it) {   // R1: tap a tile to place it on the line, tap it again to send it back
    reset(it, 'Put the words in order', { typed: true });
    const line = h('div', 'line'), bank = h('div', 'options bank');
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', 'Your sentence. Press a word to take it back.');
    bank.setAttribute('role', 'group');
    bank.setAttribute('aria-label', 'Words left. Press a word to place it.');
    bank.tabIndex = -1;   // focus lands on the group, as in choice: a stray Enter must not place a word
    describe(bank, 'en', 'how');
    const told = h('p', 'visually-hidden');   // says what the line shows, for whoever can't see it
    told.setAttribute('role', 'status');
    const buttons = it.tiles.map((tileOf, i) => {
      const word = zh ? tileOf.word : tileOf;   // Mandarin: {word, parts}
      const b = h('button', 'btn option', h('span', 'btn__face', ...(zh ? [...(i < 9 ? [kbd(String(i + 1))] : []), h('span', '', ...tileOf.parts.map(p => rubyPart(p, true, 'zh-Latn')))] : [spanish('span', word)])));
      if (zh && i < 9) b.setAttribute('aria-keyshortcuts', String(i + 1));
      if (zh) { b.lang = 'zh'; b.setAttribute('aria-label', word); }   // VoiceOver reads the characters, not the ruby inside
      b.type = 'button';
      b.dataset.text = word;
      b.addEventListener('click', () => {
        if (state !== 'answer') return;
        if (el.verdict.dataset.verdict === 'none') el.verdict.hidden = true;   // "Place every word first": seen to
        if (b.parentNode === bank) {
          const after = b.nextElementSibling ?? b.previousElementSibling ?? el.submit;   // the word now under the same place
          line.append(b);
          after.focus();
          told.replaceChildren(spanish('span', word), ' placed. Your sentence: ', ...[...line.children].flatMap((x, k) => [k ? ' ' : '', spanish('span', x.dataset.text)]), '.');
        } else {
          bank.append(...buttons.filter(x => x === b || x.parentNode === bank));   // back to its own place among the words left
          b.focus();
          told.replaceChildren(spanish('span', word), ' taken back.');
        }
      });
      return b;
    });
    bank.append(...buttons);
    view = { line, bank, buttons };
    el.body.append(Object.assign(h('p', 'prompt', it.en), { id: 'en' }), Object.assign(h('p', 'note', 'Press a word to place it. Press it again to take it back.'), { id: 'how' }), line, bank, told);
    setState('answer', 'Check');
    bank.focus();
  },
  tap(it) {   // the words as buttons; once the wrong one is found, the same sentence with a box for the right one
    const parts = it.es.split(/\s+/).map(raw => [raw, raw.replace(/^\p{P}+|\p{P}+$/gu, '')]);
    if (it.tapped) {
      reset(it, 'Now type the right word', { keys: true, typed: true });
      const struck = parts.findIndex(([, word]) => word.toLowerCase() === it.wrong?.toLowerCase());   // the first: the one the key corrects
      wide(el.answer, 'The right word');
      describe(el.answer, 'sentence', 'en');
      const p = h('p', 'sentence', ...parts.flatMap(([raw], k) => [k === struck ? h('s', '', raw) : raw, ' ']));
      p.lang = lang;
      p.id = 'sentence';
      view = {};
      el.body.append(p, Object.assign(h('p', 'en', it.en), { id: 'en' }), el.answer);
      return typedReady();
    }
    reset(it, 'Find the wrong word');
    const words = parts.filter(([, word]) => word).map(([raw, word]) => {
      const b = h('button', 'pick', raw);
      b.type = 'button';
      b.lang = lang;
      b.dataset.text = word;
      b.addEventListener('click', () => { if (state === 'answer' && !('out' in b.dataset)) check(word); });
      return b;
    });
    const box = h('div', 'picks', ...words);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'The words of the sentence');
    box.tabIndex = -1;   // as in choice
    describe(box, 'en');
    view = { words };
    el.body.append(box, Object.assign(h('p', 'en', it.en), { id: 'en' }));
    setState('answer');
    box.focus();
  },
  dictation(it) {
    reset(it, 'Type what you hear', { keys: true, typed: true });
    wide(el.own, zh ? 'What you heard, in pinyin' : 'What you heard, in Spanish');
    describe(el.own, ...(zh ? ['format'] : []));
    const play = [['Play', 'P', false], ['Play slowly', 'S', true]].map(([text, key, slow]) => {
      const b = h('button', 'btn');
      b.type = 'button';
      b.setAttribute('aria-keyshortcuts', `Alt+${key}`);
      b.setAttribute('aria-disabled', 'true');   // until the clip is back
      b.append(h('span', 'btn__face', text, ' ', kbd('Alt', true), ' ', kbd(key)));
      b.addEventListener('click', () => replayClip(slow));
      return b;
    });
    const swap = Object.assign(h('button', 'flag', 'Use a gap instead'), { type: 'button' });   // no sound needed: the same sentence, typed
    swap.addEventListener('click', () => useGap(it));
    const row = h('div', 'play', ...play, swap);   // R3: normal and slow side by side
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Dictation options');
    if (/Mac|iPhone|iPad/.test(navigator.platform)) for (const k of row.querySelectorAll('kbd[data-alt]')) k.textContent = '⌥';
    view = { play, swap, row };
    el.body.append(row, el.own, ...(zh ? [formatNote('What you heard, in pinyin with tone numbers, like ni3 hao3')] : []));
    typedReady();
    fetchClip(it);
  },
  fix(it) {
    reset(it, 'Fix the mistake: type the right word, or the whole sentence.', { keys: true, typed: true });
    wide(el.own, 'The right word, or the whole sentence');
    describe(el.own, 'sentence', 'en');
    const p = h('p', 'sentence', it.es);   // nothing marked: finding the error is the task
    p.lang = lang;
    p.id = 'sentence';
    view = {};
    el.body.append(p, Object.assign(h('p', 'en', it.en), { id: 'en' }), el.own);
    typedReady();
  },
  own(it) {
    reset(it, 'Write your own sentence', { keys: true, typed: true });
    wide(el.own, 'Your sentence');
    describe(el.own, 'prompt');
    view = {};
    el.body.append(Object.assign(h('p', 'prompt', it.prompt), { id: 'prompt' }), el.own);
    typedReady();
  },
};

/** Ticket 86: what differs in Mandarin. Dictation and tiles are RENDER's, with `zh` branches. */
const RENDER_ZH = {
  choose(it) {
    reset(it, 'Choose the word');
    const p = h('p', 'sentence', ...groups(it.ruby.before), blank(), ...groups(it.ruby.after));
    p.lang = 'zh';
    p.id = 'sentence';
    const buttons = it.options.map(({ t, rt }, i) => {
      const b = h('button', 'btn option');
      b.type = 'button';
      b.lang = 'zh';
      b.dataset.text = t;
      b.setAttribute('aria-keyshortcuts', String(i + 1));
      b.append(h('span', 'btn__face', kbd(String(i + 1)), h('span', 'mark'), h('span', '', rt ? rubyOf(document.createElement('ruby'), t, rt, 'zh-Latn') : t)));
      b.addEventListener('click', () => { if (state === 'answer') check(t); });
      return b;
    });
    const box = h('div', 'options', ...buttons);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Choose one');
    box.tabIndex = -1;   // as in choice
    describe(box, 'sentence', 'en');
    view = { sentence: p, ruby: it.ruby, buttons };
    el.body.append(p, Object.assign(h('p', 'en', it.en), { id: 'en' }), box);
    fadedLine();
    setState('answer');
    box.focus();
  },
  gap(it) {
    reset(it, 'Fill the gap', { typed: true });
    el.answer.className = 'gap';
    el.answer.setAttribute('aria-label', 'The missing word, in pinyin');
    describe(el.answer, 'sentence', 'en', 'format');
    const p = h('p', 'sentence', ...groups(it.ruby.before), el.answer, ...groups(it.ruby.after));   // R2: the gap typed inside the sentence
    p.lang = 'zh';
    p.id = 'sentence';
    view = { sentence: p, ruby: it.ruby };
    el.body.append(p, Object.assign(h('p', 'en', it.en), { id: 'en' }), formatNote(TONES));
    fadedLine();
    typedReady();
  },
  fix(it) {
    reset(it, 'Fix the mistake', { typed: true });
    wide(el.own, 'The whole right sentence, in pinyin');
    describe(el.own, 'sentence', 'en', 'format');
    const p = h('p', 'sentence', ...it.ruby.flatMap(g => g.parts.map(x => rubyPart(x, false, 'zh-Latn'))));   // nothing marked: finding the error is the task
    p.lang = 'zh';
    p.id = 'sentence';
    view = {};
    el.body.append(p, Object.assign(h('p', 'en', it.en), { id: 'en' }), el.own, formatNote('The whole right sentence, in pinyin with tone numbers, like ni3 hao3'));
    fadedLine();
    typedReady();
  },
};
const render = it => (zh && RENDER_ZH[it.kind] ? RENDER_ZH : RENDER)[it.kind](it);

/** Hides a control. Focus on it moves to the answer box below, never to the page. */
function drop(node) {
  const had = node.contains(document.activeElement);
  node.hidden = true;
  if (had) el.own.focus();
}

/** The server moved on (another tab, a flag): the next Enter loads the current item again. */
function reload(r) {
  el.submit.hidden = false;
  setState('next', 'Reload');
  say('none', `${sentence(r.error)} Press Enter to reload.`);
}

/** Dictation: the clip once, from the server (it reads the current item, never the body). */
async function fetchClip(it) {
  const r = await lessonApi('/api/lesson/speak', { item: it.id });
  if (item !== it) return;   // a newer item is on screen
  if (r.fallback && r.item) {   // B1: the server swapped the dictation for the gap of the same sentence
    item = r.item;
    render(item);
    return say('none', "The sound isn't available, so this one is a gap.");
  }
  if (r.status === 409) return reload(r);
  if (!r.clip) {
    for (const b of view.play) drop(b);
    if (r.fallback || view.swap.hidden) {   // the server already looked: this sentence has no gap
      drop(view.row);
      return say('none', "The sound isn't available right now. Flag this item to skip it.");
    }
    return say('none', "The sound isn't available right now. Use a gap instead, or flag this item to skip it.");
  }
  clip = r.clip;
  for (const b of view.play) b.removeAttribute('aria-disabled');
  if (wantPlay !== null) replayClip(wantPlay);
}
function replayClip(slow) {
  if (!clip) { wantPlay = slow; return; }   // pressed while waiting: plays when the clip is back
  wantPlay = null;
  hush();
  const audio = playing = new Audio(`/api/audio/${clip}.mp3`);
  audio.playbackRate = slow ? 0.75 : 1;
  audio.play().catch(() => {
    if (playing !== audio) return;   // hushed: a newer press or item took over
    playing = null;
    if (state !== 'answer') return;   // settled: the verdict stays on the tile
    say('none', view.swap.hidden ? "The sound didn't play. Try again." : "The sound didn't play. Try again, or use a gap instead.");
  });
}
/** The dictation as the gap of its sentence, by choice. */
async function useGap(it) {
  if (state !== 'answer' || item !== it) return;
  const r = await lessonApi('/api/lesson/gap', { item: it.id });
  if (item !== it) return;   // a newer item is on screen
  if (r.status === 409) return reload(r);
  if (r.error) return say('none', sentence(r.error));
  if (r.item) {
    item = r.item;
    return render(item);
  }
  drop(view.swap);
  if (view.play[0].hidden) view.row.hidden = true;   // nothing left in it
  say('none', 'This one has no gap. Flag it to skip it.');
}

// ---- what follows an answer, per kind ---------------------------------------------------------------------------------

const quote = text => h('p', 'quote', ...mixed(text));
/** The picked option is pressed; the right one carries a written tick, a missed pick a written cross. */
function revealOptions(r) {
  for (const b of view.buttons) {
    const text = b.dataset.text;
    b.setAttribute('aria-pressed', String(text === view.picked));
    b.setAttribute('aria-disabled', 'true');
    b.querySelector('.mark').textContent = text === r.answer ? '✓ ' : text === view.picked ? '✗ ' : '';   // written marks: the right one, and your pick when it missed
  }
}
/** R5: your sentence, the corrected one and the why, each with its label. */
function ownCard(r, typed) {
  const dl = h('dl', 'own', h('dt', '', 'Your sentence'), Object.assign(h('dd', '', typed), { lang }));
  if (r.corrected) dl.append(h('dt', '', 'Corrected'), Object.assign(h('dd', '', r.corrected), { lang }));
  if (r.reason) dl.append(h('dt', '', 'Why'), h('dd', 'why', sentence(r.reason)));
  el.extra.replaceChildren(dl);
}
const feedbackNote = r => { if (r.note === 'feedback only') el.extra.append(h('p', 'note', "Feedback only: your own sentences don't set this lesson's schedule yet.")); };

const AFTER = {
  choose(r) {
    view.sentence.replaceChildren(...blanked(view.text, r.answer));
    revealOptions(r);
  },
  story(r) {
    view.sentence.replaceChildren(...blanked(view.text, r.answer));
    revealOptions(r);
    if (r.rule) el.extra.append(quote(r.rule));
  },
  gap(r) {
    if (r.done) view.sentence.replaceChildren(...tappable(view.before), boldTap(r.answer), ...tappable(view.after));
  },
  transform(r) { if (r.done && r.verdict !== 'wrong') el.extra.append(h('p', 'model', boldTap(r.answer))); },   // a miss has it in the tile
  tiles(r) {
    if (!r.done) return;
    view.bank.hidden = true;
    for (const b of view.buttons) b.setAttribute('aria-disabled', 'true');
    if (r.verdict !== 'wrong') el.extra.append(h('p', 'model', boldTap(r.answer)));
  },
  tap(r) {
    if (!r.done) {   // a word already tried stays out
      for (const b of view.words ?? []) if (b.dataset.text.toLowerCase() === view.picked.toLowerCase()) { b.dataset.out = ''; b.setAttribute('aria-disabled', 'true'); }
      return;
    }
    for (const b of view.words ?? []) b.setAttribute('aria-disabled', 'true');
    AFTER.fix(r);
  },
  translate(r) {
    if (r.done) el.extra.append(h('p', 'model', 'Model translation: ', boldTap(r.answer)));
  },
  dictation(r) {
    view.swap.hidden = true;   // answered: it can't become a gap any more
    if (r.done) el.extra.append(h('div', 'model', boldTap(r.answer), Object.assign(h('p', 'en', r.en), { lang: 'en' })));
  },
  fix(r) {
    if (!r.done) return;
    if (r.verdict === 'wrong') el.extra.append(h('p', 'fixline', h('s', '', r.wrong), ' → ', bold(r.right)), h('p', 'model', boldTap(r.answer)), ...(r.rule ? [quote(r.rule)] : []));   // the whole sentence too: its words can be saved
    else el.extra.append(h('p', 'model', boldTap(r.answer)));
  },
  own(r, typed) {
    if (r.done) { ownCard(r, typed); feedbackNote(r); el.own.hidden = true; }   // settled: the card holds your sentence, once
    el.overrule.hidden = !(r.verdict === 'wrong' || r.verdict === 'acceptable');   // also after a first miss, until Next; a correct retry takes it away
  },
};

/** "Not right?" under a wrong answer, until Next (P9). */
const overruleIf = r => { el.overrule.hidden = r.verdict !== 'wrong'; };
/** The sentence of a gap or choose with its gap filled by the form, one ruby over all of it. */
const fillGap = r => view.sentence.replaceChildren(...groups(view.ruby.before), formNode(r), ...groups(view.ruby.after));
const AFTER_ZH = {
  choose(r) {
    if (r.done) fillGap(r);
    revealOptions(r);
  },
  gap(r) {
    if (r.done) fillGap(r);
    overruleIf(r);
  },
  tiles(r) {
    if (!r.done) return;
    view.bank.hidden = true;
    el.body.querySelector('#how')?.remove();
    for (const b of view.buttons) b.setAttribute('aria-disabled', 'true');
    el.extra.append(h('div', 'model', Object.assign(h('p', 'sentence', ...groups(r.ruby)), { lang: 'zh' })));
  },
  dictation(r) {
    view.swap.hidden = true;   // answered: it can't become a gap any more
    if (r.done) el.extra.append(h('div', 'model', Object.assign(h('p', 'sentence', ...slipped(r.ruby, r.slips ?? [])), { lang: 'zh' }), Object.assign(h('p', 'en', r.en), { lang: 'en' }), ...slipLines(r.slips ?? [])));
  },
  fix(r, typed) {
    overruleIf(r);
    if (!r.done) return;
    el.own.hidden = true;   // settled: the card holds yours and the right one, once
    const slips = r.slips ?? [];
    const dl = h('dl', 'own', h('dt', '', 'Yours'), Object.assign(h('dd', '', typed), { lang: 'zh-Latn' }), h('dt', '', 'Right'), Object.assign(h('dd', 'sentence', ...slipped(r.ruby, slips)), { lang: 'zh' }));
    el.extra.replaceChildren(dl, ...(r.rule ? [quote(r.rule)] : []));
    if (r.verdict !== 'wrong' && slips.length) el.extra.append(h('p', 'note', 'Check the tones: ', ...slips.flatMap((x, k) => [k ? '; ' : '', han('b', x.t), ' is ', reading(x.right), ', you typed ', reading(x.said)]), '.'));
  },
};
const after = kind => (zh ? AFTER_ZH : AFTER)[kind];

/** The words of the tile for a result. An own sentence keeps its reason in the labelled card, a fix its answer in the fix line, and a reason the explain line repeats is left out. */
function tile(r, was, kind) {
  const reason = kind === 'own' || (r.usage && sentence(r.reason) === sentence(r.usage.why)) ? '' : sentence(r.reason);
  if (zh && r.done && (kind === 'gap' || kind === 'choose') && r.answer != null) {   // P4: right or wrong, the form in marks
    const why = r.verdict === 'correct' ? '' : reason.replace(`: ${r.reading}.`, '.');   // the tile has the form: never "有 yǒu. 有 is read yǒu."
    const form = [han('b', r.answer), ' ', reading(r.reading), `.${why ? ` ${why}` : ''}`];
    if (r.verdict === 'wrong') return ['wrong', "Not quite. It's ", ...form];
    return ['correct', r.verdict === 'alternate' ? 'Also right. ' : was ? 'Correct on the second try. ' : 'Correct. ', ...form];
  }
  if (zh && kind === 'tiles' && !r.done) return ['wrong', 'Not quite. Check the word order. Try again.'];   // the usage's hint asks which word: here every word is given
  if (r.verdict === 'correct') return ['correct', was ? 'Correct on the second try.' : 'Correct.', ...(reason ? [` ${reason}`] : [])];
  if (r.verdict === 'alternate') return ['correct', `Also right. ${reason}`.trim()];
  if (r.verdict === 'acceptable') return ['correct', `Acceptable. ${reason}`.trim()];
  if (!r.done && r.beat === undefined) {   // a story beat is settled right or wrong (done is only true after the last one)
    if (r.hint === ACCENT_HINT) return ['accent', 'Almost. Check the accent.'];
    return ['wrong', `Not quite. ${sentence(r.hint ?? r.reason)} Try again.`];
  }
  const end = /[.!?]$/.test(r.answer ?? '') ? '' : '.';
  return ['wrong', 'Not quite.', ...(r.answer != null && kind !== 'fix' && kind !== 'tap' && !zh ? [" It's ", boldTap(r.answer), end] : []), ...(reason ? [` ${reason}`] : [])];
}

const guideOf = point => guides.find(l => l.slug.startsWith(`${point.split('/')[1].padStart(2, '0')}-`));
/** Mandarin: "Lesson 4 · Possession (的 有 在)", from the guide's title "04 Possession (的 有 在)"; a pattern in capitals stays: "Verb patterns (一下 VV)".
 *  Spanish: "Preterite vs imperfect" alone, since its guide runs by level and shows no file numbers (ticket 123); without
 *  a guide entry it is '', never the file's number. */
function lessonName(point, guide) {
  const title = guide?.title.replace(/^\d+\s+/, '');
  const name = title ? `${title[0]}${title.slice(1).replace(/\p{Lu}(?=\p{Ll})/gu, c => c.toLowerCase())}` : '';
  if (!point.startsWith('zh/')) return name;
  const n = `Lesson ${point.split('/')[1]}`;
  return name ? `${n} · ${name}` : n;
}

function explain(usage, named) {
  if (!usage) return;
  const guide = guideOf(named ?? lesson);
  const label = named && lessonName(named, guide);
  const nodes = [...(label ? [h('span', 'explain__lesson', ...mixed(label))] : []), h('b', '', ...mixed(usage.name)), ...mixed(sentence(usage.why))];
  if (guide) nodes.push(Object.assign(h('a', '', 'Read the lesson'), { href: `/grammar/${lang}/guide/${guide.slug}` }));
  el.explain.replaceChildren(...nodes);
  el.explain.hidden = false;
  el.submit.setAttribute('aria-describedby', 'verdict explain');   // focus goes to Next, past the status region
}

// ---- the flow ---------------------------------------------------------------------------------------------------------

async function load(note) {
  setState('busy', 'Loading…');
  const r = await lessonApi('/api/lesson/item');
  el.review.hidden = false;
  if (r.error) { el.submit.hidden = false; setState('next', 'Try again'); return say('none', `${sentence(r.error)} Press Enter to try again.`); }
  mode = r.mode;
  item = r.item;
  if (!item) return finish(r.scenario);
  render(item);
  if (note) say('none', note);
}

/** 20261208: the summary on the done screen (web/wrap.js), and for Spanish a story as the next easy thing. */
function summary() {
  const box = document.createElement('div');
  el.doneNote.after(box);
  const score = tally.settled ? `${tally.first} of ${tally.settled} right first time` : '';
  wrapUp(box, { score, missed: tally.missed, lang });
  if (!zh && !uni && !$('done-story')) {
    const a = Object.assign(document.createElement('a'), { className: 'again', href: '/stories.html', id: 'done-story', textContent: 'Read a 2-minute story' });
    el.doneBack.parentElement.append(a);
  }
}

function finish(scenario) {
  state = 'end';
  hush();
  el.review.hidden = true;
  el.done.hidden = false;
  summary();
  if (today) {
    el.doneTitle.textContent = uni ? (total ? 'Practice done' : 'Nothing to practise right now') : total ? 'Reviews done' : 'No reviews right now';
    el.doneNote.textContent = uni ? 'These uses come back in University when they are due.' : 'They come back here when they are due.';
    RUN.onDone(el.doneBack);
    return el.doneBack.focus();
  }
  const n = Number(lesson.split('/')[1]);
  el.doneTitle.textContent = mode !== 'first' ? 'Practice done' : zh ? `Lesson ${n} is on your schedule` : 'This lesson is on your schedule';   // es: no file number (ticket 123)
  el.doneNote.textContent = mode === 'first' ? 'The uses you answered in writing now have a review date.' : 'This round did not change your schedule.';
  el.doneAgain.href = `/practice.html?lesson=${encodeURIComponent(lesson)}&mode=free${fromToday ? '&from=today' : ''}`;
  el.doneAgain.hidden = false;
  if (scenario) {   // ticket 74
    el.doneChat.href = `/chat.html?scenario=${encodeURIComponent(scenario)}`;
    el.doneChat.hidden = false;
  }
  el.doneBack.focus();
}

function stop(message) {
  state = 'end';
  el.review.hidden = true;
  el.done.hidden = false;
  el.doneTitle.textContent = message;
  el.doneNote.textContent = uni ? 'The other lines on the University tab still work.' : today ? 'Your other reviews still work.' : 'Pick a lesson from the Lessons tab.';
  if (today) RUN.onDone(el.doneBack);   // a step that can't run hands on to the next
  el.doneBack.focus();
}

/** Sends one answer; `typed` is the text typed or the option picked. */
async function check(typed) {
  if (state !== 'answer') return;
  if (!typed) return say('none', item.kind === 'own' ? 'Type a sentence first.' : 'Type an answer first.');
  const it = item, was = it.retry, f = field();
  setState('busy', 'Checking…');
  view.picked = typed;
  f.readOnly = true;
  el.flag.disabled = el.overrule.disabled = true;
  const waiting = setTimeout(() => say('none', 'Checking…'), SLOW);   // the status region announces it; the model can take up to 15 s
  const r = await lessonApi('/api/lesson/answer', { item: it.id, typed });
  clearTimeout(waiting);
  el.submitLabel.textContent = 'Check';
  f.readOnly = false;
  el.flag.disabled = el.overrule.disabled = false;
  if (r.error) {
    if (r.status === 409) return reload(r);
    setState('answer');
    if (zh && r.status === 400 && takesText(it)) { shake(f); f.focus(); }   // Switch to ABC, Add the tones: the text and the caret stay
    return say('none', sentence(r.error));
  }
  if (r.verdict === null) {   // Claude could not judge: nothing rated, the answer stays
    setState('answer');
    el.skip.hidden = false;   // 20261208: never stuck on an item the model can't judge
    return say('none', `${sentence(r.reason)} Your answer is kept; press Enter to try again, or skip it for now.`);
  }
  if (r.tapped) {   // found: the same item now asks for the right word
    it.tapped = true;
    it.retry = false;
    it.wrong = typed;
    RENDER.tap(it);
    return say('correct', "That's the one.");
  }
  view.submitted = typed;   // what the server judged: "Not right?" shows this, never an edit made since
  const [kind, ...parts] = tile(r, was, it.kind);
  const settled = r.done || it.kind === 'story';   // a story beat is one answer, right or wrong
  if (!settled) {   // a first miss: the same item once more
    it.retry = true;
    showProgress();
    setState('answer');
    mark(kind === 'accent' ? 'accent' : 'wrong');
    if (takesText(it)) { f.focus(); f.select(); }   // past a pressed Check: the second try is typed
    else if (it.kind === 'tiles') view.line.lastElementChild.focus();
    after(it.kind)(r, f.value.trim());
    return say(kind, ...parts);
  }
  it.retry = false;
  el.skip.hidden = true;
  showProgress();
  if (!it.back && it.kind !== 'story') {   // 20261208: the done screen's tally; a practice round and a story's beats don't count
    tally.settled++;
    if (r.verdict !== 'wrong' && !was) tally.first++;
    if (r.verdict === 'wrong' && r.answer != null && !zh) tally.missed.push({ text: r.answer, note: r.usage?.name });
  }
  if (takesText(it)) { mark(r.verdict === 'wrong' ? 'wrong' : 'correct'); f.readOnly = true; el.keys.hidden = true; }
  after(it.kind)(r, f.value.trim());
  if (zh) settleZh();
  say(kind, ...parts, ...(today && r.rating === 'again' && !it.back ? [' It comes back in a few items.'] : []));
  explain(r.usage, r.lesson);
  el.submit.hidden = false;
  if (it.kind === 'story' && !r.done) { it.beat = r.beat + 1; setState('beat', 'Next part'); } else setState('next', 'Next');
  if (r.verdict === 'wrong' && canRetype(it, r.answer)) return startRetype(f, r.answer);
  el.submit.focus();
}

// 20261208 (design review): after a miss, the right answer is typed once before the next item. Producing the correction
// right away is what makes it stick (Metcalfe, 2017). Only short typed answers (a gap, a form); Skip moves on anyway.
const plainAnswer = t => t.normalize('NFC').toLowerCase().replace(/[¿¡.!?,;:"«»]/g, '').replace(/\s+/g, ' ').trim();
function canRetype(it, answer) {
  return !zh && typeof answer === 'string' && (it.kind === 'gap' || it.kind === 'transform') && answer.trim().split(/\s+/).length <= 4;
}
function startRetype(f, answer) {
  retyping = answer;
  setState('retype', 'Next');
  f.readOnly = false;
  f.value = '';
  delete f.dataset.verdict;
  f.placeholder = answer;
  el.keys.hidden = false;
  el.skip.textContent = 'Skip typing it';
  el.skip.hidden = false;
  el.lookup.replaceChildren('Type it once: ', bold(answer));
  el.lookup.hidden = false;
  f.focus();
}
function checkRetype() {
  const f = field();
  if (plainAnswer(f.value) === plainAnswer(retyping)) { el.lookup.hidden = true; return load(); }
  shake(f);
  el.lookup.replaceChildren(f.value.trim() ? 'Not yet. Type exactly: ' : 'Type: ', bold(retyping));
  f.focus();
}
async function skipItem() {
  if (state === 'retype') { el.lookup.hidden = true; return load(); }
  if (state !== 'answer' || !item) return;
  setState('busy');
  const r = await lessonApi('/api/lesson/skip', { item: item.id });
  if (r.error) { setState('answer'); return say('none', sentence(r.error)); }
  load('Skipped for now: it comes back at the end.');
}

async function overrule() {
  if (state === 'busy' || el.overrule.hidden) return;
  const before = state;
  setState('busy');
  el.overrule.disabled = el.flag.disabled = true;
  const r = await lessonApi('/api/lesson/overrule', { item: item.id });
  el.overrule.disabled = el.flag.disabled = false;
  if (r.error) { setState(before); return say('none', sentence(r.error)); }
  el.overrule.hidden = true;
  el.own.hidden = true;
  el.keys.hidden = true;
  if (zh) {   // the server sends the same reveal as an answer: gap and fix draw it as they do after a check
    el.extra.replaceChildren();
    item.retry = false;
    showProgress();
    mark('correct');
    after(item.kind)({ ...r, done: true }, view.submitted);
    settleZh();
  } else {
    el.extra.replaceChildren(h('dl', 'own', h('dt', '', 'Your sentence'), Object.assign(h('dd', '', view.submitted), { lang })));
    feedbackNote(r);
  }
  say('correct', 'Marked correct. That stays as your answer.');
  explain(r.usage, r.lesson);
  el.submit.hidden = false;
  setState('next', 'Next');
  el.submit.focus();
}

async function flag() {
  if (state === 'busy' || state === 'end' || !item) return;
  if (!('armed' in el.flag.dataset)) {
    el.flag.dataset.armed = '';
    el.flag.textContent = 'Press again to flag it for good';
    return;
  }
  const before = state;
  setState('busy');
  el.flag.disabled = true;
  const r = await lessonApi('/api/lesson/flag', { item: item.id });
  el.flag.disabled = false;
  disarm();
  if (r.error) { setState(before); return say('none', sentence(r.error)); }
  load("Flagged: that item won't come back.");   // the flagged one is gone; the next call serves what follows, or the end
}

function act() {
  if (state === 'answer') {
    if (item.kind !== 'tiles') { if (takesText(item)) check(field().value.trim()); }
    else if (view.bank.children.length) say('none', 'Place every word first.');
    else check([...view.line.children].map(b => b.dataset.text).join(zh ? '' : ' '));
  }
  else if (state === 'retype') checkRetype();
  else if (state === 'brief') begin();
  else if (state === 'beat') RENDER.story(item);   // the next beat shows without asking the server (item.beat moved on)
  else if (state === 'next') load();
  else if (state === 'end') location.href = HOME;
}

function insert(ch) {
  const a = field();
  a.focus();
  a.setRangeText(ch, a.selectionStart, a.selectionEnd, 'end');
  a.dispatchEvent(new Event('input', { bubbles: true }));
}
function press(node) { node?.classList.add('is-pressed'); }

el.card.addEventListener('submit', e => { e.preventDefault(); act(); });
for (const f of [el.answer, el.own]) f.addEventListener('input', () => { if (state === 'answer') mark(null); });
el.flag.addEventListener('click', flag);
el.overrule.addEventListener('click', overrule);
el.skip.addEventListener('click', skipItem);
for (const key of document.querySelectorAll('.key')) {
  key.setAttribute('aria-keyshortcuts', `Alt+${key.dataset.code.replace(/^(Key|Digit)/, '')}`);
  key.addEventListener('pointerdown', e => e.preventDefault());   // keep focus (and the caret) in the answer
  key.addEventListener('click', () => { if (state === 'answer' || state === 'retype') insert(key.textContent); });
}
if (/Mac|iPhone|iPad/.test(navigator.platform)) for (const k of document.querySelectorAll('kbd[data-alt]')) k.textContent = '⌥';

// Actions fire on keydown. Alt+letter types the accented letter (Alt+P and Alt+S play a dictation); 1 and 2 pick an option;
// Enter checks or moves on; Esc goes back to the lessons.
document.addEventListener('keydown', e => {
  // An IME's keys are never an action: `e.isComposing || e.keyCode === 229`. Safari sends the Enter that ends a Pinyin composition
  // after compositionend, with isComposing already false but keyCode 229 (F9), so both checks stay (the second is below).
  if (e.metaKey || e.ctrlKey || e.isComposing) return;
  if (e.altKey) {
    if (item?.kind === 'dictation' && view.play && !view.play[0].hidden && (e.code === 'KeyP' || e.code === 'KeyS')) {
      e.preventDefault();
      if (!e.repeat) { press(view.play[e.code === 'KeyS' ? 1 : 0]); replayClip(e.code === 'KeyS'); }
      return;
    }
    const ch = !zh && ACCENTS[e.code];   // no accent keys in Mandarin: Alt+letter inserts nothing
    if (!ch) return;
    e.preventDefault();   // also stops macOS dead keys (Option+E, Option+N)
    if (e.repeat || (state !== 'answer' && state !== 'retype') || el.review.hidden || !takesText(item)) return;
    document.querySelector(`.key[data-code="${e.code}"]`).classList.add('is-pressed');
    return insert(ch);
  }
  const t = e.target, typing = t === el.answer || t === el.own;
  if (e.keyCode === 229) { if (e.key === 'Enter' && typing) e.preventDefault(); return; }   // an IME's Enter only commits text: it must not submit, natively either
  if (e.repeat) { if (e.key === 'Enter') e.preventDefault(); return; }   // a held Enter must not resubmit
  if (e.key === 'Escape') { location.href = HOME; return; }
  if ((e.key === '1' || e.key === '2') && state === 'answer' && CHOICE.has(item?.kind) && !typing) {
    const b = view.buttons[Number(e.key) - 1];
    e.preventDefault();
    press(b);
    return b.click();
  }
  if (zh && /^[1-9]$/.test(e.key) && state === 'answer' && item?.kind === 'tiles' && view.buttons[e.key - 1] && !typing) {   // Safari's Tab skips buttons: each tile has a key
    e.preventDefault();
    press(view.buttons[e.key - 1]);
    return view.buttons[e.key - 1].click();
  }
  if (e.key === 'Enter' && (typing || t === document.body)) {
    e.preventDefault();
    if (t === el.own && e.shiftKey) return;   // Shift+Enter makes no line break and checks nothing
    press(el.submit);
    return act();
  }
  if ((e.key === 'Enter' || e.key === ' ') && t.classList?.contains('btn')) press(t);
});
document.addEventListener('keyup', () => { for (const n of document.querySelectorAll('.is-pressed')) n.classList.remove('is-pressed'); });

// 20261208 (design review): a new lesson opens on its rules, each with one example, before the first question.
// Worked examples first, then practice (Sweller & Cooper, 1985).
function showBrief(brief) {
  state = 'brief';
  const guide = guideOf(lesson);
  const sec = h('section', 'card brief');
  sec.id = 'brief';
  sec.setAttribute('aria-labelledby', 'brief-title');
  const title = Object.assign(h('h1', 'brief__title', ...mixed(lessonName(lesson, guide) || 'This lesson')), { id: 'brief-title' });
  const list = h('ol', 'brief__list');
  for (const u of brief.slice(0, 6)) {
    const li = h('li', '', h('b', 'brief__name', ...mixed(u.name)), h('p', 'brief__why', ...mixed(sentence(u.why))));
    if (u.example) {
      const [a, ...rest] = u.example.es.split(u.example.form);
      li.append(h('p', 'brief__ex', spanish('span', a), spanish('b', u.example.form), spanish('span', rest.join(u.example.form))));
      if (u.example.en) li.append(h('p', 'brief__en', u.example.en));
    }
    list.append(li);
  }
  const go = h('button', 'btn btn--primary', h('span', 'btn__face', 'Start the lesson ', kbd('Enter')));
  go.type = 'button';
  go.id = 'brief-go';
  go.setAttribute('aria-keyshortcuts', 'Enter');
  go.addEventListener('click', begin);
  const row = h('div', 'actions__row', go);
  if (guide) row.append(Object.assign(h('a', 'again', 'Read the whole lesson'), { href: `/grammar/${lang}/guide/${guide.slug}` }));
  sec.append(h('p', 'kind', 'Before you start'), title, list, row);
  el.review.before(sec);
  go.focus({ preventScroll: true });   // the card reads from its top
}
function begin() {
  if (state !== 'brief') return;
  $('brief')?.remove();
  load();
}

// ---- start ------------------------------------------------------------------------------------------------------------

if (today) document.title = uni ? 'Practice · University' : 'Reviews · Español';   // University's gets its line's name once the session has started
if (uni) {   // the page says whose it is, as University's word review does (web/words.js)
  el.brand.textContent = 'University';
  el.brand.removeAttribute('lang');
  document.querySelector('nav a[href="/university.html"]').setAttribute('aria-current', 'page');
}
if (zh) {   // P1
  el.brand.textContent = '中文';
  el.brand.lang = 'zh';
  document.title = today ? 'Reviews · 中文' : 'Practice · 中文';
  el.answer.lang = el.own.lang = 'zh-Latn';
  el.overrule.setAttribute('aria-label', 'Not right? Mark my answer as correct');
}
if (fromToday) for (const a of [$('back'), el.doneBack]) { a.href = HOME; a.querySelector('.btn__face').firstChild.nodeValue = uni ? 'Back to University ' : 'Back to Today '; }
if (!today && !/^[a-z]{2}\/[1-9]\d{0,2}$/.test(lesson ?? '')) stop('Which lesson?');
else {
  const [started, lessons] = await Promise.all([api('/api/lesson/start', { lesson, mode: wanted, brief: true }), api('/api/lessons')]);
  guides = lessons.guides?.[lang]?.chapters?.flatMap(c => c.lessons) ?? [];
  total = started.total;
  if (uni && typeof started.title === 'string') { lineTitle = started.title; document.title = `${lineTitle} · University`; }
  if (started.error) stop(sentence(started.error));
  else if (Array.isArray(started.brief) && started.brief.length) showBrief(started.brief);
  else load();
}
