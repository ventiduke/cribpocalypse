import { CardSuit, SlotId, Sound, SoundEvent, SoundRecipe, StyleSlotId, ThemeFont } from './slots';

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
  sounds?: Partial<Record<SoundEvent, Sound>>;
  /** Typefaces the theme brings with it, for its font tokens to name. */
  fonts?: ThemeFont[];
}

/** A theme with `extends` worked out: each slot is either complete or absent. */
export interface Theme {
  id: string;
  name: string;
  table?: Record<string, string>;
  cards?: Record<string, string>;
  board?: Record<string, string>;
  effects?: Record<string, string>;
  sounds?: Record<SoundEvent, Sound>;
  /** Its own typefaces and those of the theme it extends. Empty when it has none. */
  fonts: ThemeFont[];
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
  sounds: Record<SoundEvent, LookSound>;
  art: LookArt;
  /** The typefaces of the themes the table and the cards come from, their files as addresses. */
  fonts: LookFont[];
}

/** A sound as the speaker needs it: tones, or a recording at an address the page can load. */
export type LookSound = SoundRecipe | { url: string; volume: number };

export interface LookFont {
  family: string;
  url: string;
  weight: string;
  style: 'normal' | 'italic';
}

/** The pictures a look has, as addresses the page can load. Anything absent is drawn by the game. */
export interface LookArt {
  /** By card, such as `KS`. */
  faces: Record<string, string>;
  suits: Partial<Record<CardSuit, string>>;
  board: string | null;
  /** What shape the board is: a name in data/boards. */
  shape: string;
  /** What moves over the table: a style of the `drift` effect. */
  drift: string;
  /** By augment id, such as `recut`. */
  augments: Record<string, string>;
}

export type StyleSlots = Record<StyleSlotId, Record<string, string>>;
