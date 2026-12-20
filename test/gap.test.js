import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapped } from '../lib/grade.js';

const ja = (gapAt, form = 'に') => ({ id: 't1', ja: '家に帰る', gapAt, form });

test('Japanese sentences are gapped by offsets', () => {
  assert.equal(gapped(ja([1, 2])), '家___帰る');
});

test('a bad gapAt throws', () => {
  const bad = [[-1, 2], [2, 1], [1, 1], [1, 9], [0.5, 2], [1, 2.5], [1], [], null, '12', [1, '2'], [2, 3]];
  for (const gapAt of bad) assert.throws(() => gapped(ja(gapAt)), { name: 'TypeError', message: 'Bad gap in t1' }, JSON.stringify(gapAt));
});

test('Spanish sentences gap as before', () => {
  assert.equal(gapped({ id: 's1', es: 'Ella está lista.', form: 'está' }), 'Ella ___ lista.');
});

test('a Spanish sentence whose form is missing from the text throws', () => {
  assert.throws(() => gapped({ id: 's2', es: 'Ella está lista.', form: 'soy' }), { name: 'TypeError', message: 'Bad gap in s2' });
});
