// Types for the augment layer. An augment has two separate parts: its effect
// (when it can be played and what it does) and its delivery (how a player
// gets it). Neither knows about the other.

import { Action, GameEvent, GameState } from '../engine/game';
import { RngState } from '../engine/rng';

/** The moments at which a held augment can be played. */
export const WINDOWS = [
  'roundStart', 'discard', 'beforeCut', 'afterCut', 'pegging', 'handCount', 'cribCount', 'roundEnd',
] as const;
export type WindowId = (typeof WINDOWS)[number];

export interface AugmentDef {
  id: string;
  name: string;
  /** Rules text shown on the card. */
  text: string;
  /** One line saying what happens once it is played, for the table to announce. */
  summary: string;
  window: WindowId | WindowId[];
  /** instant: resolves when played. thisRound: stays active until the next deal. */
  duration: 'instant' | 'thisRound';
  effect: { handler: string; [param: string]: unknown };
  rarity: 'common' | 'uncommon' | 'rare';
  tags: string[];
}

/** One copy of an augment in a player's hand. */
export interface HeldAugment {
  uid: number;
  id: string;
}

export interface ActiveEffect {
  uid: number;
  id: string;
  player: number;
}

export type DeliveryModel = 'sharedDeck';

export interface AugmentConfig {
  enabled: boolean;
  delivery: DeliveryModel;
  /** Augment ids in play. */
  pool: string[];
  /** Copies of each augment in the shared deck. */
  copies: number;
  /** Cards each player draws at the start of a round. */
  drawPerRound: number;
  /** Most augments a player may hold, or null for no limit. */
  handLimit: number | null;
  /** A hand that scores 0 earns an extra draw. */
  bonusOnZeroHand: boolean;
}

export interface AugmentState {
  config: AugmentConfig;
  rng: RngState;
  /** Draw pile, top first. */
  deck: string[];
  discard: string[];
  /** Held augments by seat. Hidden from the other players. */
  hands: HeldAugment[][];
  /** Effects in force for the current round, in the order they were played. */
  active: ActiveEffect[];
  /** Players who have declined to play in the window named by `key`. */
  passed: { key: string; players: number[] };
  nextUid: number;
}

/** A game with its augments. */
export interface Match {
  game: GameState;
  aug: AugmentState;
}

export type MatchAction =
  | Action
  | { type: 'augment'; player: number; uid: number }
  | { type: 'pass'; player: number };

export type MatchEvent =
  | GameEvent
  | { type: 'augmentDrawn'; player: number; uid: number; id: string; reason: 'round' | 'zeroHand' }
  | { type: 'augmentPlayed'; player: number; uid: number; id: string; window: WindowId }
  | { type: 'augmentsCleared' };

export interface MatchStep {
  match: Match;
  events: MatchEvent[];
}
