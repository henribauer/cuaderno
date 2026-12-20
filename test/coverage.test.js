import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load, share } from '../lib/coverage.js';

// Ticket 98 (H2): a tiny file in SUBTLEX-CH's shape, in real gb18030 bytes (我 CE D2, 的 B5 C4, 你 C4 E3); never the real file.
const tab = (...a) => Buffer.from(a.join('\t'));
const gb = (bytes, rest) => Buffer.concat([Buffer.from(bytes), tab('', ...rest)]);
function fixture(extra = []) {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-subtlex-')), 'chr');
  const eol = Buffer.from('\r\n');
  writeFileSync(file, Buffer.concat([
    tab('"Total character count: 100"', '', ''), eol, tab('Character', 'CHRCount', 'CHR/million'), eol,
    gb([0xce, 0xd2], ['60', '600000']), eol, gb([0xb5, 0xc4], ['30', '300000']), eol, gb([0xc4, 0xe3], ['x', '1']), eol, ...extra,
  ]));
  return file;
}

test('reads gb18030 rows whose count is all digits, and skips the header lines and malformed rows', () => {
  const cov = load(fixture());
  assert.deepEqual([...cov.counts], [['我', 60], ['的', 30]]);
  assert.equal(cov.total, 90);
});

test('the share of a set of characters, to one decimal; a character the file lacks counts 0', () => {
  const cov = load(fixture());
  assert.equal(share(cov, ['我']), 66.7);
  assert.equal(share(cov, ['我', '的', '们', '我']), 100);
  assert.equal(share(cov, []), 0);
});

test('a file with no rows is wrongly shaped and throws; a missing file throws ENOENT', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'lang-subtlex-')), 'chr');
  writeFileSync(file, 'nothing here\n');
  assert.throws(() => load(file), TypeError);
  assert.throws(() => load(file + '-missing'), { code: 'ENOENT' });
});
