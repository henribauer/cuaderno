// The reading pile (ticket F, N9): Tatoeba sentences Henri can almost read. A sentence joins once he knows every Han character
// in it but one (a zh/char card FSRS holds for KNOWN_DAYS, G4, the test that fades the pinyin) and leaves once he has read it.
// The sentences come from a pool file the seed builds (`--point zh/read`), never from data.json. No model call (Direction 20261020).
// Pure functions over (data, pool, now), as in session.js; Tatoeba text is CC BY 2.0 FR and every entry keeps its source.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { refuse } from './refusal.js';
import { HAN } from './pinyin.js';
import { CHARS } from './chars.js';
import { known, spokenWhole } from './session.js';

export const READ = 'zh/read';
export const READING_FILE = join(fileURLToPath(new URL('..', import.meta.url)), 'pools', 'reading-zh.json');
/** P9: a pool sentence has at least this many Han characters (the seed keeps no shorter one; rebuild the pool after a change). */
export const MIN_HAN = 8;
/**
 * F8: person names in the Tatoeba pool (scanned 20261021), matched anywhere in a sentence, so the seed keeps no sentence with one.
 * Mostly transliterated and Japanese names, whose characters spell a sound (汤姆 is Tom). Countries, cities and languages stay in,
 * and so do Chinese names written with everyday characters (小明). A name inside another is left out: the shorter one matches.
 * ponytail: no single-character surnames (王, 张 are common words too); add names here as the pool shows them, then rebuild it.
 */
export const NAMES = Object.freeze(`
  汤姆 玛丽 玛利亚 玛莉 约翰 史密斯 斯密 杰克 布朗 比尔 乔治 托尼 彼得 安娜 安妮 詹姆斯 凯特 凯蒂 凯瑟琳 爱丽丝 海伦 罗纳尔多
  莎士比亚 哈姆雷特 麦克白 罗密欧 朱丽叶 夏洛克 大卫 大伟 威廉 尼克 罗伯特 亨利 杰夫 托马斯 查尔斯 莱恩 亚伯拉罕 丽莎 丽萨 吉米
  威利 弗兰克 戴维斯 琼斯 肯尼迪 芭芭拉 菲利普 苏珊 路易 迈克 露西 艾米莉 鲍勃 吉姆 琳达 艾伦 詹妮弗 梅兰妮 朱迪 马可 马克
  保罗 珍妮 哈利 特德 丹尼 伊娃 杰瑞 杰米 杰西 卡洛斯 卡尔文 卡门 史蒂夫 乔纳森 奥利维亚 安东尼 山姆 爱德华 约瑟 茱莉亚 莎拉
  菲力克斯 米歇尔 克莱因 马里奥 霍普金斯 黑斯廷斯 芬奇 林肯 里根 克林顿 布什 拜登 普京 俾斯麦 弗洛伊德 爱迪生 易卜拉欣
  柴门霍夫 俄狄蒲斯 萨米 蕾拉 莱拉 曼纳德 巴亚 斯库拉 易迪尔 雅妮 努亚 丽玛 齐里
  田中 山田 中川 铃木 佐藤 木村 村上 伊藤 加藤 小林 后藤 汤川 太郎 五郎 纪子 美保 良树 享子 锦涛 琮琮
`.split(/\s+/u).filter(Boolean));

/** The pool file: an array of `{id, zh, ruby, words, en, source, licence}`, easiest first. A damaged file throws. */
export function load(file = READING_FILE) {
  const pool = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(pool)) throw new TypeError(`The reading pool is not a list: ${file}`);
  return pool;
}

/**
 * The unread pool sentences with exactly one unknown character, highest coverage first (P9: the known share of the sentence's
 * Han characters, repeats counted; no cut-off). Ties keep pool order.
 * @returns {{s: object, unknown: string, coverage: number}[]}
 */
export function pile(data, pool) {
  const have = known(data, CHARS), done = new Set(data.log.filter(e => e.point === READ).map(e => e.sentence));
  const out = [];
  for (const [i, s] of pool.entries()) {
    if (done.has(s.id)) continue;
    const han = [...s.zh].filter(c => HAN.test(c)), unknown = new Set(han.filter(c => !have.has(c)));
    if (unknown.size !== 1) continue;
    const [u] = unknown;
    out.push({ s, unknown: u, coverage: han.filter(c => c !== u).length / han.length, i });
  }
  return out.sort((a, b) => b.coverage - a.coverage || a.i - b.i).map(({ i, ...p }) => p);
}

/** What the page shows: the top sentence as the review's word groups, its new character marked `unknown: true`, and the pile's size. */
export function show(data, pool) {
  const list = pile(data, pool);
  if (!list.length) return { item: null, count: 0 };
  const { s, unknown } = list[0];
  const groups = spokenWhole(data, s).map(g => ({ ...g, parts: g.parts.map(p => (p.t === unknown ? { ...p, unknown: true } : p)) }));
  return { item: { id: s.id, groups, unknown, en: s.en, source: s.source, licence: s.licence }, count: list.length };
}

/** Marks a pool sentence read: one log entry, and it never joins the pile again. */
export function read(data, pool, id, now) {
  if (typeof id !== 'string' || !pool.some(s => s.id === id)) refuse(404, 'Unknown sentence');
  return { ...data, log: [...data.log, { at: now.toISOString(), point: READ, sentence: id }] };
}
