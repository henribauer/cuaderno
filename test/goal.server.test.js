import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { noPractice } from './helpers.js';

// 20261208: the daily goal and its cue, set in Settings.
const NOW = new Date('2026-10-21T08:00:00Z');
const open = [];
after(() => { for (const s of open) s.close(); });

async function start(data) {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-')), 'data.json');
  writeFileSync(file, JSON.stringify(data));
  const server = createServer({ ...noPractice(), dataFile: file, ask: async () => assert.fail('no model call'), now: () => NOW, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  open.push(server);
  const port = server.address().port, host = `127.0.0.1:${port}`;
  const call = (method, path, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host, origin: `http://${host}`, 'content-type': 'application/json' } },
      res => { let t = ''; res.on('data', c => (t += c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t, body: /json/.test(res.headers['content-type']) ? JSON.parse(t) : t })); });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  return { call, file };
}

test('GS1: POST /api/goal saves the goal from today, in the page\'s zone, with its cue; GET reads it back', async () => {
  const { call, file } = await start({ cards: [], log: [], sentences: [] });
  const r = await call('POST', '/api/goal', { answers: 20, cue: '  after   my morning coffee ', tz: 'Europe/Berlin' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.goal, { answers: 20, since: '2026-10-21', cue: 'after my morning coffee' });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).goal, r.body.goal);
  assert.deepEqual((await call('GET', '/api/goal')).body, { goal: r.body.goal, choices: [10, 20, 40] });
  const bob = (await call('GET', '/api/bob?tz=Europe%2FBerlin')).body;
  assert.equal(bob.goal, 20);
  assert.equal(bob.cue, 'after my morning coffee');
});

test('GS2: changing only the cue keeps the day the goal started; null takes the goal away', async () => {
  const { call } = await start({ cards: [], log: [], sentences: [], goal: { answers: 10, since: '2026-10-01' } });
  assert.equal((await call('POST', '/api/goal', { answers: 10, cue: 'on the U-Bahn' })).body.goal.since, '2026-10-01');
  assert.equal((await call('POST', '/api/goal', { answers: 20 })).body.goal.since, '2026-10-21');
  assert.deepEqual((await call('POST', '/api/goal', { answers: null })).body, { goal: null });
  assert.equal((await call('GET', '/api/bob')).body.goal, null);
});

test('GS3: a goal that is no choice, or a cue that is too long, is refused and saves nothing', async () => {
  const { call, file } = await start({ cards: [], log: [], sentences: [] });
  assert.equal((await call('POST', '/api/goal', { answers: 7 })).status, 400);
  assert.equal((await call('POST', '/api/goal', { answers: 10, cue: 'x'.repeat(61) })).status, 400);
  assert.equal('goal' in JSON.parse(readFileSync(file, 'utf8')), false);
});

test('GS4 (20261208): the reminder is a daily calendar event at the given time in the given zone, its title the goal\'s cue; a bad time is 400', async () => {
  const { ics } = await import('../lib/reminder.js');
  const now = new Date('2026-12-08T23:30:00Z');   // already the 9th in Berlin
  const text = ics({ time: '07:45', tz: 'Europe/Berlin', cue: 'after coffee; then, go', site: 'https://x.example/', now });
  const lines = text.split('\r\n');
  assert.ok(lines.includes('DTSTART;TZID=Europe/Berlin:20261209T074500'), 'the day in the learner\'s own zone');
  assert.ok(lines.includes('RRULE:FREQ=DAILY'));
  assert.ok(lines.includes('SUMMARY:Cuaderno: practice after coffee\\; then\\, go'), 'text escaped');
  assert.ok(lines.every(l => l.length <= 75), 'folded');
  assert.equal(text.endsWith('END:VCALENDAR\r\n'), true);
  assert.match(ics({ time: '19:00', now }), /SUMMARY:Cuaderno: daily practice/);
  for (const time of ['7:45', '24:00', '12:60', '', undefined]) assert.throws(() => ics({ time, now }), RangeError, String(time));
});

test('GS5: GET /api/goal/reminder.ics downloads the event with the saved cue, and writes nothing', async () => {
  const { call, file } = await start({ cards: [], log: [], sentences: [], goal: { answers: 10, since: '2026-10-21', cue: 'after lunch' } });
  const before = readFileSync(file, 'utf8');
  const r = await call('GET', '/api/goal/reminder.ics?time=13:30&tz=Europe%2FBerlin');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^text\/calendar/);
  assert.match(r.headers['content-disposition'], /attachment; filename="practice-reminder.ics"/);
  assert.match(r.text, /DTSTART;TZID=Europe\/Berlin:20261021T133000/);
  assert.match(r.text, /SUMMARY:Cuaderno: practice after lunch/);
  assert.equal((await call('GET', '/api/goal/reminder.ics?time=25:00')).status, 400);
  assert.equal(readFileSync(file, 'utf8'), before);
});
