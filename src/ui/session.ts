// A play session: the engine state plus everything the screen needs that the
// engine does not track (log, stats, callouts, what is being counted).
// This file is pure. React state management lives in App.tsx.

import { AiLevel, chooseMatchAction } from '../ai';
import {
  AugmentState, Match, MatchAction, MatchEvent, applyMatchAction, augmentDef, createMatch,
} from '../augments';
import { Card, cardText } from '../engine/cards';
import { GameEvent, GameState, cutForDealPack, teamOf } from '../engine/game';
import { RngState, nextInt, seedRng } from '../engine/rng';
import { GameTally, newTally, tallyStep } from '../stats';
import { ScoreItem } from '../engine/scoring';
import { tr, trData, trLabel, trn } from '../text';

/** The player's seat in a game against the AI. Across two phones the second player sits in seat 1: see `Session.me`. */
export const HUMAN = 0;

export type CountedEvent = Extract<GameEvent, { type: 'counted' }>;

export interface LogEntry {
  id: number;
  kind: 'round' | 'info' | 'score' | 'result';
  text: string;
  /** Extra lines, such as the items of a counted hand. */
  detail?: string[];
  player?: number;
}

export interface Callout {
  id: number;
  text: string;
  tone: 'score' | 'go' | 'augment';
}

/** A played augment, announced beside whoever played it. */
export interface Announcement {
  id: number;
  player: number;
  augment: string;
  /** What it did, when that is more specific than the card's summary. */
  detail?: string;
}

export interface PlayerStats {
  pegging: number;
  hands: number;
  cribs: number;
  handsCounted: number;
  cribsCounted: number;
  bestHand: number;
  augmentsPlayed: number;
}

export interface RoundStats {
  pegging: number;
  hand: number;
  crib: number;
}

export interface Session {
  game: GameState;
  /** Held augments, active effects and the augment deck. */
  aug: AugmentState;
  aiRng: RngState;
  log: LogEntry[];
  nextId: number;
  /** Peg positions on the board. They lag the engine score while a hand is being counted. */
  pegs: { front: number[]; back: number[] };
  counting: { event: CountedEvent; revealed: boolean } | null;
  callouts: (Callout | null)[];
  announcement: Announcement | null;
  stats: PlayerStats[];
  roundStats: RoundStats[];
  /** Events from the latest step, for sound. `step` changes on every step. */
  lastEvents: MatchEvent[];
  step: number;
  /** The game in numbers, for the report sent when it ends. Null for a game saved before reports existed. */
  tally: GameTally | null;
  /** Names this game in its report, so it is never sent twice. */
  gameId: string;
  /** When the game began, by the device's clock. */
  startedAt: number;
  /** The seat of whoever is looking at this screen. */
  me: number;
  /** True when the other seat is a person on another device, not the AI. */
  remote: boolean;
}

export const matchOf = (session: Session): Match => ({ game: session.game, aug: session.aug });

export type SessionAction =
  | { type: 'engine'; action: MatchAction }
  | { type: 'ai'; player: number; level: AiLevel }
  /** The player cut for the deal at this place in the pack; the opponent cuts somewhere else. */
  | { type: 'cutForDeal'; index: number }
  | { type: 'revealCount' }
  | { type: 'ackCount' };

const emptyStats = (): PlayerStats => ({
  pegging: 0, hands: 0, cribs: 0, handsCounted: 0, cribsCounted: 0, bestHand: 0, augmentsPlayed: 0,
});
const emptyRound = (): RoundStats => ({ pegging: 0, hand: 0, crib: 0 });

export function newSession(
  seed: number, augments = true, gameId = '', startedAt = 0, me = HUMAN, remote = false,
  /** Each seat's own deck. Null for a quick game, from one shared pile. */
  decks: string[][] | null = null,
): Session {
  const { game, aug } = createMatch({ players: 2, seed }, {
    enabled: augments, ...(augments && decks ? { delivery: 'ownDecks' as const, decks } : {}),
  });
  return {
    game,
    aug,
    aiRng: seedRng(seed ^ 0x5eed),
    log: [],
    nextId: 1,
    pegs: { front: [...game.scores], back: [...game.backPegs] },
    counting: null,
    callouts: [null, null],
    announcement: null,
    stats: [emptyStats(), emptyStats()],
    roundStats: [emptyRound(), emptyRound()],
    lastEvents: [],
    step: 0,
    tally: newTally(2),
    gameId,
    startedAt,
    me,
    remote,
  };
}

export const nameOf = (player: number, me = HUMAN) => (player === me ? tr('You') : tr('Opponent'));
export const cribOf = (player: number, me = HUMAN) => (player === me ? tr('Your crib') : tr("Opponent's crib"));
/** The heading over a counted hand or crib. */
export const countOf = (player: number, what: 'hand' | 'crib', me = HUMAN) => (what === 'crib' ? cribOf(player, me) : player === me ? tr('Your hand') : tr("Opponent's hand"));

function describeItems(items: ScoreItem[]): string {
  return items.map((i) => trLabel(i.label)).join(' + ');
}

/** A pegging score for the log. What an augment added is given its own amount, so a doubled double can be followed. */
function describePeg(items: ScoreItem[]): string {
  const own = items.filter((i) => !i.augment);
  const added = items.filter((i) => i.augment);
  if (added.length === 0 || own.length === 0) return describeItems(items);
  const base = own.reduce((sum, i) => sum + i.points, 0);
  return [tr('{what} for {points}', { what: describeItems(own), points: base }), ...added.map((i) => `${trLabel(i.label)} +${i.points}`)].join(', ');
}

/** A short call-out for a pegging score: what was made, how many times over, and the points. */
function calloutText(items: ScoreItem[], points: number): string {
  const own = items.filter((i) => !i.augment);
  const base = own.reduce((sum, i) => sum + i.points, 0);
  if (own.length === items.length || base === 0 || points % base !== 0) return tr('{what} for {points}', { what: describeItems(items), points });
  return tr('{what} for {points}', { what: `${describeItems(own)} ×${points / base}`, points });
}

/** Folds one step's events into the log, stats and callouts. */
function absorb(s: Session, events: MatchEvent[], before: Session): void {
  const log = (entry: Omit<LogEntry, 'id'>) => s.log.push({ id: s.nextId++, ...entry });
  const me = s.me;
  const them = 1 - me;
  /** The augment played in this step, if any. */
  const step: { played: Announcement | null } = { played: null };
  for (const e of events) {
    switch (e.type) {
      case 'cutForDeal':
        log({
          kind: 'info',
          text: e.dealer === me ? tr('You cut the {card} and your opponent cut the {card2}. You deal first.', { card: cardText(e.cuts[me]), card2: cardText(e.cuts[them]) })
            : tr('You cut the {card} and your opponent cut the {card2}. Your opponent deals first.', { card: cardText(e.cuts[me]), card2: cardText(e.cuts[them]) }),
        });
        break;
      case 'cutTie':
        log({
          kind: 'info',
          text: tr("You cut the {card} and your opponent cut the {card2}. It's a tie, so cut again.", { card: cardText(e.cuts[me]), card2: cardText(e.cuts[them]) }),
        });
        break;
      case 'dealt':
        s.roundStats = [emptyRound(), emptyRound()];
        s.callouts = [null, null];
        log({ kind: 'round', text: `${tr('Round {round}', { round: e.round })} · ${cribOf(e.dealer, me)}` });
        break;
      case 'discarded':
        log({
          kind: 'info', player: e.player,
          text: e.player === me
            ? tr('You threw {list} to the crib.', { list: e.cards.map(cardText).join(' ') })
            : trn(e.cards.length, 'Opponent threw {n} card to the crib.', 'Opponent threw {n} cards to the crib.'),
        });
        break;
      case 'cribTopUp':
        log({ kind: 'info', text: tr('The crib gets a random card from the deck.') });
        break;
      case 'cribOwner':
        if (step.played) {
          s.announcement = step.played = {
            ...step.played,
            detail: e.player === me ? tr('The crib counts for you this round.') : tr('The crib counts for your opponent this round.'),
          };
        }
        log({ kind: 'info', player: e.player, text: e.player === me ? tr('The crib is yours now.') : tr("The crib is your opponent's now.") });
        break;
      case 'cardMoved': {
        const pending = before.aug.pending;
        if (pending) {
          // The card coming back: say what the whole swap was.
          const detail = pending.player === me
            ? tr('You took the {card} and gave back the {card2}.', { card: cardText(pending.taken), card2: cardText(e.card) })
            : tr('Took your {card} and gave you the {card2}.', { card: cardText(pending.taken), card2: cardText(e.card) });
          s.announcement = { id: s.nextId++, player: pending.player, augment: pending.id, detail };
          log({ kind: 'info', player: pending.player, text: detail });
        } else if (step.played) {
          s.announcement = step.played = {
            ...step.played,
            detail: e.to === me
              ? tr('You took the {card}. Choose a card to give back.', { card: cardText(e.card) })
              : tr('Took your {card}.', { card: cardText(e.card) }),
          };
        }
        break;
      }
      case 'starter':
        if (e.extra) {
          if (step.played) {
            s.announcement = step.played = { ...step.played, detail: tr('There is a second top card: {card}.', { card: cardText(e.card) }) };
          }
          log({ kind: 'info', text: tr('Second top card: {card}', { card: cardText(e.card) }) });
        } else if (e.redraw) {
          // Tell the table exactly what the recut changed.
          if (step.played) {
            s.announcement = step.played = {
              ...step.played,
              detail: e.cribOnly
                ? tr("The crib's top card is now {card}.", { card: cardText(e.card) })
                : tr('The top card changed from {card2} to {card}.', { card: cardText(e.card), card2: cardText(e.replaced!) }),
            };
          }
          log({
            kind: 'info',
            text: e.cribOnly
              ? tr('New top card for the crib: {card}', { card: cardText(e.card) })
              : tr('New top card: {card} replaces {card2}', { card: cardText(e.card), card2: cardText(e.replaced!) }),
          });
        } else {
          log({ kind: 'info', text: tr('Top card: {card}', { card: cardText(e.card) }) });
        }
        break;
      case 'augmentDrawn': {
        const name = trData(augmentDef(e.id).name);
        const comfort = e.reason === 'zeroHand';
        if (e.player === me) s.callouts[me] = { id: s.nextId++, text: tr('Drew {name}', { name }), tone: 'augment' };
        log({
          kind: 'info', player: e.player,
          text: e.player === me ? comfort ? tr('You drew {name} for a hand that scored nothing.', { name }) : tr('You drew {name}.', { name }) : comfort ? tr('Opponent drew an augment for a hand that scored nothing.') : tr('Opponent drew an augment.'),
        });
        break;
      }
      case 'peeked':
        if (step.played) {
          s.announcement = step.played = {
            ...step.played,
            detail: e.player === me ? tr('You saw the {card}.', { card: cardText(e.card) }) : tr('They saw one of your cards.'),
          };
        }
        log({
          kind: 'info', player: e.player,
          text: e.player === me ? tr("You saw the {card} in your opponent's hand.", { card: cardText(e.card) }) : tr('Opponent saw one of your cards.'),
        });
        break;
      case 'cardSwapped':
        if (step.played && e.player === me) {
          s.announcement = step.played = { ...step.played, detail: tr('You swapped the {card} for the {card2}.', { card: cardText(e.from), card2: cardText(e.to) }) };
        }
        log({
          kind: 'info', player: e.player,
          text: e.player === me ? tr('You swapped the {card} for the {card2}.', { card: cardText(e.from), card2: cardText(e.to) }) : tr('Opponent swapped a card.'),
        });
        break;
      case 'augmentDropped':
        log({
          kind: 'info', player: e.player,
          text: e.player === me ? tr('You dropped {name}.', { name: trData(augmentDef(e.id).name) }) : tr('Opponent dropped an augment.'),
        });
        break;
      case 'augmentPlayed': {
        const def = augmentDef(e.id);
        s.stats[e.player].augmentsPlayed += 1;
        s.announcement = step.played = { id: s.nextId++, player: e.player, augment: e.id };
        log({
          kind: 'score', player: e.player,
          text: e.player === me ? tr('You play {name}', { name: trData(def.name) }) : tr('Opponent plays {name}', { name: trData(def.name) }),
          detail: [trData(def.summary)],
        });
        break;
      }
      case 'ruleEnded':
        log({ kind: 'info', text: tr('{name} is no longer in force.', { name: trData(augmentDef(e.id).name) }) });
        break;
      case 'cribShown':
        log({
          kind: 'info', player: e.player,
          text: tr('{whose}: {list} and one hidden card.', { whose: cribOf(e.player, me), list: e.cards.map(cardText).join(' ') }),
        });
        break;
      case 'hiddenCard': {
        const mine = e.player === me;
        const swapped = e.swap && e.from && e.to ? { card: cardText(e.from), card2: cardText(e.to) } : null;
        log({ kind: 'info', player: e.player, text: swapped
          ? mine ? tr('You swap the hidden {card} for {card2}.', swapped) : tr('Opponent swaps the hidden {card} for {card2}.', swapped)
          : mine ? tr('You keep the hidden card.') : tr('Opponent keeps the hidden card.') });
        break;
      }
      case 'played':
        log({
          kind: 'info', player: e.player,
          text: `${e.player === me ? tr('You play {name}', { name: cardText(e.card) }) : tr('Opponent plays {name}', { name: cardText(e.card) })} · ${tr('Count {count}', { count: e.count })}`,
        });
        break;
      case 'go':
        s.callouts[e.player] = { id: s.nextId++, text: tr('Go'), tone: 'go' };
        log({ kind: 'info', player: e.player, text: e.player === me ? tr('You say go.') : tr('Opponent says go.') });
        break;
      case 'counted':
        s.counting = { event: e, revealed: false };
        break;
      case 'score': {
        const stats = s.stats[e.player];
        const round = s.roundStats[e.player];
        if (e.source === 'hand') {
          stats.hands += e.points;
          round.hand += e.points;
        } else if (e.source === 'crib') {
          stats.cribs += e.points;
          round.crib += e.points;
        } else {
          stats.pegging += e.points;
          round.pegging += e.points;
          s.callouts[e.player] = {
            id: s.nextId++, text: calloutText(e.items, e.points), tone: 'score',
          };
          log({
            kind: 'score', player: e.player,
            text: e.player === me ? tr('You peg {points}: {what}', { points: e.points, what: describePeg(e.items) }) : tr('Opponent pegs {points}: {what}', { points: e.points, what: describePeg(e.items) }),
          });
        }
        break;
      }
      case 'targetReached': {
        // Two seats, two teams: the team is the seat.
        const who = e.team;
        const target = s.game.config.target;
        const said = s.callouts[who];
        const fresh = said && said.id !== before.callouts[who]?.id;
        s.callouts[who] = {
          id: s.nextId++, tone: 'score',
          text: fresh ? `${said.text} · ${target}!` : tr('{target}! The round plays on', { target }),
        };
        log({
          kind: 'info', player: who,
          text: who === me ? tr('You reach {target}. The round plays on until everything is counted.', { target }) : tr('Opponent reaches {target}. The round plays on until everything is counted.', { target }),
        });
        break;
      }
      case 'gameOver': {
        const won = e.winner === teamOf(s.game.config, me);
        const skunk = Math.max(...e.skunks);
        const margin = skunk === 2 ? ` · ${tr('Double skunk')}` : skunk === 1 ? ` · ${tr('Skunk')}` : '';
        log({
          kind: 'result',
          text: `${won ? tr('You win') : tr('Opponent wins')} ${Math.max(...e.scores)}–${Math.min(...e.scores)}${margin}`,
        });
        break;
      }
      default:
        break;
    }
  }

  // Counted hands are logged after scoring so the stats above are settled.
  for (const e of events) {
    if (e.type !== 'counted') continue;
    const stats = s.stats[e.player];
    if (e.what === 'hand') {
      stats.handsCounted += 1;
      stats.bestHand = Math.max(stats.bestHand, e.breakdown.total);
    } else {
      stats.cribsCounted += 1;
    }
    log({
      kind: 'score', player: e.player,
      text: `${countOf(e.player, e.what, me)}: ${e.breakdown.total} (${e.cards.map(cardText).join(' ')})`,
      detail: e.breakdown.items.map((i) => tr('{what} for {points}', { what: trLabel(i.label), points: i.points })),
    });
  }
}

function step(session: Session, action: MatchAction, aiRng: RngState): Session {
  let result;
  try {
    result = applyMatchAction(matchOf(session), action);
  } catch {
    return session; // An illegal tap changes nothing.
  }
  const s: Session = {
    ...session,
    game: result.match.game,
    aug: result.match.aug,
    aiRng,
    log: [...session.log],
    callouts: [...session.callouts],
    stats: session.stats.map((p) => ({ ...p })),
    roundStats: session.roundStats.map((r) => ({ ...r })),
    lastEvents: result.events,
    step: session.step + 1,
    tally: session.tally ? tallyStep(session.tally, matchOf(session), action, result) : null,
  };
  absorb(s, result.events, session);
  if (s.log.length > 400) s.log = s.log.slice(-400);
  // While a hand is being counted the pegs wait for the count to be shown.
  if (!s.counting) s.pegs = { front: [...s.game.scores], back: [...s.game.backPegs] };
  return s;
}

/**
 * The cut for the deal after the player picked the card at `index`: the other
 * seat takes a different card, chosen by the seeded generator.
 */
export function cutForDealAction(session: Session, index: number): [MatchAction, RngState] {
  const pack = cutForDealPack(session.game).length;
  const [offset, rng] = nextInt(session.aiRng, pack - 1);
  const picks: number[] = [];
  picks[session.me] = index;
  picks[1 - session.me] = (index + 1 + offset) % pack;
  return [{ type: 'cutForDeal', picks }, rng];
}

export function reduceSession(session: Session, a: SessionAction): Session {
  switch (a.type) {
    case 'engine':
      return step(session, a.action, session.aiRng);
    case 'ai': {
      const [action, rng] = chooseMatchAction(matchOf(session), a.player, a.level, session.aiRng);
      return step(session, action, rng);
    }
    case 'cutForDeal': {
      const [action, rng] = cutForDealAction(session, a.index);
      return step(session, action, rng);
    }
    case 'revealCount':
      if (!session.counting || session.counting.revealed) return session;
      return {
        ...session,
        counting: { ...session.counting, revealed: true },
        pegs: { front: [...session.game.scores], back: [...session.game.backPegs] },
      };
    case 'ackCount':
      if (!session.counting) return session;
      return {
        ...session,
        counting: null,
        pegs: { front: [...session.game.scores], back: [...session.game.backPegs] },
      };
  }
}

/** Card ids on show in the count panel, which the table must not draw a second time. */
export function countingIds(session: Session): Set<string> {
  return new Set(session.counting ? session.counting.event.cards.map((c: Card) => c.id) : []);
}
