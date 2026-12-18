// Headless games between AI players, and the numbers that come out of them.

import { AiLevel, chooseMatchAction } from '../src/ai';
import {
  AugmentConfig, Match, MatchAction, MatchEvent, NO_AUGMENTS, applyMatchAction, createMatch,
  nextMatchAuto, pendingInMatch,
} from '../src/augments';
import { Card } from '../src/engine/cards';
import { GameConfig, GameState, cribOwnerOf, startersFor, teamOf } from '../src/engine/game';
import { seedRng } from '../src/engine/rng';
import { scoreCardsTotal, totalOf } from '../src/engine/scoring';

/** What happened to one augment over a game or a run of games. */
export interface AugmentTally {
  drawn: number;
  played: number;
  /** Points the augment added or took away through scores it changed. */
  points: number;
}

export interface GameResult {
  seed: number;
  winner: number;
  scores: number[];
  rounds: number;
  firstDealer: number;
  /** Worst skunk among the losers: 0 none, 1 skunk, 2 double skunk. */
  skunk: number;
  /** Points by seat and source. */
  points: { pegging: number; hand: number; crib: number; heels: number }[];
  /** Totals for whoever dealt and whoever did not, summed over rounds (two-player only). */
  dealerPoints: number;
  ponePoints: number;
  /** By augment id. Empty in a vanilla game. */
  augments: Record<string, AugmentTally>;
  /** Augments still in hand when the game ended, by seat. */
  heldAtEnd: number[];
  /**
   * Set when the game ended on a round that was played out: whether the winner
   * was someone other than the first to the target, and whether the winner was
   * the side that asked for it.
   */
  playedOut: { flipped: boolean; forPlayer: boolean } | null;
}

/** Every hand's score as things stand, by seat. */
function handScores(g: GameState): number[] {
  return g.kept.map((hand, seat) => (hand.length >= 4 ? scoreCardsTotal(hand, startersFor(g, seat), false) : 0));
}

/** How far ahead `player`'s side is across the given per-seat numbers. */
function lead(g: GameState, player: number, values: number[]): number {
  const team = teamOf(g.config, player);
  return values.reduce((sum, v, seat) => sum + (teamOf(g.config, seat) === team ? v : -v), 0);
}

export function playGame(
  config: Partial<GameConfig>, levels: AiLevel[], augments: Partial<AugmentConfig> = NO_AUGMENTS,
): GameResult {
  let match = createMatch(config, augments);
  let rng = seedRng((config.seed ?? 1) * 31 + 17);
  const n = match.game.config.players;
  const tallies: Record<string, AugmentTally> = {};
  const tally = (id: string) => (tallies[id] ??= { drawn: 0, played: 0, points: 0 });
  const points = Array.from({ length: n }, () => ({ pegging: 0, hand: 0, crib: 0, heels: 0 }));
  let dealerPoints = 0;
  let ponePoints = 0;
  let firstDealer = -1;
  let skunk = 0;

  let lastPlayed: { id: string; player: number } | null = null;
  let cribTaker: string | null = null;
  /** An extra turn in progress: whose, and how many cards they have played since. */
  let again: { id: string; player: number; cards: number } | null = null;
  /** Who last played each augment, for effects that pay both sides. */
  const playedBy: Record<string, number> = {};
  /** A card swap in progress: who started it and the hand scores before it. */
  let swap: { id: string; player: number; before: number[] } | null = null;
  /** Who asked for the current round to be played out. */
  let playOutBy = -1;
  let playedOut: GameResult['playedOut'] = null;
  const record = (events: MatchEvent[], dealer: number, after: Match) => {
    for (const e of events) {
      if (e.type === 'augmentPlayed') {
        lastPlayed = { id: e.id, player: e.player };
        playedBy[e.id] = e.player;
      }
      if (e.type === 'starter' && e.redraw && e.replaced && lastPlayed) {
        // A new starter: what it did for the player's own hand, or for the crib from their side.
        const g = after.game;
        const withMain = (main: Card) => [main, g.extraStarter].filter((c): c is Card => c !== null);
        if (e.cribOnly) {
          const change = scoreCardsTotal(g.crib, withMain(e.card), true)
            - scoreCardsTotal(g.crib, withMain(e.replaced), true);
          const mine = teamOf(g.config, cribOwnerOf(g)) === teamOf(g.config, lastPlayed.player);
          tally(lastPlayed.id).points += mine ? change : -change;
        } else if (!g.noStarter[lastPlayed.player]) {
          const hand = g.kept[lastPlayed.player];
          tally(lastPlayed.id).points += scoreCardsTotal(hand, withMain(e.card), false)
            - scoreCardsTotal(hand, withMain(e.replaced), false);
        }
      }
      if (e.type === 'starter' && e.extra && lastPlayed) {
        // A second starter: how much further ahead it put the player's side, hands and crib.
        const g = after.game;
        const before = { ...g, extraStarter: null };
        const hands = lead(g, lastPlayed.player, handScores(g)) - lead(g, lastPlayed.player, handScores(before));
        const crib = scoreCardsTotal(g.crib, startersFor(g, 0, true), true)
          - scoreCardsTotal(g.crib, startersFor(before, 0, true), true);
        const mine = teamOf(g.config, cribOwnerOf(g)) === teamOf(g.config, lastPlayed.player);
        tally(lastPlayed.id).points += hands + (mine ? crib : -crib);
      }
      // An extra turn is worth what the second card in a row pegs.
      if (e.type === 'playAgain' && lastPlayed) again = { id: lastPlayed.id, player: e.player, cards: 0 };
      if (e.type === 'played' && again) {
        if (e.player !== again.player) again = null;
        else again.cards += 1;
      }
      if (e.type === 'score' && e.source === 'pegging' && again && again.cards === 2 && e.player === again.player) {
        tally(again.id).points += e.points;
      }
      if (e.type === 'cribOwner' && lastPlayed) cribTaker = lastPlayed.id;
      if (e.type === 'dealt') cribTaker = null;
      // A crib that changed hands is a swing of twice its points.
      if (e.type === 'counted' && e.what === 'crib' && cribTaker) tally(cribTaker).points += 2 * e.breakdown.total;
      if (e.type === 'cutForDeal') firstDealer = e.dealer;
      if (e.type === 'score') {
        points[e.player][e.source] += e.points;
        if (e.player === dealer) dealerPoints += e.points;
        else ponePoints += e.points;
        for (const item of e.items) {
          if (!item.augment) continue;
          // An effect on everyone counts against its player when it pays the other side.
          const by = playedBy[item.augment];
          const theirs = by !== undefined && teamOf(after.game.config, by) !== e.team;
          tally(item.augment).points += theirs ? -item.points : item.points;
        }
      }
      if (e.type === 'counted') {
        // An augment that rewrote a hand is worth the difference it made, not the
        // points on its own line, which the score event above has already added.
        const rewrote = e.breakdown.items.filter((i) => i.augment);
        if (rewrote.length > 0) {
          tally(rewrote[0].augment!).points += e.breakdown.total - e.natural - totalOf(rewrote);
        }
      }
      if (e.type === 'augmentDrawn') tally(e.id).drawn += 1;
      if (e.type === 'augmentPlayed') tally(e.id).played += 1;
      if (e.type === 'playOut' && lastPlayed) playOutBy = lastPlayed.player;
      if (e.type === 'gameOver') {
        skunk = Math.max(...e.skunks);
        const g = after.game;
        if (g.playOut && playOutBy >= 0) {
          playedOut = { flipped: g.reached[0] !== e.winner, forPlayer: teamOf(g.config, playOutBy) === e.winner };
        }
      }
    }
  };

  for (let guard = 0; match.game.phase !== 'gameOver'; guard++) {
    if (guard > 100000) throw new Error(`game ${config.seed} did not finish`);
    let action: MatchAction | null = nextMatchAuto(match);
    if (!action) {
      const player = pendingInMatch(match)[0];
      [action, rng] = chooseMatchAction(match, player, levels[player], rng);
    }
    const dealer = match.game.dealer;
    const before = match;
    const step = applyMatchAction(match, action);
    match = step.match;
    // A card swap is worth how much further ahead the hands are once the card has come back.
    if (action.type === 'augment' && match.aug.pending) {
      swap = { id: match.aug.pending.id, player: action.player, before: handScores(before.game) };
    }
    if (action.type === 'give' && swap) {
      tally(swap.id).points += lead(match.game, swap.player, handScores(match.game))
        - lead(match.game, swap.player, swap.before);
      swap = null;
    }
    record(step.events, action.type === 'cutForDeal' ? match.game.dealer : dealer, match);
    const turn = again as { cards: number } | null;
    if (turn && turn.cards >= 2) again = null;
  }

  const state = match.game;
  return {
    seed: state.config.seed,
    winner: state.winner!,
    scores: state.scores,
    rounds: state.round,
    firstDealer,
    skunk,
    points,
    dealerPoints,
    ponePoints,
    augments: tallies,
    heldAtEnd: match.aug.hands.map((h) => h.length),
    playedOut,
  };
}

export interface Summary {
  games: number;
  levels: AiLevel[];
  players: number;
  /** Share of games won, by team. */
  winRate: number[];
  /** Share of games won by the team that dealt first. */
  firstDealerWinRate: number;
  avgRounds: number;
  skunkRate: number;
  doubleSkunkRate: number;
  /** Average points per round, by seat and source. */
  perRound: { pegging: number; hand: number; crib: number; total: number }[];
  dealerPerRound: number;
  ponePerRound: number;
  /** Per game averages by augment id, plus points gained per play. */
  augments: Record<string, { drawnPerGame: number; playedPerGame: number; pointsPerPlay: number }>;
  /** Average number of augments left unplayed at the end of a game, per player. */
  heldAtEnd: number;
  /**
   * Games that ended on a played-out round: their share of all games, the
   * share of those where the first to the target did not win, and the share
   * of those won by the side that asked for it.
   */
  playedOut: { rate: number; flipped: number; wonByPlayer: number };
}

export interface SimOptions {
  games: number;
  seed: number;
  levels: AiLevel[];
  players?: 2 | 3 | 4;
  target?: number;
  /** Leave out for vanilla cribbage. */
  augments?: Partial<AugmentConfig>;
}

export function simulate(options: SimOptions): { summary: Summary; results: GameResult[] } {
  const players = options.players ?? 2;
  const config = { players, target: options.target ?? 121 };
  const results: GameResult[] = [];
  for (let i = 0; i < options.games; i++) {
    results.push(playGame({ ...config, seed: options.seed + i }, options.levels, options.augments));
  }

  const teams = players === 4 ? 2 : players;
  const full = { ...config, seed: 0 };
  const rounds = results.reduce((sum, r) => sum + r.rounds, 0);
  const wins = new Array(teams).fill(0);
  for (const r of results) wins[r.winner]++;
  const perRound = Array.from({ length: players }, (_, seat) => {
    const sum = (key: 'pegging' | 'hand' | 'crib' | 'heels') =>
      results.reduce((acc, r) => acc + r.points[seat][key], 0) / rounds;
    const pegging = sum('pegging') + sum('heels');
    const hand = sum('hand');
    const crib = sum('crib');
    return { pegging, hand, crib, total: pegging + hand + crib };
  });

  const totals: Record<string, AugmentTally> = {};
  for (const r of results) {
    for (const [id, t] of Object.entries(r.augments)) {
      const sum = (totals[id] ??= { drawn: 0, played: 0, points: 0 });
      sum.drawn += t.drawn;
      sum.played += t.played;
      sum.points += t.points;
    }
  }
  const augments = Object.fromEntries(Object.entries(totals).map(([id, t]) => [id, {
    drawnPerGame: t.drawn / results.length,
    playedPerGame: t.played / results.length,
    pointsPerPlay: t.played ? t.points / t.played : 0,
  }]));

  const outs = results.map((r) => r.playedOut).filter((p) => p !== null);
  const share = (count: number) => (outs.length ? count / outs.length : 0);

  return {
    results,
    summary: {
      games: results.length,
      levels: options.levels,
      players,
      winRate: wins.map((w) => w / results.length),
      firstDealerWinRate:
        results.filter((r) => teamOf(full, r.firstDealer) === r.winner).length / results.length,
      avgRounds: rounds / results.length,
      skunkRate: results.filter((r) => r.skunk >= 1).length / results.length,
      doubleSkunkRate: results.filter((r) => r.skunk >= 2).length / results.length,
      perRound,
      dealerPerRound: results.reduce((acc, r) => acc + r.dealerPoints, 0) / rounds,
      ponePerRound: results.reduce((acc, r) => acc + r.ponePoints, 0) / rounds,
      augments,
      heldAtEnd: results.reduce((acc, r) => acc + r.heldAtEnd.reduce((a, b) => a + b, 0), 0)
        / (results.length * players),
      playedOut: {
        rate: outs.length / results.length,
        flipped: share(outs.filter((p) => p.flipped).length),
        wonByPlayer: share(outs.filter((p) => p.forPlayer).length),
      },
    },
  };
}
