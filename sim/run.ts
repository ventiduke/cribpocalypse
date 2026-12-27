// AI-vs-AI simulation from the command line.
//
//   npm run sim -- --games 2000 --seed 1 --levels hard,medium
//   npm run sim -- --players 3 --levels medium,medium,medium --json sim/out/three.json
//
// Options:
//   --games N        how many games (default 1000)
//   --seed N         seed of the first game; game i uses seed + i (default 1)
//   --players N      2, 3 or 4 (default 2)
//   --levels a,b     AI level by seat: easy, medium or hard (default medium for all)
//   --augments       play with augments (shared deck, every augment in the pool)
//   --pool a,b       augment ids to use; implies --augments
//   --rules a,b      House Rules in force from the first deal; implies --augments
//   --decks a,b      each seat plays its own deck: first, peg-leg, crib-baron, black-tie or random
//   --json FILE      also write one row per game as JSON

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { AI_LEVELS, AiLevel } from '../src/ai';
import { ALL_AUGMENT_IDS, AUGMENTS, HOUSE_DECKS, QUICK_IDS, STARTER_DECK, fillDeck, isHouseRule } from '../src/augments';
import { simulate } from './simulate';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const players = Number(arg('players', '2')) as 2 | 3 | 4;
if (![2, 3, 4].includes(players)) throw new Error('--players must be 2, 3 or 4');
const games = Number(arg('games', '1000'));
const seed = Number(arg('seed', '1'));
const named = arg('levels', '').split(',').filter(Boolean) as AiLevel[];
for (const level of named) {
  if (!AI_LEVELS.includes(level)) throw new Error(`Unknown level "${level}". Use ${AI_LEVELS.join(', ')}.`);
}
const levels = Array.from({ length: players }, (_, i) => named[i] ?? named[0] ?? 'medium');

const pool = arg('pool', '').split(',').filter(Boolean);
for (const id of pool) {
  if (!AUGMENTS[id]) throw new Error(`Unknown augment "${id}". Use ${ALL_AUGMENT_IDS.join(', ')}.`);
}
const rules = arg('rules', '').split(',').filter(Boolean);
for (const id of rules) if (!AUGMENTS[id] || !isHouseRule(AUGMENTS[id])) throw new Error(`"${id}" is not a House Rule.`);
const withAugments = process.argv.includes('--augments') || pool.length > 0 || rules.length > 0 || process.argv.includes('--decks');
const augments = withAugments ? {
  enabled: true, startRules: rules,
  // Rules alone: play with those and nothing else in the pack.
  pool: pool.length || (rules.length && !process.argv.includes('--augments')) ? pool : QUICK_IDS,
} : undefined;

const slug = (name: string) => name.toLowerCase().replace(/ /g, '-');
const deckNames = arg('decks', '').split(',').filter(Boolean);
const deckFor = (name: string, seat: number, seed: number): string[] => {
  if (name === 'random') return fillDeck([], seed * 7 + seat);
  const deck = name === 'first' ? STARTER_DECK : HOUSE_DECKS.find((d) => slug(d.name) === name);
  if (!deck) throw new Error(`Unknown deck "${name}". Use first, random, ${HOUSE_DECKS.map((d) => slug(d.name)).join(', ')}.`);
  return deck.cards;
};
const decks = deckNames.length > 0
  ? (at: number) => levels.map((_level, seat) => deckFor(deckNames[seat] ?? deckNames[0], seat, at)) : undefined;

const started = Date.now();
const { summary, results } = simulate({ games, seed, levels, players, augments, decks });
const seconds = (Date.now() - started) / 1000;

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const num = (x: number) => x.toFixed(2);

console.log(`\n${games} games, ${players} players, seeds ${seed}..${seed + games - 1} (${seconds.toFixed(1)}s)`);
console.log(withAugments ? decks ? `Decks: ${deckNames.join(' against ')}\n` : `Augments: ${augments!.pool.join(', ')} (shared deck)\n` : 'Vanilla cribbage, no augments\n');
if (players === 4) {
  console.log(`Team 0 (seats 0 and 2: ${levels[0]}, ${levels[2]})  wins ${pct(summary.winRate[0])}`);
  console.log(`Team 1 (seats 1 and 3: ${levels[1]}, ${levels[3]})  wins ${pct(summary.winRate[1])}`);
} else {
  levels.forEach((level, seat) => console.log(`Seat ${seat} (${level})  wins ${pct(summary.winRate[seat])}`));
}
console.log(`First dealer wins   ${pct(summary.firstDealerWinRate)}`);
console.log(`Rounds per game     ${num(summary.avgRounds)}`);
console.log(`Skunks              ${pct(summary.skunkRate)} (double: ${pct(summary.doubleSkunkRate)})`);
console.log('\nPoints per round    pegging   hand   crib   total');
summary.perRound.forEach((p, seat) => {
  console.log(
    `  seat ${seat} ${levels[seat].padEnd(8)}  ${num(p.pegging).padStart(6)} ${num(p.hand).padStart(6)} ${num(p.crib).padStart(6)}  ${num(p.total).padStart(6)}`,
  );
});
if (players === 2) {
  console.log(`\nDealer scores ${num(summary.dealerPerRound)} a round, non-dealer ${num(summary.ponePerRound)}`);
  console.log(`Dealer advantage    ${num(summary.dealerPerRound - summary.ponePerRound)} points a round`);
}

if (withAugments) {
  console.log('\nAugment            drawn/game  played/game  points/play');
  for (const [id, a] of Object.entries(summary.augments)) {
    console.log(`  ${id.padEnd(16)} ${num(a.drawnPerGame).padStart(10)} ${num(a.playedPerGame).padStart(12)} ${num(a.pointsPerPlay).padStart(12)}`);
  }
  console.log(`Held unplayed at the end: ${num(summary.heldAtEnd)} per player`);
  if (summary.playedOut.rate > 0) {
    console.log(
      `Games ending on a played-out round: ${pct(summary.playedOut.rate)}. `
      + `First to the target lost ${pct(summary.playedOut.flipped)} of them; `
      + `the side that asked won ${pct(summary.playedOut.wonByPlayer)}.`,
    );
  }
}

const jsonPath = arg('json', '');
if (jsonPath) {
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, JSON.stringify({ summary, results }, null, 2));
  console.log(`\nWrote ${jsonPath}`);
}
