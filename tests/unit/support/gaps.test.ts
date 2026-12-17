import { expect, test } from 'vitest';
import { firstHeard, loudestBetween, longestSilence, quietestBetween, type GapRecording } from '../../support/gaps';
const rec = (levels: number[], startedAtMs = 1000): GapRecording => ({ startedAtMs, windowMs: 20, toneDb: levels });
const heard = (n: number) => Array(n).fill(-12); const quiet = (n: number) => Array(n).fill(-200);
test('the longest run of quiet windows after a moment, and whether the tone came back', () => {
  expect(longestSilence(rec([...heard(10), ...quiet(5), ...heard(10)]), { fromMs: 1000 })).toEqual({ startMs: 1200, lengthMs: 100, heardAgain: true });
  expect(longestSilence(rec([...heard(2), ...quiet(3), ...heard(2), ...quiet(6), ...heard(1)]), { fromMs: 1000 })).toEqual({ startMs: 1140, lengthMs: 120, heardAgain: true });
  expect(longestSilence(rec([...heard(4), ...quiet(4)]), { fromMs: 1000 })).toEqual({ startMs: 1080, lengthMs: 80, heardAgain: false });
  expect(longestSilence(rec(heard(20)), { fromMs: 1000 })).toBeNull();
});
test('windows before the moment do not count, and -45 dB is not heard', () => {
  expect(longestSilence(rec([...quiet(10), ...heard(5)]), { fromMs: 1100 })).toEqual({ startMs: 1100, lengthMs: 100, heardAgain: true });
  expect(longestSilence(rec([...quiet(10), ...heard(5)]), { fromMs: 1210 })).toBeNull();
  expect(longestSilence(rec([-12, -45, -44.9, -12]), { fromMs: 1000 })).toEqual({ startMs: 1020, lengthMs: 20, heardAgain: true });
  expect(longestSilence(rec([-12, -60, -12]), { fromMs: 1000, heardDb: -70 })).toBeNull();
  expect(longestSilence(rec([-12, Number.NaN, -12]), { fromMs: 1000 })).toEqual({ startMs: 1020, lengthMs: 20, heardAgain: true });
  expect(longestSilence(rec([...heard(2), null as unknown as number, ...heard(2)]), { fromMs: 1000 })).toEqual({ startMs: 1040, lengthMs: 20, heardAgain: true });
});
test('the first window in which the tone is heard, at or after a moment', () => {
  expect(firstHeard(rec([...quiet(10), ...heard(5)]), { fromMs: 1000 })).toBe(1200);
  expect(firstHeard(rec([...heard(3), ...quiet(5), ...heard(2)]), { fromMs: 1050 })).toBe(1160);
  expect(firstHeard(rec(quiet(10)), { fromMs: 1000 })).toBeNull();
  expect(firstHeard(rec([-45, -44.9]), { fromMs: 1000 })).toBe(1020);
  expect(firstHeard(rec([Number.NaN, -12]), { fromMs: 1000 })).toBe(1020);
  expect(firstHeard(rec([-60, -12]), { fromMs: 1000, heardDb: -70 })).toBe(1000);
});
test('the loudest window between two moments, and how many windows start there', () => {
  expect(loudestBetween(rec([-200, -80, -75, -12]), 1000, 1060)).toEqual({ db: -75, windows: 3 });
  expect(loudestBetween(rec([-200, -12]), 1000, 1000)).toEqual({ db: -Infinity, windows: 0 });
  expect(loudestBetween(rec([Number.NaN, -90]), 1000, 1040)).toEqual({ db: -90, windows: 2 });
  expect(loudestBetween(rec([-12, -200, -200]), 1010, 1060)).toEqual({ db: -200, windows: 2 });
});
test('the quietest window between two moments, leaving out the quietest few, and how many windows start there', () => {
  expect(quietestBetween(rec([-200, -12, -20, -15]), 1020, 1080)).toEqual({ db: -20, windows: 3 });
  expect(quietestBetween(rec([-12, -80, -20, -15]), 1000, 1080, 1)).toEqual({ db: -20, windows: 4 });
  expect(quietestBetween(rec([-12, -80, -90, -15]), 1000, 1080, 1)).toEqual({ db: -80, windows: 4 });
  expect(quietestBetween(rec([-12, Number.NaN, -15]), 1000, 1060)).toEqual({ db: -Infinity, windows: 3 });
  expect(quietestBetween(rec([-12, -15]), 1000, 1000)).toEqual({ db: Infinity, windows: 0 });
  expect(quietestBetween(rec([-12]), 1000, 1020, 1)).toEqual({ db: Infinity, windows: 1 });
});
