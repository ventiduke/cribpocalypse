// Effect handlers: what an augment does. A definition names a handler and its
// parameters, so several cards can share one handler.

import { Award, GameEvent, GameState, Hooks, redrawStarter } from '../engine/game';
import { ScoreItem, totalOf } from '../engine/scoring';
import { ActiveEffect, AugmentDef, WindowId } from './types';

export interface PlayContext {
  game: GameState;
  player: number;
  def: AugmentDef;
  window: WindowId;
  hooks: Hooks;
}

export interface EffectHandler {
  /** Runs once when the augment is played. Returns the new game state and what happened. */
  onPlay?(ctx: PlayContext): { game: GameState; events: GameEvent[] };
  /** Rewrites a score while the effect is active. */
  modifyScore?(def: AugmentDef, effect: ActiveEffect, award: Award): ScoreItem[];
}

function augmentItem(def: AugmentDef, points: number, label = def.name): ScoreItem {
  return { kind: 'augment', points, cards: [], label, augment: def.id };
}

export const HANDLERS: Record<string, EffectHandler> = {
  /** Score modifier: multiplies the player's pegging points. Params: factor. */
  multiplyPegging: {
    modifyScore(def, effect, award) {
      if (award.source !== 'pegging' || award.player !== effect.player) return award.items;
      const factor = Number(def.effect.factor ?? 2);
      const extra = totalOf(award.items) * (factor - 1);
      return extra > 0 ? [...award.items, augmentItem(def, extra)] : award.items;
    },
  },

  /**
   * A gamble on a bad hand: a very low hand is paid a fixed amount in place
   * of its own points, and any other hand scores nothing.
   * Params: table, from the hand's own score to what it is paid.
   */
  lowHandBonus: {
    modifyScore(def, effect, award) {
      if (award.source !== 'hand' || award.player !== effect.player) return award.items;
      const table = (def.effect.table ?? {}) as Record<string, number>;
      const own = totalOf(award.items);
      const paid = table[String(own)];
      if (paid === undefined) return [augmentItem(def, 0, `${def.name} missed: the hand scores nothing`)];
      return [augmentItem(def, paid, `${def.name}: a hand of ${own} pays`)];
    },
  },

  /** Card manipulation: cuts a new starter, for the crib alone when played at the crib count. */
  redrawStarter: {
    onPlay(ctx) {
      const result = redrawStarter(ctx.game, ctx.window === 'cribCount', ctx.hooks);
      return { game: result.state, events: result.events };
    },
  },
};

export function handlerFor(def: AugmentDef): EffectHandler {
  const handler = HANDLERS[def.effect.handler];
  if (!handler) throw new Error(`Augment "${def.id}" names an unknown handler "${def.effect.handler}"`);
  return handler;
}
