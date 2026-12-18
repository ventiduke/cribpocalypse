// Turning a pile of game records into averages. The simulator prints these
// for AI games; the stats page shows them for games people played.

import { teamOf } from '../engine/game';
import { AugmentTally, GameRecord, sumAugments } from './tally';

export interface AugmentAverages {
  drawnPerGame: number;
  playedPerGame: number;
  /** Average swing in the player's favour each time it was played. */
  pointsPerPlay: number;
}

export interface AugmentRounds {
  /** Rounds in which a player played it. */
  rounds: number;
  /** That player's average score in those rounds. */
  avgScore: number;
}

export interface Summary {
  games: number;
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
  /** Per game averages by augment id, over every seat. */
  augments: Record<string, AugmentAverages>;
  /** The same, by the seat that drew and played them. */
  augmentsBySeat: Record<string, AugmentAverages>[];
  /** How a player's round went when they played each augment, by seat. */
  augmentRounds: Record<string, AugmentRounds>[];
  /** Each seat's average score in a round where they played no augment. */
  plainRoundScore: number[];
  /** Average number of augments left unplayed at the end of a game, per player. */
  heldAtEnd: number;
  /**
   * Games that ended on a played-out round: their share of all games, the
   * share of those where the first to the target did not win, and the share
   * of those won by the side that asked for it.
   */
  playedOut: { rate: number; flipped: number; wonByPlayer: number };
}

function averages(totals: Record<string, AugmentTally>, games: number): Record<string, AugmentAverages> {
  return Object.fromEntries(Object.entries(totals).map(([id, t]) => [id, {
    drawnPerGame: games ? t.drawn / games : 0,
    playedPerGame: games ? t.played / games : 0,
    pointsPerPlay: t.played ? t.points / t.played : 0,
  }]));
}

export function summarize(results: readonly GameRecord[], players: number): Summary {
  const teams = players === 4 ? 2 : players;
  const config = { players: players as 2 | 3 | 4, target: 121, seed: 0 };
  const games = results.length;
  const per = (n: number, of: number) => (of ? n / of : 0);
  const rounds = results.reduce((sum, r) => sum + r.rounds, 0);
  const wins = new Array(teams).fill(0);
  for (const r of results) if (r.winner >= 0 && r.winner < teams) wins[r.winner]++;

  const perRound = Array.from({ length: players }, (_, seat) => {
    const sum = (key: 'pegging' | 'hand' | 'crib' | 'heels') =>
      per(results.reduce((acc, r) => acc + (r.points[seat]?.[key] ?? 0), 0), rounds);
    const pegging = sum('pegging') + sum('heels');
    const hand = sum('hand');
    const crib = sum('crib');
    return { pegging, hand, crib, total: pegging + hand + crib };
  });

  const bySeat = Array.from({ length: players }, (_, seat) =>
    sumAugments(results.map((r) => r.augmentsBySeat[seat] ?? {})));

  // Round scores, split by what the player played in that round.
  const withAugment = Array.from({ length: players }, () => ({} as Record<string, { rounds: number; score: number }>));
  const plain = Array.from({ length: players }, () => ({ rounds: 0, score: 0 }));
  for (const r of results) {
    for (const round of r.roundLog) {
      round.points.slice(0, players).forEach((score, seat) => {
        const played = round.played[seat] ?? [];
        if (played.length === 0) {
          plain[seat].rounds += 1;
          plain[seat].score += score;
        }
        for (const id of new Set(played)) {
          const sum = (withAugment[seat][id] ??= { rounds: 0, score: 0 });
          sum.rounds += 1;
          sum.score += score;
        }
      });
    }
  }

  const outs = results.map((r) => r.playedOut).filter((p) => p !== null);

  return {
    games,
    players,
    winRate: wins.map((w) => per(w, games)),
    firstDealerWinRate: per(results.filter((r) => teamOf(config, r.firstDealer) === r.winner).length, games),
    avgRounds: per(rounds, games),
    skunkRate: per(results.filter((r) => r.skunk >= 1).length, games),
    doubleSkunkRate: per(results.filter((r) => r.skunk >= 2).length, games),
    perRound,
    dealerPerRound: per(results.reduce((acc, r) => acc + r.dealerPoints, 0), rounds),
    ponePerRound: per(results.reduce((acc, r) => acc + r.ponePoints, 0), rounds),
    augments: averages(sumAugments(bySeat), games),
    augmentsBySeat: bySeat.map((totals) => averages(totals, games)),
    augmentRounds: withAugment.map((seat) => Object.fromEntries(Object.entries(seat).map(([id, s]) => [
      id, { rounds: s.rounds, avgScore: per(s.score, s.rounds) },
    ]))),
    plainRoundScore: plain.map((p) => per(p.score, p.rounds)),
    heldAtEnd: per(results.reduce((acc, r) => acc + r.heldAtEnd.reduce((a, b) => a + b, 0), 0), games * players),
    playedOut: {
      rate: per(outs.length, games),
      flipped: per(outs.filter((p) => p.flipped).length, outs.length),
      wonByPlayer: per(outs.filter((p) => p.forPlayer).length, outs.length),
    },
  };
}
