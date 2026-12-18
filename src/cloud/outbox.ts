// Documents waiting to be sent. Anything the game reports goes through here,
// so a note written with no connection is kept on the device and sent later.

import { CloudClient, classify } from './client';

export interface OutboxItem {
  /** The document id. Sending the same item twice cannot make two documents. */
  id: string;
  collection: string;
  data: Record<string, unknown>;
  queuedAt: number;
  /** Times the server has refused it. */
  refusals: number;
}

export interface OutboxStore {
  load(): OutboxItem[];
  save(items: OutboxItem[]): void;
}

export const MAX_ITEMS = 40;
export const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** A refused item is tried this many times before it is given up on. */
export const MAX_REFUSALS = 12;

const KEY = 'cribpocalypse:outbox:v1';

/** The device's own storage. Quietly holds nothing when storage is blocked. */
export const deviceStore: OutboxStore = {
  load() {
    try {
      const items = JSON.parse(localStorage.getItem(KEY) ?? '[]') as OutboxItem[];
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  },
  save(items) {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      // Full or blocked storage: the item is lost if this send fails, and that is all.
    }
  },
};

/** An id that stands for this device's own: the document is filed under whoever is signed in when it is sent. */
export const OWN_ID = '@me';

/**
 * Adds an item, dropping the oldest when the outbox is full. An id already
 * waiting is not added twice, unless `replace` says the newer one should take
 * its place: right for a document that is rewritten, such as a profile.
 */
export function enqueue(store: OutboxStore, item: Omit<OutboxItem, 'refusals'>, replace = false): void {
  let waiting = store.load();
  const same = (other: OutboxItem) => other.id === item.id && other.collection === item.collection;
  if (waiting.some(same)) {
    if (!replace) return;
    waiting = waiting.filter((other) => !same(other));
  }
  store.save([...waiting, { ...item, refusals: 0 }].slice(-MAX_ITEMS));
}

export interface FlushResult {
  /** Ids the server now has. */
  sent: string[];
  /** Items still waiting. */
  waiting: number;
}

/**
 * Tries to send everything, oldest first. Stops at the first sign of no
 * connection. An item the server refuses stays for a later try, since the
 * rules may not be in place yet, until it has been refused too often or has
 * grown too old.
 */
export async function flush(
  store: OutboxStore, connect: () => Promise<CloudClient>, now: number,
): Promise<FlushResult> {
  const sent: string[] = [];
  const fresh = store.load().filter((item) => now - item.queuedAt <= MAX_AGE_MS);
  store.save(fresh);
  if (fresh.length === 0) return { sent, waiting: 0 };

  let client: CloudClient;
  try {
    client = await connect();
  } catch {
    return { sent, waiting: fresh.length };
  }

  for (const item of fresh) {
    /** The item leaves the outbox, or stays with one more refusal against it. */
    const settle = (keep: boolean) => store.save(store.load().flatMap((other) => {
      // The very item that was tried: one put in its place meanwhile stays as it is.
      if (other.id !== item.id || other.collection !== item.collection || other.queuedAt !== item.queuedAt) return [other];
      return keep ? [{ ...other, refusals: other.refusals + 1 }] : [];
    }));
    try {
      await client.create(item.collection, item.id === OWN_ID ? client.uid : item.id, item.data);
      sent.push(item.id);
      settle(false);
    } catch (error) {
      const { failure } = classify(error);
      if (failure === 'offline') break;
      settle(failure === 'denied' && item.refusals + 1 < MAX_REFUSALS);
    }
  }
  return { sent, waiting: store.load().length };
}
