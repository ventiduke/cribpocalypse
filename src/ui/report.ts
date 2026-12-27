// Between a live game and the record sent about it: what goes out when a
// game ends, and how a stored record is read back for the stats page.

import { GameReport, StoredGame } from '../cloud';
import {
  AugmentTally, GameRecord, PlayedOut, PlayerGame, RoundTally, SourcePoints, gameRecord, sumAugments,
} from '../stats';
import { BUILD } from './build';
import { HUMAN, Session, matchOf } from './session';
import { Settings } from './storage';

/** The report for a finished game, or null if this game cannot be reported. */
export function gameReport(
  session: Session, settings: Settings, now: number,
  /** Who the opponent was: the AI's level, or `online` for a person at a shared table. */
  level: string = settings.level,
  /** At a shared table, the other player's id, so the game counts on the boards for them too. */
  rival = '',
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
    // For the boards: what each seat counted, and who sat in the other one.
    seats: session.stats.map((p) => ({ hands: p.handsCounted, cribs: p.cribsCounted, best: p.bestHand })),
    ...(rival ? { rival } : {}),
    // So that games with players' own decks can be told from quick ones.
    ...(session.aug.config.delivery === 'ownDecks' ? { decks: true } : {}),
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

const PLAYER_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A stored game as the sides people played, for the boards: the player who
 * reported it, and at a shared table the other player too. Read as
 * defensively as the record itself.
 */
export function sidesOf(stored: StoredGame): PlayerGame[] {
  if (!PLAYER_ID.test(stored.uid)) return [];
  const record = recordOf(stored);
  const d = obj(stored.data);
  const counts = (seat: number) => {
    const raw = list(d.seats)[seat];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { hands: null, cribs: null, bestHand: null };
    const s = obj(raw);
    const within = (v: unknown, most: number) => Math.max(0, Math.min(most, Math.round(num(v))));
    return { hands: within(s.hands, 200), cribs: within(s.cribs, 200), bestHand: within(s.best, 200) };
  };
  const sides: PlayerGame[] = [{ player: stored.uid, seat: HUMAN, record, level: stored.level, ...counts(HUMAN) }];
  const rival = typeof d.rival === 'string' && PLAYER_ID.test(d.rival) ? d.rival : '';
  if (stored.level === 'online' && rival && rival !== stored.uid) {
    sides.push({ player: rival, seat: 1 - HUMAN, record, level: stored.level, ...counts(1 - HUMAN) });
  }
  return sides;
}
