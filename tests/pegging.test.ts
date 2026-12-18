import { describe, expect, test } from 'vitest';
import { parseCard, parseCards } from '../src/engine/cards';
import { scorePegPlay } from '../src/engine/pegging';

function peg(sequence: string, card: string) {
  const items = scorePegPlay(sequence ? parseCards(sequence) : [], parseCard(card));
  return items.map((i) => `${i.kind}:${i.points}`).join(' ');
}

describe('pegging: scoring a single play', () => {
  // [name, cards already played, card played, expected items]
  const cases: [string, string, string, string][] = [
    ['first card scores nothing', '', '7S', ''],
    ['fifteen with two cards', '7S', '8H', 'fifteen:2'],
    ['fifteen with three cards', '4S 5H', '6D', 'fifteen:2 run:3'],
    ['thirty-one', 'KS QH 9D', '2C', 'thirtyOne:2'],
    ['pair', '7S', '7H', 'pair:2'],
    ['pair royal', '7S 7H', '7D', 'pair:6'],
    ['double pair royal', '7S 7H 7D', '7C', 'pair:12'],
    ['a pair needs the cards to be adjacent', '7S 8H', '7D', ''],
    ['different ten cards are not a pair', 'KS', 'QH', ''],
    ['run of three in order', '3S 4H', '5D', 'run:3'],
    ['run of three out of order', '5S 3H', '4D', 'run:3'],
    ['run of four out of order', '6S 4H 5D', '3C', 'run:4'],
    ['run of five', '2S 4H 3D 6C', '5S', 'run:5'],
    ['run of seven', 'AS 2H 3D 4C 5S 6H', '7D', 'run:7'],
    ['an earlier card can be left out of the run', '9S 2H 3D', '4C', 'run:3'],
    ['a duplicate inside the tail breaks the run', '4S 5H 5D', '6C', ''],
    ['a card between breaks the run', '4S 5H KD', '6C', ''],
    ['the run can restart after it was broken', '2S 3H 4D AS', '2D', 'run:4'],
    ['fifteen and a pair together', '5S 5H', '5D', 'fifteen:2 pair:6'],
    ['thirty-one and a pair together', 'KS 5H 8D', '8C', 'thirtyOne:2 pair:2'],
    ['fifteen and a run together', '6S 4H', '5D', 'fifteen:2 run:3'],
  ];

  test.each(cases)('%s', (_name, sequence, card, expected) => {
    expect(peg(sequence, card)).toBe(expected);
  });

  test('run items name the cards in the run', () => {
    const items = scorePegPlay(parseCards('9S 2H 3D'), parseCard('4C'));
    expect(items[0].cards.map((c) => c.id)).toEqual(['2H', '3D', '4C']);
  });
});
