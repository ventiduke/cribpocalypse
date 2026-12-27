// The moves of a big table: see state.ts for what it is.

import {
  AugmentState, DEFAULT_AUGMENT_CONFIG, DELIVERY, Match, MatchAction, MatchEvent, NO_AUGMENTS, applyMatchAction, augmentDef,
  emptyPiles, nextMatchAuto, pendingInMatch, rulesFor, windowBlockers,
} from '../augments';
import { Card, fullDeck } from '../engine/cards';
import { GameState, ScoreSource, createGame, setRules } from '../engine/game';
import { RngState, nextInt, seedRng, shuffle } from '../engine/rng';
import { TableRules } from '../engine/rules';
import {
  BigConfig, BigPhase, BigState, CRIB_DRAW, CRIB_KEEP, Group, MAX_SEATS, MIN_SEATS, SeatPlayer, TableRule, cribCount, placeOf,
} from './state';

/** Far enough that no group ends the game by itself: the table decides who has won. */
const NO_TARGET = 1e6;
/** Room for the augments one group can be dealt in a round, so that no two at the table share a number. */
const UIDS = 400;

export type BigAction =
  /** A move inside the seat's own group. `player` in it is the seat's place in the group. */
  | { type: 'move'; seat: number; action: MatchAction }
  /** The four cards of the crib this seat is making. */
  | { type: 'crib'; seat: number; cards: string[] }
  /** Has seen the scores and is ready for the next round. */
  | { type: 'ready'; seat: number }
  /** A person has gone: the computer plays on for them. */
  | { type: 'leave'; seat: number }
  /** They are back, and play for themselves again. */
  | { type: 'return'; seat: number };

/** Chooses for computer players. Passed in, because this layer knows nothing about how they think. */
export interface Brain {
  move(match: Match, player: number, level: Exclude<SeatPlayer, 'person'>, rng: RngState): [MatchAction, RngState];
  crib(cards: Card[], level: Exclude<SeatPlayer, 'person'>, rules: TableRules): string[];
}

function fail(message: string): never {
  throw new Error(`Illegal move: ${message}`);
}

// ---------------------------------------------------------------- a new game, a new round

export function createBig(config: BigConfig): BigState {
  const n = config.seats.length;
  if (n < MIN_SEATS || n > MAX_SEATS) throw new Error(`a big table has ${MIN_SEATS} to ${MAX_SEATS} seats`);
  if (config.decks && config.decks.length !== n) throw new Error('every seat needs a deck');
  let rng = seedRng(config.seed ^ 0xb16);
  const augments = config.seats.map((_s, seat) => {
    let deck: string[] = [];
    if (config.decks) [deck, rng] = shuffle(config.decks[seat], rng);
    return { hand: [], deck, discard: [], keepAll: false };
  });
  return deal({
    config, seats: [...config.seats], rng, phase: 'throw', round: 0,
    scores: new Array(n).fill(0), back: new Array(n).fill(0), cribs: new Array(n).fill(0),
    met: Array.from({ length: n }, () => new Array(n).fill(0)),
    cribSeats: [], choosing: [], made: [], pack: [], starter: null, groups: [], augments, rules: [], nextUid: 1, rows: [],
    stats: Array.from({ length: n }, () => ({ pegging: 0, hands: 0, cribs: 0, bestHand: 0, augmentsPlayed: 0 })),
    ready: [], winner: null, last: { group: -1, events: [] },
  });
}

/** Sizes of the groups: pairs, and one three if the number is odd. */
export function groupSizes(players: number): number[] {
  const pairs = Math.floor(players / 2);
  const sizes = new Array<number>(pairs).fill(2);
  if (players % 2 === 1) sizes[pairs - 1] = 3;
  return sizes;
}

/**
 * Splits the table so that people meet those they have met least, and no group
 * has two cribs. It tries a good number of ways and takes the best.
 */
function split(state: BigState, rng: RngState): [number[][], RngState] {
  const n = state.scores.length;
  const sizes = groupSizes(n);
  let best: number[][] = [];
  let least = Infinity;
  for (let tries = 0; tries < 80 && least > 0; tries++) {
    let order: number[];
    [order, rng] = shuffle(state.scores.map((_s, seat) => seat), rng);
    const groups: number[][] = [];
    let at = 0;
    for (const size of sizes) { groups.push(order.slice(at, at + size)); at += size; }
    let cost = 0;
    for (const group of groups) {
      cost += Math.max(0, group.filter((seat) => state.cribSeats.includes(seat)).length - 1) * 1000;
      group.forEach((a, i) => group.slice(i + 1).forEach((b) => { cost += state.met[a][b] ** 2; }));
    }
    if (cost < least) { least = cost; best = groups; }
  }
  return [best, rng];
}

/** The lowest scores among those who have had the fewest cribs. Level ones are drawn by lot. */
function nextCribs(state: BigState, rng: RngState): [number[], RngState] {
  let lots: number[];
  [lots, rng] = shuffle(state.scores.map((_s, seat) => seat), rng);
  const order = [...lots].sort((a, b) => state.cribs[a] - state.cribs[b] || state.scores[a] - state.scores[b]);
  const chosen = order.slice(0, cribCount(state.scores.length));
  // The lower score counts first.
  return [chosen.sort((a, b) => state.scores[a] - state.scores[b]), rng];
}

function deal(before: BigState): BigState {
  const n = before.scores.length;
  let { rng } = before;
  const state: BigState = { ...before, round: before.round + 1, phase: 'throw', ready: [], choosing: [], made: [], starter: null, rows: [] };
  [state.cribSeats, rng] = nextCribs(state, rng);
  state.cribs = state.cribs.map((had, seat) => had + (state.cribSeats.includes(seat) ? 1 : 0));
  let seating: number[][];
  [seating, rng] = split(state, rng);
  state.met = state.met.map((row, a) => row.map((times, b) => times + (a !== b && seating.some((g) => g.includes(a) && g.includes(b)) ? 1 : 0)));

  let cards: Card[];
  [cards, rng] = shuffle(fullDeck(), rng);
  const hands = state.scores.map((_s, seat) => cards.slice(seat * 6, seat * 6 + 6));
  // One card is kept back for the starter. The groups share the rest, for augments that draw.
  const spare = cards.slice(n * 6);
  state.pack = [spare[0]];
  const shares = share(spare.slice(1), seating.length);

  state.rows = state.scores.map((score, seat) => ({ seat, pegged: 0, heels: 0, hand: null, crib: null, after: score }));
  state.groups = seating.map((seats, index) => {
    // Whoever has the crib deals, so the others lead. Without one, the lowest score does.
    const crib = seats.findIndex((seat) => state.cribSeats.includes(seat));
    const low = seats.reduce((a, seat, i) => (state.scores[seat] < state.scores[seats[a]] ? i : a), 0);
    let seed: number;
    [seed, rng] = nextInt(rng, 2147483646);
    const game: GameState = {
      ...createGame({ players: seats.length as 2 | 3, target: NO_TARGET, seed }),
      phase: 'discard', round: state.round, dealer: crib >= 0 ? crib : low, noCrib: crib < 0, cribShare: CRIB_DRAW / (n * 2),
      hands: seats.map((seat) => hands[seat]), deck: shares[index],
      scores: seats.map((seat) => state.scores[seat]), backPegs: seats.map((seat) => state.back[seat]),
    };
    return { seats, match: deckMatch(state, seats, game, state.nextUid + index * UIDS) };
  });
  state.nextUid += seating.length * UIDS;
  state.rng = rng;
  state.last = { group: -1, events: [{ type: 'dealt', round: state.round, dealer: state.cribSeats[0] }] };
  return state;
}

const share = (cards: Card[], groups: number): Card[][] => Array.from({ length: groups }, (_, g) => cards.filter((_c, i) => i % groups === g));

const localRules = (rules: TableRule[], seats: number[]) => rules.map(({ uid, id, seat }) => ({ uid, id, player: seats.indexOf(seat) }));
const tableRules = (rules: TableRule[]): TableRules => ({ ...rulesFor(rules.map((rule) => augmentDef(rule.id))), playOut: false });

/** A group's match for one round: its game, with what its players hold. */
function deckMatch(state: BigState, seats: number[], game: GameState, uid: number): Match {
  const on = state.config.decks !== null;
  const aug: AugmentState = {
    config: on ? { ...DEFAULT_AUGMENT_CONFIG, delivery: 'ownDecks', pool: [] } : NO_AUGMENTS,
    rng: seedRng(game.config.seed ^ 0xa06),
    deck: [], discard: [], ...emptyPiles(seats.length),
    hands: seats.map(() => []), active: [], rules: localRules(state.rules, seats),
    passed: { key: '', players: [] }, pending: null, nextUid: uid,
  };
  const match: Match = { game: setRules(game, tableRules(state.rules)).state, aug };
  if (!on) return match;
  seats.forEach((seat, player) => {
    const own = state.augments[seat];
    aug.hands[player] = [...own.hand];
    aug.decks[player] = [...own.deck];
    aug.discards[player] = [...own.discard];
    aug.keepAll[player] = own.keepAll;
  });
  DELIVERY.ownDecks.onEvent({ type: 'dealt', round: state.round, dealer: game.dealer }, match, []);
  return match;
}

// ---------------------------------------------------------------- moves

const withGroup = (state: BigState, index: number, match: Match): BigState => (
  { ...state, groups: state.groups.map((g, i) => (i === index ? { ...g, match } : g)) });

/** Adds points to seats at the table, as they are scored in a group. */
function pay(state: BigState, seat: number, points: number, source: ScoreSource): void {
  if (points <= 0) return;
  state.back[seat] = state.scores[seat];
  state.scores[seat] += points;
  const row = state.rows[seat];
  if (source === 'heels') row.heels += points; else row.pegged += points;
  row.after = state.scores[seat];
  state.stats[seat].pegging += points;
}

const copied = (state: BigState): BigState => ({
  ...state, scores: [...state.scores], back: [...state.back], rows: state.rows.map((row) => ({ ...row })),
  stats: state.stats.map((s) => ({ ...s })), augments: [...state.augments],
});

/** Plays one move in a group, and lets the rest of the table feel it. */
function moveIn(before: BigState, index: number, action: MatchAction): BigState {
  const group = before.groups[index];
  const step = applyMatchAction(group.match, action);
  const state = copied(withGroup(before, index, step.match));
  state.last = { group: index, events: step.events };
  for (const event of step.events) {
    if (event.type === 'augmentPlayed') state.stats[group.seats[event.player]].augmentsPlayed += 1;
    if (event.type === 'counted') {
      // Counted now, but paid in the table's own order: see `settle`.
      const seat = group.seats[event.player];
      const counted = { cards: event.cards, starters: event.starters, items: event.breakdown.items, total: event.breakdown.total };
      if (event.what === 'hand') state.rows[seat].hand = counted; else state.rows[seat].crib = counted;
    }
    if (event.type === 'score' && event.source !== 'hand' && event.source !== 'crib') pay(state, group.seats[event.player], event.points, event.source);
  }
  return shareRules(state, group, step.match);
}

/** A House Rule played in one group binds them all. */
function shareRules(state: BigState, group: Group, match: Match): BigState {
  const now = match.aug.rules;
  if (now.length === state.rules.length && now.every((rule, i) => rule.uid === state.rules[i].uid)) return state;
  const rules = now.map((rule): TableRule => state.rules.find((r) => r.uid === rule.uid) ?? { uid: rule.uid, id: rule.id, seat: group.seats[rule.player] });
  // One that made way goes back to whoever brought it. Its own group has seen to its own players.
  const gone = state.rules.filter((rule) => !rules.some((r) => r.uid === rule.uid) && !group.seats.includes(rule.seat));
  const next: BigState = { ...state, rules };
  next.groups = state.groups.map((g) => {
    const aug = { ...g.match.aug, rules: localRules(rules, g.seats), discards: g.match.aug.discards.map((pile, player) => [
      ...pile, ...gone.filter((rule) => rule.seat === g.seats[player]).map((rule) => rule.id)]) };
    return { ...g, match: { aug, game: setRules(g.match.game, tableRules(rules)).state } };
  });
  return next;
}

/** Applies a person's move. Throws if it may not be made now, and changes nothing. */
export function applyBig(state: BigState, action: BigAction): BigState {
  const { seat } = action;
  if (state.seats[seat] === undefined) fail(`there is no seat ${seat}`);
  if (action.type === 'leave') {
    if (state.seats[seat] !== 'person') fail('that seat is already played by the computer');
    return { ...state, seats: state.seats.map((s, i) => (i === seat ? 'medium' : s)), last: { group: -1, events: [] } };
  }
  if (action.type === 'return') {
    if (state.config.seats[seat] !== 'person' || state.seats[seat] === 'person') fail('nobody is away from that seat');
    return { ...state, seats: state.seats.map((s, i) => (i === seat ? 'person' : s)), last: { group: -1, events: [] } };
  }
  if (state.seats[seat] !== 'person') fail('the computer plays that seat');
  if (state.phase === 'over') fail('the game is over');
  if (action.type === 'ready') {
    if (state.phase !== 'summary' || state.ready.includes(seat)) fail('there is nothing to be ready for');
    return { ...state, ready: [...state.ready, seat], last: { group: -1, events: [] } };
  }
  if (action.type === 'crib') return makeCrib(state, seat, action.cards);
  const { group, player } = placeOf(state, seat);
  if (!('player' in action.action) || action.action.player !== player) fail('that is not this seat\'s move to make');
  if (!mayMove(state, group)) fail('the table is waiting for something else');
  return moveIn(state, group, action.action);
}

/** Whether a group has anything to do in this part of the round. Each part ends for the whole table together. */
function mayMove(state: BigState, index: number): boolean {
  const { phase } = state.groups[index].match.game;
  return (state.phase === 'throw' && phase === 'discard') || (state.phase === 'cut' && phase === 'cut')
    || (state.phase === 'peg' && phase === 'pegging') || (state.phase === 'count' && phase === 'count');
}

/** The seats that owe something now, people and computers. */
export function owed(state: BigState): number[] {
  if (state.phase === 'over') return [];
  if (state.phase === 'summary') return state.seats.map((_s, seat) => seat).filter((seat) => state.seats[seat] === 'person' && !state.ready.includes(seat));
  if (state.phase === 'crib') return state.choosing.map((c) => c.seat);
  return state.groups.flatMap((g, index) => {
    if (!mayMove(state, index)) return [];
    const players = state.phase === 'cut' ? windowBlockers(g.match) : pendingInMatch(g.match);
    return players.map((player) => g.seats[player]);
  });
}

function makeCrib(state: BigState, seat: number, ids: string[]): BigState {
  const from = state.choosing.find((c) => c.seat === seat) ?? fail('this seat has no crib to make');
  const cards = ids.map((id) => from.cards.find((c) => c.id === id) ?? fail(`${id} is not one of the cards`));
  if (cards.length !== CRIB_KEEP || new Set(ids).size !== CRIB_KEEP) fail(`a crib has ${CRIB_KEEP} cards`);
  return {
    ...state,
    choosing: state.choosing.filter((c) => c !== from),
    made: [...state.made, { seat, cards }],
    pack: [...state.pack, ...from.cards.filter((c) => !cards.includes(c))],
    last: { group: -1, events: [] },
  };
}

// ---------------------------------------------------------------- what happens by itself

/** All the throws go into one pool, and each crib is chosen from six of them. */
function pool(before: BigState): BigState {
  const state = { ...before, phase: 'crib' as BigPhase };
  let cards: Card[];
  [cards, state.rng] = shuffle(state.groups.flatMap((g) => g.match.game.crib), state.rng);
  // Someone may have thrown fewer: the pack makes up what is missing, if it can.
  const wanted = state.cribSeats.length * CRIB_DRAW;
  const decks = state.groups.map((g) => [...g.match.game.deck]);
  while (cards.length < wanted && decks.some((d) => d.length > 0)) cards.push(decks.find((d) => d.length > 0)!.shift()!);
  const each = Math.min(CRIB_DRAW, Math.floor(cards.length / state.cribSeats.length));
  state.choosing = state.cribSeats.map((seat, i) => ({ seat, cards: cards.slice(i * each, (i + 1) * each) }));
  // What is left over goes to the groups, for augments that draw.
  const extra = share(cards.slice(each * state.cribSeats.length), state.groups.length);
  state.groups = state.groups.map((g, i) => ({ ...g, match: { ...g.match, game: { ...g.match.game, crib: [], deck: [...decks[i], ...extra[i]] } } }));
  state.last = { group: -1, events: [] };
  return state;
}

/** Each crib goes to the group of the player it belongs to. */
function placeCribs(state: BigState): BigState {
  const [starter, ...rest] = state.pack;
  const extra = share(rest, state.groups.length);
  return {
    ...state, phase: 'cut', pack: [starter], last: { group: -1, events: [] },
    groups: state.groups.map((g, i) => {
      const crib = state.made.find((c) => g.seats.includes(c.seat))?.cards ?? [];
      const { game } = g.match;
      return { ...g, match: { ...g.match, game: { ...game, phase: 'cut', crib, deck: [...game.deck, ...extra[i]] } } };
    }),
  };
}

/** One starter for the whole table. A jack pays the crib that counts first. */
function cutStarter(before: BigState): BigState {
  const state = copied(before);
  const starter = state.pack[0];
  state.phase = 'peg';
  state.pack = [];
  state.starter = starter;
  state.groups = state.groups.map((g) => {
    const { game } = g.match;
    const peg = { ...createGame(game.config).peg, turn: (game.dealer + 1) % g.seats.length };
    return { ...g, match: { ...g.match, game: { ...game, phase: 'pegging', starter, peg } } };
  });
  const seat = state.cribSeats[0];
  const events: MatchEvent[] = [{ type: 'starter', card: starter }];
  const points = starter.rank === 11 ? 2 : starter.rank === 12 ? tableRules(state.rules).queenHeels : 0;
  if (points > 0) {
    pay(state, seat, points, 'heels');
    events.push({
      type: 'score', player: seat, team: seat, points, source: 'heels', total: state.scores[seat],
      items: [{ kind: 'heels', points, cards: [starter], label: starter.rank === 11 ? 'His heels' : 'Her ears' }],
    });
  }
  state.last = { group: -1, events };
  return state;
}

const playsOut = (state: BigState) => state.rules.some((rule) => augmentDef(rule.id).effect.rules && (augmentDef(rule.id).effect.rules as Partial<TableRules>).playOut === true);

/**
 * The order hands are counted in: those without a crib first, then those with
 * one, their crib straight after their hand. In each half the lowest score goes first.
 */
export function countingOrder(state: BigState): { seat: number; what: 'hand' | 'crib' }[] {
  const at = state.scores;
  const seats = at.map((_s, seat) => seat);
  // Level scores take turns to be first, by round.
  const turn = (seat: number) => (seat + state.round) % at.length;
  const low = (a: number, b: number) => at[a] - at[b] || turn(a) - turn(b);
  const plain = seats.filter((seat) => !state.cribSeats.includes(seat)).sort(low);
  const cribs = [...state.cribSeats].sort(low);
  // An augment may have given the crib to someone else.
  const owners = seats.filter((seat) => state.rows[seat].crib);
  return [
    ...[...plain, ...cribs].map((seat) => ({ seat, what: 'hand' as const })),
    ...owners.sort(low).map((seat) => ({ seat, what: 'crib' as const })),
  ];
}

function highest(state: BigState): number {
  const top = Math.max(...state.scores);
  const order = countingOrder(state).filter((c) => c.what === 'hand').map((c) => c.seat);
  return order.find((seat) => state.scores[seat] === top)!;
}

/** Everyone has pegged. If that took anyone home, the highest score wins. */
function pegged(state: BigState): BigState {
  if (!playsOut(state) && state.scores.some((score) => score >= state.config.target)) {
    return { ...state, phase: 'over', winner: highest(state), last: { group: -1, events: [] } };
  }
  return { ...state, phase: 'count', last: { group: -1, events: [] } };
}

/** Pays every hand and crib in order. The first to reach the target wins, unless the round is played out. */
function settle(before: BigState): BigState {
  const state = copied(before);
  state.phase = 'summary';
  const order = countingOrder(before);
  for (const { seat, what } of order) {
    const row = state.rows[seat];
    const counted = row[what]!;
    if (state.winner !== null) {
      row[what] = { ...counted, late: true };
      continue;
    }
    const stats = state.stats[seat];
    if (what === 'hand') stats.hands += counted.total; else stats.cribs += counted.total;
    stats.bestHand = Math.max(stats.bestHand, counted.total);
    if (counted.total > 0) {
      state.back[seat] = state.scores[seat];
      state.scores[seat] += counted.total;
      row.after = state.scores[seat];
    }
    if (!playsOut(state) && state.scores[seat] >= state.config.target) {
      state.winner = seat;
    }
  }
  if (state.winner === null && state.scores.some((score) => score >= state.config.target)) state.winner = highest(state);
  if (state.winner !== null) state.phase = 'over';
  // What the players hold goes back to them, for the next round's groups.
  for (const { seats, match: { aug } } of state.groups) {
    seats.forEach((seat, player) => {
      state.augments[seat] = { hand: aug.hands[player], deck: aug.decks[player], discard: aug.discards[player], keepAll: aug.keepAll[player] };
    });
  }
  state.last = { group: -1, events: [] };
  return state;
}

const all = (state: BigState, phase: GameState['phase']) => state.groups.every((g) => g.match.game.phase === phase);

/**
 * The next thing that happens without a person: a computer's move, or a step
 * the game takes by itself. Null when the table is waiting for someone.
 */
export function stepBig(state: BigState, brain: Brain): BigState | null {
  switch (state.phase) {
    case 'throw':
      if (all(state, 'cut')) return pool(state);
      break;
    case 'crib': {
      if (state.choosing.length === 0) return placeCribs(state);
      const next = state.choosing.find((c) => state.seats[c.seat] !== 'person');
      if (!next) return null;
      return makeCrib(state, next.seat, brain.crib(next.cards, state.seats[next.seat] as 'easy', tableRules(state.rules)));
    }
    case 'cut':
      if (state.groups.every((g) => windowBlockers(g.match).length === 0)) return cutStarter(state);
      break;
    case 'peg':
      if (all(state, 'count')) return pegged(state);
      break;
    case 'count':
      if (all(state, 'roundEnd')) return settle(state);
      break;
    case 'summary': return owed(state).length === 0 ? deal(state) : null;
    case 'over': return null;
  }
  for (const [index, group] of state.groups.entries()) {
    if (!mayMove(state, index)) continue;
    if (state.phase !== 'cut') {
      const auto = nextMatchAuto(group.match);
      if (auto) return moveIn(state, index, auto);
    }
    const players = state.phase === 'cut' ? windowBlockers(group.match) : pendingInMatch(group.match);
    const player = players.find((p) => state.seats[group.seats[p]] !== 'person');
    if (player === undefined) continue;
    const [action, rng] = brain.move(group.match, player, state.seats[group.seats[player]] as 'easy', state.rng);
    return { ...moveIn(state, index, action), rng };
  }
  return null;
}

/** Everything that follows until the table waits for a person, one state after another. */
export function runBig(state: BigState, brain: Brain): BigState[] {
  const states: BigState[] = [];
  for (let next = stepBig(state, brain); next; next = stepBig(next, brain)) {
    states.push(next);
    if (states.length > 5000) throw new Error('the table never came to rest');
  }
  return states;
}
