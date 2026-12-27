// The shapes a cribbage board can have. A shape is data (data/boards): an
// outline the board is cut to, and one line, the track, that the pegs follow
// from the first hole to the last. The holes are worked out from the track, so
// a board can be any shape the line fits inside, and the rules never know.

/** The space a board is drawn in, standing upright, unless it names its own: the outline must fit in it. */
export const BOARD_BOX = { w: 184, h: 374 } as const;
/** The shape used where a theme names one that does not exist. */
export const DEFAULT_BOARD = 'plank';

export interface BoardShape {
  id: string;
  name: string;
  /** The width and height of its own space, for a board that is not long and thin. Never taller than BOARD_BOX. */
  box?: [number, number];
  /** There is a finished picture of this board, holes and all: public/themes/boards/<id>.webp, made by scripts/board.py. */
  drawn?: boolean;
  /** A closed path, and any holes cut through the board as further closed paths. This and the track use only the commands M, L, C, A (round arcs) and Z, with full coordinates. */
  outline: string;
  /** An open path down the middle of the track. */
  track: string;
  /** How far each player's row of holes is from the middle of the track. */
  lane: number;
  /** The size of a hole. */
  hole: number;
  /** How far from the middle of the track the numbers are written. Without it there are none. */
  numbers?: number;
  /** The numbers stand on the side of the track nearer the middle of the board, for a track that is one loop. */
  numbersInside?: boolean;
  /** The colour of the numbers, where the theme's own would not show up on this board: a plain hex colour. */
  ink?: string;
}

/** A board's own space. */
export const boxOf = (shape: BoardShape) => ({ w: shape.box?.[0] ?? BOARD_BOX.w, h: shape.box?.[1] ?? BOARD_BOX.h });
/** Where the picture of a finished board is. */
export const pictureOf = (shape: BoardShape) => (shape.drawn ? `themes/boards/${shape.id}.webp` : null);

export interface Spot { x: number; y: number; /** Which way is across the track here. */ nx: number; ny: number }

const COUNTS: Record<string, number> = { M: 2, L: 2, C: 6, A: 7, Z: 0 };
const STEP = 1;

/** Walks along a path, giving a point about every unit. Throws if it cannot be read. */
export function walk(path: string): [number, number][] {
  const words = path.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g) ?? [];
  const points: [number, number][] = [];
  let at = 0;
  while (at < words.length) {
    const command = words[at++];
    const count = COUNTS[command];
    if (count === undefined) throw new Error(`"${command}" is not a command a board's path can use`);
    const n = words.slice(at, at + count).map(Number);
    if (n.length < count || n.some(Number.isNaN)) throw new Error(`${command} needs ${count} numbers`);
    at += count;
    const [x0, y0] = points[points.length - 1] ?? [0, 0];
    if (command === 'M') { points.push([n[0], n[1]]); continue; }
    const [x1, y1] = command === 'Z' ? points[0] : [n[count - 2], n[count - 1]];
    const add = (length: number, where: (t: number) => [number, number]) => {
      const steps = Math.max(1, Math.ceil(length / STEP));
      for (let i = 1; i <= steps; i++) points.push(where(i / steps));
    };
    const chord = Math.hypot(x1 - x0, y1 - y0);
    if (command === 'C') {
      add(chord * 1.5, (t) => {
        const u = 1 - t;
        const mix = (a: number, b: number, c: number, d: number) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
        return [mix(x0, n[0], n[2], x1), mix(y0, n[1], n[3], y1)];
      });
    } else if (command === 'A') {
      if (n[0] !== n[1]) throw new Error('A must be a round arc: both radii the same');
      const r = Math.max(n[0], chord / 2);
      const away = Math.sqrt(Math.max(0, r * r - (chord * chord) / 4)) * (n[3] === n[4] ? -1 : 1);
      const cx = (x0 + x1) / 2 - (away * (y1 - y0)) / chord;
      const cy = (y0 + y1) / 2 + (away * (x1 - x0)) / chord;
      const from = Math.atan2(y0 - cy, x0 - cx);
      let turn = Math.atan2(y1 - cy, x1 - cx) - from;
      if (n[4] === 1 && turn < 0) turn += 2 * Math.PI;
      if (n[4] === 0 && turn > 0) turn -= 2 * Math.PI;
      add(Math.abs(turn) * r, (t) => [cx + r * Math.cos(from + turn * t), cy + r * Math.sin(from + turn * t)]);
    } else add(chord, (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
  }
  return points;
}

/** How far along the track a score is, counted in holes: a small gap after every five, and a longer one before the last. */
const steps = (score: number) => (score <= 0 ? score + 1 : score + 1.2 + Math.floor((score - 1) / 5) * 0.5 + (score >= 121 ? 0.6 : 0));

/**
 * Where each score is on the track: -1 and 0 are the two starting holes, 121
 * the finish. Read it with `spots[score + 1]`.
 */
export function trackSpots(shape: BoardShape): Spot[] {
  const points = walk(shape.track);
  const reach = [0];
  for (let i = 1; i < points.length; i++) {
    reach.push(reach[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const unit = reach[reach.length - 1] / steps(121);
  let i = 1;
  return Array.from({ length: 123 }, (_, n) => {
    const target = steps(n - 1) * unit;
    while (i < points.length - 1 && reach[i] < target) i++;
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = reach[i] - reach[i - 1] || 1;
    const t = Math.min(1, Math.max(0, (target - reach[i - 1]) / length));
    return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, nx: -(by - ay) / length, ny: (bx - ax) / length };
  });
}

/** Where a player's hole for a score is. The last hole is shared, in the middle. */
export function holeOf(shape: BoardShape, spots: readonly Spot[], team: number, teams: number, score: number): { x: number; y: number } {
  const spot = spots[Math.min(121, Math.max(-1, score)) + 1];
  const across = score >= 121 || teams < 2 ? 0 : (team / (teams - 1)) * 2 - 1;
  return { x: spot.x + spot.nx * across * shape.lane, y: spot.y + spot.ny * across * shape.lane };
}

/** What is wrong with a shape, in words: a bad path, holes that touch, or holes too near the edge. */
export function boardProblems(shape: BoardShape): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(shape.id)) problems.push('id must be lower-case letters, digits and hyphens');
  if (!shape.name?.trim()) problems.push('it needs a name');
  if (!(shape.lane > 0) || !(shape.hole > 0)) problems.push('lane and hole must be sizes');
  if (shape.ink !== undefined && !/^#[0-9a-f]{6}$/i.test(shape.ink)) problems.push('ink must be a colour such as #ffeecc');
  if (problems.length > 0) return problems;
  let rings: [number, number][][];
  let spots: Spot[];
  try {
    rings = shape.outline.split(/(?=M)/).filter((ring) => ring.trim()).map(walk);
    spots = trackSpots(shape);
  } catch (error) {
    return [(error as Error).message];
  }
  const edge = rings.flat();
  if (edge.some(([x, y]) => x < 1 || y < 1 || x > boxOf(shape).w - 1 || y > boxOf(shape).h - 1)) problems.push('the outline goes outside the space for a board');
  const holes = [0, 1].flatMap((team) => spots.slice(0, 122).map((_, n) => ({ name: `hole ${n - 1}`, ...holeOf(shape, spots, team, 2, n - 1) })));
  holes.push({ name: 'the last hole', ...holeOf(shape, spots, 0, 2, 121) });
  for (const [i, a] of holes.entries()) {
    const inside = rings.reduce((within, ring) => ring.reduce((is, [x, y], k) => {
      const [px, py] = ring[(k || ring.length) - 1];
      return (y > a.y) !== (py > a.y) && a.x < ((px - x) * (a.y - y)) / (py - y) + x ? !is : is;
    }, within), false);
    const near = Math.min(...edge.map(([x, y]) => Math.hypot(x - a.x, y - a.y)));
    if (!inside || near < shape.hole + 2) problems.push(`${a.name} is off the board or too near its edge`);
    for (const b of holes.slice(i + 1)) {
      if (Math.hypot(a.x - b.x, a.y - b.y) < shape.hole * 2 + 0.6) problems.push(`${a.name} and ${b.name} touch`);
    }
  }
  return problems;
}
