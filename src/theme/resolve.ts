// From a player's choice of look to what the screen and the speaker need.

import {
  CARD_RANKS, CARD_SUITS, STYLE_EFFECTS, SLOTS, SOUND_EVENTS, STYLE_SLOTS, SlotId, SoundEvent, SoundRecipe, TOKENS, isSoundFile,
} from './slots';
import { Look, LookArt, LookFont, LookSound, ResolvedLook, Theme } from './types';
import { ASSET, NO_ART } from './validate';

/** What an augment's picture is called in the cards slot, before its id. */
const AUGMENT_ART = 'augment-';

/** `#1a2b3c` or `#abc` as `26 43 60`, the form the stylesheet uses to set a colour's opacity. */
export function rgbOf(hex: string): string {
  const h = hex.slice(1);
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(' ');
}

/** A look that takes every slot from one theme. */
export function lookOf(theme: string): Look {
  return { table: theme, cards: theme, board: theme, effects: theme, sounds: theme };
}

/** The themes that can fill a slot, in the order given. */
export function choicesFor(themes: ReadonlyMap<string, Theme>, slot: SlotId): Theme[] {
  return [...themes.values()].filter((theme) => theme[slot]);
}

/** The themes that fill every slot, and so can be chosen as a whole. */
export function wholeThemes(themes: ReadonlyMap<string, Theme>): Theme[] {
  return [...themes.values()].filter((theme) => SLOTS.every((slot) => theme[slot]));
}

/** Whatever was saved, as a look: anything missing or not text becomes the fallback. */
export function cleanLook(saved: unknown, fallback: string): Look {
  const given = saved && typeof saved === 'object' ? saved as Record<string, unknown> : {};
  const look = lookOf(fallback);
  for (const slot of SLOTS) if (typeof given[slot] === 'string') look[slot] = given[slot] as string;
  return look;
}

/** The one theme a look takes every slot from, or null if it mixes them. */
export function wholeOf(look: Look): string | null {
  return SLOTS.every((slot) => look[slot] === look.table) ? look.table : null;
}

/**
 * Works out a look. A slot whose chosen theme is gone, or never filled that
 * slot, falls back to the fallback theme, which must fill all five.
 */
export function resolveLook(
  themes: ReadonlyMap<string, Theme>, look: Look, fallback: string,
  /** The address the game is served from, ending in a slash: where a theme's own files are found. */
  assetBase = '',
): ResolvedLook {
  const base = themes.get(fallback);
  if (!base || !SLOTS.every((slot) => base[slot])) throw new Error(`the fallback theme ${fallback} must fill every slot`);
  const from = lookOf(fallback);
  const pick = <S extends SlotId>(slot: S): NonNullable<Theme[S]> => {
    const chosen = themes.get(look[slot])?.[slot];
    if (chosen) from[slot] = look[slot];
    return (chosen ?? base[slot]) as NonNullable<Theme[S]>;
  };
  const vars: Record<string, string> = {};
  let scheme: 'light' | 'dark' = 'dark';
  const chosen = {} as Record<typeof STYLE_SLOTS[number], Record<string, string>>;
  for (const slot of STYLE_SLOTS) {
    const values = pick(slot);
    chosen[slot] = values;
    for (const [name, spec] of Object.entries(TOKENS[slot])) {
      const value = values[name];
      if (spec.kind === 'scheme') { scheme = value === 'light' ? 'light' : 'dark'; continue; }
      if (spec.kind === 'shape') continue;
      vars[`--${name}`] = spec.kind === 'paint' ? value.replace(ASSET, (_all, path: string) => `url("${assetBase}${path}")`) : value;
      if (spec.kind === 'color') vars[`--${name}-rgb`] = rgbOf(value);
    }
  }
  const effects = pick('effects');
  for (const effect of STYLE_EFFECTS) vars[`--fx-${effect}`] = effects[effect];
  const sounds = pick('sounds');
  const picture = (values: Record<string, string>, name: string): string | null => {
    const path = values[name];
    return path && path !== NO_ART ? `${assetBase}${path}` : null;
  };
  const art: LookArt = { faces: {}, suits: {}, board: picture(chosen.board, 'board-art'), shape: chosen.board['board-shape'], drift: effects.drift, augments: {} };
  for (const name of Object.keys(chosen.cards)) {
    if (!name.startsWith(AUGMENT_ART)) continue;
    const drawn = picture(chosen.cards, name);
    if (drawn) art.augments[name.slice(AUGMENT_ART.length)] = drawn;
  }
  for (const suit of CARD_SUITS) {
    const shape = picture(chosen.cards, `suit-${suit}`);
    if (shape) art.suits[suit] = shape;
    for (const rank of CARD_RANKS) {
      // The card's own picture if it has one, otherwise the one its rank shares.
      const own = chosen.cards[`face-${rank}${suit}`];
      const face = own === NO_ART ? null : picture(chosen.cards, own ? `face-${rank}${suit}` : `face-${rank}`);
      if (face) art.faces[`${rank}${suit}`] = face;
    }
  }
  // The typefaces of the themes whose font tokens are in use: the table's and the cards'.
  const fonts: LookFont[] = [];
  for (const id of new Set([from.table, from.cards])) {
    for (const font of themes.get(id)?.fonts ?? []) {
      const url = `${assetBase}${font.file}`;
      if (!fonts.some((f) => f.url === url)) fonts.push({ family: font.family, url, weight: font.weight ?? '400', style: font.style ?? 'normal' });
    }
  }
  const sound = (event: SoundEvent): LookSound => {
    const given = sounds[event];
    return isSoundFile(given) ? { url: `${assetBase}${given.file}`, volume: given.volume ?? 1 } : given;
  };
  return {
    from, vars, scheme, art, fonts,
    browserBar: vars['--browser-bar'],
    sounds: Object.fromEntries(SOUND_EVENTS.map((event) => [event, sound(event)])) as Record<SoundEvent, LookSound>,
  };
}

export interface Tone {
  wave: SoundRecipe['wave'];
  hertz: number;
  /** Seconds from now. */
  start: number;
  length: number;
  volume: number;
}

/** The tones to play for a sound. `points` matters only to a recipe that grows with the score. */
export function tonesOf(recipe: SoundRecipe, points = 0): Tone[] {
  const count = recipe.every ? Math.min(recipe.notes.length, 1 + Math.floor(points / recipe.every)) : recipe.notes.length;
  return recipe.notes.slice(0, count).map((hertz, i) => ({
    wave: recipe.wave, hertz, start: i * recipe.gap, length: recipe.length, volume: recipe.volume,
  }));
}
