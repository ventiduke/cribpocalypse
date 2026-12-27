// Cuts a board to follow its own track: writes the outline of a shape in
// data/boards as everything within so many units of the line the pegs follow.
//
//   npx tsx scripts/board-outline.ts <id> <distance> [solid]
//
// With `solid`, gaps closed in by the track are filled; without it they are cut
// through the board, as in the loop of a nine. Shapes drawn by hand, such as the
// bottle, do not need this.

import { readFileSync, writeFileSync } from 'node:fs';
import { BOARD_BOX, BoardShape, boardProblems, walk } from '../src/theme/boards';

const [id, away, solid] = process.argv.slice(2);
const file = `data/boards/${id}.json`;
const shape = JSON.parse(readFileSync(file, 'utf8')) as BoardShape;
const distance = Number(away);
if (!(distance > 0)) throw new Error('say how far the edge is from the track');
const track = walk(shape.track);
const { w, h } = BOARD_BOX;

// How far each point of a grid is from the edge that is wanted: below nought is board.
const field = Array.from({ length: h + 1 }, (_r, y) => Array.from({ length: w + 1 }, (_c, x) => {
  let near = Infinity;
  for (const [px, py] of track) near = Math.min(near, (px - x) ** 2 + (py - y) ** 2);
  return Math.sqrt(near) - distance;
}));

// Marching squares: where the edge crosses each side of each square of the grid, joined up into rings.
const links = new Map<string, string[]>();
const place = new Map<string, [number, number]>();
const cross = (x0: number, y0: number, x1: number, y1: number): string | null => {
  const a = field[y0][x0];
  const b = field[y1][x1];
  if ((a < 0) === (b < 0)) return null;
  const key = `${x0},${y0},${x1},${y1}`;
  const t = a / (a - b);
  place.set(key, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
  return key;
};
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const ends = [cross(x, y, x + 1, y), cross(x + 1, y, x + 1, y + 1), cross(x, y + 1, x + 1, y + 1), cross(x, y, x, y + 1)].filter((k) => k !== null);
    for (let i = 0; i + 1 < ends.length; i += 2) {
      links.set(ends[i], [...(links.get(ends[i]) ?? []), ends[i + 1]]);
      links.set(ends[i + 1], [...(links.get(ends[i + 1]) ?? []), ends[i]]);
    }
  }
}
const rings: [number, number][][] = [];
const seen = new Set<string>();
for (const start of links.keys()) {
  if (seen.has(start)) continue;
  const ring: [number, number][] = [];
  for (let at: string | undefined = start; at; at = links.get(at)!.find((k) => !seen.has(k))) {
    seen.add(at);
    ring.push(place.get(at)!);
  }
  rings.push(ring);
}
const area = (ring: [number, number][]) => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [px, py] = ring[(i || ring.length) - 1];
  return sum + px * y - x * py;
}, 0)) / 2;

/** Drops the points a straight line would pass close enough to. */
function thin(points: [number, number][], slack: number): [number, number][] {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const long = Math.hypot(bx - ax, by - ay);
  const off = points.map(([x, y]) => (long < 1e-6 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / long));
  const far = off.indexOf(Math.max(...off));
  if (off[far] <= slack) return [points[0], points[points.length - 1]];
  return [...thin(points.slice(0, far + 1), slack).slice(0, -1), ...thin(points.slice(far), slack)];
}

rings.sort((a, b) => area(b) - area(a));
const kept = rings.filter((ring, i) => i === 0 || (solid !== 'solid' && area(ring) > 60));
shape.outline = kept.map((ring) => `M${thin([...ring, ring[0]], 0.12).slice(0, -1).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')} Z`).join(' ');
writeFileSync(file, `${JSON.stringify(shape, null, 2)}\n`);
console.log(`${file}: ${kept.length} edge${kept.length > 1 ? 's' : ''}, ${shape.outline.length} characters`);
const problems = boardProblems(shape);
console.log(problems.length > 0 ? problems.slice(0, 8).join('\n') : 'every hole fits');
