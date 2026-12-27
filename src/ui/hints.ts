import { canGoHigh, currentSequence, GameState } from '../engine/game';
import { scorePegPlay } from '../engine/pegging';

/**
 * A hint that does not give the answer away: the played cards that some card
 * of this player's would score with. Which card is for them to find.
 */
export function scoringWith(game: GameState, player: number, legal: ReadonlySet<string>): Set<string> {
  const ids = new Set<string>();
  const sequence = currentSequence(game);
  for (const card of game.hands[player]) {
    if (!legal.has(card.id)) continue;
    for (const high of canGoHigh(game, card) ? [false, true] : [false]) {
      for (const item of scorePegPlay(sequence, card, { before: game.peg.count, high, rules: game.rules })) {
        for (const c of item.cards) if (c.id !== card.id) ids.add(c.id);
      }
    }
  }
  return ids;
}
