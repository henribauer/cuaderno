import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedReading } from '../scripts/seed.js';

// Ticket F (old 57): the reading pool. A made-up CC-CEDICT, HSK list and SUBTLEX counts; no data file anywhere.
const CEDICT = `# made up for this test
我 我 [wo3] /I; me/
们 们 [men5] /plural marker/
我们 我们 [wo3 men5] /we/
今 今 [jin1] /now/
天 天 [tian1] /day/
今天 今天 [jin1 tian1] /today/
在 在 [zai4] /to be at/
家 家 [jia1] /home/
学 学 [xue2] /to learn/
习 习 [xi2] /to practise/
学习 学习 [xue2 xi2] /to study/
汉 汉 [Han4] /Han/
语 语 [yu3] /language/
汉语 汉语 [Han4 yu3] /Chinese language/
中 中 [zhong1] /middle/
国 国 [guo2] /country/
中国 中国 [Zhong1 guo2] /China/
英 英 [ying1] /hero/
英语 英语 [Ying1 yu3] /English (language)/
汤 汤 [tang1] /soup/
姆 姆 [mu3] /nanny/
汤姆 汤姆 [Tang1 mu3] /Tom (name)/
他 他 [ta1] /he/
去 去 [qu4] /to go/
了 了 [le5] /particle/
得 得 [de2] /to obtain/
得 得 [de5] /particle/
得 得 [dei3] /must/
`;
// SUBTLEX-CH-CHR is GB18030, which Node decodes but can't encode (as in seed.zh.test.js).
const gb = new TextDecoder('gb18030'), GBK = new Map();
for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) if (b !== 0x7f) GBK.set(gb.decode(Uint8Array.of(a, b)), [a, b]);
const gb18030 = text => Buffer.from([...text].flatMap(c => (c.charCodeAt(0) < 0x80 ? [c.charCodeAt(0)] : GBK.get(c))));
// 在 and 家 are the rarest level-1 characters, 英 is level 2: so 4 and 13 (hardest 语) come before 1 (家), and 3 (英) last.
const COUNTS = { 我: 1000, 们: 900, 今: 800, 天: 790, 学: 700, 习: 690, 汉: 600, 语: 590, 中: 580, 国: 570, 他: 560, 去: 550, 了: 540, 得: 530, 在: 100, 家: 90, 汤: 40, 姆: 30, 英: 50 };

// id: [sentence, Tatoeba's pinyin, English (none: no link)]
const CMN = {
  1: ['我们今天在家学习汉语。', 'Wo3men5 jin1tian1 zai4 jia1 xue2xi2 Han4yu3 .', 'We study Chinese at home today.'],
  2: ['汤姆今天在家学习汉语。', 'Tang1mu3 jin1tian1 zai4 jia1 xue2xi2 Han4yu3 .', 'Tom studies Chinese at home today.'],   // a name
  3: ['我们在中国学习英语。', 'Wo3men5 zai4 Zhong1guo2 xue2xi2 Ying1yu3 .', 'We study English in China.'],   // a country and a language stay
  4: ['我们今天学习汉语。', 'Wo3men5 jin1tian1 xue2xi2 Han4yu3 .', 'We study Chinese today.'],   // exactly 8 Han
  5: ['他今天学习汉语。', 'Ta1 jin1tian1 xue2xi2 Han4yu3 .', 'He studies Chinese today.'],   // 7 Han
  6: ['我们今天在家学习汉语。', 'Wo3men5 jin1tian1 zai4 jia1 xue2xi2 Han4yu3 .', 'We study Chinese at home today.'],   // written in traditional: a Hans transcription
  7: ['我们今天在家学习日语。', 'Wo3men5 jin1tian1 zai4 jia1 xue2xi2 Ri4yu3 .', 'We study Japanese at home today.'],   // 日 is not in CC-CEDICT
  8: ['我们今天在家学习汉语。', 'Wo3men5 jin1tian1 zai4 jia1 xue2xi2 Han4 .', 'We study Chinese at home today.'],   // a syllable short
  9: ['我们今天在家学习汉语。', 'Wo3men5 jin1tian1 zai4 jia1 xue2xi2 Han4yu4 .', 'We study Chinese at home today.'],   // CC-CEDICT has Han4 yu3
  10: ['我们得去学习汉语了。', 'Wo3men5 dei3 qu4 xue2xi2 Han4yu3 le5 .', 'We have to go and study Chinese.'],   // 得 after a pronoun, before a verb
  11: ['我们今天在家学习汉语了。', 'Wo3men5 jin1tian1 zai4 jia1 xue2xi2 Han4yu3 le5 .'],   // no English
  12: ['我们今天学习Python。', 'Wo3men5 jin1tian1 xue2xi2 Python .', 'We study Python today.'],   // Latin: never a candidate
  13: ['今天我们学习汉语。', 'Jin1tian1 wo3men5 xue2xi2 Han4yu3 .', 'Today we study Chinese.'],   // ties with 4
};

function files() {
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-read-'));
  const write = (name, rows) => { writeFileSync(join(dir, name), rows.map(r => r.join('\t')).join('\n') + '\n'); return join(dir, name); };
  const entries = Object.entries(CMN);
  writeFileSync(join(dir, 'cedict.u8'), CEDICT);
  writeFileSync(join(dir, 'subtlex'), gb18030(['"Total character count: 0"\t\t\t\t\t\t', 'Character\tCHRCount\tCHR/million\tlogCHR\tCHR-CD\tCHR-CD%\tlogCHR-CD',
    ...Object.entries(COUNTS).map(([c, n]) => `${c}\t${n}\t0\t0\t0\t0\t0`)].join('\r\n') + '\r\n'));
  writeFileSync(join(dir, 'hsk.csv'), ['Hanzi,Level,WritingLevel,Traditional,Freq,Examples', ...Object.keys(COUNTS).map(c => `${c},${c === '英' ? 2 : 1},1,${c},1,${c}`)].join('\n') + '\n');
  return {
    cmn: write('cmn.tsv', entries.map(([id, [zh]]) => [id, 'cmn', zh])),
    transcriptions: write('tr.tsv', [...entries.map(([id, [, latn]]) => [id, 'cmn', 'Latn', '', latn]), [6, 'cmn', 'Hans', '', CMN[6][0]]]),
    links: write('links.tsv', entries.filter(([, [, , en]]) => en).map(([id]) => [id, 100 + Number(id)])),
    eng: write('eng.tsv', entries.filter(([, [, , en]]) => en).map(([id, [, , en]]) => [100 + Number(id), 'eng', en])),
    hsk: join(dir, 'hsk.csv'), subtlex: join(dir, 'subtlex'), cedict: join(dir, 'cedict.u8'), out: join(dir, 'out', 'reading-zh.json'),
  };
}

test('F1, F3: the pool keeps checked sentences of 8 Han characters or more, in ticket C\'s shape, easiest first; ties by id', async () => {
  const options = files();
  const { pool } = await seedReading(options);
  assert.deepEqual(JSON.parse(readFileSync(options.out, 'utf8')), pool);
  assert.deepEqual(pool.map(s => s.id), ['tatoeba:4', 'tatoeba:13', 'tatoeba:1', 'tatoeba:3']);
  assert.deepEqual(pool[2], { id: 'tatoeba:1', zh: '我们今天在家学习汉语。', ruby: '我【wǒ】们【men】今【jīn】天【tiān】在【zài】家【jiā】学【xué】习【xí】汉【hàn】语【yǔ】。',
    words: ['我们', '今天', '在', '家', '学习', '汉语', '。'], en: 'We study Chinese at home today.', source: 'https://tatoeba.org/en/sentences/show/1', licence: 'CC BY 2.0 FR' });
  for (const s of pool) assert.equal(s.words.join(''), s.zh, s.id);
});

test('F2: what is dropped, by reason; a country and a language stay', async () => {
  const { pool, dropped } = await seedReading(files());
  assert.deepEqual(dropped, { script: 2, short: 1, names: 1, align: 1, reading: 1, de: 1, english: 1 });
  assert.ok(pool.some(s => s.zh.includes('中国') && s.zh.includes('英语')));
  assert.ok(!pool.some(s => s.zh.includes('汤姆')));
});

test('F1: zh/read without one of its files prints the usage and writes nothing', async () => {
  const script = fileURLToPath(new URL('../scripts/seed.js', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'lang-seed-read-cli-'));
  const missing = name => join(dir, name);
  const all = ['--cmn', missing('c'), '--transcriptions', missing('t'), '--links', missing('l'), '--eng', missing('e'), '--hsk', missing('h'), '--subtlex', missing('s')];
  for (const drop of ['--links', '--hsk']) {
    const i = all.indexOf(drop), argv = ['--point', 'zh/read', ...all.slice(0, i), ...all.slice(i + 2), '--out', missing('pool.json')];
    const run = await new Promise(r => execFile(process.execPath, [script, ...argv], (e, stdout, stderr) => r({ code: e?.code, stderr })));
    assert.equal(run.code, 1, drop);
    assert.match(run.stderr, /--point zh\/read --cmn/, drop);
    assert.ok(!existsSync(missing('pool.json')), 'no pool file was written');
  }
});
