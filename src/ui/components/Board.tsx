// The cribbage board: a track of 120 holes for each player, and a finish hole.
// Each player has two pegs that leapfrog, and a coloured trail from the start
// to the front peg so the standing reads at a glance.
//
// What shape the board is comes from the theme (data/boards). It stands upright
// beside the table, and lies on its side above it when the phone is upright. A
// board may come with a finished picture of itself, holes and all (scripts/board.py);
// otherwise it is drawn here, on the theme's wood or its picture of a surface. The
// pegs and all that shows the score are always drawn here, on top.

import { CSSProperties, useId, useMemo, useSyncExternalStore } from 'react';
import { BOARDS, DEFAULT_BOARD, boxOf, holeOf, pictureOf, trackSpots } from '../../theme';
import { useArt } from '../look';

/** When the board stands beside the table. The stylesheet asks the same question. */
const BESIDE = '(orientation: landscape) and (max-height: 560px), (min-aspect-ratio: 13/10) and (min-width: 760px)';

function useBeside(): boolean {
  return useSyncExternalStore((tell) => {
    const query = matchMedia(BESIDE);
    query.addEventListener('change', tell);
    return () => query.removeEventListener('change', tell);
  }, () => matchMedia(BESIDE).matches);
}

interface Props {
  scores: number[];
  backPegs: number[];
  /** Each team's colour, as a CSS value: a theme token such as var(--you). */
  colors: string[];
  /** At a big table: everyone else, each with a peg on the outside lane. The first is the leader, whose trail is drawn. */
  crowd?: { score: number; color: string }[];
  /** Standing up, however the phone is held. */
  upright?: boolean;
}

export function Board({ scores, backPegs, colors, crowd, upright }: Props) {
  const { board: picture, shape: wanted } = useArt();
  const beside = useBeside() || upright === true;
  const name = useId().replace(/\W/g, '');
  const teams = crowd ? 2 : scores.length;
  const shape = BOARDS.get(wanted) ?? BOARDS.get(DEFAULT_BOARD)!;
  const spots = useMemo(() => trackSpots(shape), [shape]);
  const { w: W, h: H } = boxOf(shape);
  const finished = pictureOf(shape);
  const holeAt = (team: number, score: number) => holeOf(shape, spots, team, teams, score);
  const finish = holeAt(0, 121);

  // What does not move is drawn once.
  const fixed = useMemo(() => {
    const across = (n: number, far: number) => {
      const a = spots[n + 1];
      const b = spots[n + 2];
      const at = (side: number) => ({ x: (a.x + b.x) / 2 + a.nx * far * side, y: (a.y + b.y) / 2 + a.ny * far * side });
      return { x1: at(-1).x, y1: at(-1).y, x2: at(1).x, y2: at(1).y };
    };
    return (
      <>
        {!finished && <polyline className="board-street" style={{ strokeWidth: shape.lane * 2 + shape.hole * 4 }}
          points={spots.map((p) => `${p.x},${p.y}`).join(' ')} />}
        {/* Skunk lines: 61 and 91. */}
        {!finished && [60, 90].map((n) => <line key={n} {...across(n, shape.lane + shape.hole + 2.5)} className="board-line" />)}
        {!finished && Array.from({ length: teams }, (_, team) => spots.slice(0, 122).map((_s, n) => {
          const p = holeOf(shape, spots, team, teams, n - 1);
          return <circle key={`${team}-${n}`} cx={p.x} cy={p.y} r={shape.hole} className={`board-hole ${n > 1 && (n - 1) % 5 === 0 ? 'fifth' : ''}`} />;
        }))}
        {shape.numbers && Array.from({ length: 12 }, (_, i) => (i === 11 ? 121 : (i + 1) * 10)).map((n) => {
          const p = spots[n + 1];
          // Beside the track, always on its right; in a bend, on the inside.
          const bend = Math.abs(p.nx) < 0.6;
          const side = shape.numbersInside ? Math.sign((W / 2 - p.x) * p.nx + (H / 2 - p.y) * p.ny) : bend ? (p.y < H / 2 ? 1 : -1) * Math.sign(p.ny || 1) : Math.sign(p.nx);
          const far = shape.numbers! + (n > 99 && !bend && !shape.numbersInside ? 3 : 0);
          const x = p.x + p.nx * side * far;
          const y = p.y + p.ny * side * far;
          return <text key={n} x={x} y={y} className="board-number" style={{ fill: shape.ink }} transform={beside ? undefined : `rotate(-90 ${x} ${y})`}>{n}</text>;
        })}
      </>
    );
  }, [shape, spots, teams, beside, finished, W, H]);

  return (
    <svg className="board" style={{ '--board-w': W, '--board-h': H } as CSSProperties} viewBox={beside ? `0 0 ${W} ${H}` : `0 0 ${H} ${W}`} role="img"
      aria-label={`Board: ${scores.map((s, i) => `${i === 0 ? 'you' : 'opponent'} ${s}`).join(', ')}`}>
      <defs>
        <linearGradient id={`wood${name}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="board-wood-1" />
          <stop offset="0.5" className="board-wood-2" />
          <stop offset="1" className="board-wood-3" />
        </linearGradient>
        <linearGradient id={`brass${name}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="board-trim-1" />
          <stop offset="1" className="board-trim-2" />
        </linearGradient>
        <clipPath id={`shape${name}`}><path d={shape.outline} clipRule="evenodd" /></clipPath>
      </defs>
      <g transform={beside ? undefined : `translate(${H} 0) rotate(90)`}>
        {finished && <image href={finished} width={W} height={H} />}
        {!finished && <path d={shape.outline} fill={`url(#wood${name})`} fillRule="evenodd" />}
        {!finished && picture && (
          // The picture is wide and the board is tall, so it is laid along the board.
          <g clipPath={`url(#shape${name})`}>
            <image href={picture} width={H} height={W} preserveAspectRatio="xMidYMid slice" transform={`translate(0 ${H}) rotate(-90)`} />
          </g>
        )}
        {!finished && <path d={shape.outline} fill="none" stroke={`url(#brass${name})`} strokeWidth="1.8" />}
        {fixed}
        {!finished && <circle cx={finish.x} cy={finish.y} r={shape.hole * 1.6} className="board-hole finish" />}
        {crowd?.[0] && <polyline className="board-trail" style={{ stroke: crowd[0].color }}
          points={Array.from({ length: Math.min(crowd[0].score, 121) + 1 }, (_, n) => holeAt(1, n)).map((p) => `${p.x},${p.y}`).join(' ')} />}
        {crowd?.map(({ score, color }, i) => {
          // Pegs in the same hole stand a little apart. The leader is drawn last, on top.
          const p = holeAt(1, score);
          const level = crowd.slice(0, i).filter((other) => other.score === score).length;
          return (
            <g key={color} className="peg front" style={{ fill: color, transform: `translate(${p.x + level * 3.5}px, ${p.y + level * 2}px)` }}>
              <circle r="4.6" />
              <circle r="1.5" cx="-1.4" cy="-1.4" className="peg-shine" />
            </g>
          );
        }).reverse()}
        {scores.map((score, team) => {
          // When a round is played out, more than one peg can be home: stand them side by side.
          const crowded = scores.filter((s) => s >= 121).length > 1;
          const home = (s: number) => (crowded && s >= 121 ? (team - (teams - 1) / 2) * 11 : 0);
          const front = holeAt(team, score);
          // Before the first points both pegs sit in the two starting holes.
          const back = holeAt(team, score === backPegs[team] ? score - 1 : backPegs[team]);
          const trail = Array.from({ length: Math.min(score, 121) + 1 }, (_, n) => holeAt(team, n));
          return (
            <g key={team} style={{ fill: colors[team] }}>
              <polyline className="board-trail" style={{ stroke: colors[team] }}
                points={trail.map((p) => `${p.x},${p.y}`).join(' ')} />
              <g className="peg back" style={{ transform: `translate(${back.x + home(backPegs[team])}px, ${back.y}px)` }}>
                <circle r="3.8" />
              </g>
              <g className="peg front" style={{ transform: `translate(${front.x + home(score)}px, ${front.y}px)` }}>
                <circle r="8" className="peg-glow" />
                <circle r="5.2" />
                <circle r="1.7" cx="-1.6" cy="-1.6" className="peg-shine" />
              </g>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
