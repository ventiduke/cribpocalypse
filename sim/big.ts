// The big table, computer against computer: is every seat worth the same?
//
//   npx tsx sim/big.ts --players 8 --games 400 [--augments] [--level medium]

import { BIG_BRAIN } from '../src/ai/big';
import { fillDeck } from '../src/augments';
import { BigConfig, SeatPlayer, createBig, stepBig } from '../src/big';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const n = Number(arg('players', '8'));
const games = Number(arg('games', '400'));
const from = Number(arg('seed', '1'));
const levels = arg('level', 'medium').split(',') as SeatPlayer[];
const augments = process.argv.includes('--augments');

const wins = new Array<number>(n).fill(0);
const firstCribs = [0, 0];
const rounds: Record<number, number> = {};
const sums = { pegging: 0, hands: 0, cribs: 0, played: 0, rounds: 0, inPegging: 0, last: 0 };
let seatRounds = 0;
for (let g = 0; g < games; g++) {
  const seed = from + g;
  const config: BigConfig = {
    seats: Array.from({ length: n }, (_, i) => levels[i] ?? levels[0]), target: 121, seed,
    decks: augments ? Array.from({ length: n }, (_, i) => fillDeck([], seed * 11 + i)) : null,
  };
  let state = createBig(config);
  const first = state.cribSeats;
  for (let next = stepBig(state, BIG_BRAIN); next; next = stepBig(next, BIG_BRAIN)) state = next;
  if (state.phase !== 'over' || state.winner === null) throw new Error(`game ${seed} did not finish`);
  wins[state.winner]++;
  if (first.includes(state.winner)) firstCribs[0]++; else firstCribs[1]++;
  rounds[state.round] = (rounds[state.round] ?? 0) + 1;
  sums.rounds += state.round;
  sums.last += Math.min(...state.scores);
  if (state.rows.every((r) => r.hand === null)) sums.inPegging++;
  seatRounds += state.round * n;
  for (const s of state.stats) { sums.pegging += s.pegging; sums.hands += s.hands; sums.cribs += s.cribs; sums.played += s.augmentsPlayed; }
}
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.log(`${n} players, ${games} games${augments ? ', augments' : ''}: seats win ${wins.map((w) => pct(w / games)).join(' ')} (even ${pct(1 / n)}, noise about ${pct(Math.sqrt((1 / n) * (1 - 1 / n) / games))})`);
console.log(`  first crib seats win ${pct(firstCribs[0] / games / (n > 5 ? 2 : 1))} each; rounds ${(sums.rounds / games).toFixed(1)}: ${Object.entries(rounds).map(([r, c]) => `${r}=${pct(c / games)}`).join(' ')}`);
console.log(`  a round each: pegging ${(sums.pegging / seatRounds).toFixed(2)}, hand ${(sums.hands / seatRounds).toFixed(2)}, crib ${(sums.cribs / seatRounds).toFixed(2)}; augments played a game each ${(sums.played / games / n).toFixed(1)}; won in pegging ${pct(sums.inPegging / games)}; last place averages ${(sums.last / games).toFixed(0)}`);
