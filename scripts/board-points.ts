// What a board is made of, as points, for scripts/board.py: its edges, its track and its holes.
import { readFileSync } from 'node:fs';
import { BoardShape, boardProblems, boxOf, holeOf, trackSpots, walk } from '../src/theme/boards';

const shape = JSON.parse(readFileSync(`data/boards/${process.argv[2]}.json`, 'utf8')) as BoardShape;
const problems = boardProblems(shape);
if (problems.length > 0) { console.error(problems.slice(0, 8).join('\n')); process.exit(1); }
const spots = trackSpots(shape);
const at = (n: number, across: number) => {
  const [a, b] = [spots[n + 1], spots[n + 2]];
  return [(a.x + b.x) / 2 + a.nx * across, (a.y + b.y) / 2 + a.ny * across];
};
// The line of the track, as far as the last hole but one: the finish stands apart.
const line = walk(shape.track);
const near = line.map(([x, y]) => Math.hypot(x - spots[121].x, y - spots[121].y));
const end = near.lastIndexOf(Math.min(...near));
console.log(JSON.stringify({
  ...boxOf(shape), hole: shape.hole, lane: shape.lane,
  rings: shape.outline.split(/(?=M)/).filter((ring) => ring.trim()).map(walk),
  track: line.slice(0, end + 1),
  holes: [0, 1].map((team) => spots.slice(0, 122).map((_, n) => { const p = holeOf(shape, spots, team, 2, n - 1); return [p.x, p.y]; })),
  finish: (({ x, y }) => [x, y])(holeOf(shape, spots, 0, 2, 121)),
  // The start, the two skunk lines, and the line before the last hole.
  lines: [0, 60, 90, 120].map((n) => [at(n, -shape.lane - shape.hole - 2), at(n, shape.lane + shape.hole + 2)]),
}));
