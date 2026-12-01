import { raisedCosine } from '../crossfade';
import { Svf } from '../svf';

export const BASS_KILL_HZ = 160;
export const BASS_KILL_SECONDS = 0.03;
/** The two stages of a 4th-order Butterworth high-pass. */
const STAGE_Q = [0.5412, 1.3066] as const;

/**
 * The bass kill: a 4th-order Butterworth high-pass at 160 Hz, blended in over 30 ms while held and out
 * over 30 ms when released; out, the sound passes untouched. In place.
 */
export class BassKill {
  private readonly stages: [Svf, Svf, Svf, Svf] = [new Svf(), new Svf(), new Svf(), new Svf()];
  private readonly rampFrames: number;
  private held = false;
  private ramp = 0;

  constructor(sampleRate: number) {
    this.rampFrames = Math.max(1, Math.round(BASS_KILL_SECONDS * sampleRate));
    this.stages[0].setHighpass(BASS_KILL_HZ, STAGE_Q[0], sampleRate);
    this.stages[1].setHighpass(BASS_KILL_HZ, STAGE_Q[1], sampleRate);
    this.stages[2].setHighpass(BASS_KILL_HZ, STAGE_Q[0], sampleRate);
    this.stages[3].setHighpass(BASS_KILL_HZ, STAGE_Q[1], sampleRate);
  }

  setHeld(held: boolean): void {
    this.held = held;
  }

  get active(): boolean {
    return this.held || this.ramp > 0;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (!this.held && this.ramp === 0) return;
    const a = this.stages[0], b = this.stages[1], c = this.stages[2], d = this.stages[3];
    for (let i = 0; i < frames; i++) {
      if (this.held) { if (this.ramp < this.rampFrames) this.ramp++; } else if (this.ramp > 0) this.ramp--;
      const w = raisedCosine(this.ramp, this.rampFrames);
      const xl = l[i]!, xr = r[i]!;
      l[i] = xl + w * (b.process(a.process(xl)) - xl);
      r[i] = xr + w * (d.process(c.process(xr)) - xr);
    }
    a.flushDenormals(); b.flushDenormals(); c.flushDenormals(); d.flushDenormals();
    if (!this.held && this.ramp === 0) { a.reset(); b.reset(); c.reset(); d.reset(); }
  }
}
