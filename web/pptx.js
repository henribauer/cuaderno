// University import (20261206): the text of a .pptx, slide by slide in the deck's order, read in the browser so the file
// itself never leaves the device. A .pptx is a zip of XML parts; this reads the zip's central directory, inflates only the
// parts it needs with the platform's DecompressionStream, and pulls the text out of <a:t> runs with regular expressions
// (no XML parser, so no entity expansion). After docs/university-spike/pptx_text.py. Runs unchanged in Node for the tests.

const MOST = 20_000_000;   // a part that inflates past this is not read

export class DeckError extends Error {}

const u16 = (b, at) => b[at] | (b[at + 1] << 8);
const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const utf8 = new TextDecoder('utf-8');

/** The zip's entries by name: `{method, offset, size, csize}`. Throws DeckError when it is no zip. */
export function entries(bytes) {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) if (u32(bytes, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new DeckError('This is not a .pptx file. An old .ppt file has to be saved as .pptx first.');
  const count = u16(bytes, end + 10);
  let at = u32(bytes, end + 16);
  const out = new Map();
  for (let k = 0; k < count; k++) {
    if (at + 46 > bytes.length || u32(bytes, at) !== 0x02014b50) throw new DeckError('The file is damaged.');
    const method = u16(bytes, at + 10), csize = u32(bytes, at + 20), size = u32(bytes, at + 24);
    const nlen = u16(bytes, at + 28), xlen = u16(bytes, at + 30), clen = u16(bytes, at + 32), offset = u32(bytes, at + 42);
    out.set(utf8.decode(bytes.subarray(at + 46, at + 46 + nlen)), { method, offset, size, csize });
    at += 46 + nlen + xlen + clen;
  }
  return out;
}

/** One part's text, or null when the zip has no such part. */
export async function part(bytes, list, name) {
  const e = list.get(name);
  if (!e) return null;
  if (e.size > MOST) throw new DeckError(`A part of the file is too large to read (${name}).`);
  const h = e.offset;
  if (u32(bytes, h) !== 0x04034b50) throw new DeckError('The file is damaged.');
  const start = h + 30 + u16(bytes, h + 26) + u16(bytes, h + 28);
  const raw = bytes.subarray(start, start + e.csize);
  if (e.method === 0) return utf8.decode(raw);
  if (e.method !== 8) throw new DeckError('The file is packed in a way the site can’t read.');
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return utf8.decode(await new Response(stream).arrayBuffer());
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()];
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

/** The paragraphs of an XML fragment: the <a:t> runs of each <a:p>, joined, line breaks kept. */
export function paras(xml) {
  const out = [];
  for (const [, p] of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
    const text = [...p.replace(/<a:br\b[^>]*\/>/g, '<a:t>\n</a:t>').matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map(m => unescape(m[1])).join('').trim();
    if (text) out.push(text);
  }
  return out;
}

/** A slide's lines (tables as `| a | b |` rows) and how many pictures it has. */
export function slideText(xml) {
  const lines = [];
  let pictures = 0;
  for (const m of xml.matchAll(/<p:(sp|graphicFrame|pic)\b[\s\S]*?<\/p:\1>/g)) {
    const [body, kind] = [m[0], m[1]];
    if (kind === 'pic') { pictures++; continue; }
    if (kind === 'graphicFrame' && body.includes('<a:tbl>')) {
      for (const [, row] of body.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g))
        lines.push(`| ${[...row.matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(c => paras(c[1]).join(' / ')).join(' | ')} |`);
      continue;
    }
    lines.push(...paras(body));
  }
  return { text: lines.join('\n'), pictures };
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
/** `ppt/slides/../media/x` → `ppt/media/x`. */
const resolve = (from, target) => {
  const parts = from.split('/').slice(0, -1);
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); }
  return parts.join('/');
};

/**
 * The deck: `[{n, text, pictures}]` in the presentation's order (`p:sldIdLst`), numbered from 1 as PowerPoint shows them.
 * A slide marked hidden is left out. Throws DeckError with a sentence the page can show.
 * @param {ArrayBuffer|Uint8Array} buffer
 */
export async function slidesOf(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const list = entries(bytes);
  const pres = await part(bytes, list, 'ppt/presentation.xml');
  const rels = await part(bytes, list, 'ppt/_rels/presentation.xml.rels');
  if (!pres || !rels) throw new DeckError('This is not a PowerPoint file.');
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([t]) => [attr(t, 'Id'), attr(t, 'Target')]));
  const order = [...pres.matchAll(/<p:sldId\b[^>]*>/g)].map(([t]) => target.get(attr(t, 'r:id'))).filter(Boolean);
  const out = [];
  for (const [i, t] of order.entries()) {
    const xml = await part(bytes, list, resolve('ppt/presentation.xml', t));
    if (!xml || /<p:sld\b[^>]*\bshow="0"/.test(xml)) continue;
    out.push({ n: i + 1, ...slideText(xml) });
  }
  if (!out.length) throw new DeckError('The file has no slides.');
  return out;
}
