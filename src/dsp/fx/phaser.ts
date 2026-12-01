import { beatFrames, type BeatGrid } from '../beatGrid';
import { WetShare } from './wetShare';

export const PHASER_CYCLE_BEATS = 2;
export const PHASER_LOW_HZ = 200;
export const PHASER_HIGH_HZ = 4000;
export const PHASER_STAGES = 6;
/** The turning frequency is worked out again every this many frames. */
const UPDATE = 32;

/**
 * MiniDJ's phaser: six first-order all-pass stages whose turning frequency runs from 200 Hz at the press
 * to 4 kHz half a cycle later and back (evenly in pitch, on a raised-cosine curve), mixed half and half
 * with the dry sound, which puts moving notches in the spectrum. A cycle is 2 beats of the tempo at the
 * press. No feedback. Off, it does nothing at all.
 */
export class Phaser {
  private readonly sampleRate: number;
  private readonly share: WetShare;
  private readonly zl = new Float64Array(PHASER_STAGES);
  private readonly zr = new Float64Array(PHASER_STAGES);
  private grid: BeatGrid | null = null;
  private cycle = 1;
  private k = 0;
  private a = 0;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.share = new WetShare(sampleRate);
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setOn(on: boolean, _frame: number): void {
    if (on && !this.active) {
      this.cycle = beatFrames(this.grid, PHASER_CYCLE_BEATS, this.sampleRate);
      this.k = 0;
    }
    this.share.on = on;
  }

  get active(): boolean {
    return !this.share.idle;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.share.idle) return;
    const { zl, zr } = this;
    for (let i = 0; i < frames; i++) {
      if (this.k % UPDATE === 0) {
        const s = (1 - Math.cos((2 * Math.PI * this.k) / this.cycle)) / 2;
        const fc = PHASER_LOW_HZ * (PHASER_HIGH_HZ / PHASER_LOW_HZ) ** s;
        const t = Math.tan((Math.PI * fc) / this.sampleRate);
        this.a = (t - 1) / (t + 1);
      }
      const a = this.a;
      const m = this.share.step();
      const xl = l[i]!, xr = r[i]!;
      let yl = xl, yr = xr;
      for (let s = 0; s < PHASER_STAGES; s++) {
        const ol = a * yl + zl[s]!; zl[s] = yl - a * ol; yl = ol;
        const or = a * yr + zr[s]!; zr[s] = yr - a * or; yr = or;
      }
      l[i] = xl + m * (0.5 * (xl + yl) - xl);
      r[i] = xr + m * (0.5 * (xr + yr) - xr);
      if (this.share.idle) {
        // Gone: clear the stages and leave the rest of the block alone.
        zl.fill(0); zr.fill(0); this.k = 0;
        return;
      }
      this.k++;
    }
  }
}
