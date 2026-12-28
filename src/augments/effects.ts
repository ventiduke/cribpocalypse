// Effect handlers: what an augment does. A definition names a handler and its
// parameters, so several cards can share one handler.

import { Card, SUITS, cardValue, rankLabel } from '../engine/cards';
import {
  Award, GameConfig, GameEvent, GameState, Hooks, cribOwnerOf, discardNeed, drawExtraStarter, grantPlayAgain,
  keepExtraCards, moveCard, pegBonus, redrawStarter, startersFor, swapForRandom, takeCrib, teamOf,
} from '../engine/game';
import { nextInt } from '../engine/rng';
import { STANDARD_RULES, TableRules, flushSuit } from '../engine/rules';
import { ScoreItem, ScoreKind, scoreCardsTotal, totalOf } from '../engine/scoring';
import { ActiveEffect, AugmentDef, PendingChoice, WindowId } from './types';

export interface PlayContext {
  game: GameState;
  player: number;
  def: AugmentDef;
  window: WindowId;
  hooks: Hooks;
  /** The playing card the player chose for it to act on. */
  card?: string;
}

export interface PlayResult {
  game: GameState;
  events: GameEvent[];
  /** A choice the player now has to make. */
  pending?: PendingChoice;
  /** A card seen in someone else's hand. */
  peek?: { of: number; card: Card };
}

export interface EffectHandler {
  /** Acts on the player's own deck, so it is only of use when they have one. The delivery module does the work. */
  draft?: 'keepAll' | 'redraw';
  /** The player must say which of their playing cards it acts on. */
  needsCard?: boolean;
  /** Whether the augment can be played at all right now. Left out, it always can in its window. */
  canPlay?(game: GameState, player: number, def: AugmentDef, active: readonly ActiveEffect[]): boolean;
  /** Runs once when the augment is played. Returns the new game state and what happened. */
  onPlay?(ctx: PlayContext): PlayResult;
  /** Rewrites a score while the effect is active. */
  modifyScore?(def: AugmentDef, effect: ActiveEffect, award: Award, config: GameConfig, rules: TableRules): ScoreItem[];
}

function augmentItem(def: AugmentDef, points: number, label = def.name, cards: Card[] = []): ScoreItem {
  return { kind: 'augment', points, cards, label, augment: def.id };
}

function opponentsOf(game: GameState, player: number): number[] {
  const team = teamOf(game.config, player);
  return game.hands.map((_h, seat) => seat).filter((seat) => teamOf(game.config, seat) !== team);
}

/** The most cards of one suit among `cards`, and which cards they are. The table's rules say what one suit is. */
export function longestSuit(cards: readonly Card[], rules: TableRules): Card[] {
  let best: Card[] = [];
  for (const suit of new Set(cards.map((c) => flushSuit(c, rules)))) {
    const same = cards.filter((c) => flushSuit(c, rules) === suit);
    if (same.length > best.length) best = same;
  }
  return best;
}

/** The rules of the table with these House Rules in force, oldest first. */
export function rulesFor(defs: readonly AugmentDef[]): TableRules {
  return Object.assign({ ...STANDARD_RULES }, ...defs.map((def) => def.effect.rules ?? {}));
}

/** What a flush of `size` cards pays under a flushBonus effect. */
export function flushBonusPoints(def: AugmentDef, size: number): number {
  const multipliers = (def.effect.multipliers ?? {}) as Record<string, number>;
  const top = Math.max(...Object.keys(multipliers).map(Number));
  const factor = multipliers[String(Math.min(size, top))];
  return factor ? size * factor : 0;
}

/** The cards among `cards` whose rank matches one of the starters. */
export function twinsOf(cards: readonly Card[], starters: readonly Card[]): Card[] {
  return cards.filter((card) => starters.some((starter) => starter.rank === card.rank));
}

/** What one card that matches the starter pays: half its counting value, rounded up. */
export function twinPoints(card: Card): number {
  return Math.ceil(cardValue(card) / 2);
}

export function hasAllSuits(cards: readonly Card[]): boolean {
  return SUITS.every((suit) => cards.some((card) => card.suit === suit));
}

/** The kinds of pegging score a nextPeg effect pays on. */
export const pegKinds = (def: AugmentDef) => (def.effect.kinds ?? []) as ScoreKind[];

/** What a nextPeg effect adds to a pegging score of `made` points. */
export function nextPegPoints(def: AugmentDef, made: number): number {
  return def.effect.factor === undefined ? Number(def.effect.points ?? 1) : made * (Number(def.effect.factor) - 1);
}

export const HANDLERS: Record<string, EffectHandler> = {
  /**
   * Score modifier: multiplies pegging points. Params: factor; everyone (not
   * just the player who played it); plays (how many of the player's cards it
   * lasts for, which the match counts down).
   */
  multiplyPegging: {
    // An augment does not stack with another copy of itself: one that doubles
    // everyone is in force for everyone, and a player's own is in force for them.
    // Different augments still multiply each other, since each costs a card.
    canPlay: (_game, player, def, active) =>
      !active.some((e) => e.id === def.id && (def.effect.everyone === true || e.player === player)),
    modifyScore(def, effect, award) {
      if (award.source !== 'pegging') return award.items;
      if (award.player !== effect.player && !def.effect.everyone) return award.items;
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
    canPlay: (game) => game.deck.length > 0,
    onPlay(ctx) {
      const result = redrawStarter(ctx.game, ctx.window === 'cribCount', ctx.hooks);
      return { game: result.state, events: result.events };
    },
  },

  /** Card manipulation: cuts a second starter that everyone counts with. */
  extraStarter: {
    canPlay: (game) => !game.extraStarter && game.deck.length > 0,
    onPlay(ctx) {
      const result = drawExtraStarter(ctx.game, ctx.hooks);
      return { game: result.state, events: result.events };
    },
  },

  /** The crib is counted for the player instead of its owner. */
  takeCrib: {
    canPlay: (game, player) => !game.noCrib && teamOf(game.config, cribOwnerOf(game)) !== teamOf(game.config, player),
    onPlay(ctx) {
      const result = takeCrib(ctx.game, ctx.player);
      return { game: result.state, events: result.events };
    },
  },

  /**
   * Takes a random card from an opponent's hand. The player then owes that
   * opponent one card of their choice, which the match waits for.
   */
  stealCard: {
    canPlay: (game, player) => opponentsOf(game, player).some((seat) => game.hands[seat].length > 0),
    onPlay(ctx) {
      const victims = opponentsOf(ctx.game, ctx.player).filter((seat) => ctx.game.hands[seat].length > 0);
      let rng = ctx.game.rng;
      let pick: number;
      [pick, rng] = nextInt(rng, victims.length);
      const from = victims[pick];
      [pick, rng] = nextInt(rng, ctx.game.hands[from].length);
      const taken = ctx.game.hands[from][pick];
      const result = moveCard({ ...ctx.game, rng }, from, ctx.player, taken.id);
      return {
        game: result.state,
        events: result.events,
        pending: { kind: 'giveCard', player: ctx.player, to: from, id: ctx.def.id, taken },
      };
    },
  },

  /** The player throws fewer cards and counts without the starter. Params: extra. */
  keepExtra: {
    canPlay: (game, player) =>
      game.phase === 'discard' && discardNeed(game, player) > 0 && game.extraKeep[player] === 0,
    onPlay(ctx) {
      const result = keepExtraCards(ctx.game, ctx.player, Number(ctx.def.effect.extra ?? 1), true);
      return { game: result.state, events: result.events };
    },
  },

  /** After their next card the player plays again at once. */
  playAgain: {
    canPlay: (game, player) => game.peg.again !== player && game.hands[player].length >= 2,
    onPlay(ctx) {
      const result = grantPlayAgain(ctx.game, ctx.player);
      return { game: result.state, events: result.events };
    },
  },

  /**
   * Flushes for the player's hand and crib: the most cards of one suit among
   * the cards and their starters count, from three up, and the crib needs no
   * starter to match. Params: multipliers, from flush size to points per card.
   */
  flushBonus: {
    modifyScore(def, effect, award, _config, rules) {
      if ((award.source !== 'hand' && award.source !== 'crib') || award.player !== effect.player) return award.items;
      if (!award.cards) return award.items;
      const suited = longestSuit([...award.cards, ...(award.starters ?? [])], rules);
      const points = flushBonusPoints(def, suited.length);
      const flushes = award.items.filter((item) => item.kind === 'flush');
      // It takes the place of any other flush, unless that one pays more.
      if (points <= totalOf(flushes)) return award.items;
      return [
        ...award.items.filter((item) => item.kind !== 'flush'),
        augmentItem(def, points, `${def.name}: flush of ${suited.length}`, suited),
      ];
    },
  },

  /**
   * A House Rule: changes the rules of the table for the rest of the game. The
   * match works out the rules from every House Rule in force (see `rulesFor`),
   * so there is nothing to do here. Params: rules, the ones it changes.
   */
  tableRule: {},

  /**
   * Each card in the player's hand with the same rank as a starter pays half
   * its counting value, rounded up, on top of the pair it makes.
   */
  starterTwins: {
    modifyScore(def, effect, award) {
      if (award.source !== 'hand' || award.player !== effect.player || !award.cards) return award.items;
      const starters = award.starters ?? [];
      const twins = twinsOf(award.cards, starters);
      return [
        ...award.items,
        ...twins.map((card) => augmentItem(
          def, twinPoints(card), `${def.name}: ${rankLabel(card.rank)} matches the starter`,
          [card, ...starters.filter((starter) => starter.rank === card.rank)],
        )),
      ];
    },
  },

  /** Pegs points at once. Params: points. */
  pegNow: {
    onPlay(ctx) {
      const item = augmentItem(ctx.def, Number(ctx.def.effect.points ?? 1));
      const result = pegBonus(ctx.game, ctx.player, [{ ...item, by: ctx.player }]);
      return { game: result.state, events: result.events };
    },
  },

  /**
   * The player's next pegging score of a kind pays more. With `once` the match
   * ends the effect when it has paid. Params: kinds, once, and either points to
   * add or a factor to multiply that score by.
   */
  nextPeg: {
    modifyScore(def, effect, award) {
      if (award.source !== 'pegging' || award.player !== effect.player) return award.items;
      const made = award.items.find((item) => pegKinds(def).includes(item.kind));
      return made ? [...award.items, augmentItem(def, nextPegPoints(def, made.points), def.name, made.cards)] : award.items;
    },
  },

  /** Pegs points if the starter is one of some ranks. Params: ranks, points. */
  starterPays: {
    canPlay: (game, _player, def) => game.starter !== null && (def.effect.ranks as number[]).includes(game.starter.rank),
    onPlay(ctx) {
      const item = augmentItem(ctx.def, Number(ctx.def.effect.points ?? 2), ctx.def.name, [ctx.game.starter!]);
      const result = pegBonus(ctx.game, ctx.player, [{ ...item, by: ctx.player }]);
      return { game: result.state, events: result.events };
    },
  },

  /** A hand worth little scores more. Params: most, the highest score that counts as little; points. */
  poorHand: {
    canPlay: (game, player, def) => game.kept[player].length > 0
      && scoreCardsTotal(game.kept[player], startersFor(game, player), false, game.rules) <= Number(def.effect.most ?? 4),
    modifyScore(def, effect, award) {
      if (award.source !== 'hand' || award.player !== effect.player) return award.items;
      const own = totalOf(award.items.filter((item) => item.kind !== 'augment'));
      return own <= Number(def.effect.most ?? 4) ? [...award.items, augmentItem(def, Number(def.effect.points ?? 2))] : award.items;
    },
  },

  /** The crib scores more for its owner, or less when it is someone else's. Params: whose (mine or theirs), points. */
  cribPoints: {
    canPlay: (game, player, def) => !game.noCrib &&
      (teamOf(game.config, cribOwnerOf(game)) === teamOf(game.config, player)) === (def.effect.whose === 'mine'),
    modifyScore(def, effect, award, config) {
      if (award.source !== 'crib') return award.items;
      const mine = teamOf(config, award.player) === teamOf(config, effect.player);
      if (mine !== (def.effect.whose === 'mine')) return award.items;
      const points = Number(def.effect.points ?? 1);
      if (mine) return [...award.items, augmentItem(def, points)];
      // A crib cannot be worth less than nothing.
      const less = Math.min(points, totalOf(award.items));
      return less > 0 ? [...award.items, augmentItem(def, -less)] : award.items;
    },
  },

  /** Shows the player one random card in an opponent's hand. */
  peek: {
    canPlay: (game, player) => opponentsOf(game, player).some((seat) => game.hands[seat].length > 0),
    onPlay(ctx) {
      const seats = opponentsOf(ctx.game, ctx.player).filter((seat) => ctx.game.hands[seat].length > 0);
      let rng = ctx.game.rng;
      let pick: number;
      [pick, rng] = nextInt(rng, seats.length);
      const of = seats[pick];
      [pick, rng] = nextInt(rng, ctx.game.hands[of].length);
      return { game: { ...ctx.game, rng }, events: [], peek: { of, card: ctx.game.hands[of][pick] } };
    },
  },

  /** Swaps one of the player's cards for a random one from the pack, before they throw. */
  swapForRandom: {
    needsCard: true,
    canPlay: (game, player) => game.phase === 'discard' && discardNeed(game, player) > 0 && game.deck.length > 0,
    onPlay(ctx) {
      if (ctx.card === undefined) throw new Error('Illegal action: choose a card to swap');
      const result = swapForRandom(ctx.game, ctx.player, ctx.card);
      return { game: result.state, events: result.events };
    },
  },

  /** The player keeps every card they are offered next round. */
  keepAllNext: { draft: 'keepAll' },

  /** The cards on offer are swapped for new ones. */
  redrawOffer: { draft: 'redraw' },

  /** A hand holding every suit pays a fixed amount. The starter is not part of it. Params: points. */
  allSuits: {
    modifyScore(def, effect, award) {
      if (award.source !== 'hand' || award.player !== effect.player || !award.cards) return award.items;
      if (!hasAllSuits(award.cards)) return award.items;
      return [...award.items, augmentItem(def, Number(def.effect.points ?? 8), `${def.name}: all four suits`, award.cards)];
    },
  },
};

export function handlerFor(def: AugmentDef): EffectHandler {
  const handler = HANDLERS[def.effect.handler];
  if (!handler) throw new Error(`Augment "${def.id}" names an unknown handler "${def.effect.handler}"`);
  return handler;
}
