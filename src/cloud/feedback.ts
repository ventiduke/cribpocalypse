// Playtest notes. A note is a small flat document, shaped to match the
// `feedback` rules in firestore.rules: change one and change the other.

export const FEEDBACK_KINDS = ['bug', 'idea', 'balance', 'other'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Longest text each field may hold. The rules refuse anything longer. */
export const FEEDBACK_LIMITS = {
  text: 2000, name: 40, build: 40, where: 40, scores: 20, screen: 20, agent: 300, details: 4000,
} as const;

export interface FeedbackInput {
  kind: FeedbackKind;
  text: string;
  /** Who wrote it, if they chose to say. */
  name: string;
  /** Which build of the game they were on. */
  build: string;
  /** Where in the game they were: "home", "game:pegging", "practice:count". */
  where: string;
  /** The game's seed and round, or 0 outside a game. */
  seed: number;
  round: number;
  /** "you-opponent", or empty outside a game. */
  scores: string;
  /** Window size, such as "390x844". */
  screen: string;
  /** The browser's user agent. */
  agent: string;
  /** Anything else worth having, as JSON. Clipped to fit. */
  details: string;
  /** When it was written, by the device's clock. */
  writtenAt: number;
}

/** Cuts text to at most `max` UTF-16 units without splitting a character. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = '';
  for (const char of text) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out;
}

const whole = (n: number) => (Number.isSafeInteger(n) ? n : 0);

/** The document for a note, with every field inside what the rules allow. */
export function feedbackDoc(input: FeedbackInput): Record<string, unknown> {
  const L = FEEDBACK_LIMITS;
  return {
    kind: FEEDBACK_KINDS.includes(input.kind) ? input.kind : 'other',
    text: clip(input.text.trim(), L.text),
    name: clip(input.name.trim(), L.name),
    build: clip(input.build, L.build),
    where: clip(input.where, L.where),
    seed: whole(input.seed),
    round: whole(input.round),
    scores: clip(input.scores, L.scores),
    screen: clip(input.screen, L.screen),
    agent: clip(input.agent, L.agent),
    details: clip(input.details, L.details),
    writtenAt: whole(input.writtenAt),
  };
}

/** A note as it comes back from the database. Nothing in it can be trusted. */
export interface StoredNote extends FeedbackInput {
  id: string;
  /** The device that wrote it. */
  uid: string;
  /** When the server received it, in milliseconds. */
  createdAt: number;
}

/** Reads a stored document, or returns null if it is not a note. */
export function storedNote(doc: Record<string, unknown>): StoredNote | null {
  const text = (v: unknown, max: number) => (typeof v === 'string' ? clip(v, max) : '');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const L = FEEDBACK_LIMITS;
  const body = text(doc.text, L.text).trim();
  if (!body || typeof doc.id !== 'string') return null;
  return {
    id: doc.id, uid: text(doc.uid, 128), createdAt: num(doc.createdAt),
    kind: FEEDBACK_KINDS.includes(doc.kind as FeedbackKind) ? doc.kind as FeedbackKind : 'other',
    text: body, name: text(doc.name, L.name).trim(), build: text(doc.build, L.build), where: text(doc.where, L.where),
    seed: num(doc.seed), round: num(doc.round), scores: text(doc.scores, L.scores), screen: text(doc.screen, L.screen),
    agent: text(doc.agent, L.agent), details: text(doc.details, L.details), writtenAt: num(doc.writtenAt),
  };
}

/**
 * A note as plain text, for pasting somewhere else: a line saying what kind it
 * is, who wrote it and where they were, then the note itself.
 */
export function noteText(note: StoredNote): string {
  const when = new Date(note.createdAt || note.writtenAt).toISOString().slice(0, 16).replace('T', ' ');
  const head = [
    `[${note.kind}] ${when} UTC`, note.name || 'no name', `build ${note.build || '?'}`, note.where,
    note.round > 0 ? `round ${note.round}` : '', note.scores ? `score ${note.scores}` : '',
    note.seed > 0 ? `seed ${note.seed}` : '', note.screen ? `screen ${note.screen}` : '',
  ].filter(Boolean).join(' · ');
  return `${head}\n${note.text}`;
}

/** A document id: 20 characters that will not collide. */
export function newId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
