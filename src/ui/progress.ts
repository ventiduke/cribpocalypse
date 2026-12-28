// Progress on this device: where it is kept, and what games, lessons and
// drills are worth. The rules are in src/progress, the numbers in data/progress.json.

import { ALL_AUGMENT_IDS, STARTER_DECK, augmentDef } from '../augments';
import { BigState, standings } from '../big';
import { skunkLevel } from '../engine/game';
import { Earned, Facts, Progress, Step, augmentsOwned, earn, lookOwned, newProgress } from '../progress';
import { BOARDS, THEMES } from '../theme';
import { Session } from './session';
import { playDeck } from './storage';
import { tr, trData } from '../text';

const KEY = 'cribpocalypse:progress:v1';

const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export function loadProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Progress>;
    return { points: count(saved.points), feats: words(saved.feats), lessons: words(saved.lessons), games: words(saved.games), seen: count(saved.seen) };
  } catch {
    return newProgress();
  }
}

export function saveProgress(progress: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch { /* Without storage nothing is kept, here as elsewhere. */ }
}

function pay(doing: Parameters<typeof earn>[1]): Earned | null {
  const paid = earn(loadProgress(), doing);
  if (paid) saveProgress(paid.progress);
  return paid?.earned ?? null;
}

/** What a finished game says about itself. `level` is the computer's, or `online`. */
export function factsOf(session: Session, level: string, ownDeck: boolean): Facts {
  const { game, aug, me, stats } = session;
  const them = 1 - me;
  const won = game.winner === me;
  return {
    won, level, ownDeck,
    skunk: skunkLevel(game.scores[won ? them : me], game.config.target),
    margin: Math.abs(game.scores[me] - game.scores[them]),
    bestHand: stats[me].bestHand,
    pegging: stats[me].pegging,
    houseRules: aug.rules.length,
    augments: aug.config.enabled,
  };
}

/** Pays for a finished game, once. */
export function payGame(session: Session, level: string, openAll: boolean): Earned | null {
  if (session.game.phase !== 'gameOver' || !session.gameId) return null;
  const own = session.aug.config.delivery === 'ownDecks'
    && [...playDeck(cardsOwned(openAll))].sort().join() !== [...STARTER_DECK.cards].sort().join();
  return pay({ type: 'game', id: session.gameId, facts: factsOf(session, level, own) });
}

/** Pays for a finished game at a big table, once. `level` is the computer's, or `online`. */
export function payBig(id: string, state: BigState, me: number, level: string, openAll: boolean): Earned | null {
  if (state.phase !== 'over') return null;
  const deck = state.config.decks?.[me];
  const stats = state.stats[me];
  const others = state.scores.filter((_s, seat) => seat !== me);
  const won = state.winner === me;
  return pay({ type: 'game', id, facts: {
    won, level, ownDeck: deck !== undefined && [...playDeck(cardsOwned(openAll))].sort().join() === [...deck].sort().join() && [...deck].sort().join() !== [...STARTER_DECK.cards].sort().join(),
    skunk: 0, margin: Math.abs(state.scores[me] - Math.max(...others)), bestHand: stats.bestHand, pegging: stats.pegging,
    houseRules: state.rules.length, augments: state.config.decks !== null,
    beaten: standings(state).filter((row) => row.place > standings(state).find((r) => r.seat === me)!.place).length,
  } });
}

export const payLesson = (id: string, name: string): Earned | null => pay({ type: 'lesson', id, name });
export const payDrill = (facts: Facts): Earned | null => pay({ type: 'drill', facts });

/** The augments that may go in a deck. */
export const cardsOwned = (openAll: boolean): Set<string> => (openAll ? new Set(ALL_AUGMENT_IDS) : augmentsOwned(loadProgress().points));

/** Whether a theme, or one part of it, may be used. */
export const mayUse = (openAll: boolean, points: number, theme: string, part?: string): boolean => openAll || lookOwned(points, theme, part);

/** A step's reward in words. */
export function rewardText({ reward }: Step): { name: string; kind: string } {
  const theme = THEMES.get(reward.id);
  switch (reward.kind) {
    case 'augment': return { name: trData(augmentDef(reward.id).name), kind: tr('Augment') };
    case 'theme': return { name: trData(theme?.name ?? reward.id), kind: tr('Theme') };
    case 'cards': return { name: trData(theme?.name ?? reward.id), kind: tr('Cards') };
    case 'board': return { name: trData(BOARDS.get(theme?.board?.['board-shape'] ?? '')?.name ?? theme?.name ?? reward.id), kind: tr('Board') };
  }
}
