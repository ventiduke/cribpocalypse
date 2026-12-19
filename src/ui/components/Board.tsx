// The cribbage board: three streets of 40 holes, one track per team, and a
// finish hole. Each team has two pegs that leapfrog, and a coloured trail from
// the start to its front peg so the standing reads at a glance.
//
// A theme may supply a picture for the board's surface. It is laid over the
// wood and cut to the board's shape; everything that shows the score is still
// drawn here, on top of it, so the holes are where the game says they are.

import { useArt } from '../look';

const HOLE = 10;
const GROUP_GAP = 5;
const TRACK_GAP = 13;
const STREET_GAP = 38;
const LEFT = 34;
const TOP = 15;

const along = (i: number) => i * HOLE + Math.floor(i / 5) * GROUP_GAP;
const STREET_LENGTH = along(39);
const WIDTH = LEFT + STREET_LENGTH + 30;

interface Point { x: number; y: number }

function holeAt(team: number, teams: number, score: number, height: number): Point {
  if (score >= 121) return { x: LEFT + STREET_LENGTH + 16, y: height - TOP - ((teams - 1) * TRACK_GAP) / 2 };
  if (score <= 0) return { x: LEFT - 12 + score * 10, y: TOP + team * TRACK_GAP };
  const street = Math.floor((score - 1) / 40);
  const i = (score - 1) % 40;
  const forward = street % 2 === 0;
  // The track order flips on the middle street so each lane runs unbroken round the bends.
  const lane = forward ? team : teams - 1 - team;
  return {
    x: forward ? LEFT + along(i) : LEFT + STREET_LENGTH - along(i),
    y: TOP + street * STREET_GAP + lane * TRACK_GAP,
  };
}

interface Props {
  scores: number[];
  backPegs: number[];
  /** Each team's colour, as a CSS value: a theme token such as var(--you). */
  colors: string[];
}

export function Board({ scores, backPegs, colors }: Props) {
  const picture = useArt().board;
  const teams = scores.length;
  const height = TOP * 2 + STREET_GAP * 2 + TRACK_GAP * (teams - 1);
  const holes: Point[] = [];
  for (let team = 0; team < teams; team++) {
    for (let score = -1; score <= 120; score++) holes.push(holeAt(team, teams, score, height));
  }
  const finish = holeAt(0, teams, 121, height);
  const skunk = holeAt(0, teams, 91, height);
  const doubleSkunk = holeAt(teams - 1, teams, 61, height);

  return (
    <svg className="board" viewBox={`0 0 ${WIDTH} ${height}`} role="img"
      aria-label={`Board: ${scores.map((s, i) => `${i === 0 ? 'you' : 'opponent'} ${s}`).join(', ')}`}>
      <defs>
        <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="board-wood-1" />
          <stop offset="0.5" className="board-wood-2" />
          <stop offset="1" className="board-wood-3" />
        </linearGradient>
        <linearGradient id="brass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="board-trim-1" />
          <stop offset="1" className="board-trim-2" />
        </linearGradient>
        <clipPath id="board-shape"><rect x="1" y="1" width={WIDTH - 2} height={height - 2} rx="9" /></clipPath>
      </defs>
      <rect x="1" y="1" width={WIDTH - 2} height={height - 2} rx="9" fill="url(#wood)" stroke="url(#brass)" strokeWidth="1.6" />
      {picture && (
        <>
          <image href={picture} x="1" y="1" width={WIDTH - 2} height={height - 2}
            preserveAspectRatio="xMidYMid slice" clipPath="url(#board-shape)" />
          <rect x="1" y="1" width={WIDTH - 2} height={height - 2} rx="9" fill="none" stroke="url(#brass)" strokeWidth="1.6" />
        </>
      )}
      {[0, 1, 2].map((street) => (
        <rect key={street} x={LEFT - 5} y={TOP + street * STREET_GAP - 5}
          width={STREET_LENGTH + 10} height={TRACK_GAP * (teams - 1) + 10} rx="5" className="board-street" />
      ))}
      {/* Skunk lines: 61 and 91. */}
      <line x1={skunk.x - 5} x2={skunk.x - 5} y1={2 * STREET_GAP + TOP - 6} y2={2 * STREET_GAP + TOP + TRACK_GAP * (teams - 1) + 6} className="board-line" />
      <line x1={doubleSkunk.x + 5} x2={doubleSkunk.x + 5} y1={STREET_GAP + TOP - 6} y2={STREET_GAP + TOP + TRACK_GAP * (teams - 1) + 6} className="board-line" />
      {holes.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="2.5" className="board-hole" />)}
      <circle cx={finish.x} cy={finish.y} r="3.8" className="board-hole finish" />
      {scores.map((score, team) => {
        // When a round is played out, more than one peg can be home: stand them side by side.
        const crowded = scores.filter((s) => s >= 121).length > 1;
        const home = (s: number) => (crowded && s >= 121 ? (team - (teams - 1) / 2) * 11 : 0);
        const front = holeAt(team, teams, score, height);
        // Before the first points both pegs sit in the two starting holes.
        const back = holeAt(team, teams, score === backPegs[team] ? score - 1 : backPegs[team], height);
        const reached = Math.min(score, 121);
        const trail = Array.from({ length: reached + 1 }, (_, n) => holeAt(team, teams, n, height));
        return (
          <g key={team} style={{ fill: colors[team] }}>
            <polyline className="board-trail" style={{ stroke: colors[team] }}
              points={trail.map((p) => `${p.x},${p.y}`).join(' ')} />
            <g className="peg back" style={{ transform: `translate(${back.x}px, ${back.y + home(backPegs[team])}px)` }}>
              <circle r="3.6" />
            </g>
            <g className="peg front" style={{ transform: `translate(${front.x}px, ${front.y + home(score)}px)` }}>
              <circle r="7.4" className="peg-glow" />
              <circle r="4.9" />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
