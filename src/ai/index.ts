// AI players. Every function takes a PlayerView, so the AI only knows what a
// player at the table would know. Randomness comes from a seeded generator
// that the caller owns, which keeps simulations repeatable.

import { Match, MatchAction } from '../augments';
import { Action, GameState, discardCount } from '../engine/game';
import { RngState, nextInt } from '../engine/rng';
import { PlayerView, viewFor } from '../engine/view';
import { chooseAugmentAction } from './augments';
import { rankDiscards } from './discard';
import { estimatePlays, greedyPlay, legalCards } from './pegging';

export { rankDiscards, cribValue } from './discard';
export type { DiscardOption } from './discard';
export { estimatePlays, greedyPlay, legalCards } from './pegging';
export { chooseAugmentAction, estimateGain, PLAY_THRESHOLD } from './augments';

export const AI_LEVELS = ['easy', 'medium', 'hard'] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

export function chooseDiscard(view: PlayerView, level: AiLevel, rng: RngState): [string[], RngState] {
  if (level === 'easy') {
    const hand = [...view.hand];
    const picked: string[] = [];
    let s = rng;
    for (let i = 0; i < discardCount(view.config); i++) {
      let j: number;
      [j, s] = nextInt(s, hand.length);
      picked.push(hand.splice(j, 1)[0].id);
    }
    return [picked, s];
  }
  return [rankDiscards(view)[0].thrown.map((c) => c.id), rng];
}

export function choosePlay(view: PlayerView, level: AiLevel, rng: RngState): [string, RngState] {
  if (level === 'easy') {
    const legal = legalCards(view);
    const [j, s] = nextInt(rng, legal.length);
    return [legal[j].id, s];
  }
  if (level === 'medium') return [greedyPlay(view).id, rng];
  return [estimatePlays(view)[0].card.id, rng];
}

/** The action an AI at `level` takes for `player`, who must have a decision to make. */
export function chooseAction(
  state: GameState, player: number, level: AiLevel, rng: RngState,
): [Action, RngState] {
  const view = viewFor(state, player);
  if (state.phase === 'discard') {
    const [cards, next] = chooseDiscard(view, level, rng);
    return [{ type: 'discard', player, cards }, next];
  }
  const [card, next] = choosePlay(view, level, rng);
  return [{ type: 'play', player, card }, next];
}

/**
 * The action an AI takes in a match: an augment decision when one is open,
 * otherwise a normal turn. The easy AI plays any augment as soon as it can.
 */
export function chooseMatchAction(
  match: Match, player: number, level: AiLevel, rng: RngState,
): [MatchAction, RngState] {
  const augment = chooseAugmentAction(match, player, level === 'easy');
  if (augment) return [augment, rng];
  return chooseAction(match.game, player, level, rng);
}
