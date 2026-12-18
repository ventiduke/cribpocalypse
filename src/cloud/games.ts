// A record of one finished game, for balance numbers. A flat document with
// the detail packed into one JSON string, shaped to match the `games` rules
// in firestore.rules: change one and change the other.

import { clip } from './feedback';

export const GAME_VERSION = 1;

export const GAME_LIMITS = { build: 40, level: 12, data: 12000 } as const;

export interface GameReport {
  /** Which build of the game it was played on. */
  build: string;
  seed: number;
  /** The opponent's level. */
  level: string;
  /** Whether augments were in play. */
  augments: boolean;
  rounds: number;
  won: boolean;
  /** Final scores. */
  you: number;
  opponent: number;
  /** 0 none, 1 skunk, 2 double skunk. */
  skunk: number;
  /** How long the game took, by the device's clock. */
  seconds: number;
  /**
   * The detail, most complete first. The first that fits is sent, so a very
   * long game can fall back to a shorter account of itself.
   */
  data: unknown[];
  writtenAt: number;
}

const whole = (n: number, least = -Infinity, most = Infinity) =>
  (Number.isSafeInteger(n) ? Math.min(most, Math.max(least, n)) : 0);

/** The document for a game, with every field inside what the rules allow. */
export function gameDoc(report: GameReport): Record<string, unknown> {
  const data = report.data.map((d) => JSON.stringify(d)).find((text) => text.length <= GAME_LIMITS.data) ?? '{}';
  return {
    v: GAME_VERSION,
    build: clip(report.build, GAME_LIMITS.build),
    seed: whole(report.seed),
    level: clip(report.level, GAME_LIMITS.level),
    augments: report.augments === true,
    rounds: whole(report.rounds, 1, 200),
    won: report.won === true,
    you: whole(report.you, 0, 999),
    opponent: whole(report.opponent, 0, 999),
    skunk: whole(report.skunk, 0, 2),
    seconds: whole(report.seconds, 0, 86400),
    data,
    writtenAt: whole(report.writtenAt),
  };
}

/** A game as it comes back from the database. Nothing in it can be trusted. */
export interface StoredGame {
  id: string;
  uid: string;
  createdAt: number;
  build: string;
  seed: number;
  level: string;
  augments: boolean;
  rounds: number;
  won: boolean;
  you: number;
  opponent: number;
  skunk: number;
  seconds: number;
  /** The parsed detail, or null if it would not parse. */
  data: unknown;
}

/** Reads a stored document, or returns null if it is not a game of this version. */
export function storedGame(doc: Record<string, unknown>): StoredGame | null {
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  if (doc.v !== GAME_VERSION) return null;
  let data: unknown = null;
  try {
    data = JSON.parse(text(doc.data));
  } catch {
    data = null;
  }
  return {
    id: text(doc.id), uid: text(doc.uid), createdAt: num(doc.createdAt), build: text(doc.build),
    seed: num(doc.seed), level: text(doc.level), augments: doc.augments === true, rounds: num(doc.rounds),
    won: doc.won === true, you: num(doc.you), opponent: num(doc.opponent), skunk: num(doc.skunk),
    seconds: num(doc.seconds), data,
  };
}
