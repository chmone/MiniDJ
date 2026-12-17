import { COLUMN_SECONDS, type ColumnBatch } from '../shared/lookAhead';
import { Svf } from './svf';

/** Columns kept for `take()`; the oldest untaken ones are dropped beyond this. */
export const COLUMN_RING = 64;

/** A band's peak (linear, 0..1) as a byte: -60..0 dBFS onto 0..255. */
export function bandByte(peak: number): number {
  if (!(peak > 0)) return 0;
  const v = Math.round(((20 * Math.log10(peak) + 60) * 255) / 60);
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Measures the input in three bands (bass below 200 Hz, mids 200 Hz to 2.5 kHz,
 * highs above 2.5 kHz), one peak per band every 10 ms. `process` allocates nothing.
 */
export class BandColumns {
  readonly columnFrames: number;
  private readonly bassLp = new Svf();
  private readonly hp200 = new Svf();
  private readonly midLp = new Svf();
  private readonly highHp = new Svf();
  private readonly ring = new Uint8Array(3 * COLUMN_RING);
  private made = 0;
  private taken = 0;
  private fill = 0;
  private pBass = 0;
  private pMid = 0;
  private pHigh = 0;

  constructor(sampleRate: number) {
    this.columnFrames = Math.max(1, Math.round(COLUMN_SECONDS * sampleRate));
    const q = Math.SQRT1_2;
    this.bassLp.setLowpass(200, q, sampleRate);
    this.hp200.setHighpass(200, q, sampleRate);
    this.midLp.setLowpass(2500, q, sampleRate);
    this.highHp.setHighpass(2500, q, sampleRate);
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    this.bassLp.flushDenormals();
    this.hp200.flushDenormals();
    this.midLp.flushDenormals();
    this.highHp.flushDenormals();
    for (let i = 0; i < frames; i++) {
      const x = 0.5 * (l[i]! + r[i]!);
      const bass = this.bassLp.process(x);
      const up = this.hp200.process(x);
      const mid = this.midLp.process(up);
      const high = this.highHp.process(up);
      const a = bass < 0 ? -bass : bass;
      const b = mid < 0 ? -mid : mid;
      const c = high < 0 ? -high : high;
      if (a > this.pBass) this.pBass = a;
      if (b > this.pMid) this.pMid = b;
      if (c > this.pHigh) this.pHigh = c;
      if (++this.fill >= this.columnFrames) {
        const o = 3 * (this.made % COLUMN_RING);
        this.ring[o] = bandByte(this.pBass);
        this.ring[o + 1] = bandByte(this.pMid);
        this.ring[o + 2] = bandByte(this.pHigh);
        this.made++;
        this.fill = 0;
        this.pBass = 0;
        this.pMid = 0;
        this.pHigh = 0;
      }
    }
  }

  /** The columns made since the last call (newest 64 at most), or null. Not for the audio path. */
  take(): ColumnBatch | null {
    let n = this.made - this.taken;
    if (n <= 0) return null;
    if (n > COLUMN_RING) n = COLUMN_RING;
    const start = this.made - n;
    const bands: number[] = new Array(3 * n);
    for (let i = 0; i < n; i++) {
      const o = 3 * ((start + i) % COLUMN_RING);
      bands[3 * i] = this.ring[o]!;
      bands[3 * i + 1] = this.ring[o + 1]!;
      bands[3 * i + 2] = this.ring[o + 2]!;
    }
    this.taken = this.made;
    return { first: start * this.columnFrames, columnFrames: this.columnFrames, bands };
  }
}
