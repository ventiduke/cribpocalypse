// What one player can see. AI players get a view, never the full state, so
// they cannot peek at the deck, the crib or another hand.

import { Card } from './cards';
import { GameConfig, GameState, PegState, Phase } from './game';

export interface PlayerView {
  config: GameConfig;
  player: number;
  phase: Phase;
  round: number;
  dealer: number;
  /** Cards the player still holds. */
  hand: Card[];
  /** The four cards the player kept. */
  kept: Card[];
  /** The cards the player gave to the crib. */
  thrown: Card[];
  starter: Card | null;
  peg: PegState;
  scores: number[];
  /** How many cards each player still holds. */
  handSizes: number[];
}

export function viewFor(state: GameState, player: number): PlayerView {
  return {
    config: state.config,
    player,
    phase: state.phase,
    round: state.round,
    dealer: state.dealer,
    hand: state.hands[player],
    kept: state.kept[player],
    thrown: state.thrown[player],
    starter: state.starter,
    peg: state.peg,
    scores: state.scores,
    handSizes: state.hands.map((h) => h.length),
  };
}
