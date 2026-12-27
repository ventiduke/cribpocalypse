// Headless games between AI players, and the numbers that come out of them.
// The counting itself lives in src/stats, which the live game uses too.

import { AiLevel, chooseMatchAction } from '../src/ai';
import {
  AugmentConfig, MatchAction, NO_AUGMENTS, applyMatchAction, createMatch, nextMatchAuto, pendingInMatch,
} from '../src/augments';
import { GameConfig } from '../src/engine/game';
import { seedRng } from '../src/engine/rng';
import {
  AugmentTally, GameRecord, Summary as StatsSummary, gameRecord, newTally, summarize, tallyStepInPlace,
} from '../src/stats';

export type { AugmentTally };
export type GameResult = GameRecord;

export function playGame(
  config: Partial<GameConfig>, levels: AiLevel[], augments: Partial<AugmentConfig> = NO_AUGMENTS,
): GameResult {
  let match = createMatch(config, augments);
  let rng = seedRng((config.seed ?? 1) * 31 + 17);
  const tally = newTally(match.game.config.players);

  for (let guard = 0; match.game.phase !== 'gameOver'; guard++) {
    if (guard > 100000) throw new Error(`game ${config.seed} did not finish`);
    let action: MatchAction | null = nextMatchAuto(match);
    if (!action) {
      const player = pendingInMatch(match)[0];
      [action, rng] = chooseMatchAction(match, player, levels[player], rng);
    }
    const step = applyMatchAction(match, action);
    tallyStepInPlace(tally, match, action, step);
    match = step.match;
  }
  return gameRecord(tally, match);
}

export interface Summary extends StatsSummary {
  levels: AiLevel[];
}

export interface SimOptions {
  games: number;
  seed: number;
  levels: AiLevel[];
  players?: 2 | 3 | 4;
  target?: number;
  /** Leave out for vanilla cribbage. */
  augments?: Partial<AugmentConfig>;
  /** Each seat's own deck, for a game by its seed. Leave out for the shared one. */
  decks?: (seed: number) => string[][];
}

export function simulate(options: SimOptions): { summary: Summary; results: GameResult[] } {
  const players = options.players ?? 2;
  const config = { players, target: options.target ?? 121 };
  const results: GameResult[] = [];
  for (let i = 0; i < options.games; i++) {
    const seed = options.seed + i;
    const own = options.decks ? { delivery: 'ownDecks' as const, decks: options.decks(seed) } : {};
    results.push(playGame({ ...config, seed }, options.levels, options.decks ? { ...options.augments, ...own } : options.augments));
  }
  return { results, summary: { ...summarize(results, players), levels: options.levels } };
}
