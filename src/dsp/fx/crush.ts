import type { BeatGrid } from '../beatGrid';
import { WetShare } from './wetShare';

export const CRUSH_HOLD_FRAMES = 6;
export const CRUSH_LEVELS = 32;

/**
 * MiniDJ's crush: each sample held for 6 frames (8 kHz at 48 kHz), counted from the press, and each held
 * value rounded to 1/32 (6 bits). A held value above full scale stays so: the limiter deals with it.
 */
export class Crush {
  private readonly share: WetShare;
  private count = 0;
  private heldL = 0;
  private heldR = 0;

  constructor(sampleRate: number) {
    this.share = new WetShare(sampleRate);
  }

  setGrid(_grid: BeatGrid | null): void {
    // The crush has no timing to take from the beat.
  }

  setOn(on: boolean, _frame: number): void {
    if (on && !this.active) this.count = 0;
    this.share.on = on;
  }

  get active(): boolean {
    return !this.share.idle;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.share.idle) return;
    for (let i = 0; i < frames; i++) {
      const m = this.share.step();
      const xl = l[i]!, xr = r[i]!;
      if (this.count === 0) {
        this.heldL = Math.round(xl * CRUSH_LEVELS) / CRUSH_LEVELS;
        this.heldR = Math.round(xr * CRUSH_LEVELS) / CRUSH_LEVELS;
      }
      if (++this.count === CRUSH_HOLD_FRAMES) this.count = 0;
      l[i] = xl + m * (this.heldL - xl);
      r[i] = xr + m * (this.heldR - xr);
      if (this.share.idle) return;
    }
  }
}
