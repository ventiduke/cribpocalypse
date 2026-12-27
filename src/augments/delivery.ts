// Delivery: how players get augments. Every model implements the same
// interface, so experiments can swap one for another by config.

import { GameEvent, seatsFromDealer } from '../engine/game';
import { shuffle } from '../engine/rng';
import { augmentDef, isHouseRule } from './registry';
import { AugmentState, DeliveryModel, HeldAugment, Match, MatchEvent } from './types';

/** Puts a used augment where its owner's deck, or the shared one, can draw it again. */
export function discardAugment(aug: AugmentState, player: number, id: string): void {
  if (aug.config.delivery === 'sharedDeck') aug.discard.push(id);
  else if (player >= 0) aug.discards[player].push(id);
}

export interface DeliveryModule {
  /** Builds the starting decks or pools. */
  setup(aug: AugmentState, players: number): void;
  /** Grants cards in response to game events. */
  onEvent(event: GameEvent, match: Match, out: MatchEvent[]): void;
  /** Gives the player their next augment, if there is one. */
  draw(match: Match, player: number, reason: 'round' | 'zeroHand', out: MatchEvent[]): void;
}

/**
 * The baseline: one shared pile. Each player draws at the start of a round,
 * and a hand that scores nothing earns an extra draw.
 */
const sharedDeck: DeliveryModule = {
  setup(aug) {
    const copies = (id: string) => (isHouseRule(augmentDef(id)) ? aug.config.ruleCopies : aug.config.copies);
    const cards = aug.config.pool.flatMap((id) => new Array<string>(copies(id)).fill(id));
    [aug.deck, aug.rng] = shuffle(cards, aug.rng);
    aug.discard = [];
  },

  onEvent(event, match, out) {
    const { config } = match.aug;
    if (event.type === 'dealt') {
      for (let i = 0; i < config.drawPerRound; i++) {
        for (const seat of seatsFromDealer(match.game)) this.draw(match, seat, 'round', out);
      }
    }
    if (event.type === 'counted' && event.what === 'hand' && event.natural === 0 && config.bonusOnZeroHand) {
      this.draw(match, event.player, 'zeroHand', out);
    }
  },

  draw(match, player, reason, out) {
    const aug = match.aug;
    if (aug.deck.length === 0) {
      // Reshuffle the played cards into a new pile.
      [aug.deck, aug.rng] = shuffle(aug.discard, aug.rng);
      aug.discard = [];
    }
    const id = aug.deck.shift();
    if (!id) return;
    const uid = aug.nextUid++;
    aug.hands[player].push({ uid, id });
    out.push({ type: 'augmentDrawn', player, uid, id, reason });
  },
};

/** The next card of a player's own deck. A House Rule already in force is no use, so it is passed over. */
function takeOwn(aug: AugmentState, player: number): HeldAugment | null {
  for (let left = aug.decks[player].length + aug.discards[player].length; left > 0; left--) {
    if (aug.decks[player].length === 0) {
      [aug.decks[player], aug.rng] = shuffle(aug.discards[player], aug.rng);
      aug.discards[player] = [];
    }
    const id = aug.decks[player].shift()!;
    if (!aug.rules.some((rule) => rule.id === id)) return { uid: aug.nextUid++, id };
    aug.discards[player].push(id);
  }
  return null;
}

/** Lays out new cards for a player to choose from, putting any that were there on their discards. */
export function offerCards(aug: AugmentState, player: number, out: MatchEvent[]): void {
  aug.discards[player].push(...aug.offers[player].map((held) => held.id));
  aug.offers[player] = [];
  while (aug.offers[player].length < aug.config.offerSize) {
    const held = takeOwn(aug, player);
    if (!held) break;
    aug.offers[player].push(held);
  }
  out.push({ type: 'augmentsOffered', player, count: aug.offers[player].length });
}

/** Moves cards on offer into the player's hand, and the others to their discards. */
export function keepOffered(aug: AugmentState, player: number, uids: readonly number[], out: MatchEvent[]): void {
  for (const held of aug.offers[player]) {
    if (uids.includes(held.uid)) {
      aug.hands[player].push(held);
      out.push({ type: 'augmentDrawn', player, uid: held.uid, id: held.id, reason: 'round' });
    } else {
      aug.discards[player].push(held.id);
    }
  }
  aug.offers[player] = [];
}

/**
 * Each player brings a deck of their own. At the start of a round they are
 * offered three cards from it and keep one; a hand that scores nothing earns
 * the next card outright.
 */
const ownDecks: DeliveryModule = {
  setup(aug, players) {
    if (aug.config.decks.length !== players) throw new Error(`${players} players need ${players} decks`);
    aug.config.decks.forEach((deck, seat) => {
      [aug.decks[seat], aug.rng] = shuffle(deck, aug.rng);
    });
  },

  onEvent(event, match, out) {
    const { aug } = match;
    if (event.type === 'dealt') {
      for (const seat of seatsFromDealer(match.game)) {
        offerCards(aug, seat, out);
        if (aug.keepAll[seat]) {
          aug.keepAll[seat] = false;
          keepOffered(aug, seat, aug.offers[seat].map((held) => held.uid), out);
        }
      }
    }
    if (event.type === 'counted' && event.what === 'hand' && event.natural === 0 && aug.config.bonusOnZeroHand) {
      this.draw(match, event.player, 'zeroHand', out);
    }
  },

  draw(match, player, reason, out) {
    const held = takeOwn(match.aug, player);
    if (!held) return;
    match.aug.hands[player].push(held);
    out.push({ type: 'augmentDrawn', player, uid: held.uid, id: held.id, reason });
  },
};

export const DELIVERY: Record<DeliveryModel, DeliveryModule> = { sharedDeck, ownDecks };
