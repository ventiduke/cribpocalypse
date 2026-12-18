// Cards and the deck. No randomness here: see rng.ts for shuffling.

export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Suit = (typeof SUITS)[number];

/** 1 = ace, 11 = jack, 12 = queen, 13 = king. */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export interface Card {
  /** Stable id such as "5H" or "10S"; unique within a deck. */
  readonly id: string;
  readonly rank: Rank;
  readonly suit: Suit;
}

const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_NAMES = [
  '', 'ace', 'two', 'three', 'four', 'five', 'six', 'seven',
  'eight', 'nine', 'ten', 'jack', 'queen', 'king',
];
// U+FE0E asks for the text glyph. Without it some phones draw hearts and
// spades as colour emoji.
export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: '♠\uFE0E', H: '♥\uFE0E', D: '♦\uFE0E', C: '♣\uFE0E',
};
export const SUIT_NAMES: Record<Suit, string> = {
  S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs',
};

export function rankLabel(rank: Rank): string {
  return RANK_LABELS[rank];
}

export function rankName(rank: Rank): string {
  return RANK_NAMES[rank];
}

export function makeCard(rank: Rank, suit: Suit): Card {
  return { id: `${RANK_LABELS[rank]}${suit}`, rank, suit };
}

/** Parses "5H", "10S", "KD", "AC". Throws on anything else. */
export function parseCard(id: string): Card {
  const suit = id.slice(-1) as Suit;
  const rank = RANK_LABELS.indexOf(id.slice(0, -1));
  if (rank < 1 || !SUITS.includes(suit)) throw new Error(`Not a card: "${id}"`);
  return makeCard(rank as Rank, suit);
}

export function parseCards(ids: string): Card[] {
  return ids.trim().split(/\s+/).map(parseCard);
}

/** Pegging value: ace 1, face cards 10. */
export function cardValue(card: Card): number {
  return Math.min(card.rank, 10);
}

/** Display text such as "5♥". */
export function cardText(card: Card): string {
  return `${RANK_LABELS[card.rank]}${SUIT_SYMBOLS[card.suit]}`;
}

export function isRed(card: Card): boolean {
  return card.suit === 'H' || card.suit === 'D';
}

/** A new 52-card deck in a fixed order. */
export function fullDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) deck.push(makeCard(rank as Rank, suit));
  }
  return deck;
}

/** Sorts by rank, then suit. Returns a new array. */
export function sortCards(cards: readonly Card[]): Card[] {
  return [...cards].sort(
    (a, b) => a.rank - b.rank || SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit),
  );
}
