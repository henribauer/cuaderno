import { TITLES } from '/uses.js';
import { bob, mood, remember, nextItem } from '/bob.js';
import * as RUN from '/run.js';   // 20261208: one Start that runs the day's recalls one after another
const $ = id => document.getElementById(id);

const h = new Date().getHours();
$('greeting').textContent = h < 12 ? 'Buenos días.' : h < 20 ? 'Buenas tardes.' : 'Buenas noches.';
$('date').textContent = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function btn(cls, href, label, key) {
  const a = el('a', cls);
  a.href = href;
  const face = el('span', 'btn__face', label + ' ');
  if (key) {
    const kbd = el('kbd', '', key);
    kbd.setAttribute('aria-hidden', 'true');
    a.setAttribute('aria-keyshortcuts', key);
    face.append(kbd);
  }
  a.append(face);
  return a;
}

// 20261206 (Henri): Today shows one language at a time, picked on the first visit and kept on this device ('lang' in
// localStorage, which auth.js also reads for the menu). Each language is a short list: one tile per recall, words and grammar
// apart, University's two first and on their own. One primary button: the first tile with something to do.
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const KEY = 'lang';

/** One recall: a count and a Start button, or a quiet line: "Done for today." only once it was begun (20261208: honest
 * empty states); `empty` is then `{note, link?: {href, text}}`, what to do first. */
function recall({ label, n, unit, href, note, empty }) {
  const tile = el('section', 'tile tile--recall');
  tile.append(el('h3', 'label', label));
  if (n > 0) {
    const count = el('p', 'count', `${n} `);
    count.append(el('small', '', `${plural(n, unit).replace(/^\d+ /, '')} today`));
    const a = btn('btn', href, 'Start');
    a.dataset.start = '';
    a.dataset.step = label;
    tile.append(count, a);
  } else if (empty) {
    tile.classList.add('tile--done', 'tile--empty');
    const p = el('p', '', empty.note);
    if (empty.link) {
      const a = el('a', '', empty.link.text);
      a.href = empty.link.href;
      p.append(' ', a);
    }
    tile.append(p);
  } else {
    tile.classList.add('tile--done');
    tile.append(el('p', '', note ?? 'Done for today.'));
  }
  return tile;
}

function block(title, lang, tiles) {
  const sec = el('section', 'lang');
  const head = el('h2', 'lang__h', title);
  if (lang) head.lang = lang;
  const grid = el('div', 'grid');
  grid.append(...tiles);
  sec.append(head, grid);
  return sec;
}

/** The language's own grammar: Today's session where the language has practice lessons, else its one point's review. */
function grammar(r) {
  const { practice: p, lang } = r;
  if (p) return recall({ label: 'Grammar', n: p.due + p.new, unit: 'sentence', href: `/practice.html?mode=today${lang === 'es' ? '' : `&lang=${lang}`}`, note: p.next ? 'Done for today. The next lesson is below.' : undefined,
    empty: p.started === false && { note: p.next ? 'Not started yet. Your first lesson is below.' : 'No practice lessons yet.' } });
  if (!r.sentences) return recall({ label: 'Grammar', n: 0, empty: { note: 'No exercises yet.', link: r.lesson && { href: r.lesson, text: 'Read the grammar note' } } });
  return recall({ label: 'Grammar', n: r.due || (r.next ? r.next.usages : 0), unit: r.due ? 'sentence' : 'new use', href: `/review.html?point=${encodeURIComponent(r.point)}` });
}

/** The next lesson as one quiet line under the tiles. */
function nextLine(r) {
  const line = el('p', 'next');
  const n = r.practice?.next;
  if (n) {
    const title = el('span', 'next__title', n.title.replace(/^\d+\s+/, ''));
    title.lang = r.lang;
    const a = el('a', '', 'Start lesson');
    a.href = `/practice.html?lesson=${n.lesson}&mode=first&from=today`;
    a.id = 'lesson';
    line.append('Next lesson: ', title, ' · ', a);
  } else if (!r.practice && r.lesson) {
    const a = el('a', '', 'Read the lesson');
    a.href = r.lesson;
    a.id = 'lesson';
    const title = el('span', 'next__title', TITLES[r.point] ?? r.name);
    title.lang = r.lang;
    line.append('Your lesson: ', title, ' · ', a);
  } else return null;
  return line;
}

function day(r, mastery) {
  const out = [];
  const u = r.university;
  if (u) out.push(block('University', null, [
    recall({ label: 'Class words', n: u.due, unit: 'word', href: '/words.html?lang=es&line=all', empty: u.cards === 0 && { note: 'No class words yet.', link: { href: '/import.html', text: 'Import your slides' } } }),
    recall({ label: 'Class grammar', n: u.uses ?? 0, unit: 'use', href: '/practice.html?uni=all' }),
  ]));
  const someWords = (mastery?.words?.[r.lang] ?? 0) + (mastery?.learning?.[r.lang] ?? 0) > 0;
  const tiles = [grammar(r), recall({ label: 'Words', n: r.words?.due ?? 0, unit: 'word', href: `/words.html?lang=${r.lang}`,
    empty: mastery && !someWords && { note: 'No words yet. They come from your lessons, or', link: { href: '/words.html?add=1', text: 'add one you picked up' } } })];
  if (r.chars) tiles.push(recall({ label: 'Characters', n: r.chars.due, unit: 'character', href: '/chars.html?review=1' }));
  out.push(block(r.name, r.lang, tiles));
  const next = nextLine(r);
  if (next) out.push(next);
  // 20261208 (Henri, design review): one Start runs every recall with something to do, in the order shown; each tile still
  // starts its own. The run (web/run.js) turns each done screen's Back into "Next: …".
  const steps = out.flatMap(s => [...s.querySelectorAll('[data-start]')]).map(a => ({ label: a.dataset.step, href: a.getAttribute('href') }));
  if (steps.length) out.unshift(startAll(steps));
  return out;
}

/** The day's one primary button over the tiles: "Start today", and the steps it runs. */
function startAll(steps) {
  const box = el('section', 'start');
  box.setAttribute('aria-label', 'Start today');
  const a = btn('btn btn--primary btn--start', steps[0].href, steps.length > 1 ? 'Start today' : `Start: ${steps[0].label}`, 'Enter');
  a.id = 'start';
  a.addEventListener('click', e => { e.preventDefault(); RUN.start(steps); });
  box.append(a);
  if (steps.length > 1) box.append(el('p', 'start__steps', steps.map(s => s.label).join(' → ')));
  return box;
}

/** What the shown language still holds today: the same counts as its tiles. */
function left(r) {
  const p = r.practice, u = r.university;
  const grammarLeft = p ? p.due + p.new : r.sentences ? (r.due || (r.next ? r.next.usages : 0)) : 0;
  return grammarLeft + (r.words?.due ?? 0) + (r.chars?.due ?? 0) + (u ? u.due + (u.uses ?? 0) : 0);
}

/** Bob and one line on the day (goal-gradient: his leaves grow as it gets done), and the streak with its weekly rest day.
 * 20261208: with a daily goal (Settings), the day is the goal's: answers in every language count, so Bob says the same
 * whichever language is shown; without one, the day is what this language still holds, as before. */
function buddy(b, r) {
  const n = left(r);
  const m = b.goal ? (b.met ? 'done' : b.done ? 'going' : 'sleep') : mood(b.done, n);
  remember(m);
  const box = el('section', 'buddy');
  box.setAttribute('aria-label', 'Bob');
  const say = b.goal
    ? (b.met ? `Today's goal is met.${n ? ` ${n} more here if you like.` : ''}` : m === 'sleep' ? `Bob is asleep. ${b.goal} answers today wake him for good.` : `${b.done} of ${b.goal} answers today. ${b.goal - b.done} to go.`)
    : m === 'sleep' ? 'Bob is asleep. Your first review wakes him.'
    : m === 'going' ? `${plural(b.done, 'review')} done today. ${n} to go.`
    : b.done ? 'All done for today.' : 'Nothing due today.';
  const streak = b.streak === 0 ? `No streak yet. ${b.goal ? 'Meeting today\'s goal' : 'One review today'} starts it.`
    : `Streak: ${plural(b.streak, 'day')} · this week's rest day is ${b.restLeft ? 'still free' : 'used'}`;
  const text = el('div');
  text.append(el('p', 'buddy__say', say), el('p', 'buddy__streak', streak));
  if (b.cue) text.append(el('p', 'buddy__streak buddy__cue', `Your cue: ${b.cue}`));
  const ma = b.mastery;
  if (ma) {   // 20261206: words held for good, this language; Bob's next item is the goal-gradient for mastery
    const n = ma.words?.[r.lang] ?? 0, learning = ma.learning?.[r.lang] ?? 0, next = nextItem(ma.total);
    // 20261208: progress from day 1: the words on their way count too, not only those held for good
    let line = `${learning} learning · ${n} known`;
    if (r.lang === 'zh' && ma.chars) line += ` · ${plural(ma.chars, 'character')}`;
    line += next ? ` · ${next.more} more known and Bob gets ${next.name}` : ' · Bob has everything';
    text.append(el('p', 'buddy__streak buddy__known', line));
  }
  if (!b.goal) {
    const p = el('p', 'buddy__streak');
    const a = el('a', '', 'Set a daily goal');
    a.href = '/settings.html#study';
    p.append(a);
    text.append(p);
  }
  box.append(bob(m, b.streak, m, ma?.total ?? 0), text);
  return box;
}

/** The language switch: always there once a language is picked; before that, the question itself. */
function switcher(rows, current, pick) {
  const bar = el('nav', 'switch');
  bar.setAttribute('aria-label', 'Language');
  for (const r of rows) {
    const b = el('button', 'btn btn--small');
    b.type = 'button';
    b.lang = r.lang;
    b.setAttribute('aria-pressed', String(r.lang === current));
    b.append(el('span', 'btn__face', r.name));
    b.addEventListener('click', () => pick(r.lang));
    bar.append(b);
  }
  return bar;
}

function render(home) {
  const rows = home.rows;
  let stored = null;
  try { stored = localStorage.getItem(KEY); } catch { /* private mode: ask each time */ }
  const show = lang => {
    try { localStorage.setItem(KEY, lang); } catch { /* still shows it */ }
    document.dispatchEvent(new CustomEvent('lang-change'));
    render(home);
    $('start')?.focus();
  };
  const r = rows.find(x => x.lang === stored);
  if (!r) {
    const ask = el('section', 'pick');
    ask.append(el('h2', 'lang__h', 'Which language today?'), el('p', '', 'You can change it at the top any time.'), switcher(rows, null, show));
    $('switch').replaceChildren();
    $('rows').replaceChildren(ask);
    return;
  }
  $('switch').replaceChildren(switcher(rows, r.lang, show));
  $('rows').replaceChildren(...(home.bob ? [buddy(home.bob, r)] : []), ...day(r, home.bob?.mastery));
  if (home.bob) import('/tour.js').then(t => { if (t.wanted()) t.start(home.bob.streak); }).catch(() => { /* Today works without the tour */ });   // 20261206: Bob's first-visit tour
}

try {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;   // Bob's day is the learner's own, not the server's
  const res = await fetch(`/api/home${tz ? `?tz=${encodeURIComponent(tz)}` : ''}`);
  if (!res.ok) throw new Error(res.status);
  render(await res.json());
} catch {
  $('rows').replaceChildren(el('p', '', 'Could not load today. Reload the page.'));
}
($('start') ?? $('lesson'))?.focus();

// Keys: the link follows natively on Enter; L opens the lesson. .is-pressed only shows the press.
const pressed = new Set();
document.addEventListener('keyup', () => { for (const b of pressed) b.classList.remove('is-pressed'); pressed.clear(); });
document.addEventListener('keydown', e => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches('input, textarea, select')) return;
  if (e.key === 'Enter' && e.target.closest('a, button')) {   // any focused link follows itself, and only itself
    if (e.target.matches('a.btn')) { e.target.classList.add('is-pressed'); pressed.add(e.target); }
    return;
  }
  if (e.key.toLowerCase() === 'l') { const a = $('lesson'); if (a) { a.classList.add('is-pressed'); pressed.add(a); a.click(); } }
  else if (e.key === 'Enter') { const a = document.querySelector('.btn--primary'); if (a) { a.classList.add('is-pressed'); pressed.add(a); a.click(); } }
});
