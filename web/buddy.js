// 20261206 (Henri: "he companions you through the whole site"): Bob, small, at the start of every page's header but Today's
// (Today shows him big) and the grammar pages' (reading pages carry no script and no motion). While you answer questions
// (practice, review, characters, the Words tab's review) he leaves the header and stands big beside the card: in the
// margin on a wide screen, in the bar above the card on a phone (bob.css). He reacts to answers: a hop for
// a right one, a wobble for a wrong one, read from the verdict tile's data-verdict (practice, review, characters) and from the
// Words tab's ratings. After any saved answer he asks /api/bob again, so the first review of the day wakes him.
import { bob, recalled } from '/bob.js';

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const url = `/api/bob${tz ? `?tz=${encodeURIComponent(tz)}` : ''}`;
let state = null, timer = 0;
const slots = [];

// 20261208: with a daily goal, his mood is the goal's, the same on every page and in every language; without one, Today's.
const moodOf = s => (s.goal ? (s.met ? 'done' : s.done ? 'going' : 'sleep') : recalled() === 'done' ? 'done' : s.done ? 'going' : 'sleep');

function draw(face) {
  if (!state) return [];
  const m = moodOf(state);
  return slots.map(slot => {
    const svg = bob(m, state.streak, face ?? m, state.mastery?.total ?? 0);
    slot.replaceChildren(svg);
    slot.title = state.streak ? `Bob · streak ${state.streak} day${state.streak === 1 ? '' : 's'}` : 'Bob';
    return svg;
  });
}

/** A one-off reaction: a hop with happy eyes, or a wobble. The class comes off when it ends, so his idle motion resumes. */
function react(kind) {
  if (!state) return;
  if (!state.done) state = { ...state, done: 1 };   // 20261208: the first answer wakes him at once; /api/bob confirms it a moment later
  for (const svg of draw(kind === 'cheer' ? 'done' : undefined)) svg.classList.add(`bob--${kind}`);
  setTimeout(() => draw(), 1200);
}

async function refresh() {
  try { const res = await fetch(url); if (res.ok) { state = await res.json(); draw(); } } catch { /* Bob just stays as he is */ }
}

function mount() {
  if (location.pathname === '/' || location.pathname === '/index.html' || location.pathname.startsWith('/login')) return;
  const top = document.querySelector('header.top');
  if (!top) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = '/bob.css';
  document.head.append(link);
  const slot = document.createElement('a');
  slots.push(slot);
  slot.className = 'buddy-mini';
  slot.href = '/';
  slot.lang = 'en';
  slot.setAttribute('aria-label', 'Bob: back to Today');
  (top.firstElementChild ?? top).prepend(slot);
  // Beside the questions: the bar above the card, which bob.css moves into the margin on a wide screen.
  const bar = document.querySelector('section.review .review__bar, #session > .bar');
  if (bar) {
    const coach = document.createElement('div');
    coach.className = 'coach';
    coach.setAttribute('aria-hidden', 'true');
    slots.push(coach);
    bar.append(coach);
  }
  refresh();
  // Right or wrong, from the verdict tile, wherever it is or comes to be (the Exams tab makes its own later).
  new MutationObserver(records => {
    const verdict = records.map(r => r.target).find(t => t.id === 'verdict');
    const k = verdict?.dataset.verdict;
    if (!verdict || verdict.hidden || !k || k === 'none') return;
    react(k === 'wrong' ? 'oops' : 'cheer');
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-verdict', 'hidden'] });
  // 20261208: pages without a verdict tile (a story's questions) say it outright.
  document.addEventListener('bob', e => { if (e.detail === 'cheer' || e.detail === 'oops') react(e.detail); });
  // Any saved answer may change the day: ask again once the page has settled.
  const plain = window.fetch;
  window.fetch = async (input, init) => {
    const res = await plain(input, init);
    if (res.ok && init?.method === 'POST') {
      const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
      if (path === '/api/words/rate') { try { react(JSON.parse(init.body).rating === 'again' ? 'oops' : 'cheer'); } catch { /* no reaction */ } }
      clearTimeout(timer);
      timer = setTimeout(refresh, 400);
    }
    return res;
  };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
