import { expect, test } from 'vitest';
import { OnsetDetector } from '../../../src/dsp/beat/onset';
import { BeatTracker } from '../../../src/dsp/beat/tracker';
import { bpmOf, nearestPoint, type BeatGrid } from '../../../src/dsp/beatGrid';
import { clickTrack, drumPattern } from '../../support/rhythm';

const SR = 48000;
/** Feeds `l`/`r` through an onset detector into a tracker in 128-frame blocks; `onPush` hears each hop. */
function track(l: Float32Array, r: Float32Array, onPush: (hop: number, t: BeatTracker) => void = () => {}): BeatTracker {
  const det = new OnsetDetector(SR); const t = new BeatTracker({ sampleRate: SR });
  for (let i = 0; i < l.length; i += 128) { const n = Math.min(128, l.length - i); det.process(l.subarray(i, i + n), r.subarray(i, i + n), n, (hop, s) => { t.push(hop, s); onPush(hop, t); }); }
  return t;
}
/** The grid after the whole pattern. */
const run = (p: { l: Float32Array; r: Float32Array }) => track(p.l, p.r).grid();
/** The grid after every hop pushed, in order. */
const runGrids = (x: Float32Array) => { const out: (BeatGrid | null)[] = []; track(x, x, (_, t) => out.push(t.grid())); return out; };
/** The same, with the time in seconds of each hop. */
const runGridsTimed = (x: Float32Array) => { const out: [number, BeatGrid | null][] = []; track(x, x, (hop, t) => out.push([(hop * 256) / SR, t.grid()])); return out; };
const concat = (a: Float32Array, b: Float32Array) => { const x = new Float32Array(a.length + b.length); x.set(a); x.set(b, a.length); return x; };
const seededNoise = (frames: number, amplitude: number) => { let s = 1; const x = new Float32Array(frames); for (let i = 0; i < frames; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; x[i] = amplitude * (s / 2 ** 31 - 1); } return x; };
for (const [style, bpm] of [['four', 128], ['house', 120], ['swing', 90], ['syncopated', 100], ['breaks', 140], ['house', 124]] as const) {
  test(`${style} at ${bpm} BPM: the tempo within 0.03 BPM and every beat within 4 ms of the grid, confidently, after 8 s`, () => {
    const p = drumPattern({ bpm, seconds: 12, style, startSeconds: 0.137 }); const g = run(p)!;
    expect(g.confident).toBe(true); expect(Math.abs(bpmOf(g, 48000) - bpm)).toBeLessThan(0.03);
    for (const t of p.beats.filter((b) => b > 8)) { const f = t * 48000; expect(Math.abs(f - nearestPoint(g, f, g.periodFrames))).toBeLessThan(0.004 * 48000); }
  });
}
test('twelve seconds of silence, and of seeded white noise, give no confident tempo', () => {
  for (const x of [new Float32Array(12 * SR), seededNoise(12 * SR, 0.1)]) {
    const grids = runGrids(x); // every grid() after each push, in order
    expect(grids.every((g) => g === null || !g.confident)).toBe(true);
  }
});
test('a tempo change from 120 to 126 BPM is followed within 8 s, with no wild values on the way', () => {
  const a = drumPattern({ bpm: 120, seconds: 10, style: 'house' }), b = drumPattern({ bpm: 126, seconds: 12, style: 'house' });
  const grids = runGridsTimed(concat(a.l, b.l)); // [seconds, grid] after each push
  for (const [t, g] of grids) if (t >= 18) { expect(g!.confident).toBe(true); expect(Math.abs(bpmOf(g!, SR) - 126)).toBeLessThan(1); }
  for (const [, g] of grids) if (g?.confident) { const bpm = bpmOf(g, SR); expect(bpm).toBeGreaterThan(119); expect(bpm).toBeLessThan(127); }
});
test('the onset detector marks a click at its hop', () => {
  const c = clickTrack({ frames: 5 * 24000, periodFrames: 24000, anchorFrame: 12000 }); const strengths: number[] = [];
  new OnsetDetector(SR).process(c.l, c.r, c.l.length, (hop, s) => { strengths[hop] = s; });
  for (let k = 0; k < 5; k++) {
    const click = Math.floor((12000 + k * 24000) / 256); const around = strengths.slice(click - 20, click + 20); const peak = click - 20 + around.indexOf(Math.max(...around));
    expect([click, click + 1]).toContain(peak);
  }
});
test('every grid keeps its beat within 70 to 180 BPM, the tempi the engine takes, even for music just outside them', () => {
  const shortest = (60 * SR) / 180, longest = (60 * SR) / 70;
  for (const [style, bpm] of [['four', 182], ['four', 190], ['house', 178], ['four', 69], ['four', 66], ['four', 72]] as const) {
    const p = drumPattern({ bpm, seconds: 12, style }); const grids: BeatGrid[] = [];
    track(p.l, p.r, (_, t) => { const g = t.grid(); if (g) grids.push(g); });
    expect(grids.length, `${style} at ${bpm}`).toBeGreaterThan(0);
    for (const g of grids) { expect(g.periodFrames, `${style} at ${bpm}`).toBeGreaterThanOrEqual(shortest); expect(g.periodFrames, `${style} at ${bpm}`).toBeLessThanOrEqual(longest); }
  }
});
test('a gap in the hop numbers forgets the tempo until the next estimate', () => { // R-l20
  const t = new BeatTracker({ sampleRate: SR }); const p = drumPattern({ bpm: 120, seconds: 12, style: 'house' }); let last = -1;
  new OnsetDetector(SR).process(p.l, p.r, p.l.length, (hop, s) => { t.push(hop, s); last = hop; });
  expect(t.grid()!.confident).toBe(true);
  t.push(last + 10, 0); expect(t.grid()).toBeNull();
});
