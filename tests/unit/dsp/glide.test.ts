import { expect, test } from 'vitest';
import { Glide } from '../../../src/dsp/glide';
const make = () => new Glide({ value: 0, min: -12, max: 12, sampleRate: 48000, tapSeconds: 0.06 });
test('a tap arrives in tapSeconds, eased, and never jumps', () => {
  const g = make(); g.moveTo(1.92);
  expect(Math.abs(g.advance(1))).toBeLessThan(0.0192);          // first frame moves under 1% of the step
  let prev = g.value; let mid = 0;
  for (let n = 1; n < 2880; n++) { const v = g.advance(1); expect(v).toBeGreaterThanOrEqual(prev); prev = v; if (n === 1440) mid = v; }
  expect(mid).toBeGreaterThan(0.3 * 1.92); expect(mid).toBeLessThan(0.7 * 1.92);
  expect(g.value).toBeCloseTo(1.92, 6); expect(g.moving).toBe(false);
});
test('retargeting mid-move continues from the current value', () => {
  const g = make(); g.moveTo(1.92); g.advance(1440); const at = g.value; g.moveTo(-1.92);
  expect(Math.abs(g.advance(1) - at)).toBeLessThan(0.02); g.advance(2880); expect(g.value).toBeCloseTo(-1.92, 6);
});
test('a hold turns at a steady rate and stays put when released', () => {
  const g = make(); g.startHold(2); g.advance(24000); const half = g.value; g.advance(24000);
  expect(half).toBeCloseTo(1, 2); expect(g.value).toBeCloseTo(2, 2);
  g.stopHold(); g.advance(48000); expect(g.value).toBeCloseTo(2, 2); expect(g.target).toBeCloseTo(2, 2);
});
test('moves and holds stop at the limits', () => {
  const g = make(); g.moveTo(99); g.advance(4800); expect(g.value).toBe(12);
  g.startHold(-100); g.advance(48000); expect(g.value).toBe(-12);
});
test('one call and many single-frame calls end in the same place', () => {
  const a = make(); const b = make(); a.moveTo(1.92); b.moveTo(1.92);
  a.advance(1000); for (let i = 0; i < 1000; i++) b.advance(1);
  expect(b.value).toBeCloseTo(a.value, 9);
});
