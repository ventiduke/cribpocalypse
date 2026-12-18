import { describe, expect, test } from 'vitest';
import { chooseAugmentAction, estimateGain } from '../src/ai';
import {
  ALL_AUGMENT_IDS, AUGMENTS, Match, MatchAction, MatchEvent, applyMatchAction, blockingWindow, createMatch,
  nextMatchAuto, pendingInMatch, playableAugments, validateDef, windowBlockers,
} from '../src/augments';
import { parseCard, parseCards } from '../src/engine/cards';
import { GameEvent } from '../src/engine/game';
import { simulate } from '../sim/simulate';
import { peggingState, randomGame } from './helpers';

/** A match built around a prepared game state, with chosen augments in hand. */
function matchWith(game: Match['game'], hands: string[][]): Match {
  const match = createMatch({}, { enabled: true });
  let uid = 100;
  return {
    game,
    aug: { ...match.aug, hands: hands.map((ids) => ids.map((id) => ({ uid: uid++, id }))) },
  };
}

function apply(match: Match, actions: MatchAction[]) {
  const events: MatchEvent[] = [];
  let m = match;
  for (const action of actions) {
    const step = applyMatchAction(m, action);
    m = step.match;
    events.push(...step.events);
  }
  return { match: m, events };
}

const scores = (events: MatchEvent[]) =>
  events.filter((e): e is Extract<GameEvent, { type: 'score' }> => e.type === 'score');
const counted = (events: MatchEvent[]) =>
  events.filter((e): e is Extract<GameEvent, { type: 'counted' }> => e.type === 'counted');
const uidOf = (match: Match, player: number, id: string) => match.aug.hands[player].find((h) => h.id === id)!.uid;

describe('definitions', () => {
  test('the three starter augments are registered', () => {
    expect(ALL_AUGMENT_IDS.sort()).toEqual(['double-down', 'recut', 'shoot-the-moon']);
    for (const def of Object.values(AUGMENTS)) expect(def.text.length).toBeGreaterThan(10);
  });

  test('a bad definition is rejected with its id', () => {
    const good = AUGMENTS['recut'];
    expect(() => validateDef({ ...good, window: 'whenever' })).toThrow(/recut.*window/);
    expect(() => validateDef({ ...good, effect: {} })).toThrow(/handler/);
    expect(() => validateDef({ ...good, name: '' })).toThrow(/name/);
    expect(() => validateDef({ ...good, summary: undefined })).toThrow(/summary/);
  });

  test('an unknown augment in the pool fails at setup', () => {
    expect(() => createMatch({}, { pool: ['nope'] })).toThrow(/Unknown augment/);
  });
});

describe('Double Down', () => {
  const start = () => matchWith(peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1 }), [['double-down'], []]);

  test('doubles the holder\'s pegging points for the round, and nobody else\'s', () => {
    let m = start();
    // Player 0 has a Recut-free hand, so nothing blocks. Double Down is playable on their turn.
    expect(playableAugments(m, 0).map((h) => h.id)).toEqual(['double-down']);
    expect(playableAugments(m, 1)).toEqual([]);
    const played = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'double-down') }]);
    m = played.match;
    expect(played.events[0]).toMatchObject({ type: 'augmentPlayed', id: 'double-down', window: 'pegging' });
    expect(m.aug.hands[0]).toEqual([]);

    // 7, then 8 makes fifteen for player 1: not doubled.
    let r = apply(m, [{ type: 'play', player: 0, card: '7S' }, { type: 'play', player: 1, card: '8H' }]);
    expect(scores(r.events).map((e) => [e.player, e.points])).toEqual([[1, 2]]);
    // Player 0 pairs nothing... plays K (25), player 1 plays 4 (29), player 0 plays 2 for 31: 2 doubled to 4.
    r = apply(r.match, [
      { type: 'play', player: 0, card: 'KS' }, { type: 'play', player: 1, card: '4H' },
      { type: 'play', player: 0, card: '2S' },
    ]);
    const last = scores(r.events).at(-1)!;
    expect(last).toMatchObject({ player: 0, points: 4 });
    expect(last.items.map((i) => [i.kind, i.points])).toEqual([['thirtyOne', 2], ['augment', 2]]);
    expect(last.items[1].augment).toBe('double-down');
  });

  test('cannot be played out of turn or outside pegging', () => {
    const m = matchWith(peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1 }), [[], ['double-down']]);
    expect(playableAugments(m, 1)).toEqual([]);
    expect(() => applyMatchAction(m, { type: 'augment', player: 1, uid: uidOf(m, 1, 'double-down') })).toThrow(/cannot be played now/);
  });

  test('ends with the round', () => {
    let m = start();
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'double-down') }]).match;
    expect(m.aug.active).toHaveLength(1);
    const game = { ...m.game, phase: 'deal' as const };
    const r = apply({ ...m, game }, [{ type: 'deal' }]);
    expect(r.match.aug.active).toEqual([]);
    expect(r.events.some((e) => e.type === 'augmentsCleared')).toBe(true);
  });
});

describe('Shoot the Moon', () => {
  function countHand(hand: string, starter: string) {
    const game = peggingState([hand, '2C 3C 4C 6C'], { dealer: 1, starter });
    game.phase = 'cut';
    game.starter = null;
    game.deck = [parseCard(starter)];
    let m = matchWith(game, [['shoot-the-moon'], []]);
    expect(blockingWindow(m.game)).toBe('beforeCut');
    expect(windowBlockers(m)).toEqual([0]);
    expect(nextMatchAuto(m)).toBeNull();
    expect(() => applyMatchAction(m, { type: 'cut' })).toThrow(/waiting/);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'shoot-the-moon') }]).match;
    expect(windowBlockers(m)).toEqual([]);
    m = apply(m, [{ type: 'cut' }]).match;
    const game2 = { ...m.game, phase: 'count' as const, hands: [[], []] };
    return apply({ ...m, game: game2 }, [{ type: 'count' }]);
  }

  test.each([
    ['a zero hand is paid 12', '2S 4H 6D 8C', 'KS', 0, 12],
    ['a one-point hand is paid 8, not 8 on top of its point', '2S 4H 8D JC', 'KC', 1, 8],
    ['a two-point hand is paid 5, not 5 on top of its pair', '2S 2H 6D 10C', 'QS', 2, 5],
    ['any other hand scores nothing', '5S 5H 5D JC', '5C', 29, 0],
    ['a four-point hand scores nothing', '7S 8H 2D 2C', 'KS', 4, 0],
  ])('%s', (_name, hand, starter, natural, total) => {
    const r = countHand(hand, starter);
    const c = counted(r.events)[0];
    expect(c.natural).toBe(natural);
    expect(c.breakdown.total).toBe(total);
    expect(r.match.game.scores[0]).toBe(total);
    // The payout stands in for the hand's own items.
    expect(c.breakdown.items.map((i) => i.augment)).toEqual(['shoot-the-moon']);
  });

  test('only changes the hand of the player who played it', () => {
    const r = countHand('2S 4H 6D 8C', 'KS');
    const second = apply(r.match, [{ type: 'count' }]);
    const c = counted(second.events)[0];
    expect(c.player).toBe(1);
    expect(c.breakdown.total).toBe(c.natural);
  });
});

describe('Recut', () => {
  test('after the cut it replaces the starter, and the game waits until the holder decides', () => {
    const game = peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1, starter: '4C' });
    game.deck = parseCards('9D 9C 9H');
    let m = matchWith(game, [[], ['recut']]);
    expect(blockingWindow(m.game)).toBe('afterCut');
    expect(pendingInMatch(m)).toEqual([1]);
    expect(() => applyMatchAction(m, { type: 'play', player: 0, card: '7S' })).toThrow(/waiting/);
    const r = apply(m, [{ type: 'augment', player: 1, uid: uidOf(m, 1, 'recut') }]);
    m = r.match;
    expect(m.game.starter!.rank).toBe(9);
    expect(m.game.burned.map((c) => c.id)).toEqual(['4C']);
    expect(m.game.deck).toHaveLength(2);
    expect(r.events.find((e) => e.type === 'starter')).toMatchObject({ redraw: true, replaced: { id: '4C' } });
    // Nothing left to decide: play goes on.
    expect(pendingInMatch(m)).toEqual([0]);
    expect(() => applyMatchAction(m, { type: 'play', player: 0, card: '7S' })).not.toThrow();
  });

  test('a recut jack gives the dealer his heels', () => {
    const game = peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1, starter: '4C' });
    game.deck = parseCards('JD');
    const m = matchWith(game, [['recut'], []]);
    const r = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'recut') }]);
    expect(r.match.game.scores).toEqual([0, 2]);
  });

  test('passing keeps the starter and lets play go on', () => {
    const game = peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1, starter: '4C' });
    game.deck = parseCards('9D');
    let m = matchWith(game, [['recut'], ['recut']]);
    expect(windowBlockers(m)).toEqual([0, 1]);
    m = apply(m, [{ type: 'pass', player: 0 }]).match;
    expect(windowBlockers(m)).toEqual([1]);
    m = apply(m, [{ type: 'pass', player: 1 }]).match;
    expect(windowBlockers(m)).toEqual([]);
    expect(m.game.starter!.id).toBe('4C');
    expect(m.aug.hands.map((h) => h.length)).toEqual([1, 1]);
    expect(() => applyMatchAction(m, { type: 'pass', player: 0 })).toThrow();
  });

  test('before the crib count it cuts a starter for the crib alone', () => {
    const game = peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' });
    game.phase = 'count';
    game.hands = [[], []];
    game.crib = parseCards('5S 5H JC KS');
    game.deck = parseCards('5D');
    let m = matchWith(game, [[], ['recut']]);
    // The hands count first, with the original starter and no interruption.
    expect(nextMatchAuto(m)).toEqual({ type: 'count' });
    let r = apply(m, [{ type: 'count' }, { type: 'count' }]);
    m = r.match;
    expect(counted(r.events).every((c) => c.starter.id === 'QC')).toBe(true);
    expect(blockingWindow(m.game)).toBe('cribCount');
    expect(nextMatchAuto(m)).toBeNull();
    m = apply(m, [{ type: 'augment', player: 1, uid: uidOf(m, 1, 'recut') }]).match;
    expect(m.game.starter!.id).toBe('QC');
    expect(m.game.cribStarter!.id).toBe('5D');
    r = apply(m, [{ type: 'count' }]);
    const crib = counted(r.events)[0];
    expect(crib.starter.id).toBe('5D');
    // 5 5 5 J K: three fives is 6, fifteens 5+J x3, 5+K x3, 5+5+5 = 14: 20 in all.
    expect(crib.breakdown.total).toBe(20);
  });
});

describe('shared deck delivery', () => {
  function playRound(seed: number, onEvent: (e: MatchEvent, m: Match) => void) {
    let m = createMatch({ seed }, { enabled: true });
    for (let guard = 0; guard < 500 && m.game.round < 3; guard++) {
      const auto = nextMatchAuto(m);
      let action: MatchAction;
      if (auto) action = auto;
      else {
        const player = pendingInMatch(m)[0];
        if (windowBlockers(m).includes(player)) action = { type: 'pass', player };
        else if (m.game.phase === 'discard') action = { type: 'discard', player, cards: m.game.hands[player].slice(0, 2).map((c) => c.id) };
        else action = { type: 'play', player, card: m.game.hands[player].find((c) => c.rank + m.game.peg.count <= 31 || Math.min(c.rank, 10) + m.game.peg.count <= 31)!.id };
      }
      const step = applyMatchAction(m, action);
      m = step.match;
      step.events.forEach((e) => onEvent(e, m));
    }
    return m;
  }

  test('each player draws one augment at the start of every round', () => {
    const draws: [number, number][] = [];
    let round = 0;
    playRound(4, (e) => {
      if (e.type === 'dealt') round = e.round;
      if (e.type === 'augmentDrawn' && e.reason === 'round') draws.push([round, e.player]);
    });
    expect(draws.filter(([r]) => r === 1).map(([, p]) => p).sort()).toEqual([0, 1]);
    expect(draws.filter(([r]) => r === 2).map(([, p]) => p).sort()).toEqual([0, 1]);
  });

  test('a hand that scores nothing earns an extra draw', () => {
    const game = peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1, starter: 'KS' });
    game.phase = 'count';
    const m = matchWith(game, [[], []]);
    m.aug.deck = ['recut', 'double-down'];
    const r = apply(m, [{ type: 'count' }, { type: 'count' }]);
    const drawn = r.events.filter((e) => e.type === 'augmentDrawn');
    expect(drawn).toEqual([{ type: 'augmentDrawn', player: 0, uid: expect.any(Number), id: 'recut', reason: 'zeroHand' }]);
    expect(r.match.aug.hands[0].map((h) => h.id)).toEqual(['recut']);
  });

  test('played cards are reshuffled when the pile runs out', () => {
    const game = peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1, starter: 'KS' });
    game.phase = 'count';
    const m = matchWith(game, [[], []]);
    m.aug.deck = [];
    m.aug.discard = ['double-down'];
    const r = apply(m, [{ type: 'count' }]);
    expect(r.match.aug.hands[0].map((h) => h.id)).toEqual(['double-down']);
    expect(r.match.aug.discard).toEqual([]);
  });

  test('the hand limit stops draws', () => {
    const game = peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1, starter: 'KS' });
    game.phase = 'count';
    const m = matchWith(game, [['recut'], []]);
    m.aug.config = { ...m.aug.config, handLimit: 1 };
    m.aug.deck = ['double-down'];
    const r = apply(m, [{ type: 'count' }]);
    expect(r.match.aug.hands[0]).toHaveLength(1);
  });
});

describe('vanilla matches', () => {
  test('with augments off a match plays exactly like the bare engine', () => {
    const plain = randomGame({ seed: 77 });
    let m = createMatch({ seed: 77 }, { enabled: false });
    for (const action of plain.actions) m = applyMatchAction(m, action).match;
    expect(m.game).toEqual(plain.state);
    expect(m.aug.hands).toEqual([[], []]);
  });
});

describe('AI augment play', () => {
  test('shoots the moon with a hopeless hand, not with a good one', () => {
    const setup = (hand: string) => {
      const game = peggingState([hand, '2C 3C 4C 6C'], { dealer: 1 });
      game.phase = 'cut';
      game.starter = null;
      game.thrown = [parseCards('9S 9D'), []];
      return matchWith(game, [['shoot-the-moon'], []]);
    };
    const junk = setup('2S 4H 6D QC');
    const good = setup('5S 5H 10D JC');
    expect(estimateGain(junk, 0, junk.aug.hands[0][0])).toBeGreaterThan(1.5);
    expect(estimateGain(good, 0, good.aug.hands[0][0])).toBeLessThan(0);
    expect(chooseAugmentAction(junk, 0)).toMatchObject({ type: 'augment' });
    expect(chooseAugmentAction(good, 0)).toEqual({ type: 'pass', player: 0 });
  });

  test('recuts a starter that did nothing for its hand, and keeps one that helped', () => {
    const setup = (starter: string) => {
      const game = peggingState(['5S 5H 10D JC', '2C 3C 4C 6C'], { dealer: 1, starter });
      return matchWith(game, [['recut'], []]);
    };
    const bad = setup('2D');
    const great = setup('5D');
    expect(chooseAugmentAction(bad, 0)).toMatchObject({ type: 'augment' });
    expect(chooseAugmentAction(great, 0)).toEqual({ type: 'pass', player: 0 });
  });

  test('doubles down at the start of pegging and does not stack a second copy', () => {
    const m = matchWith(peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1 }), [['double-down', 'double-down'], []]);
    const first = chooseAugmentAction(m, 0)!;
    expect(first.type).toBe('augment');
    const after = applyMatchAction(m, first).match;
    expect(chooseAugmentAction(after, 0)).toBeNull();
  });
});

describe('simulation with augments', () => {
  test('games finish, augments get played, and the run is repeatable', () => {
    const options = { games: 60, seed: 1, levels: ['medium', 'hard'] as ['medium', 'hard'], augments: { enabled: true } };
    const a = simulate(options);
    const b = simulate(options);
    expect(b.results).toEqual(a.results);
    expect(a.results.every((r) => Math.max(...r.scores) === 121)).toBe(true);
    expect(a.summary.augments['double-down'].playedPerGame).toBeGreaterThan(1);
    expect(a.summary.augments['double-down'].pointsPerPlay).toBeGreaterThan(1);
    expect(Object.keys(a.summary.augments).sort()).toEqual(['double-down', 'recut', 'shoot-the-moon']);
  }, 60000);

  test('a vanilla run reports no augments', () => {
    const { summary } = simulate({ games: 10, seed: 1, levels: ['medium', 'medium'] });
    expect(summary.augments).toEqual({});
    expect(summary.heldAtEnd).toBe(0);
  });
});
