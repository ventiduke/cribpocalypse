// The service worker: what lets the game be installed on a phone and opened
// with no connection. It keeps a copy of every file of one build, and hands
// them back when the page asks.
//
// The three lines below are filled in when the game is built (scripts/publish.mjs):
// the build's name, and the lists of its files. A new build is a new copy of
// this file, which is how the browser knows there is an update. The new
// worker fetches its files and then waits: the page decides when to change
// over (src/ui/update.ts), so a game in play never has its files swapped under it.
const BUILD = "DUDduNXs";
const FILES = ["apple-touch-icon.png","assets/de-Dfg7HnRt.js","assets/es-BmOFjp7R.js","assets/fr-DNiLMhwx.js","assets/hi-BU8zxGLC.js","assets/id--_VIQ-xC.js","assets/index-CrHYL6ey.css","assets/index-DUDduNXs.js","assets/index.esm-Cr6fKm18.js","assets/index.esm-DOVSp38Q.js","assets/index.esm-DlaO74i-.js","assets/index.esm-Wu_toKel.js","assets/index.esm-rD6pt168.js","assets/it-BjUvFNMb.js","assets/ja-BlRFT-6l.js","assets/ko-D0dbPt1r.js","assets/pl-dBApsVd9.js","assets/pt-BR-z95hzSe8.js","assets/ru-BeuENk37.js","assets/tr-D5WD-lu-.js","assets/tslib.es6-CcvhQHsE.js","assets/web-DdGBjWkg.js","assets/web-X3ZetybQ.js","assets/zh-Hans-DHOv1kJG.js","favicon.svg","icon-192.png","icon-512.png","icon-maskable-512.png","index.html","manifest.webmanifest"];
// Themes' pictures and sounds. There are many, and a player looks at one theme: each file is
// kept the first time it is used, not fetched with the rest.
const THEMES = ["themes/augments/aces-high-or-low.webp","themes/augments/all-reds.webp","themes/augments/bad-neighbour.webp","themes/augments/captain.webp","themes/augments/chest.webp","themes/augments/courtesy-flush.webp","themes/augments/crib-note.webp","themes/augments/double-down.webp","themes/augments/double-tap.webp","themes/augments/double-trouble.webp","themes/augments/face-value.webp","themes/augments/finders-keepers.webp","themes/augments/flush-with-points.webp","themes/augments/her-ears.webp","themes/augments/keen-interest.webp","themes/augments/last-word.webp","themes/augments/lock.webp","themes/augments/low-ball.webp","themes/augments/lucky-fifteen.webp","themes/augments/matching-socks.webp","themes/augments/mitosis.webp","themes/augments/photo-finish.webp","themes/augments/rainy-day.webp","themes/augments/recut.webp","themes/augments/second-thoughts.webp","themes/augments/shoot-the-moon.webp","themes/augments/skip-the-line.webp","themes/augments/small-change.webp","themes/augments/sneak-peek.webp","themes/augments/star.webp","themes/augments/stepping-stones.webp","themes/augments/sticky-fingers.webp","themes/augments/suit-up.webp","themes/augments/the-burner.webp","themes/augments/the-turn.webp","themes/augments/twinsies.webp","themes/boards/cat-stone.webp","themes/boards/film.webp","themes/boards/guitar.webp","themes/boards/oval-dog.webp","themes/boards/racetrack.webp","themes/boards/ship.webp","themes/boards/solar.webp","themes/boards/spiral.webp","themes/boards/stave.webp","themes/boards/summit.webp","themes/boards/tartan.webp","themes/boards/temple.webp","themes/cigars-and-whiskey/board-art.webp","themes/cigars-and-whiskey/card-back.webp","themes/cigars-and-whiskey/face-A.webp","themes/cigars-and-whiskey/face-J.webp","themes/cigars-and-whiskey/face-K.webp","themes/cigars-and-whiskey/face-Q.webp","themes/cigars-and-whiskey/home.webp","themes/cigars-and-whiskey/table.webp","themes/classic-cinema/card-back.webp","themes/classic-cinema/face-A.webp","themes/classic-cinema/face-J.webp","themes/classic-cinema/face-K.webp","themes/classic-cinema/face-Q.webp","themes/classic-cinema/home.webp","themes/classic-cinema/table.webp","themes/deco-stone-cats/board-art.webp","themes/deco-stone-cats/card-back.webp","themes/deco-stone-cats/face-A.webp","themes/deco-stone-cats/face-J.webp","themes/deco-stone-cats/face-K.webp","themes/deco-stone-cats/face-Q.webp","themes/deco-stone-cats/home.webp","themes/deco-stone-cats/suit-C.png","themes/deco-stone-cats/suit-D.png","themes/deco-stone-cats/suit-H.png","themes/deco-stone-cats/suit-S.png","themes/deco-stone-cats/table.webp","themes/dogs-playing-cards/card-back.webp","themes/dogs-playing-cards/face-A.webp","themes/dogs-playing-cards/face-J.webp","themes/dogs-playing-cards/face-K.webp","themes/dogs-playing-cards/face-Q.webp","themes/dogs-playing-cards/home.webp","themes/dogs-playing-cards/table.webp","themes/greek-mythology/card-back.webp","themes/greek-mythology/face-A.webp","themes/greek-mythology/face-J.webp","themes/greek-mythology/face-K.webp","themes/greek-mythology/face-Q.webp","themes/greek-mythology/home.webp","themes/greek-mythology/table.webp","themes/pacific-northwest/card-back.webp","themes/pacific-northwest/face-AC.webp","themes/pacific-northwest/face-AD.webp","themes/pacific-northwest/face-AH.webp","themes/pacific-northwest/face-AS.webp","themes/pacific-northwest/face-JC.webp","themes/pacific-northwest/face-JD.webp","themes/pacific-northwest/face-JH.webp","themes/pacific-northwest/face-JS.webp","themes/pacific-northwest/face-KC.webp","themes/pacific-northwest/face-KD.webp","themes/pacific-northwest/face-KH.webp","themes/pacific-northwest/face-KS.webp","themes/pacific-northwest/face-QC.webp","themes/pacific-northwest/face-QD.webp","themes/pacific-northwest/face-QH.webp","themes/pacific-northwest/face-QS.webp","themes/pacific-northwest/home.webp","themes/pacific-northwest/table.webp","themes/pirates-and-sailing/card-back.webp","themes/pirates-and-sailing/face-A.webp","themes/pirates-and-sailing/face-J.webp","themes/pirates-and-sailing/face-K.webp","themes/pirates-and-sailing/face-Q.webp","themes/pirates-and-sailing/home.webp","themes/pirates-and-sailing/table.webp","themes/planets-and-universe/card-back.webp","themes/planets-and-universe/face-AC.webp","themes/planets-and-universe/face-AD.webp","themes/planets-and-universe/face-AH.webp","themes/planets-and-universe/face-AS.webp","themes/planets-and-universe/face-JC.webp","themes/planets-and-universe/face-JD.webp","themes/planets-and-universe/face-JH.webp","themes/planets-and-universe/face-JS.webp","themes/planets-and-universe/face-KC.webp","themes/planets-and-universe/face-KD.webp","themes/planets-and-universe/face-KH.webp","themes/planets-and-universe/face-KS.webp","themes/planets-and-universe/face-QC.webp","themes/planets-and-universe/face-QD.webp","themes/planets-and-universe/face-QH.webp","themes/planets-and-universe/face-QS.webp","themes/planets-and-universe/home.webp","themes/planets-and-universe/table.webp","themes/quantum-resonance/augment-aces-high-or-low.webp","themes/quantum-resonance/augment-all-reds.webp","themes/quantum-resonance/augment-bad-neighbour.webp","themes/quantum-resonance/augment-captain.webp","themes/quantum-resonance/augment-courtesy-flush.webp","themes/quantum-resonance/augment-crib-note.webp","themes/quantum-resonance/augment-double-down.webp","themes/quantum-resonance/augment-double-tap.webp","themes/quantum-resonance/augment-double-trouble.webp","themes/quantum-resonance/augment-face-value.webp","themes/quantum-resonance/augment-finders-keepers.webp","themes/quantum-resonance/augment-flush-with-points.webp","themes/quantum-resonance/augment-her-ears.webp","themes/quantum-resonance/augment-keen-interest.webp","themes/quantum-resonance/augment-last-word.webp","themes/quantum-resonance/augment-low-ball.webp","themes/quantum-resonance/augment-lucky-fifteen.webp","themes/quantum-resonance/augment-matching-socks.webp","themes/quantum-resonance/augment-mitosis.webp","themes/quantum-resonance/augment-photo-finish.webp","themes/quantum-resonance/augment-rainy-day.webp","themes/quantum-resonance/augment-recut.webp","themes/quantum-resonance/augment-second-thoughts.webp","themes/quantum-resonance/augment-shoot-the-moon.webp","themes/quantum-resonance/augment-skip-the-line.webp","themes/quantum-resonance/augment-small-change.webp","themes/quantum-resonance/augment-sneak-peek.webp","themes/quantum-resonance/augment-stepping-stones.webp","themes/quantum-resonance/augment-sticky-fingers.webp","themes/quantum-resonance/augment-suit-up.webp","themes/quantum-resonance/augment-the-burner.webp","themes/quantum-resonance/augment-the-turn.webp","themes/quantum-resonance/augment-twinsies.webp","themes/quantum-resonance/board-art.webp","themes/quantum-resonance/card-back.webp","themes/quantum-resonance/face-A.webp","themes/quantum-resonance/face-J.webp","themes/quantum-resonance/face-K.webp","themes/quantum-resonance/face-Q.webp","themes/quantum-resonance/home.webp","themes/quantum-resonance/table.webp","themes/salsa-dancing/card-back.webp","themes/salsa-dancing/face-A.webp","themes/salsa-dancing/face-J.webp","themes/salsa-dancing/face-K.webp","themes/salsa-dancing/face-Q.webp","themes/salsa-dancing/home.webp","themes/salsa-dancing/table.webp","themes/scottish-highlands/card-back.webp","themes/scottish-highlands/face-A.webp","themes/scottish-highlands/face-J.webp","themes/scottish-highlands/face-K.webp","themes/scottish-highlands/face-Q.webp","themes/scottish-highlands/home.webp","themes/scottish-highlands/table.webp"];

const PREFIX = 'cribpocalypse-';
const CACHE = PREFIX + BUILD;
const HERE = new URL('./', self.location.href);
// A kept file is found by its address alone. Without this, a server's Vary header can make the
// copy fetched here count as a different file from the one the page asks for.
const LOOSE = { ignoreSearch: true, ignoreVary: true };

self.addEventListener('install', (event) => {
  // "reload" goes past the browser's own cache, so a file is never an older one of the same name.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })));
    // The theme in use before this build comes along, so the game still looks right with no connection.
    await Promise.all((await themesInUse()).map((file) => (
      cache.add(new Request(file, { cache: 'reload' })).catch(() => undefined))));
  })());
});

const themeFile = (href) => THEMES.find((file) => new URL(file, HERE).pathname === new URL(href).pathname);

/** The theme files kept for an earlier build that this one still has. */
async function themesInUse() {
  const found = new Set();
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue;
    for (const kept of await (await caches.open(name)).keys()) found.add(themeFile(kept.url));
  }
  found.delete(undefined);
  return [...found];
}

/** From the network, and kept for next time if it is a theme's. */
async function fetched(request) {
  const response = await fetch(request);
  if (response.status === 200 && themeFile(request.url)) {
    const cache = await caches.open(CACHE);
    // A full disk is no reason to go without the picture.
    await cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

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
  event.respondWith(caches.match(request, LOOSE).then((kept) => kept || fetched(request)));
});
