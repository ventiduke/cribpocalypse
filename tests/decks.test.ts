import { afterEach, describe, expect, test, vi } from 'vitest';
import { chooseMatchAction } from '../src/ai';
import {
  ALL_AUGMENT_IDS, AUGMENTS, DECK_HOUSE_RULES, DECK_SIZE, HOUSE_DECKS, Match, MatchAction, MatchEvent, QUICK_IDS,
  STARTER_DECK, applyMatchAction, canAdd, copiesAllowed, countOf, createMatch, deckReady, decodeDeck, dropNeed,
  encodeDeck, fillDeck, houseDeck, isBase, isHouseRule, nextMatchAuto, offerFor, pendingInMatch, playableAugments,
} from '../src/augments';
import { parseCard, parseCards } from '../src/engine/cards';
import { GameEvent, GameState } from '../src/engine/game';
import { seedRng } from '../src/engine/rng';
import { itemText } from '../src/engine/scoring';
import { loadDecks, playDeck, saveDecks } from '../src/ui/storage';
import { simulate } from '../sim/simulate';
import { peggingState } from './helpers';

const decks = [STARTER_DECK.cards, HOUSE_DECKS[0].cards];

/** A match with own decks, after the first deal. Seat 0 may be given cards to hold. */
function dealt(held: string[] = [], own = decks): Match {
  const m = createMatch({ seed: 5 }, { delivery: 'ownDecks', decks: own });
  m.game.phase = 'deal';
  m.aug.hands[0] = held.map((id, i) => ({ uid: 900 + i, id }));
  return applyMatchAction(m, { type: 'deal' }).match;
}

/** A match in some later position, with seat 0 holding `held`. */
function at(game: GameState, held: string[]): Match {
  const m = createMatch({}, { delivery: 'ownDecks', decks });
  m.aug.hands[0] = held.map((id, i) => ({ uid: 900 + i, id }));
  return { game, aug: m.aug };
}

function apply(m: Match, actions: MatchAction[]) {
  const events: MatchEvent[] = [];
  for (const action of actions) {
    const step = applyMatchAction(m, action);
    m = step.match;
    events.push(...step.events);
  }
  return { match: m, events };
}
const play = (uid = 900, card?: string): MatchAction => ({ type: 'augment', player: 0, uid, ...(card ? { card } : {}) });
const items = (events: MatchEvent[]) =>
  events.filter((e): e is Extract<GameEvent, { type: 'score' }> => e.type === 'score').flatMap((e) => e.items.map(itemText));
/** Every card of seat's deck, wherever it is now. */
const whereabouts = (m: Match, seat: number) => [
  ...m.aug.decks[seat], ...m.aug.discards[seat], ...m.aug.offers[seat].map((h) => h.id), ...m.aug.hands[seat].map((h) => h.id),
  ...m.aug.rules.filter((r) => r.player === seat).map((r) => r.id),
].sort();

const ALL = new Set(ALL_AUGMENT_IDS);

describe('building a deck', () => {
  test('the decks that come with the game are proper ones', () => {
    for (const deck of [STARTER_DECK, ...HOUSE_DECKS]) expect(deckReady(deck.cards), deck.name).toBe(true);
    expect(DECK_SIZE).toBe(30);
    // A new player has simple cards, a few others, and one House Rule.
    expect(STARTER_DECK.cards.filter((id) => isBase(AUGMENTS[id])).length).toBeGreaterThanOrEqual(20);
    expect(STARTER_DECK.cards.filter((id) => isHouseRule(AUGMENTS[id]))).toHaveLength(1);
    for (const level of ['easy', 'medium', 'hard']) expect(deckReady(houseDeck(level, 7).cards)).toBe(true);
  });

  test('there is a limit to copies of a card, by how rare it is, and to House Rules', () => {
    expect(copiesAllowed(AUGMENTS['small-change'])).toBe(3);
    expect(copiesAllowed(AUGMENTS['sticky-fingers'])).toBe(2);
    expect(copiesAllowed(AUGMENTS.captain)).toBe(1);
    expect(canAdd(['captain'], 'captain')).toBe(false);
    const rules = ALL_AUGMENT_IDS.filter((id) => isHouseRule(AUGMENTS[id]));
    expect(canAdd(rules.slice(0, DECK_HOUSE_RULES), rules[DECK_HOUSE_RULES])).toBe(false);
    expect(canAdd(STARTER_DECK.cards, 'captain')).toBe(false);
    expect(deckReady(STARTER_DECK.cards.slice(1))).toBe(false);
    expect(deckReady([...STARTER_DECK.cards.slice(1), 'no-such-card'])).toBe(false);
  });

  test('a deck can be filled up, keeping what is in it', () => {
    for (let seed = 0; seed < 50; seed++) {
      const full = fillDeck(['captain', 'recut', 'recut'], seed);
      expect(deckReady(full)).toBe(true);
      expect(countOf(full, 'captain')).toBe(1);
      expect(countOf(full, 'recut')).toBeGreaterThanOrEqual(2);
    }
  });

  test('a deck survives the trip to another phone, and anything else is refused', () => {
    for (let seed = 0; seed < 20; seed++) {
      const deck = fillDeck([], seed);
      expect(encodeDeck(deck).length).toBeLessThanOrEqual(100);
      expect(decodeDeck(encodeDeck(deck))!.sort()).toEqual([...deck].sort());
    }
    for (const bad of ['', 'zz1', '001', 'hello', encodeDeck(STARTER_DECK.cards.slice(1))]) expect(decodeDeck(bad), bad).toBeNull();
  });

  test('a quick game keeps to the cards it always had', () => {
    expect(QUICK_IDS).toHaveLength(19);
    expect(QUICK_IDS.some((id) => isBase(AUGMENTS[id]))).toBe(false);
  });
});

describe('saved decks', () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  };
  test('a new player has the first deck; an unfinished one is not played with', () => {
    store();
    expect(loadDecks().decks[0]).toEqual(STARTER_DECK.cards);
    saveDecks({ active: 1, decks: [HOUSE_DECKS[0].cards, ['captain'], HOUSE_DECKS[1].cards] });
    expect(loadDecks().decks[1]).toEqual(['captain']);
    expect(playDeck(ALL)).toEqual(STARTER_DECK.cards);
    saveDecks({ active: 2, decks: loadDecks().decks });
    expect(playDeck(ALL)).toEqual(HOUSE_DECKS[1].cards);
  });
  test('cards that have gone, or are over the limit, drop out', () => {
    store();
    saveDecks({ active: 0, decks: [['captain', 'captain', 'gone', 'recut']] });
    expect(loadDecks()).toEqual({ active: 0, decks: [['captain', 'recut'], [], [], HOUSE_DECKS[1].cards] });
  });
});

describe('three cards, keep one', () => {
  test('each player chooses before anything else, and the others are discarded', () => {
    const m = dealt();
    const offer = offerFor(m, 0);
    expect(offer).toHaveLength(3);
    expect(() => apply(m, [{ type: 'discard', player: 0, cards: m.game.hands[0].slice(0, 2).map((c) => c.id) }])).toThrow(/choose/);
    expect(() => apply(m, [{ type: 'choose', player: 0, uid: offerFor(m, 1)[0].uid }])).toThrow(/offer/);
    const { match: after } = apply(m, [{ type: 'choose', player: 0, uid: offer[1].uid }]);
    expect(after.aug.hands[0]).toEqual([offer[1]]);
    expect(after.aug.discards[0].sort()).toEqual([offer[0].id, offer[2].id].sort());
    expect(offerFor(after, 0)).toEqual([]);
    expect(whereabouts(after, 0)).toEqual([...decks[0]].sort());
  });

  test('a fourth card means dropping one, once the choice is made', () => {
    const m = dealt(['recut', 'captain', 'mitosis']);
    expect(dropNeed(m, 0)).toBe(0);
    const after = apply(m, [{ type: 'choose', player: 0, uid: offerFor(m, 0)[0].uid }]).match;
    expect(dropNeed(after, 0)).toBe(1);
  });

  test('Keen Interest keeps all three next round, once', () => {
    let m = dealt(['keen-interest', 'keen-interest']);
    m = apply(m, [{ type: 'choose', player: 0, uid: offerFor(m, 0)[0].uid }, play()]).match;
    // A second copy has nothing to add.
    expect(playableAugments(m, 0).map((h) => h.id)).not.toContain('keen-interest');
    m = apply({ ...m, game: { ...m.game, phase: 'deal' } }, [{ type: 'deal' }]).match;
    expect(offerFor(m, 0)).toEqual([]);
    expect(m.aug.hands[0]).toHaveLength(5);
    expect(dropNeed(m, 0)).toBe(2);
    expect(offerFor(m, 1)).toHaveLength(3);
    expect(m.aug.keepAll).toEqual([false, false]);
  });

  test('The Burner swaps the three on offer, and can be played at no other time', () => {
    const m = dealt(['the-burner']);
    const before = offerFor(m, 0).map((h) => h.uid);
    const after = apply(m, [play()]).match;
    expect(offerFor(after, 0)).toHaveLength(3);
    expect(offerFor(after, 0).some((h) => before.includes(h.uid))).toBe(false);
    expect(after.aug.discards[0]).toHaveLength(4);
    const chosen = apply(m, [{ type: 'choose', player: 0, uid: before[0] }]).match;
    expect(playableAugments(chosen, 0).map((h) => h.id)).not.toContain('the-burner');
  });

  test('an empty deck is made up again from its discards, and a House Rule in force is passed over', () => {
    const m = createMatch({ seed: 5 }, { delivery: 'ownDecks', decks });
    m.game.phase = 'deal';
    m.aug.decks[0] = ['her-ears'];
    m.aug.discards[0] = ['recut', 'mitosis', 'twinsies'];
    m.aug.rules = [{ uid: 1, id: 'her-ears', player: 1 }];
    const after = applyMatchAction(m, { type: 'deal' }).match;
    expect(offerFor(after, 0).map((h) => h.id).sort()).toEqual(['mitosis', 'recut', 'twinsies']);
    expect([...after.aug.decks[0], ...after.aug.discards[0]]).toEqual(['her-ears']);
  });

  test('no card is lost or made over a whole game', () => {
    let m = createMatch({ seed: 21 }, { delivery: 'ownDecks', decks });
    let rng = seedRng(3);
    for (let i = 0; i < 5000 && m.game.phase !== 'gameOver'; i++) {
      const step = applyMatchAction(m, (() => {
        const auto = nextMatchAuto(m);
        if (auto) return auto;
        const [action, next] = chooseMatchAction(m, pendingInMatch(m)[0], 'medium', rng);
        rng = next;
        return action;
      })());
      m = step.match;
      for (const seat of [0, 1]) expect(whereabouts(m, seat)).toEqual([...decks[seat]].sort());
    }
    expect(m.game.phase).toBe('gameOver');
  });
});

describe('base cards', () => {
  const pegging = (held: string[], hands: string[], count = 0) => {
    const m = at(peggingState(hands, { dealer: 1, starter: 'KD' }), held);
    m.game.peg.played = [{ player: 1, card: parseCard('7C'), seq: 0 }];
    m.game.peg.count = count || 7;
    return m;
  };

  test('Small Change pegs a point', () => {
    const r = apply(pegging(['small-change'], ['8S 2H', '9C 9D']), [play()]);
    expect(items(r.events)).toEqual(['Small Change for 1']);
    expect(r.match.game.scores).toEqual([1, 0]);
  });

  test('Lucky Fifteen pays on the next fifteen, only once, and only its player', () => {
    let m = apply(pegging(['lucky-fifteen'], ['8S 2H 5H', '9C 9D']), [play()]).match;
    const r = apply(m, [{ type: 'play', player: 0, card: '8S' }]);
    expect(items(r.events)).toEqual(['Fifteen for 2', 'Lucky Fifteen for 2']);
    expect(r.match.aug.active).toEqual([]);
    // A play that makes something else leaves it waiting.
    m = apply(pegging(['lucky-fifteen'], ['2H 8S', '9C 9D']), [play(), { type: 'play', player: 0, card: '2H' }]).match;
    expect(m.aug.active).toHaveLength(1);
  });

  test('Matching Socks and Stepping Stones pay on a pair and a run', () => {
    expect(items(apply(pegging(['matching-socks'], ['7S 2H', '9C 9D']), [play(), { type: 'play', player: 0, card: '7S' }]).events))
      .toEqual(['Pair of sevens for 2', 'Matching Socks for 2']);
    const m = pegging(['stepping-stones'], ['9S 2H', '9C 9D'], 15);
    m.game.peg.played.push({ player: 1, card: parseCard('8C'), seq: 0 });
    expect(items(apply(m, [play(), { type: 'play', player: 0, card: '9S' }]).events)).toEqual(['Run of 3 for 3', 'Stepping Stones for 3']);
    // A longer run is doubled too.
    const longer = pegging(['stepping-stones'], ['10S 2H', '9C 9D'], 24);
    longer.game.peg.played.push(...['7D', '8C', '9H'].map((c) => ({ player: 1, card: parseCard(c), seq: 0 })));
    longer.game.peg.count = 21;
    expect(items(apply(longer, [play(), { type: 'play', player: 0, card: '10S' }]).events)).toContain('Stepping Stones for 4');
  });

  test('Face Value and Low Ball wait for the right starter', () => {
    const cut = (starter: string) => at(peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1, starter }), ['face-value', 'low-ball']);
    expect(playableAugments(cut('KD'), 0).map((h) => h.id)).toEqual(['face-value']);
    expect(playableAugments(cut('3D'), 0).map((h) => h.id)).toEqual(['low-ball']);
    expect(playableAugments(cut('9D'), 0)).toEqual([]);
    expect(items(apply(cut('KD'), [play()]).events)).toEqual(['Face Value for 3']);
  });

  test('Rainy Day helps a poor hand and is not offered on a good one', () => {
    const cut = (hand: string) => at(peggingState([hand, '5H 5D 5C JS'], { dealer: 1, starter: 'KD' }), ['rainy-day']);
    expect(playableAugments(cut('5S 5H JD QC'), 0)).toEqual([]);
    const m = apply(cut('2S 4H 6D 8C'), [play()]).match;
    m.game.phase = 'count';
    m.game.countIndex = 0;
    expect(items(applyMatchAction(m, { type: 'count' }).events)).toContain('Rainy Day for 3');
  });

  test('Crib Note is for your own crib, Bad Neighbour for theirs, which never goes below nothing', () => {
    const count = (dealer: number, id: string, crib: string) => {
      const game = peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer, starter: 'KD' });
      const m = apply(at(game, [id]), [play()]).match;
      m.game.crib = parseCards(crib);
      m.game.phase = 'count';
      m.game.countIndex = 2;
      return applyMatchAction(m, { type: 'count' }).match.game.scores;
    };
    expect(count(0, 'crib-note', 'KS 2H 4C 9D')).toEqual([6, 0]);
    expect(count(1, 'bad-neighbour', 'KS KH 4C 9D')).toEqual([0, 4]);
    expect(count(1, 'bad-neighbour', 'AS 2H 6C 9D')).toEqual([0, 0]);
    const theirs = at(peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1 }), ['crib-note', 'bad-neighbour']);
    expect(playableAugments(theirs, 0).map((h) => h.id)).toEqual(['bad-neighbour']);
  });

  test('Sneak Peek shows a card that is really there, until the next deal', () => {
    const r = apply(pegging(['sneak-peek'], ['8S 2H', '9C 9D']), [play()]);
    const [peek] = r.match.aug.peeks;
    expect(peek).toMatchObject({ player: 0, of: 1 });
    expect(['9C', '9D']).toContain(peek.card);
    expect(apply({ ...r.match, game: { ...r.match.game, phase: 'deal' } }, [{ type: 'deal' }]).match.aug.peeks).toEqual([]);
  });

  test('Second Thoughts swaps the chosen card for a random one from the deck', () => {
    let m = dealt(['second-thoughts']);
    m = apply(m, [{ type: 'choose', player: 0, uid: offerFor(m, 0)[0].uid }]).match;
    const [out] = m.game.hands[0];
    expect(() => apply(m, [play()])).toThrow(/choose a card/);
    expect(() => apply(m, [play(900, 'ZZ')])).toThrow(/not in hand/);
    const after = apply(m, [play(900, out.id)]).match;
    const got = after.game.hands[0].find((c) => !m.game.hands[0].some((had) => had.id === c.id))!;
    expect(m.game.deck).toContainEqual(got);
    expect(after.game.deck).not.toContainEqual(got);
    expect(after.game.hands[0].map((c) => c.id)).not.toContain(out.id);
    expect(after.game.deck.at(-1)).toEqual(out);
    expect(after.game.deck).toHaveLength(m.game.deck.length);
    // Not always the top one.
    const places = Array.from({ length: 12 }, (_, n) => {
      const r = apply({ ...m, game: { ...m.game, rng: seedRng(n) } }, [play(900, out.id)]).match;
      return m.game.deck.findIndex((c) => !r.game.deck.some((left) => left.id === c.id));
    });
    expect(new Set(places).size).toBeGreaterThan(3);
  });
});

describe('deck games against the computer', () => {
  const winRate = (a: string[], b: string[], games = 120) =>
    simulate({ games, seed: 1, levels: ['medium', 'medium'], decks: () => [a, b] }).summary.winRate[0];

  test('every level finishes a game', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const { results } = simulate({ games: 10, seed: 2, levels: [level, level], decks: (seed) => [fillDeck([], seed), fillDeck([], seed + 500)] });
      expect(results).toHaveLength(10);
    }
  });

  test('a tuned deck beats the first deck, which still wins its share', () => {
    const rate = winRate(HOUSE_DECKS[2].cards, STARTER_DECK.cards);
    expect(rate).toBeGreaterThan(0.53);
    expect(rate).toBeLessThan(0.85);
  });
});
