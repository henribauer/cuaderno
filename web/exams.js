// Exams tab (20261206): /exams.html lists each exam's levels and parts, ?set=<exam>/<set> is one part in the real exam's shape,
// ?review=<exam> asks the missed questions again (FSRS). The server grades. Every server string goes in through textContent.
const main = document.getElementById('main');
const params = new URLSearchParams(location.search);
const LETTERS = 'ABCDEFGHIJ';
const LANG_EXAM = { es: 'dele', ja: 'jlpt', zh: 'hsk' };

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
const es = node => { node.lang = 'es'; return node; };
let onEnter = null;
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.repeat) return;
  if (e.key === 'Enter' && !e.target.closest('a, button, input, textarea, select') && onEnter) { e.preventDefault(); onEnter(); }
});

/** Bob reads right and wrong from #verdict (web/buddy.js). */
const verdict = el('p', 'sr-only');
verdict.id = 'verdict';
verdict.setAttribute('role', 'status');
const say = (right, text) => { delete verdict.dataset.verdict; verdict.dataset.verdict = right ? 'right' : 'wrong'; verdict.textContent = text; };

// ---------- the list
async function list() {
  const { exams } = await api('/api/exams');
  let lang = 'es';
  try { lang = localStorage.getItem('lang') || 'es'; } catch { /* private mode */ }
  const exam = exams.find(x => x.id === params.get('exam')) ?? exams.find(x => x.id === (params.get('level') ?? '').split('-')[0]) ?? exams.find(x => x.id === LANG_EXAM[lang]) ?? exams[0];
  const out = [];
  const switcher = el('p', 'exams-switch');
  for (const x of exams) {
    const a = el('a', '', x.name);
    a.href = `/exams.html?exam=${x.id}`;
    if (x === exam) a.setAttribute('aria-current', 'true');
    switcher.append(a);
  }
  out.push(switcher);
  const ready = exam.levels.filter(l => l.ready);
  const level = exam.levels.find(l => l.id === params.get('level') && l.ready) ?? ready[0];
  const chips = el('ul', 'levels');
  chips.setAttribute('aria-label', `${exam.name} levels`);
  for (const l of exam.levels) {
    const li = el('li');
    if (l.ready) {
      const a = el('a', 'level', l.level);
      a.href = `/exams.html?exam=${exam.id}&level=${l.id}`;
      if (l === level) a.setAttribute('aria-current', 'true');
      li.append(a);
    } else {
      const s = el('span', 'level level--soon', l.level);
      s.title = 'Not written yet';
      li.append(s);
    }
    chips.append(li);
  }
  out.push(chips);
  if (!level) {
    out.push(el('p', 'sub', `${exam.name} practice comes after DELE. Each level gets parts in the real exam's format.`));
    main.replaceChildren(...out);
    return;
  }
  const nxt = el('section', 'next');
  const k = el('p', 'next__k', `${exam.name} ${level.level}`);
  const firstUndone = level.sections.flatMap(s => s.parts.flatMap(p => p.sets.map(set => ({ p, set })))).find(x => !x.set.done);
  if (level.due) {
    nxt.append(k, el('p', 'next__t', `${level.due} missed question${level.due === 1 ? '' : 's'} to try again`));
    const go = btn('a', 'btn--primary', 'Review', 'Enter', `/exams.html?review=${level.id}`);
    nxt.append(go);
    onEnter = () => go.click();
  } else if (firstUndone) {
    nxt.append(k, es(el('p', 'next__t', `${firstUndone.p.name}: ${firstUndone.set.title}`)), el('p', '', firstUndone.p.what));
    const go = btn('a', 'btn--primary', 'Start', 'Enter', `/exams.html?set=${level.id}/${firstUndone.set.id}`);
    nxt.append(go);
    onEnter = () => go.click();
  } else nxt.append(k, el('p', 'next__t', 'Every part done once. Do one again, or wait for missed questions.'));
  out.push(nxt);
  for (const s of level.sections) {
    const h = el('h2', 'topic');
    h.append(es(el('span', '', s.name)), ` · ${s.en} · ${s.minutes} min`);
    const ul = el('ul', 'texts');
    for (const p of s.parts) for (const set of p.sets) {
      const li = el('li');
      const a = el('a', '', `${p.name}: ${set.title}`);
      a.lang = 'es';
      a.href = `/exams.html?set=${level.id}/${set.id}`;
      li.append(a);
      if (set.done) li.append(el('span', 'pill pill--done', `${set.done.right} of ${set.done.total}`));
      li.append(el('span', 'meta', p.what));
      ul.append(li);
    }
    out.push(h, ul);
  }
  const foot = el('p', 'exams-foot', `${level.pass} Formats from: ${level.source}. Texts and questions are the site's own.`);
  out.push(foot);
  main.replaceChildren(...out);
}

// ---------- audio: one clip per line, in order; the ElevenLabs voice only, never the browser's (as Stories)
function player(path, textIndex, count, plays, onNoSound) {
  const box = el('div', 'listen');
  let used = 0, playing = false, run = 0;
  const voice = new Audio();
  const label = () => `Play${plays ? ` (${used} of ${plays})` : ''}`;
  const b = btn('button', '', label(), null, () => start());
  const note = el('span', 'meta');
  box.append(b, note);
  const setLabel = t => { b.querySelector('.btn__face > span').textContent = t; };
  async function start() {
    if (playing) { run++; voice.pause(); playing = false; setLabel(label()); return; }
    if (plays && used >= plays) return;
    voice.src = '/silence.wav'; voice.play().catch(() => {});   // unlocks Safari inside the press
    const me = ++run;
    playing = true; used++; setLabel('Stop');
    for (let i = 0; i < count; i++) {
      note.textContent = 'loading the voice…';
      const r = await api(path, { text: textIndex, line: i }).catch(() => null);
      if (me !== run) return;
      note.textContent = '';
      if (!r?.clip) { playing = false; used--; setLabel(label()); onNoSound(); return; }
      voice.src = `/api/audio/${r.clip}.mp3`;
      const out = await new Promise(res => { voice.onended = () => res('done'); voice.onerror = () => res('err'); voice.play().catch(() => res('err')); });
      if (me !== run) return;
      if (out !== 'done') { playing = false; used--; setLabel(label()); onNoSound(); return; }
      await new Promise(res => setTimeout(res, 400));
      if (me !== run) return;
    }
    playing = false;
    setLabel(label());
    if (plays && used >= plays) { b.disabled = true; note.textContent = 'Played twice, as in the exam.'; }
  }
  addEventListener('pagehide', () => { run++; voice.pause(); });
  return box;
}

function textBlock(t, i, { label, hidden }) {
  const box = el('article', 'xtext');
  box.id = `text-${i}`;
  if (label || t.title) box.append(el('h3', 'xtext__t', [label, t.title].filter(Boolean).join(' · ')));
  const lines = es(el('div', 'lines'));
  lines.hidden = Boolean(hidden);
  (Array.isArray(t.lines) ? t.lines : []).forEach((l, k) => {   // a listening text comes as a line count until its transcript
    const p = el('p');
    p.id = `text-${i}-line-${k}`;
    if (l.speaker) p.append(el('span', 'who', l.speaker));
    p.append(l.es);
    lines.append(p);
  });
  box.append(lines);
  return box;
}

/** One question: its buttons, then the verdict and the line that decides it. `send(choice)` returns the server's answer. */
function question(n, q, opts, send, after, quoted = true, named = opts) {
  const box = el('section', 'q');
  const h = el('h2', '', q ?? `Pregunta ${n + 1}`);
  h.lang = 'es';
  box.append(h);
  const row = el('div', `opts${opts.length > 3 ? ' opts--grid' : ''}`);
  const buttons = opts.map((o, c) => {
    const b = btn('button', '', o, null, async () => {
      buttons.forEach(x => { x.disabled = true; });
      b.classList.add('is-pick');
      let r;
      try { r = await send(c); } catch (err) { buttons.forEach(x => { x.disabled = false; }); b.classList.remove('is-pick'); out.textContent = `Not saved. ${err.message}`; return; }
      buttons[r.answer].classList.add('is-right');
      if (!r.right) b.classList.add('is-wrong');
      out.textContent = r.right ? 'Right.' : `Not quite. The answer is: ${named[r.answer].replace(/[.…]$/u, '')}.`;
      say(r.right, out.textContent);
      if (quoted) box.append(es(el('p', 'quote', `«${r.quote}»`)));   // listening: the line that decides; reading marks it in the text
      document.getElementById(`text-${r.text}-line-${r.line}`)?.classList.add('is-answer');
      after?.(c, r);
    });
    b.lang = 'es';
    return b;
  });
  row.append(...buttons);
  const out = el('p', 'verdict');
  box.append(row, out);
  return box;
}

/** Letter buttons (A–J) name their sentence in the verdict. */
const lettered = s => (s.choices && s.choices.length > 3 ? s.choices.map((c, k) => `${LETTERS[k]} (${c.replace(/[.]$/u, '')})`) : undefined);

// ---------- one set
async function setPage(path) {
  const [exam, id] = path.split('/');
  const base = `/api/exams/${encodeURIComponent(exam)}/${encodeURIComponent(id)}`;
  const s = await api(base);
  const back = el('a', 'back', 'Back to the exam');
  back.href = `/exams.html?level=${encodeURIComponent(exam)}`;
  const head = el('h2', 'title', `${s.part.name}: ${s.title}`);
  head.lang = 'es';
  const sub = el('p', 'sub');
  sub.append(es(el('span', '', s.part.section)), ` · ${s.part.en} · ${s.part.what}`);
  const instr = es(el('p', 'instruction', s.part.instruction));
  const out = [back, head, sub, instr, verdict];
  if (s.part.kind === 'write') { main.replaceChildren(...out, ...writing(s, base)); return; }
  const choices = s.questions.map(() => null);
  const score = el('section', 'next');
  score.hidden = true;
  let transcriptShown = false;
  const texts = s.texts.map((t, i) => textBlock(t, i, { label: s.part.kind === 'match' && !s.part.perText ? `Texto ${LETTERS[i]}` : (s.part.perText ? `${i + 1}` : null), hidden: s.part.audio }));
  async function showTranscript(why) {
    if (transcriptShown) return;
    transcriptShown = true;
    const { texts: full } = await api(`${base}/transcript`);
    full.forEach((t, i) => { const fresh = textBlock(t, i, { label: texts[i].querySelector('.xtext__t')?.textContent }); texts[i].querySelector('.lines').replaceWith(fresh.querySelector('.lines')); });
    if (why) note.textContent = why;
  }
  const note = el('p', 'player__status');
  note.setAttribute('role', 'status');
  if (s.part.audio) {
    texts.forEach((box, i) => box.querySelector('.lines').before(player(`${base}/speak`, i, s.texts[i].lines, s.part.plays, () => showTranscript("The sound isn't available here, so the transcript is shown instead. Read it as if you heard it."))));
    out.push(note);
  }
  const finish = async () => {
    if (choices.some(c => c == null)) return;
    const r = await api(`${base}/done`, { choices });
    score.hidden = false;
    score.replaceChildren(el('p', 'next__k', 'Score'), el('p', 'next__t', `${r.right} of ${r.total}`),
      el('p', '', r.right === r.total ? 'Every answer right.' : 'The ones you missed come back in Review.'),
      btn('a', 'btn--primary', 'Back to the exam', 'Enter', back.href), btn('a', '', 'Do it again', null, location.href));
    onEnter = () => location.assign(back.href);
    if (s.part.audio) showTranscript('The transcript is shown above each set of questions.');
    score.scrollIntoView({ block: 'nearest' });
  };
  const ask = (i, c) => api(`${base}/answer`, { question: i, choice: c });
  const qOf = (q, i) => question(i, q.q, q.options ?? s.choices.map((c, k) => (s.part.kind === 'match' && s.choices.length > 3 ? `${LETTERS[k]}` : c)), c => ask(i, c), c => { choices[i] = c; finish(); }, s.part.audio, lettered(s));
  if (s.part.perText) {
    texts.forEach((box, i) => { out.push(box, qOf(s.questions[i], i)); });
    if (s.part.kind === 'match' && s.choices.length > 3) {   // DELE A2 listening 4: the ten sentences first, then a letter per message
      const ol = el('ol', 'choices');
      s.choices.forEach((c, k) => { const li = es(el('li', '', c)); li.dataset.letter = LETTERS[k]; ol.append(li); });
      out.splice(out.indexOf(texts[0]), 0, ol);
    }
  } else {
    out.push(...texts);
    s.questions.forEach((q, i) => out.push(qOf(q, i)));
  }
  out.push(score);
  main.replaceChildren(...out);
}

// ---------- writing
function writing(s, base) {
  const out = [];
  let task = 0;
  const pick = el('div', 'tasks');
  const panes = s.tasks.map((t, i) => {
    const pane = el('section', 'task');
    pane.hidden = i !== 0;
    pane.append(es(el('h3', 'xtext__t', t.label)));
    if (t.input) pane.append(es(el('blockquote', 'input', t.input)));
    const ul = es(el('ul', 'steps'));
    t.steps.forEach(x => ul.append(el('li', '', x)));
    pane.append(ul);
    return pane;
  });
  if (s.tasks.length > 1) {
    s.tasks.forEach((t, i) => {
      const b = btn('button', '', t.label, null, () => { task = i; panes.forEach((p, k) => { p.hidden = k !== i; }); [...pick.children].forEach((x, k) => x.setAttribute('aria-pressed', String(k === i))); });
      b.lang = 'es';
      b.setAttribute('aria-pressed', String(i === 0));
      pick.append(b);
    });
    out.push(pick);
  }
  out.push(...panes);
  const [lo, hi] = s.answer;
  const label = el('label', 'write__l', `Your answer (${lo} to ${hi} words)`);
  const area = es(el('textarea', 'write'));
  area.id = 'answer';
  area.rows = 9;
  area.maxLength = 1500;
  area.spellcheck = false;   // the exam has no spell checker
  label.htmlFor = 'answer';
  const count = el('p', 'meta', `0 words`);
  const words = () => (area.value.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
  area.addEventListener('input', () => { const n = words(); count.textContent = `${n} words${n && (n < lo || n > hi) ? ` · the task asks for ${lo} to ${hi}` : ''}`; });
  const ai = document.documentElement.dataset.ai !== 'off';
  const send = btn('button', 'btn--primary', ai ? 'Get feedback' : 'Check my answer', null, () => submit());
  const result = el('div', 'feedback');
  result.setAttribute('aria-live', 'polite');
  const tag = el('p', 'meta', ai ? 'Feedback is written by Claude (AI) against the DELE writing criteria.' : 'AI feedback needs an API key (Settings). Without one you get the model answer and a checklist.');
  out.push(label, area, count, send, tag, result);
  async function submit() {
    if (!area.value.trim()) { result.replaceChildren(el('p', '', 'Write your answer first.')); return; }
    send.disabled = true;
    result.replaceChildren(el('p', 'meta', ai ? 'Claude is reading your answer…' : 'Checking…'));
    let r;
    try { r = await api(`${base}/write`, { task, text: area.value }); } catch (err) { result.replaceChildren(el('p', '', `Not checked. ${err.message}`)); send.disabled = false; return; }
    send.disabled = false;
    const parts = [];
    if (r.feedback) {
      const f = r.feedback;
      parts.push(el('p', 'next__t', `Overall ${f.score} of 3`), el('p', '', f.summary));
      const table = el('table', 'criteria');
      for (const c of f.criteria) { const tr = el('tr'); tr.append(el('th', '', c.name), el('td', 'num', `${c.score}/3`), el('td', '', c.note)); table.append(tr); }
      parts.push(table);
      if (f.corrections.length) {
        const ul = el('ul', 'fixes');
        for (const c of f.corrections) { const li = el('li'); li.append(es(el('s', '', c.wrong)), ' → ', es(el('strong', '', c.right)), el('span', 'meta', ` ${c.why}`)); ul.append(li); }
        parts.push(el('h3', 'xtext__t', 'Corrections'), ul);
      }
    } else if (r.error && ai) parts.push(el('p', '', `No AI feedback this time: ${r.error}`));
    const self = r.self;
    parts.push(el('h3', 'xtext__t', 'Check it yourself'), el('p', '', `${self.words} words (the task asks for ${self.range[0]} to ${self.range[1]}).`));
    const ul = el('ul', 'check');
    self.steps.forEach((x, i) => { const li = el('li'); const cb = el('input'); cb.type = 'checkbox'; cb.id = `step-${i}`; const l = es(el('label', '', x)); l.htmlFor = cb.id; li.append(cb, l); ul.append(li); });
    parts.push(ul);
    const model = el('details', 'model');
    model.append(el('summary', '', 'Model answer'), es(el('p', '', self.model)));
    parts.push(model);
    result.replaceChildren(...parts);
  }
  return out;
}

// ---------- review: missed questions, one at a time
async function review(exam) {
  const { due } = await api(`/api/exams/due?exam=${encodeURIComponent(exam)}`);
  const back = el('a', 'back', 'Back to the exam');
  back.href = `/exams.html?level=${encodeURIComponent(exam)}`;
  const cache = new Map();
  let at = 0;
  async function show() {
    if (at >= due.length) {
      main.replaceChildren(back, el('h2', 'title', 'Review done'), el('p', 'sub', 'Missed questions come back when they are due again.'), verdict);
      return;
    }
    const { set, q } = due[at];
    const base = `/api/exams/${encodeURIComponent(exam)}/${encodeURIComponent(set)}`;
    if (!cache.has(set)) cache.set(set, await api(base));
    const s = cache.get(set);
    const out = [back, es(el('h2', 'title', `${s.part.name}: ${s.title}`)), el('p', 'sub', `Question ${at + 1} of ${due.length} · ${s.part.what}`), es(el('p', 'instruction', s.part.instruction)), verdict];
    const which = s.part.perText ? [q] : s.texts.map((_, i) => i);
    let full = null;
    if (s.part.audio) full = (await api(`${base}/transcript`)).texts;
    for (const i of which) {
      const t = full ? { ...full[i], lines: full[i].lines } : s.texts[i];
      const box = textBlock(t, i, { label: s.part.kind === 'match' && !s.part.perText ? `Texto ${LETTERS[i]}` : null, hidden: s.part.audio });
      if (s.part.audio) {
        const lines = box.querySelector('.lines');
        lines.before(player(`${base}/speak`, i, full[i].lines.length, null, () => { lines.hidden = false; }));
        const show = btn('button', '', 'Show the transcript', null, () => { lines.hidden = false; show.remove(); });
        lines.before(show);
      }
      out.push(box);
    }
    if (s.part.kind === 'match' && s.choices.length > 3) { const ol = el('ol', 'choices'); s.choices.forEach((c, k) => { const li = es(el('li', '', c)); li.dataset.letter = LETTERS[k]; ol.append(li); }); out.push(ol); }
    const item = s.questions[q];
    const opts = item.options ?? s.choices.map((c, k) => (s.part.kind === 'match' && s.choices.length > 3 ? LETTERS[k] : c));
    const nextBtn = btn('button', 'btn--primary', 'Next', 'Enter', () => { at++; onEnter = null; show(); });
    nextBtn.hidden = true;
    out.push(question(q, item.q, opts, c => api(`${base}/recall`, { question: q, choice: c }), () => { nextBtn.hidden = false; onEnter = () => nextBtn.click(); nextBtn.focus(); }, true, lettered(s)), nextBtn);
    main.replaceChildren(...out);
  }
  await show();
}

const fail = err => main.replaceChildren(el('p', '', `Could not load this page. Reload it. (${err.message})`));
(params.get('set') ? setPage(params.get('set')) : params.get('review') ? review(params.get('review')) : list()).catch(fail);
