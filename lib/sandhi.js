// G10: 不 and 一 in the ruby as Henri's course notes write them (bú shì, yí gè, yìqǐ); every other syllable keeps
// its citation tone, third-tone pairs included (nǐ hǎo). Where the rule isn't sure, the citation tone stands.
import { HAN, parse, mark } from './pinyin.js';

/** The dictionary tone of the two characters the rule rewrites. Graders accept it next to the spoken one. */
export const CITATION = { 不: 4, 一: 1 };
const BASE = { 不: 'bu', 一: 'yi' };
const NUMERAL = '〇零一二三四五六七八九十百千万亿两';
const DIGIT = '〇零一二三四五六七八九十';
// Neighbours are characters, not words: only the CC-CEDICT words, when given, tell a word-final 一 (星期一, 单一, 唯一) apart.
// It stays yī, except where it is the numeral: in 另一 and 同一 (另一个 lìng yí gè), and before a lone measure word, which is
// a CC-CEDICT split of 一 and its measure word (大一|点, 混一|下). Codex 0940, 0947.
const NUMERAL_WORDS = new Set(['另一', '同一']);
// ponytail: the common measure words, not all; a rarer one after a split X一 keeps the citation yī, and a verb that doubles
// as one turns a weekday's 一 into the numeral (周一|回|北京 zhōu yì huí, Codex 0958). Henri kept this over a narrower set,
// which would break 大一|笔 and 礼拜一|次 (20261022); telling them apart needs a parser.
const MEASURE = new Set([...'个种样次点下些辆间条份本件位只张名班组笔杯口家句对双把支块片层套场顿遍回趟封座所台节门棵朵匹头首部篇段瓶碗盘包盒群批天年阵番眼步声']);

/** The tone of a ruby part that is one syllable, else 0 (none, neutral or unreadable: the rule is not sure). */
function toneOf(p) {
  const s = p?.rt === undefined ? null : parse(p.rt);
  return s?.length === 1 && s[0].tone <= 4 ? s[0].tone : 0;
}

/** The spoken tone of 不 or 一 between its neighbours: characters with a reading, or undefined at a phrase edge. */
function spoken(ch, prev, next, nextTone) {
  if (ch === '一' && (NUMERAL.includes(prev) || prev === '第' || DIGIT.includes(next) || next === '月' || next === '号')) return CITATION[ch];   // 十一, 第一, 一九, 一月, 一号
  if (prev && prev === next) return 5;   // A-不-A (好不好), V-一-V (看一看)
  if (nextTone === 4) return 2;   // bú shì, yí gè
  if (ch === '一' && nextTone) return 4;   // yì tiān, yìqǐ
  return CITATION[ch];
}

/**
 * @param {{t: string, rt?: string}[]} parts pinyin ruby parts (rubyParts with kind 'pinyin'): one Han character per part with rt.
 *   Next to Han without a reading, the rule can't see the context: 不 and 一 keep the citation tone there.
 * @param {string[]} [words] the CC-CEDICT words the parts join to (ticket C): a word-final 一 that is no numeral stays yī
 * @returns {{t: string, rt?: string}[]} the same parts, except a new one for each 不 and 一 it read
 */
export function sandhi(parts, words) {
  const ends = new Set();   // offsets of a word-final 一 that is no numeral
  let at = 0;
  for (const [i, w] of (words ?? []).entries()) {
    at += w.length;
    if (w.length > 1 && w.endsWith('一') && !NUMERAL_WORDS.has(w) && !MEASURE.has(words[i + 1])) ends.add(at - 1);
  }
  const starts = [];
  at = 0;
  for (const p of parts) { starts.push(at); at += p.t.length; }
  const read = i => (parts[i]?.rt === undefined ? undefined : parts[i].t);   // a neighbour without a reading ends the phrase…
  const hidden = (i, at) => parts[i]?.rt === undefined && HAN.test([...(parts[i]?.t ?? '')].at(at) ?? '');   // …unless it is Han (the gap in show())
  return parts.map((p, i) => {
    const [s, more] = Object.hasOwn(BASE, p.t) && p.rt !== undefined ? parse(p.rt) ?? [] : [];
    if (!s || more || s.base !== BASE[p.t] || !s.tone || s.tone === 5 || ends.has(starts[i])) return p;   // neutral in the source (对不起, 找不到): as spoken already
    const tone = hidden(i - 1, -1) || hidden(i + 1, 0) ? CITATION[p.t] : spoken(p.t, read(i - 1), read(i + 1), toneOf(parts[i + 1]));
    return { ...p, rt: mark({ base: s.base, tone }) };
  });
}
