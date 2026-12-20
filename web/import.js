// University import (20261206): pick a .pptx, read its text here (pptx.js), let Claude find the words and grammar, check
// them, add them. Everything from the server or the file goes in through textContent or an input's value.
import { slidesOf, DeckError } from '/pptx.js';

const $ = id => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const say = (id, text, error = false) => { const s = $(id); s.textContent = text; if (error) s.dataset.kind = 'error'; else delete s.dataset.kind; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
async function errorOf(res) { try { return (await res.json()).error ?? `The site answered ${res.status}.`; } catch { return `The site answered ${res.status}.`; } }

let deck = null, name = '';

$('file').addEventListener('change', async () => {
  deck = null;
  $('draft').disabled = true;
  $('draft').parentElement.hidden = false;
  $('review').hidden = true;
  say('read', ''); say('pick-status', '');
  const file = $('file').files[0];
  if (!file) return;
  if (!/\.pptx$/i.test(file.name)) { say('pick-status', file.name.endsWith('.ppt') ? 'This is an old .ppt file. Open it in PowerPoint or Keynote and save it as .pptx first.' : 'Pick a PowerPoint file (.pptx).', true); return; }
  say('read', 'Reading the slides…');
  try {
    deck = await slidesOf(await file.arrayBuffer());
  } catch (err) {
    say('read', '');
    say('pick-status', err instanceof DeckError ? err.message : 'The file could not be read.', true);
    return;
  }
  name = file.name;
  const withText = deck.filter(s => s.text).length, pictures = deck.filter(s => !s.text && s.pictures).length;
  say('read', `${plural(deck.length, 'slide')}, ${withText} with text.${pictures ? ` ${pictures === 1 ? '1 slide is only a picture; its words' : `${pictures} slides are only pictures; their words`} can’t be read yet.` : ''}`);
  if (!withText) { say('pick-status', 'None of the slides has text to read.', true); return; }
  $('draft').disabled = false;
});

$('draft').addEventListener('click', async () => {
  if (!deck) return;
  const b = $('draft');
  b.disabled = true;
  say('pick-status', 'Claude is reading the slides. A long deck takes a minute or two…');
  let res;
  try { res = await post('/api/university/import/draft', { name, slides: deck }); } catch { res = null; }
  b.disabled = false;
  if (!res) return say('pick-status', 'The site isn’t answering. Try again.', true);
  if (!res.ok) return say('pick-status', await errorOf(res), true);
  const d = await res.json();
  say('pick-status', '');
  showReview(d);
});

function check(row, on) {
  const c = el('input');
  c.type = 'checkbox'; c.checked = on;
  c.addEventListener('change', () => row.classList.toggle('is-off', !c.checked));
  row.classList.toggle('is-off', !on);
  return c;
}
function field(cls, value, label, lang) {
  const i = el('input', cls);
  i.type = 'text'; i.value = value; i.setAttribute('aria-label', label); i.autocomplete = 'off'; i.spellcheck = false;
  if (lang) i.lang = lang;
  return i;
}

function wordRow(w) {
  const row = el('li', 'imp__row');
  const box = check(row, w.status !== 'class');
  box.setAttribute('aria-label', `Add ${w.word}`);
  if (w.status === 'class') box.disabled = true;
  const sent = el('div', 'imp__sent');
  sent.append(field('', w.es, `Example sentence for ${w.word}`, 'es'), field('', w.en, `Its English`, 'en'));
  row.append(box, field('imp__word', w.word, 'Word', 'es'), field('imp__mean', w.meaning, `Meaning of ${w.word}`, 'en'), el('span', 'imp__slide', `slide ${w.slide}`), sent);
  if (w.status === 'class') row.append(el('span', 'imp__note', 'Already on a University line.'));
  if (w.status === 'saved') row.append(el('span', 'imp__note', 'You saved this word before. It moves here with its progress.'));
  row.read = () => {
    const [word, meaning] = row.querySelectorAll(':scope > input[type="text"]'), [es, en] = sent.querySelectorAll('input');
    return box.checked && !box.disabled ? { word: word.value, meaning: meaning.value, es: es.value, en: en.value } : null;
  };
  return row;
}

function topicRow(t) {
  const row = el('li', 'imp__row');
  const covered = t.lessons.length > 0;
  const box = check(row, covered);
  box.setAttribute('aria-label', `Add ${t.title}`);
  if (!covered) box.disabled = true;
  const title = field('imp__topic', t.title, 'Topic');
  row.append(box, title, el('span', 'imp__slide', `slide ${t.slide}`));
  row.append(el('span', 'imp__note', covered
    ? `Practised in ${t.lessons.map(l => `lesson ${l.lesson} (${plural(l.usages.length, 'use')})`).join(' and ')}.`
    : 'No lesson on the site practises this yet, so it can’t be added.'));
  row.read = () => (box.checked && !box.disabled ? { title: title.value, lessons: t.lessons } : null);
  return row;
}

function showReview(d) {
  $('part').value = name.replace(/\.pptx$/i, '').slice(0, 60);
  $('words').replaceChildren(...d.words.map(wordRow));
  $('topics').replaceChildren(...d.topics.map(topicRow));
  const fresh = d.words.filter(w => w.status !== 'class').length;
  say('words-sum', d.words.length ? `${plural(fresh, 'new word')}${fresh < d.words.length ? `, ${d.words.length - fresh} already in University` : ''}.` : 'No words found.');
  const covered = d.topics.filter(t => t.lessons.length).length;
  say('topics-sum', d.topics.length ? `${plural(d.topics.length, 'topic')}, ${covered} with practice on the site.` : 'No grammar topics found.');
  say('dropped', d.dropped ? `${plural(d.dropped, 'item')} Claude suggested didn’t pass the checks (not on its slide, or not in a form the site can use) and ${d.dropped === 1 ? 'is' : 'are'} left out.` : '');
  say('review-status', '');
  $('draft').parentElement.hidden = true;   // one primary button per screen: Add to University
  $('review').hidden = false;
  $('review-h').scrollIntoView({ block: 'start' });
  $('review-h').setAttribute('tabindex', '-1');
  $('review-h').focus({ preventScroll: true });
}

$('review').addEventListener('submit', async e => {
  e.preventDefault();
  const words = [...$('words').children].map(r => r.read()).filter(Boolean);
  const topics = [...$('topics').children].map(r => r.read()).filter(Boolean);
  if (!words.length && !topics.length) return say('review-status', 'Tick at least one word or topic.', true);
  const b = $('accept');
  b.disabled = true;
  say('review-status', 'Adding…');
  let res;
  try { res = await post('/api/university/import/accept', { name, part: $('part').value, words, topics }); } catch { res = null; }
  b.disabled = false;
  if (!res) return say('review-status', 'The site isn’t answering. Nothing was added. Try again.', true);
  if (!res.ok) return say('review-status', `Nothing was added. ${await errorOf(res)}`, true);
  const out = await res.json();
  const parts = [out.added.length && plural(out.added.length, 'new word'), out.marked.length && `${plural(out.marked.length, 'saved word')} moved over`, topics.length && plural(topics.length, 'grammar line')].filter(Boolean);
  $('done-text').textContent = `${out.import.part}: ${parts.join(', ')}. New words come in at most 20 a day with the rest of University.`;
  $('pick').hidden = true; $('review').hidden = true; $('done').hidden = false;
  $('done-h').setAttribute('tabindex', '-1');
  $('done-h').focus();
});
