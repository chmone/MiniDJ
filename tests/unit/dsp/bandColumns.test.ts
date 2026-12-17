import { describe, expect, test } from 'vitest';
import { BandColumns, bandByte } from '../../../src/dsp/bandColumns';
import type { ColumnBatch } from '../../../src/shared/lookAhead';

const SR = 48000;
function sine(hz: number, amp: number, frames: number): Float32Array {
  const x = new Float32Array(frames);
  for (let i = 0; i < frames; i++) x[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR);
  return x;
}
const run = (c: BandColumns, l: Float32Array, r = l, block = 128) => {
  for (let i = 0; i < l.length; i += block) {
    const n = Math.min(block, l.length - i);
    c.process(l.subarray(i, i + n), r.subarray(i, i + n), n);
  }
};
const cols = (b: ColumnBatch) => Array.from({ length: b.bands.length / 3 }, (_, i) => b.bands.slice(3 * i, 3 * i + 3));

describe('BandColumns', () => {
  test('a column is 10 ms: 480 frames at 48 kHz, 441 at 44.1 kHz', () => {
    expect(new BandColumns(48000).columnFrames).toBe(480);
    expect(new BandColumns(44100).columnFrames).toBe(441);
  });

  test('bytes map -60..0 dBFS onto 0..255', () => {
    expect([1, 2, 0.5, 0.001, 0.0005, 0].map(bandByte)).toEqual([255, 255, 229, 0, 0, 0]);
    expect(bandByte(10 ** (-15 / 20))).toBe(191);
  });

  test.each([[60, 0], [1000, 1], [8000, 2]])('a %i Hz tone lands in its own band', (hz, band) => {
    const c = new BandColumns(SR);
    const x = sine(hz, 0.5, SR / 2);
    run(c, x);
    const steady = cols(c.take()!).slice(10);
    for (const col of steady) {
      expect(col[band]).toBeGreaterThanOrEqual(220);
      for (let k = 0; k < 3; k++) if (k !== band) expect(col[band]! - col[k]!).toBeGreaterThanOrEqual(60);
    }
  });

  test('silence is 0', () => {
    const c = new BandColumns(SR);
    run(c, new Float32Array(SR / 4));
    expect(c.take()!.bands.every((v) => v === 0)).toBe(true);
  });

  test('columns are numbered by their start frame and none is lost across blocks', () => {
    const x = sine(1000, 0.5, 4800);
    const whole = new BandColumns(SR);
    whole.process(x, x, 4800);
    const ref = whole.take()!;
    expect(ref).toMatchObject({ first: 0, columnFrames: 480 });
    expect(ref.bands.length).toBe(30);
    const c = new BandColumns(SR);
    let i = 0;
    for (const n of [100, 1, 379, 1000, 7, 3313]) {
      c.process(x.subarray(i, i + n), x.subarray(i, i + n), n);
      i += n;
    }
    expect(c.take()).toEqual(ref);
    expect(c.take()).toBeNull();
    c.process(x.subarray(0, 960), x.subarray(0, 960), 960);
    expect(c.take()).toMatchObject({ first: 4800 });
  });

  test('left untaken, only the newest 64 columns are kept, numbered as they were made', () => {
    const c = new BandColumns(SR);
    run(c, new Float32Array(480 * 100));
    const b = c.take()!;
    expect(b.first).toBe(480 * 36);
    expect(b.bands.length).toBe(3 * 64);
  });

  test('the split costs well under 1 % of the audio time', () => {
    const c = new BandColumns(SR);
    const x = sine(440, 0.5, 60 * SR);
    const t0 = performance.now();
    run(c, x);
    expect(performance.now() - t0).toBeLessThan(600);
  });
});
