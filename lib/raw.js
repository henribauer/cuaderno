// The private raw files the server reads (CC-CEDICT, SUBTLEX-CH, verbos), for the hosted site. They are never in git: on the
// Mac they stay under ~/claude-local/raw; `pack` gzips them for the private Storage bucket `raw` (scripts/import-to-supabase.js),
// and `unpack` copies them onto a hosted instance's disk once, where the usual code reads them from the paths it returns.
// A file missing from the bucket is left out, and the site goes without it as it does on a checkout without ~/claude-local.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { CEDICT_FILE } from './cedict.js';
import { SUBTLEX_FILE } from './coverage.js';
import { VERBOS_DIR } from './forms-es.js';

export const BUCKET = 'raw';
/** Each bucket object: one file, or (verbos) a folder of JSON files as one object `{file name: text}`. */
export const RAW = [
  { name: 'cedict_ts.u8.gz', file: CEDICT_FILE, option: 'cedict' },
  { name: 'SUBTLEX-CH-CHR.gz', file: SUBTLEX_FILE, option: 'subtlexFile' },
  { name: 'verbos.json.gz', dir: VERBOS_DIR, option: 'verbosDir' },
];

/** On the Mac: `[{name, bytes}]` for every raw file that is there. */
export function pack(list = RAW) {
  return list.flatMap(({ name, file, dir }) => {
    if (file) return existsSync(file) ? [{ name, bytes: gzipSync(readFileSync(file)) }] : [];
    if (!existsSync(dir)) return [];
    const files = Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => [f, readFileSync(join(dir, f), 'utf8')]));
    return [{ name, bytes: gzipSync(JSON.stringify(files)) }];
  });
}

/** On a hosted instance: copies what the bucket has under `root` and returns createServer's options for those files. */
export async function unpack(remote, root, list = RAW, log = console.error) {
  const options = {};
  await Promise.all(list.map(async ({ name, file, dir, option }) => {
    let gz;
    try { gz = await remote.get(name); } catch (err) { log(`raw: ${name}: ${err.message}`); return; }
    if (!gz) return log(`raw: ${name} is not in the bucket`);
    const bytes = gunzipSync(gz);
    if (file) {
      const path = join(root, name.replace(/\.gz$/, ''));
      mkdirSync(root, { recursive: true });
      writeFileSync(path, bytes);
      options[option] = path;
    } else {
      const folder = join(root, name.replace(/\.json\.gz$/, ''));
      mkdirSync(folder, { recursive: true });
      for (const [f, text] of Object.entries(JSON.parse(bytes.toString('utf8')))) {
        if (!/^[\w.-]+\.json$/.test(f)) continue;   // a name from the bucket: never a path
        writeFileSync(join(folder, f), text);
      }
      options[option] = folder;
    }
  }));
  return options;
}
