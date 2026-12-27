// Decks: the rules a deck must keep, the ones that come with the game, and
// decks as short text. The numbers and the decks are in data/decks.json.

import data from '../../data/decks.json';
import { RngState, seedRng, shuffle } from '../engine/rng';
import { ALL_AUGMENT_IDS, AUGMENTS, augmentDef, isHouseRule } from './registry';
import { AugmentDef } from './types';

/** Cards in a deck: exactly this many. */
export const DECK_SIZE = data.size;
/** Most House Rules in a deck, whichever they are. */
export const DECK_HOUSE_RULES = data.houseRules;

/** Most copies of this augment a deck may hold. */
export const copiesAllowed = (def: AugmentDef): number => data.copies[def.rarity];

export interface NamedDeck {
  name: string;
  cards: string[];
}

const listed = (cards: Record<string, number | undefined>): string[] =>
  Object.entries(cards).flatMap(([id, copies]) => new Array<string>(copies ?? 0).fill(id));

/** The deck a new player has. */
export const STARTER_DECK: NamedDeck = { name: data.starter.name, cards: listed(data.starter.cards) };
/** The decks the computer plays. */
export const HOUSE_DECKS: (NamedDeck & { levels: string[] })[] = data.house.map((deck) => (
  { name: deck.name, levels: deck.levels, cards: listed(deck.cards) }));

/** The deck the computer brings at this level: one of its own, or the first deck where it has none. */
export function houseDeck(level: string, seed: number): NamedDeck {
  const own = HOUSE_DECKS.filter((deck) => deck.levels.includes(level));
  return own.length > 0 ? own[seed % own.length] : STARTER_DECK;
}

export const countOf = (deck: readonly string[], id: string) => deck.filter((other) => other === id).length;
const rulesIn = (deck: readonly string[]) => deck.filter((id) => isHouseRule(augmentDef(id))).length;

/** True if one more of this augment may go into the deck. */
export function canAdd(deck: readonly string[], id: string): boolean {
  const def = augmentDef(id);
  return deck.length < DECK_SIZE && countOf(deck, id) < copiesAllowed(def)
    && (!isHouseRule(def) || rulesIn(deck) < DECK_HOUSE_RULES);
}

/** True for a deck that may be played with. */
export function deckReady(deck: readonly string[]): boolean {
  return deck.length === DECK_SIZE && deck.every((id) => id in AUGMENTS)
    && new Set(deck).size > 0 && [...new Set(deck)].every((id) => countOf(deck, id) <= copiesAllowed(augmentDef(id)))
    && rulesIn(deck) <= DECK_HOUSE_RULES;
}

/** Fills a deck up to size with cards picked at random from these, one copy of each before a second of any. */
export function fillDeck(deck: readonly string[], seed: number, from: readonly string[] = ALL_AUGMENT_IDS): string[] {
  const full = [...deck];
  let rng: RngState = seedRng(seed);
  while (full.length < DECK_SIZE) {
    let order: string[];
    [order, rng] = shuffle(from, rng);
    const before = full.length;
    for (const id of order) if (canAdd(full, id)) full.push(id);
    if (full.length === before) break; // these cards cannot fill it
  }
  return full;
}

/**
 * A deck in a few letters, to send to another phone: for each kind of card,
 * its place in the list of augments (two base-36 digits) and how many. Both
 * phones must be on the same version, which joining a table checks.
 */
export function encodeDeck(deck: readonly string[]): string {
  return ALL_AUGMENT_IDS.map((id, i) => [i, countOf(deck, id)])
    .filter(([, copies]) => copies > 0)
    .map(([i, copies]) => i.toString(36).padStart(2, '0') + copies).join('');
}

/** Reads a deck back. Null if it is not one that may be played with. */
export function decodeDeck(text: string): string[] | null {
  if (!/^(?:[0-9a-z]{2}[1-9])+$/.test(text)) return null;
  const deck: string[] = [];
  for (let at = 0; at < text.length; at += 3) {
    const id = ALL_AUGMENT_IDS[parseInt(text.slice(at, at + 2), 36)];
    if (!id) return null;
    for (let n = Number(text[at + 2]); n > 0; n--) deck.push(id);
  }
  return deckReady(deck) ? deck : null;
}
