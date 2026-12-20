import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, save } from '../lib/store.js';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'lang-')), 'nested', 'data.json');

/** Replaces one function of node:fs for the length of a test, for code that imported it by name too. */
function swap(t, name, make) {
  const real = fs[name];
  fs[name] = make(real);
  syncBuiltinESMExports();
  t.after(() => { fs[name] = real; syncBuiltinESMExports(); });
}

test('a missing file is created with the empty shape', () => {
  const file = fresh();
  assert.deepEqual(load(file), { cards: [], log: [], sentences: [] });
  assert.ok(existsSync(file));
});

test('save then load gives the same data and leaves no temp file behind', () => {
  const file = fresh();
  const data = load(file);
  data.log.push({ card: 'a', rating: 'knew', at: '2026-10-11T09:00:00.000Z' });
  save(file, data);
  assert.deepEqual(load(file), data);
  assert.deepEqual(readdirSync(join(file, '..')), ['data.json']);
});

test('a damaged file is never overwritten', () => {
  const file = fresh();
  load(file);
  writeFileSync(file, '{ "cards": [');
  assert.throws(() => load(file), /data\.json/);
  assert.equal(readFileSync(file, 'utf8'), '{ "cards": [');
});

test('a file with the wrong shape is refused, not repaired', () => {
  const file = fresh();
  load(file);
  for (const bad of [{ cards: 'none' }, { cards: [], log: [] }, null]) {
    writeFileSync(file, JSON.stringify(bad));
    assert.throws(() => load(file), /data\.json/);
    assert.equal(readFileSync(file, 'utf8'), JSON.stringify(bad));
  }
});

test('a write that fails leaves the old file as it was, and no temp file', t => {
  const file = fresh();
  const data = load(file);
  const before = readFileSync(file, 'utf8');
  data.log.push({ card: 'a' });
  swap(t, 'writeSync', real => fd => {
    real(fd, '{ "cards": [');
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  });
  assert.throws(() => save(file, data), /ENOSPC/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(readdirSync(join(file, '..')), ['data.json']);
});
