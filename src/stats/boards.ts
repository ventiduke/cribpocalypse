// Leaderboards and personal stats: what each player's finished games add up
// to. A game has two sides; each side that belongs to a person is one entry
// here. Pure arithmetic: where the games come from is not this file's business.

import { AugmentTally, GameRecord } from './tally';

/** One player's side of one finished game. */
export interface PlayerGame {
  /** Who it was: any id that is the same for the same player every time. */
  player: string;
  seat: number;
  record: GameRecord;
  /** Who they played: the AI's level, or `online` for another person. */
  level: string;
  /** Hands and cribs this seat counted, and its best hand, where the game recorded them. */
  hands: number | null;
  cribs: number | null;
  bestHand: number | null;
}

export interface WinLoss {
  games: number;
  wins: number;
}

export interface BiggestWin {
  margin: number;
  /** The final score, this player's first. */
  score: [number, number];
  level: string;
}

export interface PlayerTotals {
  player: string;
  games: number;
  wins: number;
  byLevel: Record<string, WinLoss>;
  rounds: number;
  /** Points from counting hands, and how many hands that was. */
  handPoints: number;
  hands: number;
  cribPoints: number;
  cribs: number;
  pegging: number;
  biggestWin: BiggestWin | null;
  /** 0 when no game recorded one. */
  bestHand: number;
  /** By augment id: what this player drew, played and gained. */
  augments: Record<string, AugmentTally>;
}

function emptyTotals(player: string): PlayerTotals {
  return {
    player, games: 0, wins: 0, byLevel: {}, rounds: 0, handPoints: 0, hands: 0, cribPoints: 0, cribs: 0, pegging: 0,
    biggestWin: null, bestHand: 0, augments: {},
  };
}

/** Adds up every player's games. */
export function playerTotals(games: readonly PlayerGame[]): Map<string, PlayerTotals> {
  const all = new Map<string, PlayerTotals>();
  for (const g of games) {
    if (!g.player) continue;
    const { record, seat } = g;
    const other = 1 - seat;
    let t = all.get(g.player);
    if (!t) all.set(g.player, t = emptyTotals(g.player));
    const won = record.winner === seat;
    const level = (t.byLevel[g.level] ??= { games: 0, wins: 0 });
    t.games += 1;
    level.games += 1;
    if (won) {
      t.wins += 1;
      level.wins += 1;
      const margin = (record.scores[seat] ?? 0) - (record.scores[other] ?? 0);
      if (!t.biggestWin || margin > t.biggestWin.margin) {
        t.biggestWin = { margin, score: [record.scores[seat] ?? 0, record.scores[other] ?? 0], level: g.level };
      }
    }
    const points = record.points[seat];
    t.rounds += record.rounds;
    t.handPoints += points?.hand ?? 0;
    t.cribPoints += points?.crib ?? 0;
    t.pegging += points?.pegging ?? 0;
    // A game that did not record its counts: one hand a round, and the crib every other round.
    t.hands += g.hands ?? record.rounds;
    t.cribs += g.cribs ?? Math.round(record.rounds / 2);
    t.bestHand = Math.max(t.bestHand, g.bestHand ?? 0);
    for (const [id, a] of Object.entries(record.augmentsBySeat[seat] ?? {})) {
      const sum = (t.augments[id] ??= { drawn: 0, played: 0, points: 0 });
      sum.drawn += a.drawn;
      sum.played += a.played;
      sum.points += a.points;
    }
  }
  return all;
}

/** Games before an average goes on a board, and plays before an augment average does. One game proves little. */
export const MIN_GAMES = 2;
export const MIN_PLAYS = 2;

export interface BoardRow {
  player: string;
  value: number;
  /** What the value rests on: games, rounds or plays, as the board says. */
  sample: number;
  /** For the biggest win: the score it came from. */
  score?: [number, number];
}

export type BoardId = 'hardWins' | 'wins' | 'perHand' | 'pegging' | 'biggestWin' | 'bestHand';

const ratio = (top: number, bottom: number) => (bottom > 0 ? top / bottom : 0);

function rowOf(t: PlayerTotals, board: BoardId): BoardRow | null {
  switch (board) {
    case 'hardWins': {
      const hard = t.byLevel.hard;
      return hard && hard.wins > 0 ? { player: t.player, value: hard.wins, sample: hard.games } : null;
    }
    case 'wins':
      return t.wins > 0 ? { player: t.player, value: t.wins, sample: t.games } : null;
    case 'perHand':
      return t.games >= MIN_GAMES ? { player: t.player, value: ratio(t.handPoints, t.hands), sample: t.hands } : null;
    case 'pegging':
      return t.games >= MIN_GAMES ? { player: t.player, value: ratio(t.pegging, t.rounds), sample: t.rounds } : null;
    case 'biggestWin':
      return t.biggestWin
        ? { player: t.player, value: t.biggestWin.margin, sample: t.games, score: t.biggestWin.score } : null;
    case 'bestHand':
      return t.bestHand > 0 ? { player: t.player, value: t.bestHand, sample: t.games } : null;
  }
}

/** Best first. Ties go to the larger sample, then to the id, so the order never flickers. */
function ranked(rows: BoardRow[]): BoardRow[] {
  return rows.sort((a, b) => b.value - a.value || b.sample - a.sample || a.player.localeCompare(b.player));
}

export function board(totals: Iterable<PlayerTotals>, id: BoardId): BoardRow[] {
  return ranked([...totals].map((t) => rowOf(t, id)).filter((row): row is BoardRow => row !== null));
}

/** Who gains most from one augment: points a play, for everyone who has played it enough. */
export function augmentBoard(totals: Iterable<PlayerTotals>, augment: string): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const t of totals) {
    const a = t.augments[augment];
    if (a && a.played >= MIN_PLAYS) rows.push({ player: t.player, value: a.points / a.played, sample: a.played });
  }
  return ranked(rows);
}

/** A board made from scores kept outside the games, such as practice bests. Zero is not a score. */
export function scoreBoard(scores: Iterable<{ player: string; value: number }>): BoardRow[] {
  return ranked([...scores].filter((s) => s.player && s.value > 0).map((s) => ({ ...s, sample: 1 })));
}

/** The rows to show: the top few, and the given player's own row with its place if it is further down. */
export function topRows(rows: readonly BoardRow[], most: number, me: string): { place: number; row: BoardRow }[] {
  const shown = rows.slice(0, most).map((row, i) => ({ place: i + 1, row }));
  const mine = rows.findIndex((row) => row.player === me);
  if (mine >= most) shown.push({ place: mine + 1, row: rows[mine] });
  return shown;
}
