import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, show } from '../lib/session.js';

const POINT = 'ja/ni-de';
const base = { en: 'x', source: 'Tatoeba', licence: 'CC BY 2.0 FR' };
const ja = (text, gapAt, ruby) => ({ id: 'j1', usage: 'ni-destination', ja: text, gapAt, form: text.slice(...gapAt), accepted: ['ni', 'he'], ...(ruby && { ruby }), ...base });
// Since ticket 22 each half is word groups ({parts, word?}); these tests are about the parts, so the groups are flattened back.
const payload = s => {
  const p = show({ sentences: [s], cards: [], log: [] }, { ...fresh(POINT), current: { usage: s.usage, sentence: s.id, practice: false } });
  if (p.ruby) p.ruby = { before: p.ruby.before.flatMap(g => g.parts), after: p.ruby.after.flatMap(g => g.parts) };
  return p;
};

test('J3: the ruby is split around the gap and the gapped character is in neither half', () => {
  const p = payload(ja('家に帰る', [1, 2], '家【いえ】に帰【かえ】る'));
  assert.deepEqual(p.ruby, { before: [{ t: '家', rt: 'いえ' }], after: [{ t: '帰', rt: 'かえ' }, { t: 'る' }] });
});

test('a gap inside a plain run splits the run in two', () => {
  const p = payload(ja('私は学校で勉強する', [4, 5], '私【わたし】は学校【がっこう】で勉強【べんきょう】する'));
  assert.deepEqual(p.ruby.before, [{ t: '私', rt: 'わたし' }, { t: 'は' }, { t: '学校', rt: 'がっこう' }]);
  const q = payload(ja('これは本です', [1, 3], 'これは本【ほん】です'));   // gap on こ|れは|本: cut inside a plain part
  assert.deepEqual(q.ruby, { before: [{ t: 'こ' }], after: [{ t: '本', rt: 'ほん' }, { t: 'です' }] });
});

test('missing or invalid ruby gives plain parts around the gap', () => {
  for (const ruby of [undefined, '家に帰る', '家【ie】に帰る', '家【いえ】に帰り', 42])
    assert.deepEqual(payload(ja('家に帰る', [1, 2], ruby)).ruby, { before: [{ t: '家' }], after: [{ t: '帰る' }] }, String(ruby));
  assert.deepEqual(payload(ja('に帰る', [0, 1])).ruby, { before: [], after: [{ t: '帰る' }] });
});

test('a ruby part across the gap is a data bug', () => {
  assert.throws(() => payload(ja('学校で勉強', [1, 3], '学校【がっこう】で勉強【べんきょう】')), { name: 'TypeError' });
});

test('neither accepted nor the answer appears in the payload', () => {
  const p = payload(ja('学校へ行く', [2, 3], '学校【がっこう】へ行【い】く'));
  const text = JSON.stringify(p);
  assert.ok(!text.includes('accepted') && !text.includes('"form"') && !text.includes('へ'), text);
  assert.equal(p.sentence.gap, '学校___行く');
});

test('a Spanish payload has no ruby key', () => {
  const p = payload({ id: 's1', usage: 'ser-identity', es: 'Yo soy alguien.', form: 'soy', ...base });
  assert.ok(!('ruby' in p));
});

test('a non-NFC sentence falls back to plain parts: the answer cannot leak through shifted offsets', () => {
  const nfd = 'すぐに帰る'.normalize('NFD');   // ぐ = く + combining voiced mark, so offsets differ from NFC
  const p = payload(ja(nfd, [4, 5], 'すぐに帰【かえ】る'));
  assert.equal(JSON.stringify(p.ruby).includes('帰'), false);   // the gapped character, cut by the original offsets, as in gapped()
  assert.equal(p.ruby.before.map(x => x.t).join(''), nfd.slice(0, 4));
  assert.deepEqual(p.ruby.after, [{ t: 'る' }]);
});
