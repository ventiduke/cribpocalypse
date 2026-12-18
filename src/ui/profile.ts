// Keeps this device's entry on the boards up to date: its chosen name and
// practice bests. Sent only when it has changed, and only while the player
// shares stats.

import { saveProfile } from '../cloud';
import { PracticeBest, loadBoardName, markProfileSent, profileSent } from './storage';

/** How long to leave a profile the server has not taken before offering it again. */
const RETRY_MS = 5 * 60 * 1000;

let lastTry = { key: '', at: 0 };

/** `sent`: the server has it. `waiting`: kept on this device and offered again later. `idle`: nothing to send. */
export type ProfileSync = 'sent' | 'waiting' | 'idle';

export function syncProfile(best: PracticeBest, share: boolean, now = Date.now()): Promise<ProfileSync> {
  if (!share) return Promise.resolve('idle');
  const profile = { name: loadBoardName(), count: best.count, discard: best.discard };
  const sent = profileSent();
  // Nothing to show yet. Once something has been sent, an empty profile is a change like any other:
  // it is how a name is taken back.
  if (!sent && !profile.name && !profile.count && !profile.discard) return Promise.resolve('idle');
  const key = JSON.stringify(profile);
  if (sent === key) return Promise.resolve('idle');
  if (lastTry.key === key && now - lastTry.at < RETRY_MS) return Promise.resolve('waiting');
  lastTry = { key, at: now };
  // Marked only once the server has it, so a profile refused today (rules not
  // published, no connection) is offered again later.
  return saveProfile(profile).then((result): ProfileSync => {
    if (result !== 'sent') return 'waiting';
    markProfileSent(key);
    return 'sent';
  }, (): ProfileSync => 'waiting');
}
