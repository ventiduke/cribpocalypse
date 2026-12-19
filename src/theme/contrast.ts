// Whether a theme can be read. A theme chooses colours freely, so nothing
// stops it putting dark text on a dark button; this file measures the pairs
// the stylesheet actually puts together and says which fall short. The tests
// run it over every theme in data/themes, and `npm run theme:art` prints it.
//
// It reads colours, not pictures: where a fill is a picture, give it a plain
// colour underneath (`url(...) center / cover, #1a1030`) and that is measured.

import { Theme } from './types';

type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** How bright a colour is, from 0 (black) to 1 (white), as WCAG measures it. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio of two colours: 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** How a colour looks to someone who cannot tell red from green, by the two common kinds (Machado 2009). */
const SIGHT: Record<string, number[][]> = {
  'most people': [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  'red-weak sight': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  'green-weak sight': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
};

function oklab(lin: Rgb): Rgb {
  const [r, g, b] = lin;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How far apart two colours look, for each kind of sight: about 2 is just noticeable, 100 is black to white. */
export function difference(a: string, b: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [sight, matrix] of Object.entries(SIGHT)) {
    const seen = (hex: string) => {
      const lin = rgb(hex).map(linear);
      return oklab(matrix.map((row) => Math.min(1, Math.max(0, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]))) as Rgb);
    };
    const [x, y] = [seen(a), seen(b)];
    out[sight] = 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  }
  return out;
}

const SOLID = /#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})(?![0-9a-fA-F])/g;
const TOKEN = /var\(\s*--([a-z0-9-]+)\s*\)/g;

/**
 * The plain colours in a fill: every solid hex colour written in it, and every
 * colour token it refers to. See-through colours and pictures are passed over.
 */
export function colorsIn(fill: string, tokens: Record<string, string> = {}): string[] {
  const found = [...fill.matchAll(SOLID)].map((m) => `#${m[1]}`);
  for (const match of fill.matchAll(TOKEN)) {
    const value = tokens[match[1]];
    if (value && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) found.push(value);
  }
  return [...new Set(found.map((c) => c.toLowerCase()))];
}

type Slot = 'table' | 'cards' | 'board';

interface Pair {
  /** The colour drawn: a token. */
  mark: string;
  /** What it is drawn on: tokens, colours or fills. Every plain colour in them is measured. */
  on: string[];
  needs: number;
  /** What the pair is, for whoever has to fix it. */
  what: string;
}

// The bars. 4.5 is WCAG's for ordinary text and 3 its bar for large text and
// shapes; ordinary reading text is held to 7 because a card table is played at
// arm's length on a phone. A peg hole only has to be findable.
const TEXT = 7;
const SMALL = 4.5;
const SHAPE = 3;
const HOLE = 1.3;
/** How far apart two colours that mean different things must look (see `difference`). */
const APART = { 'most people': 15, 'red-weak sight': 8, 'green-weak sight': 8 } as const;

const SURFACES = ['panel', 'panel-fill', 'ground'];

/** The colours each slot puts together, within itself. */
const PAIRS: Record<Slot, Pair[]> = {
  table: [
    { mark: 'text', on: SURFACES, needs: TEXT, what: 'ordinary text' },
    { mark: 'bright', on: SURFACES, needs: TEXT, what: 'scores and the strongest text' },
    { mark: 'muted', on: SURFACES, needs: SMALL, what: 'labels and small print' },
    { mark: 'accent', on: SURFACES, needs: SMALL, what: 'links, headings and totals' },
    { mark: 'aug', on: SURFACES, needs: SMALL, what: 'call-outs about augments' },
    { mark: 'warn', on: SURFACES, needs: SMALL, what: 'error messages' },
    { mark: 'you', on: SURFACES, needs: SMALL, what: 'your crib label' },
    { mark: 'opp', on: SURFACES, needs: SMALL, what: 'the opponent\'s crib label' },
    { mark: 'on-accent', on: ['accent', 'primary-fill'], needs: SMALL, what: 'text on the main button and on selected options' },
    { mark: 'on-warn', on: ['warn'], needs: SMALL, what: 'text on a warning tag' },
    { mark: 'on-good', on: ['good'], needs: SMALL, what: 'text on a best-choice tag' },
    { mark: 'on-aug', on: ['aug'], needs: SMALL, what: 'text on an augment tag' },
    { mark: 'bright', on: ['danger', 'good-deep', 'aug-fill', 'aug-dock-fill'], needs: SMALL, what: 'text on coloured buttons and playable augments' },
    { mark: 'aug-soft', on: ['aug-fill'], needs: SMALL, what: 'small print on a playable augment' },
    { mark: 'accent', on: ['aug-fill', 'aug-dock-fill'], needs: SHAPE, what: 'the timer and tags in the augment bar' },
    { mark: 'warn-strong', on: ['aug-dock-fill'], needs: SHAPE, what: 'the last seconds of the augment countdown' },
    { mark: 'aug-text', on: ['aug-chip-fill'], needs: SMALL, what: 'text on a held augment' },
    { mark: 'aug-card-text', on: ['aug-card-fill'], needs: TEXT, what: 'the text that explains an augment' },
    { mark: 'aug', on: ['aug-card-fill'], needs: SMALL, what: 'the labels in the augment pop-up' },
    { mark: 'aug-muted', on: ['aug-dock-fill'], needs: SMALL, what: 'the hint in the augment bar' },
  ],
  cards: [
    { mark: 'ink', on: ['card', 'card-face'], needs: TEXT, what: 'spades and clubs on a card' },
    { mark: 'red', on: ['card', 'card-face'], needs: SMALL, what: 'hearts and diamonds on a card' },
  ],
  board: [
    { mark: 'board-line', on: ['board-wood-1', 'board-wood-2', 'board-wood-3'], needs: SHAPE, what: 'the skunk lines' },
    { mark: 'board-hole', on: ['board-wood-1', 'board-wood-2', 'board-wood-3'], needs: HOLE, what: 'the peg holes' },
  ],
};

/** Colours that mean different things, and so must look different. */
const DISTINCT: Record<Slot, [string, string, string][]> = {
  table: [['you', 'opp', 'the two players\' colours']],
  cards: [['ink', 'red', 'the black suits and the red suits']],
  board: [],
};

/** What a whole theme puts together across slots: its pegs on its own board. */
const ACROSS: Pair[] = [
  { mark: 'you', on: ['board-wood-1', 'board-wood-2', 'board-wood-3'], needs: SHAPE, what: 'your peg on the board' },
  { mark: 'opp', on: ['board-wood-1', 'board-wood-2', 'board-wood-3'], needs: SHAPE, what: 'the opponent\'s peg on the board' },
];

export interface ContrastLine {
  /** Such as `on-accent on primary-fill (#219cb0)`. */
  pair: string;
  what: string;
  /** What was measured, and what it has to reach. */
  got: number;
  needs: number;
  ok: boolean;
}

function measure(pairs: Pair[], tokens: Record<string, string>, lines: ContrastLine[], unread: string[]): void {
  for (const { mark, on, needs, what } of pairs) {
    const ink = tokens[mark];
    if (!ink) continue;
    for (const name of on) {
      const fill = tokens[name];
      if (fill === undefined) continue;
      const colors = colorsIn(fill, tokens);
      if (!colors.length) { unread.push(name); continue; }
      // One line for each fill: its worst colour is the one that decides.
      const worst = colors.map((c) => ({ c, r: contrast(ink, c) })).sort((a, b) => a.r - b.r)[0];
      lines.push({
        pair: colors.length > 1 || fill !== worst.c ? `${mark} on ${name} (${worst.c})` : `${mark} on ${name}`,
        what, got: worst.r, needs, ok: worst.r >= needs,
      });
    }
  }
}

/**
 * Every pair measured for a theme, passes and failures alike. A theme that
 * fills only some slots is measured for those; the pegs on the board are
 * measured only for a theme that supplies both.
 */
export function contrastReport(theme: Theme): { lines: ContrastLine[]; problems: string[] } {
  const lines: ContrastLine[] = [];
  const unread: string[] = [];
  const problems: string[] = [];
  for (const slot of ['table', 'cards', 'board'] as const) {
    const tokens = theme[slot];
    if (!tokens) continue;
    measure(PAIRS[slot], tokens, lines, unread);
    for (const [a, b, what] of DISTINCT[slot]) {
      const apart = difference(tokens[a], tokens[b]);
      for (const [sight, least] of Object.entries(APART)) {
        if (apart[sight] < least) {
          problems.push(`${theme.id}: ${a} (${tokens[a]}) and ${b} (${tokens[b]}) look too alike to ${sight}: ${what} are ${apart[sight].toFixed(0)} apart and need ${least}`);
        }
      }
    }
  }
  if (theme.table && theme.board) measure(ACROSS, { ...theme.table, ...theme.board }, lines, unread);
  for (const line of lines) {
    if (!line.ok) problems.push(`${theme.id}: ${line.pair} is ${line.got.toFixed(1)} to 1 and needs ${line.needs}: ${line.what}`);
  }
  for (const name of new Set(unread)) {
    problems.push(`${theme.id}: ${name} has no plain colour to measure text against: put a hex colour under the picture or in the gradient`);
  }
  return { lines, problems };
}

/** What in a theme cannot be read well enough. Empty when all is well. */
export function contrastProblems(theme: Theme): string[] {
  return contrastReport(theme).problems;
}
