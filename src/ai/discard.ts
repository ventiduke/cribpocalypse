// Choosing what to throw to the crib.

import { Card, fullDeck } from '../engine/cards';
import { scoreCardsTotal, scoreHandTotal, subsets } from '../engine/scoring';
import { PlayerView } from '../engine/view';
import { CRIB_PAIR_EV, CRIB_SINGLE_EV } from './cribTable';

export interface DiscardOption {
  keep: Card[];
  thrown: Card[];
  /** Average hand score over every starter the player has not seen. */
  handEv: number;
  /** Average value of the thrown cards in a crib. */
  cribEv: number;
  /** handEv plus cribEv on your own crib, minus cribEv on someone else's. */
  value: number;
}

/** Expected crib points from the cards thrown, with the rest of the crib unknown. */
export function cribValue(thrown: readonly Card[]): number {
  if (thrown.length === 0) return 0;
  if (thrown.length === 2) return CRIB_PAIR_EV[thrown[0].rank - 1][thrown[1].rank - 1];
  return CRIB_SINGLE_EV[thrown[0].rank - 1];
}

/**
 * Every way to discard from the dealt hand, best first. `need` and `noStarter`
 * default to the player's situation; pass them to weigh a different one. The medium and hard
 * AI take the first one; the discard trainer mini-game will grade against the
 * whole list.
 */
export function rankDiscards(
  view: PlayerView, need = view.discardNeed, noStarter = view.noStarter,
): DiscardOption[] {
  const hand = view.hand;
  const held = new Set(hand.map((c) => c.id));
  const starters = fullDeck().filter((c) => !held.has(c.id));
  // The crib is ours when our team deals.
  const ownCrib = view.config.players === 4
    ? view.dealer % 2 === view.player % 2
    : view.dealer === view.player;

  const options = subsets(hand, need).map((thrown) => {
    const keep = hand.filter((c) => !thrown.includes(c));
    let handEv: number;
    if (noStarter) {
      handEv = scoreCardsTotal(keep, [], false, view.rules);
    } else {
      let sum = 0;
      if (keep.length === 4) for (const starter of starters) sum += scoreHandTotal(keep, starter, false, view.rules);
      else for (const starter of starters) sum += scoreCardsTotal(keep, [starter], false, view.rules);
      handEv = sum / starters.length;
    }
    const cribEv = cribValue(thrown) * view.cribShare;
    return { keep, thrown, handEv, cribEv, value: handEv + (ownCrib ? cribEv : -cribEv) };
  });
  return options.sort((a, b) => b.value - a.value);
}
