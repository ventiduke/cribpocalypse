import { AiLevel } from '../ai';
import { Session } from './session';

export type Speed = 'slow' | 'normal' | 'fast';

export interface Settings {
  level: AiLevel;
  speed: Speed;
  sound: boolean;
  /** On your turn, shake the played cards that a card in your hand would score with. */
  hints: boolean;
  /** Play with augment cards. Takes effect from the next new game. */
  augments: boolean;
  /** Count down while you decide on an augment, and carry on when it runs out. */
  augmentTimer: boolean;
  /** Send an anonymous record of each finished game, for balance numbers. */
  shareStats: boolean;
}

/** Seconds allowed for an augment decision at each game speed. */
export const AUGMENT_SECONDS: Record<Speed, number> = { slow: 20, normal: 12, fast: 7 };

export const DEFAULT_SETTINGS: Settings = {
  level: 'medium', speed: 'normal', sound: true, hints: true, augments: true, augmentTimer: true, shareStats: true,
};

export const SPEED_FACTOR: Record<Speed, number> = { slow: 1.6, normal: 1, fast: 0.5 };

export interface AppState {
  settings: Settings;
  session: Session | null;
}

const KEY = 'cribpocalypse:v2';
/** Bumped when a saved game from an older build can no longer be resumed. Settings carry over. */
const VERSION = 4;

export function loadApp(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { v: number } & AppState;
      const settings = { ...DEFAULT_SETTINGS, ...saved.settings };
      const session = saved.v === VERSION && saved.session?.game?.config && saved.session.aug ? saved.session : null;
      if (session) {
        session.callouts = [null, null];
        session.announcement = null;
        // A game saved by an older build has no tally, so it is not reported.
        session.tally ??= null;
        session.gameId ??= '';
        session.startedAt ??= 0;
        session.me ??= 0;
        session.remote ??= false;
      }
      return { settings, session };
    }
  } catch {
    // A broken save is not worth crashing for: start fresh.
  }
  return { settings: DEFAULT_SETTINGS, session: null };
}

export function saveApp(state: AppState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...state }));
  } catch {
    // Storage can be full or blocked; the game still works without saving.
  }
}

/** Best practice scores on this device. */
export interface PracticeBest {
  count: number;
  discard: number;
}

const PRACTICE_KEY = 'cribpocalypse:practice:v1';

export function loadBest(): PracticeBest {
  try {
    const saved = JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? '{}') as Partial<PracticeBest>;
    return { count: Number(saved.count) || 0, discard: Number(saved.discard) || 0 };
  } catch {
    return { count: 0, discard: 0 };
  }
}

export function saveBest(best: PracticeBest): void {
  try {
    localStorage.setItem(PRACTICE_KEY, JSON.stringify(best));
  } catch {
    // Not worth interrupting a drill for.
  }
}

export function randomSeed(): number {
  const fromUrl = new URLSearchParams(location.search).get('seed');
  if (fromUrl && Number.isFinite(Number(fromUrl))) return Number(fromUrl);
  return crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647;
}

/** The name a tester gave, remembered for the feedback form and for a shared table. */
const NAME_KEY = 'cribpocalypse:tester';

export function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim());
  } catch {
    // The name is a convenience.
  }
}

/** The code of the table this device last sat at, so it can go back after a reload. */
const TABLE_KEY = 'cribpocalypse:table';

export function loadTableCode(): string {
  try {
    return localStorage.getItem(TABLE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveTableCode(code: string): void {
  try {
    if (code) localStorage.setItem(TABLE_KEY, code);
    else localStorage.removeItem(TABLE_KEY);
  } catch {
    // Without it the player types the code again.
  }
}

/** The last game reported, so a reload does not report it again. */
const REPORTED_KEY = 'cribpocalypse:reported';

export function wasReported(gameId: string): boolean {
  try {
    return localStorage.getItem(REPORTED_KEY) === gameId;
  } catch {
    return false;
  }
}

export function markReported(gameId: string): void {
  try {
    localStorage.setItem(REPORTED_KEY, gameId);
  } catch {
    // Without storage the outbox still refuses to queue the same game twice.
  }
}
