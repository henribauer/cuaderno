import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { mark } from '../lib/pinyin.js';

// Ticket G (old 47, F9): pinyin draws in the site's own fonts. No font tool: a WOFF2 is one brotli stream of its tables,
// so Node's zlib reads the cmap (WOFF2 spec, W3C Recommendation 2024: header, table directory, compressed tables).
const WEB = new URL('../web/', import.meta.url);
const TONED = [...'āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛÜ'];   // capitals: CC-CEDICT's names (Ān)

/** UIntBase128 at `at`: [value, next offset]. */
function base128(b, at) {
  let v = 0;
  for (let i = 0; i < 5; i++) {
    const x = b[at + i];
    v = v * 128 + (x & 0x7f);
    if (!(x & 0x80)) return [v, at + i + 1];
  }
  throw new Error('bad UIntBase128');
}

/** The code points a WOFF2 maps to a glyph (cmap 3,10 format 12 or 3,1 format 4). */
function codePoints(file) {
  const b = readFileSync(file);
  assert.equal(b.toString('latin1', 0, 4), 'wOF2', file.pathname);
  const count = b.readUInt16BE(12), packed = b.readUInt32BE(20);
  let at = 48, offset = 0, cmap = null;
  for (let i = 0; i < count; i++) {
    const flags = b[at++], tag = flags & 0x3f, version = flags >> 6;
    if (tag === 63) at += 4;   // an arbitrary tag spelled out
    let length;
    [length, at] = base128(b, at);
    const glyfOrLoca = tag === 10 || tag === 11;
    if (glyfOrLoca ? version === 0 : version !== 0) [length, at] = base128(b, at);   // transformLength: what the stream holds
    if (tag === 0) cmap = offset;
    offset += length;
  }
  const t = brotliDecompressSync(b.subarray(at, at + packed)).subarray(cmap);
  const records = Array.from({ length: t.readUInt16BE(2) }, (_, i) => ({ id: t.readUInt32BE(4 + i * 8), at: t.readUInt32BE(8 + i * 8) }));
  const sub = records.find(r => r.id === 0x3000a) ?? records.find(r => r.id === 0x30001);
  const s = t.subarray(sub.at), out = new Set();
  if (s.readUInt16BE(0) === 12) {
    for (let g = 0, n = s.readUInt32BE(12); g < n; g++) {
      for (let c = s.readUInt32BE(16 + g * 12); c <= s.readUInt32BE(20 + g * 12); c++) out.add(c);
    }
    return out;
  }
  const seg = s.readUInt16BE(6) / 2, end = 14, start = end + seg * 2 + 2, delta = start + seg * 2, range = delta + seg * 2;
  for (let i = 0; i < seg; i++) {
    const ro = s.readUInt16BE(range + i * 2);
    for (let c = s.readUInt16BE(start + i * 2); c <= s.readUInt16BE(end + i * 2) && c !== 0xffff; c++) {
      const g = ro ? s.readUInt16BE(range + i * 2 + ro + (c - s.readUInt16BE(start + i * 2)) * 2) : 1;
      if (g) out.add(c);
    }
  }
  return out;
}

/** fonts.css as {family, style, file, range}: each face's file and the code points its unicode-range claims. */
function faces() {
  return [...readFileSync(new URL('fonts.css', WEB), 'utf8').matchAll(/@font-face \{([^}]*)\}/gu)].map(([, body]) => ({
    family: /font-family: "([^"]+)"/u.exec(body)[1], style: /font-style: (\w+)/u.exec(body)[1],
    file: new URL(/url\("\/([^"]+)"\)/u.exec(body)[1], WEB),
    range: (/unicode-range: ([^;]+);/u.exec(body)?.[1] ?? '').split(',').map(r => r.trim().slice(2).split('-').map(h => parseInt(h, 16))),
  }));
}
const claims = (range, c) => range.some(([a, z = a]) => c >= a && c <= z);

test('every toned pinyin letter has a glyph in Literata, roman and italic, from the face that claims it', () => {
  const byFace = Map.groupBy(faces(), f => `${f.family} ${f.style}`);
  assert.deepEqual([...byFace.keys()], ['Literata normal', 'Literata italic', 'Atkinson Hyperlegible Next normal', 'Atkinson Hyperlegible Mono normal']);
  for (const name of ['Literata normal', 'Literata italic']) {
    const list = byFace.get(name);
    for (const ch of TONED) {
      const c = ch.codePointAt(0), face = list.find(f => claims(f.range, c));
      assert.ok(face, `${name}: no face claims ${ch}`);
      assert.ok(codePoints(face.file).has(c), `${name}: ${face.file.pathname.split('/').pop()} has no ${ch}`);
    }
  }
});

test('pinyin outside Chinese text is set in Literata, capitals and the pinyin field too, since Atkinson has no ǎ', () => {
  const css = name => readFileSync(new URL(name, WEB), 'utf8');
  assert.match(css('base.css'), /^\[lang="zh-Latn"\] \{ font-family: var\(--font-read\); \}/mu);
  assert.match(css('tokens.css'), /--font-read: "Literata",/u);
  assert.match(css('chars.css'), /^\.answer\[lang="zh-Latn"\] \{ font-family: var\(--font-read\); \}/mu, 'the pinyin prompt, whose .answer font shorthand would win at equal specificity');
  for (const page of ['review.js', 'chars.js', 'read.js']) assert.match(css(page), /const TONED = .*ǍÀĒÉĚÈ/u, page);
  const atkinson = faces().find(f => f.family === 'Atkinson Hyperlegible Next').file;
  assert.ok(!codePoints(atkinson).has(0x1ce), 'if Atkinson ever gets ǎ, pinyin could go back to the UI font');
});

test('the site writes pinyin precomposed, so no combining mark (U+030C) ever needs a glyph', () => {
  const finals = 'a o e i u ü ai ei ao ou an en ang eng ong er ia ie iao iu ian in iang ing iong ua uo uai ui uan un uang ueng üe üan ün'.split(' ');
  for (const base of finals) {
    for (const tone of [1, 2, 3, 4]) {
      const m = mark({ base, tone });
      assert.equal(m, m.normalize('NFC'));
      assert.doesNotMatch(m, /[̀-ͯ]/u, `${base}${tone}`);
    }
  }
});
