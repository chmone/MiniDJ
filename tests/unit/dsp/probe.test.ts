import { expect, test } from 'vitest';
import { Probe } from '../../../src/dsp/probe';
import { sine } from '../../support/measure';
test('reports tone levels per channel', () => {
  const p = new Probe(); p.start(7, [440, 1000], 24000, 48000); const l = sine(440, 0.1, 24000), r = sine(1000, 0.5, 24000); let res = null;
  for (let i = 0; i < 24000; i += 128) res = p.feed(l.subarray(i, i + 128), r.subarray(i, i + 128), Math.min(128, 24000 - i)) ?? res;
  expect(res!.id).toBe(7); expect(res!.toneDb[0][0]).toBeCloseTo(-20, 1); expect(res!.toneDb[1][1]).toBeCloseTo(-6.02, 1); expect(res!.toneDb[0][1]).toBeLessThan(-80); expect(res!.rmsDb[0]).toBeCloseTo(-23.01, 1);
});
test('every level stays finite when bad samples arrive', () => {
  const p = new Probe(); p.start(1, [440, 1000], 1024, 48000); const l = sine(440, 0.1, 1024), r = sine(1000, 0.5, 1024);
  l[100] = NaN; r[200] = Infinity; r[300] = -Infinity; let res = null;
  for (let i = 0; i < 1024; i += 128) res = p.feed(l.subarray(i, i + 128), r.subarray(i, i + 128), 128) ?? res;
  expect(res).not.toBeNull();
  for (const v of [...res!.rmsDb, ...res!.toneDb[0], ...res!.toneDb[1]]) expect(Number.isFinite(v)).toBe(true);
});
