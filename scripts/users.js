// Accounts for the hosted site (20261206). Sign-ups are off in Supabase, so Henri makes every account here, with the
// project's secret key (admin API). No email is sent: give the person the printed password yourself, by a private channel.
//
//   SUPABASE_URL=… SUPABASE_SECRET_KEY=… [OWNER_USER_ID=…] node scripts/users.js <command>
//     add <email>         makes an account and prints its id and a new password (the first one made is Henri's: OWNER_USER_ID)
//     list                every account, with its last sign-in
//     password <email>    sets and prints a new password (for "I forgot mine")
//     delete <email>      deletes the account; its progress and keys go with it. Never the owner.
//     sentences           copies the owner's seeded sentences that a user lacks into every other user's row (after a seed run)
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fromEnv, client, docStore, sentencesOf } from '../lib/supabase.js';
import { authClient } from '../lib/auth.js';

/** 20 characters from a 56-letter alphabet without look-alikes (about 116 bits). */
export function password() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return [...randomBytes(20)].map(b => abc[b % abc.length]).join('');
}

const findUser = async (auth, email) => {
  const u = (await auth.listUsers()).find(x => x.email?.toLowerCase() === email.trim().toLowerCase());
  if (!u) throw new Error(`No account for ${email}.`);
  return u;
};

export async function run(args, { env = process.env, fetch, say = console.log } = {}) {
  const remote = fromEnv(env);
  if (!remote) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY first.');
  const settings = { ...remote, ...(fetch && { fetch }) };
  const auth = authClient(settings), db = client(settings);
  const owner = env.OWNER_USER_ID?.trim().toLowerCase() ?? '';
  const [command, email] = args;
  if (['add', 'password', 'delete'].includes(command) && !email) throw new Error(`Usage: users.js ${command} <email>`);
  switch (command) {
    case 'add': {
      const pw = password(), u = await auth.createUser(email.trim().toLowerCase(), pw);
      say(`Account made for ${u.email}\n  id:       ${u.id}\n  password: ${pw}\nGive the password privately; they can change it in Settings.`);
      return u;
    }
    case 'list': {
      const users = await auth.listUsers();
      for (const u of users) say(`${u.id}  ${u.email}${u.id === owner ? '  (owner)' : ''}  last sign-in: ${u.last ?? 'never'}`);
      return users;
    }
    case 'password': {
      const u = await findUser(auth, email), pw = password();
      await auth.adminSetPassword(u.id, pw);
      say(`New password for ${u.email}: ${pw}`);
      return u;
    }
    case 'delete': {
      const u = await findUser(auth, email);
      if (u.id === owner) throw new Error('That is the owner’s account. It is never deleted here.');
      await auth.deleteUser(u.id);
      say(`Deleted ${u.email} with their progress and keys.`);
      return u;
    }
    case 'sentences': {
      if (!owner) throw new Error('Set OWNER_USER_ID first.');
      const theirs = await sentencesOf(db, owner);
      const rows = await db.rest('GET', 'docs?select=id');
      let users = 0, added = 0;
      for (const { id } of rows ?? []) {
        if (id === owner || id === 'main') continue;
        const store = docStore(db, id), row = await store.load();
        const have = new Set(row.data.sentences.map(s => s.id)), missing = theirs.filter(s => !have.has(s.id));
        if (!missing.length) continue;
        await store.save({ data: { ...row.data, sentences: [...row.data.sentences, ...missing] } }, row.version);   // a stale row fails and is left as it was
        users++; added += missing.length;
      }
      say(`Added ${added} sentences across ${users} users.`);
      return { users, added };
    }
    default: throw new Error('Commands: add <email>, list, password <email>, delete <email>, sentences');
  }
}

let direct = false;
try { direct = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { /* imported */ }
if (direct) run(process.argv.slice(2)).catch(err => { console.error(err.message); process.exit(1); });
