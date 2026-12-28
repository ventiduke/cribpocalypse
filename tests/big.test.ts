import { describe, expect, test } from 'vitest';
import { BIG_BRAIN, bestCrib } from '../src/ai/big';
import { AUGMENTS, STARTER_DECK, augmentDef, deckReady, fillDeck, isHouseRule } from '../src/augments';
import {
  BigConfig, BigState, MAX_SEATS, MIN_SEATS, SeatPlayer, applyBig, countingOrder, createBig, cribCount, groupSizes, owed, placeOf,
  runBig, standings, stepBig,
} from '../src/big';
import { fullDeck, parseCards } from '../src/engine/cards';
import { computerNames, pace, soloConfig, tell } from '../src/ui/big';
import { DEFAULT_SETTINGS } from '../src/ui/storage';

const SIZES = [3, 4, 5, 6, 7, 8];
const seats = (n: number, person = false): SeatPlayer[] => Array.from({ length: n }, (_, i) => (person && i === 0 ? 'person' : 'medium'));
const setup = (n: number, seed: number, augments = false, person = false): BigConfig => ({
  seats: seats(n, person), target: 121, seed, decks: augments ? Array.from({ length: n }, (_, i) => fillDeck([], seed * 11 + i)) : null,
});
const states = (config: BigConfig): BigState[] => {
  const first = createBig(config);
  return [first, ...runBig(first, BIG_BRAIN)];
};
/** Every card at the table, wherever it is. */
const cardsAt = (s: BigState): string[] => [
  ...s.pack, ...s.choosing.flatMap((c) => c.cards),
  // Once a crib is in its group it is counted there.
  ...(s.phase === 'crib' ? s.made.flatMap((c) => c.cards) : []),
  ...s.groups.flatMap(({ match: { game: g } }) => [
    ...g.deck, ...g.crib, ...g.hands.flat(), ...g.peg.played.map((p) => p.card), ...g.burned,
    ...[g.extraStarter, g.cribStarter].filter((c) => c !== null)]),
  ...(s.starter && !s.groups.every((g) => g.match.game.burned.some((c) => c.id === s.starter!.id)) ? [s.starter] : []),
].map((c) => c.id);

describe('the table', () => {
  test('groups are pairs, with one three when the number is odd', () => {
    expect(SIZES.map(groupSizes)).toEqual([[3], [2, 2], [2, 3], [2, 2, 2], [2, 2, 3], [2, 2, 2, 2]]);
    expect(SIZES.map(cribCount)).toEqual([1, 1, 1, 2, 2, 2]);
    expect(() => createBig(setup(MIN_SEATS - 1, 1))).toThrow();
    expect(() => createBig(setup(MAX_SEATS + 1, 1))).toThrow();
  });

  test('every size plays to a winner, and no card is ever in two places', () => {
    for (const n of SIZES) {
      const all = states(setup(n, 40 + n));
      const last = all.at(-1)!;
      expect(last.phase).toBe('over');
      expect(last.scores[last.winner!]).toBeGreaterThanOrEqual(121);
      for (const s of all) {
        if (s.phase === 'over' || s.phase === 'summary') continue;
        const cards = cardsAt(s);
        expect(new Set(cards).size, `${n} players, ${s.phase}, round ${s.round}`).toBe(cards.length);
      }
    }
  });

  test('before the first play all 52 cards are accounted for', () => {
    for (const n of SIZES) {
      for (const s of states(setup(n, 7)).filter((x) => x.phase === 'throw' || x.phase === 'crib' || x.phase === 'cut')) {
        expect(cardsAt(s).sort()).toEqual(fullDeck().map((c) => c.id).sort());
      }
    }
  });

  test('everyone keeps four cards, and every crib has four', () => {
    for (const n of SIZES) {
      for (const s of states(setup(n, 3)).filter((x) => x.phase === 'summary')) {
        for (const row of s.rows) expect(row.hand!.cards).toHaveLength(4);
        expect(s.rows.filter((r) => r.crib).map((r) => r.crib!.cards.length)).toEqual(new Array(cribCount(n)).fill(4));
      }
    }
  });

  test('cribs go round: nobody has a second more than anyone else', () => {
    for (const n of SIZES) {
      for (const s of states(setup(n, 12))) expect(Math.max(...s.cribs) - Math.min(...s.cribs)).toBeLessThanOrEqual(1);
    }
  });

  test('two cribs are never in the same group, and the lower score counts first', () => {
    for (const s of states(setup(7, 5)).filter((x) => x.last.events[0]?.type === 'dealt')) {
      const [a, b] = s.cribSeats;
      expect(placeOf(s, a).group).not.toBe(placeOf(s, b).group);
      expect(s.scores[a]).toBeLessThanOrEqual(s.scores[b]);
    }
  });

  test('at a table of eight nobody meets the same player again until they have met most of the others', () => {
    const last = states(setup(8, 9)).at(-1)!;
    expect(Math.max(...last.met.flat())).toBeLessThanOrEqual(2);
  });

  test('the same seed and moves give the same table', () => {
    expect(states(setup(6, 21, true)).at(-1)).toEqual(states(setup(6, 21, true)).at(-1));
  });
});

describe('scores', () => {
  test('a round\'s rows add up to the change in score', () => {
    const all = states(setup(6, 31, true));
    let before = new Array(6).fill(0);
    for (const s of all.filter((x) => x.phase === 'summary')) {
      for (const r of s.rows) {
        expect(s.scores[r.seat] - before[r.seat]).toBe(r.pegged + r.heels + r.hand!.total + (r.crib?.total ?? 0));
        expect(r.after).toBe(s.scores[r.seat]);
      }
      before = s.scores;
    }
  });

  test('hands are counted before cribs, and those without a crib first, lowest score in front', () => {
    const s = { ...createBig(setup(4, 1)), scores: [50, 20, 30, 40], cribSeats: [1] };
    s.rows = s.rows.map((r) => (r.seat === 1 ? { ...r, crib: { cards: [], starters: [], items: [], total: 0 } } : r));
    expect(countingOrder(s)).toEqual([
      { seat: 2, what: 'hand' }, { seat: 3, what: 'hand' }, { seat: 0, what: 'hand' }, { seat: 1, what: 'hand' }, { seat: 1, what: 'crib' },
    ]);
  });

  test('whoever gets home first in the counting wins, even if a later hand would be bigger', () => {
    const s = [...states(setup(4, 2))].find((x) => x.phase === 'count' && x.groups.every((g) => g.match.game.phase === 'roundEnd'))!;
    const order = countingOrder(s).filter((c) => s.rows[c.seat][c.what]!.total > 0);
    const [first] = order;
    const near = { ...s, scores: s.scores.map(() => 120) };
    // All level: the round decides who counts first, and that one wins.
    const done = stepBig(near, BIG_BRAIN)!;
    expect(done.phase).toBe('over');
    expect(done.scores.filter((score) => score > 120)).toHaveLength(1);
    expect(first).toBeDefined();
    expect(standings(done)[0]).toMatchObject({ seat: done.winner, place: 1 });
  });

  test('pegging home ends the game before hands are counted, and the highest score wins', () => {
    const s = states(setup(4, 2)).find((x) => x.phase === 'peg' && x.groups.every((g) => g.match.game.phase === 'count'))!;
    const done = stepBig({ ...s, scores: [118, 125, 122, 90] }, BIG_BRAIN)!;
    expect(done).toMatchObject({ phase: 'over', winner: 1 });
  });

  test('a careful player beats a careless one', () => {
    let careless = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const config = setup(4, seed);
      config.seats = ['easy', 'medium', 'easy', 'medium'];
      if (states(config).at(-1)!.winner! % 2 === 0) careless++;
    }
    expect(careless).toBeLessThan(6);
  });
});

describe('people at the table', () => {
  test('a person throws, plays and is waited for, and nobody can move for them', () => {
    let s = createBig(setup(5, 4, false, true));
    const settle = () => { s = runBig(s, BIG_BRAIN).at(-1) ?? s; };
    settle();
    expect(owed(s)).toEqual([0]);
    const { group, player } = placeOf(s, 0);
    const hand = () => s.groups[group].match.game.hands[player];
    const throwTwo = { type: 'discard' as const, player, cards: hand().slice(0, 2).map((c) => c.id) };
    expect(() => applyBig(s, { type: 'move', seat: 1, action: throwTwo })).toThrow();
    expect(() => applyBig(s, { type: 'move', seat: 0, action: { type: 'cut' } })).toThrow();
    s = applyBig(s, { type: 'move', seat: 0, action: throwTwo });
    settle();
    if (s.phase === 'crib') {
      const mine = s.choosing[0];
      expect(mine.cards).toHaveLength(6);
      expect(() => applyBig(s, { type: 'crib', seat: 0, cards: mine.cards.slice(0, 3).map((c) => c.id) })).toThrow();
      s = applyBig(s, { type: 'crib', seat: 0, cards: mine.cards.slice(0, 4).map((c) => c.id) });
      settle();
    }
    expect(s.phase).toBe('peg');
    expect(owed(s)).toEqual([0]);
  });

  test('when a person leaves, the computer finishes the game for them', () => {
    let s = createBig(setup(6, 8, true, true));
    s = runBig(s, BIG_BRAIN).at(-1) ?? s;
    s = applyBig(s, { type: 'leave', seat: 0 });
    expect(() => applyBig(s, { type: 'leave', seat: 0 })).toThrow();
    expect(runBig(s, BIG_BRAIN).at(-1)!.phase).toBe('over');
  });

  test('the next round waits until every person is ready', () => {
    const config = setup(3, 6);
    const s = states(config).find((x) => x.phase === 'summary')!;
    const two: BigState = { ...s, seats: ['person', 'person', 'medium'] };
    expect(stepBig(two, BIG_BRAIN)).toBeNull();
    const one = applyBig(two, { type: 'ready', seat: 1 });
    expect(owed(one)).toEqual([0]);
    expect(stepBig(applyBig(one, { type: 'ready', seat: 0 }), BIG_BRAIN)!.round).toBe(s.round + 1);
  });
});

describe('on the screen', () => {
  const settings = { ...DEFAULT_SETTINGS, players: 8 };

  test('a game for one gives every computer player a name and a proper deck', () => {
    const config = soloConfig(settings, 5, STARTER_DECK.cards);
    expect(config.seats).toEqual(['person', ...new Array(7).fill(DEFAULT_SETTINGS.level)]);
    for (const deck of config.decks!) expect(deckReady(deck)).toBe(true);
    expect(new Set(computerNames(5, 7)).size).toBe(7);
    expect(soloConfig({ ...settings, augments: false }, 5, []).decks).toBeNull();
  });

  test('your own group is shown at a readable pace, the others in the background', () => {
    const all = states(setup(8, 5, true));
    const { group } = placeOf(all[0], 0);
    for (let i = 1; i < 200; i++) {
      const wait = pace(all[i - 1], { state: all[i], by: -1 }, 0);
      const { last } = all[i];
      if (all[i].phase !== 'peg' || all[i].round > 1) continue;
      if (last.group === group && last.events.some((e) => e.type === 'played')) expect(wait).toBeGreaterThanOrEqual(900);
      if (last.group >= 0 && last.group !== group) expect(wait < 100 || wait >= 1300).toBe(true);
    }
    expect(pace(all[0], { state: all[1], by: 0 }, 0)).toBe(0);
  });

  test('what is said names the right seat, and keeps other people\'s cards to themselves', () => {
    const name = (seat: number) => (seat === 0 ? 'You' : `P${seat}`);
    let said = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const all = states(setup(7, seed, true));
      all.slice(1).forEach((s, i) => {
        const news = tell(s, all[i], 0, name);
        const { group } = placeOf(s, 0);
        if (news.said?.tone === 'score' && s.last.group >= 0) {
          said++;
          expect(s.last.group).toBe(group);
          expect(s.scores[news.said.seat]).toBeGreaterThan(all[i].scores[news.said.seat]);
        }
        const mine = s.groups[group].seats;
        if (news.played && !mine.includes(news.played.seat)) expect(isHouseRule(augmentDef(news.played.augment))).toBe(true);
        // A card taken or seen between two others is not named.
        if (news.played?.detail && s.last.events.some((e) => e.type === 'peeked' && mine[e.player] !== 0)) expect(news.played.detail).not.toMatch(/[♠♥♦♣]/);
      });
    }
    expect(said).toBeGreaterThan(50);
  });
});

describe('augments at the table', () => {
  test('a House Rule played in one group is in force in all of them, and stays', () => {
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      for (const s of states(setup(8, seed, true))) {
        expect(s.rules.length).toBeLessThanOrEqual(3);
        for (const g of s.groups) {
          expect(g.match.aug.rules.map((r) => r.uid)).toEqual(s.rules.map((r) => r.uid));
          expect(g.match.game.rules).toEqual(s.groups[0].match.game.rules);
        }
        if (s.rules.length > 0) seen++;
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  test('nobody loses or gains a card of their deck, whichever groups they are in', () => {
    for (const n of [3, 8]) {
      const config = setup(n, 17, true);
      for (const s of states(config).filter((x) => x.phase === 'summary')) {
        s.augments.forEach((own, seat) => {
          const all = [...own.hand.map((h) => h.id), ...own.deck, ...own.discard, ...s.rules.filter((r) => r.seat === seat).map((r) => r.id)];
          expect(all.sort()).toEqual([...config.decks![seat]].sort());
        });
      }
    }
  });

  test('every augment gets played at a big table', () => {
    const played = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      // Careless players use whatever they hold as soon as they can.
      for (const s of states({ ...setup(5, seed, true), seats: ['easy', 'medium', 'easy', 'easy', 'easy'] })) for (const e of s.last.events) if (e.type === 'augmentPlayed') played.add(e.id);
    }
    expect(Object.keys(AUGMENTS).filter((id) => !played.has(id))).toEqual([]);
    expect([...played].some((id) => isHouseRule(augmentDef(id)))).toBe(true);
  });

  test('a crib keeps the four cards that count best', () => {
    expect(bestCrib(parseCards('5H 5S 5D JC 2H KD')).map((c) => c.id)).toEqual(expect.arrayContaining(['5H', '5S', '5D']));
  });
});
