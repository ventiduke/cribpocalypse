// Headless games between AI players, and the numbers that come out of them.

import { AiLevel, chooseMatchAction } from '../src/ai';
import {
  AugmentConfig, Match, MatchAction, MatchEvent, NO_AUGMENTS, applyMatchAction, createMatch,
  nextMatchAuto, pendingInMatch,
} from '../src/augments';
import { GameConfig, teamOf } from '../src/engine/game';
import { seedRng } from '../src/engine/rng';
import { scoreHandTotal, totalOf } from '../src/engine/scoring';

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
  const record = (events: MatchEvent[], dealer: number, after: Match) => {
    for (const e of events) {
      if (e.type === 'augmentPlayed') lastPlayed = { id: e.id, player: e.player };
      if (e.type === 'starter' && e.redraw && e.replaced && lastPlayed) {
        // A new starter: what it did for the player's own hand, or for the crib from their side.
        const g = after.game;
        if (e.cribOnly) {
          const change = scoreHandTotal(g.crib, e.card, true) - scoreHandTotal(g.crib, e.replaced, true);
          tally(lastPlayed.id).points += lastPlayed.player === g.dealer ? change : -change;
        } else {
          const hand = g.kept[lastPlayed.player];
          tally(lastPlayed.id).points += scoreHandTotal(hand, e.card) - scoreHandTotal(hand, e.replaced);
        }
      }
      if (e.type === 'cutForDeal') firstDealer = e.dealer;
      if (e.type === 'score') {
        points[e.player][e.source] += e.points;
        if (e.player === dealer) dealerPoints += e.points;
        else ponePoints += e.points;
        for (const item of e.items) if (item.augment) tally(item.augment).points += item.points;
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
      if (e.type === 'gameOver') skunk = Math.max(...e.skunks);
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
    const step = applyMatchAction(match, action);
    match = step.match;
    record(step.events, action.type === 'cutForDeal' ? match.game.dealer : dealer, match);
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
    },
  };
}
