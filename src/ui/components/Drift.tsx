// What moves over a theme's table, behind the cards: smoke, rain, stars. Each
// kind is a few numbers below, and its colour is one of the theme's own. It is
// quiet, it stands still for people who ask their device for less motion, and
// it stops while the page is hidden. A score stirs it up.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useArt } from '../look';
import { msg } from '../../text';

type Shape = 'dot' | 'puff' | 'streak' | 'leaf' | 'petal' | 'scratch';

interface Kind {
  shape: Shape;
  /** The theme colour it is drawn in. */
  colour: 'light' | 'bright' | 'accent' | 'text' | 'shade' | 'good' | 'warn' | 'aug';
  /** How many on a phone's table. */
  count: number;
  /** Size from and to, for a table 390 high. */
  size: [number, number];
  /** Speed across and down, in table heights a second. */
  across: number;
  down: number;
  /** How far it swings from side to side, and how fast. */
  sway?: number;
  strength: number;
  /** How much it comes and goes: 0 steady, 1 all the way. */
  twinkle?: number;
  /** Joined to those near it by a line. */
  joined?: boolean;
  /** Now and then one shoots across. */
  shooting?: boolean;
}

const KINDS: Record<string, Kind> = {
  smoke: { shape: 'puff', colour: 'light', count: 11, size: [60, 130], across: 0.012, down: -0.045, sway: 0.05, strength: 0.15, twinkle: 0.8 },
  mist: { shape: 'puff', colour: 'light', count: 9, size: [90, 190], across: 0.035, down: 0, strength: 0.42, twinkle: 0.7 },
  motes: { shape: 'dot', colour: 'accent', count: 32, size: [0.8, 2.1], across: 0.008, down: 0.012, sway: 0.02, strength: 0.6, twinkle: 0.9 },
  sand: { shape: 'dot', colour: 'accent', count: 60, size: [0.6, 1.6], across: 0.12, down: 0.012, sway: 0.012, strength: 0.75, twinkle: 0.7 },
  embers: { shape: 'dot', colour: 'warn', count: 24, size: [0.9, 2.3], across: 0.012, down: -0.075, sway: 0.03, strength: 0.75, twinkle: 1 },
  quanta: { shape: 'dot', colour: 'aug', count: 24, size: [1.1, 2.3], across: 0.014, down: -0.008, sway: 0.03, strength: 0.6, twinkle: 0.7, joined: true },
  petals: { shape: 'petal', colour: 'accent', count: 13, size: [4, 7.5], across: 0.018, down: 0.075, sway: 0.05, strength: 0.55 },
  leaves: { shape: 'leaf', colour: 'good', count: 11, size: [6, 10], across: 0.03, down: 0.055, sway: 0.06, strength: 0.6 },
  film: { shape: 'scratch', colour: 'light', count: 8, size: [0.6, 1.4], across: 0, down: 0, strength: 0.3, twinkle: 1 },
  stars: { shape: 'dot', colour: 'bright', count: 56, size: [0.5, 1.7], across: -0.0025, down: 0.001, strength: 0.85, twinkle: 0.85, shooting: true },
  rain: { shape: 'streak', colour: 'text', count: 46, size: [12, 30], across: -0.07, down: 0.95, strength: 0.34 },
};

interface Bit { x: number; y: number; size: number; pace: number; phase: number; turn: number }

const STILL = '(prefers-reduced-motion: reduce)';
const useStill = () => useSyncExternalStore((tell) => {
  const query = matchMedia(STILL);
  query.addEventListener('change', tell);
  return () => query.removeEventListener('change', tell);
}, () => matchMedia(STILL).matches);

const FRAME = 1000 / 30;

/** `stir` is the points just scored, and `at` something that changes each time any are. `bold` is for a small picture of it: easier to see. */
export function Drift({ stir = 0, at = 0, bold = false }: { stir?: number; at?: number; bold?: boolean }) {
  const { drift } = useArt();
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useStill();
  const kind = still ? undefined : KINDS[drift];
  const gust = useRef(0);
  useEffect(() => { if (stir > 0) gust.current = Math.min(1, 0.25 + stir / 12); }, [stir, at]);

  useEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext('2d');
    if (!element || !pen || !kind) return;
    // Theme colours are plain hex, so how solid it is can be written after it.
    const hex = getComputedStyle(element).getPropertyValue(`--${kind.colour}`).trim();
    const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
    const paint = (alpha: number) => full + Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0');
    const ratio = Math.min(1.5, devicePixelRatio || 1);
    let w = 1;
    let h = 1;
    let scale = 1;
    let bits: Bit[] = [];
    const between = ([low, high]: [number, number]) => low + Math.random() * (high - low);
    const fresh = (): Bit => ({
      x: Math.random() * w, y: Math.random() * h, size: between(kind.size) * scale * (bold && kind.shape !== 'puff' ? 2.1 : 1),
      pace: 0.6 + Math.random() * 0.8, phase: Math.random() * 7, turn: Math.random() * 6.3,
    });
    const fit = () => {
      w = Math.max(1, element.clientWidth);
      h = Math.max(1, element.clientHeight);
      element.width = Math.round(w * ratio);
      element.height = Math.round(h * ratio);
      scale = Math.min(2, Math.max(0.35, Math.min(w, h) / 390));
      const room = Math.min(2, Math.max(0.4, Math.sqrt((w * h) / (844 * 390))));
      bits = Array.from({ length: Math.round(kind.count * room) }, fresh);
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(element);

    // A puff is drawn once and then only placed.
    let puff: HTMLCanvasElement | null = null;
    if (kind.shape === 'puff') {
      puff = document.createElement('canvas');
      puff.width = puff.height = 128;
      const soft = puff.getContext('2d')!;
      const fill = soft.createRadialGradient(64, 64, 0, 64, 64, 64);
      for (const [stop, alpha] of [[0, 1], [0.35, 0.62], [0.7, 0.16], [1, 0]]) fill.addColorStop(stop, paint(alpha));
      soft.fillStyle = fill;
      soft.fillRect(0, 0, 128, 128);
    }

    const draw = (bit: Bit, x: number, alpha: number) => {
      const { y, size } = bit;
      switch (kind.shape) {
        case 'puff':
          pen.globalAlpha = alpha;
          pen.drawImage(puff!, x - size, y - size, size * 2, size * 2);
          pen.globalAlpha = 1;
          return;
        case 'dot':
          pen.fillStyle = paint(alpha);
          pen.beginPath(); pen.arc(x, y, size, 0, 6.3); pen.fill();
          return;
        case 'streak':
          pen.strokeStyle = paint(alpha);
          pen.lineWidth = (bold ? 2.6 : 1.1) * scale;
          pen.beginPath(); pen.moveTo(x, y); pen.lineTo(x + size * (kind.across / kind.down), y + size); pen.stroke();
          return;
        case 'scratch':
          pen.fillStyle = paint(alpha);
          pen.fillRect(x, 0, size, h);
          return;
        default: {
          // A leaf or a petal, turning over as it falls.
          const narrow = kind.shape === 'leaf' ? 0.3 : 0.62;
          pen.save();
          pen.translate(x, y);
          pen.rotate(bit.turn);
          pen.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(bit.phase)));
          pen.fillStyle = paint(alpha);
          pen.beginPath();
          pen.moveTo(-size, 0);
          pen.quadraticCurveTo(0, -size * narrow * 2, size, 0);
          pen.quadraticCurveTo(0, size * narrow * 2, -size, 0);
          pen.fill();
          pen.restore();
        }
      }
    };

    let shot = { x: 0, y: 0, left: 0 };
    let wait = 4 + Math.random() * 8;
    let last = performance.now();
    let frame = 0;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      if (now - last < FRAME) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      gust.current *= 0.12 ** dt;
      const speed = 1 + gust.current * 5;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, w, h);
      const placed: [number, number, number][] = [];
      for (const bit of bits) {
        bit.phase += dt * bit.pace * (kind.shape === 'scratch' ? 3 : 1) * (1 + gust.current);
        bit.turn += dt * 0.5 * (bit.pace - 0.9) * speed;
        bit.x += kind.across * h * bit.pace * dt * speed;
        bit.y += kind.down * h * bit.pace * dt * speed;
        // Off one edge, on at the other.
        const past = bit.size + 4;
        if (kind.shape === 'scratch' && Math.sin(bit.phase) < -0.98) bit.x = Math.random() * w;
        if (bit.y > h + past) { bit.y = -past; bit.x = Math.random() * w; }
        if (bit.y < -past) { bit.y = h + past; bit.x = Math.random() * w; }
        if (bit.x > w + past) bit.x = -past;
        if (bit.x < -past) bit.x = w + past;
        const x = bit.x + Math.sin(bit.phase * 0.8) * (kind.sway ?? 0) * h;
        const glow = 1 - (kind.twinkle ?? 0) * (0.5 + 0.5 * Math.sin(bit.phase * 1.3));
        const alpha = kind.strength * glow * (1 + gust.current * 0.6) * (bold ? 2.2 : 1);
        draw(bit, x, Math.min(1, alpha));
        if (kind.joined) placed.push([x, bit.y, alpha]);
      }
      const reach = h * 0.24;
      placed.forEach(([x, y, a], i) => placed.slice(i + 1).forEach(([u, v, b]) => {
        const far = Math.hypot(x - u, y - v);
        if (far > reach) return;
        pen.strokeStyle = paint((1 - far / reach) * Math.min(a, b) * 0.7);
        pen.lineWidth = 0.8;
        pen.beginPath(); pen.moveTo(x, y); pen.lineTo(u, v); pen.stroke();
      }));
      if (kind.shooting) {
        wait -= dt * (1 + gust.current * 6);
        if (wait < 0) { shot = { x: w * (0.3 + Math.random() * 0.7), y: h * Math.random() * 0.4, left: 0.7 }; wait = 9 + Math.random() * 12; }
        if (shot.left > 0) {
          shot.left -= dt;
          shot.x -= h * 1.1 * dt;
          shot.y += h * 0.45 * dt;
          const tail = pen.createLinearGradient(shot.x, shot.y, shot.x + h * 0.26, shot.y - h * 0.106);
          tail.addColorStop(0, paint(Math.min(1, shot.left * 2.2)));
          tail.addColorStop(1, paint(0));
          pen.strokeStyle = tail;
          pen.lineWidth = 1.6;
          pen.beginPath(); pen.moveTo(shot.x, shot.y); pen.lineTo(shot.x + h * 0.26, shot.y - h * 0.106); pen.stroke();
        }
      }
    };
    const start = () => { cancelAnimationFrame(frame); last = performance.now(); if (!document.hidden) frame = requestAnimationFrame(step); };
    start();
    document.addEventListener('visibilitychange', start);
    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      document.removeEventListener('visibilitychange', start);
    };
  }, [kind, bold]);

  return kind ? <canvas ref={canvas} className="drift" aria-hidden="true" /> : null;
}

/** Every kind there is, for the test that they and the themes' list agree. */
export const DRIFTS = Object.keys(KINDS);

/** What each is called in the Collection. */
export const DRIFT_NAMES: Record<string, string> = {
  none: msg('Nothing'), smoke: msg('Smoke'), mist: msg('Mist'), motes: msg('Dust in the light'), sand: msg('Blown sand'), embers: msg('Sparks'), quanta: msg('Quanta'),
  petals: msg('Petals'), leaves: msg('Olive leaves'), film: msg('Old film'), stars: msg('Stars'), rain: msg('Rain'),
};
