// What the rest of the game may ask of the cloud.

import { CloudClient, cloudClient } from './client';
import { FeedbackInput, feedbackDoc, newId } from './feedback';
import { FlushResult, OutboxStore, deviceStore, enqueue, flush } from './outbox';

export { FEEDBACK_KINDS, FEEDBACK_LIMITS, clip, feedbackDoc, newId } from './feedback';
export type { FeedbackInput, FeedbackKind } from './feedback';
export { CloudError, classify } from './client';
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
