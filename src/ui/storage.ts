import { AiLevel } from '../ai';
import { Session } from './session';

export type Speed = 'slow' | 'normal' | 'fast';

export interface Settings {
  level: AiLevel;
  speed: Speed;
  sound: boolean;
  /** Shake cards in your hand that would score during pegging. */
  hints: boolean;
  /** Play with augment cards. Takes effect from the next new game. */
  augments: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  level: 'medium', speed: 'normal', sound: true, hints: true, augments: true,
};

export const SPEED_FACTOR: Record<Speed, number> = { slow: 1.6, normal: 1, fast: 0.5 };

export interface AppState {
  settings: Settings;
  session: Session | null;
}

const KEY = 'cribpocalypse:v2';
const VERSION = 2;

export function loadApp(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { v: number } & AppState;
      if (saved.v === VERSION) {
        const session = saved.session && saved.session.game?.config && saved.session.aug ? saved.session : null;
        if (session) {
          session.callouts = [null, null];
          session.announcement = null;
        }
        return { settings: { ...DEFAULT_SETTINGS, ...saved.settings }, session };
      }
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

export function randomSeed(): number {
  const fromUrl = new URLSearchParams(location.search).get('seed');
  if (fromUrl && Number.isFinite(Number(fromUrl))) return Number(fromUrl);
  return crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647;
}
