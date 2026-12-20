// Ticket 69: the practice page's files are served, and their markup keeps the site's rules (CSP, no inline script or style,
// no HTML from strings, text inputs that don't capitalise or correct). The page's behaviour is walked on a preview server.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';

let server, port;
before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-'));
  writeFileSync(join(dir, 'data.json'), JSON.stringify({ cards: [], log: [], sentences: [] }));
  server = createServer({ ...noPractice(), dataFile: join(dir, 'data.json'), log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

const get = path => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, res => {
  let text = '';
  res.on('data', c => (text += c));
  res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], csp: res.headers['content-security-policy'], text }));
}).on('error', reject));
const file = name => readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
const navOf = text => text.match(/<nav aria-label="Sections">.*?<\/nav>/s)[0];

test('U5: the page, its script and its styles are served with the CSP', async () => {
  for (const [path, type] of [['/practice.html', /text\/html/], ['/practice.js', /text\/javascript/], ['/practice.css', /text\/css/]]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(r.type, type, path);
    assert.match(r.csp, /default-src 'self'/, path);
  }
});

test('U5: no inline script or style, no event attributes; every text field turns capitalising, correcting and spell-checking off', () => {
  const html = file('practice.html');
  for (const tag of html.match(/<script\b[^>]*>/g)) assert.match(tag, /\bsrc="/, tag);
  assert.ok(!/<script[^>]*>\s*\S/.test(html.replace(/<script\b[^>]*src="[^"]*"[^>]*><\/script>/g, '')), 'a script with a body');
  assert.ok(!/\sstyle=/.test(html), 'style attribute');
  assert.ok(!/<style\b/.test(html), 'style element');
  assert.ok(!/\son[a-z]+=/.test(html), 'event attribute');
  const fields = html.match(/<(?:input|textarea)\b[^>]*>/g).filter(t => !/type="hidden"/.test(t));
  assert.equal(fields.length, 2, 'one text input and one textarea');
  for (const t of fields) for (const a of ['autocapitalize="off"', 'autocorrect="off"', 'spellcheck="false"', 'autocomplete="off"']) assert.ok(t.includes(a), `${t} lacks ${a}`);
  assert.ok(/<textarea[^>]*rows="3"[^>]*maxlength="300"/.test(html));
});

test('U5: practice.js builds nodes, never HTML from strings', () => {
  const js = file('practice.js');
  for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(']) assert.ok(!js.includes(bad), bad);
  for (const kind of ['choose', 'gap', 'translate', 'dictation', 'story', 'fix', 'own']) assert.match(js, new RegExp(`\\b${kind}[(:]`), kind);
  assert.ok(js.includes('playbackRate = slow ? 0.75 : 1'));
});

test('U5: its nav is the nav of every page', () => {
  assert.equal(navOf(file('practice.html')), navOf(file('review.html')));
  assert.ok(!/aria-current/.test(navOf(file('practice.html'))));
});

test('ticket 86: ruby.js is served and shared; review.js imports it and no longer defines it; practice.js looks up with the point', async () => {
  const r = await get('/ruby.js');
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/javascript/);
  for (const name of ['unfade', 'revealReadings', 'rubyPart', 'rubyOf']) assert.match(r.text, new RegExp(`export (?:const|function) ${name}\\b`), name);
  const review = file('review.js');
  assert.match(review, /import \{[^}]*\} from '\/ruby\.js'/);
  for (const name of ['rubyPart', 'rubyOf', 'unfade']) assert.ok(!new RegExp(`(?:function|const) ${name}\\b`).test(review), `review.js defines ${name}`);
  assert.match(file('practice.js'), /\/api\/lookup\?point=zh\/bu-mei&word=/);
});
