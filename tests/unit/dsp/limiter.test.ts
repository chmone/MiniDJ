import { expect, test } from 'vitest';
import { LIMITER_CEILING, LIMITER_LOOKAHEAD_FRAMES, Limiter } from '../../../src/dsp/limiter';
import { sine, toneDb } from '../../support/measure';
const through = (x: Float32Array) => { const lim = new Limiter(48000); const l = x.slice(), r = x.slice(); for (let i = 0; i < l.length; i += 128) lim.process(l.subarray(i, i + 128), r.subarray(i, i + 128), Math.min(128, l.length - i)); return l; };
test('never exceeds the ceiling', () => { const y = through(sine(200, 2, 48000)); for (const v of y) expect(Math.abs(v)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); });
test('leaves quiet signals alone apart from the delay', () => { const x = sine(1000, 0.1, 48000); const y = through(x); for (let n = 4800; n < 9600; n++) expect(y[n]).toBeCloseTo(x[n - LIMITER_LOOKAHEAD_FRAMES]!, 6); });
test('a sudden peak is caught without overshoot', () => { const x = new Float32Array(48000); x.set(sine(100, 0.2, 24000)); x.set(sine(100, 3, 24000), 24000); for (const v of through(x)) expect(Math.abs(v)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); });
test('recovers after the peak passes', () => { const x = new Float32Array(96000); x.set(sine(1000, 3, 24000)); x.set(sine(1000, 0.1, 72000), 24000); expect(toneDb(through(x), 1000, 48000, 72000)).toBeCloseTo(-20, 0); });
test('a non-finite sample does not poison the output', () => {
  const x = sine(1000, 0.1, 48000); x[10000] = NaN; x[10001] = Infinity; x[10002] = -Infinity; x[20000] = NaN;
  const y = through(x);
  for (const v of y) { expect(Number.isFinite(v)).toBe(true); expect(Math.abs(v)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); }
  for (let n = 40000; n < 48000; n++) expect(y[n]).toBeCloseTo(x[n - LIMITER_LOOKAHEAD_FRAMES]!, 6);
});
