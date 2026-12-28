import { describe, expect, test, vi } from 'vitest';
import { chooseAugmentAction, chooseMatchAction } from '../src/ai';
import {
  AUGMENTS, Match, MatchAction, MatchEvent, applyMatchAction, createMatch, isHouseRule, nextMatchAuto,
  pendingInMatch, playableAugments, rulesFor,
} from '../src/augments';
import { Card, fullDeck, parseCard, parseCards } from '../src/engine/cards';
import { GameEvent, GameState, legalPlays, setRules } from '../src/engine/game';
import { scorePegPlay } from '../src/engine/pegging';
import { seedRng, shuffle } from '../src/engine/rng';
import { STANDARD_RULES, TableRules } from '../src/engine/rules';
import { itemText, scoreCards, scoreCardsTotal } from '../src/engine/scoring';
import { simulate } from '../sim/simulate';
import { newSession } from '../src/ui/session';
import { DEFAULT_SETTINGS, loadApp } from '../src/ui/storage';
import { peggingState } from './helpers';

const RULES = Object.values(AUGMENTS).filter(isHouseRule).map((def) => def.id);
const withRules = (...ids: string[]) => rulesFor(ids.map((id) => AUGMENTS[id]));

function match(game: GameState, hands: string[][], inForce: string[] = []): Match {
  const made = createMatch({}, { startRules: inForce });
  let uid = 100;
  return {
    game: setRules(game, made.game.rules).state,
    aug: { ...made.aug, hands: hands.map((ids) => ids.map((id) => ({ uid: uid++, id }))) },
  };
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
const uidOf = (m: Match, player: number, id: string) => m.aug.hands[player].find((h) => h.id === id)!.uid;
const items = (events: MatchEvent[]) =>
  events.filter((e): e is Extract<GameEvent, { type: 'score' }> => e.type === 'score').flatMap((e) => e.items.map(itemText));
const hand = (cards: string, starter: string, rules: TableRules, crib = false) =>
  scoreCards(parseCards(cards), [parseCard(starter)], crib, rules).items.map(itemText);

/** A round dealt, before anyone has thrown. */
const dealt = (hands: string[][], inForce: string[] = []): Match => {
  const m = match({ ...createMatch({ seed: 11 }).game, phase: 'deal' }, hands, inForce);
  return applyMatchAction({ ...m, aug: { ...m.aug, config: { ...m.aug.config, drawPerRound: 0 } } }, { type: 'deal' }).match;
};

describe('House Rules in force', () => {
  test('there are six, and each changes some rule of the table', () => {
    expect(RULES.sort()).toEqual(['aces-high-or-low', 'all-reds', 'courtesy-flush', 'her-ears', 'photo-finish', 'the-turn']);
    for (const id of RULES) {
      expect(withRules(id)).not.toEqual(STANDARD_RULES);
      expect(Object.keys(AUGMENTS[id].effect.rules as object).every((key) => key in STANDARD_RULES), id).toBe(true);
    }
  });

  test('one is played before the throw, pays nothing by itself, and stays from round to round', () => {
    let m = dealt([['all-reds'], ['recut']]);
    const r = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'all-reds') }]);
    m = r.match;
    expect(items(r.events)).toEqual([]);
    expect(m.game.scores).toEqual([0, 0]);
    expect(m.game.rules.redFlush).toBe(true);
    expect(m.aug.active).toEqual([]);
    m = applyMatchAction({ ...m, game: { ...m.game, phase: 'deal' } }, { type: 'deal' }).match;
    expect(m.game.rules.redFlush).toBe(true);
    expect(m.aug.rules.map((rule) => rule.id)).toEqual(['all-reds']);
  });

  test('the same rule cannot be in force twice, and its other copies leave the pack', () => {
    const m = dealt([['all-reds'], ['all-reds']]);
    m.aug.deck = ['recut', 'all-reds', 'mitosis'];
    const after = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'all-reds') }]).match;
    expect(playableAugments(after, 1)).toEqual([]);
    expect(after.aug.deck).toEqual(['recut', 'mitosis']);
    expect(after.aug.discard).toEqual([]);
  });

  test('a fourth takes the place of one of the three', () => {
    const m = dealt([['her-ears'], []], ['all-reds', 'the-turn', 'courtesy-flush']);
    const uid = uidOf(m, 0, 'her-ears');
    const out = m.aug.rules[1].uid;
    expect(() => apply(m, [{ type: 'augment', player: 0, uid }])).toThrow(/replace/);
    expect(() => apply(m, [{ type: 'augment', player: 0, uid, replace: 9999 }])).toThrow(/replace/);
    const r = apply(m, [{ type: 'augment', player: 0, uid, replace: out }]);
    expect(r.events).toContainEqual({ type: 'ruleEnded', id: 'the-turn' });
    expect(r.match.aug.rules.map((rule) => rule.id)).toEqual(['all-reds', 'courtesy-flush', 'her-ears']);
    expect(r.match.game.rules).toEqual(withRules('all-reds', 'courtesy-flush', 'her-ears'));
    expect(r.match.aug.discard).toContain('the-turn');
  });

  test('the AI brings one in when it favours it this round, and with three in force replaces the oldest', () => {
    // The Turn helps whoever has the crib.
    const m = dealt([['the-turn'], ['the-turn']]);
    const owner = m.game.dealer;
    expect(chooseAugmentAction(m, owner)).toEqual({ type: 'augment', player: owner, uid: uidOf(m, owner, 'the-turn') });
    expect(chooseAugmentAction(m, 1 - owner)).toBeNull();
    const full = dealt([['the-turn'], ['the-turn']], ['all-reds', 'her-ears', 'courtesy-flush']);
    expect(chooseAugmentAction(full, owner)).toMatchObject({ type: 'augment', replace: full.aug.rules[0].uid });
  });
});

describe('Aces High or Low', () => {
  const start = (hands: string[], count: number, inForce = ['aces-high-or-low']) => {
    const m = match(peggingState(hands, { dealer: 1 }), [[], []], inForce);
    m.game.peg.count = count;
    return m;
  };

  test('an ace can make fifteen or thirty-one as 11, and still counts 1 otherwise', () => {
    const high = apply(start(['AS 9H', '9C 9D'], 4), [{ type: 'play', player: 0, card: 'AS', high: true }]);
    expect(high.match.game.peg.count).toBe(15);
    expect(items(high.events)).toEqual(['Fifteen for 2']);
    const low = apply(start(['AS 9H', '9C 9D'], 4), [{ type: 'play', player: 0, card: 'AS' }]);
    expect(low.match.game.peg.count).toBe(5);
    expect(items(low.events)).toEqual([]);
    const top = apply(start(['AS 9H', '9C 9D'], 20), [{ type: 'play', player: 0, card: 'AS', high: true }]);
    expect(items(top.events)).toEqual(['Thirty-one for 2']);
  });

  test('later cards count on from the 11', () => {
    const r = apply(start(['AS 9H', '4C 9D'], 0), [
      { type: 'play', player: 0, card: 'AS', high: true }, { type: 'play', player: 1, card: '4C' },
    ]);
    expect(r.match.game.peg.count).toBe(15);
    expect(items(r.events)).toEqual(['Fifteen for 2']);
  });

  test('not past 31, not any other card, and not without the rule', () => {
    expect(() => apply(start(['AS 9H', '9C 9D'], 21), [{ type: 'play', player: 0, card: 'AS', high: true }])).toThrow(/high/);
    expect(legalPlays(start(['AS 9H', '9C 9D'], 30).game, 0).map((c) => c.id)).toEqual(['AS']);
    expect(() => apply(start(['AS 9H', '9C 9D'], 4), [{ type: 'play', player: 0, card: '9H', high: true }])).toThrow(/high/);
    expect(() => apply(start(['AS 9H', '9C 9D'], 4, []), [{ type: 'play', player: 0, card: 'AS', high: true }])).toThrow(/high/);
  });

  test('in a hand or crib an ace makes fifteen as 1 or as 11, and as both in different fifteens', () => {
    const rules = withRules('aces-high-or-low');
    // A+4 as 11+4, and A+4+K as 1+4+10.
    expect(hand('AS 4D 8C 8H', 'KD', rules)).toEqual(['Ace-high fifteen for 2', 'Fifteen for 2', 'Pair of eights for 2']);
    expect(hand('AS 4D 8C 8H', 'KD', rules, true)).toContain('Ace-high fifteen for 2');
    // Two aces and a 3: one is 11, the other 1.
    expect(hand('AS AD 3C 9H', '9D', rules)).toContain('Ace-high fifteen for 2');
    // An ace is still next to a two, never next to a king.
    expect(hand('AS QD KC 7H', '9D', rules).join()).not.toMatch(/run/i);
  });

  test('the quick count agrees with the full one under every House Rule', () => {
    const rules = withRules('aces-high-or-low', 'all-reds', 'her-ears');
    let rng = seedRng(5);
    for (let n = 0; n < 3000; n++) {
      let cards: Card[];
      [cards, rng] = shuffle(fullDeck().filter((c) => n % 2 === 0 || c.rank < 5 || c.rank > 11), rng);
      const starters = cards.slice(4, 4 + (n % 3));
      const isCrib = n % 5 === 0;
      expect(scoreCardsTotal(cards.slice(0, 4), starters, isCrib, rules)).toBe(scoreCards(cards.slice(0, 4), starters, isCrib, rules).total);
    }
  });

  test('a run still takes an ace as an ace', () => {
    expect(scorePegPlay(parseCards('2S 3H'), parseCard('AC'), { before: 5, high: true, rules: withRules('aces-high-or-low') })
      .map(itemText)).toEqual(['Run of 3 for 3']);
  });

  test('the AI plays an ace high when that scores', () => {
    for (const level of ['medium', 'hard'] as const) {
      expect(chooseMatchAction(start(['AS 9H', '9C 9D'], 4), 0, level, seedRng(1))[0])
        .toEqual({ type: 'play', player: 0, card: 'AS', high: true });
    }
  });
});

describe('All Reds', () => {
  const rules = withRules('all-reds');
  test('four red cards of mixed suits pay 4, or 5 with a red starter', () => {
    expect(hand('2H 6D 9H KD', 'QS', rules)).toContain('All reds for 4');
    expect(hand('2H 6D 9H KD', 'QH', rules)).toContain('All reds for 5');
    expect(hand('2H 6D 9H KD', 'QH', STANDARD_RULES).join()).not.toMatch(/reds|Flush/);
    expect(hand('2H 6D 9H KS', 'QH', rules).join()).not.toMatch(/reds/);
  });

  test('a crib needs all five red', () => {
    expect(hand('2H 6D 9H KD', 'QS', rules, true).join()).not.toMatch(/reds/);
    expect(hand('2H 6D 9H KD', 'QH', rules, true)).toContain('All reds for 5');
  });

  test('it does not add to a real flush: the better one counts', () => {
    expect(hand('2H 6H 9H KH', 'QH', rules).filter((i) => /reds|Flush/.test(i))).toEqual(['Flush for 5']);
    expect(hand('2H 6H 9H KH', 'QS', rules).filter((i) => /reds|Flush/.test(i))).toEqual(['Flush for 4']);
    expect(hand('2H 6H 9H KH', 'QD', rules).filter((i) => /reds|Flush/.test(i))).toEqual(['All reds for 5']);
  });
});

describe('All Reds with other flushes', () => {
  test('three red cards in a row are a flush in pegging, with Courtesy Flush', () => {
    const peg = (...inForce: string[]) => scorePegPlay(parseCards('2H 9D'), parseCard('KH'), { rules: withRules(...inForce) }).map(itemText);
    expect(peg('courtesy-flush', 'all-reds')).toEqual(['Flush of 3 for 3']);
    expect(peg('courtesy-flush')).toEqual([]);
    expect(peg('all-reds')).toEqual([]);
    expect(scorePegPlay(parseCards('2S 9C'), parseCard('KS'), { rules: withRules('courtesy-flush', 'all-reds') })).toEqual([]);
  });

  test('red cards are one suit for Flush with Points', () => {
    const paid = (cards: string, starter: string, inForce: string[]) => {
      const m = match(peggingState([cards, '5H 5D 5C JS'], { dealer: 1, starter }), [[], []], inForce);
      m.aug.active = [{ id: 'flush-with-points', player: 0 } as (typeof m.aug.active)[number]];
      m.game.phase = 'count';
      m.game.countIndex = 0;
      return items(applyMatchAction(m, { type: 'count' }).events).filter((i) => /flush|reds/i.test(i));
    };
    expect(paid('2H 6D 9H KS', '4S', ['all-reds'])).toEqual(['Flush with Points: flush of 3 for 3']);
    expect(paid('2H 6D 9H KD', '4H', ['all-reds'])).toEqual(['Flush with Points: flush of 5 for 15']);
    expect(paid('2H 6D 9H KS', '4S', [])).toEqual([]);
  });
});

describe('Her Ears', () => {
  const rules = withRules('her-ears');
  test('a queen of the starter\'s suit pays 2, in hand or crib', () => {
    expect(hand('2H 6D 9C QS', '4S', rules)).toContain('Her ears for 2');
    expect(hand('2H 6D 9C QS', '4S', rules, true)).toContain('Her ears for 2');
    expect(hand('2H 6D 9C QS', '4H', rules).join()).not.toMatch(/ears/);
  });

  test('a queen cut as the starter pays the dealer 3', () => {
    const game = peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1 });
    game.phase = 'cut';
    game.starter = null;
    game.deck = [parseCard('QD')];
    const r = apply(match(game, [[], []], ['her-ears']), [{ type: 'cut' }]);
    expect(r.match.game.scores).toEqual([0, 3]);
    expect(apply(match(game, [[], []]), [{ type: 'cut' }]).match.game.scores).toEqual([0, 0]);
  });
});

describe('Courtesy Flush', () => {
  const play = (sequence: string, card: string, rules = withRules('courtesy-flush')) =>
    scorePegPlay(parseCards(sequence), parseCard(card), { rules }).map(itemText);
  test('three or more of a suit in a row pay a point each', () => {
    expect(play('2S 9S', '7S')).toEqual(['Flush of 3 for 3']);
    expect(play('2S 9S 7S', 'KS')).toEqual(['Flush of 4 for 4']);
    expect(play('2S 9S', '7S', STANDARD_RULES)).toEqual([]);
  });
  test('another suit breaks it, and it adds to a run', () => {
    expect(play('2S 9S 7H', '4S')).toEqual([]);
    expect(play('6D 7D', '8D')).toEqual(['Flush of 3 for 3', 'Run of 3 for 3']);
  });
});

describe('Photo Finish', () => {
  test('exactly 31 pays 4, and every round is played out', () => {
    const m = match(peggingState(['KS 9H', '9C 9D'], { dealer: 1 }), [[], []], ['photo-finish']);
    m.game.peg.count = 21;
    expect(m.game.playOut).toBe(true);
    expect(items(apply(m, [{ type: 'play', player: 0, card: 'KS' }]).events)).toEqual(['Thirty-one for 4']);
  });
});

describe('The Turn', () => {
  /** The crib about to be counted: seat 1 deals and threw the 2H and KC. */
  const atCrib = (inForce = ['the-turn']) => {
    const game = peggingState(['5S 5H 10D JC', '4C 5C 6C 5D'], { dealer: 1, starter: 'KD' });
    game.thrown = [parseCards('7H 8H'), parseCards('2H KC')];
    game.crib = parseCards('7H 8H 2H KC');
    game.phase = 'count';
    game.countIndex = 2;
    game.hands = [[], []];
    game.deck = game.deck.filter((c) => !game.crib.some((x) => x.id === c.id));
    return match(game, [[], []], inForce);
  };

  test('three cards are shown, and the count waits for the owner of the crib', () => {
    const m = atCrib();
    expect(nextMatchAuto(m)).toEqual({ type: 'showCrib' });
    const shown = apply(m, [{ type: 'showCrib' }]).match;
    expect(shown.game.hiddenCrib!.shown).toHaveLength(3);
    expect(nextMatchAuto(shown)).toBeNull();
    expect(pendingInMatch(shown)).toEqual([1]);
    expect(() => apply(shown, [{ type: 'count' }])).toThrow(/hidden card/);
    expect(() => apply(shown, [{ type: 'hiddenCard', player: 0, swap: true }])).toThrow(/owner/);
  });

  test('keeping it counts the crib as it was thrown', () => {
    const r = apply(atCrib(), [{ type: 'showCrib' }, { type: 'hiddenCard', player: 1, swap: false }, { type: 'count' }]);
    const counted = r.events.find((e) => e.type === 'counted') as Extract<GameEvent, { type: 'counted' }>;
    expect(counted.cards.map((c) => c.id).sort()).toEqual(['2H', '7H', '8H', 'KC']);
    expect(r.match.game.phase).toBe('roundEnd');
  });

  test('swapping puts a card from the pack in its place', () => {
    const shown = apply(atCrib(), [{ type: 'showCrib' }]).match;
    const { hidden, shown: three } = shown.game.hiddenCrib!;
    const r = apply(shown, [{ type: 'hiddenCard', player: 1, swap: true }]);
    const swap = r.events[0] as Extract<GameEvent, { type: 'hiddenCard' }>;
    expect(swap.from).toEqual(hidden);
    expect(shown.game.deck.map((c) => c.id)).toContain(swap.to!.id);
    expect(r.match.game.crib).toEqual([...three, swap.to]);
    expect(r.match.game.deck).toHaveLength(shown.game.deck.length - 1);
    expect(() => apply(r.match, [{ type: 'hiddenCard', player: 1, swap: true }])).toThrow(/hidden card/);
  });

  test('without the rule the crib is just counted', () => {
    expect(nextMatchAuto(atCrib([]))).toEqual({ type: 'count' });
  });

  test('the AI judges a card it threw, and swaps one it does not know whatever it is', () => {
    const at = (hidden: string) => {
      const m = atCrib();
      const crib = m.game.crib;
      return { ...m, game: { ...m.game, hiddenCrib: {
        shown: crib.filter((c) => c.id !== hidden), hidden: crib.find((c) => c.id === hidden)!, done: false } } };
    };
    // It threw the king, which pairs the starter: worth keeping. The two does nothing.
    expect(chooseMatchAction(at('KC'), 1, 'medium', seedRng(1))[0]).toEqual({ type: 'hiddenCard', player: 1, swap: false });
    expect(chooseMatchAction(at('2H'), 1, 'medium', seedRng(1))[0]).toEqual({ type: 'hiddenCard', player: 1, swap: true });
    // The other player's throw makes a run, but the AI cannot see that: it must not peek.
    expect(chooseMatchAction(at('7H'), 1, 'medium', seedRng(1))[0]).toEqual({ type: 'hiddenCard', player: 1, swap: true });
  });
});

describe('House Rules together', () => {
  test('the quick scorer agrees with the itemised one under every rule', () => {
    let rng = seedRng(77);
    for (let i = 0; i < 4000; i++) {
      let deck;
      [deck, rng] = shuffle(fullDeck(), rng);
      const rules = withRules(...RULES.filter((_id, bit) => (i >> bit) & 1));
      const size = i % 5 === 0 ? 5 : 4;
      // Red cards more often than chance, so the red rule is really tried.
      const pool = i % 3 === 0 ? deck.filter((c) => c.suit === 'H' || c.suit === 'D') : deck;
      const cards = pool.slice(0, size);
      const starters = pool.slice(size, size + (i % 4 === 0 ? 2 : 1));
      const crib = i % 2 === 0;
      expect(scoreCardsTotal(cards, starters, crib, rules)).toBe(scoreCards(cards, starters, crib, rules).total);
    }
  });

  test.each(RULES)('whole games finish with %s in force', (id) => {
    const { results } = simulate({ games: 25, seed: 3, levels: ['hard', 'medium'], augments: { startRules: [id] } });
    expect(results.every((r) => Math.max(...r.scores) >= 121)).toBe(true);
  });

  test('careful play still beats careless play with every rule on', () => {
    const { summary } = simulate({
      games: 60, seed: 5, levels: ['medium', 'easy'], augments: { startRules: RULES, ruleLimit: 6 },
    });
    expect(summary.winRate[0]).toBeGreaterThan(0.85);
  });
});

describe('a game saved before House Rules', () => {
  test('loads and can be played on', () => {
    const old = JSON.parse(JSON.stringify(newSession(4, true))) as Record<string, any>;
    delete old.game.rules;
    delete old.game.hiddenCrib;
    delete old.aug.rules;
    for (const key of ['ruleCopies', 'ruleLimit', 'startRules']) delete old.aug.config[key];
    const kept = new Map([['cribpocalypse:v2', JSON.stringify({ v: 4, settings: DEFAULT_SETTINGS, session: old })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    const { session } = loadApp();
    vi.unstubAllGlobals();
    expect(session!.game.rules).toEqual(STANDARD_RULES);
    expect(session!.aug.rules).toEqual([]);
    let m: Match = { game: session!.game, aug: session!.aug };
    let rng = seedRng(2);
    for (let i = 0; i < 5000 && m.game.phase !== 'gameOver'; i++) {
      let action: MatchAction | null = nextMatchAuto(m);
      if (!action) [action, rng] = chooseMatchAction(m, pendingInMatch(m)[0], 'medium', rng);
      m = applyMatchAction(m, action).match;
    }
    expect(m.game.phase).toBe('gameOver');
  });
});
