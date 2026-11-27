import { Svf } from './svf';

const LOW_HZ = 120;
const MID_HZ = 1000;
const MID_Q = 0.7;
const HIGH_HZ = 8000;

/** Three-band Music EQ: low shelf, mid bell, high shelf. */
export class MusicEq {
  private readonly low: [Svf, Svf] = [new Svf(), new Svf()];
  private readonly mid: [Svf, Svf] = [new Svf(), new Svf()];
  private readonly high: [Svf, Svf] = [new Svf(), new Svf()];
  private lowDb = 0;
  private midDb = 0;
  private highDb = 0;

  constructor(private readonly sampleRate: number) {
    this.configure(true, true, true);
  }

  set(lowDb: number, midDb: number, highDb: number): void {
    const lowChanged = lowDb !== this.lowDb;
    const midChanged = midDb !== this.midDb;
    const highChanged = highDb !== this.highDb;
    this.lowDb = lowDb;
    this.midDb = midDb;
    this.highDb = highDb;
    this.configure(lowChanged, midChanged, highChanged);
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    this.processChannel(l, frames, this.low[0], this.mid[0], this.high[0]);
    this.processChannel(r, frames, this.low[1], this.mid[1], this.high[1]);
  }

  private processChannel(buf: Float32Array, frames: number, low: Svf, mid: Svf, high: Svf): void {
    for (let i = 0; i < frames; i++) buf[i] = high.process(mid.process(low.process(buf[i]!)));
    low.flushDenormals();
    mid.flushDenormals();
    high.flushDenormals();
  }

  private configure(low: boolean, mid: boolean, high: boolean): void {
    for (let i = 0; i < 2; i++) {
      if (low) this.low[i]!.setLowShelf(LOW_HZ, this.lowDb, this.sampleRate);
      if (mid) this.mid[i]!.setBell(MID_HZ, MID_Q, this.midDb, this.sampleRate);
      if (high) this.high[i]!.setHighShelf(HIGH_HZ, this.highDb, this.sampleRate);
    }
  }
}
