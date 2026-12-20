// How much of a film-subtitle corpus a set of characters covers (ticket 98, W22): SUBTLEX-CH's character counts, read from its
// raw file as CC-CEDICT is, never copied into the repo or data.json. Private; not shipped.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const SUBTLEX_FILE = join(homedir(), 'claude-local', 'raw', 'subtlex-ch-20131210', 'SUBTLEX-CH-CHR');

/**
 * @returns {{counts: Map<string, number>, total: number}} gb18030, tab-separated; a row counts when its first numeric column is all digits
 * (the header lines and the column names don't). Throws on a file with no such row.
 */
export function load(file = SUBTLEX_FILE) {
  const counts = new Map();
  let total = 0;
  for (const line of new TextDecoder('gb18030').decode(readFileSync(file)).split(/\r?\n/u)) {
    const [char, n] = line.split('\t');
    if (!char || !/^\d+$/u.test(n ?? '') || [...char].length !== 1) continue;
    counts.set(char, (counts.get(char) ?? 0) + Number(n));
    total += Number(n);
  }
  if (!total) throw new TypeError('No character counts in the file');
  return { counts, total };
}

/** The share of the corpus `chars` make up, as a percentage rounded to one decimal; characters the file lacks count 0. */
export function share({ counts, total }, chars) {
  const sum = [...new Set(chars)].reduce((s, c) => s + (counts.get(c) ?? 0), 0);
  return Math.round((sum / total) * 1000) / 10;
}
