import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiAsk, apiSchema, ModelError, MODEL } from '../lib/claude.js';

// The hosted path to Claude (Messages API with ANTHROPIC_API_KEY). fetch is a stand-in: no test calls the API.
const KEY = 'sk-ant-test-0123456789';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const answer = out => json({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(out) }] });
const SCHEMA = { type: 'object', properties: { verdict: { type: 'string', enum: ['right', 'wrong'], maxLength: 5 }, notes: { type: 'array', maxItems: 3, minItems: 2, items: { type: 'object', properties: { n: { type: 'integer', minimum: 0 } }, required: ['n'] } }, either: { oneOf: [{ type: 'string', pattern: '^a' }, { type: 'null' }] } }, required: ['verdict'] };

test('apiSchema: drops what the API refuses, closes every object, keeps enums and required', () => {
  assert.deepEqual(apiSchema(SCHEMA), { type: 'object', properties: { verdict: { type: 'string', enum: ['right', 'wrong'] }, notes: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'], additionalProperties: false } }, either: { anyOf: [{ type: 'string' }, { type: 'null' }] } }, required: ['verdict'], additionalProperties: false });
  assert.equal(SCHEMA.properties.verdict.maxLength, 5);   // the caller's schema is untouched
});

test('a request: the model, the system prompt, the schema as structured output, effort only when asked, server-side fallbacks', async () => {
  const sent = [];
  const ask = apiAsk({ apiKey: KEY, fetch: async (url, init) => { sent.push({ url, ...init }); return answer({ verdict: 'right' }); } });
  assert.deepEqual(await ask({ system: 'Grade.', user: 'Yo soy.', schema: SCHEMA }, { effort: 'low' }), { verdict: 'right' });
  await ask({ system: 'Grade.', user: 'Yo soy.', schema: SCHEMA });
  const [first, second] = sent.map(r => ({ ...r, body: JSON.parse(r.body) }));
  assert.equal(first.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(first.headers['x-api-key'], KEY);
  assert.equal(first.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(first.redirect, 'error');
  assert.equal(first.body.model, MODEL);
  assert.equal(first.body.system, 'Grade.');
  assert.deepEqual(first.body.messages, [{ role: 'user', content: 'Yo soy.' }]);
  assert.equal(first.body.fallbacks, 'default');
  assert.deepEqual(first.body.output_config, { format: { type: 'json_schema', schema: apiSchema(SCHEMA) }, effort: 'low' });
  assert.equal('effort' in second.body.output_config, false);
  assert.equal(first.body.thinking, undefined);
});

test('what goes wrong becomes a ModelError that never holds the key; a refused key is fatal', async () => {
  const cases = [
    [json({ error: {} }, 401), true], [json({ error: {} }, 429), false], [json({ error: {} }, 529), false], [json({ error: {} }, 400), true],
    [json({ stop_reason: 'refusal', content: [] }), false], [json({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"ver' }] }), false],
    [json({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }), false],
  ];
  for (const [res, fatal] of cases) {
    const ask = apiAsk({ apiKey: KEY, fetch: async () => res });
    await assert.rejects(ask({ system: 's', user: 'u', schema: SCHEMA }), err => err instanceof ModelError && err.fatal === fatal && !err.message.includes(KEY));
  }
  const away = apiAsk({ apiKey: KEY, fetch: async () => { throw new Error(`ECONNRESET ${KEY}`); } });
  await assert.rejects(away({ system: 's', user: 'u', schema: SCHEMA }), err => err instanceof ModelError && !err.message.includes(KEY));
});
