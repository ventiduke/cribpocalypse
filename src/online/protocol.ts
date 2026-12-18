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
  /** Starts the next game at the same table. Only once a game is over. */
  | { type: 'newGame'; seed: number }
  /** Ends play at this table for both players, whatever the state of the game. Nothing after it counts. */
  | { type: 'end' };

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

const seat = (v: unknown): v is number => v === 0 || v === 1;
const whole = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= most;
const cardId = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9]{2,3}$/.test(v);

/** Reads a move back, keeping only the fields an action of its kind has. Null if it is not a move. */
export function decodeAction(text: string): TableAction | null {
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
    case 'deal': case 'nextSequence': case 'count': case 'nextRound': case 'end':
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
    case 'play': case 'give':
      return seat(raw.player) && cardId(raw.card) ? { type: raw.type, player: raw.player, card: raw.card } : null;
    case 'augment':
      return seat(raw.player) && whole(raw.uid, 100000) ? { type: 'augment', player: raw.player, uid: raw.uid } : null;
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
