// Spanish word band (ticket 100): which share of a text's running words fall in the most frequent N lemmas. Private data, never
// copied into the repo or shipped: FrequencyWords es_50k (CC BY-SA 4.0) and michmech's lemmatization-es (ODbL), read lazily and cached.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const RAW = join(homedir(), 'claude-local', 'raw');
export const FREQ_FILE = join(RAW, 'frequencywords-es-20261109', 'es_50k.txt');
export const LEMMA_FILE = join(RAW, 'lemmatization-es-20261109', 'lemmatization-es.txt');

export class BandMissing extends Error {
  constructor(file, cause) { super(`Band data missing: ${file}`, { cause }); this.name = 'BandMissing'; }
}

const norm = s => s.normalize('NFC').toLowerCase();
const lines = file => {
  try { return readFileSync(file, 'utf8').replace(/^﻿/u, '').split(/\r?\n/u); } catch (e) { throw new BandMissing(file, e); }
};

const cache = new Map();

/** @returns {{lemmas: Map<string, string[]>, ranks: Map<string, number>}} cached per pair of paths; throws BandMissing */
export function load({ freq = FREQ_FILE, lemmas = LEMMA_FILE } = {}) {
  const key = `${freq}\n${lemmas}`;
  if (cache.has(key)) return cache.get(key);
  const forms = new Map(), heads = new Set();
  for (const line of lines(lemmas)) {
    const [lemma, form] = line.split('\t');
    if (!lemma || !form) continue;
    const set = forms.get(norm(form)) ?? new Set();
    set.add(norm(lemma));
    forms.set(norm(form), set);
    heads.add(norm(lemma));
  }
  // The list files 'casa' only under casar (and 'lo' only under el), though casa heads casas: a form that heads other forms is its own
  // lemma too, and the first, so lemma('casa') is casa (verifier, ticket 100).
  const lemmaMap = new Map([...forms].map(([f, s]) => [f, heads.has(f) ? [f, ...[...s].filter(l => l !== f)] : [...s]]));
  const sums = new Map();
  for (const line of lines(freq)) {
    const [word, count] = line.trim().split(/\s+/u);
    if (!word || !/^\d+$/u.test(count ?? '')) continue;
    const w = norm(word), ls = lemmaMap.get(w) ?? [w];
    for (const l of ls) sums.set(l, (sums.get(l) ?? 0) + Number(count) / ls.length);
  }
  const ranks = new Map([...sums].sort((a, b) => b[1] - a[1]).map(([l], i) => [l, i + 1]));
  // a present but empty or garbled download must not pass as 'every word unknown' (review 100)
  if (!lemmaMap.size) throw new BandMissing(lemmas);
  if (!ranks.size) throw new BandMissing(freq);
  const band = { lemmas: lemmaMap, ranks };
  cache.set(key, band);
  return band;
}

// a title's period (Sr. García) doesn't end a sentence
const TITLE = /(?:^|[^\p{L}])(?:sr|sra|srta|dr|dra|dña|prof|profa|lic|ing)\.$/iu;
const lemmasOf = (b, word) => b.lemmas.get(norm(word)) ?? [norm(word)];

/** The lemma of a form (lower-case NFC): itself when it heads other forms, else the first listed; an unknown form is its own. */
export const lemma = (word, files) => lemmasOf(load(files), word)[0];

/** 1 = most frequent; undefined for a lemma the frequency list lacks. */
export const rank = (l, files) => load(files).ranks.get(norm(l));

/**
 * Share (0..1) of the text's running words in the top `n` lemmas, and the words outside. A capitalised word that doesn't start a
 * sentence is a name and a number is a number (1.º too): both count as known, as does anything in `extra` (lower-case NFC forms the
 * caller knows to be known, such as a text's names; never glossed words, which would void the share: check `outside` against them). A form with
 * several lemmas is inside when any lemma is. An empty text has share 1.
 */
export function coverage(text, n, extra = new Set(), files) {
  const b = load(files);
  extra = new Set(extra);
  let total = 0, known = 0;
  const outside = [];
  let startNl = false;
  for (const m of String(text ?? '').normalize('NFC').replace(/\bEE\.\s*UU\./gu, '0').matchAll(/[\p{L}\p{M}]+|\p{N}+(?:[.,/]\p{N}+)*(?:\.?[ºª])?/gu)) {
    const tok = m[0];
    total++;
    if (/^\p{N}/u.test(tok)) { known++; continue; }
    // opening quotes, dashes and brackets don't hide a sentence start; a line break is one
    const before = m.input.slice(0, m.index).replace(/[\s"'«»“”‘’()[\]—–-]*$/u, g => (startNl = g.includes('\n'), ''));
    const startsSentence = startNl || !before || (/[.!?¿¡…:]$/u.test(before) && !TITLE.test(before));
    const word = norm(tok);
    if (!startsSentence && /^\p{Lu}/u.test(tok) && tok !== tok.toUpperCase()) { known++; continue; }
    const ls = lemmasOf(b, word);
    if (extra.has(word) || ls.some(l => (b.ranks.get(l) ?? Infinity) <= n)) known++;
    else outside.push({ word, lemma: ls[0] });
  }
  return { share: total ? known / total : 1, outside };
}
