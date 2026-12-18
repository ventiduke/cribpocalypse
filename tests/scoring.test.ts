import { describe, expect, test } from 'vitest';
import { Card, cardValue, fullDeck, parseCard, parseCards } from '../src/engine/cards';
import { seedRng, shuffle } from '../src/engine/rng';
import { itemText, scoreCards, scoreCardsTotal, scoreHand, scoreHandTotal } from '../src/engine/scoring';

function score(hand: string, starter: string, isCrib = false) {
  return scoreHand(parseCards(hand), parseCard(starter), isCrib);
}

function kinds(hand: string, starter: string, isCrib = false) {
  const out: Record<string, number> = {};
  for (const item of score(hand, starter, isCrib).items) {
    out[item.kind] = (out[item.kind] ?? 0) + item.points;
  }
  return out;
}

describe('hand scoring: known hands', () => {
  // [name, hand, starter, isCrib, total]
  const cases: [string, string, string, boolean, number][] = [
    ['the 29 hand', '5H 5D 5C JS', '5S', false, 29],
    ['28: four fives and a ten card, no nobs', '5H 5D 5C 5S', 'KD', false, 28],
    ['zero hand', '2S 4H 6D 8C', 'KS', false, 0],
    ['zero hand with a ten and a king', '2H 6S 8D 10C', 'KH', false, 0],
    ['single fifteen', '7S 8H 2D KC', 'QS', false, 2],
    ['simple pair', '2S 2H 6D 10C', 'QS', false, 2],
    ['pair royal', '9S 9H 9D KC', '2S', false, 6],
    ['double pair royal', '9S 9H 9D 9C', 'KS', false, 12],
    ['run of three with two fifteens', '2S 3H 4D 9C', 'KS', false, 3 + 4],
    ['run of four with two fifteens', 'AS 2H 3D 4C', 'KS', false, 4 + 4],
    ['run of three alone', '9S 10H JD 2C', '7S', false, 3],
    ['run of five', 'AS 2H 3D 4C', '5S', false, 5 + 2],
    ['double run of three', '3S 3H 4D 5C', 'KS', false, 8 + 4],
    ['double run of four', '2S 3H 4D 4C', '5S', false, 10 + 2],
    ['triple run', '3S 3H 3D 4C', '5S', false, 15 + 6],
    ['double double run', '3S 3H 4D 4C', '5S', false, 16 + 4],
    ['24: 4 4 5 5 6', '4S 4H 5D 5C', '6S', false, 24],
    ['24: 7 7 8 8 9', '7S 7H 8D 8C', '9S', false, 24],
    ['four-card flush in hand', '2H 4H 6H 8H', 'KS', false, 4],
    ['five-card flush in hand', '2H 4H 6H 8H', 'KH', false, 5],
    ['four-card flush in crib scores nothing', '2H 4H 6H 8H', 'KS', true, 0],
    ['five-card flush in crib', '2H 4H 6H 8H', 'KH', true, 5],
    ['three hand cards and the starter are not a flush', '2H 4H 6H 8S', 'KH', false, 0],
    ['nobs', 'JH 2S 4D 8C', '6H', false, 1],
    ['jack of the wrong suit is not nobs', 'JS 2S 4D 8C', '6H', false, 0],
    ['a jack as starter is not nobs', '2S 4D 6C 8H', 'JH', false, 0],
    ['fifteens from three and four cards', 'AS 2H 3D 9C', 'KS', false, 4 + 3],
    ['fifteen from all five cards', 'AS 2H 3D 4C', '5S', false, 7],
    ['20: three sixes and a nine pair', '6S 6H 6D 9C', '9S', false, 20],
    ['J J 5 5 with a five cut and nobs', 'JS JH 5D 5C', '5S', false, 14 + 8 + 1],
  ];

  test.each(cases)('%s', (_name, hand, starter, isCrib, total) => {
    expect(score(hand, starter, isCrib).total).toBe(total);
  });
});

describe('hand scoring: itemized breakdown', () => {
  test('the 29 hand is eight fifteens, a double pair royal and nobs', () => {
    expect(kinds('5H 5D 5C JS', '5S')).toEqual({ fifteen: 16, pair: 12, nobs: 1 });
    const { items } = score('5H 5D 5C JS', '5S');
    expect(items.filter((i) => i.kind === 'fifteen')).toHaveLength(8);
    expect(items.find((i) => i.kind === 'nobs')!.cards.map((c) => c.id)).toEqual(['JS']);
  });

  test('a run with a paired card is called once, pair included', () => {
    const texts = (hand: string, starter: string) =>
      score(hand, starter).items.filter((i) => i.kind === 'run' || i.kind === 'pair').map(itemText);
    expect(texts('3S 3H 4D 5C', 'KS')).toEqual(['Double run for 8']);
    expect(texts('2S 3H 4D 4C', '5S')).toEqual(['Double run of 4 for 10']);
    expect(texts('3S 3H 3D 4C', '5S')).toEqual(['Triple run for 15']);
    expect(texts('3S 3H 4D 4C', '5S')).toEqual(['Double double run for 16']);
    expect(score('3S 3H 4D 5C', 'KS').items.find((i) => i.kind === 'run')!.cards.map((c) => c.id))
      .toEqual(['3S', '3H', '4D', '5C']);
  });

  test('a pair outside the run is still counted on its own', () => {
    const texts = score('9S 10H JD 2C', '2S').items.map(itemText);
    expect(texts).toEqual(['Pair of twos for 2', 'Run of 3 for 3']);
  });

  test('pairs are grouped by rank and labelled', () => {
    const { items } = score('9S 9H 9D KC', 'KS');
    const pairItems = items.filter((i) => i.kind === 'pair');
    expect(pairItems.map((p) => [p.label, p.points])).toEqual([
      ['Three of a kind', 6],
      ['Pair of kings', 2],
    ]);
    expect(score('9S 9H 9D 9C', 'KS').items.map(itemText)).toEqual(['Four of a kind for 12']);
  });

  test('items are counted in spoken order', () => {
    const order = score('4H 5H 6H JH', '6S').items.map((i) => i.kind);
    const rank = { fifteen: 0, pair: 1, run: 2, flush: 3, nobs: 4 } as Record<string, number>;
    const sorted = [...order].sort((a, b) => rank[a] - rank[b]);
    expect(order).toEqual(sorted);
  });

  test('the total always equals the sum of the items', () => {
    const b = score('7S 7H 8D 8C', '9S');
    expect(b.total).toBe(b.items.reduce((s, i) => s + i.points, 0));
  });
});

// A second scorer, written a different way: it works on rank counts rather
// than on subsets of cards. The two must agree on every hand.
function bruteForceTotal(hand: Card[], starter: Card, isCrib: boolean): number {
  const all = [...hand, starter];
  let total = 0;

  // Fifteens: walk all 32 bitmasks.
  for (let mask = 1; mask < 32; mask++) {
    let sum = 0;
    for (let i = 0; i < 5; i++) if (mask & (1 << i)) sum += cardValue(all[i]);
    if (sum === 15) total += 2;
  }

  // Pairs: each unordered pair of equal ranks.
  for (let i = 0; i < 5; i++) {
    for (let j = i + 1; j < 5; j++) if (all[i].rank === all[j].rank) total += 2;
  }

  // Runs: the longest stretch of consecutive ranks, times the product of counts.
  const count = new Array(15).fill(0);
  for (const c of all) count[c.rank]++;
  let best = 0;
  let bestScore = 0;
  for (let start = 1; start <= 13; start++) {
    let len = 0;
    let ways = 1;
    while (start + len <= 13 && count[start + len] > 0) {
      ways *= count[start + len];
      len++;
    }
    if (len >= 3 && len > best) {
      best = len;
      bestScore = len * ways;
    }
  }
  total += bestScore;

  // Flush.
  const handFlush = hand.every((c) => c.suit === hand[0].suit);
  if (handFlush && starter.suit === hand[0].suit) total += 5;
  else if (handFlush && !isCrib) total += 4;

  // Nobs.
  if (hand.some((c) => c.rank === 11 && c.suit === starter.suit)) total += 1;
  return total;
}

describe('hand scoring: agreement with a second scorer', () => {
  test('20,000 random hands and cribs', () => {
    let rng = seedRng(2026);
    const seen = new Set<number>();
    for (let i = 0; i < 10000; i++) {
      let deck: Card[];
      [deck, rng] = shuffle(fullDeck(), rng);
      const hand = deck.slice(0, 4);
      const starter = deck[4];
      for (const isCrib of [false, true]) {
        const total = scoreHand(hand, starter, isCrib).total;
        expect(total, `${hand.map((c) => c.id).join(' ')} + ${starter.id}`).toBe(
          bruteForceTotal(hand, starter, isCrib),
        );
        expect(scoreHandTotal(hand, starter, isCrib)).toBe(total);
        seen.add(total);
      }
    }
    // 19, 25, 26 and 27 cannot be scored in cribbage.
    for (const impossible of [19, 25, 26, 27]) expect(seen.has(impossible)).toBe(false);
    expect(Math.max(...seen)).toBeLessThanOrEqual(29);
  });
});

describe('hand scoring: other hand shapes', () => {
  const cards = (hand: string, starters: string, isCrib = false) =>
    scoreCards(parseCards(hand), starters ? parseCards(starters) : [], isCrib);

  test('five cards with no starter', () => {
    expect(cards('4S 5H 6D 6C JS', '').total).toBe(8 + 4 + 2);
    // No starter, so no nobs; a flush needs all five.
    expect(cards('2H 4H 6H 8H JH', '').items.map(itemText)).toEqual(['Flush for 5']);
    expect(cards('2H 4H 6H 8H JS', '').total).toBe(0);
  });

  test('two starters: both count for everything', () => {
    // Two separate runs of three.
    expect(cards('AS 2H 3D 9C', '10S JH').items.filter((i) => i.kind === 'run').map(itemText))
      .toEqual(['Run of 3 for 3', 'Run of 3 for 3']);
    expect(cards('2H 4H 6H 8H', 'KH QH').items.find((i) => i.kind === 'flush')!.points).toBe(6);
    expect(cards('2H 4H 6H 8H', 'KS QH').items.find((i) => i.kind === 'flush')!.points).toBe(5);
    expect(cards('2H 4H 6H 8H', 'KS QS', true).items.filter((i) => i.kind === 'flush')).toEqual([]);
    expect(cards('JH JS 2D 8C', '6H 7S').items.filter((i) => i.kind === 'nobs')).toHaveLength(2);
    expect(cards('3S 3H 3D 4C', '5S 5H').items.find((i) => i.kind === 'run')!.label).toBe('Double triple run');
  });

  test('the fast total agrees on every shape', () => {
    let rng = seedRng(77);
    for (let i = 0; i < 4000; i++) {
      let deck: Card[];
      [deck, rng] = shuffle(fullDeck(), rng);
      for (const [h, s] of [[4, 1], [5, 0], [4, 2], [5, 1], [5, 2]]) {
        const hand = deck.slice(0, h);
        const starters = deck.slice(h, h + s);
        for (const isCrib of [false, true]) {
          expect(scoreCardsTotal(hand, starters, isCrib)).toBe(scoreCards(hand, starters, isCrib).total);
        }
      }
    }
  });
});
