import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { applyAudit, auditLesson, checkingSentences, checkingWritten } from '../scripts/audit-lesson.js';
import { loadPool } from '../lib/lesson-kit.js';
import { answers, fake } from './helpers.js';

// No real model (a stand-in CLI), no real files: a tmp root with a note and a usage file, a tmp pool, a tmp verdict folder.
const SLUG = '33-por-vs-para';
const USAGES = { lesson: 33, type: 'contrast', usages: [{ id: 'por-price', name: 'Price', hint: 'In exchange.', why: 'Exchange takes por.', rule: 'Exchange, price', words: ['por'] }] };
const tatoeba = (id, kind, fields = {}) => ({ id: `tatoeba:${id}#${kind}`, lesson: 33, usage: 'por-price', kind, es: 'Lo compré por diez euros.', en: 'I bought it for ten euros.', source: `https://tatoeba.org/en/sentences/show/${id}`, licence: 'CC BY 2.0 FR', ...fields });
const sentence = id => [tatoeba(id, 'choose', { form: 'por', other: 'para' }), tatoeba(id, 'gap', { form: 'por' }), tatoeba(id, 'translate'), tatoeba(id, 'dictation')];
const FIX = { id: 'claude:aaa#fix', lesson: 33, usage: 'por-price', kind: 'fix', es: 'Lo compré para diez euros.', wrong: 'para', right: 'por', en: 'I bought it for ten euros.', rule: 'Exchange, price', source: 'claude-sonnet-5-5', licence: 'own text' };
const OTHER = { ...sentence(9)[1], id: 'tatoeba:9#gap', lesson: 16, usage: 'pret-done' };   // another lesson's row: a usage lesson 33's file doesn't list (ticket 125)

function tmp(items = [...sentence(1), ...sentence(2), FIX, OTHER]) {
  const root = mkdtempSync(join(tmpdir(), 'audit-lesson-'));
  mkdirSync(join(root, 'grammar/es/guide'), { recursive: true });
  mkdirSync(join(root, 'practice/es'), { recursive: true });
  writeFileSync(join(root, 'grammar/es/guide/guide.json'), JSON.stringify({ lang: 'es', chapters: [{ title: 'x', lessons: [{ slug: '00-cheat', title: 'c' }, { slug: SLUG, title: 'P' }] }] }));
  writeFileSync(join(root, `grammar/es/guide/${SLUG}.md`), 'The note. Exchange, price: por.\n');
  writeFileSync(join(root, `practice/es/${SLUG}.json`), JSON.stringify(USAGES));
  const pool = join(root, 'pool.json');
  writeFileSync(pool, JSON.stringify({ items, seen: { 33: [1, 2] } }));
  return { root, pool, dir: join(root, 'audit') };
}
const run = (t, cli, extra = {}) => auditLesson({ n: 33, root: t.root, pool: t.pool, dir: t.dir, bin: cli.bin, cwd: cli.cwd, ...extra });
const kept = id => ({ id, verdict: 'keep', why: '' });
const verdictsOf = t => JSON.parse(readFileSync(join(t.dir, '33.json'), 'utf8'));
// A stand-in that keeps each request as asked<N> and answers every id it was sent with `verdict(id)`.
const reader = verdict => fake(`d=$(dirname "$0"); n=$(ls "$d" | grep -c '^asked'); cp "$d/stdin" "$d/asked$n"; cp "$d/args" "$d/argv$n"
"${process.execPath}" - "$d/stdin" <<'EOF'
const text = require('fs').readFileSync(process.argv[2], 'utf8');
const sent = text.startsWith('{') ? JSON.parse(text).sentences : JSON.parse(text.slice(text.lastIndexOf('\\n\\n') + 2)).items;
const verdict = ${verdict};
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { verdicts: sent.map(s => ({ id: s.id, verdict: verdict(s.id), why: 'why' })) } }));
EOF`);
const asked = cli => [0, 1, 2, 3].filter(k => existsSync(join(cli.dir, `asked${k}`))).map(k => readFileSync(join(cli.dir, `asked${k}`), 'utf8'));

test('a lesson is read by sentence and then its written items, one row per sentence, and only its own', async () => {
  const t = tmp(), cli = reader(`id => (id === 'tatoeba:2' ? 'twin' : 'keep')`);
  const r = await run(t, cli, { size: 1 });
  assert.deepEqual(r, { lesson: 33, asked: 3, verdicts: { keep: 2, twin: 1 } });
  const [one, two, written] = asked(cli);
  assert.deepEqual(JSON.parse(one).sentences, [{ id: 'tatoeba:1', usage: 'por-price', es: 'Lo compré por diez euros.', en: 'I bought it for ten euros.', form: 'por', other: 'para' }]);
  assert.equal(JSON.parse(two).sentences[0].id, 'tatoeba:2');
  assert.match(written, /^<note-[0-9a-f]{8}>\nThe note\. Exchange, price: por\.\n\n<\/note-/);
  assert.deepEqual(JSON.parse(written.slice(written.lastIndexOf('\n\n') + 2)).items.map(i => i.id), ['claude:aaa']);
  assert.ok(!written.includes('own text'), 'source and licence stay out');
  assert.deepEqual(verdictsOf(t)['tatoeba:2'], { verdict: 'twin', why: 'why' });
  assert.deepEqual(verdictsOf(t)['tatoeba:1'], { verdict: 'keep' });
});

test('a rerun reads only what has no verdict: an id left out comes again, a new item too, nothing else', async () => {
  const t = tmp([...sentence(1), ...sentence(2)]);
  const first = await run(t, answers({ verdicts: [kept('tatoeba:1')] }), { size: 2 });
  assert.equal(first.failed, undefined);
  writeFileSync(t.pool, JSON.stringify({ items: [...sentence(1), ...sentence(2), FIX], seen: {} }));
  const cli = reader(`() => 'keep'`);
  await run(t, cli);
  const [again, written] = asked(cli);
  assert.deepEqual(JSON.parse(again).sentences.map(s => s.id), ['tatoeba:2']);
  assert.match(written, /claude:aaa/);
  const quiet = reader(`() => 'keep'`);
  assert.deepEqual(await run(t, quiet), { lesson: 33, asked: 0, verdicts: {} });
  assert.deepEqual(asked(quiet), []);
});

test('a new written item is read beside the ones kept before, which get no verdict: a repeat of a kept one can be seen', async () => {
  const t = tmp([FIX, { ...FIX, id: 'claude:bbb#fix' }, { ...FIX, id: 'claude:ccc#fix' }]);
  mkdirSync(t.dir);
  writeFileSync(join(t.dir, '33.json'), JSON.stringify({ 'claude:aaa': { verdict: 'keep' }, 'claude:ccc': { verdict: 'wrong', why: 'x' } }));
  const cli = reader(`() => 'duplicate'`);
  assert.deepEqual(await run(t, cli), { lesson: 33, asked: 1, verdicts: { duplicate: 1 } });
  const sent = JSON.parse(asked(cli)[0].split('\n\n').at(-1));
  assert.deepEqual(sent.items.map(i => i.id), ['claude:bbb']);
  assert.deepEqual(sent.kept.map(i => i.id), ['claude:aaa']);
  assert.equal(sent.kept[0].licence, undefined);
});

test('the answer is untrusted: an id not sent, one given twice or an unknown verdict saves nothing of the batch', async () => {
  for (const verdicts of [[kept('tatoeba:77')], [kept('tatoeba:1'), kept('tatoeba:1')], [{ id: 'tatoeba:1', verdict: 'delete everything', why: '' }]]) {
    const t = tmp();
    const r = await run(t, answers({ verdicts }));
    assert.match(r.failed, /do not match/);
    assert.equal(existsSync(join(t.dir, '33.json')), false);
  }
  const t = tmp();
  assert.match((await run(t, answers({ nothing: true }))).failed, /do not match/);
  // A written item's verdict is not a sentence's: lure means nothing there.
  const w = tmp([FIX]);
  assert.match((await run(w, answers({ verdicts: [{ id: 'claude:aaa', verdict: 'lure', why: '' }] }))).failed, /do not match/);
});

test('a failed call stops the run and keeps the batches before it', async () => {
  const t = tmp();
  const cli = fake(`d=$(dirname "$0"); n=$(ls "$d" | grep -c '^asked'); cp "$d/stdin" "$d/asked$n"; [ "$n" = 1 ] && exit 1
echo '{"type":"result","subtype":"success","is_error":false,"result":"","structured_output":{"verdicts":[{"id":"tatoeba:1","verdict":"keep","why":""}]}}'`);
  const r = await run(t, cli, { size: 1 });
  assert.ok(r.failed);
  assert.equal(r.asked, 1);
  assert.deepEqual(Object.keys(verdictsOf(t)), ['tatoeba:1']);
});

test('apply takes what each verdict condemns, keeps seen and other lessons, and changes nothing on a rerun', async () => {
  const items = [...sentence(1), ...sentence(2), ...sentence(3), ...sentence(4), FIX, { ...FIX, id: 'claude:bbb#fix' }, OTHER];
  const t = tmp(items);
  mkdirSync(t.dir);
  writeFileSync(join(t.dir, '33.json'), JSON.stringify({ 'tatoeba:1': { verdict: 'keep' }, 'tatoeba:2': { verdict: 'twin', why: 'x' }, 'tatoeba:3': { verdict: 'lure', why: 'x' }, 'tatoeba:4': { verdict: 'off-usage', why: 'x' }, 'claude:aaa': { verdict: 'wrong', why: 'x' } }));
  writeFileSync(join(t.dir, '16.json'), JSON.stringify({ 'tatoeba:1': { verdict: 'broken', why: 'the same row in another lesson is not this one' } }));
  assert.deepEqual(applyAudit({ pool: t.pool, dir: t.dir, root: t.root, dry: true }), { before: 19, after: 11, lessons: { 33: 8 } });
  assert.equal(loadPool(t.pool).items.length, 19, 'dry saves nothing');
  assert.deepEqual(applyAudit({ pool: t.pool, dir: t.dir, root: t.root }), { before: 19, after: 11, lessons: { 33: 8 } });
  const after = loadPool(t.pool), ids = after.items.map(i => i.id);
  for (const id of ['tatoeba:1#gap', 'tatoeba:1#choose', 'tatoeba:2#translate', 'tatoeba:2#dictation', 'tatoeba:3#gap', 'tatoeba:3#translate', 'claude:bbb#fix', 'tatoeba:9#gap']) assert.ok(ids.includes(id), id);
  for (const id of ['tatoeba:2#gap', 'tatoeba:2#choose', 'tatoeba:3#choose', 'tatoeba:4#gap', 'tatoeba:4#translate', 'tatoeba:4#dictation', 'claude:aaa#fix']) assert.ok(!ids.includes(id), id);
  assert.deepEqual(after.seen, { 33: [1, 2] });
  assert.deepEqual(applyAudit({ pool: t.pool, dir: t.dir, root: t.root }), { before: 11, after: 11, lessons: {} });
  assert.equal(existsSync(`${t.pool}.lock`), false);
});

test('apply waits for no one: another writer holding the pool stops it with nothing changed', () => {
  const t = tmp();
  mkdirSync(t.dir);
  writeFileSync(join(t.dir, '33.json'), JSON.stringify({ 'tatoeba:1': { verdict: 'broken', why: 'x' } }));
  writeFileSync(`${t.pool}.lock`, '1');
  assert.throws(() => applyAudit({ pool: t.pool, dir: t.dir, root: t.root }), /another seed-lesson run/);
  assert.equal(loadPool(t.pool).items.length, 10);
  assert.equal(existsSync(`${t.pool}.lock`), true);
});

// Ticket 84: Mandarin. A4: these hashes are of the prompts as they stood before --lang, so Spanish's verdicts stay valid.
test('A4 Spanish\'s prompts come out word for word as before', () => {
  const LIST = [{ id: 'por-price', name: 'Price', hint: 'In exchange.', why: 'Exchange takes por.', rule: 'Exchange, price', words: ['por'] }];
  const BATCH = [{ id: 'tatoeba:1', usage: 'por-price', es: 'Lo compré por diez euros.', en: 'I bought it for ten euros.', form: 'por', other: 'para' }];
  const sha = x => createHash('sha256').update(JSON.stringify(x).replace(/note-[0-9a-f]{8}/g, 'note-TAG')).digest('hex');
  assert.equal(sha(checkingSentences(LIST, BATCH)), 'e794b3c5d128ce761b7446e4a67a0fbab0f8fb183ca10bcc406f015c81637af1');
  assert.equal(sha(checkingWritten(LIST, 'The note.', [{ id: 'claude:a' }], [])), '83f5fb9ba65ab2f1d9b9ec459affd0ca642fe9c2ceeaa27fd1580f2f5be2333a');
});

const SLUG_ZH = '04-possession-existence';
const USAGES_ZH = { lesson: 4, type: 'contrast', usages: [{ id: 'you-have', name: 'Having', hint: 'Which word?', why: 'It says what you have.', rule: '有 says what you have', words: ['有'] }] };
const zhItem = (key, kind, fields = {}) => ({ id: `${key}#${kind}`, lesson: 4, usage: 'you-have', kind, zh: '我有书。', ruby: '我【wǒ】有【yǒu】书【shū】。', en: 'I have a book.', source: 'https://tatoeba.org/en/sentences/show/1', licence: 'CC BY 2.0 FR', ...fields });
const row = key => [zhItem(key, 'choose', { form: '有', gapAt: [1, 2], other: '在' }), zhItem(key, 'gap', { form: '有', gapAt: [1, 2] }), zhItem(key, 'tiles', { words: ['我', '有', '书'] }), zhItem(key, 'dictation')];
const FIX_ZH = zhItem('claude:bbb', 'fix', { zh: '我是有书。', ruby: '我【wǒ】是【shì】有【yǒu】书【shū】。', right: { zh: '我有书。', ruby: '我【wǒ】有【yǒu】书【shū】。' }, rule: '有 says what you have', source: 'claude-sonnet-5-5', licence: 'own text' });

function tmpZh(items = [...row('tatoeba:1'), ...row('note:aaa'), FIX_ZH]) {
  const root = mkdtempSync(join(tmpdir(), 'audit-zh-'));
  mkdirSync(join(root, 'grammar/zh/guide'), { recursive: true });
  mkdirSync(join(root, 'practice/zh'), { recursive: true });
  writeFileSync(join(root, 'grammar/zh/guide/guide.json'), JSON.stringify({ lang: 'zh', chapters: [{ title: 'A1', lessons: [{ slug: SLUG_ZH, title: '04' }] }] }));
  writeFileSync(join(root, `grammar/zh/guide/${SLUG_ZH}.md`), 'The note. 有 says what you have.\n');
  writeFileSync(join(root, `practice/zh/${SLUG_ZH}.json`), JSON.stringify(USAGES_ZH));
  const pool = join(root, 'pool.json');
  writeFileSync(pool, JSON.stringify({ items, seen: { 4: [1] } }));
  return { root, pool, dir: join(root, 'audit') };
}
const runZh = (t, cli, extra = {}) => auditLesson({ lang: 'zh', n: 4, root: t.root, pool: t.pool, dir: t.dir, bin: cli.bin, cwd: cli.cwd, ...extra });
const argv = (cli, k) => readFileSync(join(cli.dir, `argv${k}`), 'utf8');

test('A1 a Mandarin lesson is read by row, Tatoeba\'s and the note\'s, then its fixes; a stopped run goes on', async () => {
  const t = tmpZh(), cli = reader(`() => 'keep'`);
  const r = await runZh(t, cli);
  assert.deepEqual(r, { lesson: 4, asked: 3, verdicts: { keep: 3 } });
  const [one, written] = asked(cli);
  assert.deepEqual(JSON.parse(one).sentences.map(s => s.id), ['tatoeba:1', 'note:aaa']);
  assert.deepEqual(JSON.parse(one).sentences[0], { id: 'tatoeba:1', usage: 'you-have', zh: '我有书。', ruby: '我【wǒ】有【yǒu】书【shū】。', en: 'I have a book.', form: '有', other: '在', words: ['我', '有', '书'] });
  const fix = JSON.parse(written.slice(written.lastIndexOf('\n\n') + 2)).items[0];
  assert.deepEqual(fix.right, FIX_ZH.right);
  assert.equal(fix.source, undefined);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(t.dir, '4.json'), 'utf8'))).sort(), ['claude:bbb', 'note:aaa', 'tatoeba:1']);
  const again = fake('exit 1');
  assert.deepEqual(await runZh(t, again), { lesson: 4, asked: 0, verdicts: {} });
  assert.equal(existsSync(join(again.dir, 'stdin')), false);
});

test('A2 the prompts say Mandarin and condemn what can go wrong in it', async () => {
  const t = tmpZh(), cli = reader(`() => 'keep'`);
  await runZh(t, cli);
  const [sentences, fixes] = [argv(cli, 0), argv(cli, 1)];
  for (const part of ['Mandarin', 'twin: a second word is just as right', 'reorder: words has a second right order', 'off-usage: the sentence does not show this usage', 'english: en does not say', 'broken: zh is not correct Mandarin']) assert.ok(sentences.includes(part), part);
  for (const part of ['Mandarin', 'zh is acceptable Mandarin as it stands', 'ambiguous: right has a second correction']) assert.ok(fixes.includes(part), part);
  assert.ok(!sentences.includes('Spanish') && !fixes.includes('Spanish'));
});

test('A2 a sentence can be read as a second right order, and a Mandarin fix as a second correction', async () => {
  const t = tmpZh([...row('tatoeba:1'), FIX_ZH]);
  const r = await runZh(t, reader(`id => (id === 'tatoeba:1' ? 'twin-reorder' : 'ambiguous')`));
  assert.deepEqual(r, { lesson: 4, asked: 2, verdicts: { 'twin-reorder': 1, ambiguous: 1 } });
});

test('A2 a verdict the Mandarin prompt doesn\'t name, or a Spanish one, saves nothing of the batch', async () => {
  for (const verdict of ['impossible-own', 'gives-away', 'nope']) {
    const t = tmpZh(row('tatoeba:1'));
    const r = await runZh(t, answers({ verdicts: [{ id: 'tatoeba:1', verdict, why: 'x' }] }));
    assert.match(r.failed, /Nothing of this batch was saved/, verdict);
    assert.equal(existsSync(join(t.dir, '4.json')), false);
  }
});

test('A3 --apply: a second right word costs gap and choose, a second right order the tiles, anything else the whole row; --dry takes nothing; seen stays', async () => {
  const t = tmpZh([...row('tatoeba:1'), ...row('tatoeba:2'), ...row('tatoeba:3'), ...row('tatoeba:4'), ...row('tatoeba:5'), ...row('note:aaa'), FIX_ZH]);
  mkdirSync(t.dir, { recursive: true });
  writeFileSync(join(t.dir, '4.json'), JSON.stringify({ 'tatoeba:1': { verdict: 'twin', why: 'w' }, 'tatoeba:2': { verdict: 'reorder', why: 'w' }, 'tatoeba:3': { verdict: 'broken', why: 'w' }, 'tatoeba:4': { verdict: 'lure', why: 'w' }, 'tatoeba:5': { verdict: 'twin-reorder', why: 'w' }, 'note:aaa': { verdict: 'keep' }, 'claude:bbb': { verdict: 'ambiguous', why: 'w' } }));
  const before = readFileSync(t.pool, 'utf8');
  assert.deepEqual(applyAudit({ lang: 'zh', pool: t.pool, dir: t.dir, root: t.root, dry: true }), { before: 25, after: 13, lessons: { 4: 12 } });
  assert.equal(readFileSync(t.pool, 'utf8'), before);
  applyAudit({ lang: 'zh', pool: t.pool, dir: t.dir, root: t.root });
  const left = loadPool(t.pool, 'zh');
  const kinds = key => left.items.filter(i => i.id.startsWith(`${key}#`)).map(i => i.kind);
  assert.deepEqual(kinds('tatoeba:1'), ['tiles', 'dictation']);
  assert.deepEqual(kinds('tatoeba:2'), ['choose', 'gap', 'dictation']);
  assert.deepEqual(kinds('tatoeba:3'), []);
  assert.deepEqual(kinds('tatoeba:4'), ['gap', 'tiles', 'dictation']);
  assert.deepEqual(kinds('tatoeba:5'), ['dictation']);
  assert.deepEqual(kinds('note:aaa'), ['choose', 'gap', 'tiles', 'dictation']);
  assert.deepEqual(kinds('claude:bbb'), []);
  assert.deepEqual(left.seen, { 4: [1] });
  assert.equal(existsSync(`${t.pool}.lock`), false);
});

// Ticket 125: a lesson's items are its usages', whatever lesson the pool stores them under. Here por-price was lesson 14's
// when rows 5 to 8 were sorted, and lesson 33's file lists it now.
const at14 = id => sentence(id).map(i => ({ ...i, lesson: 14 }));

test('125 A6, A7 a lesson reads the items of its usages stored under another lesson, once; the lesson they left reads none of them', async () => {
  const t = tmp([...sentence(1), ...at14(5), ...at14(6), { ...FIX, id: 'claude:old#fix', lesson: 14 }, { ...FIX, id: 'claude:new#fix', lesson: 14 }, OTHER]);
  mkdirSync(t.dir);
  // Lesson 14 read row 5 and one fix before the usage moved. Its tatoeba:1 is a row of its own, not lesson 33's.
  const old = { 'tatoeba:5': { verdict: 'twin', why: 'x' }, 'claude:old': { verdict: 'keep' }, 'tatoeba:1': { verdict: 'keep' } };
  writeFileSync(join(t.dir, '14.json'), JSON.stringify(old));
  writeFileSync(join(t.dir, '20.json'), JSON.stringify({ 'tatoeba:6': { verdict: 'keep' } }));   // a third lesson's file says nothing here
  const cli = reader(`() => 'keep'`);
  assert.deepEqual(await run(t, cli), { lesson: 33, asked: 3, verdicts: { keep: 3 } });
  const [sentences, written] = asked(cli);
  assert.deepEqual(JSON.parse(sentences).sentences.map(s => s.id), ['tatoeba:1', 'tatoeba:6']);
  const sent = JSON.parse(written.slice(written.lastIndexOf('\n\n') + 2));
  assert.deepEqual([sent.items.map(i => i.id), sent.kept.map(i => i.id)], [['claude:new'], ['claude:old']]);
  assert.deepEqual(Object.keys(verdictsOf(t)).sort(), ['claude:new', 'tatoeba:1', 'tatoeba:6'], 'new verdicts go to the file of the lesson read');
  const again = reader(`() => 'keep'`);
  assert.deepEqual(await run(t, again), { lesson: 33, asked: 0, verdicts: {} }, 'a rerun reads nothing: the rows stored under 14 have their verdict in lesson 33\'s file now');
  assert.deepEqual(asked(again), []);
  // Lesson 14 keeps another usage; the items stored under its number are no longer its own.
  writeFileSync(join(t.root, 'grammar/es/guide/guide.json'), JSON.stringify({ lang: 'es', chapters: [{ title: 'x', lessons: [{ slug: '14-x', title: 'X' }, { slug: SLUG, title: 'P' }] }] }));
  writeFileSync(join(t.root, 'grammar/es/guide/14-x.md'), 'The note.\n');
  writeFileSync(join(t.root, 'practice/es/14-x.json'), JSON.stringify({ lesson: 14, usages: [{ ...USAGES.usages[0], id: 'stays' }] }));
  const quiet = reader(`() => 'keep'`);
  assert.deepEqual(await run(t, quiet, { n: 14 }), { lesson: 14, asked: 0, verdicts: {} });
  assert.deepEqual(asked(quiet), []);
  assert.deepEqual(JSON.parse(readFileSync(join(t.dir, '14.json'), 'utf8')), old, 'the old lesson\'s file is as it was');
});

test('125 A8 apply finds a row\'s verdict in the stored lesson\'s file, then in the file of the lesson that lists its usage, and nowhere else', () => {
  const t = tmp([...at14(5), ...at14(6), ...at14(7), ...at14(8), OTHER]);
  mkdirSync(t.dir);
  writeFileSync(join(t.dir, '14.json'), JSON.stringify({ 'tatoeba:5': { verdict: 'broken', why: 'read before the move' }, 'tatoeba:7': { verdict: 'keep' } }));
  writeFileSync(join(t.dir, '33.json'), JSON.stringify({ 'tatoeba:6': { verdict: 'broken', why: 'read after the move' }, 'tatoeba:7': { verdict: 'broken', why: 'the stored lesson\'s verdict comes first' },
    'tatoeba:9': { verdict: 'broken', why: 'row 9 is not lesson 33\'s' } }));
  writeFileSync(join(t.dir, '20.json'), JSON.stringify({ 'tatoeba:8': { verdict: 'broken', why: 'a third lesson\'s file' } }));
  const before = readFileSync(t.pool, 'utf8');
  assert.deepEqual(applyAudit({ pool: t.pool, dir: t.dir, root: t.root, dry: true }), { before: 17, after: 9, lessons: { 14: 8 } });
  assert.equal(readFileSync(t.pool, 'utf8'), before, 'dry saves nothing');
  applyAudit({ pool: t.pool, dir: t.dir, root: t.root });
  assert.deepEqual(loadPool(t.pool).items, [...at14(7), ...at14(8), OTHER], 'what stays is saved as it was, stored lesson and all');
  assert.deepEqual(applyAudit({ pool: t.pool, dir: t.dir, root: t.root }), { before: 9, after: 9, lessons: {} });
});
