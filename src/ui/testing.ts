// Tools for whoever is testing the game: whole games played in a moment, points
// handed out, and a phone made new again. Games made here are never reported
// to the playtest stats, though they do earn points, so that can be tried too.

import { AiLevel } from '../ai';
import { BIG_BRAIN } from '../ai/big';
import { houseDeck, nextMatchAuto, pendingInMatch } from '../augments';
import { BigConfig, BigState, createBig, stepBig } from '../big';
import { LEVEL_LOCKS, TRACK, levelLock, stepsReached } from '../progress';
import { BigGameSaved, computerNames, soloConfig } from './big';
import { loadProgress, saveProgress } from './progress';
import { HUMAN, Session, matchOf, newSession, reduceSession } from './session';
import { Settings } from './storage';

/** Whether the tools can be reached at all. Set this to false for the app stores. */
export const TESTING = true;

/** What to make: a finished game that was won or lost, or one a hand or two from its end. */
export type Wanted = 'won' | 'lost' | 'nearly';
const NEARLY = 95;
/** Games tried before giving up. Half are won, so this many always has one. */
const TRIES = 60;

/** Plays on, the computer in both seats, until the round where `stop` says so, or the end. */
export function playOn(session: Session, level: AiLevel, stop: (session: Session) => boolean = () => false): Session {
  let s = session;
  for (let guard = 0; s.game.phase !== 'gameOver' || s.counting; guard++) {
    if (guard > 20000) throw new Error('the game did not finish');
    if (s.counting) { s = reduceSession(s, { type: s.counting.revealed ? 'ackCount' : 'revealCount' }); continue; }
    if (s.game.phase === 'roundEnd' && stop(s)) return s;
    const auto = nextMatchAuto(matchOf(s));
    s = reduceSession(s, auto ? { type: 'engine', action: auto } : { type: 'ai', player: pendingInMatch(matchOf(s))[0], level });
  }
  return s;
}

/** A new game for two, not to be reported. */
function fresh(settings: Settings, seed: number, id: string, deck: string[], at: number): Session {
  const decks = settings.decks ? [deck, houseDeck(settings.level, seed).cards] : null;
  return { ...newSession(seed, settings.augments, id, at, HUMAN, false, decks), tally: null };
}

export function madeGame(wanted: Wanted, settings: Settings, seed: number, id: string, deck: string[], at: number): Session {
  for (let i = 0; i < TRIES; i++) {
    const start = fresh(settings, seed + i, id, deck, at);
    const s = playOn(start, settings.level, (now) => wanted === 'nearly' && Math.max(...now.game.scores) >= NEARLY);
    if (wanted === 'nearly' ? s.game.phase !== 'gameOver' : s.game.phase === 'gameOver' && (s.game.winner === HUMAN) === (wanted === 'won')) return s;
  }
  throw new Error('no such game turned up');
}

/** The same at a big table. */
export function madeBig(wanted: Wanted, settings: Settings, seed: number, id: string, deck: string[], you: string): BigGameSaved {
  for (let i = 0; i < TRIES * 2; i++) {
    const config = soloConfig(settings, seed + i, deck);
    const all: BigConfig = { ...config, seats: config.seats.map(() => settings.level) };
    let found = createBig(all);
    for (let next = stepBig(found, BIG_BRAIN); next; next = stepBig(next, BIG_BRAIN)) {
      const newRound = next.round > found.round;
      found = next;
      if (wanted === 'nearly' && newRound && Math.max(...next.scores) >= NEARLY) break;
    }
    if (wanted === 'nearly' ? found.phase === 'over' : (found.winner === HUMAN) !== (wanted === 'won')) continue;
    // The seat the computer kept warm goes to the player.
    const state: BigState = { ...found, config, seats: found.seats.map((player, seat) => (seat === HUMAN ? 'person' : player)) };
    return { id, names: [you, ...computerNames(seed + i, settings.players - 1)], state };
  }
  throw new Error('no such game turned up');
}

/** A new game with this augment already in hand. */
export function gameHolding(augment: string, settings: Settings, seed: number, id: string, deck: string[], at: number): Session {
  const s = fresh({ ...settings, augments: true }, seed, id, deck, at);
  const { aug } = s;
  const hands = aug.hands.map((hand, seat) => (seat === HUMAN ? [...hand, { uid: aug.nextUid, id: augment }] : hand));
  return { ...s, aug: { ...aug, hands, nextUid: aug.nextUid + 1 } };
}

/** Sets the points, and says how many there are now. What was already done stays done. */
export function givePoints(what: 'next' | 'all' | 'none' | number): number {
  const progress = loadProgress();
  const next = TRACK[stepsReached(progress.points)];
  const points = what === 'none' ? 0 : what === 'all' ? Math.max(progress.points, TRACK[TRACK.length - 1].at)
    : what === 'next' ? next?.at ?? progress.points : progress.points + what;
  saveProgress({ ...progress, points, seen: Math.min(progress.seen, stepsReached(points)) });
  return points;
}

/** Opens the next difficulty level, or locks them all again. */
export function giveLevel(what: 'next' | 'none'): void {
  const progress = loadProgress();
  const next = LEVEL_LOCKS.find(({ level }) => levelLock(level, progress.wins));
  saveProgress({ ...progress, wins: what === 'none' ? {} : next ? { ...progress.wins, [next.beat]: next.wins } : progress.wins });
}

/** Kept when a phone is made new: notes on their way out, the tester's answers, and who the tester is. */
const KEEP = /:(outbox|notes|tester|survey|reported)(:|$)/;

/** Forgets everything on this device: settings, points, decks, lessons, scores and saved games. The page must be loaded again after. */
export function makeNew(storage: Storage = localStorage): void {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
  for (const key of keys) if (key.startsWith('cribpocalypse:') && !KEEP.test(key)) storage.removeItem(key);
}
