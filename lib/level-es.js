// 20261208 (Henri, design review): a lesson's sentences stay at its level. The A1 lessons come before the subjunctive (B1 in
// the guide), so an A1 lesson leaves out every item whose Spanish holds a word that verbos reads only as a subjunctive form
// (estén, fuera, hubiese). Only a filter on what is served: the pool file itself is never changed (seed and audit own it).

const WORD = /[\p{L}\p{M}]+/gu;

/** The item's Spanish, every part a learner sees: the sentence, a fix's two versions, a story's beats. */
function textsOf(i) {
  const out = [i.es, i.right, i.wrong];
  if (Array.isArray(i.beats)) for (const b of i.beats) out.push(b?.es, b?.text);
  return out.filter(t => typeof t === 'string');
}

/** The first word of `text` that verbos knows only as a subjunctive form, or null. */
export function subjunctiveIn(text, forms) {
  for (const w of text.normalize('NFC').toLowerCase().match(WORD) ?? []) {
    const known = forms.get(w);
    if (known?.length && known.every(e => e.mood === 'subjuntivo')) return w;
  }
  return null;
}

/** The pool without the items of `early` lessons (a Set of lesson numbers) that hold a subjunctive-only word. */
export function levelled(pool, forms, early) {
  if (!early.size) return pool;
  return { ...pool, items: pool.items.filter(i => !(early.has(i.lesson) && textsOf(i).some(t => subjunctiveIn(t, forms)))) };
}

/** The lesson numbers of the guide's A1 chapter, from guide.json's chapters; an empty Set without a guide. */
export function a1Lessons(guide) {
  const out = new Set();
  for (const ch of guide?.chapters ?? []) {
    if (!/^A1\b/.test(ch.title ?? '')) continue;
    for (const l of ch.lessons ?? []) { const n = Number(/^(\d{1,3})-/.exec(l.slug ?? '')?.[1]); if (n) out.add(n); }
  }
  return out;
}
