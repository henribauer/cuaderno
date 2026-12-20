// Reading pile (ticket F, N9): one sentence at a time in which one character is new. Enter shows the English, Enter again marks
// the sentence read and brings the next. Word taps look up CC-CEDICT as in the review. Every text from the server goes in
// through textContent, never as HTML.
import { saveButton, nthWord } from '/ruby.js';

const $ = id => document.getElementById(id);
const el = {
  review: $('review'), progress: $('progress'), card: $('card'), fresh: $('new'), sentence: $('sentence'), faded: $('faded'), en: $('en'),
  lookup: $('lookup'), next: $('next'), label: $('next-label'), source: $('source'), done: $('done'), doneTitle: $('done-title'), doneNote: $('done-note'), doneBack: $('done-back'),
};

let item = null;      // the sentence from GET /api/read
let state = 'read';   // 'read' (English hidden) | 'english' (Enter marks it read) | 'busy'
let finished = 0;     // sentences read in this visit
let lookups = 0;      // only the latest tap's answer shows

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
/** A string's toned pinyin words as <span lang="zh-Latn">, set in Literata: Atkinson has no ǎ ǐ ǒ ǔ ǖ ǘ ǚ ǜ (ticket G). Nodes pass as they are. */
const TONED = /([\p{Script=Latin}'’]*[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ][\p{Script=Latin}'’]*)/u;   // capitals too: CC-CEDICT's names (Ān)
const pinyin = s => (typeof s === 'string' ? s.split(TONED).map((p, i) => (i % 2 ? Object.assign(document.createElement('span'), { textContent: p, lang: 'zh-Latn' }) : p)) : [s]);
function setState(next, label) { state = next; if (label) el.label.textContent = label; }
function say(...parts) { el.lookup.replaceChildren(...parts.flatMap(pinyin)); el.lookup.hidden = false; }

/** A pinyin part: <ruby>字<rt>zì</rt></ruby>, its reading hidden while known (N8); the new character itself in a <mark>, below its pinyin. */
function rubyPart({ t, rt, known, unknown }) {
  if (!rt) return document.createTextNode(t);
  const r = document.createElement('ruby');
  if (known) r.dataset.known = '';
  r.append(unknown ? Object.assign(document.createElement('mark'), { textContent: t }) : t, Object.assign(document.createElement('rt'), { textContent: rt }));
  return r;
}

/** A word: a button whose first tap shows its hidden pinyin and whose later taps look it up (tickets 24, 25 and C, as in the review). */
function wordButton(g) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'word' });
  b.dataset.word = g.word;
  b.append(...g.parts.map(rubyPart));
  const label = () => {
    const hidden = b.querySelector('ruby[data-known]');
    b.setAttribute('aria-label', hidden ? `${g.word}, show the pinyin` : g.word);   // the ruby inside would be read as part of the name
    b.title = hidden ? 'Show the pinyin' : 'Look up';
  };
  label();
  b.addEventListener('pointerdown', e => e.preventDefault());   // a tap keeps the focus on Next, so Enter still goes on
  b.addEventListener('click', () => {
    if (!b.querySelector('ruby[data-known]')) return lookUp(g.word, nthWord(b));
    b.querySelectorAll('ruby[data-known]').forEach(r => r.removeAttribute('data-known'));
    label();
  });
  return b;
}

async function lookUp(word, nth) {
  const n = ++lookups, mine = item;
  // Any Mandarin point serves the lookup: it answers from CC-CEDICT, not from the point.
  const r = await api(`/api/lookup?point=zh%2Fbu-mei&word=${encodeURIComponent(word)}`);
  if (n !== lookups || item !== mine) return;   // a later tap, or the next sentence, wins
  const entries = r.entries?.map(e => `${e.pinyin}: ${e.senses.join('; ')}`).join(' · ');
  say(zh(word), r.error ? ` couldn't be looked up. ${sentence(r.error)}` : entries ? ` ${sentence(entries)}` : ': not in the dictionary.',
    ...(entries ? [saveButton(() => api('/api/words/zh', { sentence: mine.id, word, nth, pile: true }))] : []));   // ticket 94
}

function showSource({ source, licence }) {
  let where = source;
  try {
    const url = new URL(source);
    if (url.protocol === 'https:') where = Object.assign(document.createElement('a'), { href: url.href, textContent: url.hostname.replace(/^www\./, '') });
  } catch { /* not a URL: show it as text */ }
  el.source.replaceChildren(...(where ? ['Sentence from ', where, licence ? `, ${licence}.` : '.'] : []));
}

async function load() {
  setState('busy', 'Loading…');
  const data = await api('/api/read');
  if (data.error) return finish(data.error);
  item = data.item;
  if (!item) return finish();
  el.review.hidden = false;
  el.progress.textContent = `Sentence ${finished + 1} of ${finished + data.count}`;
  el.fresh.replaceChildren('New character: ', zh(item.unknown));
  el.sentence.replaceChildren(...item.groups.map(g => (g.word ? wordButton(g) : g.parts.map(rubyPart))).flat());
  el.faded.hidden = !item.groups.some(g => g.parts.some(p => p.known));
  el.en.textContent = sentence(item.en);
  el.en.hidden = true;
  el.lookup.hidden = true;
  showSource(item);
  setState('read', 'Show the English');
  el.next.focus();
  replay(el.card);
}

function finish(error) {
  el.review.hidden = true;
  el.done.hidden = false;
  el.doneTitle.textContent = error ? 'The reading pile isn’t here.' : finished ? `${finished} sentence${finished === 1 ? '' : 's'} read.` : 'Nothing to read yet.';
  el.doneNote.textContent = error ? sentence(error)
    : finished ? 'That is the whole pile for now. More sentences join as characters settle in the deck.'
    : 'A sentence joins the pile once you know all its characters but one, each held for 21 days in the character deck.';
  el.doneBack.focus();
}

async function act() {
  if (state === 'read') {
    el.en.hidden = false;
    setState('english', 'Next sentence');
    return;
  }
  if (state !== 'english') return;
  setState('busy');
  const r = await api('/api/read', { sentence: item.id });
  if (r.error && r.status !== 404) { setState('english'); return say(sentence(r.error)); }   // 404: the pool changed; load the next one
  finished += r.error ? 0 : 1;
  load();
}

el.next.addEventListener('click', act);

// Actions fire on keydown where the page owns the key; a focused button's own Enter clicks it natively.
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.keyCode === 229) return;
  if (e.repeat) { if (e.key === 'Enter') e.preventDefault(); return; }
  if (e.key === 'Escape') { location.href = '/chars.html'; return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('btn')) { e.target.classList.add('is-pressed'); return; }
  if (e.key === 'Enter' && e.target === document.body) {
    e.preventDefault();
    if (!el.done.hidden) { location.href = '/chars.html'; return; }
    el.next.classList.add('is-pressed');
    act();
  }
});
document.addEventListener('keyup', () => { for (const n of document.querySelectorAll('.is-pressed')) n.classList.remove('is-pressed'); });

load();
