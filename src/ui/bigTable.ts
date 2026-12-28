// A big table shared by several phones, as one of them sees it. The moves
// stored for the table are the game: every phone applies the same ones in the
// same order, computer players included, and so sees the same table. Pure:
// reading and writing is in components/BigTableGame.tsx.

import { BIG_BRAIN } from '../ai/big';
import { decodeDeck, fillDeck, houseDeck } from '../augments';
import { BigConfig, BigState, SeatPlayer, applyBig, createBig, owed, runBig } from '../big';
import type { RoomMove, TableInfo } from '../cloud';
import { ABSENT_MS, BigMove, decodeBig } from '../online';
import { Showing, computerNames } from './big';
import { tr } from '../text';

export interface BigTableState {
  /** The table as it stood when the game began. */
  info: TableInfo | null;
  /** How many people play. 0 until the game begins. */
  people: number;
  /** On screen first, then what is waiting to be shown. Empty until the game begins. */
  line: Showing[];
  /** How many of the table's moves have been taken in. */
  known: number;
  /** For each seat, when what it owes began to keep the table waiting, by the server's clock. 0 if it owes nothing. */
  since: number[];
  /** 0, then 1 after a rematch, and so on. */
  game: number;
  /** False until the moves have been read once: what was played before then is not shown step by step. */
  live: boolean;
}

export const newBigTable = (): BigTableState => ({ info: null, people: 0, line: [], known: 0, since: [], game: 0, live: false });

const LEVELS: SeatPlayer[] = ['easy', 'medium', 'hard'];
const levelOf = (info: TableInfo) => (LEVELS.includes(info.level as SeatPlayer) ? info.level : 'medium') as 'easy' | 'medium' | 'hard';

/** What everyone is called. Someone who gave no name is numbered. */
export const tableNames = (info: TableInfo, people: number): string[] => [
  ...info.names.slice(0, people).map((name, i) => name || tr('Player {n}', { n: i + 1 })),
  ...computerNames(info.seed, Math.max(0, info.size - people)),
];

export function tableConfig(info: TableInfo, people: number, seed: number): BigConfig {
  const level = levelOf(info);
  const quick = (seat: number) => fillDeck([], (seed % 1e6) * 9 + seat);
  const own = info.kind === 'decks' || info.kind === 'open';
  return {
    seats: Array.from({ length: info.size }, (_, seat) => (seat < people ? 'person' : level)), target: 121, seed,
    decks: info.kind === 'off' ? null : Array.from({ length: info.size }, (_, seat) => (
      !own ? quick(seat) : seat < people ? decodeDeck(info.decks[seat] ?? '') ?? quick(seat) : houseDeck(level, seed + seat).cards)),
  };
}

const latest = (state: BigTableState): BigState => state.line[state.line.length - 1].state;
const run = (state: BigState): Showing[] => runBig(state, BIG_BRAIN).map((s) => ({ state: s, by: -1 }));

/** The people a table is waiting for. */
export const keeping = (state: BigState): number[] => (state.phase === 'over' ? [] : owed(state).filter((seat) => state.seats[seat] === 'person'));

/** The states a stored move leads to. None if it may not be made: every phone judges it alike. */
function follow(state: BigTableState, move: BigMove, at: number): Showing[] {
  const now = latest(state);
  if (move.type === 'start') return [];
  if (move.type === 'again') {
    if (now.phase !== 'over' || now.seats[move.seat] !== 'person') return [];
    let next = createBig(tableConfig(state.info!, state.people, move.seed));
    // Whoever has gone is still gone, though they may come back.
    now.seats.forEach((player, seat) => { if (seat < state.people && player !== 'person') next = applyBig(next, { type: 'leave', seat }); });
    return [{ state: next, by: -1 }, ...run(next)];
  }
  if (move.type === 'absent' && !(now.seats[move.seat] === 'person' && state.since[move.who] > 0 && at - state.since[move.who] >= ABSENT_MS)) return [];
  const action = move.type === 'absent' ? { type: 'leave' as const, seat: move.who } : move;
  try {
    const next = applyBig(now, action);
    return [{ state: next, by: action.seat }, ...run(next)];
  } catch {
    return [];
  }
}

export type BigTableEvent = { type: 'read'; info: TableInfo; moves: RoomMove[] } | { type: 'advance' };

export function reduceBigTable(before: BigTableState, event: BigTableEvent): BigTableState {
  if (event.type === 'advance') return before.line.length > 1 ? { ...before, line: before.line.slice(1) } : before;
  let state = before;
  for (const stored of [...event.moves].sort((a, b) => a.n - b.n)) {
    if (stored.n !== state.known) continue; // known already, or a gap still to be filled
    state = { ...state, known: state.known + 1 };
    const move = decodeBig(stored.action, stored.seat);
    if (state.line.length === 0) {
      // Nothing counts before the start, and the start names who is in.
      if (move?.type !== 'start' || move.people > event.info.uids.length || move.people > event.info.size) continue;
      const first = createBig(tableConfig(event.info, move.people, event.info.seed));
      state = { ...state, info: event.info, people: move.people, line: [{ state: first, by: -1 }, ...run(first)] };
      state.since = first.scores.map((_s, seat) => (keeping(latest(state)).includes(seat) ? stored.at : 0));
      continue;
    }
    if (!move || stored.seat >= state.people) continue;
    const steps = follow(state, move, stored.at);
    if (steps.length === 0) continue;
    const { since } = state;
    state = { ...state, line: [...state.line, ...steps], game: state.game + (move.type === 'again' ? 1 : 0) };
    const waiting = keeping(latest(state));
    // A seat that owed before and has not moved still owes the same decision.
    state.since = since.map((from, seat) => (!waiting.includes(seat) ? 0 : from > 0 && seat !== stored.seat && move.type !== 'again' ? from : stored.at));
  }
  if (state === before && state.live) return before;
  // First read: straight to where the game stands.
  return state.live ? state : { ...state, live: true, line: state.line.slice(-1) };
}
