# Translating

Every word a player reads is in English in the code or the data, and in `data/text/<code>.json` in the
other languages. A test fails until every language has every piece.

The English follows `docs/writing.md`. Its first rule holds in every language: whole natural sentences, never clipped ones.

## When text is added or changed

1. In code, write it as `tr('Next round')`. With a gap: `tr('Drew {name}', { name })`. With a number that
   changes the words: `trn(n, '{n} card', '{n} cards')`. With something drawn inside: `trx(...)`. In a constant:
   `msg('...')`, shown with `trData(...)`. Write whole sentences: never build one from parts.
   If an English word has two meanings, add a note after a bar: `tr('Deck|the pack of cards on the table')`.
   Text in `data/` (augments, lessons, feats, theme and board names) is found by itself.
2. `npm run text` says what each language needs.
3. `npm run -s text -- todo fr` lists the missing ones. Translate them by the rules below into a file with a
   line for each: the tag, a tab, the text. `npm run text -- add fr <file>` puts them in.
4. Do this for every language in the same pull request. Claude does the translating.

A new language: add it to `LANGUAGES` in `src/text/index.ts`, then do steps 3 and 4. One that reads from right
to left (Arabic, Hebrew) also needs the layout turned round, which is not built.

## The game, for whoever translates

Cribpocalypse is a cribbage game for phones, with augment cards that bend the rules. Two players (up to eight
at a big table) race to 121 points. Each gets six cards and **throws** two to the **crib**, an extra hand that
counts for the **dealer**. The deck is **cut** and the card turned up is the **top card**, or starter, which counts
with every hand. The English says "top card". Each language keeps the one word it already has for it. In **pegging** the players take turns to play a card, adding to a shared **count** up to 31; a player who
cannot play says "**go**". Then hands and crib are counted: fifteens, pairs, runs, flushes, "his nobs" (the jack
of the top card's suit), "his heels" (a jack cut as the top card). Points move **pegs** on a wooden **board**. Losing
by far is a "**skunk**".

**Augments** are special cards from a player's own deck: played for an effect, some last the whole game
(**House Rules**). A **table** is also an online meeting place with a code, and a table of 3 to 8 players.

## Rules

- Plain, short, friendly words, as a good card game would say it to a 12 year old. Informal "you" (du, tú, tu, tu, você, ты).
- Use the words players of cribbage in that language use, if there are any. Otherwise pick one clear word for each
  term and keep to it everywhere. "Crib", "skunk" and "go" may stay as they are if that is what players say.
- Augment names, feats and themes are playful. Carry over the joke or the feel, not the words. Keep them short.
- What an augment does must be exact: numbers, when, whose, and how long.
- Buttons, labels, chips and headings must be about as short as the English: they sit in small boxes on a phone held sideways.
- Lesson text must fit three lines on a phone: no longer than about 1.2 times the English.
- Keep every gap, such as `{n}` or `{card}`, spelled the same. Move it where the grammar wants it. Names and cards
  in gaps cannot be bent, so write round them. Keep `·`, `‹`, `›`, `✦`, `×`, `…` and line-end marks.
- Cards are shown with their usual signs: A 2-10 J Q K, with ♠ ♥ ♦ ♣. Say jack, queen, king and ace in the language's own words.
- The note after a bar is for you. Leave it out. Never translate the game's name.
- Players are "they" where the language allows. Avoid words that say whether the player is a man or a woman.
- Where a tag ends in a form (`.one`, `.few`, `.many`, `.other`), write the text for numbers of that kind.
  Every form keeps `{n}`, except where the English for one leaves it out.
