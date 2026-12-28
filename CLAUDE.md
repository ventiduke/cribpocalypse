# Cribpocalypse

A cribbage game with augment cards that bend the rules. TypeScript, React, Vite. No server: a static
site plus a Firebase project.

## Commands

- `npm run dev`: local server.
- `npm run check`: types, tests, build. Run it before every merge. The built site is committed.
- `npm test`: tests only.
- `npm run sim -- --games 2000 --augments`: AI against AI, for balance. `--pool a,b` picks augments,
  `--decks first,black-tie` gives each side its own deck.
- `npx tsx sim/big.ts --players 8 --games 500 --augments`: the same for the big table.
- `npm run text`: what each language still needs translated.
- `npm run app`: builds the Android test app (Capacitor), using Android Studio's own Java. `node scripts/app-icons.mjs` remakes its icons.
- `npm run theme:art -- <id> <folder>`: gets a theme's pictures ready.
- `python scripts/gemini.py run <id>`: makes a theme's pictures from `art/<id>/prompts.json`. Costs money, stops at the agreed limits.

## Where things are

| Path | What |
| --- | --- |
| `src/engine/` | Cribbage rules. Pure: no screen, no clock, no `Math.random`. Knows no augment by name |
| `src/augments/` | Augments: what they do, when, and how players get them |
| `data/augments/` | One JSON file per augment. Numbers live here, not in code |
| `data/decks.json` | How decks are built, the first deck, the computer's decks |
| `data/lessons.json`, `src/ui/lessons.ts` | The lessons: cards and words, and what makes a step end |
| `data/progress.json`, `src/progress/` | The track of rewards, points and feats, and the wins that open each difficulty level |
| `src/ai/` | Computer players. They see only what a player could see |
| `src/text/`, `data/text/` | The words on the screen, in fourteen languages. The English is in the code and the data |
| `src/ui/` | The React app. `session.ts` turns game events into what the screen shows |
| `src/big/`, `data/big.json` | The big table, 3 to 8 players: deals, pairs, cribs and the score. Each pair is an ordinary match |
| `src/online/`, `src/ui/table.ts`, `src/ui/bigTable.ts` | Two phones, or up to eight. All replay the same list of moves |
| `android/`, `capacitor.config.json`, `src/ui/native.ts` | The phone app: the same built game in an Android shell. Back button, vibration |
| `src/theme/`, `data/themes/` | Looks and sounds as data |
| `data/boards/`, `art/boards/` | Board shapes: an outline, and the line the pegs follow. `python scripts/board.py <id>` makes the picture, in Blender |
| `data/testers.json`, `src/ui/components/Guide.tsx` | The testers' guide and its questions, in English only. The link to send ends in `#testers`. Goes when the testing tools do |
| `src/ui/testing.ts` | Testing tools, under Settings: made-up games, points, reset. Off for the stores |
| `sim/` | The simulator |
| `docs/plans/03-next-plan.md` | The current plan. 01 and 02 are the older ones |

`NEXT.md` says what to do next. `DECISIONS.md` says why things are as they are.

## Rules

- A push to `main` puts the game live. Work on a branch, one topic each, merge when `npm run check` passes.
- Never edit `index.html`, `assets/`, `themes/` or `sw.js` at the top level: the build writes them.
- A new augment needs: its JSON file, a line in `src/augments/registry.ts`, an AI value in
  `src/ai/augments.ts`, tests, a simulator run, a picture (`scripts/augment-art.py`), its line in
  `docs/theme-prompt.md`, and a step on the track in `data/progress.json`. A new theme needs a step for each
  of its parts (board, cards, table, effect): a step never gives a whole theme.
- Two phones must always agree. Anything random comes from the seeded generators in the game state.
- Changing what a saved game holds: raise `VERSION` in `src/ui/storage.ts`.
- Nothing locked is hidden: it can be looked at anywhere it is shown, with what it takes to get it (`Preview.tsx`).
- Every word a player reads follows `docs/writing.md`: whole natural sentences, never clipped "words words, words words". Read it before adding or changing text, and before designing an augment.
- Every word a player reads goes through `tr()` and is in every language's file. After adding or changing text, translate it: `npm run text`, and `docs/translating.md` for how. A test fails until it is whole.
- Every screen has a way back: a button marked `data-back`, which the phone's Back button presses. A test checks this.
- No colours or fonts in `styles.css` or components. A test checks this.
- The game is only played sideways. An upright page asks for the phone to be turned (`Turn.tsx`). Every screen must work at 844 x 390. Touch targets at least 44 px.
- This repo is public. No keys, no private details.
- `GEMINI_API_KEY` is never printed or saved. Do not pass the agreed limit (DECISIONS.md) without asking.
- `firestore.rules` is not deployed by anything. The owner pastes it into the Firebase console, so say
  when it changes.

## Working with the designer

Plain, short words, and pictures. Say what was checked and what was not. Sound, motion and fun need a
person: ask. Ask before spending money, installing anything new, or deleting things that are not yours.
