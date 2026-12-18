// Sound effects. No audio files: every sound is a few plain tones, and which
// tones is up to the chosen theme's sound set (src/theme).

import { ResolvedLook, SoundEvent, tonesOf } from '../theme';

let ctx: AudioContext | null = null;
let enabled = true;
let sounds: ResolvedLook['sounds'] | null = null;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

/** The sounds to make from now on. */
export function setSoundSet(set: ResolvedLook['sounds']): void {
  sounds = set;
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

function play(event: SoundEvent, points = 0): void {
  const recipe = sounds?.[event];
  if (!recipe) return;
  const ac = audio();
  if (!ac) return;
  for (const tone of tonesOf(recipe, points)) {
    const t = ac.currentTime + tone.start;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = tone.wave;
    osc.frequency.setValueAtTime(tone.hertz, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, tone.volume), t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + tone.length);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + tone.length + 0.02);
  }
}

export const sfx = {
  card: () => play('card'),
  deal: () => play('deal'),
  go: () => play('go'),
  /** A decision is waiting on you. */
  window: () => play('window'),
  augment: () => play('augment'),
  /** More points, more notes. */
  score: (points: number) => play('score', points),
  win: () => play('win'),
  right: () => play('right'),
  wrong: () => play('wrong'),
  lose: () => play('lose'),
};
