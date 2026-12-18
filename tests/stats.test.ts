import { describe, expect, test } from 'vitest';
import { nextMatchAuto, pendingInMatch } from '../src/augments';
import { GAME_LIMITS, gameDoc, storedGame } from '../src/cloud';
import { GameRecord, gameRecord, summarize } from '../src/stats';
import { gameReport, recordOf } from '../src/ui/report';
import { Session, matchOf, newSession, reduceSession } from '../src/ui/session';
import { DEFAULT_SETTINGS } from '../src/ui/storage';
import { playGame } from '../sim/simulate';

/** Plays a session to the end with the AI in both seats. */
function playOut(seed: number, augments: boolean): Session {
  let s = newSession(seed, augments, `game-${seed}`, 1000);
  for (let guard = 0; s.game.phase !== 'gameOver' || s.counting; guard++) {
    if (guard > 20000) throw new Error('session did not finish');
    if (s.counting) {
      s = reduceSession(reduceSession(s, { type: 'revealCount' }), { type: 'ackCount' });
      continue;
    }
    const auto = nextMatchAuto(matchOf(s));
    s = auto
      ? reduceSession(s, { type: 'engine', action: auto })
      : reduceSession(s, { type: 'ai', player: pendingInMatch(matchOf(s))[0], level: 'medium' });
  }
  return s;
}

const total = (p: { pegging: number; hand: number; crib: number; heels: number }) => p.pegging + p.hand + p.crib + p.heels;

describe('the tally of a live game', () => {
  const session = playOut(11, true);
  const record = gameRecord(session.tally!, matchOf(session));

  test('adds up to the game that was played', () => {
    const { game } = session;
    const loser = 1 - game.winner!;
    expect(record.roundLog).toHaveLength(game.round);
    // The loser pegged every point they scored; the winner's last score may run past the last hole.
    expect(total(record.points[loser])).toBe(game.scores[loser]);
    expect(total(record.points[game.winner!])).toBeGreaterThanOrEqual(game.scores[game.winner!]);
    for (const seat of [0, 1]) {
      expect(record.roundLog.reduce((sum, r) => sum + r.points[seat], 0)).toBe(total(record.points[seat]));
      const played = Object.values(record.augmentsBySeat[seat]).reduce((sum, t) => sum + t.played, 0);
      expect(played).toBe(session.stats[seat].augmentsPlayed);
      expect(record.roundLog.reduce((sum, r) => sum + r.played[seat].length, 0)).toBe(played);
    }
    expect(record.dealerPoints + record.ponePoints).toBe(total(record.points[0]) + total(record.points[1]));
  });

  test('does not change the earlier tally it was built from', () => {
    const start = newSession(3, true);
    const before = JSON.stringify(start.tally);
    reduceSession(start, { type: 'cutForDeal', index: 4 });
    expect(JSON.stringify(start.tally)).toBe(before);
  });

  test('survives the trip to the database and back', () => {
    const report = gameReport(session, { ...DEFAULT_SETTINGS, level: 'hard' }, 1000 + 600_000)!;
    expect(report).toMatchObject({
      seed: 11, level: 'hard', augments: true, rounds: session.game.round, seconds: 600,
      won: session.game.winner === 0, you: session.game.scores[0], opponent: session.game.scores[1],
    });
    const doc = gameDoc(report);
    expect((doc.data as string).length).toBeLessThan(GAME_LIMITS.data / 2);
    const back = recordOf(storedGame({ ...doc, id: 'game-11', uid: 'device', createdAt: 5 })!);
    expect(back).toEqual(record);
  });

  test('a game still in play, or one saved before reports existed, is not reported', () => {
    const fresh = newSession(3, true, 'game-3', 1000);
    expect(gameReport(fresh, DEFAULT_SETTINGS, 2000)).toBeNull();
    expect(gameReport({ ...session, tally: null }, DEFAULT_SETTINGS, 2000)).toBeNull();
    expect(gameReport({ ...session, gameId: '' }, DEFAULT_SETTINGS, 2000)).toBeNull();
  });
});

describe('reading stored games', () => {
  test('rubbish in the database becomes zeros, not a crash', () => {
    const junk = storedGame({
      v: 1, id: 'x', uid: 'u', rounds: 1e9, won: true, you: 121, opponent: 90,
      data: JSON.stringify({
        points: 'no', augments: [{ 'double-down': { drawn: 'many', played: 2, points: 6 }, '<script>': { played: 1 } }, 7],
        rounds: [{ dealer: 0, points: [5, 'x'], played: [['double-down', 42, 'BAD ID'], null] }, 'nope'],
        playedOut: 'yes',
      }),
    })!;
    const record = recordOf(junk);
    expect(record.rounds).toBe(200);
    expect(record.points).toEqual([
      { pegging: 0, hand: 0, crib: 0, heels: 0 }, { pegging: 0, hand: 0, crib: 0, heels: 0 },
    ]);
    expect(record.augmentsBySeat).toEqual([{ 'double-down': { drawn: 0, played: 2, points: 6 } }, {}]);
    expect(record.roundLog).toEqual([
      { dealer: 0, points: [5, 0], played: [['double-down'], []] },
      { dealer: 0, points: [0, 0], played: [[], []] },
    ]);
    expect(record.playedOut).toBeNull();
    expect(() => summarize([record, recordOf(storedGame({ v: 1, data: 'null' })!)], 2)).not.toThrow();
  });
});

describe('summaries', () => {
  const game = (over: Partial<GameRecord>): GameRecord => ({
    seed: 1, winner: 0, scores: [121, 100], rounds: 2, firstDealer: 0, skunk: 0,
    points: [{ pegging: 20, hand: 80, crib: 21, heels: 0 }, { pegging: 20, hand: 60, crib: 20, heels: 0 }],
    dealerPoints: 130, ponePoints: 91, augments: {}, augmentsBySeat: [{}, {}], roundLog: [], heldAtEnd: [0, 0],
    playedOut: null, ...over,
  });

  test('augment numbers are kept apart by seat, and round scores by what was played', () => {
    const a = game({
      augmentsBySeat: [
        { recut: { drawn: 2, played: 2, points: 6 }, captain: { drawn: 1, played: 0, points: 0 } },
        { recut: { drawn: 1, played: 1, points: -2 } },
      ],
      roundLog: [
        { dealer: 0, points: [20, 10], played: [['recut'], []] },
        { dealer: 1, points: [12, 16], played: [['recut', 'recut'], ['recut']] },
        { dealer: 0, points: [8, 6], played: [[], []] },
      ],
    });
    const b = game({ winner: 1, skunk: 1, roundLog: [{ dealer: 1, points: [4, 30], played: [[], []] }] });
    const s = summarize([a, b], 2);
    expect(s.games).toBe(2);
    expect(s.winRate).toEqual([0.5, 0.5]);
    expect(s.skunkRate).toBe(0.5);
    expect(s.augmentsBySeat[0].recut).toEqual({ drawnPerGame: 1, playedPerGame: 1, pointsPerPlay: 3 });
    expect(s.augmentsBySeat[0].captain).toEqual({ drawnPerGame: 0.5, playedPerGame: 0, pointsPerPlay: 0 });
    expect(s.augmentsBySeat[1].recut).toEqual({ drawnPerGame: 0.5, playedPerGame: 0.5, pointsPerPlay: -2 });
    expect(s.augments.recut).toEqual({ drawnPerGame: 1.5, playedPerGame: 1.5, pointsPerPlay: 4 / 3 });
    // Seat 0 played Recut in two rounds (20 and 12); two copies in one round count once.
    expect(s.augmentRounds[0].recut).toEqual({ rounds: 2, avgScore: 16 });
    expect(s.augmentRounds[1].recut).toEqual({ rounds: 1, avgScore: 16 });
    // Rounds with nothing played: seat 0 scored 8 and 4, seat 1 scored 10, 6 and 30.
    expect(s.plainRoundScore[0]).toBe(6);
    expect(s.plainRoundScore[1]).toBeCloseTo(46 / 3);
  });

  test('nothing to add up is all zeros', () => {
    const s = summarize([], 2);
    expect(s.games).toBe(0);
    expect(s.winRate).toEqual([0, 0]);
    expect(s.avgRounds).toBe(0);
    expect(s.plainRoundScore).toEqual([0, 0]);
  });

  test('the simulator and a live session count the same way', () => {
    // Not the same game (the AI draws its choices differently), but the same bookkeeping.
    const sim = playGame({ players: 2, seed: 11 }, ['medium', 'medium'], { enabled: true });
    expect(Object.keys(sim).sort()).toEqual(Object.keys(gameRecord(playOut(11, true).tally!, matchOf(playOut(11, true)))).sort());
    expect(sim.roundLog).toHaveLength(sim.rounds);
  });
});
