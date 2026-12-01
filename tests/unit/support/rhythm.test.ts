import { expect, test } from 'vitest';
import { clickTrack, drumPattern } from '../../support/rhythm';
test('a click track marks every beat with a height that says which beat it is', () => {
  const c = clickTrack({ frames: 100000, periodFrames: 24000, anchorFrame: 1000 });
  const at = [...c.l.keys()].filter((i) => c.l[i]! !== 0);
  expect(at).toEqual([1000, 25000, 49000, 73000, 97000]); expect(c.l[49000]).toBeCloseTo(0.202, 6); expect(c.r[97000]).toBeCloseTo(0.204, 6);
});
test('drum patterns are repeatable and their beats are where they say', () => {
  const a = drumPattern({ bpm: 120, seconds: 4, style: 'house' }), b = drumPattern({ bpm: 120, seconds: 4, style: 'house' });
  expect(a.l).toEqual(b.l); expect(a.beats).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
  let peak = 0; for (const x of a.l) peak = Math.max(peak, Math.abs(x)); expect(peak).toBeLessThan(1); expect(peak).toBeGreaterThan(0.5);
  expect(drumPattern({ bpm: 90, seconds: 4, style: 'swing', startSeconds: 0.25 }).beats[0]).toBe(0.25);
});
