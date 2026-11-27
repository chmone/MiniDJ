import { RingReader, type RingHandles } from '../shared/ring';

export const ELASTIC_TARGET_SECONDS = 0.08;
export const ELASTIC_MAX_ADJUST = 0.005;

export interface ElasticStats { fillSeconds: number; ratio: number; underruns: number; running: boolean }

// Windowed-sinc interpolator: 16 taps, 128 phases, linear interpolation between adjacent phases.
const TAPS = 16;
const HALF = TAPS / 2;
const PHASES = 128;
const KAISER_BETA = 6;
const CUTOFF = 0.9; // fraction of the lower Nyquist frequency

// Fades, in seconds of output.
const FADE_IN_SECONDS = 0.005;
const FADE_OUT_SECONDS = 0.002;

// Fill controller: a critically damped PI loop with natural frequency LOOP_OMEGA (rad/s).
const FILL_SMOOTH_SECONDS = 1.5;
const LOOP_OMEGA = 0.013;
const KP = 2 * LOOP_OMEGA; // correction per second of fill error
const KI = LOOP_OMEGA * LOOP_OMEGA; // correction per second of fill error per second
// After each start the correction is held while the smoothed fill settles, then the loop takes
// over bumplessly, so the fill the start happened to leave never shows up as a pitch step.
const SETTLE_SECONDS = 4 * FILL_SMOOTH_SECONDS;
// A raw fill above this many targets means the reading side stalled: fade out, skip to the target
// and fade back in. It sits well above any fill a clock difference within ±0.5 % produces.
const RESYNC_TARGETS = 3;

// Output frames handled per inner pass; larger requests are split.
const MAX_PIECE = 1024;

const enum State { Filling, Running }

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 50; k++) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
    if (term < sum * 1e-17) break;
  }
  return sum;
}

function clamp(x: number, max: number): number {
  return x > max ? max : x < -max ? -max : x;
}

/** Raised-cosine gain for step k (0-based) of a fade of n steps rising from 0 to 1. */
function rise(k: number, n: number): number {
  return 0.5 - 0.5 * Math.cos((Math.PI * (k + 1)) / (n + 1));
}

/**
 * Reads a ring written on another clock and plays it out at the output rate. The read position
 * advances by inputRate / outputRate · (1 + e) per output frame, where e comes from a PI loop that
 * holds the smoothed fill at ELASTIC_TARGET_SECONDS. Starts filling; plays with a fade once the
 * target is reached, first skipping whatever the ring holds beyond the target; fades out over the
 * last frames it holds when the ring runs dry. When the ring becomes far too full while playing, it
 * fades out, skips back to the target and fades in again, without counting an underrun.
 */
export class ElasticReader {
  private readonly reader: RingReader;
  private readonly inputRate: number;
  private readonly outputRate: number;
  private readonly baseStep: number;
  private readonly coef: Float64Array; // PHASES + 1 rows of TAPS
  private readonly slope: Float64Array; // row j + 1 minus row j
  private readonly targetFrames: number;
  private readonly fadeInFrames: number;
  private readonly fadeOutFrames: number;

  // Local input window: frames [0, len) with the read position `pos` inside it.
  private readonly bufL: Float32Array;
  private readonly bufR: Float32Array;
  private readonly scratchL: Float32Array;
  private readonly scratchR: Float32Array;
  private len = HALF - 1;
  private pos = HALF - 1;

  private state = State.Filling;
  private fadeInLeft = 0;
  private fadeOutIn = -1; // frames until the fade-out begins; -1 when none is scheduled
  private fadeOutLen = 0;
  private fadeOutPos = 0;
  private settleLeft = 0;
  private resyncing = false;

  private smoothFill = 0;
  private integral = 0;
  private correction = 0;
  private underruns = 0;

  constructor(o: { ring: RingHandles; inputRate: number; outputRate: number }) {
    this.reader = new RingReader(o.ring);
    this.inputRate = o.inputRate;
    this.outputRate = o.outputRate;
    this.baseStep = o.inputRate / o.outputRate;
    this.targetFrames = ELASTIC_TARGET_SECONDS * o.inputRate;
    this.fadeInFrames = Math.round(FADE_IN_SECONDS * o.outputRate);
    this.fadeOutFrames = Math.round(FADE_OUT_SECONDS * o.outputRate);

    const fc = 0.5 * CUTOFF * Math.min(1, o.outputRate / o.inputRate);
    const coef = new Float64Array((PHASES + 1) * TAPS);
    const i0Beta = besselI0(KAISER_BETA);
    for (let j = 0; j <= PHASES; j++) {
      const frac = j / PHASES;
      let sum = 0;
      for (let k = 0; k < TAPS; k++) {
        const t = k - (HALF - 1) - frac;
        const x = 2 * fc * t;
        const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
        const u = t / HALF;
        // Kaiser window lowered to reach zero at the ends, so a tap leaving the window as the
        // position crosses a frame does so with no weight and the kernel stays continuous.
        const w = (besselI0(KAISER_BETA * Math.sqrt(Math.max(0, 1 - u * u))) - 1) / (i0Beta - 1);
        const h = 2 * fc * sinc * w;
        coef[j * TAPS + k] = h;
        sum += h;
      }
      for (let k = 0; k < TAPS; k++) coef[j * TAPS + k]! /= sum;
    }
    const slope = new Float64Array(PHASES * TAPS);
    for (let i = 0; i < PHASES * TAPS; i++) slope[i] = coef[i + TAPS]! - coef[i]!;
    this.coef = coef;
    this.slope = slope;

    const maxStep = this.baseStep * (1 + ELASTIC_MAX_ADJUST);
    const size = Math.ceil(MAX_PIECE * maxStep) + 2 * TAPS + 2;
    this.bufL = new Float32Array(size);
    this.bufR = new Float32Array(size);
    this.scratchL = new Float32Array(size);
    this.scratchR = new Float32Array(size);
  }

  read(l: Float32Array, r: Float32Array, frames: number): void {
    for (let off = 0; off < frames; off += MAX_PIECE) this.piece(l, r, off, Math.min(MAX_PIECE, frames - off));
  }

  stats(): ElasticStats {
    return { fillSeconds: this.smoothFill, ratio: 1 + this.correction, underruns: this.underruns, running: this.state === State.Running };
  }

  /** Input frames ahead of the read position: those in the ring plus those held locally. */
  private fillFrames(): number {
    return this.reader.available() + this.len - this.pos;
  }

  private piece(l: Float32Array, r: Float32Array, off: number, n: number): void {
    let fill = this.fillFrames();
    const dt = n / this.outputRate;
    this.smoothFill += (fill / this.inputRate - this.smoothFill) * (1 - Math.exp(-dt / FILL_SMOOTH_SECONDS));

    if (this.state === State.Filling) {
      if (fill < this.targetFrames) {
        l.fill(0, off, off + n);
        r.fill(0, off, off + n);
        return;
      }
      // Nothing is playing yet, so an over-full ring is trimmed to the target without a fade.
      this.skipToTarget();
      fill = this.fillFrames();
      this.state = State.Running;
      this.fadeInLeft = this.fadeInFrames;
      this.fadeOutIn = -1;
      this.settleLeft = SETTLE_SECONDS;
    }

    if (this.fadeOutIn < 0 && fill > RESYNC_TARGETS * this.targetFrames) {
      this.resyncing = true;
      this.fadeOutIn = 0;
      this.fadeOutLen = this.fadeOutFrames;
      this.fadeOutPos = 0;
    } else if (this.fadeOutIn < 0) {
      this.control(dt);
      const step = this.baseStep * (1 + this.correction);
      // Output frames whose taps are all available: floor(pos + k·step) + HALF < end.
      const end = this.len + this.reader.available();
      const room = end - HALF - 1 - this.pos;
      const producible = room < 0 ? 0 : Math.floor(room / step) + 1;
      if (producible < n + this.fadeOutFrames) {
        this.fadeOutIn = Math.max(0, producible - this.fadeOutFrames);
        this.fadeOutLen = Math.min(this.fadeOutFrames, producible);
        this.fadeOutPos = 0;
      }
    }

    const done = this.render(l, r, off, n, this.baseStep * (1 + this.correction));
    if (done < n) {
      l.fill(0, off + done, off + n);
      r.fill(0, off + done, off + n);
    }
    if (done < n || (this.fadeOutIn === 0 && this.fadeOutPos >= this.fadeOutLen)) {
      this.fadeOutIn = -1;
      if (this.resyncing) {
        // Silent now: drop the frames held locally, so no tap ever spans the cut, then the ring's
        // excess, and come back in from fresh history. The controller carries on as it was.
        this.resyncing = false;
        this.bufL.fill(0, 0, HALF - 1);
        this.bufR.fill(0, 0, HALF - 1);
        this.len = HALF - 1;
        this.pos = HALF - 1;
        this.skipToTarget();
        this.fadeInLeft = this.fadeInFrames;
      } else {
        this.underruns++;
        this.state = State.Filling;
        this.fadeInLeft = 0;
      }
    }
  }

  /** Skips ring frames beyond the target fill and re-seeds the fill smoothing with what is left. */
  private skipToTarget(): void {
    const excess = Math.floor(this.fillFrames() - this.targetFrames);
    if (excess > 0) this.reader.skip(excess);
    this.smoothFill = this.fillFrames() / this.inputRate;
  }

  private control(dt: number): void {
    const error = this.smoothFill - ELASTIC_TARGET_SECONDS;
    if (this.settleLeft > 0) {
      // Hold the correction; keep the integral where the loop would take over without a step.
      this.settleLeft -= dt;
      this.integral = clamp(this.correction - KP * error, ELASTIC_MAX_ADJUST);
      return;
    }
    // Conditional integration: the integral does not grow while the output is held at its limit.
    const next = this.integral + KI * error * dt;
    const wanted = KP * error + next;
    const pinned = (wanted > ELASTIC_MAX_ADJUST && error > 0) || (wanted < -ELASTIC_MAX_ADJUST && error < 0);
    if (!pinned) this.integral = clamp(next, ELASTIC_MAX_ADJUST);
    this.correction = clamp(KP * error + this.integral, ELASTIC_MAX_ADJUST);
  }

  /** Renders up to n frames; returns how many were rendered before the fade-out or the input ended. */
  private render(l: Float32Array, r: Float32Array, off: number, n: number, step: number): number {
    // Make sure the window holds every tap the n frames need, as far as the ring allows.
    const need = Math.floor(this.pos + (n - 1) * step) + HALF + 1 - this.len;
    if (need > 0) {
      const got = this.reader.read(this.scratchL, this.scratchR, need);
      for (let i = 0; i < got; i++) {
        this.bufL[this.len + i] = this.scratchL[i]!;
        this.bufR[this.len + i] = this.scratchR[i]!;
      }
      this.len += got;
    }

    const { coef, slope, bufL, bufR } = this;
    const lastIndex = this.len - HALF - 1; // largest usable floor(pos)
    let pos = this.pos;
    let k = 0;
    for (; k < n; k++) {
      let gain = 1;
      if (this.fadeOutIn === 0) {
        if (this.fadeOutPos >= this.fadeOutLen) break;
        gain = rise(this.fadeOutLen - 1 - this.fadeOutPos, this.fadeOutLen);
        this.fadeOutPos++;
      } else if (this.fadeOutIn > 0) {
        this.fadeOutIn--;
      }
      const i = Math.floor(pos);
      if (i > lastIndex) break;
      if (this.fadeInLeft > 0) {
        gain *= rise(this.fadeInFrames - this.fadeInLeft, this.fadeInFrames);
        this.fadeInLeft--;
      }
      const phase = (pos - i) * PHASES;
      const j = phase | 0;
      const a = phase - j;
      const row = j * TAPS;
      const base = i - (HALF - 1);
      let accL = 0;
      let accR = 0;
      for (let t = 0; t < TAPS; t++) {
        const c = coef[row + t]! + a * slope[row + t]!;
        accL += c * bufL[base + t]!;
        accR += c * bufR[base + t]!;
      }
      l[off + k] = accL * gain;
      r[off + k] = accR * gain;
      pos += step;
    }

    // Drop frames no future tap can reach.
    const drop = Math.floor(pos) - (HALF - 1);
    if (drop > 0) {
      bufL.copyWithin(0, drop, this.len);
      bufR.copyWithin(0, drop, this.len);
      this.len -= drop;
      pos -= drop;
    }
    this.pos = pos;
    return k;
  }
}
