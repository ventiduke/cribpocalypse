// Puts the chosen look on the page: the theme's values as CSS custom
// properties on the root element, the browser's bar colour, its typefaces and
// the sound set.
// The look's pictures (card faces, suit shapes, the board) are kept here for
// the components that draw them.

import { createContext, useContext, useSyncExternalStore } from 'react';
import { BOARDS, BOARD_BOX, DEFAULT_BOARD, DEFAULT_THEME, LookArt, ResolvedLook, THEMES, boxOf, cleanLook, pictureOf, resolveLook } from '../theme';
import { setSoundSet } from './sound';

/** Properties this module has set, so that one a later look does not set is taken away. */
let applied: string[] = [];

const NO_ART: LookArt = { faces: {}, suits: {}, board: null, shape: DEFAULT_BOARD, drift: 'none', augments: {} };
let art: LookArt = NO_ART;
const watchers = new Set<() => void>();
/** Pictures being fetched ahead of need, held so the browser does not drop them. */
const fetching: HTMLImageElement[] = [];
/** The typefaces this module has given the page, by what they are, so a later look can take them away. */
const faces = new Map<string, FontFace>();

/** Gives the page a look's typefaces. The browser fetches a file only when something on screen uses it. */
function applyFonts(fonts: ResolvedLook['fonts']): void {
  if (typeof FontFace === 'undefined' || !document.fonts) return;
  const wanted = new Map(fonts.map((font) => [JSON.stringify(font), font]));
  for (const [key, face] of faces) {
    if (wanted.has(key)) continue;
    document.fonts.delete(face);
    faces.delete(key);
  }
  for (const [key, font] of wanted) {
    if (faces.has(key)) continue;
    try {
      const face = new FontFace(font.family, `url("${font.url}")`, { weight: font.weight, style: font.style, display: 'swap' });
      document.fonts.add(face);
      faces.set(key, face);
    } catch {
      // A typeface the browser will not take: the font list's next name is used.
    }
  }
}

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
  // How wide the board stands for its height, so that what is beside it can keep clear.
  const board = BOARDS.get(resolved.art.shape) ?? BOARDS.get(DEFAULT_BOARD)!;
  root.style.setProperty('--board-span', String(boxOf(board).w / BOARD_BOX.h));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved.browserBar);
  setSoundSet(resolved.sounds);
  applyFonts(resolved.fonts);
  // The same pictures as before are left alone, so that nothing is redrawn for no reason.
  if (JSON.stringify(resolved.art) !== JSON.stringify(art)) {
    art = resolved.art;
    // Fetch the pictures now, so a card does not turn up blank the first time it is dealt.
    const wanted = new Set([
      ...Object.values(art.faces), ...Object.values(art.suits), ...Object.values(art.augments), ...[art.board, pictureOf(board)].filter((src) => src !== null),
    ]);
    fetching.length = 0;
    for (const src of wanted) { const image = new Image(); image.src = src; fetching.push(image); }
    for (const tell of watchers) tell();
  }
  return resolved;
}

function watch(tell: () => void): () => void {
  watchers.add(tell);
  return () => { watchers.delete(tell); };
}

/** Another look's pictures, for the part of the page that shows it (the collection). */
export const ArtContext = createContext<LookArt | null>(null);

/** The pictures of the look in use. A component that reads this is redrawn when the look changes. */
export function useArt(): LookArt {
  const inUse = useSyncExternalStore(watch, () => art);
  return useContext(ArtContext) ?? inUse;
}

/** A picture every theme shares: an augment's, by its id, or a star, lock or chest. A theme can have its own of an augment. */
export const sharedPicture = (name: string) => new URL(`themes/augments/${name}.webp`, document.baseURI).href;

/** A picture as a CSS value. */
export const cssUrl = (address: string) => `url("${address}")`;
