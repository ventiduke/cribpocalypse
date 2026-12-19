import { CardSuit, SlotId, SoundEvent, SoundRecipe, StyleSlotId } from './slots';

/** A theme as it is written in data/themes. Any slot may be left out. */
export interface ThemeFile {
  id: string;
  name: string;
  /** Another theme this one starts from: whatever is not given here is taken from there. */
  extends?: string;
  table?: Record<string, string>;
  cards?: Record<string, string>;
  board?: Record<string, string>;
  effects?: Record<string, string>;
  sounds?: Partial<Record<SoundEvent, SoundRecipe>>;
}

/** A theme with `extends` worked out: each slot is either complete or absent. */
export interface Theme {
  id: string;
  name: string;
  table?: Record<string, string>;
  cards?: Record<string, string>;
  board?: Record<string, string>;
  effects?: Record<string, string>;
  sounds?: Record<SoundEvent, SoundRecipe>;
}

/** A player's choice: which theme fills each slot. */
export type Look = Record<SlotId, string>;

/** Everything the screen and the speaker need for one look. */
export interface ResolvedLook {
  /** Which theme each slot came from, after falling back where a choice could not be met. */
  from: Look;
  /** CSS custom properties, by name with the leading dashes. */
  vars: Record<string, string>;
  scheme: 'light' | 'dark';
  browserBar: string;
  sounds: Record<SoundEvent, SoundRecipe>;
  art: LookArt;
}

/** The pictures a look has, as addresses the page can load. Anything absent is drawn by the game. */
export interface LookArt {
  /** By card, such as `KS`. */
  faces: Record<string, string>;
  suits: Partial<Record<CardSuit, string>>;
  board: string | null;
}

export type StyleSlots = Record<StyleSlotId, Record<string, string>>;
