// The API keys users add in Settings (hosted site only). Encrypted with AES-256-GCM under KEY_ENCRYPTION_KEY, a Vercel env
// var that never reaches Supabase, and kept in the table `user_keys` (RLS on, no policy: only the secret key reads it).
// A key is decrypted only inside the request that needs it. It never goes back to the page (Settings shows `…ab12`), into
// a log line or an error.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { MODEL } from './claude.js';

export const PROVIDERS = ['anthropic', 'elevenlabs'];
const SHAPE = { anthropic: /^sk-ant-[A-Za-z0-9_-]{20,200}$/, elevenlabs: /^(sk_)?[A-Za-z0-9]{20,120}$/ };
export const DAILY_CALLS = 200;   // per user and day, own key or not: a bug or a stuck page can't run up a bill

export class KeyError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** The 32-byte master key from KEY_ENCRYPTION_KEY (base64), or null when it is missing or the wrong size. */
export function masterKey(env = process.env) {
  const raw = env.KEY_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  return key.length === 32 ? key : null;
}

/** `user_id` binds the ciphertext to its owner: a row copied to another user does not decrypt. */
export function seal(plain, master, userId) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', master, iv);
  cipher.setAAD(Buffer.from(userId));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return { ciphertext: ct.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}

export function open({ ciphertext, iv, tag }, master, userId) {
  const d = createDecipheriv('aes-256-gcm', master, Buffer.from(iv, 'base64'));
  d.setAAD(Buffer.from(userId));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ciphertext, 'base64')), d.final()]).toString('utf8');
}

/** A pasted key, trimmed and checked for its provider's shape. */
export function tidyKey(provider, value) {
  if (!PROVIDERS.includes(provider)) throw new KeyError('Unknown provider.', 404);
  const key = typeof value === 'string' ? value.trim() : '';
  if (!SHAPE[provider].test(key)) throw new KeyError(provider === 'anthropic' ? 'That doesn’t look like an Anthropic key (it starts with sk-ant-).' : 'That doesn’t look like an ElevenLabs key.');
  return key;
}

/**
 * Asks the provider whether the key works, with a call that costs nothing: Anthropic's token count, ElevenLabs' user
 * endpoint. A refusal is a KeyError; a provider that can't be reached is too, so a key is never saved unchecked.
 */
export async function checkKey(provider, key, { fetch = globalThis.fetch } = {}) {
  let res;
  try {
    res = provider === 'anthropic'
      ? await fetch('https://api.anthropic.com/v1/messages/count_tokens', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: 'hola' }] }),
      })
      : await fetch('https://api.elevenlabs.io/v1/user', { redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'xi-api-key': key } });
  } catch { throw new KeyError('The provider couldn’t be reached to check the key. Try again in a minute.', 503); }
  if (res.status === 401 || res.status === 403) throw new KeyError('The provider refused this key.');
  if (!res.ok && res.status !== 429) throw new KeyError(`The provider couldn’t check this key (${res.status}). Try again later.`, 503);
}

/**
 * The keys and the daily call count, in Supabase (`db` from lib/supabase.js client). Rows hold only ciphertext; `last4`
 * is the key's last four characters, all Settings ever shows.
 */
export function keyStore(db, master) {
  const enc = encodeURIComponent;
  return {
    /** `{anthropic?: string, elevenlabs?: string}`, decrypted. A row that does not decrypt (other master key) is left out. */
    async keys(userId) {
      if (!master) return {};
      const rows = await db.rest('GET', `user_keys?user_id=eq.${enc(userId)}&select=provider,ciphertext,iv,tag`);
      const out = {};
      for (const r of rows ?? []) try { out[r.provider] = open(r, master, userId); } catch { /* a stale master key: as if none */ }
      return out;
    },
    /** `{anthropic: '…ab12' | null, …}` for Settings. */
    async shown(userId) {
      const rows = await db.rest('GET', `user_keys?user_id=eq.${enc(userId)}&select=provider,last4`);
      return Object.fromEntries(PROVIDERS.map(p => [p, (rows ?? []).find(r => r.provider === p)?.last4 ?? null]));
    },
    async put(userId, provider, key) {
      if (!master) throw new KeyError('Keys can’t be saved on this site yet (no KEY_ENCRYPTION_KEY).', 503);
      const row = { user_id: userId, provider, ...seal(key, master, userId), last4: `…${key.slice(-4)}`, created_at: new Date().toISOString() };
      await db.rest('POST', 'user_keys?on_conflict=user_id,provider', { body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
    },
    async remove(userId, provider) {
      await db.rest('DELETE', `user_keys?user_id=eq.${enc(userId)}&provider=eq.${enc(provider)}`, { prefer: 'return=minimal' });
    },
    /** Counts one AI call for today (UTC); false when the day's limit is reached. Read-then-write: two calls at once may both pass, which is fine for a cap. */
    async spend(userId, day, most = DAILY_CALLS) {
      const rows = await db.rest('GET', `ai_usage?user_id=eq.${enc(userId)}&day=eq.${day}&select=calls`);
      const calls = rows?.[0]?.calls ?? 0;
      if (calls >= most) return false;
      await db.rest('POST', 'ai_usage?on_conflict=user_id,day', { body: { user_id: userId, day, calls: calls + 1 }, prefer: 'resolution=merge-duplicates,return=minimal' });
      return true;
    },
  };
}
