// A table shared by two phones, as one of them sees it. The moves stored for
// the table are the game; this file replays them into a play session. It is
// pure: reading and writing the moves lives in components/TableGame.tsx.

import type { RoomMove } from '../cloud';
import { MatchAction } from '../augments';
import { TableAction, allowedFrom, decodeAction } from '../online';
import { Session, SessionAction, matchOf, newSession, reduceSession } from './session';

/** What a device needs to know to sit down at a table. */
export interface Table {
  code: string;
  /** This device's seat: 0 opened the table, 1 joined it. */
  me: number;
  seed: number;
  augments: boolean;
  /** What the other player calls themselves, if anything. */
  opponent: string;
  /** The other player's id, so a finished game counts on the boards for both. */
  opponentId: string;
  /** When the table was opened, in milliseconds, or 0 if not known. Tables close a day after. */
  openedAt: number;
}

export interface TableMove {
  seat: number;
  /** Null for a move that could not be read. Both devices skip it. */
  action: TableAction | null;
  at: number;
}

export interface TableState {
  table: Table;
  session: Session;
  /** Which game at this table this is: 0, then 1 after a rematch, and so on. */
  game: number;
  /** Every move read so far, in order. */
  moves: TableMove[];
  /** How many of them this screen has shown. It can lag behind while a hand is being counted. */
  shown: number;
  /** False until the moves have been read once. Whatever was played before then is not replayed step by step. */
  live: boolean;
  /** The seat that ended play at this table, or null while it is open. Known as soon as it is read, not when shown. */
  ended: number | null;
}

export type TableEvent =
  /** Everything stored for the table, as just read. */
  | { type: 'moves'; moves: RoomMove[]; now: number }
  /** Show the next move that is waiting. */
  | { type: 'advance'; now: number }
  /** Something only this screen cares about, such as closing a count. */
  | { type: 'local'; action: SessionAction };

function tableSession(table: Table, seed: number, game: number): Session {
  return newSession(seed, table.augments, `table-${table.code}-${game}`, 0, table.me, true);
}

export function openTable(table: Table): TableState {
  return { table, session: tableSession(table, table.seed, 0), game: 0, moves: [], shown: 0, live: false, ended: null };
}

/** The next move waiting to be shown, or null when this screen is up to date. */
export function nextMove(state: TableState): TableMove | null {
  return state.live && state.shown < state.moves.length ? state.moves[state.shown] : null;
}

function show(state: TableState, now: number): TableState {
  const move = state.moves[state.shown];
  let { session, game } = state;
  const action = move.action;
  // A move its seat may not make is skipped: both devices judge it the same way.
  if (action && action.type !== 'end' && allowedFrom(matchOf(session), move.seat, action)) {
    if (action.type === 'newGame') {
      game += 1;
      session = tableSession(state.table, action.seed, game);
    } else {
      session = reduceSession(session, { type: 'engine', action: action as MatchAction });
    }
    if (!session.startedAt) session = { ...session, startedAt: move.at || now };
  }
  return { ...state, session, game, shown: state.shown + 1 };
}

export function reduceTable(state: TableState, event: TableEvent): TableState {
  switch (event.type) {
    case 'moves': {
      // Moves are numbered from 0 with no gaps; take the ones that carry on from what is known.
      const moves = [...state.moves];
      let ended = state.ended;
      for (const move of [...event.moves].sort((a, b) => a.n - b.n)) {
        // Once a table is ended, nothing written after that counts.
        if (ended !== null || move.n !== moves.length) continue;
        const action = decodeAction(move.action);
        moves.push({ seat: move.seat, action, at: move.at });
        if (action?.type === 'end') ended = move.seat;
      }
      if (state.live) return moves.length === state.moves.length ? state : { ...state, moves, ended };
      // First read: go straight to where the game stands.
      let next: TableState = { ...state, moves, ended };
      while (next.shown < moves.length) {
        next = show(next, event.now);
        if (next.session.counting) next = { ...next, session: reduceSession(next.session, { type: 'ackCount' }) };
      }
      return { ...next, live: true, session: { ...next.session, callouts: [null, null], announcement: null } };
    }
    case 'advance':
      return nextMove(state) ? show(state, event.now) : state;
    case 'local': {
      // Only what stays on this screen. Anything that moves the game goes through the table's moves.
      if (event.action.type !== 'revealCount' && event.action.type !== 'ackCount') return state;
      const session = reduceSession(state.session, event.action);
      return session === state.session ? state : { ...state, session };
    }
  }
}
