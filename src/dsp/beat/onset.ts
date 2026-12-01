import { Svf } from '../svf';

/** Frames in one hop of the onset detector. */
export const ONSET_HOP = 256;
/** Hop numbers travel to the beat worker modulo this, so that a float of the onset ring holds them exactly. */
export const HOP_NUMBER_SPAN = 2 ** 20;

/** The bands' centres and weights: the lowest (the kick) counts half as much again. */
const BANDS = [60, 250, 1500, 7000] as const;
const WEIGHTS = [1.5, 1, 1, 1] as const;
const BAND_Q = 1;
/** How loud a band must be before its rises count: log(1 + 1000 * rms). */
const LOG_SCALE = 1000;

/**
 * Turns the live input into onset strengths: for each hop of 256 frames, the sum over four bands of the
 * rise (if any) of the band's log level from the hop before. Hop `h` covers the detector's own frames
 * `[256h, 256h + 256)`, counted from its first `process`. Nothing is allocated in `process`.
 */
export class OnsetDetector {
  private readonly filters: Svf[];
  private readonly sums = new Float64Array(BANDS.length);
  private readonly last = new Float64Array(BANDS.length);
  private inHop = 0;
  private hop = 0;

  constructor(sampleRate: number) {
    this.filters = BANDS.map((hz) => {
      const f = new Svf();
      f.setBandpass(hz, BAND_Q, sampleRate);
      return f;
    });
  }

  process(l: Float32Array, r: Float32Array, frames: number, emit: (hop: number, strength: number) => void): void {
    const { filters, sums } = this;
    for (let i = 0; i < frames; i++) {
      const x = 0.5 * (l[i]! + r[i]!);
      for (let b = 0; b < filters.length; b++) {
        const y = filters[b]!.process(x);
        sums[b]! += y * y;
      }
      if (++this.inHop === ONSET_HOP) {
        let strength = 0;
        for (let b = 0; b < filters.length; b++) {
          const level = Math.log(1 + LOG_SCALE * Math.sqrt(sums[b]! / ONSET_HOP));
          const rise = level - this.last[b]!;
          if (rise > 0) strength += WEIGHTS[b]! * rise;
          this.last[b] = level;
          sums[b] = 0;
          filters[b]!.flushDenormals();
        }
        emit(this.hop++, strength);
        this.inHop = 0;
      }
    }
  }
}
