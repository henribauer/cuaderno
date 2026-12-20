// A small, pure Markdown renderer: headings (h1–h3), paragraphs, bullet and numbered lists (one level of nesting
// and more), tables, quotes and Obsidian callouts, code fences, `code`, **bold**, *italic*, ~~struck~~, and links
// to http(s) or to the site's own /grammar/ pages. Everything is HTML-escaped first, so no input can open a tag or
// an attribute. { notes: true } is for Henri's Obsidian notes (ticket 59): a single line break stays a break, and on
// a ja page every run of kana and kanji carries lang="ja" and a reading in 【】 after a kanji word is its furigana (ticket 61);
// on a zh page every Han run carries lang="zh" and italics, which the notes keep for pinyin, carry lang="zh-Latn" (ticket 63).
// ponytail: not CommonMark. A list item holds its text and nested lists only: a blank line ends the list, and a fence
// inside an item is text. The notes use neither (a test renders every imported page); widen it when one does.
import { KANJI, KANA } from './ruby.js';

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const CJK = /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef\u{20000}-\u{3134f}]+/gu;   // kana, kanji, CJK punctuation, full width
const CALLOUTS = new Set(['note', 'tip', 'warning', 'important', 'summary']);
const ITEM = /^(\s*)(-|\d+\.) (.*)$/;
const RULE = /^\|(?:\s*:?-+:?\s*\|)+\s*$/;   // the |---|---| line under a table's head

const RUBY = new RegExp(`([${KANJI}]+)【([${KANA}]+)】`, 'gu');   // 漢字【かんじ】: kana only, any other bracket stays text; <rp> so copy and screen readers get 漢字(かんじ)

const runs = (s, o) => o.runs ? s.replace(CJK, m => `<span lang="${o.lang}">${o.lang === 'ja' ? m.replace(RUBY, '<ruby>$1<rp>(</rp><rt>$2</rt><rp>)</rp></ruby>') : m}</span>`) : s;

function inline(escaped, o) {
  const stash = [];
  const hold = html => `\0${stash.push(html) - 1}\0`;
  const fmt = s => {
    s = s
      .replace(/~~([^]+?)~~/g, `<s${o.bold}>$1</s>`)
      // bold holds whole *italics*, each ending before a non-star or the closing **: so ***x** y*, ***x* y**, ***x*** and two in a row all nest (review 63)
      .replace(/\*\*((?:[^*]|\*[^*]+\*(?=[^*]|\*\*))+?)\*\*/g, `<strong${o.bold}>$1</strong>`)
      .replace(/\*([^]+?)\*/g, `<i lang="${o.italic}">$1</i>`);
    return runs(s, o);
  };
  let s = escaped.replace(/`([^`]+)`/g, (_, c) => hold(`<code>${runs(c, o)}</code>`));
  s = s.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))*)\)/g, (_, text, url) =>
    hold(/^(?:https?:\/\/[^\0]*|\/grammar\/[a-z0-9/-]+)$/.test(url) ? `<a href="${url}">${fmt(text)}</a>` : fmt(text)));   // a code span in the URL: no link
  s = fmt(s);
  const restore = t => t.replace(/\0(\d+)\0/g, (_, i) => restore(stash[i]));   // a link's text can hold code
  return restore(s);
}
const plain = html => html.replace(/<(rt|rp)>[^<]*<\/\1>/g, '').replace(/<[^>]*>/g, '');   // a table's label reads the kanji, not its furigana too
/** A paragraph's lines in one inline pass (bold may span them): notes keep each break, other pages join with a space. */
const joined = (lines, o) => { const t = inline(lines.join(o.notes ? '\n' : ' '), o); return o.notes ? t.replace(/\n/g, '<br>') : t; };
const startsTable = (lines, i) => lines[i].startsWith('|') && RULE.test(lines[i + 1] ?? '');
const startsBlock = (lines, i) => /^(#{1,3} |```|&gt;)/.test(lines[i]) || ITEM.test(lines[i]) || startsTable(lines, i);

function list(lines, o) {
  const indent = ITEM.exec(lines[0])[1].length;
  const ordered = /\d/.test(ITEM.exec(lines[0])[2]);
  const items = [];
  for (const line of lines) {
    const m = ITEM.exec(line);
    if (m && m[1].length <= indent) items.push({ lines: [m[3].trim()], kids: [] });
    else if (!m && !items.at(-1).kids.length) items.at(-1).lines.push(line.trim());   // a continuation line is the item's text
    else items.at(-1).kids.push(line.slice(indent + 2));   // deeper: belongs to the item above
  }
  const start = ordered ? parseInt(ITEM.exec(lines[0])[2], 10) : 1;
  const tag = ordered ? 'ol' : 'ul';
  const lis = items.map(it => `<li>${joined(it.lines, o)}${it.kids.length ? blocks(it.kids, o).join('') : ''}</li>`).join('');
  return `<${tag}${start !== 1 ? ` start="${start}"` : ''}>${lis}</${tag}>`;
}

function table(rows, o) {
  const cells = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => inline(c.trim(), o));
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells).map(r => r.concat(Array(Math.max(0, head.length - r.length)).fill('')));
  const label = head.map(plain).filter(Boolean).join(', ');
  return `<div class="table" role="region" tabindex="0" aria-label="Table${label ? `: ${label}` : ''}"><table>`
    + `<thead><tr>${head.map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead>`
    + `<tbody>${body.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function quote(lines, o) {
  const body = lines.map(x => x.replace(/^&gt; ?/, ''));
  const c = /^\[!([a-z]+)\][-+]?(?: (.*))?$/.exec(body[0]);
  if (!c) return `<blockquote>${blocks(body, o).join('')}</blockquote>`;
  const type = CALLOUTS.has(c[1]) ? c[1] : 'note';
  const name = c[1][0].toUpperCase() + c[1].slice(1);
  const given = c[2]?.trim();   // the type is always written out: the tints alone don't tell the callouts apart (design review 60)
  const title = given && given.toLowerCase() !== c[1] ? `<span class="callout__k">${name}</span> ${inline(given, o)}` : name;
  return `<div class="callout callout--${type}" role="note"><p class="callout__h">${title}</p>${blocks(body.slice(1), o).join('')}</div>`;
}

function blocks(lines, o) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
      i++;
      out.push(`<pre tabindex="0" role="region" aria-label="Code block"><code>${runs(code.join('\n'), o)}</code></pre>`);   // focusable: it may scroll
      continue;
    }
    const h = /^(#{1,3}) (.+)$/.exec(line);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2].trim(), o)}</h${h[1].length}>`); i++; continue; }
    const take = test => { const got = []; while (i < lines.length && test(lines[i])) got.push(lines[i++]); return got; };
    if (line.startsWith('&gt;')) { out.push(quote(take(x => x.startsWith('&gt;')), o)); continue; }
    if (startsTable(lines, i)) { out.push(table(take(x => x.startsWith('|')), o)); continue; }
    if (ITEM.test(line)) {   // one list per marker kind: "- a" then "1. b" are two lists
      const [, indent, marker] = ITEM.exec(line);
      const kind = m => /\d/.test(m);
      out.push(list(take(x => { const m = ITEM.exec(x); return m ? m[1].length > indent.length || kind(m[2]) === kind(marker) : /^\s+\S/.test(x); }), o));
      continue;
    }
    const para = [lines[i++].trim()];
    while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) para.push(lines[i++].trim());
    out.push(`<p>${joined(para, o)}</p>`);
  }
  return out;
}

/** @param {string} text @param {{lang?: string, notes?: boolean}} [options] @returns {string} */
export function render(text, { lang = 'es', notes = false } = {}) {
  const runs = notes && (lang === 'ja' || lang === 'zh');
  const zh = runs && lang === 'zh';
  // on a zh notes page bold and strike take the language around them (pinyin in italics, English in prose); runs() tags their Han
  const o = { lang: esc(lang), notes, runs, italic: zh ? 'zh-Latn' : esc(lang), bold: zh ? '' : ` lang="${esc(lang)}"` };
  return blocks(esc(text.replace(/\0/g, '')).split(/\r\n?|\n/), o).join('\n');
}
