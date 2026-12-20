// Logins for the hosted site (Supabase Auth), standard library only: plain fetch to Supabase Auth's REST API, and the
// access token checked here with node:crypto against the project's public keys (/auth/v1/.well-known/jwks.json).
// Tokens travel only in HttpOnly cookies, never to the page's script, a log line or an error. Sign-ups are off in
// Supabase: accounts are made by Henri with scripts/users.js (admin API, secret key).
import { createPublicKey, verify as verifySig, timingSafeEqual } from 'node:crypto';

/** Sign-in failed, or a token is missing, expired or forged. Its message is safe to show and to log. */
export class AuthError extends Error {
  constructor(message, status = 401) { super(message); this.status = status; }
}

const TIMEOUT = 15_000;
const JWKS_TTL = 10 * 60_000;   // Supabase's edge caches the set for 10 minutes too
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ACCESS = '__Host-ls_access';
export const REFRESH = '__Host-ls_refresh';
const REFRESH_AGE = 60 * 60 * 24 * 30;   // 30 days; Supabase may end a refresh token sooner
const SKEW = 30;   // seconds of clock difference allowed on exp

const b64url = s => Buffer.from(s, 'base64url');

/** `{name: value}` from a Cookie header. */
export function cookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** The Set-Cookie lines for a session from Supabase (`{access_token, refresh_token, expires_in}`), or the lines that clear it. */
export function sessionCookies(session) {
  const base = 'Path=/; HttpOnly; Secure; SameSite=Lax';
  if (!session) return [`${ACCESS}=; ${base}; Max-Age=0`, `${REFRESH}=; ${base}; Max-Age=0`];
  const age = Math.max(60, Math.min(Number(session.expires_in) || 3600, 24 * 3600));
  return [`${ACCESS}=${session.access_token}; ${base}; Max-Age=${age}`, `${REFRESH}=${session.refresh_token}; ${base}; Max-Age=${REFRESH_AGE}`];
}

/** A token's parts, or null when it is not three base64url parts with JSON in the first two. */
function parts(token) {
  if (typeof token !== 'string' || token.length > 8192) return null;
  const p = token.split('.');
  if (p.length !== 3 || !p.every(x => /^[A-Za-z0-9_-]+$/.test(x))) return null;
  try { return { header: JSON.parse(b64url(p[0])), claims: JSON.parse(b64url(p[1])), signed: `${p[0]}.${p[1]}`, sig: b64url(p[2]) }; } catch { return null; }
}

const ALGS = {
  ES256: (key, data, sig) => sig.length === 64 && verifySig('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig),
  RS256: (key, data, sig) => verifySig('sha256', data, key, sig),
};

/**
 * Checks a token's signature (with `keys`, a JWKS `{keys: [...]}`) and its claims. Returns `{id, email}` or throws AuthError.
 * HS256 (Supabase's legacy shared secret) is never accepted here; `authClient.user` asks the Auth server instead.
 */
export function checkToken(token, keys, { issuer, now = Date.now() } = {}) {
  const t = parts(token);
  if (!t) throw new AuthError('Please sign in.');
  const { header, claims } = t;
  const check = ALGS[header.alg];
  const jwk = keys?.keys?.find(k => k.kid === header.kid && k.alg === header.alg);
  if (!check || !jwk) throw new AuthError('Please sign in.');
  let ok = false;
  try { ok = check(createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(t.signed), t.sig); } catch { ok = false; }
  if (!ok) throw new AuthError('Please sign in.');
  const secs = now / 1000;
  if (typeof claims.exp !== 'number' || claims.exp + SKEW < secs) throw new AuthError('Your sign-in has expired.');
  if (issuer && claims.iss !== issuer) throw new AuthError('Please sign in.');
  if (claims.aud !== 'authenticated' && !(Array.isArray(claims.aud) && claims.aud.includes('authenticated'))) throw new AuthError('Please sign in.');
  if (claims.role !== 'authenticated' || !UUID.test(claims.sub ?? '')) throw new AuthError('Please sign in.');
  return { id: claims.sub.toLowerCase(), email: typeof claims.email === 'string' ? claims.email : '' };
}

/** Whether a token's alg is one checkToken verifies locally. */
const local = token => Boolean(ALGS[parts(token)?.header?.alg]);

/**
 * Supabase Auth over REST. `key` is the project's secret key (server only). Every method throws AuthError on a refusal,
 * with a message fit for the page; nothing it throws holds a token, a password or the key.
 */
export function authClient({ url, key, fetch = globalThis.fetch, now = () => Date.now() }) {
  const issuer = `${url}/auth/v1`;
  let jwks = null, fetched = 0;
  async function call(path, { method = 'GET', body, bearer } = {}) {
    let res;
    try {
      res = await fetch(`${url}/auth/v1/${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT),
        headers: { apikey: key, authorization: `Bearer ${bearer ?? key}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    } catch { throw new AuthError('Sign-in is unreachable right now. Try again in a minute.', 503); }
    const text = await res.text().catch(() => '');
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, ok: res.ok, json };
  }
  async function keys(force = false) {
    if (!force && jwks && now() - fetched < JWKS_TTL) return jwks;
    const r = await call('.well-known/jwks.json');
    if (r.ok && Array.isArray(r.json?.keys)) { jwks = r.json; fetched = now(); }
    return jwks ?? { keys: [] };
  }
  const session = r => {
    if (!r.ok || typeof r.json?.access_token !== 'string' || typeof r.json?.refresh_token !== 'string') return null;
    return { access_token: r.json.access_token, refresh_token: r.json.refresh_token, expires_in: r.json.expires_in };
  };
  return {
    issuer,
    /** `{id, email}` for a valid access token. Local check with the JWKS; an unknown kid refetches once; a legacy HS256 project asks the Auth server. */
    async user(token) {
      if (!parts(token)) throw new AuthError('Please sign in.');
      if (local(token)) {
        try { return checkToken(token, await keys(), { issuer, now: now() }); } catch (err) {
          const kid = parts(token).header.kid;
          if (!(await keys()).keys.some(k => k.kid === kid)) return checkToken(token, await keys(true), { issuer, now: now() });
          throw err;
        }
      }
      const r = await call('user', { bearer: token });
      if (r.status === 401 || r.status === 403) throw new AuthError('Please sign in.');
      if (!r.ok || !UUID.test(r.json?.id ?? '')) throw new AuthError('Sign-in is unreachable right now. Try again in a minute.', 503);
      return { id: r.json.id.toLowerCase(), email: r.json.email ?? '' };
    },
    async signIn(email, password) {
      const r = await call('token?grant_type=password', { method: 'POST', body: { email, password } });
      const s = session(r);
      if (s) return s;
      if (r.status === 429) throw new AuthError('Too many tries. Wait a few minutes.', 429);
      if (r.status >= 500) throw new AuthError('Sign-in is unreachable right now. Try again in a minute.', 503);
      throw new AuthError('That email and password don’t match.');
    },
    async refresh(refreshToken) {
      if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 4096) throw new AuthError('Please sign in.');
      const s = session(await call('token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }));
      if (!s) throw new AuthError('Please sign in.');
      return s;
    },
    async signOut(token) { await call('logout', { method: 'POST', bearer: token }).catch(() => {}); },
    async setPassword(token, password) {
      const r = await call('user', { method: 'PUT', bearer: token, body: { password } });
      if (r.status === 422) throw new AuthError('Choose a different password (it may be too weak or the same as before).', 422);
      if (!r.ok) throw new AuthError('The password could not be changed. Sign in again and retry.', r.status === 401 ? 401 : 503);
    },
    // Admin (secret key): scripts/users.js and account deletion.
    async createUser(email, password) {
      const r = await call('admin/users', { method: 'POST', body: { email, password, email_confirm: true } });
      if (r.ok && UUID.test(r.json?.id ?? '')) return { id: r.json.id, email: r.json.email };
      const code = r.json?.error_code ?? r.json?.code ?? '';
      if (code === 'email_exists' || /already (been )?registered|already exists/i.test(r.json?.msg ?? '')) throw Object.assign(new AuthError('An account with this email already exists. Sign in instead.', 409), { code: 'email_exists' });
      if (code === 'weak_password') throw Object.assign(new AuthError('That password is too weak. Choose a longer one.', 422), { code });
      if (code === 'email_address_invalid' || code === 'validation_failed') throw Object.assign(new AuthError('That email address isn’t accepted.', 400), { code });
      throw new AuthError(`The account could not be made (${r.status}${r.json?.msg ? `: ${r.json.msg}` : ''}).`, r.status >= 500 ? 503 : r.status);
    },
    async listUsers() {
      const r = await call('admin/users?per_page=1000');
      if (!r.ok) throw new AuthError(`The accounts could not be listed (${r.status}).`, r.status);
      return (r.json?.users ?? []).map(u => ({ id: u.id, email: u.email, last: u.last_sign_in_at ?? null }));
    },
    async adminSetPassword(id, password) {
      if (!UUID.test(id)) throw new AuthError('No such account.', 404);
      const r = await call(`admin/users/${id}`, { method: 'PUT', body: { password } });
      if (!r.ok) throw new AuthError(`The password could not be set (${r.status}).`, r.status);
    },
    async deleteUser(id) {
      if (!UUID.test(id)) throw new AuthError('No such account.', 404);
      const r = await call(`admin/users/${id}`, { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw new AuthError(`The account could not be deleted (${r.status}).`, r.status);
    },
  };
}

/** Same-length comparison of two strings, for a typed confirmation. */
export const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
