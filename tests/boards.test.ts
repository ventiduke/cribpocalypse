import { describe, expect, test } from 'vitest';
import { storedGame } from '../src/cloud';
import {
  GameRecord, MIN_GAMES, MIN_PLAYS, PlayerGame, augmentBoard, board, playerTotals, scoreBoard, topRows,
} from '../src/stats';
import { gameReport, sidesOf } from '../src/ui/report';
import { DEFAULT_SETTINGS } from '../src/ui/storage';
import { gameDoc } from '../src/cloud';
import { nextMatchAuto, pendingInMatch } from '../src/augments';
import { Session, matchOf, newSession, reduceSession } from '../src/ui/session';

function record(over: Partial<GameRecord> = {}): GameRecord {
  return {
    seed: 1, winner: 0, scores: [121, 100], rounds: 8, firstDealer: 0, skunk: 0,
    points: [{ pegging: 24, hand: 64, crib: 20, heels: 2 }, { pegging: 16, hand: 56, crib: 24, heels: 0 }],
    dealerPoints: 0, ponePoints: 0, augments: {}, augmentsBySeat: [{}, {}], roundLog: [], heldAtEnd: [0, 0],
    playedOut: null,
    ...over,
  };
}

const side = (player: string, over: Partial<PlayerGame> = {}): PlayerGame =>
  ({ player, seat: 0, record: record(), level: 'medium', hands: 8, cribs: 4, bestHand: 12, ...over });

describe('what a player\'s games add up to', () => {
  test('games, wins and averages are kept for each player and each kind of opponent', () => {
    const totals = playerTotals([
      side('ann'),
      side('ann', { level: 'hard', record: record({ winner: 1, scores: [90, 121] }), bestHand: 20 }),
      side('ann', { level: 'hard', record: record({ scores: [121, 60] }) }),
      side('bo', { seat: 1, level: 'online' }),
    ]);
    const ann = totals.get('ann')!;
    expect(ann).toMatchObject({ games: 3, wins: 2, rounds: 24, hands: 24, cribs: 12, handPoints: 192, cribPoints: 60, pegging: 72, bestHand: 20 });
    expect(ann.byLevel).toEqual({ medium: { games: 1, wins: 1 }, hard: { games: 2, wins: 1 } });
    expect(ann.biggestWin).toEqual({ margin: 61, score: [121, 60], level: 'hard' });

    // Bo sat in the other seat of a game the first seat won.
    const bo = totals.get('bo')!;
    expect(bo).toMatchObject({ games: 1, wins: 0, handPoints: 56, cribPoints: 24, pegging: 16, biggestWin: null });
    expect(bo.byLevel).toEqual({ online: { games: 1, wins: 0 } });
  });

  test('a game that did not record its counts is taken as a hand a round and a crib every other', () => {
    const t = playerTotals([side('ann', { hands: null, cribs: null, bestHand: null, record: record({ rounds: 9 }) })]).get('ann')!;
    expect(t).toMatchObject({ hands: 9, cribs: 5, bestHand: 0 });
  });

  test('augments are added up for the seat the player sat in', () => {
    const played = record({
      augmentsBySeat: [
        { 'suit-up': { drawn: 2, played: 1, points: 8 } },
        { 'suit-up': { drawn: 1, played: 1, points: -2 }, twinsies: { drawn: 1, played: 0, points: 0 } },
      ],
    });
    const totals = playerTotals([side('ann', { record: played }), side('ann', { record: played }), side('bo', { seat: 1, record: played })]);
    expect(totals.get('ann')!.augments).toEqual({ 'suit-up': { drawn: 4, played: 2, points: 16 } });
    expect(totals.get('bo')!.augments).toEqual({
      'suit-up': { drawn: 1, played: 1, points: -2 }, twinsies: { drawn: 1, played: 0, points: 0 },
    });
  });

  test('a side with nobody\'s name on it is left out', () => {
    expect(playerTotals([side('')]).size).toBe(0);
  });
});

describe('the boards', () => {
  const loss = record({ winner: 1, scores: [80, 121] });
  const totals = [...playerTotals([
    // Ann: two games, one a 31-point win against the Hard AI.
    side('ann', { level: 'hard', record: record({ scores: [121, 90] }), bestHand: 16 }),
    side('ann', { level: 'hard', record: loss }),
    // Bo: one big win, and nothing else.
    side('bo', { record: record({ scores: [121, 58], points: [{ pegging: 40, hand: 70, crib: 9, heels: 2 }, { pegging: 0, hand: 0, crib: 0, heels: 0 }] }), bestHand: 24 }),
    // Cy: two losses.
    side('cy', { record: loss, bestHand: null }), side('cy', { record: loss, bestHand: null }),
  ]).values()];

  test('wins against the Hard AI count only those wins', () => {
    expect(board(totals, 'hardWins')).toEqual([{ player: 'ann', value: 1, sample: 2 }]);
    expect(board(totals, 'wins').map((r) => [r.player, r.value])).toEqual([['ann', 1], ['bo', 1]]);
  });

  test(`averages wait for ${MIN_GAMES} games`, () => {
    const hand = board(totals, 'perHand');
    expect(hand.map((r) => r.player)).toEqual(['ann', 'cy']);
    expect(hand[0]).toEqual({ player: 'ann', value: 8, sample: 16 });
    expect(board(totals, 'pegging')[0]).toEqual({ player: 'ann', value: 3, sample: 16 });
  });

  test('the biggest win carries its score, and losers are not on it', () => {
    expect(board(totals, 'biggestWin')).toEqual([
      { player: 'bo', value: 63, sample: 1, score: [121, 58] },
      { player: 'ann', value: 31, sample: 2, score: [121, 90] },
    ]);
  });

  test('the best hand leaves out players who never recorded one', () => {
    expect(board(totals, 'bestHand').map((r) => [r.player, r.value])).toEqual([['bo', 24], ['ann', 16]]);
  });

  test(`an augment board waits for ${MIN_PLAYS} plays and ranks by points a play`, () => {
    const game = (points: number, played = 1) => record({ augmentsBySeat: [{ 'suit-up': { drawn: played, played, points } }, {}] });
    const all = [...playerTotals([
      side('ann', { record: game(8) }), side('ann', { record: game(4) }),
      side('bo', { record: game(20, 4) }),
      side('cy', { record: game(30) }),
    ]).values()];
    expect(augmentBoard(all, 'suit-up')).toEqual([
      { player: 'ann', value: 6, sample: 2 }, { player: 'bo', value: 5, sample: 4 },
    ]);
    expect(augmentBoard(all, 'twinsies')).toEqual([]);
  });

  test('ties go to the larger sample, then to the id', () => {
    const rows = scoreBoard([{ player: 'zed', value: 9 }, { player: 'amy', value: 9 }, { player: 'top', value: 12 }, { player: 'nil', value: 0 }, { player: '', value: 50 }]);
    expect(rows.map((r) => r.player)).toEqual(['top', 'amy', 'zed']);
  });

  test('a board shows the top few, and the reader\'s own row with its place when it is further down', () => {
    const rows = scoreBoard(Array.from({ length: 9 }, (_, i) => ({ player: `p${i}`, value: 90 - i })));
    expect(topRows(rows, 3, 'p1').map((r) => [r.place, r.row.player])).toEqual([[1, 'p0'], [2, 'p1'], [3, 'p2']]);
    expect(topRows(rows, 3, 'p7').map((r) => [r.place, r.row.player])).toEqual([[1, 'p0'], [2, 'p1'], [3, 'p2'], [8, 'p7']]);
    expect(topRows(rows, 3, 'nobody')).toHaveLength(3);
  });
});

/** Plays a session to the end with the AI in both seats. */
function playOut(seed: number): Session {
  let s = newSession(seed, true, `game-${seed}`, 1000);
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

describe('the sides of a stored game', () => {
  const session = playOut(23);
  const stored = (level: string, rival: string, uid = 'device-A') => storedGame({
    ...gameDoc(gameReport(session, DEFAULT_SETTINGS, 5000, level, rival)!), id: 'g1', uid, createdAt: 1,
  })!;

  test('a game against the AI is one side: the player who reported it', () => {
    const sides = sidesOf(stored('hard', ''));
    expect(sides).toHaveLength(1);
    expect(sides[0]).toMatchObject({
      player: 'device-A', seat: 0, level: 'hard',
      hands: session.stats[0].handsCounted, cribs: session.stats[0].cribsCounted, bestHand: session.stats[0].bestHand,
    });
    expect(sides[0].hands).toBeGreaterThan(0);
  });

  test('a game at a shared table counts for both players, each from their own seat', () => {
    const sides = sidesOf(stored('online', 'device-B'));
    expect(sides.map((s) => [s.player, s.seat])).toEqual([['device-A', 0], ['device-B', 1]]);
    expect(sides[1]).toMatchObject({ hands: session.stats[1].handsCounted, cribs: session.stats[1].cribsCounted });
    const totals = playerTotals(sides);
    const winner = session.game.winner === 0 ? 'device-A' : 'device-B';
    expect([...totals.values()].map((t) => t.wins).reduce((a, b) => a + b)).toBe(1);
    expect(totals.get(winner)!.wins).toBe(1);
    expect(totals.get('device-A')!.pegging + totals.get('device-B')!.pegging).toBeGreaterThan(0);
  });

  test('a rival is only believed at a shared table, and never the reporter themselves', () => {
    expect(sidesOf(stored('hard', 'device-B'))).toHaveLength(1);
    expect(sidesOf(stored('online', 'device-A'))).toHaveLength(1);
    expect(sidesOf(stored('online', 'not an id!'))).toHaveLength(1);
    expect(sidesOf(stored('online', 'device-B', ''))).toEqual([]);
  });

  test('a record from before the counts were kept, or with rubbish in them, still reads', () => {
    const old = storedGame({ v: 1, id: 'g', uid: 'device-A', level: 'easy', rounds: 7, won: true, you: 121, opponent: 99, data: '{}' })!;
    expect(sidesOf(old)[0]).toMatchObject({ hands: null, cribs: null, bestHand: null });
    const junk = storedGame({
      v: 1, id: 'g', uid: 'device-A', level: 'online', rounds: 7, won: true, you: 121, opponent: 99,
      data: JSON.stringify({ seats: [{ hands: 1e9, cribs: -4, best: 'x' }, 'nope'], rival: 42 }),
    })!;
    expect(sidesOf(junk)).toEqual([expect.objectContaining({ hands: 200, cribs: 0, bestHand: 0 })]);
  });
});
