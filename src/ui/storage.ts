import { DEFAULT_THEME, Look, cleanLook, lookOf } from '../theme';
import { AiLevel } from '../ai';
import { AUGMENTS, DEFAULT_AUGMENT_CONFIG, HOUSE_DECKS, STARTER_DECK, canAdd, deckReady, emptyPiles } from '../augments';
import { STANDARD_RULES } from '../engine/rules';
import { tableClosed } from '../online';
import { Session } from './session';
import { LanguageCode } from '../text';

export type Speed = 'slow' | 'normal' | 'fast';

export interface Settings {
  level: AiLevel;
  /** How many play, the player included. More than two is a big table. */
  players: number;
  speed: Speed;
  sound: boolean;
  /** In the phone app: small shakes for points and turns. */
  buzz: boolean;
  /** On your turn, shake the played cards that a card in your hand would score with. */
  hints: boolean;
  /** Play with augment cards. Takes effect from the next new game. */
  augments: boolean;
  /** With augments: play with a deck of your own, rather than from one shared pile. */
  decks: boolean;
  /** Count down while you decide on an augment, and carry on when it runs out. */
  augmentTimer: boolean;
  /** Send an anonymous record of each finished game, for balance numbers. */
  shareStats: boolean;
  /** Which theme fills each part of the look: table, cards, board, effects, sounds. */
  look: Look;
  /** Smoke, rain, stars: whatever the theme has moving over the table. */
  motion: boolean;
  /** Everything is unlocked, whatever has been earned. For testing, and for those who had it all before there was a track. */
  openAll: boolean;
  /** The language's code, or empty for whatever the phone uses. */
  language: LanguageCode | '';
  /** At a table this player opens, every card may be used, unlocked or not. */
  allCards: boolean;
}

/** Seconds allowed for an augment decision at each game speed. */
export const AUGMENT_SECONDS: Record<Speed, number> = { slow: 20, normal: 12, fast: 7 };

export const DEFAULT_SETTINGS: Settings = {
  level: 'easy', players: 2, speed: 'normal', sound: true, buzz: true, hints: true, augments: true, decks: true, augmentTimer: true, shareStats: true,
  look: lookOf(DEFAULT_THEME), motion: true, openAll: false, allCards: false, language: '',
};

export const SPEED_FACTOR: Record<Speed, number> = { slow: 1.6, normal: 1, fast: 0.5 };

export interface AppState {
  settings: Settings;
  session: Session | null;
  /** The easiest level the computer has played the game at so far. What a win is worth goes by that. */
  easiest?: AiLevel;
}

const KEY = 'cribpocalypse:v2';
/** Bumped when a saved game from an older build can no longer be resumed. Settings carry over. */
const VERSION = 6;
/** Older saves whose games can be brought up to date and carried on. */
const READABLE = [4, 5, VERSION];

export function loadApp(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { v: number } & AppState;
      const settings = { ...DEFAULT_SETTINGS, ...saved.settings };
      // Whoever played before there was a track had everything, and keeps it.
      if (saved.settings && saved.settings.openAll === undefined) settings.openAll = true;
      // A look saved by an older build, or naming a theme since removed, still loads: see resolveLook.
      settings.look = cleanLook(saved.settings?.look, DEFAULT_THEME);
      const session = READABLE.includes(saved.v ?? 0) && saved.session?.game?.config && saved.session.aug ? saved.session : null;
      if (session) {
        session.callouts = [null, null];
        session.announcement = null;
        // A game saved by an older build has no tally, so it is not reported.
        session.tally ??= null;
        session.gameId ??= '';
        session.startedAt ??= 0;
        session.me ??= 0;
        session.remote ??= false;
        // A game saved before House Rules is played on without any, to the limits it began with.
        session.game.rules ??= STANDARD_RULES;
        session.game.hiddenCrib ??= null;
        session.aug.rules ??= [];
        // Or before players had decks of their own.
        session.aug = { ...emptyPiles(session.game.config.players), ...session.aug };
        session.aug.config = { ...DEFAULT_AUGMENT_CONFIG, ...session.aug.config };
      }
      return { settings, session, easiest: session ? saved.easiest : undefined };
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

/** How many decks a player can keep. */
export const DECK_SLOTS = 3;
/** Where the one deck is kept that may hold any card, for tables where all cards are unlocked. */
export const OPEN_SLOT = DECK_SLOTS;

/** The player's own decks, and which one they play with. A deck may be half built. The last is the one for `OPEN_SLOT`. */
export interface SavedDecks {
  active: number;
  decks: string[][];
}

const DECKS_KEY = 'cribpocalypse:decks:v1';

export function loadDecks(): SavedDecks {
  let saved: Partial<SavedDecks> = {};
  try {
    saved = JSON.parse(localStorage.getItem(DECKS_KEY) ?? '{}') as Partial<SavedDecks>;
  } catch { /* Start again with the first deck. */ }
  const lists = Array.isArray(saved.decks) ? saved.decks : [STARTER_DECK.cards];
  lists[OPEN_SLOT] ??= HOUSE_DECKS[1].cards;
  // Built up card by card, so one that has left the game, or is now limited, drops out.
  const decks = Array.from({ length: OPEN_SLOT + 1 }, (_, i) => (
    (Array.isArray(lists[i]) ? lists[i] : []).reduce<string[]>((deck, id) => (id in AUGMENTS && canAdd(deck, id) ? [...deck, id] : deck), [])));
  const active = Number(saved.active);
  return { active: Number.isInteger(active) && active >= 0 && active < DECK_SLOTS ? active : 0, decks };
}

export function saveDecks(decks: SavedDecks): void {
  try {
    localStorage.setItem(DECKS_KEY, JSON.stringify(decks));
  } catch { /* As for games. */ }
}

/** True for a deck that is finished, with only cards its player has. */
export const deckPlays = (deck: readonly string[], owned: ReadonlySet<string>): boolean => deckReady(deck) && deck.every((id) => owned.has(id));

/** The deck to play with now: the chosen one if it can be played, or the first deck. */
export function playDeck(owned: ReadonlySet<string>): string[] {
  const { active, decks } = loadDecks();
  return deckPlays(decks[active], owned) ? decks[active] : STARTER_DECK.cards;
}

/** The deck for a table where all cards are unlocked. */
export function openDeck(): string[] {
  const deck = loadDecks().decks[OPEN_SLOT];
  return deckReady(deck) ? deck : HOUSE_DECKS[1].cards;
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

const LEARNED_KEY = 'cribpocalypse:learned:v1';

/** The lessons finished on this device, by id. */
export function loadLearned(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveLearned(id: string): void {
  try {
    localStorage.setItem(LEARNED_KEY, JSON.stringify([...new Set([...loadLearned(), id])]));
  } catch { /* The lesson can be played again. */ }
}

export function randomSeed(): number {
  const fromUrl = new URLSearchParams(location.search).get('seed');
  if (fromUrl && Number.isFinite(Number(fromUrl))) return Number(fromUrl);
  return crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647;
}

/** What the player is called. Friends at a table and everyone on the leaderboards can see it. */
const NAME_KEY = 'cribpocalypse:name';
/** Older builds kept a name for the leaderboards alone. It was public already, so it carries over. */
const BOARD_NAME_KEY = 'cribpocalypse:board-name';
/** The name on playtest notes, where it is not the player's own. Only the owner sees it. */
const NOTE_NAME_KEY = 'cribpocalypse:tester';

function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A name is a convenience.
  }
}

export const loadName = (): string => kept(NAME_KEY) ?? kept(BOARD_NAME_KEY) ?? '';
export const saveName = (name: string): void => keep(NAME_KEY, name.replace(/\s+/g, ' ').trim());
/** Whether the player has been asked for a name. An empty one is an answer too. */
export const nameAsked = (): boolean => (kept(NAME_KEY) ?? kept(BOARD_NAME_KEY)) !== null;
/** What to offer when asking: the name there is, or the one given on a note. It is not public until the player saves it. */
export const suggestedName = (): string => loadName() || (kept(NOTE_NAME_KEY) ?? '').slice(0, 20);

export const loadNoteName = (): string => loadName() || (kept(NOTE_NAME_KEY) ?? '');
export const saveNoteName = (name: string): void => keep(NOTE_NAME_KEY, name.trim());

/** A table this device has sat at. */
export interface KnownTable {
  code: string;
  /** When the table was opened, as far as this device knows. */
  at: number;
  /** True once someone has ended play there. */
  ended: boolean;
}

/** Remembers a table, newest first. Twenty is plenty: older ones have long since closed. */
export function withTable(known: KnownTable[], code: string, at: number): KnownTable[] {
  return [{ code, at, ended: false }, ...known.filter((t) => t.code !== code)].slice(0, 20);
}

export function withEnded(known: KnownTable[], code: string): KnownTable[] {
  return known.map((t) => (t.code === code ? { ...t, ended: true } : t));
}

/** The table to offer a way back to: the latest one that is still open. */
export function openTableOf(known: KnownTable[], now: number): string {
  return known.find((t) => !t.ended && !tableClosed(t.at, now))?.code ?? '';
}

/** Tables that have run out of time, whose records can be cleared away. An hour's grace covers a clock that is a little off. */
export function closedTables(known: KnownTable[], now: number): string[] {
  return known.filter((t) => tableClosed(t.at + 60 * 60 * 1000, now)).map((t) => t.code);
}

const TABLES_KEY = 'cribpocalypse:tables';

export function loadTables(): KnownTable[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TABLES_KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((t): t is KnownTable => typeof t?.code === 'string' && typeof t?.at === 'number')
      .map((t) => ({ code: t.code, at: t.at, ended: t.ended === true }));
  } catch {
    return [];
  }
}

export function saveTables(known: KnownTable[]): void {
  try {
    localStorage.setItem(TABLES_KEY, JSON.stringify(known));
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

/** The profile last handed to the outbox, so it is sent again only when it changes. */
const PROFILE_KEY = 'cribpocalypse:profile-sent';

export function profileSent(): string {
  try {
    return localStorage.getItem(PROFILE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function markProfileSent(profile: string): void {
  try {
    localStorage.setItem(PROFILE_KEY, profile);
  } catch {
    // It is sent again next time, which does no harm.
  }
}

const NOTES_KEY = 'cribpocalypse:notes';

interface NotesState { reader: boolean; seen: number }

function notesState(): NotesState {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTES_KEY) ?? '{}') as Partial<NotesState>;
    return { reader: saved.reader === true, seen: typeof saved.seen === 'number' && Number.isFinite(saved.seen) ? saved.seen : 0 };
  } catch {
    return { reader: false, seen: 0 };
  }
}

function saveNotesState(patch: Partial<NotesState>): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify({ ...notesState(), ...patch }));
  } catch {
    // Not worth interrupting anything for.
  }
}

/** Whether this device was allowed to read the playtest notes when it last asked: it gets a link to them. */
export const loadNotesReader = (): boolean => notesState().reader;
export const saveNotesReader = (reader: boolean): void => saveNotesState({ reader });

/** When the newest note this device has shown was received, so newer ones can be marked. */
export const loadNotesSeen = (): number => notesState().seen;
export const saveNotesSeen = (seen: number): void => saveNotesState({ seen });
