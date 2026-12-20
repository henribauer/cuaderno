// Faded readings and ruby parts, shared by the review page and the practice page (tickets 24, 25, 86).
/** Shows a faded ruby's reading and drops its button semantics (ticket 24). */
export const unfade = r => { for (const a of ['data-known', 'tabindex', 'title', 'role', 'aria-label']) r.removeAttribute(a); };
/** Shows every faded reading under `root` and resets the labels of word buttons that carried them (ticket 25). `title` is the tap's title. */
export function revealReadings(root, title) {
  const buttons = new Set([...root.querySelectorAll('ruby[data-known]')].map(r => r.closest('button.word')).filter(Boolean));
  root.querySelectorAll('ruby[data-known]').forEach(unfade);
  for (const b of buttons) { b.setAttribute('aria-label', b.dataset.word); b.title = title; }
}
/** A sentence part: with a reading it becomes <ruby>t<rt>rt</rt></ruby>, without one plain text. Text only, never HTML. `rtLang` goes on the <rt>. */
export function rubyPart({ t, rt, known }, inWord, rtLang) {
  if (!rt) return document.createTextNode(t);
  const r = document.createElement('ruby');
  if (known) {   // a known word's reading is hidden until a tap, Enter or Space (ticket 24); the feedback shows all
    r.dataset.known = '';
    if (inWord) return rubyOf(r, t, rt, rtLang);   // the word button carries the toggle: nothing interactive inside a button (ticket 25)
    r.tabIndex = 0;
    r.title = 'Show the reading';
    r.setAttribute('role', 'button');
    r.setAttribute('aria-label', `${t}, show the reading`);
    const show = e => { if (!r.hasAttribute('data-known')) return; e.stopPropagation(); e.preventDefault(); unfade(r); };   // stopPropagation only while faded: inside a word button, that tap must not add the word, later ones must
    r.addEventListener('click', show);
    r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') show(e); });
  }
  return rubyOf(r, t, rt, rtLang);
}
/** Ticket 94: which of its like a tapped word button is, in page order: a word can stand twice with two readings (还). */
export const nthWord = b => [...document.querySelectorAll('button.word')].filter(x => x.dataset.word === b.dataset.word).indexOf(b);
/** Ticket 94: the Save on a Mandarin lookup line. It gives way to what `post` answers; a later tap has redrawn the line by then, and nothing shows. pointerdown keeps the caret in the answer. */
export function saveButton(post) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn--small lookup__save' });
  b.append(Object.assign(document.createElement('span'), { className: 'btn__face', textContent: 'Save' }));
  b.addEventListener('pointerdown', e => e.preventDefault());
  b.addEventListener('click', async () => {
    if (b.hasAttribute('aria-disabled')) return;
    b.setAttribute('aria-disabled', 'true');
    const r = await post();
    const reading = Object.assign(document.createElement('span'), { textContent: r.reading, lang: 'zh-Latn' });   // a word can have several: say which
    b.replaceWith(...(r.error ? [` Not saved. ${r.error}`] : [r.saved ? ' Added to Words as ' : ' Already saved as ', reading, '.']));
  });
  return b;
}
export function rubyOf(r, t, rt, rtLang) {
  const n = Object.assign(document.createElement('rt'), { textContent: rt });
  if (rtLang) n.lang = rtLang;
  r.append(document.createTextNode(t), n);
  return r;
}
