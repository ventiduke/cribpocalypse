// Scoring for a single play during pegging.

import { Card, cardValue, rankName } from './cards';
import { ScoreItem } from './scoring';

export const PEG_LIMIT = 31;

export function pegCount(sequence: readonly Card[]): number {
  return sequence.reduce((sum, c) => sum + cardValue(c), 0);
}

export function canPlay(count: number, card: Card): boolean {
  return count + cardValue(card) <= PEG_LIMIT;
}

const PAIR_LABELS: Record<number, string> = {
  2: 'Pair', 3: 'Pair royal', 4: 'Double pair royal',
};

/**
 * Points for playing `card` onto `sequence` (the cards already played in the
 * current count, oldest first). Covers fifteen, thirty-one, pairs and runs.
 * Go and last card depend on what the other players hold, so game.ts adds them.
 */
export function scorePegPlay(sequence: readonly Card[], card: Card): ScoreItem[] {
  const items: ScoreItem[] = [];
  const cards = [...sequence, card];
  const count = pegCount(cards);

  if (count === 15) items.push({ kind: 'fifteen', points: 2, cards, label: 'Fifteen' });
  if (count === PEG_LIMIT) items.push({ kind: 'thirtyOne', points: 2, cards, label: 'Thirty-one' });

  // Pairs: how many cards at the end of the sequence share this rank.
  let same = 1;
  while (same < cards.length && cards[cards.length - 1 - same].rank === card.rank) same++;
  if (same >= 2) {
    items.push({
      kind: 'pair',
      points: same * (same - 1),
      cards: cards.slice(-same),
      label: `${PAIR_LABELS[same]} of ${rankName(card.rank)}${card.rank === 6 ? 'es' : 's'}`,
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
