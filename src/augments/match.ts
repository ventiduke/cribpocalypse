// A match is a game plus its augments. applyMatchAction wraps the engine's
// applyAction: it handles playing and passing on augments itself, hands every
// other action to the engine with the active effects hooked in, and lets the
// delivery module react to what happened.
//
// With augments disabled a match behaves exactly like the bare engine, so
// vanilla cribbage runs through the same code path as every experiment.

import {
  Action, GameConfig, GameState, Hooks, applyAction, createGame, nextAutoAction, pendingPlayers,
} from '../engine/game';
import { seedRng } from '../engine/rng';
import { DELIVERY } from './delivery';
import { handlerFor } from './effects';
import { ALL_AUGMENT_IDS, augmentDef, windowsOf } from './registry';
import {
  AugmentConfig, AugmentState, HeldAugment, Match, MatchAction, MatchEvent, MatchStep, WindowId,
} from './types';

export const DEFAULT_AUGMENT_CONFIG: AugmentConfig = {
  enabled: true,
  delivery: 'sharedDeck',
  pool: ALL_AUGMENT_IDS,
  copies: 4,
  drawPerRound: 1,
  handLimit: null,
  bonusOnZeroHand: true,
};

export const NO_AUGMENTS: AugmentConfig = { ...DEFAULT_AUGMENT_CONFIG, enabled: false, pool: [] };

export function createMatch(config: Partial<GameConfig> = {}, augments: Partial<AugmentConfig> = {}): Match {
  const game = createGame(config);
  const augConfig: AugmentConfig = { ...DEFAULT_AUGMENT_CONFIG, ...augments };
  for (const id of augConfig.pool) augmentDef(id); // fail early on an unknown id
  const aug: AugmentState = {
    config: augConfig,
    rng: seedRng(game.config.seed ^ 0xa06),
    deck: [],
    discard: [],
    hands: Array.from({ length: game.config.players }, () => []),
    active: [],
    passed: { key: '', players: [] },
    nextUid: 1,
  };
  if (augConfig.enabled) DELIVERY[augConfig.delivery].setup(aug, game.config.players);
  return { game, aug };
}

function cloneAug(aug: AugmentState): AugmentState {
  return {
    ...aug,
    deck: [...aug.deck],
    discard: [...aug.discard],
    hands: aug.hands.map((h) => [...h]),
    active: [...aug.active],
    passed: { key: aug.passed.key, players: [...aug.passed.players] },
  };
}

/** The engine hooks for the effects that are active right now. */
export function hooksFor(aug: AugmentState): Hooks | undefined {
  if (aug.active.length === 0) return undefined;
  return {
    modifyScore(_state, award) {
      let items = award.items;
      for (const effect of aug.active) {
        const def = augmentDef(effect.id);
        const modify = handlerFor(def).modifyScore;
        if (modify) items = modify(def, effect, { ...award, items });
      }
      return items;
    },
  };
}

// ---------------------------------------------------------------- windows

/**
 * The window that holds the game up, if any. The game does not move on from
 * one of these until everyone who could play an augment has played or passed.
 */
export function blockingWindow(game: GameState): WindowId | null {
  if (game.phase === 'cut') return 'beforeCut';
  if (game.phase === 'pegging' && game.peg.played.length === 0 && !game.peg.awaitingReset) return 'afterCut';
  if (game.phase === 'count' && game.countIndex === game.config.players) return 'cribCount';
  return null;
}

/** Every window open to this player at this moment. */
export function openWindows(game: GameState, player: number): WindowId[] {
  const open: WindowId[] = [];
  const blocking = blockingWindow(game);
  if (blocking) open.push(blocking);
  if (game.phase === 'pegging' && !game.peg.awaitingReset && game.peg.turn === player) open.push('pegging');
  return open;
}

/** The window this augment would be played in right now, or null if it cannot be played. */
export function playWindow(match: Match, player: number, held: HeldAugment): WindowId | null {
  if (!match.aug.config.enabled || match.game.phase === 'gameOver') return null;
  const open = openWindows(match.game, player);
  return windowsOf(augmentDef(held.id)).find((w) => open.includes(w)) ?? null;
}

export function playableAugments(match: Match, player: number): HeldAugment[] {
  return match.aug.hands[player].filter((held) => playWindow(match, player, held) !== null);
}

function windowKey(game: GameState, window: WindowId): string {
  return `${game.round}:${window}`;
}

/** Players the game is waiting on in the current blocking window. */
export function windowBlockers(match: Match): number[] {
  if (!match.aug.config.enabled) return [];
  const window = blockingWindow(match.game);
  if (!window) return [];
  const passed = match.aug.passed.key === windowKey(match.game, window) ? match.aug.passed.players : [];
  const out: number[] = [];
  for (let player = 0; player < match.game.config.players; player++) {
    if (passed.includes(player)) continue;
    const canPlayHere = match.aug.hands[player].some((held) => windowsOf(augmentDef(held.id)).includes(window));
    if (canPlayHere) out.push(player);
  }
  return out;
}

/** The automatic step that is due, or null while a player has something to decide. */
export function nextMatchAuto(match: Match): Action | null {
  return windowBlockers(match).length > 0 ? null : nextAutoAction(match.game);
}

/** Players who must act: on an open window first, otherwise in the game itself. */
export function pendingInMatch(match: Match): number[] {
  const blockers = windowBlockers(match);
  return blockers.length > 0 ? blockers : pendingPlayers(match.game);
}

// ---------------------------------------------------------------- actions

function fail(message: string): never {
  throw new Error(`Illegal action: ${message}`);
}

export function applyMatchAction(match: Match, action: MatchAction): MatchStep {
  const aug = cloneAug(match.aug);
  const events: MatchEvent[] = [];

  if (action.type === 'augment') {
    const held = aug.hands[action.player]?.find((h) => h.uid === action.uid) ?? fail('that augment is not in hand');
    const window = playWindow(match, action.player, held) ?? fail(`${held.id} cannot be played now`);
    const def = augmentDef(held.id);
    aug.hands[action.player] = aug.hands[action.player].filter((h) => h.uid !== held.uid);
    aug.discard.push(held.id);
    events.push({ type: 'augmentPlayed', player: action.player, uid: held.uid, id: held.id, window });
    if (def.duration === 'thisRound') aug.active.push({ uid: held.uid, id: held.id, player: action.player });
    let game = match.game;
    const onPlay = handlerFor(def).onPlay;
    if (onPlay) {
      const result = onPlay({ game, player: action.player, def, window, hooks: hooksFor(aug) ?? {} });
      game = result.game;
      events.push(...result.events);
    }
    return { match: { game, aug }, events };
  }

  if (action.type === 'pass') {
    const window = blockingWindow(match.game) ?? fail('there is nothing to pass on');
    if (!windowBlockers(match).includes(action.player)) fail(`player ${action.player} has nothing to pass on`);
    const key = windowKey(match.game, window);
    if (aug.passed.key !== key) aug.passed = { key, players: [] };
    aug.passed.players.push(action.player);
    return { match: { game: match.game, aug }, events };
  }

  if (windowBlockers(match).length > 0) fail('waiting for augments to be played or passed');
  const step = applyAction(match.game, action, hooksFor(aug));
  const next: Match = { game: step.state, aug };
  for (const event of step.events) {
    events.push(event);
    if (!aug.config.enabled) continue;
    if (event.type === 'dealt') {
      // Round effects end with the round.
      if (aug.active.length > 0) events.push({ type: 'augmentsCleared' });
      aug.active = [];
      aug.passed = { key: '', players: [] };
    }
    DELIVERY[aug.config.delivery].onEvent(event, next, events);
  }
  return { match: next, events };
}
