import { expect, test } from 'vitest';
import { raisedCosine } from '../../../src/dsp/crossfade';
test('the raised-cosine ramp runs from 0 to 1 and stays there', () => {
  expect(raisedCosine(0, 4)).toBe(0); expect(raisedCosine(1, 4)).toBeCloseTo(0.1464466, 6); expect(raisedCosine(2, 4)).toBeCloseTo(0.5, 12);
  expect(raisedCosine(4, 4)).toBe(1); expect(raisedCosine(9, 4)).toBe(1);
});
