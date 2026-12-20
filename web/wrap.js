// 20261208 (Henri, design review): the end of a session is its reward. One block for every done screen: how it went, what
// to look at once more, and the day ticking over, with Bob hopping when today's goal is met. Text only through textContent.
import { bob } from '/bob.js';

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const h = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids); return n; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

if (!document.querySelector('link[href="/wrap.css"]')) {
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/wrap.css' });
  document.head.append(link);
}

/** What today holds, from /api/bob: `{done, streak, goal, met}`, or null when the server can't say. */
async function day() {
  try { const res = await fetch(`/api/bob${tz ? `?tz=${encodeURIComponent(tz)}` : ''}`); return res.ok ? await res.json() : null; } catch { return null; }
}

/** The day's line: the goal's progress, or the streak ticked once today holds an answer. */
export function dayLine(b) {
  if (!b) return '';
  if (b.goal) return b.met ? `Today's goal met · ${plural(b.streak, 'day')} in a row ✓` : `${b.done} of ${b.goal} answers today · ${b.goal - b.done} to go`;
  return b.done ? `${plural(b.streak, 'day')} in a row ✓` : '';
}

/**
 * Puts the summary into `box`. `score`: the session's line ("9 of 12 right first time"); `missed`: [{text, lang?, note?}] shown
 * once more (at most five); `lang` sets the language of the missed answers. Returns once the day's line is in.
 */
export async function wrapUp(box, { score, missed = [], lang }) {
  const text = h('div', 'wrap__text');
  if (score) text.append(h('p', 'wrap__score', score));
  const dayP = h('p', 'wrap__day', '');
  text.append(dayP);
  const figure = h('div', 'wrap__bob');
  box.replaceChildren(h('div', 'wrap__head', figure, text));
  box.classList.add('wrap');
  if (missed.length) {
    const list = h('ul', 'wrap__missed');
    for (const m of missed.slice(0, 5)) {
      const answer = h('b', '', m.text);
      if (m.lang ?? lang) answer.lang = m.lang ?? lang;
      list.append(h('li', '', answer, ...(m.note ? [h('span', 'wrap__note', ` · ${m.note}`)] : [])));
    }
    box.append(h('h2', 'wrap__h', missed.length > 5 ? `Worth another look (5 of ${missed.length})` : 'Worth another look'), list);
  }
  const b = await day();
  dayP.textContent = dayLine(b);
  dayP.hidden = !dayP.textContent;
  if (b) {
    const happy = b.goal ? b.met : b.done > 0;
    const svg = bob(happy ? 'done' : 'going', b.streak, happy ? 'done' : 'going', b.mastery?.total ?? 0);
    if (happy) svg.classList.add('bob--cheer');
    figure.replaceChildren(svg);
  }
  return b;
}
