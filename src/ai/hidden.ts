// The Turn: whether to swap the hidden card of the crib.

import { fullDeck } from '../engine/cards';
import { scoreCardsTotal } from '../engine/scoring';
import { PlayerView } from '../engine/view';

/**
 * True if swapping is likely to help. A player who threw the hidden card knows
 * it, because it is the one of theirs that was not turned up. Otherwise it is
 * someone else's throw, chosen to be no use here, so any card from the pack is
 * better on average: by 0.35 points, over 5,500 cribs.
 */
export function swapHidden(view: PlayerView): boolean {
  const shown = view.cribShown;
  if (!shown) return false;
  const known = view.thrown.find((c) => !shown.some((s) => s.id === c.id));
  if (!known) return true;
  const seen = new Set([...shown, ...view.thrown, ...view.kept, ...view.cribStarters, ...view.peg.played.map((p) => p.card)].map((c) => c.id));
  const unseen = fullDeck().filter((c) => !seen.has(c.id));
  const score = (card: (typeof unseen)[number]) => scoreCardsTotal([...shown, card], view.cribStarters, true, view.rules);
  return unseen.reduce((sum, c) => sum + score(c), 0) / unseen.length > score(known);
}
