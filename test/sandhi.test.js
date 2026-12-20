import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sandhi } from '../lib/sandhi.js';
import { rubyParts, stripRuby } from '../lib/ruby.js';

// The F4 sentences (spec-slice3 G10), with Tatoeba's citation tones as the seed stores them.
const parts = ruby => rubyParts(ruby, stripRuby(ruby), 'pinyin');
const rts = (ruby, ch) => sandhi(parts(ruby)).filter(p => p.t === ch).map(p => p.rt);

test('S1: 不 before a 4th tone is bú, before others bù, in A-不-A neutral', () => {
  assert.deepEqual(rts('我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。', '不'), ['bú']);
  assert.deepEqual(rts('他【tā】不【bù】去【qù】。', '不'), ['bú']);
  assert.deepEqual(rts('我【wǒ】不【bù】喝【hē】咖【kā】啡【fēi】。', '不'), ['bù']);
  assert.deepEqual(rts('好【hǎo】不【bù】好【hǎo】？', '不'), ['bu']);
});

test('S2: 一 before a 4th tone is yí, before tones 1-3 yì, in V-一-V neutral', () => {
  assert.deepEqual(rts('我【wǒ】一【yī】个【gè】人【rén】去【qù】。', '一'), ['yí']);
  assert.deepEqual(rts('我【wǒ】一【yī】天【tiān】喝【hē】两【liǎng】杯【bēi】茶【chá】。', '一'), ['yì']);
  assert.deepEqual(rts('今【jīn】天【tiān】是【shì】一【yī】月【yuè】一【yī】号【hào】。', '一'), ['yī', 'yī']);
  assert.deepEqual(rts('你【nǐ】看【kàn】一【yī】看【kàn】。', '一'), ['yi']);
  assert.deepEqual(rts('他【tā】在【zài】这【zhè】一【yī】行【háng】工【gōng】作【zuò】了【le】十【shí】年【nián】。', '一'), ['yì']);
});

test('S3: numbers, ordinals, dates, phrase ends and unsure neighbours keep the citation tone', () => {
  assert.deepEqual(rts('十【shí】一【yī】个【gè】', '一'), ['yī']);
  assert.deepEqual(rts('第【dì】一【yī】次【cì】', '一'), ['yī']);
  assert.deepEqual(rts('一【yī】九【jiǔ】', '一'), ['yī']);
  assert.deepEqual(rts('三【sān】一【yī】三【sān】', '一'), ['yī']);
  assert.deepEqual(rts('之【zhī】一【yī】。', '一'), ['yī']);
  assert.deepEqual(rts('一【yī】', '一'), ['yī']);
  assert.deepEqual(rts('我【wǒ】受【shòu】不【bù】了【liǎo】了【le】。', '不'), ['bù']);
  assert.deepEqual(rts('一【yī】下【xia】', '一'), ['yī']);
  assert.deepEqual(rts('不【bù】 去【qù】', '不'), ['bù']);   // a space between: not adjacent
});

test('S3c: with the CC-CEDICT words, a word-final 一 that is no numeral stays yī (星期一, 单一); without them the rule can\'t tell (Codex 0940, 0947)', () => {
  const ruby = '星【xīng】期【qī】一【yī】见【jiàn】。';
  const one = words => sandhi(parts(ruby), words).find(p => p.t === '一').rt;
  assert.equal(one(['星期一', '见', '。']), 'yī');
  assert.equal(one(undefined), 'yí');
  assert.equal(sandhi(parts('统【tǒng】一【yī】是【shì】'), ['统一', '是']).find(p => p.t === '一').rt, 'yī');
  assert.equal(sandhi(parts('一【yī】起【qǐ】去【qù】'), ['一起', '去']).find(p => p.t === '一').rt, 'yì', 'a word-initial 一 still changes');
  assert.equal(sandhi(parts('另【lìng】一【yī】个【gè】'), ['另一', '个']).find(p => p.t === '一').rt, 'yí', '另一个: the numeral before a measure word changes');
  assert.equal(sandhi(parts('同【tóng】一【yī】辆【liàng】'), ['同一', '辆']).find(p => p.t === '一').rt, 'yí');
  assert.equal(sandhi(parts('大【dà】一【yī】点【diǎn】'), ['大一', '点']).find(p => p.t === '一').rt, 'yì', 'a CC-CEDICT split (大一|点): the numeral');
  assert.equal(sandhi(parts('单【dān】一【yī】材【cái】料【liào】'), ['单一', '材料']).find(p => p.t === '一').rt, 'yī', '单一: no numeral, no list needed');
  assert.equal(sandhi(parts('周【zhōu】一【yī】下【xià】午【wǔ】'), ['周一', '下午']).find(p => p.t === '一').rt, 'yī', '下午 is a word, not the measure word 下');
  assert.equal(sandhi(parts('另【lìng】一【yī】天【tiān】'), ['另一', '天']).find(p => p.t === '一').rt, 'yì');
  assert.equal(sandhi(parts('一【yī】个【gè】'), ['一个']).find(p => p.t === '一').rt, 'yí');
  assert.equal(sandhi([{ t: '星期' }, { t: '一', rt: 'yī' }, { t: '见', rt: 'jiàn' }], ['星期一', '见']).find(p => p.t === '一').rt, 'yī', 'offsets count a text part\'s characters');
});

test('S3d: a 不 or 一 the source already reads neutral stays neutral (对不起, 找不到; Codex 0954)', () => {
  assert.deepEqual(rts('对【duì】不【bu】起【qǐ】。', '不'), ['bu']);
  assert.deepEqual(rts('我【wǒ】找【zhǎo】不【bu】到【dào】。', '不'), ['bu'], 'not bú before the 4th tone');
  assert.deepEqual(rts('试【shì】一【yi】下【xià】', '一'), ['yi']);
});

test('S3b: a Han neighbour without a reading (the gap) hides the context', () => {
  const rt = list => sandhi(list).find(p => p.t === '不' || p.t === '一').rt;
  assert.equal(rt([{ t: '十' }, { t: '一', rt: 'yī' }, { t: '个', rt: 'gè' }]), 'yī');
  assert.equal(rt([{ t: '是' }, { t: '不', rt: 'bù' }, { t: '是', rt: 'shì' }]), 'bù');
  assert.equal(rt([{ t: '我', rt: 'wǒ' }, { t: '不', rt: 'bù' }, { t: '是' }]), 'bù');
  assert.equal(rt([{ t: '，' }, { t: '一', rt: 'yī' }, { t: '个', rt: 'gè' }]), 'yí');   // punctuation is a phrase edge, not a hidden reading
});

test('S4: everything but 不 and 一 comes back as it was; third-tone pairs stay citation', () => {
  const p = parts('你【nǐ】好【hǎo】，我【wǒ】不【bù】是【shì】。');
  const out = sandhi(p);
  assert.deepEqual(out.filter(x => x.t !== '不'), p.filter(x => x.t !== '不'));
  assert.deepEqual(out.slice(0, 2), [{ t: '你', rt: 'nǐ' }, { t: '好', rt: 'hǎo' }]);
  assert.deepEqual(p.find(x => x.t === '不'), { t: '不', rt: 'bù' });   // the input is not changed
});

test('S5: the rule decides even where the source wrote a sandhi form; odd readings stay', () => {
  assert.deepEqual(rts('不【bú】喝【hē】', '不'), ['bù']);
  assert.deepEqual(rts('一【yí】天【tiān】', '一'), ['yì']);
  assert.deepEqual(rts('不【fǒu】是【shì】', '不'), ['fǒu']);
  assert.deepEqual(sandhi([{ t: '不' }, { t: '是', rt: 'shì' }]), [{ t: '不' }, { t: '是', rt: 'shì' }]);
});
