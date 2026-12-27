# Decisions

Older ones are at the end of [docs/plans/02-prototype-build-plan.md](docs/plans/02-prototype-build-plan.md).

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-27 | Stay a web game, wrapped as an app with Capacitor later. No Unity | Keeps the rules, AI, online play and tests. Purchases, ads and accounts all have tools |
| 2026-12-27 | A player holds at most 3 augments | Designer. Choosing what to drop is a real choice |
| 2026-12-27 | House Rules last the whole game and apply to everyone | Designer |
| 2026-12-27 | The Turn: the fourth crib card stays face down | Designer. The edge is knowing it because you threw it |
| 2026-12-27 | Big table: two cribs a round, first to 121, cribs go to the lowest scores among those who have had the fewest | Simulated: seats win 11.9% to 13.6%, against 4.6% to 18.3% when taking turns |
| 2026-12-27 | Gemini: $2 for the pilot theme, $15 for everything in plan 03 | Agreed limit |
| 2026-12-27 | One set of augment pictures for all themes | A set per theme would be about 400 pictures |
| 2026-12-27 | Line endings are LF on every computer (`.gitattributes`) | Three tests failed on Windows without it |
| 2026-12-27 | Playing a House Rule pays 2 points at once (`effect.bonus` in its JSON file) | It helps both sides equally, so without this the player who spent the card gains nothing. To be playtested |
| 2026-12-27 | House Rules are played before the throw only. The quick game's deck has 2 copies of each, against 4 of other augments | Everyone chooses their throw knowing the rules |
| 2026-12-27 | The table design is our own, not modelled on another game | Designer |
| 2026-12-27 | An installed game keeps only the themes it has used, not all of them | Twelve themes would be about 6 MB |
