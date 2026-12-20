import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ask, ModelError } from '../lib/claude.js';
import { fake, ok } from './helpers.js';

const REQUEST = { system: 'You sort sentences.', user: '{"id":1,"es":"Soy yo."}', schema: { type: 'object' } };

test('a request goes to the CLI with no tools, no settings, no plugins and no session, and the text on stdin', async () => {
  const cli = fake(ok({ sentences: [] }));
  assert.deepEqual(await ask(REQUEST, cli), { sentences: [] });
  const args = readFileSync(join(cli.dir, 'args'), 'utf8').split('\n');
  const after = flag => args[args.indexOf(flag) + 1];
  assert.equal(after('--tools'), '', 'an empty tool list');
  assert.equal(after('--setting-sources'), 'project');
  assert.equal(after('--output-format'), 'json');
  assert.equal(after('--system-prompt'), 'You sort sentences.');
  assert.equal(after('--json-schema'), '{"type":"object"}');
  // --safe-mode: without it the child loads the --plugin-dir mods it inherits through CLAUDE_CODE_PLUGIN_DIRS (probe 20261018).
  for (const flag of ['-p', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence']) assert.ok(args.includes(flag), flag);
  assert.equal(readFileSync(join(cli.dir, 'stdin'), 'utf8'), REQUEST.user);
});

test('O10: --effort goes to the CLI only when it is asked for', async () => {
  const args = async options => { const cli = fake(ok({})); await ask(REQUEST, { ...cli, ...options }); return readFileSync(join(cli.dir, 'args'), 'utf8').split('\n'); };
  const low = await args({ effort: 'low' });
  assert.equal(low[low.indexOf('--effort') + 1], 'low');
  assert.ok(!(await args({})).includes('--effort'));
});

test('the CLI\'s own refusals come back as a reason, and asking again is pointless', async () => {
  const cli = fake(`echo '${JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' })}'`);
  await assert.rejects(ask(REQUEST, cli), err => err instanceof ModelError && err.fatal && /Not logged in/.test(err.message));
});

test('an answer that is not the expected data is an error, never passed on', async () => {
  for (const script of ['echo "I would rather chat"', ok(null).replace('"structured_output":null', '"other":1'), 'echo "{}"; exit 1', 'exit 3'])
    await assert.rejects(ask(REQUEST, fake(script)), ModelError, script);
});

test('a CLI that prints null is an error, not a crash', async () => {
  await assert.rejects(ask(REQUEST, fake('echo null')), ModelError);
});

test('a CLI that fails is an error even when it printed an answer', async () => {
  await assert.rejects(ask(REQUEST, fake(`${ok({ sentences: [] })}\nexit 1`)), ModelError);
});

test('a missing CLI says so plainly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-cli-'));
  await assert.rejects(ask(REQUEST, { bin: join(dir, 'no-such-claude'), cwd: dir }), err => err.fatal && /not found/.test(err.message));
});

test('a request can be stopped, and one that hangs is given up on', async () => {
  const stop = new AbortController();
  const hanging = ask(REQUEST, { ...fake('sleep 30'), signal: stop.signal });
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(hanging, err => err.fatal && /Stopped/.test(err.message));
  await assert.rejects(ask(REQUEST, { ...fake('sleep 30'), timeout: 150 }), /too long/);
});

test('the CLI is told not to load memory files: Henri\'s personal notes have no place in a sort or a verdict', async () => {
  const cli = fake(`printf '%s' "$CLAUDE_CODE_DISABLE_CLAUDE_MDS,$CLAUDE_CODE_DISABLE_AUTO_MEMORY" > "$0.env"\n${ok({})}`);
  await ask(REQUEST, cli);
  assert.equal(readFileSync(cli.bin + '.env', 'utf8'), '1,1');
});
