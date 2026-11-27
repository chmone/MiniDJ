import { expect, test } from 'vitest';
import { dialFilter } from '../../../src/shared/music';
test('dial positions map to the HUD cutoff tables', () => {
  expect(dialFilter(0)).toEqual({ mode: 'off', hz: 0 });
  expect(dialFilter(-1)).toEqual({ mode: 'lp', hz: 16000 }); expect(dialFilter(-12)).toEqual({ mode: 'lp', hz: 250 });
  expect(dialFilter(1)).toEqual({ mode: 'hp', hz: 35 }); expect(dialFilter(12)).toEqual({ mode: 'hp', hz: 2600 });
  expect(dialFilter(-7)).toEqual({ mode: 'lp', hz: 1500 }); expect(dialFilter(7)).toEqual({ mode: 'hp', hz: 350 });
});
test('fractional positions interpolate between neighbours', () => {
  const a = dialFilter(-0.5); expect(a.mode).toBe('lp'); expect(a.hz).toBeGreaterThan(16000); expect(a.hz).toBeLessThan(20000);
  const b = dialFilter(6.5); expect(b.hz).toBeGreaterThan(240); expect(b.hz).toBeLessThan(350);
});
