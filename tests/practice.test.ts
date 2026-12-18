import { describe, expect, test } from 'vitest';
import { seedRng } from '../src/engine/rng';
import { scoreHandTotal } from '../src/engine/scoring';
import {
  COUNT_BONUS, DISCARD_BONUS, MAX_COUNT_RUN, MAX_DISCARD_RUN, POSSIBLE_SCORES, countPoints, dealCountPuzzle,
  dealDiscardPuzzle, discardPoints, discardScore, gradeDiscard, speedBonus,
} from '../src/practice/practice';

describe('speed count', () => {
  test('every dealt hand has four cards, a separate starter and a total you can answer', () => {
    let rng = seedRng(7);
    const totals = new Set<number>();
    let sum = 0;
    for (let i = 0; i < 400; i++) {
      const [p, next] = dealCountPuzzle(rng);
      rng = next;
      expect(p.hand).toHaveLength(4);
      expect(new Set([...p.hand, p.starter].map((c) => c.id)).size).toBe(5);
      expect(p.breakdown.total).toBe(scoreHandTotal(p.hand, p.starter));
      expect(POSSIBLE_SCORES).toContain(p.breakdown.total);
      totals.add(p.breakdown.total);
      sum += p.breakdown.total;
    }
    // Kept hands score like real ones, and the drill is not the same answer over and over.
    expect(sum / 400).toBeGreaterThan(6.5);
    expect(totals.size).toBeGreaterThan(12);
  });

  test('the same seed deals the same hands', () => {
    expect(dealCountPuzzle(seedRng(3))).toEqual(dealCountPuzzle(seedRng(3)));
    expect(dealCountPuzzle(seedRng(3))[0]).not.toEqual(dealCountPuzzle(seedRng(4))[0]);
  });

  test('the answer grid leaves out the impossible totals', () => {
    expect(POSSIBLE_SCORES).toHaveLength(26);
    for (const n of [19, 25, 26, 27]) expect(POSSIBLE_SCORES).not.toContain(n);
    expect(POSSIBLE_SCORES).toContain(0);
    expect(POSSIBLE_SCORES).toContain(29);
  });

  test('a right answer is worth 100 plus a bonus that runs down; a wrong one nothing', () => {
    expect(countPoints(true, 0)).toBe(150);
    expect(countPoints(true, COUNT_BONUS.fullMs)).toBe(150);
    expect(countPoints(true, COUNT_BONUS.zeroMs)).toBe(100);
    expect(countPoints(true, 999999)).toBe(100);
    expect(countPoints(true, 11500)).toBe(125);
    expect(countPoints(false, 0)).toBe(0);
    expect(MAX_COUNT_RUN).toBe(1500);
  });
});

describe('discard trainer', () => {
  test('a puzzle lists all fifteen throws, best first', () => {
    let rng = seedRng(11);
    let own = 0;
    for (let i = 0; i < 60; i++) {
      const [p, next] = dealDiscardPuzzle(rng);
      rng = next;
      expect(p.hand).toHaveLength(6);
      expect(p.options).toHaveLength(15);
      for (let k = 1; k < 15; k++) expect(p.options[k - 1].value).toBeGreaterThanOrEqual(p.options[k].value);
      for (const o of p.options) {
        expect(o.keep).toHaveLength(4);
        expect(o.thrown).toHaveLength(2);
        // Throwing to your own crib adds its value; to the opponent's, it costs you.
        expect(o.value).toBeCloseTo(o.handEv + (p.ownCrib ? o.cribEv : -o.cribEv), 9);
      }
      if (p.ownCrib) own++;
    }
    expect(own).toBeGreaterThan(15);
    expect(own).toBeLessThan(45);
  });

  test('the best throw grades best, and worse throws lose more and place lower', () => {
    let rng = seedRng(5);
    for (let i = 0; i < 40; i++) {
      const [p, next] = dealDiscardPuzzle(rng);
      rng = next;
      const best = gradeDiscard(p, p.options[0].thrown.map((c) => c.id));
      expect(best).toMatchObject({ grade: 'best', place: 1, loss: 0 });
      let lastLoss = 0;
      let lastPlace = 1;
      for (const option of p.options) {
        // The order of the two cards does not matter.
        const g = gradeDiscard(p, option.thrown.map((c) => c.id).reverse());
        expect(g.chosen).toBe(option);
        expect(g.loss).toBeGreaterThanOrEqual(lastLoss - 1e-9);
        expect(g.place).toBeGreaterThanOrEqual(lastPlace);
        expect(g.place).toBeLessThanOrEqual(15);
        if (g.loss >= 1.5) expect(g.grade).toBe('costly');
        lastLoss = g.loss;
        lastPlace = g.place;
      }
    }
  });

  test('cards that are not a throw from the hand are refused', () => {
    const [p] = dealDiscardPuzzle(seedRng(2));
    expect(() => gradeDiscard(p, [p.hand[0].id])).toThrow(/Not a throw/);
    expect(() => gradeDiscard(p, [p.hand[0].id, 'nope'])).toThrow(/Not a throw/);
  });

  test('points fall by 30 for each point given up, and speed only helps a good throw', () => {
    expect(discardPoints(0, 0)).toBe(150);
    expect(discardPoints(0, DISCARD_BONUS.zeroMs)).toBe(100);
    expect(discardPoints(1, DISCARD_BONUS.zeroMs)).toBe(70);
    expect(discardPoints(1, 0)).toBe(105);
    // Halfway through the clock, half the bonus.
    expect(discardScore(0, (DISCARD_BONUS.fullMs + DISCARD_BONUS.zeroMs) / 2)).toEqual({ throwPoints: 100, speedPoints: 25, total: 125 });
    expect(discardScore(5, 0)).toEqual({ throwPoints: 0, speedPoints: 0, total: 0 });
    expect(discardPoints(5, 0)).toBe(0);
    expect(MAX_DISCARD_RUN).toBe(1500);
  });
});

test('the speed bonus is full, then runs down in a straight line to nothing', () => {
  const w = { max: 40, fullMs: 1000, zeroMs: 5000 };
  expect(speedBonus(0, w)).toBe(40);
  expect(speedBonus(1000, w)).toBe(40);
  expect(speedBonus(3000, w)).toBe(20);
  expect(speedBonus(5000, w)).toBe(0);
  expect(speedBonus(9000, w)).toBe(0);
});
