import { dialCutoffHz } from '../shared/music';
import { Svf } from './svf';

const Q = 0.8;
/** Distance from centre within which the filtered signal is crossfaded with the dry one. */
const BLEND_RANGE = 0.25;

/** One-knob DJ filter: low-pass on the left of centre, high-pass on the right. */
export class MusicFilter {
  private active: [Svf, Svf] = [new Svf(), new Svf()];
  /** The pair of the side the dial has just left, kept running while its share fades out over one block. */
  private outgoing: [Svf, Svf] = [new Svf(), new Svf()];
  private position = 0;
  private wet = 0;
  /** The wet share the last processed sample used; each block ramps from it to `wet`. */
  private appliedWet = 0;
  private outgoingWet = 0;
  /** After a side change onto the low-pass, prime it with the first input sample instead of starting from silence. */
  private settleOnNextBlock = false;

  constructor(private readonly sampleRate: number) {}

  set(position: number): void {
    if (position === this.position) return;
    const changedSide = position !== 0 && this.position !== 0 && Math.sign(position) !== Math.sign(this.position);
    this.position = position;
    if (position === 0) {
      this.wet = 0; // the filtered share fades out over the next block, then the filters are cleared
      return;
    }
    if (changedSide) {
      // The old side keeps sounding while it fades out and the new side fades in: no step at the crossing.
      const old = this.outgoing;
      this.outgoing = this.active;
      this.active = old;
      this.outgoingWet = this.appliedWet;
      this.appliedWet = 0;
      for (let i = 0; i < this.active.length; i++) this.active[i]!.reset();
    }
    const hz = dialCutoffHz(position);
    const lowPass = position < 0;
    this.settleOnNextBlock = changedSide && lowPass;
    for (let i = 0; i < this.active.length; i++) {
      if (lowPass) this.active[i]!.setLowpass(hz, Q, this.sampleRate);
      else this.active[i]!.setHighpass(hz, Q, this.sampleRate);
    }
    this.wet = Math.min(1, Math.abs(position) / BLEND_RANGE);
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (frames <= 0) return;
    if (this.position === 0 && this.appliedWet === 0 && this.outgoingWet === 0) return;
    const settle = this.settleOnNextBlock;
    this.settleOnNextBlock = false;
    this.processChannel(l, frames, this.active[0], this.outgoing[0], settle);
    this.processChannel(r, frames, this.active[1], this.outgoing[1], settle);
    this.appliedWet = this.wet;
    this.outgoingWet = 0;
    if (this.position === 0) {
      for (let i = 0; i < this.active.length; i++) { this.active[i]!.reset(); this.outgoing[i]!.reset(); }
    }
  }

  private processChannel(buf: Float32Array, frames: number, svf: Svf, old: Svf, settle: boolean): void {
    // A low-pass at rest outputs about 0 where a near-open one outputs about x; priming it
    // with the first sample puts it in the steady state for that input, which avoids a step.
    if (settle) svf.prime(buf[0]!);
    const w0 = this.appliedWet;
    const w1 = this.wet;
    const o0 = this.outgoingWet;
    if (o0 === 0 && w0 === 1 && w1 === 1) {
      for (let i = 0; i < frames; i++) buf[i] = svf.process(buf[i]!);
    } else {
      const dw = (w1 - w0) / frames;
      const dow = -o0 / frames;
      for (let i = 0; i < frames; i++) {
        const x = buf[i]!;
        const wn = w0 + dw * (i + 1);
        const wo = o0 + dow * (i + 1);
        let y = x * (1 - wn - wo) + svf.process(x) * wn;
        if (o0 > 0) y += old.process(x) * wo;
        buf[i] = y;
      }
    }
    svf.flushDenormals();
    if (o0 > 0) old.flushDenormals();
  }
}
