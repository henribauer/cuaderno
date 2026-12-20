// Readings as one string: each kanji run followed by its reading in 【】 (家【いえ】に帰【かえ】る), the shape Atlas stores.
export const KANJI = '\\u3005\\u3007\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff';
export const KANA = '\\u3041-\\u3096\\u309d\\u309e\\u30a1-\\u30fa\\u30fc-\\u30fe';   // hiragana, katakana, ー (not ・)
const GROUP = new RegExp(`([${KANJI}]+)【([^【】]+)】`, 'gu');
const READING = new RegExp(`^[${KANA}]+$`, 'u');
const PINYIN = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+$/u;   // one lowercase syllable, marks or none; whether it is a real syllable is the seed's job

export const stripRuby = ruby => ruby.replace(GROUP, '$1');

/**
 * @param {unknown} ruby the bracketed string (model output: untrusted)
 * @param {string} plain the sentence it must strip back to
 * @param {'furigana'|'pinyin'} [kind] what a reading may be: kana, or one Han character with one pinyin syllable
 * @returns {{t: string, rt?: string}[] | null} null unless it strips back to `plain` (NFC), has a reading and every reading is kana
 */
export function rubyParts(ruby, plain, kind = 'furigana') {
  if (kind !== 'furigana' && kind !== 'pinyin') throw new TypeError(`Unknown ruby kind: ${String(kind)}`);
  if (typeof ruby !== 'string' || typeof plain !== 'string') return null;
  const r = ruby.normalize('NFC');
  if (stripRuby(r) !== plain.normalize('NFC')) return null;
  const parts = [];
  let at = 0;
  for (const m of r.matchAll(GROUP)) {
    if (kind === 'pinyin' ? [...m[1]].length !== 1 || !PINYIN.test(m[2]) : !READING.test(m[2])) return null;
    if (m.index > at) parts.push({ t: r.slice(at, m.index) });
    parts.push({ t: m[1], rt: m[2] });
    at = m.index + m[0].length;
  }
  if (at < r.length) parts.push({ t: r.slice(at) });
  return parts.some(p => p.rt) ? parts : null;
}

/** What a voice should say: the sentence in its checked readings (松【まつ】の木【き】 → まつのき, never misread), else the plain sentence. */
export const spoken = (ruby, plain) => rubyParts(ruby, plain)?.map(p => p.rt ?? p.t).join('') ?? plain;
