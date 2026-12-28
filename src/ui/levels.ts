// How strong the computer is: what each level is called, and which ones this
// player has opened. The wins it takes are in data/progress.json.

import { AI_LEVELS, AiLevel } from '../ai';
import { levelLock } from '../progress';
import { msg } from '../text';
import { loadProgress } from './progress';

export const LEVEL_NAMES: Record<AiLevel, string> = { easy: msg('Easy'), medium: msg('Normal|how strong the computer is'), hard: msg('Hard') };
export const LEVEL_OPTIONS = AI_LEVELS.map((l) => [l, LEVEL_NAMES[l]] as const);

/** The levels this player may choose. */
export function levelsOpen(openAll: boolean): Set<AiLevel> {
  const { wins } = loadProgress();
  return new Set(AI_LEVELS.filter((level) => openAll || !levelLock(level, wins)));
}

/** The level to play at: the chosen one, or the strongest that is open. */
export function levelFor(chosen: AiLevel, openAll: boolean): AiLevel {
  const open = levelsOpen(openAll);
  return open.has(chosen) ? chosen : [...open].pop() ?? 'easy';
}

/** The easier of two levels. A game counts as won at the easiest it was played at. */
export const easier = (a: AiLevel, b: AiLevel): AiLevel => (AI_LEVELS.indexOf(a) < AI_LEVELS.indexOf(b) ? a : b);
