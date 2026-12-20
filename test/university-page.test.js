// Ticket 138: the University page's files are served with the CSP, keep the site's rules, and University follows Lessons in every nav.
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

test('the page, its script and the stylesheet are served with the CSP', async () => {
  for (const [path, type] of [['/university.html', /text\/html/], ['/university.js', /text\/javascript/], ['/lessons.css', /text\/css/]]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(r.type, type, path);
    assert.match(r.csp, /default-src 'self'/, path);
  }
});

test('no inline script, style or event attribute, no HTML from strings, no transition or animation', () => {
  const html = file('university.html'), js = file('university.js');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/);
  assert.doesNotMatch(html, /<style|\sstyle=|\son[a-z]+=/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|eval\(/);
  assert.doesNotMatch(js, /transition|animation/);
  const css = file('lessons.css'), from = css.indexOf('/* University (ticket 138)');
  assert.ok(from > 0, 'the University rules start at their comment');
  assert.doesNotMatch(css.slice(from), /transition|animation/);
});

test('University follows Lessons in every nav, grammar pages too, Words stays last, and only University’s own pages mark it current', async () => {
  assert.match(navOf((await get('/grammar/es/ser-estar')).text), /<a href="\/lessons\.html"[^>]*>Lessons<\/a><a href="\/university\.html">University<\/a>.*>Words<\/a><\/nav>$/s);
  const link = '<a href="/university.html">University</a>';
  for (const name of readdirSync(new URL('../web/', import.meta.url)).filter(n => n.endsWith('.html') && n !== 'login.html')) {
    const nav = navOf(file(name));
    assert.ok(nav.endsWith('>Words</a></nav>'), name);
    if (name === 'university.html' || name === 'import.html') {   // 20261206: the import is a page of University
      assert.match(nav, /<a href="\/lessons\.html">Lessons<\/a><a href="\/university\.html" aria-current="page">University<\/a>/);
      assert.equal(nav.match(/aria-current/g).length, 1);
    } else assert.match(nav, /<a href="\/lessons\.html"[^>]*>Lessons<\/a><a href="\/university\.html">University<\/a>/, name);
  }
});

test('ticket 139: a grammar row opens the practice page on its line, and that page leads back to the map', () => {
  assert.match(file('university.js'), /`\/practice\.html\?uni=\$\{encodeURIComponent\(id\)\}`/);
  const js = file('practice.js');
  assert.match(js, /const lesson = uni \? `uni\/\$\{uni\}` :/);
  assert.match(js, /const HOME = uni \? '\/university\.html' :/);
  assert.match(js, /if \(uni\) \{[^}]*'nav a\[href="\/university\.html"\]'\)\.setAttribute\('aria-current', 'page'\)/, 'the nav marks University there');
});
