import { describe, expect, test } from 'vitest';
import { chooseMatchAction } from '../src/ai';
import { MatchAction, createMatch, nextMatchAuto, pendingInMatch } from '../src/augments';
import type { RoomMove } from '../src/cloud';
import { cutterOf } from '../src/engine/game';
import { RngState, seedRng } from '../src/engine/rng';
import {
  CODE_LENGTH, CODE_LETTERS, TABLE_LIFE_MS, TableAction, allowedFrom, cleanCode, cleanName, decodeAction, encodeAction,
  isCode, tableClosed, tableCode,
} from '../src/online';
import { closedTables, openTableOf, withEnded, withTable } from '../src/ui/storage';
import { cutForDealAction, matchOf } from '../src/ui/session';
import { Table, TableState, nextMove, openTable, reduceTable } from '../src/ui/table';

describe('table codes', () => {
  test('a code is four table letters', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const code = tableCode(random);
      expect(code).toHaveLength(CODE_LENGTH);
      expect([...code].every((letter) => CODE_LETTERS.includes(letter))).toBe(true);
      expect(isCode(code)).toBe(true);
    }
    expect(tableCode(() => 0.999999999)).toBe('ZZZZ');
  });

  test('typing is tidied into a code', () => {
    expect(cleanCode(' kq-rt ')).toBe('KQRT');
    expect(cleanCode('kaqert')).toBe('KQRT'); // vowels are not table letters
    expect(cleanCode('kqrtbb')).toBe('KQRT');
    expect(isCode('KQR')).toBe(false);
    expect(isCode('kqrt')).toBe(false);
    expect(cleanName('  Sam   the  Third  and a very long tail ')).toBe('Sam the Third and a ');
  });
});

describe('moves as text', () => {
  const actions: TableAction[] = [
    { type: 'cutForDeal', picks: [3, 40] },
    { type: 'deal' },
    { type: 'discard', player: 1, cards: ['10S', 'AH'] },
    { type: 'cut', index: 12 },
    { type: 'play', player: 0, card: 'KD' },
    { type: 'nextSequence' },
    { type: 'count' },
    { type: 'nextRound' },
    { type: 'augment', player: 1, uid: 7 },
    { type: 'pass', player: 0 },
    { type: 'give', player: 1, card: '5C' },
    { type: 'newGame', seed: 12345 },
    { type: 'end' },
  ];

  test.each(actions)('$type survives the trip', (action) => {
    expect(decodeAction(encodeAction(action))).toEqual(action);
  });

  test('extra fields are dropped', () => {
    expect(decodeAction('{"type":"play","player":0,"card":"KD","cheat":true}')).toEqual({ type: 'play', player: 0, card: 'KD' });
  });

  test.each([
    'not json', '[]', 'null', '{}', '{"type":"win"}',
    '{"type":"play","player":2,"card":"KD"}',
    '{"type":"play","player":0,"card":{"id":"KD"}}',
    '{"type":"discard","player":0,"cards":"KD"}',
    '{"type":"cutForDeal"}', '{"type":"cutForDeal","picks":[1]}', '{"type":"cutForDeal","picks":[1,99]}',
    '{"type":"cut"}', '{"type":"cut","index":-1}', '{"type":"cut","index":1.5}',
    '{"type":"newGame","seed":"7"}',
    `{"type":"deal","pad":"${'x'.repeat(500)}"}`,
  ])('%s is not a move', (text) => {
    expect(decodeAction(text)).toBeNull();
  });
});

// ---- Two devices at one table, each choosing its moves with the AI.

/** The table's list of moves, as the database keeps it: numbered, append-only. */
class Log {
  moves: RoomMove[] = [];
  write(n: number, seat: number, action: string): 'ok' | 'taken' {
    if (n !== this.moves.length) return 'taken';
    this.moves.push({ n, seat, action, at: 1000 + n });
    return 'ok';
  }
}

const table = (me: number, seed: number, augments = true): Table => ({ code: 'KQRT', me, seed, augments, opponent: '', opponentId: '', openedAt: 0 });

/** Reads the log and shows everything in it, closing counts as a player would. */
function catchUp(state: TableState, log: Log): TableState {
  let s = reduceTable(state, { type: 'moves', moves: log.moves, now: 5000 });
  for (;;) {
    if (s.session.counting) s = reduceTable(s, { type: 'local', action: { type: 'ackCount' } });
    else if (nextMove(s)) s = reduceTable(s, { type: 'advance', now: 5000 });
    else return s;
  }
}

/** What this device would do next, if anything: a step nobody decides, or its own decision. */
function choose(state: TableState, rng: RngState): [MatchAction | null, RngState] {
  const { session, table: t } = state;
  const match = matchOf(session);
  const auto = nextMatchAuto(match);
  if (auto) {
    if (auto.type === 'cutForDeal') return cutForDealAction(session, 5 + t.me);
    if (auto.type === 'cut') return [cutterOf(session.game) === t.me ? { type: 'cut', index: 3 } : null, rng];
    return [auto, rng];
  }
  if (!pendingInMatch(match).includes(t.me)) return [null, rng];
  return chooseMatchAction(match, t.me, 'medium', rng);
}

function playGame(seed: number, augments = true) {
  const log = new Log();
  let devices = [openTable(table(0, seed, augments)), openTable(table(1, seed, augments))];
  let rngs = [seedRng(seed + 1), seedRng(seed + 2)];
  let refused = 0;
  for (let turn = 0; turn < 4000; turn++) {
    devices = devices.map((d) => catchUp(d, log));
    if (devices[0].session.game.phase === 'gameOver') break;
    // Both decide from the same position, then both try to write: the second is too late.
    const wanted = devices.map((d, i) => {
      const [action, rng] = choose(d, rngs[i]);
      rngs = rngs.map((old, j) => (j === i ? rng : old));
      return action;
    });
    const at = log.moves.length;
    wanted.forEach((action, seat) => {
      if (action && log.write(at, seat, encodeAction(action)) === 'taken') refused++;
    });
    expect(log.moves.length, 'someone can always move').toBeGreaterThan(at);
  }
  return { log, devices, refused };
}

describe('two devices at a table', () => {
  test.each([1, 2, 3, 4, 5])('both see the same game, seed %i', (seed) => {
    const { devices, refused } = playGame(seed);
    const [a, b] = devices.map((d) => d.session);
    expect(a.game.phase).toBe('gameOver');
    expect(b.game).toEqual(a.game);
    expect(b.aug).toEqual(a.aug);
    expect(b.stats).toEqual(a.stats);
    expect(b.tally).toEqual(a.tally);
    expect(Math.max(...a.game.scores)).toBeGreaterThanOrEqual(121);
    // Each tells the story from its own seat.
    expect(a.me).toBe(0);
    expect(b.me).toBe(1);
    const result = (s: typeof a) => s.log.find((entry) => entry.kind === 'result')!.text;
    expect(result(a).startsWith('You win')).not.toBe(result(b).startsWith('You win'));
    // Steps nobody decides were offered by both devices, and only one of each counted.
    expect(refused).toBeGreaterThan(0);
  });

  test('plain cribbage works the same way', () => {
    const { devices } = playGame(11, false);
    expect(devices[1].session.game).toEqual(devices[0].session.game);
    expect(devices[0].session.aug.config.enabled).toBe(false);
  });

  test('a device that comes back replays to the same place', () => {
    const { log, devices } = playGame(6);
    const back = reduceTable(openTable(table(1, 6)), { type: 'moves', moves: log.moves, now: 9000 });
    expect(back.live).toBe(true);
    expect(back.shown).toBe(log.moves.length);
    expect(back.session.game).toEqual(devices[1].session.game);
    expect(back.session.counting).toBeNull();
    // Part-way through works too.
    const half = log.moves.slice(0, Math.floor(log.moves.length / 2));
    const early = reduceTable(openTable(table(0, 6)), { type: 'moves', moves: half, now: 9000 });
    const walked = catchUp(openTable(table(0, 6)), Object.assign(new Log(), { moves: half }));
    expect(early.session.game).toEqual(walked.session.game);
  });

  test('moves are shown one at a time once the table is live', () => {
    const log = new Log();
    let d = reduceTable(openTable(table(1, 9)), { type: 'moves', moves: [], now: 1 });
    expect(d.live).toBe(true);
    const [cut] = cutForDealAction(openTable(table(0, 9)).session, 4);
    log.write(0, 0, encodeAction(cut));
    log.write(1, 0, encodeAction({ type: 'deal' }));
    d = reduceTable(d, { type: 'moves', moves: log.moves, now: 2 });
    expect(d.shown).toBe(0);
    expect(nextMove(d)?.action).toEqual(cut);
    d = reduceTable(d, { type: 'advance', now: 3 });
    expect(d.session.game.phase).not.toBe('cutForDeal');
    expect(d.shown).toBe(1);
    expect(d.session.startedAt).toBe(1000);
    // The same moves read again change nothing; a gap is not taken.
    expect(reduceTable(d, { type: 'moves', moves: log.moves, now: 4 })).toBe(d);
    const gap = reduceTable(d, { type: 'moves', moves: [...log.moves, { n: 5, seat: 0, action: '{"type":"count"}', at: 0 }], now: 4 });
    expect(gap.moves).toHaveLength(2);
  });

  test('a move that cannot be read, or that is not the seat\'s to make, is skipped by both', () => {
    const seed = 7;
    const log = new Log();
    const start = openTable(table(0, seed));
    const [cut] = cutForDealAction(start.session, 4);
    log.write(0, 0, 'garbage');
    log.write(1, 1, encodeAction(cut));
    log.write(2, 0, encodeAction({ type: 'deal' }));
    let a = catchUp(start, log);
    let b = catchUp(openTable(table(1, seed)), log);
    expect(a.session.game.phase).toBe('discard');
    // Seat 1 tries to throw seat 0's cards, and to cut before anyone has thrown.
    const cards = a.session.game.hands[0].slice(0, 2).map((c) => c.id);
    log.write(3, 1, encodeAction({ type: 'discard', player: 0, cards }));
    log.write(4, 1, encodeAction({ type: 'cut', index: 2 }));
    log.write(5, 0, encodeAction({ type: 'newGame', seed: 99 }));
    a = catchUp(a, log);
    b = catchUp(b, log);
    expect(a.shown).toBe(6);
    expect(a.session.game.hands[0]).toHaveLength(6);
    expect(a.session.game.config.seed).toBe(seed);
    expect(b.session.game).toEqual(a.session.game);
  });

  test('who may make which move', () => {
    const { game, aug } = createMatch({ players: 2, seed: 3 }, { enabled: false });
    const match = { game, aug };
    expect(allowedFrom(match, 0, { type: 'cutForDeal', picks: [1, 2] })).toBe(true);
    expect(allowedFrom(match, 1, { type: 'cutForDeal', picks: [1, 2] })).toBe(true);
    expect(allowedFrom(match, 0, { type: 'cutForDeal' })).toBe(false);
    expect(allowedFrom(match, 0, { type: 'cutForDeal', picks: [2, 2] })).toBe(false);
    expect(allowedFrom(match, 0, { type: 'newGame', seed: 1 })).toBe(false);
    expect(allowedFrom(match, 0, { type: 'count' })).toBe(false);
  });

  test('a rematch starts a new game at the same table', () => {
    const { log, devices } = playGame(8);
    expect(devices[0].session.gameId).toBe('table-KQRT-0');
    log.write(log.moves.length, 1, encodeAction({ type: 'newGame', seed: 4242 }));
    const [a, b] = devices.map((d) => catchUp(d, log));
    expect(a.game).toBe(1);
    expect(a.session.gameId).toBe('table-KQRT-1');
    expect(a.session.game.phase).toBe('cutForDeal');
    expect(a.session.game.config.seed).toBe(4242);
    expect(a.session.game.scores).toEqual([0, 0]);
    expect(b.session.game).toEqual(a.session.game);
    expect(b.session.me).toBe(1);
  });

  test('ending stops play for both, at once, and nothing after it counts', () => {
    const seed = 12;
    const log = new Log();
    const [cut] = cutForDealAction(openTable(table(0, seed)).session, 4);
    log.write(0, 0, encodeAction(cut));
    log.write(1, 0, encodeAction({ type: 'deal' }));
    let a = catchUp(openTable(table(0, seed)), log);
    let b = catchUp(openTable(table(1, seed)), log);
    expect(a.ended).toBeNull();
    const cards = a.session.game.hands[0].slice(0, 2).map((c) => c.id);
    log.write(2, 0, encodeAction({ type: 'discard', player: 0, cards }));
    log.write(3, 1, encodeAction({ type: 'end' }));
    log.write(4, 0, encodeAction({ type: 'discard', player: 0, cards }));
    // Known as soon as it is read, even with a move still to show.
    b = reduceTable(b, { type: 'moves', moves: log.moves, now: 1 });
    expect(b.ended).toBe(1);
    expect(b.shown).toBe(2);
    expect(b.moves).toHaveLength(4);
    a = catchUp(a, log);
    b = catchUp(b, log);
    expect(a.ended).toBe(1);
    expect(a.shown).toBe(4);
    expect(a.session.game.phase).toBe('discard');
    expect(b.session.game).toEqual(a.session.game);
    // A device coming back finds the table ended.
    const back = reduceTable(openTable(table(0, seed)), { type: 'moves', moves: log.moves, now: 1 });
    expect(back.ended).toBe(1);
    expect(back.session.game).toEqual(a.session.game);
    // Either seat may end, at any point.
    expect(allowedFrom(matchOf(a.session), 0, { type: 'end' })).toBe(true);
    expect(allowedFrom(matchOf(a.session), 1, { type: 'end' })).toBe(true);
  });
});

describe('tables this device has sat at', () => {
  const HOUR = 60 * 60 * 1000;
  const now = 100 * 24 * HOUR;

  test('a table closes a day after it opens', () => {
    expect(tableClosed(now - TABLE_LIFE_MS + 1, now)).toBe(false);
    expect(tableClosed(now - TABLE_LIFE_MS, now)).toBe(true);
    expect(tableClosed(0, now)).toBe(false); // opening time not known yet
  });

  test('the way back is to the latest table still open', () => {
    let known = withTable([], 'BBBB', now - 30 * HOUR);
    known = withTable(known, 'CCCC', now - 3 * HOUR);
    known = withTable(known, 'DDDD', now - HOUR);
    expect(openTableOf(known, now)).toBe('DDDD');
    known = withEnded(known, 'DDDD');
    expect(openTableOf(known, now)).toBe('CCCC');
    expect(openTableOf(withEnded(known, 'CCCC'), now)).toBe('');
    expect(openTableOf(known, now + 22 * HOUR)).toBe('');
    // Sitting down again moves a table to the front without repeating it.
    expect(withTable(known, 'BBBB', now).map((t) => t.code)).toEqual(['BBBB', 'DDDD', 'CCCC']);
  });

  test('only tables past their day are cleared away', () => {
    const known = [
      { code: 'BBBB', at: now - 26 * HOUR, ended: false },
      { code: 'CCCC', at: now - 24.5 * HOUR, ended: true }, // inside the hour of grace
      { code: 'DDDD', at: now - HOUR, ended: true },
    ];
    expect(closedTables(known, now)).toEqual(['BBBB']);
    expect(closedTables(known, now + HOUR)).toEqual(['BBBB', 'CCCC']);
  });

  test('the list does not grow without end', () => {
    let known = [] as ReturnType<typeof withTable>;
    for (let i = 0; i < 50; i++) known = withTable(known, `T${i}`, now + i);
    expect(known).toHaveLength(20);
    expect(known[0].code).toBe('T49');
  });
});
