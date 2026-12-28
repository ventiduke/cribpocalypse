// Progress: points for playing, and one track of rewards. The track, the
// points and the feats are data, in data/progress.json. Nothing here knows
// about the screen or where progress is kept.

import data from '../../data/progress.json';

/** What a step gives: an augment, or one part of a theme. Never a whole theme: its parts are collected one by one. */
export type Reward = { kind: 'augment' | 'board' | 'cards' | 'table' | 'effects'; id: string };

export interface Step {
  /** 1 for the first. */
  number: number;
  /** Points needed in all to reach it. */
  at: number;
  reward: Reward;
}

type Test = string | boolean | number | { min?: number; max?: number };

/** Something worth points the first time it is done. */
export interface Feat {
  id: string;
  name: string;
  text: string;
  points: number;
  /** Every one of these must hold. */
  when: Record<string, Test>;
}

/** What is known when something ends: a game, a lesson or a drill. Whatever is left out is not known. */
export interface Facts {
  won?: boolean;
  /** The computer's level, or `online` for a friend. */
  level?: string;
  /** 0, 1 or 2: how badly the loser was beaten. */
  skunk?: number;
  margin?: number;
  bestHand?: number;
  pegging?: number;
  houseRules?: number;
  augments?: boolean;
  ownDeck?: boolean;
  /** At a big table: how many players finished behind. Each is worth a little, so coming second pays too. */
  beaten?: number;
  lessons?: number;
  speedCount?: number;
  discardTrainer?: number;
}

export interface Progress {
  points: number;
  /** Feats done, by id. */
  feats: string[];
  /** Lessons that have paid, by id. */
  lessons: string[];
  /** The last few games that have paid, so none pays twice. */
  games: string[];
  /** Games won, by the computer's level (`online` for friends). They open the harder levels. */
  wins: Record<string, number>;
  /** How many steps the player has been shown as reached. */
  seen: number;
}

export interface Earned {
  points: number;
  lines: { text: string; points: number }[];
  /** Steps reached by it. */
  steps: Step[];
  /** Difficulty levels opened by it. */
  levels: string[];
}

export const FEATS = data.feats as unknown as Feat[];
export const START = data.start;

const KINDS = ['augment', 'board', 'cards', 'table', 'effects'] as const;

let sum = 0;
export const TRACK: Step[] = (data.track as unknown as ({ cost: number } & Partial<Record<Reward['kind'], string>>)[]).map((step, i) => {
  const kind = KINDS.find((k) => step[k] !== undefined);
  if (!kind) throw new Error(`Step ${i + 1} gives nothing`);
  sum += step.cost;
  return { number: i + 1, at: sum, reward: { kind, id: step[kind]! } };
});

export const newProgress = (): Progress => ({ points: 0, feats: [], lessons: [], games: [], wins: {}, seen: 0 });

/** A difficulty level that has to be opened: win this many games against the one before. */
export interface LevelLock { level: string; beat: string; wins: number }
export const LEVEL_LOCKS: LevelLock[] = data.levels;

/** What opens this level, and how far along that is. Null if it is open. */
export function levelLock(level: string, wins: Record<string, number>): (LevelLock & { done: number }) | null {
  const lock = LEVEL_LOCKS.find((l) => l.level === level);
  const done = lock ? wins[lock.beat] ?? 0 : 0;
  return lock && done < lock.wins ? { ...lock, done } : null;
}

/** How many steps have been reached. */
export const stepsReached = (points: number): number => TRACK.filter((step) => step.at <= points).length;

/** The step being worked towards, and how far along: null once the track is done. */
export function towards(points: number): { step: Step; done: number; of: number } | null {
  const reached = stepsReached(points);
  const step = TRACK[reached];
  if (!step) return null;
  const from = reached > 0 ? TRACK[reached - 1].at : 0;
  return { step, done: points - from, of: step.at - from };
}

const rewards = (points: number): Reward[] => TRACK.slice(0, stepsReached(points)).map((step) => step.reward);

/** The augments a player with these points may put in a deck. */
export function augmentsOwned(points: number): Set<string> {
  return new Set([...START.augments, ...rewards(points).filter((r) => r.kind === 'augment').map((r) => r.id)]);
}

/** Whether a player with these points may use this part of a theme. */
export function lookOwned(points: number, theme: string, part: string): boolean {
  return theme === START.theme || rewards(points).some((r) => r.id === theme && r.kind === part);
}

/** The step that gives this: an augment, or a part of a theme. */
export function stepFor(id: string, part = 'augment'): Step | undefined {
  return TRACK.find(({ reward }) => reward.id === id && reward.kind === part);
}

function holds(test: Test, fact: unknown): boolean {
  if (typeof test !== 'object') return fact === test;
  return typeof fact === 'number' && fact >= (test.min ?? -Infinity) && fact <= (test.max ?? Infinity);
}

type Doing = { type: 'game'; id: string; facts: Facts } | { type: 'lesson'; id: string; name: string } | { type: 'drill'; facts: Facts };

/** Pays for something done. Null if it pays nothing: it was paid for before, or was not worth anything. */
export function earn(before: Progress, doing: Doing): { progress: Progress; earned: Earned } | null {
  const lines: Earned['lines'] = [];
  const progress = { ...before };
  let facts: Facts = {};
  if (doing.type === 'game') {
    if (!doing.id || before.games.includes(doing.id)) return null;
    facts = doing.facts;
    progress.games = [...before.games, doing.id].slice(-20);
    if (facts.won && facts.level) progress.wins = { ...before.wins, [facts.level]: (before.wins[facts.level] ?? 0) + 1 };
    lines.push({ text: 'Game finished', points: data.points.finish });
    const win = (data.points.win as Record<string, number>)[facts.level ?? ''] ?? 0;
    if (facts.won && win > 0) lines.push({ text: 'You won', points: win });
    if (facts.beaten) lines.push({ text: `Ahead of ${facts.beaten}`, points: facts.beaten * data.points.beaten });
  } else if (doing.type === 'lesson') {
    if (before.lessons.includes(doing.id)) return null;
    progress.lessons = [...before.lessons, doing.id];
    lines.push({ text: doing.name, points: data.points.lesson });
  } else {
    facts = doing.facts;
  }
  const known: Record<string, unknown> = { ...facts, lessons: progress.lessons.length };
  const feats = FEATS.filter((feat) => !before.feats.includes(feat.id)
    && Object.entries(feat.when).every(([name, test]) => holds(test, known[name])));
  progress.feats = [...before.feats, ...feats.map((feat) => feat.id)];
  lines.push(...feats.map((feat) => ({ text: feat.name, points: feat.points })));
  if (lines.length === 0) return null;
  const points = lines.reduce((total, line) => total + line.points, 0);
  progress.points = before.points + points;
  return { progress, earned: {
    points, lines, steps: TRACK.slice(stepsReached(before.points), stepsReached(progress.points)),
    levels: LEVEL_LOCKS.filter(({ level }) => levelLock(level, before.wins) && !levelLock(level, progress.wins)).map(({ level }) => level),
  } };
}
