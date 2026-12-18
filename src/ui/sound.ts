// Small synthesized sound effects. No audio files: everything is an oscillator.

let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

function audio(): AudioContext | null {
  if (!enabled) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, length: number, type: OscillatorType, volume: number): void {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + start;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

export const sfx = {
  card: () => tone(190, 0, 0.07, 'triangle', 0.12),
  deal: () => { for (let i = 0; i < 6; i++) tone(240 + i * 12, i * 0.06, 0.05, 'triangle', 0.06); },
  go: () => tone(150, 0, 0.18, 'sine', 0.1),
  /** A decision is waiting on you. */
  window: () => [587, 880].forEach((f, i) => tone(f, i * 0.09, 0.16, 'sine', 0.06)),
  augment: () => [330, 494, 740].forEach((f, i) => tone(f, i * 0.07, 0.35, 'triangle', 0.09)),
  /** A short rising chime; more points, more notes. */
  score: (points: number) => {
    const notes = [523, 659, 784, 1047, 1319];
    const n = Math.min(notes.length, 1 + Math.floor(points / 3));
    for (let i = 0; i < n; i++) tone(notes[i], i * 0.08, 0.22, 'sine', 0.09);
  },
  win: () => [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.11, 0.4, 'sine', 0.1)),
  right: () => [784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.16, 'sine', 0.09)),
  wrong: () => tone(196, 0, 0.25, 'triangle', 0.1),
  lose: () => [392, 349, 294, 262].forEach((f, i) => tone(f, i * 0.16, 0.4, 'sine', 0.09)),
};
