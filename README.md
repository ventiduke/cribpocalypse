# Cribpocalypse

Cribbage for two to four players, where augment cards bend the rules. A web prototype.

**Play the current build:** https://ventiduke.github.io/cribpocalypse/

## What is here

- Two-player cribbage to 121 against an AI at three levels, built for phones in either orientation.
- Eleven augments dealt from a shared deck, from Double Down to I'm the Captain Now. Each augment
  is a JSON file in `data/augments`.
  You play them from a dock under your hand, against a short clock.
- You cut for the deal, and for the starter, by tapping a card in a face-down spread.
- Two practice drills: Speed count and Discard trainer.
- A headless simulator that runs the same rules, for balance numbers.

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
npm run check      # types, tests and build; run before pushing to main
```

GitHub Pages serves the `main` branch from the repo root, so the built site (`index.html` and
`assets/`) is committed. `npm run build` regenerates it. Do not edit those files by hand; the page
source is `src/index.html`.
