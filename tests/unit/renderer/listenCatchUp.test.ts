import { expect, test } from 'vitest';
import { BEHIND_S, CATCH_UP_S, catchUpTo } from '../../../src/renderer/listen/liveEdge';

// The live edge is the end of what the player may seek to; a window of 10 segments of about a second.
const at = (currentTime: number, syncPosition: number | null = null) => catchUpTo({ currentTime, start: 90, edge: 100, syncPosition });

test('play after a pause leaves a listener at most about 5 s behind the live edge where they are', () => {
  expect(BEHIND_S).toBe(5);
  for (const t of [100, 98, 96.5, 95.5, 95]) expect(at(t), String(t)).toBeNull();
  expect(at(95, 97.2)).toBeNull();
});

test('further behind, play moves them to about 3 s behind the live edge, the player’s own live position where it has one', () => {
  expect(CATCH_UP_S).toBe(3);
  for (const t of [94.9, 93, 90.02, 90]) expect(at(t), String(t)).toBe(97);
  expect(at(92, 97.4)).toBe(97.4);
  expect(at(92, Number.NaN)).toBe(97);
});

test('never outside what the player may seek to, and never backwards', () => {
  expect(catchUpTo({ currentTime: 80, start: 99, edge: 100, syncPosition: null })).toBe(99); // a window shorter than 3 s
  expect(at(85, 88)).toBe(90); // a position before the window
  expect(at(85, 104)).toBe(100); // or beyond the edge
  expect(at(93, 92)).toBeNull(); // behind where it already is
  expect(catchUpTo({ currentTime: 0, start: 0, edge: Number.POSITIVE_INFINITY, syncPosition: null })).toBeNull();
  expect(catchUpTo({ currentTime: 0, start: 0, edge: Number.NaN, syncPosition: null })).toBeNull();
});
