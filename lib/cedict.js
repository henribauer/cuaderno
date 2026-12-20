// CC-CEDICT (R2, CC BY-SA 4.0): the Mandarin word list. The seed splits sentences with it (F3), the server answers word taps
// from it (Direction 20261020: no model call). The file stays as downloaded, in its own private file, never copied into data.json.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { marked } from './pinyin.js';

export const CEDICT_FILE = join(homedir(), 'claude-local', 'raw', 'cedict-20261019', 'cedict_ts.u8');
const LINE = /^\S+ (\S+) \[([^\]]*)\] \/(.*)\/$/u;   // traditional simplified [pin1 yin1] /sense/sense/
// F3: longest match glues these wrong (不觉 + 得, 不合 + 适, 可不 + 可以).
const OVERRIDES = [['不觉得', ['不', '觉得']], ['不合适', ['不', '合适']], ['可不可以', ['可', '不', '可以']]];
const PAIR = /[^\s,:;()|[\]]+\|([^\s,:;()|[\]]+\[)/gu;   // CL:個|个[ge4]: the traditional form goes

/** @returns {Map<string, {pinyin: string, senses: string[]}[]>} each simplified headword's entries, in file order */
export function load(file = CEDICT_FILE) {
  const dict = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = LINE.exec(line.trimEnd());   // comments (#) and blank lines don't match
    if (!m) continue;
    const [, word, pinyin, senses] = m;
    if (!dict.has(word)) dict.set(word, []);
    dict.get(word).push({ pinyin, senses: senses.split('/') });
  }
  return dict;
}

/**
 * Longest match, left to right; the overrides first. A character the dictionary lacks is a token of its own.
 * @param {number[]} cuts offsets no token may cross (the gap's edges)
 * @returns {string[]} tokens that join back to `text`
 */
export function segment(text, dict, cuts = []) {
  const out = [];
  for (let i = 0; i < text.length;) {
    const stop = Math.min(text.length, ...cuts.filter(c => c > i));
    const over = OVERRIDES.find(([w]) => text.startsWith(w, i) && i + w.length <= stop);
    if (over) { out.push(...over[1]); i += over[0].length; continue; }
    // ponytail: tries every length up to the next cut, fine for sentences; cap it at the longest headword for long texts
    let l = stop - i;
    while (l > 1 && !dict.has(text.slice(i, i + l))) l--;
    const t = l > 1 ? text.slice(i, i + l) : String.fromCodePoint(text.codePointAt(i));
    out.push(t);
    i += t.length;
  }
  return out;
}

/** A CEDICT reading in marks, one run per word (lao3 shi1 → lǎoshī), a capital kept; as written when it isn't plain pinyin (3D打印). */
function inMarks(pinyin) {
  const m = marked(pinyin.replace(/\s+/gu, ''));
  return !m ? pinyin : /^[A-Z]/u.test(pinyin) ? m[0].toUpperCase() + m.slice(1) : m;
}

/** @returns {{pinyin: string, senses: string[]}[]} every entry of `word`, one per reading, lowercase readings first; [] when it has none */
export function lookup(dict, word) {
  const byReading = new Map();
  for (const e of dict.get(word) ?? []) {
    const pinyin = inMarks(e.pinyin);
    byReading.set(pinyin, [...(byReading.get(pinyin) ?? []), ...e.senses.map(s => s.replace(PAIR, '$1'))]);
  }
  const lower = p => !/^[A-Z]/u.test(p);
  return [...byReading].map(([pinyin, senses]) => ({ pinyin, senses })).sort((a, b) => lower(b.pinyin) - lower(a.pinyin));   // stable
}

/** The entry of `word` with this reading, tones aside second (a sentence writes 喜欢 xǐhuān, CC-CEDICT xǐhuan), else its first; undefined when it has none. */
export function entryFor(dict, word, reading) {
  const bare = p => p.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const all = lookup(dict, word);
  return all.find(e => e.pinyin === reading) ?? all.find(e => bare(e.pinyin) === bare(reading)) ?? all[0];
}

/**
 * Ticket 94: a word card's meaning: the first senses of the entry for this reading (`entryFor`). No `CL:` line, no "variant of" beside a real sense, at most 3 senses, at most `max` characters.
 * @returns {string} '' when the word has none
 */
export function senses(dict, word, reading, max = 120) {
  const plain = (entryFor(dict, word, reading)?.senses ?? []).filter(s => !s.startsWith('CL:')), real = plain.filter(s => !/^(old )?variant of /u.test(s));   // 个 also has "variant of 个[ge4]"
  const kept = (real.length ? real : plain).slice(0, 3);
  while (kept.length > 1 && kept.join('; ').length > max) kept.pop();
  const text = kept.join('; ');
  return text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/u, '')}…` : text;   // CC-CEDICT's longest senses: cut at a word
}
