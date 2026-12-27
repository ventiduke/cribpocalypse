// Practice drills. Pure logic: dealing a puzzle, grading an answer and
// scoring a run. The screens in src/ui only show what these functions return.

import { DiscardOption, rankDiscards } from '../ai';
import { Card, fullDeck, sortCards } from '../engine/cards';
import { DEFAULT_CONFIG } from '../engine/game';
import { RngState, nextInt, shuffle } from '../engine/rng';
import { ScoreBreakdown, scoreHand } from '../engine/scoring';
import { PlayerView } from '../engine/view';

/** Hands in one run of a drill. */
export const DRILL_LENGTH = 10;

/** Every total a four-card hand and a starter can make. 19, 25, 26 and 27 cannot be scored. */
export const POSSIBLE_SCORES: readonly number[] = Array.from({ length: 30 }, (_, n) => n)
  .filter((n) => ![19, 25, 26, 27].includes(n));

function ranked(hand: Card[], ownCrib: boolean): DiscardOption[] {
  const view = { config: DEFAULT_CONFIG, player: 0, dealer: ownCrib ? 0 : 1, cribShare: 1, hand } as PlayerView;
  return rankDiscards(view, 2, false);
}

// ---------------------------------------------------------------- speed count

export interface CountPuzzle {
  hand: Card[];
  starter: Card;
  breakdown: ScoreBreakdown;
}

/**
 * Deals six cards, keeps the four a good player would, and cuts a starter:
 * the kind of hand that really turns up at the table, not four random cards.
 */
export function dealCountPuzzle(rng: RngState): [CountPuzzle, RngState] {
  const [deck, next] = shuffle(fullDeck(), rng);
  const hand = sortCards(ranked(deck.slice(0, 6), true)[0].keep);
  const starter = deck[6];
  return [{ hand, starter, breakdown: scoreHand(hand, starter) }, next];
}

/** Points for one counted hand: 100 for the right total, and up to 50 more for speed. */
export function countPoints(correct: boolean, ms: number): number {
  return correct ? 100 + speedBonus(ms, COUNT_BONUS) : 0;
}

// ---------------------------------------------------------------- discard trainer

export interface DiscardPuzzle {
  hand: Card[];
  /** True when the crib is yours, so the cards you throw score for you. */
  ownCrib: boolean;
  /** All fifteen ways to throw two cards, best first. */
  options: DiscardOption[];
}

export type Grade = 'best' | 'good' | 'ok' | 'costly';

export interface DiscardGrade {
  grade: Grade;
  /** 1 for the best throw. Throws worth the same share a place. */
  place: number;
  /** Points given up on average against the best throw. */
  loss: number;
  chosen: DiscardOption;
  best: DiscardOption;
}

export function dealDiscardPuzzle(rng: RngState): [DiscardPuzzle, RngState] {
  const [deck, afterShuffle] = shuffle(fullDeck(), rng);
  const [coin, next] = nextInt(afterShuffle, 2);
  const hand = sortCards(deck.slice(0, 6));
  const ownCrib = coin === 0;
  return [{ hand, ownCrib, options: ranked(hand, ownCrib) }, next];
}

const SAME = 0.005;

export function gradeDiscard(puzzle: DiscardPuzzle, thrown: readonly string[]): DiscardGrade {
  const chosen = puzzle.options.find((o) => o.thrown.length === thrown.length
    && o.thrown.every((c) => thrown.includes(c.id)));
  if (!chosen) throw new Error(`Not a throw from this hand: ${thrown.join(' ')}`);
  const best = puzzle.options[0];
  const loss = Math.max(0, best.value - chosen.value);
  const place = 1 + puzzle.options.filter((o) => o.value > chosen.value + SAME).length;
  const grade: Grade = loss <= SAME ? 'best' : loss < 0.5 ? 'good' : loss < 1.5 ? 'ok' : 'costly';
  return { grade, place, loss, chosen, best };
}

/**
 * Points for one throw, in two parts: up to 100 for the throw itself (less 30
 * for each point given up), and up to 50 more for deciding quickly, scaled by
 * how good the throw was so that a fast bad throw earns little.
 */
export function discardScore(loss: number, ms: number): { throwPoints: number; speedPoints: number; total: number } {
  const accuracy = Math.max(0, 100 - 30 * loss);
  const throwPoints = Math.round(accuracy);
  const speedPoints = Math.round((accuracy / 100) * speedBonus(ms, DISCARD_BONUS));
  return { throwPoints, speedPoints, total: throwPoints + speedPoints };
}

export function discardPoints(loss: number, ms: number): number {
  return discardScore(loss, ms).total;
}

// ---------------------------------------------------------------- speed

export interface BonusWindow {
  /** The most a fast answer adds. */
  max: number;
  /** Answers up to this quick get the whole bonus. */
  fullMs: number;
  /** From here on there is no bonus. */
  zeroMs: number;
}

export const COUNT_BONUS: BonusWindow = { max: 50, fullMs: 3000, zeroMs: 20000 };
export const DISCARD_BONUS: BonusWindow = { max: 50, fullMs: 4000, zeroMs: 20000 };

export function speedBonus(ms: number, w: BonusWindow): number {
  const left = (w.zeroMs - ms) / (w.zeroMs - w.fullMs);
  return Math.round(w.max * Math.min(1, Math.max(0, left)));
}

/** The best possible score for a whole run of each drill. */
export const MAX_COUNT_RUN = DRILL_LENGTH * (100 + COUNT_BONUS.max);
export const MAX_DISCARD_RUN = DRILL_LENGTH * (100 + DISCARD_BONUS.max);
