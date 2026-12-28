// What the screen needs at a big table that the rules do not say: names, what
// to announce, how fast to show things, and the saved game. Pure, but for storage.

import { Match, MatchEvent, augmentDef, fillDeck, houseDeck } from '../augments';
import { cardText } from '../engine/cards';
import { seedRng, shuffle } from '../engine/rng';
import { itemText } from '../engine/scoring';
import { BigConfig, BigState, COMPUTER_NAMES, placeOf } from '../big';
import { Settings } from './storage';
import { tr, trData, trLabel } from '../text';

export interface BigGameSaved {
  id: string;
  /** What each seat is called. This device's own is shown as "You". */
  names: string[];
  state: BigState;
}

/** Names for the computer players, a different few each game. */
export const computerNames = (seed: number, count: number): string[] => shuffle(COMPUTER_NAMES, seedRng(seed ^ 0x77))[0].slice(0, count);

/** A game for one person, in seat 0, with everyone else played by the computer. */
export function soloConfig(settings: Settings, seed: number, deck: string[]): BigConfig {
  const { players, level, augments, decks } = settings;
  const quick = (seat: number) => fillDeck([], (seed % 1e6) * 9 + seat);
  return {
    seats: Array.from({ length: players }, (_, seat) => (seat === 0 ? 'person' : level)), target: 121, seed,
    decks: !augments ? null : Array.from({ length: players }, (_, seat) => (
      !decks ? quick(seat) : seat === 0 ? deck : seat % 2 ? houseDeck(level, seed + seat).cards : quick(seat))),
  };
}

// ---------------------------------------------------------------- what is said

export interface Said { seat: number; text: string; tone: 'score' | 'go' | 'augment' }
export interface Played { seat: number; augment: string; detail?: string }

/** What there is to say about the latest step, for whoever sits at `me`. Null where there is nothing new. */
export function tell(state: BigState, before: BigState, me: number, nameOf: (seat: number) => string): { said: Said | null; played: Played | null } {
  const { group, events } = state.last;
  const mine = placeOf(state, me).group;
  const g = group < 0 ? null : state.groups[group];
  const seatOf = (player: number) => (g ? g.seats[player] : player);
  let said: Said | null = null;
  let played: Played | null = null;
  const detail = (text: string) => { if (played) played = { ...played, detail: text }; };
  for (const e of events) {
    if (e.type === 'augmentPlayed') {
      // In another group only a House Rule matters here.
      if (group === mine || augmentDef(e.id).duration === 'wholeGame') played = { seat: seatOf(e.player), augment: e.id };
      continue;
    }
    if (group >= 0 && group !== mine) continue;
    switch (e.type) {
      case 'score':
        if (e.source === 'pegging' || e.source === 'heels') said = { seat: seatOf(e.player), text: tr('{what} for {points}', { what: e.items.map((i) => trLabel(i.label)).join(' + '), points: e.points }), tone: 'score' };
        break;
      case 'go': said = { seat: seatOf(e.player), text: tr('Go'), tone: 'go' }; break;
      case 'augmentDrawn': if (seatOf(e.player) === me) said = { seat: me, text: tr('Drew {name}', { name: trData(augmentDef(e.id).name) }), tone: 'augment' }; break;
      case 'cribOwner': detail(seatOf(e.player) === me ? tr('The crib counts for you this round.') : tr('The crib counts for {name} this round.', { name: nameOf(seatOf(e.player)) })); break;
      case 'starter':
        if (e.extra) detail(tr('There is a second top card: {card}.', { card: cardText(e.card) }));
        else if (e.redraw) detail(tr('The top card here changed from {card2} to {card}.', { card: cardText(e.card), card2: cardText(e.replaced!) }));
        break;
      case 'peeked': detail(seatOf(e.player) === me ? tr('You saw the {card}.', { card: cardText(e.card) }) : seatOf(e.of) === me ? tr('They saw one of your cards.') : tr('They saw a card.')); break;
      case 'cardSwapped': if (seatOf(e.player) === me) detail(tr('You swapped the {card} for the {card2}.', { card: cardText(e.from), card2: cardText(e.to) })); break;
      case 'cardMoved': {
        const from = seatOf(e.from);
        const to = seatOf(e.to);
        const pending = before.groups[group]?.match.aug.pending;
        if (pending) {
          // The card coming back. Only the two of them know which cards they were.
          played = { seat: from, augment: pending.id, detail: from === me ? tr('You took the {card} and gave back the {card2}.', { card: cardText(pending.taken), card2: cardText(e.card) })
            : to === me ? tr('Took your {card} and gave you the {card2}.', { card: cardText(pending.taken), card2: cardText(e.card) }) : tr('{name} and {name2} swapped a card.', { name: nameOf(from), name2: nameOf(to) }) };
        } else if (to === me) detail(tr('You took the {card}. Choose a card to give back.', { card: cardText(e.card) }));
        else if (from === me) detail(tr('Took your {card}.', { card: cardText(e.card) }));
        break;
      }
      default: break;
    }
  }
  return { said, played };
}

/** Like items of a counted hand together: "Fifteen ×3". */
export function chipsOf(items: Parameters<typeof itemText>[0][]): { label: string; count: number; points: number; aug: boolean }[] {
  const chips: ReturnType<typeof chipsOf> = [];
  for (const item of items) {
    const same = chips.find((c) => c.label === item.label);
    if (same) { same.count += 1; same.points += item.points; } else {
      chips.push({ label: item.label, count: 1, points: item.points, aug: item.kind === 'augment' || item.byRule !== undefined });
    }
  }
  return chips;
}

// ---------------------------------------------------------------- how fast

/** One state of the table waiting to be shown, and the seat whose move made it (-1 for a computer or the game itself). */
export interface Showing { state: BigState; by: number }

const has = (events: MatchEvent[], ...types: MatchEvent['type'][]) => events.some((e) => types.includes(e.type));

/** How long the next state waits, in milliseconds at normal speed, so that nothing in the player's own group flashes past. */
export function pace(before: BigState, { state, by }: Showing, me: number): number {
  if (by === me) return 0;
  const { group, events } = state.last;
  const mine = placeOf(state, me).group;
  const beat = before.last.events.some((e) => e.type === 'augmentPlayed' && (before.last.group === mine || augmentDef(e.id).duration === 'wholeGame')) ? 1300 : 0;
  if (group < 0) {
    if (state.phase === 'peg') return 700 + beat;
    if (state.phase === 'cut') return 400;
    return (state.phase === 'summary' || state.phase === 'over' ? 900 : 250) + beat;
  }
  // The other groups play on in the background: their scores tick up as they do.
  if (group !== mine) return state.phase === 'count' ? beat : 45 + beat;
  if (state.phase === 'count') return (has(before.last.events, 'hiddenCard') ? 1500 : has(events, 'hiddenCard') ? 1800 : 0) + beat;
  const was: Match | undefined = before.groups[group]?.match;
  if (was?.game.peg.awaitingReset) return 1400 + beat;
  return (has(events, 'played', 'augmentPlayed') ? 950 : 550) + beat;
}

// ---------------------------------------------------------------- the saved game

const KEY = 'cribpocalypse:big:v1';
/** Bumped when a saved game from an older build can no longer be resumed. */
const VERSION = 1;

export function loadBig(): BigGameSaved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ({ v: number } & BigGameSaved) | null;
    return saved?.v === VERSION && saved.state?.groups && Array.isArray(saved.names) ? { id: saved.id, names: saved.names, state: saved.state } : null;
  } catch {
    return null;
  }
}

export function saveBig(game: BigGameSaved | null): void {
  try {
    if (game) localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...game }));
    else localStorage.removeItem(KEY);
  } catch { /* The game goes on without being saved. */ }
}
