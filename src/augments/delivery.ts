// Delivery: how players get augments. Every model implements the same
// interface, so experiments can swap one for another by config.

import { GameEvent, seatsFromDealer } from '../engine/game';
import { shuffle } from '../engine/rng';
import { augmentDef, isHouseRule } from './registry';
import { AugmentState, DeliveryModel, Match, MatchEvent } from './types';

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

export const DELIVERY: Record<DeliveryModel, DeliveryModule> = { sharedDeck };
