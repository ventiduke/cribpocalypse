import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { chooseMatchAction } from '../src/ai';
import { MatchAction, createMatch, nextMatchAuto, pendingInMatch, HOUSE_DECKS, STARTER_DECK, encodeDeck } from '../src/augments';
import type { RoomMove } from '../src/cloud';
import { cutterOf } from '../src/engine/game';
import { RngState, seedRng } from '../src/engine/rng';
import {
  CODE_LENGTH, CODE_LETTERS, PRESENCE_LIMIT_MS, TABLE_LIFE_MS, TURN_TIMERS, TableAction, allowedFrom, cleanCode, cleanName,
  cleanTimer, decodeAction, encodeAction, isCode, ranOut, stillThere, tableClosed, tableCode,
} from '../src/online';
import { closedTables, openTableOf, withEnded, withTable } from '../src/ui/storage';
import { cutForDealAction, matchOf } from '../src/ui/session';
import { Table, TableState, defaultMove, nextMove, openTable, owing, reduceTable, setupOwed, tableReady } from '../src/ui/table';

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
    { type: 'drop', player: 1, uids: [4, 9] },
    { type: 'choose', player: 1, uid: 31 },
    { type: 'augment', player: 0, uid: 8, card: '7H' },
    { type: 'setup', player: 0, deck: null },
    { type: 'setup', player: 0, deck: encodeDeck(STARTER_DECK.cards), open: true },
    { type: 'setup', player: 1, deck: encodeDeck(STARTER_DECK.cards) },
    { type: 'augment', player: 1, uid: 7, replace: 3 },
    { type: 'play', player: 0, card: 'AD', high: true },
    { type: 'showCrib' },
    { type: 'hiddenCard', player: 1, swap: false },
    { type: 'newGame', seed: 12345 },
    { type: 'end' },
    { type: 'timeout' },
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
  // The player who opened the table has said this is a quick game.
  moves: RoomMove[] = [{ n: 0, seat: 0, action: encodeAction({ type: 'setup', player: 0, deck: null }), at: 999 }];
  /** The server's clock. A test that cares about time moves it on. */
  now = 0;
  write(n: number, seat: number, action: string): 'ok' | 'taken' {
    if (n !== this.moves.length) return 'taken';
    this.moves.push({ n, seat, action, at: this.now || 1000 + n });
    return 'ok';
  }
}

const table = (me: number, seed: number, augments = true, timer = 0): Table => ({ code: 'KQRT', me, seed, augments, opponent: '', opponentId: '', openedAt: 0, timer });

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

function playGame(seed: number, augments = true, log = new Log()) {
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

  test.each([1, 2, 3])('each brings a deck of their own, seed %i', (seed) => {
    const log = new Log();
    log.moves = [];
    const decks = [STARTER_DECK.cards, HOUSE_DECKS[2].cards];
    decks.forEach((deck, player) => log.write(player, player, encodeAction({ type: 'setup', player, deck: encodeDeck(deck) })));
    const { devices } = playGame(seed, true, log);
    const [a, b] = devices.map((d) => d.session);
    expect(a.game.phase).toBe('gameOver');
    expect(b.game).toEqual(a.game);
    expect(b.aug).toEqual(a.aug);
    expect(a.aug.config.delivery).toBe('ownDecks');
    expect(a.aug.config.decks.map((d) => [...d].sort())).toEqual(decks.map((d) => [...d].sort()));
    // The decks stay for a rematch.
    log.write(log.moves.length, 1, encodeAction({ type: 'newGame', seed: 77 }));
    expect(catchUp(devices[0], log).session.aug.config.decks).toEqual(a.aug.config.decks);
  });

  test('nothing is played until it is settled what is brought to the table', () => {
    const log = new Log();
    log.moves = [];
    const good = encodeDeck(STARTER_DECK.cards);
    const at = () => catchUp(openTable(table(1, 5)), log);
    const [cut] = cutForDealAction(openTable(table(0, 5)).session, 4);
    expect(setupOwed(at())).toBe(0);
    // Too early: a cut, and the other player speaking first. Neither counts.
    log.write(0, 1, encodeAction(cut));
    log.write(1, 1, encodeAction({ type: 'setup', player: 1, deck: null }));
    expect(setupOwed(at())).toBe(0);
    expect(at().session.game.phase).toBe('cutForDeal');
    log.write(2, 0, encodeAction({ type: 'setup', player: 0, deck: good }));
    expect(setupOwed(at())).toBe(1);
    expect(tableReady(at())).toBe(false);
    // Too few cards, or too many of one: not a deck.
    log.write(3, 1, encodeAction({ type: 'setup', player: 1, deck: encodeDeck(STARTER_DECK.cards.slice(1)) }));
    log.write(4, 1, encodeAction({ type: 'setup', player: 1, deck: encodeDeck(new Array(9).fill('captain')) }));
    expect(setupOwed(at())).toBe(1);
    log.write(5, 1, encodeAction({ type: 'setup', player: 1, deck: good }));
    expect(tableReady(at())).toBe(true);
    // Once settled it cannot be changed.
    log.write(6, 0, encodeAction({ type: 'setup', player: 0, deck: null }));
    expect(at().own).toBe(true);
    log.write(7, 0, encodeAction(cut));
    expect(at().session.game.phase).not.toBe('cutForDeal');
  });

  test('only whoever opened the table can unlock all cards at it', () => {
    const deck = encodeDeck(STARTER_DECK.cards);
    const seen = (open: boolean[]) => {
      const log = new Log();
      log.moves = [];
      open.forEach((on, player) => log.write(player, player, encodeAction({ type: 'setup', player, deck, ...(on ? { open: true as const } : {}) })));
      return reduceTable(openTable(table(1, 9)), { type: 'moves', moves: log.moves, now: 1 }).open;
    };
    expect(seen([true])).toBe(true);
    expect(seen([true, false])).toBe(true);
    expect(seen([false])).toBe(false);
    expect(seen([false, true])).toBe(false);
  });

  test('decks that arrive while a phone waits at the table are taken in at once', () => {
    const log = new Log();
    log.moves = [];
    const deck = encodeDeck(STARTER_DECK.cards);
    let d = reduceTable(openTable(table(1, 9)), { type: 'moves', moves: [], now: 1 });
    log.write(0, 0, encodeAction({ type: 'setup', player: 0, deck }));
    d = reduceTable(d, { type: 'moves', moves: log.moves, now: 2 });
    expect(setupOwed(d)).toBe(1);
    log.write(1, 1, encodeAction({ type: 'setup', player: 1, deck }));
    d = reduceTable(d, { type: 'moves', moves: log.moves, now: 3 });
    expect(tableReady(d)).toBe(true);
    expect(d.session.aug.config.delivery).toBe('ownDecks');
    // From here on moves wait to be shown, as always.
    const [cut] = cutForDealAction(d.session, 4);
    log.write(2, 0, encodeAction(cut));
    d = reduceTable(d, { type: 'moves', moves: log.moves, now: 4 });
    expect(nextMove(d)?.action).toEqual(cut);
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
    let d = reduceTable(openTable(table(1, 9)), { type: 'moves', moves: log.moves, now: 1 });
    expect(d.live).toBe(true);
    const [cut] = cutForDealAction(openTable(table(0, 9)).session, 4);
    log.write(1, 0, encodeAction(cut));
    log.write(2, 0, encodeAction({ type: 'deal' }));
    d = reduceTable(d, { type: 'moves', moves: log.moves, now: 2 });
    expect(d.shown).toBe(1);
    expect(nextMove(d)?.action).toEqual(cut);
    d = reduceTable(d, { type: 'advance', now: 3 });
    expect(d.session.game.phase).not.toBe('cutForDeal');
    expect(d.shown).toBe(2);
    expect(d.session.startedAt).toBe(1001);
    // The same moves read again change nothing; a gap is not taken.
    expect(reduceTable(d, { type: 'moves', moves: log.moves, now: 4 })).toBe(d);
    const gap = reduceTable(d, { type: 'moves', moves: [...log.moves, { n: 6, seat: 0, action: '{"type":"count"}', at: 0 }], now: 4 });
    expect(gap.moves).toHaveLength(3);
  });

  test('a move that cannot be read, or that is not the seat\'s to make, is skipped by both', () => {
    const seed = 7;
    const log = new Log();
    const start = openTable(table(0, seed));
    const [cut] = cutForDealAction(start.session, 4);
    log.write(1, 0, 'garbage');
    log.write(2, 1, encodeAction(cut));
    log.write(3, 0, encodeAction({ type: 'deal' }));
    let a = catchUp(start, log);
    let b = catchUp(openTable(table(1, seed)), log);
    expect(a.session.game.phase).toBe('discard');
    // Seat 1 tries to throw seat 0's cards, and to cut before anyone has thrown.
    const cards = a.session.game.hands[0].slice(0, 2).map((c) => c.id);
    log.write(4, 1, encodeAction({ type: 'discard', player: 0, cards }));
    log.write(5, 1, encodeAction({ type: 'cut', index: 2 }));
    log.write(6, 0, encodeAction({ type: 'newGame', seed: 99 }));
    a = catchUp(a, log);
    b = catchUp(b, log);
    expect(a.shown).toBe(7);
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
    log.write(1, 0, encodeAction(cut));
    log.write(2, 0, encodeAction({ type: 'deal' }));
    let a = catchUp(openTable(table(0, seed)), log);
    let b = catchUp(openTable(table(1, seed)), log);
    expect(a.ended).toBeNull();
    const cards = a.session.game.hands[0].slice(0, 2).map((c) => c.id);
    log.write(3, 0, encodeAction({ type: 'discard', player: 0, cards }));
    log.write(4, 1, encodeAction({ type: 'end' }));
    log.write(5, 0, encodeAction({ type: 'discard', player: 0, cards }));
    // Known as soon as it is read, even with a move still to show.
    b = reduceTable(b, { type: 'moves', moves: log.moves, now: 1 });
    expect(b.ended).toBe(1);
    expect(b.shown).toBe(3);
    expect(b.moves).toHaveLength(5);
    a = catchUp(a, log);
    b = catchUp(b, log);
    expect(a.ended).toBe(1);
    expect(a.shown).toBe(5);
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

describe('a turn timer', () => {
  const SECOND = 1000;
  const T0 = 1_700_000_000_000;

  /** A table with a 30 second timer, dealt, with both players owing their throw since T0. */
  function dealt(seed = 12, timer = 30) {
    const log = new Log();
    log.now = T0 - 5 * SECOND;
    const [cut] = cutForDealAction(openTable(table(0, seed)).session, 4);
    log.write(1, 0, encodeAction(cut));
    log.now = T0;
    log.write(2, 0, encodeAction({ type: 'deal' }));
    const both = () => [0, 1].map((me) => catchUp(openTable(table(me, seed, true, timer)), log));
    return { log, both };
  }

  test('the lengths a table can have', () => {
    expect([...TURN_TIMERS]).toEqual([0, 30, 60, 120]);
    expect([30, 60, 120, 0, 45, '60', undefined, -30].map(cleanTimer)).toEqual([30, 60, 120, 0, 0, 0, 0, 0]);
    expect(ranOut(T0, T0 + 30 * SECOND, 30)).toBe(true);
    expect(ranOut(T0, T0 + 30 * SECOND - 1, 30)).toBe(false);
    expect(ranOut(T0, T0 + 3600 * SECOND, 0)).toBe(false);
    expect(ranOut(0, T0, 30)).toBe(false);
  });

  test('each decision is timed from the move that left it waiting', () => {
    const { log, both } = dealt();
    let [a] = both();
    expect(owing(a.session)).toEqual([0, 1]);
    expect(a.owedSince).toEqual([T0, T0]);
    // One player throwing does not give the other more time.
    log.now = T0 + 10 * SECOND;
    log.write(3, 0, encodeAction(defaultMove(a.session, 0)!));
    [a] = both();
    expect(owing(a.session)).toEqual([1]);
    expect(a.owedSince).toEqual([0, T0]);
    // A new decision starts a new clock.
    log.now = T0 + 20 * SECOND;
    log.write(4, 1, encodeAction(defaultMove(a.session, 1)!));
    [a] = both();
    const next = owing(a.session);
    expect(next).toHaveLength(1);
    expect(a.owedSince[next[0]]).toBe(T0 + 20 * SECOND);
    expect(a.owedSince[1 - next[0]]).toBe(0);
  });

  test('a time-out counts only once the time is up, and both phones agree', () => {
    const { log, both } = dealt();
    // A second too soon: skipped by both, and the clock does not restart.
    log.now = T0 + 29 * SECOND;
    log.write(3, 0, encodeAction({ type: 'timeout' }));
    let [a, b] = both();
    expect(a.shown).toBe(4);
    expect(owing(a.session)).toEqual([0, 1]);
    expect(a.owedSince).toEqual([T0, T0]);
    expect(a.timedOut).toBeNull();
    // On time: the game throws for the other player.
    log.now = T0 + 30 * SECOND;
    log.write(4, 0, encodeAction({ type: 'timeout' }));
    [a, b] = both();
    expect(owing(a.session)).toEqual([0]);
    expect(a.session.game.hands[1]).toHaveLength(4);
    expect(a.timedOut).toEqual({ seat: 1, move: 4 });
    expect(b.session.game).toEqual(a.session.game);
    expect(b.timedOut).toEqual(a.timedOut);
    // It is the other player's move that is made, never the writer's own.
    log.now = T0 + 90 * SECOND;
    log.write(5, 1, encodeAction({ type: 'timeout' }));
    [a, b] = both();
    expect(owing(a.session)).not.toContain(0);
    expect(a.timedOut).toEqual({ seat: 0, move: 5 });
    expect(b.session.game).toEqual(a.session.game);
  });

  test('a time-out means nothing at a table without a timer, or when nobody is waited for', () => {
    const { log, both } = dealt(12, 0);
    log.now = T0 + 3600 * SECOND;
    log.write(3, 0, encodeAction({ type: 'timeout' }));
    const [a] = both();
    expect(owing(a.session)).toEqual([0, 1]);
    expect(a.timedOut).toBeNull();
    expect(allowedFrom(matchOf(a.session), 0, { type: 'timeout' })).toBe(false);
    // Before the deal nobody owes anything.
    const fresh = openTable(table(0, 12, true, 30));
    expect(owing(fresh.session)).toEqual([]);
    expect(defaultMove(fresh.session, 0)).toBeNull();
  });

  test.each([3, 8])('a player who never moves is played for until the game ends, seed %i', (seed) => {
    const log = new Log();
    log.now = T0;
    let devices = [openTable(table(0, seed, true, 30)), openTable(table(1, seed, true, 30))];
    let rng = seedRng(seed);
    let forced = 0;
    for (let turn = 0; turn < 4000; turn++) {
      devices = devices.map((d) => catchUp(d, log));
      const [a] = devices;
      if (a.session.game.phase === 'gameOver') break;
      const at = log.moves.length;
      // Seat 0 plays and takes the steps nobody decides. Seat 1 has put the phone down.
      let action: TableAction | null;
      [action, rng] = choose(a, rng);
      if (action) {
        log.now += 2 * SECOND;
      } else {
        expect(owing(a.session)).toEqual([1]);
        // The game would never play an augment for them.
        expect(['discard', 'play', 'pass', 'give', 'cut', 'drop', 'hiddenCard', 'choose']).toContain(defaultMove(a.session, 1)!.type);
        log.now = a.owedSince[1] + 30 * SECOND;
        action = { type: 'timeout' };
        forced++;
      }
      log.write(at, 0, encodeAction(action));
    }
    devices = devices.map((d) => catchUp(d, log));
    expect(devices[0].session.game.phase).toBe('gameOver');
    expect(devices[1].session.game).toEqual(devices[0].session.game);
    expect(forced).toBeGreaterThan(20);
    // A phone that comes back later replays to the same place.
    const back = catchUp(openTable(table(1, seed, true, 30)), log);
    expect(back.session.game).toEqual(devices[0].session.game);
  });

  test('the database rules allow the same timers, and each player to say only that they are here', () => {
    const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
    const room = rules.slice(rules.indexOf('match /rooms/{room}'), rules.indexOf('match /moves/{move}'));
    expect(room).toContain(`request.resource.data.timer in [${TURN_TIMERS.filter((t) => t > 0).join(', ')}]`);
    expect(room).toContain("affectedKeys().hasOnly(['hostSeen'])");
    expect(room).toContain('request.resource.data.hostSeen == request.time');
    expect(room).toContain("affectedKeys().hasOnly(['guestSeen'])");
    expect(room).toContain('request.resource.data.guestSeen == request.time');
    // A table with no timer is stored exactly as before, so it opens under older rules too.
    expect(room).toMatch(/hasAll\(\[\s*'v', 'host', 'guest', 'hostName', 'guestName', 'seed', 'augments', 'build', 'createdAt'\]\)/);
  });

  test('a phone counts as at the table for a while after it last said so', () => {
    expect(stillThere(T0, T0 + PRESENCE_LIMIT_MS - 1)).toBe(true);
    expect(stillThere(T0, T0 + PRESENCE_LIMIT_MS)).toBe(false);
    expect(stillThere(0, T0)).toBe(false);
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
