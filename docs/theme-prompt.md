# Prompt for making a theme with an image-and-text model

Fill in the bracketed lines of the brief and paste everything inside the block below.
The model answers in two steps: first the theme file as text, then the pictures one at a time. Save what it makes into one folder, named as the prompt says, and run
`npm run theme:art -- <theme-id> <folder>` (see the README, "Themes").

`tests/theme.test.ts` checks that every key a theme must supply is named here.

````text
You are designing a visual theme for Cribpocalypse, a cribbage card game
played in a web browser, mostly on phones. Work in the two steps described
under STEP 1 and STEP 2. Produce only what those steps list.

THEME BRIEF
- Theme id (lower-case, hyphens): [e.g. neon-wasteland]
- Theme name (max 40 characters): [e.g. Neon Wasteland]
- Look and mood: [setting, materials, palette, what to avoid]
- Court cards: [3 pictures: one jack, one queen, one king, each used for all
  four suits | 12 pictures: one for every jack, queen and king]
- Aces: [no pictures | 1 picture used for all four | 4 pictures]
- Suit symbols: [the standard ones | 4 shapes of your own]
- Power-up pictures: [none | all 33]

HOW THE GAME USES A THEME
The layout is fixed. A theme supplies colours, fills, fonts and pictures.
Screens are dark with light text; keep "scheme" as "dark".
- Cards. The game draws every card's paper, and its rank and suit in the top
  left corner. A card with no picture also gets one large suit symbol in the
  middle. A card with a picture shows the picture over its whole face, with
  the rank and suit on a small plate in the top left corner.
- Suit symbols. The standard ones, or four shapes you supply. Either way
  the game fills them with the "ink" colour (spades, clubs) or the "red"
  colour (hearts, diamonds).
- Power-ups. Special cards a player holds and plays to bend the rules. Each
  is shown as a small coloured chip with its name, and as a larger card when
  it is opened. A power-up with a picture shows it as a small square beside
  the name and a larger square on the card.
- Scoring board. It stands upright on the right of the table, and can be cut
  to an unusual shape. You supply a picture of its surface; the game cuts it
  to the shape and draws the peg holes, lines and pegs on top.

=====================================================================
STEP 1. Reply with exactly these three things, in this order, as text.
=====================================================================

1A. STYLE: one paragraph, at most 80 words, fixing the art style for every
picture: medium, line quality, lighting, and the five or six main colours as
hex codes. You will use it unchanged for every picture in step 2, so that
the pictures match each other.

1B. THEME FILE: one JSON code block, valid JSON, no comments, in exactly
this shape. Every key listed below must be present with a value. Add no
other keys.

{
  "id": "<theme id>",
  "name": "<theme name>",
  "extends": "classic",
  "table": { ...all 45 table keys... },
  "cards": { ...all 9 cards keys... },
  "board": { ...all 11 board keys... },
  "effects": {},
  "sounds": {}
}

VALUE KINDS
- color: ALWAYS exactly 7 characters: "#" and six lower-case hex digits,
  such as "#1a2b3c". Never 8 digits, never transparent, no names, no rgb().
  Where a colour is shown faint, the game applies the transparency itself;
  you give the solid colour.
- fill: one CSS background value, max 600 characters: a hex colour, a
  gradient, or a picture written exactly url(themes/<theme id>/<file>) with
  no quotes, optionally followed by " center / cover". Layers separated by
  commas are allowed, e.g. a dark gradient over a picture to keep text
  readable. No semicolons or braces.
- font: a CSS font-family list using only fonts already installed on phones
  and computers, ending in a generic family, e.g.
  "'Trebuchet MS', 'Segoe UI', sans-serif". No web fonts.

TABLE KEYS (45)
scheme: always "dark"
ground (color): page colour behind everything and past the table's edge
browser-bar (color): phone status-bar colour round the game
backdrop (fill): the table during a game; use table.png
backdrop-home (fill): title screen, lobby, practice, stats; use home.png
panel (color): flat colour of a side panel
panel-fill (fill): surface of a pop-up
panel-line (fill): border of pop-ups, buttons and boxes. This is the ONE
  key that may be a semi-transparent colour, written as 8-digit hex such as
  "#e0b85c59"
text (color): ordinary text
muted (color): quieter text: labels, hints, small print
bright (color): strongest text and outlines: scores, focus rings, text on
  coloured buttons
shade (color): what darkens: shadows and dim boxes on the table. Solid
  black or near-black; the game shows it at 25-60% strength
light (color): what lightens: hairlines and faint fills on dark surfaces.
  Solid white or near-white; the game shows it at 6-70% strength
scrim (color): veil over the table while a pop-up is open. Solid and very
  dark; the game makes it see-through
accent (color): highlight colour: selected cards, headings, links, totals
accent-deep (color): darker accent, for an outline on an accent shape
on-accent (color): text on an accent fill
primary-fill (fill): the main button
primary-line (color): the main button's border
ring-marker (color): marker on the count ring; a pale accent
ring-hit (color): the count ring when the count lands on 15 or 31
ring-glow (color): glow round the ring when it lands; solid, the game
  fades it
you (color): this player's colour: peg, dot, crib label. Not the accent
opp (color): the opponent's colour. Not the danger or warn colour
danger (color): destructive button, wrong answer
danger-line (color): border of a wrong answer
warn (color): warning text, time running low
warn-strong (color): last seconds of a countdown
on-warn (color): text on a warning fill
good (color): the best choice in practice
good-deep (color): a right answer (button background)
good-line (color): border of a right answer
on-good (color): text on a good fill
aug (color): the "augment" (power-up card) colour: tags, glows, call-outs
on-aug (color): text on an aug-coloured fill
aug-fill (fill): a power-up that can be played now; bright text sits on it
aug-chip-fill (fill): a held power-up that cannot be played yet; darker
aug-card-fill (fill): the pop-up that explains a power-up
aug-dock-fill (fill): the bar that asks whether to play a power-up
aug-text (color): text on a held power-up
aug-soft (color): small print on a playable power-up
aug-muted (color): hint text in the power-up bar
aug-card-text (color): text in the power-up pop-up
font-body (font): ordinary text
font-display (font): headings, scores and totals

CARDS KEYS (9)
card (color): the card's paper: the rim round a face-down card, and the
  plate behind the rank and suit on a card that has a picture. Light.
card-face (fill): front of a card that has no picture; light, plain, no
  picture file
card-back (fill): back of a card; use card-back.png
card-edge (fill): a line round every card, or `transparent` for none; dark cards need a light one
ink (color): spades and clubs
red (color): hearts and diamonds
deck-edge (color): edge of the pack, nearest card
deck-edge-deep (color): edge of the pack, further down
font-card (font): ranks and suits

BOARD KEYS (11)
board-shape (name): the shape the board is cut to. Write "plank"; the game's
  makers draw special shapes themselves
board-wood-1, board-wood-2, board-wood-3 (color): the board's surface while
  its picture loads: three colours taken from board-art.png, lightest first
board-trim-1, board-trim-2 (color): the board's rim, top and bottom
board-street (color): darker strip each row of holes sits in; solid, the
  game shows it at 22% strength
board-hole (color): a peg hole; clearly darker than board-art.png
board-hole-line (color): faint ring round a hole; solid, shown at 25%
board-line (color): skunk lines and the finish hole; usually the accent
peg-line (color): outline of a peg; solid, usually white or black

The card-face pictures, any suit shapes and board-art.png are NOT written in
the JSON. They are matched to the game by their file names.

RULES THE COLOURS MUST MEET (the game measures these and refuses a theme
that falls short; where a fill is a gradient, every colour in it must pass)
- text and bright, each on panel, on panel-fill and on ground: at least 7:1.
- muted, accent, aug, warn, you and opp, each on panel, on panel-fill and on
  ground: at least 4.5:1.
- on-accent on accent and on primary-fill; on-warn on warn; on-good on good;
  on-aug on aug: at least 4.5:1.
- bright on danger, on good-deep, on aug-fill and on aug-dock-fill: at least
  4.5:1. aug-soft on aug-fill: at least 4.5:1.
- accent on aug-fill and on aug-dock-fill; warn-strong on aug-dock-fill: at
  least 3:1.
- aug-text on aug-chip-fill; aug on aug-card-fill; aug-muted on
  aug-dock-fill: at least 4.5:1. aug-card-text on aug-card-fill: at least 7:1.
- ink on card and on card-face: at least 7:1. red on card and on card-face:
  at least 4.5:1. ink and red clearly different in both hue and lightness.
- you and opp: clearly different in hue AND lightness (must be told apart by
  colour-blind players), and each at least 3:1 on all three board-wood colours.
- board-line at least 3:1 on all three board-wood colours; board-hole visibly
  different from them (at least 1.3:1).
- A fill that carries text (panel-fill, primary-fill, the four aug fills,
  card-face) must contain at least one plain 7-character hex colour.
- accent, aug, warn, good and danger must be five visibly different colours.

1C. PICTURE LIST and CONTRAST CHECK: a numbered list of every picture you
will make in step 2 (file name, and one line on what it will show; each
line must obey that picture's rules below), then the contrast ratio you
calculated for each pair named in the rules above.

=====================================================================
STEP 2. Pictures. After step 1, stop and wait.
=====================================================================
Each time I reply "next", make the next picture on your list: one picture
per reply, and say its file name. If I name a file, make that one again.

RULES FOR EVERY PICTURE (suit shapes excepted: see their own entry)
- Use the STYLE paragraph from 1A, unchanged.
- No text, letters, numbers, card ranks, suit symbols, logos, signatures or
  watermarks anywhere.
- The picture fills the whole image, edge to edge: no border, frame, card
  outline, rounded corners, drop shadow or margin. No transparency.
- Exact pixel sizes do not matter: every picture is cropped to its shape
  from the middle and shrunk afterwards. Proportions and where the subject
  sits do matter.

THE PICTURES
1. table.png: square (1:1), at least 1024x1024. The bare surface of a table
   top, seen flat from directly above, with NOTHING on it: no cards, chips,
   board, glasses or any other object, and no frame or border. The game
   lays its own cards, board and white text over every part of it, so it
   must be dark and quiet everywhere: one material in two or three close
   dark tones, a faint pattern or grain at most, nothing lighter than a
   mid-dark tone, no bright or metallic areas. Tall phones show only its
   middle column and wide windows only its middle band, so keep it even: no
   focal point, nothing that matters near any edge.
2. home.png: square (1:1), at least 1024x1024. Title-screen background. May
   be more atmospheric than table.png, but a title, settings and buttons sit
   down the middle, so keep the middle dark and calm and put any interest
   towards the corners. Shown the same way as table.png.
3. card-back.png: portrait, 5:7 (or 3:4 if 5:7 is not offered), at least
   720 pixels wide. One pattern or emblem filling the whole image. It looks
   the same turned upside down. It is shown as small as 34 pixels wide, so
   use bold, simple shapes, not fine detail.
4. board-art.png: the widest landscape shape offered (21:9, otherwise 16:9),
   at least 1536 pixels wide. The surface material of a long, narrow scoring
   board, seen flat from directly above: for example wood, metal, stone,
   leather, circuit board. Only a band across the middle, about half the
   height, is shown, so the material must be the same from top to bottom,
   with any grain running left to right. Mid-dark and low contrast: small
   dark peg holes and two bright coloured peg trails are drawn on top and
   must stand out. It is ONLY the bare material, like a close-up photograph
   of a tabletop: no holes, pegs, tracks, rails, stripes, inlaid lines,
   ornaments, numbers, rim or edge of the board. The game draws all of
   those; anything like them in the picture will clash with what it draws.
5. Court cards. Portrait, 5:7 (or 3:4), at least 720 pixels wide.
   File names: face-J.png, face-Q.png, face-K.png if one picture serves all
   four suits; or face-JS.png, face-JH.png, face-JD.png, face-JC.png and the
   same for Q and K (S spades, H hearts, D diamonds, C clubs).
   - One figure or emblem for the jack, queen or king, in the theme's world.
     A single upright picture: not mirrored top to bottom like a real court card.
   - Background: the card's paper, that is the "card" colour from the JSON or
     a light tint of it, plain or with a faint pattern. The number cards are
     drawn on that paper, and the court cards must look like the same pack.
   - The game covers the top left corner, 40% of the width by 40% of the
     height, with the rank and suit. Leave that corner as plain background:
     do not draw a box, label or blank panel there, and keep the face and
     anything else that matters out of it.
   - In a hand, the next card overlaps the right-hand fifth of this one.
     Put the subject in the middle of the width, in the lower two thirds.
   - It is shown between 34 and 92 pixels wide. Use a strong silhouette and
     a few large shapes; fine detail is lost.
   - The three ranks must be told apart at a glance by silhouette, not by
     small details.
   - A picture shared by all four suits must not favour a suit: no suit
     symbols and no red-versus-black colouring. With 12 pictures, hearts and
     diamonds may lean towards the "red" colour and spades and clubs
     towards "ink".
6. Aces, only if the brief asks for them: the same shape and rules as court
   cards. File names face-A.png, or face-AS.png, face-AH.png, face-AD.png,
   face-AC.png. A single bold emblem.
7. Suit shapes, only if the brief asks for them: suit-S.png (spade),
   suit-H.png (heart), suit-D.png (diamond), suit-C.png (club). These do NOT
   use the STYLE paragraph. Each is square, at least 512x512: one symbol in
   solid pure black, centred on a plain pure white background, filling
   about 80% of the image. Completely flat: no shading, gradient, texture,
   outline-only drawing, highlight or shadow, and nothing else in the image.
   Only the silhouette is used; the game colours it. You may shape them to
   suit the theme (sharper, rounder, heavier), but each must read as its
   suit at 10 pixels wide: the club has three round lobes and a stem, the
   spade is one pointed leaf with a stem, and no two may be confused.
8. panel.png, optional: square, at least 512x512. A very subtle dark texture
   for pop-up surfaces that ordinary text stays readable on. If you make it,
   use it in panel-fill in the JSON; otherwise make panel-fill a gradient.

9. Power-up pictures, only if the brief asks for them: 33 pictures, one for
   each power-up, named as below. Each is square (1:1), at least 512x512.
   - One bold emblem or object, centred, filling about 70% of the image, on
     a plain dark background in the tones of aug-card-fill from the JSON.
   - It is shown as small as 30 pixels wide, and never larger than 132: a
     strong silhouette and two or three colours, no fine detail, no scene.
   - The 33 must be told apart at a glance: a different silhouette for each.
   - The subjects below are suggestions. Keep the idea, and draw it in the
     theme's world.
   augment-aces-high-or-low.png (aces count as 1 or 11): a seesaw with a small
     ball at one end and a large one at the other.
   augment-all-reds.png (a hand of red cards pays): a red rose in full bloom.
   augment-bad-neighbour.png (the opponent's crib scores less):
     a hand reaching over a garden fence to pick an
     apple.
   augment-captain.png (the crib changes hands): a captain's hat.
   augment-courtesy-flush.png (three cards of a suit in a row pay): a hand
     raising a top hat.
   augment-crib-note.png (your crib scores more):
     a small folded note with a wax seal.
   augment-double-down.png (your pegging points are doubled): two pegs
     side by side, one behind the other.
   augment-double-tap.png (the next card scores double): one blank card
     with two ripples spreading from where it was tapped.
   augment-double-trouble.png (everyone's pegging points are doubled): two
     crossed lightning bolts.
   augment-face-value.png (a face card cut as the starter pays):
     a round coin with a plain face in
     profile.
   augment-finders-keepers.png (keep a card back from the crib): a magpie
     holding something shiny.
   augment-flush-with-points.png (flushes pay more): a fan of five blank
     cards, all one colour.
   augment-her-ears.png (a queen that matches the starter pays): a pair of
     large drop earrings.
   augment-keen-interest.png (keep all three cards next round):
     a magnifying glass.
   augment-last-word.png (your next go pays more):
     an old bell on a counter.
   augment-low-ball.png (a low card cut as the starter pays):
     a ball rolling along the ground.
   augment-lucky-fifteen.png (your next fifteen pays more):
     a horseshoe.
   augment-matching-socks.png (your next pair pays more):
     two striped socks on a line.
   augment-mitosis.png (a second starter card is cut): a cell dividing
     into two.
   augment-photo-finish.png (rounds are counted out before anyone wins):
     a chequered flag caught in a camera flash.
   augment-rainy-day.png (a poor hand scores more):
     an open umbrella.
   augment-recut.png (a new starter card is cut): a pack of cards cut in
     two, the top half lifted.
   augment-second-thoughts.png (swap a card for the top of the pack):
     two curved arrows round
     one blank card.
   augment-shoot-the-moon.png (a worthless hand pays): an arrow flying at
     a crescent moon.
   augment-skip-the-line.png (play two cards in a row): a figure leaping
     over a rope barrier.
   augment-small-change.png (one point now):
     three small coins in a stack.
   augment-sneak-peek.png (see a card in the other hand):
     an eye at a keyhole.
   augment-stepping-stones.png (your next run pays more):
     three flat stones across a stream.
   augment-sticky-fingers.png (take a card from the opponent): a hand
     pinching one card out of a fan.
   augment-suit-up.png (one card of each suit pays): a jacket and tie.
   augment-the-burner.png (swap the three cards on offer):
     three blank cards on fire.
   augment-the-turn.png (swap the hidden card of the crib): one card caught
     half way through turning over.
   augment-twinsies.png (cards that match the starter pay): two identical
     cherries on one stem.

Do not make pictures for the number cards: the game draws those.

Do not output anything beyond what steps 1 and 2 list: no explanation, no
alternatives, no code other than the JSON block.
````
