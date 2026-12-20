# Design

The site uses direction **A, Cuaderno**: one outlined grid of flat colour tiles with ink rules between them,
neo-brutalist on clickable things only. Henri picked it on 20261018 after trying both D4 prototypes; this note is
the D7 record of the design track (`~/claude/docs/agents/design-workflow.md`).

## Sources

- Tokens and motion: the D3 tables in `docs/spec.md` ("Design spec"). `web/tokens.css`
  copies them; screen CSS uses tokens only, never raw colours, sizes or durations.
- Reference build: `docs/design/home-a.html` with `proto.css` and `proto.js` (fake data,
  no server). The review screen (07) and home (08) are built from these, not redrawn.
- Style words and their limits: the D1 tables in the spec (neo-brutalism, wabi-sabi, Rams over both).

## Home

A 3fr / 2fr grid inside one ink outline: the olive "To review" tile (big count and the one primary button; empty
state "Nothing is due."), the azulejo "Next to learn" tile, and a full-width paper tile with the three weakest uses
and their recall. One column under 720 px. The greeting is in Spanish and follows the time of day.

Not picked: **B, Margen**, a wabi-sabi reading column with margin notes and outlines on buttons only
(`design/home-b.html`).

## Controls and keyboard

- Press: the button's `::before` is a fixed ink plate at `translate(var(--offset))`; the face slides onto it on
  `:active` or `.is-pressed`. Shortcut keys add `.is-pressed` and fire the action on keydown, never after the motion.
- One primary (accent-filled) button per screen. Verdicts are always written out; colour only repeats them.
- Key hints (`<kbd>`) sit inside the button and are hidden on touch screens (`hover: none` and `pointer: coarse`).
- Focus ring: 3 px ink, 6 px offset, on every surface.

## Motion

Exactly three: press (60 ms down, 140 ms up), verdict in (160 ms), next card in (200 ms), all
`cubic-bezier(.2, .8, .2, 1)`, transform and opacity only. All durations are 0 ms under
`prefers-reduced-motion`. Nothing loops at idle, and reading pages (grammar) have no motion at all.

One exception (Henri, 20261206): Bob, the companion on Today (`web/bob.js`, styles at the end of `web/home.css`), moves
all the time. He breathes (3.2 s), blinks (every 4.8 s), sways his leaves (3.6 s), lets a z float up while asleep, and
hops once when the day is done (700 ms, `--ease`). Loops use `--ease-soft`. Transform and opacity only, and every Bob
animation is off under `prefers-reduced-motion`. Nothing else on any page loops.

Bob is Henri's own Mac app companion redrawn flat in the tokens (orange body, paper face, olive leaves, ink outline).
His leaves grow with the day (goal-gradient): a bud before the first review, one leaf on the way, two when the day is done.
His notebook shows the streak, which allows one rest day per Monday–Sunday week (`lib/streak.js`).
Every other page with a script has him small (40 px) at the start of the header, linking to Today (`web/buddy.js`,
loaded by `web/auth.js`, styles in `web/bob.css`). He hops with happy eyes on a right answer and wobbles on a wrong one
(the verdict tile's `data-verdict`, the Words tab's ratings), and wakes up with the day's first saved answer
(`GET /api/bob`). Grammar pages have no Bob. While a question card is up (practice, review, characters, Words review) he
leaves the header and stands beside the card: 120 px in the left margin on wide screens (words: right of the deck), 64 px
in the bar above the card on phones.

Bob grows with mastery (Henri 20261206): words held for good (marked known, or FSRS stability ≥ 21 days on both
sides) plus Mandarin characters held 21 days (`mastery` in `lib/streak.js`) unlock one item each at 10, 25, 50, 100 and
250: a flower, a pencil, headphones (a nod to the Mac app's Bob), glasses, a gold star on his notebook. Items are drawn
in the tokens with the same ink outline. Today names the next one ("12 more and Bob gets headphones").

Bob's tour (`web/tour.js`, Henri 20261206): six steps on Today the first time a language is picked on a device
(`bob-tour` in localStorage), again from Settings (`/?tour=1`). The page dims, the part Bob talks about is lit with an
accent ring, and Bob speaks from a box at the bottom. Escape or Skip ends it for good on that device.

## Fonts

Self-hosted in `web/fonts/` (the CSP allows no outside origins), Latin subset from Google Fonts, which covers Spanish, plus Literata's latin-ext subset (`Literata-roman-latin-ext.woff2`, `Literata-italic-latin-ext.woff2`, with Google's unicode-range), which covers the toned pinyin letters ā ǎ … ǜ. Atkinson has no ǎ ǐ ǒ ǔ ǖ ǘ ǚ ǜ in any subset, so pinyin is always set in Literata: ruby inside `lang="zh"`, and every toned word in UI text inside `<span lang="zh-Latn">` (`base.css`). The site writes pinyin precomposed, so no combining mark needs a glyph; `test/fonts.test.js` reads each file's cmap.
All SIL OFL 1.1; the licence texts sit next to the files.

| Font | File | Axes | Role |
|---|---|---|---|
| Literata | `Literata-roman.woff2`, `Literata-italic.woff2` | wght 400–900, opsz 7–72 | Spanish text, headings, display (800) |
| Atkinson Hyperlegible Next | `AtkinsonHyperlegibleNext.woff2` | wght 400–700 | UI and English |
| Atkinson Hyperlegible Mono | `AtkinsonHyperlegibleMono.woff2` | wght 400–600 | Keycaps, small labels |

CJK text falls back to the system fonts named in the D3 font stacks.

Japanese pages get a `:lang(ja)` override in `web/tokens.css`. The shared stacks listed Chinese-market fonts (Songti SC, PingFang SC, Noto Sans CJK SC) first, so macOS drew kanji with Chinese glyph forms. The override keeps the Latin font in each stack and puts Hiragino and Yu fonts ahead of the fallback. Italic is turned off for `i` and `em` in Japanese text, since kanji have no true italic.
