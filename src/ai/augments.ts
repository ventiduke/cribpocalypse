// Deciding when to play a held augment. For each playable augment the AI
// estimates how many points playing it now is worth, and plays the best one
// if that beats a threshold.

import {
  HeldAugment, Match, MatchAction, augmentDef, playWindow, playableAugments, windowBlockers,
} from '../augments';
import { Card, fullDeck } from '../engine/cards';
import { scoreHandTotal } from '../engine/scoring';

/** Minimum expected gain, in points, before the AI spends an augment. */
export const PLAY_THRESHOLD = 1.5;

function unseenBy(match: Match, player: number): Card[] {
  const g = match.game;
  const seen = new Set<string>([
    ...g.kept[player].map((c) => c.id),
    ...g.thrown[player].map((c) => c.id),
    ...g.peg.played.map((p) => p.card.id),
    ...g.burned.map((c) => c.id),
    ...(g.starter ? [g.starter.id] : []),
  ]);
  return fullDeck().filter((c) => !seen.has(c.id));
}

/** Expected points gained by playing this augment now. Negative means it would hurt. */
export function estimateGain(match: Match, player: number, held: HeldAugment): number {
  const g = match.game;
  const def = augmentDef(held.id);
  const window = playWindow(match, player, held);
  if (!window) return -Infinity;
  const hand = g.kept[player];

  switch (def.effect.handler) {
    case 'multiplyPegging': {
      // Worth about 0.8 points for each card still to play. A second copy is not stacked.
      if (match.aug.active.some((e) => e.id === held.id && e.player === player)) return -Infinity;
      const factor = Number(def.effect.factor ?? 2);
      return g.hands[player].length * 0.8 * (factor - 1);
    }
    case 'lowHandBonus': {
      // Exact over every starter the player has not seen.
      const table = (def.effect.table ?? {}) as Record<string, number>;
      const starters = unseenBy(match, player);
      let plain = 0;
      let withBonus = 0;
      for (const starter of starters) {
        const score = scoreHandTotal(hand, starter, false);
        plain += score;
        const bonus = table[String(score)];
        // The payout replaces the hand's own points.
        if (bonus !== undefined) withBonus += bonus;
      }
      return (withBonus - plain) / starters.length;
    }
    case 'redrawStarter': {
      if (window === 'cribCount') {
        // The crib is face up by now. Its owner wants a better starter, the other player a worse one.
        const starter = g.cribStarter ?? g.starter!;
        const now = scoreHandTotal(g.crib, starter, true);
        const average = g.deck.reduce((sum, c) => sum + scoreHandTotal(g.crib, c, true), 0) / g.deck.length;
        return player === g.dealer ? average - now : now - average;
      }
      // After the cut: compare the hand with this starter against an average starter.
      const starters = unseenBy(match, player);
      const now = scoreHandTotal(hand, g.starter!, false);
      const average = starters.reduce((sum, c) => sum + scoreHandTotal(hand, c, false), 0) / starters.length;
      return average - now;
    }
    default:
      return -Infinity;
  }
}

/**
 * The augment action for this player, if any: play the most valuable augment,
 * or pass when the game is waiting on them. Null means there is nothing to do
 * with augments and the player should take a normal turn.
 */
export function chooseAugmentAction(match: Match, player: number, greedy = false): MatchAction | null {
  const playable = playableAugments(match, player);
  let best: HeldAugment | null = null;
  let bestGain = greedy ? -Infinity : PLAY_THRESHOLD;
  for (const held of playable) {
    const gain = estimateGain(match, player, held);
    if (gain > bestGain || (greedy && !best && gain > -Infinity)) {
      best = held;
      bestGain = gain;
    }
  }
  if (best) return { type: 'augment', player, uid: best.uid };
  return windowBlockers(match).includes(player) ? { type: 'pass', player } : null;
}
