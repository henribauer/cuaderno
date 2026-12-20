// The site's data on Supabase, for the hosted site (Vercel). Standard library only: plain fetch to Supabase's REST and
// Storage APIs with the project's secret key, never supabase-js. The key goes only into two request headers: never to the
// page, a log line or an error. Row Level Security is on with no policies, so the public key reads nothing.
//
// The data is one row of the table `docs`: `{id: 'main', version, data, state}`. `data` is data.json as it was, `state`
// the server's sessions. Every save names the version it read; a save over a newer one is refused (Stale), never merged.

/** A save found a newer version than the one it read: someone else saved in between. */
export class Stale extends Error {}
/** Supabase could not be reached or refused. Its message never holds the key. */
export class RemoteError extends Error {}

const ID = 'main';
const TIMEOUT = 20_000;

/** `{url, key}` from the environment, or null when either is missing (the site then runs on its file). */
export function fromEnv(env = process.env) {
  const url = env.SUPABASE_URL?.trim(), key = env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) return null;
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url.replace(/\/$/, ''))) throw new RemoteError('SUPABASE_URL must be https://<project>.supabase.co');
  return { url: url.replace(/\/$/, ''), key };
}

/** A small client: `rest(method, path, {body, prefer})` and Storage `get(bucket, name)` / `put(bucket, name, bytes, type)`. */
export function client({ url, key, fetch = globalThis.fetch }) {
  const auth = { apikey: key, authorization: `Bearer ${key}` };
  async function call(path, init, what) {
    let res;
    try { res = await fetch(`${url}${path}`, { ...init, headers: { ...auth, ...init.headers }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) }); }
    catch { throw new RemoteError(`${what}: Supabase can't be reached`); }
    return res;
  }
  return {
    async rest(method, path, { body, prefer } = {}) {
      const res = await call(`/rest/v1/${path}`, {
        method, headers: { 'content-type': 'application/json', accept: 'application/json', ...(prefer && { prefer }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }, `${method} ${path.split('?')[0]}`);
      if (!res.ok) throw new RemoteError(`${method} ${path.split('?')[0]}: Supabase answered ${res.status}`);
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    },
    /** The object's bytes, or null when there is none. */
    async get(bucket, name) {
      const res = await call(`/storage/v1/object/${bucket}/${encodeURI(name)}`, { method: 'GET' }, `get ${bucket}`);
      if (res.status === 404 || res.status === 400) return null;   // Storage answers 400 for a missing object
      if (!res.ok) throw new RemoteError(`get ${bucket}: Supabase answered ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },
    /** Makes a private bucket unless it is there. */
    async bucket(id) {
      const res = await call('/storage/v1/bucket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, name: id, public: false }) }, `bucket ${id}`);
      if (res.ok || res.status === 409) return;
      const text = await res.text().catch(() => '');
      if (res.status === 400 && /already exists|Duplicate/i.test(text)) return;
      throw new RemoteError(`bucket ${id}: Supabase answered ${res.status}`);
    },
    /** The names in a bucket (one page of up to 10,000). */
    async list(bucket) {
      const res = await call(`/storage/v1/object/list/${bucket}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 10000, offset: 0 }) }, `list ${bucket}`);
      if (!res.ok) throw new RemoteError(`list ${bucket}: Supabase answered ${res.status}`);
      return (await res.json()).map(o => o.name);
    },
    async put(bucket, name, bytes, type) {
      const res = await call(`/storage/v1/object/${bucket}/${encodeURI(name)}`, { method: 'POST', headers: { 'content-type': type, 'x-upsert': 'true' }, body: bytes }, `put ${bucket}`);
      if (!res.ok) throw new RemoteError(`put ${bucket}: Supabase answered ${res.status}`);
    },
  };
}

/**
 * One user's row: `version()` reads only the version, `load()` the whole row, `save({data, state}, version)` writes what
 * it is given if the row is still at `version` and returns the new version. `id` is the user's id (Supabase Auth), or
 * 'main' for the one-user site before logins. A missing row is created: empty, plus `seed()`'s sentences when given
 * (a new user starts with the owner's seeded sentences, never their cards or log).
 */
export function docStore(db, id = ID, { seed = null } = {}) {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id)) throw new TypeError('docStore: bad id');
  const row = `docs?id=eq.${id}`;
  const user = UUID.test(id) ? { user_id: id } : {};
  return {
    async version() {
      const rows = await db.rest('GET', `${row}&select=version`);
      return rows[0]?.version ?? null;
    },
    async load() {
      const rows = await db.rest('GET', `${row}&select=version,data,state`);
      if (rows[0]) return rows[0];
      const sentences = seed ? await seed() : [];
      const fresh = { id, ...user, version: 0, data: { cards: [], log: [], sentences }, state: {} };
      await db.rest('POST', 'docs', { body: fresh, prefer: 'resolution=ignore-duplicates,return=minimal' });
      return (await db.rest('GET', `${row}&select=version,data,state`))[0];
    },
    async save(change, version) {
      const rows = await db.rest('PATCH', `${row}&version=eq.${version}`, { body: { ...change, version: version + 1, updated_at: new Date().toISOString() }, prefer: 'return=representation' });
      if (!Array.isArray(rows) || rows.length !== 1) throw new Stale('Your progress changed in another tab or device. Reload the page.');
      return version + 1;
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The seeded sentences in a user's row (the owner's), for a new user's first row. `[]` when there is none. */
export async function sentencesOf(db, id) {
  const rows = await db.rest('GET', `docs?id=eq.${id}&select=sentences:data->sentences`);
  return Array.isArray(rows?.[0]?.sentences) ? rows[0].sentences : [];
}

/**
 * The tables, for the SQL editor or a migration. RLS on everywhere; only the secret key (the server) reaches them, and
 * anon/authenticated have no grants. The docs policies are a second line: if a public key were ever used, a signed-in
 * user still could read and change only their own row. Keys and usage have no policy at all.
 */
export const SCHEMA = `create table if not exists public.docs (
  id text primary key,
  version integer not null default 0,
  data json not null,   -- json, not jsonb: kept as written, key order included
  state json not null default '{}'::json,
  updated_at timestamptz not null default now()
);
alter table public.docs enable row level security;`;

/** Logins (20261206): run once, after SCHEMA. Replace <OWNER_ID> with Henri's user id from scripts/users.js add. */
export const MULTI_USER = `alter table public.docs add column if not exists user_id uuid unique references auth.users (id) on delete cascade;
-- an empty owner row made by a sign-in before this ran is dropped, so Henri's real row can take its id
delete from public.docs where id = '<OWNER_ID>' and json_array_length(data->'cards') = 0 and exists (select 1 from public.docs where id = 'main');
update public.docs set id = '<OWNER_ID>', user_id = '<OWNER_ID>' where id = 'main';
drop policy if exists own_doc_read on public.docs;
drop policy if exists own_doc_write on public.docs;
create policy own_doc_read on public.docs for select to authenticated using (user_id = auth.uid());
create policy own_doc_write on public.docs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.docs from anon, authenticated;

create table if not exists public.user_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('anthropic', 'elevenlabs')),
  ciphertext text not null, iv text not null, tag text not null,
  last4 text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, provider)
);
alter table public.user_keys enable row level security;
revoke all on public.user_keys from anon, authenticated;

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;`;
