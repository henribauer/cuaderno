// Reads pinyin as typed on an ABC keyboard, written by Tatoeba or listed in CC-CEDICT: tone numbers or marks, v/u:/ü, any case.
// Not plain() or tidy() from grade.js: plain() strips every combining mark, the diaeresis of ü included, so a wrong tone would pass.
// No sandhi here (lib/sandhi.js): parse reports what was typed or written, nothing more.

/** Han characters. Graders test it before parse(), so typed Han can shake with "switch to ABC". Not the ruby.js range (see vocab-ja.js). */
export const HAN = /\p{Script=Han}/u;

const MARKS = { 1: '\u0304', 2: '\u0301', 3: '\u030c', 4: '\u0300' };
const TONE_OF = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };
// Every syllable of standard pinyin; ü only where it differs from u (lü, nüe), so ju, qu, xu, yu. Left out: the interjections
// ê, m, n, ng and hm (nothing in the course asks for them). r alone is 儿 as Tatoeba writes it (na3r5); an erhua syllable
// (nǎr, dianr) is one of these plus r, and parse hands it back as two (na 3, r 0), one per character like Tatoeba.
const TABLE = new Set(`
  a ai an ang ao e ei en eng er o ou r
  yi ya yo ye yao you yan yin yang ying yong yu yue yuan yun wu wa wo wai wei wan wen wang weng
  ba bo bai bei bao ban ben bang beng bi bie biao bian bin bing bu
  pa po pai pei pao pou pan pen pang peng pi pie piao pian pin ping pu
  ma mo me mai mei mao mou man men mang meng mi mie miao miu mian min ming mu
  fa fo fei fou fan fen fang feng fu
  da de dai dei dao dou dan den dang deng dong di dia die diao diu dian ding du duo dui duan dun
  ta te tai tei tao tou tan tang teng tong ti tie tiao tian ting tu tuo tui tuan tun
  na ne nai nei nao nou nan nen nang neng nong ni nie niao niu nian nin niang ning nu nuo nuan nü nüe
  la lo le lai lei lao lou lan lang leng long li lia lie liao liu lian lin liang ling lu luo luan lun lü lüe
  ga ge gai gei gao gou gan gen gang geng gong gu gua guo guai gui guan gun guang
  ka ke kai kei kao kou kan ken kang keng kong ku kua kuo kuai kui kuan kun kuang
  ha he hai hei hao hou han hen hang heng hong hu hua huo huai hui huan hun huang
  ji jia jie jiao jiu jian jin jiang jing jiong ju jue juan jun
  qi qia qie qiao qiu qian qin qiang qing qiong qu que quan qun
  xi xia xie xiao xiu xian xin xiang xing xiong xu xue xuan xun
  zhi zha zhe zhai zhei zhao zhou zhan zhen zhang zheng zhong zhu zhua zhuo zhuai zhui zhuan zhun zhuang
  chi cha che chai chao chou chan chen chang cheng chong chu chua chuo chuai chui chuan chun chuang
  shi sha she shai shei shao shou shan shen shang sheng shu shua shuo shuai shui shuan shun shuang
  ri re rao rou ran ren rang reng rong ru rua ruo rui ruan run
  zi za ze zai zei zao zou zan zen zang zeng zong zu zuo zui zuan zun
  ci ca ce cai cao cou can cen cang ceng cong cu cuo cui cuan cun
  si sa se sai sao sou san sen sang seng song su suo sui suan sun
`.split(/\s+/u).filter(Boolean));
const LONGEST = 7;   // zhuangr
/** A syllable at position i of a run: in the table (or erhua), and starting with a, o or e only at the front (else write xi'an). */
const fits = (s, i) => (i === 0 || !/^[aoe]/u.test(s)) && (TABLE.has(s) || (s.length > 1 && s.endsWith('r') && TABLE.has(s.slice(0, -1))));

/**
 * One piece (letters, at most one digit at the end) to its syllables, or null. The table splits it: the longest syllable first,
 * backing off when the rest does not parse, at most one mark per syllable. A digit belongs to the last syllable, which then has no mark.
 * An erhua syllable comes back as its syllable and r.
 */
function piece(text) {
  const [, body, digit] = /^(\D*)(\d?)$/u.exec(text);
  if (digit && (digit < '1' || digit > '5')) return null;
  const letters = [], tones = [];
  for (const c of body.normalize('NFD')) {
    if (TONE_OF[c]) { if (!letters.length || tones.at(-1)) return null; tones[tones.length - 1] = TONE_OF[c]; }
    else if (c === '\u0308' && letters.at(-1) === 'u') letters[letters.length - 1] = 'ü';
    else if (/^[a-z]$/u.test(c)) { letters.push(c); tones.push(0); }
    else return null;
  }
  const n = letters.length, word = letters.join('');
  const take = [];   // take[i]: the length of the syllable at i, so that the rest parses; undefined when nothing does (linear: no recursion)
  for (let i = n - 1; i >= 0; i--) {
    for (let l = Math.min(LONGEST, n - i); l > 0 && !take[i]; l--) {
      if ((i + l === n || take[i + l]) && fits(word.slice(i, i + l), i) && tones.slice(i, i + l).filter(Boolean).length < 2) take[i] = l;
    }
  }
  if (!take[0]) return null;
  const out = [];
  for (let i = 0; i < n; i += take[i]) out.push({ base: word.slice(i, i + take[i]), tone: Math.max(...tones.slice(i, i + take[i])) });
  if (digit && out.at(-1).tone) return null;
  if (digit) out.at(-1).tone = Number(digit);
  const all = out.flatMap(s => (TABLE.has(s.base) ? [s] : [{ base: s.base.slice(0, -1), tone: s.tone }, { base: 'r', tone: 0 }]));
  return all.some(s => s.base === 'r' && s.tone > 0 && s.tone < 5) ? null : all;   // r has no vowel to carry a tone: erhua is toneless
}

/**
 * @param {unknown} text
 * @returns {{base: string, tone: number}[] | null} tone 1-4, 5 neutral, 0 when neither digit nor mark; null: not pinyin I can read
 */
export function parse(text) {
  if (typeof text !== 'string') return null;
  const runs = text.normalize('NFKC').toLowerCase().replace(/u:|v/gu, 'ü').replace(/\p{P}/gu, ' ').split(/\s+/u).filter(Boolean);
  if (!runs.length) return null;
  const out = runs.flatMap(run => run.match(/\D*\d|\D+/gu).map(piece));
  return out.includes(null) ? null : out.flat();
}

/** One syllable in tone marks; tone 5 or 0 gives the bare base. The mark goes on a or e, else the o of ou, else the last of i o u ü. */
export function mark({ base, tone }) {
  if (!MARKS[tone]) return base;
  const i = base.search(/[ae]/u) >= 0 ? base.search(/[ae]/u) : base.includes('ou') ? base.indexOf('ou') : Math.max(...[...'iouü'].map(v => base.lastIndexOf(v)));
  return (base.slice(0, i + 1) + MARKS[tone] + base.slice(i + 1)).normalize('NFC');
}

/**
 * Each whitespace-separated run in marks, syllables of a run joined, runs joined by one space; null when any run is unreadable.
 * A syllable after the first that starts with a, o or e gets the apostrophe (xī'ān), so parse splits it back the same way;
 * so does an r whose syllable before would join it into one (é'r, not ér).
 * A run of punctuation alone is dropped, as parse drops it (Tatoeba writes `wo3 .`).
 */
export function marked(text) {
  if (typeof text !== 'string') return null;
  const runs = text.trim().split(/\s+/u).filter(r => !/^\p{P}+$/u.test(r)).map(parse);
  return !runs.length || runs.includes(null) ? null : runs.map(r => r.map((s, i) => (i && (/^[aoe]/u.test(s.base) || (s.base === 'r' && TABLE.has(r[i - 1].base + 'r'))) ? "'" : '') + mark(s)).join('')).join(' ');
}

/** The one comparison form: base + (tone || 5) per syllable, joined by a space. A toneless answer gives tone 5, so check for all-0 first. */
export function key(text) {
  return parse(text)?.map(s => s.base + (s.tone || 5)).join(' ') ?? null;
}
