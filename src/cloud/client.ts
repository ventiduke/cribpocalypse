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
  /** The newest documents of a collection, newest first. `createdAt` comes back in milliseconds. */
  latest(collection: string, most: number): Promise<Record<string, unknown>[]>;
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

async function connect(): Promise<CloudClient> {
  const [{ initializeApp }, auth, store] = await Promise.all([
    import('firebase/app'), import('firebase/auth'), import('firebase/firestore/lite'),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  const session = auth.getAuth(app);
  // The same anonymous account is kept on the device between visits.
  await session.authStateReady();
  const user = session.currentUser ?? (await auth.signInAnonymously(session)).user;
  const db = store.getFirestore(app);
  return {
    uid: user.uid,
    async latest(collection, most) {
      try {
        const found = await store.getDocs(store.query(
          store.collection(db, collection), store.orderBy('createdAt', 'desc'), store.limit(most),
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
