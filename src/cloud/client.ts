// The one place that talks to Firebase. The SDK is loaded on first use, so
// the game itself starts without it and plays without a connection.

import { FIREBASE_CONFIG } from './config';

/** Why a write did not go through, as far as the caller needs to know. */
export type CloudFailure =
  /** No connection, or the service could not be reached. Worth trying again. */
  | 'offline'
  /** The security rules said no. Worth trying again later: the rules may not be in place yet. */
  | 'denied'
  /** The document itself is bad. Trying again will not help. */
  | 'rejected';

export class CloudError extends Error {
  constructor(readonly failure: CloudFailure, message: string) {
    super(message);
  }
}

export interface CloudClient {
  /**
   * Creates a document under a given id. The client adds the signed-in
   * device's `uid` and the server's time as `createdAt`.
   */
  create(collection: string, id: string, data: Record<string, unknown>): Promise<void>;
  /** The newest documents of a collection, newest first, or only those since a time. `createdAt` is in milliseconds. */
  latest(collection: string, most: number, since?: number): Promise<Record<string, unknown>[]>;
  /** This device's anonymous id. */
  uid: string;
}

const REJECTED = ['invalid-argument', 'failed-precondition', 'out-of-range', 'already-exists'];

/** Sorts an SDK error into the three kinds the outbox cares about. */
export function classify(error: unknown): CloudError {
  if (error instanceof CloudError) return error;
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const message = error instanceof Error ? error.message : String(error);
  if (code === 'permission-denied' || code === 'unauthenticated') return new CloudError('denied', message);
  if (REJECTED.includes(code)) return new CloudError('rejected', message);
  return new CloudError('offline', message);
}

let connecting: Promise<CloudClient> | null = null;

/** Loads the SDK, signs this device in anonymously and returns the client. */
export function cloudClient(): Promise<CloudClient> {
  connecting ??= connect().catch((error) => {
    connecting = null; // let the next call try again
    throw classify(error);
  });
  return connecting;
}

let signingIn: Promise<{ app: import('firebase/app').FirebaseApp; uid: string }> | null = null;

/** The Firebase app with this device signed in anonymously. Shared by everything that talks to Firebase. */
export function signedIn(): Promise<{ app: import('firebase/app').FirebaseApp; uid: string }> {
  signingIn ??= (async () => {
    const [{ initializeApp }, auth] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app = initializeApp(FIREBASE_CONFIG);
    const session = auth.getAuth(app);
    // The same anonymous account is kept on the device between visits.
    await session.authStateReady();
    const user = session.currentUser ?? (await auth.signInAnonymously(session)).user;
    return { app, uid: user.uid };
  })().catch((error) => {
    signingIn = null; // let the next call try again
    throw error;
  });
  return signingIn;
}

async function connect(): Promise<CloudClient> {
  const [{ app, uid }, store] = await Promise.all([signedIn(), import('firebase/firestore/lite')]);
  const user = { uid };
  const db = store.getFirestore(app);
  return {
    uid: user.uid,
    async latest(collection, most, since) {
      try {
        const found = await store.getDocs(store.query(
          store.collection(db, collection),
          // The server's times are finer than a millisecond, so the last one known may come again. None is missed.
          ...(since === undefined ? [] : [store.where('createdAt', '>=', store.Timestamp.fromMillis(since))]),
          store.orderBy('createdAt', 'desc'), store.limit(most),
        ));
        return found.docs.map((doc) => {
          const data = doc.data() as Record<string, unknown>;
          const at = data.createdAt as { toMillis?: () => number } | undefined;
          return { ...data, id: doc.id, createdAt: at?.toMillis ? at.toMillis() : 0 };
        });
      } catch (error) {
        throw classify(error);
      }
    },
    async create(collection, id, data) {
      try {
        await store.setDoc(store.doc(db, collection, id), {
          ...data, uid: user.uid, createdAt: store.serverTimestamp(),
        });
      } catch (error) {
        throw classify(error);
      }
    },
  };
}
