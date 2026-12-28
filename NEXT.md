# Next

The plan is [docs/plans/03-next-plan.md](docs/plans/03-next-plan.md).

1. Step 1a: hold at most 3 augments. Done 2026-12-27.
2. Step 1b: House Rules. Done 2026-12-27. Needs a playtest on real phones.
3. Step 2: decks of 30, draw 3 and keep 1, base cards. Done 2026-12-27. Needs a playtest: is the choice each round fun, or slow?
4. Pilot theme: Cigars and Whiskey. Done 2026-12-27 for $0.37. Its board is an oak barrel stave.
5. Step 3: the new table. Layout B is built, with board shapes as data. Each theme has its own board, made in Blender after real ones. The menu is a hand of cards, and the Collection is where looks are chosen. Every screen was checked with a pretend camera notch, 2026-12-27. The game is only played sideways: an upright page asks for the phone to be turned.
6. Step 4: themes. All twelve are in, each with a moving effect (`drift`), 2026-12-27. No sounds of their own, by choice. All 33 augments have a picture: one set every theme shares, and one of its own for Quantum Resonance.
7. Step 5: learning. Seven lessons on the real table, the last one about augments. Done 2026-12-27. Needs someone who has never played: can they finish a game alone afterwards?
8. Step 6: progression. A track of 60 rewards, each one augment or one part of a theme, 15 first-time feats, locks in the Deck and the Collection. Done 2026-12-27. Needs a playtest: does it come too fast or too slow? The numbers are in `data/progress.json`. Testing tools (unlock all, points, made-up games, reset) are under Settings: set `TESTING` to false in `src/ui/testing.ts` before the app stores.
9. Step 7: the big table, 3 to 8 players. The rules and a game with computer players are in, 2026-12-27. Needs a playtest: is the wait for the other groups short enough, and is it clear who has a crib? Friends on their own phones works too: the rules are published, and were tried on the real database 2026-12-27.
10. Planets, once more: done. Navy cards with a silver edge, and a new board (`solar`). The designer should say if it now feels like one set.
11. Languages: fourteen, with a choice in Settings. Done 2026-12-27. Claude translated them: nobody who speaks each one has read it in the game yet, so ask one player for each before release. How new text gets translated: `docs/translating.md`.
12. Step 8: launch. Done: the stats page reads little, screens clear the notch, a broken screen offers Reload. A test app for Android builds with `npm run app` (2026-12-27); it has not been on a real phone yet. The app and the website can share a table as long as the rules are the same in both (`scripts/rules.ts`), so after a rules change the store app must be updated soon. Still open for the owner: store accounts, what to sell, ads or not, accounts for progress, and whether the repo goes private.
13. Installing. The website has an Install button (Android asks by itself, an iPhone is shown the steps), so testers on any phone can use one link, with updates. The Android test app is still sent by hand. Better, once the owner says so: Firebase App Distribution for Android testers (needs the app added to the Firebase project and the Firebase tools installed). For a real iPhone app: Apple's paid membership, a Mac or a cloud build, and TestFlight. In 2027 Google starts to ask that apps from outside the store come from a registered developer, everywhere.
14. Testers. Send them the game's address with `#testers` at the end: it opens the guide. Their answers are in the playtest notes, marked `survey`. Done 2026-12-28. Needs one tester to follow it from start to finish.
