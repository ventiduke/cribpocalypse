// Plays every lesson through as a player who does what is asked, so that no
// lesson can get stuck and nothing it says about the score is untrue.

import { describe, expect, test } from 'vitest';
import { rankDiscards } from '../src/ai';
import { augmentDef, nextMatchAuto, pendingInMatch } from '../src/augments';
import { parseCards } from '../src/engine/cards';
import { DEFAULT_CONFIG, cutterOf, legalPlays } from '../src/engine/game';
import { scoreHand } from '../src/engine/scoring';
import { PlayerView } from '../src/engine/view';
import { LESSONS, LessonAction, LessonState, holding, makes, reduceLesson, sayOf, sceneOf, startLesson, stepOf } from '../src/ui/lessons';
import { matchOf } from '../src/ui/session';

/** What a willing player does next, or what the game does while they wait. */
function doNext(s: LessonState): LessonAction {
  const step = stepOf(s);
  const { game, aug, counting } = s.session;
  if (step.next) return { type: 'next' };
  if (step.guess) return { type: 'guess', value: step.answer! };
  if (step.find) {
    const hand = game.hands[0];
    const sets = hand.flatMap((a, i) => hand.slice(i + 1).flatMap((b, j) => (
      step.cards === 2 ? [[a, b]] : hand.slice(i + j + 2).map((c) => [a, b, c]))));
    return { type: 'find', cards: sets.find((set) => makes(step.find!, set))!.map((c) => c.id) };
  }
  if (counting) return { type: 'ackCount' };
  const match = matchOf(s.session);
  const waiting = pendingInMatch(match);
  const mine = waiting.includes(0);
  if (step.keep) return { type: 'engine', action: { type: 'choose', player: 0, uid: aug.offers[0].find((h) => h.id === step.keep)!.uid } };
  if (step.augment) return { type: 'engine', action: { type: 'augment', player: 0, uid: aug.hands[0].find((h) => h.id === step.augment)!.uid } };
  if (step.throw && mine) return { type: 'engine', action: { type: 'discard', player: 0, cards: step.throw.split(' ') } };
  if (step.play && mine) return { type: 'engine', action: { type: 'play', player: 0, card: step.play } };
  if (step.cut) return { type: 'engine', action: { type: 'cut', index: 3 } };
  if (step.free && mine) {
    return { type: 'engine', action: game.phase === 'discard'
      ? { type: 'discard', player: 0, cards: game.hands[0].slice(0, 2).map((c) => c.id) }
      : { type: 'play', player: 0, card: legalPlays(game, 0)[0].id } };
  }
  const auto = nextMatchAuto(match);
  if (auto) return { type: 'engine', action: auto.type === 'cut' && cutterOf(game) === 0 ? { type: 'cut', index: 5 } : auto };
  return { type: 'ai', player: 1, level: 'medium' };
}

function play(id: string, seed = 3, check: (s: LessonState) => void = () => undefined): LessonState {
  let s = startLesson(id, seed);
  let at = '';
  for (let n = 0; n < 900 && !s.done; n++) {
    const here = `${s.scene}:${s.step}`;
    if (here !== at) { check(s); at = here; }
    const next = reduceLesson(s, doNext(s));
    expect(next, `${id} is stuck at step ${here}: ${sayOf(s)}`).not.toBe(s);
    expect(next.wrong, `${id} refused the right answer at step ${here}`).toBe(0);
    s = next;
  }
  expect(s.done, `${id} never ended`).toBe(true);
  return s;
}

describe('lessons', () => {
  test.each(LESSONS.map((lesson) => lesson.id))('%s can be played to its end, and its scores are as it says', (id) => {
    play(id, 3, (s) => {
      const { scores } = stepOf(s);
      if (scores) expect(s.session.game.scores, stepOf(s).say).toEqual(scores);
    });
  });

  test('the short game ends for any deal', () => {
    for (let seed = 1; seed <= 25; seed++) expect(play('short-game', seed).session.game.winner).not.toBeNull();
  });

  test('every step ends in exactly one way, and fits in the space for it', () => {
    for (const lesson of LESSONS) {
      for (const step of lesson.scenes.flatMap((scene) => scene.steps)) {
        const ends = [step.next, step.find, step.guess, step.throw, step.play, step.keep, step.augment, step.cut, step.count, step.until];
        expect(ends.filter((end) => end !== undefined), step.say).toHaveLength(1);
        for (const said of [step.say, step.no ?? '', ...Object.values(step.tips ?? {})]) expect(said.length, said).toBeLessThanOrEqual(110);
      }
    }
  });

  test('a wrong move changes nothing but the hint', () => {
    let s = startLesson('pegging', 1);
    s = reduceLesson(s, { type: 'next' });
    const wrong = reduceLesson(s, { type: 'engine', action: { type: 'play', player: 0, card: 'KS' } });
    expect(wrong.session).toBe(s.session);
    expect(sayOf(wrong)).toBe(stepOf(s).no);
    expect(holding(wrong)).toBe(false);
  });

  test('the cards it says to throw are the best ones to throw', () => {
    for (const scene of LESSONS.find((l) => l.id === 'the-crib')!.scenes) {
      const step = scene.steps.find((x) => x.throw)!;
      const view = { config: DEFAULT_CONFIG, player: 0, dealer: scene.dealer, cribShare: 1, hand: parseCards(scene.you!) } as PlayerView;
      expect(rankDiscards(view, 2, false)[0].thrown.map((c) => c.id).sort()).toEqual(step.throw!.split(' ').sort());
    }
  });

  test('the sums it mentions are right', () => {
    const worth = (hand: string, starter: string) => scoreHand(parseCards(hand), parseCards(starter)[0]).total;
    // 10 and 12 as kept: a starter that adds nothing.
    expect(worth('5H 5D JS QC', '8H')).toBe(10);
    expect(worth('4C 5H 6S 6D', '8C')).toBe(12);
    expect(worth('7H 8C 8D 9S', 'KH')).toBe(12);
    expect(worth('7H 8C 8D 9S', '9C')).toBe(20);
    expect(worth('5H 5D JS QC', '9S')).toBe(11);
  });

  test('the augments lesson pays what it says', () => {
    const s = play('augments');
    const counted = s.session.log.find((line) => line.text.startsWith('Your hand scores'))!;
    expect(counted.text).toContain('scores 11');
    expect(s.session.aug.rules.map((rule) => augmentDef(rule.id).name)).toEqual(['Her Ears']);
    expect(sceneOf(s).offer).toContain('lucky-fifteen');
  });
});
