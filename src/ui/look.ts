// Puts the chosen look on the page: the theme's values as CSS custom
// properties on the root element, the browser's bar colour, and the sound set.

import { DEFAULT_THEME, ResolvedLook, THEMES, cleanLook, resolveLook } from '../theme';
import { setSoundSet } from './sound';

/** Properties this module has set, so that one a later look does not set is taken away. */
let applied: string[] = [];

export function resolve(look: unknown): ResolvedLook {
  return resolveLook(THEMES, cleanLook(look, DEFAULT_THEME), DEFAULT_THEME, new URL('.', document.baseURI).href);
}

export function applyLook(look: unknown): ResolvedLook {
  const resolved = resolve(look);
  const root = document.documentElement;
  for (const name of applied) if (!(name in resolved.vars)) root.style.removeProperty(name);
  for (const [name, value] of Object.entries(resolved.vars)) root.style.setProperty(name, value);
  applied = Object.keys(resolved.vars);
  root.style.setProperty('color-scheme', resolved.scheme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved.browserBar);
  setSoundSet(resolved.sounds);
  return resolved;
}
