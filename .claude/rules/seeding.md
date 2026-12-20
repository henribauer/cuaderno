---
paths:
  - "scripts/seed.js"
  - "lib/cedict.js"
  - "lib/chars.js"
  - "lib/reading.js"
  - "grammar/**"
  - "stories/**"
  - "test/seed*"
  - "server.js"
  - "test/server*"
---

<!-- Moved verbatim from language-site/CLAUDE.md on 20261205. Loads when Claude reads or edits a matching file. -->

## Seeding sentences (`scripts/seed.js`)

Run once per batch (100 sentences). Picks ser/estar sentences with English translations from the Tatoeba export in `~/claude-local/raw/tatoeba-20261017/`, has Claude sort them into the usages listed in `grammar/es/ser-estar.md` and mark likely-new words, and adds them to the data file (`--data` overrides it).

```bash
T=~/claude-local/raw/tatoeba-20261017
node scripts/seed.js --spa $T/spa_sentences/spa_sentences.tsv --links $T/spa-eng_links/spa-eng_links.tsv --eng $T/eng_sentences/eng_sentences.tsv
```

- It refuses to run while the site is up (port 4848): it would overwrite the new sentences. Stop the site first.
- The real run calls Claude once (up to 5 minutes). Don't start it before Henri says go.
- Tatoeba is CC BY 2.0 FR: every sentence keeps its `source` and `licence`, and the credit stays in the "Sources" section of `grammar/es/ser-estar.md`.

Japanese に vs で (`--point ja/ni-de`) works the same way: short sentences with exactly one に or で from `jpn_sentences/jpn_sentences.tsv` and `jpn-eng_links/jpn-eng_links.tsv` in the same folder, sorted into the usages in `grammar/ja/ni-de.md`. `accepted` comes from the usage, never from Claude. Sentences Claude calls `none` or `both`, or leaves out, are dropped and counted in the output.

```bash
node scripts/seed.js --point ja/ni-de --jpn $T/jpn_sentences/jpn_sentences.tsv --links $T/jpn-eng_links/jpn-eng_links.tsv --eng $T/eng_sentences/eng_sentences.tsv
```

- The real Japanese run waits for Henri's go after ticket 18.

Mandarin 不 vs 没 (`--point zh/bu-mei`) makes no Claude call: rules sort the sentences into the usages in `grammar/zh/bu-mei.md` by what follows the negation (plus the English for the two 没 usages), CC-CEDICT checks Tatoeba's pinyin and splits the words, and each usage takes its 25 easiest sentences in HSK 3.0 order (SUBTLEX breaks ties). Unsure means dropped; sentences with a doubtful 得 are printed for review, not added.

```bash
R=~/claude-local/raw
node scripts/seed.js --point zh/bu-mei --cmn $T/cmn_sentences/cmn_sentences.tsv --transcriptions $T/cmn_transcriptions/cmn_transcriptions.tsv --links $T/cmn-eng_links/cmn-eng_links.tsv --eng $T/eng_sentences/eng_sentences.tsv --hsk $R/hsk30-20231203/hsk30-chars.csv --subtlex $R/subtlex-ch-20131210/SUBTLEX-CH-CHR
```

- CC-CEDICT (CC BY-SA 4.0) stays in its own file, `~/claude-local/raw/cedict-20261019/cedict_ts.u8` (`CEDICT_FILE` in `lib/cedict.js`; `--cedict` overrides it). The server reads it on the first zh word tap; without it a tap is 503 and reviews still work. The HSK list and SUBTLEX are private and never shipped.
- The real Mandarin run waits for Henri's go (ticket C).

Mandarin characters (`--point zh/char`) make no Claude call either: a card under `zh/char` for each of the first 1,000 characters in order A and each Han character of the zh sentences, then every part Make Me a Hanzi defines (about 280 component cards), parts ranked just before the characters built on them. A rerun adds what is missing and keeps every card's state; it only renumbers (rank, and `component` off once the character is asked for). `lib/chars.js` serves and grades them (meaning, then pinyin; components the meaning alone).

```bash
node scripts/seed.js --point zh/char --mmah $R/mmah-20260308/dictionary.txt --hsk $R/hsk30-20231203/hsk30-chars.csv --subtlex $R/subtlex-ch-20131210/SUBTLEX-CH-CHR
```

- MMAH's `dictionary.txt` (LGPL-3.0-or-later, derived from Unihan and CJKlib) stays unmodified in its own file, `~/claude-local/raw/mmah-20260308/`; `graphics.txt` (Arphic) is not used. The cards copy its fields, so before the site is published it ships the LGPL text, this notice (also at the top of `lib/chars.js`) and a link to the unmodified source: "Character data (components, etymology, definition, pinyin, radical) is extracted and modified from dictionary.txt of Make Me a Hanzi, https://github.com/skishore/makemeahanzi, licensed under the GNU Lesser General Public License v3 or any later version. It is derived from Unihan (Copyright © 1991-2009 Unicode, Inc.) and CJKlib. Only selected fields were copied; the data has been modified."
- Two MMAH readings are corrected in the seed (`READINGS`: 谁 shéi, 绩 jì); check MMAH against CC-CEDICT again when the deck grows.
- Grading reads CC-CEDICT for more readings and senses when the server has it; nothing from it goes into the cards.
- The real character run waits for Henri's go (ticket D).

The reading pile's pool (`--point zh/read`) makes no Claude call: every natively simplified sentence with at least `MIN_HAN` (8) Han characters, checked like zh/bu-mei's (CC-CEDICT words, Tatoeba's pinyin agreeing, no doubtful 得), with an English translation and no name from `NAMES` (both in `lib/reading.js`), easiest first. It rewrites the pool file only (`--out` overrides), so the site may keep running; restart it to serve the new pool. Rebuild after changing `MIN_HAN` or `NAMES`.

```bash
node scripts/seed.js --point zh/read --cmn $T/cmn_sentences/cmn_sentences.tsv --transcriptions $T/cmn_transcriptions/cmn_transcriptions.tsv --links $T/cmn-eng_links/cmn-eng_links.tsv --eng $T/eng_sentences/eng_sentences.tsv --hsk $R/hsk30-20231203/hsk30-chars.csv --subtlex $R/subtlex-ch-20131210/SUBTLEX-CH-CHR
```

- The pile serves the unread sentences in which every Han character but one has a `zh/char` card held for 21 days (`KNOWN_DAYS`, the pinyin fade's test), most covered first, with no cut-off. The way in is the Characters done screen.
