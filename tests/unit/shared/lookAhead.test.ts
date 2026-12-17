import { expect, test } from 'vitest';
import {
  appendColumns, BEATS_PER_BAR, COLUMN_SECONDS, DEFAULT_LOOK_AHEAD_BARS, HUD_COLUMN_SECONDS, isLookAheadBars, LOOK_AHEAD_BARS, LOOK_AHEAD_GROWTH_PX,
  lookAheadOn, MAX_BATCH_COLUMNS, parseColumnBatch,
} from '../../../src/shared/lookAhead';

test('the lengths, the default, the growth and the column constants', () => {
  expect(LOOK_AHEAD_BARS).toEqual([1, 2, 4]); expect(DEFAULT_LOOK_AHEAD_BARS).toBe(2); expect(BEATS_PER_BAR).toBe(4);
  expect(LOOK_AHEAD_GROWTH_PX).toEqual({ large: 72, compact: 30 }); expect(COLUMN_SECONDS).toBe(0.01);
  expect(HUD_COLUMN_SECONDS).toBe(90); expect(MAX_BATCH_COLUMNS).toBe(3000);
  expect([1, 2, 4, 3, '2', null].map(isLookAheadBars)).toEqual([true, true, true, false, false, false]);
});
test('parseColumnBatch keeps a well-formed batch as a copy and refuses anything else', () => {
  const b = { first: 960, columnFrames: 480, bands: [0, 128, 255, 1, 2, 3] };
  const p = parseColumnBatch(b); expect(p).toEqual(b); expect(p).not.toBe(b); expect(p!.bands).not.toBe(b.bands);
  for (const bad of [null, 'x', [], { ...b, first: -480 }, { ...b, first: 1.5 }, { ...b, columnFrames: 0 }, { ...b, columnFrames: 48001 },
    { ...b, bands: 'x' }, { ...b, bands: [] }, { ...b, bands: [1, 2] }, { ...b, bands: [1, 2, 256] }, { ...b, bands: [1, 2, -1] },
    { ...b, bands: [1, 2, 1.5] }, { ...b, bands: [1, 2, '3'] }, { ...b, bands: new Array(3 * 3001).fill(0) }]) expect(parseColumnBatch(bad)).toBeNull();
});
test('appendColumns joins batches that follow on, keeping the newest 3000 columns', () => {
  const a = { first: 0, columnFrames: 480, bands: [1, 1, 1] }, b = { first: 480, columnFrames: 480, bands: [2, 2, 2] };
  expect(appendColumns(null, b)).toEqual(b); expect(appendColumns(a, null)).toEqual(a); expect(appendColumns(null, null)).toBeNull();
  expect(appendColumns(a, b)).toEqual({ first: 0, columnFrames: 480, bands: [1, 1, 1, 2, 2, 2] });
  const big = { first: 0, columnFrames: 480, bands: new Array(3 * 3000).fill(5) };
  const joined = appendColumns(big, { first: 3000 * 480, columnFrames: 480, bands: [9, 9, 9] })!;
  expect(joined.first).toBe(480); expect(joined.bands.length).toBe(9000); expect(joined.bands.slice(-3)).toEqual([9, 9, 9]);
});
test('appendColumns starts afresh when frames do not follow on', () => { // Review Focus 5
  const a = { first: 4800, columnFrames: 480, bands: [1, 1, 1] }, b = { first: 0, columnFrames: 480, bands: [2, 2, 2] };
  expect(appendColumns(a, b)).toEqual(b);
  expect(appendColumns(a, { first: 6240, columnFrames: 480, bands: [3, 3, 3] })).toEqual({ first: 6240, columnFrames: 480, bands: [3, 3, 3] });
  expect(appendColumns(a, { first: 5280, columnFrames: 441, bands: [3, 3, 3] })).toEqual({ first: 5280, columnFrames: 441, bands: [3, 3, 3] });
});
test('lookAheadOn reads the engine state', () => {
  expect([null, undefined, {}, { lookAhead: { bars: 0 } }, { lookAhead: { bars: 2 } }].map(lookAheadOn)).toEqual([false, false, false, false, true]);
});
