// The running count during pegging, as a ring that fills from 0 to 31.

import { tr } from '../../text';

const R = 40;
const CIRC = 2 * Math.PI * R;

function onRing(count: number, radius: number) {
  const angle = (count / 31) * 2 * Math.PI - Math.PI / 2;
  return { x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) };
}

export function CountRing({ count, active }: { count: number; active: boolean }) {
  const hit = count === 15 || count === 31;
  const fifteenIn = onRing(15, R - 6);
  const fifteenOut = onRing(15, R + 6);
  return (
    <div className={`ring ${active ? 'active' : ''} ${hit ? 'hit' : ''}`} aria-label={tr('Count {count}', { count })}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={R} className="ring-track" />
        <circle cx="50" cy="50" r={R} className="ring-fill"
          strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - count / 31)} transform="rotate(-90 50 50)" />
        <line x1={fifteenIn.x} y1={fifteenIn.y} x2={fifteenOut.x} y2={fifteenOut.y} className="ring-tick" />
        <line x1="50" y1={50 - R - 6} x2="50" y2={50 - R + 6} className="ring-tick end" />
        <g className="ring-marker" style={{ transform: `rotate(${(count / 31) * 360}deg)` }}>
          <circle cx="50" cy={50 - R} r="5" />
        </g>
      </svg>
      <div className="ring-number">
        <b key={count}>{count}</b>
        <span>{tr('of 31')}</span>
      </div>
    </div>
  );
}
