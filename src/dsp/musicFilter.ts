import { dialCutoffHz } from '../shared/music';
import { Svf } from './svf';

const Q = 0.8;
/** Distance from centre within which the filtered signal is crossfaded with the dry one. */
const BLEND_RANGE = 0.25;

/** One-knob DJ filter: low-pass on the left of centre, high-pass on the right. */
export class MusicFilter {
  private readonly svf: [Svf, Svf] = [new Svf(), new Svf()];
  private position = 0;
  private wet = 0;
  /** After a side change onto the low-pass, prime it with the first input sample instead of starting from silence. */
  private settleOnNextBlock = false;

  constructor(private readonly sampleRate: number) {}

  set(position: number): void {
    if (position === this.position) return;
    // Stale state from the other mode would step the output; start clean on a side change.
    const changedSide = position !== 0 && this.position !== 0 && Math.sign(position) !== Math.sign(this.position);
    this.position = position;
    if (position === 0) {
      this.wet = 0;
      for (let i = 0; i < this.svf.length; i++) this.svf[i]!.reset();
      return;
    }
    if (changedSide) for (let i = 0; i < this.svf.length; i++) this.svf[i]!.reset();
    const hz = dialCutoffHz(position);
    const lowPass = position < 0;
    this.settleOnNextBlock = changedSide && lowPass;
    for (let i = 0; i < this.svf.length; i++) {
      if (lowPass) this.svf[i]!.setLowpass(hz, Q, this.sampleRate);
      else this.svf[i]!.setHighpass(hz, Q, this.sampleRate);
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
    // A low-pass at rest outputs about 0 where a near-open one outputs about x; priming it
    // with the first sample puts it in the steady state for that input, which avoids a step.
    if (settle) svf.prime(buf[0]!);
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
