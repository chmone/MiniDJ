import { expect, test } from 'vitest';
import { longestSilence, type GapRecording } from '../../support/gaps';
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
