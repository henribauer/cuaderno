// Ticket 31: the Chat tab. Setup, then up to 10 minutes of writing with a partner. The talk stays in the page, which sends it each time; only a word tapped in it is saved (ticket 95).
const $ = id => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const withLang = (e, code) => { e.lang = code; return e; };
/** A Japanese sentence part: with a reading it becomes <ruby>t<rt>rt</rt></ruby>, without one plain text. Text only, never HTML. */
function rubyOf(r, t, rt) {
  r.append(document.createTextNode(t), Object.assign(document.createElement('rt'), { textContent: rt }));
  return r;
}
const rubyPart = ({ t, rt, gap }) => (rt ? rubyOf(Object.assign(document.createElement('ruby'), { className: gap ? 'gap' : '' }), t, rt) : document.createTextNode(t));   // gap: a new Mandarin word

const KEY = 'chat-setup', MS = 600_000, MAX = 600;
const setup = $('setup'), talk = $('talk'), log = $('log'), input = $('input'), send_ = $('send');
let data, sel, cfg, turns, pending, over, deadline, tick, writing, lastError, setupError = '', recapRun = 0, recapFailed = false, arrivedWith;

const lang = () => data.langs.find(l => l.code === sel.lang);
/** Ticket 106: a text's scenario brings its own partner. */
const partnersFor = () => { const own = scenario()?.partner; return own ? [own] : lang().partners; };
const scenario = () => data.scenarios.find(s => s.id === sel.scenario);
/** Ticket 74: a language's own scenarios and the ones for every language. */
const scenariosFor = code => data.scenarios.filter(s => !s.lang || s.lang === code);
const firstScenario = code => scenariosFor(code)[0]?.id ?? 'own';
const oneLine = t => t.replaceAll('\t', ' ');   // pasted tables would otherwise be a 400

function saved() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && typeof s === 'object' ? s : {}; } catch { return {}; } }
function save() {
  try {
    const s = saved();
    localStorage.setItem(KEY, JSON.stringify({ ...s, lang: sel.lang, levels: { ...(typeof s.levels === 'object' && s.levels), [sel.lang]: sel.level },
      scenario: sel.scenario, own: sel.own, partner: sel.partner, register: sel.register, correction: sel.correction }));
  } catch { /* private mode: the choices just aren't kept */ }
}

/** Preset defaults first, then the kept choices (unknown values ignored). */
function defaults() {
  const s = saved();
  const asked = new URLSearchParams(location.search).get('scenario') ?? (q => q && `text:${q}`)(new URLSearchParams(location.search).get('text'));   // "Use it in Chat": it wins over the kept choices
  const linked = data.scenarios.find(x => x.id === asked && (!x.lang || data.langs.some(l => l.code === x.lang)));
  sel = { lang: data.langs[0].code, own: '', correction: 'recast' };
  let today = null;
  try { today = localStorage.getItem('lang'); } catch { /* private mode */ }
  if (data.langs.some(l => l.code === today)) sel.lang = today;   // 20261208: the language picked on Today, then Chat's own kept one
  if (data.langs.some(l => l.code === s.lang)) sel.lang = s.lang;
  if (linked?.lang) sel.lang = linked.lang;
  sel.scenario = firstScenario(sel.lang);
  if (s.scenario === 'own' || scenariosFor(sel.lang).some(x => x.id === s.scenario)) sel.scenario = s.scenario;   // one kept from another language is dropped
  if (linked) sel.scenario = linked.id;
  arrivedWith = sel.scenario;
  if (typeof s.own === 'string') sel.own = s.own.slice(0, 200);
  presetDefaults();
  if (partnersFor().some(p => p.id === s.partner)) sel.partner = s.partner;
  if (!linked && (s.register === 'casual' || s.register === 'polite')) sel.register = s.register;
  if (s.correction === 'recast' || s.correction === 'quiet') sel.correction = s.correction;
  pickLevel();
}
function pickLevel() {
  const l = saved().levels?.[sel.lang];
  // 20261208 (design review): nothing kept starts where Henri is: Spanish A2 (his class), Mandarin and Japanese A1 (self-study from zero)
  const start = sel.lang === 'es' ? 'A2' : 'A1';
  sel.level = data.levels.some(x => x.code === l) ? l : data.levels.some(x => x.code === start) ? start : data.levels[0].code;
}
/** A preset sets the register and the first partner that fits it (else the first partner). */
function presetDefaults() {
  const sc = scenario(), ps = partnersFor();
  sel.partner = (ps.find(p => sc && p.fits?.includes(sc.id)) ?? ps[0]).id;
  if (sc) sel.register = sc.register;
  else sel.register ??= 'casual';
}

/** A radio tile or row. `body` is the label's content; changing it runs `on`, then the form is rebuilt. */
function radio(name, value, checked, body, cls, on) {
  const label = el('label', cls);
  const i = el('input');
  Object.assign(i, { type: 'radio', name, value, checked });
  i.addEventListener('change', () => { on(); save(); renderSetup(); [...setup.querySelectorAll(`input[name="${name}"]`)].find(x => x.value === value)?.focus(); });
  label.append(i, ...body);
  return label;
}
function fieldset(title, cls, ...kids) {
  const f = el('fieldset', cls), l = el('legend', '', title);
  f.append(l, ...kids);
  return f;
}

function renderSetup() {
  const L = lang(), grid = (cls, ...k) => { const d = el('div', cls); d.append(...k); return d; };
  const langs = grid('tiles', ...data.langs.map(l => radio('lang', l.code, l.code === sel.lang, [withLang(el('span', '', l.name), l.code)], 'tile', () => { sel.lang = l.code; if (sel.scenario !== 'own' && !scenariosFor(l.code).some(x => x.id === sel.scenario)) sel.scenario = firstScenario(l.code); presetDefaults(); pickLevel(); })));
  const levels = grid('rows', ...data.levels.map(v => radio('level', v.code, v.code === sel.level, [el('span', 'badge', v.code), el('span', '', v.name), el('span', 'can', v.can)], 'row', () => { sel.level = v.code; })));
  const own = el('input');
  Object.assign(own, { type: 'text', id: 'own', maxLength: 200, value: sel.own, placeholder: 'Describe the scene, in any language' });
  own.setAttribute('aria-label', 'Your scenario');
  own.hidden = sel.scenario !== 'own';
  own.addEventListener('input', () => { sel.own = own.value; });
  const ownNote = el('p', 'note', '');
  ownNote.id = 'own-note'; ownNote.setAttribute('role', 'alert');
  // A lesson's scenario is offered at the end of that lesson: forty of them here would bury the rest. It stays while this page does.
  const scenes = grid('tiles tiles--2', ...scenariosFor(sel.lang).filter(s => !(s.lesson || s.text) || s.id === arrivedWith).map(s => radio('scenario', s.id, s.id === sel.scenario, [el('span', '', s.label)], 'tile', () => { sel.scenario = s.id; presetDefaults(); })),
    radio('scenario', 'own', sel.scenario === 'own', [el('span', '', 'Own scenario')], 'tile', () => { sel.scenario = 'own'; if (!partnersFor().some(p => p.id === sel.partner)) presetDefaults(); }));   // a text's partner goes with its scenario (review 106)
  const partners = grid('rows rows--card', ...partnersFor().map(p => radio('partner', p.id, p.id === sel.partner,
    [withLang(el('strong', '', p.name), L.code), el('span', 'can', p.learner ? `you talk as ${p.learner}` : `${p.job}, ${p.region}`)], 'row', () => { sel.partner = p.id; })));
  const regs = grid('tiles', ...['casual', 'polite'].map(r => radio('register', r, r === sel.register,
    [el('strong', '', r === 'casual' ? 'Casual' : 'Polite'), withLang(el('span', 'can', L.registers[r]), L.code)], 'tile', () => { sel.register = r; })));
  const corr = grid('tiles', ...[['recast', 'Recast', 'says your mistake back the right way'], ['quiet', 'Quiet', 'no corrections during the talk']].map(([v, t, d]) =>
    radio('correction', v, v === sel.correction, [el('strong', '', t), el('span', 'can', d)], 'tile', () => { sel.correction = v; })));
  const start = el('button', 'btn btn--primary');
  start.id = 'start-btn'; start.type = 'submit';
  start.append(el('span', 'btn__face', 'Start talking'));
  // 20261208 (Henri, design review): Chat in one tap. The choices read as one line with Start beside them; the six groups
  // fold under "Change", open once opened (or while an own scene still needs writing).
  const sc = scenario(), partner = partnersFor().find(p => p.id === sel.partner);
  const line = el('p', 'summary__line');
  line.append(withLang(el('strong', '', L.name), L.code), ` · ${sel.level} · ${sc ? sc.label : 'Own scenario'} with `, withLang(el('span', '', partner?.name ?? ''), L.code),
    ` · ${sel.register === 'polite' ? 'Polite' : 'Casual'} · ${sel.correction === 'quiet' ? 'Quiet' : 'Recast'}`);
  const summary = el('div', 'summary');
  summary.append(line, start);
  const change = el('details', 'change');
  change.open = changeOpen || (sel.scenario === 'own' && !sel.own.trim());
  change.addEventListener('toggle', () => { changeOpen = change.open; });
  change.append(el('summary', '', 'Change'), fieldset('Language', 'fs', langs), fieldset('Level', 'fs', levels), fieldset('Scenario', 'fs', scenes, own, ownNote),
    fieldset('Partner', 'fs', partners), fieldset('Register', 'fs', regs), fieldset('Corrections', 'fs', corr));
  setup.replaceChildren(summary, change);
}
let changeOpen = false;

setup.addEventListener('submit', e => {
  e.preventDefault();   // the CSP has form-action 'none'
  if (sel.scenario === 'own') {
    sel.own = oneLine(sel.own).trim();
    if (!sel.own) { setup.querySelector('details.change').open = changeOpen = true; $('own-note').textContent = 'Write a scene first, or pick one of the presets.'; $('own').focus(); return; }
  }
  save();
  startTalk();
});

// ---- the talk ----
const beforeUnload = e => { e.preventDefault(); e.returnValue = ''; };
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function showTimer() {
  const left = deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 600;
  $('timer').textContent = clock(left);
  $('bar').value = left;
  $('bar').classList.toggle('late', left <= 120);
  if (deadline && left === 0) finish();
}
function stopTimer() { clearInterval(tick); tick = null; }
function resetTimer() { stopTimer(); deadline = null; showTimer(); }

function startTalk() {
  const sc = sel.scenario === 'own' ? { own: sel.own } : { scenario: sel.scenario };
  cfg = { lang: sel.lang, level: sel.level, register: sel.register, correction: sel.correction, partner: sel.partner, ...sc };
  turns = []; pending = false; over = false; writing = null;
  const p = partnersFor().find(x => x.id === sel.partner);
  cfg.name = p.name;
  setupError = '';
  setup.hidden = true; $('setup-note').hidden = true; talk.hidden = false;
  log.replaceChildren(); log.lang = cfg.lang;
  $('who').replaceChildren(withLang(el('span', '', cfg.name), cfg.lang));
  input.lang = cfg.lang; input.value = '';
  for (const id of ['over', 'recap', 'again']) $(id).hidden = true;
  recapFailed = false;
  talk.classList.remove('ended'); $('recap-ready').textContent = ''; $('word-said').textContent = '';
  $('composer').hidden = false; $('end').hidden = false;
  clearStrip(); resetTimer();
  addEventListener('beforeunload', beforeUnload);
  input.focus();
  ask();
}

function backToSetup(error) {
  recapRun++;   // a recap still on its way has nowhere to land
  removeEventListener('beforeunload', beforeUnload);
  stopTimer();
  talk.hidden = true; setup.hidden = false;
  $('setup-note').hidden = !error; $('setup-note').textContent = error || '';
  renderSetup();
  $('start-btn').focus();
}

function clearStrip() { $('strip').hidden = true; $('strip-text').textContent = ''; $('retry').hidden = true; }
function strip(msg, retry) { $('strip-text').textContent = msg; $('retry').hidden = !retry; $('strip').hidden = false; }
const toEnd = el_ => el_.scrollIntoView({ block: 'nearest' });

function bubbleMe(text) {
  const b = el('p', 'bubble me', text);
  b.lang = cfg.lang;
  log.append(b); toEnd(b);
  return b;
}
function bubbleThem({ reply, en, groups, ruby }) {
  const wrap = el('div', 'turn');
  const b = el('p', 'bubble them');
  b.lang = cfg.lang;
  b.append(...groups.flatMap(g => groupNodes(g, { text: reply, en, ruby })));
  const english = el('p', 'en', en);
  english.lang = 'en'; english.hidden = true;
  english.id = `en-${log.children.length}`;
  const show = el('button', 'flag', 'Show English');
  show.type = 'button'; show.lang = 'en'; show.setAttribute('aria-expanded', 'false'); show.setAttribute('aria-controls', english.id);
  show.addEventListener('click', () => { const open = english.hidden; english.hidden = !open; show.setAttribute('aria-expanded', String(open)); show.textContent = open ? 'Hide English' : 'Show English'; });
  wrap.append(b, show, english);
  log.append(wrap); toEnd(wrap);
}

/** Ticket 95: one group of a partner's line. With a `word` it is a button that saves the word. */
function groupNodes({ parts, word }, line) {
  if (!word) return parts.map(rubyPart);
  const b = el('button', 'word');
  b.type = 'button'; b.dataset.word = word; b.setAttribute('aria-label', word);
  b.append(...parts.map(rubyPart));
  keepFocus(b);
  b.addEventListener('click', () => tapWord(b, line));
  return [b];
}
const keepFocus = b => b.addEventListener('mousedown', e => e.preventDefault());   // the writing field keeps it

async function post(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => null);
    return r.ok && out ? { ok: true, body: out } : { ok: false, error: out?.error };
  } catch { return { ok: false }; }
}

/** The one place a screen reader hears what became of a word; the word in its own language, for its voice. */
const announce = (word, rest) => $('word-said').replaceChildren(withLang(el('span', '', word), cfg.lang), document.createTextNode(`: ${rest}`));
let looking = null;   // the note of the tap on its way: one at a time
/** A tapped word: a small card under its line, saved by the server. The clock runs on and the page stays where it is, unless the card would be out of sight. */
async function tapWord(b, line) {
  if (looking?.isConnected) { looking.textContent = 'You can add another word when this one finishes.'; return; }   // not connected: its talk is gone
  document.querySelector('.wordcard')?.remove();
  const card = el('div', 'wordcard'), note = looking = el('p', 'wordcard__note', 'Looking it up…');
  card.lang = 'en';
  card.append(withLang(el('p', 'wordcard__word', b.dataset.word), cfg.lang), note);
  b.parentNode.after(card);
  toEnd(card);
  const same = [...b.parentNode.querySelectorAll('button.word')].filter(x => x.dataset.word === b.dataset.word);
  const res = await post('/api/chat/word', { lang: cfg.lang, word: b.dataset.word, ...line, nth: same.indexOf(b) });
  if (looking === note) looking = null;
  if (!note.isConnected) return;   // its talk is gone; the word is saved all the same
  if (!res.ok) { note.textContent = res.error || "Couldn't reach the site. Nothing was saved."; announce(b.dataset.word, note.textContent); return; }
  b.classList.add('is-added');
  b.setAttribute('aria-label', `${b.dataset.word}, in Words`);
  showWord(card, res.body);
  toEnd(card);
}
function wordHead(tag, word, reading) {
  const head = withLang(el(tag, 'wordcard__word', word), cfg.lang);
  if (reading) head.append(' ', withLang(el('span', 'wordcard__read', reading), cfg.lang === 'zh' ? 'zh-Latn' : cfg.lang));
  return head;
}
function showWord(card, { word, reading, meaning, saved, card: index }) {
  const head = wordHead('p', word, reading);
  const done = saved ? 'Added to Words.' : 'Already saved.';
  const say = el('button', 'btn btn--small'), note = el('p', 'wordcard__note', done), problem = el('p', 'wordcard__note');
  say.type = 'button';
  say.append(el('span', 'btn__face', 'Say the word'));
  keepFocus(say);
  say.addEventListener('click', () => sayWord('/api/words/speak', { card: index, what: 'word' }, word, problem));
  const foot = el('div', 'wordcard__foot');
  foot.append(say, note, problem);
  card.replaceChildren(head, el('p', 'wordcard__meaning', meaning), foot);
  announce(word, `${meaning}. ${done}`);
}
let playing;
async function sayWord(path, body, word, problem) {
  problem.textContent = '';
  const res = await post(path, body);
  if (!res.ok) { problem.textContent = res.error || "Couldn't reach the site."; announce(word, problem.textContent); return; }
  const { clip, lang: code, text } = res.body;
  const voice = () => {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: code }));
  };
  if (!clip) return voice();
  playing?.pause();
  playing = new Audio(`/api/audio/${clip}.mp3`);
  playing.play().catch(err => { if (err.name !== 'NotAllowedError') voice(); });
}

/** One request. Resolves {ok, body} or {ok: false, status, error, retry}; every kind of failure looks the same to the caller. */
async function call(path, readable) {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lang: cfg.lang, level: cfg.level, register: cfg.register, correction: cfg.correction, partner: cfg.partner,
        ...(cfg.own ? { own: cfg.own } : { scenario: cfg.scenario }), turns: turns.slice(-30) }) });
    let body = null;
    try { body = await r.json(); } catch { /* not JSON */ }
    if (r.ok && body && readable(body)) return { ok: true, body };
    if (!body) return { ok: false, status: 0 };
    return { ok: false, status: r.status, error: body.error, retry: body.retry === true || r.status === 409 || r.status === 500 };
  } catch { return { ok: false, status: 0 }; }
}

/** Asks for the partner's next line (the opening when there are no turns). `mine` is the learner's pending bubble, if any. */
async function ask(mine) {
  pending = true;
  send_.setAttribute('aria-disabled', 'true');
  writing = el('p', 'bubble them writing');
  writing.lang = 'en';   // the log is in the target language; this line is English UI
  writing.append(withLang(el('span', '', cfg.name), cfg.lang), document.createTextNode(' is typing…'));
  log.append(writing); toEnd(writing);
  const res = await call('/api/chat/reply', b => typeof b.reply === 'string' && typeof b.en === 'string' && Array.isArray(b.groups));
  showTimer();   // a background tab can skip ticks: this ends the talk if 0:00 passed while waiting
  pending = false; send_.removeAttribute('aria-disabled');
  writing.remove(); writing = null;
  if (res.ok) {
    turns.push({ who: 'partner', text: res.body.reply, en: res.body.en, ruby: res.body.ruby });   // the server only reads text, and a recap's ruby; a saved word needs them
    bubbleThem(res.body);
    if (over) showOver();
    return;
  }
  const msg = res.error || "Couldn't reach the site.";
  if (over) { showOver(msg); return; }   // the talk is ending anyway: no Retry, nothing goes back into the field
  if (mine) {
    turns.pop(); mine.bubble.remove();
    input.value = [mine.text, input.value].filter(Boolean).join(' ').slice(0, MAX);
    if (!turns.some(t => t.who === 'learner')) resetTimer();
  }
  if (!mine && turns.length === 0 && !(res.status === 0 || res.retry)) { backToSetup(msg); return; }
  strip(msg, res.status === 0 || res.retry);
}

function submit() {
  showTimer();   // same: never send after 0:00
  if (over || pending) return;
  const text = oneLine(input.value).trim();
  if (!text) return;
  input.value = '';
  clearStrip();
  turns.push({ who: 'learner', text });
  const mine = { text, bubble: bubbleMe(text) };
  if (!deadline) { deadline = Date.now() + MS; tick = setInterval(showTimer, 250); showTimer(); }
  ask(mine);
}

$('composer').addEventListener('submit', e => { e.preventDefault(); submit(); });
input.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey) return;
  // Japanese or Pinyin input: that Enter confirms the conversion. Both checks stay, since Safari sends the Enter that
  // ends a composition after compositionend, with isComposing false but keyCode 229 (F9).
  if (e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  submit();
});
$('retry').addEventListener('click', () => {
  if (recapFailed) { askRecap(); return; }
  if (pending || over) return;
  if (input.value.trim()) submit();
  else if (!turns.length) { clearStrip(); ask(); }
});

// The end: the clock reaching 0:00 and End now are the same path.
function finish() {
  if (over) return;
  over = true;
  stopTimer();
  $('end').hidden = true;
  clearStrip();
  if (!pending) showOver();   // else ask() calls showOver() when the pending reply lands
}
function showOver(error) {
  removeEventListener('beforeunload', beforeUnload);
  talk.classList.add('ended');
  clearStrip();
  $('composer').hidden = true;
  $('over-note').textContent = error ? ` ${error}` : '';
  $('over').hidden = false; $('again').hidden = false;
  $('again-btn').focus();
  if (turns.some(t => t.who === 'learner')) askRecap();   // nothing to read in a talk the learner never joined
}

// Ticket 73: the recap, in place of the Talk over block. Feedback only: nothing is rated or saved (PL8).
async function askRecap() {
  const run = ++recapRun;
  recapFailed = false;
  clearStrip();
  $('over-note').textContent = ' Reading your talk…';
  $('again-btn').focus();   // Retry goes away under the keyboard's focus
  const res = await call('/api/chat/recap', b => typeof b.well === 'string' && Array.isArray(b.mistakes) && Array.isArray(b.words));
  if (run !== recapRun) return;   // Start another came first
  if (res.ok) { showRecap(res.body); return; }
  $('over-note').textContent = '';
  recapFailed = true;
  strip(res.error || "Couldn't reach the site.", res.status === 0 || res.retry);
}
function showRecap({ well, mistakes, words }) {
  $('well').textContent = well;
  $('mistakes').replaceChildren(...mistakes.map(mistake));
  $('mistakes').hidden = !mistakes.length; $('no-mistakes').hidden = mistakes.length > 0;
  $('recwords').replaceChildren(...words.map(recapWord));
  $('rec-words').hidden = !words.length;
  const waiting = [$('again-btn'), document.body].includes(document.activeElement);   // still where the page put it; anywhere else, it stays
  $('over').hidden = true; $('recap').hidden = false;
  $('recap-ready').textContent = 'Your feedback is ready.';
  if (waiting) $('recap-title').focus();
}
/** Ticket 96: a word the recap suggests. A tick saves it through the tap's route with the recap's meaning, so no second call; a failed save leaves it unticked and says so. */
function recapWord({ word, reading, meaning, text }) {
  const li = el('li', 'recword'), what = el('label', 'recword__what'), box = el('input'), said = el('span', 'recword__said'), note = el('p', 'wordcard__note recword__note'), problem = el('p', 'wordcard__note recword__note');
  box.type = 'checkbox';
  said.append(wordHead('span', word, reading), el('span', 'recword__meaning', meaning));
  what.append(box, said);
  box.addEventListener('click', e => { if (box.hasAttribute('aria-disabled')) e.preventDefault(); });   // saved or saving: it stays. A disabled box would turn pale.
  box.addEventListener('change', async () => {
    box.setAttribute('aria-disabled', 'true');
    const { en, ruby } = turns.find(t => t.who === 'partner' && t.text === text) ?? {};
    const res = await post('/api/chat/word', { lang: cfg.lang, word, text, en, ruby, meaning });
    note.textContent = res.ok ? (res.body.saved ? 'Added to Words.' : 'Already saved.') : res.error || "Couldn't reach the site. Nothing was saved.";
    announce(word, note.textContent);
    if (!res.ok) { box.checked = false; box.removeAttribute('aria-disabled'); }
  });
  const say = el('button', 'btn btn--small');
  say.type = 'button'; say.setAttribute('aria-label', `Say the word ${word}`);
  say.append(el('span', 'btn__face', 'Say the word'));
  say.addEventListener('click', () => sayWord('/api/chat/say', { word }, word, problem));
  li.append(what, say, note, problem);
  return li;
}
/** One mistake, its parts labelled (R5). The lesson opens beside this page, since the recap lives only here. */
function mistake({ said, better, why, lesson, title }) {
  const dl = el('dl');
  dl.append(el('dt', '', 'You said'), withLang(el('dd', '', said), cfg.lang), el('dt', '', 'Better'), withLang(el('dd', '', better), cfg.lang), el('dt', '', 'Why'), el('dd', 'why', why));
  const li = el('li', 'mistake');
  li.append(dl);
  if (lesson !== 'none') {
    const a = el('a', '', `${title} ↗`);
    a.href = `/grammar/${cfg.lang}/guide/${encodeURIComponent(lesson)}`;
    a.target = '_blank'; a.rel = 'noopener';
    a.setAttribute('aria-label', `${title}, opens in a new tab`);
    li.append(a);
  }
  return li;
}
$('end').addEventListener('click', finish);
$('again-btn').addEventListener('click', () => backToSetup());

fetch('/api/chat/setup').then(r => r.json()).then(d => {
  data = d;
  if (!d.langs?.length) { $('setup-note').textContent = 'Chat has no languages yet.'; $('setup-note').hidden = false; return; }
  defaults();
  setup.hidden = false;
  renderSetup();
}).catch(() => { $('setup-note').textContent = "Couldn't reach the site."; $('setup-note').hidden = false; });
