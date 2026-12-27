// What this device has already read from a shared list, kept so that the next
// visit asks only for what is new. Every document read counts towards the
// database's free allowance, so the same ones are not read twice.

import type { CloudClient } from './client';

type Doc = Record<string, unknown>;

export interface Kept {
  /** Newest first, as the client gives them. */
  docs: Doc[];
  /** When the whole list was last read afresh. */
  freshAt: number;
}

export interface Shelf {
  load(collection: string): Promise<Kept | null>;
  save(collection: string, kept: Kept): Promise<void>;
}

/** The most the rules let one question ask for, and the most that is kept. */
export const MOST_KEPT = 500;
/** What a device that has nothing yet reads. */
export const FIRST_READ = 150;
/** After this long the list is read afresh, so what was deleted goes from here too. */
export const STALE_MS = 14 * 24 * 60 * 60 * 1000;

const at = (doc: Doc) => (typeof doc.createdAt === 'number' ? doc.createdAt : 0);

/** The newest documents of a collection, reading only those this device has not seen. */
export async function catchUp(client: CloudClient, shelf: Shelf, collection: string, now: number): Promise<Doc[]> {
  const kept = await shelf.load(collection).catch(() => null);
  const usable = kept && kept.docs.length > 0 && now >= kept.freshAt && now - kept.freshAt < STALE_MS ? kept : null;
  let docs: Doc[];
  if (usable) {
    const fresh = await client.latest(collection, MOST_KEPT, Math.max(...usable.docs.map(at)));
    // A document that was rewritten comes back as new, and takes the place of the old one.
    const ids = new Set(fresh.map((doc) => doc.id));
    // A full answer may have left some out between these and the kept ones: then only these are sure.
    const old = fresh.length < MOST_KEPT ? usable.docs.filter((doc) => !ids.has(doc.id)) : [];
    docs = [...fresh, ...old].sort((a, b) => at(b) - at(a)).slice(0, MOST_KEPT);
  } else docs = await client.latest(collection, FIRST_READ);
  await shelf.save(collection, { docs, freshAt: usable ? usable.freshAt : now }).catch(() => undefined);
  return docs;
}

/** Runs one step on the device's own database. Rejects where there is none, or it is blocked. */
function withStore<T>(mode: IDBTransactionMode, step: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('cribpocalypse', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('shelf');
    opening.onblocked = () => reject(new Error('blocked'));
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const work = db.transaction('shelf', mode);
      const request = step(work.objectStore('shelf'));
      work.oncomplete = () => { db.close(); resolve(request.result); };
      work.onerror = work.onabort = () => { db.close(); reject(work.error); };
    };
  });
}

/** Too big for localStorage, so it has a small database on the device. */
export const deviceShelf: Shelf = {
  async load(collection) {
    const kept = await withStore('readonly', (store) => store.get(collection)) as Kept | undefined;
    return kept && Array.isArray(kept.docs) && typeof kept.freshAt === 'number' ? kept : null;
  },
  async save(collection, kept) {
    await withStore('readwrite', (store) => store.put(kept, collection));
  },
};
