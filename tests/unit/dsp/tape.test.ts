import { expect, test } from 'vitest';
import { Tape } from '../../../src/dsp/tape';
const ramp = (from: number, n: number) => Float32Array.from({ length: n }, (_, i) => from + i);
test('the tape keeps the last 90 seconds by absolute position', () => {
  const t = new Tape({ seconds: 90, sampleRate: 48000 }); expect(t.capacity).toBe(90 * 48000);
  const small = new Tape({ seconds: 0.01, sampleRate: 48000 }); // 480 frames
  for (let f = 0; f < 1000; f += 100) small.write(ramp(f, 100), ramp(-f, 100), 100);
  expect(small.written).toBe(1000);
  expect(small.has(520, 480)).toBe(true); expect(small.has(519, 1)).toBe(false); expect(small.has(990, 11)).toBe(false);
  const l = new Float32Array(5), r = new Float32Array(5); small.read(998, l, r, 5);
  expect([...l]).toEqual([998, 999, 0, 0, 0]); expect([...r]).toEqual([-802, -801, 0, 0, 0]); // the right plane of the write at 900 holds -900 + i
});
test('a fractional position is interpolated, and a position not held reads silence', () => {
  const t = new Tape({ seconds: 1, sampleRate: 48000 }); t.write(ramp(0, 4800), ramp(0, 4800), 4800);
  expect(t.sample(0, 100.5)).toBeCloseTo(100.5, 6); expect(t.sample(1, 2000.25)).toBeCloseTo(2000.25, 6);
  expect(t.sample(0, 4799.5)).toBe(0); expect(t.sample(0, -3)).toBe(0);
  expect(t.has(-4, 4)).toBe(false); expect(t.has(0, 4800)).toBe(true); // a frame before 0 is never held, even before the tape is full
});
