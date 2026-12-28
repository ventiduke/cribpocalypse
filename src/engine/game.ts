// The cribbage state machine.
//
// applyAction(state, action) returns the next state and the events that
// happened. State is plain JSON. Nothing here touches the DOM, the clock or
// Math.random: all randomness comes from the seeded generator in state.rng.

import { Card, fullDeck } from './cards';
import { canPlay, scorePegPlay } from './pegging';
import { STANDARD_RULES, TableRules, canPlayHigh, playValue } from './rules';
import { RngState, nextInt, seedRng, shuffle } from './rng';
import { ScoreBreakdown, ScoreItem, scoreCards, totalOf } from './scoring';

// ---------------------------------------------------------------- config

export interface GameConfig {
  /** Four players play as two teams: seats 0 and 2 against 1 and 3. */
  players: 2 | 3 | 4;
  /** Points needed to win. */
  target: number;
  seed: number;
}

export const DEFAULT_CONFIG: GameConfig = { players: 2, target: 121, seed: 1 };

export function teamCount(config: GameConfig): number {
  return config.players === 4 ? 2 : config.players;
}

export function teamOf(config: GameConfig, player: number): number {
  return config.players === 4 ? player % 2 : player;
}

/** Cards dealt to each player. */
export function dealSize(config: GameConfig): number {
  return config.players === 2 ? 6 : 5;
}

/** Cards each player gives to the crib. */
export function discardCount(config: GameConfig): number {
  return config.players === 2 ? 2 : 1;
}

export const HAND_SIZE = 4;

// ---------------------------------------------------------------- state

export type Phase =
  | 'cutForDeal' | 'deal' | 'discard' | 'cut' | 'pegging' | 'count' | 'roundEnd' | 'gameOver';

export interface PlayedCard {
  player: number;
  card: Card;
  /** Which count this card belongs to: 0 for the first run to 31, and so on. */
  seq: number;
  /** True for an ace played for its other value. */
  high?: boolean;
}

/** The crib with one card still face down, while its owner decides whether to swap it. */
export interface HiddenCrib {
  shown: Card[];
  hidden: Card;
  /** True once its owner has decided. */
  done: boolean;
}

export interface PegState {
  count: number;
  seq: number;
  /** Every card played this round, in order. */
  played: PlayedCard[];
  /** Whose turn it is, or -1 while a finished count waits to be cleared. */
  turn: number;
  /** Players who have said go in the current count. */
  go: boolean[];
  /** True after a count ends (31, go or last card) until nextSequence. */
  awaitingReset: boolean;
  lastPlayer: number;
  /** A player who plays again straight after their next card, or -1. Set by augments. */
  again: number;
  /** A player who leads the next count out of turn, or -1. */
  lead: number;
}

export interface GameState {
  config: GameConfig;
  /** How this table differs from ordinary cribbage. Lasts from round to round. */
  rules: TableRules;
  rng: RngState;
  phase: Phase;
  /** 0 before the first deal, then 1, 2, 3... */
  round: number;
  dealer: number;
  /** The cards cut to decide the first dealer, by seat. */
  cutCards: Card[] | null;
  /** Cards each player still holds. Shrinks during pegging. */
  hands: Card[][];
  /** The four cards each player kept, for the count. */
  kept: Card[][];
  /** The cards each player gave to the crib. Only that player knows them. */
  thrown: Card[][];
  crib: Card[];
  /** Undealt cards. The starter is cut from here. */
  deck: Card[];
  starter: Card | null;
  /** A different starter for the crib only, when one has been cut. */
  cribStarter: Card | null;
  /** A second starter that every hand and the crib count with, when one has been cut. */
  extraStarter: Card | null;
  /** Who the crib is counted for, when that is not the dealer. */
  cribOwner: number | null;
  /** True for a group at a big table that has no crib this round: it counts its hands and is done. */
  noCrib?: boolean;
  /** At a big table, the chance that a card thrown is offered to this group's crib. Left out, it is certain. */
  cribShare?: number;
  /** Cards beyond the usual four that each player keeps, throwing that many fewer. */
  extraKeep: number[];
  /** Players whose hands count without a starter this round. */
  noStarter: boolean[];
  /** The crib part shown, under a rule that hides a card of it. Null until then. */
  hiddenCrib: HiddenCrib | null;
  /** Starters that were replaced this round. */
  burned: Card[];
  peg: PegState;
  /** Next thing to count: 0..players-1 are hands in order, players is the crib. */
  countIndex: number;
  /** Front pegs, by team. */
  scores: number[];
  /** Back pegs: each team's score before its latest points. */
  backPegs: number[];
  /** Winning team, once the game is over. */
  winner: number | null;
  /**
   * When set, reaching the target does not end the game: the round is played
   * and counted to the end, and the highest total wins.
   */
  playOut: boolean;
  /** Teams that have reached the target while the round is played out, first one first. */
  reached: number[];
}

// ---------------------------------------------------------------- actions

export type Action =
  /** `picks` are positions in the shuffled pack, one for each seat. Left out, the top cards are taken. */
  | { type: 'cutForDeal'; picks?: number[] }
  | { type: 'deal' }
  | { type: 'discard'; player: number; cards: string[] }
  /** `index` is the position in the undealt cards to cut at. Left out, it is random. */
  | { type: 'cut'; index?: number }
  /** `high` plays an ace for its other value, where the table allows it. */
  | { type: 'play'; player: number; card: string; high?: boolean }
  | { type: 'nextSequence' }
  | { type: 'count' }
  /** Turns up three cards of the crib, where the table hides the fourth. */
  | { type: 'showCrib' }
  /** The crib's owner swaps its hidden card for one from the pack, unseen, or keeps it. */
  | { type: 'hiddenCard'; player: number; swap: boolean }
  | { type: 'nextRound' };

export type ScoreSource = 'heels' | 'pegging' | 'hand' | 'crib';

export type GameEvent =
  | { type: 'cutForDeal'; cuts: Card[]; dealer: number }
  /** The low cards matched, so everyone cuts again. */
  | { type: 'cutTie'; cuts: Card[] }
  | { type: 'dealt'; round: number; dealer: number }
  | { type: 'discarded'; player: number; cards: Card[] }
  | { type: 'starter'; card: Card; redraw?: boolean; cribOnly?: boolean; replaced?: Card; extra?: boolean }
  | { type: 'cribTopUp'; count: number }
  | { type: 'cribOwner'; player: number }
  /** A card went to the bottom of the pack and the top one took its place. */
  | { type: 'cardSwapped'; player: number; from: Card; to: Card }
  | { type: 'cardMoved'; from: number; to: number; card: Card }
  | { type: 'playAgain'; player: number }
  | { type: 'played'; player: number; card: Card; count: number; high?: boolean }
  | { type: 'go'; player: number }
  | { type: 'sequenceEnd'; count: number }
  | { type: 'cribShown'; player: number; cards: Card[] }
  /** The hidden card was swapped or kept. A swap names both cards. */
  | { type: 'hiddenCard'; player: number; swap: boolean; from?: Card; to?: Card }
  | { type: 'counted'; what: 'hand' | 'crib'; player: number; cards: Card[]; starters: Card[]; breakdown: ScoreBreakdown; /** The score before any augment changed it. */ natural: number }
  | { type: 'score'; player: number; team: number; points: number; source: ScoreSource; items: ScoreItem[]; total: number }
  | { type: 'roundEnd'; round: number }
  /** From now on the round is played to its end before anyone can win. */
  | { type: 'playOut' }
  /** A team reached the target while the round is being played out. */
  | { type: 'targetReached'; team: number; total: number }
  | { type: 'gameOver'; winner: number; scores: number[]; skunks: number[] };

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}

/** A score about to be pegged. */
export interface Award {
  player: number;
  source: ScoreSource;
  items: ScoreItem[];
  /** The cards being counted and the starters they count with. Hands and cribs only. */
  cards?: Card[];
  starters?: Card[];
}

/**
 * Extension points for the augment layer. The engine knows nothing about
 * augments: it only offers every score for rewriting before it is pegged.
 */
export interface Hooks {
  modifyScore?(state: GameState, award: Award): ScoreItem[];
}

// ---------------------------------------------------------------- helpers

function emptyPeg(players: number): PegState {
  return {
    count: 0, seq: 0, played: [], turn: -1,
    go: new Array(players).fill(false), awaitingReset: false, lastPlayer: -1, again: -1, lead: -1,
  };
}

export function createGame(config: Partial<GameConfig> = {}): GameState {
  const full: GameConfig = { ...DEFAULT_CONFIG, ...config };
  const teams = teamCount(full);
  return {
    config: full,
    rules: STANDARD_RULES,
    rng: seedRng(full.seed),
    phase: 'cutForDeal',
    round: 0,
    dealer: 0,
    cutCards: null,
    hands: Array.from({ length: full.players }, () => []),
    kept: Array.from({ length: full.players }, () => []),
    thrown: Array.from({ length: full.players }, () => []),
    crib: [],
    deck: [],
    starter: null,
    cribStarter: null,
    extraStarter: null,
    cribOwner: null,
    extraKeep: new Array(full.players).fill(0),
    noStarter: new Array(full.players).fill(false),
    hiddenCrib: null,
    burned: [],
    peg: emptyPeg(full.players),
    countIndex: 0,
    scores: new Array(teams).fill(0),
    backPegs: new Array(teams).fill(0),
    winner: null,
    playOut: false,
    reached: [],
  };
}

/** Cards are immutable and shared; every container is copied. */
function clone(state: GameState): GameState {
  return {
    ...state,
    cutCards: state.cutCards ? [...state.cutCards] : null,
    hands: state.hands.map((h) => [...h]),
    kept: state.kept.map((h) => [...h]),
    thrown: state.thrown.map((h) => [...h]),
    crib: [...state.crib],
    deck: [...state.deck],
    burned: [...state.burned],
    extraKeep: [...state.extraKeep],
    noStarter: [...state.noStarter],
    peg: { ...state.peg, played: [...state.peg.played], go: [...state.peg.go] },
    scores: [...state.scores],
    backPegs: [...state.backPegs],
    reached: [...state.reached],
  };
}

function fail(message: string): never {
  throw new Error(`Illegal action: ${message}`);
}

/** Seats in playing order, starting left of the dealer and ending with the dealer. */
export function seatsFromDealer(state: GameState): number[] {
  const n = state.config.players;
  return Array.from({ length: n }, (_, i) => (state.dealer + 1 + i) % n);
}

/** The cards in the count that is currently running, oldest first. */
export function currentSequence(state: GameState): Card[] {
  return state.peg.played.filter((p) => p.seq === state.peg.seq).map((p) => p.card);
}

export function legalPlays(state: GameState, player: number): Card[] {
  if (state.phase !== 'pegging' || state.peg.awaitingReset) return [];
  return state.hands[player].filter((c) => canPlay(state.peg.count, c));
}

/** True if the player may play this card, an ace, for its other value now. */
export function canGoHigh(state: GameState, card: Card): boolean {
  return state.phase === 'pegging' && canPlayHigh(state.peg.count, card, state.rules);
}

/** True while the crib is next to be counted and its hidden card is not settled. */
function cribHidden(state: GameState): boolean {
  return state.rules.hiddenCrib && !state.noCrib && state.phase === 'count' && state.countIndex === state.config.players
    && !state.hiddenCrib?.done;
}

/** How many cards the player keeps for the count. */
export function keepSize(state: GameState, player: number): number {
  return HAND_SIZE + state.extraKeep[player];
}

/** How many cards the player still has to throw to the crib. */
export function discardNeed(state: GameState, player: number): number {
  return Math.max(0, state.hands[player].length - keepSize(state, player));
}

/** Who the crib is counted for. */
export function cribOwnerOf(state: GameState): number {
  return state.cribOwner ?? state.dealer;
}

/** Who cuts the starter: the player to the dealer's left. */
export function cutterOf(state: GameState): number {
  return (state.dealer + 1) % state.config.players;
}

/** The starters a hand, or the crib, counts with. */
export function startersFor(state: GameState, player: number, isCrib = false): Card[] {
  if (!isCrib && state.noStarter[player]) return [];
  const first = (isCrib && state.cribStarter) || state.starter;
  return [first, state.extraStarter].filter((c): c is Card => c !== null);
}

/** Players who must make a decision before the game can move on. */
export function pendingPlayers(state: GameState): number[] {
  if (state.phase === 'discard') {
    return state.hands
      .map((_hand, player) => (discardNeed(state, player) > 0 ? player : -1))
      .filter((p) => p >= 0);
  }
  if (state.phase === 'pegging' && !state.peg.awaitingReset) return [state.peg.turn];
  if (cribHidden(state) && state.hiddenCrib) return [cribOwnerOf(state)];
  return [];
}

/**
 * The automatic step that is due, or null when a player has to decide or the
 * game is over. The UI paces these for animation; the simulation runs them
 * straight through.
 */
export function nextAutoAction(state: GameState): Action | null {
  switch (state.phase) {
    case 'cutForDeal': return { type: 'cutForDeal' };
    case 'deal': return { type: 'deal' };
    case 'cut': return { type: 'cut' };
    case 'pegging': return state.peg.awaitingReset ? { type: 'nextSequence' } : null;
    case 'count': return !cribHidden(state) ? { type: 'count' } : state.hiddenCrib ? null : { type: 'showCrib' };
    case 'roundEnd': return { type: 'nextRound' };
    default: return null;
  }
}

/** 0 = no skunk, 1 = skunk (under 91), 2 = double skunk (under 61). Scaled to the target. */
export function skunkLevel(score: number, target: number): number {
  if (score < Math.ceil((target * 61) / 121)) return 2;
  if (score < Math.ceil((target * 91) / 121)) return 1;
  return 0;
}

/**
 * Adds points for a player's team. Ends the game if the team reaches the
 * target, unless the round is being played out.
 */
function award(
  s: GameState, events: GameEvent[], player: number, rawItems: ScoreItem[], source: ScoreSource, hooks?: Hooks,
): ScoreItem[] {
  const items = hooks?.modifyScore ? hooks.modifyScore(s, { player, source, items: rawItems }) : rawItems;
  pegPoints(s, events, player, items, source);
  return items;
}

function pegPoints(
  s: GameState, events: GameEvent[], player: number, items: ScoreItem[], source: ScoreSource,
): void {
  const points = totalOf(items);
  if (points <= 0 || s.phase === 'gameOver') return;
  const team = teamOf(s.config, player);
  s.backPegs[team] = s.scores[team];
  if (s.playOut) {
    // Points run on past the target, and the winner is settled once the crib is counted.
    s.scores[team] += points;
    events.push({ type: 'score', player, team, points, source, items, total: s.scores[team] });
    if (s.scores[team] >= s.config.target && !s.reached.includes(team)) {
      s.reached.push(team);
      events.push({ type: 'targetReached', team, total: s.scores[team] });
    }
    return;
  }
  s.scores[team] = Math.min(s.config.target, s.scores[team] + points);
  events.push({ type: 'score', player, team, points, source, items, total: s.scores[team] });
  if (s.scores[team] >= s.config.target) endGame(s, events, team);
}

function endGame(s: GameState, events: GameEvent[], team: number): void {
  s.phase = 'gameOver';
  s.winner = team;
  events.push({
    type: 'gameOver',
    winner: team,
    scores: [...s.scores],
    skunks: s.scores.map((score, t) => (t === team ? 0 : skunkLevel(score, s.config.target))),
  });
}

/**
 * Settles a round that was played out: the highest total wins, and on level
 * totals the team that reached the target first.
 */
function settlePlayOut(s: GameState, events: GameEvent[]): void {
  if (s.reached.length === 0) return;
  const top = Math.max(...s.scores);
  const winner = s.reached.find((team) => s.scores[team] === top) ?? s.reached[0];
  endGame(s, events, winner);
}

// ---------------------------------------------------------------- steps

function cutForDeal(s: GameState, events: GameEvent[], picks?: number[]): void {
  if (s.phase !== 'cutForDeal') fail('not cutting for deal');
  const n = s.config.players;
  if (picks) {
    const ok = picks.length === n && new Set(picks).size === n
      && picks.every((i) => Number.isInteger(i) && i >= 0 && i < 52);
    if (!ok) fail('each player cuts one card of their own');
  }
  // Low card deals. Cut again while the lowest rank is tied.
  for (;;) {
    let deck: Card[];
    [deck, s.rng] = shuffle(fullDeck(), s.rng);
    const cuts = picks ? picks.map((i) => deck[i]) : deck.slice(0, n);
    const low = Math.min(...cuts.map((c) => c.rank));
    const lowSeats = cuts.map((c, i) => (c.rank === low ? i : -1)).filter((i) => i >= 0);
    s.cutCards = cuts;
    if (lowSeats.length === 1) {
      s.dealer = lowSeats[0];
      break;
    }
    if (picks) {
      // The players chose these cards, so they choose again.
      events.push({ type: 'cutTie', cuts });
      return;
    }
  }
  s.phase = 'deal';
  events.push({ type: 'cutForDeal', cuts: s.cutCards!, dealer: s.dealer });
}

/**
 * The pack as it lies for the cut for deal: the order the next cutForDeal
 * action will pick from. Face down to the players; here so a UI can lay it out.
 */
export function cutForDealPack(state: GameState): Card[] {
  return shuffle(fullDeck(), state.rng)[0];
}

function deal(s: GameState, events: GameEvent[]): void {
  if (s.phase !== 'deal') fail('not time to deal');
  const n = s.config.players;
  let deck: Card[];
  [deck, s.rng] = shuffle(fullDeck(), s.rng);
  s.round += 1;
  s.hands = Array.from({ length: n }, () => []);
  s.kept = Array.from({ length: n }, () => []);
  s.thrown = Array.from({ length: n }, () => []);
  s.crib = [];
  s.starter = null;
  s.cribStarter = null;
  s.extraStarter = null;
  s.cribOwner = null;
  s.extraKeep = new Array(n).fill(0);
  s.noStarter = new Array(n).fill(false);
  s.hiddenCrib = null;
  s.burned = [];
  s.playOut = s.rules.playOut;
  s.reached = [];
  s.peg = emptyPeg(n);
  s.countIndex = 0;
  const order = seatsFromDealer(s);
  for (let i = 0; i < dealSize(s.config); i++) {
    for (const seat of order) s.hands[seat].push(deck.shift()!);
  }
  // With three players the crib gets one card straight from the deck.
  if (n === 3) s.crib.push(deck.shift()!);
  s.deck = deck;
  s.phase = 'discard';
  events.push({ type: 'dealt', round: s.round, dealer: s.dealer });
}

function discard(s: GameState, events: GameEvent[], player: number, ids: string[]): void {
  if (s.phase !== 'discard') fail('not time to discard');
  const hand = s.hands[player];
  if (!hand) fail(`no player ${player}`);
  const need = discardNeed(s, player);
  if (need === 0) fail(`player ${player} has already discarded`);
  if (ids.length !== need || new Set(ids).size !== need) fail(`discard exactly ${need} card${need === 1 ? '' : 's'}`);
  const thrown = ids.map((id) => hand.find((c) => c.id === id) ?? fail(`${id} is not in hand`));
  finishDiscard(s, events, player, thrown);
}

function finishDiscard(s: GameState, events: GameEvent[], player: number, thrown: Card[]): void {
  s.hands[player] = s.hands[player].filter((c) => !thrown.includes(c));
  s.kept[player] = [...s.hands[player]];
  s.thrown[player] = thrown;
  s.crib.push(...thrown);
  events.push({ type: 'discarded', player, cards: thrown });
  // A player who kept an extra card leaves the crib short: it is made up from the pack.
  const short = s.extraKeep[player];
  if (short > 0) {
    const cards = s.deck.splice(0, short);
    s.crib.push(...cards);
    if (cards.length > 0) events.push({ type: 'cribTopUp', count: cards.length });
  }
  if (s.hands.every((_h, p) => discardNeed(s, p) === 0)) s.phase = 'cut';
}

function cut(s: GameState, events: GameEvent[], hooks?: Hooks, at?: number): void {
  if (s.phase !== 'cut') fail('not time to cut');
  let index: number;
  if (at === undefined) {
    [index, s.rng] = nextInt(s.rng, s.deck.length);
  } else {
    if (!Number.isInteger(at) || at < 0 || at >= s.deck.length) fail('cut somewhere in the pack');
    index = at;
  }
  const starter = s.deck[index];
  s.deck.splice(index, 1);
  s.starter = starter;
  s.phase = 'pegging';
  s.peg = emptyPeg(s.config.players);
  s.peg.turn = (s.dealer + 1) % s.config.players;
  events.push({ type: 'starter', card: starter });
  heelsFor(s, events, starter, hooks);
}

function play(s: GameState, events: GameEvent[], player: number, id: string, high: boolean, hooks?: Hooks): void {
  if (s.phase !== 'pegging') fail('not pegging');
  const peg = s.peg;
  if (peg.awaitingReset) fail('the count has ended; clear it first');
  if (peg.turn !== player) fail(`it is player ${peg.turn}'s turn`);
  const card = s.hands[player].find((c) => c.id === id) ?? fail(`${id} is not in hand`);
  if (!canPlay(peg.count, card)) fail(`${id} would take the count past 31`);
  if (high && !canPlayHigh(peg.count, card, s.rules)) fail(`${id} cannot be played high`);

  const items = scorePegPlay(currentSequence(s), card, { before: peg.count, high, rules: s.rules });
  s.hands[player] = s.hands[player].filter((c) => c.id !== id);
  const how = high ? { high: true } : {};
  peg.played.push({ player, card, seq: peg.seq, ...how });
  peg.count += playValue(card, high, s.rules);
  peg.lastPlayer = player;
  events.push({ type: 'played', player, card, count: peg.count, ...how });

  const n = s.config.players;
  // An augment may have given this player the next turn as well.
  const again = peg.again === player;
  if (again) peg.again = -1;
  let ended = peg.count === 31;
  if (ended && again && s.hands[player].length > 0) peg.lead = player;
  if (!ended) {
    // Find the next player who can play, going round the table and ending
    // with the player who just played. Anyone skipped has said go.
    let next = again && s.hands[player].some((c) => canPlay(peg.count, c)) ? player : -1;
    for (let i = 1; i <= n && next < 0; i++) {
      const seat = (player + i) % n;
      if (s.hands[seat].some((c) => canPlay(peg.count, c))) {
        next = seat;
        break;
      }
      if (!peg.go[seat]) {
        peg.go[seat] = true;
        // A player with no cards left has nothing to say, and the player who
        // just played does not call go on themselves.
        if (seat !== player && s.hands[seat].length > 0) events.push({ type: 'go', player: seat });
      }
    }
    if (next >= 0) {
      peg.turn = next;
    } else {
      ended = true;
      const lastCard = s.hands.every((h) => h.length === 0);
      items.push(
        lastCard
          ? { kind: 'lastCard', points: 1, cards: [], label: 'Last card' }
          : { kind: 'go', points: 1, cards: [], label: 'Go' },
      );
    }
  }

  if (ended) {
    peg.turn = -1;
    peg.awaitingReset = true;
    events.push({ type: 'sequenceEnd', count: peg.count });
  }
  award(s, events, player, items, 'pegging', hooks);
}

function nextSequence(s: GameState): void {
  if (s.phase !== 'pegging' || !s.peg.awaitingReset) fail('no finished count to clear');
  const peg = s.peg;
  const n = s.config.players;
  peg.awaitingReset = false;
  peg.count = 0;
  peg.go = new Array(n).fill(false);
  if (s.hands.every((h) => h.length === 0)) {
    s.phase = 'count';
    s.countIndex = 0;
    return;
  }
  peg.seq += 1;
  const lead = peg.lead;
  peg.lead = -1;
  if (lead >= 0 && s.hands[lead].length > 0) {
    peg.turn = lead;
    return;
  }
  for (let i = 1; i <= n; i++) {
    const seat = (peg.lastPlayer + i) % n;
    if (s.hands[seat].length > 0) {
      peg.turn = seat;
      return;
    }
  }
}

function showCrib(s: GameState, events: GameEvent[]): void {
  if (!cribHidden(s) || s.hiddenCrib) fail('there is no crib to show');
  let index: number;
  [index, s.rng] = nextInt(s.rng, s.crib.length);
  s.hiddenCrib = { shown: s.crib.filter((_c, i) => i !== index), hidden: s.crib[index], done: false };
  events.push({ type: 'cribShown', player: cribOwnerOf(s), cards: s.hiddenCrib.shown });
}

function settleHidden(s: GameState, events: GameEvent[], player: number, swap: boolean): void {
  if (!cribHidden(s) || !s.hiddenCrib) fail('there is no hidden card to decide on');
  if (player !== cribOwnerOf(s)) fail('only the owner of the crib decides');
  const { shown, hidden } = s.hiddenCrib!;
  if (!swap || s.deck.length === 0) {
    s.hiddenCrib = { shown, hidden, done: true };
    events.push({ type: 'hiddenCard', player, swap: false });
    return;
  }
  let index: number;
  [index, s.rng] = nextInt(s.rng, s.deck.length);
  const card = s.deck[index];
  s.deck.splice(index, 1);
  s.crib = [...shown, card];
  s.hiddenCrib = { shown, hidden: card, done: true };
  events.push({ type: 'hiddenCard', player, swap: true, from: hidden, to: card });
}

function count(s: GameState, events: GameEvent[], hooks?: Hooks): void {
  if (s.phase !== 'count') fail('not counting');
  if (cribHidden(s)) fail('the hidden card of the crib is not settled');
  const n = s.config.players;
  const isCrib = s.countIndex >= n;
  const player = isCrib ? cribOwnerOf(s) : seatsFromDealer(s)[s.countIndex];
  const cards = isCrib ? s.crib : s.kept[player];
  const starters = startersFor(s, player, isCrib);
  const source: ScoreSource = isCrib ? 'crib' : 'hand';
  const natural = scoreCards(cards, starters, isCrib, s.rules);
  const items = hooks?.modifyScore
    ? hooks.modifyScore(s, { player, source, items: natural.items, cards, starters })
    : natural.items;
  events.push({
    type: 'counted', what: source as 'hand' | 'crib', player, cards, starters,
    breakdown: { items, total: totalOf(items) }, natural: natural.total,
  });
  s.countIndex += 1;
  pegPoints(s, events, player, items, source);
  if (isCrib || (s.noCrib && s.countIndex >= n)) {
    if (s.playOut) settlePlayOut(s, events);
    if (s.phase === 'count') {
      s.phase = 'roundEnd';
      events.push({ type: 'roundEnd', round: s.round });
    }
  }
}

function nextRound(s: GameState): void {
  if (s.phase !== 'roundEnd') fail('the round is not over');
  s.dealer = (s.dealer + 1) % s.config.players;
  s.phase = 'deal';
}

/** Applies one action. Throws on an illegal action and leaves `state` untouched. */
export function applyAction(state: GameState, action: Action, hooks?: Hooks): StepResult {
  const s = clone(state);
  const events: GameEvent[] = [];
  switch (action.type) {
    case 'cutForDeal': cutForDeal(s, events, action.picks); break;
    case 'deal': deal(s, events); break;
    case 'discard': discard(s, events, action.player, action.cards); break;
    case 'cut': cut(s, events, hooks, action.index); break;
    case 'play': play(s, events, action.player, action.card, action.high === true, hooks); break;
    case 'showCrib': showCrib(s, events); break;
    case 'hiddenCard': settleHidden(s, events, action.player, action.swap); break;
    case 'nextSequence': nextSequence(s); break;
    case 'count': count(s, events, hooks); break;
    case 'nextRound': nextRound(s); break;
  }
  return { state: s, events };
}

/**
 * Cuts a new starter from the undealt cards. With `cribOnly` the old starter
 * stays for the hands and the new one counts for the crib alone. Otherwise the
 * old starter is set aside, and a jack earns the dealer his heels as usual.
 * The engine never calls this itself: it exists for augments.
 */
export function redrawStarter(state: GameState, cribOnly: boolean, hooks?: Hooks): StepResult {
  if (!state.starter) fail('there is no starter to replace');
  if (state.deck.length === 0) fail('no cards left to cut');
  const s = clone(state);
  const events: GameEvent[] = [];
  let index: number;
  [index, s.rng] = nextInt(s.rng, s.deck.length);
  const card = s.deck[index];
  s.deck.splice(index, 1);
  if (cribOnly) {
    if (s.cribStarter) s.burned.push(s.cribStarter);
    events.push({ type: 'starter', card, redraw: true, cribOnly: true, replaced: s.cribStarter ?? s.starter! });
    s.cribStarter = card;
  } else {
    events.push({ type: 'starter', card, redraw: true, replaced: s.starter! });
    s.burned.push(s.starter!);
    s.starter = card;
    heelsFor(s, events, card, hooks);
  }
  return { state: s, events };
}

// ---------------------------------------------------------------- for augments
// Like redrawStarter, nothing below is called by the engine itself.

function heelsFor(s: GameState, events: GameEvent[], card: Card, hooks?: Hooks): void {
  if (s.noCrib) return;
  if (card.rank === 11) {
    award(s, events, s.dealer, [{ kind: 'heels', points: 2, cards: [card], label: 'His heels' }], 'heels', hooks);
  }
  const points = s.rules.queenHeels;
  if (card.rank === 12 && points > 0) {
    award(s, events, s.dealer, [
      { kind: 'heels', points, cards: [card], label: 'Her ears', byRule: { rule: 'queenHeels', points } },
    ], 'heels', hooks);
  }
}

/** Cuts a second starter that every hand and the crib count with. A jack earns the dealer his heels. */
export function drawExtraStarter(state: GameState, hooks?: Hooks): StepResult {
  if (!state.starter) fail('there is no starter yet');
  if (state.extraStarter) fail('there is already a second starter');
  const s = clone(state);
  const events: GameEvent[] = [];
  let index: number;
  [index, s.rng] = nextInt(s.rng, s.deck.length);
  const card = s.deck[index];
  s.deck.splice(index, 1);
  s.extraStarter = card;
  events.push({ type: 'starter', card, extra: true });
  heelsFor(s, events, card, hooks);
  return { state: s, events };
}

/** The crib will be counted for this player. */
export function takeCrib(state: GameState, player: number): StepResult {
  const s = clone(state);
  s.cribOwner = player;
  return { state: s, events: [{ type: 'cribOwner', player }] };
}

/**
 * The player keeps `extra` more cards than usual and throws that many fewer;
 * the crib is made up from the pack. With `noStarter` their hand counts
 * without the starter. Only before they have discarded.
 */
export function keepExtraCards(state: GameState, player: number, extra: number, noStarter: boolean): StepResult {
  if (state.phase !== 'discard' || discardNeed(state, player) === 0) fail('too late to keep more cards');
  const s = clone(state);
  const events: GameEvent[] = [];
  s.extraKeep[player] += Math.min(extra, discardNeed(state, player));
  if (noStarter) s.noStarter[player] = true;
  // With nothing left to throw, the discard is done.
  if (discardNeed(s, player) === 0) finishDiscard(s, events, player, []);
  return { state: s, events };
}

/** Moves one card from a player's hand to another's, for the play and for the count. */
export function moveCard(state: GameState, from: number, to: number, id: string): StepResult {
  const card = state.hands[from]?.find((c) => c.id === id) ?? fail(`${id} is not in player ${from}'s hand`);
  if (!state.hands[to] || from === to) fail('no such player to give to');
  const s = clone(state);
  s.hands[from] = s.hands[from].filter((c) => c.id !== id);
  s.kept[from] = s.kept[from].filter((c) => c.id !== id);
  s.hands[to].push(card);
  s.kept[to].push(card);
  return { state: s, events: [{ type: 'cardMoved', from, to, card }] };
}

/** Before throwing: puts one card at the bottom of the pack and takes the top one. */
export function swapForRandom(state: GameState, player: number, id: string): StepResult {
  if (state.phase !== 'discard' || discardNeed(state, player) === 0) fail('cards are swapped before the throw');
  if (state.deck.length === 0) fail('no cards left in the pack');
  const from = state.hands[player].find((c) => c.id === id) ?? fail(`${id} is not in hand`);
  const s = clone(state);
  let index: number;
  [index, s.rng] = nextInt(s.rng, s.deck.length);
  const [to] = s.deck.splice(index, 1);
  s.deck.push(from);
  s.hands[player] = [...s.hands[player].filter((c) => c.id !== id), to];
  return { state: s, events: [{ type: 'cardSwapped', player, from, to }] };
}

/**
 * Changes the rules of the table, from now until they are changed again. A
 * round already being played out stays so, even if that rule has gone.
 */
export function setRules(state: GameState, rules: TableRules): StepResult {
  if (state.phase === 'gameOver') fail('the game is over');
  const s = clone(state);
  const starts = rules.playOut && !s.playOut;
  s.rules = rules;
  if (starts) s.playOut = true;
  return { state: s, events: starts ? [{ type: 'playOut' }] : [] };
}

/** Pegs points for a player outside the usual ways of scoring. */
export function pegBonus(state: GameState, player: number, items: ScoreItem[]): StepResult {
  if (state.phase === 'gameOver') fail('the game is over');
  const s = clone(state);
  const events: GameEvent[] = [];
  pegPoints(s, events, player, items, 'pegging');
  return { state: s, events };
}

/** After their next card, the player plays again at once if they have a card that fits. */
export function grantPlayAgain(state: GameState, player: number): StepResult {
  if (state.phase !== 'pegging') fail('not pegging');
  const s = clone(state);
  s.peg.again = player;
  return { state: s, events: [{ type: 'playAgain', player }] };
}
