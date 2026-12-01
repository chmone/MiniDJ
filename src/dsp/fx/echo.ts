import { beatFrames, type BeatGrid } from '../beatGrid';
import { raisedCosine } from '../crossfade';
import { Svf } from '../svf';

export const ECHO_BEATS = 0.75;
export const ECHO_MAX_SECONDS = 2;
export const ECHO_FEEDBACK = 0.5;
export const ECHO_WET = 0.6;
const SEND_SECONDS = 0.01;
const FEEDBACK_LOWPASS_HZ = 5000;
const FEEDBACK_HIGHPASS_HZ = 120;
/** Below this the tail counts as gone (-80 dB). */
const SILENT = 1e-4;

/**
 * A stereo echo every 3/4 beat (0.375 s without a tempo, at most 2 s), each repeat half the last through
 * a 5 kHz low-pass and a 120 Hz high-pass, added at 0.6 to the sound. Its send opens and closes over
 * 10 ms; its time is taken when the send opens and kept until the tail has died away. In place.
 */
export class Echo {
  private readonly sampleRate: number;
  private readonly lineL: Float32Array;
  private readonly lineR: Float32Array;
  private readonly size: number;
  private readonly rampFrames: number;
  private readonly lpL = new Svf();
  private readonly lpR = new Svf();
  private readonly hpL = new Svf();
  private readonly hpR = new Svf();
  private grid: BeatGrid | null = null;
  private open = false;
  /** The send's place on its 10 ms ramp, 0 (closed) to rampFrames (open). */
  private ramp = 0;
  private delay = 1;
  private write = 0;
  private alive = false;
  /** The loudest sample written into the line in the delay's current turn, and how far into the turn it is. */
  private peak = 0;
  private turn = 0;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    this.size = Math.ceil(ECHO_MAX_SECONDS * sampleRate) + 1;
    this.lineL = new Float32Array(this.size);
    this.lineR = new Float32Array(this.size);
    this.rampFrames = Math.max(1, Math.round(SEND_SECONDS * sampleRate));
    for (const f of [this.lpL, this.lpR]) f.setLowpass(FEEDBACK_LOWPASS_HZ, Math.SQRT1_2, sampleRate);
    for (const f of [this.hpL, this.hpR]) f.setHighpass(FEEDBACK_HIGHPASS_HZ, Math.SQRT1_2, sampleRate);
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setSend(open: boolean): void {
    if (open && !this.alive) {
      // A fresh echo takes its time from the tempo now.
      this.delay = Math.max(1, Math.min(this.size - 1, Math.round(beatFrames(this.grid, ECHO_BEATS, this.sampleRate))));
      this.peak = 0;
      this.turn = 0;
    }
    this.open = open;
    if (open) this.alive = true;
  }

  /** The send is open, or the tail still sounds. */
  get ringing(): boolean {
    return this.alive;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (!this.alive) return;
    const { lineL, lineR, size, delay } = this;
    let write = this.write;
    for (let i = 0; i < frames; i++) {
      if (this.open) { if (this.ramp < this.rampFrames) this.ramp++; } else if (this.ramp > 0) this.ramp--;
      const send = raisedCosine(this.ramp, this.rampFrames);
      let read = write - delay;
      if (read < 0) read += size;
      const dl = lineL[read]!, dr = lineR[read]!;
      const wl = send * l[i]! + ECHO_FEEDBACK * this.hpL.process(this.lpL.process(dl));
      const wr = send * r[i]! + ECHO_FEEDBACK * this.hpR.process(this.lpR.process(dr));
      lineL[write] = wl;
      lineR[write] = wr;
      l[i] = l[i]! + ECHO_WET * dl;
      r[i] = r[i]! + ECHO_WET * dr;
      if (++write === size) write = 0;
      // What goes into the line now comes out a turn later: a turn of quiet writing leaves nothing to hear.
      const a = Math.max(Math.abs(wl), Math.abs(wr));
      if (a > this.peak) this.peak = a;
      if (++this.turn >= delay) {
        // A whole turn of the delay has passed: with the send closed and nothing left to hear, the echo stops.
        if (!this.open && this.ramp === 0 && this.peak < SILENT) {
          this.stop();
          this.write = write;
          return;
        }
        this.peak = 0;
        this.turn = 0;
      }
    }
    this.write = write;
  }

  private stop(): void {
    this.alive = false;
    this.lineL.fill(0);
    this.lineR.fill(0);
    this.lpL.reset(); this.lpR.reset(); this.hpL.reset(); this.hpR.reset();
    this.peak = 0;
    this.turn = 0;
  }
}
