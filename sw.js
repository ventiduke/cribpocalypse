// The service worker: what lets the game be installed on a phone and opened
// with no connection. It keeps a copy of every file of one build, and hands
// them back when the page asks.
//
// The two lines below are filled in when the game is built (scripts/publish.mjs):
// the build's name, and the list of its files. A new build is a new copy of
// this file, which is how the browser knows there is an update. The new
// worker fetches its files and then waits: the page decides when to change
// over (src/ui/update.ts), so a game in play never has its files swapped under it.
const BUILD = "CnaIgzvm";
const FILES = ["apple-touch-icon.png","assets/index-CnaIgzvm.js","assets/index-DBKL6kym.css","assets/index.esm-Cr6fKm18.js","assets/index.esm-DOVSp38Q.js","assets/index.esm-DlaO74i-.js","assets/index.esm-Wu_toKel.js","assets/index.esm-rD6pt168.js","assets/tslib.es6-CcvhQHsE.js","favicon.svg","icon-192.png","icon-512.png","icon-maskable-512.png","index.html","manifest.webmanifest","themes/deco-stone-cats/board-art.webp","themes/deco-stone-cats/card-back.webp","themes/deco-stone-cats/face-A.webp","themes/deco-stone-cats/face-J.webp","themes/deco-stone-cats/face-K.webp","themes/deco-stone-cats/face-Q.webp","themes/deco-stone-cats/home.webp","themes/deco-stone-cats/suit-C.png","themes/deco-stone-cats/suit-D.png","themes/deco-stone-cats/suit-H.png","themes/deco-stone-cats/suit-S.png","themes/deco-stone-cats/table.webp","themes/quantum-resonance/augment-captain.webp","themes/quantum-resonance/augment-double-down.webp","themes/quantum-resonance/augment-double-tap.webp","themes/quantum-resonance/augment-double-trouble.webp","themes/quantum-resonance/augment-finders-keepers.webp","themes/quantum-resonance/augment-flush-with-points.webp","themes/quantum-resonance/augment-mitosis.webp","themes/quantum-resonance/augment-photo-finish.webp","themes/quantum-resonance/augment-recut.webp","themes/quantum-resonance/augment-shoot-the-moon.webp","themes/quantum-resonance/augment-skip-the-line.webp","themes/quantum-resonance/augment-sticky-fingers.webp","themes/quantum-resonance/augment-suit-up.webp","themes/quantum-resonance/augment-twinsies.webp","themes/quantum-resonance/board-art.webp","themes/quantum-resonance/card-back.webp","themes/quantum-resonance/face-A.webp","themes/quantum-resonance/face-J.webp","themes/quantum-resonance/face-K.webp","themes/quantum-resonance/face-Q.webp","themes/quantum-resonance/home.webp","themes/quantum-resonance/table.webp"];

const PREFIX = 'cribpocalypse-';
const CACHE = PREFIX + BUILD;
const HERE = new URL('./', self.location.href);
// A kept file is found by its address alone. Without this, a server's Vary header can make the
// copy fetched here count as a different file from the one the page asks for.
const LOOSE = { ignoreSearch: true, ignoreVary: true };

self.addEventListener('install', (event) => {
  // "reload" goes past the browser's own cache, so a file is never an older one of the same name.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'build' && event.ports[0]) event.ports[0].postMessage(BUILD);
  if (event.data === 'take-over') self.skipWaiting();
});

/** The page itself: the newest from the network if it comes within a few seconds, otherwise the copy kept here. */
async function page() {
  const kept = await caches.match(new URL('index.html', HERE).href, LOOSE);
  try {
    const fresh = await Promise.race([
      fetch(HERE.href, { cache: 'no-cache' }),
      new Promise((_resolve, reject) => { if (kept) setTimeout(() => reject(new Error('slow')), 4000); }),
    ]);
    if (fresh.ok) return fresh;
  } catch { /* No connection, or a slow one: the kept copy will do. */ }
  return kept || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Only the game's own files. Everything else (the playtest database) goes straight to the network.
  if (request.method !== 'GET' || url.origin !== HERE.origin || !url.pathname.startsWith(HERE.pathname)) return;
  if (request.mode === 'navigate') { event.respondWith(page()); return; }
  event.respondWith(caches.match(request, LOOSE).then((kept) => kept || fetch(request)));
});
