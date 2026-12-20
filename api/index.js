// The hosted site's one Vercel Function: the same server as on the Mac, with its data in Supabase (lib/supabase.js), Claude
// over the Messages API (lib/claude.js apiAsk), clips and raw dictionaries in Storage buckets, and /tmp as its disk.
// The pages in web/ are served by Vercel's CDN (vercel.json outputDirectory); this function answers /api/* and /grammar/*.
// Access (20261206): logins with Supabase Auth (lib/site.js); each person gets their own row and their own server. Henri
// (OWNER_USER_ID) alone uses the env keys and sees University; others bring their own keys or use the site without AI.
import { createServer } from '../server.js';
import { fromEnv, client, docStore, sentencesOf } from '../lib/supabase.js';
import { apiAsk, ModelError } from '../lib/claude.js';
import { unpack, BUCKET } from '../lib/raw.js';
import { authClient } from '../lib/auth.js';
import { keyStore, masterKey, DAILY_CALLS } from '../lib/keys.js';
import { createSite } from '../lib/site.js';

export const config = { maxDuration: 300 };

/** The hosts this deployment answers to: ALLOWED_HOSTS (comma separated) and the URLs Vercel names for it. */
export function hostsOf(env = process.env) {
  const named = [env.ALLOWED_HOSTS?.split(','), env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL, env.VERCEL_URL].flat();
  return [...new Set(named.map(h => h?.trim()).filter(Boolean))];
}

/** A rewrite hands the original path over as `__path` (vercel.json); put it back, keeping the rest of the query. */
export function originalUrl(url) {
  const u = new URL(url, 'http://x');
  const path = u.searchParams.get('__path');
  if (path === null || !u.pathname.startsWith('/api/index')) return url;
  u.searchParams.delete('__path');
  return `${path.startsWith('/') ? path : `/${path}`}${u.search}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The Claude calls of one user: their key (the owner's falls back to ANTHROPIC_API_KEY, in lib/site.js), and for everyone
 * but the owner a daily cap. No key is a ModelError the page shows as it is: the rest of the site keeps working.
 */
export function askFor(user, ctx, keys, { make = apiAsk, today = () => new Date().toISOString().slice(0, 10) } = {}) {
  return async (request, options) => {
    const apiKey = ctx.keys.anthropic;
    if (!apiKey) throw new ModelError(user.owner ? 'No Anthropic API key is set for the hosted site.' : 'This needs your own Anthropic API key. Add it in Settings.', true);
    if (!user.owner && !(await keys.spend(user.id, today()))) throw new ModelError(`You’ve reached today’s limit of ${DAILY_CALLS} AI calls. It resets at midnight UTC.`, true);
    return make({ apiKey })(request, options);
  };
}

export async function build(env = process.env, { tmp = '/tmp', log = console.error } = {}) {
  const remote = fromEnv(env);
  if (!remote) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY must be set');
  const ownerId = env.OWNER_USER_ID?.trim().toLowerCase();
  if (!UUID.test(ownerId ?? '')) throw new Error('OWNER_USER_ID must be set to the owner’s Supabase user id');
  const db = client(remote);
  const bucket = (name, type) => ({ get: n => db.get(name, n), put: (n, bytes) => db.put(name, n, bytes, type) });
  const raw = await unpack(bucket(BUCKET), `${tmp}/raw`, undefined, log);
  const keys = keyStore(db, masterKey(env));
  if (!masterKey(env)) log('KEY_ENCRYPTION_KEY is missing or not 32 bytes of base64: users can\'t save keys');
  const audio = bucket('audio', 'audio/mpeg'), hosts = hostsOf(env);
  return createSite({
    auth: authClient(remote), keys, ownerId, hosts, log,
    // open sign-up (Henri, 20261206); SIGNUP=off closes it, MAX_USERS caps all accounts
    signup: env.SIGNUP?.trim() === 'off' ? false : { maxUsers: Number(env.MAX_USERS) > 0 ? Number(env.MAX_USERS) : 50, perAddress: 3 },
    ownerKeys: { anthropic: env.ANTHROPIC_API_KEY, elevenlabs: env.ELEVENLABS_API_KEY },
    serverFor: (user, ctx) => createServer({
      store: docStore(db, user.id, { seed: user.owner ? null : () => sentencesOf(db, ownerId) }), hosts, log, ...raw,
      ask: askFor(user, ctx, keys),
      // the getter reads the key at each clip, so a key saved in Settings counts at once; no file key on the hosted site
      speech: { get key() { return ctx.keys.elevenlabs; }, keyFile: `${tmp}/no-key`, audioDir: `${tmp}/audio`, remote: audio },
      ...(!user.owner && { universityDir: `${tmp}/no-university`, university: false }),   // University is the owner's class material
    }),
  });
}

let site = null;
export default async function handler(req, res) {
  try { site ??= build(); await site; } catch (err) {
    site = null;   // the next request tries again
    console.error(`start: ${err.message}`);
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ error: "The site can't start right now." }));
  }
  req.url = originalUrl(req.url);
  (await site).handle(req, res);
}
