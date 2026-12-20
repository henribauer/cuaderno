import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subjunctiveIn, levelled, a1Lessons } from '../lib/level-es.js';

// 20261208: A1 lessons serve no subjunctive sentences. A hand-made forms Map stands in for verbos.
const forms = new Map([
  ['estén', [{ verb: 'estar', mood: 'subjuntivo', tense: 'presente', person: '3p' }]],
  ['están', [{ verb: 'estar', mood: 'indicativo', tense: 'presente', person: '3p' }]],
  ['fuera', [{ verb: 'ser', mood: 'subjuntivo', tense: 'imperfecto', person: '1s' }, { verb: 'ir', mood: 'subjuntivo', tense: 'imperfecto', person: '1s' }]],
  ['canto', [{ verb: 'cantar', mood: 'indicativo', tense: 'presente', person: '1s' }]],
]);

test('LV1: a word verbos reads only as subjunctive is found; indicative, mixed or unknown words are not', () => {
  assert.equal(subjunctiveIn('Es extraño que las luces estén encendidas.', forms), 'estén');
  assert.equal(subjunctiveIn('Si yo FUERA rico…', forms), 'fuera');
  assert.equal(subjunctiveIn('Las luces están encendidas y yo canto.', forms), null);
  assert.equal(subjunctiveIn('Palabras desconocidas.', forms), null);
});

test('LV2: levelled drops only early lessons\' items with a subjunctive word, in a sentence, a fix or a story beat', () => {
  const items = [
    { id: 'a', lesson: 1, kind: 'gap', es: 'Es raro que ___ estén aquí.' },
    { id: 'b', lesson: 1, kind: 'gap', es: 'Las luces están encendidas.' },
    { id: 'c', lesson: 20, kind: 'gap', es: 'Quiero que estén aquí.' },
    { id: 'd', lesson: 1, kind: 'fix', right: 'Ojalá estén bien.', wrong: 'Ojalá están bien.' },
    { id: 'e', lesson: 1, kind: 'story', beats: [{ text: 'Si fuera rico ___ .' }] },
  ];
  const out = levelled({ items, seen: {} }, forms, new Set([1]));
  assert.deepEqual(out.items.map(i => i.id), ['b', 'c']);
  assert.deepEqual(out.seen, {});
  assert.equal(levelled({ items }, forms, new Set()).items.length, 5);
});

test('LV3: a1Lessons reads the A1 chapter of guide.json; no guide is no lessons', () => {
  const guide = { chapters: [{ title: 'Quick lookup', lessons: [{ slug: '00-x' }] }, { title: 'A1 — Basics', lessons: [{ slug: '01-a' }, { slug: '11-b' }] }, { title: 'A2 — More', lessons: [{ slug: '12-c' }] }] };
  assert.deepEqual([...a1Lessons(guide)], [1, 11]);
  assert.equal(a1Lessons(null).size, 0);
});
