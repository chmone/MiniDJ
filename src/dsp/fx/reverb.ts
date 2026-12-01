import { beatFrames, type BeatGrid } from '../beatGrid';
import { raisedCosine } from '../crossfade';

export const REVERB_BEATS = 4;
export const REVERB_MIN_SECONDS = 1.2;
export const REVERB_MAX_SECONDS = 3.5;
/** The decay without a confident tempo. */
export const REVERB_NO_TEMPO_SECONDS = 2.5;
export const REVERB_DAMPING = 0.3;
export const REVERB_WET = 0.3;
const SEND_SECONDS = 0.01;
/** Freeverb's tuning at 44.1 kHz: eight combs and four all-passes; the right channel is 23 frames longer. */
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];
const SPREAD = 23;
const INPUT_GAIN = 0.015;
/** Freeverb's wet scale: its "wet 0.3" is 0.3 times this. */
const WET_SCALE = 3;
const ALLPASS_FEEDBACK = 0.5;
/** Below this the tail counts as gone (-80 dB). */
const SILENT = 1e-4;
/** The tail is judged over stretches of this many frames. */
const JUDGE_FRAMES = 4096;

class Comb {
  readonly line: Float32Array;
  private pos = 0;
  private store = 0;
  feedback = 0;
  constructor(readonly size: number) { this.line = new Float32Array(size); }
  process(x: number): number {
    const out = this.line[this.pos]!;
    this.store = out * (1 - REVERB_DAMPING) + this.store * REVERB_DAMPING;
    this.line[this.pos] = x + this.store * this.feedback;
    if (++this.pos === this.size) this.pos = 0;
    return out;
  }
  clear(): void { this.line.fill(0); this.store = 0; this.pos = 0; }
}

class Allpass {
  readonly line: Float32Array;
  private pos = 0;
  constructor(readonly size: number) { this.line = new Float32Array(size); }
  process(x: number): number {
    const held = this.line[this.pos]!;
    this.line[this.pos] = x + held * ALLPASS_FEEDBACK;
    if (++this.pos === this.size) this.pos = 0;
    return held - x;
  }
  clear(): void { this.line.fill(0); this.pos = 0; }
}

/**
 * A Freeverb-style stereo reverb whose tail lasts 4 beats (RT60, held between 1.2 and 3.5 s; 2.5 s without
 * a tempo), damping 0.3, wet 0.3. Its send opens and closes over 10 ms; its decay is taken when the send
 * opens and kept until the tail has died away. In place.
 */
export class Reverb {
  private readonly sampleRate: number;
  private readonly combsL: Comb[];
  private readonly combsR: Comb[];
  private readonly allpassesL: Allpass[];
  private readonly allpassesR: Allpass[];
  private readonly rampFrames: number;
  private grid: BeatGrid | null = null;
  private open = false;
  private ramp = 0;
  private alive = false;
  private peak = 0;
  private judged = 0;

  constructor(sampleRate: number) {
    this.sampleRate = sampleRate;
    const scale = sampleRate / 44100;
    this.combsL = COMBS.map((n) => new Comb(Math.round(n * scale)));
    this.combsR = COMBS.map((n) => new Comb(Math.round(n * scale) + SPREAD));
    this.allpassesL = ALLPASSES.map((n) => new Allpass(Math.round(n * scale)));
    this.allpassesR = ALLPASSES.map((n) => new Allpass(Math.round(n * scale) + SPREAD));
    this.rampFrames = Math.max(1, Math.round(SEND_SECONDS * sampleRate));
  }

  setGrid(grid: BeatGrid | null): void {
    this.grid = grid;
  }

  setSend(open: boolean): void {
    if (open && !this.alive) {
      const confident = this.grid !== null && this.grid.confident;
      const seconds = confident
        ? Math.min(REVERB_MAX_SECONDS, Math.max(REVERB_MIN_SECONDS, beatFrames(this.grid, REVERB_BEATS, this.sampleRate) / this.sampleRate))
        : REVERB_NO_TEMPO_SECONDS;
      // Each comb loses 60 dB in `seconds`.
      for (let c = 0; c < this.combsL.length; c++) {
        this.combsL[c]!.feedback = 10 ** ((-3 * this.combsL[c]!.size) / (seconds * this.sampleRate));
        this.combsR[c]!.feedback = 10 ** ((-3 * this.combsR[c]!.size) / (seconds * this.sampleRate));
      }
      this.peak = 0;
      this.judged = 0;
    }
    this.open = open;
    if (open) this.alive = true;
  }

  get ringing(): boolean {
    return this.alive;
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    if (!this.alive) return;
    const { combsL, combsR, allpassesL, allpassesR } = this;
    const wet = REVERB_WET * WET_SCALE;
    for (let i = 0; i < frames; i++) {
      if (this.open) { if (this.ramp < this.rampFrames) this.ramp++; } else if (this.ramp > 0) this.ramp--;
      const x = raisedCosine(this.ramp, this.rampFrames) * INPUT_GAIN * (l[i]! + r[i]!);
      let yl = 0, yr = 0;
      for (let c = 0; c < combsL.length; c++) { yl += combsL[c]!.process(x); yr += combsR[c]!.process(x); }
      for (let a = 0; a < allpassesL.length; a++) { yl = allpassesL[a]!.process(yl); yr = allpassesR[a]!.process(yr); }
      l[i] = l[i]! + wet * yl;
      r[i] = r[i]! + wet * yr;
      const m = Math.max(Math.abs(yl), Math.abs(yr));
      if (m > this.peak) this.peak = m;
    }
    this.judged += frames;
    if (this.judged >= JUDGE_FRAMES) {
      if (!this.open && this.ramp === 0 && this.peak * wet < SILENT) this.stop();
      this.peak = 0;
      this.judged = 0;
    }
  }

  private stop(): void {
    this.alive = false;
    for (let c = 0; c < this.combsL.length; c++) { this.combsL[c]!.clear(); this.combsR[c]!.clear(); }
    for (let a = 0; a < this.allpassesL.length; a++) { this.allpassesL[a]!.clear(); this.allpassesR[a]!.clear(); }
  }
}
