// What can be written to a big table's list of moves, as text and back. Like
// protocol.ts it trusts nothing it reads: a move that does not parse is
// skipped by every phone alike, and whether a seat may make it is for the
// rules in src/big to say.

import { BigAction } from '../big';
import { ACTION_LIMIT, MAX_SEED, decodeAction } from './protocol';

export type BigMove =
  | BigAction
  /** Move 0: whoever opened the table starts, with this many people sitting. The computer has the other seats. */
  | { type: 'start'; people: number }
  /** `who` has kept the table waiting too long: the computer plays on for them. It counts only if they really have. */
  | { type: 'absent'; seat: number; who: number }
  /** Another game at the same table, once one is over. */
  | { type: 'again'; seat: number; seed: number };

/** How long a decision may keep a big table waiting before someone can ask the computer to play on, by the server's clock. */
export const ABSENT_MS = 60_000;

export function encodeBig(move: BigMove): string {
  // The seat is stored beside the move, so it is not said twice.
  const { seat: _seat, ...rest } = move as BigMove & { seat?: number };
  return JSON.stringify(rest);
}

const whole = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= least && v <= most;

export function decodeBig(text: string, seat: number): BigMove | null {
  if (typeof text !== 'string' || text.length > ACTION_LIMIT || !whole(seat, 0, 7)) return null;
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    raw = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (raw.type) {
    case 'move': {
      const action = decodeAction(JSON.stringify(raw.action ?? null), 3);
      if (!action || !['discard', 'play', 'give', 'hiddenCard', 'augment', 'choose', 'drop', 'pass'].includes(action.type)) return null;
      return { type: 'move', seat, action: action as Extract<BigAction, { type: 'move' }>['action'] };
    }
    case 'crib':
      return Array.isArray(raw.cards) && raw.cards.length === 4 && raw.cards.every((c) => typeof c === 'string' && /^[A-Z0-9]{2,3}$/.test(c))
        ? { type: 'crib', seat, cards: [...raw.cards] as string[] } : null;
    case 'ready': case 'leave': case 'return': return { type: raw.type, seat };
    case 'start': return seat === 0 && whole(raw.people, 1, 8) ? { type: 'start', people: raw.people } : null;
    case 'absent': return whole(raw.who, 0, 7) && raw.who !== seat ? { type: 'absent', seat, who: raw.who } : null;
    case 'again': return whole(raw.seed, 0, MAX_SEED) ? { type: 'again', seat, seed: raw.seed } : null;
    default: return null;
  }
}
