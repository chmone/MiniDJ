import { expect, test } from 'vitest';
import { beatFrames, bpmOf, nearestPoint, nextPoint, type BeatGrid } from '../../../src/dsp/beatGrid';
const g: BeatGrid = { periodFrames: 24000, anchorFrame: 1000, confident: true };
test('grid arithmetic', () => {
  expect(nearestPoint(g, 49000, 24000)).toBe(49000); expect(nearestPoint(g, 60000, 24000)).toBe(49000); expect(nearestPoint(g, 61001, 24000)).toBe(73000);
  expect(nearestPoint(g, 61000, 24000)).toBe(73000); expect(nearestPoint(g, 500, 24000)).toBe(1000); expect(nearestPoint(g, 7100, 6000)).toBe(7000);
  expect(nextPoint(g, 49000, 24000)).toBe(49000); expect(nextPoint(g, 49001, 24000)).toBe(73000);
  expect(beatFrames(g, 4, 48000)).toBe(96000); expect(beatFrames({ ...g, confident: false }, 4, 48000)).toBe(96000 /* 4 × 0.5 s */);
  expect(beatFrames({ ...g, periodFrames: 23225.8 }, 0.125, 48000)).toBeCloseTo(2903.225, 3); expect(beatFrames(null, 1, 48000)).toBe(24000);
  expect(bpmOf(g, 48000)).toBe(120); expect(bpmOf({ ...g, periodFrames: 23225.8 }, 48000)).toBeCloseTo(124.0, 1);
});
