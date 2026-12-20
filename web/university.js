// University tab (tickets 138, 139): the exams with their days left, and the course's lines weakest first, words and grammar.
// Everything from the server goes in through textContent.
const $ = id => document.getElementById(id);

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
function bar(done, total) {
  const b = el('div', 'bar');
  b.setAttribute('aria-hidden', 'true');
  if (done) { const seg = el('span', 'bar__done'); seg.style.flexGrow = done; b.append(seg); }
  if (total > done) { const seg = el('span', 'bar__rest'); seg.style.flexGrow = total - done; b.append(seg); }
  return b;
}

const when = days => days === 0 ? 'today' : days === 1 ? 'tomorrow' : days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} ago` : `in ${days} days`;
function examLine(x) {
  const date = new Date(`${x.date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return el('p', 'lang__sum', `${x.name}: ${when(x.days)} (${date}${x.confirmed ? '' : ', working date'})`);
}

const reviewUrl = id => `/words.html?lang=es&line=${encodeURIComponent(id)}`;
const practiseUrl = id => `/practice.html?uni=${encodeURIComponent(id)}`;   // ticket 139: a grammar line's session, on the practice page
const owed = l => [l.due > 0 && `${l.due} due`, l.new > 0 && `${l.new} new today`].filter(Boolean).join(' · ');

function numbers(l) {
  if (l.broken) return "Grammar · the lesson files can't be read right now";
  const ready = `ready ${Math.round(l.ready * 100)}% for the exam`;
  const left = l.total - l.started;
  if (l.kind === 'vocab') return `Words · ${ready} · ${l.total} ${l.total === 1 ? 'word' : 'words'}${left ? `, ${left} not started` : ''}${l.aside?.length ? ` · set aside: ${l.aside.join(', ')}` : ''}`;
  // ticket 139: only a use with an exercise inside the course's tenses can be practised, so only those are in the bar
  const bare = l.uses - l.total;
  if (!l.total) return `Grammar · no exercise yet for ${l.uses === 1 ? 'its one use' : `its ${l.uses} uses`}`;
  return `Grammar · ${ready} · ${l.total} ${l.total === 1 ? 'use' : 'uses'}${left ? `, ${left} not started` : ''}${bare ? ` · ${bare} more ${bare === 1 ? 'has' : 'have'} no exercise yet` : ''}`;
}

/**
 * A word "Not right?" took out goes back in from its line: the toast's Undo is gone after ten seconds, and nothing else restores it.
 * What went wrong is said in the row's status line, so the button keeps its name and its focus; a second press is harmless.
 */
function putBack(l, { word, card }, said) {
  const b = el('button', 'flag', `Put ${word} back`);
  b.type = 'button';
  b.addEventListener('click', async () => {
    let ok = false;
    try { ok = (await fetch('/api/words/aside', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ card, aside: false }) })).ok; } catch { /* the site isn't answering */ }
    if (!ok) { said.textContent = `${word} is not back yet. Try again.`; return; }
    if (!await load()) { said.textContent = `${word} is back. Reload the page to see it.`; return; }   // put back, but the map could not be drawn again
    const row = $(`line-${l.id}`);   // the next word to put back, or the line's own action
    (row?.querySelector('button') ?? row?.querySelector('a') ?? $('rows').querySelector('a'))?.focus();
  });
  return b;
}

function lineRow(l) {
  const row = el('div', 'line');
  row.id = `line-${l.id}`;
  row.setAttribute('role', 'listitem');
  const body = el('div', 'line__body');
  body.append(el('span', 'chapter__t', l.title), ' ', el('span', 'chapter__n', numbers(l)));
  if (!l.broken && (l.kind === 'vocab' || l.total)) body.append(bar(Math.round(l.ready * 100), 100));   // no bar where nothing can be practised: an empty one would read as 0%
  // a grammar line's topic is read in the site's own lesson; the row's action is its practice (ticket 139)
  if (l.read) body.append(link('line__read', l.read, 'Read the lesson', `Read the lesson: ${l.title}`));
  if (l.restore?.length) {
    const back = el('div', 'line__back'), said = el('span', 'chapter__n');
    said.setAttribute('role', 'status');   // there before it says anything, so what it says is announced
    back.append(...l.restore.map(w => putBack(l, w, said)), said);
    body.append(back);
  }
  row.append(body);
  if (l.broken || (l.kind === 'grammar' && !l.total)) return row;   // nothing there to practise: no pill that would say "Nothing due"
  const s = el('span', 'chapter__state'), words = l.kind === 'vocab';
  // the day's new words, and the day's new uses, are one allowance each over all lines: a row says that it has some, the box at the top how many come today
  if (l.due > 0) s.append(el('span', 'pill pill--started', `${l.due} due`));
  else s.append(el('span', 'pill', l.new > 0 ? (words ? 'New words' : 'New uses') : 'Nothing due'));
  row.append(s);
  if (l.due > 0 || l.new > 0) row.append(words ? link('chapter__practice', reviewUrl(l.id), 'Review', `Review: ${l.title}`) : link('chapter__practice', practiseUrl(l.id), 'Practise', `Practise: ${l.title}`));
  return row;
}

function render({ exams, parts, next, imports = [] }) {
  const out = exams.map(examLine);
  const line = next && parts.flatMap(p => p.lines).find(l => l.id === next);
  if (line) {
    const box = el('div', 'next');
    box.append(el('p', 'next__k', 'Start here'), el('h2', 'next__t', line.title), el('p', '', owed(line)));   // the heading names the line
    const words = line.kind === 'vocab', does = words ? 'Review words' : 'Practise';
    const go = link('btn btn--primary', words ? reviewUrl(line.id) : practiseUrl(line.id), null, `${does}: ${line.title}`);
    go.append(el('span', 'btn__face', does));
    box.append(go);
    out.push(box);
  } else out.push(el('p', 'lang__sum', 'Nothing is due right now.'));
  parts.forEach((p, i) => {
    const sec = el('section', 'lang');
    sec.setAttribute('aria-labelledby', `part-${i}`);
    const h = el('h2', 'lang__h', p.title);
    h.id = `part-${i}`;
    const lines = el('div', 'chapters course');
    lines.setAttribute('role', 'list');
    lines.append(...p.lines.map(lineRow));
    sec.append(h, lines);
    out.push(sec);
  });
  out.push(importsSection(imports));
  $('rows').replaceChildren(...out);
}

/** 20261206: slides in, and imports taken back while none of their words has been reviewed. */
function importsSection(imports) {
  const sec = el('section', 'lang imports');
  sec.setAttribute('aria-labelledby', 'imports-h');
  const h = el('h2', 'lang__h', 'Class material');
  h.id = 'imports-h';
  const go = link('btn btn--small', '/import.html', null);
  go.append(el('span', 'btn__face', 'Import slides'));
  sec.append(h, el('p', 'lang__sum', 'Add a PowerPoint from class. You check every word and topic before it is added.'), go);
  if (imports.length) {
    const said = el('p', 'chapter__n');
    said.setAttribute('role', 'status');
    const list = el('ul', 'imports__list');
    for (const i of imports) {
      const li = el('li', 'imports__row');
      const what = [i.words && `${i.words} ${i.words === 1 ? 'word' : 'words'}`, i.topics && `${i.topics} ${i.topics === 1 ? 'topic' : 'topics'}`].filter(Boolean).join(', ');
      li.append(el('span', 'chapter__t', i.part), ' ', el('span', 'chapter__n', `${i.name} · ${what} · ${new Date(i.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`));
      if (i.removable) {
        const b = el('button', 'flag', `Remove ${i.part}`);
        b.type = 'button';
        b.addEventListener('click', async () => {
          let ok = false;
          try { ok = (await fetch('/api/university/import/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: i.id }) })).ok; } catch { /* the site isn't answering */ }
          if (!ok) { said.textContent = `${i.part} was not removed. Try again.`; return; }
          if (!await load()) said.textContent = `${i.part} is removed. Reload the page to see it.`;
        });
        li.append(' ', b);
      }
      list.append(li);
    }
    sec.append(list, said);
  }
  return sec;
}

addEventListener('pageshow', e => { if (e.persisted) location.reload(); });   // back from a review: the numbers have moved

/** Draws the map from the server's answer; false when it can't be had (the page then keeps what it shows). */
async function load() {
  try {
    const res = await fetch('/api/university');
    if (!res.ok) return false;
    render(await res.json());
    return true;
  } catch { return false; }
}

if (!await load()) {
  const p = el('p', '', 'Could not load the course. Reload the page.');
  p.setAttribute('role', 'alert');
  $('rows').replaceChildren(p);
}
