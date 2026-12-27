// Choosing which card to play during pegging.

import { Card, cardValue, fullDeck } from '../engine/cards';
import { canPlay, scorePegPlay } from '../engine/pegging';
import { canPlayHigh, playValue } from '../engine/rules';
import { totalOf } from '../engine/scoring';
import { PlayerView } from '../engine/view';

function sequenceOf(view: PlayerView): Card[] {
  return view.peg.played.filter((p) => p.seq === view.peg.seq).map((p) => p.card);
}

export function legalCards(view: PlayerView): Card[] {
  return view.hand.filter((c) => canPlay(view.peg.count, c));
}

/** A card and how it is played: `high` is an ace for its other value. */
export interface PegOption {
  card: Card;
  high: boolean;
}

/** Every way to play now. An ace that can go high is there twice. */
export function legalOptions(view: PlayerView): PegOption[] {
  return legalCards(view).flatMap((card) => [
    { card, high: false },
    ...(canPlayHigh(view.peg.count, card, view.rules) ? [{ card, high: true }] : []),
  ]);
}

/** What the play scores at once, item by item. */
export const immediateItems = (view: PlayerView, card: Card, high = false) =>
  scorePegPlay(sequenceOf(view), card, { before: view.peg.count, high, rules: view.rules });

/** Points the play scores at once. Go and last card are not included. */
export function immediatePoints(view: PlayerView, card: Card, high = false): number {
  return totalOf(immediateItems(view, card, high));
}

/** Greedy: take the most points now; with nothing to score, play the highest card. */
export function greedyOption(view: PlayerView): PegOption {
  let best: PegOption | null = null;
  let bestScore = -1;
  for (const option of legalOptions(view)) {
    // An ace is a low card however it is played: it is not worth shedding early.
    const score = immediatePoints(view, option.card, option.high) * 100 + cardValue(option.card);
    if (score > bestScore) {
      best = option;
      bestScore = score;
    }
  }
  return best!;
}

export const greedyPlay = (view: PlayerView): Card => greedyOption(view).card;

/** Chance that none of `k` cards drawn from `total` are among `marked` of them. */
function chanceNone(total: number, marked: number, k: number): number {
  if (k <= 0 || marked <= 0) return 1;
  if (marked >= total) return 0;
  let p = 1;
  for (let i = 0; i < k; i++) p *= Math.max(0, total - marked - i) / (total - i);
  return p;
}

export interface PlayEstimate extends PegOption {
  /** Points scored at once. */
  now: number;
  /** Expected points the next player takes in reply. */
  risk: number;
  /** Chance the next player cannot answer, which earns a go. */
  goChance: number;
  value: number;
}

/**
 * Weighs points now against what the play gives away. The next player's hand
 * is unknown, so every card this player has not seen is treated as equally
 * likely to be in it.
 */
export function estimatePlays(view: PlayerView, known: readonly string[] = []): PlayEstimate[] {
  const seen = new Set<string>([
    ...view.kept.map((c) => c.id),
    ...view.thrown.map((c) => c.id),
    ...view.peg.played.map((p) => p.card.id),
    ...(view.starter ? [view.starter.id] : []),
    ...(view.extraStarter ? [view.extraStarter.id] : []),
  ]);
  const inHand = known.filter((id) => !seen.has(id));
  const unseen = fullDeck().filter((c) => !seen.has(c.id));
  const n = view.config.players;
  // The next opponent still holding cards.
  let opponentCards = 0;
  for (let i = 1; i < n; i++) {
    const seat = (view.player + i) % n;
    const partner = n === 4 && seat % 2 === view.player % 2;
    if (!partner && view.handSizes[seat] > 0) {
      opponentCards = view.handSizes[seat];
      break;
    }
  }

  const sequence = sequenceOf(view);
  return legalOptions(view).map(({ card, high }) => {
    const now = immediatePoints(view, card, high);
    const count = view.peg.count + playValue(card, high, view.rules);
    const after = [...sequence, card];
    let risk = 0;
    let goChance = 0;
    if (count < 31 && opponentCards > 0) {
      // Group the unseen cards by rank. Suits only matter where a flush counts in pegging.
      const groups = new Map<string, Card[]>();
      for (const c of unseen) {
        const key = view.rules.pegFlush > 0 ? c.id : String(c.rank);
        groups.set(key, [...(groups.get(key) ?? []), c]);
      }
      let playable = 0;
      for (const [, cards] of groups) {
        if (!canPlay(count, cards[0])) continue;
        playable += cards.length;
        const answer = (as: boolean) => totalOf(scorePegPlay(after, cards[0], { before: count, high: as, rules: view.rules }));
        const reply = Math.max(answer(false), canPlayHigh(count, cards[0], view.rules) ? answer(true) : 0);
        if (reply > 0) {
          risk += (cards.some((c) => inHand.includes(c.id)) ? 1 : 1 - chanceNone(unseen.length, cards.length, opponentCards)) * reply;
        }
      }
      const sure = unseen.some((c) => inHand.includes(c.id) && canPlay(count, c));
      goChance = sure ? 0 : chanceNone(unseen.length, playable, opponentCards);
    }
    // Small nudge to shed high cards first and keep low ones for the end of a count.
    const value = now - risk + goChance + cardValue(card) * 0.02;
    return { card, high, now, risk, goChance, value };
  }).sort((a, b) => b.value - a.value);
}

/**
 * The best two cards to play back to back, for a player who gets two turns
 * in a row: the points the pair makes together, and which card goes first.
 */
export function bestDoublePlay(view: PlayerView): { first: Card; high: boolean; points: number } | null {
  const sequence = sequenceOf(view);
  let best: { first: Card; high: boolean; points: number } | null = null;
  for (const { card: first, high } of legalOptions(view)) {
    const count = view.peg.count + playValue(first, high, view.rules);
    const now = immediatePoints(view, first, high);
    let second = 0;
    if (count < 31) {
      for (const card of view.hand) {
        if (card === first || !canPlay(count, card)) continue;
        const as = (up: boolean) => totalOf(scorePegPlay([...sequence, first], card, { before: count, high: up, rules: view.rules }));
        second = Math.max(second, as(false), canPlayHigh(count, card, view.rules) ? as(true) : 0);
      }
    }
    if (!best || now + second > best.points) best = { first, high, points: now + second };
  }
  return best;
}
