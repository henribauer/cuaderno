import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';
import { usages } from '../scripts/seed.js';
import { render } from '../lib/markdown.js';

const PAGE = readFileSync(new URL('../grammar/zh/bu-mei.md', import.meta.url), 'utf8');
const IDS = ['bu-shi', 'bu-other', 'mei-past', 'mei-you'];

let server, port;
before(async () => {
  server = createServer({ ...noPractice(), dataFile: join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json') });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

const get = path => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, res => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
  }).on('error', reject);
});

test('B1: the 不 vs 没 page is served under its own language, usages in order', async () => {
  const r = await get('/grammar/zh/bu-mei');
  assert.equal(r.status, 200);
  assert.ok(r.body.includes('<title>不 vs 没 · 中文</title>'));
  assert.ok(r.body.includes('<p class="brand" lang="zh">中文</p>'));
  const shown = [...r.body.matchAll(/<li><code>([a-z-]+)<\/code>/g)].map(m => m[1]).filter(id => IDS.includes(id));
  assert.deepEqual(shown, IDS);
  assert.deepEqual(usages(PAGE).map(u => u.id), IDS);
});

test('B2: the page names its 2025 exam level once, on a line of its own, with the syllabus linked (G11)', () => {
  const lines = PAGE.split('\n').filter(l => /\bHSK\b/.test(l));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^HSK [1-9] in the \[2025 exam syllabus \(PDF\)\]\(https:\/\/[^)\s]+\.pdf\)\.$/);
});

test('B3: no paragraph wraps: the renderer would put a space into the Chinese', () => {
  for (const block of PAGE.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean)) {
    const lines = block.split('\n');
    assert.ok(lines.length === 1 || lines.every(l => l.startsWith('- ')), block);
  }
});

test('B4: Tatoeba is credited and AllSet is the further reading', () => {
  assert.ok(PAGE.includes('[Tatoeba](https://tatoeba.org)'));
  assert.ok(PAGE.includes('[CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)'));
  assert.match(PAGE, /\]\(https:\/\/resources\.allsetlearning\.com\/chinese\/grammar\/ASGRJ1BI\) in the AllSet Learning Chinese Grammar Wiki\./);
});

test('every Chinese character on the page is in a lang="zh" element (design review 55, WCAG 3.1.2)', () => {
  const html = render(PAGE, { lang: 'zh' });
  const rest = html.replace(/<(strong|i) lang="zh">[^<]*<\/\1>/g, '');
  assert.doesNotMatch(rest, /\p{Script=Han}/u);
});
