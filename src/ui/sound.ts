// Sound effects. A sound is a few plain tones or a recording, and which is up
// to the chosen theme's sound set (src/theme).

import { buzz } from './native';
import { ResolvedLook, SoundEvent, tonesOf } from '../theme';

/** A theme's recordings, by address: fetched when the theme is chosen, decoded when sound first plays. */
interface Recording { bytes: Promise<ArrayBuffer | null>; buffer?: Promise<AudioBuffer | null> }
const recordings = new Map<string, Recording>();

function fetched(url: string): Recording {
  let recording = recordings.get(url);
  if (!recording) {
    recording = { bytes: fetch(url).then((found) => (found.ok ? found.arrayBuffer() : null)).catch(() => null) };
    recordings.set(url, recording);
  }
  return recording;
}

function decoded(url: string, ac: AudioContext): Promise<AudioBuffer | null> {
  const recording = fetched(url);
  // Decoding empties the bytes it is given, so it is handed a copy.
  recording.buffer ??= recording.bytes.then((bytes) => (bytes ? ac.decodeAudioData(bytes.slice(0)) : null)).catch(() => null);
  return recording.buffer;
}

let ctx: AudioContext | null = null;
let enabled = true;
let sounds: ResolvedLook['sounds'] | null = null;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

/** The sounds to make from now on. Any recordings among them are fetched now, so the first one is not late. */
export function setSoundSet(set: ResolvedLook['sounds']): void {
  sounds = set;
  for (const sound of Object.values(set)) {
    if (!('url' in sound)) continue;
    if (ctx) void decoded(sound.url, ctx);
    else fetched(sound.url);
  }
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
  if ('url' in recipe) {
    const asked = ac.currentTime;
    void decoded(recipe.url, ac).then((buffer) => {
      // A recording that was not ready in time is skipped: a late sound is worse than none.
      if (!buffer || ac.currentTime - asked > 0.3) return;
      const source = ac.createBufferSource();
      const gain = ac.createGain();
      source.buffer = buffer;
      gain.gain.value = recipe.volume;
      source.connect(gain).connect(ac.destination);
      source.start();
    });
    return;
  }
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
  window: () => { buzz('tick'); play('window'); },
  augment: () => play('augment'),
  /** More points, more notes. */
  score: (points: number) => { buzz('points'); play('score', points); },
  win: () => { buzz('win'); play('win'); },
  right: () => play('right'),
  wrong: () => play('wrong'),
  lose: () => { buzz('lose'); play('lose'); },
};
