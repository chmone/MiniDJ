import { expect, test } from 'vitest';
import { Svf } from '../../../src/dsp/svf';
import { gainDbAt } from '../../support/measure';
test('a primed low-pass passes a constant input unchanged from the first sample', () => {
  for (const hz of [250, 16000]) {
    const f = new Svf(); f.setLowpass(hz, 0.8, 48000); f.prime(0.5);
    for (let i = 0; i < 100; i++) expect(Math.abs(f.process(0.5) - 0.5)).toBeLessThan(1e-9);
  }
});
test('a band-pass passes its centre unchanged and cuts a decade away', () => {
  for (const [q, decadeDb] of [[1, -18], [4, -30]] as const) {
    const gain = (hz: number) => {
      const f = [new Svf(), new Svf()] as const; f[0].setBandpass(1000, q, 48000); f[1].setBandpass(1000, q, 48000);
      return gainDbAt((l, r, n) => { for (let i = 0; i < n; i++) { l[i] = f[0].process(l[i]!); r[i] = f[1].process(r[i]!); } }, hz);
    };
    expect(Math.abs(gain(1000))).toBeLessThan(0.1); expect(gain(100)).toBeLessThan(decadeDb); expect(gain(10000)).toBeLessThan(decadeDb);
  }
});
