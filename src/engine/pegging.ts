// Scoring for a single play during pegging.

import { Card, cardValue } from './cards';
import { STANDARD_RULES, TableRules, flushSuit, playValue } from './rules';
import { ScoreItem, pairLabel } from './scoring';

export const PEG_LIMIT = 31;

export function pegCount(sequence: readonly Card[]): number {
  return sequence.reduce((sum, c) => sum + cardValue(c), 0);
}

export function canPlay(count: number, card: Card): boolean {
  return count + cardValue(card) <= PEG_LIMIT;
}

/** How a card is played, where that is not the ordinary way. */
export interface PegPlay {
  /** The count before the card. Left out, it is worked out from the cards, aces low. */
  before?: number;
  /** An ace played for its other value. */
  high?: boolean;
  rules?: TableRules;
}

/**
 * Points for playing `card` onto `sequence` (the cards already played in the
 * current count, oldest first). Covers fifteen, thirty-one, pairs and runs.
 * Go and last card depend on what the other players hold, so game.ts adds them.
 */
export function scorePegPlay(sequence: readonly Card[], card: Card, how: PegPlay = {}): ScoreItem[] {
  const { high = false, rules = STANDARD_RULES } = how;
  const items: ScoreItem[] = [];
  const cards = [...sequence, card];
  const count = (how.before ?? pegCount(sequence)) + playValue(card, high, rules);

  if (count === 15) items.push({ kind: 'fifteen', points: 2, cards, label: 'Fifteen' });
  if (count === PEG_LIMIT) {
    const extra = rules.thirtyOne - STANDARD_RULES.thirtyOne;
    items.push({
      kind: 'thirtyOne', points: rules.thirtyOne, cards, label: 'Thirty-one',
      ...(extra !== 0 ? { byRule: { rule: 'thirtyOne' as const, points: extra } } : {}),
    });
  }

  // A flush in pegging, where the table has one: the cards at the end that share a suit.
  let suited = 1;
  while (suited < cards.length && flushSuit(cards[cards.length - 1 - suited], rules) === flushSuit(card, rules)) suited++;
  if (rules.pegFlush > 0 && suited >= rules.pegFlush) {
    items.push({
      kind: 'flush', points: suited, cards: cards.slice(-suited), label: `Flush of ${suited}`,
      byRule: { rule: 'pegFlush', points: suited },
    });
  }

  // Pairs: how many cards at the end of the sequence share this rank.
  let same = 1;
  while (same < cards.length && cards[cards.length - 1 - same].rank === card.rank) same++;
  if (same >= 2) {
    items.push({
      kind: 'pair',
      points: same * (same - 1),
      cards: cards.slice(-same),
      label: pairLabel(same, card.rank),
    });
    return items; // A pair at the end rules out a run.
  }

  // Runs: the longest tail of the sequence that forms a run in any order.
  for (let n = cards.length; n >= 3; n--) {
    const ranks = cards.slice(-n).map((c) => c.rank).sort((a, b) => a - b);
    let ok = true;
    for (let i = 1; i < n; i++) if (ranks[i] !== ranks[i - 1] + 1) ok = false;
    if (ok) {
      items.push({ kind: 'run', points: n, cards: cards.slice(-n), label: `Run of ${n}` });
      break;
    }
  }
  return items;
}
