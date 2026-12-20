// The site's data is one JSON file. It is read once, kept in memory by the server, and rewritten whole on every change.
import { readFileSync, writeFileSync, openSync, fsyncSync, closeSync, renameSync, rmSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const EMPTY = () => ({ cards: [], log: [], sentences: [] });

export function valid(data) {
  return !!data && typeof data === 'object' && [data.cards, data.log, data.sentences].every(Array.isArray);
}

/** Reads the data file. A missing file is created empty. A damaged or wrong-shaped file is an error and is never replaced. */
export function load(file) {
  let raw;
  try { raw = readFileSync(file, 'utf8'); }
  catch (err) {
    if (err.code !== 'ENOENT') throw err;
    const data = EMPTY();
    save(file, data);
    return data;
  }
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error(`data.json is damaged and was left untouched: ${file}`); }
  if (!valid(data)) throw new Error(`data.json does not look like the site's data and was left untouched: ${file}`);
  return data;
}

/**
 * Writes the whole file through a temp file and a rename, so a crash leaves the old file or the new
 * one, never half. The rename happens only after every byte is written and flushed; if anything
 * fails before that, the temp file is removed and the old file is untouched.
 */
export function save(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const fd = openSync(tmp, 'w', 0o600);
    // writeFileSync on a descriptor keeps writing until the whole buffer is out; a single writeSync may stop short.
    try { writeFileSync(fd, Buffer.from(JSON.stringify(data, null, 1))); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}
