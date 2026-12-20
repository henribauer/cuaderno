// Copies Henri's grammar notes from the vault into grammar/<lang>/guide/ (ticket 58): one page per note, wikilinks
// turned into site links, and guide.json with the chapters of the note's index. Rerun it after editing a note.
// es and ja titles lose their leading number (ticket 122): in guide.json, the H1 and the label of a wikilink; slugs and
// links keep it, and zh keeps it everywhere.
// A ja line with a reading in <out>/ja/readings.json (scripts/guide-readings.js) gets its furigana (ticket 61).
//   node scripts/import-guide.js [--vault "<Language Lab folder>"] [--out grammar]
// The es notes quote Bradley & Mackenzie (all rights reserved) and never ship; the ja notes quote Tae Kim (CC BY-NC-SA 3.0);
// the zh notes are our own text following the Chinese Grammar Wiki (CC BY-NC-SA 3.0, ticket 63).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync, lstatSync, realpathSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { stripRuby } from '../lib/ruby.js';

const SELF = fileURLToPath(import.meta.url);
export const VAULT = join(homedir(), 'claude', 'Cowork OS', 'Language Lab');
export const OUT = join(dirname(SELF), '..', 'grammar');
const FOLDERS = { es: 'spanish', ja: 'japanese', zh: 'mandarin' };
const LOOKUP = 'Quick lookup';   // notes the index lists under no chapter (the cheat sheet)

/** A note's file name as a URL slug: accents dropped, lowercased, every run of anything outside a-z0-9 one dash. */
export const slug = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const base = target => basename(target.split('#')[0].trim()).normalize('NFC');
const plain = s => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/[*_`]/g, '').trim();

const unnumbered = (t, lang) => lang === 'zh' ? t : t.replace(/^\d+ /, '');

/** [[Note|text]] → [text](/grammar/<lang>/guide/<slug>); a note not in `notes` (base name → slug) keeps its text only. */
export function links(text, lang, notes) {
  return text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => {
    const text = target.split('#')[0].trim();
    const s = notes.get(base(target));
    return s ? `[${alias ?? unnumbered(text, lang)}](/grammar/${lang}/guide/${s})` : alias ?? text;   // only a lesson's link loses its number
  });
}

/** Chapters from the index's `## ` headings: the notes linked on lines outside quotes, once each, in order (Atlas's withChapters). */
function chapters(index, notes, titles, indexSlug) {
  const out = [];
  const seen = new Set([indexSlug]);
  let chapter = null;
  for (const raw of index.split('\n')) {
    const line = raw.trim();
    const h = /^##\s+(.+)$/.exec(line);
    if (h) { out.push(chapter = { title: plain(h[1]), lessons: [] }); continue; }
    if (!chapter || line.startsWith('>')) continue;
    for (const [, target] of line.matchAll(/\[\[([^\]|]+)/g)) {
      const s = notes.get(base(target));
      if (s && !seen.has(s)) { seen.add(s); chapter.lessons.push({ slug: s, title: titles.get(s) }); }
    }
  }
  const rest = [...titles].filter(([s]) => !seen.has(s)).map(([s, title]) => ({ slug: s, title }));
  return [{ title: LOOKUP, lessons: rest }, ...out].filter(c => c.lessons.length);
}

/** A language's saved readings, line → the line in 【】 notation; none yet is none. */
function readingsOf(file) {
  try { return new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')))); }
  catch (err) { if (err.code === 'ENOENT') return new Map(); throw err; }
}
/** Each line with a saved reading that strips back to it (a stale or hand-broken one is left out). */
const withReadings = (text, readings) => text.split('\n').map(line => {
  const r = readings.get(line);
  return typeof r === 'string' && stripRuby(r) === line ? r : line;
}).join('\n');

/** Reads one language's notes and returns the files to write, keyed by name. Throws on a missing folder or a slug clash. */
function build(lang, dir, readings) {
  const onDisk = new Map(readdirSync(dir).filter(f => f.endsWith('.md')).map(f => [f.normalize('NFC'), f]));   // NFC name -> the name as stored
  const names = [...onDisk.keys()].sort();
  const notes = new Map();
  for (const f of names) {
    const s = slug(f.slice(0, -3));
    if ([...notes.values()].includes(s)) throw new Error(`Two ${lang} notes have the same slug ${s}`);
    notes.set(f.slice(0, -3), s);
  }
  const files = {};
  const titles = new Map();
  let index = null;
  for (const [name, s] of notes) {
    const text = readFileSync(join(dir, onDisk.get(`${name}.md`)), 'utf8').replace(/^# (.+)$/m, (_, h) => `# ${unnumbered(h, lang)}`);   // opened by its stored name: APFS takes NFC or NFD, Linux only the stored one
    files[`${s}.md`] = withReadings(links(text, lang, notes), readings);
    titles.set(s, plain(/^# (.+)$/m.exec(text)?.[1] ?? unnumbered(name, lang)));
    if (/ Index$/.test(name)) index = { slug: s, text };
  }
  if (!index) throw new Error(`No ${lang} index note (a file whose name ends in " Index")`);
  files['guide.json'] = JSON.stringify({ lang, index: index.slug, chapters: chapters(index.text, notes, titles, index.slug) }, null, 2) + '\n';
  return files;
}

/** Makes grammar/<lang>/guide/ hold exactly the import's files, for every language; reads everything before deleting anything.
 *  A file whose text is already right is left alone: the repo sits in iCloud Drive, which syncs every rewritten file again,
 *  and reads of the folder stall while it does (a red check gate, twice, 20261110). */
export function importGuide({ vault = VAULT, out = OUT } = {}) {
  const all = Object.fromEntries(Object.entries(FOLDERS).map(([lang, folder]) => [lang, build(lang, join(vault, folder, 'grammar'), lang === 'ja' ? readingsOf(join(out, 'ja', 'readings.json')) : new Map())]));
  for (const [lang, files] of Object.entries(all)) {
    const dir = join(out, lang, 'guide');
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) rmSync(dir, { recursive: true, force: true });   // a link or a file in its place
    mkdirSync(dir, { recursive: true });
    // Out goes whatever the import won't write (a renamed note, an iCloud conflict copy) and whatever isn't a plain file:
    // a link under a page's name would be written through.
    for (const e of readdirSync(dir, { withFileTypes: true })) if (!Object.hasOwn(files, e.name) || !e.isFile()) rmSync(join(dir, e.name), { recursive: true, force: true });
    for (const [name, text] of Object.entries(files)) {
      const file = join(dir, name);
      const bytes = Buffer.from(text);
      let same = false;
      try { same = readFileSync(file).equals(bytes); } catch { /* not there yet */ }
      if (!same) writeFileSync(file, bytes);
    }
  }
  return Object.fromEntries(Object.entries(all).map(([lang, files]) => [lang, Object.keys(files).length - 1]));
}

if (process.argv[1] && realpathSync(process.argv[1]) === SELF) {
  const { values } = parseArgs({ options: { vault: { type: 'string' }, out: { type: 'string' } } });
  try {
    const counts = importGuide(values);
    console.log(Object.entries(counts).map(([lang, n]) => `${lang}: ${n} pages`).join(', '));
  } catch (err) { console.error(err.message); process.exitCode = 1; }
}
