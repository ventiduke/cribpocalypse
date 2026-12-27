// Rules of the table that can differ from ordinary cribbage. They are part of
// the game state, so the engine, the AI and the screen all read the same ones.
// The engine never asks why a rule is on: House Rules (src/augments) set them.

import { Card, cardValue } from './cards';

export interface TableRules {
  /** What an ace may count as in pegging besides 1, or 0 for nothing else. */
  aceHigh: number;
  /** Four red cards are a flush. The crib needs a red starter too, as for any flush. */
  redFlush: boolean;
  /** Cards of one suit in a row in pegging that make a flush, a point a card, or 0 for never. */
  pegFlush: number;
  /** Points for a queen of the starter's suit in a hand or crib. */
  queenNobs: number;
  /** Points to the dealer for a queen cut as the starter. */
  queenHeels: number;
  /** Points for making the count exactly 31. */
  thirtyOne: number;
  /** Nobody wins by reaching the target: each round is counted out and the highest total wins. */
  playOut: boolean;
  /** Three cards of the crib are shown before it is counted, and its owner may swap the fourth unseen. */
  hiddenCrib: boolean;
}

export type RuleKey = keyof TableRules;

export const STANDARD_RULES: TableRules = {
  aceHigh: 0, redFlush: false, pegFlush: 0, queenNobs: 0, queenHeels: 0, thirtyOne: 2, playOut: false, hiddenCrib: false,
};

/** What a card counts in pegging: `high` is an ace played for its other value. */
export function playValue(card: Card, high: boolean, rules: TableRules = STANDARD_RULES): number {
  return high ? rules.aceHigh : cardValue(card);
}

/** True if this card may be played for its other value at this count. */
export function canPlayHigh(count: number, card: Card, rules: TableRules): boolean {
  return card.rank === 1 && rules.aceHigh > 0 && count + rules.aceHigh <= 31;
}
