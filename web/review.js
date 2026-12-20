// Review screen (ticket 07): one sentence at a time, keyboard first.
// Every text from the server (sentence, hint, reason) goes in through textContent, never as HTML.
import { revealReadings, rubyPart, saveButton, nthWord } from '/ruby.js';
const $ = id => document.getElementById(id);
const el = {
  review: $('review'), progress: $('progress'), card: $('card'), before: $('before'), answer: $('answer'),
  after: $('after'), en: $('en'), submit: $('submit'), label: $('submit-label'), flag: $('flag'), speak: $('speak'), spoken: $('spoken'),
  keys: $('keys'), verdict: $('verdict'), source: $('source'), done: $('done'), doneTitle: $('done-title'), doneNote: $('done-note'), doneBack: $('done-back'),
  suggest: $('suggest'), faded: $('faded'), sentence: document.querySelector('.sentence'), brand: document.querySelector('.brand'), chips: $('chips'), lookup: $('lookup'),
};
const ACCENTS = { KeyA: 'á', KeyE: 'é', KeyI: 'í', KeyO: 'ó', KeyU: 'ú', KeyN: 'ñ', Digit1: '¡', Digit2: '¿' };
const ACCENT_HINT = 'Check the accent.';
const query = new URLSearchParams(location.search);
const point = query.get('point');   // which grammar point; none = the server's default
const FLAG_LABEL = el.flag.textContent;
const ANSWER_LABEL = el.answer.getAttribute('aria-label');

let lang = 'es';            // language of the current card (payload.lang)
let item = null;            // the card from GET /api/review
let state = 'answer';       // 'answer' | 'busy' | 'next' (card finished: Enter loads the next one)
let finished = 0;           // cards finished in this visit
let looking = null;         // the word being looked up: one lookup at a time
let lookups = 0;            // Mandarin taps (ticket C): only the latest one's answer shows
let total = 0;              // due + unseen at the start, plus one per card that comes back
let playing = null;         // the clip being played: a new press or the next card stops it first

const hush = () => { playing?.pause(); playing = null; if ('speechSynthesis' in window) speechSynthesis.cancel(); };

async function api(path, body) {
  const q = new URLSearchParams();
  if (point) q.set('point', point);
  if (q.size) path += `${path.includes('?') ? '&' : '?'}${q}`;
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
const spanish = text => Object.assign(document.createElement('b'), { textContent: text, lang });
/** A string's toned pinyin words as <span lang="zh-Latn">, set in Literata: Atkinson has no ǎ ǐ ǒ ǔ ǖ ǘ ǚ ǜ (ticket G). Nodes pass as they are; only Mandarin, so a Spanish é stays in the UI font. */
const TONED = /([\p{Script=Latin}'’]*[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ][\p{Script=Latin}'’]*)/u;   // capitals too: CC-CEDICT's names (Ān)
const pinyin = s => (lang === 'zh' && typeof s === 'string' ? s.split(TONED).map((p, i) => (i % 2 ? Object.assign(document.createElement('span'), { textContent: p, lang: 'zh-Latn' }) : p)) : [s]);

/** Shows the verdict tile: kind is correct | accent | wrong | none; parts are strings or nodes. */
function say(kind, ...parts) {
  el.verdict.replaceChildren(...parts.flatMap(pinyin));
  el.verdict.dataset.verdict = kind;
  el.verdict.hidden = false;
  replay(el.verdict);
}
function mark(kind) { if (kind) el.answer.dataset.verdict = kind; else delete el.answer.dataset.verdict; }
function setState(next, label) { state = next; el.label.textContent = label; }
function disarm() { delete el.flag.dataset.armed; el.flag.textContent = FLAG_LABEL; }

function showProgress() {
  const n = finished + 1;
  let text = `Sentence ${n} of ${Math.max(n, total)}`;
  if (item.practice) text += ', practice round (not rated)';
  else if (item.retry) text += ', second try';
  el.progress.textContent = text;
}

function showSource({ source, licence }) {
  let where = source;
  try {
    const url = new URL(source);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      where = Object.assign(document.createElement('a'), { href: url.href, textContent: url.hostname.replace(/^www\./, '') });
    }
  } catch { /* not a URL: show it as text */ }
  el.source.replaceChildren(...(where ? ['Sentence from ', where, licence ? `, ${licence}.` : '.'] : []));
}

/** A button that adds a word; its text is the word, set as text. `inner` (Japanese: the ruby nodes) replaces the plain text. */
function wordButton(cls, text, title, inner, kana) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: cls, title });
  b.dataset.word = text;
  if (kana) b.dataset.reading = kana;   // textContent would carry the readings too
  if (inner) b.append(...inner); else b.textContent = text;
  if (cls === 'chip') b.lang = lang;
  b.addEventListener('pointerdown', e => e.preventDefault());   // keep focus (and the caret) in the answer
  if (inner) b.setAttribute('aria-label', text);   // the ruby inside would be read as part of the name
  if (b.querySelector('ruby[data-known]')) { b.setAttribute('aria-label', `${text}, show the reading`); b.title = 'Show the reading'; }
  // while a reading is faded the first click reveals it (ticket 25); the next one adds the word
  b.addEventListener('click', () => { if (b.querySelector('ruby[data-known]')) revealReadings(b, tapTitle()); else if (item?.lookup && cls === 'word') lookUp(text, nthWord(b)); else addWord(text, kana); });
  return b;
}
/** Fills a Japanese sentence half from the server's word groups: a group with a word is a tappable button, the ruby inside. The word under review (ticket 23) is marked, no reading. */
function groups(node, list) {
  node.replaceChildren(...list.map(g => g.word ? wordButton('word', g.word, tapTitle(), g.parts.map(p => rubyPart(p, true)), g.parts.map(p => p.rt ?? p.t).join('')) : g.parts.map(p => rubyPart(p))).flat());
}
/** Fills a sentence half with text and one tappable button per word. */
function words(node, text) {
  node.replaceChildren(...text.split(/([\p{L}\p{M}]+)/u).map((part, i) => i % 2 ? wordButton('word', part, 'Add to your words') : document.createTextNode(part)));
}

/** What a tap on a word in the sentence does: look it up in Mandarin (ticket C), else add it to the words. */
const tapTitle = () => (item?.lookup ? 'Look up' : 'Add to your words');

/** A Mandarin word tap (ticket C): the word's CC-CEDICT readings and senses in the lookup line, and a Save if it has any (ticket 94). */
async function lookUp(word, nth) {
  const n = ++lookups, mine = item;
  const r = await api(`/api/lookup?word=${encodeURIComponent(word)}`);
  if (n !== lookups || item !== mine) return;   // a later tap, or a new card, wins
  const entries = r.entries?.map(e => `${e.pinyin}: ${e.senses.join('; ')}`).join(' · ');
  el.lookup.replaceChildren(spanish(word), ...pinyin(r.error ? ` couldn't be looked up. ${sentence(r.error)}` : entries ? ` ${sentence(entries)}` : ': not in the dictionary.'),
    ...(entries ? [saveButton(() => api('/api/words/zh', { sentence: mine.sentence.id, word, nth }))] : []));
  el.lookup.hidden = false;
}

async function addWord(word, reading) {
  if (!item) return;
  const say = (...parts) => { el.lookup.replaceChildren(...parts); el.lookup.hidden = false; };
  if (looking) return say('Looking up ', spanish(looking), '… You can add another word when this finishes.');
  looking = word;
  const mine = item;   // the card can change while Claude answers
  const key = word.normalize('NFC').toLowerCase();
  // re-queried each time: after a card change the buttons on the page are new ones
  const same = () => [...document.querySelectorAll('.word, .chip')].filter(b => b.dataset.word.normalize('NFC').toLowerCase() === key && (!reading || b.dataset.reading === reading));
  // aria-disabled, not disabled: disabling the focused button would drop keyboard focus to the page
  const wait = on => same().forEach(b => (on ? b.setAttribute('aria-disabled', 'true') : b.removeAttribute('aria-disabled')));
  wait(true);
  say('Looking up ', spanish(word), '…');
  const r = await api('/api/vocab', { sentence: mine.sentence.id, word, reading });
  looking = null;
  wait(false);
  const fresh = item === mine;   // a new card cleared the status line: leave it clear
  if (!fresh) el.lookup.hidden = true;   // a tap on the new card may have left "you can add another word when this finishes": it has finished
  if (r.error) { if (fresh) say(spanish(word), " wasn't added. ", sentence(r.error)); return; }
  const buttons = same();
  const f = document.activeElement;   // a focused chip goes away: focus moves to its neighbour, else the answer
  const to = f.className === 'chip' && buttons.includes(f) ? (f.nextElementSibling ?? f.previousElementSibling ?? el.answer) : null;
  for (const b of buttons) { if (b.className === 'chip') b.remove(); else b.classList.add('is-added'); }
  to?.focus();
  el.suggest.hidden = !el.chips.children.length;
  if (fresh) say(spanish(r.word), `${r.reading ? ` (${r.reading})` : ''}: ${sentence(r.meaning)} Added to Words.`);
}

async function load(note) {
  setState('busy', 'Loading…');
  const data = await api('/api/review');
  el.review.hidden = false;
  if (data.error) { setState('next', 'Try again'); say('none', data.error); el.answer.focus(); return; }
  item = data.item;
  if (!item) return finish();
  lang = item.lang;
  for (const n of [el.sentence, el.answer]) n.lang = lang;
  el.brand.textContent = item.name;
  el.brand.lang = lang;
  document.title = `Review · ${item.name}`;
  if (item.ruby) {   // Japanese: readings over the kanji, word groups to tap (tickets 19, 22)
    groups(el.before, item.ruby.before);
    groups(el.after, item.ruby.after);
  } else {
    const [before, after = ''] = item.sentence.gap.split('___');
    words(el.before, before);
    words(el.after, after);
  }
  el.faded.hidden = !el.sentence.querySelector('ruby[data-known]');   // the dotted line alone says too little (ticket E design review)
  el.lookup.hidden = true;
  el.chips.replaceChildren(...(item.suggested ?? []).map(w => wordButton('chip', w, 'Add to your words')));
  el.suggest.hidden = !item.suggested?.length;
  el.en.textContent = item.sentence.en;   // the answer box is described by this line
  showSource(item.sentence);
  el.answer.value = '';
  el.answer.readOnly = false;
  el.keys.hidden = lang !== 'es';
  el.answer.setAttribute('aria-label', ANSWER_LABEL);
  el.speak.hidden = true;   // D4: the sentence is heard only once it is answered
  el.speak.removeAttribute('aria-disabled');   // a request still out for the last card doesn't lock this one
  el.spoken.hidden = true;
  hush();
  mark(null);
  el.verdict.hidden = true;
  disarm();
  setState('answer', 'Check');
  showProgress();
  el.answer.focus();
  replay(el.card);
  if (note) say('none', `${note} `);
}

function finish() {
  el.review.hidden = true;
  el.done.hidden = false;
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  el.doneTitle.textContent = finished ? `${plural(finished, 'sentence')} reviewed.` : 'Nothing to review right now.';
  el.doneNote.textContent = finished ? 'Nothing else is due right now.' : 'Sentences come back here when they are due.';
  el.doneBack.focus();
}

async function check() {
  const typed = el.answer.value.trim();
  if (!typed) { say('none', 'Type an answer first.'); return; }
  setState('busy', 'Checking…');
  el.answer.readOnly = true;
  el.flag.disabled = true;
  const r = await api('/api/review/answer', { sentence: item.sentence.id, typed });
  el.flag.disabled = false;
  el.answer.readOnly = false;
  el.answer.focus();

  if (r.error) {
    // The server moved on (finished in another tab, or flagged): the next Enter loads a fresh card.
    if (r.status === 409 && /next card/.test(r.error)) setState('next', 'Next sentence');
    else setState('answer', 'Check');
    return say('none', sentence(r.error));   // differs from the prompt it replaces
  }
  revealReadings(document, tapTitle());   // feedback: every reading shows (ticket 24)
  el.faded.hidden = true;
  if (r.done) {
    item.retry = false;
    showProgress();   // the item is done: drop ", second try" from the bar
    finished++;
    if (r.rating === 'again' && !item.practice) total++;
    el.answer.readOnly = true;
    el.keys.hidden = true;
    el.speak.hidden = false;
    setState('next', 'Next sentence');
    if (r.verdict === 'wrong') {
      const cut = r.correction.indexOf(':');
      mark('wrong');
      return say('wrong', "Not quite. It's ", spanish(r.correction.slice(0, cut).trim()), `: ${sentence(r.correction.slice(cut + 1).trim())}`,
        item.practice ? '' : ' It comes back in a few cards.');
    }
    mark('correct');
    if (r.verdict === 'alternate') return say('correct', `Also right. ${sentence(r.reason)}`);
    const opener = r.rating === 'hard' ? 'Correct on the second try.' : 'Correct.';
    return say('correct', r.reason ? `${opener} ${sentence(r.reason)}` : opener);
  }
  setState('answer', 'Check');
  if (r.verdict === 'wrong') {
    item.retry = true;
    showProgress();
    const accent = lang === 'es' && r.hint === ACCENT_HINT;
    mark(accent ? 'accent' : 'wrong');
    el.answer.select();
    return say(accent ? 'accent' : 'wrong', accent ? 'Almost. Check the accent.' : `Not quite. ${sentence(r.hint)} Try again.`);
  }
  // No verdict: Claude could not judge. Nothing was rated; the answer stays for another try.
  say('none', `${sentence(r.reason)} Your answer is kept; press Enter to try again.`);
}

function act() {
  if (state === 'answer') check();
  else if (state === 'next') load();
}

function insert(ch) {
  const a = el.answer;
  a.focus();
  a.setRangeText(ch, a.selectionStart, a.selectionEnd, 'end');
  a.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flag() {
  if (state === 'busy' || !item) return;
  if (!('armed' in el.flag.dataset)) {
    el.flag.dataset.armed = '';
    el.flag.textContent = 'Press again to flag it for good';
    return;
  }
  const before = { state, label: el.label.textContent };
  setState('busy', before.label);
  el.flag.disabled = true;
  const r = await api('/api/flag', { sentence: item.sentence.id });
  el.flag.disabled = false;
  disarm();
  if (r.error) { setState(before.state, before.label); return say('none', sentence(r.error)); }
  load("Flagged: that sentence won't come back.");
}

/** Ticket 28: the whole sentence in its language, once the card is answered; the browser's voice when no clip can be made. */
async function speak() {
  if (el.speak.hidden || el.speak.getAttribute('aria-disabled') === 'true') return;
  const card = item;   // a reply that comes after Next belongs to a sentence no longer on screen
  hush();
  el.speak.setAttribute('aria-disabled', 'true');   // not `disabled`: that would drop the focus to the page
  const r = await api('/api/speak', { sentence: item.sentence.id });
  if (item === card) el.speak.removeAttribute('aria-disabled');   // never unlock a newer card's request
  const note = text => { el.spoken.textContent = text; el.spoken.hidden = false; };
  const browser = () => {
    if (item !== card) return;
    if (!('speechSynthesis' in window)) return note('No voice is available right now.');
    speechSynthesis.cancel();
    speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(r.text), { lang: r.lang }));
    note("Read by your browser's voice: the site's voice isn't available right now.");
  };
  if (item !== card) return;
  if (r.error) return note(sentence(r.error));
  if (!r.clip) return browser();
  el.spoken.hidden = true;
  const audio = playing = new Audio(`/api/audio/${r.clip}.mp3`);
  return audio.play().catch(() => playing === audio && browser());   // a clip that won't play is read by the browser too (S3); one stopped by hush() is not
}

function press(node) { node.classList.add('is-pressed'); }

el.card.addEventListener('submit', e => { e.preventDefault(); act(); });
el.answer.addEventListener('input', () => { if (state === 'answer') mark(null); });
el.flag.addEventListener('click', flag);
el.speak.addEventListener('click', speak);
for (const key of document.querySelectorAll('.key')) {
  key.setAttribute('aria-keyshortcuts', `Alt+${key.dataset.code.replace(/^(Key|Digit)/, '')}`);
  key.addEventListener('pointerdown', e => e.preventDefault());   // keep focus (and the caret) in the answer
  key.addEventListener('click', () => { if (state === 'answer') insert(key.textContent); });
}
if (/Mac|iPhone|iPad/.test(navigator.platform)) for (const k of document.querySelectorAll('kbd[data-alt]')) k.textContent = '⌥';

// D1.8: actions fire on keydown. Alt+letter types the accented letter; Enter checks or moves on; Esc goes home.
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.isComposing) return;
  if (e.altKey) {
    const ch = lang === 'es' && ACCENTS[e.code];
    if (!ch) return;
    e.preventDefault();   // also stops macOS dead keys (Option+E, Option+N) from starting a composition
    if (e.repeat || state !== 'answer' || el.review.hidden) return;
    document.querySelector(`.key[data-code="${e.code}"]`).classList.add('is-pressed');
    return insert(ch);
  }
  const t = e.target;
  // An IME's keys are never an action, so both checks stay: a key while composing returned above (left to the IME), and
  // Safari sends the Enter that ends a Pinyin or kana composition after compositionend, with isComposing false but
  // keyCode 229 (F9). That Enter only commits the text; in the answer field it must not submit the form natively either.
  if (e.keyCode === 229) { if (e.key === 'Enter' && t === el.answer) e.preventDefault(); return; }
  if (e.repeat) { if (e.key === 'Enter') e.preventDefault(); return; }   // a held Enter must not resubmit the form
  if (e.key === 'Escape') { location.href = '/'; return; }
  if (e.key.toLowerCase() === 's' && state === 'next' && !el.speak.hidden && [el.answer, el.speak, document.body].includes(t)) { e.preventDefault(); press(el.speak); return speak(); }
  if (e.key === 'Enter' && (t === el.answer || t === document.body)) {
    if (!el.done.hidden) { location.href = '/'; return; }
    e.preventDefault();
    press(el.submit);
    return act();
  }
  if ((e.key === 'Enter' || e.key === ' ') && t.classList?.contains('btn')) press(t);
});
document.addEventListener('keyup', () => { for (const n of document.querySelectorAll('.is-pressed')) n.classList.remove('is-pressed'); });

const today = await api('/api/today');
total = today.error ? 0 : today.due + (today.next?.usages ?? 0);
load();
