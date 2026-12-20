// The hosted site with logins (20261206): one front that signs people in and hands each request to that person's own
// server (server.js createServer, with their own row in Supabase). Who someone is comes only from the verified access
// token in an HttpOnly cookie, never from the request's body or query. Standard library only.
//
// Routes answered here, before any user's server:
//   POST /api/auth/signup {email, password}   POST /api/auth/login {email, password}   POST /api/auth/logout   GET /api/me
//   PUT/DELETE /api/keys/<anthropic|elevenlabs>   POST /api/account/password   DELETE /api/account
// Everything else under /api/ and /grammar/ needs a session and goes to the user's server. The owner (Henri) alone
// reaches the University routes: that course is built from his class material.
import http from 'node:http';
import { Refusal, refuse } from './refusal.js';
import { send, guard, readJson, HEADERS } from '../server.js';
import { AuthError, cookies, sessionCookies, ACCESS, REFRESH, same } from './auth.js';
import { KeyError, PROVIDERS, tidyKey, checkKey } from './keys.js';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
const MOST_SERVERS = 12;   // users' servers kept per instance; an evicted one reloads its row on the next request
const OWNER_ONLY = /^\/api\/university(\/|$)/;

/**
 * @param {{auth: ReturnType<import('./auth.js').authClient>, keys: ReturnType<import('./keys.js').keyStore>, ownerId: string,
 *   hosts: string[], serverFor: (user: {id: string, owner: boolean}, ctx: {keys: object}) => http.Server,
 *   ownerKeys?: {anthropic?: string, elevenlabs?: string}, check?: typeof checkKey, log?: Function, keysTtl?: number, now?: () => number,
 *   signup?: false | {maxUsers: number, perAddress: number}}} options
 * signup (Henri, 20261206: open sign-up): anyone may make an account with email and password, made through the admin API
 * (Supabase's own sign-ups stay off, so no email is sent). `maxUsers` caps all accounts; `perAddress` caps new accounts
 * per client address and hour on this instance. false turns sign-up off.
 */
export function createSite({ auth, keys, ownerId, hosts, serverFor, ownerKeys = {}, check = checkKey, log = console.error, keysTtl = 30_000, now = () => Date.now(), signup = false }) {
  if (!ownerId) throw new Error('OWNER_USER_ID must be set');
  const recent = new Map();   // client address → times of its sign-ups this past hour (this instance only)
  /** Whether this address may make another account now; counts it when it may. */
  function allowed(address) {
    const hour = now() - 3_600_000, times = (recent.get(address) ?? []).filter(t => t > hour);
    if (times.length >= signup.perAddress) { recent.set(address, times); return false; }
    recent.set(address, [...times, now()]);
    if (recent.size > 10_000) recent.delete(recent.keys().next().value);
    return true;
  }
  /** Vercel puts the client's address in x-real-ip / x-forwarded-for; elsewhere the socket's. */
  const addressOf = req => String(req.headers['x-real-ip'] ?? req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
  const servers = new Map();   // user id → {server, ctx}
  /** The user's server and its context; the context's keys are re-read every `keysTtl` (another instance may have changed them). */
  async function seat(user, fresh = false) {
    let seat = servers.get(user.id);
    if (!seat) {
      const ctx = { keys: {}, read: 0 };
      seat = { ctx, server: serverFor(user, ctx) };
      servers.set(user.id, seat);
      if (servers.size > MOST_SERVERS) servers.delete(servers.keys().next().value);
    } else { servers.delete(user.id); servers.set(user.id, seat); }   // most recent last
    if (fresh || now() - seat.ctx.read > keysTtl) {
      // the owner's own env keys stand in where he has saved none; nobody else ever gets them
      const own = await keys.keys(user.id);
      seat.ctx.keys = user.owner ? { ...pick(ownerKeys), ...own } : own;
      seat.ctx.read = now();
    }
    return seat;
  }
  const pick = o => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim()]));

  /** The signed-in user, refreshing an expired access token when a refresh token is there. Null when nobody is signed in. */
  async function whoIs(req, res) {
    const c = cookies(req.headers.cookie);
    if (c[ACCESS]) {
      try { return { ...(await auth.user(c[ACCESS])), token: c[ACCESS] }; } catch (err) { if (!(err instanceof AuthError) || err.status !== 401) throw err; }
    }
    if (!c[REFRESH]) return null;
    let session;
    try { session = await auth.refresh(c[REFRESH]); } catch (err) {
      if (!(err instanceof AuthError) || err.status !== 401) throw err;
      res.setHeader('set-cookie', sessionCookies(null));
      return null;
    }
    res.setHeader('set-cookie', sessionCookies(session));
    return { ...(await auth.user(session.access_token)), token: session.access_token };
  }
  const withOwner = u => u && { ...u, owner: u.id === ownerId };

  async function handle(req, res) {
    guard(req, hosts);
    const url = new URL(req.url, 'http://x'), { pathname } = url, route = `${req.method} ${pathname}`;
    if (route === 'POST /api/auth/signup') {
      if (!signup) refuse(404, 'Not found');
      const { email, password } = await readJson(req);
      if (typeof email !== 'string' || !EMAIL.test(email.trim())) refuse(400, 'Enter a valid email address.');
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) refuse(400, 'Use a password of at least 10 characters.');
      if (!allowed(addressOf(req))) refuse(429, 'Too many new accounts from here. Try again in an hour.');
      if ((await auth.listUsers()).length >= signup.maxUsers) refuse(403, 'The site has no room for new accounts right now.');
      const user = await auth.createUser(email.trim().toLowerCase(), password);
      log(`signup: new account ${user.id}`);   // the id only, never the email or password
      res.setHeader('set-cookie', sessionCookies(await auth.signIn(email.trim().toLowerCase(), password)));
      return send(res, 200, { ok: true });
    }
    if (route === 'POST /api/auth/login') {
      const { email, password } = await readJson(req);
      if (typeof email !== 'string' || !EMAIL.test(email.trim()) || typeof password !== 'string' || !password || password.length > 200) refuse(400, 'Enter your email and password.');
      const session = await auth.signIn(email.trim().toLowerCase(), password);
      res.setHeader('set-cookie', sessionCookies(session));
      return send(res, 200, { ok: true });
    }
    if (route === 'POST /api/auth/logout') {
      const token = cookies(req.headers.cookie)[ACCESS];
      if (token) await auth.signOut(token);
      res.setHeader('set-cookie', sessionCookies(null));
      return send(res, 200, { ok: true });
    }
    const user = withOwner(await whoIs(req, res));
    if (!user) {
      if (pathname.startsWith('/grammar/') && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(302, { ...HEADERS, location: '/login.html', 'cache-control': 'no-store' });
        return res.end();
      }
      refuse(401, 'Please sign in.');
    }
    if (route === 'GET /api/me') {
      const shown = await keys.shown(user.id);
      const { ctx } = await seat(user);
      return send(res, 200, { email: user.email, owner: user.owner, keys: shown, ai: Boolean(ctx.keys.anthropic), voice: Boolean(ctx.keys.elevenlabs) });
    }
    const key = /^\/api\/keys\/([a-z]+)$/.exec(pathname);
    if (key && (req.method === 'PUT' || req.method === 'DELETE')) {
      const provider = key[1];
      if (!PROVIDERS.includes(provider)) refuse(404, 'Not found');
      if (req.method === 'DELETE') await keys.remove(user.id, provider);
      else {
        const value = tidyKey(provider, (await readJson(req)).key);
        await check(provider, value);
        await keys.put(user.id, provider, value);
      }
      await seat(user, true);
      return send(res, 200, { keys: await keys.shown(user.id) });
    }
    if (route === 'POST /api/account/password') {
      const { password } = await readJson(req);
      if (typeof password !== 'string' || password.length < 10 || password.length > 200) refuse(400, 'Use at least 10 characters.');
      await auth.setPassword(user.token, password);
      return send(res, 200, { ok: true });
    }
    if (route === 'DELETE /api/account') {
      if (user.owner) refuse(403, 'The owner’s account can’t be deleted here.');
      const { confirm } = await readJson(req);
      if (!same(typeof confirm === 'string' ? confirm.trim().toLowerCase() : '', user.email.toLowerCase())) refuse(400, 'Type your email to confirm.');
      await auth.deleteUser(user.id);   // the rows go with it (on delete cascade)
      servers.delete(user.id);
      res.setHeader('set-cookie', sessionCookies(null));
      return send(res, 200, { ok: true });
    }
    if (!user.owner && OWNER_ONLY.test(pathname)) refuse(404, 'Not found');
    const { server } = await seat(user);
    server.emit('request', req, res);
  }

  const failed = (res, err) => {
    if (res.headersSent) return res.destroy();
    if (err instanceof Refusal || err instanceof AuthError || err instanceof KeyError) return send(res, err.status, { error: err.message });
    log(err.stack ?? String(err));
    send(res, 500, { error: 'Something went wrong inside the site.' });
  };
  const server = http.createServer((req, res) => { handle(req, res).catch(err => failed(res, err)); });
  server.handle = (req, res) => handle(req, res).catch(err => failed(res, err));
  return server;
}
