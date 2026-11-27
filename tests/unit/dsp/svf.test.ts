import { expect, test } from 'vitest';
import { Svf } from '../../../src/dsp/svf';
test('a primed low-pass passes a constant input unchanged from the first sample', () => {
  for (const hz of [250, 16000]) {
    const f = new Svf(); f.setLowpass(hz, 0.8, 48000); f.prime(0.5);
    for (let i = 0; i < 100; i++) expect(Math.abs(f.process(0.5) - 0.5)).toBeLessThan(1e-9);
  }
});
