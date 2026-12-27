import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { chooseMatchAction } from '../src/ai';
import { bestCrib } from '../src/ai/big';
import { STARTER_DECK, encodeDeck } from '../src/augments';
import { BigState, placeOf } from '../src/big';
import type { RoomMove, TableInfo } from '../src/cloud';
import { ABSENT_MS, BigMove, decodeBig, encodeBig } from '../src/online';
import { BigTableState, keeping, newBigTable, reduceBigTable, tableNames } from '../src/ui/bigTable';
import { seedRng } from '../src/engine/rng';

const info = (people: number, size: number, kind = 'decks', seed = 77): TableInfo => ({
  code: 'KQRT', uids: Array.from({ length: people }, (_, i) => `u${i}`), names: Array.from({ length: people }, (_, i) => (i === 1 ? '' : `P${i}`)),
  decks: Array.from({ length: people }, () => encodeDeck(STARTER_DECK.cards)), size, level: 'medium', kind, seed, build: 'x', createdAt: 0,
});

/** The table's list of moves, as the database keeps it: numbered, append-only, with the server's time. */
class Log {
  moves: RoomMove[] = [];
  now = 1_000_000;
  write(seat: number, move: BigMove | string, n = this.moves.length): 'ok' | 'taken' {
    if (n !== this.moves.length) return 'taken';
    this.now += 500;
    this.moves.push({ n, seat, action: typeof move === 'string' ? move : encodeBig(move), at: this.now });
    return 'ok';
  }
}
const read = (state: BigTableState, table: TableInfo, log: Log) => reduceBigTable(state, { type: 'read', info: table, moves: log.moves });
const stand = (state: BigTableState): BigState => state.line[state.line.length - 1].state;

/** What a sensible person at this seat would do. */
function decide(state: BigState, seat: number): BigMove {
  if (state.phase === 'summary') return { type: 'ready', seat };
  if (state.phase === 'crib') return { type: 'crib', seat, cards: bestCrib(state.choosing.find((c) => c.seat === seat)!.cards).map((c) => c.id) };
  const { group, player } = placeOf(state, seat);
  const [action] = chooseMatchAction(state.groups[group].match, player, 'medium', seedRng(seat));
  return { type: 'move', seat, action: action as Extract<BigMove, { type: 'move' }>['action'] };
}

/** Plays a game between phones, all of them trying to move at once. */
function play(table: TableInfo, until: (s: BigState) => boolean = (s) => s.phase === 'over') {
  const people = table.uids.length;
  const log = new Log();
  log.write(0, { type: 'start', people });
  let phones = table.uids.map(() => newBigTable());
  let refused = 0;
  for (let turn = 0; turn < 3000; turn++) {
    phones = phones.map((p) => read(p, table, log));
    if (until(stand(phones[0]))) break;
    const n = log.moves.length;
    const waiting = keeping(stand(phones[0]));
    expect(waiting.length, 'someone can always move').toBeGreaterThan(0);
    // Each decides from what its own phone shows.
    for (const seat of waiting) if (log.write(seat, decide(stand(phones[seat]), seat), n) === 'taken') refused++;
  }
  return { log, phones, refused, people };
}

describe('several phones at a big table', () => {
  test.each([[2, 3, 'decks'], [3, 7, 'quick'], [5, 5, 'off'], [8, 8, 'decks']] as const)('%i people at a table of %i (%s) all see the same game', (people, size, kind) => {
    const table = info(people, size, kind);
    const { log, phones, refused } = play(table);
    expect(stand(phones[0]).phase).toBe('over');
    for (const phone of phones) expect(stand(phone)).toEqual(stand(phones[0]));
    // Two people moving at once is an everyday thing: the second simply goes again.
    if (people > 2) expect(refused).toBeGreaterThan(0);
    // A phone that comes back reads the whole list and stands where the others do.
    const back = read(newBigTable(), table, log);
    expect(back.line).toHaveLength(1);
    expect(back.line[0].state).toEqual(stand(phones[0]));
  });

  test('moves out of turn, for another seat, or that make no sense are skipped by everyone', () => {
    const table = info(2, 4);
    const { log, phones } = play(table, (s) => s.phase === 'peg');
    const before = stand(phones[0]);
    const [first] = keeping(before);
    const idle = 1 - first;
    if (!keeping(before).includes(idle)) log.write(idle, decide({ ...before }, first));
    log.write(first, { type: 'crib', seat: first, cards: ['AS', '2S', '3S', '4S'] });
    log.write(first, 'nonsense');
    log.write(3, decide(before, first)); // a computer's seat
    log.write(first, { type: 'start', people: 2 });
    log.write(first, { type: 'again', seat: first, seed: 5 });
    log.write(first, { type: 'return', seat: first });
    const after = phones.map((p) => read(p, table, log));
    for (const phone of after) expect(stand(phone)).toEqual(before);
    expect(after[0].known).toBe(log.moves.length);
  });

  test('the computer takes over only from someone who has really kept the table waiting, and gives the seat back', () => {
    const table = info(3, 6);
    const { log, phones } = play(table, (s) => s.phase === 'throw' && keeping(s).length > 0 && s.round === 2);
    const slow = keeping(stand(phones[0]))[0];
    const other = (slow + 1) % 3;
    log.write(other, { type: 'absent', seat: other, who: slow });
    let phone = read(phones[0], table, log);
    expect(stand(phone).seats[slow]).toBe('person');
    log.now += ABSENT_MS;
    log.write(other, { type: 'absent', seat: other, who: slow });
    phone = read(phone, table, log);
    expect(stand(phone).seats[slow]).toBe('medium');
    log.write(slow, { type: 'return', seat: slow });
    phone = read(phone, table, log);
    expect(stand(phone).seats[slow]).toBe('person');
  });

  test('nothing counts before the start, and only the people named in it play', () => {
    const table = info(3, 5);
    const log = new Log();
    log.write(1, { type: 'start', people: 3 });
    log.write(0, { type: 'start', people: 4 }); // more than are sitting
    expect(read(newBigTable(), table, log).line).toHaveLength(0);
    log.write(0, { type: 'start', people: 2 });
    const state = read(newBigTable(), table, log);
    expect(stand(state).config.seats).toEqual(['person', 'person', 'medium', 'medium', 'medium']);
    expect(tableNames(table, 2).slice(0, 2)).toEqual(['P0', 'Player 2']);
    expect(tableNames(table, 2)).toHaveLength(5);
  });

  test('another game begins at the same table, with whoever left still away', () => {
    const table = info(3, 4, 'off');
    const { log, phones } = play(table);
    log.write(2, { type: 'leave', seat: 2 });
    log.write(1, { type: 'again', seat: 1, seed: 99 });
    const after = phones.map((p) => read(p, table, log));
    expect(after[0].game).toBe(1);
    expect(stand(after[0])).toMatchObject({ round: 1, config: { seed: 99 }, seats: ['person', 'person', 'medium', 'medium'] });
    expect(stand(after[1])).toEqual(stand(after[0]));
  });

  test('a new move is shown step by step, not all at once', () => {
    const table = info(2, 4);
    const { log, phones } = play(table, (s) => s.phase === 'peg');
    let phone = { ...phones[0], line: phones[0].line.slice(-1) };
    const [seat] = keeping(stand(phone));
    log.write(seat, decide(stand(phone), seat));
    phone = read(phone, table, log);
    expect(phone.line.length).toBeGreaterThan(1);
    expect(phone.line[1].by).toBe(seat);
    const length = phone.line.length;
    expect(reduceBigTable(phone, { type: 'advance' }).line).toHaveLength(length - 1);
  });
});

describe('big table moves as text', () => {
  const moves: BigMove[] = [
    { type: 'move', seat: 5, action: { type: 'play', player: 2, card: 'KD' } }, { type: 'move', seat: 1, action: { type: 'discard', player: 0, cards: ['5H', 'JD'] } },
    { type: 'crib', seat: 3, cards: ['5H', 'JD', 'AS', '10C'] }, { type: 'ready', seat: 7 }, { type: 'leave', seat: 2 }, { type: 'return', seat: 2 },
    { type: 'absent', seat: 1, who: 4 }, { type: 'again', seat: 1, seed: 12 },
  ];
  test.each(moves)('$type survives the trip', (move) => {
    expect(decodeBig(encodeBig(move), (move as { seat: number }).seat)).toEqual(move);
  });
  test.each(['null', '[]', '{"type":"move"}', '{"type":"move","action":{"type":"cut","index":3}}', '{"type":"move","action":{"type":"play","player":3,"card":"KD"}}',
    '{"type":"crib","cards":["5H"]}', '{"type":"absent","who":1}', '{"type":"start","people":9}', '{"type":"end"}'])('%s is not a move', (text) => {
    expect(decodeBig(text, 1)).toBeNull();
  });
});

test('the database rules keep big tables to the same sizes and kinds, and moves to those who sit there', () => {
  const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
  const block = rules.slice(rules.indexOf('match /tables/{table}'));
  expect(block).toContain("data.size >= 3 && request.resource.data.size <= 8");
  expect(block).toContain("in ['decks', 'open', 'quick', 'off']");
  expect(block).toContain('data().uids[request.resource.data.seat] == request.auth.uid');
  expect(block).not.toContain('allow list');
  // Every bracket that opens closes.
  for (const [open, close] of ['{}', '()', '[]']) {
    expect(rules.split(open).length, open).toBe(rules.split(close).length);
  }
});
