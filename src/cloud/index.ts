// What the rest of the game may ask of the cloud.

import { CloudClient, cloudClient } from './client';
import { FeedbackInput, feedbackDoc, newId } from './feedback';
import { GameReport, StoredGame, gameDoc, storedGame } from './games';
import { FlushResult, OutboxStore, deviceStore, enqueue, flush } from './outbox';

export { FEEDBACK_KINDS, FEEDBACK_LIMITS, clip, feedbackDoc, newId } from './feedback';
export type { FeedbackInput, FeedbackKind } from './feedback';
export { GAME_LIMITS, GAME_VERSION, gameDoc, storedGame } from './games';
export type { GameReport, StoredGame } from './games';
export { CloudError, classify } from './client';
export { ROOM_VERSION, rooms } from './rooms';
export type { RoomInfo, RoomMove, Rooms } from './rooms';
export type { CloudClient, CloudFailure } from './client';
export { MAX_AGE_MS, MAX_ITEMS, MAX_REFUSALS, deviceStore, enqueue, flush } from './outbox';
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
export async function loadGames(most = 500, connect: () => Promise<CloudClient> = cloudClient): Promise<GamesLoaded> {
  const client = await connect();
  const docs = await client.latest('games', most);
  return { uid: client.uid, games: docs.map(storedGame).filter((g): g is StoredGame => g !== null) };
}
