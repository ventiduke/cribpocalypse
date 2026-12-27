// Types for the augment layer. An augment has two separate parts: its effect
// (when it can be played and what it does) and its delivery (how a player
// gets it). Neither knows about the other.

import { Card } from '../engine/cards';
import { Action, GameEvent, GameState } from '../engine/game';
import { RngState } from '../engine/rng';

/** The moments at which a held augment can be played. */
export const WINDOWS = [
  // While choosing which card to keep from one's own deck.
  'draft', 'roundStart', 'discard', 'beforeCut', 'afterCut', 'pegging', 'handCount', 'cribCount', 'roundEnd',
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
  /**
   * instant: resolves when played. thisRound: stays active until the next deal.
   * wholeGame: a House Rule, in force for everyone until another takes its place.
   */
  duration: 'instant' | 'thisRound' | 'wholeGame';
  effect: { handler: string; [param: string]: unknown };
  rarity: 'common' | 'uncommon' | 'rare';
  /** Roughly what a copy in hand is worth, in points. The AI uses it to choose what to keep. */
  worth: number;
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
  /** Who played it, or -1 for a House Rule the game began with. */
  player: number;
  /** For an effect that lasts a set number of the player's cards: how many are left. */
  playsLeft?: number;
}

/** A decision an augment has left its player to make before the game goes on. */
export interface PendingChoice {
  kind: 'giveCard';
  /** Who must choose. */
  player: number;
  /** Who receives the card. */
  to: number;
  /** The augment that asked. */
  id: string;
  /** The card that was taken from `to`. */
  taken: Card;
}

/** sharedDeck: one pile for everyone. ownDecks: each player brings a deck, draws three a round and keeps one. */
export type DeliveryModel = 'sharedDeck' | 'ownDecks';

export interface AugmentConfig {
  enabled: boolean;
  delivery: DeliveryModel;
  /** Augment ids in play. */
  pool: string[];
  /** Each seat's deck, as a list of ids. Only with ownDecks. */
  decks: string[][];
  /** Cards offered to each player at the start of a round, of which they keep one. Only with ownDecks. */
  offerSize: number;
  /** Copies of each augment in the shared deck. */
  copies: number;
  /** Copies of each House Rule in it. */
  ruleCopies: number;
  /** Most House Rules in force at once. One played beyond that takes the place of another. */
  ruleLimit: number;
  /** House Rules in force from the first deal, brought in by nobody. */
  startRules: string[];
  /** Cards each player draws at the start of a round. */
  drawPerRound: number;
  /**
   * Most augments a player may hold, or null for no limit. A player dealt more
   * than this chooses which to drop before throwing to the crib.
   */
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
  /** With ownDecks: each seat's draw pile, top first, and what they have used. */
  decks: string[][];
  discards: string[][];
  /** The cards each seat is choosing among: empty when there is nothing to choose. Hidden from the others. */
  offers: HeldAugment[][];
  /** Seats that keep everything they are offered next round. */
  keepAll: boolean[];
  /** Cards seen this round in someone else's hand: who looked, whose hand, and the card. */
  peeks: { player: number; of: number; card: string }[];
  /** Held augments by seat. Hidden from the other players. */
  hands: HeldAugment[][];
  /** Effects in force for the current round, in the order they were played. */
  active: ActiveEffect[];
  /** House Rules in force, oldest first. */
  rules: ActiveEffect[];
  /** Players who have declined to play in the window named by `key`. */
  passed: { key: string; players: number[] };
  /** A choice the game is waiting on, or null. */
  pending: PendingChoice | null;
  nextUid: number;
}

/** A game with its augments. */
export interface Match {
  game: GameState;
  aug: AugmentState;
}

export type MatchAction =
  | Action
  /** `replace` is the House Rule that makes way, when a new one is played with the table full. */
  /** `card` is the playing card an augment acts on, for one that needs it. */
  | { type: 'augment'; player: number; uid: number; replace?: number; card?: string }
  /** Keeps one of the cards on offer. The rest are discarded. */
  | { type: 'choose'; player: number; uid: number }
  | { type: 'pass'; player: number }
  /** Answers a pending choice: hands over one card. */
  | { type: 'give'; player: number; card: string }
  /** Drops the augments a player holds beyond the limit: exactly that many. */
  | { type: 'drop'; player: number; uids: number[] };

export type MatchEvent =
  | GameEvent
  | { type: 'augmentDrawn'; player: number; uid: number; id: string; reason: 'round' | 'zeroHand' }
  /** Cards from a player's own deck are waiting for them to choose. Only that player sees which. */
  | { type: 'augmentsOffered'; player: number; count: number }
  /** `player` saw a card in the hand of `of`. Only they know which. */
  | { type: 'peeked'; player: number; of: number; card: Card }
  | { type: 'augmentPlayed'; player: number; uid: number; id: string; window: WindowId }
  /** An augment was dropped unplayed to get down to the limit. Only its player knows which. */
  | { type: 'augmentDropped'; player: number; uid: number; id: string }
  /** A House Rule made way for another. */
  | { type: 'ruleEnded'; id: string }
  | { type: 'augmentsCleared' };

export interface MatchStep {
  match: Match;
  events: MatchEvent[];
}
