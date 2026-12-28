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
| 2026-12-27 | House Rules are played before the throw only. The quick game's deck has 2 copies of each, against 4 of other augments | Everyone chooses their throw knowing the rules |
| 2026-12-27 | The table design is our own, not modelled on another game | Designer |
| 2026-12-27 | An installed game keeps only the themes it has used, not all of them | Twelve themes would be about 6 MB |
| 2026-12-27 | Base cards pay 1 to 3 points, more for a harder condition | Simulated. With every bonus at 1, most would never be worth keeping |
| 2026-12-27 | Suit Up pays 6, was 8, and is rare | It paid about 7 points a play, against about 3 for most cards. Now about 5.6 |
| 2026-12-27 | Two phones: each deck goes in as one of the table's first moves | Needs no new Firebase rules, so nothing to paste into the console |
| 2026-12-27 | The computer's deck depends on its level: the first deck, then Peg Leg or Crib Baron, then Crib Baron or Black Tie | A new player's deck wins about 4 in 10 against the middle ones |
| 2026-12-27 | I'm the Captain Now stays as it is, at about 9 points a play | The designer's choice. Do not weaken it for balance without asking |
| 2026-12-27 | Table layout B: the board stands on the right, augments are a list on the left | The designer's choice, mostly because it leaves room for boards of any shape. Drawings in `docs/plans/table/` |
| 2026-12-27 | A board's shape is data: an outline, and one line the pegs follow | A new shape needs no code. Themes name the shape they want |
| 2026-12-27 | Boards copy real ones: one calm track, good material, one thing to look at. They need not fill the space | The designer found the first shapes (a 29, a cat, orbits) bad: they were bent to fill the space. Models: a walnut racetrack, a barrel stave, an oval with a carving, a pocket spiral |
| 2026-12-27 | A board is made in Blender as one picture, with really drilled holes | Real light and depth, free, and the holes always match the pegs |
| 2026-12-27 | The main menu is a hand of cards in the theme's own pictures: Learn, Play, Deck, Collection. Everything else is behind the gear | The designer's choice of three. Drawings in `docs/plans/menu/` |
| 2026-12-27 | The Collection is for looks: whole themes, or tables, cards and boards mixed freely. A tap puts it in use | Designer. Themes left the settings, so there is one place to choose them |
| 2026-12-27 | Every theme gets a hero board: a real kind of board with one thing carved, let in or painted | Oval with a bulldog, a ship's deck, tartan ware from the 1800s |
| 2026-12-27 | A theme's pictures are 7: king, queen, jack, ace, table, title screen, card back. The queen, jack and ace are made to match the king | About $0.33 a theme. The board is made here, free |
| 2026-12-27 | Every bought picture of a person or animal is checked limb by limb before it goes in. Prompts say how many arms and hands, and where each one is | The first bulldog board had five legs, and the designer caught it |
| 2026-12-27 | A board's track is a colour its theme's pegs show up on, even where the board is not | White marble hid the light pegs, so the temple's track is blue |
| 2026-12-27 | Sideways only. The app and the home screen game are held that way; a browser page held upright asks for the phone to be turned | Designer. One layout to design and test. A browser only lets a page turn itself in full screen, and an iPhone never does |
| 2026-12-27 | Sideways, a playable augment is only lit in the list, not offered again as a button | It was on screen twice. Tapping it shows what it does, then plays it |
| 2026-12-27 | One set of augment pictures is shared by every theme, drawn as gold pins. A theme may have its own, as Quantum Resonance does | $0.33 for all, instead of about that much again for each theme |
| 2026-12-27 | A lesson is data: fixed cards, and steps that each wait for one thing to be done. A wrong move changes nothing and shows a hint | The words can be changed without code. A test plays every lesson and checks each score it mentions |
| 2026-12-27 | Whoever played before the track existed keeps everything, through a setting, "Unlock everything". New players start with it off | Nobody loses a deck or a theme they use, and the designer can turn it off to play as a new player |
| 2026-12-27 | The track takes 30 to 60 games. A lost game always pays, and the first one always gives a reward | Guesses, to be tuned by playtest. A test holds them |
| 2026-12-27 | The computer uses every augment, and a quick game deals from all its cards, whatever is unlocked. Locks are only for decks and looks | Locked cards are met in play before they are earned |
| 2026-12-27 | A friend's table can unlock all cards. Each player keeps one extra deck for such tables. It travels with the deck message | No change to the database rules |
| 2026-12-27 | Locks are not enforced between two phones | Online play is for friends, as before |
| 2026-12-27 | Planets and Universe: realistic pictures of space, a different one on each ace, jack, queen and king. No people | Designer. The astronauts and the robot were cartoons |
| 2026-12-27 | Pacific Northwest: real contour maps of Rainier, Baker, Glacier Peak and Hood on the kings, black ink painting elsewhere. No people, no Bigfoot | Designer. Heights are the US Geological Survey's, public domain, drawn by `scripts/peaks.py` |
| 2026-12-27 | Themes have no sounds of their own. A moving effect each is welcome | Designer: sounds make adding a theme too much work, effects are easy to build |
| 2026-12-27 | At a big table each pair is an ordinary two-player match (the odd group has three) and `src/big` only deals, moves cards and keeps score | Every rule and augment works without being written again. Augments reach the pair; House Rules reach everyone |
| 2026-12-27 | Pairs peg at the same time, so if pegging takes anyone to 121 the highest score wins. After that hands count in one order: those without a crib first, lowest score in front | Pairs have no order between them, but there must be one winner |
| 2026-12-27 | A big table with friends has no turn timer and no "I am here" marks. After a minute anyone can ask the computer to play on for whoever is slow, and they can take their seat back | Marks from eight phones would use up the free database allowance |
| 2026-12-27 | Planets: every card is navy with a silver edge, and the board is one loop with its numbers and planets inside | Designer: white number cards clashed with black picture cards, dark cards vanished on the table, and the ringed board was confusing |
| 2026-12-27 | Capacitor 8, not 9. The app's id is `io.github.ventiduke.cribpocalypse` | 8 runs on the Node already here. The id can change until the first store release, and never after |
| 2026-12-27 | Locked things can be previewed: a locked look is tried on by the whole Collection screen, and any reward or augment opens large | Designer. Seeing it is the reason to play for it. Nothing is saved, and a game never starts in a locked look |
| 2026-12-27 | Rewards show a meter towards the next step, not how many points are left | Designer |
| 2026-12-27 | Ten languages: English, German, Spanish, French, Italian, Brazilian Portuguese, Russian, Japanese, Korean, Simplified Chinese. The phone's own is used until one is chosen in Settings | The usual set for games. Hindi is a file to add; Arabic also needs the layout turned round |
| 2026-12-27 | The English text is the key to its translations. Changing the English makes the old translations count as missing, and a test fails | Nothing can be shown half translated or out of date without somebody noticing |
| 2026-12-27 | Rules engine labels stay English and are matched when shown | Phones at one table may use different languages, and must hold the same game |
| 2026-12-27 | Rewards are single pieces: an augment, a board, a set of cards, a table or an effect. Never a whole theme. A theme is whole once its four parts are won | Designer. 60 steps in place of 40, with about the same points in all, so nearly every game gives something |
| 2026-12-27 | Testing tools sit behind Settings, in English only, on the live site too. One line in `src/ui/testing.ts` (`TESTING`) takes them out for the stores | Designer. Games they make earn points but are never sent to the stats |
| 2026-12-27 | Phones share a table when they play by the same rules, not when they have the same build. The rules get a short name, made from the engine, augments, computer players and their numbers (`scripts/rules.ts`) | An app from a store and the website are rarely the same build. A new theme, picture or translation no longer keeps friends apart. A changed rule still does, and must |
| 2026-12-27 | Four more languages: Hindi, Turkish, Polish, Indonesian, for fourteen in all | Designer. They read from left to right, so the layout holds |
| 2026-12-27 | Testers are sent to the website first, which can be installed on any phone, iPhones too | One link, no accounts, and it updates itself. The app adds only vibration, the Back button and staying sideways |
| 2026-12-28 | Playing a House Rule pays no points by itself. It did pay 2, which no card said | Designer: it looked like a mistake in the lesson. Simulated: a deck with four of them won 53.7% with the points, and wins 50.5% now. The computer brings one in only when this round's cards favour it, so it seldom keeps any but All Reds |
| 2026-12-28 | The game is called Ultimate Cribbage on its title screen, for now (`GAME_NAME` in `src/text/index.ts`). The phone icon, the Android app, the repo and the addresses still say Cribpocalypse | Designer. The name is not settled, and the title screen says so |
| 2026-12-28 | Aces High or Low also works when hands and cribs are counted: an ace is 1 or 11, and may be both in different fifteens. Runs still take it as a 1 | Designer. Measured: half a point more for an average hand, for both players |
| 2026-12-28 | All Reds makes red one suit wherever a flush is looked for: hands, cribs, Courtesy Flush in pegging, Flush with Points. `flushSuit` in `src/engine/rules.ts` is the one place that says so | Designer. Cards that change flushes should work together |
| 2026-12-28 | Stepping Stones doubles the next run, in place of 3 more. Second Thoughts swaps for a random card, not the top one | Designer |
| 2026-12-28 | The Learn screen shows names only, with no line under each lesson and drill | Designer |
| 2026-12-28 | How the game's text is written, and three rules for designing augments: `docs/writing.md` | Designer, drawn from their own edits. The turned-up card is the "top card" everywhere; other languages keep the word they had |
| 2026-12-28 | Difficulty levels are opened by winning: 3 wins against Easy open Normal, 3 against Normal open Hard. A new player starts on Easy. Medium is now called Normal | Designer. The numbers are in `data/progress.json`. A win counts for the easiest level the game was played at. Whoever had points before this keeps all three |
| 2026-12-28 | A player has one name, for tables with friends, the leaderboards and their own seat. It is asked for once and can be skipped. Names are not unique, as there are no accounts | Designer asked for a player name. There were two before. A name given only on a playtest note is offered, not made public |
| 2026-12-28 | The testers' guide is a screen in the game, opened from the title screen or by a link ending in `#testers`. Its questions can be answered there, and arrive as one playtest note from "survey" | Designer. English only, like the testing tools, and gone with them |
