# language-site

Henri's Spanish-learning site: Node stdlib plus ts-fsrs, ESM, no build step. It has its own git repo (git dir `~/claude-local/language-site/git`, outside iCloud), separate from the workspace repo. Specs, tickets, research and review notes: `docs/` (moved from `~/claude/.scratch/language-site/` on 20261205). Design direction, tokens, motion and fonts: `DESIGN.md`.

## Run and test

- `npm test` runs `node --test --test-timeout=60000` (the limit is per test file; the seed tests take 20 to 40 s). The check gate runs the same command (`language-site` entry in `~/claude/tools/checks.json`).
- `npm start` serves on `127.0.0.1:4848` (`PORT` in `server.js`). The data file is `~/claude-local/language-site/data.json` (`DATA_FILE`); `node server.js --data=/path` overrides it.
- `~/Desktop/Cuaderno.app` runs `scripts/start.sh` (starts the server only if it is not running, then opens the site; log in `$TMPDIR/language-site.log`). Rebuild it with `sh scripts/make-launcher.sh`, which also renders the icon from `scripts/icon.html`.
- Tests never touch the real data file or the real model. Servers come from `createServer({dataFile, log})` with a tmp file; model calls go through the stand-in CLI `fake()` / `ok()` in `test/helpers.js`.

## Data

What lives where (20261205): the exercise pools, the reading pile, the grader gate and the audit verdicts are in the repo under `pools/`, so a cloud checkout has them. Only personal or private files stay in `~/claude-local`: `data.json` (Henri's cards and log, never in git), the voice key, the audio cache and the raw sources under `~/claude-local/raw` (CC-CEDICT, Tatoeba, verbos, SUBTLEX-CH, FrequencyWords, lemmatization-es, HSK lists). A cloud checkout has none of those (checked 20261205 with an empty HOME): `npm test` passes, since tests never read them; the server starts on an empty deck (no cards, no seeded sentences) and the pages, guides, lessons list and University map load; without verbos the Spanish form check is off and the server logs `verbos not found`; without CC-CEDICT, SUBTLEX-CH and Tatoeba there are no Mandarin word taps, coverage line or seed runs; without the key, Speak falls back to the browser's voice; Claude calls need a logged-in `claude` CLI.

`data.json` is `{cards, log, sentences}`. The server keeps it in memory and rewrites it whole through `lib/store.js` (temp file, fsync, rename). A missing file is created empty; a damaged or wrongly shaped one makes `load` throw and is left untouched. Don't "repair" it by replacing it.

Character stories (G8, ticket E): `stories/zh-char.json` holds the stories written ahead of time in a session, our own text keyed by character (ranks 0–99 so far, later batches in rank order). They are never generated live. Henri's own story goes on his card (`story`) in the data file; each open is a log entry `{point: 'zh/char', char, story: 'opened'}`.

Characters overview (ticket 98, `lib/chars.js` `overview`, `GET /api/chars/overview`): the Characters tab opens on every `zh/char` card in rank order as a grid in three bands (not started, learning, holding at `KNOWN_DAYS`), with a table view, the next 5 new cards (`tomorrow` once the day's 10 are learned), and a panel per square; `/chars.html?review=1` is the review, which Start review links to. It reads the cards and writes nothing. Coverage comes from the raw SUBTLEX-CH file `~/claude-local/raw/subtlex-ch-20131210/SUBTLEX-CH-CHR` (`SUBTLEX_FILE` in `lib/coverage.js`, `subtlexFile` in `createServer`, `noPractice()` points it at nothing): gb18030, read on the first overview and cached; a missing file hides the coverage line, an unreadable one is logged and does the same. It is private, never copied into the repo and never read by a test (tests write their own tiny file).

Spanish word band (ticket 100, `lib/band-es.js`): `coverage(text, n, extra)` gives the share of a text's running words in the top n lemmas (FrequencyWords `es_50k`, frequencies summed per lemma over michmech's `lemmatization-es`, a form with several lemmas split evenly; a form that heads other forms, like casa, is its own lemma too) and the words outside; names mid-sentence and numbers count as known. Files `~/claude-local/raw/frequencywords-es-20261109/es_50k.txt` and `lemmatization-es-20261109/lemmatization-es.txt` (`FREQ_FILE`, `LEMMA_FILE`; BOM and CRLF stripped), private like SUBTLEX-CH and never copied or read by a test; a missing one throws `BandMissing`. No route uses it yet.

Reading pile (N9, ticket F): its sentences live in their own file, `pools/reading-zh.json` (`READING_FILE` in `lib/reading.js`), never in `data.json`. The server reads it on the first `/api/read`; without it the pile is 503 and the rest works. Each read sentence is a log entry `{point: 'zh/read', sentence}` and never comes back.

The server only answers Host `127.0.0.1:<port>` or `localhost:<port>` (hosted: the `hosts` it is given, over https), and writes need an own-origin `Origin` header.

## Hosting (Vercel + Supabase, 20261205)

The same server also runs as one Vercel Function, `api/index.js`, so the site works from the phone without the Mac. `vercel.json` serves `web/` from Vercel's CDN with the server's own `HEADERS` (a test keeps them equal) and rewrites `/api/*` and `/grammar/*` to the function, which bundles grammar, practice, pools, chat, texts, stories, university and exams. Region `fra1`. Plan and limits: `docs/hosting-20261205.md`.

- Data: `createServer({store})` takes `docStore` from `lib/supabase.js`, one row of the table `docs` (`{id: 'main', version, data, state}`, `json` columns so key order stays). `data` is data.json as it was; `state` holds the sessions, drills, deck and recap words, since the next request may reach another instance. Each request checks the version first and re-reads only when it moved; `write()` only marks the data dirty, and the response is held until the save at the request's end succeeds. A save names the version it read: a newer one makes it `Stale` (409, reload), never a merge. Without `store` nothing changes (file, as above), and every older test runs that way.
- Supabase is reached only from the server, with `SUPABASE_SECRET_KEY`, through `fetch` (no supabase-js). RLS is on with no policy (`SCHEMA` in `lib/supabase.js`), so the public key reads nothing. Never log or return the key.
- Claude: `apiAsk` in `lib/claude.js` calls the Messages API with `ANTHROPIC_API_KEY`, same contract as `ask` (structured output from `apiSchema`, which drops the constraints the API refuses; callers still check every answer), `fallbacks: 'default'`. The Mac keeps the CLI; seeding stays on the Mac.
- Speak: `ELEVENLABS_API_KEY` is handed in as `speech.key`; clips also go to the private bucket `audio` (`speech.remote`), so another instance serves them without a new call.
- Raw files: `lib/raw.js` packs CC-CEDICT, SUBTLEX-CH and verbos gzipped for the private bucket `raw` and unpacks them into `/tmp` once per instance. They stay out of git.
- Access (since 20261206): logins, see "Logins" below. Vercel Authentication stays on preview deployments only.
- `GET /api/export` downloads the whole data file, as a backup.
- Moving the Mac's data: stop the site, then `SUPABASE_URL=… SUPABASE_SECRET_KEY=… OWNER_USER_ID=… node scripts/import-to-supabase.js` (refuses to replace hosted cards without `--force`). After that, `node server.js --supabase` (same three env vars; it refuses to start without `OWNER_USER_ID`) runs the Mac's site on Henri's row. The seed scripts still write the file; seeding after the move needs a follow-up.

## Logins (hosted, 20261206)

Henri is the main user; other people may make their own accounts (open sign-up, Henri 20261206). Optimize for Henri's learning first; a feature for others must never cost Henri money. Plan: `docs/multi-user-20261206.md`.

- `api/index.js` builds `createSite` (`lib/site.js`): it signs people in with Supabase Auth (`lib/auth.js`, REST + `node:crypto`, no supabase-js) and hands each request to that user's own `createServer`, with `docStore(db, userId)`. Who someone is comes only from the verified access token in the `__Host-ls_access` cookie (refresh in `__Host-ls_refresh`), never from a body or query. Tokens are checked locally against the project's JWKS (ES256/RS256); a legacy HS256 project falls back to asking the Auth server.
- Supabase's own sign-ups stay off. Anyone can make an account on the sign-in page (`POST /api/auth/signup`), which `lib/site.js` creates through the admin API, already confirmed, and signs in at once; no email is sent, so emails are unverified. Limits: `MAX_USERS` accounts in all (default 50) and 3 new accounts per client address and hour per instance; `SIGNUP=off` closes it. Henri can also make accounts with `scripts/users.js` (`add`, `list`, `password`, `delete`, `sentences`), which prints a generated password. A new user's row starts with the owner's seeded `sentences` and no cards; `users.js sentences` copies later seed batches to everyone.
- `OWNER_USER_ID` is Henri. Only his server gets `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY`, the University routes and the University nav link (`university: false` for others). Never hand the env keys to another user.
- User keys (`lib/keys.js`): AES-256-GCM under `KEY_ENCRYPTION_KEY` (32 bytes, base64, Vercel env only), bound to the user id, in table `user_keys`; checked with a free provider call before saving; the page only ever sees `…last4`. Never log, return or put a key in an error. Others' AI calls are capped at `DAILY_CALLS` a day (`ai_usage`).
- Without a key, Claude features answer with a `ModelError` telling the user to add one; speech falls back to cached clips and the browser's voice. Everything else works keyless.
- Tables and policies: `SCHEMA` and `MULTI_USER` in `lib/supabase.js`. Pages: `web/login.html`, `web/settings.html`, `web/sources.html`; `web/auth.js` loads first on every page (401 → sign-in, adds Settings, hides University for others). Grammar pages carry no script, so their nav is built server-side.
- Tests: `test/logins.test.js` (tokens, cookies, isolation, keys, owner-only routes, account deletion).

## Exams tab (`lib/exams.js`, 20261206)

Henri wants practice for every level of DELE (A1–C2), JLPT (N5–N1) and HSK 3.0 (1–9), Spanish first. Plan: project file `exam-prep/plan-20261206.md`. Learning methods: retrieval practice, test-format familiarity, spaced repetition for missed questions.

- `FORMATS` holds each level's official shape (sections, parts, item and option counts, text lengths, our own Spanish instruction) with its source; `EXAMS` lists every level, and a level is ready once it has a format and a set. Only `dele-a2` exists so far (Instituto Cervantes guía, 2020 version).
- A set is one filled-in part, `exams/<exam-level>/<part>-NN.json`: our own texts and questions, never an official item. `validate` enforces the part's shape (counts, word ranges, picture options start with an emoji, distinct match answers, a deciding `line` per question); `load` leaves a broken set out and the server logs it.
- Routes `/api/exams…` (server.js): the server grades; answers leave only through `/answer`, `/recall` and `/done`. Listening sets go to the page as line counts; `/speak` takes `{text, line}` of the set only (S5), and a dialogue's first speaker gets the first voice, so write the woman first. Without a clip the page shows the transcript, never the browser's voice.
- `done` logs `{point: 'exam/<exam>', set, part, right, total}` (counts for the calendar and Bob) and keeps missed questions as FSRS cards in `data.exam.cards` (`{exam, set, q, state}`), apart from every other card; `/recall` rates them good or again.
- Writing (`/write`) is the one model call: the four DELE criteria 0–3, corrections that must quote the answer (others dropped), checked by `checkFeedback`; a `ModelError` (no key, bad answer) still returns the self-check (word count, steps, model answer). Logged with `words` and `score`.
- Tests: `test/exams.test.js`. The shipped sets are read as they are; data files are temp ones.

## Practice lessons (`lib/lesson-kit.js`, tickets 64–70)

The detailed rules for this section are in `.claude/rules/` (see "Area rules" at the end).

## Claude calls (`lib/claude.js`)

Everything goes through `ask()`, which runs `claude -p --json-schema … --safe-mode --setting-sources project` on Henri's subscription (no API key). Rules:

- Never add `--bare`: it reads only `ANTHROPIC_API_KEY`, never the subscription login, so every call would fail.
- `ask(request, {effort})` passes `--effort <level>` only when given (ticket 68); the lesson graders ask with `effort: 'low'`.
- The default cwd `~/claude-local/language-site/claude` must stay outside `~/claude`. Inside it, `--setting-sources project` would load the workspace Stop hooks.
- The child gets `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1` and `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`; keep them.
- The Japanese grader (`lib/grade-ja.js`) makes no Claude call: it grades on the server alone.
- Model output is untrusted. Check it against what you asked for and throw `ModelError` on any mismatch; save nothing from a bad answer (see `accept()` in `scripts/seed.js`).
- Chat's recap (`POST /api/chat/recap`, ticket 73) is feedback only: it never rates and writes nothing (PL8). A `said` the learner never wrote is a `ModelError` too. It also suggests up to 8 words (ticket 96): `W.suggested` keeps those a tap would take, and a tick goes through `POST /api/chat/word` with the recap's meaning, no second call. Their speaker is `POST /api/chat/say`, which reads only the last recap's list (S5): those words have no card yet.
- Chat keeps its turns in the page and saves one thing: a word tapped in a partner's line (`POST /api/chat/word`, ticket 95). `W.chatTap` checks the word stands in the line before any model call; Spanish and Japanese take one call for the meaning (`V.meaningIn`, `JV.meaningIn`), Mandarin takes CC-CEDICT. The card's sentence is the whole message, `chat:<uuid>` with `source: 'chat'`, and two words of one message share it. A Mandarin card's reading is always CC-CEDICT's (`entryFor`), so 喜欢 written xǐhuān or xǐhuan is one card, here and in `saveZh`; a plain line (its pinyin didn't check out) takes the first entry, and the word is marked wherever it stands.
- A scenario with a `lesson` in `chat/scenarios.json` (ticket 74) appears in Chat's picker only on arrival from that lesson's end, or as the kept choice.
- A dialogue's scenario (ticket 106, `T.scenarios`) is read from its text file on each Chat request as `text:<id>`, never copied into `chat/scenarios.json`. Its partner is the dialogue's first speaker (`partner: {id, name, learner}`), never a partner from `chat/es.json`. The learner plays the second speaker, and since the scene is told from the learner's side, the prompt's first line says who is who. Like a lesson's scenario, it appears in the picker only on arrival (`?text=<id>`) or as the kept choice. Any trouble with the texts leaves Chat with its own scenarios.
- Mandarin calls the model only in Chat (Henri, 20261020). Chat's pinyin is checked against CC-CEDICT (`lib/chat.js`); a reply that doesn't check out shows plain characters.

## Speak (`lib/voice.js`)

ElevenLabs reads every language with the student account's key, `~/claude-local/language-site/.elevenlabs-key` (`KEY_FILE`; Henri, 20261022), mode 600, outside iCloud and git. The key goes only into the request header: never to the page, a log line or an error. Never read or print it. Voice and model per language are `VOICES` and `MODELS`, and `SECOND` holds a dialogue's second voice (Spanish only, `clip(…, {second: true})`, ticket 106); clips are cached in `~/claude-local/language-site/audio/`, named by a hash of model, voice, language and text. No key, or a refused one, falls back to the browser's voice.

## Area rules

Area-specific rules live in `.claude/rules/` and load automatically when Claude reads or edits a matching file. **Codex and anyone else not using Claude Code: read the matching file before editing those paths.** A change made only through a shell command does not load them, so read the file yourself in that case.

| File | Covers | Paths (excerpt) |
|---|---|---|
| `.claude/rules/practice-es.md` | Spanish practice lessons: usage lists, seeding, audit, lesson types, serving, own sentence, grader, form check | `practice/**`, `lib/lesson-kit.js`, `lib/forms-es.js`, `lib/ladder.js` … |
| `.claude/rules/tabs.md` | Today, Lessons, Stories and Words tabs, graded texts | `web/home.*`, `web/lessons.*`, `web/stories.*`, `web/words.*` … |
| `.claude/rules/university-words.md` | University tab and grammar, word lists, Mandarin words, word taps | `university/**`, `lib/university.js`, `web/university.*`, `web/lessons.css` … |
| `.claude/rules/mandarin.md` | Mandarin lessons: seeding, pinyin, audit, serving, page, Today | `practice/zh/**`, `lib/lesson-kit.js`, `lib/grade-zh.js`, `lib/cedict.js` … |
| `.claude/rules/grammar-guide.md` | Grammar guide import | `scripts/import-guide.js`, `scripts/guide-readings.js`, `grammar/**`, `lib/markdown.js` … |
| `.claude/rules/seeding.md` | Seeding sentences (scripts/seed.js) | `scripts/seed.js`, `lib/cedict.js`, `lib/chars.js`, `lib/reading.js` … |
