import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gradeZh, gradeGap, gradeDictation, gradeFix, gradeTiles, gradeChoose, RULES_ZH } from '../lib/grade-zh.js';
import { stripRuby } from '../lib/ruby.js';

// Ticket A's tests lend RULES_ZH a usage of their own; ticket B's (Old 55, below) use the real ones.
const U = 't-zh';
const [hint, why] = ['Think of the verb that follows.', '不 negates habits and the present'];
before(() => { RULES_ZH[U] = [hint, why]; });
after(() => { delete RULES_ZH[U]; });

/** A gap sentence from its ruby, with the gap on `form`'s first use. */
const z = (ruby, form, extra = {}) => {
  const zh = stripRuby(ruby), a = zh.indexOf(form);
  return { id: 'z1', usage: U, zh, en: '-', form, gapAt: [a, a + form.length], ruby, ...extra };
};
const HE = z('我【wǒ】不【bù】喝【hē】咖【kā】啡【fēi】。', '不');
const SHI = z('我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。', '不');
const MEIYOU = z('我【wǒ】没【méi】有【yǒu】去【qù】。', '没有');
const verdict = (s, typed, retry) => gradeZh(s, typed, { retry }).verdict;
const refused = (s, typed, message) => assert.throws(() => gradeZh(s, typed), { status: 400, message }, String(typed));

// Old 43: the grader

test('G1, G2: right in numbers, marks, any case or width; sync, no model', () => {
  for (const typed of ['bu4', 'bù', 'BU4', 'ｂｕ４', ' bu4 ', 'bu4.']) assert.deepEqual(gradeZh(HE, typed), { verdict: 'correct', rating: 'good', done: true, reason: '不 is read bù.' }, typed);
  assert.equal(gradeZh(HE, 'bu4', { retry: true }).rating, 'hard');
});

test('G3: another syllable is wrong: a hint first, then Again with the correction', () => {
  assert.deepEqual(gradeZh(HE, 'mei2'), { verdict: 'wrong', rating: null, done: false, hint });
  assert.deepEqual(gradeZh(HE, 'mei2', { retry: true }), { verdict: 'wrong', rating: 'again', done: true, reason: why, correction: `不 bù: ${why}` });
  assert.equal(verdict(HE, 'bu4 shi4'), 'wrong');   // a different number of syllables
  assert.equal(verdict(MEIYOU, 'mei2'), 'wrong');
});

test('G4: a two-character gap reads joined or spaced', () => {
  for (const typed of ['mei2you3', 'mei2 you3', 'méiyǒu', 'Méi yǒu']) assert.deepEqual(gradeZh(MEIYOU, typed), { verdict: 'correct', rating: 'good', done: true, reason: '没有 is read méiyǒu.' }, typed);
});

test('G5: nothing typed is 400', () => {
  for (const typed of ['', '  ', '。', 42, null, undefined, ['bu4']]) refused(HE, typed, 'Type an answer first.');
});

test('G6: bad data is a TypeError, never a 400', () => {
  const bad = [
    { ...HE, usage: 'nope' }, { ...HE, usage: 'toString' },
    { ...HE, gapAt: [0, 1] }, { ...HE, gapAt: undefined },
    { ...HE, ruby: undefined }, { ...HE, ruby: '我【wǒ】不【bù】喝【hē】。' },
    z('我【wǒ】不，喝【hē】', '不'), z('我【wǒ】不【bux】喝【hē】', '不'),
  ];
  for (const s of bad) assert.throws(() => gradeZh(s, 'bu4'), TypeError, JSON.stringify(s));
});

// Old 44: tone and syllable apart, sandhi, shakes, 了/得/地

test('T1: right syllable, wrong tone is Again at once', () => {
  const out = { verdict: 'wrong', rating: 'again', done: true, reason: 'Right syllable, wrong tone: bù.', correction: '不 bù: right syllable, wrong tone' };
  assert.deepEqual(gradeZh(HE, 'bu2'), out);
  assert.deepEqual(gradeZh(HE, 'bú', { retry: true }), out);
  assert.equal(gradeZh(MEIYOU, 'mei2you4').reason, 'Right syllable, wrong tone: méiyǒu.');
  assert.equal(gradeZh(MEIYOU, 'mei2you').rating, 'again');   // a missing digit next to a tone is the neutral tone
  const written = z('我【wǒ】不【bú】喝【hē】。', '不');   // review 1055 [P1]: the rule decides, not the tone the source wrote
  assert.equal(gradeZh(written, 'bu2').reason, 'Right syllable, wrong tone: bù.');
  assert.equal(verdict(written, 'bu4'), 'correct');
});

test('T2: 不 and 一 pass in the citation and the spoken form', () => {
  for (const typed of ['bu4', 'bu2', 'bú']) assert.deepEqual(gradeZh(SHI, typed), { verdict: 'correct', rating: 'good', done: true, reason: '不 is read bú.' }, typed);
  const hbh = z('好【hǎo】不【bù】好【hǎo】？', '不');
  for (const typed of ['bu4', 'bu5', 'bu']) assert.equal(verdict(hbh, typed), 'correct', typed);
  const tian = z('我【wǒ】一【yī】天【tiān】喝【hē】两【liǎng】杯【bēi】茶【chá】。', '一');
  for (const typed of ['yi1', 'yi4']) assert.equal(verdict(tian, typed), 'correct', typed);
  assert.equal(gradeZh(tian, 'yi2').reason, 'Right syllable, wrong tone: yì.');
  const ge = z('我【wǒ】一【yī】个【gè】人【rén】去【qù】。', '一');
  for (const typed of ['yi1', 'yi2']) assert.equal(verdict(ge, typed), 'correct', typed);
  const yue = z('今【jīn】天【tiān】是【shì】一【yī】月【yuè】一【yī】号【hào】。', '一');
  assert.equal(verdict(yue, 'yi1'), 'correct');
  assert.equal(gradeZh(yue, 'yi4').rating, 'again');
});

test('T3: a third tone before a third tone may be typed as the 2nd', () => {
  const nh = z('你【nǐ】好【hǎo】。', '你好');
  for (const typed of ['ni3hao3', 'ni2hao3', 'ní hǎo']) assert.equal(verdict(nh, typed), 'correct', typed);
  assert.equal(gradeZh(nh, 'ni3hao2').reason, 'Right syllable, wrong tone: nǐhǎo.');
});

test('T4: a neutral syllable takes its neutral form or a full tone', () => {
  const de = z('我【wǒ】的【de】书【shū】。', '的');
  for (const typed of ['de5', 'de', 'de2', 'dé']) assert.deepEqual(gradeZh(de, typed), { verdict: 'correct', rating: 'good', done: true, reason: '的 is read de.' }, typed);
});

test('T5: another reading of 了, 得 or 地 is never wrong', () => {
  const dei = z('他【tā】跑【pǎo】得【de】很【hěn】快【kuài】。', '得');
  assert.deepEqual(gradeZh(dei, 'dei3'), { verdict: 'alternate', rating: 'good', done: true, reason: '得 can also be read děi; this sentence has de.' });
  assert.equal(gradeZh(dei, 'dei3', { retry: true }).rating, 'hard');
  assert.equal(verdict(z('我【wǒ】吃【chī】了【le】。', '了'), 'liao3'), 'alternate');
  assert.equal(verdict(z('他【tā】慢【màn】慢【màn】地【de】走【zǒu】。', '地'), 'di4'), 'alternate');
  assert.equal(verdict(z('我【wǒ】了【liǎo】解【jiě】。', '了'), 'le'), 'alternate');
  assert.equal(verdict(z('我【wǒ】吃【chī】了【le】。', '了'), 'liao4'), 'wrong');
  assert.equal(verdict(HE, 'de5'), 'wrong');   // only those three characters
});

test('T6: Han, no tones or unreadable pinyin shake with a 400, nothing rated', () => {
  for (const typed of ['不', 'bu4不', '没有']) refused(HE, typed, 'Switch to ABC and type the pinyin.');
  for (const typed of ['bu', 'mei']) refused(HE, typed, 'Add the tones as numbers, like ni3 hao3.');
  refused(MEIYOU, 'mei you', 'Add the tones as numbers, like ni3 hao3.');
  for (const typed of ['xyz', 'bu6', 'ふ', 'bu4 xyz']) refused(HE, typed, 'Type pinyin with tone numbers, like ni3 hao3.');
});

test('a long answer is graded fast and wrong', () => {
  const start = Date.now();
  assert.equal(verdict(HE, 'bu4'.repeat(3000)), 'wrong');
  assert.ok(Date.now() - start < 1000, `took ${Date.now() - start} ms`);
});

// Old 55 (ticket B): the 不/没 usages of grammar/zh/bu-mei.md

const IDS = ['bu-shi', 'bu-other', 'mei-past', 'mei-you'];
const as = (usage, ruby, form) => z(ruby, form, { usage });

test('B5, B6: four usages, each [hint, why]; a hint never names the answer', () => {
  assert.deepEqual(Object.keys(RULES_ZH).filter(u => u !== U), IDS);
  for (const id of IDS) {
    const [h, w] = RULES_ZH[id];
    assert.ok(typeof h === 'string' && typeof w === 'string' && h && w, id);
    assert.ok(!/[不没]|b[uùú]|m[eé]i/u.test(h), id);
  }
  const bu = as('bu-other', '我【wǒ】不【bù】喝【hē】咖【kā】啡【fēi】。', '不');
  assert.deepEqual(gradeZh(bu, 'mei2'), { verdict: 'wrong', rating: null, done: false, hint: RULES_ZH['bu-other'][0] });
  assert.equal(gradeZh(bu, 'mei2', { retry: true }).correction, `不 bù: ${RULES_ZH['bu-other'][1]}`);
});

test('B7: mei-past takes 没 for 没有 and back, as an alternate', () => {
  const mei = as('mei-past', '我【wǒ】昨【zuó】天【tiān】没【méi】去【qù】。', '没');
  const meiyou = as('mei-past', '我【wǒ】昨【zuó】天【tiān】没【méi】有【yǒu】去【qù】。', '没有');
  assert.deepEqual(gradeZh(mei, 'mei2'), { verdict: 'correct', rating: 'good', done: true, reason: '没 is read méi.' });
  for (const typed of ['mei2you3', 'mei2 you3', 'méiyǒu']) {
    assert.deepEqual(gradeZh(mei, typed), { verdict: 'alternate', rating: 'good', done: true, reason: '没有 says the same here; this sentence has 没 méi.' }, typed);
  }
  assert.equal(gradeZh(mei, 'mei2you3', { retry: true }).rating, 'hard');
  assert.deepEqual(gradeZh(meiyou, 'mei2you3'), { verdict: 'correct', rating: 'good', done: true, reason: '没有 is read méiyǒu.' });
  assert.deepEqual(gradeZh(meiyou, 'mei2'), { verdict: 'alternate', rating: 'good', done: true, reason: '没 says the same here; this sentence has 没有 méiyǒu.' });
  assert.deepEqual(gradeZh(mei, 'mei2you2'), { verdict: 'wrong', rating: 'again', done: true, reason: 'Right syllable, wrong tone: méiyǒu.', correction: '没有 méiyǒu: right syllable, wrong tone' });
  assert.equal(gradeZh(meiyou, 'mei3').reason, 'Right syllable, wrong tone: méi.');
  const buy = as('mei-past', '他【tā】没【méi】买【mǎi】。', '没');   // P7 holds on the swapped 有: yǒu before mǎi may be yóu
  for (const typed of ['mei2you3', 'mei2you2']) assert.equal(verdict(buy, typed), 'alternate', typed);
  // A wrong answer of the other's length gets the hint, then the sentence's own correction.
  assert.deepEqual(gradeZh(mei, 'bu4 shi4'), { verdict: 'wrong', rating: null, done: false, hint: RULES_ZH['mei-past'][0] });
  assert.equal(gradeZh(mei, 'bu4 shi4', { retry: true }).correction, `没 méi: ${RULES_ZH['mei-past'][1]}`);
});

test('Lesson 04: a 没有 gap of meiyou-dont-have takes 没 as an alternate', () => {
  const has = as('meiyou-dont-have', '我【wǒ】没【méi】有【yǒu】钱【qián】。', '没有');
  const grade = typed => gradeGap(has, typed, { hint: 'h', why: 'w' });
  assert.deepEqual(grade('mei2'), { verdict: 'alternate', rating: 'good', done: true, reason: '没 says the same here; this sentence has 没有 méiyǒu.' });
  assert.equal(grade('mei2you3').verdict, 'correct');
  assert.equal(grade('mei3').reason, 'Right syllable, wrong tone: méi.');
});

test('B8: no swap outside mei-past, nor where 有 already follows the gap', () => {
  const have = as('mei-you', '我【wǒ】没【méi】有【yǒu】哥【gē】哥【ge】。', '没');
  assert.equal(verdict(have, 'mei2'), 'correct');
  assert.deepEqual(gradeZh(have, 'mei2you3'), { verdict: 'wrong', rating: null, done: false, hint: RULES_ZH['mei-you'][0] });
  assert.equal(verdict(as('bu-shi', '我【wǒ】不【bù】是【shì】老【lǎo】师【shī】。', '不'), 'mei2'), 'wrong');
  assert.equal(verdict(as('mei-past', '我【wǒ】没【méi】有【yǒu】去【qù】。', '没'), 'mei2you3'), 'wrong');   // 没有有 is no sentence
});

// Ticket 82: a lesson's items, graded on the server alone with the usage's own hint and why.
const RULE = { hint: 'Which verb says that you have something?', why: '有 says what you have.' };
const lesson = (ruby, form) => ({ ...z(ruby, form), usage: 'you-have' });
const DAUGHTER = lesson('我【wǒ】有【yǒu】一【yī】个【gè】女【nǚ】儿【ér】。', '有');
const whole = { id: 'w', zh: DAUGHTER.zh, ruby: DAUGHTER.ruby };
const RIGHT = { id: 'r', zh: '我没有姐姐。', ruby: '我【wǒ】没【méi】有【yǒu】姐【jiě】姐【jie】。' };

test('82 G1: a lesson gap: right is Good, the right syllable in a wrong tone is Again (G4)', () => {
  assert.deepEqual(gradeGap(DAUGHTER, 'you3', RULE), { verdict: 'correct', rating: 'good', done: true, reason: '有 is read yǒu.' });
  const out = gradeGap(DAUGHTER, 'you4', RULE);
  assert.equal(out.verdict, 'wrong'); assert.equal(out.rating, 'again'); assert.equal(out.done, true);
  assert.equal(out.reason, 'Right syllable, wrong tone: yǒu.');
});

test('82 G2: Han or no tones shake, with no rating (G7)', () => {
  assert.throws(() => gradeGap(DAUGHTER, '有', RULE), { status: 400, message: 'Switch to ABC and type the pinyin.' });
  assert.throws(() => gradeGap(DAUGHTER, 'you', RULE), { status: 400, message: 'Add the tones as numbers, like ni3 hao3.' });
  assert.throws(() => gradeGap(DAUGHTER, '   ', RULE), { status: 400, message: 'Type an answer first.' });
});

test('82 G3: another syllable gets the usage\'s hint, then Again with its why; right after a hint is Hard', () => {
  assert.deepEqual(gradeGap(DAUGHTER, 'zai4', RULE), { verdict: 'wrong', rating: null, done: false, hint: RULE.hint });
  const out = gradeGap(DAUGHTER, 'zai4', { ...RULE, retry: true });
  assert.equal(out.rating, 'again'); assert.equal(out.done, true); assert.equal(out.reason, RULE.why);
  assert.equal(gradeGap(DAUGHTER, 'you3', { ...RULE, retry: true }).rating, 'hard');
});

test('82 G4: the rules that stay: neutral tones, 不, third tones, other readings', () => {
  const le = lesson('我【wǒ】买【mǎi】了【le】书【shū】。', '了');
  for (const t of ['le5', 'le4', 'le']) assert.equal(gradeGap(le, t, RULE).verdict, 'correct', t);
  assert.equal(gradeGap(le, 'liao3', RULE).verdict, 'alternate');
  const bu = lesson('我【wǒ】不【bù】去【qù】。', '不');
  for (const t of ['bu4', 'bu2']) assert.equal(gradeGap(bu, t, RULE).verdict, 'correct', t);
  const ni = lesson('你【nǐ】好【hǎo】。', '你');
  for (const t of ['ni3', 'ni2']) assert.equal(gradeGap(ni, t, RULE).verdict, 'correct', t);
});

test('82 G5: two syllables read joined or spaced; a wrong count is a wrong syllable', () => {
  const yijing = lesson('我【wǒ】已【yǐ】经【jīng】吃【chī】了【le】。', '已经');
  for (const t of ['yi3jing1', 'yi3 jing1', 'yǐjīng']) assert.equal(gradeGap(yijing, t, RULE).verdict, 'correct', t);
  for (const t of ['yi3', 'yi3 jing1 chi1']) assert.equal(gradeGap(yijing, t, RULE).verdict, 'wrong', t);
});

test('82 G6: a lesson gap needs no RULES_ZH row, and gradeZh still asks for one', () => {
  assert.equal(Object.hasOwn(RULES_ZH, 'you-have'), false);
  assert.throws(() => gradeZh(DAUGHTER, 'you3'), /No rule/);
});

test('82 D1, D3: a dictation is right in numbers or marks, spaced or joined, with or without punctuation', () => {
  for (const t of ['wo3 you3 yi1 ge4 nv3 er2', 'wo3you3yi1ge4nv3er2', 'wǒ yǒu yī gè nǚ ér', 'wo3 you3, yi1 ge4 nv3 er2.', 'wo3 you3 yi2 ge4 nv3 er2'])
    assert.deepEqual(gradeDictation(whole, t), { verdict: 'correct', rating: null, done: true, slips: [], pinyin: 'wǒ yǒu yí gè nǚ ér' }, t);
});

test('82 D2: a slip is named by character, and a dictation never rates', () => {
  const tone = gradeDictation(whole, 'wo3 you4 yi1 ge4 nv3 er2');
  assert.deepEqual(tone, { verdict: 'wrong', rating: null, done: true, slips: [{ t: '有', at: 1, said: 'yòu', right: 'yǒu' }], pinyin: 'wǒ yǒu yí gè nǚ ér' });
  assert.deepEqual(gradeDictation(whole, 'wo3 zai4 yi1 ge4 nv3 er2').slips, [{ t: '有', at: 1, said: 'zài', right: 'yǒu' }]);
  const short = gradeDictation(whole, 'wo3 you3');
  assert.equal(short.verdict, 'wrong'); assert.deepEqual(short.slips, []); assert.equal(short.rating, null);
  assert.throws(() => gradeDictation(whole, 'wo you yi ge nv er'), { status: 400, message: 'Add the tones as numbers, like ni3 hao3.' });
  assert.throws(() => gradeDictation(whole, '我有'), { status: 400, message: 'Switch to ABC and type the pinyin.' });
});

test('82 F1, F2: a fix rates by its syllables; a wrong tone is marked and costs nothing (PZ8)', () => {
  assert.deepEqual(gradeFix(RIGHT, 'wo3 mei2 you3 jie3 jie5', RULE), { verdict: 'correct', rating: 'good', done: true, slips: [], pinyin: 'wǒ méi yǒu jiě jie' });
  assert.deepEqual(gradeFix(RIGHT, 'wo3 mei3 you3 jie3 jie5', RULE), { verdict: 'correct', rating: 'good', done: true, slips: [{ t: '没', at: 1, said: 'měi', right: 'méi' }], pinyin: 'wǒ méi yǒu jiě jie' });
  assert.equal(gradeFix(RIGHT, 'wo3 mei2 you3 jie3 jie5', { ...RULE, retry: true }).rating, 'hard');
});

test('82 F3: a fix with no tones at all shakes (G7)', () => {
  assert.throws(() => gradeFix(RIGHT, 'wo mei you jie jie', RULE), { status: 400, message: 'Add the tones as numbers, like ni3 hao3.' });
});

test('82 F4: a wrong syllable gets the hint, then Again with the why', () => {
  assert.deepEqual(gradeFix(RIGHT, 'wo3 bu4 you3 jie3 jie5', RULE), { verdict: 'wrong', rating: null, done: false, hint: RULE.hint });
  const out = gradeFix(RIGHT, 'wo3 bu4 you3 jie3 jie5', { ...RULE, retry: true });
  assert.equal(out.verdict, 'wrong'); assert.equal(out.rating, 'again'); assert.equal(out.done, true); assert.equal(out.reason, RULE.why);
  assert.deepEqual(out.slips, [{ t: '没', at: 1, said: 'bù', right: 'méi' }]);
});

test('82 F5: only the changed part is wrong: the whole sentence is the answer', () => {
  assert.equal(gradeFix(RIGHT, 'mei2 you3', RULE).verdict, 'wrong');
});

test('82 T1: tiles: the words in order; one retry; never a rating', () => {
  const tiles = { words: ['我', '有', '一', '个', '女儿'] };
  assert.deepEqual(gradeTiles(tiles, '我 有 一 个 女儿', RULE), { verdict: 'correct', rating: null, done: true });
  assert.deepEqual(gradeTiles(tiles, '有 我 一 个 女儿', RULE), { verdict: 'wrong', rating: null, done: false, hint: RULE.hint });
  assert.deepEqual(gradeTiles(tiles, '有 我 一 个 女儿', { ...RULE, retry: true }), { verdict: 'wrong', rating: null, done: true, reason: RULE.why });
  assert.throws(() => gradeTiles(tiles, '  ', RULE), { status: 400 });
});

test('82 C1: choose: the two options and nothing else, never a rating', () => {
  const item = { form: '有', other: '在' };
  assert.deepEqual(gradeChoose(item, '有'), { verdict: 'correct', rating: null, done: true });
  assert.deepEqual(gradeChoose(item, '在'), { verdict: 'wrong', rating: null, done: true });
  for (const t of ['是', '', null]) assert.throws(() => gradeChoose(item, t), { status: 400 }, String(t));
});

test('82 N1: the lesson grader never imports the model', () => {
  const source = readFileSync(new URL('../lib/grade-zh.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /claude\.js/);
});
