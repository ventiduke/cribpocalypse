// Headless games between AI players, and the numbers that come out of them.

import { AiLevel, chooseAction } from '../src/ai';
import {
  GameConfig, GameEvent, applyAction, createGame, nextAutoAction, pendingPlayers, teamOf,
} from '../src/engine/game';
import { seedRng } from '../src/engine/rng';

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
}

export function playGame(config: Partial<GameConfig>, levels: AiLevel[]): GameResult {
  let state = createGame(config);
  let rng = seedRng((config.seed ?? 1) * 31 + 17);
  const n = state.config.players;
  const points = Array.from({ length: n }, () => ({ pegging: 0, hand: 0, crib: 0, heels: 0 }));
  let dealerPoints = 0;
  let ponePoints = 0;
  let firstDealer = -1;
  let skunk = 0;

  const record = (events: GameEvent[], dealer: number) => {
    for (const e of events) {
      if (e.type === 'cutForDeal') firstDealer = e.dealer;
      if (e.type === 'score') {
        points[e.player][e.source] += e.points;
        if (e.player === dealer) dealerPoints += e.points;
        else ponePoints += e.points;
      }
      if (e.type === 'gameOver') skunk = Math.max(...e.skunks);
    }
  };

  for (let guard = 0; state.phase !== 'gameOver'; guard++) {
    if (guard > 100000) throw new Error(`game ${config.seed} did not finish`);
    let action = nextAutoAction(state);
    if (!action) {
      const player = pendingPlayers(state)[0];
      [action, rng] = chooseAction(state, player, levels[player], rng);
    }
    const dealer = state.dealer;
    const step = applyAction(state, action);
    state = step.state;
    record(step.events, action.type === 'cutForDeal' ? state.dealer : dealer);
  }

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
}

export function simulate(
  options: { games: number; seed: number; levels: AiLevel[]; players?: 2 | 3 | 4; target?: number },
): { summary: Summary; results: GameResult[] } {
  const players = options.players ?? 2;
  const config = { players, target: options.target ?? 121 };
  const results: GameResult[] = [];
  for (let i = 0; i < options.games; i++) {
    results.push(playGame({ ...config, seed: options.seed + i }, options.levels));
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
    },
  };
}
