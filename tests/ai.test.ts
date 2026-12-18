import { describe, expect, test } from 'vitest';
import { chooseAction, estimatePlays, greedyPlay, rankDiscards } from '../src/ai';
import { parseCards } from '../src/engine/cards';
import { applyAction, createGame, legalPlays, pendingPlayers } from '../src/engine/game';
import { seedRng } from '../src/engine/rng';
import { viewFor } from '../src/engine/view';
import { simulate } from '../sim/simulate';
import { peggingState, playCards } from './helpers';

function dealt(hand: string, dealer: number) {
  const s = createGame();
  s.phase = 'discard';
  s.round = 1;
  s.dealer = dealer;
  s.hands = [parseCards(hand), parseCards('2C 3C 4C 6C 7C 8C')];
  return viewFor(s, 0);
}

const ids = (cards: { id: string }[]) => cards.map((c) => c.id).sort();

describe('discards', () => {
  test('there are 15 ways to throw two from six, ranked best first', () => {
    const options = rankDiscards(dealt('5S 5H 5D JC 2S 9H', 0));
    expect(options).toHaveLength(15);
    for (let i = 1; i < options.length; i++) {
      expect(options[i - 1].value).toBeGreaterThanOrEqual(options[i].value);
    }
  });

  test('keeps three fives and a jack', () => {
    expect(ids(rankDiscards(dealt('5S 5H 5D JC 2S 9H', 1))[0].keep)).toEqual(['5D', '5H', '5S', 'JC']);
  });

  test('keeps a double run', () => {
    expect(ids(rankDiscards(dealt('6S 7H 7D 8C KS 2H', 1))[0].keep)).toEqual(['6S', '7D', '7H', '8C']);
  });

  test('throws a five to its own crib but not to the opponent\'s', () => {
    const hand = '5S 10H 9D 8C 7S KD';
    const own = rankDiscards(dealt(hand, 0))[0];
    const theirs = rankDiscards(dealt(hand, 1))[0];
    expect(own.thrown.some((c) => c.rank === 5)).toBe(true);
    expect(theirs.thrown.some((c) => c.rank === 5)).toBe(false);
  });

  test('the hand value is exact: 5 5 5 J averages over the 46 unseen starters', () => {
    const best = rankDiscards(dealt('5S 5H 5D JC 2S 9H', 1))[0];
    // 14 points in hand; the last five makes 28 or 29, ten cards add 6, and so on.
    expect(best.handEv).toBeGreaterThan(16);
    expect(best.handEv).toBeLessThan(19);
  });
});

describe('pegging choices', () => {
  test('greedy takes the fifteen', () => {
    const s = playCards(peggingState(['7S 3S KS QS', '8H 2H 4H 6H']), [[0, '7S']]).state;
    expect(greedyPlay(viewFor(s, 1)).id).toBe('8H');
  });

  test('hard does not lead a five', () => {
    const s = peggingState(['5S 4S KS QS', '8H 2H 4H 6H'], { dealer: 1 });
    expect(estimatePlays(viewFor(s, 0))[0].card.id).not.toBe('5S');
  });

  test('hard avoids leaving the count at 21', () => {
    // 7 and 4 are down: the count is 11. The king would leave 21, and any ten card
    // then makes 31 for two.
    const s = playCards(peggingState(['7S KS 2D 9C', '4H 8H 8D 3H'], { dealer: 1 }), [[0, '7S'], [1, '4H']]).state;
    const estimates = estimatePlays(viewFor(s, 0));
    const risk = Object.fromEntries(estimates.map((e) => [e.card.id, e.risk]));
    expect(risk['KS']).toBeGreaterThan(risk['2D']);
    expect(risk['KS']).toBeGreaterThan(risk['9C']);
    expect(estimates[0].card.id).not.toBe('KS');
  });

  test('every level always returns a legal action', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      let state = createGame({ seed: 11 });
      let rng = seedRng(3);
      state = applyAction(state, { type: 'cutForDeal' }).state;
      state = applyAction(state, { type: 'deal' }).state;
      for (const player of pendingPlayers(state)) {
        let action;
        [action, rng] = chooseAction(state, player, level, rng);
        state = applyAction(state, action).state;
      }
      state = applyAction(state, { type: 'cut' }).state;
      while (state.phase === 'pegging') {
        if (state.peg.awaitingReset) {
          state = applyAction(state, { type: 'nextSequence' }).state;
          continue;
        }
        const player = state.peg.turn;
        let action;
        [action, rng] = chooseAction(state, player, level, rng);
        if (action.type !== 'play') throw new Error('expected a play');
        expect(legalPlays(state, player).map((c) => c.id)).toContain(action.card);
        state = applyAction(state, action).state;
      }
    }
  });
});

describe('simulation', () => {
  test('medium beats easy, and hard beats medium', () => {
    const easy = simulate({ games: 200, seed: 1, levels: ['medium', 'easy'] }).summary;
    expect(easy.winRate[0]).toBeGreaterThan(0.9);
    const hard = simulate({ games: 600, seed: 1, levels: ['hard', 'medium'] }).summary;
    expect(hard.winRate[0]).toBeGreaterThan(0.5);
  }, 60000);

  test('vanilla cribbage numbers look like cribbage', () => {
    const { summary } = simulate({ games: 400, seed: 1, levels: ['medium', 'medium'] });
    expect(summary.avgRounds).toBeGreaterThan(8);
    expect(summary.avgRounds).toBeLessThan(10);
    // Hands average a little under 8, and the dealer is well ahead each round.
    expect(summary.perRound[0].hand).toBeGreaterThan(7);
    expect(summary.perRound[0].hand).toBeLessThan(8.5);
    expect(summary.dealerPerRound - summary.ponePerRound).toBeGreaterThan(4);
    expect(summary.dealerPerRound - summary.ponePerRound).toBeLessThan(7);
  }, 60000);

  test('the same seed gives the same results', () => {
    const a = simulate({ games: 20, seed: 5, levels: ['hard', 'easy'] });
    const b = simulate({ games: 20, seed: 5, levels: ['hard', 'easy'] });
    expect(b.results).toEqual(a.results);
  });

  test('three- and four-player games run', () => {
    const three = simulate({ games: 30, seed: 1, levels: ['medium', 'hard', 'easy'], players: 3 }).summary;
    expect(three.winRate.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    const four = simulate({ games: 30, seed: 1, levels: ['medium', 'hard', 'medium', 'hard'], players: 4 }).summary;
    expect(four.winRate).toHaveLength(2);
  }, 60000);
});
