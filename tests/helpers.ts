import { Card, fullDeck, parseCard, parseCards } from '../src/engine/cards';
import {
  Action, GameConfig, GameEvent, GameState, applyAction, createGame, discardNeed,
  legalPlays, nextAutoAction, pendingPlayers,
} from '../src/engine/game';
import { RngState, nextInt, seedRng } from '../src/engine/rng';

/** A game already in the pegging phase with the given hands. */
export function peggingState(
  hands: string[], opts: { dealer?: number; starter?: string; scores?: number[]; players?: 2 | 3 | 4 } = {},
): GameState {
  const players = (opts.players ?? hands.length) as 2 | 3 | 4;
  const s = createGame({ players });
  const dealt = hands.map(parseCards);
  s.phase = 'pegging';
  s.round = 1;
  s.dealer = opts.dealer ?? 1;
  s.hands = dealt.map((h) => [...h]);
  s.kept = dealt.map((h) => [...h]);
  s.starter = parseCard(opts.starter ?? '4C');
  s.crib = [];
  const used = new Set([...dealt.flat(), s.starter].map((c) => c.id));
  s.deck = fullDeck().filter((c) => !used.has(c.id));
  s.peg.turn = (s.dealer + 1) % players;
  if (opts.scores) s.scores = [...opts.scores];
  return s;
}

/** Applies a list of actions, running any automatic steps in between. */
export function run(state: GameState, actions: Action[]): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  let s = state;
  for (const action of actions) {
    const r = applyAction(s, action);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

export function playCards(state: GameState, plays: [number, string][]) {
  const events: GameEvent[] = [];
  let s = state;
  for (const [player, card] of plays) {
    while (s.phase === 'pegging' && s.peg.awaitingReset) {
      s = applyAction(s, { type: 'nextSequence' }).state;
    }
    const r = applyAction(s, { type: 'play', player, card });
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

export function scoreEvents(events: GameEvent[]) {
  return events.filter((e): e is Extract<GameEvent, { type: 'score' }> => e.type === 'score');
}

/** Plays a whole game with uniformly random legal decisions. */
export function randomGame(
  config: Partial<GameConfig>, onStep?: (state: GameState, events: GameEvent[]) => void,
): { state: GameState; events: GameEvent[]; actions: Action[] } {
  let state = createGame(config);
  let rng: RngState = seedRng((config.seed ?? 1) + 7919);
  const events: GameEvent[] = [];
  const actions: Action[] = [];
  const pick = <T>(items: T[]): T => {
    let i: number;
    [i, rng] = nextInt(rng, items.length);
    return items[i];
  };
  for (let guard = 0; state.phase !== 'gameOver'; guard++) {
    if (guard > 100000) throw new Error('game did not finish');
    let action = nextAutoAction(state);
    if (!action) {
      const player = pendingPlayers(state)[0];
      if (state.phase === 'discard') {
        const hand: Card[] = [...state.hands[player]];
        const cards: string[] = [];
        for (let i = 0; i < discardNeed(state, player); i++) {
          const c = pick(hand);
          hand.splice(hand.indexOf(c), 1);
          cards.push(c.id);
        }
        action = { type: 'discard', player, cards };
      } else {
        action = { type: 'play', player, card: pick(legalPlays(state, player)).id };
      }
    }
    const r = applyAction(state, action);
    state = r.state;
    events.push(...r.events);
    actions.push(action);
    onStep?.(state, r.events);
  }
  return { state, events, actions };
}
