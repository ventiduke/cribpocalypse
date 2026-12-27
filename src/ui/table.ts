// A table shared by two phones, as one of them sees it. The moves stored for
// the table are the game; this file replays them into a play session. It is
// pure: reading and writing the moves lives in components/TableGame.tsx.

import { chooseAction } from '../ai';
import { chooseDrop, chooseGive, chooseOffered } from '../ai/augments';
import type { RoomMove } from '../cloud';
import { MatchAction, decodeDeck, dropNeed, nextMatchAuto, offerFor, pendingInMatch, windowBlockers } from '../augments';
import { cutterOf } from '../engine/game';
import { seedRng } from '../engine/rng';
import { TableAction, allowedFrom, decodeAction, ranOut } from '../online';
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
  /** How long a player has for a decision, in seconds, or 0 for as long as they like. */
  timer: number;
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
  /**
   * True when each player brings their own deck, false for a quick game or one
   * with no augments, null until the player who opened the table has said.
   */
  own: boolean | null;
  /** True if whoever opened the table said that all cards are unlocked at it. */
  open: boolean;
  /** The decks brought so far, by seat. */
  decks: (string[] | null)[];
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
  /**
   * For each seat, when the decision it owes began waiting on it, by the
   * server's clock: the time of the move that left it owing. 0 for a seat that
   * owes nothing. With a turn timer, this is what the limit is counted from.
   */
  owedSince: number[];
  /** The latest time the game played for a player who ran out of time, for a line on screen. */
  timedOut: { seat: number; move: number } | null;
}

export type TableEvent =
  /** Everything stored for the table, as just read. */
  | { type: 'moves'; moves: RoomMove[]; now: number }
  /** Show the next move that is waiting. */
  | { type: 'advance'; now: number }
  /** Something only this screen cares about, such as closing a count. */
  | { type: 'local'; action: SessionAction };

function tableSession(table: Table, seed: number, game: number, decks: (string[] | null)[]): Session {
  const own = decks[0] && decks[1] ? [decks[0], decks[1]] : null;
  return newSession(seed, table.augments, `table-${table.code}-${game}`, 0, table.me, true, own);
}

/** True once it is settled what is being played, so the first deal can be cut for. */
export const tableReady = (state: TableState): boolean => state.own === false || (state.own === true && state.decks.every((d) => d));

/** The seat that must say what it is playing with before the game can start, or -1. */
export function setupOwed(state: TableState): number {
  if (tableReady(state)) return -1;
  return state.own === null ? 0 : 1;
}

/** Takes in what a player brings to the table. Anything out of turn, or not a proper deck, changes nothing. */
function setUp(state: TableState, seat: number, text: string | null): Pick<TableState, 'own' | 'decks' | 'session'> {
  const { own, decks, session } = state;
  if (setupOwed(state) !== seat) return { own, decks, session };
  if (text === null) return seat === 0 ? { own: false, decks, session } : { own, decks, session };
  const deck = decodeDeck(text);
  if (!deck) return { own, decks, session };
  const both = seat === 0 ? [deck, null] : [decks[0], deck];
  return { own: true, decks: both, session: seat === 0 ? session : tableSession(state.table, state.table.seed, 0, both) };
}

export function openTable(table: Table): TableState {
  return {
    table, session: tableSession(table, table.seed, 0, [null, null]), own: table.augments ? null : false, open: false, decks: [null, null], game: 0, moves: [], shown: 0, live: false, ended: null,
    owedSince: [0, 0], timedOut: null,
  };
}

/**
 * The seats the game is waiting on for a decision only they can make: a card
 * to throw, play or give back, an augment to play or pass on, the cut. The
 * steps either phone may take (dealing, counting) are nobody's.
 */
export function owing(session: Session): number[] {
  if (session.game.phase === 'gameOver') return [];
  const match = matchOf(session);
  const pending = pendingInMatch(match);
  if (pending.length > 0) return pending;
  return nextMatchAuto(match)?.type === 'cut' ? [cutterOf(session.game)] : [];
}

/**
 * What the game plays for a player who has run out of time. It depends only
 * on the state of the game, so both phones work out the same move. It never
 * plays an augment: it drops the least of them if it must, passes, and otherwise plays as a careful player would.
 */
export function defaultMove(session: Session, seat: number): MatchAction | null {
  if (!owing(session).includes(seat)) return null;
  const match = matchOf(session);
  if (match.aug.pending) return { type: 'give', player: seat, card: chooseGive(match, seat) };
  if (offerFor(match, seat).length > 0) return { type: 'choose', player: seat, uid: chooseOffered(match, seat) };
  if (dropNeed(match, seat) > 0) return { type: 'drop', player: seat, uids: chooseDrop(match, seat) };
  if (windowBlockers(match).includes(seat)) return { type: 'pass', player: seat };
  if (session.game.phase === 'cut') return { type: 'cut', index: Math.floor(session.game.deck.length / 2) };
  return chooseAction(session.game, seat, 'medium', seedRng(1))[0];
}

/** After a move stored at `at`: since when each seat has owed what it owes now. */
function owedAfter(before: TableState, session: Session, actor: number, at: number): number[] {
  const now = owing(session);
  // A seat that already owed, and did not just move, still owes the same decision.
  return [0, 1].map((seat) => (!now.includes(seat) ? 0 : before.owedSince[seat] > 0 && actor !== seat ? before.owedSince[seat] : at));
}

/** The next move waiting to be shown, or null when this screen is up to date. */
export function nextMove(state: TableState): TableMove | null {
  return state.live && state.shown < state.moves.length ? state.moves[state.shown] : null;
}

function show(state: TableState, now: number): TableState {
  const move = state.moves[state.shown];
  let { session, game, timedOut } = state;
  let action: TableAction | null = move.action;
  /** Whose decision this move is: for a time-out, the player it was made for. */
  let actor = move.seat;
  if (action?.type === 'timeout') {
    // Counts only if the other player owes a decision and has had their time, by the server's clock.
    const slow = 1 - move.seat;
    const forced = ranOut(state.owedSince[slow], move.at, state.table.timer) ? defaultMove(session, slow) : null;
    action = forced;
    actor = slow;
    if (forced) timedOut = { seat: slow, move: state.shown };
  }
  if (action?.type === 'setup') {
    const open = setupOwed(state) === 0 && move.seat === 0 ? action.open === true : state.open;
    return { ...state, ...setUp(state, move.seat, action.deck), open, shown: state.shown + 1, timedOut };
  }
  let applied = false;
  // A move its seat may not make is skipped: both devices judge it the same way.
  if (action && action.type !== 'end' && tableReady(state) && allowedFrom(matchOf(session), actor, action)) {
    if (action.type === 'newGame') {
      game += 1;
      session = tableSession(state.table, action.seed, game, state.decks);
    } else {
      session = reduceSession(session, { type: 'engine', action: action as MatchAction });
    }
    if (!session.startedAt) session = { ...session, startedAt: move.at || now };
    applied = true;
  }
  const owedSince = applied ? owedAfter(state, session, actor, move.at) : state.owedSince;
  return { ...state, session, game, shown: state.shown + 1, owedSince, timedOut };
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
      if (state.live) {
        if (moves.length === state.moves.length) return state;
        // What each player brings is taken in as it is read: there is no game on screen yet to show it.
        let next: TableState = { ...state, moves, ended };
        while (!tableReady(next) && nextMove(next)) next = show(next, event.now);
        return next;
      }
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
