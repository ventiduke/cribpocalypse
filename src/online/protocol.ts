// Two phones, one game. Both devices start from the same seed and apply the
// same moves in the same order, so they always agree on the state of the
// table. A move is one match action, written down with the seat that made it.
//
// This file is the pure part: table codes, turning actions into text and
// back, and deciding whether a seat may make a move. It never trusts what it
// reads: a move that does not parse, or that the seat may not make, is
// skipped by both devices alike.

import { Match, MatchAction, applyMatchAction } from '../augments';
import { cutterOf } from '../engine/game';

/** What can be written to a table's list of moves. */
export type TableAction =
  | MatchAction
  /**
   * Says what is being played, before the first deal at a table with augments.
   * The player who opened it goes first: null for a quick game from the shared
   * pile, or their deck (see `encodeDeck`), which the other answers with theirs.
   * With `open` they may both use cards they have not unlocked.
   */
  | { type: 'setup'; player: number; deck: string | null; open?: true }
  /** Starts the next game at the same table. Only once a game is over. */
  | { type: 'newGame'; seed: number }
  /** Ends play at this table for both players, whatever the state of the game. Nothing after it counts. */
  | { type: 'end' }
  /**
   * The other player has run out of time: the game plays for them. Written by
   * the player kept waiting, at a table with a turn timer. It counts only if
   * the time really has run out, by the server's clock (see `ranOut`).
   */
  | { type: 'timeout' };

/** The turn timers a table can have, in seconds. 0 is none. The database rules allow the same. */
export const TURN_TIMERS = [0, 30, 60, 120] as const;

/** What a stored timer means: one of the lengths above, or none. */
export const cleanTimer = (seconds: unknown): number =>
  (TURN_TIMERS as readonly unknown[]).includes(seconds) ? seconds as number : 0;

/** How long past the limit the player kept waiting holds off, so the slow player's own phone moves first. */
export const TIMEOUT_GRACE_MS = 4000;

/**
 * True if a player who has owed a decision since `since` had run out of time
 * at `at`. Both are the server's times for stored moves, so both phones agree.
 */
export const ranOut = (since: number, at: number, timerSeconds: number) =>
  timerSeconds > 0 && since > 0 && at - since >= timerSeconds * 1000;

/** How often a phone at a table says it is still there, and how long without word before it counts as away. */
export const PRESENCE_BEAT_MS = 20_000;
export const PRESENCE_LIMIT_MS = 50_000;

/** True if a player last heard from at `seen` is still at the table at `now`, both by the server's clock. */
export const stillThere = (seen: number, now: number) => seen > 0 && now - seen < PRESENCE_LIMIT_MS;

/** How long a table stays open after it is opened. The database rules use the same figure. */
export const TABLE_LIFE_MS = 24 * 60 * 60 * 1000;

/** True if a table opened at `openedAt` has run out of time. An unknown opening time counts as just now. */
export const tableClosed = (openedAt: number, now: number) => openedAt > 0 && now - openedAt >= TABLE_LIFE_MS;

/** Letters for table codes: no vowels, so a code never spells a word, and nothing that reads like a digit. */
export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 4;
/** Longest move, as text. The database rules allow the same. */
export const ACTION_LIMIT = 400;
export const NAME_LIMIT = 20;
export const MAX_SEED = 2147483646;

export function tableCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length) % CODE_LETTERS.length];
  return code;
}

/** What someone typed, tidied into a code: capitals, table letters only. */
export function cleanCode(text: string): string {
  return [...text.toUpperCase()].filter((letter) => CODE_LETTERS.includes(letter)).slice(0, CODE_LENGTH).join('');
}

export const isCode = (text: string) => text.length === CODE_LENGTH && cleanCode(text) === text;

export function cleanName(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT);
}

export function encodeAction(action: TableAction): string {
  return JSON.stringify(action);
}

const whole = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= most;
const cardId = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9]{2,3}$/.test(v);

/** Reads a move back, keeping only the fields an action of its kind has. Null if it is not a move. A group at a big table may have three players. */
export function decodeAction(text: string, players = 2): TableAction | null {
  const seat = (v: unknown): v is number => whole(v, players - 1);
  if (typeof text !== 'string' || text.length > ACTION_LIMIT) return null;
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    raw = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (raw.type) {
    case 'deal': case 'nextSequence': case 'count': case 'showCrib': case 'nextRound': case 'end': case 'timeout':
      return { type: raw.type };
    case 'cutForDeal': {
      const picks = raw.picks;
      if (!Array.isArray(picks) || picks.length !== 2 || !picks.every((p) => whole(p, 51))) return null;
      return { type: 'cutForDeal', picks: [picks[0], picks[1]] };
    }
    case 'cut':
      return whole(raw.index, 51) ? { type: 'cut', index: raw.index } : null;
    case 'discard': {
      const cards = raw.cards;
      if (!seat(raw.player) || !Array.isArray(cards) || cards.length > 4 || !cards.every(cardId)) return null;
      return { type: 'discard', player: raw.player, cards: [...cards] };
    }
    case 'play':
      if (!seat(raw.player) || !cardId(raw.card)) return null;
      return { type: 'play', player: raw.player, card: raw.card, ...(raw.high === true ? { high: true } : {}) };
    case 'give':
      return seat(raw.player) && cardId(raw.card) ? { type: 'give', player: raw.player, card: raw.card } : null;
    case 'hiddenCard':
      return seat(raw.player) && typeof raw.swap === 'boolean' ? { type: 'hiddenCard', player: raw.player, swap: raw.swap } : null;
    case 'augment':
      if (!seat(raw.player) || !whole(raw.uid, 100000)) return null;
      return {
        type: 'augment', player: raw.player, uid: raw.uid, ...(whole(raw.replace, 100000) ? { replace: raw.replace } : {}),
        ...(cardId(raw.card) ? { card: raw.card } : {}),
      };
    case 'choose':
      return seat(raw.player) && whole(raw.uid, 100000) ? { type: 'choose', player: raw.player, uid: raw.uid } : null;
    case 'drop': {
      const uids = raw.uids;
      if (!seat(raw.player) || !Array.isArray(uids) || uids.length > 20 || !uids.every((u) => whole(u, 100000))) return null;
      return { type: 'drop', player: raw.player, uids: [...uids] };
    }
    case 'setup':
      if (!seat(raw.player) || !(raw.deck === null || (typeof raw.deck === 'string' && raw.deck.length <= 100))) return null;
      return { type: 'setup', player: raw.player, deck: raw.deck, ...(raw.open === true ? { open: true as const } : {}) };
    case 'pass':
      return seat(raw.player) ? { type: 'pass', player: raw.player } : null;
    case 'newGame':
      return whole(raw.seed, MAX_SEED) ? { type: 'newGame', seed: raw.seed } : null;
    default:
      return null;
  }
}

/**
 * True if this seat may make this move now. A player's own decisions can only
 * come from that player; the steps nobody decides (dealing, counting) can come
 * from either device, and whichever writes first is the one that counts.
 */
export function allowedFrom(match: Match, from: number, action: TableAction): boolean {
  if (action.type === 'end') return true;
  // Whether time has run out is for the table to judge: it knows when each move was stored.
  if (action.type === 'timeout') return false;
  // So is what is being played.
  if (action.type === 'setup') return false;
  if (action.type === 'newGame') return match.game.phase === 'gameOver';
  if ('player' in action && action.player !== from) return false;
  // The starter is cut by the non-dealer, at the card they picked.
  if (action.type === 'cut' && (from !== cutterOf(match.game) || action.index === undefined)) return false;
  if (action.type === 'cutForDeal' && action.picks === undefined) return false;
  try {
    applyMatchAction(match, action);
    return true;
  } catch {
    return false;
  }
}
