// Ticket 92: the Words page's files are served with the CSP, keep the site's rules, and "Words" is in every page's nav.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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

test('the page, its script and its styles are served with the CSP', async () => {
  for (const [path, type] of [['/words.html', /text\/html/], ['/words.js', /text\/javascript/], ['/words.css', /text\/css/]]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(r.type, type, path);
    assert.match(r.csp, /default-src 'self'/, path);
  }
});

test('no inline script, style or event attribute, no HTML from strings; a polite live region is in the markup', () => {
  const html = file('words.html'), js = file('words.js');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/);
  assert.doesNotMatch(html, /<style|\sstyle=|\son[a-z]+=/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|eval\(/);
  assert.match(html, /id="live"[^>]*aria-live="polite"/);
  assert.match(html, /id="mute"[^>]*aria-pressed="false"/);
});

test('Words is in the nav of every page, grammar pages too, and only its own page is current', async () => {
  const link = '<a href="/words.html">Words</a>';
  for (const name of readdirSync(new URL('../web/', import.meta.url)).filter(n => n.endsWith('.html') && n !== 'words.html' && n !== 'login.html')) assert.ok(navOf(file(name)).endsWith(`${link}</nav>`), name);
  assert.ok(navOf(file('words.html')).includes('<a href="/words.html" aria-current="page">Words</a>'));
  assert.ok(navOf((await get('/grammar/es/ser-estar')).text).includes(link));
});
