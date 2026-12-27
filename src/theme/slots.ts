// What a theme is made of. A theme fills up to five slots: the table (the
// page, panels, buttons, type), the cards, the board, the effects and the
// sounds. Everything a slot can change is listed here, with what it is for;
// the stylesheet and the components use nothing else. So this file is the
// answer to "what does a theme have to supply?".
//
// A theme changes how things look and sound. It cannot change where things
// are, how big they are, or how long anything takes: none of that is listed.
//
// Besides its tokens, which a slot must supply in full, the cards and the board
// can be given pictures (`ART` below). Those are optional, one by one: a card
// with no picture is drawn the usual way.

export const SLOTS = ['table', 'cards', 'board', 'effects', 'sounds'] as const;
export type SlotId = typeof SLOTS[number];

export const SLOT_NAMES: Record<SlotId, string> = {
  table: 'Table', cards: 'Cards', board: 'Board', effects: 'Effects', sounds: 'Sounds',
};

/**
 * What kind of value a token holds.
 *  - color: a plain hex colour (#rgb or #rrggbb). The stylesheet can also use it at any opacity.
 *  - paint: any CSS fill: a colour, a gradient, an image, or layers of them. May refer to other tokens.
 *  - font: a CSS font-family list.
 *  - shape: the name of a board shape, a file in data/boards.
 *  - scheme: `light` or `dark`, for the browser's own controls and scrollbars.
 */
export type TokenKind = 'color' | 'paint' | 'font' | 'scheme' | 'shape';

export interface TokenSpec {
  kind: TokenKind;
  /** What the token is used for, for whoever writes a theme. */
  what: string;
}

const color = (what: string): TokenSpec => ({ kind: 'color', what });
const paint = (what: string): TokenSpec => ({ kind: 'paint', what });
const font = (what: string): TokenSpec => ({ kind: 'font', what });

/** The slots whose values become CSS custom properties, `--name` for a token called `name`. */
export const STYLE_SLOTS = ['table', 'cards', 'board'] as const;
export type StyleSlotId = typeof STYLE_SLOTS[number];

export const TOKENS: Record<StyleSlotId, Record<string, TokenSpec>> = {
  table: {
    scheme: { kind: 'scheme', what: 'Whether the look is light or dark, for the browser\'s own controls.' },
    ground: color('The page behind everything, and the colour past the edge of the table.'),
    'browser-bar': color('The colour a phone gives its status bar round the game.'),
    backdrop: paint('The table during a game.'),
    'backdrop-home': paint('The title screen, lobby, practice and stats pages.'),
    panel: color('The flat colour of a side panel.'),
    'panel-fill': paint('The surface of a pop-up.'),
    'panel-line': paint('The border of pop-ups, buttons and boxes.'),
    text: color('Ordinary text.'),
    muted: color('Quieter text: labels, hints, small print.'),
    bright: color('The strongest text and outlines: scores, focus rings, text on coloured buttons.'),
    shade: color('What darkens: shadows and the dim boxes that sit on the table. Used at many strengths.'),
    light: color('What lightens: hairlines and faint fills on dark surfaces. Used at many strengths.'),
    scrim: color('The veil over the table while a pop-up is open.'),
    accent: color('The highlight colour: selected cards, headings in panels, links, totals.'),
    'accent-deep': color('A darker accent, for an outline on an accent shape.'),
    'on-accent': color('Text on an accent fill.'),
    'primary-fill': paint('The main button.'),
    'primary-line': color('The main button\'s border.'),
    'ring-marker': color('The marker on the count ring.'),
    'ring-hit': color('The count ring when the count lands on 15 or 31.'),
    'ring-glow': color('The glow round the ring when it lands.'),
    you: color('This player\'s colour: their peg, their dot, their crib label. Must stay distinct from `opp`.'),
    opp: color('The opponent\'s colour. Must stay distinct from `you`.'),
    danger: color('A destructive button, and a wrong answer.'),
    'danger-line': color('The border of a wrong answer.'),
    warn: color('A warning: an error message, time running low, the player\'s worse choice.'),
    'warn-strong': color('The last seconds of a countdown.'),
    'on-warn': color('Text on a warning fill.'),
    good: color('The best choice in practice.'),
    'good-deep': color('A right answer.'),
    'good-line': color('The border of a right answer.'),
    'on-good': color('Text on a good fill.'),
    aug: color('The augment colour: tags, glows, call-outs about augments.'),
    'on-aug': color('Text on an augment-coloured fill.'),
    'aug-fill': paint('An augment that can be played now, and the strip that announces one.'),
    'aug-chip-fill': paint('A held augment that cannot be played yet.'),
    'aug-card-fill': paint('The pop-up that explains an augment.'),
    'aug-dock-fill': paint('The bar that asks whether to play an augment.'),
    'aug-text': color('Text on a held augment.'),
    'aug-soft': color('Small print on a playable augment.'),
    'aug-muted': color('The hint in the augment bar.'),
    'aug-card-text': color('Text in the augment pop-up.'),
    'font-body': font('Ordinary text.'),
    'font-display': font('Headings, scores and totals.'),
  },
  cards: {
    card: color('The card\'s paper: the rim round a face-down card, and the plate behind the rank and suit on a picture.'),
    'card-face': paint('The front of a card.'),
    'card-back': paint('The back of a card.'),
    'card-edge': paint('A line round every card, on top of its picture: one colour, or `transparent` for none. Dark cards need one to stand out from a dark table.'),
    ink: color('Spades and clubs.'),
    red: color('Hearts and diamonds. Must stay distinct from `ink`.'),
    'deck-edge': color('The edge of the pack, nearest card.'),
    'deck-edge-deep': color('The edge of the pack, further down.'),
    'font-card': font('Ranks and suits.'),
  },
  board: {
    'board-shape': { kind: 'shape', what: 'What shape the board is cut to: a file in data/boards, such as `plank`.' },
    'board-wood-1': color('The board, top left.'),
    'board-wood-2': color('The board, middle.'),
    'board-wood-3': color('The board, bottom right.'),
    'board-trim-1': color('The board\'s rim, top.'),
    'board-trim-2': color('The board\'s rim, bottom.'),
    'board-street': color('The darker strip each row of holes sits in.'),
    'board-hole': color('A peg hole.'),
    'board-hole-line': color('The faint ring round a hole.'),
    'board-line': color('The skunk lines and the finish hole.'),
    'peg-line': color('The outline of a peg.'),
  },
};

/** The cards, named as the game names them: a rank then a suit, such as `10S` or `KH`. */
export const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
export const CARD_SUITS = ['S', 'H', 'D', 'C'] as const;
export type CardSuit = typeof CARD_SUITS[number];
const SUIT_WORDS: Record<CardSuit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };

/**
 * The pictures a theme may supply. Each is one image file of the theme's own,
 * written `themes/<theme>/<file>`, or `none` to drop one the theme it extends
 * has. None is required.
 *
 * A card's picture covers its whole face; the rank and suit are still drawn by
 * the game, on a plate in the top left corner, so a hand stays readable at any
 * size. `face-K` is used for all four kings unless `face-KS` and so on are given.
 * A suit's picture is used as a stencil: only its shape counts, and it is
 * filled with `ink` or `red`. The board's picture replaces the wood; the holes,
 * lines and pegs are drawn over it.
 */
export const ART: Record<StyleSlotId, Record<string, { what: string }>> = {
  table: {},
  cards: {
    ...Object.fromEntries(CARD_SUITS.map((suit) => [`suit-${suit}`, { what: `The shape of the ${SUIT_WORDS[suit]} symbol.` }])),
    ...Object.fromEntries(CARD_RANKS.map((rank) => [`face-${rank}`, { what: `The face of every ${rank}, whatever its suit.` }])),
    ...Object.fromEntries(CARD_RANKS.flatMap((rank) => CARD_SUITS.map((suit) => [
      `face-${rank}${suit}`, { what: `The face of the ${rank} of ${SUIT_WORDS[suit]}.` },
    ]))),
  },
  board: {
    'board-art': { what: 'The surface of the board, in place of the wood.' },
  },
};

/**
 * Pictures named for things this file does not list. An augment's picture is
 * `augment-` and the augment's id, such as `augment-recut`: a square picture,
 * shown small beside the augment's name and larger on its card. The augments
 * are data (data/augments), so which ids exist is checked by the tests and by
 * `npm run theme:art`, not here.
 */
export const ART_PREFIXES: Record<StyleSlotId, Record<string, { what: string }>> = {
  table: {},
  cards: { 'augment-': { what: 'The picture on an augment\'s card, by the augment\'s id.' } },
  board: {},
};

/** True if `name` is a picture the slot can be given. */
export function isArt(slot: StyleSlotId, name: string): boolean {
  if (name in ART[slot]) return true;
  return Object.keys(ART_PREFIXES[slot]).some((prefix) => name.startsWith(prefix) && /^[a-z0-9][a-z0-9-]{0,39}$/.test(name.slice(prefix.length)));
}

/** The kinds of image file a picture may be. */
export const ART_FILES = ['webp', 'png', 'jpg', 'jpeg', 'svg', 'avif'] as const;

/**
 * The effects a theme can restyle, and the styles that exist for each. A style
 * is the name of a set of keyframes in the stylesheet; to add one, write the
 * keyframes and list the name here (for `drift`, a kind in src/ui/components/Drift.tsx). How long each effect lasts is not the
 * theme's to change, because the game's pacing waits on it.
 */
export const EFFECTS: Record<string, { what: string; styles: readonly string[] }> = {
  hint: { what: 'A played card your hand could score with.', styles: ['wiggle'] },
  bump: { what: 'A number that has just changed.', styles: ['bump'] },
  callout: { what: 'The line that calls out a score, a go or a draw.', styles: ['say'] },
  arrive: { what: 'An augment arriving in a hand or coming into force.', styles: ['chip-in'] },
  ready: { what: 'An augment that can be played now.', styles: ['glow'] },
  played: { what: 'The strip that announces a played augment.', styles: ['played'] },
  reveal: { what: 'The starter being turned up.', styles: ['pop'] },
  drift: {
    what: 'What moves over the table, behind the cards. `none` for nothing.',
    styles: ['none', 'smoke', 'mist', 'motes', 'sand', 'embers', 'quanta', 'petals', 'leaves', 'film', 'stars', 'rain'],
  },
};

/** The effects done in the stylesheet, each with a token of its own. `drift` is drawn by script instead. */
export const STYLE_EFFECTS = Object.keys(EFFECTS).filter((effect) => effect !== 'drift');

/** The moments that make a sound. */
export const SOUND_EVENTS = ['card', 'deal', 'go', 'window', 'augment', 'score', 'win', 'right', 'wrong', 'lose'] as const;
export type SoundEvent = typeof SOUND_EVENTS[number];

export const SOUND_EVENT_NAMES: Record<SoundEvent, string> = {
  card: 'A card is played, thrown or turned up.',
  deal: 'The hands are dealt.',
  go: 'A player says go.',
  window: 'The game is waiting for your decision on an augment.',
  augment: 'An augment is played.',
  score: 'Points are scored. More points, more notes.',
  win: 'You win.',
  right: 'A right answer in practice.',
  wrong: 'A wrong answer in practice.',
  lose: 'You lose.',
};

export const WAVES = ['sine', 'triangle', 'square', 'sawtooth'] as const;
export type Wave = typeof WAVES[number];

/** A sound made of plain tones, one after another. */
export interface SoundRecipe {
  wave: Wave;
  /** The pitch of each tone, in hertz. */
  notes: number[];
  /** Seconds from the start of one tone to the start of the next. */
  gap: number;
  /** How long each tone rings, in seconds. */
  length: number;
  /** Loudness, from 0 to 0.3. */
  volume: number;
  /** For the score: one more note is played for every this many points. Left out, every note plays. */
  every?: number;
}

export const SOUND_LIMITS = { notes: 12, hertz: [40, 8000], gap: 1, length: [0.01, 2], volume: 0.3, every: 29 } as const;

/**
 * A sound kept as a recording instead: one audio file of the theme's own,
 * written `themes/<theme>/<file>`. Keep it short, since the game does not wait
 * for a sound to finish.
 */
export interface SoundFile {
  file: string;
  /** Loudness, from 0 to 1. Left out, 1: the recording as it is. */
  volume?: number;
}

/** What a theme may give for a sound: tones to play, or a recording. */
export type Sound = SoundRecipe | SoundFile;

export const isSoundFile = (sound: Sound): sound is SoundFile => 'file' in sound;

/** The kinds of audio file a sound may be. */
export const SOUND_FILES = ['mp3', 'ogg', 'wav', 'm4a'] as const;

/**
 * A typeface a theme brings with it: one font file of the theme's own, and the
 * name its font tokens (`font-body`, `font-display`, `font-card`) call it by.
 * A theme lists these under `fonts`, beside its slots. The file is fetched
 * only if something on screen uses the name.
 */
export interface ThemeFont {
  /** Such as `Orbitron`. Letters, digits, spaces and hyphens. */
  family: string;
  /** Written `themes/<theme>/<file>`. */
  file: string;
  /** The weight the file holds, such as `700`, or a range for a variable font, such as `400 900`. Left out, `400`. */
  weight?: string;
  /** Left out, `normal`. */
  style?: 'normal' | 'italic';
}

/** The kinds of font file a typeface may be. */
export const FONT_FILES = ['woff2', 'woff', 'ttf', 'otf'] as const;
/** The most font files one theme may bring. */
export const FONT_LIMIT = 8;
