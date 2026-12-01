import { expect, test } from 'vitest';
import { OnsetDetector, HOP_NUMBER_SPAN } from '../../../src/dsp/beat/onset';
import { bpmOf, type BeatGrid } from '../../../src/dsp/beatGrid';
import { BeatFeed } from '../../../src/engine/beatFeed';
import { createRing, RingWriter } from '../../../src/shared/ring';
import { drumPattern } from '../../support/rhythm';
const SR = 48000;
/** Feeds 12 s of house at 120 BPM through an onset detector into the ring, as the core writes it (hop numbers shifted by `first`), polling every 0.1 s as the worker does. */
function play(first: number, skipAfter = Infinity) {
  const ring = createRing(8192); const w = new RingWriter(ring); const feed = new BeatFeed({ ring, sampleRate: SR });
  const p = drumPattern({ bpm: 120, seconds: 12, style: 'house' }); const det = new OnsetDetector(SR); const l = new Float32Array(1), r = new Float32Array(1);
  const told: (BeatGrid | null)[] = []; let skip = 0;
  expect(feed.poll()).toBeUndefined(); // nothing yet, and no grid to tell
  for (let i = 0; i < p.l.length; i += 4800) {
    det.process(p.l.subarray(i, i + 4800), p.r.subarray(i, i + 4800), Math.min(4800, p.l.length - i), (hop, s) => {
      if (hop === skipAfter) skip = 1000;
      l[0] = s; r[0] = (first + hop + skip) % HOP_NUMBER_SPAN; w.write(l, r, 1);
    });
    const g = feed.poll(); if (g !== undefined) told.push(g);
  }
  return { feed, told };
}
test('the feed follows the rhythm the core writes to the ring, and tells each grid once', () => {
  const { feed, told } = play(0);
  const last = told.at(-1)!; expect(last.confident).toBe(true); expect(Math.abs(bpmOf(last, SR) - 120)).toBeLessThan(1);
  for (let i = 1; i < told.length; i++) expect(told[i]).not.toEqual(told[i - 1]);
  expect(feed.poll()).toBeUndefined(); // nothing new since
});
test('hop numbers that wrap at 2^20 count on', () => {
  const { told } = play(HOP_NUMBER_SPAN - 500); // the numbers wrap 500 hops (2.7 s) in
  const last = told.at(-1)!; expect(last.confident).toBe(true); expect(Math.abs(bpmOf(last, SR) - 120)).toBeLessThan(1);
  expect(last.anchorFrame).toBeGreaterThan(HOP_NUMBER_SPAN * 256); // frames counted on past the wrap, not from 0 again
});
test('a jump in the hop numbers forgets the grid', () => {
  const { told } = play(0, 2100); // 11.2 s in, after the tempo is confident
  const i = told.findIndex((g) => g === null); expect(i).toBeGreaterThan(0); expect(told[i - 1]!.confident).toBe(true);
});
