import { expect, test } from 'vitest';
import { rmsDb, toneDb } from '../../support/measure';
import { simulate } from '../../support/simClock';
const tone = (hz: number, rate: number, amp = 0.25) => (n: number): [number, number] => { const v = amp * Math.sin((2 * Math.PI * hz * n) / rate); return [v, v]; };
const hzOf = (x: Float32Array, from: number) => { let c = 0; for (let n = from + 1; n < x.length; n++) if (x[n - 1]! < 0 && x[n]! >= 0) c++; return (c * 48000) / (x.length - from); };
const steady = (hz: number) => 2 * Math.sin((Math.PI * hz) / 48000);
const FULL = -15.05;                                             // RMS of a sine of amplitude 0.25, in dBFS
test('equal clocks: clean, correct pitch, steady, no underruns', () => {
  const o = simulate({ inputRate: 48000, seconds: 30, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); expect(hzOf(o.l, 48000)).toBeCloseTo(440, 0); expect(rmsDb(o.l, 48000)).toBeCloseTo(FULL, 1); expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02);
  for (const r of o.ratioTrace.slice(10)) expect(Math.abs(r - 1)).toBeLessThan(100e-6);
});
for (const ppm of [200, -200, 1000, -1000]) test(`a producer clock ${ppm} ppm off never clicks or runs dry over five minutes`, () => {
  const o = simulate({ inputRate: 48000, seconds: 300, keepSeconds: 5, producerPpm: ppm, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02);
  for (const f of o.fillTrace.slice(60)) { expect(f).toBeGreaterThan(0.03); expect(f).toBeLessThan(0.16); }
  const got = (o.stats.ratio - 1) * 1e6; expect(Math.abs(got - ppm)).toBeLessThan(Math.abs(ppm) * 0.25 + 20);
});
test('44.1 kHz input comes out at the right pitch and level', () => { const o = simulate({ inputRate: 44100, seconds: 10, signal: tone(440, 44100) }); expect(hzOf(o.l, 48000)).toBeCloseTo(440, 0); expect(rmsDb(o.l, 48000)).toBeCloseTo(FULL, 1); const hi = simulate({ inputRate: 44100, seconds: 5, signal: tone(10000, 44100) }); expect(rmsDb(hi.l, 48000)).toBeGreaterThan(FULL - 0.5); });
test('arrival jitter of 25 ms causes no underrun and no pitch wobble', () => { const o = simulate({ inputRate: 48000, seconds: 60, jitterMs: 25, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); for (const r of o.ratioTrace.slice(20)) expect(Math.abs(r - 1)).toBeLessThan(150e-6); });
test('a stalled producer fades out, counts one underrun and recovers', () => {
  const o = simulate({ inputRate: 48000, seconds: 10, stallAt: 4, stallSeconds: 0.3, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(1); expect(o.stats.running).toBe(true);
  expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02); expect(rmsDb(o.l.subarray(0, 4.25 * 48000), 4.2 * 48000)).toBeLessThan(-80); expect(rmsDb(o.l, 6 * 48000)).toBeCloseTo(FULL, 1);
});
test('left and right stay separate', () => { const o = simulate({ inputRate: 44100, seconds: 5, signal: (n) => [0.25 * Math.sin((2 * Math.PI * 440 * n) / 44100), 0.25 * Math.sin((2 * Math.PI * 1000 * n) / 44100)] }); expect(toneDb(o.l, 1000, 48000, 48000)).toBeLessThan(-70); expect(toneDb(o.r, 440, 48000, 48000)).toBeLessThan(-70); });
test('an over-full ring at the start is trimmed to the target, with no pitch offset afterwards', () => {
  const o = simulate({ inputRate: 48000, seconds: 30, prefillSeconds: 0.5, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02);
  for (const f of o.fillTrace.slice(1)) { expect(f).toBeGreaterThan(0.03); expect(f).toBeLessThan(0.16); }
  for (const r of o.ratioTrace.slice(9)) expect(Math.abs(r - 1)).toBeLessThan(150e-6);
});
test('a pause of the reading side is resynced without an underrun, a click or a pitch offset', () => {
  const o = simulate({ inputRate: 48000, seconds: 60, pauseAt: 20, pauseSeconds: 0.3, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); expect(o.stats.running).toBe(true);
  expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02); expect(rmsDb(o.l, 22 * 48000)).toBeCloseTo(FULL, 1);
  for (const f of o.fillTrace.slice(21)) { expect(f).toBeGreaterThan(0.03); expect(f).toBeLessThan(0.16); }   // entry k is taken at k + 1 s
  o.ratioTrace.forEach((r, k) => { if (k >= 9 && k !== 20) expect(Math.abs(r - 1)).toBeLessThan(150e-6); });
});
