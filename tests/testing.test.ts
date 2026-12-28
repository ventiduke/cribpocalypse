import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { STARTER_DECK } from '../src/augments';
import { BIG_BRAIN } from '../src/ai/big';
import { owed, runBig } from '../src/big';
import { TRACK, stepsReached } from '../src/progress';
import { loadProgress, payBig, payGame } from '../src/ui/progress';
import { gameReport } from '../src/ui/report';
import { DEFAULT_SETTINGS, saveDecks } from '../src/ui/storage';
import { levelsOpen } from '../src/ui/levels';
import { gameHolding, giveLevel, givePoints, madeBig, madeGame, makeNew } from '../src/ui/testing';

const settings = { ...DEFAULT_SETTINGS, level: 'easy' as const };
const deck = STARTER_DECK.cards;

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); },
    removeItem: (key: string) => { kept.delete(key); }, key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('testing tools', () => {
  test.each(['won', 'lost'] as const)('a game that was %s pays its points, and is not reported', (wanted) => {
    const s = madeGame(wanted, settings, 5, 'a', deck, 1);
    expect(s.game.phase).toBe('gameOver');
    expect(s.game.winner === 0).toBe(wanted === 'won');
    expect(gameReport(s, settings, 2)).toBeNull();
    expect(payGame(s, 'easy', false)!.points).toBeGreaterThan(0);
  });

  test('a game near its end can be played on', () => {
    const s = madeGame('nearly', settings, 5, 'a', deck, 1);
    expect(s.game.phase).toBe('roundEnd');
    expect(s.counting).toBeNull();
    expect(Math.max(...s.game.scores)).toBeGreaterThanOrEqual(95);
  });

  test('the same at a big table, with the player in their own seat', () => {
    const big = { ...settings, players: 5 };
    const won = madeBig('won', big, 5, 'b', deck, 'You');
    expect(won.state).toMatchObject({ phase: 'over', winner: 0 });
    expect(won.names).toHaveLength(5);
    expect(payBig('b', won.state, 0, 'easy', false)!.points).toBeGreaterThan(0);
    const nearly = madeBig('nearly', big, 5, 'c', deck, 'You').state;
    expect(nearly.phase).not.toBe('over');
    // It comes to rest waiting for the player, as any game does.
    const rest = runBig(nearly, BIG_BRAIN).at(-1) ?? nearly;
    expect(owed(rest)).toContain(0);
  });

  test('a game starts with the augment in hand', () => {
    const s = gameHolding('captain', settings, 5, 'a', deck, 1);
    expect(s.aug.hands[0].map((held) => held.id)).toEqual(['captain']);
    expect(s.aug.hands[1]).toEqual([]);
  });

  test('points go up a step at a time, to the end, and back to none', () => {
    expect(stepsReached(givePoints('next'))).toBe(1);
    expect(stepsReached(givePoints('next'))).toBe(2);
    expect(stepsReached(givePoints('all'))).toBe(TRACK.length);
    expect(givePoints('next')).toBe(givePoints('all'));
    expect(givePoints('none')).toBe(0);
    expect(loadProgress().points).toBe(0);
  });

  test('difficulty levels can be opened one at a time, and locked again', () => {
    expect([...levelsOpen(false)]).toEqual(['easy']);
    giveLevel('next');
    expect([...levelsOpen(false)]).toEqual(['easy', 'medium']);
    giveLevel('next');
    giveLevel('next');
    expect([...levelsOpen(false)]).toEqual(['easy', 'medium', 'hard']);
    giveLevel('none');
    expect([...levelsOpen(false)]).toEqual(['easy']);
    expect(levelsOpen(true).size).toBe(3);
  });

  test('a phone made new forgets the player, but not notes that are still to be sent', () => {
    givePoints(100);
    saveDecks({ active: 1, decks: [deck] });
    kept.set('cribpocalypse:v2', '{}');
    kept.set('cribpocalypse:outbox:v1', '[]');
    kept.set('someone-elses', 'x');
    kept.set('cribpocalypse:name', 'Ann');
    kept.set('cribpocalypse:survey:v1', '{}');
    makeNew();
    expect([...kept.keys()].sort()).toEqual(['cribpocalypse:outbox:v1', 'cribpocalypse:survey:v1', 'someone-elses']);
  });
});
