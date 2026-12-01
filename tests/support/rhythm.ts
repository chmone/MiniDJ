// Generated test signals for the tape and the beat tracker: click tracks whose clicks say which beat they
// are, and repeatable drum patterns with their true beat times.
import { writeWav } from './wav';

const DEFAULT_RATE = 48000;

/** A 1-frame impulse on both channels at every beat from the anchor; beat k's impulse is 0.2 + 0.001 k high. */
export function clickTrack(o: { frames: number; periodFrames: number; anchorFrame?: number; sampleRate?: number }): { l: Float32Array; r: Float32Array } {
  const l = new Float32Array(o.frames), r = new Float32Array(o.frames);
  const anchor = o.anchorFrame ?? 0;
  for (let k = 0; ; k++) {
    const at = Math.round(anchor + k * o.periodFrames);
    if (at >= o.frames) break;
    if (at >= 0) { l[at] = 0.2 + 0.001 * k; r[at] = 0.2 + 0.001 * k; }
  }
  return { l, r };
}

export type DrumStyle = 'four' | 'house' | 'swing' | 'syncopated' | 'breaks';

/** A seeded linear congruential generator: the same noise every run. Values in [-1, 1). */
function noiseSource(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 31 - 1; };
}

/** The sounds of a pattern, by where they fall in a bar of four beats (in beats from the bar's start). */
const STYLES: Record<DrumStyle, { kick: number[]; snare: number[]; ghost: number[]; hat: number[] }> = {
  four: { kick: [0, 1, 2, 3], snare: [], ghost: [], hat: [0.5, 1.5, 2.5, 3.5] },
  house: { kick: [0, 1, 2, 3], snare: [1, 3], ghost: [], hat: [0.5, 1.5, 2.5, 3.5] },
  swing: { kick: [0, 2], snare: [1, 3], ghost: [], hat: [0, 2 / 3, 1, 1 + 2 / 3, 2, 2 + 2 / 3, 3, 3 + 2 / 3] },
  syncopated: { kick: [0, 1.5, 2.5], snare: [1, 3], ghost: [], hat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
  breaks: { kick: [0, 2.5], snare: [1, 3], ghost: [3.75], hat: Array.from({ length: 16 }, (_, i) => i / 4) },
};

/** Seconds over which each sound falls by 60 dB. */
const KICK_SECONDS = 0.15, SNARE_SECONDS = 0.12, HAT_SECONDS = 0.03;
/** The sum of the sounds is scaled so that a kick and a snare on the same beat stay under 1. */
const MIX = 0.75;

/**
 * A drum pattern: kick (a sine falling from 120 to 50 Hz, peak 0.8), snare (noise and 190 Hz, peak 0.4),
 * hat (noise above about 7 kHz, peak 0.15), placed by `style`; `beats` are the true beat times in seconds.
 */
export function drumPattern(o: { bpm: number; seconds: number; style: DrumStyle; sampleRate?: number; startSeconds?: number }): { l: Float32Array; r: Float32Array; beats: number[] } {
  const rate = o.sampleRate ?? DEFAULT_RATE;
  const frames = Math.round(o.seconds * rate);
  const x = new Float64Array(frames);
  const beat = 60 / o.bpm;
  const start = o.startSeconds ?? 0;
  const noise = noiseSource(12345);
  const style = STYLES[o.style];
  const add = (at: number, seconds: number, fn: (t: number, n: number) => number) => {
    const from = Math.round(at * rate);
    const n = Math.round(seconds * rate);
    for (let i = 0; i < n && from + i < frames; i++) if (from + i >= 0) x[from + i]! += fn(i / rate, i);
  };
  const kick = (at: number) => {
    let phase = 0;
    add(at, KICK_SECONDS, (t) => {
      const hz = 50 + 70 * Math.exp(-t / 0.03);
      phase += (2 * Math.PI * hz) / rate;
      return 0.8 * 10 ** ((-3 * t) / KICK_SECONDS) * Math.sin(phase);
    });
  };
  const snare = (at: number, level: number) => add(at, SNARE_SECONDS, (t) => level * 0.4 * 10 ** ((-3 * t) / SNARE_SECONDS) * (0.6 * noise() + 0.4 * Math.sin(2 * Math.PI * 190 * t)));
  const hat = (at: number) => {
    let last = 0;
    add(at, HAT_SECONDS, (t) => {
      // A first difference of the noise: little below a few kHz, most above 7 kHz.
      const v = noise(); const hp = (v - last) / 2; last = v;
      return 0.15 * 10 ** ((-3 * t) / HAT_SECONDS) * hp;
    });
  };
  const beats: number[] = [];
  for (let b = 0; start + b * beat < o.seconds - 1e-9; b++) beats.push(Number((start + b * beat).toFixed(9)));
  const bar = 4 * beat;
  for (let barStart = start; barStart < o.seconds; barStart += bar) {
    for (const p of style.kick) kick(barStart + p * beat);
    for (const p of style.snare) snare(barStart + p * beat, 1);
    for (const p of style.ghost) snare(barStart + p * beat, 0.3);
    for (const p of style.hat) hat(barStart + p * beat);
  }
  const l = new Float32Array(frames);
  for (let i = 0; i < frames; i++) l[i] = MIX * x[i]!;
  return { l, r: l.slice(), beats };
}

/** A house pattern at 48 kHz written as a WAV, for the fake microphone (Chromium loops it: give whole bars). */
export function rhythmWav(path: string, bpm: number, seconds: number): void {
  const p = drumPattern({ bpm, seconds, style: 'house' });
  writeWav(path, DEFAULT_RATE, p.l, p.r);
}
