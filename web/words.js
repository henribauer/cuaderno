// Words tab (ticket 92): the list of saved words, and a flashcard session. Everything from the server goes in through textContent.
import { rubyPart } from '/ruby.js';
import * as RUN from '/run.js';   // 20261206: Start today's next step on the done screen
import { wrapUp } from '/wrap.js';   // 20261208: the done screen's summary
const tally = { seen: new Set(), first: 0, missed: new Map() };   // 20261208: first sights remembered, and the words pressed Again
const $ = id => document.getElementById(id);
const RATINGS = ['again', 'hard', 'good', 'easy'];
const LABEL = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
const STATUS = { new: 'New', learning: 'Learning', holding: 'Holding', known: 'Known' };
const params = new URLSearchParams(location.search);
const lang = params.get('lang');
const line = lang && params.get('line');   // a University line's review (ticket 138); without it nothing changes
const BACK = line ? '/university.html' : '/words.html';
const qs = () => `lang=${encodeURIComponent(lang)}${line ? `&line=${encodeURIComponent(line)}` : ''}`;
if (line) {
  document.title = 'University';
  document.querySelector('h1.brand').textContent = 'University';
  document.querySelector('nav [aria-current]').removeAttribute('aria-current');
  document.querySelector('nav a[href="/university.html"]').setAttribute('aria-current', 'page');
  document.querySelector('#session a[href="/words.html"]').href = BACK;
  const done = $('done-back');
  done.href = BACK;
  done.querySelector('.btn__face').firstChild.textContent = 'Back to University ';
  $('known').textContent = 'Not right?';
  $('known').setAttribute('aria-label', 'Not right? Set this word aside');   // the name says what the press does
}

function el(tag, cls, text, attrs) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
const btn = (label, cls = '', kbd) => {
  const b = el('button', `btn ${cls}`.trim());
  b.type = 'button';
  const f = el('span', 'btn__face', label);
  if (kbd) f.append(' ', Object.assign(el('kbd', null, kbd), { ariaHidden: 'true' }));
  b.append(f);
  return b;
}
async function api(path, body) {
  try {
    const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? data : { error: data.error || 'Something went wrong inside the site.', status: res.status };
  } catch { return { error: "The site isn't answering. Check that the server is still running." }; }
}

/* ---------- the list ---------- */
const readLang = lang => (lang === 'zh' ? 'zh-Latn' : lang);   // pinyin is set in Literata (base.css)

function wordRow(w, langCode, action) {
  const li = el('li', 'wl__row');
  const word = el('span', 'wl__w', w.word, { lang: langCode });
  if (w.reading) word.append(' ', Object.assign(el('span', 'wl__r', `(${w.reading})`), { lang: readLang(langCode) }));
  const right = action ?? el('span', 'pill', STATUS[w.status]);
  li.append(word, el('span', 'wl__m', w.meaning), right);
  if (w.sentence) { const s = el('span', 'wl__s', w.sentence, { lang: langCode }); s.append(' ', el('span', 'wl__en', w.en)); li.append(s); }
  if (w.note) li.append(el('span', 'wl__s', `Note: ${w.note}`));
  return li;
}
const fold = (id, title, rows, wasOpen) => {
  const d = el('details', 'fold', null, { id });
  d.open = wasOpen.has(id);
  d.append(el('summary', null, title));
  const ul = el('ul', 'wl');
  ul.append(...rows);
  d.append(ul);
  return d;
};
async function showList() {
  const root = $('list');
  const o = await api('/api/words/overview');
  if (o.error) return root.replaceChildren(el('p', 'problem', o.error));
  const wasOpen = new Set([...root.querySelectorAll('details[open]')].map(d => d.id));   // a Restore redraws the list: the folds stay as they were
  root.replaceChildren(...o.langs.map(l => {
    const sec = el('section', 'lang');
    const hid = `lang-${l.lang}`;
    sec.setAttribute('aria-labelledby', hid);
    sec.append(Object.assign(el('h2', 'lang__h', l.name), { id: hid }));
    const c = l.counts;
    if (!l.words.length) { sec.append(el('p', 'lang__n', 'No words yet.')); return sec; }
    sec.append(el('p', 'lang__n', `${c.due} due · ${c.new} new · ${c.learning} learning · ${c.holding} holding · ${c.known} known`));
    if (c.due) {
      const a = el('a', 'btn btn--primary');
      a.href = `/words.html?lang=${encodeURIComponent(l.lang)}`;
      a.append(el('span', 'btn__face', `Review ${c.due}`));
      sec.append(a);
    } else sec.append(el('p', 'lang__n', 'Nothing is due now.'));
    const open = l.words.filter(w => w.status !== 'known'), known = l.words.filter(w => w.status === 'known');
    if (open.length) sec.append(fold(`all-${l.lang}`, `All words (${open.length})`, open.map(w => wordRow(w, l.lang)), wasOpen));
    if (known.length) sec.append(fold(`known-${l.lang}`, `Known (${known.length})`, known.map(w => {
      const b = btn('Restore', 'btn--small');
      b.addEventListener('click', async () => {
        b.disabled = true;
        const r = await api('/api/words/known', { card: w.card, known: false });
        if (r.error) { b.disabled = false; b.querySelector('.btn__face').textContent = 'Restore failed, try again'; return; }
        await showList();
        ($(`known-${l.lang}`)?.querySelector('button') ?? $(`all-${l.lang}`)?.querySelector('summary'))?.focus();   // the next word to restore, or the list it went back to
      });
      return wordRow(w, l.lang, b);
    }), wasOpen));
    return sec;
  }));
}

/* ---------- the session ---------- */
let queue = [], cur = null, flipped = false, busy = false, reviewed = 0, toastTimer = null, lineTitle = '';
let pre = null;   // {card, side, result}: the word's clip, fetched when an English-first card appears
let playing = null;
let muted = false;
try { muted = localStorage.getItem('words-muted') === '1'; } catch { /* storage blocked: unmuted */ }

const hush = () => { playing?.pause(); playing = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); };
const browserVoice = r => {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(r.text), { lang: r.lang }));
};
/** Plays an answer of /api/words/speak. The first call in a click handler: the browser only lets a gesture start sound. */
function playResult(r) {
  if (!r || r.error) return;
  if (!r.clip) return browserVoice(r);
  hush();
  const a = playing = new Audio(`/api/audio/${r.clip}.mp3`);
  a.play().catch(err => { if (playing === a && err.name !== 'NotAllowedError') browserVoice(r); });   // NotAllowedError: the replay button stays
}
const fetchClip = (card, what) => api('/api/words/speak', { card: card.card, what });
async function say(what) {
  const card = cur;
  const r = await (what === 'word' && pre?.card === card ? pre.result : fetchClip(card, what));
  if (cur !== card) return;
  if (r.error) return problem(r.error);
  playResult(r);
}
function setMuted(on) {
  muted = on;
  $('mute').setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('words-muted', on ? '1' : '0'); } catch { /* not kept */ }
}

function sentenceNode(card, mode) {   // mode: 'mark' (target-first front), 'blank' (English-first front), 'full' (back)
  const p = el('p', 'sent', null, { lang: card.lang });
  let run = null;   // the word's parts in a row are one mark, one blank
  for (const part of card.sentence.parts) {
    if (!part.own) { run = null; p.append(rubyPart(mode === 'full' ? { t: part.t, rt: part.rt } : part, false, readLang(card.lang))); continue; }
    if (mode === 'blank') { if (!run) p.append('___'); run = true; continue; }
    run ??= p.appendChild(el('mark'));
    run.append(mode === 'full' ? rubyPart({ t: part.t, rt: part.rt }, false, readLang(card.lang)) : part.t);
  }
  return p;
}
const hasOwn = card => Boolean(card.sentence?.parts.some(p => p.own));

/** The Tatoeba credit as review shows it; a source that is no URL shows none. */
function credit({ source, licence }) {
  let url;
  try { url = new URL(source); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const p = el('p', 'src');
  p.append('Sentence from ', Object.assign(el('a', null, url.hostname.replace(/^www\./, '')), { href: url.href }), licence ? `, ${licence}.` : '.');
  return p;
}

function faces(card) {
  const front = el('div', 'face face--front');
  if (card.side === 'target') {
    front.append(Object.assign(el('p', 'w-big', card.word), { lang: card.lang }));   // the word's own reading stays hidden
    if (card.sentence) front.append(sentenceNode(card, 'mark'));
  } else {
    front.append(el('p', 'gloss', card.gloss, { lang: 'en' }));
    if (hasOwn(card)) front.append(sentenceNode(card, 'blank'));
  }
  const flip = btn('Show answer', 'btn--primary', 'Space');
  flip.id = 'flip';
  flip.addEventListener('click', flipCard);
  front.append(flip);

  const back = el('div', 'face face--back');
  back.append(Object.assign(el('p', 'w-big', card.word), { lang: card.lang }));
  if (card.reading) back.append(Object.assign(el('p', 'w-read', card.reading), { lang: readLang(card.lang) }));
  back.append(el('p', 'meaning', card.meaning));
  if (card.sentence) {
    back.append(sentenceNode(card, 'full'));
    if (card.sentence.en) back.append(el('p', 'trans', card.sentence.en));
    const from = credit(card.sentence);
    if (from) back.append(from);
  }
  if (card.note) back.append(el('p', 'note', card.note));
  const sp = el('div', 'speak');
  const w = btn('Say the word', 'btn--small', 'R'), s = btn('Read the sentence', 'btn--small');
  w.addEventListener('click', () => say('word'));
  s.addEventListener('click', () => say('sentence'));
  sp.append(w);
  if (card.sentence) sp.append(s);
  back.append(sp);
  back.inert = true; back.setAttribute('aria-hidden', 'true');
  return [front, back];
}

function ratesFor(card) {
  const row = $('rates-row');
  row.replaceChildren(...RATINGS.map((r, i) => {
    const b = btn('', 'btn--small');
    const face = b.querySelector('.btn__face');
    face.append(`${LABEL[r]} `, el('span', 'rate__next', card.next[r]), ' ', Object.assign(el('kbd', null, String(i + 1)), { ariaHidden: 'true' }));
    b.dataset.rating = r;
    b.setAttribute('aria-keyshortcuts', String(i + 1));
    b.addEventListener('click', () => rate(r));
    return b;
  }));
}

function problem(text) { $('problem').textContent = text ?? ''; $('problem').hidden = !text; }

function render() {
  hush();
  problem();
  cur = queue[0] ?? null;
  if (!cur) return finish();
  flipped = false;
  const step = RUN.stepLabel();   // 20261206: where this sits in Start today
  $('progress').textContent = `${step && `${step} · `}${lineTitle && `${lineTitle} · `}${reviewed} done, ${queue.length} to go`;
  const card = el('div', 'card');
  card.id = 'card';
  card.append(...faces(cur));
  $('deck').replaceChildren(card);
  ratesFor(cur);
  $('rates').hidden = true;
  $('flip')?.focus();
  const mine = cur;
  pre = null;
  if (cur.side === 'english') {   // fetched now, so the flip can play at once
    const p = pre = { card: mine, value: null, result: fetchClip(mine, 'word') };
    p.result.then(v => { p.value = v; });
  }
}

function flipCard() {
  if (flipped || !cur) return;
  if (cur.side === 'english' && !muted && pre?.card === cur) {   // the first thing in the click: sound may start only inside a gesture
    const card = cur;
    if (pre.value) playResult(pre.value); else pre.result.then(r => { if (cur === card && !muted) playResult(r); });
  }
  flipped = true;
  const card = $('card'), [front, back] = card.children;
  card.classList.add('is-flipped');
  front.inert = true; front.setAttribute('aria-hidden', 'true');
  back.inert = false; back.removeAttribute('aria-hidden');
  $('rates').hidden = false;
  $('live').textContent = `${cur.word}${cur.reading ? `, ${cur.reading}` : ''}: ${cur.meaning}`;
  $('rates').focus({ preventScroll: true });   // not a rate button: a second Space, or a held one, must not press Again; and the answer stays in view
}

async function rate(rating) {
  if (!flipped || busy || !cur) return;
  const card = cur;
  busy = true; problem();
  const r = await api('/api/words/rate', { card: card.card, side: card.side, reps: card.reps, rating });
  busy = false;
  if (cur !== card) return;
  if (r.status === 409) { problem('This card changed somewhere else. Loading the queue again.'); return reload(); }
  if (r.error) return problem(`Not saved: ${r.error} Try again.`);
  queue.shift(); reviewed++;
  const key = `${card.card}:${card.side}`;
  if (!tally.seen.has(key)) { tally.seen.add(key); if (rating !== 'again') tally.first++; }
  if (rating === 'again') tally.missed.set(card.card, { text: card.word, note: card.meaning, lang: card.lang });
  if (rating === 'again') queue.push(r);   // the server's view of the card now: new reps, new intervals
  render();
}

async function reload() {
  const q = await api(`/api/words/queue?${qs()}`);
  if (q.error) return problem(q.error);
  queue = q.cards;
  render();
}

function toast(text, undo) {
  const t = $('toast');
  clearTimeout(toastTimer);
  t.replaceChildren(text);
  if (undo) { const b = btn('Undo', 'btn--small'); b.addEventListener('click', undo); t.append(b); }
  t.hidden = false;
  toastTimer = setTimeout(() => { t.hidden = true; }, 10000);
}

async function know() {
  if (busy || !cur) return;
  const card = cur;
  busy = true; problem();
  const r = await api(line ? '/api/words/aside' : '/api/words/known', line ? { card: card.card, aside: true } : { card: card.card, known: true });
  busy = false;
  if (cur !== card) return;
  if (r.error) return problem(`Not saved: ${r.error} Try again.`);
  queue = queue.filter(c => c.card !== card.card);
  render();
  toast(line ? `${card.word} set aside. ` : `${card.word} marked as known. `, async () => {
    if (busy) return;   // a rating is on its way: it must find its card still up. The toast stays, so another press works.
    const u = await api(line ? '/api/words/aside' : '/api/words/known', line ? { card: card.card, aside: false } : { card: card.card, known: false });
    if (u.error) return toast(`Not restored: ${u.error}`);
    if (!$('session').hidden && !queue.some(c => c.card === card.card)) { queue.unshift(card); render(); }
    toast(`${card.word} is back.`);
  });
}

function finish() {
  hush();
  $('session').hidden = true;
  $('done').hidden = false;
  $('done-title').textContent = 'Done for now';
  $('done-note').textContent = reviewed ? `You reviewed ${reviewed} ${reviewed === 1 ? 'card' : 'cards'}.` : 'Come back when words are due.';
  if (tally.seen.size) {
    const box = document.createElement('div');
    $('done-note').after(box);
    wrapUp(box, { score: `${tally.first} of ${tally.seen.size} words remembered first time`, missed: [...tally.missed.values()] });
  }
  $('live').textContent = $('done-title').textContent;
  RUN.onDone($('done-back'));
  $('done-back').focus();
}

async function startSession() {
  const q = await api(`/api/words/queue?${qs()}`);
  if (q.status === 404) return location.replace(BACK);   // unknown language
  $('list').hidden = true;
  if (q.error) { $('session').hidden = false; return problem(q.error); }
  queue = q.cards;
  if (!queue.length) return location.replace(BACK);   // the list says nothing is due
  if (line && typeof q.title === 'string') { lineTitle = q.title; document.title = `${q.title} · University`; }   // which list this is
  $('session').hidden = false;
  setMuted(muted);
  render();
}

document.addEventListener('keydown', e => {
  if ($('session').hidden || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (e.key === 'Escape') return location.assign(BACK);
  if (e.key === ' ') {
    const control = e.target.closest?.('button, a, [role="button"]');
    if (control && control.id !== 'flip') return;   // a control you moved to takes its own Space
    e.preventDefault();
    return flipCard();
  }
  if (flipped && e.key >= '1' && e.key <= '4') { e.preventDefault(); return rate(RATINGS[e.key - 1]); }
  if (flipped && e.key.toLowerCase() === 'r') return say('word');
  if (e.key.toLowerCase() === 'm') setMuted(!muted);
});
$('mute').addEventListener('click', () => setMuted(!muted));
$('known').addEventListener('click', know);

/* ---------- add your own word (20261206) ---------- */
const READING_LABEL = { zh: 'Pinyin', ja: 'Reading in kana' };
const READING_HINT = { zh: 'ni3hao3 or nǐhǎo', ja: 'ひらがな' };
let aiReady = true;   // the Mac's own site has no /api/me and calls the model through the CLI
function addLang() { return document.querySelector('#add-form input[name="lang"]:checked').value; }
function addStatus(text, error = false) { const s = $('add-status'); s.textContent = text; if (error) s.dataset.kind = 'error'; else delete s.dataset.kind; }
function showAddLang() {
  const l = addLang(), f = $('add-form');
  for (const name of ['word', 'sentence']) f.elements[name].lang = l;
  $('add-reading-field').hidden = l === 'es';
  $('add-reading-label').textContent = READING_LABEL[l] ?? 'Reading';
  f.elements.reading.lang = l === 'zh' ? 'zh-Latn' : l;
  f.elements.reading.placeholder = READING_HINT[l] ?? '';
  const fill = $('add-fill');
  fill.disabled = l !== 'zh' && !aiReady;
  $('add-fill-hint').textContent = l === 'zh' ? 'Pinyin and meaning from the dictionary.'
    : aiReady ? 'Claude suggests a meaning and an example. Check them before you add.' : 'Fill in needs an Anthropic key in Settings. You can type everything yourself.';
  try { localStorage.setItem('words-add-lang', l); } catch { /* not kept */ }
}
async function fillIn() {
  const f = $('add-form'), word = f.elements.word.value.trim();
  if (!word) { addStatus('Type the word first.', true); return f.elements.word.focus(); }
  const b = $('add-fill');
  b.disabled = true; addStatus('Looking it up…');
  const r = await api('/api/words/fill', { lang: addLang(), word });
  b.disabled = false;
  if (r.error) return addStatus(r.error, true);
  for (const name of ['reading', 'meaning', 'sentence', 'en']) if (r[name] && !f.elements[name].value.trim()) f.elements[name].value = r[name];   // what you typed stays
  addStatus('Filled in. Check it, change what you like, then add it.');
  f.elements.meaning.focus();
}
async function addWord(event) {
  event.preventDefault();
  const f = $('add-form'), v = name => f.elements[name].value.trim();
  if (!v('word')) { addStatus('Type the word.', true); return f.elements.word.focus(); }
  if (!v('meaning')) { addStatus('Add the meaning, or press Fill in.', true); return f.elements.meaning.focus(); }
  const body = { lang: addLang(), word: v('word'), meaning: v('meaning') };
  for (const name of ['reading', 'sentence', 'en', 'note']) if (v(name) && !(name === 'reading' && body.lang === 'es')) body[name] = v(name);
  const b = $('add-save');
  b.disabled = true;
  const r = await api('/api/words/add', body);
  b.disabled = false;
  if (r.error) return addStatus(r.error, true);
  for (const name of ['word', 'reading', 'meaning', 'sentence', 'en', 'note']) f.elements[name].value = '';
  addStatus(`Added “${r.word}${r.reading ? ` (${r.reading})` : ''}”. It comes up in your next review.`);
  f.elements.word.focus();
  showList();
}
async function setupAdd() {
  try { const l = localStorage.getItem('words-add-lang'); const r = l && document.querySelector(`#add-form input[name="lang"][value="${CSS.escape(l)}"]`); if (r) r.checked = true; } catch { /* storage blocked */ }
  for (const r of document.querySelectorAll('#add-form input[name="lang"]')) r.addEventListener('change', showAddLang);
  $('add-fill').addEventListener('click', fillIn);
  $('add-form').addEventListener('submit', addWord);
  if (params.get('add') === '1') { $('add-fold').open = true; $('add-form').elements.word.focus(); }
  showAddLang();
  try {
    const res = await fetch('/api/me');
    if (res.ok) aiReady = Boolean((await res.json()).ai);
  } catch { /* the Mac's site: the CLI */ }
  showAddLang();
}

if (lang) { $('add').hidden = true; startSession(); } else { setupAdd(); showList(); }
