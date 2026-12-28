// The track of rewards: everything can be reached, nothing pays twice, and a
// new player can always play.

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ALL_AUGMENT_IDS, HOUSE_DECKS, STARTER_DECK, deckReady, fillDeck } from '../src/augments';
import {
  FEATS, Facts, Progress, START, TRACK, augmentsOwned, earn, lookOwned, newProgress, stepFor, stepsReached, towards,
} from '../src/progress';
import { DEFAULT_THEME, SLOTS, THEMES } from '../src/theme';
import { LESSONS } from '../src/ui/lessons';
import { cardsOwned, factsOf, loadProgress, mayUse, partsOf, payGame, payLesson, rewardText, wholeStep } from '../src/ui/progress';
import { newSession } from '../src/ui/session';
import { OPEN_SLOT, loadApp, openDeck, playDeck, saveApp, saveDecks } from '../src/ui/storage';

const end = TRACK[TRACK.length - 1].at;
const game = (progress: Progress, id: string, facts: Facts) => earn(progress, { type: 'game', id, facts });

describe('the track', () => {
  test('gives every augment and every part of every theme one by one, and nothing twice', () => {
    expect([...augmentsOwned(end)].sort()).toEqual([...ALL_AUGMENT_IDS].sort());
    for (const theme of THEMES.keys()) for (const slot of SLOTS) expect(mayUse(false, end, THEMES.get(theme)!, slot), `${theme} ${slot}`).toBe(true);
    const given = TRACK.map(({ reward }) => `${reward.kind} ${reward.id}`);
    expect(new Set(given).size).toBe(given.length);
    for (const { reward } of TRACK) {
      if (reward.kind === 'augment') expect(START.augments).not.toContain(reward.id);
      else expect(THEMES.has(reward.id) && reward.id !== START.theme, reward.id).toBe(true);
    }
  });

  test('every step gives something new, and has a name', () => {
    TRACK.forEach((step, i) => {
      const { reward } = step;
      const before = i > 0 ? TRACK[i - 1].at : 0;
      expect(step.at).toBeGreaterThan(before);
      expect(rewardText(step).name).toBeTruthy();
      if (reward.kind !== 'augment') expect(mayUse(false, before, THEMES.get(reward.id)!, reward.kind), `step ${step.number}`).toBe(false);
    });
  });

  test('a new player has the first deck, the first theme, and can build a deck', () => {
    const mine = augmentsOwned(0);
    expect(STARTER_DECK.cards.every((id) => mine.has(id))).toBe(true);
    expect(START.theme).toBe(DEFAULT_THEME);
    for (let seed = 0; seed < 20; seed++) expect(deckReady(fillDeck([], seed, [...mine]))).toBe(true);
  });

  test('a part comes alone, and a theme is whole with the last of its parts', () => {
    const board = TRACK.find((step) => step.reward.kind === 'board')!;
    const theme = THEMES.get(board.reward.id)!;
    expect(lookOwned(board.at, theme.id, 'board')).toBe(true);
    expect(lookOwned(board.at, theme.id, 'cards')).toBe(false);
    expect(stepFor(theme.id, 'board')).toBe(board);
    expect(partsOf(theme)).toEqual(['table', 'cards', 'board', 'effects']);
    const whole = wholeStep(theme)!;
    expect(partsOf(theme).every((part) => mayUse(false, whole.at, theme, part))).toBe(true);
    expect(partsOf(theme).every((part) => mayUse(false, whole.at - 1, theme, part))).toBe(false);
    // The sounds are the same everywhere, so nobody waits for them.
    expect(mayUse(false, 0, theme, 'sounds')).toBe(true);
  });

  test('how far to go adds up', () => {
    expect(towards(0)).toMatchObject({ done: 0, of: TRACK[0].at });
    for (let points = 0; points < end; points++) {
      const next = towards(points)!;
      expect(points + next.of - next.done).toBe(next.step.at);
    }
    expect(towards(end)).toBeNull();
  });
});

describe('earning', () => {
  test('the first game earns a reward, even when it is lost', () => {
    expect(game(newProgress(), 'a', { won: false, level: 'easy' })!.earned.steps.length).toBeGreaterThan(0);
  });

  test('a game, a lesson and a feat each pay once', () => {
    const first = game(newProgress(), 'a', { won: true, level: 'medium' })!;
    expect(first.progress.feats).toContain('first-win');
    expect(game(first.progress, 'a', { won: true, level: 'medium' })).toBeNull();
    const second = game(first.progress, 'b', { won: true, level: 'medium' })!;
    expect(second.earned.points).toBeLessThan(first.earned.points);
    expect(second.earned.points).toBe(second.earned.lines.reduce((sum, line) => sum + line.points, 0));
    const lesson = earn(second.progress, { type: 'lesson', id: 'pegging', name: 'Pegging' })!;
    expect(earn(lesson.progress, { type: 'lesson', id: 'pegging', name: 'Pegging' })).toBeNull();
    expect(earn(lesson.progress, { type: 'drill', facts: { speedCount: 0 } })).toBeNull();
  });

  test('every feat can be done, and losing never earns one for winning', () => {
    const best: Facts = { won: true, skunk: 2, margin: 3, bestHand: 24, pegging: 60, houseRules: 3, ownDeck: true };
    let progress = newProgress();
    for (const lesson of LESSONS) progress = earn(progress, { type: 'lesson', id: lesson.id, name: '' })!.progress;
    progress = game(progress, 'a', { ...best, level: 'hard', augments: false })!.progress;
    progress = game(progress, 'b', { ...best, level: 'online', augments: true })!.progress;
    progress = earn(progress, { type: 'drill', facts: { speedCount: 1e6, discardTrainer: 1e6 } })!.progress;
    expect([...progress.feats].sort()).toEqual(FEATS.map((feat) => feat.id).sort());
    const lost = game(newProgress(), 'c', { won: false, skunk: 2, margin: 80, level: 'hard', augments: false })!;
    expect(lost.progress.feats).toEqual([]);
  });

  test('someone who wins half their games finishes the track in 30 to 60 of them', () => {
    let progress = newProgress();
    let games = 0;
    while (stepsReached(progress.points) < TRACK.length) progress = game(progress, `g${games++}`, { won: games % 2 === 0, level: 'medium' })!.progress;
    expect(games).toBeGreaterThanOrEqual(30);
    expect(games).toBeLessThanOrEqual(60);
  });
});

describe('on this device', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const finished = (id: string) => {
    const session = newSession(1, true, id);
    session.game.phase = 'gameOver';
    session.game.winner = 0;
    session.game.scores = [121, 58];
    session.stats[0] = { ...session.stats[0], bestHand: 14, pegging: 41 };
    return session;
  };

  test('a finished game pays once, whatever reloads', () => {
    expect(factsOf(finished('a'), 'hard', false)).toMatchObject({ won: true, skunk: 2, margin: 63, bestHand: 14, pegging: 41 });
    const paid = payGame(finished('a'), 'medium', false)!;
    expect(loadProgress().points).toBe(paid.points);
    expect(payGame(finished('a'), 'medium', false)).toBeNull();
    const playing = finished('b');
    playing.game.phase = 'pegging';
    expect(payGame(playing, 'medium', false)).toBeNull();
    expect(payLesson('pegging', 'Lesson')).not.toBeNull();
  });

  test('a deck with a locked card waits, and the first deck is played', () => {
    const baron = HOUSE_DECKS[1].cards;
    saveDecks({ active: 0, decks: [baron, [], [], []] });
    expect(playDeck(cardsOwned(false))).toEqual(STARTER_DECK.cards);
    expect(playDeck(cardsOwned(true))).toEqual(baron);
    // The deck for open tables is never empty, and never the active one.
    expect(openDeck()).toEqual(HOUSE_DECKS[1].cards);
    saveDecks({ active: OPEN_SLOT, decks: [STARTER_DECK.cards, [], [], baron] });
    expect(playDeck(cardsOwned(true))).toEqual(STARTER_DECK.cards);
  });

  test('a new player starts locked, and whoever played before keeps everything', () => {
    const fresh = loadApp();
    expect(fresh.settings.openAll).toBe(false);
    saveApp(fresh);
    expect(loadApp().settings.openAll).toBe(false);
    const { openAll: _new, ...before } = fresh.settings;
    localStorage.setItem('cribpocalypse:v2', JSON.stringify({ v: 6, settings: before, session: null }));
    expect(loadApp().settings.openAll).toBe(true);
  });
});
