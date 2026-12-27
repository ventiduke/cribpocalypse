// Big tables: 3 to 8 seats, up to eight phones. A table is a document in
// `tables`, named by its code. People are added to its lists as they sit
// down, until whoever opened it starts the game by writing move 0. After that
// it is a list of numbered moves, as for two phones (see rooms.ts).
//
// Keep in step with the `tables` block in firestore.rules.

import { CloudError, classify, signedIn } from './client';
import type { RoomMove } from './rooms';

export const TABLE_VERSION = 1;

export interface TableInfo {
  code: string;
  /** Who sits where, by device id. The first opened the table. */
  uids: string[];
  names: string[];
  /** Each person's deck as text, or empty where decks are not used. */
  decks: string[];
  /** Seats in all. The computer takes those that are empty when the game starts. */
  size: number;
  level: string;
  /** What is played: own decks, own decks with every card allowed, random decks, or no augments. */
  kind: string;
  seed: number;
  build: string;
  /** When the server stored it, in milliseconds, or 0 if not known yet. */
  createdAt: number;
}

export interface Tables {
  uid: string;
  create(code: string, table: Omit<TableInfo, 'code' | 'uids' | 'names' | 'decks' | 'createdAt'> & { name: string; deck: string }): Promise<'ok' | 'taken'>;
  find(code: string): Promise<TableInfo | null>;
  /** Takes the next empty seat. `full` if there is none, or the game has begun. */
  join(code: string, name: string, deck: string): Promise<'ok' | 'full'>;
  watch(code: string, on: (table: TableInfo | null) => void, fail: (error: CloudError) => void): () => void;
  watchMoves(code: string, on: (moves: RoomMove[]) => void, fail: (error: CloudError) => void): () => void;
  /** Adds move `n`. `taken` if the list has moved on, or has not got that far. */
  move(code: string, move: { n: number; seat: number; action: string }): Promise<'ok' | 'taken'>;
  /** Deletes a closed table and its moves. */
  remove(code: string): Promise<'gone' | 'kept'>;
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const texts = (v: unknown) => (Array.isArray(v) ? v.map(text) : []);
const millis = (v: unknown) => (v as { toMillis?: () => number } | null | undefined)?.toMillis?.() ?? 0;

const tableInfo = (code: string, data: Record<string, unknown>): TableInfo => ({
  code, uids: texts(data.uids), names: texts(data.names), decks: texts(data.decks), size: num(data.size), level: text(data.level),
  kind: text(data.kind), seed: num(data.seed), build: text(data.build), createdAt: millis(data.createdAt),
});

let connecting: Promise<Tables> | null = null;

/** The big tables service. Automated browser tests can stand in their own by setting `window.__cribTables`. */
export function tables(): Promise<Tables> {
  const standIn = (globalThis as { __cribTables?: Tables }).__cribTables;
  if (standIn) return Promise.resolve(standIn);
  connecting ??= connect().catch((error) => {
    connecting = null; // let the next call try again
    throw classify(error);
  });
  return connecting;
}

async function connect(): Promise<Tables> {
  const [{ app, uid }, store] = await Promise.all([signedIn(), import('firebase/firestore')]);
  const db = store.getFirestore(app);
  const table = (code: string) => store.doc(db, 'tables', code);
  const denied = (error: unknown) => classify(error).failure === 'denied';
  const find = async (code: string) => {
    const found = await store.getDoc(table(code));
    return found.exists() ? tableInfo(code, found.data() as Record<string, unknown>) : null;
  };
  return {
    uid,
    async create(code, { name, deck, size, level, kind, seed, build }) {
      try {
        if (await find(code)) return 'taken';
        await store.setDoc(table(code), {
          v: TABLE_VERSION, uids: [uid], names: [name], decks: [deck], size, level, kind, seed, build, createdAt: store.serverTimestamp(),
        });
        return 'ok';
      } catch (error) {
        throw classify(error);
      }
    },
    async find(code) {
      try {
        return await find(code);
      } catch (error) {
        throw classify(error);
      }
    },
    async join(code, name, deck) {
      // Two people sitting down at once would both take the same seat: the rules
      // refuse the second, who looks again and takes the next.
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          const now = await find(code);
          if (!now || (now.uids.length >= now.size && !now.uids.includes(uid))) return 'full';
          if (now.uids.includes(uid)) return 'ok';
          await store.updateDoc(table(code), { uids: [...now.uids, uid], names: [...now.names, name], decks: [...now.decks, deck] });
          return 'ok';
        } catch (error) {
          if (!denied(error)) throw classify(error);
          await new Promise((next) => setTimeout(next, 150 + Math.random() * 350));
        }
      }
      return 'full';
    },
    watch(code, on, fail) {
      return store.onSnapshot(table(code), (found) => on(found.exists() ? tableInfo(code, found.data() as Record<string, unknown>) : null), (error) => fail(classify(error)));
    },
    watchMoves(code, on, fail) {
      return store.onSnapshot(
        store.query(store.collection(db, 'tables', code, 'moves'), store.orderBy('n')),
        { includeMetadataChanges: true },
        // A move this device wrote counts only once the server has taken it.
        (found) => on(found.docs.filter((doc) => !doc.metadata.hasPendingWrites).map((doc) => {
          const data = doc.data() as Record<string, unknown>;
          return { n: num(data.n), seat: num(data.seat), action: text(data.action), at: millis(data.createdAt) };
        })),
        (error) => fail(classify(error)),
      );
    },
    async move(code, { n, seat, action }) {
      try {
        await store.setDoc(store.doc(db, 'tables', code, 'moves', String(n)), { n, seat, uid, action, createdAt: store.serverTimestamp() });
        return 'ok';
      } catch (error) {
        if (denied(error)) return 'taken';
        throw classify(error);
      }
    },
    async remove(code) {
      try {
        if (!(await find(code))) return 'gone';
        const moves = await store.getDocs(store.collection(db, 'tables', code, 'moves'));
        for (let from = 0; from < moves.docs.length; from += 400) {
          const batch = store.writeBatch(db);
          for (const doc of moves.docs.slice(from, from + 400)) batch.delete(doc.ref);
          await batch.commit();
        }
        await store.deleteDoc(table(code));
        return 'gone';
      } catch (error) {
        if (denied(error)) return 'kept';
        throw classify(error);
      }
    },
  };
}
