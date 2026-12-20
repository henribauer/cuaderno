---
paths:
  - "practice/zh/**"
  - "lib/lesson-kit.js"
  - "lib/grade-zh.js"
  - "lib/cedict.js"
  - "lib/pinyin.js"
  - "lib/sandhi.js"
  - "lib/ruby.js"
  - "scripts/seed-lesson-zh.js"
  - "scripts/audit-lesson.js"
  - "web/practice.js"
  - "web/home.js"
  - "test/*zh*"
  - "test/lesson-kit*"
  - "server.js"
  - "test/server*"
---

<!-- Moved verbatim from language-site/CLAUDE.md on 20261205. Loads when Claude reads or edits a matching file. -->

# language-site: Mandarin lessons: seeding, pinyin, audit, serving, page, Today

(From "## Practice lessons (`lib/lesson-kit.js`, tickets 64–70)".)

Mandarin lessons (ticket 81, `lib/lesson-kit.js`): `usages(json, {lang: 'zh'})`, `loadPool(file, 'zh')` and `savePool(file, pool, 'zh')` take the language (default `es`, so Spanish callers are untouched); `check-practice.js` passes the folder name. The pool is `poolFile('zh')`, `pools/practice-zh.json`. A zh usage file has no tenses and no `type: 'forms'`, and its `words` are runs of Han. A zh item has `zh` and `ruby` (one pinyin syllable in marks on every Han character, read by `rubyParts`, so the pool refuses what the grader can't read) and one of `gap`/`choose` (`form`, `gapAt` as `[from, to)` in `zh`; choose adds `other`), `tiles` (`words`, 3 to 12, joining to the Han characters), `dictation`, `fix` (`right: {zh, ruby}`, `rule`). Anything else is a damaged pool.

`scripts/seed-lesson-zh.js` seeds one Mandarin lesson (ticket 83, PZ5), beside the Spanish script and sharing no prompt with it. Without a usage file, one Claude call proposes it from the note, every rule quote-checked; the file is written and the run stops: read it, then run again. A usage is a case a blank can test, so `words` are what the rule decides, never a noun the English gives away, and every extra word costs the others their share of sentences (ticket 88: lesson 04's first list named 14 words, leaving 的 有 在 21 sentences each). With one, it takes Tatoeba sentences checked as the reading pile's are, up to the HSK level of the lesson's chapter in `guide.json` (A1 2, A2 3, B1 4, B2 6, C1 any) and 3 to 14 Han characters, with exactly one word of the lesson as a CC-CEDICT word (有 in 没有 doesn't count) that stands once in the sentence, easiest first, the same share per word. Claude sorts at most `--batches` (default 3, at most 10) batches of 100 into a usage or `none`, and names `other`; a row gives choose, gap, tiles (3 to 12 words) and dictation. A batch whose answer doesn't line up saves nothing and stops the run; earlier batches stay. A word that shares its syllables with another of the lesson's, tones aside (在 and 再), gets no gap and keeps its choose. An `order` lesson takes sentences of 4 to 12 words, one of its words if it names any, and gives tiles and dictation only. It never opens `data.json`, so the site may keep running; restart it to serve the new pool. `practice-zh.json` has the same `.lock` and rules as the Spanish pool.

```bash
node scripts/seed-lesson-zh.js --lesson 4
```

- Every real run calls Claude (up to 5 minutes a batch): it waits for Henri's go, and Henri reads the usage file before the second run.

Every word's pinyin has to be one of its CC-CEDICT readings, a neutral tone on either side passing and 不 and 一 going by the rule (G10); that is stricter than the reading pile's check. `--notes` (ticket 84) tops up: a usage with fewer than 6 gaps (tiles in an `order` lesson) takes the note's example lines (`- zh *pinyin* — en`) with exactly one marked Han run, through the same sort. Its `form` and `gapAt` come from the mark; `source` is `/grammar/zh/guide/<slug>`, `licence` `own text`, ids `note:<hash>#<kind>`; pinyin that doesn't line up or agree with CC-CEDICT drops the line, and `seen` isn't touched. No short usage, no call. `--fixes` makes one call for the note's ✗ sentences that have no fix yet (a ✗ inside prose counts): each answer is dropped, with the reason printed, unless `wrong` is a ✗ sentence, `rule` is word for word in the note, both pinyins line up and agree, and `right` differs and has at most 14 characters. An unknown field or the wrong shape saves nothing and stops the run. Every kept fix prints in full.

```bash
node scripts/seed-lesson-zh.js --lesson 4 --notes
node scripts/seed-lesson-zh.js --lesson 4 --fixes
```

A sentence gets no tiles when reading it right to left splits it differently from `segment()` (多工|作, 没有|钱), or when a split lands on `SPLITS` (这不, 个人). Nothing on disk says which split is right, there being no word-frequency list, so a right split loses its tiles too (ticket 88). `SWAP` in `lib/grade-zh.js` takes 没 on a `meiyou-dont-have` gap; a later lesson with a 没有 usage needs its own line there.

- Both call Claude: they wait for Henri's go, and he reads the printed fixes before they are served. A wrong item means fixing the prompt or the check and running again, never editing the pool by hand.

`scripts/audit-lesson.js --lang zh` is the second reading for Mandarin: its own prompts and verdicts, verdicts in `pools/audit-zh/<n>.json`, and `--apply` under the pool's lock. `twin` (a second right word) costs a sentence its gap and choose, `reorder` (a second right order) its tiles, `twin-reorder` all three, `lure` the choose, anything else the whole row. `--lang` defaults to `es`, whose prompts a test pins by hash.

```bash
node scripts/audit-lesson.js --lang zh --lesson 4
node scripts/audit-lesson.js --lang zh --apply --dry
```

Serving a Mandarin lesson (ticket 85): `/api/lesson/*` takes `zh/<n>` once `practice/zh/<slug>.json` and the pool are there; a missing or damaged one is a 503 for Mandarin alone. `MIXES_ZH` holds the order per `type`, and `GRADE_ZH` the grader per kind: no route can reach the model, and taps go to `GET /api/lookup?point=zh/bu-mei`. `L.show` and `L.answer` take `reading: {data, dict}` for a Mandarin item: the deck for the fade, CC-CEDICT for the word groups (a group with `word` can be looked up), and no dictionary only loses the taps. A choose's buttons read as their sentences do (`readingOf`); if the other word has no sentence in the lesson, neither button has pinyin. "Not right?" works on a wrong gap or fix, no gate. The pool sits beside `practiceFile`, so a server given a temp one can't read the real one.

The Mandarin page (ticket 86) is `web/practice.js` behind `zh`: `RENDER_ZH` and `AFTER_ZH` hold what differs, and Spanish takes the old paths. `web/ruby.js` is the ruby code it shares with `review.js`. Every answer field takes pinyin with tone numbers, and a 400 from the grader (Han typed, no tones) shakes the field and keeps the text. Tiles are pressed or take keys 1 to 9, with no drag and drop; the keys are Mandarin only, so Spanish tiles still have no key. `mixed()` sets `lang` on Han and toned pinyin in server strings. The Lessons tab (`overview`) and the guide's button take Mandarin lessons from `practiceOf` and `practiceState`; `DRILLS` is keyed by `lang/n`, since Mandarin has a lesson 31 too.

Mandarin on Today (ticket 87): the zh row of `/api/home` carries `practice` like Spanish's, once a usage file and the pool work; any trouble makes it null and the row keeps its old tiles. `todayOf`, `nextLesson`, `practiceHome`, `L.due` and `L.today` take the language, so each language has its own 5 new usages a day. Its session is named `today/zh` in `?lesson=` (`TODAYS` in `server.js`; the page is `/practice.html?mode=today&lang=zh`) and Spanish's stays `today`: both can be open and they never mix. `zh/bu-mei` isn't in the session, and the practice tiles replace its review tile until it joins with ticket 89; it has no cards until then. The character deck and the reading pile stay under Characters.
