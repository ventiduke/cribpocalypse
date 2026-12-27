import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  CloudClient, CloudError, FEEDBACK_LIMITS, FeedbackInput, GAME_LIMITS, GameReport, MAX_AGE_MS, MAX_ITEMS,
  MAX_REFUSALS, OWN_ID, OutboxItem, OutboxStore, PROFILE_LIMITS, classify, clip, enqueue, feedbackDoc, flush, gameDoc,
  FIRST_READ, Kept, MOST_KEPT, STALE_MS, Shelf, catchUp, loadGames, loadNotes, loadPlayers, newId, noteText, profileDoc, reportGame, saveProfile, sendFeedback, storedGame, storedNote, storedProfile,
} from '../src/cloud';

function memoryStore(items: OutboxItem[] = []): OutboxStore & { items: OutboxItem[] } {
  const store = {
    items,
    load: () => store.items.map((item) => ({ ...item })),
    save: (next: OutboxItem[]) => { store.items = next.map((item) => ({ ...item })); },
  };
  return store;
}

function memoryShelf(): Shelf & { kept: Map<string, Kept> } {
  const kept = new Map<string, Kept>();
  return { kept, load: async (name) => kept.get(name) ?? null, save: async (name, what) => { kept.set(name, what); } };
}

/** A server that takes what it is given, unless told to fail. */
function fakeServer(fail: (id: string, attempt: number) => CloudError | null = () => null) {
  const docs: { collection: string; id: string; data: Record<string, unknown> }[] = [];
  const attempts: Record<string, number> = {};
  const client: CloudClient = {
    uid: 'device-1',
    async latest(collection, most) {
      return docs.filter((d) => d.collection === collection).slice(-most).reverse()
        .map((d, i) => ({ ...d.data, id: d.id, uid: 'device-1', createdAt: 1000 - i }));
    },
    async create(collection, id, data) {
      attempts[id] = (attempts[id] ?? 0) + 1;
      const error = fail(id, attempts[id]);
      if (error) throw error;
      docs.push({ collection, id, data });
    },
  };
  return { docs, attempts, connect: async () => client };
}

const item = (id: string, queuedAt = 1000): Omit<OutboxItem, 'refusals'> =>
  ({ id, collection: 'feedback', data: { text: id }, queuedAt });

const note = (over: Partial<FeedbackInput> = {}): FeedbackInput => ({
  kind: 'idea', text: 'More augments please', name: 'Sam', build: 'abc123', where: 'game:pegging',
  seed: 42, round: 3, scores: '61-58', screen: '390x844', agent: 'test', details: '{}', writtenAt: 1700000000000,
  ...over,
});

describe('outbox', () => {
  test('sends everything in order and empties itself', async () => {
    const store = memoryStore();
    enqueue(store, item('a'));
    enqueue(store, item('b'));
    const server = fakeServer();
    const result = await flush(store, server.connect, 2000);
    expect(result).toEqual({ sent: ['a', 'b'], waiting: 0 });
    expect(server.docs.map((d) => d.id)).toEqual(['a', 'b']);
    expect(store.items).toEqual([]);
  });

  test('with no connection nothing is lost, and nothing after the first failure is tried', async () => {
    const store = memoryStore();
    enqueue(store, item('a'));
    enqueue(store, item('b'));
    const server = fakeServer(() => new CloudError('offline', 'no network'));
    expect(await flush(store, server.connect, 2000)).toEqual({ sent: [], waiting: 2 });
    expect(server.attempts).toEqual({ a: 1 });
    expect(store.items.map((i) => [i.id, i.refusals])).toEqual([['a', 0], ['b', 0]]);
    // The SDK failing to load at all is the same thing.
    const down = async () => { throw new CloudError('offline', 'could not load'); };
    expect(await flush(store, down, 2000)).toEqual({ sent: [], waiting: 2 });
  });

  test('a refused note waits for a later try, and is given up on in the end', async () => {
    const store = memoryStore();
    enqueue(store, item('a'));
    enqueue(store, item('b'));
    // The rules are not in place yet: everything is refused, then they are.
    let open = false;
    const server = fakeServer(() => (open ? null : new CloudError('denied', 'rules')));
    expect(await flush(store, server.connect, 2000)).toEqual({ sent: [], waiting: 2 });
    expect(store.items.map((i) => i.refusals)).toEqual([1, 1]);
    open = true;
    expect(await flush(store, server.connect, 3000)).toEqual({ sent: ['a', 'b'], waiting: 0 });

    // One that is refused for good goes after enough tries.
    enqueue(store, item('c'));
    open = false;
    for (let i = 0; i < MAX_REFUSALS - 1; i++) await flush(store, server.connect, 4000);
    expect(store.items.map((i) => i.id)).toEqual(['c']);
    await flush(store, server.connect, 4000);
    expect(store.items).toEqual([]);
  });

  test('a note the server calls malformed is dropped at once, and the rest still go', async () => {
    const store = memoryStore();
    enqueue(store, item('bad'));
    enqueue(store, item('good'));
    const server = fakeServer((id) => (id === 'bad' ? new CloudError('rejected', 'bad field') : null));
    expect(await flush(store, server.connect, 2000)).toEqual({ sent: ['good'], waiting: 0 });
  });

  test('old notes expire and a full outbox drops its oldest', async () => {
    const store = memoryStore();
    enqueue(store, item('old', 0));
    enqueue(store, item('new', MAX_AGE_MS));
    const server = fakeServer();
    expect((await flush(store, server.connect, MAX_AGE_MS + 1)).sent).toEqual(['new']);
    for (let i = 0; i < MAX_ITEMS + 5; i++) enqueue(store, item(`n${i}`));
    expect(store.items).toHaveLength(MAX_ITEMS);
    expect(store.items[0].id).toBe('n5');
  });

  test('errors from the SDK are sorted by their code', () => {
    expect(classify({ code: 'permission-denied', message: 'x' }).failure).toBe('denied');
    expect(classify({ code: 'invalid-argument', message: 'x' }).failure).toBe('rejected');
    expect(classify({ code: 'unavailable', message: 'x' }).failure).toBe('offline');
    expect(classify(new TypeError('Failed to fetch')).failure).toBe('offline');
  });
});

describe('feedback notes', () => {
  test('a note is sent as one flat document', async () => {
    const store = memoryStore();
    const server = fakeServer();
    expect(await sendFeedback(note(), store, server.connect)).toBe('sent');
    expect(server.docs).toHaveLength(1);
    expect(server.docs[0].collection).toBe('feedback');
    expect(server.docs[0].id).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(server.docs[0].data).toEqual({
      kind: 'idea', text: 'More augments please', name: 'Sam', build: 'abc123', where: 'game:pegging',
      seed: 42, round: 3, scores: '61-58', screen: '390x844', agent: 'test', details: '{}',
      writtenAt: 1700000000000,
    });
  });

  test('a note written with no connection is saved, then goes with the next flush', async () => {
    const store = memoryStore();
    let online = false;
    const server = fakeServer(() => (online ? null : new CloudError('offline', 'no network')));
    expect(await sendFeedback(note(), store, server.connect)).toBe('saved');
    expect(store.items).toHaveLength(1);
    online = true;
    expect((await flush(store, server.connect, Date.now())).sent).toHaveLength(1);
    expect(server.docs[0].data.text).toBe('More augments please');
  });

  test('a reader gets the notes newest first, and anything that is not a note is left out', async () => {
    const server = fakeServer();
    const store = memoryStore();
    await sendFeedback(note({ text: 'first' }), store, server.connect);
    await sendFeedback(note({ text: 'second', kind: 'bug', name: '' }), store, server.connect);
    server.docs.push({ collection: 'feedback', id: 'junk', data: { text: '   ', kind: 'bug' } });
    server.docs.push({ collection: 'feedback', id: 'odd', data: { text: 'third', kind: 'rant', seed: 'x', details: 7 } });
    const loaded = await loadNotes(500, server.connect);
    expect(loaded.allowed).toBe(true);
    expect(loaded.uid).toBe('device-1');
    expect(loaded.notes.map((n) => [n.text, n.kind])).toEqual([['third', 'other'], ['second', 'bug'], ['first', 'idea']]);
    expect(loaded.notes[0]).toMatchObject({ id: 'odd', seed: 0, details: '', name: '' });
    expect(loaded.notes[2]).toMatchObject({ name: 'Sam', build: 'abc123', where: 'game:pegging', round: 3, scores: '61-58' });
  });

  test('a device that is not a reader is told so, with its id; no connection is still an error', async () => {
    const refused: CloudClient = {
      uid: 'device-9', create: async () => undefined,
      latest: async () => { throw new CloudError('denied', 'Missing or insufficient permissions.'); },
    };
    expect(await loadNotes(500, async () => refused)).toEqual({ uid: 'device-9', allowed: false, notes: [] });
    const offline: CloudClient = { ...refused, latest: async () => { throw new CloudError('offline', 'no network'); } };
    await expect(loadNotes(500, async () => offline)).rejects.toMatchObject({ failure: 'offline' });
  });

  test('a note reads as plain text for pasting elsewhere', () => {
    const stored = storedNote({ ...feedbackDoc(note()), id: 'n1', uid: 'device-1', createdAt: Date.UTC(2026, 11, 18, 14, 3) })!;
    expect(noteText(stored)).toBe(
      '[idea] 2026-12-18 14:03 UTC · Sam · build abc123 · game:pegging · round 3 · score 61-58 · seed 42 · screen 390x844\nMore augments please');
    const bare = storedNote({ id: 'n2', text: 'Title is dull', kind: 'other', createdAt: Date.UTC(2026, 0, 2) })!;
    expect(noteText(bare)).toBe('[other] 2026-01-02 00:00 UTC · no name · build ?\nTitle is dull');
  });

  test('the rules let a note be read only by a device on the readers list', () => {
    const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
    const feedback = rules.slice(rules.indexOf('match /feedback/{note}'), rules.indexOf('match /games/{game}'));
    expect(feedback).toContain('allow get: if reader();');
    expect(feedback).toContain('allow list: if reader() && request.query.limit <= 500;');
    expect(rules).toContain('exists(/databases/$(database)/documents/readers/$(request.auth.uid))');
    // The list itself is kept in the console: the game can neither read nor write it.
    expect(rules).not.toMatch(/match \/readers\//);
  });

  test('every field is cut to what the rules allow', () => {
    const doc = feedbackDoc(note({
      text: `  ${'x'.repeat(5000)}  `, name: 'n'.repeat(100), agent: 'a'.repeat(1000), details: 'd'.repeat(9000),
      seed: Number.NaN, round: 2.5, kind: 'nonsense' as FeedbackInput['kind'],
    }));
    expect((doc.text as string).length).toBe(FEEDBACK_LIMITS.text);
    expect((doc.name as string).length).toBe(FEEDBACK_LIMITS.name);
    expect((doc.agent as string).length).toBe(FEEDBACK_LIMITS.agent);
    expect((doc.details as string).length).toBe(FEEDBACK_LIMITS.details);
    expect(doc.seed).toBe(0);
    expect(doc.round).toBe(0);
    expect(doc.kind).toBe('other');
  });

  test('clipping never splits a character', () => {
    expect(clip('ab😀cd', 3)).toBe('ab');
    expect(clip('ab😀cd', 4)).toBe('ab😀');
    expect(clip('short', 10)).toBe('short');
  });

  test('ids do not repeat', () => {
    const ids = new Set(Array.from({ length: 500 }, newId));
    expect(ids.size).toBe(500);
  });
});

describe('game records', () => {
  const report = (over: Partial<GameReport> = {}): GameReport => ({
    build: 'abc123', seed: 77, level: 'medium', augments: true, rounds: 8, won: true, you: 121, opponent: 96,
    skunk: 0, seconds: 640, data: [{ rounds: [1, 2, 3], points: [] }, { points: [] }], writtenAt: 1700000000000,
    ...over,
  });

  test('a game is one flat document with its detail as JSON', () => {
    expect(gameDoc(report())).toEqual({
      v: 1, build: 'abc123', seed: 77, level: 'medium', augments: true, rounds: 8, won: true, you: 121,
      opponent: 96, skunk: 0, seconds: 640, data: '{"rounds":[1,2,3],"points":[]}', writtenAt: 1700000000000,
    });
  });

  test('detail that is too long falls back to the shorter account', () => {
    const long = { rounds: 'x'.repeat(GAME_LIMITS.data), points: [] };
    expect(gameDoc(report({ data: [long, { points: [] }] })).data).toBe('{"points":[]}');
    expect(gameDoc(report({ data: [long, long] })).data).toBe('{}');
  });

  test('numbers are kept inside what the rules allow', () => {
    const doc = gameDoc(report({ rounds: 0, you: 5000, opponent: -3, skunk: 9, seconds: Number.NaN, seed: 1.5 }));
    expect(doc).toMatchObject({ rounds: 1, you: 999, opponent: 0, skunk: 2, seconds: 0, seed: 0 });
  });

  test('the same game is not queued or recorded twice', async () => {
    const store = memoryStore();
    let online = false;
    const server = fakeServer(() => (online ? null : new CloudError('offline', 'no network')));
    expect(await reportGame('game-1', report(), store, server.connect)).toBe('saved');
    expect(await reportGame('game-1', report(), store, server.connect)).toBe('saved');
    expect(store.items).toHaveLength(1);
    online = true;
    expect(await reportGame('game-2', report({ seed: 78 }), store, server.connect)).toBe('sent');
    expect(server.docs.map((d) => [d.collection, d.id])).toEqual([['games', 'game-1'], ['games', 'game-2']]);
  });

  test('games come back newest first, and anything that is not a game is left out', async () => {
    const store = memoryStore();
    const server = fakeServer();
    await reportGame('game-1', report(), store, server.connect);
    await reportGame('game-2', report({ seed: 78, won: false }), store, server.connect);
    const loaded = await loadGames(memoryShelf(), server.connect);
    expect(loaded.uid).toBe('device-1');
    expect(loaded.games.map((g) => [g.id, g.seed, g.won])).toEqual([['game-2', 78, false], ['game-1', 77, true]]);
    expect(loaded.games[0].data).toEqual({ rounds: [1, 2, 3], points: [] });

    expect(storedGame({ v: 2, data: '{}' })).toBeNull();
    expect(storedGame({ v: 1, data: 'not json', seed: 'x', won: 'yes' })).toMatchObject({ data: null, seed: 0, won: false });
  });
});

describe('player profiles', () => {
  test('a profile is one small document, tidied to what the rules allow', () => {
    expect(profileDoc({ name: '  Sam   the  Great ', count: 31, discard: 12 }))
      .toEqual({ v: 1, name: 'Sam the Great', count: 31, discard: 12 });
    const wild = profileDoc({ name: 'x'.repeat(80), count: 1e12, discard: -5 });
    expect((wild.name as string).length).toBe(PROFILE_LIMITS.name);
    expect(wild).toMatchObject({ count: PROFILE_LIMITS.score, discard: 0 });
    expect(profileDoc({ name: '', count: 2.5, discard: Number.NaN })).toMatchObject({ name: '', count: 0, discard: 0 });
  });

  test('it is filed under the device that sends it, and a newer one replaces one still waiting', async () => {
    const store = memoryStore();
    let online = false;
    const server = fakeServer(() => (online ? null : new CloudError('offline', 'no network')));
    expect(await saveProfile({ name: 'Sam', count: 10, discard: 0 }, store, server.connect)).toBe('saved');
    expect(await saveProfile({ name: 'Sam', count: 14, discard: 3 }, store, server.connect)).toBe('saved');
    expect(store.items).toHaveLength(1);
    expect(store.items[0]).toMatchObject({ id: OWN_ID, collection: 'players', data: { count: 14, discard: 3 } });
    online = true;
    expect(await saveProfile({ name: 'Sam', count: 15, discard: 3 }, store, server.connect)).toBe('sent');
    expect(server.docs).toEqual([
      { collection: 'players', id: 'device-1', data: { v: 1, name: 'Sam', count: 15, discard: 3 } },
    ]);
    expect(store.items).toEqual([]);
  });

  test('replacing is by collection as well as id, and plain items are still not queued twice', () => {
    const store = memoryStore();
    enqueue(store, { id: OWN_ID, collection: 'players', data: { n: 1 }, queuedAt: 1 }, true);
    enqueue(store, { id: OWN_ID, collection: 'other', data: { n: 2 }, queuedAt: 2 }, true);
    enqueue(store, { id: OWN_ID, collection: 'players', data: { n: 3 }, queuedAt: 3 }, true);
    enqueue(store, { id: OWN_ID, collection: 'other', data: { n: 4 }, queuedAt: 4 });
    expect(store.items.map((i) => [i.collection, i.data.n])).toEqual([['other', 2], ['players', 3]]);
  });

  test('profiles come back named by their document, and anything else is left out', async () => {
    const store = memoryStore();
    const server = fakeServer();
    await saveProfile({ name: 'Sam', count: 10, discard: 4 }, store, server.connect);
    expect(await loadPlayers(memoryShelf(), server.connect)).toEqual([{ uid: 'device-1', name: 'Sam', count: 10, discard: 4 }]);

    expect(storedProfile({ v: 2, id: 'a' })).toBeNull();
    expect(storedProfile({ v: 1 })).toBeNull();
    // The uid field inside a document is not what names the player: the document's own name is.
    expect(storedProfile({ v: 1, id: 'real', uid: 'someone-else', name: 7, count: '9', discard: 1e9 }))
      .toEqual({ uid: 'real', name: '', count: 0, discard: PROFILE_LIMITS.score });
    expect(storedProfile({ v: 1, id: 'a', name: `  ${'n'.repeat(60)}`, count: 3.6, discard: -1 }))
      .toMatchObject({ name: 'n'.repeat(PROFILE_LIMITS.name), count: 4, discard: 0 });
  });
});

describe('a shared list is read once', () => {
  /** A list of documents, counting each one it hands out, as the database's allowance does. */
  function counted(size: number) {
    const docs = Array.from({ length: size }, (_, i) => ({ id: `d${i}`, createdAt: 1000 + i * 10, n: 0 }));
    const list = {
      docs, reads: 0,
      client: {
        uid: 'me', create: async () => undefined,
        latest: async (_name: string, most: number, since = 0) => {
          const found = docs.filter((d) => d.createdAt >= since).sort((a, b) => b.createdAt - a.createdAt).slice(0, most);
          list.reads += found.length;
          return found.map((d) => ({ ...d }));
        },
      } satisfies CloudClient,
    };
    return list;
  }

  test('a second visit reads only what is new', async () => {
    const list = counted(400);
    const shelf = memoryShelf();
    expect(await catchUp(list.client, shelf, 'games', 5000)).toHaveLength(FIRST_READ);
    expect(list.reads).toBe(FIRST_READ);
    list.reads = 0;
    list.docs.push({ id: 'new', createdAt: 99999, n: 0 });
    const docs = await catchUp(list.client, shelf, 'games', 6000);
    expect(docs).toHaveLength(FIRST_READ + 1);
    expect(docs[0].id).toBe('new');
    expect(list.reads).toBe(2); // the new one, and the last one known
  });

  test('a rewritten document takes the place of the old one', async () => {
    const list = counted(5);
    const shelf = memoryShelf();
    await catchUp(list.client, shelf, 'players', 5000);
    Object.assign(list.docs[1], { createdAt: 8000, n: 7 });
    const docs = await catchUp(list.client, shelf, 'players', 6000);
    expect(docs).toHaveLength(5);
    expect(docs[0]).toMatchObject({ id: 'd1', n: 7 });
  });

  test('after two weeks, or with a clock put back, it is read afresh, so deleted ones go', async () => {
    const list = counted(5);
    const shelf = memoryShelf();
    await catchUp(list.client, shelf, 'games', 5000);
    list.docs.splice(0, 2);
    expect(await catchUp(list.client, shelf, 'games', 6000)).toHaveLength(5);
    expect(await catchUp(list.client, shelf, 'games', 5000 + STALE_MS)).toHaveLength(3);
    list.docs.pop();
    expect(await catchUp(list.client, shelf, 'games', 10)).toHaveLength(2);
  });

  test('more new ones than one question can bring leaves no gap', async () => {
    const list = counted(10);
    const shelf = memoryShelf();
    await catchUp(list.client, shelf, 'games', 5000);
    for (let i = 0; i < MOST_KEPT + 20; i++) list.docs.push({ id: `n${i}`, createdAt: 50000 + i, n: 0 });
    const docs = await catchUp(list.client, shelf, 'games', 6000);
    expect(docs).toHaveLength(MOST_KEPT);
    expect(docs.every((d) => String(d.id).startsWith('n'))).toBe(true);
  });

  test('a device that cannot keep anything still gets the list', async () => {
    const broken: Shelf = { load: async () => { throw new Error('blocked'); }, save: async () => { throw new Error('blocked'); } };
    expect(await catchUp(counted(3).client, broken, 'games', 5000)).toHaveLength(3);
  });
});
