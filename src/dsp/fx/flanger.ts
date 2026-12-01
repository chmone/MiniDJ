import { beatFrames, type BeatGrid } from '../beatGrid';
import { WetShare } from './wetShare';

export const FLANGER_CYCLE_BEATS = 4;
export const FLANGER_LONG_MS = 5;
export const FLANGER_SHORT_MS = 0.2;
export const FLANGER_FEEDBACK = 0.5;
const LINE = 512; // a power of two above the longest delay (5 ms at up to 96 kHz is 480 frames)

/**
 * MiniDJ's flanger: the sound plus a copy delayed by 5 ms at the press, sweeping down to 0.2 ms half a
 * cycle later and back (evenly in pitch, on a raised-cosine curve), fed back at 0.5; the wet sound is half
 * the dry plus half the delayed. A cycle is 4 beats of the tempo at the press. The delay line runs, at the
 * 5 ms end, even while the effect is off, so switching on finds the true past.
 */
export class Flanger {
  private readonly sampleRate: number;
  private readonly share: WetShare;
  private readonly long: number;
  private readonly short: number;
  private readonly lineL = new Float32Array(LINE);
  private readonly lineR = new Float32Array(LINE);
  private write = 0;
  private grid: BeatGrid | null = null;
  private cycle = 1;
  private k = 0;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.share = new WetShare(sampleRate);
    this.long = (FLANGER_LONG_MS / 1000) * sampleRate;
    this.short = (FLANGER_SHORT_MS / 1000) * sampleRate;
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setOn(on: boolean, _frame: number): void {
    if (on && !this.active) {
      this.cycle = beatFrames(this.grid, FLANGER_CYCLE_BEATS, this.sampleRate);
      this.k = 0;
    }
    this.share.on = on;
  }

  get active(): boolean {
    return !this.share.idle;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    const { lineL, lineR, long } = this;
    const ratio = this.short / long;
    const mask = LINE - 1;
    for (let i = 0; i < frames; i++) {
      const xl = l[i]!, xr = r[i]!;
      if (this.share.idle) {
        // Off: the line runs at the long end; the sound is left alone.
        const at = (this.write - Math.round(long) + LINE) & mask;
        lineL[this.write] = xl + FLANGER_FEEDBACK * lineL[at]!;
        lineR[this.write] = xr + FLANGER_FEEDBACK * lineR[at]!;
        this.write = (this.write + 1) & mask;
        continue;
      }
      const m = this.share.step();
      const s = (1 - Math.cos((2 * Math.PI * this.k) / this.cycle)) / 2;
      const delay = long * ratio ** s;
      const pos = this.write - delay;
      const base = Math.floor(pos);
      const f = pos - base;
      const i0 = (base + LINE) & mask, i1 = (base + 1 + LINE) & mask;
      const dl = lineL[i0]! + f * (lineL[i1]! - lineL[i0]!);
      const dr = lineR[i0]! + f * (lineR[i1]! - lineR[i0]!);
      lineL[this.write] = xl + FLANGER_FEEDBACK * dl;
      lineR[this.write] = xr + FLANGER_FEEDBACK * dr;
      this.write = (this.write + 1) & mask;
      l[i] = xl + m * (0.5 * (xl + dl) - xl);
      r[i] = xr + m * (0.5 * (xr + dr) - xr);
      this.k = this.share.idle ? 0 : this.k + 1;
    }
  }
}
