// What is different when the game runs as a phone app (Capacitor) and not in
// a browser: the phone's Back button, vibration, and links to the website.
// In a browser everything here does nothing.

import { App as Shell } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/** Where the game lives on the web: what a link to a table has to open, since an app has no address of its own. */
const WEBSITE = 'https://ventiduke.github.io/cribpocalypse/';

export const inApp = (): boolean => Capacitor.isNativePlatform();

/** The address friends can open. */
export const webAddress = (): string => (inApp() ? WEBSITE : `${location.origin}${location.pathname}`);

/**
 * One step back, as the phone's Back button means it: close what is on top,
 * leave the screen, or in a game open the menu. The way back is always a
 * button already on the screen, marked `data-back`. False if there is none.
 */
export function goBack(page: ParentNode = document): boolean {
  const over = [...page.querySelectorAll<HTMLElement>('.overlay')].at(-1);
  // A choice that has to be made cannot be put aside: then it is the screen's own button, and the menu opens over it.
  const way = over?.querySelector<HTMLElement>('button[data-back]:not(:disabled)')
    ?? (over && 'back' in over.dataset ? over : page.querySelector<HTMLElement>('button[data-back]:not(:disabled)'));
  way?.click();
  return way !== null;
}

export function startApp(): void {
  if (!inApp()) return;
  void Shell.addListener('backButton', () => {
    if (!goBack()) void Shell.minimizeApp();
  });
}

let buzzing = true;
export function setBuzz(on: boolean): void {
  buzzing = on;
}

/** A small shake, in the app only: `tick` for your turn to decide, `points` when someone scores, `win` and `lose` at the end. */
export function buzz(what: 'tick' | 'points' | 'win' | 'lose'): void {
  if (!buzzing || !inApp()) return;
  const shake = what === 'tick' ? Haptics.impact({ style: ImpactStyle.Light })
    : what === 'points' ? Haptics.impact({ style: ImpactStyle.Medium })
      : Haptics.notification({ type: what === 'win' ? NotificationType.Success : NotificationType.Warning });
  shake.catch(() => undefined); // a phone that cannot shake
}
