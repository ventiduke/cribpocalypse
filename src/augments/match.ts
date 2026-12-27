// A match is a game plus its augments. applyMatchAction wraps the engine's
// applyAction: it handles playing and passing on augments itself, hands every
// other action to the engine with the active effects hooked in, and lets the
// delivery module react to what happened.
//
// With augments disabled a match behaves exactly like the bare engine, so
// vanilla cribbage runs through the same code path as every experiment.

import {
  Action, GameConfig, GameState, Hooks, applyAction, createGame, discardNeed, moveCard, nextAutoAction,
  pendingPlayers, setRules,
} from '../engine/game';
import { seedRng } from '../engine/rng';
import { DELIVERY } from './delivery';
import { handlerFor, rulesFor } from './effects';
import { ALL_AUGMENT_IDS, augmentDef, isHouseRule, windowsOf } from './registry';
import {
  ActiveEffect, AugmentConfig, AugmentDef, AugmentState, HeldAugment, Match, MatchAction, MatchEvent, MatchStep, WindowId,
} from './types';

export const DEFAULT_AUGMENT_CONFIG: AugmentConfig = {
  enabled: true,
  delivery: 'sharedDeck',
  pool: ALL_AUGMENT_IDS,
  copies: 4,
  ruleCopies: 2,
  ruleLimit: 3,
  startRules: [],
  drawPerRound: 1,
  handLimit: 3,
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
    rules: [],
    passed: { key: '', players: [] },
    pending: null,
    nextUid: 1,
  };
  if (!augConfig.enabled) return { game, aug };
  DELIVERY[augConfig.delivery].setup(aug, game.config.players);
  for (const id of augConfig.startRules) {
    aug.rules.push({ uid: aug.nextUid++, id, player: -1 });
    aug.deck = aug.deck.filter((other) => other !== id);
  }
  return { game: setRules(game, rulesFor(aug.rules.map((rule) => augmentDef(rule.id)))).state, aug };
}

function cloneAug(aug: AugmentState): AugmentState {
  return {
    ...aug,
    deck: [...aug.deck],
    discard: [...aug.discard],
    hands: aug.hands.map((h) => [...h]),
    active: [...aug.active],
    rules: [...aug.rules],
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

// ---------------------------------------------------------------- the hand limit

/**
 * How many augments this player must drop before doing anything else. They are
 * settled between the deal and the throw, so a card won while hands are being
 * counted waits for the next deal.
 */
export function dropNeed(match: Match, player: number): number {
  const { config, hands } = match.aug;
  if (!config.enabled || config.handLimit === null || match.game.phase !== 'discard') return 0;
  return Math.max(0, hands[player].length - config.handLimit);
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
  if (game.phase === 'discard' && discardNeed(game, player) > 0) open.push('discard');
  return open;
}

/** True unless something about the game stops this augment: its own terms, or being in force already. */
function allowed(match: Match, player: number, def: AugmentDef): boolean {
  if (isHouseRule(def)) return !match.aug.rules.some((rule) => rule.id === def.id);
  const canPlay = handlerFor(def).canPlay;
  return !canPlay || canPlay(match.game, player, def, match.aug.active);
}

/** True if a House Rule played now would have to take the place of another. */
export function rulesFull(aug: AugmentState): boolean {
  return aug.rules.length >= aug.config.ruleLimit;
}

/** The window this augment would be played in right now, or null if it cannot be played. */
export function playWindow(match: Match, player: number, held: HeldAugment): WindowId | null {
  if (!match.aug.config.enabled || match.game.phase === 'gameOver' || match.aug.pending) return null;
  if (dropNeed(match, player) > 0) return null;
  const def = augmentDef(held.id);
  if (!allowed(match, player, def)) return null;
  const open = openWindows(match.game, player);
  return windowsOf(def).find((w) => open.includes(w)) ?? null;
}

export function playableAugments(match: Match, player: number): HeldAugment[] {
  return match.aug.hands[player].filter((held) => playWindow(match, player, held) !== null);
}

function windowKey(game: GameState, window: WindowId): string {
  return `${game.round}:${window}`;
}

/** Players the game is waiting on in the current blocking window. */
export function windowBlockers(match: Match): number[] {
  if (!match.aug.config.enabled || match.aug.pending) return [];
  const window = blockingWindow(match.game);
  if (!window) return [];
  const passed = match.aug.passed.key === windowKey(match.game, window) ? match.aug.passed.players : [];
  const out: number[] = [];
  for (let player = 0; player < match.game.config.players; player++) {
    if (passed.includes(player)) continue;
    const canPlayHere = match.aug.hands[player].some((held) => {
      const def = augmentDef(held.id);
      return windowsOf(def).includes(window) && allowed(match, player, def);
    });
    if (canPlayHere) out.push(player);
  }
  return out;
}

/** The automatic step that is due, or null while a player has something to decide. */
export function nextMatchAuto(match: Match): Action | null {
  if (match.aug.pending) return null;
  return windowBlockers(match).length > 0 ? null : nextAutoAction(match.game);
}

/** Players who must act: on an open window first, otherwise in the game itself. */
export function pendingInMatch(match: Match): number[] {
  if (match.aug.pending) return [match.aug.pending.player];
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

  if (action.type === 'give') {
    const pending = aug.pending ?? fail('there is no card to give');
    if (pending.player !== action.player) fail(`player ${action.player} has no card to give`);
    const result = moveCard(match.game, action.player, pending.to, action.card);
    aug.pending = null;
    return { match: { game: result.state, aug }, events: result.events };
  }
  if (aug.pending) fail(`waiting for player ${aug.pending.player} to give a card`);

  if (action.type === 'drop') {
    const need = dropNeed(match, action.player);
    if (need === 0) fail(`player ${action.player} has nothing to drop`);
    if (action.uids.length !== need || new Set(action.uids).size !== need) fail(`drop exactly ${need}`);
    for (const uid of action.uids) {
      const held = aug.hands[action.player].find((h) => h.uid === uid) ?? fail('that augment is not in hand');
      aug.hands[action.player] = aug.hands[action.player].filter((h) => h.uid !== uid);
      aug.discard.push(held.id);
      events.push({ type: 'augmentDropped', player: action.player, uid, id: held.id });
    }
    return { match: { game: match.game, aug }, events };
  }
  if ('player' in action && dropNeed(match, action.player) > 0) fail(`player ${action.player} must drop an augment first`);

  if (action.type === 'augment') {
    const held = aug.hands[action.player]?.find((h) => h.uid === action.uid) ?? fail('that augment is not in hand');
    const window = playWindow(match, action.player, held) ?? fail(`${held.id} cannot be played now`);
    const def = augmentDef(held.id);
    aug.hands[action.player] = aug.hands[action.player].filter((h) => h.uid !== held.uid);
    if (!isHouseRule(def)) aug.discard.push(held.id);
    events.push({ type: 'augmentPlayed', player: action.player, uid: held.uid, id: held.id, window });
    if (def.duration === 'thisRound') {
      const effect: ActiveEffect = { uid: held.uid, id: held.id, player: action.player };
      if (def.effect.plays !== undefined) effect.playsLeft = Number(def.effect.plays);
      aug.active.push(effect);
    }
    let game = match.game;
    if (isHouseRule(def)) {
      if (rulesFull(aug)) {
        const out = aug.rules.find((rule) => rule.uid === action.replace) ?? fail('choose a House Rule to replace');
        aug.rules = aug.rules.filter((rule) => rule !== out);
        aug.discard.push(out.id);
        events.push({ type: 'ruleEnded', id: out.id });
      }
      aug.rules.push({ uid: held.uid, id: held.id, player: action.player });
      // While it is in force another copy is no use to anyone, so none are drawn.
      aug.deck = aug.deck.filter((id) => id !== held.id);
      aug.discard = aug.discard.filter((id) => id !== held.id);
      const changed = setRules(game, rulesFor(aug.rules.map((rule) => augmentDef(rule.id))));
      game = changed.state;
      events.push(...changed.events);
    }
    const onPlay = handlerFor(def).onPlay;
    if (onPlay) {
      const result = onPlay({ game, player: action.player, def, window, hooks: hooksFor(aug) ?? {} });
      game = result.game;
      events.push(...result.events);
      if (result.pending) aug.pending = result.pending;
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
  if (action.type === 'play') {
    // Effects that last a set number of the player's cards run down here.
    aug.active = aug.active
      .map((e) => (e.player === action.player && e.playsLeft !== undefined ? { ...e, playsLeft: e.playsLeft - 1 } : e))
      .filter((e) => e.playsLeft === undefined || e.playsLeft > 0);
  }
  const next: Match = { game: step.state, aug };
  for (const event of step.events) {
    events.push(event);
    if (!aug.config.enabled) continue;
    if (event.type === 'dealt') {
      // Round effects end with the round.
      if (aug.active.length > 0) events.push({ type: 'augmentsCleared' });
      aug.active = [];
      aug.passed = { key: '', players: [] };
      aug.pending = null;
    }
    DELIVERY[aug.config.delivery].onEvent(event, next, events);
  }
  return { match: next, events };
}
