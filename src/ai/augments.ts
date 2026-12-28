// Deciding when to play a held augment. For each playable augment the AI
// estimates how many points playing it now is worth, and plays the best one
// if that beats a threshold.

import {
  AugmentDef, HeldAugment, Match, MatchAction, augmentDef, dropNeed, flushBonusPoints, hasAllSuits, handlerFor, isBase, isHouseRule,
  longestSuit, nextPegPoints, offerFor, pegKinds, playWindow, playableAugments, rulesFor, rulesFull, twinPoints, twinsOf, windowBlockers,
} from '../augments';
import { Card, fullDeck } from '../engine/cards';
import { GameState, cribOwnerOf, seatsFromDealer, startersFor, teamOf } from '../engine/game';
import { scoreCards, scoreCardsTotal, subsets } from '../engine/scoring';
import { TableRules } from '../engine/rules';
import { viewFor } from '../engine/view';
import { cribValue, rankDiscards } from './discard';
import { bestDoublePlay, immediateItems, immediatePoints, legalOptions } from './pegging';

/** Minimum expected gain, in points, before the AI spends an augment. */
export const PLAY_THRESHOLD = 1.5;

/** A House Rule helps both sides alike, so it is brought in as soon as this round's cards favour the player at all. */
const RULE_THRESHOLD = 0.4;
/** A base card is worth little, so it is played once it brings this share of what it is worth. */
const BASE_SHARE = 0.75;
/** How much better three new cards should be than the ones on offer before they are swapped. */
const REDRAW_MARGIN = 0.8;

/** Rough values the AI cannot work out from what it sees. */
const AVERAGE_CRIB = 4.7;
/** What a second starter adds to someone else's hand, and to a crib, on average. */
const SECOND_STARTER_HAND = 4.2;
const SECOND_STARTER_CRIB = 3.6;
/** Points per card still to be pegged. */
const PEG_PER_CARD = 0.8;
/** A kept hand the AI has not seen, or its own before the cut. */
const AVERAGE_HAND = 8;
/** How far ahead on totals the AI wants to be before it asks for everything to be counted. */
const PLAY_OUT_MARGIN = 2;

function unseenBy(match: Match, player: number): Card[] {
  const g = match.game;
  const seen = new Set<string>([
    ...g.kept[player].map((c) => c.id),
    ...g.hands[player].map((c) => c.id),
    ...g.thrown[player].map((c) => c.id),
    ...g.peg.played.map((p) => p.card.id),
    ...g.burned.map((c) => c.id),
    ...(g.starter ? [g.starter.id] : []),
    ...(g.extraStarter ? [g.extraStarter.id] : []),
    ...(g.cribStarter ? [g.cribStarter.id] : []),
  ]);
  return fullDeck().filter((c) => !seen.has(c.id));
}

function ownsCrib(g: GameState, player: number): boolean {
  return teamOf(g.config, cribOwnerOf(g)) === teamOf(g.config, player);
}

/** The player's hand score if `main` were the starter, respecting a second starter or none. */
function handWith(g: GameState, player: number, main: Card | null): number {
  if (g.noStarter[player]) return scoreCardsTotal(g.kept[player], [], false, g.rules);
  const starters = [main, g.extraStarter].filter((c): c is Card => c !== null);
  return scoreCardsTotal(g.kept[player], starters, false, g.rules);
}

function cribWith(g: GameState, main: Card): number {
  const starters = [main, g.extraStarter].filter((c): c is Card => c !== null);
  return scoreCardsTotal(g.crib, starters, true, g.rules);
}

/**
 * What a seat can expect to add before the round is over: cards still to peg,
 * the hand, and the crib if it is theirs. `seer` knows only their own cards.
 */
function restOfRound(g: GameState, seat: number, seer: number): { peg: number; hand: number; crib: number } {
  const own = seat === seer;
  const cards = g.phase === 'pegging' ? g.hands[seat].length : 4;
  const peg = g.phase === 'count' ? 0 : cards * PEG_PER_CARD;
  const hand = own && g.starter ? handWith(g, seat, g.starter) : AVERAGE_HAND;
  let crib = 0;
  if (ownsCrib(g, seat)) crib = own && g.thrown[seat].length > 0 ? cribValue(g.thrown[seat]) : AVERAGE_CRIB;
  return { peg, hand, crib };
}

function average(cards: readonly Card[], value: (card: Card) => number): number {
  return cards.reduce((sum, c) => sum + value(c), 0) / cards.length;
}

/** The best score the player can keep from `cards`, holding `size` of them, with their starters. */
function bestKeep(cards: readonly Card[], size: number, starters: readonly Card[], rules: TableRules): { keep: Card[]; score: number } {
  let best = { keep: cards.slice(0, size), score: -1 };
  for (const keep of subsets(cards, size)) {
    const score = scoreCardsTotal(keep, starters, false, rules);
    if (score > best.score) best = { keep, score };
  }
  return best;
}

/** What each rule adds to an average hand: a hand has to do better than this to gain by it. */
const AVERAGE_FROM_RULE = { redFlush: 0.5, queenNobs: 0.15, aceHigh: 0.5 };

/**
 * What a House Rule is worth to the player who brings it in now. It binds both
 * sides alike, so over a game it evens out: the edge is this round's cards,
 * which only the player knows.
 */
function houseRuleGain(match: Match, player: number, def: AugmentDef): number {
  const g = match.game;
  const changes = (def.effect.rules ?? {}) as Partial<TableRules>;
  const view = viewFor(g, player);
  let gain = 0;
  const counted = (Object.keys(AVERAGE_FROM_RULE) as (keyof typeof AVERAGE_FROM_RULE)[]).find((rule) => changes[rule]);
  if (counted) {
    const after = rulesFor([...match.aug.rules.map((rule) => augmentDef(rule.id)), def]);
    const best = (rules: TableRules) => rankDiscards({ ...view, rules })[0].value;
    gain += best(after) - best(g.rules) - AVERAGE_FROM_RULE[counted];
  }
  if (changes.hiddenCrib) gain += ownsCrib(g, player) ? 0.5 : -0.5;
  if (changes.pegFlush) gain += longestSuit(view.hand, g.rules).length >= 4 ? 0.5 : -0.2;
  if (changes.aceHigh) gain += view.hand.some((c) => c.rank === 1) ? 0.3 : -0.1;
  if (changes.playOut) gain += Math.max(0, playOutGain(g, player));
  return gain;
}

/**
 * How far this player expects to out-count a rival who would get to the
 * target first this round. -Infinity when there is no such rival.
 */
function playOutGain(g: GameState, player: number): number {
  const team = teamOf(g.config, player);
  const rival = g.hands.map((_h, seat) => seat)
    .filter((seat) => teamOf(g.config, seat) !== team)
    .sort((a, b) => g.scores[teamOf(g.config, b)] - g.scores[teamOf(g.config, a)])[0];
  const mine = restOfRound(g, player, player);
  const theirs = restOfRound(g, rival, player);
  const myNeed = g.config.target - g.scores[team];
  const theirNeed = g.config.target - g.scores[teamOf(g.config, rival)];
  const myTotal = mine.peg + mine.hand + mine.crib - myNeed;
  const theirTotal = theirs.peg + theirs.hand + theirs.crib - theirNeed;
  if (theirTotal < 0) return -Infinity; // they are not getting there this round
  // The non-dealer counts first. They beat us to it by counting before us, or by pegging out.
  const theyCountFirst = seatsFromDealer(g).indexOf(rival) < seatsFromDealer(g).indexOf(player);
  const threat = theyCountFirst
    ? theirNeed <= theirs.peg + theirs.hand
    : theirNeed <= theirs.peg + 1 || myNeed > mine.peg + mine.hand;
  return threat && myTotal - theirTotal > PLAY_OUT_MARGIN ? myTotal - theirTotal : -Infinity;
}

/** Expected points gained by playing this augment now. Negative means it would hurt. */
export function estimateGain(match: Match, player: number, held: HeldAugment): number {
  const g = match.game;
  const def = augmentDef(held.id);
  const window = playWindow(match, player, held);
  if (!window) return -Infinity;
  const hand = g.kept[player];

  switch (def.effect.handler) {
    case 'multiplyPegging': {
      const factor = Number(def.effect.factor ?? 2);
      const view = viewFor(g, player);
      const now = Math.max(0, ...legalOptions(view).map((o) => immediatePoints(view, o.card, o.high)));
      if (def.effect.plays !== undefined) return now * (factor - 1);
      const mine = g.hands[player].length;
      if (!def.effect.everyone) return mine * PEG_PER_CARD * (factor - 1);
      // Everyone doubles: worth it when this play scores and the others have less left to play.
      const theirs = Math.max(0, ...g.hands.map((h, seat) => (
        teamOf(g.config, seat) === teamOf(g.config, player) ? 0 : h.length)));
      return (now + (mine - 1 - theirs) * PEG_PER_CARD) * (factor - 1);
    }
    case 'lowHandBonus': {
      // Exact over every starter the player has not seen.
      const table = (def.effect.table ?? {}) as Record<string, number>;
      const starters = g.noStarter[player] ? [null] : unseenBy(match, player);
      let plain = 0;
      let withBonus = 0;
      for (const starter of starters) {
        const score = handWith(g, player, starter);
        plain += score;
        const bonus = table[String(score)];
        // The payout replaces the hand's own points.
        if (bonus !== undefined) withBonus += bonus;
      }
      return (withBonus - plain) / starters.length;
    }
    case 'redrawStarter': {
      if (window === 'cribCount') {
        // The crib is face up by now. Its owner wants a better starter, the other player a worse one.
        const now = cribWith(g, g.cribStarter ?? g.starter!);
        const change = average(g.deck, (c) => cribWith(g, c)) - now;
        return ownsCrib(g, player) ? change : -change;
      }
      // After the cut: compare the hand with this starter against an average starter.
      if (g.noStarter[player]) return -Infinity;
      return average(unseenBy(match, player), (c) => handWith(g, player, c)) - handWith(g, player, g.starter);
    }
    case 'extraStarter': {
      // Everyone gains. Worth it when this hand gains more than the others, or the crib is ours.
      const mine = g.noStarter[player] ? 0 : average(unseenBy(match, player), (c) =>
        scoreCardsTotal(hand, [g.starter!, c], false, g.rules)) - handWith(g, player, g.starter);
      const opponents = g.hands.filter((_h, seat) => teamOf(g.config, seat) !== teamOf(g.config, player)).length;
      const crib = ownsCrib(g, player) ? SECOND_STARTER_CRIB : -SECOND_STARTER_CRIB;
      return mine - opponents * SECOND_STARTER_HAND + crib;
    }
    case 'takeCrib': {
      // The crib moves from them to us: a swing of twice its value.
      const thrown = g.thrown[player];
      return 2 * (thrown.length > 0 ? cribValue(thrown) : AVERAGE_CRIB);
    }
    case 'stealCard': {
      // Any unseen card may come: take the best hand from the five. Their loss is a bonus.
      const starters = startersFor(g, player);
      const now = scoreCardsTotal(hand, starters, false, g.rules);
      const better = average(unseenBy(match, player), (c) => bestKeep([...hand, c], hand.length, starters, g.rules).score);
      return better - now + 1;
    }
    case 'flushBonus': {
      const starters = startersFor(g, player);
      const natural = scoreCards(hand, starters, false, g.rules).items.filter((i) => i.kind === 'flush');
      const paid = flushBonusPoints(def, longestSuit([...hand, ...starters], g.rules).length);
      const gain = paid - natural.reduce((sum, i) => sum + i.points, 0);
      // A little more when the crib is ours: it may hold a short flush too.
      return paid > 0 ? gain + (ownsCrib(g, player) ? 0.7 : 0) : -Infinity;
    }
    case 'keepExtra': {
      // Compare the best throw each way. An extra card to peg with is worth a little too.
      const view = viewFor(g, player);
      const extra = Number(def.effect.extra ?? 1);
      const usual = rankDiscards(view)[0].value;
      const kept = rankDiscards(view, Math.max(0, view.discardNeed - extra), true)[0].value;
      return kept - usual + PEG_PER_CARD * extra;
    }
    case 'playAgain': {
      // What two cards in a row make together, beyond what the first makes alone.
      const view = viewFor(g, player);
      const double = bestDoublePlay(view);
      if (!double) return -Infinity;
      const single = Math.max(0, ...legalOptions(view).map((o) => immediatePoints(view, o.card, o.high)));
      return double.points - single;
    }
    case 'tableRule':
      return houseRuleGain(match, player, def);
    case 'pegNow': case 'starterPays': case 'poorHand': case 'cribPoints':
      // Points for certain, or as good as.
      return Number(def.effect.points ?? 1);
    case 'nextPeg': {
      const view = viewFor(g, player);
      const kinds = pegKinds(def);
      if (kinds.includes('lastCard')) return nextPegPoints(def, 1) * (g.hands[player].length >= 3 ? 0.8 : 0.5);
      // Wait for the turn it pays on.
      const pays = legalOptions(view).flatMap((o) => immediateItems(view, o.card, o.high))
        .filter((i) => kinds.includes(i.kind)).map((i) => nextPegPoints(def, i.points));
      return Math.max(-Infinity, ...pays);
    }
    case 'peek':
      // Worth more the more there is still to play.
      return Math.max(...g.hands.map((h, seat) => (seat === player ? 0 : h.length))) >= 3 ? def.worth : -Infinity;
    case 'swapForRandom':
      return bestSwap(match, player).gain;
    case 'keepAllNext': {
      // Two cards more than usual, as far as there is room to hold them.
      const { mean, best } = offerWorth(match, player);
      const room = (match.aug.config.handLimit ?? 9) - (match.aug.hands[player].length - 1);
      return (match.aug.config.offerSize * mean - best) * (room >= 3 ? 1 : room === 2 ? 0.7 : 0.4);
    }
    case 'redrawOffer': {
      const now = Math.max(...offerFor(match, player).map((o) => keepValue(match, player, o)));
      // The new three have to be clearly better: this card is spent on them.
      return offerWorth(match, player).best - now;
    }
    case 'starterTwins': {
      // Known once the starter is up. A single point is held back for a better match.
      const points = twinsOf(hand, startersFor(g, player)).reduce((sum, card) => sum + twinPoints(card), 0);
      return points > 0 ? points + 0.5 : -Infinity;
    }
    case 'allSuits':
      return hasAllSuits(hand) ? Number(def.effect.points ?? 8) : -Infinity;
    default:
      return -Infinity;
  }
}

/** What a card would add to what the player holds. A second copy is worth less: there is seldom room for both. */
function keepValue(match: Match, player: number, offered: HeldAugment): number {
  const copies = match.aug.hands[player].filter((h) => h.id === offered.id && h.uid !== offered.uid).length;
  return augmentDef(offered.id).worth - copies;
}

/** The worth of an average card of the player's deck, and of the best card of an average offer. */
function offerWorth(match: Match, player: number): { mean: number; best: number } {
  const worth = (match.aug.config.decks[player] ?? []).map((id) => augmentDef(id).worth).sort((a, b) => a - b);
  const n = worth.length;
  if (n < 3) return { mean: 0, best: 0 };
  // The card in place i is the best of three when the other two come from the i below it.
  const best = worth.reduce((sum, w, i) => sum + (w * i * (i - 1)) / 2, 0) / ((n * (n - 1) * (n - 2)) / 6);
  return { mean: worth.reduce((a, b) => a + b, 0) / n, best };
}

/** The card to put back for a random one from the pack, and what that is likely to add to the hand. */
function bestSwap(match: Match, player: number): { card: string; gain: number } {
  const g = match.game;
  const hand = g.hands[player];
  const size = hand.length - 2;
  const now = bestKeep(hand, size, [], g.rules).score;
  const held = new Set(hand.map((c) => c.id));
  const unseen = fullDeck().filter((c) => !held.has(c.id));
  let best = { card: hand[0].id, gain: -Infinity };
  // Only a card that would be thrown anyway is worth giving up.
  for (const card of rankDiscards(viewFor(g, player))[0].thrown) {
    const rest = hand.filter((c) => c !== card);
    const gain = average(unseen, (c) => bestKeep([...rest, c], size, [], g.rules).score) - now;
    if (gain > best.gain) best = { card: card.id, gain };
  }
  return best;
}

/** The card to keep from the ones on offer: the one that adds most. The easy AI takes the first. */
export function chooseOffered(match: Match, player: number, careless = false): number {
  const offer = offerFor(match, player);
  if (careless) return offer[0].uid;
  return offer.reduce((a, b) => (keepValue(match, player, b) > keepValue(match, player, a) ? b : a)).uid;
}

/**
 * The throw to make when a held or active augment pays for the shape of the
 * kept hand, or null when no augment has a say and the usual throw stands.
 */
export function chooseAugmentDiscard(match: Match, player: number): string[] | null {
  const g = match.game;
  if (g.phase !== 'discard') return null;
  const ids = [
    ...match.aug.hands[player].map((held) => held.id),
    ...match.aug.active.filter((effect) => effect.player === player).map((effect) => effect.id),
  ];
  const suited = ids.map(augmentDef).find((def) => def.effect.handler === 'allSuits');
  if (!suited) return null;
  const bonus = Number(suited.effect.points ?? 8);
  let best: { thrown: Card[]; value: number } | null = null;
  for (const option of rankDiscards(viewFor(g, player))) {
    const value = option.value + (hasAllSuits(option.keep) ? bonus : 0);
    if (!best || value > best.value) best = { thrown: option.thrown, value };
  }
  return best ? best.thrown.map((card) => card.id) : null;
}

/** The card to hand over when an augment asks for one: the one the hand misses least. */
export function chooseGive(match: Match, player: number): string {
  const g = match.game;
  const cards = g.kept[player].filter((c) => g.hands[player].includes(c));
  const pool = cards.length > 0 ? cards : g.hands[player];
  const all = g.kept[player];
  let best = pool[0];
  let bestScore = -1;
  for (const card of pool) {
    const score = scoreCardsTotal(all.filter((c) => c !== card), startersFor(g, player), false, g.rules);
    if (score > bestScore) {
      best = card;
      bestScore = score;
    }
  }
  return best.id;
}

/**
 * The augments to drop to get down to the limit: the ones worth least. A
 * second copy is worth less than the first, since there is seldom room for both.
 */
export function chooseDrop(match: Match, player: number): number[] {
  const hand = [...match.aug.hands[player]];
  const out: number[] = [];
  const value = (held: HeldAugment) =>
    augmentDef(held.id).worth - hand.filter((h) => h.id === held.id && h.uid < held.uid).length;
  for (let need = dropNeed(match, player); need > 0; need--) {
    const least = hand.reduce((a, b) => (value(b) < value(a) ? b : a));
    hand.splice(hand.indexOf(least), 1);
    out.push(least.uid);
  }
  return out;
}

/**
 * The augment action for this player, if any: play the most valuable augment,
 * or pass when the game is waiting on them. Null means there is nothing to do
 * with augments and the player should take a normal turn.
 */
export function chooseAugmentAction(match: Match, player: number, greedy = false): MatchAction | null {
  if (match.aug.pending) {
    return match.aug.pending.player === player
      ? { type: 'give', player, card: chooseGive(match, player) }
      : null;
  }
  if (dropNeed(match, player) > 0) return { type: 'drop', player, uids: chooseDrop(match, player) };
  const playable = playableAugments(match, player);
  const threshold = (def: AugmentDef) => (
    isBase(def) ? def.worth * BASE_SHARE : def.effect.handler === 'redrawOffer' ? REDRAW_MARGIN : isHouseRule(def) ? RULE_THRESHOLD : PLAY_THRESHOLD);
  let best: HeldAugment | null = null;
  let bestGain = -Infinity;
  for (const held of playable) {
    const def = augmentDef(held.id);
    const gain = estimateGain(match, player, held);
    if (!greedy && gain <= threshold(def)) continue;
    if (gain > bestGain || (greedy && !best && gain > -Infinity)) {
      best = held;
      bestGain = gain;
    }
  }
  if (best) {
    if (handlerFor(augmentDef(best.id)).needsCard) {
      return { type: 'augment', player, uid: best.uid, card: bestSwap(match, player).card };
    }
    const full = isHouseRule(augmentDef(best.id)) && rulesFull(match.aug);
    // With the table full, the oldest House Rule makes way.
    return { type: 'augment', player, uid: best.uid, ...(full ? { replace: match.aug.rules[0].uid } : {}) };
  }
  if (offerFor(match, player).length > 0) return { type: 'choose', player, uid: chooseOffered(match, player, greedy) };
  return windowBlockers(match).includes(player) ? { type: 'pass', player } : null;
}
