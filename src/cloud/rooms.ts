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
  /** The rules the game that opened it plays by (RULES in ui/build.ts). Others may deal different cards from one seed. */
  build: string;
  /** When the server stored it, in milliseconds, or 0 if not known yet. */
  createdAt: number;
  /** The turn timer, in seconds, or 0 for none. */
  timer: number;
  /** When each player's phone last said it was at the table, by the server's clock, or 0 if it never has. */
  hostSeen: number;
  guestSeen: number;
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
  create(code: string, room: { hostName: string; seed: number; augments: boolean; build: string; timer: number }): Promise<'ok' | 'taken'>;
  find(code: string): Promise<RoomInfo | null>;
  /** Takes the empty seat. `full` if someone else has it. */
  join(code: string, guestName: string): Promise<'ok' | 'full'>;
  /** Calls back with the table now and whenever it changes. Returns how to stop. */
  watchRoom(code: string, on: (room: RoomInfo | null) => void, fail: (error: CloudError) => void): () => void;
  /** Calls back with every stored move, in order, now and whenever one is added. Returns how to stop. */
  watchMoves(code: string, on: (moves: RoomMove[]) => void, fail: (error: CloudError) => void): () => void;
  /** Adds move `n`. `taken` if the list has moved on, or has not got that far. */
  move(code: string, move: { n: number; seat: number; action: string }): Promise<'ok' | 'taken'>;
  /**
   * Says this phone is at the table, as the host (seat 0) or the guest (seat 1).
   * `refused` if the database would not take it: the table has closed, or its
   * rules are older than this.
   */
  beat(code: string, seat: number): Promise<'ok' | 'refused'>;
  /**
   * Deletes a closed table and its moves. Only its players may, and only once
   * it has run out of time. `gone` if it is deleted or was not there; `kept` if
   * the database would not allow it.
   */
  remove(code: string): Promise<'gone' | 'kept'>;
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const millis = (v: unknown) => {
  const at = v as { toMillis?: () => number } | null | undefined;
  return at?.toMillis ? at.toMillis() : 0;
};

function roomInfo(code: string, data: Record<string, unknown>): RoomInfo {
  return {
    code, host: text(data.host), guest: text(data.guest), hostName: text(data.hostName),
    guestName: text(data.guestName), seed: num(data.seed), augments: data.augments === true, build: text(data.build),
    createdAt: millis(data.createdAt), timer: num(data.timer),
    hostSeen: millis(data.hostSeen), guestSeen: millis(data.guestSeen),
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
    async create(code, { hostName, seed, augments, build, timer }) {
      try {
        if ((await store.getDoc(room(code))).exists()) return 'taken';
        await store.setDoc(room(code), {
          v: ROOM_VERSION, host: uid, guest: '', hostName, guestName: '', seed, augments, build,
          // Only a table that has a timer says so, so a table without one is stored as it always was.
          ...(timer > 0 ? { timer } : {}),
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
        // The server's time for something this device has just written is not known until it is stored.
        { includeMetadataChanges: true },
        (found) => {
          if (found.metadata.hasPendingWrites) return;
          on(found.exists() ? roomInfo(code, found.data() as Record<string, unknown>) : null);
        },
        (error) => fail(classify(error)),
      );
    },
    async beat(code, seat) {
      try {
        await store.updateDoc(room(code), { [seat === 0 ? 'hostSeen' : 'guestSeen']: store.serverTimestamp() });
        return 'ok';
      } catch (error) {
        if (denied(error)) return 'refused';
        throw classify(error);
      }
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
            return { n: num(data.n), seat: num(data.seat), action: text(data.action), at: millis(data.createdAt) };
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
    async remove(code) {
      try {
        if (!(await store.getDoc(room(code))).exists()) return 'gone';
        // The moves go first: the rules look at the table to decide who may delete them.
        const moves = await store.getDocs(store.collection(db, 'rooms', code, 'moves'));
        for (let from = 0; from < moves.docs.length; from += 400) {
          const batch = store.writeBatch(db);
          for (const doc of moves.docs.slice(from, from + 400)) batch.delete(doc.ref);
          await batch.commit();
        }
        await store.deleteDoc(room(code));
        return 'gone';
      } catch (error) {
        if (denied(error)) return 'kept';
        throw classify(error);
      }
    },
  };
}
