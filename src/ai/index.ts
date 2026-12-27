// AI players. Every function takes a PlayerView, so the AI only knows what a
// player at the table would know. Randomness comes from a seeded generator
// that the caller owns, which keeps simulations repeatable.

import { Match, MatchAction } from '../augments';
import { Action, GameState } from '../engine/game';
import { RngState, nextInt } from '../engine/rng';
import { PlayerView, viewFor } from '../engine/view';
import { chooseAugmentAction, chooseAugmentDiscard } from './augments';
import { rankDiscards } from './discard';
import { swapHidden } from './hidden';
import { PegOption, bestDoublePlay, estimatePlays, greedyOption, legalOptions } from './pegging';

export { rankDiscards, cribValue } from './discard';
export type { DiscardOption } from './discard';
export { bestDoublePlay, estimatePlays, greedyPlay, legalCards } from './pegging';
export { swapHidden } from './hidden';
export { chooseAugmentAction, chooseAugmentDiscard, estimateGain, PLAY_THRESHOLD } from './augments';

export const AI_LEVELS = ['easy', 'medium', 'hard'] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

export function chooseDiscard(view: PlayerView, level: AiLevel, rng: RngState): [string[], RngState] {
  if (level === 'easy') {
    const hand = [...view.hand];
    const picked: string[] = [];
    let s = rng;
    for (let i = 0; i < view.discardNeed; i++) {
      let j: number;
      [j, s] = nextInt(s, hand.length);
      picked.push(hand.splice(j, 1)[0].id);
    }
    return [picked, s];
  }
  return [rankDiscards(view)[0].thrown.map((c) => c.id), rng];
}

export function choosePlay(view: PlayerView, level: AiLevel, rng: RngState): [PegOption, RngState] {
  if (level === 'easy') {
    const legal = legalOptions(view);
    const [j, s] = nextInt(rng, legal.length);
    return [legal[j], s];
  }
  if (level === 'medium') return [greedyOption(view), rng];
  return [estimatePlays(view)[0], rng];
}

const playAction = (player: number, { card, high }: PegOption): Action =>
  ({ type: 'play', player, card: card.id, ...(high ? { high } : {}) });

/** The action an AI at `level` takes for `player`, who must have a decision to make. */
export function chooseAction(
  state: GameState, player: number, level: AiLevel, rng: RngState,
): [Action, RngState] {
  const view = viewFor(state, player);
  if (state.phase === 'discard') {
    const [cards, next] = chooseDiscard(view, level, rng);
    return [{ type: 'discard', player, cards }, next];
  }
  if (state.phase === 'count') return [{ type: 'hiddenCard', player, swap: level !== 'easy' && swapHidden(view) }, rng];
  const [option, next] = choosePlay(view, level, rng);
  return [playAction(player, option), next];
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
  const game = match.game;
  if (level !== 'easy' && game.phase === 'pegging') {
    const view = viewFor(game, player);
    // Two turns in a row: lead with the card that sets up the second.
    if (game.peg.again === player) {
      const double = bestDoublePlay(view);
      if (double) return [playAction(player, { card: double.first, high: double.high }), rng];
    }
    // A card seen in the other hand is a reply that will come.
    const known = match.aug.peeks.filter((p) => p.player === player).map((p) => p.card);
    if (level === 'hard' && known.length > 0) return [playAction(player, estimatePlays(view, known)[0]), rng];
    // A card that scores double should be the one that scores most.
    if (match.aug.active.some((e) => e.player === player && e.playsLeft !== undefined)) {
      return [playAction(player, greedyOption(view)), rng];
    }
  }
  if (level !== 'easy' && game.phase === 'discard') {
    // An augment that pays for the shape of the hand has a say in what is kept.
    const cards = chooseAugmentDiscard(match, player);
    if (cards) return [{ type: 'discard', player, cards }, rng];
  }
  return chooseAction(game, player, level, rng);
}
