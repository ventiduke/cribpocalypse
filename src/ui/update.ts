// Installing the game on a phone, and keeping an installed copy up to date.
//
// The service worker (public/sw.js) keeps a copy of one build's files. When a
// newer build is out, the browser fetches a new worker, which fetches the new
// files and then waits. What happens next is decided here:
//  - If this page is already the new build (it was just opened, with a
//    connection), the new worker takes over quietly.
//  - If this page is an older build (it was open when the build came out, or
//    was opened with no connection), the player is told an update is ready,
//    and the page reloads into it when they say so. Nothing is swapped under a
//    game in play; a game is saved on the device and is there after the reload.

import { useSyncExternalStore } from 'react';
import { BUILD } from './build';
import { inApp } from './native';

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

interface State {
  /** A newer build is fetched and waiting. */
  ready: boolean;
  /** The browser has offered to install the game, and will show its own dialog when asked. */
  installable: boolean;
  /** An iPhone or iPad in its browser, where installing is done by hand from the share menu. */
  byHand: boolean;
}

const standalone = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  || (navigator as unknown as { standalone?: boolean }).standalone === true;
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let state: State = { ready: false, installable: false, byHand: false };
const watchers = new Set<() => void>();
let waiting: ServiceWorker | null = null;
let offer: InstallEvent | null = null;
let reloading = false;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const tell of watchers) tell();
}

/** Asks a worker which build it holds. */
function buildOf(worker: ServiceWorker): Promise<string> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => resolve(String(event.data));
    setTimeout(() => resolve(''), 3000);
    worker.postMessage('build', [channel.port2]);
  });
}

async function consider(worker: ServiceWorker) {
  // The first worker ever has nothing to replace, and takes over by itself.
  if (!navigator.serviceWorker.controller) return;
  if (await buildOf(worker) === BUILD) { worker.postMessage('take-over'); return; }
  waiting = worker;
  set({ ready: true });
}

/** Call once, when the game starts. Does nothing in development, or in a browser without service workers. */
export function startUpdates() {
  // An app has its files inside it, and the store brings the updates.
  if (inApp()) return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer = event as InstallEvent;
    set({ installable: true });
  });
  window.addEventListener('appinstalled', () => { offer = null; set({ installable: false, byHand: false }); });
  set({ byHand: apple() && !standalone() });

  if (BUILD === 'dev' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) window.location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((registration) => {
    const watch = (worker: ServiceWorker | null) => {
      if (!worker) return;
      if (worker.state === 'installed') { void consider(worker); return; }
      worker.addEventListener('statechange', () => { if (worker.state === 'installed') void consider(worker); });
    };
    watch(registration.waiting);
    watch(registration.installing);
    registration.addEventListener('updatefound', () => watch(registration.installing));
    // An installed game can stay open for days: look for a newer build each time it comes back to the front.
    const look = () => { if (document.visibilityState === 'visible') registration.update().catch(() => {}); };
    document.addEventListener('visibilitychange', look);
    window.addEventListener('online', look);
  }).catch(() => { /* No worker: the game still runs, from the network. */ });
}

/** Changes over to the waiting build. The page reloads once it has. */
export function applyUpdate() {
  if (!waiting) return;
  reloading = true;
  waiting.postMessage('take-over');
  // If the change-over is never announced, reload anyway: the new worker serves the new build.
  setTimeout(() => window.location.reload(), 4000);
}

/** Shows the browser's own install dialog. */
export async function install() {
  if (!offer) return;
  const asked = offer;
  offer = null;
  set({ installable: false });
  await asked.prompt();
}

function watchState(tell: () => void): () => void {
  watchers.add(tell);
  return () => { watchers.delete(tell); };
}

export function useUpdates(): State {
  return useSyncExternalStore(watchState, () => state);
}
