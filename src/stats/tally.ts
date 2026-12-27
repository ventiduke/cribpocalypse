// Keeping score of a game as it is played: who scored what, and what each
// augment was worth. The simulator and the live game both feed their steps
// through here, so their numbers mean the same thing.
//
// A tally is plain data, so it can be saved with a game and sent as it is.

import { Match, MatchAction, MatchStep, augmentDef } from '../augments';
import { Card } from '../engine/cards';
import { GameState, cribOwnerOf, startersFor, teamOf } from '../engine/game';
import { scoreCardsTotal, totalOf } from '../engine/scoring';

/** What happened to one augment over a game or a run of games. */
export interface AugmentTally {
  drawn: number;
  played: number;
  /** The swing in the player's favour from the scores and cards the augment changed. */
  points: number;
}

export interface SourcePoints {
  pegging: number;
  hand: number;
  crib: number;
  heels: number;
}

export interface RoundTally {
  dealer: number;
  /** Points scored in the round, by seat. */
  points: number[];
  /** Augments played in the round, by seat. */
  played: string[][];
}

export interface PlayedOut {
  /** The winner was not the first to the target. */
  flipped: boolean;
  /** The winner was the side that asked for the round to be played out. */
  forPlayer: boolean;
}

export interface GameTally {
  firstDealer: number;
  /** Worst skunk among the losers: 0 none, 1 skunk, 2 double skunk. */
  skunk: number;
  /** Points by seat and source. */
  points: SourcePoints[];
  /** Totals for whoever dealt and whoever did not, summed over rounds. */
  dealerPoints: number;
  ponePoints: number;
  /** By seat (the player who drew or played it), then augment id. */
  augments: Record<string, AugmentTally>[];
  rounds: RoundTally[];
  /** Set when the game ended on a round that was played out. */
  playedOut: PlayedOut | null;

  // What the tally is in the middle of following.
  lastPlayed: { id: string; player: number } | null;
  /** The augment that moved the crib this round. */
  cribTaker: { id: string; player: number } | null;
  /** An extra turn in progress: whose, and how many cards they have played since. */
  again: { id: string; player: number; cards: number } | null;
  /** Who last played each augment, for effects that pay both sides. */
  playedBy: Record<string, number>;
  /** A card swap in progress: who started it and the hand scores before it. */
  swap: { id: string; player: number; before: number[] } | null;
  /** Who asked for the current round to be played out. */
  playOutBy: number;
}

export function newTally(players: number): GameTally {
  return {
    firstDealer: -1,
    skunk: 0,
    points: Array.from({ length: players }, () => ({ pegging: 0, hand: 0, crib: 0, heels: 0 })),
    dealerPoints: 0,
    ponePoints: 0,
    augments: Array.from({ length: players }, () => ({})),
    rounds: [],
    playedOut: null,
    lastPlayed: null,
    cribTaker: null,
    again: null,
    playedBy: {},
    swap: null,
    playOutBy: -1,
  };
}

/** Every hand's score as things stand, by seat. */
function handScores(g: GameState): number[] {
  return g.kept.map((hand, seat) => (hand.length >= 4 ? scoreCardsTotal(hand, startersFor(g, seat), false, g.rules) : 0));
}

/** How far ahead `player`'s side is across the given per-seat numbers. */
function lead(g: GameState, player: number, values: number[]): number {
  const team = teamOf(g.config, player);
  return values.reduce((sum, v, seat) => sum + (teamOf(g.config, seat) === team ? v : -v), 0);
}

/**
 * Folds one step of a match into the tally, changing it in place. `before`
 * is the match the action was applied to and `step` what came of it.
 */
export function tallyStepInPlace(t: GameTally, before: Match, action: MatchAction, step: MatchStep): void {
  const after = step.match;
  const g = after.game;
  const entry = (seat: number, id: string) => (t.augments[seat][id] ??= { drawn: 0, played: 0, points: 0 });
  const round = () => t.rounds[t.rounds.length - 1];
  // The dealer at the time of the action; after the cut for deal, the dealer it chose.
  const dealer = action.type === 'cutForDeal' ? g.dealer : before.game.dealer;

  // A card swap is worth how much further ahead the hands are once the card has come back.
  if (action.type === 'augment' && after.aug.pending) {
    t.swap = { id: after.aug.pending.id, player: action.player, before: handScores(before.game) };
  }
  if (action.type === 'give' && t.swap) {
    entry(t.swap.player, t.swap.id).points += lead(g, t.swap.player, handScores(g)) - lead(g, t.swap.player, t.swap.before);
    t.swap = null;
  }

  for (const e of step.events) {
    if (e.type === 'augmentPlayed') {
      t.lastPlayed = { id: e.id, player: e.player };
      t.playedBy[e.id] = e.player;
    }
    if (e.type === 'starter' && e.redraw && e.replaced && t.lastPlayed) {
      // A new starter: what it did for the player's own hand, or for the crib from their side.
      const withMain = (main: Card) => [main, g.extraStarter].filter((c): c is Card => c !== null);
      const by = t.lastPlayed;
      if (e.cribOnly) {
        const change = scoreCardsTotal(g.crib, withMain(e.card), true, g.rules)
          - scoreCardsTotal(g.crib, withMain(e.replaced), true, g.rules);
        const mine = teamOf(g.config, cribOwnerOf(g)) === teamOf(g.config, by.player);
        entry(by.player, by.id).points += mine ? change : -change;
      } else if (!g.noStarter[by.player]) {
        const hand = g.kept[by.player];
        entry(by.player, by.id).points += scoreCardsTotal(hand, withMain(e.card), false, g.rules)
          - scoreCardsTotal(hand, withMain(e.replaced), false, g.rules);
      }
    }
    if (e.type === 'starter' && e.extra && t.lastPlayed) {
      // A second starter: how much further ahead it put the player's side, hands and crib.
      const by = t.lastPlayed;
      const without = { ...g, extraStarter: null };
      const hands = lead(g, by.player, handScores(g)) - lead(g, by.player, handScores(without));
      const crib = scoreCardsTotal(g.crib, startersFor(g, 0, true), true, g.rules)
        - scoreCardsTotal(g.crib, startersFor(without, 0, true), true, g.rules);
      const mine = teamOf(g.config, cribOwnerOf(g)) === teamOf(g.config, by.player);
      entry(by.player, by.id).points += hands + (mine ? crib : -crib);
    }
    // An extra turn is worth what the second card in a row pegs.
    if (e.type === 'playAgain' && t.lastPlayed) t.again = { id: t.lastPlayed.id, player: e.player, cards: 0 };
    if (e.type === 'played' && t.again) {
      if (e.player !== t.again.player) t.again = null;
      else t.again.cards += 1;
    }
    if (e.type === 'score' && e.source === 'pegging' && t.again && t.again.cards === 2 && e.player === t.again.player) {
      entry(t.again.player, t.again.id).points += e.points;
    }
    if (e.type === 'cribOwner' && t.lastPlayed) t.cribTaker = { ...t.lastPlayed };
    if (e.type === 'dealt') {
      t.cribTaker = null;
      t.rounds.push({
        dealer: e.dealer,
        points: new Array(g.config.players).fill(0),
        played: Array.from({ length: g.config.players }, () => []),
      });
    }
    if (e.type === 'augmentPlayed' && round()) round().played[e.player].push(e.id);
    // A crib that changed hands is a swing of twice its points.
    if (e.type === 'counted' && e.what === 'crib' && t.cribTaker) {
      entry(t.cribTaker.player, t.cribTaker.id).points += 2 * e.breakdown.total;
    }
    if (e.type === 'hiddenCard' && e.swap && e.from) {
      // The Turn: what the swap did for the crib, for the player who brought the rule in or against them.
      const by = after.aug.rules.find((r) => 'hiddenCrib' in ((augmentDef(r.id).effect.rules ?? {}) as object));
      const crib = (last: Card) => scoreCardsTotal([...g.hiddenCrib!.shown, last], startersFor(g, e.player, true), true, g.rules);
      const change = crib(e.to!) - crib(e.from);
      if (by && by.player >= 0) entry(by.player, by.id).points += teamOf(g.config, by.player) === teamOf(g.config, e.player) ? change : -change;
    }
    if (e.type === 'cutForDeal') t.firstDealer = e.dealer;
    if (e.type === 'score') {
      t.points[e.player][e.source] += e.points;
      if (round()) round().points[e.player] += e.points;
      if (e.player === dealer) t.dealerPoints += e.points;
      else t.ponePoints += e.points;
      for (const item of e.items) {
        const made = item.byRule;
        if (made) {
          // Points a House Rule paid: for the player who brought it in, or against them.
          const by = after.aug.rules.find((r) => made.rule in ((augmentDef(r.id).effect.rules ?? {}) as object));
          if (by && by.player >= 0) entry(by.player, by.id).points += teamOf(g.config, by.player) === e.team ? made.points : -made.points;
        }
        if (!item.augment) continue;
        // An effect on everyone counts against its player when it pays the other side.
        const by = item.by ?? t.playedBy[item.augment];
        const theirs = by !== undefined && teamOf(g.config, by) !== e.team;
        entry(by ?? e.player, item.augment).points += theirs ? -item.points : item.points;
      }
    }
    if (e.type === 'counted') {
      // An augment that rewrote a hand is worth the difference it made, not the
      // points on its own line, which the score event above has already added.
      const rewrote = e.breakdown.items.filter((i) => i.augment);
      if (rewrote.length > 0) {
        const id = rewrote[0].augment!;
        entry(rewrote[0].by ?? t.playedBy[id] ?? e.player, id).points += e.breakdown.total - e.natural - totalOf(rewrote);
      }
    }
    if (e.type === 'augmentDrawn') entry(e.player, e.id).drawn += 1;
    if (e.type === 'augmentPlayed') entry(e.player, e.id).played += 1;
    if (e.type === 'playOut' && t.lastPlayed) t.playOutBy = t.lastPlayed.player;
    if (e.type === 'gameOver') {
      t.skunk = Math.max(...e.skunks);
      if (g.playOut && t.playOutBy >= 0) {
        t.playedOut = { flipped: g.reached[0] !== e.winner, forPlayer: teamOf(g.config, t.playOutBy) === e.winner };
      }
    }
  }
  if (t.again && t.again.cards >= 2) t.again = null;
}

/** As tallyStepInPlace, but leaves `tally` alone and returns the new one. */
export function tallyStep(tally: GameTally, before: Match, action: MatchAction, step: MatchStep): GameTally {
  const next = structuredClone(tally);
  tallyStepInPlace(next, before, action, step);
  return next;
}

/** One finished game, in numbers. */
export interface GameRecord {
  seed: number;
  winner: number;
  scores: number[];
  rounds: number;
  firstDealer: number;
  skunk: number;
  points: SourcePoints[];
  dealerPoints: number;
  ponePoints: number;
  /** By augment id, over every seat. Empty in a vanilla game. */
  augments: Record<string, AugmentTally>;
  /** The same, by the seat that drew and played them. */
  augmentsBySeat: Record<string, AugmentTally>[];
  roundLog: RoundTally[];
  /** Augments still in hand when the game ended, by seat. */
  heldAtEnd: number[];
  playedOut: PlayedOut | null;
}

/** Adds up per-seat augment tallies. */
export function sumAugments(bySeat: Record<string, AugmentTally>[]): Record<string, AugmentTally> {
  const total: Record<string, AugmentTally> = {};
  for (const seat of bySeat) {
    for (const [id, t] of Object.entries(seat)) {
      const sum = (total[id] ??= { drawn: 0, played: 0, points: 0 });
      sum.drawn += t.drawn;
      sum.played += t.played;
      sum.points += t.points;
    }
  }
  return total;
}

/** The record of a game that has ended. */
export function gameRecord(tally: GameTally, match: Match): GameRecord {
  const g = match.game;
  return {
    seed: g.config.seed,
    winner: g.winner ?? -1,
    scores: [...g.scores],
    rounds: g.round,
    firstDealer: tally.firstDealer,
    skunk: tally.skunk,
    points: tally.points,
    dealerPoints: tally.dealerPoints,
    ponePoints: tally.ponePoints,
    augments: sumAugments(tally.augments),
    augmentsBySeat: tally.augments,
    roundLog: tally.rounds,
    heldAtEnd: match.aug.hands.map((h) => h.length),
    playedOut: tally.playedOut,
  };
}
