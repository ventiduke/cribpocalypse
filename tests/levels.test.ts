// The harder levels are opened by winning, and a player has one name everywhere.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import testers from '../data/testers.json';
import { FEEDBACK_LIMITS } from '../src/cloud';
import { AI_LEVELS } from '../src/ai';
import { LEVEL_LOCKS, earn, levelLock, newProgress } from '../src/progress';
import { easier, levelFor, levelsOpen } from '../src/ui/levels';
import { loadProgress, saveProgress } from '../src/ui/progress';
import { DEFAULT_SETTINGS, loadName, loadNoteName, nameAsked, saveName, saveNoteName, suggestedName } from '../src/ui/storage';
import { ANSWER_LIMIT, QUESTIONS, loadAnswers, saveAnswers, surveyText } from '../src/ui/survey';

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } });
});
afterEach(() => vi.unstubAllGlobals());

const play = (games: { won: boolean; level: string }[]) => games.reduce(({ progress }, facts, i) => earn(progress, { type: 'game', id: `g${i}`, facts })!, { progress: newProgress(), earned: { levels: [] as string[] } });
const times = (n: number, game: { won: boolean; level: string }) => Array.from({ length: n }, () => game);

describe('difficulty levels', () => {
  test('a new player starts at a level that is open, and every other can be reached', () => {
    expect([...levelsOpen(false)]).toEqual(['easy']);
    expect(levelsOpen(false).has(DEFAULT_SETTINGS.level)).toBe(true);
    const open = new Set(['easy']);
    for (const { level, beat, wins } of LEVEL_LOCKS) { expect(open.has(beat) && wins > 0).toBe(true); open.add(level); }
    expect([...open]).toEqual([...AI_LEVELS]);
  });
  test('three wins against Easy open Normal, and say so once', () => {
    const two = play(times(2, { won: true, level: 'easy' }));
    expect(levelLock('medium', two.progress.wins)).toMatchObject({ beat: 'easy', wins: 3, done: 2 });
    const three = earn(two.progress, { type: 'game', id: 'x', facts: { won: true, level: 'easy' } })!;
    expect(three.earned.levels).toEqual(['medium']);
    expect(levelLock('medium', three.progress.wins)).toBeNull();
    expect(levelLock('hard', three.progress.wins)).not.toBeNull();
    expect(earn(three.progress, { type: 'game', id: 'y', facts: { won: true, level: 'easy' } })!.earned.levels).toEqual([]);
  });
  test('losses and games with friends open nothing', () => {
    const { wins } = play([...times(5, { won: false, level: 'easy' }), ...times(5, { won: true, level: 'online' })]).progress;
    expect(levelLock('medium', wins)).not.toBeNull();
  });
  test('whoever played before there were locks keeps every level', () => {
    kept.set('cribpocalypse:progress:v1', JSON.stringify({ points: 40, feats: [], lessons: [], games: ['a'], seen: 1 }));
    expect(levelsOpen(false).size).toBe(3);
    saveProgress(loadProgress());
    expect(levelsOpen(false).size).toBe(3);
  });
  test('a level that is not open gives way to the strongest that is', () => {
    expect(levelFor('hard', false)).toBe('easy');
    expect(levelFor('hard', true)).toBe('hard');
    expect(easier('hard', 'medium')).toBe('medium');
    expect(easier('easy', 'hard')).toBe('easy');
  });
});

describe('the player\'s name', () => {
  test('is asked for once, even if the answer is nothing', () => {
    expect(nameAsked()).toBe(false);
    saveName('');
    expect(nameAsked()).toBe(true);
    saveName('  Ann   Lee ');
    expect(loadName()).toBe('Ann Lee');
    expect(loadNoteName()).toBe('Ann Lee');
  });
  test('carries over from the leaderboards, and can still be taken away', () => {
    kept.set('cribpocalypse:board-name', 'Ann');
    expect([nameAsked(), loadName()]).toEqual([true, 'Ann']);
    saveName('');
    expect(loadName()).toBe('');
  });
  test('given on a playtest note is only offered, never made public by itself', () => {
    saveNoteName('Ann from work');
    expect([loadName(), nameAsked(), suggestedName()]).toEqual(['', false, 'Ann from work']);
  });
});

describe('the testers\' guide', () => {
  test('its buttons lead somewhere, and what it says about unlocking is true', () => {
    const parts = testers.sections.flatMap((s) => s.parts as { go?: string; text?: string }[]);
    for (const { go } of parts) if (go) expect(testers.go).toHaveProperty(go);
    expect(parts.some(({ text }) => text?.includes(`win ${LEVEL_LOCKS[0].wins} games against Easy`))).toBe(true);
  });
  test('says whole sentences, in the words the rules allow', () => {
    const said = testers.sections.flatMap((s) => (s.parts as { text?: string; steps?: string[]; list?: string[][] }[])
      .flatMap((p) => [p.text, ...(p.steps ?? []), ...(p.list ?? []).map((l) => l[1])])).filter((t) => t !== undefined);
    expect(said.length).toBeGreaterThan(30);
    expect(said.filter((t) => !/[.!?]$/.test(t) || /\b(pack|pays|starter)\b/.test(t))).toEqual([]);
  });
  test('every answer fits in one note, and is kept until it is sent', () => {
    const full = Object.fromEntries(QUESTIONS.map((q) => [q.id, q.answers ? [...q.answers].sort((a, b) => b.length - a.length)[0] : 'x'.repeat(ANSWER_LIMIT)]));
    expect(surveyText(full).length).toBeLessThanOrEqual(FEEDBACK_LIMITS.text);
    expect(surveyText({ fun: 'Yes', speed: ' ' })).toBe('fun: Yes');
    saveAnswers({ fun: 'Yes' });
    expect(loadAnswers()).toEqual({ fun: 'Yes' });
  });
});
