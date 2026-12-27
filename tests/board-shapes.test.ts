import { existsSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BOARDS, BoardShape, DEFAULT_BOARD, THEMES, boardProblems, holeOf, pictureOf, trackSpots, walk } from '../src/theme';

const plank = BOARDS.get(DEFAULT_BOARD)!;

describe('board shapes', () => {
  test.each([...BOARDS.values()].map((b) => [b.id, b] as const))('%s has every hole on the board, and none touching', (_id, shape) => {
    expect(boardProblems(shape)).toEqual([]);
  });

  test('every theme names a board there is', () => {
    for (const theme of THEMES.values()) if (theme.board) expect(BOARDS.has(theme.board['board-shape']), theme.id).toBe(true);
  });

  test('every finished board has its picture', () => {
    const pictures = [...BOARDS.values()].map(pictureOf).filter((path) => path !== null);
    expect(pictures.length).toBeGreaterThan(0);
    expect(pictures.filter((path) => !existsSync(`public/${path}`))).toEqual([]);
  });

  test('a track runs evenly from the two starting holes to the finish', () => {
    const spots = trackSpots(plank);
    expect(spots).toHaveLength(123);
    const [first] = walk(plank.track);
    expect(Math.hypot(spots[0].x - first[0], spots[0].y - first[1])).toBeLessThan(0.01);
    const end = walk(plank.track).at(-1)!;
    expect(Math.hypot(spots[122].x - end[0], spots[122].y - end[1])).toBeLessThan(0.01);
    // Straight up the first side: the gap after a fifth hole is wider, and the rest are all the same.
    const gap = (n: number) => spots[n + 1].y - spots[n + 2].y;
    expect(gap(1)).toBeCloseTo(gap(7), 5);
    expect(gap(5)).toBeCloseTo(gap(1) * 1.5, 5);
  });

  test('two players run side by side and share the last hole', () => {
    const spots = trackSpots(plank);
    const [a, b] = [0, 1].map((team) => holeOf(plank, spots, team, 2, 10));
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(plank.lane * 2, 5);
    expect(holeOf(plank, spots, 0, 2, 125)).toEqual(holeOf(plank, spots, 1, 2, 121));
  });

  test('a bad shape is told what is wrong with it', () => {
    const bad = (change: Partial<BoardShape>) => boardProblems({ ...plank, ...change }).join('\n');
    expect(bad({ hole: 7 })).toMatch(/touch/);
    expect(bad({ outline: 'M40 3 L144 3 L144 371 L40 371 Z' })).toMatch(/off the board/);
    expect(bad({ outline: 'M0 0 L184 0 L184 374 L0 374 Z' })).toMatch(/outside the space/);
    expect(bad({ track: 'M24 356 Q24 38 66 38' })).toMatch(/"Q" is not a command/);
    expect(bad({ track: 'M24 356 L24' })).toMatch(/L needs 2 numbers/);
  });
});
