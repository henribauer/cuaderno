# Cuaderno: a language-learning site

Cuaderno is a personal website for learning Spanish, Japanese and Mandarin Chinese. I built it for my own studies; other people can make an account and use it too.

**Live site:** [language-site-pi.vercel.app](https://language-site-pi.vercel.app)

![Today page](screenshots/today.jpg)

## What it does

Every feature rests on a learning method with evidence behind it:

| Feature | Method |
|---|---|
| **Today** puts the day's work in one session: class words, class grammar, grammar practice, then words | Daily spaced practice, one clear next step |
| **Words** flashcards scheduled with FSRS, each word shown in a real example sentence | Spaced repetition (FSRS), active recall |
| **Lessons** grammar notes by CEFR level (A1 to C1), each with practice exercises | Retrieval practice with feedback |
| **Stories** short graded texts and dialogues with audio; tap a word to look it up and save it | Graded comprehensible input |
| **Exams** practice sets in the format of DELE (Spanish), with JLPT and HSK to follow | Test-format familiarity, missed items become flashcards |
| **Characters** the 1,276 most useful Chinese characters and components, with coverage of real subtitle text | Spaced repetition, frequency-first ordering |
| **Chat** role-play conversations with an AI partner that recasts mistakes | Output practice with corrective feedback |

Levels follow the CEFR; Mandarin and Japanese also show HSK and JLPT labels.

## Screenshots

| Flashcard with FSRS intervals | Graded dialogue with audio |
|---|---|
| ![Words card](screenshots/words-card.jpg) | ![Story](screenshots/story.jpg) |

| DELE exam practice | Chinese characters overview |
|---|---|
| ![Exams](screenshots/exams.jpg) | ![Characters](screenshots/characters.jpg) |

## How it is built

- **Node.js standard library** for the server, with [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) as the only dependency. ES modules, no build step, no framework.
- **Plain HTML, CSS and JavaScript** on the front end. Design tokens, fonts and motion rules are in [DESIGN.md](DESIGN.md).
- **Hosting:** Vercel for the site and a serverless API, Supabase (Postgres, Auth, Storage) for user data.
- **AI:** the Claude API for chat partners and writing feedback, ElevenLabs for text-to-speech. Users can add their own API keys; keys are encrypted on the server and never sent back to the page.
- **Tests:** about 700 tests with `node --test`. Model calls are replaced with a stand-in, so tests never spend tokens.
- Most of the code was written with [Claude Code](https://claude.com/claude-code). [CLAUDE.md](CLAUDE.md) and [.claude/rules/](.claude/rules) are the working notes it follows.

## Run it locally

```bash
npm install
npm test
node server.js --data=/tmp/data.json   # http://127.0.0.1:4848
```

Without the dictionary and corpus files (CC-CEDICT, Tatoeba, SUBTLEX-CH), the site starts on an empty deck and the features that need them are off.

## What is not in this repository

This is a public copy of a private repository. Left out on purpose:

- The Spanish grammar notes and their exercise files, which quote a copyrighted textbook.
- University class material.
- Personal learning data (cards and review history live in the database, never in git).
- Internal specs and review notes.

Tests that read the left-out content stay in the private repository.

## Credits and licences

- Example sentences: [Tatoeba](https://tatoeba.org), [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/). Every sentence keeps its source link.
- Japanese grammar notes quote Tae Kim's *Japanese Grammar Guide*, [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Mandarin grammar notes follow the point list of AllSet Learning's [Chinese Grammar Wiki](https://resources.allsetlearning.com/chinese/grammar/), [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Chinese dictionary: [CC-CEDICT](https://cc-cedict.org), CC BY-SA 4.0.
- Character data is extracted and modified from `dictionary.txt` of [Make Me a Hanzi](https://github.com/skishore/makemeahanzi), licensed under the GNU LGPL v3 or later. It is derived from Unihan (Copyright © 1991-2009 Unicode, Inc.) and CJKlib.
- Fonts: Literata and Atkinson Hyperlegible, SIL Open Font License (texts in [web/fonts](web/fonts)).
