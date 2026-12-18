import { describe, expect, test } from 'vitest';
import { fullDeck, parseCard, parseCards } from '../src/engine/cards';
import {
  GameState, applyAction, createGame, cutForDealPack, cutterOf, legalPlays, nextAutoAction, pendingPlayers,
  skunkLevel,
} from '../src/engine/game';
import { peggingState, playCards, randomGame, run, scoreEvents } from './helpers';

describe('setup', () => {
  test('cut for deal: the low card deals', () => {
    const { state, events } = run(createGame({ seed: 5 }), [{ type: 'cutForDeal' }]);
    const cuts = state.cutCards!;
    expect(cuts).toHaveLength(2);
    expect(cuts[state.dealer].rank).toBeLessThan(cuts[1 - state.dealer].rank);
    expect(state.phase).toBe('deal');
    expect(events[0].type).toBe('cutForDeal');
  });

  test('cut for deal by choice: each player gets the card at the place they picked', () => {
    const start = createGame({ seed: 5 });
    const pack = cutForDealPack(start);
    expect(pack).toHaveLength(52);
    // Find two places with different ranks, and two with the same rank.
    const other = pack.findIndex((c) => c.rank !== pack[10].rank);
    const { state, events } = run(start, [{ type: 'cutForDeal', picks: [10, other] }]);
    expect(state.cutCards).toEqual([pack[10], pack[other]]);
    expect(state.dealer).toBe(pack[10].rank < pack[other].rank ? 0 : 1);
    expect(state.phase).toBe('deal');
    expect(events.map((e) => e.type)).toEqual(['cutForDeal']);

    const twin = pack.findIndex((c, i) => i !== 10 && c.rank === pack[10].rank);
    const tie = run(start, [{ type: 'cutForDeal', picks: [10, twin] }]);
    expect(tie.events).toEqual([{ type: 'cutTie', cuts: [pack[10], pack[twin]] }]);
    expect(tie.state.phase).toBe('cutForDeal');
    // The pack is shuffled again for the next cut.
    expect(cutForDealPack(tie.state)).not.toEqual(pack);
    expect(() => run(start, [{ type: 'cutForDeal', picks: [3, 3] }])).toThrow(/one card of their own/);
    expect(() => run(start, [{ type: 'cutForDeal', picks: [3, 52] }])).toThrow(/one card of their own/);
  });

  test('the starter cut by choice turns up the card at that place', () => {
    let { state } = run(createGame({ seed: 5 }), [{ type: 'cutForDeal' }, { type: 'deal' }]);
    state = run(state, [0, 1].map((player) => ({
      type: 'discard' as const, player, cards: state.hands[player].slice(0, 2).map((c) => c.id),
    }))).state;
    expect(cutterOf(state)).toBe(1 - state.dealer);
    const deck = state.deck;
    expect(deck).toHaveLength(40);
    for (const index of [0, 17, 39]) {
      const cut = run(state, [{ type: 'cut', index }]).state;
      expect(cut.starter).toBe(deck[index]);
      expect(cut.deck).toHaveLength(39);
      expect(cut.deck).not.toContain(deck[index]);
    }
    expect(() => run(state, [{ type: 'cut', index: 40 }])).toThrow(/somewhere in the pack/);
    expect(() => run(state, [{ type: 'cut', index: -1 }])).toThrow(/somewhere in the pack/);
  });

  test('two players get six cards and throw two each', () => {
    let { state } = run(createGame({ seed: 5 }), [{ type: 'cutForDeal' }, { type: 'deal' }]);
    expect(state.hands.map((h) => h.length)).toEqual([6, 6]);
    expect(state.deck).toHaveLength(40);
    expect(pendingPlayers(state)).toEqual([0, 1]);
    for (const player of [0, 1]) {
      state = applyAction(state, {
        type: 'discard', player, cards: state.hands[player].slice(0, 2).map((c) => c.id),
      }).state;
    }
    expect(state.phase).toBe('cut');
    expect(state.crib).toHaveLength(4);
    expect(state.kept.map((h) => h.length)).toEqual([4, 4]);
  });

  test('three players get five cards and the crib gets one from the deck', () => {
    const { state } = run(createGame({ seed: 5, players: 3 }), [{ type: 'cutForDeal' }, { type: 'deal' }]);
    expect(state.hands.map((h) => h.length)).toEqual([5, 5, 5]);
    expect(state.crib).toHaveLength(1);
    expect(state.deck).toHaveLength(52 - 16);
  });

  test('four players get five cards each and play in two teams', () => {
    const { state } = run(createGame({ seed: 5, players: 4 }), [{ type: 'cutForDeal' }, { type: 'deal' }]);
    expect(state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
    expect(state.scores).toHaveLength(2);
  });

  test('a jack as starter gives the dealer two for his heels', () => {
    const s = peggingState(['2S 3S 4S 5S', '6H 7H 8H 9H'], { dealer: 1 });
    s.phase = 'cut';
    s.deck = [parseCard('JD')];
    const { state, events } = run(s, [{ type: 'cut' }]);
    expect(state.starter!.id).toBe('JD');
    expect(state.scores).toEqual([0, 2]);
    expect(scoreEvents(events)[0]).toMatchObject({ player: 1, points: 2, source: 'heels' });
    expect(state.peg.turn).toBe(0);
  });
});

describe('pegging', () => {
  test('a scripted round with go, thirty-one and last card', () => {
    // Player 1 deals, so player 0 leads.
    let s = peggingState(['KS QS 9S 2S', 'JH 10H 8H 8D'], { dealer: 1 });
    let r = playCards(s, [[0, 'KS'], [1, 'JH'], [0, '9S']]);
    s = r.state;
    // Count is 29. Player 1 holds 10, 8, 8 and cannot play: go. Player 0 can still play.
    expect(s.peg.count).toBe(29);
    expect(r.events.filter((e) => e.type === 'go')).toEqual([{ type: 'go', player: 1 }]);
    expect(s.peg.turn).toBe(0);
    expect(legalPlays(s, 0).map((c) => c.id)).toEqual(['2S']);

    r = playCards(s, [[0, '2S']]);
    s = r.state;
    expect(scoreEvents(r.events).map((e) => e.items.map((i) => i.kind))).toEqual([['thirtyOne']]);
    expect(s.scores).toEqual([2, 0]);
    expect(s.peg.awaitingReset).toBe(true);
    expect(nextAutoAction(s)).toEqual({ type: 'nextSequence' });

    // New count. The player after the one who played last leads.
    s = applyAction(s, { type: 'nextSequence' }).state;
    expect(s.peg.count).toBe(0);
    expect(s.peg.turn).toBe(1);

    r = playCards(s, [[1, '10H'], [0, 'QS'], [1, '8H']]);
    s = r.state;
    // Count is 28. Player 0 is out of cards and player 1's last 8 does not fit: go for 1.
    expect(scoreEvents(r.events).map((e) => [e.player, e.items.map((i) => i.kind)])).toEqual([[1, ['go']]]);
    expect(r.events.some((e) => e.type === 'go')).toBe(false); // nobody with cards was skipped

    r = playCards(s, [[1, '8D']]);
    s = r.state;
    expect(scoreEvents(r.events).map((e) => e.items.map((i) => i.kind))).toEqual([['lastCard']]);
    expect(s.scores).toEqual([2, 2]);

    s = applyAction(s, { type: 'nextSequence' }).state;
    expect(s.phase).toBe('count');
  });

  test('thirty-one on the last card scores two, not three', () => {
    const s = peggingState(['KS', 'JH AH'], { dealer: 0 });
    const r = playCards(s, [[1, 'JH'], [0, 'KS'], [1, 'AH']]);
    expect(r.state.peg.count).toBe(21);
    const s2 = peggingState(['KS QS', 'JH AH'], { dealer: 0 });
    const r2 = playCards(s2, [[1, 'JH'], [0, 'KS'], [1, 'AH'], [0, 'QS']]);
    const last = scoreEvents(r2.events).at(-1)!;
    expect(last.items.map((i) => i.kind)).toEqual(['thirtyOne']);
    expect(last.points).toBe(2);
  });

  test('fifteen and go on the same play are one score with two items', () => {
    const s = peggingState(['7S', '8H'], { dealer: 0 });
    const r = playCards(s, [[1, '8H'], [0, '7S']]);
    const last = scoreEvents(r.events).at(-1)!;
    expect(last.items.map((i) => i.kind)).toEqual(['fifteen', 'lastCard']);
    expect(last.points).toBe(3);
  });

  test('three players: play passes round the table and go goes to the last to play', () => {
    const s = peggingState(['KS 9S', 'QH 9H', '10D 2D'], { dealer: 2 });
    // 0 leads K (10), 1 plays Q (20), 2 plays 10 (30). Nobody can play after that.
    let r = playCards(s, [[0, 'KS'], [1, 'QH'], [2, '10D']]);
    // Players 0 and 1 hold nines, and player 2's own 2 would make 32.
    expect(r.state.peg.awaitingReset).toBe(true);
    expect(scoreEvents(r.events).at(-1)).toMatchObject({ player: 2, points: 1 });
    expect(r.events.filter((e) => e.type === 'go').map((e) => (e as { player: number }).player)).toEqual([0, 1]);
    r = playCards(r.state, [[0, '9S'], [1, '9H'], [2, '2D']]);
    const kinds = scoreEvents(r.events).map((e) => [e.player, e.items.map((i) => i.kind).join('+')]);
    expect(kinds).toEqual([[1, 'pair'], [2, 'lastCard']]);
  });

  test('illegal plays throw and leave the state alone', () => {
    const s = peggingState(['KS QS 9S 2S', 'JH 10H 8H 8D'], { dealer: 1 });
    const before = JSON.stringify(s);
    expect(() => applyAction(s, { type: 'play', player: 1, card: 'JH' })).toThrow(/turn/);
    expect(() => applyAction(s, { type: 'play', player: 0, card: 'AH' })).toThrow(/not in hand/);
    expect(() => applyAction(s, { type: 'deal' })).toThrow();
    const s2 = playCards(s, [[0, 'KS'], [1, 'JH'], [0, '9S']]).state;
    expect(() => applyAction(s2, { type: 'play', player: 0, card: 'QS' })).toThrow(/past 31/);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('winning', () => {
  test('pegging out ends the game at once', () => {
    const s = peggingState(['7S 2S', '8H 3H'], { dealer: 0, scores: [119, 100] });
    const r = playCards(s, [[1, '8H'], [0, '7S']]);
    expect(r.state.phase).toBe('gameOver');
    expect(r.state.winner).toBe(0);
    expect(r.state.scores).toEqual([121, 100]);
    expect(r.events.at(-1)).toMatchObject({ type: 'gameOver', winner: 0, skunks: [0, 0] });
    expect(nextAutoAction(r.state)).toBeNull();
    expect(pendingPlayers(r.state)).toEqual([]);
    expect(() => applyAction(r.state, { type: 'play', player: 1, card: '3H' })).toThrow();
  });

  test('the non-dealer counts first and can win before the dealer counts', () => {
    const s = peggingState(['7S 8S 2D KC', '5H 5D 5C JS'], { dealer: 1, starter: '5S', scores: [119, 110] });
    s.phase = 'count';
    s.hands = [[], []];
    s.crib = parseCards('AS AH AD AC');
    const r = run(s, [{ type: 'count' }]);
    // Player 0 has fifteen for 2 (7+8), plus more with the 5. Enough to go out.
    expect(r.state.phase).toBe('gameOver');
    expect(r.state.winner).toBe(0);
    expect(r.state.scores[1]).toBe(110); // the 29 hand never counts
  });

  test('scores stop at the target', () => {
    const s = peggingState(['5H 5D 5C JS', '2S 4H 6D 8C'], { dealer: 1, starter: '5S', scores: [100, 0] });
    s.phase = 'count';
    const r = run(s, [{ type: 'count' }]);
    expect(r.state.scores[0]).toBe(121);
    expect(r.events.at(-1)).toMatchObject({ type: 'gameOver', skunks: [0, 2] });
  });

  test('skunk lines', () => {
    expect(skunkLevel(60, 121)).toBe(2);
    expect(skunkLevel(61, 121)).toBe(1);
    expect(skunkLevel(90, 121)).toBe(1);
    expect(skunkLevel(91, 121)).toBe(0);
  });

  test('a full counting round: hands in order from the dealer\'s left, then the crib', () => {
    const s = peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' });
    s.phase = 'count';
    s.hands = [[], []];
    s.crib = parseCards('5S 5H JC KS');
    const r = run(s, [{ type: 'count' }, { type: 'count' }, { type: 'count' }]);
    const counted = r.events.filter((e) => e.type === 'counted') as Extract<typeof r.events[number], { type: 'counted' }>[];
    expect(counted.map((e) => [e.what, e.player])).toEqual([['hand', 0], ['hand', 1], ['crib', 1]]);
    expect(counted[2].breakdown.items.some((i) => i.kind === 'nobs')).toBe(true);
    expect(r.state.phase).toBe('roundEnd');
    const next = run(r.state, [{ type: 'nextRound' }]).state;
    expect(next.dealer).toBe(0);
    expect(next.phase).toBe('deal');
  });
});

describe('whole games', () => {
  function checkCards(state: GameState) {
    if (state.phase === 'cutForDeal' || state.round === 0) return;
    const all = [
      ...state.hands.flat(), ...state.crib, ...state.deck,
      ...state.peg.played.map((p) => p.card), ...(state.starter ? [state.starter] : []),
      ...state.burned, ...(state.cribStarter ? [state.cribStarter] : []),
    ];
    const ids = new Set(all.map((c) => c.id));
    if (all.length !== 52 || ids.size !== 52) {
      throw new Error(`cards not conserved: ${all.length} cards, ${ids.size} unique, phase ${state.phase}`);
    }
  }

  test('the same seed and choices give the same game', () => {
    const a = randomGame({ seed: 42 });
    const b = randomGame({ seed: 42 });
    expect(b.state).toEqual(a.state);
    expect(b.events).toEqual(a.events);
    const c = randomGame({ seed: 43 });
    expect(c.events).not.toEqual(a.events);
  });

  test('a recorded game replays from its actions', () => {
    const a = randomGame({ seed: 99 });
    const replay = run(createGame({ seed: 99 }), a.actions);
    expect(replay.state).toEqual(a.state);
  });

  test('state survives a JSON round trip mid-game', () => {
    const a = randomGame({ seed: 7 });
    const half = a.actions.slice(0, Math.floor(a.actions.length / 2));
    const mid = run(createGame({ seed: 7 }), half).state;
    const restored = JSON.parse(JSON.stringify(mid)) as GameState;
    const rest = a.actions.slice(half.length);
    expect(run(restored, rest).state).toEqual(a.state);
  });

  test.each([[2, 10000], [3, 1500], [4, 1500]] as const)(
    '%i players: %i random games all end legally at 121',
    (players, games) => {
      let rounds = 0;
      for (let seed = 1; seed <= games; seed++) {
        // Checking every step is slow, so do it on a sample of games.
        const check = seed % 50 === 0;
        const { state } = randomGame({ seed, players }, check ? (s) => {
          checkCards(s);
          for (const score of s.scores) if (score < 0 || score > 121) throw new Error('score out of range');
        } : undefined);
        expect(state.phase).toBe('gameOver');
        expect(state.scores[state.winner!]).toBe(121);
        expect(state.scores.filter((x) => x === 121)).toHaveLength(1);
        rounds += state.round;
      }
      expect(rounds / games).toBeGreaterThan(5);
      expect(rounds / games).toBeLessThan(20);
    },
    60000,
  );

  test('a deck has 52 different cards', () => {
    expect(new Set(fullDeck().map((c) => c.id)).size).toBe(52);
  });
});
