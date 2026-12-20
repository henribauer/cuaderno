// Character page (ticket E): the zh/char deck, one character at a time, meaning then pinyin, keyboard first.
// Every text from the server (verdicts, lessons, stories) goes in through textContent, never as HTML.
import { wrapUp } from '/wrap.js';   // 20261208: the session's end screen
import * as RUN from '/run.js';      // 20261208: a step of Start today
const $ = id => document.getElementById(id);
const el = {
  review: $('review'), progress: $('progress'), card: $('card'), kind: $('kind'), glyph: $('glyph'), prompt: $('prompt'), answer: $('answer'),
  verdict: $('verdict'), submit: $('submit'), label: $('submit-label'), lesson: $('lesson'), lessonTitle: $('lesson-title'),
  lessonMeaning: $('lesson-meaning'), lessonParts: $('lesson-parts'), lessonOrigin: $('lesson-origin'),
  storyToggle: $('story-toggle'), story: $('story'), storyText: $('story-text'), storyEdit: $('story-edit'), storyInput: $('story-input'),
  note: $('note'), storySave: $('story-save'), storyCancel: $('story-cancel'), storyWrite: $('story-write'), storyError: $('story-error'),
  overview: $('overview'), count: $('count'), cover: $('cover'), nextBox: $('next-box'), next: $('next'), nextHead: $('next-head'), legend: $('legend'), view: $('view'), grid: $('grid'),
  tableWrap: $('table-wrap'), panel: $('panel'), panelTitle: $('panel-title'), panelList: $('panel-list'), panelClose: $('panel-close'),
  done: $('done'), doneTitle: $('done-title'), doneNote: $('done-note'), doneBack: $('done-back'), pile: $('pile'), pileLabel: $('pile-label'),
};
const PROMPTS = {
  meaning: { label: 'Meaning, in English', lang: 'en' },
  reading: { label: 'Pinyin, with tone numbers (like hao3)', lang: 'zh-Latn' },
};

let item = null;            // the card from GET /api/chars/review
const tally = { seen: new Set(), first: 0, missed: [] };   // 20261208: each character's first try this session, for the end screen
let state = 'answer';       // 'answer' | 'busy' | 'next' (card rated: Enter loads the next one)
let prompt = 'meaning';     // which prompt the field answers: 'meaning' | 'reading'
let missed = null;          // the meaning's reason when it was wrong: the card is rated Again whatever the pinyin
let finished = 0;           // cards rated in this visit
let total = 0;              // due + open new ones at the start, plus one per card that comes back
let reviewing = false;      // the review is showing; the overview has its own keys (a grid, a dialog)
let story = null;           // the shown card's story, once opened: {char, story, own}

async function api(path, body) {
  try {
    const res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? data : { error: data.error || 'Something went wrong inside the site.', status: res.status };
  } catch {
    return { error: "The site isn't answering. Check that the server is still running." };
  }
}

function replay(node) { node.classList.remove('is-in'); void node.offsetWidth; node.classList.add('is-in'); }
const sentence = s => (s && !/[.!?。！？]$/.test(s) ? `${s}.` : s ?? '');
const zh = text => Object.assign(document.createElement('span'), { textContent: text, lang: 'zh' });
/** A server sentence with its characters marked as Chinese, so 一 reads as a character and not a dash. */
const mixed = text => sentence(text).split(/(\p{Script=Han}+)/u).map((part, i) => (i % 2 ? zh(part) : part));
/** A string's toned pinyin words as <span lang="zh-Latn">, set in Literata: Atkinson has no ǎ ǐ ǒ ǔ ǖ ǘ ǚ ǜ (ticket G). Nodes pass as they are. */
const TONED = /([\p{Script=Latin}'’]*[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ][\p{Script=Latin}'’]*)/u;   // capitals too: CC-CEDICT's names (Ān)
const pinyin = s => (typeof s === 'string' ? s.split(TONED).map((p, i) => (i % 2 ? Object.assign(document.createElement('span'), { textContent: p, lang: 'zh-Latn' }) : p)) : [s]);

/** Shows the verdict tile: kind is correct | wrong | none; parts are strings or nodes. */
function say(kind, ...parts) {
  el.verdict.replaceChildren(...parts.flatMap(pinyin));
  el.verdict.dataset.verdict = kind;
  el.verdict.hidden = false;
  replay(el.verdict);
}
function mark(kind) { if (kind) el.answer.dataset.verdict = kind; else delete el.answer.dataset.verdict; }
function setState(next, label) { state = next; el.label.textContent = label; }

function ask(next) {
  prompt = next;
  const p = PROMPTS[prompt];
  el.prompt.textContent = p.label;
  el.answer.lang = p.lang;
  el.answer.value = '';
  el.answer.readOnly = false;
  mark(null);
  setState('answer', 'Check');
  el.answer.focus();
}

function showProgress() {
  const n = finished + 1;
  el.progress.textContent = `Character ${n} of ${Math.max(n, total)}${item.testOut ? ', new' : ''}`;
}

async function load() {
  setState('busy', 'Loading…');
  const data = await api('/api/chars/review');
  el.review.hidden = false;
  if (data.error) { setState('next', 'Try again'); say('none', sentence(data.error)); el.answer.focus(); return; }
  item = data.item;
  if (!item) return finish();
  missed = null;
  story = null;
  el.glyph.textContent = item.char;
  el.kind.hidden = !item.component;
  el.glyph.setAttribute('aria-label', `${item.char}${item.component ? ', a part' : ''}`);
  el.note.hidden = !item.testOut;   // the test-out note: text, not a tile, so it never looks like a second field
  el.note.textContent = item.component ? 'New part. Get its meaning right and you skip the lesson.' : 'New character. Get the meaning and the pinyin right and you skip the lesson.';
  el.lesson.hidden = true;
  el.storyToggle.hidden = true;
  closeStory();
  el.verdict.hidden = true;
  showProgress();
  ask(item.prompt);
  replay(el.card);
}

function finish() {
  el.review.hidden = true;
  el.done.hidden = false;
  el.doneTitle.textContent = finished ? `${finished} character${finished === 1 ? '' : 's'} reviewed.` : 'Nothing to review right now.';
  el.doneNote.textContent = finished ? 'Nothing else is due right now.' : 'Up to 10 new characters come each day; the ones you already know and test out don’t count.';
  if (tally.seen.size) {
    const box = document.createElement('div');
    el.doneNote.after(box);
    wrapUp(box, { score: `${tally.first} of ${tally.seen.size} right first time`, missed: tally.missed, lang: 'zh' });
  }
  RUN.onDone(el.doneBack);
  el.doneBack.focus();
  offerPile();
}

/** Ticket F: the reading pile, linked when it holds sentences (no pool file, or an empty pile: nothing shows). */
async function offerPile() {
  const { count } = await api('/api/read');
  if (!count) return;
  el.pileLabel.textContent = `Reading pile: ${count.toLocaleString('en')} sentence${count === 1 ? '' : 's'}`;
  el.pile.hidden = false;
}

const ORIGINS = {
  pictographic: () => ['A picture of the thing.'],
  ideographic: parts => [parts ? 'Its parts together give the meaning.' : 'A sign drawn for the idea.'],
};
/** The etymology in words (G8): type and parts only, never MMAH's free-text hint. */
function origin(e, parts) {
  if (!e) return [];
  if (e.type === 'pictophonetic') {
    const out = [];
    if (e.semantic) out.push('Meaning from ', zh(e.semantic));
    if (e.phonetic) out.push(out.length ? ', sound from ' : 'Sound from ', zh(e.phonetic));
    return out.length ? [...out, '.'] : [];
  }
  return ORIGINS[e.type]?.(parts) ?? [];
}

/** After a failed test-out: what the new card teaches (G8). */
function teach(l) {
  el.lessonTitle.replaceChildren(zh(l.char), l.pinyin ? ` ${l.pinyin}` : '');
  el.lessonMeaning.textContent = sentence(l.definition);
  el.lessonParts.replaceChildren(...l.components.map(p => {
    const li = document.createElement('li');
    if (!p) li.append('a part with no name');
    else li.append(zh(p.char), p.definition ? ` ${p.definition}` : '');
    return li;
  }));
  el.lessonParts.hidden = $('parts-label').hidden = !l.components.length;
  el.lessonOrigin.replaceChildren(...origin(l.etymology, l.components.length > 0));
  el.lessonOrigin.hidden = !el.lessonOrigin.childNodes.length;
  el.lesson.hidden = false;
}

async function check() {
  const typed = el.answer.value.trim();
  if (!typed) { say('none', 'Type an answer first.'); return; }
  setState('busy', 'Checking…');
  el.answer.readOnly = true;
  const r = await api('/api/chars/answer', { char: item.char, prompt, typed });
  el.answer.readOnly = false;
  el.answer.focus();
  if (r.error) {
    // The server moved on (answered in another tab): the next Enter loads a fresh card.
    if (r.status === 409) setState('next', 'Next card');
    else { setState('answer', 'Check'); el.answer.select(); }
    return say('none', sentence(r.error));
  }
  if (!r.done) {   // the meaning of a character: its verdict, then the pinyin
    missed = r.verdict === 'wrong' ? r.reason : null;
    say(missed ? 'wrong' : 'correct', missed ? 'Meaning: not quite. ' : 'Meaning: correct. ', ...mixed(r.reason), ' Now the pinyin.');
    return ask('reading');
  }
  finished++;
  if (!tally.seen.has(item.char)) {
    tally.seen.add(item.char);
    if (r.rating === 'again') tally.missed.push({ text: item.char }); else tally.first++;
  }
  el.answer.readOnly = true;
  el.note.hidden = true;
  mark(r.verdict === 'wrong' ? 'wrong' : 'correct');
  setState('next', 'Next card');
  el.storyToggle.hidden = false;
  el.submit.focus();   // what Enter does now, scrolled into view below the lesson; the verdict describes it
  if (r.rating === 'again') {
    total++;   // it comes back in a minute
    if (r.lesson) teach(r.lesson);
    const why = r.verdict === 'wrong' ? ['Not quite. ', ...mixed(r.reason)] : ['The pinyin is right, but not the meaning: ', ...mixed(missed)];
    return say('wrong', ...why, r.lesson ? ' Learn it below; it comes back in a minute.' : ' It comes back soon.');
  }
  const opener = r.verdict === 'alternate' ? 'Also right. ' : r.rating === 'easy' ? 'Tested out. ' : 'Correct. ';
  return say('correct', opener, ...mixed(r.reason), r.rating === 'easy' ? ' It comes back in about a week.' : '');
}

function act() {
  if (state === 'answer') check();
  else if (state === 'next') load();
}

// G8: the story behind a tap, once the card is rated. Each open is logged by the server (P2).
function closeStory() {
  el.story.hidden = true;
  el.storyEdit.hidden = true;
  el.storyToggle.setAttribute('aria-expanded', 'false');
}
function showStory() {
  el.storyText.textContent = story.story ?? 'No story yet. Write your own.';
  el.storyText.classList.toggle('is-empty', !story.story);
  el.storyWrite.textContent = story.story ? 'Edit story' : 'Write your own';
  el.storyWrite.hidden = el.storyText.hidden = false;
  el.storyEdit.hidden = true;
}
async function toggleStory() {
  if (el.storyToggle.hidden || el.storyToggle.getAttribute('aria-disabled') === 'true') return;
  if (!el.story.hidden) { closeStory(); return; }
  const card = item;
  el.storyToggle.setAttribute('aria-disabled', 'true');   // not `disabled`: that would drop the focus to the page
  const r = await api('/api/chars/story/open', { char: card.char });
  el.storyToggle.removeAttribute('aria-disabled');
  if (item !== card) return;   // the next card came meanwhile
  if (r.error) return say('none', sentence(r.error));
  story = r;
  showStory();
  el.story.hidden = false;
  el.storyToggle.setAttribute('aria-expanded', 'true');
}
function editStory() {
  el.storyError.hidden = true;
  el.storyInput.value = story.story ?? '';
  el.storyEdit.hidden = false;
  el.storyWrite.hidden = el.storyText.hidden = true;   // the box holds the text: no second copy above it
  el.storyInput.focus();
}
/** Back to Next card after an edit, so Enter goes on. */
function cancelStory() {
  showStory();
  el.submit.focus();
}
async function saveStory() {
  const card = item;
  const r = await api('/api/chars/story', { char: card.char, text: el.storyInput.value });
  if (item !== card) return;
  if (r.error) { el.storyError.textContent = `Not saved. ${sentence(r.error)}`; el.storyError.hidden = false; return; }   // the box stays open with the text
  story = r;
  showStory();
  el.submit.focus();
}

function press(node) { node.classList.add('is-pressed'); }

el.card.addEventListener('submit', e => { e.preventDefault(); act(); });
el.answer.addEventListener('input', () => { if (state === 'answer') mark(null); });
el.storyToggle.addEventListener('click', toggleStory);
el.storyWrite.addEventListener('click', editStory);
el.storyCancel.addEventListener('click', cancelStory);
el.storySave.addEventListener('click', saveStory);

// Actions fire on keydown (D1.8). Enter checks or moves on; S opens the story once the card is rated; Esc goes to the overview.
document.addEventListener('keydown', e => {
  if (!reviewing || e.metaKey || e.ctrlKey || e.altKey) return;
  // An IME's keys, also the Enter that ends a composition: Safari sends it after compositionend with isComposing false but
  // keyCode 229 (F9). Never an action, and in the answer field no native submit either: the answers take the ABC keyboard (G7).
  // The story box is left alone, so a story typed with Pinyin input commits as usual.
  if (e.isComposing || e.keyCode === 229) { if (e.key === 'Enter' && e.target === el.answer) e.preventDefault(); return; }
  if (e.repeat) { if (e.key === 'Enter') e.preventDefault(); return; }   // a held Enter must not resubmit the form
  const t = e.target;
  if (t === el.storyInput) {   // typing a story: Enter is a new line, Esc cancels the edit, not the page
    if (e.key === 'Escape') { e.preventDefault(); cancelStory(); }
    return;
  }
  if (e.key === 'Escape') { location.href = '/chars.html'; return; }
  if (e.key.toLowerCase() === 'r' && !el.done.hidden && !el.pile.hidden) { press(el.pile); location.href = el.pile.href; return; }
  if (e.key.toLowerCase() === 's' && state === 'next' && !el.storyToggle.hidden && [el.answer, el.submit, el.storyToggle, document.body].includes(t)) { e.preventDefault(); press(el.storyToggle); return toggleStory(); }
  if (e.key === 'Enter' && (t === el.answer || t === document.body)) {
    if (!el.done.hidden) { location.href = '/'; return; }
    e.preventDefault();
    press(el.submit);
    return act();
  }
  if ((e.key === 'Enter' || e.key === ' ') && t.classList?.contains('btn')) press(t);
});
document.addEventListener('keyup', () => { for (const n of document.querySelectorAll('.is-pressed')) n.classList.remove('is-pressed'); });

// Ticket 98: the overview. A grid of every card in learning order in three bands; a table for the same data; a dialog per square.
const BANDS = { 'not-started': 'not started', learning: 'learning', holding: 'holding' };
const n = x => x.toLocaleString('en');
const text = (tag, content, lang) => Object.assign(document.createElement(tag), { textContent: content, ...(lang && { lang }) });
let cells = [];

function numbers(o) {
  const c = o.counts;
  el.count.textContent = `${n(o.total)} characters and parts: ${n(c.learning)} learning, ${n(c.holding)} holding, ${n(c.notStarted)} not started.`;
  const started = c.learning + c.holding;
  const cv = o.coverage;
  const also = !cv ? '' : `${started ? ` The ${n(started)} you have started: about ${cv.seen.toFixed(1)}%.` : ''}${c.holding ? ` The ${n(c.holding)} you hold: about ${cv.held.toFixed(1)}%.` : ''}`;
  el.cover.textContent = cv && o.total ? `All ${n(o.total)} make up about ${cv.deck.toFixed(1)}% of the characters in a film-subtitle corpus.${also}` : '';
  el.cover.hidden = !el.cover.textContent;
  el.next.replaceChildren(...o.next.map(c => { const li = document.createElement('li'); li.append(text('span', c.char, 'zh'), ' ', ...(c.pinyin ? [text('span', c.pinyin, 'zh-Latn'), ' '] : []), c.definition); return li; }));
  el.nextBox.hidden = !o.next.length;
  el.nextHead.textContent = o.tomorrow ? 'Next up tomorrow' : 'Next up';
}

function openPanel(cell, from) {
  el.panelTitle.textContent = cell.char;
  const rows = [['Pinyin', cell.pinyin ? text('span', cell.pinyin, 'zh-Latn') : '–'], ['Meaning', cell.definition], ['Band', BANDS[cell.band]]];
  if (cell.component) rows.push(['Kind', 'A part, asked for its meaning only']);
  if (cell.components.length) rows.push(['Parts', cell.components.map(p => text('span', p, 'zh')).flatMap((s, i) => (i ? [' ', s] : [s]))]);
  el.panelList.replaceChildren(...rows.flatMap(([k, v]) => { const dd = document.createElement('dd'); dd.append(...[v].flat()); return [text('dt', k), dd]; }));
  el.panel.returnTo = from;
  el.panel.showModal();
  el.panelClose.focus();
}
el.panelClose.addEventListener('click', () => el.panel.close());
el.panel.addEventListener('close', () => el.panel.returnTo?.focus());
el.panel.addEventListener('click', e => { const r = el.panel.getBoundingClientRect(); if (e.detail === 1 && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) el.panel.close(); });   // the backdrop only, not the padding, and not a double click's second half on the square

function buildGrid() {
  const buttons = cells.map((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    b.dataset.band = c.band;
    b.tabIndex = i ? -1 : 0;   // one tab stop for the whole grid; arrows move
    b.setAttribute('aria-label', `${c.char}, ${c.pinyin ? `${c.pinyin}, ` : ''}${BANDS[c.band]}`);
    b.append(text('span', c.char, 'zh'));
    b.firstChild.setAttribute('aria-hidden', 'true');
    b.addEventListener('click', () => openPanel(c, b));
    return b;
  });
  el.grid.replaceChildren(...buttons);
  let at = 0;
  const go = to => {
    to = Math.max(0, Math.min(buttons.length - 1, to));
    buttons[at].tabIndex = -1;
    buttons[to].tabIndex = 0;
    buttons[to].focus();
    at = to;
  };
  el.grid.addEventListener('focusin', e => { const i = buttons.indexOf(e.target); if (i >= 0 && i !== at) { buttons[at].tabIndex = -1; buttons[i].tabIndex = 0; at = i; } });
  el.grid.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const cols = buttons.filter(b => b.offsetTop === buttons[0].offsetTop).length || 1;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (step !== undefined) go(at + step);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(buttons.length - 1);
    else return;
    e.preventDefault();
  });
}

function buildTable() {
  const table = document.createElement('table');
  table.className = 'chars-table';
  table.append(text('caption', 'All characters and parts, in learning order'));
  const head = table.createTHead().insertRow();
  for (const h of ['Order', 'Character', 'Pinyin', 'Meaning', 'Band']) head.append(Object.assign(text('th', h), { scope: 'col' }));
  const body = table.createTBody();
  cells.forEach((c, i) => {
    const row = body.insertRow();
    row.append(text('td', n(i + 1)), Object.assign(text('th', c.char, 'zh'), { scope: 'row' }), c.pinyin ? text('td', c.pinyin, 'zh-Latn') : text('td', '–'), text('td', c.definition), text('td', BANDS[c.band]));
  });
  el.tableWrap.replaceChildren(table);
}

function showView(table) {
  el.view.firstElementChild.textContent = table ? 'Grid view' : 'Table view';
  el.grid.hidden = el.legend.hidden = table;
  el.tableWrap.hidden = !table;
  try { localStorage.setItem('chars-view', table ? 'table' : 'grid'); } catch { /* storage blocked: the view just isn't remembered */ }
}
el.view.addEventListener('click', () => showView(!el.grid.hidden));

async function showOverview() {
  el.overview.hidden = false;
  const o = await api('/api/chars/overview');
  if (o.error) { el.count.textContent = sentence(o.error); return; }
  cells = o.cells;
  numbers(o);
  buildGrid();
  buildTable();
  let table = false;
  try { table = localStorage.getItem('chars-view') === 'table'; } catch { /* no storage */ }
  showView(table);
}

if (new URLSearchParams(location.search).get('review') === '1') {
  reviewing = true;
  const today = await api('/api/chars/today');
  total = today.error ? 0 : today.due + today.fresh;
  load();
} else {
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });   // the browser's Back from a review: the counts have moved
  await showOverview();
}
