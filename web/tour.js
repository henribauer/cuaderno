// 20261206 (Henri): Bob's tour of the site, on Today, the first time a language is picked on this device ('bob-tour' in
// localStorage), and again from Settings (/?tour=1). Six short steps; each but the first and last lights up one part of
// Today. Escape or Skip ends it, and it never comes back on its own. Built with createElement only.
import { bob } from '/bob.js';

const KEY = 'bob-tour';

function steps() {
  const uni = document.querySelector('nav[aria-label="Sections"] a[href="/university.html"]:not([hidden])');
  return [
    { say: "¡Hola! I'm Bob. I'll show you around Cuaderno. It takes about a minute." },
    { at: '#switch', say: 'You learn one language at a time. Switch here whenever you like; I remember your pick on this device.' },
    { at: '.buddy', say: "This is me. My leaves grow as you get through today's reviews. My notebook shows your streak, and one rest day a week won't break it. Every word you know for good brings me closer to a new little thing to wear." },
    { at: '#rows .lang:last-of-type', say: "These are today's reviews. Spaced repetition brings each sentence and word back just before you'd forget it, so start here every day. Start today at the top runs them one after another." },
    { at: 'nav[aria-label="Sections"]', say: `Lessons teach new grammar step by step. Stories are short texts at your level. Chat is for practising with a partner. Words keeps every word you save.${uni ? ' University holds your class material.' : ''}` },
    { say: "On every question I'll stand right next to you and cheer when you get it right. Ready? Let's go.", last: true },
  ];
}

export function wanted() {
  if (new URLSearchParams(location.search).has('tour')) return true;
  try { return localStorage.getItem(KEY) !== 'done'; } catch { return false; }   // private mode: never nag
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function button(label, primary) {
  const b = el('button', `btn ${primary ? 'btn--primary' : 'btn--small'}`);
  b.type = 'button';
  b.append(el('span', 'btn__face', label));
  return b;
}

export function start(streak = 0) {
  if (document.querySelector('.tour')) return;
  const list = steps().filter(s => !s.at || document.querySelector(s.at));
  const dim = el('div', 'tour-dim');
  const box = el('section', 'tour');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', "Bob's tour");
  box.setAttribute('aria-describedby', 'tour-say');
  const figure = el('div', 'tour__bob');
  const say = el('p', 'tour__say');
  say.id = 'tour-say';
  say.setAttribute('aria-live', 'polite');
  const count = el('p', 'tour__count');
  const skip = button('Skip'), backB = button('Back'), next = button('Next', true);
  const row = el('div', 'tour__row');
  row.append(skip, backB, next);
  const text = el('div', 'tour__text');
  text.append(say, count, row);
  box.append(figure, text);
  document.body.append(dim, box);
  let i = 0, spot = null;

  const end = () => {
    try { localStorage.setItem(KEY, 'done'); } catch { /* it simply may show again */ }
    spot?.classList.remove('tour-spot');
    dim.remove(); box.remove();
    document.removeEventListener('keydown', keys, true);
    if (new URLSearchParams(location.search).has('tour')) history.replaceState(null, '', location.pathname);
    document.querySelector('#rows .btn--primary')?.focus();
  };
  const show = n => {
    i = n;
    const s = list[i];
    spot?.classList.remove('tour-spot');
    spot = s.at ? document.querySelector(s.at) : null;
    if (spot) {   // the lit part near the top, Bob's box below it
      spot.classList.add('tour-spot');
      scrollTo({ top: Math.max(0, scrollY + spot.getBoundingClientRect().top - 32), behavior: 'instant' });
    } else scrollTo({ top: 0, behavior: 'instant' });
    const svg = bob(i === 0 || s.last ? 'done' : 'going', streak);
    svg.classList.add('bob--cheer');
    figure.replaceChildren(svg);
    say.textContent = s.say;
    count.textContent = `${i + 1} of ${list.length}`;
    backB.hidden = i === 0;
    next.querySelector('.btn__face').textContent = s.last ? "Let's go" : 'Next';
    box.classList.toggle('tour--top', Boolean(spot) && spot.getBoundingClientRect().top > innerHeight / 2);
    next.focus({ preventScroll: true });
  };
  const keys = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
    else if (e.key === 'Enter' && document.activeElement === next) { e.preventDefault(); e.stopPropagation(); next.click(); }
    else if (e.key === 'Enter' || e.key.toLowerCase() === 'l') e.stopPropagation();   // Today's own keys wait until the tour ends
  };
  skip.addEventListener('click', end);
  backB.addEventListener('click', () => show(i - 1));
  next.addEventListener('click', () => (list[i].last ? end() : show(i + 1)));
  dim.addEventListener('click', () => next.focus());
  document.addEventListener('keydown', keys, true);
  show(0);
}
