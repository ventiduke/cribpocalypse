// What one player can see. AI players get a view, never the full state, so
// they cannot peek at the deck, the crib or another hand.

import { Card } from './cards';
import { TableRules } from './rules';
import { GameConfig, GameState, PegState, Phase, cribOwnerOf, discardNeed, startersFor } from './game';

export interface PlayerView {
  config: GameConfig;
  rules: TableRules;
  player: number;
  phase: Phase;
  round: number;
  dealer: number;
  /** Cards the player still holds. */
  hand: Card[];
  /** The cards the player kept for the count. */
  kept: Card[];
  /** The cards the player gave to the crib. */
  thrown: Card[];
  starter: Card | null;
  /** The starters this player's hand counts with: none, one or two. */
  starters: Card[];
  /** True when the player's hand counts without a starter this round. */
  noStarter: boolean;
  /** A second starter, when one has been cut. */
  extraStarter: Card | null;
  /** The cards of the crib that have been turned up while one stays hidden, or null. */
  cribShown: Card[] | null;
  /** The starters the crib counts with. */
  cribStarters: Card[];
  /** Cards the player still has to throw to the crib. */
  discardNeed: number;
  /** Who the crib will be counted for. */
  cribOwner: number;
  /** The chance that a card thrown reaches that crib: less than 1 only at a big table. */
  cribShare: number;
  /** True while the round is being played to its end before anyone can win. */
  playOut: boolean;
  peg: PegState;
  scores: number[];
  /** How many cards each player still holds. */
  handSizes: number[];
}

export function viewFor(state: GameState, player: number): PlayerView {
  return {
    config: state.config,
    rules: state.rules,
    player,
    phase: state.phase,
    round: state.round,
    dealer: state.dealer,
    hand: state.hands[player],
    kept: state.kept[player],
    thrown: state.thrown[player],
    starter: state.starter,
    starters: startersFor(state, player),
    noStarter: state.noStarter[player],
    extraStarter: state.extraStarter,
    cribShown: state.hiddenCrib?.shown ?? null,
    cribStarters: startersFor(state, player, true),
    discardNeed: discardNeed(state, player),
    cribOwner: cribOwnerOf(state),
    cribShare: state.noCrib ? 0 : state.cribShare ?? 1,
    playOut: state.playOut,
    peg: state.peg,
    scores: state.scores,
    handSizes: state.hands.map((h) => h.length),
  };
}
