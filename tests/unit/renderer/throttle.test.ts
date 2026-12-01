import { expect, test, vi } from 'vitest';
import { SLIDER_SEND_MS, throttle } from '../../../src/renderer/settings/throttle';
test('a slider sends at once, then at most once every 150 ms, always ending on the last value', () => {
  vi.useFakeTimers(); const got: number[] = []; const t = throttle((v: number) => got.push(v), SLIDER_SEND_MS);
  expect(SLIDER_SEND_MS).toBe(150);
  t(1); expect(got).toEqual([1]); t(2); t(3); vi.advanceTimersByTime(149); expect(got).toEqual([1]); vi.advanceTimersByTime(1); expect(got).toEqual([1, 3]);
  t(4); t.flush(); expect(got).toEqual([1, 3, 4]); t(5); t.cancel(); vi.advanceTimersByTime(500); expect(got).toEqual([1, 3, 4]);
  vi.useRealTimers();
});
