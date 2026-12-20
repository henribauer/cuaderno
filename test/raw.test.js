import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pack, unpack } from '../lib/raw.js';
import { formsEs } from '../lib/forms-es.js';

// Hosted: the private raw files go to a bucket gzipped and come back onto the instance's disk. Temp files only, never ~/claude-local.
test('pack and unpack: a file and a folder come back byte for byte; what is missing is left out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-raw-'));
  writeFileSync(join(dir, 'dict.u8'), '一 一 [yi1] /one/\n');
  mkdirSync(join(dir, 'verbs'));
  const fixture = new URL('./fixtures/verbos/', import.meta.url);
  for (const f of readdirSync(fixture)) writeFileSync(join(dir, 'verbs', f), readFileSync(new URL(f, fixture)));
  const list = [
    { name: 'dict.u8.gz', file: join(dir, 'dict.u8'), option: 'cedict' },
    { name: 'gone.gz', file: join(dir, 'gone'), option: 'subtlexFile' },
    { name: 'verbos.json.gz', dir: join(dir, 'verbs'), option: 'verbosDir' },
  ];
  const packed = pack(list);
  assert.deepEqual(packed.map(p => p.name), ['dict.u8.gz', 'verbos.json.gz']);
  const bucket = new Map(packed.map(p => [p.name, p.bytes]));
  const logs = [];
  const options = await unpack({ get: async n => bucket.get(n) ?? null }, join(dir, 'tmp'), list, m => logs.push(m));
  assert.equal(readFileSync(options.cedict, 'utf8'), '一 一 [yi1] /one/\n');
  assert.equal('subtlexFile' in options, false);
  assert.match(logs.join('\n'), /gone.gz is not in the bucket/);
  for (const f of readdirSync(join(dir, 'verbs'))) assert.equal(readFileSync(join(options.verbosDir, f), 'utf8'), readFileSync(join(dir, 'verbs', f), 'utf8'));
  assert.equal(formsEs(options.verbosDir).size, formsEs(join(dir, 'verbs')).size);
});

test('unpack never writes outside its folder, whatever names the bucket holds', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lang-raw-'));
  const evil = gzipSync(JSON.stringify({ '../escape.json': '{}', 'ok.json': '{}' }));
  const options = await unpack({ get: async () => evil }, join(dir, 'tmp'), [{ name: 'verbos.json.gz', dir: 'x', option: 'verbosDir' }], () => {});
  assert.deepEqual(readdirSync(options.verbosDir), ['ok.json']);
  assert.deepEqual(readdirSync(join(dir, 'tmp')), ['verbos']);
});
