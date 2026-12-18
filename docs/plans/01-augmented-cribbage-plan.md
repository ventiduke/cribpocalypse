# Augmented Cribbage — build plan

Dec 18, 2026 · @Alex

> **About this file.** This is the product and design plan, imported from the original planning doc
> ([source](https://claude.ai/artifact/PvxTD4cMjF6HHRgXMHf8mX)) on Dec 18, 2026. It says *what* we are
> building and why. The step-by-step plan for building the prototype is in
> [02-prototype-build-plan.md](02-prototype-build-plan.md). The module diagram below was redrawn in
> Mermaid, because the original was an embedded widget that does not export.

## Overview

Augmented Cribbage is cribbage for two, three or four players where augment cards (action cards with timing windows) bend the rules. It is built as a web game for rapid prototyping, in three phases:

1. **A great cribbage app.** Standard cribbage vs an AI opponent, with engaging visuals and easy, touch-friendly play.
2. **An augment system.** Event hooks, augment definitions and delivery modules on top of the engine.
3. **Experiments.** Try several augment delivery models, measured with a headless simulation harness and playtests.

Guiding principles:

- **The rules engine is pure.** No UI code, deterministic with a seeded random generator, runnable in the browser and in Node.
- **An augment’s effect is separate from its delivery.** What a card does never depends on how the player got it.
- **Augments are data.** Adding a card means adding a definition, not changing the engine.
- **Every phase ends playable.** Each milestone leaves a working build on GitHub Pages.
- **Simulate before tuning.** Balance questions go to AI-vs-AI simulation first, playtests second.

## Tech stack and repo structure

Use TypeScript end to end so the engine, the UI and the simulation harness share one codebase.

- **Language and build:** TypeScript, Vite.
- **UI:** React for layout and state, CSS transforms or a motion library for card and peg animation. Move to a canvas renderer (PixiJS) only if animation needs it.
- **Tests:** Vitest, with scoring and pegging covered by table-driven tests.
- **Simulation:** a Node CLI that imports the same engine and AI modules.
- **Deploy:** GitHub Pages from the main branch.

| Folder | Holds | Depends on |
| --- | --- | --- |
| `src/engine` | Cards, seeded deck, game state machine, scoring, pegging, event hooks | Nothing |
| `src/augments` | Augment registry, effect handlers, delivery modules | engine |
| `src/ai` | AI players for discards, pegging and augment play | engine, augments |
| `src/ui` | React components, animation, input, settings | engine, augments, ai |
| `data/augments` | One JSON definition per augment card | (data) |
| `sim` | Headless runner, experiment configs, result output | engine, augments, ai |
| `tests` | Unit tests for engine and augments; seeded replay tests | everything |

The engine must never import from `ui`. That rule keeps simulation and UI on the same rules.

**Everything builds on one pure rules engine.** Arrows point to what each layer imports.

```mermaid
flowchart TD
    ui["src/ui<br/>React components, animation, input"]
    sim["sim<br/>Headless runner, experiment configs"]
    ai["src/ai<br/>Discard, pegging and augment play"]
    aug["src/augments<br/>Registry, effect handlers, delivery modules"]
    data[("data/augments<br/>One JSON definition per card")]
    engine["src/engine<br/>Cards, seeded deck, state machine, scoring, pegging, event hooks"]

    ui --> ai
    ui --> aug
    ui --> engine
    sim --> ai
    sim --> aug
    sim --> engine
    ai --> aug
    ai --> engine
    aug --> engine
    data -.-> aug
```

The UI and the simulation harness sit on the same AI, augment and engine layers, so a balance result from simulation holds in the real game.

## Phase 1: a great cribbage app

The goal is standard cribbage for two, three or four players (four plays as teams of two) that is a pleasure to play on a phone, against AI. Build two-player first; three- and four-player rules follow once it plays well. No augments yet.

### 1.1 Rules engine

- Cards, a 52-card deck and a seeded shuffle, so any game can be replayed from its seed.
- Game state as a state machine with explicit phases: cut for first deal, deal, discard to crib, cut the starter (his heels, 2 to dealer), pegging, count non-dealer hand, count dealer hand, count crib, next round. Game ends at 121; track skunks (under 91) and double skunks (under 61).
- Pegging rules: running count to 31, fifteens, 31, pairs and pair royals, runs in any order, go, last card.
- Hand scoring as a pure function that returns an itemized breakdown (each fifteen, pair, run, flush, nobs with its cards and points), not just a total. The UI animates the breakdown, and augments will modify it.
- Flush rule: four-card flush in hand counts; the crib needs five of a suit.
- Tests: known hands (the 29 hand, zero hands, double and triple runs, flush edge cases, nobs) and scripted pegging sequences.
- Player counts: two-player first (6 cards each). Then three-player (5 cards each, one card from the deck to the crib, pegging rotates) and four-player in teams of two (5 cards each, partners share a score).

### 1.2 User interface

- Landscape layout by default: opponent’s hand, crib, starter, pegging pile, your hand, cribbage board.
- Tap to select two discards, then confirm. Tap to play during pegging; illegal cards (over 31) are dimmed.
- Pegging count ring: a marker moves around a circle from 0 to 31 as cards are played, and played cards stay visible. Cards in your hand that would score if played shake or animate.
- Animated pegs moving on the board, with the points and reason shown (“fifteen for 2”).
- Counting shown step by step: highlight the cards in each combination as its points are added.
- Automatic counting by default. Manual counting with muggins is an optional setting for later.
- Game log of every scoring event, and local save so a game survives a page reload.

### 1.3 AI opponent

- **Easy:** random legal discards and plays.
- **Medium:** chooses discards by expected hand value over all 46 possible starters, plus or minus the expected crib value depending on who deals.
- **Hard:** medium discards plus pegging heuristics (avoid leaving 5 or 21, set up pairs and runs, hold back cards for go).

### 1.4 Polish

- Card and peg animation, sound effects, a visual theme.
- Settings: AI difficulty, animation speed, counting mode.
- Round summary screen and end-of-game stats.

**Phase 1 is done when** a full game against medium AI plays smoothly on a phone, and the scoring tests pass for every listed hand type.

## Phase 2: the augment system

Augments plug into the engine through event hooks. Every augment has two separate parts: its **effect** (when it can be played and what it does) and its **delivery** (how a player gets it).

### 2.1 Event hooks and timing windows

The engine fires an event at each point below, passing a game context that augments can read and change. The windows the UI offers for playing a held augment are the same events.

| Window | Fires | Example augment |
| --- | --- | --- |
| Round start | After the deal, before discards | Redraw your six-card hand |
| Discard | While choosing crib cards | Look at one card from the opponent’s discard |
| Before cut | After discards, before the starter | Shoot the Moon |
| After cut | Once the starter is shown | Redraw the starter |
| Pegging | Before each of your plays, or on any play | Double your pegging points |
| Hand count | Before a hand’s score is final | Nobs scores 3 |
| Crib count | Before the crib’s score is final | Redraw the starter for the crib only |
| Round end | After all counts | Draw an augment if your hand scored 0 |

### 2.2 Augment definitions

Each augment is a JSON file in `data/augments`. Effects stay small and reusable: the JSON names an effect handler and its parameters, and handlers live in `src/augments/effects`.

```json
{
  "id": "shoot-the-moon",
  "name": "Shoot the Moon",
  "text": "Play before the cut. If your hand scores 2, gain 5. If 1, gain 8. If 0, gain 12.",
  "window": "beforeCut",
  "duration": "thisRound",
  "effect": { "handler": "lowHandBonus", "table": { "2": 5, "1": 8, "0": 12 } },
  "rarity": "rare",
  "tags": ["gamble", "scoring"]
}
```

Effect handler types to support first:

- **Score modifiers:** change items in the itemized score (double pegging points, nobs worth 3).
- **Conditional bonuses:** score points when a condition holds (Shoot the Moon).
- **Card manipulation:** redraw, swap, peek or discard cards.
- **Rule changes for a round:** for example, count to 41 instead of 31.
- **Grants:** give a player another augment.

Score modifiers transform the itemized breakdown from Phase 1, so the UI can still show where every point came from, including the augment’s share.

### 2.3 Held augments

- Each player has an augment hand. No hand limit for now; it stays a config value.
- Cards playable in the current window are highlighted; tapping one plays it and logs it.
- Held augments are hidden from the opponent. A player may play several augments in one window; they resolve in the order played. Both rules stay config switches.

### 2.4 Card-attached augments

A playing card can carry an augment id. It triggers on that card’s events (dealt, discarded, played in pegging, counted) instead of being held and chosen. The same effect handlers apply.

### 2.5 Delivery modules

All delivery models implement one interface so Phase 3 can swap them by config:

- `setup(players, config)`: build starting decks or pools.
- `onEvent(event, context)`: grant cards in response to game events (round start, zero-point hand, and so on).
- `draw(player)`: return the next augment for that player.
- Optional `market` methods for models with buying.

### 2.6 AI augment play

Start simple: for each playable augment, estimate the score change from playing it now by sampling, and play it when the gain passes a threshold. This is enough for simulation; a smarter AI can come later.

**Phase 2 is done when** the three augments in the starter set that Alex proposed work end to end in the UI and in simulation, with tests, under the simplest delivery model.

## Phase 3: delivery experiments

With the engine and augment system in place, each delivery model is a module plus a config file. Compare them in simulation first, then playtest the promising ones.

### 3.1 Delivery models to try

| Model | How augments arrive | Earning or currency | Build order |
| --- | --- | --- | --- |
| Simple shared deck | Each player draws one per round from a shared pile | Bonus draws on events, such as a zero-point hand | First: the baseline |
| Prepared deck | Each player brings a deck and draws one per round | None in match | Second |
| Card-attached | Augments from a player’s set are attached to random cards in the standard deck | None in match | Third |
| Dominion-style | Players build an augment deck during the match and draw from it each round | Option 1: spend score points. Option 2: each augment card has a currency value; trade in one or more cards to buy another for your deck | Fourth |
| Run progression (Balatro-style) | A prepared deck that grows between matches against AI | Augments earned as match rewards | Later: a layer on top of the prepared deck |

### 3.2 Simulation harness

A Node CLI runs AI-vs-AI games headless:

```
npm run sim -- --config sim/configs/shared-deck.json --games 10000 --seed 1
```

The config picks the delivery model, augment pool, hand limit, AI levels and any rule switches. Output is one row per game and one row per augment play (JSON or CSV), for analysis in a notebook.

Metrics to report per config:

- Win rate by seat and by AI level.
- Points per round for dealer and non-dealer, to watch dealer advantage.
- Game length in rounds, and skunk rate.
- For each augment: how often it is drawn, how often it is played, and the average points gained when played.
- Comeback rate: how often the player behind at 90 wins.
- Hoarding: augments held at game end and the largest single-window combo. With no hand limit and multiple plays per window, this is the first balance risk to check.

Run vanilla cribbage through the same harness first. Every augment config is compared against that baseline.

### 3.3 Playtest builds

A developer menu in the UI switches delivery model and augment pool at runtime, so the same deployed build can be playtested under each config.

## Starter augment set

The first three are Alex’s designs and are the Phase 2 targets. The rest are proposals to test handler coverage; cut or change them freely.

| Augment | Window | Effect | Source |
| --- | --- | --- | --- |
| Double Down | Pegging | Your pegging points are doubled this round | Alex |
| Shoot the Moon | Before cut | If your hand scores 2, gain 5; 1, gain 8; 0, gain 12. Otherwise the hand scores 0 | Alex |
| Recut | Any cut, including the crib’s | Redraw the starter card | Alex |
| Mulligan | Round start | Shuffle your six cards back and draw six new ones | Proposal |
| Wild Card | After cut | One card in your hand counts as any rank for fifteens | Proposal |
| Long Count | Pegging | This pegging sequence counts to 41 instead of 31 | Proposal |
| Nobs Plus | Hand count | His nobs scores 3 instead of 1 | Proposal |

One grant rule for the simple model: a hand that scores 0 earns an extra augment draw.

## Stretch goals: mini-games

- **Speed count:** a hand and starter are shown; score it as fast as you can. A race against the clock or an opponent.
- **Discard trainer:** you’re dealt six cards and pick your two discards quickly. Scored on how close your throw is to optimal, plus speed. The medium AI already ranks all 15 possible discards by expected value, so this reuses existing code.

## Visual direction

Not decided. Candidates are steampunk, a crisp high-end casino in a James Bond style, and fantasy. One way to combine them: the casino look as the base, brass steampunk board and pegs, and fantasy art on the augment cards only.

## Decisions

Settled in the first review. The one open item is visual direction (above).

| Question | Decision |
| --- | --- |
| Shoot the Moon on a miss | The hand scores 0 |
| Held augment hand limit | No limit for now |
| Several augments in one window | Allowed; they resolve in the order played |
| Held augments visible to the opponent | No, they are hidden |
| Dominion-style currency | Test two options: spend score points, or spend augment cards for their currency value to buy another card for your deck |
| First playable mode | Single player against AI |
| Counting | Automatic; manual scoring returns as mini-games (Stretch goals) |
| UI rendering | Builder’s choice; start with React and CSS animation and switch only if needed |
| Visual direction | Not decided (Visual direction) |
