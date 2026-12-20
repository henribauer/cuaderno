import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addReadings } from '../scripts/guide-readings.js';
import { importGuide } from '../scripts/import-guide.js';
import { fake, ok } from './helpers.js';

// Ticket 61: furigana for the ja guide. A made-up vault in a tmp folder and a stand-in CLI, never the real model.
const NOTE = '# 05 Particles\n\n猫は部屋にいる。\nひらがなだけ。\n| 私【わたし】 | Henri wrote this reading |\n学校に行く。\n猫は部屋にいる。\n';
const SHOWN = NOTE.replace('# 05 ', '# ');   // the import drops a ja title's number (ticket 122)

function vault(note = NOTE) {
  const root = mkdtempSync(join(tmpdir(), 'readings-vault-'));
  mkdirSync(join(root, 'spanish', 'grammar'), { recursive: true });
  mkdirSync(join(root, 'japanese', 'grammar'), { recursive: true });
  writeFileSync(join(root, 'spanish', 'grammar', '00 Spanish Grammar Index.md'), '# Index\n\n## Ch. 1\n[[01 Ser]]\n');
  writeFileSync(join(root, 'spanish', 'grammar', '01 Ser.md'), '# 01 Ser\n\nSoy 猫.\n');
  writeFileSync(join(root, 'japanese', 'grammar', '00 Japanese Grammar Index.md'), '# Index\n\n## Ch. 3\n[[05 Particles]]\n');
  writeFileSync(join(root, 'japanese', 'grammar', '05 Particles.md'), note);
  mkdirSync(join(root, 'mandarin', 'grammar'), { recursive: true });   // ticket 63: the import reads zh too
  writeFileSync(join(root, 'mandarin', 'grammar', '00 Mandarin Grammar Index.md'), '# Index\n');
  return { vault: root, out: mkdtempSync(join(tmpdir(), 'readings-out-')) };
}
const page = out => readFileSync(join(out, 'ja', 'guide', '05-particles.md'), 'utf8');
const sent = cli => JSON.parse(readFileSync(join(cli.dir, 'stdin'), 'utf8'));

test('A3: each unread kanji line is asked once; a good ruby is saved and shown, a kanji left unread drops its line', async () => {
  const v = vault();
  const cli = fake(ok({ lines: [{ id: 0, ruby: '猫【ねこ】は部屋【へや】にいる。' }, { id: 1, ruby: '学校に行【い】く。' }] }));
  assert.deepEqual(await addReadings({ ...v, ...cli }), { asked: 2, read: 1, dropped: ['05-particles.md: 学校に行く。'], failed: [] });
  assert.deepEqual(sent(cli), { page: '05-particles.md', lines: [{ id: 0, text: '猫は部屋にいる。' }, { id: 1, text: '学校に行く。' }] });
  assert.deepEqual(JSON.parse(readFileSync(join(v.out, 'ja', 'readings.json'), 'utf8')), { '猫は部屋にいる。': '猫【ねこ】は部屋【へや】にいる。' });
  assert.equal(page(v.out), SHOWN.replaceAll('猫は部屋にいる。', '猫【ねこ】は部屋【へや】にいる。'));
  assert.equal(readFileSync(join(v.out, 'es', 'guide', '01-ser.md'), 'utf8'), '# Ser\n\nSoy 猫.\n');   // es is never asked

  const again = fake(ok({ lines: [{ id: 0, ruby: '学校【がっこう】に行【い】く。' }] }));
  assert.deepEqual(await addReadings({ ...v, ...again }), { asked: 1, read: 1, dropped: [], failed: [] });
  assert.deepEqual(sent(again).lines, [{ id: 0, text: '学校に行く。' }]);
  assert.match(page(v.out), /^学校【がっこう】に行【い】く。$/m);

  const none = fake('exit 1');
  assert.deepEqual(await addReadings({ ...v, ...none }), { asked: 0, read: 0, dropped: [], failed: [] });
  assert.equal(existsSync(join(none.dir, 'args')), false);   // nothing left to ask: no call
});

test('A3: an answer whose ids do not line up saves nothing from that call', async () => {
  for (const lines of [[{ id: 0, ruby: '猫【ねこ】は部屋【へや】にいる。' }, { id: 2, ruby: 'x' }], [{ id: 0, ruby: '猫【ねこ】は部屋【へや】にいる。' }, { id: 0, ruby: '猫【ねこ】は部屋【へや】にいる。' }]]) {
    const v = vault();
    const r = await addReadings({ ...v, ...fake(ok({ lines })) });
    assert.equal(r.read, 0);
    assert.match(r.failed[0], /^05-particles\.md: .*Nothing was saved/);
    assert.deepEqual(r.dropped, ['05-particles.md: 猫は部屋にいる。', '05-particles.md: 学校に行く。']);   // review 61: each line is still listed
    assert.deepEqual(JSON.parse(readFileSync(join(v.out, 'ja', 'readings.json'), 'utf8')), {});
    assert.equal(page(v.out), SHOWN);
  }
});

test('A3, A4: a ruby that changes its line, or a line left out, is dropped and listed', async () => {
  const v = vault();
  const r = await addReadings({ ...v, ...fake(ok({ lines: [{ id: 0, ruby: '犬【いぬ】は部屋【へや】にいる。' }] })) });
  assert.deepEqual(r, { asked: 2, read: 0, dropped: ['05-particles.md: 猫は部屋にいる。', '05-particles.md: 学校に行く。'], failed: [] });
  assert.equal(page(v.out), SHOWN);
});

test('review 61: a decomposed answer is saved composed; a decomposed line is dropped; a 【】 holding no kana is no reading', async () => {
  const nfd = 'ご飯を食べる。'.normalize('NFD');
  // review 61 too: Henri's 私【わたし】は leaves a bare 私は to be asked; his partly read line is listed, never asked
  const v = vault(`# 05 Particles\n\n猫【neko】がいる。\n学校で勉強する。\n${nfd}\n私【わたし】は\n私は\n私【わたし】は学校に行く。\n`);
  const cli = fake(ok({ lines: [{ id: 0, ruby: '猫【ねこ】【neko】がいる。' }, { id: 1, ruby: '学校【がっこう】で勉強【べんきょう】する。'.normalize('NFD') },
    { id: 2, ruby: 'ご飯【はん】を食【た】べる。' }, { id: 3, ruby: '私【わたし】は' }] }));
  assert.deepEqual(await addReadings({ ...v, ...cli }), { asked: 4, read: 3,
    dropped: ['05-particles.md: 私【わたし】は学校に行く。 (partly read by hand: left as Henri wrote it)', `05-particles.md: ${nfd}`], failed: [] });
  assert.equal(page(v.out), `# Particles\n\n猫【ねこ】【neko】がいる。\n学校【がっこう】で勉強【べんきょう】する。\n${nfd}\n私【わたし】は\n私【わたし】は\n私【わたし】は学校に行く。\n`);
});

test('A2: the import swaps in only a ja reading that strips back to its line', () => {
  const v = vault();
  mkdirSync(join(v.out, 'ja'), { recursive: true });
  mkdirSync(join(v.out, 'es'), { recursive: true });
  writeFileSync(join(v.out, 'es', 'readings.json'), JSON.stringify({ 'Soy 猫.': 'Soy 猫【ねこ】.' }));   // review 61: es never takes readings
  writeFileSync(join(v.out, 'ja', 'readings.json'), JSON.stringify({ '猫は部屋にいる。': '猫【ねこ】は部屋【へや】にいる。', '学校に行く。': '学校【がっこう】に来【く】る。', constructor: 'x' }));
  importGuide(v);
  assert.equal(page(v.out), SHOWN.replaceAll('猫は部屋にいる。', '猫【ねこ】は部屋【へや】にいる。'));
  assert.equal(readFileSync(join(v.out, 'es', 'guide', '01-ser.md'), 'utf8'), '# Ser\n\nSoy 猫.\n');
  writeFileSync(join(v.out, 'ja', 'readings.json'), '{');
  assert.throws(() => importGuide(v), SyntaxError);   // a damaged file stops the import before anything is deleted
  assert.ok(existsSync(join(v.out, 'ja', 'guide', '05-particles.md')));
});
