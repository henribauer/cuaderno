---
paths:
  - "practice/**"
  - "lib/lesson-kit.js"
  - "lib/forms-es.js"
  - "lib/ladder.js"
  - "lib/misformed-es.js"
  - "lib/own-sentence.js"
  - "lib/session.js"
  - "lib/grade*.js"
  - "lib/band-es.js"
  - "lib/calendar.js"
  - "scripts/seed-lesson.js"
  - "scripts/audit-lesson.js"
  - "scripts/check-grader.js"
  - "scripts/check-misformed.js"
  - "scripts/check-practice.js"
  - "web/practice.*"
  - "test/lesson-kit*"
  - "test/ladder*"
  - "test/own-sentence*"
  - "test/misformed*"
  - "test/forms*"
  - "test/grade*"
  - "server.js"
  - "test/server*"
---

<!-- Moved verbatim from language-site/CLAUDE.md on 20261205. Loads when Claude reads or edits a matching file. -->

# language-site: Spanish practice lessons: usage lists, seeding, audit, lesson types, serving, own sentence, grader, form check

(From "## Practice lessons (`lib/lesson-kit.js`, tickets 64–70)".)

- `practice/<lang>/<NN-slug>.json` is a lesson's usage list, named like its guide note; each usage's `rule` quotes Henri's note word for word. These quote the B&M notes, so `practice/es/` never ships, like `grammar/es/guide/`. Run `node scripts/check-practice.js` after a guide import: it lists rules the note no longer contains (exit 1); a stale rule is a warning, never a broken lesson.
- `lib/forms-es.js` reads `verbos` 0.0.3 (Jehle's verb database, CC BY-NC-SA 3.0), unmodified in `~/claude-local/raw/verbos-0.0.3/` (the JSON is in its `verbs/` folder; its `dist/` holds package code that is never imported or run); never shipped while the site is private. `test/fixtures/verbos/` holds three of its files (hablar, ir, ser).
- Usage ids are unique across every point and lesson; `test/lesson-kit.test.js` checks it.
- An item belongs to the lesson whose usage file lists its usage, whatever `lesson` number the pool stores on it (ticket 124; `homed` in `lib/lesson-kit.js`, called where the server loads the pool). So a usage moves to another lesson by moving its object between usage files, and the pool is never rewritten for it. A usage file that can't be read, or is for another lesson than its name says, is left out and logged; an item whose usage no file lists, or two files list, stays with its stored lesson. The server homes the pool once: restart the site after a usage moves, as after a seed run. Cards, log entries and flags name the lesson's point (`es/<n>`) and do not follow a usage: one that has a card or a rated answer under its old lesson stays in that lesson, so read `data.json` for it before a move (S9 of `spec-upper-levels.md`). `seed-lesson-zh.js` still counts by the stored number, so no Mandarin usage moves until it goes by the usage too. A gap whose form is in none of the lesson's tenses is graded by its form's own tense (`keyOf` in `lib/ladder.js`); a translate with no such form, a gap whose verb verbos lacks, and a gap whose form verbos reads in two tenses there (hablamos), go to the word check.
- The item pool is `pools/practice-es.json` (`PRACTICE_FILE`, `poolFile(lang, root)`), `{items, seen}`, in git and never part of `data.json`; the scripts take it under `--root`, so a test's tmp repo never touches the real one; only `scripts/seed-lesson.js` and `scripts/audit-lesson.js --apply` write it. `seen` lists per lesson the Tatoeba ids Claude has sorted, kept or not, so a rerun takes new ones. A damaged pool is never replaced. One run writes it at a time: `practice-es.json.lock` holds the run's pid; a lock left by a run stopped with Ctrl-C stops the next run until it is deleted by hand.

`scripts/seed-lesson.js` seeds one lesson (ticket 65). Without a usage file, one Claude call proposes it from the note, every rule quote-checked; the file is written and the run stops: read it, then run again. With one, Claude sorts at most `--batches` (default 3, at most 10) batches of 100 Tatoeba sentences, each with exactly one form `forms-es` reads as one of the file's tenses and nothing else, and the run adds choose, gap, translate and dictation items to the pool. A batch whose answer doesn't line up saves nothing and stops the run; earlier batches stay saved. It never opens `data.json`, so the site may keep running; restart it to serve the new pool. Both runs count a lesson's items by the usages its file lists, whatever lesson the pool stores them under (ticket 125, `listed` in `lib/lesson-kit.js`), and the Tatoeba run also skips what those stored lessons' `seen` lists hold; a new item carries the lesson's own number, and no stored number is changed. A lesson that turns on haber itself (he comido, si hubiera sabido) has its number in `COMPOUND` in the script (14, 17, 23, 24, 42, 43, 44, 50); without it the sort is told to answer `none` for the auxiliary of a compound tense, so a new such lesson is added there before its first run.

```bash
node scripts/seed-lesson.js --lang es --lesson 16
```

- Every real run calls Claude (up to 5 minutes a batch): it waits for Henri's go, and Henri reads the usage file before the second run.

`--written` (ticket 66) runs step 3 instead of the Tatoeba sort: one Claude call per kind writes stories, fix items and own-sentence prompts, up to 6, 12 and 8 per lesson (a rerun asks only for what is missing; a kind at its target makes no call). Each item names a usage of the file, quotes a part of that usage's rule (a story: each beat its own), and its forms check out in `forms-es`; one bad beat drops the whole story, and a sentence found in a guide note is dropped as copied. An answer with an unknown field or kind saves nothing of that kind and stops the run. The run prints, per usage and kind, kept and dropped with the reason, then 5 stories, 10 fix items and 5 prompts in full.

```bash
node scripts/seed-lesson.js --lang es --lesson 16 --written
```

- The real run (three calls) waits for Henri's go, and he reads the printed items before they are served. A wrong item means fixing the prompt or the checks and running again on his go, never editing the pool by hand.
- Tatoeba sentences that are also examples in a guide note (B&M's) are skipped, and every item keeps its Tatoeba `source` and `licence`.

`scripts/audit-lesson.js` is the second reading (ticket 75): a read of a sample found about 15% of what the seed saved filed under the wrong usage, open to a second answer, or wrong. Claude reads every item not yet read as a teacher would (40 sentences a call, a lesson's written items in one) and the verdicts go to `pools/audit-es/<n>.json`, so a stopped run goes on and lessons can run side by side. `--apply` removes what they condemn, under the pool's lock: a second right answer costs a sentence its gap and choose, a bad `other` the choose, anything else the whole item. It only ever removes, `seen` stays, and `--dry` says what it would take. A lesson's items are those of the usages its file lists (ticket 125): a row with a verdict in the file of the lesson the pool stores it under is not read again, and `--apply` looks a row up in that file first, then in the file of the lesson that lists its usage, and in no other. After a seed run, read and apply again. Lesson 16 was read by Henri and has no verdicts.

```bash
node scripts/audit-lesson.js --lesson 33
node scripts/audit-lesson.js --apply --dry
```

Lessons that aren't two tenses (ticket 75; served since ticket 71). A usage file in `practice/es/` makes a lesson show up on the site. A usage file may name `type` (`forms`, `contrast`, `order`, `other`; lesson 16's has none), and a usage its `words`, each one lower-case word. A lesson turns on tenses, on words or, with `type: order`, on the whole sentence; a file naming both tenses and words, or neither without `order`, stops the run.

- Words: sentences with exactly one word of the lesson, so leave out words most sentences have (`no` for negation); each batch takes the same share per word. Items: a gap with no verb or person, and a choose whose wrong option is the word Claude names while sorting, if it is another of the lesson's. Written items use the lesson's words, a fix may be several words in a row, an own prompt has `needs: []` and `words`.
- One tense (11): no choose and no story; a fix's `right` is a form of that tense, its `wrong` anything else. Three or more tenses (17; 15 had three until ticket 126 took its conditional usages): a choose takes one of the other tenses by sentence id.
- Order (39): any sentence of 4 to 12 words, with one of the lesson's words if it names any; only translate and dictation, and thin counts translate items. A fix is the same words in another order; an own prompt's `words` are named in the prompt.

Serving them (ticket 71, `lib/ladder.js`): `MIXES` holds a session's order per `type`; no type keeps lesson 16's. Three kinds are built from stored items when a session starts and are never in the pool: `transform` from a gap with a verb whose usage names a tense (rates, no model call), `tiles` from a translate of 3 to 12 plain words, `tap` from a fix of one word (neither rates). Without tenses, or for a gap with no verb, an answer that isn't the key goes to Claude with `WORDS_SYSTEM`, unless it is another of the lesson's words in a gap (accent or not). Today serves a `forms` lesson's gaps as transforms, and a usage with no gap its translates.

Lesson 31 is the ser/estar drill (ticket 72, PL7, `DRILLS` in `lib/lesson-kit.js`): its usages, sentences, cards and log are `es/ser-estar`'s and stay there. Its choose, gap, translate and dictation items are built from the point's sentences in `data.json` each time (`drillItems` in `lib/ladder.js`), so `seed-lesson.js` refuses the Tatoeba run for it and only `--written` adds to the pool. Its first session (until the log has a rated ladder answer for the point) reviews each usage's existing card once with `review(state, …)`; later sessions are free. Its log entries here carry `item` and no `sentence`, so the drill's rotation and "seen" counts don't read them; Today's name both. A flag there also flags the sentence in `data.json`. In its gaps the other verb is wrong with no call and another form of the same verb goes to Claude; a hint naming either verb gives way to the usage's. Today's session reviews its cards (ticket 79), and the Lessons tab lists it once, in the guide, by the point's usages and cards.

Your own sentence (`lib/own-sentence.js`, ticket 68, PL5): the server checks that every needed tense has a whole-word form in the sentence, and that at least one of an item's `words` stands there (a miss gets a hint, no call, and counts like a wrong answer), then one Claude call (`effort: 'low'`, 15 s) judges it; "Not right?" (`POST /api/lesson/overrule`) turns the verdict into correct before Next. Its verdicts rate a card only while the gate holds: `pools/grader-gate.json` (`GATE_FILE`) has the lesson's entry `{agreement, n, at, hash}` with agreement ≥ 0.9 and the hash of the running grader (its SYSTEM, SCHEMA, MODEL and user-message layout), and the lesson has its fixed set, `practice/<lang>/<slug>.gate.json` (30 sentences as written; a set that lost usages to lessons 42 to 53 keeps 16 to 28, and theirs hold 8 to 18, where one disagreement in fewer than 10 is already below 0.9; our own text, `{usage, prompt, needs, sentence, expected, why}` and `words` for a word lesson; `why` is a note for Henri and never sent). Otherwise own sentences get feedback only; a missing or damaged gate is never a 503. Agreement counts what reaches a card: wrong against correct or acceptable. `SYSTEM` is lesson 16's and stays word for word, since changing it voids that gate until `check-grader` reruns (a test pins `HASH`; Henri, 20261101); every other lesson asks with `OTHER` and has its own hash (`hashOf`).

```bash
node scripts/check-grader.js --lesson es/16
```

- It calls Claude once per set sentence (30 calls at most, a few minutes) and rewrites the lesson's gate entry, other lessons' kept (`--gate` overrides the file). The real run waits for Henri's go. Any change to the grader's prompt, schema or model changes the hash and turns the lesson to feedback only until it is run again.
- Every set sentence must pass the rule check (the run stops before any call otherwise); none may copy the guide note or B&M.

The form check (`lib/misformed-es.js`, 20261102; `formsEs()` returns `misformed(text)` on its Map, `formCheck` in `lib/own-sentence.js` turns it into the hint) runs in `judge()` before the rule check: a word built like a form of a verb in verbos (that verb's root plus an ending of its class: comeron, escribido, sacé, piensamos) that is no form of any verb, or a participle that agrees after he/has/ha/hemos/habéis/han (he vista), is a miss with a hint and no call, like a missing tense. It changes no prompt, schema, model or layout, so no gate is voided.

- Plain endings of one or two letters (`SHORT`: o, a, e, as, es, an, en) are never checked, since solo, esto, sala, mente, leyes are words. `REAL` in the file lists the words that are built like a form and are real (podrido, recado, andares, digiere …): it came from checking every such word against Tatoeba's Spanish sentences, so a real word Tatoeba lacks would still be called wrong. Add it there; "Not right?" overrules a false alarm meanwhile.
- A verb that verbos lacks is never checked, and a root of fewer than three letters is not either.
- `node scripts/check-misformed.js` lists the fixed sets' sentences the check stops: a correct or acceptable one is a false alarm (exit 1). Run it after editing a set or `REAL`. Its tests use `test/fixtures/verbos-wide/` (15 of Jehle's files).
