// Hand and crib scoring. Scores are always itemized: every fifteen, pair, run,
// flush and nobs is its own item with the cards that made it. The UI highlights
// from these items, and augments will rewrite them.

import { Card, Rank, cardValue, isRed, rankName } from './cards';
import { RuleKey, STANDARD_RULES, TableRules } from './rules';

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
  /** The seat that played that augment. */
  by?: number;
  /** The table rule that made some or all of these points, and how many. Absent in ordinary cribbage. */
  byRule?: { rule: RuleKey; points: number };
}

export interface ScoreBreakdown {
  items: ScoreItem[];
  total: number;
}

export function totalOf(items: readonly ScoreItem[]): number {
  return items.reduce((sum, item) => sum + item.points, 0);
}

const PAIR_LABELS: Record<number, string> = {
  2: 'Pair', 3: 'Three of a kind', 4: 'Four of a kind',
};

/** "Pair of fives", "Three of a kind", "Four of a kind". */
export function pairLabel(count: number, rank: Rank): string {
  return count === 2 ? `Pair of ${plural(rankName(rank))}` : PAIR_LABELS[count];
}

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

function fifteens(cards: readonly Card[], rules: TableRules): ScoreItem[] {
  const items: ScoreItem[] = [];
  for (let size = 2; size <= cards.length; size++) {
    for (const combo of subsets(cards, size)) {
      const sum = combo.reduce((total, c) => total + cardValue(c), 0);
      if (sum === 15) items.push({ kind: 'fifteen', points: 2, cards: combo, label: 'Fifteen' });
      else if (combo.some((c) => c.rank === 1) && highFifteen(sum, rules)) {
        items.push({ kind: 'fifteen', points: 2, cards: combo, label: 'Ace-high fifteen', byRule: { rule: 'aceHigh', points: 2 } });
      }
    }
  }
  return items;
}

/** Whether cards with an ace among them, which come to `sum` with aces low, make fifteen with one ace high. Two high aces are always too many. */
function highFifteen(sum: number, rules: TableRules): boolean {
  return rules.aceHigh > 0 && sum - 1 + rules.aceHigh === 15;
}

const MULTIPLE_WORDS: Record<number, string> = { 2: 'Double', 3: 'Triple', 4: 'Quadruple' };

/**
 * Pairs and runs together, because a run with a paired card is counted as one
 * thing: a double run is the two runs and the pair, called once. Every
 * unbroken stretch of three or more ranks is a run, so six cards can hold two.
 */
function pairsAndRuns(cards: readonly Card[]): ScoreItem[] {
  const byRank = new Map<number, Card[]>();
  for (const c of cards) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);

  const runItems: ScoreItem[] = [];
  const inMultiRun = new Set<number>();
  for (let rank = 1; rank <= 13; rank++) {
    if (!byRank.has(rank) || byRank.has(rank - 1)) continue;
    let end = rank;
    while (byRank.has(end + 1)) end++;
    const length = end - rank + 1;
    if (length < 3) continue;
    const groups: Card[][] = [];
    for (let r = rank; r <= end; r++) groups.push(byRank.get(r)!);
    const ways = groups.reduce((product, g) => product * g.length, 1);
    const runCards = groups.flat();
    if (ways === 1) {
      runItems.push({ kind: 'run', points: length, cards: runCards, label: `Run of ${length}` });
      continue;
    }
    // The pairs inside the run are counted with it.
    const repeats = groups.map((g) => g.length).filter((n) => n > 1).sort((a, b) => a - b);
    const pairPoints = repeats.reduce((sum, n) => sum + n * (n - 1), 0);
    const name = repeats.map((n, i) => (i === 0 ? MULTIPLE_WORDS[n] : MULTIPLE_WORDS[n].toLowerCase())).join(' ');
    for (let r = rank; r <= end; r++) inMultiRun.add(r);
    runItems.push({
      kind: 'run',
      points: length * ways + pairPoints,
      cards: runCards,
      label: length === 3 ? `${name} run` : `${name} run of ${length}`,
    });
  }

  const pairItems: ScoreItem[] = [];
  for (const group of byRank.values()) {
    const n = group.length;
    if (n < 2 || inMultiRun.has(group[0].rank)) continue;
    pairItems.push({ kind: 'pair', points: n * (n - 1), cards: group, label: pairLabel(n, group[0].rank) });
  }
  return [...pairItems, ...runItems];
}

/** All red, when the table counts that as a flush. The same terms as any other flush, by colour. */
function redFlush(hand: readonly Card[], starters: readonly Card[], isCrib: boolean): ScoreItem[] {
  if (!hand.every(isRed)) return [];
  const matching = starters.filter(isRed);
  if (isCrib && starters.length > 0 && matching.length === 0) return [];
  const points = hand.length + matching.length;
  return [{ kind: 'flush', points, cards: [...hand, ...matching], label: 'All reds' }];
}

function flush(hand: readonly Card[], starters: readonly Card[], isCrib: boolean, rules: TableRules): ScoreItem[] {
  const suit = hand[0].suit;
  const real = hand.every((c) => c.suit === suit) ? suitFlush(hand, starters, isCrib) : [];
  if (!rules.redFlush) return real;
  // One flush only: whichever pays more. A red suit's flush can grow with a starter of the other red suit.
  const red = redFlush(hand, starters, isCrib);
  const more = totalOf(red) - totalOf(real);
  return more > 0 ? red.map((item) => ({ ...item, byRule: { rule: 'redFlush', points: more } })) : real;
}

function suitFlush(hand: readonly Card[], starters: readonly Card[], isCrib: boolean): ScoreItem[] {
  const suit = hand[0].suit;
  const matching = starters.filter((c) => c.suit === suit);
  // The crib only scores a flush when a starter matches too.
  // (A hand counted without a starter is five cards, and needs all five.)
  if (isCrib && starters.length > 0 && matching.length === 0) return [];
  return [{ kind: 'flush', points: hand.length + matching.length, cards: [...hand, ...matching], label: 'Flush' }];
}

function nobs(hand: readonly Card[], starters: readonly Card[], rules: TableRules): ScoreItem[] {
  const jacks = hand.filter((c) => c.rank === 11 && starters.some((s) => s.suit === c.suit));
  const items: ScoreItem[] = jacks.map((jack) => ({ kind: 'nobs', points: 1, cards: [jack], label: 'His nobs' }));
  if (rules.queenNobs > 0) {
    const points = rules.queenNobs;
    for (const queen of hand) {
      if (queen.rank !== 12 || !starters.some((s) => s.suit === queen.suit)) continue;
      items.push({ kind: 'nobs', points, cards: [queen], label: 'Her ears', byRule: { rule: 'queenNobs', points } });
    }
  }
  return items;
}

/**
 * Scores a hand or crib with any number of starters: one in the normal game,
 * none or two when an augment says so. Items come in the order a player counts
 * them aloud: fifteens, pairs, runs, flush, nobs.
 */
export function scoreCards(
  hand: readonly Card[], starters: readonly Card[], isCrib = false, rules: TableRules = STANDARD_RULES,
): ScoreBreakdown {
  const all = [...hand, ...starters];
  const items = [
    ...fifteens(all, rules),
    ...pairsAndRuns(all),
    ...flush(hand, starters, isCrib, rules),
    ...nobs(hand, starters, rules),
  ];
  return { items, total: totalOf(items) };
}

/** Scores a four-card hand (or crib) with the starter. */
export function scoreHand(hand: readonly Card[], starter: Card, isCrib = false): ScoreBreakdown {
  return scoreCards(hand, [starter], isCrib);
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
export function scoreHandTotal(hand: readonly Card[], starter: Card, isCrib = false, rules: TableRules = STANDARD_RULES): number {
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
  return rules === STANDARD_RULES ? total : total + ruleExtras(hand, [starter], isCrib, rules);
}

/** What the table's rules add to a hand's ordinary total. */
function ruleExtras(hand: readonly Card[], starters: readonly Card[], isCrib: boolean, rules: TableRules): number {
  let extra = 0;
  if (rules.redFlush && hand.every(isRed)) {
    const real = hand.every((c) => c.suit === hand[0].suit) ? totalOf(suitFlush(hand, starters, isCrib)) : 0;
    extra += Math.max(0, totalOf(redFlush(hand, starters, isCrib)) - real);
  }
  if (rules.aceHigh > 0) {
    const all = [...hand, ...starters];
    if (all.some((c) => c.rank === 1)) {
      for (let mask = 3; mask < 1 << all.length; mask++) {
        let sum = 0;
        let ace = false;
        for (let i = 0; i < all.length; i++) {
          if (!(mask & (1 << i))) continue;
          sum += cardValue(all[i]);
          ace ||= all[i].rank === 1;
        }
        if (ace && highFifteen(sum, rules)) extra += 2;
      }
    }
  }
  if (rules.queenNobs > 0) {
    for (const c of hand) if (c.rank === 12 && starters.some((s) => s.suit === c.suit)) extra += rules.queenNobs;
  }
  return extra;
}

const values = new Int8Array(8);

/** The same total as scoreCards, without building the breakdown. */
export function scoreCardsTotal(
  hand: readonly Card[], starters: readonly Card[], isCrib = false, rules: TableRules = STANDARD_RULES,
): number {
  if (hand.length === 4 && starters.length === 1) return scoreHandTotal(hand, starters[0], isCrib, rules);
  const n = hand.length + starters.length;
  rankCounts.fill(0);
  for (let i = 0; i < n; i++) {
    const rank = i < hand.length ? hand[i].rank : starters[i - hand.length].rank;
    values[i] = rank > 10 ? 10 : rank;
    rankCounts[rank]++;
  }
  let total = 0;
  for (let mask = 3; mask < 1 << n; mask++) {
    let sum = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) sum += values[i];
    if (sum === 15) total += 2;
  }
  let runLength = 0;
  let runWays = 1;
  for (let rank = 1; rank <= 14; rank++) {
    const count = rankCounts[rank];
    if (count > 0) {
      total += count * (count - 1);
      runLength++;
      runWays *= count;
    } else {
      if (runLength >= 3) total += runLength * runWays;
      runLength = 0;
      runWays = 1;
    }
  }
  const suit = hand[0].suit;
  if (hand.every((c) => c.suit === suit)) {
    let matching = 0;
    for (const s of starters) if (s.suit === suit) matching++;
    if (!(isCrib && starters.length > 0 && matching === 0)) total += hand.length + matching;
  }
  for (const c of hand) {
    if (c.rank === 11 && starters.some((s) => s.suit === c.suit)) total += 1;
  }
  return rules === STANDARD_RULES ? total : total + ruleExtras(hand, starters, isCrib, rules);
}
