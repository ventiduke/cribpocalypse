// Between a live game and the record sent about it: what goes out when a
// game ends, and how a stored record is read back for the stats page.

import { GameReport, StoredGame } from '../cloud';
import { AugmentTally, GameRecord, PlayedOut, RoundTally, SourcePoints, gameRecord, sumAugments } from '../stats';
import { BUILD } from './build';
import { HUMAN, Session, matchOf } from './session';
import { Settings } from './storage';

/** The report for a finished game, or null if this game cannot be reported. */
export function gameReport(
  session: Session, settings: Settings, now: number,
  /** Who the opponent was: the AI's level, or `online` for a person at a shared table. */
  level: string = settings.level,
): GameReport | null {
  const { game, tally } = session;
  if (game.phase !== 'gameOver' || !tally || !session.gameId) return null;
  const record = gameRecord(tally, matchOf(session));
  const detail = {
    firstDealer: record.firstDealer,
    points: record.points,
    dealerPoints: record.dealerPoints,
    ponePoints: record.ponePoints,
    augments: record.augmentsBySeat,
    heldAtEnd: record.heldAtEnd,
    playedOut: record.playedOut,
  };
  return {
    build: BUILD,
    seed: game.config.seed,
    level,
    augments: session.aug.config.enabled,
    rounds: game.round,
    won: game.winner === HUMAN,
    you: game.scores[HUMAN],
    opponent: game.scores[1 - HUMAN],
    skunk: record.skunk,
    seconds: session.startedAt > 0 ? Math.round((now - session.startedAt) / 1000) : 0,
    // If the round-by-round log makes it too long, send it without.
    data: [{ ...detail, rounds: record.roundLog }, detail],
    writtenAt: now,
  };
}

const SEATS = 2;
const AUGMENT_ID = /^[a-z0-9-]{1,40}$/;

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

function tallies(v: unknown): Record<string, AugmentTally> {
  const out: Record<string, AugmentTally> = {};
  for (const [id, raw] of Object.entries(obj(v)).slice(0, 80)) {
    if (!AUGMENT_ID.test(id)) continue;
    const t = obj(raw);
    out[id] = { drawn: num(t.drawn), played: num(t.played), points: num(t.points) };
  }
  return out;
}

function roundOf(v: unknown): RoundTally {
  const r = obj(v);
  return {
    dealer: num(r.dealer),
    points: Array.from({ length: SEATS }, (_, seat) => num(list(r.points)[seat])),
    played: Array.from({ length: SEATS }, (_, seat) =>
      list(list(r.played)[seat]).filter((id): id is string => typeof id === 'string' && AUGMENT_ID.test(id)).slice(0, 20)),
  };
}

/**
 * A stored game as a record the summary can add up. Anyone can write to the
 * database, so every field is read defensively and anything odd becomes zero.
 */
export function recordOf(stored: StoredGame): GameRecord {
  const d = obj(stored.data);
  const bySeat = Array.from({ length: SEATS }, (_, seat) => tallies(list(d.augments)[seat]));
  const points = Array.from({ length: SEATS }, (_, seat): SourcePoints => {
    const p = obj(list(d.points)[seat]);
    return { pegging: num(p.pegging), hand: num(p.hand), crib: num(p.crib), heels: num(p.heels) };
  });
  const out = d.playedOut && typeof d.playedOut === 'object' && !Array.isArray(d.playedOut) ? obj(d.playedOut) : null;
  const playedOut: PlayedOut | null = out ? { flipped: out.flipped === true, forPlayer: out.forPlayer === true } : null;
  return {
    seed: stored.seed,
    winner: stored.won ? HUMAN : 1 - HUMAN,
    scores: [stored.you, stored.opponent],
    rounds: Math.max(1, Math.min(200, Math.round(stored.rounds))),
    firstDealer: num(d.firstDealer),
    skunk: stored.skunk,
    points,
    dealerPoints: num(d.dealerPoints),
    ponePoints: num(d.ponePoints),
    augments: sumAugments(bySeat),
    augmentsBySeat: bySeat,
    roundLog: list(d.rounds).slice(0, 200).map(roundOf),
    heldAtEnd: Array.from({ length: SEATS }, (_, seat) => num(list(d.heldAtEnd)[seat])),
    playedOut,
  };
}
