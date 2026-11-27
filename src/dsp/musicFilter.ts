import { dialFilter } from '../shared/music';
import { Svf } from './svf';

const Q = 0.8;
/** Distance from centre within which the filtered signal is crossfaded with the dry one. */
const BLEND_RANGE = 0.25;

/** One-knob DJ filter: low-pass on the left of centre, high-pass on the right. */
export class MusicFilter {
  private readonly svf: [Svf, Svf] = [new Svf(), new Svf()];
  private position = 0;
  private wet = 0;

  constructor(private readonly sampleRate: number) {}

  set(position: number): void {
    if (position === this.position) return;
    this.position = position;
    if (position === 0) {
      this.wet = 0;
      for (const s of this.svf) s.reset();
      return;
    }
    const { mode, hz } = dialFilter(position);
    for (const s of this.svf) {
      if (mode === 'lp') s.setLowpass(hz, Q, this.sampleRate);
      else s.setHighpass(hz, Q, this.sampleRate);
    }
    this.wet = Math.min(1, Math.abs(position) / BLEND_RANGE);
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (this.position === 0) return;
    this.processChannel(l, frames, this.svf[0]);
    this.processChannel(r, frames, this.svf[1]);
  }

  private processChannel(buf: Float32Array, frames: number, svf: Svf): void {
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
