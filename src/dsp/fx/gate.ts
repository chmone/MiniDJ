import { beatFrames, type BeatGrid } from '../beatGrid';
import { raisedCosine } from '../crossfade';
import { WetShare } from './wetShare';

export const GATE_STEP_BEATS = 0.25;
export const GATE_EDGE_SECONDS = 0.004;

/**
 * MiniDJ's trance gate: the sound chopped in steps of a quarter beat, open for the first half of each and
 * closed (silent) for the second, with 4 ms raised-cosine edges. With a confident tempo the steps start on
 * the beats of what is heard (the core gives the frame of the music heard at the press, which is behind its
 * own frame while the tape plays late); without one, a step starts at the press and lasts 0.125 s. Both
 * taken at the press.
 */
export class Gate {
  private readonly sampleRate: number;
  private readonly share: WetShare;
  private readonly edge: number;
  private grid: BeatGrid | null = null;
  private step = 1;
  private origin = 0;
  private frame = 0;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.share = new WetShare(sampleRate);
    this.edge = Math.max(1, Math.round(GATE_EDGE_SECONDS * sampleRate));
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setOn(on: boolean, frame: number): void {
    if (on && !this.active) {
      this.step = beatFrames(this.grid, GATE_STEP_BEATS, this.sampleRate);
      this.origin = this.grid !== null && this.grid.confident ? this.grid.anchorFrame : frame;
      this.frame = frame;
    }
    this.share.on = on;
  }

  get active(): boolean {
    return !this.share.idle;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.share.idle) return;
    const { step, edge } = this;
    const half = step / 2;
    for (let i = 0; i < frames; i++) {
      const m = this.share.step();
      let u = (this.frame - this.origin) % step;
      if (u < 0) u += step;
      const g = u < half ? raisedCosine(u, edge) : 1 - raisedCosine(u - half, edge);
      const gain = 1 - m + m * g;
      l[i] = l[i]! * gain;
      r[i] = r[i]! * gain;
      this.frame++;
      if (this.share.idle) return;
    }
  }
}
