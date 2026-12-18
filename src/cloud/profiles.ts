// What a player shows on the boards beyond their games: a name of their
// choosing and their practice bests. One document for each device, named by
// its id, which only that device can write. Shaped to match the `players`
// rules in firestore.rules: change one and change the other.

import { clip } from './feedback';

export const PROFILE_VERSION = 1;
export const PROFILE_LIMITS = { name: 20, score: 100000 } as const;

export interface Profile {
  /** Empty for a player who has not chosen one. */
  name: string;
  /** Best practice scores. */
  count: number;
  discard: number;
}

const score = (n: number) => (Number.isSafeInteger(n) ? Math.min(PROFILE_LIMITS.score, Math.max(0, n)) : 0);

/** The document for a profile, with every field inside what the rules allow. */
export function profileDoc(profile: Profile): Record<string, unknown> {
  return {
    v: PROFILE_VERSION,
    name: clip(profile.name.replace(/\s+/g, ' ').trim(), PROFILE_LIMITS.name),
    count: score(profile.count),
    discard: score(profile.discard),
  };
}

/** A profile as it comes back from the database. Nothing in it can be trusted. */
export interface StoredProfile extends Profile {
  uid: string;
}

/** Reads a stored document, or returns null if it is not a profile of this version. */
export function storedProfile(doc: Record<string, unknown>): StoredProfile | null {
  if (doc.v !== PROFILE_VERSION || typeof doc.id !== 'string' || !doc.id) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    // The document's own name: the rules make sure it is the id of the device that wrote it.
    uid: doc.id,
    name: typeof doc.name === 'string' ? clip(doc.name.replace(/\s+/g, ' ').trim(), PROFILE_LIMITS.name) : '',
    count: score(Math.round(num(doc.count))),
    discard: score(Math.round(num(doc.discard))),
  };
}
