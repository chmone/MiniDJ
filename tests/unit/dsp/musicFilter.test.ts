import { expect, test } from 'vitest';
import { MusicFilter } from '../../../src/dsp/musicFilter';
import { gainDbAt, maxDelta, sine } from '../../support/measure';
const at = (pos: number, hz: number) => { const f = new MusicFilter(48000); f.set(pos); return gainDbAt((l, r, n) => f.process(l, r, n), hz); };
test('centre is bit-exact', () => { const f = new MusicFilter(48000); f.set(0); const l = sine(997, 0.5, 4800), r = sine(1203, 0.5, 4800); const l0 = l.slice(), r0 = r.slice(); f.process(l, r, 4800); expect(l).toEqual(l0); expect(r).toEqual(r0); });
test('fully left is a 250 Hz low-pass', () => { expect(Math.abs(at(-12, 60))).toBeLessThan(1); expect(at(-12, 4000)).toBeLessThan(-40); });
test('fully right is a 2.6 kHz high-pass', () => { expect(at(12, 100)).toBeLessThan(-40); expect(Math.abs(at(12, 12000))).toBeLessThan(1); });
test('a fast sweep across the whole dial stays finite and bounded', () => {
  const f = new MusicFilter(48000); let seed = 1; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31) - 1;
  for (let b = 0; b < 750; b++) { f.set(-12 + (24 * b) / 749); const l = Float32Array.from({ length: 32 }, rnd), r = l.slice(); f.process(l, r, 32); for (const v of l) { expect(Number.isFinite(v)).toBe(true); expect(Math.abs(v)).toBeLessThan(4); } }
});
test('changing sides of the dial does not put a step in the audio', () => {
  const settle = 4800, total = 9600, toneStep = 2 * Math.sin((Math.PI * 1000) / 48000) * 0.5;
  for (const phase of [Math.PI / 2, 0.3, 1, 2.2, 4]) for (const [from, to] of [[-0.1, 0.1], [0.1, -0.1]] as const) {
    const f = new MusicFilter(48000); f.set(from);
    const l = sine(1000, 0.5, total, 48000, phase), r = l.slice();
    for (let start = 0; start < total; start += 128) {
      if (start === 4864) f.set(to);
      const n = Math.min(128, total - start);
      f.process(l.subarray(start, start + n), r.subarray(start, start + n), n);
    }
    expect(maxDelta(l, settle - 1)).toBeLessThan(1.08 * toneStep);
  }
});
