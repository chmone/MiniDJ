import { expect, test } from 'vitest';
import { MusicEq } from '../../../src/dsp/musicEq';
import { gainDbAt } from '../../support/measure';
const at = (low: number, mid: number, high: number, hz: number) => { const eq = new MusicEq(48000); eq.set(low, mid, high); return gainDbAt((l, r, n) => eq.process(l, r, n), hz); };
test('flat settings leave the signal alone', () => { for (const hz of [60, 1000, 12000]) expect(Math.abs(at(0, 0, 0, hz))).toBeLessThan(0.05); });
test('each band reaches its full range where it acts', () => {
  expect(at(12, 0, 0, 40)).toBeGreaterThan(11); expect(at(-12, 0, 0, 40)).toBeLessThan(-11);
  expect(at(0, 12, 0, 1000)).toBeCloseTo(12, 0); expect(at(0, -12, 0, 1000)).toBeCloseTo(-12, 0);
  expect(at(0, 0, 12, 18000)).toBeGreaterThan(11); expect(at(0, 0, -12, 18000)).toBeLessThan(-11);
});
test('bands stay out of each other\'s way', () => { expect(Math.abs(at(12, 0, 0, 4000))).toBeLessThan(0.5); expect(Math.abs(at(0, 0, 12, 100))).toBeLessThan(0.5); });
