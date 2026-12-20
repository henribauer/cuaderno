// Bob on Today (20261206, Henri picked "A, Flat Bob"): the companion from Henri's own Mac app, redrawn flat in the tokens.
// His leaves grow with the day (goal-gradient): a bud before the first review, one leaf on the way, two when the day is done.
// He moves (Henri, 20261206, an exception in DESIGN.md): breathes, blinks, sways his leaves, a z floats up while he sleeps,
// one hop when the day is done; transform and opacity only, all off under prefers-reduced-motion. Colours come from classes
// in home.css, never attributes,
// and every shape is built with createElementNS (no HTML strings on Today).
const NS = 'http://www.w3.org/2000/svg';

const path = (cls, d) => ['path', { class: cls, d }];
const LEAF_L = [path('bob__leaf', 'M50 24 C44 10 30 8 22 12 C26 22 38 28 50 24 Z'), path('bob__vein', 'M48 23 C40 18 33 16 27 14')];
const LEAF_R = [path('bob__leaf', 'M50 24 C56 10 70 8 78 12 C74 22 62 28 50 24 Z'), path('bob__vein', 'M52 23 C60 18 67 16 73 14')];
const TOP = {
  sleep: [path('bob__leaf', 'M50 30 C46 24 47 19 50 16 C53 19 54 24 50 30 Z')],
  going: LEAF_R,
  done: [...LEAF_L, ...LEAF_R],
};
const FACE = {
  sleep: [path('bob__line', 'M41 55 q4 4 8 0 M57 55 q4 4 8 0'), ['circle', { class: 'bob__ink', cx: 53, cy: 62, r: 1.8 }]],
  going: [['g', { class: 'bob__eyes' }, [['circle', { class: 'bob__ink', cx: 45, cy: 55, r: 3.6 }], ['circle', { class: 'bob__ink', cx: 61, cy: 55, r: 3.6 }]]],
    path('bob__line', 'M49 61 q4 4 8 0')],
  done: [path('bob__line', 'M41 57 q4 -6 8 0 M57 57 q4 -6 8 0'), path('bob__ink bob__mouth', 'M48 61 q5 6 10 0 Z')],
};

/** Bob grows with mastery (20261206, Henri): one small item per milestone of words and characters known for good
 * (`mastery.total` from the server). Never taken away: known cards stay known unless forgotten, and then he only waits. */
export const ITEMS = [
  { at: 10, name: 'a flower' }, { at: 25, name: 'a pencil' }, { at: 50, name: 'headphones' },
  { at: 100, name: 'glasses' }, { at: 250, name: 'a gold star' },
];
/** The next item and how many more known words it takes, or null once he has them all. */
export function nextItem(total) {
  const n = ITEMS.find(i => total < i.at);
  return n ? { ...n, more: n.at - total } : null;
}
const DRAW = {
  'a flower': [['g', { class: 'bob__item' }, [
    ...[[22, 35], [27, 38], [25, 44], [19, 44], [17, 38]].map(([cx, cy]) => ['circle', { class: 'bob__petal', cx, cy, r: 3.6 }]),
    ['circle', { class: 'bob__pistil', cx: 22, cy: 40, r: 2.6 }]]]],
  'a pencil': [['g', { class: 'bob__item', transform: 'rotate(40 86 34)' }, [
    ['rect', { class: 'bob__pencil', x: 82, y: 18, width: 8, height: 26, rx: 1 }],
    path('bob__tip', 'M82 44 L86 52 L90 44 Z')]]],
  headphones: [path('bob__band', 'M12 62 C9 16 91 16 88 62'), path('bob__band bob__band--in', 'M12 62 C9 16 91 16 88 62'),
    ['rect', { class: 'bob__cup', x: 7, y: 56, width: 11, height: 18, rx: 4 }], ['rect', { class: 'bob__cup', x: 82, y: 56, width: 11, height: 18, rx: 4 }]],
  glasses: [path('bob__specs', 'M39 55 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 M55 55 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 M51 54 q2 -2 4 0')],
  'a gold star': [path('bob__star', 'M64 76 l2.4 4.9 5.4 .8 -3.9 3.8 .9 5.4 -4.8 -2.6 -4.8 2.6 .9 -5.4 -3.9 -3.8 5.4 -.8 Z')],
};

function make([tag, attrs, text]) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (Array.isArray(text)) e.append(...text.map(make));
  else if (text != null) e.textContent = text;
  return e;
}

/** Bob's mood from the day: nothing left is done (also on a day with nothing due), nothing done yet is asleep. */
export function mood(done, left) {
  return left === 0 ? 'done' : done === 0 ? 'sleep' : 'going';
}

/** An <svg> of Bob in `m` (sleep | going | done) holding a notebook with `streak` on it; `face` may differ for a moment (a reaction);
 * `total` known words unlock his items. Decorative. */
export function bob(m, streak, face = m, total = 0) {
  const n = String(streak);
  const has = name => ITEMS.some(i => i.name === name && total >= i.at);
  const items = name => (has(name) ? DRAW[name] : []);
  const zz = m === 'sleep' ? [['text', { class: 'bob__z', x: 78, y: 36, 'font-size': 13 }, 'z'], ['text', { class: 'bob__z bob__z--2', x: 86, y: 26, 'font-size': 9 }, 'z']] : [];
  return make(['svg', { viewBox: '0 0 100 112', class: `bob bob--${m}`, 'aria-hidden': 'true' }, [['g', { class: 'bob__all' }, [
    path('bob__line', 'M50 32 V22'), ['g', { class: 'bob__top' }, TOP[m]],
    path('bob__body', 'M50 30 C74 30 88 52 88 76 C88 98 72 108 50 108 C28 108 12 98 12 76 C12 52 26 30 50 30 Z'),
    ...items('headphones'),
    path('bob__face', 'M28 62 C27 46 38 37 53 37 C68 37 79 46 78 60 C77 72 68 77 53 77 C38 77 29 72 28 62 Z'),
    ['ellipse', { class: 'bob__blush', cx: 37, cy: 62, rx: 5, ry: 3 }], ['ellipse', { class: 'bob__blush', cx: 69, cy: 62, rx: 5, ry: 3 }],
    ...FACE[face], ...items('glasses'), ...items('a flower'), ...items('a pencil'),
    ['g', { transform: 'rotate(-4 50 92)' }, [
      ['rect', { class: 'bob__book', x: 31, y: 80, width: 38, height: 25, rx: 2 }], path('bob__rule', 'M31 86 H69'),
      ['text', { class: 'bob__n', x: 50, y: 101, 'font-size': n.length > 2 ? 11 : 14 }, n],
    ]],
    ['circle', { class: 'bob__paw', cx: 29, cy: 92, r: 6 }], ['circle', { class: 'bob__paw', cx: 71, cy: 90, r: 6 }], ...items('a gold star'),
  ]], ...zz]]);
}

/** Today knows whether the day is done; the other pages only know what was done. Today leaves its mood for them, for today. */
const today = () => new Date().toLocaleDateString('en-CA');
export function remember(m) {
  try { localStorage.setItem('bob', JSON.stringify({ day: today(), mood: m })); } catch { /* private mode: the header guesses */ }
}
export function recalled() {
  try { const b = JSON.parse(localStorage.getItem('bob')); return b?.day === today() ? b.mood : null; } catch { return null; }
}
