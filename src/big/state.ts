// The big table: 3 to 8 players and one pack.
//
// Everyone throws two cards into one pool. The lowest scores make a crib each
// from it. Then the table splits into pairs (and one group of three, if the
// number is odd) who peg among themselves, and at the end every hand is
// counted in one order, so there is one winner.
//
// Each group is an ordinary match (src/augments, src/engine) between its own
// players, so every rule and augment works as it does for two. This layer
// deals, moves cards between the groups, and keeps the score.
//
// Like the engine it is pure: plain JSON in, plain JSON out, and all chance
// comes from the seed. Every phone at a table that applies the same moves in
// the same order has the same state, computer players included.

import data from '../../data/big.json';
import { HeldAugment, Match, MatchEvent } from '../augments';
import { Card } from '../engine/cards';
import { RngState } from '../engine/rng';
import { ScoreItem } from '../engine/scoring';

export const MIN_SEATS = 3;
export const MAX_SEATS = 8;
/** Cards each crib is chosen from. */
export const CRIB_DRAW = data.draw;
export const CRIB_KEEP = 4;
/** Names for computer players. */
export const COMPUTER_NAMES = data.names;

/** How many cribs there are in a round with this many players. */
export const cribCount = (players: number): number => (data.cribs as Record<string, number>)[String(players)];

/** What a seat is played by: a person, or the computer at a level. */
export type SeatPlayer = 'person' | 'easy' | 'medium' | 'hard';

export interface BigConfig {
  seats: SeatPlayer[];
  target: number;
  seed: number;
  /** Each seat's own deck of augments, or null to play without. */
  decks: string[][] | null;
}

/** What a seat keeps from round to round. */
export interface SeatAugments {
  hand: HeldAugment[];
  deck: string[];
  discard: string[];
  keepAll: boolean;
}

/** A House Rule in force, and the seat that brought it. */
export interface TableRule { uid: number; id: string; seat: number }

export interface Group {
  /** Table seats, in playing order. The match knows them as 0, 1 and 2. */
  seats: number[];
  match: Match;
}

/**
 * throw: choosing augments and throwing two cards. crib: making the cribs.
 * cut: augments played before the cut. peg: pegging. count: settling what is
 * left to decide before the hands are counted. summary: the round is over.
 */
export type BigPhase = 'throw' | 'crib' | 'cut' | 'peg' | 'count' | 'summary' | 'over';

export interface CountedHand {
  cards: Card[];
  starters: Card[];
  items: ScoreItem[];
  total: number;
  /** True if somebody had already won before it came to be counted, so it paid nothing. */
  late?: boolean;
}

/** What one seat made in a round. */
export interface RoundRow {
  seat: number;
  pegged: number;
  heels: number;
  hand: CountedHand | null;
  crib: CountedHand | null;
  /** The score when the round was over, or when the game was won. */
  after: number;
}

export interface SeatStats {
  pegging: number;
  hands: number;
  cribs: number;
  bestHand: number;
  augmentsPlayed: number;
}

export interface BigState {
  config: BigConfig;
  /** Who plays each seat now. A person who leaves is replaced by the computer. */
  seats: SeatPlayer[];
  rng: RngState;
  phase: BigPhase;
  round: number;
  scores: number[];
  /** Each seat's score before its latest points, for the back pegs. */
  back: number[];
  /** Cribs each seat has had. */
  cribs: number[];
  /** How often each two seats have been in a group together. */
  met: number[][];
  /** Seats with a crib this round, the one that counts first in front. */
  cribSeats: number[];
  /** The cards each crib is being made from, until it is made. */
  choosing: { seat: number; cards: Card[] }[];
  /** The cribs that have been made. */
  made: { seat: number; cards: Card[] }[];
  /** Cards nobody holds: the starter is cut from these, and augments draw from them. */
  pack: Card[];
  starter: Card | null;
  groups: Group[];
  augments: SeatAugments[];
  rules: TableRule[];
  nextUid: number;
  rows: RoundRow[];
  stats: SeatStats[];
  /** People who are ready for the next round. */
  ready: number[];
  winner: number | null;
  /** What has just happened, and in which group (-1 for the whole table). */
  last: { group: number; events: MatchEvent[] };
}

/** The group a seat is in, and which player it is there. */
export function placeOf(state: BigState, seat: number): { group: number; player: number } {
  const group = state.groups.findIndex((g) => g.seats.includes(seat));
  return { group, player: state.groups[group]?.seats.indexOf(seat) ?? -1 };
}

/** Seats from the highest score down. Level scores share a place. */
export function standings(state: BigState): { seat: number; score: number; place: number }[] {
  const order = state.scores.map((score, seat) => ({ seat, score })).sort((a, b) => (
    (b.seat === state.winner ? 1 : 0) - (a.seat === state.winner ? 1 : 0) || b.score - a.score || a.seat - b.seat));
  return order.map((row) => ({ ...row, place: order.findIndex((other) => other.score === row.score && (row.seat === state.winner) === (other.seat === state.winner)) + 1 }));
}
