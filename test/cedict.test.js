import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { load, segment, lookup } from '../lib/cedict.js';

const dict = load(fileURLToPath(new URL('./fixtures/cedict.sample.u8', import.meta.url)));

test('load keys entries by the simplified headword, in file order, and skips the comments', () => {
  assert.deepEqual(dict.get('老师'), [{ pinyin: 'lao3 shi1', senses: ['teacher'] }]);
  assert.deepEqual(dict.get('不是').map(e => e.pinyin), ['bu4 shi4', 'bu4 shi5']);
  assert.equal(dict.has('老師'), false, 'the traditional form is no key');
  assert.equal([...dict.keys()].some(k => k.startsWith('#')), false);
});

test('C9: segment takes the longest dictionary word, left to right, and joins back to the text', () => {
  assert.deepEqual(segment('我们的老师不喝咖啡。', dict), ['我们', '的', '老师', '不', '喝', '咖啡', '。']);
  assert.deepEqual(segment('对不起，我听不懂。', dict), ['对不起', '，', '我', '听不懂', '。']);
  const text = '汤姆有钱吗？';
  assert.equal(segment(text, dict).join(''), text);
});

test('C9: the F3 overrides split what longest match glues wrong', () => {
  assert.deepEqual(segment('我不觉得', dict), ['我', '不', '觉得']);   // not 不觉 + 得
  assert.deepEqual(segment('不合适', dict), ['不', '合适']);   // not 不合 + 适
  assert.deepEqual(segment('可不可以', dict), ['可', '不', '可以']);   // not 可不 + 可以
});

test('C9: no token crosses a cut', () => {
  assert.deepEqual(segment('我没有钱', dict), ['我', '没有', '钱']);
  assert.deepEqual(segment('我没有钱', dict, [1, 2, 3]), ['我', '没', '有', '钱']);
  assert.deepEqual(segment('他不是老师', dict, [1, 2]), ['他', '不', '是', '老师']);
});

test('C11: lookup gives every entry and sense, readings in marks, lowercase readings first, same readings merged', () => {
  assert.deepEqual(lookup(dict, '老师'), [{ pinyin: 'lǎoshī', senses: ['teacher'] }]);
  assert.deepEqual(lookup(dict, '钱').map(e => e.pinyin), ['qián', 'Qián']);
  const cong = lookup(dict, '从');   // two cong2 entries (從 and the variant line) become one
  assert.deepEqual(cong.map(e => e.pinyin), ['cóng', 'Cóng']);
  assert.deepEqual(cong[0].senses.slice(0, 2), ['variant of 从[cong2]', 'from; through; via']);
  assert.deepEqual(cong[1].senses, ['surname Cong']);
  assert.deepEqual(lookup(dict, '不是').map(e => e.pinyin), ['bùshì', 'bùshi']);
});

test('C11: a traditional|simplified pair in a sense shows the simplified one; odd readings stay as written', () => {
  assert.ok(lookup(dict, '朋友')[0].senses.includes('CL:个[ge4],位[wei4]'));
  assert.equal(lookup(dict, '3D打印')[0].pinyin, 'san1 D da3 yin4');
  assert.equal(lookup(dict, '一点儿')[0].pinyin, 'yīdiǎnr');
  assert.deepEqual(lookup(dict, '汤姆'), [{ pinyin: 'Tāngmǔ', senses: ['Tom (name)'] }]);
  assert.deepEqual(lookup(dict, '不存在'), []);
});
