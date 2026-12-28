# Cribpocalypse

Cribbage for two to eight players, where augment cards bend the rules. A web prototype.

**Play the current build:** https://ventiduke.github.io/cribpocalypse/

## What is here

- Two-player cribbage to 121 against an AI at three levels, built for phones in either orientation.
- Augment cards that bend the rules, played one of two ways. With **your own deck** of 30 you draw
  three a round and keep one; there are 33 kinds to build with. A **quick game** deals 19 of them
  from one shared pile. Six are House Rules, which last the whole game and bind both players. Each
  augment is a JSON file in `data/augments`; deck rules and the computer's decks are in `data/decks.json`.
  You play them from a dock under your hand, against a short clock.
- You cut for the deal, and for the starter, by tapping a card in a face-down spread.
- A track of 60 rewards, augments and single parts of themes, earned by playing (`data/progress.json`).
- Seven short lessons on the real table, and two practice drills: Speed count and Discard trainer.
- A headless simulator that runs the same rules, for balance numbers.
- A feedback form (title screen, in-game menu, game-over sheet) that files playtest notes in a
  Firebase project.

- **Big tables**, 3 to 8 players with one pack: pegging in pairs that change every round, and cribs made from everyone's
  throws. You and up to seven computer players.

## Plans

- [Product plan](docs/plans/01-augmented-cribbage-plan.md): what the game is, in three phases.
- [Prototype build plan](docs/plans/02-prototype-build-plan.md): milestones, engine design and
  current status.

## Working on it

```
npm install
npm run dev        # local dev server
npm test           # unit tests
npm run sim        # AI-vs-AI simulation (add -- --augments to play with augments)
npm run text       # what each language still needs translated: see docs/translating.md
npm run check      # types, tests and build; run before pushing to main
```

GitHub Pages serves the `main` branch from the repo root, so the built site (`index.html` and
`assets/`, plus `themes/` when a theme has files of its own) is committed. `npm run build` regenerates it. Do not edit those files by hand; the page
source is `src/index.html`.

## Themes

How the game looks and sounds is data. A theme is one file in `data/themes/`, and fills up to
five slots: `table` (page, panels, buttons, type), `cards`, `board`, `effects` and `sounds`.
`src/theme/slots.ts` lists every value a slot takes and what it is for.

- **A new theme.** Add `data/themes/<id>.json` with an `id`, a `name` and the slots it changes.
  Give `"extends": "classic"` and only the values that differ; a slot left as `{}` is taken whole
  from the theme it extends, and a slot left out is not offered at all. A theme with all five
  slots can be chosen as a whole; one with fewer (a card pack, a sound set) can be mixed in.
- **Values.** A colour is a hex colour. A fill (`backdrop`, `card-back`, `panel-fill` and the
  like) is any CSS background: a colour, a gradient, or an image of the theme's own, written
  `url(themes/<id>/<file>)` with the file in `public/themes/<id>/`. A font is a CSS font list.
- **Typefaces.** A theme can bring font files with it. List them beside the slots, and name the
  family in `font-body`, `font-display` or `font-card`, with fallbacks after it:
  `"fonts": [{ "family": "Orbitron", "file": "themes/<id>/orbitron-700.woff2", "weight": "700" }]`
  and `"font-display": "'Orbitron', Georgia, serif"`. `weight` may be a range for a variable
  font (`"400 900"`), and `style` may be `italic`. The file (woff2, woff, ttf or otf) is fetched
  only when something on screen uses it. Check the font's licence allows it to be shipped.
- **Recordings.** Any of the ten sounds can be an audio file in place of tones:
  `"win": { "file": "themes/<id>/sound-win.mp3", "volume": 0.8 }` (mp3, ogg, wav or m4a). Keep
  them short: the game does not wait for a sound to finish, and the score sound plays once
  however many points it is for.
- **Something moving.** `"effects": { "drift": "rain" }` puts rain behind the cards. The kinds are at
  the top of `src/ui/components/Drift.tsx`; a new one is one line of numbers. Players can turn it off.
- **Pictures.** The cards and the board can also be given pictures, each one optional
  (`ART` in `src/theme/slots.ts`). `face-K` pictures all four kings and `face-KS` one of them;
  the game still draws the rank and suit, on a plate in the top left corner. `suit-S`, `suit-H`,
  `suit-D` and `suit-C` are stencils, filled with the suit's colour. `board-art` replaces the
  board's wood; holes, lines and pegs are drawn over it.
- **Board shapes.** `board-shape` names a file in `data/boards`: an outline, and one line the pegs
  follow. The game spaces the holes along that line, so a board can be any shape the line fits in.
  There is one for each theme, and a `plank`. `tests/board-shapes.test.ts` checks that no holes
  touch and none are off the edge.
- **Finished boards.** A board marked `"drawn": true` has a picture of the whole thing, holes and
  all, in `public/themes/boards`. `python scripts/board.py <id>` makes it: it paints the surface
  from `art/boards`, then cuts, drills and lights it in Blender, from the same numbers the pegs
  use. It needs Blender 5, and a graphics card helps. Add `--quick` for a rough one.
- **Real maps.** Pacific Northwest's kings, table, card back and board are drawn from the real heights
  of Rainier, Baker, Glacier Peak and Hood by `python scripts/peaks.py`. The heights are from the US
  Geological Survey's 3D Elevation Program, in the public domain.
- **Augment pictures.** An augment can have a picture too, named `augment-<its id>` (the ids
  are the file names in `data/augments`). It is shown on the augment's chip, in its pop-up, in
  the play window and on the banner when it is played. A theme without its own uses the set every
  theme shares: gold and enamel pins, in `public/themes/augments`. They come from sheets of nine in
  `art/augments`, cut up by `python scripts/augment-art.py`. A new augment needs one there; a test
  checks. Quantum Resonance has a set of its own, in `art/quantum-resonance`.
- **Getting pictures in.** Put them in one folder, named for what they are, with the theme file
  as `theme.json` if it is new, and run `npm run theme:art -- <id> <folder>`. It cuts each
  picture to shape, shrinks it, writes it to `public/themes/<id>/` and enters it in
  `data/themes/<id>.json`, then says what is missing or worth a look. Keep the folder as
  `art/<id>/`, so the theme can be made again. An `adjust.json` in it can say which part of a
  picture to use, or deepen its tones (the top of `scripts/theme-art.ts` says how).

  | File name (any of png, jpg, webp) | What it is | Shape it is cut to |
  | --- | --- | --- |
  | `table`, `home` | Backdrops, used by the fills `backdrop` and `backdrop-home` | Kept whole; square works best |
  | `card-back` | Used by the fill `card-back` | 5:7 |
  | `face-J`, `face-QH`, `face-A`, ... | A card's face, by rank or by rank and suit | 5:7 |
  | `suit-S`, `suit-H`, `suit-D`, `suit-C` | A dark shape on a light ground (or an svg) | Square stencil |
  | `augment-recut`, `augment-captain`, ... | An augment's emblem, by the augment's id | Square, shown as small as 30 px |
  | `board-art` | The board's surface | The middle band, about 4:1 |
  | `panel` | A texture for pop-ups, used by the fill `panel-fill` | Kept whole |
  | `sound-win`, `sound-card`, ... (mp3, ogg, wav, m4a) | A recording for that sound (the ten names are `SOUND_EVENTS` in `src/theme/slots.ts`) | Copied as it is, and entered in the theme file |
  | Any font file (woff2, woff, ttf, otf) | A typeface the theme file lists under `fonts` | Copied as it is |

  `docs/theme-prompt.md` is a prompt that asks an image-and-text model for exactly these.
- **Checking.** `npm test` checks every theme file and says what is wrong with it, including a
  picture it names that is not in `public/themes/`. It also fails if a colour or font is written
  into `src/ui/styles.css` or a component instead of a token.
- **Readable.** `npm test` also measures the colours a theme puts together (`src/theme/contrast.ts`):
  text on panels and buttons, suits on cards, pegs and holes on the board, and whether the two
  players' colours can be told apart, by colour-blind players too. A theme that falls short
  fails, and the message names the pair and what it needs. Where a fill is a picture, put a
  plain colour under it (`url(...) center / cover, #1a1030`), since that is what is measured.
  `npm run theme:art` prints the same report.
- **Choosing.** In the Collection, on the title screen (`src/ui/components/Collection.tsx`): whole
  themes, or a table, cards and a board from different ones. Each is shown with the game's own
  cards and boards. A part that every theme shares, such as the sounds today, is not offered.
- **Installing.** Android and desktop Chrome offer "Install app" on the title screen. On an
  iPhone or iPad: Share, then Add to Home Screen, in Safari.
- **Updating.** There is nothing to download again. Each time the game is opened with a
  connection it loads the newest build. If a build comes out while the game is open, or it was
  opened with no connection, "A new version is ready" appears with an Update button; a game
  in play is saved and still there afterwards. The title screen shows which build is running.
- **How.** `public/sw.js` is a service worker that keeps a copy of one build's files.
  `scripts/publish.mjs` writes the build's name and file list into it, so every build is a new
  worker; `src/ui/update.ts` decides when the new one takes over. Icons come from
  `public/favicon.svg` by `node scripts/icons.mjs`.

## Playtest services

The game is still a static site. For anything that has to be shared between players it talks to
a Firebase project (`cribpocalypse`) straight from the browser: anonymous sign-in and Firestore.
The project's settings are in `src/cloud/config.ts`; they identify the project and are not secrets.

- **Rules.** `firestore.rules` is the only gate on the database. After changing it, paste it into
  the Firebase console (Firestore Database → Rules → Publish). Nothing deploys it automatically.
- **Reading notes.** Open the game with `#notes` on the end of its address. The page lists the
  notes newest first, by kind, with what the game looked like when each was written, and can
  copy them as text. The database hands them only to a device on its readers' list: the first
  time, the page shows that device's id; in the Firebase console add a document with that id
  (and no fields) to the collection `readers`, then press Refresh. From then on the title
  screen on that device has a "Playtest notes" link. Each browser on each device has its own
  id, and clearing a browser's data gives it a new one. The notes are also still in the
  console under `feedback`.
- **Game records.** Each finished game adds one record to `games` (scores, rounds, and what every
  augment was worth), unless the player turns off "Share stats". "Stats and boards" on the title
  screen reads the latest ones and summarises them under its Balance tab. The counting lives in
  `src/stats/` and is the same code `npm run sim` uses.
- **Boards.** The same page works the leaderboards and each player's own numbers out of those
  500 records, grouped by device; a game at a shared table counts for both players. A player
  shows as "Player" and four characters of their id until they save a name under "You". The
  name and practice bests are one document in `players`, which only that device may write.
  Scores come from the browser and are not checked, so the boards are for friends.
- **Big tables with friends.** Play, Friends, then 3 to 8 players opens a table in `tables`. Friends join with the code
  until whoever opened it starts; the computer takes the empty seats. Every phone replays the same moves, computer
  players included (`src/ui/bigTable.ts`). Someone who keeps the table waiting a minute can be played for, and can
  come back. **This needs the `tables` block of `firestore.rules` published in the Firebase console.**
- **Two phones.** "Play a friend" opens a table (a document in `rooms`) with a four-letter code.
  Both phones replay the same numbered list of moves from the same seed; the rules in
  `firestore.rules` make that list append-only and readable only by the table's two players.
  The moves themselves are checked by the game (`src/online/`, `src/ui/table.ts`). A table closes a
  day after it is opened; its players' phones then delete it when they next open the lobby, so
  abandoned games do not pile up in the database. Each phone marks the table every 20 seconds,
  which is how the other shows "here" or "away". The player who opens a table can set a turn
  timer; when a player's time runs out the game plays for them, from their own phone or, if it
  is away, at the other player's asking. Both of these need the current `firestore.rules`
  published: without them a table still works, with no timer and nothing shown about who is
  here. Automated browser tests stand in for the service by setting `window.__cribRooms`.
- **No connection.** Notes and game records are saved on the device and sent the next time the
  game opens online.
