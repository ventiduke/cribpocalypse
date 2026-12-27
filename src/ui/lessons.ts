// Learning to play: short lessons on the real table, with fixed cards. What
// happens in each is data (data/lessons.json): the cards, and a list of steps
// that each say something and wait for one thing to be done. This file is pure,
// like session.ts, so the tests can play every lesson through.

import data from '../../data/lessons.json';
import { MatchAction, STARTER_DECK } from '../augments';
import { Card, cardValue, fullDeck, parseCard, parseCards } from '../engine/cards';
import { HUMAN, Session, SessionAction, newSession, reduceSession } from './session';

const THEM = 1 - HUMAN;

type Find = 'fifteen' | 'pair' | 'run';
export type TipKey = 'throwMine' | 'throwTheirs' | 'cut' | 'pegging' | 'count';

/** One thing said, and what ends it. */
export interface LessonStep {
  say: string;
  /** Said instead when the player does something else. */
  no?: string;
  /** The score when this step begins. The tests check it, so what is said about points stays true. */
  scores?: number[];
  /** A button to go on. The game waits. */
  next?: string;
  /** Tap this many cards of the hand that make one of these. The game waits. */
  find?: Find;
  cards?: number;
  /** Pick the right number. The game waits. */
  guess?: number[];
  answer?: number;
  throw?: string;
  play?: string;
  keep?: string;
  augment?: string;
  cut?: boolean;
  /** Ends when the hand being counted is put away. */
  count?: boolean;
  /** Ends when something like this happens. */
  until?: Record<string, string | number>;
  /** The player may do anything the game allows. */
  free?: boolean;
  /** What to say at each part of a round, instead of `say`. */
  tips?: Partial<Record<TipKey, string>>;
}

export interface LessonScene {
  /** Where the round is taken up. `game` deals a real one. */
  phase: 'discard' | 'cut' | 'pegging' | 'count' | 'game';
  dealer: number;
  target?: number;
  you?: string;
  them?: string;
  crib?: string;
  starter?: string;
  /** What the opponent does. Left out, or once it has run out, the easy computer player decides. */
  themThrow?: string;
  plays?: string;
  /** Augments to choose from, and ones already held. */
  offer?: string[];
  held?: string[];
  steps: LessonStep[];
}

export interface Lesson {
  id: string;
  name: string;
  blurb: string;
  /** Said at the end. */
  done: string;
  scenes: LessonScene[];
}

export const LESSONS = data as Lesson[];

export interface LessonState {
  lesson: Lesson;
  seed: number;
  scene: number;
  step: number;
  session: Session;
  /** How many wrong answers this step has had: the hint shows once there is one. */
  wrong: number;
  done: boolean;
}

export type LessonAction =
  | SessionAction
  | { type: 'next' }
  | { type: 'find'; cards: string[] }
  | { type: 'guess'; value: number };

function setUp(scene: LessonScene, seed: number): Session {
  const augments = scene.offer !== undefined || scene.held !== undefined;
  const session = newSession(seed, augments, '', 0, HUMAN, false, augments ? [STARTER_DECK.cards, STARTER_DECK.cards] : null);
  session.tally = null; // a lesson is not a game, and is not reported
  const { game, aug } = session;
  game.dealer = scene.dealer;
  if (scene.target) game.config = { ...game.config, target: scene.target };
  if (scene.phase === 'game') {
    game.phase = 'deal';
    return reduceSession(session, { type: 'engine', action: { type: 'deal' } });
  }
  const list = (cards?: string): Card[] => (cards ? parseCards(cards) : []);
  const [you, them, crib] = [list(scene.you), list(scene.them), list(scene.crib)];
  const starter = parseCard(scene.starter!);
  const out = new Set([...you, ...them, ...crib].map((card) => card.id));
  game.round = 1;
  game.phase = scene.phase;
  game.hands = [you, them];
  game.crib = crib;
  game.deck = fullDeck().filter((card) => !out.has(card.id));
  if (scene.phase !== 'discard') {
    game.kept = [[...you], [...them]];
    game.thrown = [crib.slice(0, 2), crib.slice(2)];
  }
  if (scene.phase === 'pegging' || scene.phase === 'count') {
    game.starter = starter;
    game.deck = game.deck.filter((card) => card.id !== starter.id);
    game.peg = { ...game.peg, turn: 1 - scene.dealer };
  }
  // The player's own cards lie in view until they are counted.
  if (scene.phase === 'count') game.hands = [you, []];
  aug.hands = [(scene.held ?? []).map((id, i) => ({ uid: 9000 + i, id })), []];
  aug.offers = [(scene.offer ?? []).map((id, i) => ({ uid: 9100 + i, id })), []];
  return session;
}

export function startLesson(id: string, seed: number): LessonState {
  const lesson = LESSONS.find((l) => l.id === id) ?? LESSONS[0];
  return { lesson, seed, scene: 0, step: 0, session: setUp(lesson.scenes[0], seed), wrong: 0, done: false };
}

export const sceneOf = (s: LessonState): LessonScene => s.lesson.scenes[s.scene];
export const stepOf = (s: LessonState): LessonStep => sceneOf(s).steps[s.step];
/** True while the game stands still for the player to read, find or guess. */
export const holding = (s: LessonState): boolean => {
  const step = stepOf(s);
  return s.done || step.next !== undefined || step.find !== undefined || step.guess !== undefined;
};

/** How far along: steps done, of all there are. */
export function progressOf(s: LessonState): [number, number] {
  const sizes = s.lesson.scenes.map((scene) => scene.steps.length);
  const before = sizes.slice(0, s.scene).reduce((a, b) => a + b, 0);
  return [before + s.step + (s.done ? 1 : 0), sizes.reduce((a, b) => a + b, 0)];
}

/** What the coach says now. */
export function sayOf(s: LessonState): string {
  const step = stepOf(s);
  if (s.wrong > 0 && step.no) return step.no;
  if (!step.tips) return step.say;
  const { game, counting } = s.session;
  const key: TipKey | null = counting || game.phase === 'count' ? 'count'
    : game.phase === 'discard' ? (game.dealer === HUMAN ? 'throwMine' : 'throwTheirs')
    : game.phase === 'cut' ? 'cut' : game.phase === 'pegging' ? 'pegging' : null;
  return (key && step.tips[key]) || step.say;
}

export function makes(find: Find, cards: readonly Card[]): boolean {
  if (find === 'fifteen') return cards.reduce((sum, card) => sum + cardValue(card), 0) === 15;
  if (find === 'pair') return cards.length === 2 && cards[0].rank === cards[1].rank;
  const ranks = cards.map((card) => card.rank).sort((a, b) => a - b);
  return ranks.length >= 3 && ranks.every((rank, i) => i === 0 || rank === ranks[i - 1] + 1);
}

/** On to the next step, the next hand, or the end. */
function onward(s: LessonState, session = s.session): LessonState {
  const next = { ...s, session, wrong: 0 };
  if (s.step + 1 < sceneOf(s).steps.length) return { ...next, step: s.step + 1 };
  if (s.scene + 1 < s.lesson.scenes.length) {
    return { ...next, scene: s.scene + 1, step: 0, session: setUp(s.lesson.scenes[s.scene + 1], s.seed) };
  }
  return { ...next, done: true };
}

const wrong = (s: LessonState): LessonState => ({ ...s, wrong: s.wrong + 1 });
const sameCards = (ids: readonly string[], wanted: string) => [...ids].sort().join(' ') === wanted.split(' ').sort().join(' ');

/** Whether a move of the player's is the one the step asks for. */
function asked(s: LessonState, action: MatchAction): boolean {
  const step = stepOf(s);
  const { aug } = s.session;
  switch (action.type) {
    case 'discard': return step.throw !== undefined && sameCards(action.cards, step.throw);
    case 'play': return action.card === step.play;
    case 'choose': return aug.offers[HUMAN].find((h) => h.uid === action.uid)?.id === step.keep;
    case 'augment': return aug.hands[HUMAN].find((h) => h.uid === action.uid)?.id === step.augment;
    case 'cut': return step.cut === true;
    default: return false;
  }
}

/** The opponent's next move, if the lesson has one for them. */
function scripted(s: LessonState): MatchAction | null {
  const scene = sceneOf(s);
  const { game } = s.session;
  if (game.phase === 'discard' && scene.themThrow) return { type: 'discard', player: THEM, cards: scene.themThrow.split(' ') };
  if (game.phase === 'pegging' && scene.plays) {
    const card = scene.plays.split(' ')[game.peg.played.filter((p) => p.player === THEM).length];
    if (card) return { type: 'play', player: THEM, card };
  }
  return null;
}

/** The cut always turns up the lesson's own starter, wherever it is made. */
function fixCut(s: LessonState, action: MatchAction): MatchAction {
  const { starter } = sceneOf(s);
  if (action.type !== 'cut' || !starter) return action;
  return { type: 'cut', index: s.session.game.deck.findIndex((card) => card.id === starter) };
}

export function reduceLesson(s: LessonState, action: LessonAction): LessonState {
  if (s.done) return s;
  const step = stepOf(s);
  switch (action.type) {
    case 'next': return step.next !== undefined ? onward(s) : s;
    case 'find': {
      if (!step.find) return s;
      return makes(step.find, action.cards.map(parseCard)) ? onward(s) : wrong(s);
    }
    case 'guess': {
      if (!step.guess) return s;
      if (action.value !== step.answer) return wrong(s);
      // The hand is gathered up to be counted.
      const { session } = s;
      return onward(s, { ...session, game: { ...session.game, hands: [[], []] } });
    }
    case 'revealCount': return { ...s, session: reduceSession(s.session, action) };
    case 'ackCount': {
      const session = reduceSession(s.session, action);
      return step.count && session !== s.session ? onward(s, session) : { ...s, session };
    }
    case 'cutForDeal': return s;
    default: break;
  }
  if (holding(s)) return s;
  let move: SessionAction = action;
  let theirs = true;
  if (action.type === 'engine') {
    const own = action.action;
    // Steps the game takes by itself carry no player, and its own cuts name no place.
    theirs = !('player' in own ? own.player === HUMAN : own.type === 'cut' && own.index !== undefined);
    if (!theirs && !step.free && !asked(s, own)) return wrong(s);
    move = { type: 'engine', action: fixCut(s, own) };
  } else if (action.type === 'ai') {
    const own = scripted(s);
    move = own ? { type: 'engine', action: own } : { ...action, level: 'easy' };
  }
  const session = reduceSession(s.session, move);
  if (session === s.session) return s;
  const moved = { ...s, session };
  if (step.until) {
    const wanted = Object.entries(step.until);
    const happened = session.lastEvents.some((e) => wanted.every(([key, value]) => (e as unknown as Record<string, unknown>)[key] === value));
    return happened ? onward(moved) : moved;
  }
  return theirs ? moved : onward(moved);
}
