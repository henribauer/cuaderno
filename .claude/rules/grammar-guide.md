---
paths:
  - "scripts/import-guide.js"
  - "scripts/guide-readings.js"
  - "grammar/**"
  - "lib/markdown.js"
  - "test/markdown*"
  - "server.js"
  - "test/server*"
---

<!-- Moved verbatim from language-site/CLAUDE.md on 20261205. Loads when Claude reads or edits a matching file. -->

## Grammar guide (`scripts/import-guide.js`)

`grammar/es/guide/`, `grammar/ja/guide/` and `grammar/zh/guide/` are copies of Henri's lesson notes in the vault (`Cowork OS/Language Lab/{spanish,japanese,mandarin}/grammar/`), with wikilinks turned into site links and `guide.json` holding the index note's chapters. The import shows es and ja titles without their number (in `guide.json`, the H1 and link labels; slugs keep it, and `readings.json` is keyed on those lines), Mandarin keeps it. Don't edit them by hand: Henri edits the note in Obsidian, then the import makes the three folders hold exactly its output: a changed page is rewritten, whatever it didn't write is removed (a renamed note, an iCloud conflict copy `… 2.md`), and an unchanged page is left alone. Keep it that way: deleting and recreating every page made iCloud drop conflict copies into the folders a minute or two later, as placeholders that `test/markdown.test.js` then had to download, and the check gate timed out (20261110). It never touches the drill pages beside them (`ser-estar.md` and the others).

```bash
node scripts/import-guide.js
```

- All three guides run by CEFR level (ticket 123 for es and ja): each index note's `## ` chapters are levels (`A1 — Basics` … ; ja adds `(≈ N5)`), so the order of `guide.json`, of the Lessons tab and of the next lesson is the level order, never the lesson numbers. Inside a level es and ja keep the book's order; es 24 sits at B1 because it needs 20, and es 42 and up stand where their topic is needed (42 before 23). Each numbered note's line 3 names its level and how far it reaches (`A2, parts up to B2`) and links the neighbours in that order. The placement and its sources: `docs/spec-cefr-order.md`.
- `grammar/es/guide/` quotes Bradley & Mackenzie, *Spanish: An Essential Grammar* (© the authors, all rights reserved). It is private study material: it never ships when the site is published.
- Spanish lessons 42 to 48 (B2, ticket 126) and 49 to 53 (C1, ticket 127) are no chapters of the book. Each note is put together from passages copied word for word out of the earlier notes, which keep them; `From [[…]]` under each heading names the note, and only the title, line 3, the intro and the headings are new text. They quote B&M like the rest. Their usages came out of the old lessons' usage files as they were, with their gate sentences, and their items are still stored under the old lesson's number (see the owner rule below). A passage that changes has to change in both notes: `check-practice.js` reads each lesson's own page.
- `grammar/ja/guide/` quotes Tae Kim's *Japanese Grammar Guide* (CC BY-NC-SA 3.0). It ships only non-commercially, with Tae Kim credited and under the same licence.
- `grammar/zh/guide/` (ticket 63) is our own text, written in a session, following the point list of AllSet Learning's *Chinese Grammar Wiki* (CC BY-NC-SA 3.0); each note links the articles it teaches. It ships only non-commercially, with the wiki credited and under the same licence. Example lines are `- Han *pinyin* — English` with CC-CEDICT citation tones (不 bù, 一 yī, no tone change written); on a zh guide page Han runs are `lang="zh"` and italics `lang="zh-Latn"` (Literata has the toned letters), so the zh notes use italics for pinyin only and quote other words ("nicht").

Furigana (ticket 61): `grammar/ja/readings.json` maps each ja line with kanji to the same line in 【】 notation, and the import swaps it in where it strips back to the line; the renderer shows a kana reading after a kanji word as ruby on ja guide pages only. After a note changes, the import alone leaves new or edited lines bare; this asks Claude (one call per 40 lines of a page, about 20 s each) for those lines only and imports again:

```bash
node scripts/guide-readings.js
```

- A line where Henri wrote 【】 himself is never asked. A wrong reading: fix it in `readings.json` and rerun the import, or delete the line there to have it asked again.
