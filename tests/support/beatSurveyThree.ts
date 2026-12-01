// The beat tracker's survey of music in three (New Breakage 1 of the loops step's re-review): drum patterns
// with bars of three beats, made of the same drum sounds as tests/support/rhythm.ts, at tempi from 90 to 174
// BPM from two starts, read whenever the tracker is confident.
import { expect, test } from 'vitest';
import { OnsetDetector } from '../../src/dsp/beat/onset';
import { BeatTracker } from '../../src/dsp/beat/tracker';
import { bpmOf, type BeatGrid } from '../../src/dsp/beatGrid';
import { reading, SURVEY_BPMS } from './beatSurvey';

export const THREE_STARTS = [0, 0.2] as const;
const SR = 48000;
const SECONDS = 12;

export type ThreeStyle = 'waltz' | 'waltzHats' | 'rock34' | 'kickAll34';

/** The sounds of each pattern, by where they fall in a bar of three beats (in beats from the bar's start). */
const STYLES: Record<ThreeStyle, { kick: number[]; snare: number[]; hat: number[] }> = {
  waltz: { kick: [0], snare: [1, 2], hat: [] }, // oom-pah-pah
  waltzHats: { kick: [0], snare: [], hat: [1, 2] }, // oom and two quiet hats
  rock34: { kick: [0], snare: [1], hat: [0, 0.5, 1, 1.5, 2, 2.5] }, // a rock beat in three, eighth-note hats
  kickAll34: { kick: [0, 1, 2], snare: [1], hat: [0.5, 1.5, 2.5] }, // a kick on every beat, off-beat hats
};

/** The drum sounds of tests/support/rhythm.ts (kick, snare, hat, and their mix), in bars of three beats. */
export function barsOfThree(o: { bpm: number; seconds: number; style: ThreeStyle; startSeconds?: number }): Float32Array {
  const frames = Math.round(o.seconds * SR);
  const x = new Float64Array(frames);
  const beat = 60 / o.bpm;
  let s = 12345 >>> 0;
  const noise = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 31 - 1; };
  const add = (at: number, seconds: number, fn: (t: number) => number) => {
    const from = Math.round(at * SR), n = Math.round(seconds * SR);
    for (let i = 0; i < n && from + i < frames; i++) if (from + i >= 0) x[from + i]! += fn(i / SR);
  };
  const kick = (at: number) => {
    let phase = 0;
    add(at, 0.15, (t) => { const hz = 50 + 70 * Math.exp(-t / 0.03); phase += (2 * Math.PI * hz) / SR; return 0.8 * 10 ** ((-3 * t) / 0.15) * Math.sin(phase); });
  };
  const snare = (at: number) => add(at, 0.12, (t) => 0.4 * 10 ** ((-3 * t) / 0.12) * (0.6 * noise() + 0.4 * Math.sin(2 * Math.PI * 190 * t)));
  const hat = (at: number) => {
    let last = 0;
    add(at, 0.03, (t) => { const v = noise(); const hp = (v - last) / 2; last = v; return 0.15 * 10 ** ((-3 * t) / 0.03) * hp; });
  };
  const style = STYLES[o.style];
  for (let bar = o.startSeconds ?? 0; bar < o.seconds; bar += 3 * beat) {
    for (const p of style.kick) kick(bar + p * beat);
    for (const p of style.snare) snare(bar + p * beat);
    for (const p of style.hat) hat(bar + p * beat);
  }
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = 0.75 * x[i]!;
  return out;
}

/**
 * The survey's test for one pattern in three: 12 s of each tempo from each start, through the onset detector
 * into the tracker in 128-frame blocks. Whenever the tracker is confident, from its first estimate to the last,
 * it reads the tempo or exactly half or double it, within 1 BPM, and never a rival such as 2/3 of it: no tempo
 * is acceptable, a wrong one is not. With `minConfident`, it is confident at 12 s in at least that many cases.
 */
export function surveyThreeStyle(style: ThreeStyle, minConfident = 0): void {
  const cases = SURVEY_BPMS.length * THREE_STARTS.length;
  const floor = minConfident > 0 ? `; confident at ${SECONDS} s in at least ${minConfident} of ${cases}` : '';
  test(`${style}, in three, ${SURVEY_BPMS[0]} to ${SURVEY_BPMS.at(-1)} BPM from ${THREE_STARTS.length} starts: a confident tempo is the tempo, or half or double it, at every estimate up to ${SECONDS} s${floor}`, () => {
    const wrong: string[] = [];
    let confident = 0;
    for (const bpm of SURVEY_BPMS) {
      for (const start of THREE_STARTS) {
        const x = barsOfThree({ bpm, seconds: SECONDS, style, startSeconds: start });
        const det = new OnsetDetector(SR), t = new BeatTracker({ sampleRate: SR });
        let seen: BeatGrid | null = null;
        for (let i = 0; i < x.length; i += 128) {
          det.process(x.subarray(i, i + 128), x.subarray(i, i + 128), Math.min(128, x.length - i), (hop, s) => {
            t.push(hop, s);
            const g = t.grid();
            if (g === seen || g === null) return; // a new grid comes with each estimate
            seen = g;
            if (g.confident && reading(g, bpm) === 'wrong') wrong.push(`${bpm} BPM from ${start} s, at ${((hop * 256) / SR).toFixed(2)} s: ${bpmOf(g, SR).toFixed(1)} BPM`);
          });
        }
        if (t.grid()?.confident) confident++;
      }
    }
    expect(wrong).toEqual([]);
    expect(confident).toBeGreaterThanOrEqual(minConfident);
  });
}
