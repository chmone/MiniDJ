import { dialFilter } from '../shared/music';
import { Svf } from './svf';

const Q = 0.8;
/** Distance from centre within which the filtered signal is crossfaded with the dry one. */
const BLEND_RANGE = 0.25;
const SETTLE_ITERATIONS = 512;

/** One-knob DJ filter: low-pass on the left of centre, high-pass on the right. */
export class MusicFilter {
  private readonly svf: [Svf, Svf] = [new Svf(), new Svf()];
  private position = 0;
  private wet = 0;
  /** After a side change onto the low-pass, settle it on the first input sample instead of starting from silence. */
  private settleOnNextBlock = false;

  constructor(private readonly sampleRate: number) {}

  set(position: number): void {
    if (position === this.position) return;
    // Stale state from the other mode would step the output; start clean on a side change.
    const changedSide = position !== 0 && this.position !== 0 && Math.sign(position) !== Math.sign(this.position);
    this.position = position;
    if (position === 0) {
      this.wet = 0;
      for (const s of this.svf) s.reset();
      return;
    }
    if (changedSide) for (const s of this.svf) s.reset();
    const { mode, hz } = dialFilter(position);
    this.settleOnNextBlock = changedSide && mode === 'lp';
    for (const s of this.svf) {
      if (mode === 'lp') s.setLowpass(hz, Q, this.sampleRate);
      else s.setHighpass(hz, Q, this.sampleRate);
    }
    this.wet = Math.min(1, Math.abs(position) / BLEND_RANGE);
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.position === 0) return;
    const settle = this.settleOnNextBlock && frames > 0;
    this.settleOnNextBlock = false;
    this.processChannel(l, frames, this.svf[0], settle);
    this.processChannel(r, frames, this.svf[1], settle);
  }

  private processChannel(buf: Float32Array, frames: number, svf: Svf, settle: boolean): void {
    // A low-pass at rest outputs about 0 where a near-open one outputs about x; feeding it
    // the first sample as DC lets it converge to that, which avoids a step.
    if (settle) for (let i = 0; i < SETTLE_ITERATIONS; i++) svf.process(buf[0]!);
    const wet = this.wet;
    if (wet === 1) {
      for (let i = 0; i < frames; i++) buf[i] = svf.process(buf[i]!);
    } else {
      const dry = 1 - wet;
      for (let i = 0; i < frames; i++) buf[i] = buf[i]! * dry + svf.process(buf[i]!) * wet;
    }
    svf.flushDenormals();
  }
}
