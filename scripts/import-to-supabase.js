// Moves the Mac's data to the hosted site's Supabase project, once: data.json into the `docs` row, the private raw files
// (CC-CEDICT, SUBTLEX-CH, verbos) gzipped into the bucket `raw`, and the audio cache into the bucket `audio`.
//
//   SUPABASE_URL=https://<project>.supabase.co SUPABASE_SECRET_KEY=... node scripts/import-to-supabase.js [--data=/path/data.json] [--force]
//
// It refuses while the site runs here (it could save meanwhile), and refuses to replace hosted progress that already
// has cards unless --force. It changes nothing on this Mac. The key is read from the environment and never printed.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PORT, DATA_FILE } from '../server.js';
import { load } from '../lib/store.js';
import { fromEnv, client, docStore } from '../lib/supabase.js';
import { pack, BUCKET } from '../lib/raw.js';
import { AUDIO_DIR, CLIP } from '../lib/voice.js';
import { siteStopped } from './seed.js';

const mb = n => `${(n / 1e6).toFixed(2)} MB`;

export async function importAll({ env = process.env, dataFile = DATA_FILE, audioDir = AUDIO_DIR, force = false, port = PORT, fetch, raw = pack, say = console.log }) {
  const remote = fromEnv(env);
  if (!remote) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY first.');
  await siteStopped(port, 'the progress being moved');
  if (!existsSync(dataFile)) throw new Error(`No data file at ${dataFile}.`);
  const data = load(dataFile);   // throws on a damaged file, which stays as it is
  say(`data.json: ${mb(statSync(dataFile).size)}, ${data.cards.length} cards, ${data.log.length} log entries, ${data.sentences.length} sentences`);

  const db = client({ ...remote, ...(fetch && { fetch }) }), store = docStore(db, env.OWNER_USER_ID?.trim().toLowerCase() || undefined);   // since logins: Henri's row
  const row = await store.load();
  if (row.data?.cards?.length && !force) throw new Error(`The hosted site already has ${row.data.cards.length} cards (version ${row.version}). Run with --force to replace them.`);
  await store.save({ data, state: {} }, row.version);
  say(`progress: saved as version ${row.version + 1}`);

  await db.bucket(BUCKET);
  for (const { name, bytes } of raw()) { await db.put(BUCKET, name, bytes, 'application/gzip'); say(`raw: ${name} (${mb(bytes.length)})`); }

  await db.bucket('audio');
  const clips = existsSync(audioDir) ? readdirSync(audioDir).filter(f => CLIP.test(f.replace(/\.mp3$/, '')) && f.endsWith('.mp3')) : [];
  const there = new Set(await db.list('audio'));
  let sent = 0;
  for (const f of clips) if (!there.has(f)) { await db.put('audio', f, readFileSync(join(audioDir, f)), 'audio/mpeg'); sent++; }
  say(`audio: ${sent} clips sent, ${clips.length - sent} already there`);
}

let direct = false;
try { direct = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch {}
if (direct) {
  const arg = process.argv.find(a => a.startsWith('--data='));
  importAll({ dataFile: arg ? arg.slice('--data='.length) : DATA_FILE, force: process.argv.includes('--force') })
    .then(() => console.log('Done.'))
    .catch(err => { console.error(err.message); process.exitCode = 1; });
}
