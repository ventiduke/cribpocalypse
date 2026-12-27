// How the computer plays at a big table: in its own group as in any game, and
// a crib by keeping the four cards that count best.

import { Card, fullDeck } from '../engine/cards';
import { scoreHandTotal, subsets } from '../engine/scoring';
import { TableRules } from '../engine/rules';
import { AiLevel, chooseMatchAction } from './index';

/** The four of these cards that make the best crib, over every starter there might be. */
export function bestCrib(cards: readonly Card[], rules?: TableRules): Card[] {
  const held = new Set(cards.map((c) => c.id));
  const starters = fullDeck().filter((c) => !held.has(c.id));
  let best: Card[] = [];
  let most = -1;
  for (const four of subsets(cards, 4)) {
    let sum = 0;
    for (const starter of starters) sum += scoreHandTotal(four, starter, true, rules);
    if (sum > most) { most = sum; best = four; }
  }
  return best;
}

export const BIG_BRAIN = {
  move: chooseMatchAction,
  crib: (cards: Card[], level: AiLevel, rules: TableRules): string[] => (level === 'easy' ? cards.slice(0, 4) : bestCrib(cards, rules)).map((c) => c.id),
};
