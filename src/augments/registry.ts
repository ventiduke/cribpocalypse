// Every augment in the game. Each one is a JSON file in data/augments: to add
// a card, add its file and list it here. The engine does not change.

import acesHighOrLow from '../../data/augments/aces-high-or-low.json';
import allReds from '../../data/augments/all-reds.json';
import badNeighbour from '../../data/augments/bad-neighbour.json';
import captain from '../../data/augments/captain.json';
import courtesyFlush from '../../data/augments/courtesy-flush.json';
import cribNote from '../../data/augments/crib-note.json';
import doubleDown from '../../data/augments/double-down.json';
import doubleTap from '../../data/augments/double-tap.json';
import doubleTrouble from '../../data/augments/double-trouble.json';
import faceValue from '../../data/augments/face-value.json';
import findersKeepers from '../../data/augments/finders-keepers.json';
import flushWithPoints from '../../data/augments/flush-with-points.json';
import herEars from '../../data/augments/her-ears.json';
import keenInterest from '../../data/augments/keen-interest.json';
import lastWord from '../../data/augments/last-word.json';
import lowBall from '../../data/augments/low-ball.json';
import luckyFifteen from '../../data/augments/lucky-fifteen.json';
import matchingSocks from '../../data/augments/matching-socks.json';
import mitosis from '../../data/augments/mitosis.json';
import photoFinish from '../../data/augments/photo-finish.json';
import rainyDay from '../../data/augments/rainy-day.json';
import recut from '../../data/augments/recut.json';
import secondThoughts from '../../data/augments/second-thoughts.json';
import shootTheMoon from '../../data/augments/shoot-the-moon.json';
import skipTheLine from '../../data/augments/skip-the-line.json';
import smallChange from '../../data/augments/small-change.json';
import sneakPeek from '../../data/augments/sneak-peek.json';
import steppingStones from '../../data/augments/stepping-stones.json';
import stickyFingers from '../../data/augments/sticky-fingers.json';
import suitUp from '../../data/augments/suit-up.json';
import theBurner from '../../data/augments/the-burner.json';
import theTurn from '../../data/augments/the-turn.json';
import twinsies from '../../data/augments/twinsies.json';
import { AugmentDef, WINDOWS, WindowId } from './types';

const RAW: unknown[] = [
  doubleDown, shootTheMoon, recut,
  doubleTrouble, doubleTap, skipTheLine, captain, stickyFingers, flushWithPoints, findersKeepers, mitosis,
  twinsies, suitUp,
  // House Rules
  photoFinish, acesHighOrLow, allReds, theTurn, courtesyFlush, herEars,
  // Base cards: simple ones, for decks
  smallChange, lastWord, luckyFifteen, matchingSocks, steppingStones, faceValue, lowBall, rainyDay, cribNote,
  badNeighbour, sneakPeek, secondThoughts,
  // Cards that act on a player's own deck
  keenInterest, theBurner,
];

/** Checks a definition's shape. Throws with the card's id on anything missing. */
export function validateDef(raw: unknown): AugmentDef {
  const d = raw as Partial<AugmentDef>;
  const where = `augment "${d?.id ?? '?'}"`;
  if (!d || typeof d.id !== 'string' || !/^[a-z0-9-]+$/.test(d.id)) throw new Error(`${where}: bad id`);
  if (typeof d.name !== 'string' || !d.name) throw new Error(`${where}: missing name`);
  if (typeof d.text !== 'string' || !d.text) throw new Error(`${where}: missing text`);
  if (typeof d.summary !== 'string' || !d.summary) throw new Error(`${where}: missing summary`);
  const windows = Array.isArray(d.window) ? d.window : [d.window];
  if (windows.length === 0 || windows.some((w) => !WINDOWS.includes(w as WindowId))) {
    throw new Error(`${where}: unknown window ${JSON.stringify(d.window)}`);
  }
  if (!['instant', 'thisRound', 'wholeGame'].includes(d.duration as string)) throw new Error(`${where}: bad duration`);
  if (!d.effect || typeof d.effect.handler !== 'string') throw new Error(`${where}: missing effect handler`);
  if (!['common', 'uncommon', 'rare'].includes(d.rarity as string)) throw new Error(`${where}: bad rarity`);
  if (typeof d.worth !== 'number' || !Number.isFinite(d.worth)) throw new Error(`${where}: worth must be a number`);
  if (!Array.isArray(d.tags)) throw new Error(`${where}: tags must be a list`);
  return d as AugmentDef;
}

export const AUGMENTS: Record<string, AugmentDef> = Object.fromEntries(
  RAW.map(validateDef).map((def) => [def.id, def]),
);

export const ALL_AUGMENT_IDS = Object.keys(AUGMENTS);

/** True for the simple cards every deck can be built on. */
export const isBase = (def: AugmentDef) => def.tags.includes('base');

/** The augments of a quick game, dealt from one shared pile. The rest are only for decks. */
export const QUICK_IDS = ALL_AUGMENT_IDS.filter((id) => !isBase(AUGMENTS[id]) && !AUGMENTS[id].tags.includes('deck'));

export function augmentDef(id: string): AugmentDef {
  const def = AUGMENTS[id];
  if (!def) throw new Error(`Unknown augment "${id}"`);
  return def;
}

/** True for a House Rule: it stays for the whole game and binds everyone. */
export const isHouseRule = (def: AugmentDef) => def.duration === 'wholeGame';

export function windowsOf(def: AugmentDef): WindowId[] {
  return Array.isArray(def.window) ? def.window : [def.window];
}
