// Lessons tab (tickets 30, 97): per language how many lessons are done, the next one and a folded list per chapter.
// Everything from the server goes in through textContent.
const $ = id => document.getElementById(id);
const NAMES = { es: 'Español', ja: '日本語', zh: '中文' };
const SOURCES = {
  es: 'Your notes on Bradley & Mackenzie, Spanish: An Essential Grammar',
  ja: "Your notes on Tae Kim's Japanese Grammar Guide (CC BY-NC-SA 3.0)",
  zh: 'Your notes following the Chinese Grammar Wiki (AllSet Learning, CC BY-NC-SA 3.0)',
};
const CJK = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]+/g;
const STATUS = { 'not-started': 'Not started', started: 'Started', done: 'Done' };

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function link(cls, href, text, label) {
  const a = el('a', cls, text);
  a.href = href;
  if (label) a.setAttribute('aria-label', label);
  return a;
}
const num = slug => Number(/^\d+/.exec(slug)?.[0]);
const practiceUrl = (lang, slug) => `/practice.html?lesson=${lang}/${num(slug)}&mode=first`;   // the server makes it free once the lesson is started

// A ja or zh title is English with Han/kana in it: only those runs get lang="ja" / "zh".
function title(lang, text, into) {
  if (lang === 'es') return into.append(text);
  let at = 0;
  for (const m of text.matchAll(CJK)) {
    into.append(text.slice(at, m.index));
    into.append(Object.assign(el('span', '', m[0]), { lang }));
    at = m.index + m[0].length;
  }
  into.append(text.slice(at));
}

function bar(done, total) {
  const b = el('div', 'bar');
  b.setAttribute('aria-hidden', 'true');
  if (done) { const seg = el('span', 'bar__done'); seg.style.flexGrow = done; b.append(seg); }
  if (total > done) { const seg = el('span', 'bar__rest'); seg.style.flexGrow = total - done; b.append(seg); }
  return b;
}

/** A lesson's state: a status word and, once reviewed, Strong or Learning. Lessons without practice have neither. */
function state(l) {
  const s = el('span', 'chapter__state');
  s.append(el('span', `pill pill--${l.status}`, STATUS[l.status]));
  if (l.tag) s.append(el('span', 'pill', l.tag === 'Learning' ? 'Still learning' : l.tag));   // beside Done, a bare "Learning" reads as a contradiction
  return s;
}

function practiseLink(lang, l) {
  return link('chapter__practice', practiceUrl(lang, l.slug), 'Practise', `Practise: ${l.title}`);
}

function lessonRow(lang, l) {
  const li = el('li', l.status ? 'chapter__row' : '');
  const a = link('', `/grammar/${lang}/guide/${l.slug}`);
  title(lang, l.title, a);
  li.append(a);
  if (l.status) li.append(state(l), practiseLink(lang, l));
  return li;
}

function chapterBlock(lang, ch) {
  const t = el('span', 'chapter__t');
  title(lang, ch.title, t);
  const count = ch.total ? `${ch.done} of ${ch.total} done` : null;
  if (ch.lessons.length === 1) {   // one lesson is a row with its Read and Practise, not a fold (design review 60)
    const [l] = ch.lessons;
    const row = el('div', 'chapter chapter--one');
    const a = link('chapter__read', `/grammar/${lang}/guide/${l.slug}`, null, `${ch.title}: ${l.title}`);   // its two spans read as one run-on name (design review 123)
    const n = el('span', 'chapter__n');
    title(lang, l.title, n);
    a.append(t, n);
    row.append(a);
    if (l.status) row.append(state(l), practiseLink(lang, l));
    return row;
  }
  const d = el('details', 'chapter');
  d.dataset.key = `${lang}/${ch.title}`;
  const body = el('span', 'chapter__body');
  body.append(t, el('span', 'chapter__n', count ? `${ch.lessons.length} lessons · ${count}` : `${ch.lessons.length} lessons`));
  if (ch.total) body.append(bar(ch.done, ch.total));
  const sum = el('summary');
  sum.append(body);
  const ol = el('ol', 'chapter__list');
  ol.setAttribute('role', 'list');   // Safari's VoiceOver drops the list without its markers
  for (const l of ch.lessons) ol.append(lessonRow(lang, l));
  d.append(sum, ol);
  return d;
}

function nextBlock(lang, next, primary) {
  const box = el('div', 'next');
  const k = el('h3', 'next__k', 'Next lesson');
  if (next.chapter && lang !== 'zh') { k.append(' · '); title(lang, next.chapter, k); }   // its level: "Next lesson · A1 — Basics" (ticket 123); Mandarin's box stays as it was
  box.append(k);
  const t = el('p', 'next__t');
  title(lang, next.title, t);
  box.append(t);
  const read = link('btn', `/grammar/${lang}/guide/${next.slug}`, null, `Read: ${next.title}`);
  read.append(el('span', 'btn__face', 'Read'));
  const go = link(primary ? 'btn btn--primary' : 'btn', `/practice.html?lesson=${next.lesson}&mode=first`, null, `Start lesson: ${next.title}`);
  go.append(el('span', 'btn__face', 'Start lesson'));
  box.append(read, go);
  return box;
}

function render(guides, overview) {
  const rows = [];
  let primary = true;   // one primary on a screen: the first language's next lesson
  for (const lang of Object.keys(NAMES)) {
    const sec = el('section', 'lang');
    sec.setAttribute('aria-labelledby', `lang-${lang}`);
    const h = el('h2', 'lang__h', NAMES[lang]);
    h.id = `lang-${lang}`;
    h.lang = lang;
    sec.append(h);
    const o = overview[lang];
    if (o?.total) {
      sec.append(el('p', 'lang__sum', `${o.done} of ${o.total} lessons done`));
      if (o.next) { sec.append(nextBlock(lang, o.next, primary)); primary = false; }
    } else sec.append(el('p', 'lang__sum', o?.broken ? "The practice files can't be read right now. For now, read the guide." : 'Practice for these lessons is coming. For now, read the guide.'));
    const guide = guides[lang];
    if (guide) {
      const g = el('section', 'guide');
      g.append(el('h3', 'guide__h', 'Grammar guide'));
      const src = el('p', 'guide__src', `${SOURCES[lang]} `);
      const more = el('span', 'guide__more', '· ');   // the dot wraps with the link, never alone at a line's end (design review 63)
      more.append(link('', `/grammar/${lang}/guide/${guide.index}`, 'Index and sources'));
      src.append(more);
      const tile = el('div', 'chapters');
      tile.append(...(o?.chapters ?? guide.chapters).map(ch => chapterBlock(lang, ch)));
      g.append(src, tile);
      sec.append(g);
    }
    rows.push(sec);
  }
  $('rows').replaceChildren(...rows);
}

// Back from a lesson brings the tab back with the same folds open and the same scroll (design review 60). A fresh visit
// starts folded. Session storage only, and the page works without it.
const VIEW = 'lessons-view';
addEventListener('pagehide', () => {
  try { sessionStorage.setItem(VIEW, JSON.stringify({ open: [...document.querySelectorAll('details[open]')].map(d => d.dataset.key), y: scrollY })); } catch {}
});
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });   // the browser's Back from a lesson: its state has moved
function restore() {
  if (!['back_forward', 'reload'].includes(performance.getEntriesByType('navigation')[0]?.type)) return;
  let view = null;
  try { view = JSON.parse(sessionStorage.getItem(VIEW)); } catch {}
  if (!view) return;
  for (const d of document.querySelectorAll('details')) if (view.open?.includes(d.dataset.key)) d.open = true;
  scrollTo(0, Number(view.y) || 0);
}

try {
  const res = await fetch('/api/lessons');
  if (!res.ok) throw new Error('load');
  const { guides, overview } = await res.json();
  render(guides, overview);
  restore();
} catch {
  $('rows').replaceChildren(el('p', '', 'Could not load the lessons. Reload the page.'));
}
