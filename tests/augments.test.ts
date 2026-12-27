import { describe, expect, test } from 'vitest';
import { chooseAugmentAction, chooseMatchAction, estimateGain } from '../src/ai';
import {
  ALL_AUGMENT_IDS, AUGMENTS, Match, MatchAction, MatchEvent, applyMatchAction, blockingWindow, createMatch,
  dropNeed, nextMatchAuto, pendingInMatch, playableAugments, validateDef, windowBlockers,
} from '../src/augments';
import { parseCard, parseCards } from '../src/engine/cards';
import { GameEvent, cribOwnerOf, discardNeed } from '../src/engine/game';
import { seedRng } from '../src/engine/rng';
import { itemText } from '../src/engine/scoring';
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
  test('every augment is registered', () => {
    expect([...ALL_AUGMENT_IDS].sort()).toEqual([
      'captain', 'double-down', 'double-tap', 'double-trouble', 'finders-keepers', 'flush-with-points',
      'mitosis', 'photo-finish', 'recut', 'shoot-the-moon', 'skip-the-line', 'sticky-fingers', 'suit-up',
      'twinsies',
    ]);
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

  test('it cannot be kept for the crib: the crib is counted without waiting for its holder', () => {
    const game = peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' });
    game.phase = 'count';
    game.hands = [[], []];
    game.crib = parseCards('5S 5H JC KS');
    game.deck = parseCards('5D');
    let m = matchWith(game, [['recut'], ['recut']]);
    const r = apply(m, [{ type: 'count' }, { type: 'count' }]);
    m = r.match;
    // The crib is next. Nobody is asked anything, and Recut cannot be played.
    expect(windowBlockers(m)).toEqual([]);
    expect(playableAugments(m, 0)).toEqual([]);
    expect(playableAugments(m, 1)).toEqual([]);
    expect(() => applyMatchAction(m, { type: 'augment', player: 1, uid: uidOf(m, 1, 'recut') })).toThrow();
    expect(nextMatchAuto(m)).toEqual({ type: 'count' });
    const crib = counted(apply(m, [{ type: 'count' }]).events)[0];
    expect(crib.starters[0].id).toBe('QC');
    expect(AUGMENTS.recut.window).toBe('afterCut');
  });
});

describe('Double Trouble and Double Tap', () => {
  test('Double Trouble doubles both players for the round', () => {
    let m = matchWith(peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1 }), [['double-trouble'], []]);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'double-trouble') }]).match;
    const r = apply(m, [
      { type: 'play', player: 0, card: '7S' },
      { type: 'play', player: 1, card: '8H' }, // fifteen for the opponent, doubled
      { type: 'play', player: 0, card: 'KS' },
      { type: 'play', player: 1, card: '3H' },
      { type: 'play', player: 0, card: '2S' }, // 30, and the opponent cannot go: a go, doubled
    ]);
    expect(scores(r.events).map((e) => [e.player, e.points])).toEqual([[1, 4], [0, 2]]);
    expect(scores(r.events)[0].items.map((i) => i.augment)).toEqual([undefined, 'double-trouble']);
  });

  const pegging = (hands: string[][]) => matchWith(peggingState(['7S 2S KS QS', '8H 7H 3H 4H'], { dealer: 1 }), hands);
  const play = (m: Match, player: number, id: string) => apply(m, [{ type: 'augment', player, uid: uidOf(m, player, id) }]).match;

  test('a second Double Trouble cannot be played while one is in force, by either player', () => {
    let m = pegging([['double-trouble', 'double-trouble'], ['double-trouble']]);
    expect(playableAugments(m, 0)).toHaveLength(2);
    m = play(m, 0, 'double-trouble');
    expect(playableAugments(m, 0)).toEqual([]);
    expect(() => applyMatchAction(m, { type: 'augment', player: 0, uid: uidOf(m, 0, 'double-trouble') })).toThrow();
    m = apply(m, [{ type: 'play', player: 0, card: '7S' }]).match;
    // The opponent's turn, with a copy of their own: still one Double Trouble at a time.
    expect(playableAugments(m, 1)).toEqual([]);
    const r = apply(m, [{ type: 'play', player: 1, card: '8H' }]);
    expect(scores(r.events).map((e) => [e.player, e.points])).toEqual([[1, 4]]);
  });

  test('Double Down and Double Tap do not stack with a copy of their own, but the other player may play theirs', () => {
    let m = pegging([['double-down', 'double-down', 'double-tap', 'double-tap'], ['double-down']]);
    m = play(m, 0, 'double-down');
    expect(playableAugments(m, 0).map((h) => h.id)).toEqual(['double-tap', 'double-tap']);
    m = play(m, 0, 'double-tap');
    expect(playableAugments(m, 0)).toEqual([]);
    m = apply(m, [{ type: 'play', player: 0, card: '7S' }]).match;
    expect(playableAugments(m, 1).map((h) => h.id)).toEqual(['double-down']);
    // The tap was spent on that card, so the second one can be played on a later turn.
    m = apply(m, [{ type: 'play', player: 1, card: '3H' }]).match;
    expect(playableAugments(m, 0).map((h) => h.id)).toEqual(['double-tap']);
  });

  test('different doubles still multiply: Double Trouble and Double Tap make one card worth four times', () => {
    let m = pegging([[], ['double-trouble', 'double-tap']]);
    m = apply(m, [{ type: 'play', player: 0, card: '7S' }]).match;
    m = play(play(m, 1, 'double-trouble'), 1, 'double-tap');
    const score = scores(apply(m, [{ type: 'play', player: 1, card: '8H' }]).events)[0];
    expect(score.points).toBe(8);
    expect(score.items.map((i) => [i.label, i.points])).toEqual([['Fifteen', 2], ['Double Trouble', 2], ['Double Tap', 4]]);
  });

  const tapped = (first: [number, string][]) => {
    let m = matchWith(peggingState(['8S 7S KS QS', '7H 8H 3H 4H'], { dealer: 1 }), [['double-tap'], []]);
    m = apply(m, first.map(([player, card]) => ({ type: 'play' as const, player, card }))).match;
    return apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'double-tap') }]).match;
  };

  test('Double Tap doubles the next card', () => {
    const m = tapped([[0, 'KS'], [1, '7H']]);
    expect(m.aug.active).toMatchObject([{ id: 'double-tap', player: 0, playsLeft: 1 }]);
    const r = apply(m, [
      { type: 'play', player: 0, card: '7S' }, // a pair, doubled to 4
      { type: 'play', player: 1, card: '4H' },
    ]);
    expect(scores(r.events).map((e) => [e.player, e.points])).toEqual([[0, 4]]);
    expect(r.match.aug.active).toEqual([]);
  });

  test('Double Tap is spent on a card that scores nothing, and only by its own player', () => {
    let m = tapped([[0, 'KS'], [1, '3H']]);
    m = apply(m, [{ type: 'play', player: 0, card: '8S' }]).match; // 21: nothing
    expect(m.aug.active).toEqual([]);
    // Player 1 holding the tap: player 0's cards leave it alone.
    let other = matchWith(peggingState(['8S 7S KS QS', '7H 8H 3H 4H'], { dealer: 1 }), [[], ['double-tap']]);
    other = apply(other, [{ type: 'play', player: 0, card: 'KS' }]).match;
    other = apply(other, [{ type: 'augment', player: 1, uid: uidOf(other, 1, 'double-tap') }]).match;
    other = apply(other, [{ type: 'play', player: 1, card: '3H' }, { type: 'play', player: 0, card: '8S' }]).match;
    expect(other.aug.active).toEqual([]);
    let waiting = matchWith(peggingState(['8S 7S KS QS', '7H 8H 3H 4H'], { dealer: 1 }), [['double-tap'], []]);
    waiting = apply(waiting, [{ type: 'augment', player: 0, uid: uidOf(waiting, 0, 'double-tap') }]).match;
    expect(waiting.aug.active).toHaveLength(1);
  });
});

describe('Skip the Line', () => {
  test('the player plays twice in a row, then the turn passes on', () => {
    let m = matchWith(peggingState(['7S 8S KS QS', '9H 2H 3H 4H'], { dealer: 1 }), [['skip-the-line'], []]);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'skip-the-line') }]).match;
    expect(m.game.peg.again).toBe(0);
    let r = apply(m, [{ type: 'play', player: 0, card: '7S' }]);
    expect(r.match.game.peg.turn).toBe(0);
    r = apply(r.match, [{ type: 'play', player: 0, card: '8S' }]);
    expect(scores(r.events).map((e) => e.points)).toEqual([2]); // fifteen, made alone
    expect(r.match.game.peg.turn).toBe(1);
    expect(r.match.game.peg.again).toBe(-1);
  });

  test('31 with the extra turn pending: the same player leads the next count', () => {
    let m = matchWith(peggingState(['AS 8S KS QS', '10H JH 3H 4H'], { dealer: 1 }), [['skip-the-line'], []]);
    m = apply(m, [
      { type: 'play', player: 0, card: 'KS' }, { type: 'play', player: 1, card: '10H' },
      { type: 'play', player: 0, card: 'QS' },
    ]).match;
    // 30: the opponent cannot play a jack, so it is player 0 again.
    expect(m.game.peg.turn).toBe(0);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'skip-the-line') }]).match;
    const r = apply(m, [{ type: 'play', player: 0, card: 'AS' }, { type: 'nextSequence' }]);
    expect(r.match.game.peg.turn).toBe(0);
    expect(r.match.game.peg.lead).toBe(-1);
  });

  test('it cannot be played with one card left', () => {
    const game = peggingState(['7S', '9H 2H'], { dealer: 1 });
    game.peg.played = [{ player: 1, card: parseCard('KD'), seq: 0 }];
    game.peg.count = 10;
    const m = matchWith(game, [['skip-the-line'], []]);
    expect(playableAugments(m, 0)).toEqual([]);
  });
});

describe("I'm the Captain Now", () => {
  const setup = (hands: string[][]) => {
    const game = peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' });
    game.crib = parseCards('5S 5H JC KS');
    return matchWith(game, hands);
  };

  test('the crib counts for the player who took it', () => {
    let m = setup([['captain'], []]);
    expect(windowBlockers(m)).toEqual([0]);
    const played = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'captain') }]);
    m = played.match;
    expect(cribOwnerOf(m.game)).toBe(0);
    m.game.phase = 'count';
    m.game.hands = [[], []];
    const r = apply(m, [{ type: 'count' }, { type: 'count' }, { type: 'count' }]);
    const crib = counted(r.events)[2];
    expect([crib.what, crib.player]).toEqual(['crib', 0]);
    expect(scores(r.events).at(-1)).toMatchObject({ player: 0, source: 'crib' });
  });

  test('the dealer cannot take their own crib, but can take it back', () => {
    let m = setup([['captain'], ['captain']]);
    // Only the non-dealer holds the game up: the dealer has nothing to play yet.
    expect(windowBlockers(m)).toEqual([0]);
    expect(playableAugments(m, 1)).toEqual([]);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'captain') }]).match;
    expect(windowBlockers(m)).toEqual([1]);
    m = apply(m, [{ type: 'augment', player: 1, uid: uidOf(m, 1, 'captain') }]).match;
    expect(cribOwnerOf(m.game)).toBe(1);
    expect(windowBlockers(m)).toEqual([]);
  });

  test('ownership goes back to the dealer on the next deal', () => {
    let m = setup([['captain'], []]);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'captain') }]).match;
    m.game.phase = 'roundEnd';
    m = apply(m, [{ type: 'nextRound' }, { type: 'deal' }]).match;
    expect(m.game.cribOwner).toBeNull();
    expect(cribOwnerOf(m.game)).toBe(m.game.dealer);
  });
});

describe('Sticky Fingers', () => {
  const start = () => matchWith(
    peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' }), [['sticky-fingers'], []],
  );

  test('a card is taken at random, and the game waits for one to be given back', () => {
    let m = start();
    const r = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'sticky-fingers') }]);
    m = r.match;
    const moved = r.events.find((e) => e.type === 'cardMoved') as Extract<GameEvent, { type: 'cardMoved' }>;
    expect([moved.from, moved.to]).toEqual([1, 0]);
    expect(m.game.hands[0]).toHaveLength(5);
    expect(m.game.hands[1]).toHaveLength(3);
    expect(m.game.kept[0]).toContain(moved.card);
    expect(m.aug.pending).toMatchObject({ kind: 'giveCard', player: 0, to: 1, taken: moved.card });
    expect(pendingInMatch(m)).toEqual([0]);
    expect(nextMatchAuto(m)).toBeNull();
    expect(playableAugments(m, 0)).toEqual([]);
    expect(() => apply(m, [{ type: 'play', player: 0, card: '2S' }])).toThrow(/give a card/);
    expect(() => apply(m, [{ type: 'give', player: 1, card: '7H' }])).toThrow(/no card to give/);
    expect(() => apply(m, [{ type: 'give', player: 0, card: '7C' }])).toThrow(/not in/);

    m = apply(m, [{ type: 'give', player: 0, card: '6H' }]).match;
    expect(m.aug.pending).toBeNull();
    expect(m.game.hands.map((h) => h.length)).toEqual([4, 4]);
    expect(m.game.kept[1].map((c) => c.id)).toContain('6H');
    expect(m.game.kept[0].map((c) => c.id)).not.toContain('6H');
    // The hands that are counted are the swapped ones.
    m = apply(m, [{ type: 'play', player: 0, card: m.game.hands[0][0].id }]).match;
    expect(m.game.peg.played).toHaveLength(1);
  });

  test('the taken card can be handed straight back', () => {
    let m = start();
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'sticky-fingers') }]).match;
    m = apply(m, [{ type: 'give', player: 0, card: m.aug.pending!.taken.id }]).match;
    expect(m.game.kept.map((h) => h.map((c) => c.id).sort())).toEqual([
      ['2S', '3S', '4S', '6H'], ['7H', '8H', '9H', 'KD'],
    ]);
  });

  test('the AI gives back the card its hand misses least', () => {
    let m = start();
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'sticky-fingers') }]).match;
    const give = chooseAugmentAction(m, 0)!;
    expect(give.type).toBe('give');
    // 2 3 4 is the run worth keeping: the six or the stolen card goes.
    expect(['2S', '3S', '4S']).not.toContain((give as { card: string }).card);
    expect(chooseAugmentAction(m, 1)).toBeNull();
  });
});

describe('Flush with Points', () => {
  const count = (hand: string, starter: string, crib: string | null, holder = 0) => {
    const game = peggingState([hand, '7C 8D 9H KD'], { dealer: holder, starter });
    game.crib = parseCards(crib ?? 'AC 2D 9S QH');
    let m = matchWith(game, holder === 0 ? [['flush-with-points'], []] : [[], ['flush-with-points']]);
    m = apply(m, [{ type: 'augment', player: holder, uid: uidOf(m, holder, 'flush-with-points') }]).match;
    m.game.phase = 'count';
    m.game.hands = [[], []];
    return counted(apply(m, [{ type: 'count' }, { type: 'count' }, { type: 'count' }]).events);
  };
  const flushOf = (c: ReturnType<typeof counted>[number]) =>
    c.breakdown.items.filter((i) => i.augment === 'flush-with-points').map(itemText);

  test('three of a suit pays 3, counting the starter', () => {
    const hand = count('2H 4H 9S KC', '6H', null).find((c) => c.what === 'hand' && c.player === 0)!;
    expect(flushOf(hand)).toEqual(['Flush with Points: flush of 3 for 3']);
    expect(hand.breakdown.items.find((i) => i.augment)!.cards.map((c) => c.id)).toEqual(['2H', '4H', '6H']);
  });

  test('four pays 8 and five pays 15, in place of the usual flush', () => {
    const four = count('2H 4H 6H 8H', 'KS', null).find((c) => c.what === 'hand' && c.player === 0)!;
    expect(flushOf(four)).toEqual(['Flush with Points: flush of 4 for 8']);
    expect(four.breakdown.items.some((i) => i.kind === 'flush')).toBe(false);
    expect(four.natural).toBe(4);
    const five = count('2H 4H 6H 8H', 'KH', null).find((c) => c.what === 'hand' && c.player === 0)!;
    expect(five.breakdown.total).toBe(15);
  });

  test('two of a suit is nothing, and the other player is not affected', () => {
    const events = count('2H 4H 9S KC', '6D', null);
    expect(flushOf(events.find((c) => c.player === 0 && c.what === 'hand')!)).toEqual([]);
    const other = count('2S 4D 9S KC', '6H', null).find((c) => c.what === 'hand' && c.player === 1)!;
    expect(flushOf(other)).toEqual([]);
  });

  test('the crib counts too, whether or not the starter matches', () => {
    const crib = count('2S 4D 9S KC', 'KD', '2H 4H 8H QH').find((c) => c.what === 'crib')!;
    expect(crib.natural).toBe(0);
    expect(flushOf(crib)).toEqual(['Flush with Points: flush of 4 for 8']);
  });
});

describe('Finders Keepers', () => {
  const dealt = (seed = 3) => {
    let m = createMatch({ seed }, { enabled: true, pool: ['finders-keepers'] });
    m = apply(m, [{ type: 'cutForDeal' }, { type: 'deal' }]).match;
    return m;
  };

  test('the player throws one card, the pack fills the crib, and the hand counts without the starter', () => {
    let m = dealt();
    const uid = uidOf(m, 0, 'finders-keepers');
    expect(playableAugments(m, 0).map((h) => h.uid)).toContain(uid);
    expect(blockingWindow(m.game)).toBeNull();
    m = apply(m, [{ type: 'augment', player: 0, uid }]).match;
    expect(discardNeed(m.game, 0)).toBe(1);
    expect(discardNeed(m.game, 1)).toBe(2);
    expect(() => apply(m, [{ type: 'discard', player: 0, cards: m.game.hands[0].slice(0, 2).map((c) => c.id) }]))
      .toThrow(/exactly 1 card/);
    const deckBefore = m.game.deck.length;
    m = apply(m, [
      { type: 'discard', player: 0, cards: [m.game.hands[0][0].id] },
      { type: 'discard', player: 1, cards: m.game.hands[1].slice(0, 2).map((c) => c.id) },
    ]).match;
    expect(m.game.phase).toBe('cut');
    expect(m.game.kept.map((h) => h.length)).toEqual([5, 4]);
    expect(m.game.crib).toHaveLength(4);
    expect(m.game.deck).toHaveLength(deckBefore - 1);

    m.aug.hands = [[], []];
    m = apply(m, [{ type: 'cut' }]).match;
    m.game.phase = 'count';
    m.game.hands = [[], []];
    const events = counted(apply(m, [{ type: 'count' }, { type: 'count' }, { type: 'count' }]).events);
    const mine = events.find((c) => c.what === 'hand' && c.player === 0)!;
    expect(mine.cards).toHaveLength(5);
    expect(mine.starters).toEqual([]);
    expect(events.find((c) => c.what === 'hand' && c.player === 1)!.starters).toHaveLength(1);
    expect(events.find((c) => c.what === 'crib')!.starters).toHaveLength(1);
  });

  test('it cannot be played after the throw, or twice', () => {
    let m = dealt();
    m.aug.hands[0].push({ uid: 999, id: 'finders-keepers' });
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'finders-keepers') }]).match;
    expect(playableAugments(m, 0)).toEqual([]);
    m = apply(m, [{ type: 'discard', player: 0, cards: [m.game.hands[0][0].id] }]).match;
    expect(playableAugments(m, 0)).toEqual([]);
  });

  test('a whole game with five-card hands still finishes', () => {
    let m = createMatch({ seed: 11 }, { enabled: true, pool: ['finders-keepers'] });
    let rng = seedRng(5);
    for (let guard = 0; m.game.phase !== 'gameOver'; guard++) {
      if (guard > 5000) throw new Error('did not finish');
      let action: MatchAction | null = nextMatchAuto(m);
      if (!action) [action, rng] = chooseMatchAction(m, pendingInMatch(m)[0], 'easy', rng);
      m = applyMatchAction(m, action).match;
    }
    expect(Math.max(...m.game.scores)).toBe(121);
  });
});

describe('Mitosis', () => {
  test('a second starter is cut and everyone counts with both', () => {
    const game = peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' });
    game.crib = parseCards('5S 5H JC KS');
    game.deck = parseCards('5D');
    let m = matchWith(game, [['mitosis', 'mitosis'], []]);
    const r = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'mitosis') }]);
    m = r.match;
    expect(r.events).toContainEqual({ type: 'starter', card: parseCard('5D'), extra: true });
    expect(m.game.starter!.id).toBe('QC');
    expect(m.game.extraStarter!.id).toBe('5D');
    // One second starter is the limit.
    expect(playableAugments(m, 0)).toEqual([]);
    m.game.phase = 'count';
    m.game.hands = [[], []];
    const events = counted(apply(m, [{ type: 'count' }, { type: 'count' }, { type: 'count' }]).events);
    expect(events.map((c) => c.starters.map((s) => s.id))).toEqual([['QC', '5D'], ['QC', '5D'], ['QC', '5D']]);
    // 2 3 4 6 + Q 5: run 2-3-4-5-6 is 5, fifteens 4+6+5, 2+3+Q, 5+Q, 4+5+6, 2+3+4+6 ...
    expect(events[0].breakdown.items.find((i) => i.kind === 'run')!.label).toBe('Run of 5');
  });

  test('a jack as the second starter is his heels for the dealer', () => {
    const game = peggingState(['2S 3S 4S 6H', '7H 8H 9H KD'], { dealer: 1, starter: 'QC' });
    game.deck = parseCards('JD');
    const m = matchWith(game, [['mitosis'], []]);
    const r = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, 'mitosis') }]);
    expect(scores(r.events)).toMatchObject([{ player: 1, source: 'heels', points: 2 }]);
  });
});

describe('Photo Finish', () => {
  // Player 0 counts first: 14 in hand. Player 1 deals: 16 in hand and 12 in the crib.
  const atCount = (start: number[], holder: number | null) => {
    const game = peggingState(['5S 5H 10D JC', '4C 5C 6C 5D'], { dealer: 1, starter: 'KD', scores: start });
    game.crib = parseCards('7H 8H 8D 9S');
    let m = matchWith(game, holder === null ? [[], []] : holder === 0 ? [['photo-finish'], []] : [[], ['photo-finish']]);
    if (holder !== null) m = apply(m, [{ type: 'augment', player: holder, uid: uidOf(m, holder, 'photo-finish') }]).match;
    m.game.phase = 'count';
    m.game.hands = [[], []];
    return m;
  };
  const countAll = (m: Match) => {
    const events: MatchEvent[] = [];
    let now = m;
    while (now.game.phase === 'count') {
      const step = applyMatchAction(now, { type: 'count' });
      now = step.match;
      events.push(...step.events);
    }
    return { match: now, events };
  };

  test('without it the first to 121 wins on the spot', () => {
    const r = countAll(atCount([118, 105], null));
    expect(r.match.game.phase).toBe('gameOver');
    expect(r.match.game.winner).toBe(0);
    expect(r.match.game.scores).toEqual([121, 105]);
    expect(counted(r.events)).toHaveLength(1);
  });

  test('with it everything is counted and the higher total wins', () => {
    const r = countAll(atCount([118, 105], 1));
    expect(counted(r.events).map((c) => c.breakdown.total)).toEqual([14, 16, 12]);
    expect(r.match.game.scores).toEqual([132, 133]);
    expect(r.match.game.reached).toEqual([0, 1]);
    expect(r.events.filter((e) => e.type === 'targetReached')).toEqual([
      { type: 'targetReached', team: 0, total: 132 },
      { type: 'targetReached', team: 1, total: 121 },
    ]);
    expect(r.match.game.phase).toBe('gameOver');
    expect(r.match.game.winner).toBe(1);
    expect(r.events.filter((e) => e.type === 'gameOver')).toHaveLength(1);
  });

  test('level totals go to whoever got there first', () => {
    const r = countAll(atCount([118, 104], 0));
    expect(r.match.game.scores).toEqual([132, 132]);
    expect(r.match.game.winner).toBe(0);
  });

  test('pegging carries on past 121', () => {
    const game = peggingState(['7S 8S', '8H 9C'], { dealer: 1, scores: [120, 100] });
    let m = matchWith(game, [[], ['photo-finish', 'photo-finish']]);
    m = apply(m, [{ type: 'augment', player: 1, uid: uidOf(m, 1, 'photo-finish') }]).match;
    // A second copy has nothing to add.
    expect(playableAugments(m, 1)).toEqual([]);
    const r = apply(m, [
      { type: 'play', player: 0, card: '7S' }, { type: 'play', player: 1, card: '8H' },
      { type: 'play', player: 0, card: '8S' },
    ]);
    expect(r.match.game.phase).toBe('pegging');
    // A pair for 2, and a go: the other player's nine does not fit.
    expect(r.match.game.scores).toEqual([123, 102]);
    expect(r.events).toContainEqual({ type: 'targetReached', team: 0, total: 123 });
  });

  test('if nobody gets there the round just ends, and the rule ends with it', () => {
    let m = countAll(atCount([50, 50], 0)).match;
    expect(m.game.phase).toBe('roundEnd');
    expect(m.game.playOut).toBe(true);
    m = apply(m, [{ type: 'nextRound' }, { type: 'deal' }]).match;
    expect(m.game.playOut).toBe(false);
    expect(m.aug.active).toEqual([]);
  });
});

describe('Twinsies and Suit Up', () => {
  const count = (id: string, hand: string, starter: string, second?: string) => {
    const game = peggingState([hand, '7C 8D 9H KD'], { dealer: 1, starter });
    game.crib = parseCards('AC 2D 9S QH');
    if (second) game.extraStarter = parseCard(second);
    let m = matchWith(game, [[id], []]);
    m = apply(m, [{ type: 'augment', player: 0, uid: uidOf(m, 0, id) }]).match;
    m.game.phase = 'count';
    m.game.hands = [[], []];
    return counted(apply(m, [{ type: 'count' }, { type: 'count' }, { type: 'count' }]).events);
  };
  const paid = (c: ReturnType<typeof counted>[number]) => c.breakdown.items.filter((i) => i.augment).map(itemText);

  test('Twinsies pays half the number, rounded up, for each card that matches the starter', () => {
    const [mine, theirs, crib] = count('twinsies', '7S 7D 2H KC', '7H');
    expect(paid(mine)).toEqual(['Twinsies: 7 matches the starter for 4', 'Twinsies: 7 matches the starter for 4']);
    expect(mine.breakdown.total).toBe(mine.natural + 8);
    // Nobody else, and not the crib.
    expect(paid(theirs)).toEqual([]);
    expect(paid(crib)).toEqual([]);
  });

  test('Twinsies: an ace pays 1, a face card 5, and no match pays nothing', () => {
    expect(paid(count('twinsies', 'AS 4D 8H QC', 'AD')[0])).toEqual(['Twinsies: A matches the starter for 1']);
    expect(paid(count('twinsies', 'AS 4D 8H QC', 'QD')[0])).toEqual(['Twinsies: Q matches the starter for 5']);
    expect(paid(count('twinsies', 'AS 4D 8H QC', '3D')[0])).toEqual([]);
  });

  test('Twinsies counts a second starter too', () => {
    expect(paid(count('twinsies', '3S 4D 9H QC', '3D', '9C')[0])).toEqual([
      'Twinsies: 3 matches the starter for 2', 'Twinsies: 9 matches the starter for 5',
    ]);
  });

  test('Suit Up pays 8 for one of each suit in hand', () => {
    const [mine, theirs] = count('suit-up', '2S 4H 6D QC', '9S');
    expect(paid(mine)).toEqual(['Suit Up: all four suits for 8']);
    expect(mine.breakdown.total).toBe(mine.natural + 8);
    // The other hand has four suits as well, but did not play it.
    expect(paid(theirs)).toEqual([]);
  });

  test('Suit Up does not count the starter', () => {
    expect(paid(count('suit-up', '2S 4S 6D QC', '9H')[0])).toEqual([]);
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

});

describe('holding three', () => {
  /** A round just dealt, with these augments already in hand before it. */
  function dealtWith(hands: string[][], next: string[]): Match {
    const m = matchWith({ ...createMatch({ seed: 5 }).game, phase: 'deal' }, hands);
    m.aug.deck = [...next];
    return apply(m, [{ type: 'deal' }]).match;
  }
  const three = ['recut', 'mitosis', 'suit-up'];

  test('a fourth augment is drawn, and must be answered by dropping one before the throw', () => {
    let m = dealtWith([three, []], ['captain', 'twinsies']);
    // Whoever is dealt to first draws first: either way seat 0 now holds four.
    expect(m.aug.hands[0]).toHaveLength(4);
    expect(dropNeed(m, 0)).toBe(1);
    expect(dropNeed(m, 1)).toBe(0);
    expect(pendingInMatch(m)).toEqual([0, 1]);
    const throwTwo: MatchAction = { type: 'discard', player: 0, cards: m.game.hands[0].slice(0, 2).map((c) => c.id) };
    expect(() => apply(m, [throwTwo])).toThrow(/drop an augment/);
    const gone = uidOf(m, 0, 'recut');
    const r = apply(m, [{ type: 'drop', player: 0, uids: [gone] }]);
    m = r.match;
    expect(r.events).toEqual([{ type: 'augmentDropped', player: 0, uid: gone, id: 'recut' }]);
    expect(m.aug.hands[0]).toHaveLength(3);
    expect(m.aug.discard).toContain('recut');
    expect(() => apply(m, [throwTwo])).not.toThrow();
  });

  test('the new one can be the one dropped, and the other player does not wait', () => {
    const m = dealtWith([three, []], ['captain', 'captain']);
    expect(apply(m, [{ type: 'drop', player: 0, uids: [uidOf(m, 0, 'captain')] }]).match.aug.hands[0].map((h) => h.id)).toEqual(three);
    const other: MatchAction = { type: 'discard', player: 1, cards: m.game.hands[1].slice(0, 2).map((c) => c.id) };
    expect(() => apply(m, [other])).not.toThrow();
  });

  test('nothing can be played until the hand is down to three', () => {
    const m = dealtWith([['finders-keepers', 'recut', 'mitosis'], []], ['captain', 'captain']);
    expect(playableAugments(m, 0)).toEqual([]);
    const after = apply(m, [{ type: 'drop', player: 0, uids: [uidOf(m, 0, 'recut')] }]).match;
    expect(playableAugments(after, 0).map((h) => h.id)).toEqual(['finders-keepers']);
  });

  test('only the right number, once each, and only when there are too many', () => {
    const m = dealtWith([three, []], ['captain', 'captain']);
    const [a, b] = m.aug.hands[0].map((h) => h.uid);
    expect(() => apply(m, [{ type: 'drop', player: 0, uids: [] }])).toThrow(/exactly 1/);
    expect(() => apply(m, [{ type: 'drop', player: 0, uids: [a, b] }])).toThrow(/exactly 1/);
    expect(() => apply(m, [{ type: 'drop', player: 0, uids: [9999] }])).toThrow(/not in hand/);
    expect(() => apply(m, [{ type: 'drop', player: 1, uids: [m.aug.hands[1][0].uid] }])).toThrow(/nothing to drop/);
  });

  test('a bonus augment won at the count waits for the next deal, when two must go', () => {
    const game = peggingState(['2S 4H 6D 8C', '5H 5D 5C JS'], { dealer: 1, starter: 'KS' });
    game.phase = 'count';
    game.crib = parseCards('AS 3D 9H KC');
    let m = matchWith(game, [three, []]);
    m.aug.deck = ['double-down', 'captain', 'twinsies'];
    m = apply(m, [{ type: 'count' }]).match;
    expect(m.aug.hands[0]).toHaveLength(4);
    expect(dropNeed(m, 0)).toBe(0);
    m = apply(m, [{ type: 'count' }, { type: 'count' }, { type: 'nextRound' }, { type: 'deal' }]).match;
    expect(m.aug.hands[0]).toHaveLength(5);
    expect(dropNeed(m, 0)).toBe(2);
    expect(() => apply(m, [{ type: 'drop', player: 0, uids: [m.aug.hands[0][0].uid, m.aug.hands[0][0].uid] }])).toThrow(/exactly 2/);
  });

  test('the AI drops what is worth least, counting a second copy for less', () => {
    const m = dealtWith([['captain', 'suit-up', 'shoot-the-moon'], []], ['mitosis', 'mitosis']);
    expect(chooseAugmentAction(m, 0)).toEqual({ type: 'drop', player: 0, uids: [uidOf(m, 0, 'shoot-the-moon')] });
    const twins = dealtWith([['recut', 'skip-the-line', 'recut'], []], ['captain', 'captain']);
    expect(chooseAugmentAction(twins, 0)).toEqual({ type: 'drop', player: 0, uids: [twins.aug.hands[0][2].uid] });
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

  test('keeps one of each suit when it holds Suit Up', () => {
    const setup = (held: string[]) => {
      let m = createMatch({ seed: 5 }, { enabled: true });
      m = apply(m, [{ type: 'cutForDeal' }, { type: 'deal' }]).match;
      m.game.hands[0] = parseCards('2S 9S 4H QD KC 7S');
      return matchWith(m.game, [held, []]);
    };
    const keptBy = (m: Match) => {
      const [action] = chooseMatchAction(m, 0, 'medium', seedRng(1));
      if (action.type !== 'discard') throw new Error(`expected a discard, got ${action.type}`);
      return m.game.hands[0].filter((c) => !action.cards.includes(c.id));
    };
    expect(keptBy(setup([])).map((c) => c.id)).toEqual(['2S', '9S', '4H', 'QD']);
    expect(keptBy(setup(['suit-up'])).map((c) => c.id)).toEqual(['2S', '4H', 'QD', 'KC']);
    // After the cut it is played only when the hand has the suits.
    const cut = (hand: string) => matchWith(peggingState([hand, '2C 3C 4C 6C'], { dealer: 1 }), [['suit-up'], []]);
    expect(chooseAugmentAction(cut('5S 5H 2D 9C'), 0)).toMatchObject({ type: 'augment' });
    expect(chooseAugmentAction(cut('5S 5H 10S JS'), 0)).toEqual({ type: 'pass', player: 0 });
  });

  test('plays Twinsies on a match worth having', () => {
    const cut = (hand: string) =>
      matchWith(peggingState([hand, '2C 3C 4C 6C'], { dealer: 1, starter: '9D' }), [['twinsies'], []]);
    expect(chooseAugmentAction(cut('9S 5H 2D KC'), 0)).toMatchObject({ type: 'augment' });
    expect(chooseAugmentAction(cut('8S 5H 2D KC'), 0)).toEqual({ type: 'pass', player: 0 });
  });

  test('asks for a Photo Finish when it would lose the race but win the count', () => {
    const setup = (scores: number[], holder: number) => {
      const game = peggingState(['2C 3C 4C 6C', '5S 5H 10D JC'], { dealer: 1, starter: 'KD', scores });
      return matchWith(game, holder === 0 ? [['photo-finish'], []] : [[], ['photo-finish']]);
    };
    // The dealer has 14 in hand and a crib to come; the other player needs 7 and counts first.
    expect(chooseAugmentAction(setup([114, 108], 1), 1)).toMatchObject({ type: 'augment' });
    // Nobody is near the end.
    expect(chooseAugmentAction(setup([80, 90], 1), 1)).toEqual({ type: 'pass', player: 1 });
    // Counting first and about to go out: leave well alone.
    expect(chooseAugmentAction(setup([118, 110], 0), 0)).toEqual({ type: 'pass', player: 0 });
  });
});

describe('simulation with augments', () => {
  test('games finish, augments get played, and the run is repeatable', () => {
    const options = { games: 60, seed: 1, levels: ['medium', 'hard'] as ['medium', 'hard'], augments: { enabled: true } };
    const a = simulate(options);
    const b = simulate(options);
    expect(b.results).toEqual(a.results);
    expect(a.results.every((r) => Math.max(...r.scores) >= 121)).toBe(true);
    expect(a.summary.augments['double-down'].playedPerGame).toBeGreaterThan(1);
    expect(a.summary.augments['double-down'].pointsPerPlay).toBeGreaterThan(1);
    expect(Object.keys(a.summary.augments).sort()).toEqual([...ALL_AUGMENT_IDS].sort());
  }, 60000);

  test('a vanilla run reports no augments', () => {
    const { summary } = simulate({ games: 10, seed: 1, levels: ['medium', 'medium'] });
    expect(summary.augments).toEqual({});
    expect(summary.heldAtEnd).toBe(0);
  });
});
