// Asks Claude. On this Mac: through the Claude Code CLI (Henri's subscription, no API key), borrowed from Kern's lib/claude.js.
// Hosted (Vercel): through the Messages API with ANTHROPIC_API_KEY (`apiAsk`), since no CLI or login exists there.
// The child gets no tools, no settings, no plugins, no memory files and no saved session: it only answers in the given shape.
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, delimiter } from 'node:path';

export const MODEL = 'claude-sonnet-5-5';
const TIMEOUT = 120_000;
// Started from a GUI or a hook, PATH may lack the folders the CLI lives in.
const TOOL_PATH = [process.env.PATH, join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(delimiter);
// An empty folder outside ~/claude: with --setting-sources project the CLI would otherwise load the workspace's hooks.
const HOME_DIR = join(homedir(), 'claude-local', 'language-site', 'claude');
const NO_MEMORY = { CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };

/** `fatal`: asking again will not help (not logged in, CLI missing, stopped). */
export class ModelError extends Error {
  constructor(message, fatal = false) { super(message); this.fatal = fatal; }
}

/**
 * @param {{system: string, user: string, schema: object}} request
 * @param {{signal?: AbortSignal, bin?: string, cwd?: string, timeout?: number, effort?: 'low'|'medium'|'high'|'xhigh'|'max'}} [options]
 *   effort: the CLI's --effort, passed only when given (ticket 68, O10)
 * @returns {Promise<object>} the answer, already in the schema's shape
 */
export function ask({ system, user, schema }, { signal, bin = 'claude', cwd = HOME_DIR, timeout = TIMEOUT, effort } = {}) {
  // --safe-mode: the CLI otherwise loads the --plugin-dir mods it inherits through CLAUDE_CODE_PLUGIN_DIRS
  // and fetches the claude.ai connector list (probed on 2.1.299, 20261018).
  const args = ['-p', '--model', MODEL, '--output-format', 'json', '--tools', '', '--safe-mode', '--strict-mcp-config',
    '--setting-sources', 'project', '--disable-slash-commands', '--no-session-persistence',
    '--json-schema', JSON.stringify(schema), '--system-prompt', system, ...(effort ? ['--effort', effort] : [])];
  return new Promise((resolve, reject) => {
    mkdirSync(cwd, { recursive: true });
    const child = execFile(bin, args, { cwd, signal, timeout, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PATH: TOOL_PATH, ...NO_MEMORY } }, (err, stdout) => {
      if (signal?.aborted) return reject(new ModelError('Stopped.', true));
      if (err?.code === 'ENOENT') return reject(new ModelError('Claude Code was not found on this Mac.', true));
      if (err?.killed) return reject(new ModelError('Claude took too long to answer.'));
      let reply;
      try { reply = JSON.parse(stdout); } catch {}
      if (!reply || typeof reply !== 'object') return reject(new ModelError('Claude did not answer in a form the site can read.', Boolean(err)));
      if (reply.is_error || reply.subtype !== 'success')
        return reject(new ModelError(`Claude could not answer: ${String(reply.result ?? 'no reason given').slice(0, 200)}`, true));
      if (err) return reject(new ModelError('Claude Code stopped with an error.', true));
      if (!reply.structured_output || typeof reply.structured_output !== 'object')
        return reject(new ModelError('Claude did not answer in a form the site can read.'));
      resolve(reply.structured_output);
    });
    child.stdin.on('error', () => {});   // the CLI may exit before reading all of stdin
    child.stdin.end(user);
  });
}

// The hosted path. Plain fetch, no SDK: the site keeps to the standard library (project rule). The key goes only into the
// x-api-key header: never to the page, a log line or an error.
const API = 'https://api.anthropic.com/v1/messages';
const UNSUPPORTED = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern', 'maxItems', 'uniqueItems']);

/**
 * The CLI's schema as the Messages API takes it: no numeric, string-length or pattern constraints, no maxItems, minItems only
 * 0 or 1, oneOf as anyOf, and every object closed. The callers check the answer themselves (ModelError), so nothing is lost.
 */
export function apiSchema(schema) {
  if (Array.isArray(schema)) return schema.map(apiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (UNSUPPORTED.has(k)) continue;
    if (k === 'minItems' && v > 1) continue;
    if (k === 'properties' || k === '$defs' || k === 'definitions') out[k] = Object.fromEntries(Object.entries(v).map(([n, s]) => [n, apiSchema(s)]));
    else if (k === 'enum' || k === 'const' || k === 'required') out[k] = v;
    else out[k === 'oneOf' ? 'anyOf' : k] = apiSchema(v);
  }
  if (out.type === 'object' || out.properties) out.additionalProperties = false;
  return out;
}

/**
 * `ask` with the same contract, over the Messages API. Refusals fall back server-side (`fallbacks: 'default'`); a refusal
 * that stays one, a cut-off answer or one that is not JSON is a ModelError, as with the CLI.
 * @param {{apiKey: string, fetch?: Function, model?: string}} config
 */
export function apiAsk({ apiKey, fetch = globalThis.fetch, model = MODEL }) {
  return async function ask({ system, user, schema }, { signal, timeout = TIMEOUT, effort } = {}) {
    let res;
    try {
      res = await fetch(API, {
        method: 'POST', redirect: 'error',
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
        body: JSON.stringify({ model, max_tokens: 16000, system, messages: [{ role: 'user', content: user }],
          output_config: { format: { type: 'json_schema', schema: apiSchema(schema) }, ...(effort && { effort }) }, fallbacks: 'default' }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
      });
    } catch (err) {
      if (signal?.aborted) throw new ModelError('Stopped.', true);
      throw new ModelError(err?.name === 'TimeoutError' ? 'Claude took too long to answer.' : 'Claude could not be reached.');
    }
    if ([401, 403].includes(res.status)) throw new ModelError('The Anthropic API key was refused.', true);
    if (res.status === 429 || res.status >= 500) throw new ModelError(`Claude is busy right now (${res.status}).`);
    if (!res.ok) throw new ModelError(`Claude could not answer (${res.status}).`, true);
    let reply;
    try { reply = await res.json(); } catch { throw new ModelError('Claude did not answer in a form the site can read.'); }
    if (reply.stop_reason === 'refusal') throw new ModelError('Claude declined to answer this one.');
    if (reply.stop_reason === 'max_tokens') throw new ModelError('Claude\'s answer was cut off.');
    const text = (reply.content ?? []).find(b => b.type === 'text')?.text;
    let out;
    try { out = JSON.parse(text); } catch { throw new ModelError('Claude did not answer in a form the site can read.'); }
    if (!out || typeof out !== 'object') throw new ModelError('Claude did not answer in a form the site can read.');
    return out;
  };
}
