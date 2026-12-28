# The next big plan

Dec 27, 2026. Follows [02-prototype-build-plan.md](02-prototype-build-plan.md), which says what is
already built.

## Order

| Step | What you get | Needs first |
| --- | --- | --- |
| 1 | Hold 3 augments, and House Rules | nothing |
| 2 | Decks of 30, draw 3 and keep 1, simple base cards | 1 |
| 3 | A new landscape table and a real main menu | nothing |
| 4 | Automatic art, then nine more themes (12 in all) | pilot theme: nothing. The rest: 3 |
| 5 | Learn to play, and an augment mission | 2 and 3 |
| 6 | Progression: unlock cards and themes | 2 and 4 |
| 7 | Big table: 3 to 8 players | 1 and 3 |
| 8 | App stores, new Firebase project | all |

Rules come before looks. The table comes before the themes and the tutorial, because both are
built on top of it. The pilot theme can be made at any time.

Each step is a few small pull requests. Every new card goes through the simulator before a playtest.

## Decisions

| Question | Answer |
| --- | --- |
| Unity, or wrap the web game as an app? | Wrap it with Capacitor (recommended; the designer is fine with it if the store tools are easy, and they are: see step 8) |
| The Turn: is the fourth card shown before the choice? | No. The edge is knowing it because you threw it |
| How does a big game end? | First to 121, with two cribs a round (see step 7) |
| Gemini limit | $2 for the pilot theme, then $15 for everything in this plan. The account is prepaid, so it also stops by itself |

## Step 1: hold 3, and House Rules

### Hold 3

- A player with 3 who gets a fourth must drop one before throwing to the crib. They see all four.
- The bonus card for a zero hand follows the same limit.
- The AI drops the card it values least. If a timer runs out, the game does the same for a player.
- Build the choice as "here are N cards, keep M", for each player. Step 2 uses the same thing.

### House Rules

A new kind of augment. Once played, it stays for the whole game and **applies to everyone**.
At most 3 are in force. To play a fourth, pick one to replace. The same rule cannot be in force twice.

| House Rule | Exact ruling to build |
| --- | --- |
| Aces High or Low | In pegging, an ace is 1 or 11, chosen as you play it. The game asks only when both fit. Hands still count it as 1 |
| All Reds | A hand of four red cards is a flush for 4, or 5 with a red starter. The crib needs all five red. It does not add to a real flush |
| The Turn | Three crib cards, picked at random, are turned up. The fourth stays face down. The crib's owner may swap it unseen for a new card, once, or leave it. They may know it, because they threw it |
| Courtesy Flush | In pegging, 3 or more cards of one suit in a row pay 1 point each. A new count starts again |
| Her Ears | A queen of the starter's suit in a hand or crib is 2 points. A queen cut as the starter is 3 to the dealer |
| Photo Finish | As now, but for every round. Also, making exactly 31 pays 4 in place of 2 |

**How to build it.** The rules engine has no way to change what a card is worth or which plays are
legal. Add a small list of table rules to the game state, which the engine, the AI and the scoring
hints all read. The engine still knows no card by name.

**What a rough simulation says** (4,000 rounds, simple players, not the game's own AI):

- All Reds pays in about 22% of hands, and adds about 0.6 points a hand when both players aim for it.
- Her Ears adds only about 0.1 points a hand, and 0.2 a round to the dealer. It may need more.
- The Turn adds about 0.5 points to a crib if its owner swaps only a card they know is bad. An ordinary
  crib is about 4.5.

**The main risk:** a House Rule helps both players, but only one spent a card on it. Paying 2 points to
whoever plays one was tried, and taken out again on 2026-12-28 (DECISIONS.md).

**Done when** all six work against the AI and across two phones, have tests, and have balance numbers.

## Step 2: decks

- A deck is exactly 30 cards. Each round, draw 3, keep 1, discard 2. The hold limit of 3 still applies.
- Games last about 7.4 rounds, so a player sees about 22 of their 30 cards. An empty deck is reshuffled
  from its discards.
- Copies allowed: base and common 3, uncommon 2, rare 1, House Rules 1. At most 4 House Rules in a deck.
- **Keen Interest:** discard it to keep all 3 cards next round. You then drop down to 3 held.
- **The Burner:** discard it while choosing, to swap the 3 cards for 3 new ones.
- The present shared deck stays as "Quick game". The new way is "Deck game".
- Deck builder: tap to add, a count out of 30, "fill it for me", and three saved decks.
- Two phones: each player's deck is stored with the table. That needs new Firebase rules, which are
  published by hand in the console.

*Built 2026-12-27. The numbers below were the first idea; the ones in use are in `data/augments/`.
Harder conditions pay more, so that no base card is simply better than another. Two phones needed no
new Firebase rules: each deck is sent as one of the table's first moves.*

**Base cards** (aim for 1 to 2 points each; the present cards are mostly worth 2.5 to 4):

| Card | Effect |
| --- | --- |
| Small Change | Peg 1 point now |
| Last Word | Your next go or last card pays 1 more |
| Lucky Fifteen | Your next fifteen in pegging pays 1 more |
| Matching Socks | Your next pair in pegging pays 1 more |
| Stepping Stones | Your next run in pegging pays 1 more |
| Face Value | If the starter is a face card, peg 2 |
| Low Ball | If the starter is 5 or lower, peg 2 |
| Rainy Day | If your hand scores 4 or less, add 2 |
| Crib Note | If the crib is yours, it scores 1 more |
| Bad Neighbour | If the crib is not yours, it scores 1 less |
| Sneak Peek | See one random card in your opponent's hand |
| Second Thoughts | Before you throw, swap one card for the top of the pack |

Most of these are one effect with different numbers, so they are data files, not code.

**Balance to fix here.** I'm the Captain Now is worth 8.2 points a play and Suit Up 6.9. Most others
are about 3. Make both rare, and weaken them if they still lead.

**Test for strategy:** a well-built deck must beat a random one, and keeping cards with care must beat
keeping them at random. If not, the cards are too alike.

**Done when** a new player's base deck can win, and a tuned deck wins clearly more often.

## Step 3: landscape table and menu

What is wrong now, seen at 844 x 390 (phone landscape):

1. The middle of the table is empty, while cards and controls are small and pushed to the edges.
2. The board is dim and its holes are tiny.
3. The table is nearly black, so the good card art has no setting.
4. A playable augment appears twice, as a chip and again as a button.
5. The title screen is a settings form, and it scrolls.
6. Number cards have one symbol in the middle, not a real card layout.

What to do:

- Pick one target picture first. The designer's screenshots of other games go here.
- Three layouts of the table as plain pictures. Choose one, then build it.
- Bigger cards, a bigger board, one place for augments, and room for House Rules in force.
- Main menu: Play, Learn, Deck, Collection. Settings go behind a gear.
- Landscape is the design. Held upright, the game asks for the phone to be turned.
- The same pictures are taken before and after, at three phone sizes.

**Done when** every screen fits a small phone without scrolling, and the designer likes it on a real one.

## Step 4: art

### Do we need the other tools?

| Tool | Use |
| --- | --- |
| Gemini | Yes, for backdrops, card backs, court cards, aces and augment pictures |
| Blender | Yes, for **boards and pegs**: real drilled holes, real light, each theme's own shape and material. Free, and the holes can line up exactly with the game's |
| Code | Mist, stars, embers, smoke, sounds, suit shapes where simple |
| Tripo | Not now. Only if the table becomes 3D |

### A better way to work with Gemini

The Tinies project already has a script that calls Gemini directly, counts the cost and stops at a
limit. A Gemini key is set up on this computer. So the copying by hand can go:

1. The designer gives a theme in one line.
2. Claude writes the style, the colours and the prompts. The game's own check tests the colours.
3. The script makes the king first. The other pictures are given the king to match.
4. The existing `theme:art` command cuts, shrinks and installs them.
5. The designer gets one sheet with every picture and three game screens, and says yes or what to redo.

The designer's part becomes one line at the start and one look at the end.

**Cost.** Pictures cost about 5 cents each in Tinies. A theme is about 12 pictures: about $0.60, or
$1.20 if each is made twice. Nine themes are about $5 to $11.

**Augment pictures: one set for every theme**, in frames that take the theme's colours. With about 33
cards, a set for each theme would be about 400 pictures.

### More for a theme to change

A theme can now change colours, fonts, pictures and sounds. Add: board shape and frame, pegs, the count
ring, table corner decoration, and one moving effect. Allow light themes, which nobody has tried yet.

### The twelve

| Theme | Look | Its own touch |
| --- | --- | --- |
| Classic felt, Quantum Resonance, Deco Stone Cats | Built | New boards from Blender |
| Dogs playing cards | Warm oil painting, lamp light | Bone pegs |
| Cigars and Whiskey | Leather, walnut, brass | Cigar pegs, smoke |
| Scottish Highlands | Misty, wool and stone, cosy | Drifting mist. Light theme |
| Pacific Northwest | Ink, mountain contour lines | Contour-line board. Light theme |
| Pirates and Sailing | Old chart, rope, ship's wood | Deck-plank board |
| Salsa Dancing | Día de los Muertos: dancing skeletons, marigolds, paper cut-outs | Petals |
| Classic Cinema | 1950s Hollywood, spotlight, velvet | Film-strip board. No real actors |
| Greek Mythology | Bold cartoon | Marble board, columns. Our own gods, not a film's |
| Planets and Universe | Realistic space | Planets for pegs, moving stars |

Pilot: **Cigars and Whiskey**. Its materials suit Blender, so it tests the whole path.

**A technical fix needed first.** The installed game downloads every theme at once. Twelve themes would
be about 6 MB, so it should fetch only the chosen one.

## Step 5: learning

- **Learn cribbage**, six short lessons, each played on the real table with fixed cards: what counts,
  throwing to the crib, the cut, pegging, counting, and a short guided game to 31.
- **Augment mission**, one guided round: draw, keep one, play one, see a House Rule change the scoring.
- Each lesson asks the player to do the thing, not read about it. All can be skipped and replayed.
- The two practice drills move here.

**Done when** someone who has never played can finish a game alone. Only a real person can test that.

## Step 6: progression

- One track of about 40 steps. Points come from finishing games, winning, and first-time feats.
- Rewards alternate: an augment card, then a theme part (board, card back, whole theme).
- A new player has the base cards, a few commons, one House Rule and the Classic theme.
- The track, points and rewards are one data file. A test checks every card and theme can be reached.
- Against the AI, all cards count. With a friend, a table can choose "all cards unlocked".
- Progress is kept on the device first. It moves to an account in step 8.

## Step 7: big table

One pack is enough: 8 players x 6 cards + the starter = 49.

- **Two cribs a round** with 6 to 8 players, one with 3 to 5. Everyone throws 2 into one pool. Each crib
  player draws 6 from it and keeps 4.
- **Who gets the cribs:** the lowest scores among the players who have had the fewest cribs so far.
- Of the two, the lower score counts their crib first, and gets the 2 points if a jack is cut.
- **First to 121 wins,** as in the two-player game.
- **Pegging.** Pairs, changed every round so that everyone meets. With an odd number, one group has three.
- **Few cards are left.** After the starter only 3 remain, so cards that draw use the unused throws.
- **Augments** in pegging act inside the pair. House Rules act on the whole table. Each card's file
  says which players it reaches.
- **The Turn is stronger here,** because the crib player chose all four cards and so knows the hidden one.
- **Counting** is shown all at once, with your own hand in detail. Eight in a row is too slow. The game
  still settles it in order, so there is one winner.
- **Screen.** Your pair fills the table. The other six are small score tags along the edge.

### What the simulation says

10,000 games for each row, 8 players, real pegging, equal players, no augments. An even share is 12.5%.

| Who gets the cribs | Wins by seat, luckiest and unluckiest | Rounds: 7 / 8 / 9 |
| --- | --- | --- |
| One crib a round, taking turns | 16.4% and 8.8% | 5% / 34% / 52% |
| Two cribs, taking turns round the table | 18.3% and 4.6% | 21% / 53% / 24% |
| Two cribs, order reversed every lap | 17.5% and 7.9% | 18% / 57% / 24% |
| **Two cribs, lowest scores first (chosen)** | **13.6% and 11.9%** | **6% / 70% / 23%** |

- Taking turns is unfair because the last pair gets its second crib in round 8, when most games end.
- With the chosen rule: 73% of winners had two cribs and 27% had one. The winner leads second place by
  9 points in a typical game, and by 10 or fewer in 57% of games. Last place typically has 87.
- Whoever is first to lead past 61 wins 40% of the time, so there is room to come back.
- A crib averages 7.8 points, a hand 8.2, pegging 3.1 a round.
- Finishing the round once someone reaches 121 was tried too, and is not needed.
- Fewer players, same rule, luckiest and unluckiest seat: 7 players 16.1% and 13.5% (even 14.3%), 6 players
  18.8% and 14.6% (16.7%), 5 players 20.8% and 19.2% (20%), 4 players 25.6% and 24.4% (25%), 3 players
  34.9% and 32.5% (33.3%).

Order: rules and AI seats first, then one person with seven AI players, then online. Online needs new
tables and Firebase rules, because a table now has exactly two seats. This replaces the unfinished
three- and four-player table in the old plan.

## Step 8: launch

The web game goes inside a real app with Capacitor. All its files are in the app. Checked Dec 27, 2026:

| Need | Tool | Cost |
| --- | --- | --- |
| iPhone and Android apps | Capacitor | Free |
| Purchases: cosmetics, "no ads" | RevenueCat, which has an official Capacitor kit | Free to $2,500 of sales a month, then 1% |
| Ads: banner, full screen, watch for a reward | AdMob, with a community Capacitor plugin, including the consent forms | Free |
| Accounts and progress | Firebase Authentication and Firestore, already in use | Free to 50,000 players a month, and 50,000 reads and 20,000 writes a day |

- **Apple's share** is 15% for small developers who enrol. Cosmetics must be sold through Apple's and
  Google's own purchase systems, with a "restore purchases" button.
- **Apple can refuse a wrapped website.** Ours must feel like a game: works offline, no browser look,
  vibration, saved progress. This is the main risk of this route, so submit a test version early.
- **iPhone builds need a Mac** with Apple's Xcode, or a paid cloud build. This is true for Unity too.
- **Google** asks new personal accounts for a closed test: 12 testers for 14 days in a row.
- **Database reads.** Done 2026-12-27. The stats page keeps what it has read on the phone and asks only for
  what is new: up to 300 records on a first visit, then two or three. It reads all afresh every two weeks.
- **Cheating.** Each phone now knows every card. That is fine for friends. Playing strangers needs a server
  that deals, which needs Firebase's pay-as-you-go plan. Purchases should be checked there too.
- **No newer Node is needed.** Capacitor 9 asks for version 24 and this computer has 22, but Capacitor 8 (8.7.2)
  runs on 22. Android Studio, its Java 21 and the Android tools are already here.
- This repo is public. Before the art grows, choose whether the art and the code should be private.
  Free GitHub Pages needs a public repo.

## Not checked yet

- The tests and the build were not run for this plan: the project's packages are not installed here.
- No test app has been built with Capacitor, and nothing has been sent to a store.
- The simulation numbers above come from a quick separate script with simple players. The game's own
  simulator must confirm them.
- Layout was seen in a desktop browser at phone size, not on a phone.
