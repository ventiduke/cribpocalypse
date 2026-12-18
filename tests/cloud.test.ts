import { describe, expect, test } from 'vitest';
import {
  CloudClient, CloudError, FEEDBACK_LIMITS, FeedbackInput, MAX_AGE_MS, MAX_ITEMS, MAX_REFUSALS, OutboxItem,
  OutboxStore, classify, clip, enqueue, feedbackDoc, flush, newId, sendFeedback,
} from '../src/cloud';

function memoryStore(items: OutboxItem[] = []): OutboxStore & { items: OutboxItem[] } {
  const store = {
    items,
    load: () => store.items.map((item) => ({ ...item })),
    save: (next: OutboxItem[]) => { store.items = next.map((item) => ({ ...item })); },
  };
  return store;
}

/** A server that takes what it is given, unless told to fail. */
function fakeServer(fail: (id: string, attempt: number) => CloudError | null = () => null) {
  const docs: { collection: string; id: string; data: Record<string, unknown> }[] = [];
  const attempts: Record<string, number> = {};
  const client: CloudClient = {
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
