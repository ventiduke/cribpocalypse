// What the rest of the game may ask of the cloud.

import { CloudClient, cloudClient } from './client';
import { CloudError } from './client';
import { FeedbackInput, StoredNote, feedbackDoc, newId, storedNote } from './feedback';
import { GameReport, StoredGame, gameDoc, storedGame } from './games';
import { FlushResult, OWN_ID, OutboxStore, deviceStore, enqueue, flush } from './outbox';
import { Profile, StoredProfile, profileDoc, storedProfile } from './profiles';
import { Shelf, catchUp, deviceShelf } from './shelf';

export { FEEDBACK_KINDS, FEEDBACK_LIMITS, clip, feedbackDoc, newId, noteText, storedNote } from './feedback';
export type { FeedbackInput, FeedbackKind, StoredNote } from './feedback';
export { GAME_LIMITS, GAME_VERSION, gameDoc, storedGame } from './games';
export type { GameReport, StoredGame } from './games';
export { CloudError, classify } from './client';
export { ROOM_VERSION, rooms } from './rooms';
export type { RoomInfo, RoomMove, Rooms } from './rooms';
export { TABLE_VERSION, tables } from './tables';
export type { TableInfo, Tables } from './tables';
export type { CloudClient, CloudFailure } from './client';
export { MAX_AGE_MS, MAX_ITEMS, MAX_REFUSALS, OWN_ID, deviceStore, enqueue, flush } from './outbox';
export { PROFILE_LIMITS, PROFILE_VERSION, profileDoc, storedProfile } from './profiles';
export type { Profile, StoredProfile } from './profiles';
export { FIRST_READ, MOST_KEPT, STALE_MS, catchUp } from './shelf';
export type { Kept, Shelf } from './shelf';
export type { OutboxItem, OutboxStore } from './outbox';

let flushing: Promise<FlushResult> | null = null;

/** Sends whatever is waiting. Calls made while one is running share its result. */
export function flushOutbox(
  store: OutboxStore = deviceStore, connect: () => Promise<CloudClient> = cloudClient,
): Promise<FlushResult> {
  flushing ??= flush(store, connect, Date.now()).finally(() => {
    flushing = null;
  });
  return flushing;
}

/** True when something is waiting to be sent. */
export function outboxWaiting(store: OutboxStore = deviceStore): boolean {
  return store.load().length > 0;
}

/**
 * Files a playtest note. It is saved on the device first, then sent:
 * "sent" means the server has it, "saved" that it will go later.
 */
export async function sendFeedback(
  input: FeedbackInput, store: OutboxStore = deviceStore, connect: () => Promise<CloudClient> = cloudClient,
): Promise<'sent' | 'saved'> {
  const id = newId();
  // A flush already under way started before this note was queued and will not carry it.
  const busy = flushing;
  enqueue(store, { id, collection: 'feedback', data: feedbackDoc(input), queuedAt: Date.now() });
  if (busy) await busy.catch(() => undefined);
  const result = await flushOutbox(store, connect);
  return result.sent.includes(id) ? 'sent' : 'saved';
}

export interface NotesLoaded {
  /** This device's id: what has to be on the readers' list for it to be allowed. */
  uid: string;
  /** False when the rules refused: this device is not on the readers' list. */
  allowed: boolean;
  /** Newest first. */
  notes: StoredNote[];
}

/**
 * The playtest notes, for whoever is allowed to read them: a device whose id
 * is listed in the `readers` collection (see firestore.rules). Anyone else
 * gets `allowed: false` and their id, so it can be added. Throws a CloudError
 * when the notes cannot be reached at all.
 */
export async function loadNotes(most = 500, connect: () => Promise<CloudClient> = cloudClient): Promise<NotesLoaded> {
  const client = await connect();
  try {
    const docs = await client.latest('feedback', most);
    return { uid: client.uid, allowed: true, notes: docs.map(storedNote).filter((n): n is StoredNote => n !== null) };
  } catch (error) {
    if (error instanceof CloudError && error.failure === 'denied') return { uid: client.uid, allowed: false, notes: [] };
    throw error;
  }
}

/**
 * Files the record of a finished game under the game's own id, so the same
 * game is never recorded twice. It goes through the outbox like a note.
 */
export async function reportGame(
  id: string, report: GameReport, store: OutboxStore = deviceStore, connect: () => Promise<CloudClient> = cloudClient,
): Promise<'sent' | 'saved'> {
  const busy = flushing;
  enqueue(store, { id, collection: 'games', data: gameDoc(report), queuedAt: Date.now() });
  if (busy) await busy.catch(() => undefined);
  const result = await flushOutbox(store, connect);
  return result.sent.includes(id) ? 'sent' : 'saved';
}

export interface GamesLoaded {
  games: StoredGame[];
  /** This device's id, to pick out its own games. */
  uid: string;
}

/** The most recent game records, newest first. Throws a CloudError when they cannot be read. */
export async function loadGames(shelf: Shelf = deviceShelf, connect: () => Promise<CloudClient> = cloudClient): Promise<GamesLoaded> {
  const client = await connect();
  const docs = await catchUp(client, shelf, 'games', Date.now());
  return { uid: client.uid, games: docs.map(storedGame).filter((g): g is StoredGame => g !== null) };
}

/**
 * Files this device's profile for the boards, in place of the one before.
 * It goes through the outbox like a note.
 */
export async function saveProfile(
  profile: Profile, store: OutboxStore = deviceStore, connect: () => Promise<CloudClient> = cloudClient,
): Promise<'sent' | 'saved'> {
  const busy = flushing;
  enqueue(store, { id: OWN_ID, collection: 'players', data: profileDoc(profile), queuedAt: Date.now() }, true);
  if (busy) await busy.catch(() => undefined);
  const result = await flushOutbox(store, connect);
  return result.sent.includes(OWN_ID) ? 'sent' : 'saved';
}

/** The profiles players have filed. Throws a CloudError when they cannot be read. */
export async function loadPlayers(shelf: Shelf = deviceShelf, connect: () => Promise<CloudClient> = cloudClient): Promise<StoredProfile[]> {
  const client = await connect();
  const docs = await catchUp(client, shelf, 'players', Date.now());
  return docs.map(storedProfile).filter((p): p is StoredProfile => p !== null);
}
