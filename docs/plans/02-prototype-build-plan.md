# Cribpocalypse — prototype build plan

Dec 18, 2026

This is the engineering plan for building the prototype described in
[01-augmented-cribbage-plan.md](01-augmented-cribbage-plan.md) ("the product plan"). The product plan
says what the game is. This file says in what order we build it, how the code is shaped, how each
step is checked, and what state the work is in.

**Live build:** https://ventiduke.github.io/cribpocalypse/

## Status

Update this table whenever a milestone lands.

| Milestone | What it delivers | Status |
| --- | --- | --- |
| M0 | Scaffold, tests, Pages publishing | Done |
| M1 | Cards, seeded deck, hand scoring | Done |
| M2 | Pegging and the game state machine | Done |
| M3 | AI players and the baseline simulation | Done |
| M4 | Playable two-player game in the browser | Done |
| M5 | Polish: animation, sound, settings, summaries | Done, pending a playtest on real phones |
| M6 | Three- and four-player games | Engine and simulation done; table UI not started |
| M7 | Augment system with the three starter augments | Done; play flow reworked after the first playtest, eleven more augments after the third |
| M8 | Delivery experiments and simulation metrics | Started: shared deck and per-augment numbers are in |
| M9 | Stretch: mini-games | Done: Speed count and Discard trainer |
| M10 | Playtest services: feedback, telemetry, two phones, leaderboards | Feedback form, telemetry, two-phone play and leaderboards are in |
| M11 | Themes: the look and sound as swappable data | Three themes, chosen on the title screen: Classic felt, Quantum Resonance and Deco Stone Cats, the last two with pictures for court cards, ace and board |
| M12 | Installable: home-screen app, offline play, updates | Built; checked in a desktop browser, not yet on a phone |

M0–M5 are Phase 1 of the product plan, M6 finishes its player counts, M7 is Phase 2 and M8 is
Phase 3.

## What "prototype" means here

The prototype is done when someone can open the Pages link on a phone, play a full game of
two-player cribbage against the AI with the three starter augments in play, and when the same rules
can be run headless to compare delivery models. In milestone terms that is M0–M5 plus M7, with M8's
first delivery model. **All of that is built as of Dec 18, 2026. What it has not had is a playtest
by a person on a real phone**, which is the exit test for Phases 1 and 2.

The first playable target is smaller: **M4, a full vanilla game against the AI on the live link.**
Everything before M4 exists to make that build correct, and everything after it adds to a game that
already works.

Out of scope for the prototype: online multiplayer, accounts, manual counting with muggins, final
art, and the Balatro-style run progression.

## Constraints that shape the build

1. **GitHub Pages serves the `main` branch from the repository root.** There is no build step on
   GitHub's side, so the built site is committed. `npm run build` writes `index.html` and `assets/`
   to the repo root, and a `.nojekyll` file tells Pages to serve them as they are. The Vite source
   entry lives at `src/index.html` so it never collides with the built `index.html`.
2. **A push to `main` is a deploy.** Run `npm run check` (types, tests, build) before pushing.
3. **The engine is pure.** `src/engine` imports nothing outside itself: no React, no DOM, no
   `Math.random`, no `Date`. All randomness comes from a seeded generator whose state lives in the
   game state.
4. **Phone first.** Every screen has to work at 390×844 portrait and 844×390 landscape, with touch
   targets of at least 44px.

## Repo layout

```
index.html, assets/      Built site, committed (do not edit by hand)
.nojekyll                Tells Pages not to run Jekyll
docs/plans/              These plans
public/                  Static files copied into the build
scripts/publish.mjs      Copies the Vite output to the repo root
scripts/icons.mjs        Draws the home-screen icons from the favicon (M12)
public/sw.js             The service worker: installing, offline, updates (M12)
scripts/theme-art.ts     Gets a folder of pictures ready for a theme (M11)
art/<theme>/             A theme's pictures and file as they were handed over, for theme-art (M11)
docs/theme-prompt.md     A prompt that asks a model for a theme file and its pictures (M11)
src/index.html           Vite entry page
src/engine/              Pure rules engine
src/ai/                  AI players
src/augments/            Augment registry, effects, delivery (M7)
src/practice/            Practice drills: dealing, grading and scoring (M9)
src/cloud/               Firebase: sign-in, the outbox and what gets sent (M10)
src/stats/               Game tallies and summaries, shared by the simulator and the game (M10)
src/online/              Two-phone play: table codes, moves as text, who may make which move (M10)
src/theme/               What a theme is made of, checking one, working out a look (M11)
src/ui/                  React app
firestore.rules          What the game may do with the database (M10)
data/augments/           One JSON file per augment (M7)
data/themes/             One JSON file per theme (M11)
sim/                     Headless simulation CLI
tests/                   Vitest suites
```

Import rule, checked by a test: `engine` imports nothing; `ai` imports `engine`; `augments` imports
`engine`; `practice` imports `engine` and `ai`; `cloud` and `theme` import nothing of ours; `ui` and `sim`
import anything; nothing imports `ui`.

## Engine design

The engine is a reducer. One function takes a state and an action and returns the next state plus
the events that happened:

```ts
applyAction(state: GameState, action: Action): { state: GameState; events: GameEvent[] }
```

- **State** is plain JSON, so it can be saved to `localStorage`, replayed, and compared in tests.
- **Actions** are either decisions (`discard`, `play`) or automatic steps (`cutForDeal`, `deal`,
  `cut`, `nextSequence`, `count`, `nextRound`). `nextAutoAction(state)` returns the automatic step
  that is due, or `null` when a player has to decide. The UI uses it to pace animation, and the
  simulation uses it to run flat out.
- **Events** (`dealt`, `starter`, `played`, `go`, `score`, `counted`, `gameOver`, and so on) are the
  only thing the UI animates from and the log is built from. In M7 they become the hook points and
  timing windows for augments, so no engine rewrite is needed to add them.
- **Scores are itemized everywhere.** Hand scoring and pegging both return a list of items (each
  fifteen, pair, run, flush, nobs, go) with the cards involved and the points, never a bare total.
  The UI highlights from the items and augments will modify them.
- **Player count is a config value from the start.** Deal size, discard count, the extra crib card
  for three players and the team mapping for four all come from the config. The UI is two-player
  until M6, but the engine is not.

Phases: `cutForDeal → deal → discard → cut → pegging → count → roundEnd → deal …`, with `gameOver`
reachable from any step that scores.

## Milestones

Each milestone ends with tests green and, from M0 on, a working build on the live link.

### M0 — Scaffold and publishing

- [x] Vite + React + TypeScript project, with the Vite root at `src/`.
- [x] Vitest running from `tests/`; `npm run typecheck`; `npm run check` runs all three steps.
- [x] `npm run build` publishes to the repo root; `.nojekyll` added.
- [x] Placeholder page live on the Pages link.

**Done when** the live link shows the placeholder page.

### M1 — Cards, deck and hand scoring

- [x] `cards.ts`: ranks, suits, card ids, pegging values, a full deck.
- [x] `rng.ts`: seeded generator and shuffle that return the next generator state.
- [x] `scoring.ts`: `scoreHand(hand, starter, isCrib)` returning the itemized breakdown.
- [x] Table-driven tests: the 29 hand, zero hands, double, triple and double-double runs, four- and
      five-card flushes, the crib flush rule, nobs, and totals for every hand checked against a
      second, brute-force implementation.

**Done when** all listed hand types pass and no hand ever scores 19, 25, 26 or 27.

### M2 — Pegging and the state machine

- [x] `pegging.ts`: score a play (fifteen, thirty-one, pairs, runs in any order), legal plays.
- [x] `game.ts`: every phase and action above, go and last card, his heels, game end at 121 from
      any scoring step, skunk and double skunk.
- [x] Tests: scripted pegging sequences, go handling, a win during pegging, a win during the count
      that stops later hands from scoring, and seeded replay (same seed and actions give the same
      state).

**Done when** ten thousand random-play games finish at exactly 121 with no illegal state.

### M3 — AI and baseline simulation

- [x] Easy: random legal discards and plays.
- [x] Medium: discards by expected hand value over all 46 starters, plus or minus an expected crib
      value from a generated discard table; greedy pegging.
- [x] Hard: medium discards, plus pegging that weighs points now against the points it gives away,
      using the cards it has not seen.
- [x] `npm run sim`: AI-vs-AI games with win rate by seat and level, points per round for dealer
      and non-dealer, game length and skunk rate.

**Done when** hard beats medium and medium beats easy over 2,000 games each, and the vanilla
numbers look like real cribbage (hands averaging a little under 8, the dealer ahead by 5 to 6
points a round, about 9 rounds a game).

Measured on Dec 18, 2026, over 2,000 games per matchup (`npm run sim -- --games 2000 --levels a,b`):

| Matchup | Seat 0 wins | Rounds per game | Dealer / non-dealer points per round |
| --- | --- | --- | --- |
| Medium vs medium | 51.4% | 8.8 | 15.8 / 10.3 |
| Medium vs easy | 99.3% | 9.2 | 13.8 / 8.3 |
| Hard vs medium | 56.2% | 8.9 | 15.4 / 10.2 |

Easy is very weak because its discards are random. That matches the product plan, but it may be
worth a "casual" level between easy and medium once people have played it.

### M4 — Playable two-player game

- [x] Table layout for both orientations: opponent's hand, crib, starter, pegging pile, your hand,
      and the board.
- [x] Tap to pick two discards and confirm; tap to play in pegging, with unplayable cards dimmed.
- [x] Pegging count ring from 0 to 31, with cards that would score shaking in your hand.
- [x] Board with moving pegs, and the reason for each score shown ("fifteen for 2").
- [x] Step-by-step counting that highlights the cards in each combination.
- [x] Game log, and local save so a reload resumes the game.

**Done when** a full game against medium AI can be played start to finish on a phone-sized screen,
checked by an automated browser run and screenshots in both orientations.

### M5 — Polish

- [x] Cards that travel between hand, pile and crib rather than jumping.
- [x] Sound effects, with a mute setting.
- [x] Settings: AI difficulty, animation speed.
- [x] Round summary and end-of-game stats.
- [x] A provisional theme. Visual direction is still open in the product plan; the prototype uses
      the suggested mix (casino felt, brass board). Since M11 it is one theme file among any number.

**Done when** Phase 1's exit test in the product plan holds: a full game against medium AI plays
smoothly on a phone.

### M6 — Three- and four-player

- [ ] Table layouts for three and four seats; partners share a peg in four-player.
- [x] AI discards for one-card throws.
- [x] Simulation runs for both player counts.

### M7 — Augment system

- [x] Score hooks in the engine, and timing windows in the augment layer. Five windows are live
      (before the throw, before cut, after cut, pegging, crib count). The other three are named in
      the types and get wired up when a card needs them.
- [x] Augment definitions as JSON in `data/augments`, loaded into a registry and validated.
- [x] Effect handlers for the starter three: Double Down (score modifier), Shoot the Moon
      (conditional bonus), Recut (card manipulation).
- [x] Held augments in the UI: an augment hand, highlighted when playable in the current window.
- [x] Delivery interface, and the simple shared deck as its first module.
- [x] AI augment play by expected score gain against a threshold.
- [x] Play flow reworked after the first playtest (see "How augments are played" below).

**Done when** Phase 2's exit test holds: the three starter augments work in the UI and in
simulation, with tests, under the shared-deck model.

How it is built:

- A **match** is a game plus its augment state (`src/augments/match.ts`). `applyMatchAction` wraps
  the engine's `applyAction` and adds two actions: play an augment, and pass.
- The engine stays unaware of augments. It offers a `modifyScore` hook that sees every score
  before it is pegged (with the cards and starters, for hands and cribs), and a handful of
  helpers that only augments call: `redrawStarter`, `drawExtraStarter`, `takeCrib`,
  `keepExtraCards`, `moveCard` and `grantPlayAgain`. Each is a small piece of state the engine
  already respects (a second starter, a crib owner, a longer hand, an extra turn), so new cards
  can combine them without the engine learning any card's name.
- An augment can leave its player a **choice to make** (Sticky Fingers: which card to give back).
  The match holds everything else until that player answers with a `give` action.
- A handler can say **when its card cannot be played** (`canPlay`): the dealer cannot take their
  own crib, a second Mitosis has nothing to add. Such a card does not hold a window open.
- Some windows **hold the game up** (before cut, after cut, crib count): play stops until everyone
  holding a card for that window has played or passed. The pegging window does not hold anything
  up; it is simply open on your turn.
- With augments off, a match replays move for move like the bare engine. A test checks this, so
  vanilla numbers and augment numbers come from the same code.

How augments are played, after the first playtest found the flow clunky (unclear when a card
could be played, no time limit, and a pop-up that hid whether it had been played):

- **One place to play from.** When the game is waiting on your augment decision, the prompt under
  your hand becomes a dock. It names the moment ("Before the cut", "After the cut", "Before the
  crib is counted"), shows each card you can play with one line on what it does, and has one
  button to decline, named for what happens next ("Cut the starter", "Start pegging", "Count it").
  One tap plays a card.
- **A clock.** The dock counts down: 20, 12 or 7 seconds at slow, normal and fast speed. When it
  runs out the game carries on without playing anything. The clock restarts after each card played,
  stops while the menu, the log or a card's details are open, and can be turned off in the menu.
- **Pegging does not stop.** On your turn the prompt offers the augment as a button beside the
  usual "play a card" text. There is no clock, because playing a card is the way to decline.
- **Chips say when.** Each held augment is a chip that says when it can be played ("before cut",
  "your turn") and reads "play now" while it can. Tapping a chip shows the full card.
- **Played means visible.** No pop-up. A strip appears beside whoever played ("You played Recut:
  the starter is now Q♠, not 9♣"), the chip leaves your tray, a lasting effect shows as a tag on
  the player's badge, a recut starter is labelled, and the game holds for a beat before moving on.
- **The crib is shown on the table** at the crib-count window, with what it scores now, in place of
  a pop-up.

Changes after the second playtest:

- **Shoot the Moon pays in place of the hand.** A hand of 2 scores 5 in all, 1 scores 8 and 0
  scores 12. Before, the payout was added on top.
- **Call-outs have their own line.** Scores, goes and draws are called out on one line above the
  played cards, which has its own row in the layout. They used to float beside the badges and
  could lie over other text. An augment announcement now covers the row of the player who played
  it, whole, so nothing shows through.
- **Sheets fit without scrolling.** Counting a hand shows like items as one chip ("Fifteen ×3"),
  the menu puts each setting on one line, and every sheet was measured at phone and desktop sizes.
- **Scores are easier to read.** Bigger score numbers, bigger pegs, and a coloured trail on the
  board from the start to each front peg.
- **The table fits the window.** Card size now follows the window's height as well as its width,
  and a wide window (a desktop browser) uses the sideways layout. On a desktop the old layout was
  taller than the window, which is what put things on top of each other.
- **The pegging hint points at the table, not your hand.** On your turn the played cards shake
  when a card of yours would score with them. Which card is left for you to find.
- **Full screen.** A button on the title screen and in the top bar. An iPhone's browser does not
  allow it, so there the button is hidden; adding the page to the home screen opens it without
  the browser's bars.

Changes after the third playtest:

- **Runs with a pair are called once.** A double run is one item ("Double run for 8", "Double run
  of 4 for 10"), and so are "Triple run for 15" and "Double double run for 16". Three and four of
  a kind are called that. The scorer does this itself, so the count panel, the log, the pegging
  call-outs and the drills all agree.
- **Sheets cannot be taller than the screen.** The augment card's sheet could run past the bottom
  on a short screen. A sheet's height is now capped to the window, and every augment's sheet was
  measured at phone and sideways sizes.
- **The discard trainer has a clock you can see.** The speed bonus counts down as a number beside
  its bar, is worth up to 50 points a hand (it was 20), and the verdict shows throw points and
  speed points apart.
- **You cut by choosing a card.** For the deal, and for the starter when you are not the dealer,
  the pack is spread face down and you tap a card. The order is fixed before the spread is shown
  (the pack is shuffled first, and the place you tap is the card you get), so the choice is real.
  A tie in the cut for deal is cut again.
- **Eight new augments**, listed below. They needed one new window (before the throw), a way for
  a card to ask its player a question, and five small engine helpers.
- **Many augments in hand.** Held augments and the tags for what is in force sit in one row that
  scrolls sideways, playable ones first, and so do the play buttons under the hand. Before, four
  or more held augments pushed the table out of shape.

The eight, and the rulings made where the idea left room:

| Augment | When | What it does | Rulings |
| --- | --- | --- | --- |
| Double Trouble | Your turn in pegging | Everyone's pegging points are doubled for the round | Stacks with Double Down and Double Tap (×4 with one of them), but never with a second Double Trouble: only one can be in force, whoever played it |
| Double Tap | Your turn in pegging | Your next card scores double | Spent on the next card whatever it scores, go and last card included |
| Skip the Line | Your turn in pegging | After your next card you play again at once | Only if you hold a card that fits. If the first card makes 31 you lead the next count instead |
| I'm the Captain Now | After the throw, before pegging | The crib counts for you this round | Only the player without the crib can play it, so it can be taken back. His heels still go to the dealer |
| Sticky Fingers | After the cut | Take a random card from your opponent, give back any card | You may hand back the card you took. Both players see which cards moved |
| Flush with Points | After the cut | Your flushes pay 3, 8 or 15 for three, four or five cards | The flush is the most cards of one suit among your cards and the starter. Your crib counts the same way, starter or not. It replaces the usual flush |
| Finders Keepers | Before you throw | Throw one card fewer; the crib gets a card from the pack; your hand counts without the starter | You peg with five cards. A five-card flush needs all five; no nobs without a starter |
| Mitosis | After the cut | A second starter is cut; every hand and the crib count with both | One second starter a round. A jack earns his heels. Two separate runs both count. Not used by a Finders Keepers hand |

Measured on Dec 18, 2026, medium vs medium over 2,000 games, all eleven augments, four copies each
(`npm run sim -- --games 2000 --levels medium,medium --augments`):

| | Vanilla | Three augments | Eleven augments |
| --- | --- | --- | --- |
| Rounds per game | 8.8 | 7.9 | 7.4 |
| Dealer / non-dealer points per round | 15.8 / 10.3 | 17.4 / 11.4 | 17.8 / 12.9 |
| Skunk rate | 15.1% | 17.5% | 19.8% |

| Augment | Drawn per game | Played per game | Points per play |
| --- | --- | --- | --- |
| I'm the Captain Now | 1.4 | 1.3 | +8.1 |
| Flush with Points | 1.4 | 1.1 | +3.7 |
| Sticky Fingers | 1.4 | 1.3 | +3.6 |
| Mitosis | 1.4 | 1.2 | +3.5 |
| Double Down | 1.3 | 1.3 | +3.1 |
| Double Trouble | 1.3 | 1.1 | +2.9 |
| Double Tap | 1.3 | 1.2 | +2.9 |
| Recut | 1.4 | 1.2 | +2.5 |
| Skip the Line | 1.4 | 1.3 | +2.5 |
| Shoot the Moon | 1.3 | 0.1 | +1.6 |
| Finders Keepers | 1.4 | 0.4 | not measured |

Points per play is the swing in the player's favour: for cards that pay both sides (Double
Trouble, Mitosis) it is what the player gained less what the opponent did; for the crib it is
twice the crib; for Sticky Fingers it is the change in both hands; for Skip the Line it is what the
second card pegged. Finders Keepers has no fair measure yet, because the hand it replaced was
never played.

What stands out. **I'm the Captain Now is worth 8 points a play**, more than twice any other card,
and the AI plays it nearly every time: it needs a cost or a rarer place in the deck. The AI still
almost never shoots the moon. With eleven kinds in the deck a player holds 1.7 unplayed augments
at the end, down from 2.4. Games are a round and a half shorter than plain cribbage, and skunks
are more common, which is the price of this many points entering the game.

After the first notes from the feedback form (2,000 simulated games, medium against medium, before
and after): Recut lost its crib option and went from 0.90 plays a game at +2.5 to 0.80 at +2.4;
the doubles kept their numbers, because the AI already never added a second copy. What the
rule stops is a person adding a second Double Trouble, Double Down or Double Tap on top of one
in force.

Three more augments followed the same playtest:

| Augment | When | What it does | Rulings |
| --- | --- | --- | --- |
| Photo Finish | Any time before the hands are counted | Nobody wins by reaching 121 first this round. Pegging, both hands and the crib are all counted, then the higher total wins | It binds both players. Scores run past 121. Level totals go to whoever reached 121 first. If nobody gets there, the round ends as usual and the rule ends with it |
| Twinsies | After the cut | Each card in your hand with the starter's number pays half that number, rounded up | On top of the pair. An ace pays 1, a face card counts as 10 and pays 5. Each matching card pays. Hand only, not the crib. A second starter counts too; a Finders Keepers hand has no starter, so it pays nothing |
| Suit Up | After the cut | A hand with one card of each suit scores 8 more | The starter is not part of it. Hand only, not the crib |

Photo Finish is the one that touched the engine: the game state has a flag that stops a score of
121 from ending the game, and the winner is settled after the crib is counted. The board stands
both pegs side by side in the last hole, the score badges show the real totals, and the game-over
sheet says who got to 121 first.

Measured on Dec 18, 2026, medium vs medium over 2,000 games, all fourteen augments:

| | Eleven augments | Fourteen augments |
| --- | --- | --- |
| Rounds per game | 7.4 | 7.4 |
| Dealer / non-dealer points per round | 17.8 / 12.9 | 18.0 / 12.9 |
| Skunk rate | 19.8% | 18.6% |

| Augment | Drawn per game | Played per game | Points per play |
| --- | --- | --- | --- |
| Suit Up | 1.1 | 0.9 | +6.9 |
| Twinsies | 1.1 | 0.6 | +3.9 |
| Photo Finish | 1.0 | 0.06 | see below |

The other eleven cards measure as before (I'm the Captain Now +8.2 a play), each drawn about 1.1
times a game now that the deck holds fourteen kinds.

**Suit Up is the second strongest card.** The AI throws to keep four suits when it holds the card,
so it lands most of the time it is drawn. The 6.9 leaves out what the hand gave up to get there,
which the simulation does not measure, so the true figure is lower. **Twinsies** waits for a
match, which comes about one round in four; the AI holds back a match worth a single point.
**Photo Finish** is rare by nature: 5.9% of games ended on a played-out round. In 41% of those
the first player to 121 lost, and the side that played the card won 70% of them.

### M8 — Delivery experiments

- [ ] Config files for the simulation; per-augment-play rows as CSV. (Per-game rows as JSON are in:
      `--json FILE`.)
- [x] Augment draw, play and gain rates, and augments held at the end of a game.
- [ ] Comeback rate, and the largest single-window combo.
- [ ] Prepared deck, card-attached and Dominion-style delivery modules, in that order.
- [ ] Developer menu to switch delivery model and augment pool at runtime.

### M9 — Stretch

- [x] Speed count: ten hands, tap the total. A right answer is worth 100 plus up to 50 for speed;
      a wrong one shows what the hand was made of. Hands are the four cards a good player would
      keep from six, so they look like real ones.
- [x] Discard trainer: ten hands of six, told whose crib it is, throw two. Each throw is graded
      against all fifteen by average value (hand over every starter, plus or minus the crib
      table the AI uses): 100 points less 30 for each point given up, plus up to 50 for speed
      (the bonus drains from 4 to 20 seconds, and is scaled by how good the throw was).
- [x] Best scores saved on the device and shown on the title screen.
- [ ] Ideas not built: a pegging drill; a daily hand everyone shares.

The drill logic is pure and seeded (`src/practice/practice.ts`), with tests; the screens only show
what it returns.

### M10 — Playtest services

Opening the prototype to other testers needs four things a static site cannot do alone: notes to
a tracker, telemetry, two people on two phones, and leaderboards. The site stays on GitHub Pages
and talks to one Firebase project from the browser, on the free plan, so there is no server code.

- [x] **Foundation.** Anonymous sign-in gives each device a stable id. The Firebase SDK loads only
      when something is sent (about 88 kB gzipped, kept out of the main bundle). Everything sent
      goes through an outbox saved on the device: it survives having no connection, is retried
      when the game next opens, and gives up on an item after 14 days or 12 refusals.
- [x] **Feedback form.** Title screen, in-game menu and game-over sheet. A note has a kind (bug,
      idea, balance, other), up to 2,000 characters and an optional name. It carries the build,
      where the player was, the seed, round, scores, held augments, the latest log lines, screen
      size and browser, and the form says so. Notes land in the `feedback` collection.
- [x] **Reading the notes.** The game's address with `#notes` on the end opens a page that lists
      the notes newest first, filtered by kind, each with where the player was, the score, the
      build, and (opened out) the settings, augments held and the last lines of the game's log.
      Notes newer than the last visit are marked, and the list can be copied as plain text. The
      rules hand notes only to a device whose id is a document in the `readers` collection, which
      is kept by hand in the Firebase console and which the game can neither read nor write. Any
      other device is shown its own id and how to add it. A device that has been let in gets a
      "Playtest notes" link on its title screen. Notes cannot be changed, answered or deleted
      from the page.
- [x] **Telemetry.** A finished game sends one record to the `games` collection: build, seed,
      opponent level, scores, rounds, seconds played, and the same tally the simulator keeps
      (points by source, each round's dealer and scores, and for each seat the augments drawn,
      played and what each play was worth). The tally code moved to `src/stats/` so the game
      and the simulator count the same way. A record is about 1.5 kB and is sent once; a game
      abandoned part-way sends nothing. "Share stats" in the settings turns it off, and the
      title screen says it is on.
- [x] **Stats page.** "Stats and boards" on the title screen, under its Balance tab, reads the latest 500 records and
      shows games, win rate against the AI, rounds a game, skunks, dealer and non-dealer round
      scores, and a row for each augment: drawn, played, points a play, and the round score
      when it was played. It can be narrowed to this device, and switched between the player's
      augments and the AI's.
- [x] **Two phones.** "Play a friend" on the title screen. One player opens a table and gets a
      four-letter code and a link (`?join=CODE`); the other joins with either. How it works:
      - A table is a document in `rooms` with a seed, and a numbered, append-only list of moves
        under it. Both phones start from the seed and apply the same moves in the same order,
        so they cannot disagree. A move is one match action plus the seat that made it.
      - A phone writes its move as the next number. If the other phone got there first the
        write is refused, the other move arrives, and the phone's own move is tried again only
        if it is still legal. Steps nobody decides (dealing, counting) can be written by either
        phone; the one that joined waits a moment longer so that, as a rule, only one writes.
      - Each phone shows moves at its own pace: a count stays up until its player closes it,
        and the other player pressing "Next round" or "Rematch" does not close this player's
        summary or result.
      - A phone that reloads or loses its connection goes back to the table from the lobby
        and replays the moves to where the game stands. Nothing about the game is saved on
        the phone except the table's code.
      - A rematch is a move like any other, so games at one table follow each other in the
        same list. The player who opened the table reports each finished game to telemetry
        with the level `online`; the stats page keeps those out of the numbers about the AI.
      - Ending. "End game" in the table's menu (with a second tap to confirm) writes an `end`
        move: both phones show "Game ended" at once, and nothing written after it counts.
        Leaving the result screen for the title screen does the same, so the other player
        is told instead of waiting for a rematch. "Title screen" during a game only steps
        away: the seat is kept and the lobby offers the way back.
      - Closing. A table lasts a day from when it is opened. After that the rules refuse new
        moves and new players, the lobby says it has closed, and either player's phone
        deletes it and its moves the next time that phone opens the lobby. The phone keeps
        a short list of the tables it has sat at for this. An ended game is not reported
        to telemetry.
      - Who is here. While the game is on screen, each phone marks the table every 20 seconds
        with the server's time. The other player's badge reads "here" while their mark, or
        their last move, is under 50 seconds old, and "away" after that; the prompt says who
        is being waited for by name. A phone whose table service refuses the mark (older
        rules) shows nothing about it.
      - Turn timer. The player who opens a table can give it one: 30 seconds, 1 minute or
        2 minutes for each decision (a throw, a card, a cut, an augment or a card to give
        back). The time runs from the move that left the decision waiting, on the server's
        clock, and shows as a countdown on the badge of whoever is deciding. When it runs
        out, that player's own phone plays for them; if it does not (the phone is away), the
        player kept waiting writes a `timeout` move four seconds later and the table plays
        for them instead. Both phones work the move out from the state of the game, so they
        agree: a pass on any augment, otherwise what the medium AI would throw or play. A
        `timeout` written too early, by the server's times, is skipped by both. A table
        without a timer is stored as before; one with a timer needs the current rules.
        A player still reading a round summary can be timed out on the next deal.
      - Not built: more than two players, and any protection against a player reading the
        cards (both phones hold the whole deal, so this is for friends).
- [x] **Leaderboards and stats.** "Stats and boards" on the title screen opens on the boards,
      with the player's own numbers under "You". How it works:
      - Nothing new is kept for a board: each one is worked out on the phone from the same
        latest 500 game records, grouped by the device that reported them (`src/stats/boards.ts`).
        A game at a shared table counts for both players: the record carries the other
        player's id, and what each seat counted.
      - Boards: wins against the Hard AI, points per hand, pegging per round, biggest win
        (the margin, with the score), best hand, and the best Speed count and Discard trainer
        runs. Each shows the top five and the reader's own row with its place. The averages
        wait for two games.
      - "Best with each augment": for every augment, who gains the most points a play (after
        two plays), beside the reader's own number.
      - "You": games and wins, points per hand and per crib, pegging per round, biggest win,
        best hand, practice bests, the record against each AI level and against friends, and
        a row for each augment drawn or played.
      - Names. A player is "Player" and the last four characters of their device's id until
        they save a name under "You". That name, with the practice bests, is one document in
        `players` named by the device's id, which only that device may write. It is separate
        from the name on feedback notes and tables, and is sent only while "Share stats" is on.
      - Limits: a board covers the latest 500 games, not all time; a device is a player, so
        the same person on a phone and a laptop is two rows; and nothing is verified.

The rules in `firestore.rules` are the only gate, because the browser writes to the database
directly: a signed-in device may create a note or a game record whose every field is the right
type and length, may read game records (at most 500 at a time), may write its own entry in `players` and read everyone's, may open a table or take its
empty seat, and, as one of a table's two players, may read its moves and add the next one under
their own seat, for a day after the table is opened; after that they may delete it. Nothing else. Notes cannot be read from the game. Rules are published by pasting the file into the Firebase console. On the free
plan a score reported by a browser cannot be verified, so a leaderboard is for friends, not for
the public.

### M11 — Themes

The look and the sound of the game are data, so that a new visual direction, and later cosmetics
a player can choose, are files to add and not code to change.

- [x] **Five slots.** A theme fills up to five: the table (page, panels, buttons, pop-ups, type),
      the cards, the board, the effects and the sounds. A whole theme fills all five. A theme
      that fills one, such as a card pack, can be mixed into any look. `src/theme/slots.ts` lists
      everything a slot can change, with what each value is for: 45 for the table, 8 for the
      cards, 10 for the board, 7 effects and 10 sounds.
- [x] **Themes are files.** One JSON file per theme in `data/themes/`; adding a file adds the
      theme. A theme may `extend` another and give only what differs. `classic.json` is the look
      the game had before, and the one every slot falls back to.
- [x] **The stylesheet names no colour and no font.** Every one is a token the theme supplies as
      a CSS custom property, set on the page before anything is drawn. A colour can be used at
      any opacity. A fill (the table, a card back, a pop-up) can be a colour, a gradient or one of
      the theme's own image files, kept in `public/themes/<theme>/`. A test fails if a colour or
      font is written into the stylesheet or a component, if the sheet reads a value no theme
      supplies, or if a token is never used.
- [x] **Effects by name.** Seven effects (the card hint, a changed number, the call-out, an
      augment arriving, ready and played, the starter) each run a set of keyframes the theme picks
      by name. A new style is new keyframes plus its name in the list. How long an effect lasts
      is not a theme's to change, because the game's pacing waits on it.
- [x] **Sounds as recipes, or recordings.** Each of the ten sounds is a wave shape, a list of
      pitches, spacing, length and loudness, read from the theme; or an audio file of the theme's
      own with a loudness. A recording is fetched when its theme is chosen and decoded when sound
      first plays; one that is not ready within a third of a second of being asked for is
      skipped, since a late sound is worse than none.
- [x] **Typefaces.** A theme can list font files of its own under `fonts`, each with the family
      name its font tokens use. A look takes the typefaces of the themes its table and its cards
      come from, and the browser fetches a file only when something on screen uses it. A theme
      that extends another keeps that theme's typefaces. Neither shipped theme uses one yet.
- [x] **The choice.** A player's look is five theme names, one per slot, saved with the settings.
      A choice that cannot be met (a theme removed, a slot it never filled) falls back to the
      default for that slot alone. "Theme" is on the title screen and "Mix and match themes" under
      More settings, each only when there is more than one thing to choose.
- [x] **Checked before it ships.** Every theme file is checked when the tests run: unknown or
      missing values, a colour that is not a plain hex colour, a fill that is not one CSS value
      or points anywhere but the theme's own files, an effect style that does not exist, a sound
      outside its limits, themes that extend each other in a circle.
- [x] **A second theme.** Quantum Resonance: a theme file and eight pictures (two backdrops, a
      card back, the board, jack, queen, king and ace) made with the prompt in
      `docs/theme-prompt.md`. What was handed over is kept in `art/quantum-resonance/`, with the
      changes made to it: the court cards and ace are cut closer and their tones deepened
      (`adjust.json`), because as drawn they were too faint at card size; the main button is
      one colour family, because dark text could not be read on its purple end; and the peg
      holes are lighter than the board, because the board is nearly black. Classic is still the
      default.
- [x] **A third theme.** Deco Stone Cats: a theme file and twelve pictures (two backdrops, a
      card back, the board, jack, queen, king, ace and the four suit shapes), the first theme
      with its own suits. Kept in `art/deco-stone-cats/` as handed over, with two colours
      changed because the contrast check refused them: the main button is a brighter jade,
      because dark text could not be read on the dark one, and the darkest board tone is
      lifted so the peg holes show against it. The pictures are used as drawn.
- [x] **Pictures.** The cards and the board can be given image files as well as colours, each
      one optional. A card's picture covers its face (`face-K` for all four kings, `face-KS` for
      one); the rank and suit are still drawn by the game, on a plate in the top left corner, so
      a hand reads the same at any size. A suit's picture is a stencil filled with the suit's
      colour. The board's picture replaces the wood; holes, lines and pegs are drawn over it.
      `ART` in `src/theme/slots.ts` lists them.
- [x] **Getting pictures in.** `npm run theme:art -- <id> <folder>` takes a folder of pictures
      named for what they are, cuts each to the shape it is shown at, shrinks it, writes it to
      `public/themes/<id>/` and enters it in the theme file. An `adjust.json` beside the pictures
      can say which part of one to use and deepen its tones. `docs/theme-prompt.md` is a prompt
      that asks an image-and-text model for a theme file and those pictures.
- [x] **Augment pictures.** A theme's cards can carry a picture for any augment, named
      `augment-<id>`. It appears on the chip, in the pop-up, in the play window and on the
      played banner; an augment without one keeps its ✦. `theme:art` cuts each to a 384 px
      square. Quantum Resonance has a first set of fourteen, made from the theme's own style
      paragraph (kept in `art/quantum-resonance/style.txt`) and meant to be replaced one at a
      time as better ones are drawn. Classic has none. The prompt in `docs/theme-prompt.md`
      now asks for them.
- [ ] Not built: a theme travelling with a shared table, and anything to do with earning or
      buying a cosmetic.

- [x] **Readable.** The tests measure the colours each theme puts together
      (`src/theme/contrast.ts`): 57 pairs for a whole theme, such as text on a panel, text on
      each end of the main button, a suit on a card, a peg on the board. Ordinary text must reach
      7 to 1, small print and text on buttons 4.5, shapes 3. The two players' colours, and the
      black and red suits, must also look different, to red-weak and green-weak sight as well.
      Run on the two themes it found five shortfalls in Classic, which had never been measured:
      white on the red and green answer buttons, small print and the timer on a playable
      augment, and the orange peg on the lightest corner of the board. Four colours were moved
      slightly to pass (`danger`, `good-deep`, the top of `aug-fill`, `board-wood-1`). It does
      not look inside pictures, and it does not measure mixes of two themes.

A theme cannot move or resize anything, so the layout that keeps the table on one phone screen is
out of its reach.

**How the move was checked.** The rewritten stylesheet, with the classic values put back in, is
the old stylesheet declaration for declaration (2,462 of them; the only edit is that three ways
of writing the same two font lists became one). Screenshots of 28 screens before and after are
identical pixel for pixel. A throwaway second theme and card pack, not kept, were used to see
the picker, a whole theme, a mixed look, an image file, the sound set and a saved choice whose
theme had gone.

**How recordings and typefaces were checked.** A throwaway theme, not kept, with one
open-licence font file and two generated sounds went through `theme:art` and was chosen in a real
browser: the heading changed typeface, the font file was fetched once, the deal and each card
played the recordings while the other sounds stayed tones, and going back to Classic took the
typeface away again. No recording or font has been heard or seen on a phone.

**How pictures were checked.** The classic look has none, and the same 28 screenshots are still
identical pixel for pixel. The prompt was run through an image-and-text model with an invented
brief; its theme file passed the checks, and its pictures (three court cards, two suit shapes, a
card back, a table and a board) went through `theme:art` and were looked at in the game on a
phone-sized and a wide screen, as a whole theme and as a card pack on the classic table. That
sample was not kept. Three faults it showed went back into the prompt: colours written with
transparency, a table drawn with cards already on it, and a board drawn with its own lines.

### M12 — Installable

The game is still a static site on GitHub Pages; this makes that site installable.

- [x] **Home screen.** A manifest with PNG icons (two sizes, a maskable one, and one for iPhones)
      and a service worker, which is what Android asks for before it offers to install. "Install
      app" shows on the title screen when the browser offers it; on an iPhone, a line says how.
- [x] **No connection.** The service worker keeps every file of the build it belongs to, theme
      pictures included, and serves them when asked. Solo play and practice work offline; notes
      and game records already wait on the device until there is a connection.
- [x] **Updating.** The page itself is always asked of the network first, so opening the game
      with a connection gives the newest build straight away. A new build is a new worker, which
      fetches its files and waits. If the page is already that build, the worker takes over
      quietly. If the page is older, "A new version is ready" appears, and Update reloads into
      it. A worker never takes over by itself, so a game in play never has files swapped under it.
- [x] The title screen shows the build that is running.
- [ ] Not built: app-store packages, push notifications, playing a friend with no connection.

**How it was checked.** In a real browser against a local build: first visit keeps all 23 files;
with the connection off, the game reloads, takes the picture theme and deals a hand with its
court cards, card back and board; a build made while the game is open brings up the notice, and
Update reloads into it with the saved game and theme intact and the old files gone; a build made
while the game is closed is simply there on the next open, with no notice.

## What to do next

1. **Playtest the reworked augment flow on a phone.** Things only a person can judge: whether the
   clock is too short or too long, whether the dock is noticed, and whether the mini-games are fun
   for more than one run.
2. **Decide the open calls** in the decisions table at the end, and the visual direction, which
   is now a second file in `data/themes/` (M11).
3. **Tune the fourteen augments** using the numbers under M7: I'm the Captain Now and Suit Up first, then Shoot
   the Moon. The AI's sense of when to play Mitosis and Double Trouble rests on rough constants.
4. **M8:** the prepared-deck delivery model and simulation config files.
5. **M6:** three- and four-player tables.

## Testing

| Layer | How it is checked |
| --- | --- |
| Scoring | Table-driven cases, plus agreement with a brute-force scorer on thousands of random hands |
| Pegging and state machine | Scripted sequences, invariants over random games, seeded replay |
| AI | Simulation win rates between levels; discard choices on known hands |
| UI | Automated browser playthrough of a full game, the augment flow and both drills, and screenshots at phone sizes |
| Practice drills | Seeded puzzle generation, grading order and point rules |
| Layering | A test that fails if `engine` imports from outside itself |
| Cloud | The outbox, note and game-record shaping against a fake server; the form in a browser against the real project. The rules themselves are not tested automatically |
| Two phones | Two simulated devices playing whole games through one move list: same final state, refused writes, a device coming back, unreadable and out-of-turn moves, rematch. In a browser, two windows playing a full game against a stand-in for the table service (`window.__cribRooms`). The real service is checked by hand after the rules are published |
| Themes | Each kind of mistake in a theme file, extending, mixing and falling back, the classic sounds note for note, and that the stylesheet and components name no colour or font of their own |
| Stats | The live tally against the simulator's, a round trip through the stored record, junk records, and the summaries. The stats page in a browser against stand-in records |
| Boards | Each board's arithmetic and entry rule, ties, the reader's own row, both sides of a shared-table game, records with missing or junk counts, the profile document and its replacement in the outbox. In a browser against stand-in records and profiles: the three tabs at four screen sizes, saving a name, the names read being refused, and the save being refused then accepted |

## Risks

| Risk | What we do about it |
| --- | --- |
| The committed build drifts from the source | `npm run check` builds every time; the build is part of every commit that changes `src` |
| A scoring bug makes every later balance number wrong | Two independent scorers must agree before anything is built on top |
| Phone layout runs out of room in landscape | The board goes down the side in landscape and across the top in portrait; checked by screenshot |
| Animation gets janky with plain CSS | Cards move with transforms only; the product plan allows a canvas renderer later if needed |
| Augments force an engine rewrite | Events and itemized scores are in the engine from M1, before any augment exists |

## Decisions made in this plan

| Question | Decision |
| --- | --- |
| How the site is deployed | Built output committed to the root of `main` |
| Shared services | One Firebase project on the free plan, called from the browser. No server code |
| Who can send a note | Any device, signed in anonymously. No account or name is needed |
| Two-phone transport | Firestore with live listeners, not the Realtime Database: one database and one set of rules, and a card game is slow enough for it. The full Firestore SDK (about 170 kB gzipped) loads only when someone opens the lobby |
| Cheating across two phones | Not prevented. Each phone could work out the other's cards from the seed. Fine for friends; a public game would need a server to deal |
| Who can read game records | Any signed-in device, so the stats page works for every tester. A record holds no name and no note text, only a device id and the game's numbers |
| Go during pegging | Called automatically for a player with no legal card, and shown on screen |
| Cutting the starter | The non-dealer taps a card in a face-down spread; the AI cuts at random. The same for the cut for deal |
| Pair and run display | Grouped: a pair is one item for 2, three of a kind one item for 6, and a run with a paired card is one item (double run for 8, triple run for 15, double double run for 16) |
| "Single card counts for double" | Read as: the points your next card scores are doubled (Double Tap). The other reading, a card counting twice toward 15 and 31, is not built |
| Theme for the prototype | Casino felt with a brass board, as a placeholder |
| Shoot the Moon's payout | Paid in place of the hand's own points: a 2-point hand scores 5 in all, not 7. Changed after the second playtest |
| Double Down and his heels | Heels are not pegging points, so they are not doubled |
| Recut and his heels | A jack cut by Recut earns the dealer 2 as usual |
| Recut at the crib count | Removed after playtest feedback: with the crib face up and both hands already counted it was a free reroll. Recut is played after the cut only. No augment uses the crib-count window now, so the count never waits there; the engine can still cut a crib-only starter if a later augment wants it |
| Doubles in pegging | An augment never stacks with another copy of itself (Double Trouble: anyone's copy; Double Down and Double Tap: the player's own). Different doubles multiply, since each costs a card. The log gives each augment's share of a pegging score |
| Two Double Downs in one round | Allowed, and they multiply. The AI never stacks them |
| Shared deck size | Four copies of each augment; played cards are reshuffled when the pile runs out |
| Time to decide on an augment | 12 seconds at normal speed (20 slow, 7 fast), then the game carries on. On by default, with a switch in the menu |
| Running out of time | Counts as declining. The augment stays in your hand |

The last eight are calls made while building. Any of them can be changed in a line or two; say if
one is wrong.
