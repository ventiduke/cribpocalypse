// Tables for two phones. A table is a document in `rooms`, named by its code,
// with the moves of its games in a list underneath it. Moves are numbered
// from 0 and can only be added, one after the last, so both devices read the
// same game in the same order. See src/online/protocol.ts for what a move is.
//
// Keep in step with the `rooms` block in firestore.rules.

import { CloudError, classify, signedIn } from './client';

export const ROOM_VERSION = 1;

/** A table as stored. `guest` is empty until someone joins. */
export interface RoomInfo {
  code: string;
  host: string;
  guest: string;
  hostName: string;
  guestName: string;
  seed: number;
  augments: boolean;
}

export interface RoomMove {
  /** Its place in the list, from 0. */
  n: number;
  /** Who made it: 0 for the host, 1 for the guest. */
  seat: number;
  /** The action, as text. */
  action: string;
  /** When the server stored it, in milliseconds, or 0 if not known. */
  at: number;
}

export interface Rooms {
  /** This device's anonymous id. */
  uid: string;
  /** Opens a new table. `taken` if the code is in use. */
  create(code: string, room: { hostName: string; seed: number; augments: boolean; build: string }): Promise<'ok' | 'taken'>;
  find(code: string): Promise<RoomInfo | null>;
  /** Takes the empty seat. `full` if someone else has it. */
  join(code: string, guestName: string): Promise<'ok' | 'full'>;
  /** Calls back with the table now and whenever it changes. Returns how to stop. */
  watchRoom(code: string, on: (room: RoomInfo | null) => void, fail: (error: CloudError) => void): () => void;
  /** Calls back with every stored move, in order, now and whenever one is added. Returns how to stop. */
  watchMoves(code: string, on: (moves: RoomMove[]) => void, fail: (error: CloudError) => void): () => void;
  /** Adds move `n`. `taken` if the list has moved on, or has not got that far. */
  move(code: string, move: { n: number; seat: number; action: string }): Promise<'ok' | 'taken'>;
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function roomInfo(code: string, data: Record<string, unknown>): RoomInfo {
  return {
    code, host: text(data.host), guest: text(data.guest), hostName: text(data.hostName),
    guestName: text(data.guestName), seed: num(data.seed), augments: data.augments === true,
  };
}

let connecting: Promise<Rooms> | null = null;

/** The tables service. Automated browser tests can stand in their own by setting `window.__cribRooms`. */
export function rooms(): Promise<Rooms> {
  const standIn = (globalThis as { __cribRooms?: Rooms }).__cribRooms;
  if (standIn) return Promise.resolve(standIn);
  connecting ??= connect().catch((error) => {
    connecting = null; // let the next call try again
    throw classify(error);
  });
  return connecting;
}

async function connect(): Promise<Rooms> {
  // The full Firestore SDK, for its live listeners. Loaded only when someone plays across two phones.
  const [{ app, uid }, store] = await Promise.all([signedIn(), import('firebase/firestore')]);
  const db = store.getFirestore(app);
  const room = (code: string) => store.doc(db, 'rooms', code);
  const denied = (error: unknown) => classify(error).failure === 'denied';
  return {
    uid,
    async create(code, { hostName, seed, augments, build }) {
      try {
        if ((await store.getDoc(room(code))).exists()) return 'taken';
        await store.setDoc(room(code), {
          v: ROOM_VERSION, host: uid, guest: '', hostName, guestName: '', seed, augments, build,
          createdAt: store.serverTimestamp(),
        });
        return 'ok';
      } catch (error) {
        throw classify(error);
      }
    },
    async find(code) {
      try {
        const found = await store.getDoc(room(code));
        return found.exists() ? roomInfo(code, found.data() as Record<string, unknown>) : null;
      } catch (error) {
        throw classify(error);
      }
    },
    async join(code, guestName) {
      try {
        await store.updateDoc(room(code), { guest: uid, guestName });
        return 'ok';
      } catch (error) {
        if (denied(error)) return 'full';
        throw classify(error);
      }
    },
    watchRoom(code, on, fail) {
      return store.onSnapshot(
        room(code),
        (found) => on(found.exists() ? roomInfo(code, found.data() as Record<string, unknown>) : null),
        (error) => fail(classify(error)),
      );
    },
    watchMoves(code, on, fail) {
      const moves = store.query(store.collection(db, 'rooms', code, 'moves'), store.orderBy('n'));
      return store.onSnapshot(
        moves,
        // Metadata changes are how a move this device wrote is seen to be stored.
        { includeMetadataChanges: true },
        (found) => on(found.docs
          // A move this device wrote counts only once the server has taken it.
          .filter((doc) => !doc.metadata.hasPendingWrites)
          .map((doc) => {
            const data = doc.data() as Record<string, unknown>;
            const at = data.createdAt as { toMillis?: () => number } | null | undefined;
            return { n: num(data.n), seat: num(data.seat), action: text(data.action), at: at?.toMillis ? at.toMillis() : 0 };
          })),
        (error) => fail(classify(error)),
      );
    },
    async move(code, { n, seat, action }) {
      try {
        await store.setDoc(store.doc(db, 'rooms', code, 'moves', String(n)), {
          n, seat, uid, action, createdAt: store.serverTimestamp(),
        });
        return 'ok';
      } catch (error) {
        // The rules refuse a number that is already used, or that skips ahead.
        if (denied(error)) return 'taken';
        throw classify(error);
      }
    },
  };
}
