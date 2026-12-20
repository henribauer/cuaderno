// Stories (ticket 103): the list at /stories.html and one text at /stories.html?text=<id>. Every server string goes in through textContent.
const main = document.getElementById('main');
const textId = new URLSearchParams(location.search).get('text');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(tag, cls, label, key, onclick) {
  const b = el(tag, `btn ${cls}`.trim());
  const face = el('span', 'btn__face');
  face.append(el('span', '', label));
  if (key) {
    const k = el('kbd', '', key);
    k.setAttribute('aria-hidden', 'true');
    b.setAttribute('aria-keyshortcuts', key);
    face.append(k);
  }
  b.append(face);
  if (tag === 'button') { b.type = 'button'; b.addEventListener('click', onclick); } else b.href = onclick;
  return b;
}
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.status);
  return res.json();
}
const fail = () => main.replaceChildren(el('p', '', textId ? 'Could not load the text. Reload the page.' : 'Could not load the stories. Reload the page.'));
const TOPICS = { __proto__: null, sport: 'Sport', leisure: 'Leisure', friends: 'Friends', berlin: 'Berlin', university: 'University', work: 'Work and news' };
const KIND = { story: 'Story', dialogue: 'Dialogue' };
const meta = t => `${KIND[t.kind]} · ${t.minutes} min`;

/** The Enter key goes to the page's one primary action unless a control has the focus (a focused button or link clicks itself). */
let onEnter = null, onDigit = null, answering = false;   // answering: Escape no longer leaves once an answer is in (design review 103)
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return;
  if (e.key === 'Escape' && textId && !answering) { location.href = '/stories.html'; return; }
  if (e.key === 'Enter' && !e.target.closest('a, button, input, textarea, select') && onEnter) { e.preventDefault(); onEnter(); return; }
  if (/^[1-3]$/.test(e.key) && onDigit) { e.preventDefault(); onDigit(Number(e.key) - 1); }
});

async function list() {
  const { texts, next } = await api('/api/texts?lang=es');
  const out = [];
  const nxt = el('section', 'next');
  nxt.setAttribute('aria-labelledby', 'next-k');
  const k = el('p', 'next__k', 'Next');
  k.id = 'next-k';
  const first = texts.find(t => t.id === next);
  if (first) {
    const title = el('p', 'next__t', first.title);
    title.lang = 'es';
    const open = btn('a', 'btn--primary', 'Open', 'Enter', `/stories.html?text=${encodeURIComponent(first.id)}`);
    nxt.append(k, title, el('p', '', meta(first)), open);
    onEnter = () => open.click();
  } else nxt.append(k, el('p', 'next__t', 'All texts read.'));
  out.push(nxt);
  const topics = [...new Set(texts.map(t => t.topic))];
  for (const topic of topics) {
    const h = el('h2', 'topic', TOPICS[topic] ?? topic);
    const ul = el('ul', 'texts');
    for (const t of texts.filter(x => x.topic === topic)) {
      const li = el('li');
      const a = el('a', '', t.title);
      a.lang = 'es';
      a.href = `/stories.html?text=${encodeURIComponent(t.id)}`;
      li.append(a);
      if (t.read) li.append(el('span', 'pill pill--done', 'Done'));   // "Read" would read as an action beside Open and Read
      li.append(el('span', 'meta', `${t.level} · ${meta(t)}`));
      ul.append(li);
    }
    out.push(h, ul);
  }
  main.replaceChildren(...out);
  (main.querySelector('.btn--primary') ?? main.querySelector('a'))?.focus();
}

async function text() {
  const t = await api(`/api/texts/${encodeURIComponent(textId)}`);
  const picks = [];
  const back = el('a', 'back', 'Back to the stories');
  back.href = '/stories.html';
  const title = el('h2', 'title', t.title);
  title.lang = 'es';
  title.tabIndex = -1;
  const lines = el('div', 'lines');
  lines.lang = 'es';
  lines.hidden = true;
  const glossed = new Set(Object.keys(t.glosses ?? {}));   // before the lines: they read it as they are built
  t.lines.forEach((l, i) => {
    const p = el('p');
    p.id = `line-${i}`;
    const lb = el('button', 'linebtn');   // in a gutter, so a wrapped line lines up under its text (design review 105)
    lb.type = 'button';
    lb.lang = 'en';   // its name is English, inside the Spanish lines
    lb.dataset.name = `line ${i + 1}${l.speaker ? `, ${l.speaker}` : ''}`;   // "Play line 3, Lucía": twelve buttons, twelve names
    lb.addEventListener('click', () => (speaking === i ? pause() : go(i, true)));
    lineBtn(lb, false);
    if (l.speaker) p.append(el('span', 'who', l.speaker));
    const row = el('span', 'row'), say = el('span', 'say');
    row.append(lb, say);
    p.append(row);
    for (const chunk of l.es.normalize('NFC').split(/(\s+)/u)) {   // a line breaks only at spaces: a button is an inline block, so ¿ or ? beside one could wrap alone
      if (!chunk) continue;
      if (/^\s/u.test(chunk)) { say.append(chunk); continue; }
      const box = el('span', 'nowrap');
      for (const part of chunk.split(/([\p{L}\p{M}]+)/u)) {   // the way V.words splits: runs of letters and marks are words
        if (!part) continue;
        if (!/^[\p{L}\p{M}]/u.test(part)) { box.append(part); continue; }
        const w = el('button', 'word', part);
        w.type = 'button';
        w.dataset.word = part;
        if (glossed.has(part.toLowerCase())) w.classList.add('has-gloss');
        w.addEventListener('click', () => tap(i, part, p, w));
        box.append(w);
      }
      say.append(box);
    }
    lines.append(p);
  });
  /** A line's button plays it, or stops it while it is spoken. U+FE0E keeps the glyph text, never an emoji. */
  function lineBtn(b, stop) {
    b.textContent = stop ? '■︎' : '▶︎';
    b.setAttribute('aria-label', `${stop ? 'Stop' : 'Play'} ${b.dataset.name}`);
  }
  const hint = el('p', 'hint', 'Tap ▶︎ to hear a line. Tap a word for its meaning; it goes into Words.');
  hint.hidden = true;
  let busy = false, card = null;
  async function tap(n, word, p, btnEl) {
    if (busy) { if (card) card.querySelector('.wordcard__note').textContent = 'You can add another word when this one finishes.'; return; }
    busy = true;
    card?.remove();
    card = el('div', 'wordcard');
    card.setAttribute('role', 'status');   // the meaning is announced with the note, not the note alone (review 104)
    card.lang = 'en';   // it sits inside the Spanish lines
    const head = el('p', 'wordcard__word', word);
    head.lang = 'es';
    const note = el('p', 'wordcard__note', 'Looking it up…');
    const mean = el('p', 'wordcard__meaning');
    card.append(head, mean, note);
    p.after(card);
    try {
      const r = await api(`/api/texts/${encodeURIComponent(textId)}/word`, { line: n, word });
      head.textContent = r.word;   // as Words keeps it: Fútbol at a sentence start is fútbol (review 104)
      mean.textContent = r.meaning;
      note.textContent = r.saved ? 'Added to Words.' : 'Already saved.';
      lines.querySelectorAll('.word').forEach(b => { if (b.dataset.word.toLowerCase() === word.toLowerCase()) b.classList.add('is-added'); });
    } catch (err) {
      mean.remove();
      note.textContent = `${word} wasn't added. ${err.message}`;   // the same status line, so it is announced
    } finally { busy = false; }
  }
  // Ticket 105: one clip per line, read in order with a pause; the line being spoken is marked.
  const speakPath = `/api/texts/${encodeURIComponent(textId)}/speak`;
  const clips = new Map();   // only answers with a clip stay: a fallback (a 429, say) or a failed request is asked again next time (review 105)
  const clipOf = i => {
    if (!clips.has(i)) clips.set(i, api(speakPath, { line: i }).then(r => { if (!r.clip) clips.delete(i); return r; }, e => { clips.delete(i); throw e; }));
    return clips.get(i);
  };
  let slow = false, run = 0, pos = 0, timer = null, playing = false, listening = false, shown = false, speaking = null, unlocked = false;
  // One element for every line: Safari plays an element again without a press only once a press has played it, so the first press
  // plays a silent clip on it (review 105). The clip is a file of the site: the CSP allows no data: media. A new src resets
  // playbackRate to defaultPlaybackRate, so both are set.
  const voice = new Audio();
  voice.preservesPitch = true;
  const rate = () => { voice.defaultPlaybackRate = voice.playbackRate = slow ? 0.75 : 1; };
  const unlock = () => { if (unlocked) return; unlocked = true; voice.src = '/silence.wav'; voice.play().catch(() => {}); };
  const player = el('div', 'player');
  player.hidden = true;
  const progress = el('p', 'player__progress');   // where it is, and a wait for a clip not made yet; not live: it changes every line
  const status = el('p', 'player__status');   // trouble, and the reveal after Listen first
  status.setAttribute('role', 'status');
  const playBtn = btn('button', 'player__play', 'Play', null, () => { if (playing) pause(); else go(pos); });   // not orange: orange and Enter mean the next step (design review 105)
  const slowBtn = btn('button', '', 'Slow', null, () => { slow = !slow; slowBtn.setAttribute('aria-pressed', String(slow)); rate(); });
  slowBtn.setAttribute('aria-pressed', 'false');
  const showBtn = btn('button', 'btn--primary', 'Show the text', 'Enter', () => reveal());
  showBtn.hidden = true;
  player.append(playBtn, slowBtn, showBtn, progress, status);
  /** Marks line i as spoken (null: none), turns its button into Stop, and keeps it in view while the text shows. */
  function mark(i, follow) {
    if (speaking != null) { document.getElementById(`line-${speaking}`)?.classList.remove('is-speaking'); lineBtn(lines.querySelectorAll('.linebtn')[speaking], false); }
    speaking = i;
    if (i == null) return;
    const p = document.getElementById(`line-${i}`);
    p.classList.add('is-speaking');
    lineBtn(lines.querySelectorAll('.linebtn')[i], true);
    if (follow && shown && !startQuestions.hidden) p.scrollIntoView({ block: 'nearest' });   // not once the questions are on: the reader is there (review 105); no smooth scroll: reduced motion zeroes CSS times only
  }
  const where = (i, loading) => { progress.textContent = `Line ${i + 1} of ${t.lines.length}${loading ? ' · loading the voice…' : ''}`; };
  const setPlaying = on => { playing = on; playBtn.querySelector('.btn__face > span').textContent = on ? 'Pause' : 'Play'; };
  function hush() {   // stop what plays
    run++;
    clearTimeout(timer);
    voice.pause();
    mark(null);
    progress.textContent = '';
  }
  /** Stops a play; after a full play the progress stays, so it shows where Play goes on (design review 105). */
  function pause() { const was = playing; hush(); setPlaying(false); if (was) where(pos, false); }
  addEventListener('pagehide', pause);   // Play, not Pause, on a page brought back from the cache (review 105)
  /** Plays line i's ElevenLabs clip; never the browser's voice (Henri, 20261109). 'done' when it ended, 'stale' when a newer play took
   *  over, 'blocked' when the browser wants a press first, 'none' when there is no sound (the status says so). */
  async function speakLine(i, me) {
    const c = clipOf(i);
    if (i + 1 < t.lines.length) clipOf(i + 1).catch(() => {});   // the next line's clip only
    let back = false;
    where(i, false);
    const wait = setTimeout(() => { if (!back && me === run) where(i, true); }, 300);
    const r = await c.catch(() => null);
    back = true;
    clearTimeout(wait);
    if (me !== run) return 'stale';
    where(i, false);
    if (r?.clip) {
      voice.src = `/api/audio/${r.clip}.mp3`;
      rate();
      const out = await new Promise(res => { voice.onended = () => res('done'); voice.onerror = () => res('err'); voice.play().catch(e => res(e.name === 'NotAllowedError' ? 'blocked' : 'err')); });
      if (me !== run) return 'stale';
      if (out === 'done') return 'done';
      if (out === 'blocked') { status.textContent = 'Press Play to start.'; return 'blocked'; }
      clips.delete(i);   // the file may be gone: the next play asks the server again
    }
    status.textContent = "The sound isn't available right now. You can still read the text.";
    return 'none';
  }
  async function go(from, single) {   // called straight from a press, so unlock() runs inside it
    hush();
    unlock();
    const me = run;
    status.textContent = '';
    setPlaying(!single);
    for (let i = from; i < t.lines.length; i++) {
      if (!single) pos = i;
      mark(i, !single);
      const r = await speakLine(i, me);
      if (r === 'stale') return;
      if (r === 'blocked') { pause(); return; }
      if (r === 'none') { pause(); if (listening) reveal(); return; }   // no sound: Listen first shows the text rather than nothing
      mark(null);
      if (single) { hush(); return; }   // nothing playing: no "Line N of M" left behind
      if (i + 1 < t.lines.length) { pos = i + 1; await new Promise(res => { timer = setTimeout(res, 450); }); if (me !== run) return; }   // a pause in the gap goes on with the next line
    }
    pos = 0;
    hush();
    setPlaying(false);
    if (listening) reveal();
  }
  const qbox = el('div');
  const sub = el('p', 'sub', `${t.level} · ${meta(t)}`);
  const actions = el('div', 'actions');
  const SHOWN = 'The text is shown below.';
  const startQuestions = btn('button', 'btn--primary', 'Questions', 'Enter', () => { startQuestions.hidden = true; if (status.textContent === SHOWN) status.textContent = ''; ask(0); });
  startQuestions.hidden = true;
  const reveal = () => {
    if (shown) return;
    shown = true; actions.hidden = true; player.hidden = false; showBtn.hidden = true; lines.hidden = false; hint.hidden = false; startQuestions.hidden = false;
    if (listening && !status.textContent) status.textContent = SHOWN;   // after Listen first, say so (design review 105)
    onEnter = () => startQuestions.click();
    title.focus();   // the reader starts at the top of the text, not at the Questions button below it
  };
  const listen = btn('button', '', 'Listen first', null, () => {
    listening = true; actions.hidden = true; player.hidden = false; showBtn.hidden = false;
    onEnter = () => showBtn.click();
    title.focus();
    go(0);
  });
  const read = btn('button', 'btn--primary', 'Read', 'Enter', reveal);
  actions.append(listen, read);
  onEnter = () => read.click();
  const listenBox = el('div', 'listen');   // the sticky player's bounds: it leaves with the text, not over the questions (design review 105)
  listenBox.append(player, lines);
  main.replaceChildren(back, title, sub, actions, hint, listenBox, startQuestions, qbox);
  read.focus();

  function ask(i) {
    const q = t.questions[i];
    const box = el('section', 'q is-in');
    box.setAttribute('aria-labelledby', `q-h-${i}`);
    const h = el('h2', '', q.q);
    h.id = `q-h-${i}`;
    h.tabIndex = -1;
    h.lang = 'es';
    const opts = el('div', 'opts');
    opts.setAttribute('role', 'group');
    opts.setAttribute('aria-labelledby', h.id);
    const note = el('div');
    note.setAttribute('role', 'status');
    let answered = false;
    const buttons = q.options.map((o, c) => {
      const b = btn('button', '', o, String(c + 1), () => choose(c));
      b.lang = 'es';
      return b;
    });
    opts.append(...buttons);
    box.append(h, opts, note);
    qbox.append(box);
    h.focus();
    onEnter = null;
    onDigit = c => buttons[c].click();
    async function choose(c) {
      if (answered) return;
      answered = true;
      onDigit = null;
      try {
        const r = await api(`/api/texts/${encodeURIComponent(textId)}/answer`, { question: i, choice: c });
        picks.push(c);
        answering = true;
        buttons.forEach((b, k) => {
          b.disabled = true;
          if (k === c) b.classList.add('is-pick');
          if (k === c || k === r.answer) {
            b.classList.add(k === r.answer ? 'is-right' : 'is-wrong');
            const tag = el('span', '', k === r.answer ? (k === c ? ' (right)' : ' (the right answer)') : ' (wrong)');
            tag.lang = 'en';   // the option is Spanish, its tag English (design review 103)
            b.querySelector('.btn__face > span').append(tag);
          }
        });
        document.getElementById(`line-${r.line}`)?.classList.add('is-answer');
        const said = t.lines[r.line]?.es;   // undefined only if the file changed under an open page: no quote, never a stuck page (review 103)
        const result = el('p', 'verdict', r.right ? 'Right.' : 'Not quite.');
        document.dispatchEvent(new CustomEvent('bob', { detail: r.right ? 'cheer' : 'oops' }));   // 20261208: Bob reacts here too
        result.tabIndex = -1;
        note.append(result);
        if (said) {
          const quote = el('p', 'quote', 'The text says: ');
          const s = el('span', '', said);
          s.lang = 'es';
          quote.append(s);
          note.append(quote);
        }
        const last = i === t.questions.length - 1;
        const go = btn('button', 'btn--primary', last ? 'Finish' : 'Next question', 'Enter', () => { go.remove(); if (last) verdict(); else ask(i + 1); });   // gone once used, so it can't add a question twice
        box.append(go);
        onEnter = () => go.click();
        result.focus();   // the result is read first; Enter still goes on (design review 103)
      } catch { answered = false; onDigit = c2 => buttons[c2].click(); note.replaceChildren(el('p', '', 'Could not check that answer. Try again.')); }
    }
  }

  function verdict() {
    const box = el('section', 'q is-in');
    const h = el('h2', '', 'How hard was it?');
    h.tabIndex = -1;
    const row = el('div', 'actions');
    const status = el('p');
    status.setAttribute('role', 'status');
    let sent = false;
    const send = async v => {
      if (sent) return;
      sent = true;
      row.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try {
        await api(`/api/texts/${encodeURIComponent(textId)}/done`, { verdict: v, choices: picks });
        if (t.kind !== 'dialogue') { location.href = '/stories.html'; return; }
        // ticket 106: a dialogue goes on to Chat, as the second speaker (markup after the end-of-lesson link, ticket 74)
        const [first, second] = [t.lines[0].speaker, t.lines.find(l => l.speaker !== t.lines[0].speaker).speaker];
        const join = btn('a', 'btn--primary', 'Join the talk', 'Enter', `/chat.html?text=${encodeURIComponent(textId)}`);
        const stay = el('a', 'back', 'Back to Stories');
        stay.href = '/stories.html';
        h.textContent = 'Done.';   // the list's word for a finished text (design review 106)
        const go = el('div', 'actions');
        go.append(join, stay);
        box.replaceChildren(h, el('p', '', `In Chat you play ${second}, and ${first} writes back.`), go);
        onEnter = () => join.click(); onDigit = null;
        h.focus();   // heard first, as an answer's result is; Enter still goes on (design review 106)
      }
      catch { sent = false; row.querySelectorAll('button').forEach(b => { b.disabled = false; }); status.textContent = 'Could not save that. Pick again to retry.'; }   // the picks stay; a reload would lose them
    };
    const bs = [['Too easy', 'easy'], ['Just right', 'right'], ['Too hard', 'hard']].map(([label, v], k) => btn('button', '', label, String(k + 1), () => send(v)));
    row.append(...bs);
    box.append(h, row, status);
    qbox.append(box);
    h.focus();
    onEnter = null;
    onDigit = k => bs[k].click();
  }
}

try { await (textId ? text() : list()); } catch { fail(); }
