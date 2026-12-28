import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, test } from 'vitest';

const root = join(__dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('installing the game on a phone', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
    start_url: string; scope: string; display: string; orientation: string; icons: { src: string; sizes: string; type: string; purpose?: string }[];
  };

  test('the manifest opens the game where it lives, without the browser\'s bars', () => {
    // Relative, because the game is served from a folder and not from the top of a site.
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(['fullscreen', 'standalone']).toContain(manifest.display);
  });

  test('it is held sideways, on a home screen and in the phone app', () => {
    expect(manifest.orientation).toBe('landscape');
    expect(read('android/app/src/main/AndroidManifest.xml')).toContain('android:screenOrientation="sensorLandscape"');
  });

  test('every icon it names is there, in the sizes a phone asks for', () => {
    for (const icon of manifest.icons) expect(existsSync(join(root, 'public', icon.src)), icon.src).toBe(true);
    const png = manifest.icons.filter((icon) => icon.type === 'image/png');
    expect(png.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(png.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });

  test('the page links the manifest and an icon for iPhones', () => {
    const page = read('src/index.html');
    expect(page).toContain('rel="manifest" href="./manifest.webmanifest"');
    expect(page).toContain('rel="apple-touch-icon" href="./apple-touch-icon.png"');
    expect(existsSync(join(root, 'public/apple-touch-icon.png'))).toBe(true);
  });

  test('the service worker has the three lines the build fills in, once each', () => {
    const worker = read('public/sw.js');
    expect(worker.split("'__BUILD__'")).toHaveLength(2);
    expect(worker.split("['__FILES__']")).toHaveLength(2);
    expect(worker.split("['__THEMES__']")).toHaveLength(2);
    // The build looks for exactly these.
    const publish = read('scripts/publish.mjs');
    expect(publish).toContain(`"'__BUILD__'"`);
    expect(publish).toContain(`"['__FILES__']"`);
    expect(publish).toContain(`"['__THEMES__']"`);
  });

  test('a new build never takes over by itself: the page decides when', () => {
    const worker = read('public/sw.js');
    const install = worker.slice(worker.indexOf("addEventListener('install'"), worker.indexOf("addEventListener('activate'"));
    expect(install).not.toContain('skipWaiting');
    expect(worker).toContain("event.data === 'take-over'");
  });
});

describe('what an installed game keeps', () => {
  const HOME = 'https://example.test/game/';
  const path = (file: string) => HOME + file;

  /** Runs the real worker with pretend caches and a pretend network. */
  function worker(earlier: Record<string, string[]> = {}) {
    const stores = new Map<string, Map<string, string>>(
      Object.entries(earlier).map(([name, files]) => [name, new Map(files.map((f) => [path(f), 'old']))]));
    const asked: string[] = [];
    let online = true;
    const address = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, HOME).href;
    const fetch = async (r: string | { url: string }) => {
      asked.push(address(r));
      if (!online) throw new Error('offline');
      return { status: 200, ok: true, body: 'new', clone() { return this; } };
    };
    const open = async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      const add = async (r: { url: string }) => { await fetch(r); store.set(address(r), 'new'); };
      return {
        add, addAll: (all: { url: string }[]) => Promise.all(all.map(add)),
        put: async (r: { url: string }) => { store.set(address(r), 'new'); },
        keys: async () => [...store.keys()].map((url) => ({ url })),
      };
    };
    const caches = {
      open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name),
      match: async (r: { url: string }) => {
        for (const store of stores.values()) if (store.has(address(r))) return { body: store.get(address(r)) };
        return undefined;
      },
    };
    const on: Record<string, (event: unknown) => void> = {};
    class Request { url: string; constructor(file: string) { this.url = address(file); } }
    const code = read('public/sw.js').replace("'__BUILD__'", "'NEW'")
      .replace("['__FILES__']", "['index.html', 'assets/a.js']")
      .replace("['__THEMES__']", "['themes/a/table.webp', 'themes/b/table.webp']");
    runInNewContext(code, {
      self: { location: { href: path('sw.js') }, addEventListener: (type: string, f: (event: unknown) => void) => { on[type] = f; }, clients: { claim: async () => {} } },
      caches, fetch, Request, URL, Set, Promise, Response, setTimeout,
    });
    const wait = async (type: string) => { let done: unknown; on[type]({ waitUntil: (p: unknown) => { done = p; } }); await done; };
    return {
      install: () => wait('install'), activate: () => wait('activate'), asked, offline: () => { online = false; },
      get: async (file: string) => {
        let answer: unknown;
        on.fetch({ request: { url: path(file), method: 'GET', mode: 'no-cors' }, respondWith: (p: unknown) => { answer = p; } });
        return await answer as { body: string };
      },
      kept: () => [...(stores.get('cribpocalypse-NEW') ?? new Map<string, string>()).keys()].map((url) => url.slice(HOME.length)).sort(),
      names: () => [...stores.keys()],
    };
  }

  test('a first install fetches the game but no theme', async () => {
    const w = worker();
    await w.install();
    expect(w.kept()).toEqual(['assets/a.js', 'index.html']);
  });

  test('a theme is kept once it has been used, and then works with no connection', async () => {
    const w = worker();
    await w.install();
    await w.get('themes/a/table.webp');
    expect(w.kept()).toContain('themes/a/table.webp');
    expect(w.kept()).not.toContain('themes/b/table.webp');
    w.offline();
    expect((await w.get('themes/a/table.webp')).body).toBe('new');
  });

  test('an update brings the theme in use along, afresh, and leaves out one that is gone', async () => {
    const w = worker({ 'cribpocalypse-OLD': ['index.html', 'themes/a/table.webp', 'themes/gone/x.webp'] });
    await w.install();
    await w.activate();
    expect(w.kept()).toEqual(['assets/a.js', 'index.html', 'themes/a/table.webp']);
    expect(w.names()).toEqual(['cribpocalypse-NEW']);
    w.offline();
    expect((await w.get('themes/a/table.webp')).body).toBe('new');
  });
});
