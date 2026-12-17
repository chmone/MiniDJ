import { expect, test } from 'vitest';
import { behindText, bandHeights, beatMarks, ColumnStore, lookAheadCaption, nowX, pixelFrames, steadyNow, stripDimmed, stripNow, stripRange } from '../../../src/renderer/hud/lookAheadMath';
import type { LookAheadBars } from '../../../src/shared/lookAhead';

test('the caption and the time behind', () => {
  expect([1, 2, 4].map((b) => lookAheadCaption(b as LookAheadBars))).toEqual(['LOOK-AHEAD · 1 BAR', 'LOOK-AHEAD · 2 BARS', 'LOOK-AHEAD · 4 BARS']);
  expect([3900, 4000, 8000].map(behindText)).toEqual(['−3.9 s', '−4.0 s', '−8.0 s']);
});
test('the window: 0.45 of the length before now, the length after, for each length', () => {
  for (const L of [96000, 192000, 384000]) expect(stripRange(1_000_000, L)).toEqual({ from: 1_000_000 - 0.45 * L, to: 1_000_000 + L });
  expect([nowX(334), nowX(210)]).toEqual([104, 65]);
});
test('pixels map to frames across the window', () => {
  const range = { from: 0, to: 334 * 480 }; expect(pixelFrames(0, 334, range)).toEqual([0, 480]); expect(pixelFrames(333, 334, range)).toEqual([333 * 480, 334 * 480]);
});
test('beat and bar marks come from the grid in the state', () => { // Review Focus 3
  const g = { periodFrames: 24000, anchorFrame: 1000, confident: true };
  expect(beatMarks(g, 0, 100000)).toEqual([[1000, true], [25000, false], [49000, false], [73000, false], [97000, true]].map(([frame, bar]) => ({ frame, bar })));
  expect(beatMarks({ ...g, anchorFrame: 49000 }, 0, 100000).map((m) => m.bar)).toEqual([false, false, true, false, false]);
  expect(beatMarks({ ...g, confident: false }, 0, 100000)).toEqual([]); expect(beatMarks(null, 0, 100000)).toEqual([]);
});
test('band heights: each ring as thick as its own band, bass outermost, mids, highs innermost', () => { // whole-step review, finding 6
  const h = (bands: number[]) => { const r = bandHeights(bands, 20); return [r.hot, r.amber, r.ivory].map((v) => Math.round(v * 1000) / 1000); };
  expect(h([0, 0, 0])).toEqual([0, 0, 0]);
  expect(h([255, 0, 0])).toEqual([9, 0, 0]); // bass alone: all red
  expect(h([0, 255, 0])).toEqual([7, 7, 0]); // mids alone: no red edge
  expect(h([0, 0, 255])).toEqual([4, 4, 4]); // highs alone: no red edge and no amber
  expect(h([255, 255, 255])).toEqual([20, 11, 4]); // all three: the whole height, red outermost
  // The red edge's thickness is the bass alone, whatever the mids and highs do.
  for (const [mi, hi] of [[0, 0], [255, 0], [0, 255], [128, 200]]) { const r = bandHeights([102, mi!, hi!], 20); expect(r.hot - r.amber).toBeCloseTo(3.6, 9); }
});
test('now advances with time for at most 250 ms, never backwards a little, and holds still at a fixed return point', () => {
  const s = { heardFrame: 1000, heardMoves: true, at: 10_000, sampleRate: 48000 };
  expect([stripNow(s, 10_100), stripNow(s, 11_000), stripNow(s, 9_000)]).toEqual([5800, 13000, 1000]);
  expect(stripNow({ ...s, heardMoves: false }, 11_000)).toBe(1000);
  expect([steadyNow(null, 900, 48000), steadyNow(1000, 900, 48000), steadyNow(10000, 5199, 48000), steadyNow(1000, 2000, 48000)]).toEqual([900, 1000, 5199, 2000]);
  expect(['loop', 'roll', 'brake', 'stopped', 'live', 'delayed', undefined].map(stripDimmed)).toEqual([true, true, true, true, false, false, false]);
});
test('the store gives the loudest of each band over the columns a pixel covers', () => {
  const st = new ColumnStore(), out = new Uint8Array(3); st.add({ first: 0, columnFrames: 480, bands: [10, 20, 30, 40, 5, 6] });
  expect(st.peak(0, 960, out)).toBe(true); expect([...out]).toEqual([40, 20, 30]);
  expect(st.peak(480, 481, out)).toBe(true); expect([...out]).toEqual([40, 5, 6]); expect(st.peak(960, 2000, out)).toBe(false);
});
test('a batch from before the newest column starts the store afresh; a gap reads as silence; 9000 columns are kept', () => { // Review Focus 5
  const st = new ColumnStore(), out = new Uint8Array(3);
  st.add({ first: 0, columnFrames: 480, bands: [1, 1, 1] }); st.add({ first: 960, columnFrames: 480, bands: [2, 2, 2] }); st.add({ first: 0, columnFrames: 480, bands: [7, 7, 7] });
  expect(st.peak(960, 1440, out)).toBe(false); expect(st.peak(0, 480, out)).toBe(true); expect([...out]).toEqual([7, 7, 7]);
  st.add({ first: 1440, columnFrames: 480, bands: [3, 3, 3] }); expect(st.peak(480, 1440, out)).toBe(true); expect([...out]).toEqual([0, 0, 0]);
  const big = new ColumnStore(); big.add({ first: 0, columnFrames: 480, bands: new Array(3 * 3000).fill(1) });
  for (let k = 1; k <= 3; k++) big.add({ first: k * 3000 * 480, columnFrames: 480, bands: new Array(3 * 3000).fill(1) });
  expect(big.peak(0, 480 * 3000, out)).toBe(false); expect(big.peak(480 * 3000, 480 * 3001, out)).toBe(true);
  big.add({ first: 12000 * 480, columnFrames: 441, bands: [1, 1, 1] }); expect(big.peak(480 * 3000, 480 * 3001, out)).toBe(false);
});
