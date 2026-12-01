import { Svf } from '../svf';

export const SWEEP_DOWN_SECONDS = 2;
export const SWEEP_BACK_SECONDS = 0.5;
export const SWEEP_Q = 1.2;
const LP_OPEN_HZ = 20000, LP_FAR_HZ = 300;
const HP_OPEN_HZ = 20, HP_FAR_HZ = 3000;
/** Within this share of the way from the open end, the filtered sound is crossfaded with the dry one. */
const BLEND = 0.05;

/**
 * A filter sweep: held, its cutoff moves steadily in log-frequency from open (20 kHz for the low-pass,
 * 20 Hz for the high-pass) to the far end (300 Hz, 3 kHz) over 2 s and stays there; released, it goes
 * back to open over 0.5 s. Near the open end the filtered sound is blended with the dry one, and at open,
 * not held, the sound passes untouched. In place.
 */
export class Sweep {
  private readonly sampleRate: number;
  private readonly lowPass: boolean;
  private readonly open: number;
  private readonly far: number;
  private readonly fl = new Svf();
  private readonly fr = new Svf();
  private held = false;
  /** How far along the sweep is: 0 open, 1 at the far end. */
  private at = 0;

  constructor(sampleRate: number, kind: 'lp' | 'hp') {
    this.sampleRate = sampleRate;
    this.lowPass = kind === 'lp';
    this.open = this.lowPass ? LP_OPEN_HZ : HP_OPEN_HZ;
    this.far = this.lowPass ? LP_FAR_HZ : HP_FAR_HZ;
  }

  setHeld(held: boolean): void {
    if (held && !this.held && this.at === 0) {
      this.fl.reset();
      this.fr.reset();
    }
    this.held = held;
  }

  /** Held, or not yet back at open. */
  get active(): boolean {
    return this.held || this.at > 0;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (!this.held && this.at === 0) return;
    const down = 1 / (SWEEP_DOWN_SECONDS * this.sampleRate);
    const back = 1 / (SWEEP_BACK_SECONDS * this.sampleRate);
    const ratio = this.far / this.open;
    for (let i = 0; i < frames; i++) {
      this.at = this.held ? Math.min(1, this.at + down) : Math.max(0, this.at - back);
      const hz = this.open * ratio ** this.at;
      if (this.lowPass) { this.fl.setLowpass(hz, SWEEP_Q, this.sampleRate); this.fr.setLowpass(hz, SWEEP_Q, this.sampleRate); }
      else { this.fl.setHighpass(hz, SWEEP_Q, this.sampleRate); this.fr.setHighpass(hz, SWEEP_Q, this.sampleRate); }
      const wet = Math.min(1, this.at / BLEND);
      const xl = l[i]!, xr = r[i]!;
      l[i] = xl + wet * (this.fl.process(xl) - xl);
      r[i] = xr + wet * (this.fr.process(xr) - xr);
    }
    this.fl.flushDenormals();
    this.fr.flushDenormals();
    if (!this.held && this.at === 0) { this.fl.reset(); this.fr.reset(); }
  }
}
