import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const root = join(__dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('installing the game on a phone', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
    start_url: string; scope: string; display: string; icons: { src: string; sizes: string; type: string; purpose?: string }[];
  };

  test('the manifest opens the game where it lives, without the browser\'s bars', () => {
    // Relative, because the game is served from a folder and not from the top of a site.
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(['fullscreen', 'standalone']).toContain(manifest.display);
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

  test('the service worker has the two lines the build fills in, once each', () => {
    const worker = read('public/sw.js');
    expect(worker.split("'__BUILD__'")).toHaveLength(2);
    expect(worker.split("['__FILES__']")).toHaveLength(2);
    // The build looks for exactly these.
    const publish = read('scripts/publish.mjs');
    expect(publish).toContain(`"'__BUILD__'"`);
    expect(publish).toContain(`"['__FILES__']"`);
  });

  test('a new build never takes over by itself: the page decides when', () => {
    const worker = read('public/sw.js');
    const install = worker.slice(worker.indexOf("addEventListener('install'"), worker.indexOf("addEventListener('activate'"));
    expect(install).not.toContain('skipWaiting');
    expect(worker).toContain("event.data === 'take-over'");
  });
});
