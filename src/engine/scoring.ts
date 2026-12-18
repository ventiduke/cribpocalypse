// Hand and crib scoring. Scores are always itemized: every fifteen, pair, run,
// flush and nobs is its own item with the cards that made it. The UI highlights
// from these items, and augments will rewrite them.

import { Card, cardValue, rankName } from './cards';

export type ScoreKind =
  // Counting a hand or crib
  | 'fifteen' | 'pair' | 'run' | 'flush' | 'nobs'
  // The cut
  | 'heels'
  // Pegging
  | 'thirtyOne' | 'go' | 'lastCard'
  // Points added, or a score replaced, by an augment
  | 'augment';

export interface ScoreItem {
  kind: ScoreKind;
  points: number;
  /** The cards that make this item. Empty for go and last card. */
  cards: Card[];
  /** Short text such as "Fifteen" or "Run of 4". Points are not included. */
  label: string;
  /** Id of the augment that made this item, when kind is 'augment'. */
  augment?: string;
}

export interface ScoreBreakdown {
  items: ScoreItem[];
  total: number;
}

export function totalOf(items: readonly ScoreItem[]): number {
  return items.reduce((sum, item) => sum + item.points, 0);
}

const PAIR_LABELS: Record<number, string> = {
  2: 'Pair', 3: 'Pair royal', 4: 'Double pair royal',
};

function plural(name: string): string {
  return name === 'six' ? 'sixes' : `${name}s`;
}

/** Every subset of `cards` with exactly `size` members, in a stable order. */
export function subsets<T>(cards: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  const pick: T[] = [];
  const walk = (start: number) => {
    if (pick.length === size) {
      out.push([...pick]);
      return;
    }
    for (let i = start; i <= cards.length - (size - pick.length); i++) {
      pick.push(cards[i]);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
  return out;
}

function fifteens(cards: readonly Card[]): ScoreItem[] {
  const items: ScoreItem[] = [];
  for (let size = 2; size <= cards.length; size++) {
    for (const combo of subsets(cards, size)) {
      if (combo.reduce((sum, c) => sum + cardValue(c), 0) === 15) {
        items.push({ kind: 'fifteen', points: 2, cards: combo, label: 'Fifteen' });
      }
    }
  }
  return items;
}

function pairs(cards: readonly Card[]): ScoreItem[] {
  const byRank = new Map<number, Card[]>();
  for (const c of cards) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);
  const items: ScoreItem[] = [];
  for (const group of byRank.values()) {
    const n = group.length;
    if (n < 2) continue;
    items.push({
      kind: 'pair',
      points: n * (n - 1),
      cards: group,
      label: `${PAIR_LABELS[n]} of ${plural(rankName(group[0].rank))}`,
    });
  }
  return items;
}

function isRun(cards: readonly Card[]): boolean {
  const ranks = cards.map((c) => c.rank).sort((a, b) => a - b);
  for (let i = 1; i < ranks.length; i++) {
    if (ranks[i] !== ranks[i - 1] + 1) return false;
  }
  return true;
}

function runs(cards: readonly Card[]): ScoreItem[] {
  // Only the longest runs count. A double run shows up as two items.
  for (let size = cards.length; size >= 3; size--) {
    const found = subsets(cards, size).filter(isRun);
    if (found.length > 0) {
      return found.map((combo) => ({
        kind: 'run' as const,
        points: size,
        cards: combo,
        label: `Run of ${size}`,
      }));
    }
  }
  return [];
}

function flush(hand: readonly Card[], starter: Card, isCrib: boolean): ScoreItem[] {
  const suit = hand[0].suit;
  if (!hand.every((c) => c.suit === suit)) return [];
  if (starter.suit === suit) {
    return [{ kind: 'flush', points: hand.length + 1, cards: [...hand, starter], label: 'Flush' }];
  }
  // The crib only scores a flush when the starter matches too.
  if (isCrib) return [];
  return [{ kind: 'flush', points: hand.length, cards: [...hand], label: 'Flush' }];
}

function nobs(hand: readonly Card[], starter: Card): ScoreItem[] {
  const jack = hand.find((c) => c.rank === 11 && c.suit === starter.suit);
  return jack ? [{ kind: 'nobs', points: 1, cards: [jack], label: 'His nobs' }] : [];
}

/**
 * Scores a four-card hand (or crib) with the starter.
 * Items come in the order a player counts them aloud: fifteens, pairs, runs,
 * flush, nobs.
 */
export function scoreHand(hand: readonly Card[], starter: Card, isCrib = false): ScoreBreakdown {
  const all = [...hand, starter];
  const items = [
    ...fifteens(all),
    ...pairs(all),
    ...runs(all),
    ...flush(hand, starter, isCrib),
    ...nobs(hand, starter),
  ];
  return { items, total: totalOf(items) };
}

/** "Fifteen for 2", "Run of 4 for 4". */
export function itemText(item: ScoreItem): string {
  return `${item.label} for ${item.points}`;
}

const rankCounts = new Int8Array(15);

/**
 * The same total as scoreHand, without building the breakdown. The AI scores
 * hundreds of hands per decision, so this one avoids allocating.
 */
export function scoreHandTotal(hand: readonly Card[], starter: Card, isCrib = false): number {
  const r0 = hand[0].rank, r1 = hand[1].rank, r2 = hand[2].rank, r3 = hand[3].rank, r4 = starter.rank;
  const v0 = r0 > 10 ? 10 : r0, v1 = r1 > 10 ? 10 : r1, v2 = r2 > 10 ? 10 : r2;
  const v3 = r3 > 10 ? 10 : r3, v4 = r4 > 10 ? 10 : r4;
  let total = 0;

  // Fifteens: every subset of the five values.
  for (let mask = 3; mask < 32; mask++) {
    const sum = (mask & 1 ? v0 : 0) + (mask & 2 ? v1 : 0) + (mask & 4 ? v2 : 0)
      + (mask & 8 ? v3 : 0) + (mask & 16 ? v4 : 0);
    if (sum === 15) total += 2;
  }

  // Pairs and runs from rank counts.
  rankCounts.fill(0);
  rankCounts[r0]++; rankCounts[r1]++; rankCounts[r2]++; rankCounts[r3]++; rankCounts[r4]++;
  let runLength = 0;
  let runWays = 1;
  let bestRun = 0;
  for (let rank = 1; rank <= 14; rank++) {
    const n = rankCounts[rank];
    if (n > 0) {
      total += n * (n - 1);
      runLength++;
      runWays *= n;
    } else {
      if (runLength >= 3) bestRun = runLength * runWays;
      runLength = 0;
      runWays = 1;
    }
  }
  total += bestRun;

  // Flush and nobs.
  const suit = hand[0].suit;
  if (hand[1].suit === suit && hand[2].suit === suit && hand[3].suit === suit) {
    if (starter.suit === suit) total += 5;
    else if (!isCrib) total += 4;
  }
  for (let i = 0; i < 4; i++) {
    if (hand[i].rank === 11 && hand[i].suit === starter.suit) total += 1;
  }
  return total;
}
