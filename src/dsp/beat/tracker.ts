import type { BeatGrid } from '../beatGrid';
import { ONSET_HOP } from './onset';

// The tracker's tuning, found with the drum patterns of tests/unit/dsp/beat.test.ts.
/** The stretch of onsets each estimate looks at. */
const WINDOW_SECONDS = 6;
/** An estimate every this many hops (about a third of a second)… */
const ESTIMATE_EVERY_HOPS = 64;
/** …once this much has been heard. */
const MIN_HISTORY_SECONDS = 3;
const MIN_BPM = 70, MAX_BPM = 180;
/** The tempi are weighted by a log-normal prior: 120 BPM most likely, falling by a factor e^(-1/2) an octave away. */
const PRIOR_BPM = 120, PRIOR_OCTAVES = 1;
/** An estimate within 3 % of the tempo is blended into it (0.8 old, 0.2 new)… */
const BLEND_WITHIN = 0.03, BLEND_NEW = 0.2;
/** …one further away replaces it once three in a row agree within 2 %. */
const AGREE_WITHIN = 0.02, AGREE_COUNT = 3;
/** The tempo is confident when the beat's autocorrelation (as a share of the whole) is above this three estimates in a row. */
const CONFIDENT_SHARE = 0.25, CONFIDENT_COUNT = 3;
/** Strengths summing to less than this over the window are silence. */
const SILENT_SUM = 1e-3;
/** The fine search for the beat's length, either side of the autocorrelation's peak, and its step, in hops. */
const FINE_SPAN_HOPS = 1, FINE_STEP_HOPS = 0.05;
/** The phase search's step, in hops. */
const PHASE_STEP_HOPS = 0.25;
/** A beat sounds about this many frames before the middle of the hop whose onset strength it raises most. */
const LATENCY_FRAMES = -128;
/**
 * The beats a beat is mistaken for that are not an octave of it, as lengths relative to it: a pattern with
 * kicks off the beat or a breakbeat lines up well with combs 2/3, 3/4, 4/5, 5/4, 4/3 or 3/2 as long. Half
 * and double are not among them: they keep loops and effects on the bar.
 */
const RIVALS = [2 / 3, 3 / 4, 4 / 5, 5 / 4, 4 / 3, 3 / 2];
/** Confident only while the beat fits better than each of its rivals by this share: no tempo rather than a wrong one. */
const RIVAL_MARGIN = 0.1;

/**
 * Turns onset strengths (one per hop, in order) into a beat grid: the tempo from the autocorrelation of the
 * last 6 s (each lag helped by the lag twice as long, weighted towards 120 BPM, refined by a comb), then
 * the best fit among it and its rivals (a comb, weighted by how well a bar of four of its beats repeats);
 * the phase from a comb over the same stretch (later beats counting more), with hysteresis on the tempo and
 * a confidence that needs three strong estimates in a row, each clear of every rival. A gap in the hop
 * numbers forgets everything.
 */
export class BeatTracker {
  private readonly hopRate: number;
  private readonly size: number;
  private readonly ring: Float64Array;
  private readonly window: Float64Array;
  private readonly centred: Float64Array;
  private readonly smooth: Float64Array;
  /** The smoothed strengths less their mean, and their mean square: for the autocorrelation at a bar. */
  private readonly smoothCentred: Float64Array;
  private smoothEnergy = 0;
  private readonly acf: Float64Array;
  private readonly minLag: number;
  private readonly maxLag: number;
  /** The beat's length in frames is kept within these: 180 and 70 BPM, worked out as the engine core works them out. */
  private readonly shortestBeat: number;
  private readonly longestBeat: number;
  private count = 0;
  private head = 0;
  private lastHop = -1;
  private sinceEstimate = 0;
  /** The beat's length in hops, once there is one. */
  private period: number | null = null;
  private strongInRow = 0;
  private readonly candidates: number[] = [];
  private current: BeatGrid | null = null;

  constructor(o: { sampleRate: number }) {
    this.hopRate = o.sampleRate / ONSET_HOP;
    this.size = Math.round(WINDOW_SECONDS * this.hopRate);
    this.ring = new Float64Array(this.size);
    this.window = new Float64Array(this.size);
    this.centred = new Float64Array(this.size);
    this.smooth = new Float64Array(this.size);
    this.smoothCentred = new Float64Array(this.size);
    this.shortestBeat = (60 * o.sampleRate) / MAX_BPM;
    this.longestBeat = (60 * o.sampleRate) / MIN_BPM;
    this.minLag = Math.floor((60 * this.hopRate) / MAX_BPM);
    this.maxLag = Math.ceil((60 * this.hopRate) / MIN_BPM);
    this.acf = new Float64Array(2 * this.maxLag + 2);
  }

  push(hop: number, strength: number): void {
    if (this.lastHop >= 0 && hop !== this.lastHop + 1) this.clear();
    this.lastHop = hop;
    this.ring[this.head] = strength;
    this.head = (this.head + 1) % this.size;
    if (this.count < this.size) this.count++;
    if (++this.sinceEstimate >= ESTIMATE_EVERY_HOPS) {
      this.sinceEstimate = 0;
      if (this.count >= MIN_HISTORY_SECONDS * this.hopRate) this.estimate();
    }
  }

  grid(): BeatGrid | null {
    return this.current;
  }

  private clear(): void {
    this.count = 0;
    this.head = 0;
    this.sinceEstimate = 0;
    this.period = null;
    this.strongInRow = 0;
    this.candidates.length = 0;
    this.current = null;
  }

  private estimate(): void {
    const n = this.count;
    const { window: x, centred: c, smooth: sm, acf } = this;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      x[i] = this.ring[(this.head - n + i + this.size) % this.size]!;
      sum += x[i]!;
    }
    const mean = sum / n;
    for (let i = 0; i < n; i++) c[i] = x[i]! - mean;
    for (let i = 0; i < n; i++) sm[i] = 0.5 * x[i]! + 0.25 * (x[Math.max(0, i - 1)]! + x[Math.min(n - 1, i + 1)]!);
    let smoothSum = 0;
    for (let i = 0; i < n; i++) smoothSum += sm[i]!;
    let smoothEnergy = 0;
    for (let i = 0; i < n; i++) {
      const v = sm[i]! - smoothSum / n;
      this.smoothCentred[i] = v;
      smoothEnergy += v * v;
    }
    this.smoothEnergy = smoothEnergy / n;

    // The autocorrelation, each lag as a share of the whole.
    let energy = 0;
    for (let i = 0; i < n; i++) energy += c[i]! * c[i]!;
    energy /= n;
    const top = Math.min(2 * this.maxLag, n - 1);
    for (let lag = this.minLag; lag <= top; lag++) {
      let s = 0;
      for (let i = lag; i < n; i++) s += c[i]! * c[i - lag]!;
      acf[lag] = energy > 0 ? s / (n - lag) / energy : 0;
    }
    const score = (lag: number) => {
      const bpm = (60 * this.hopRate) / lag;
      const octaves = Math.log2(bpm / PRIOR_BPM) / PRIOR_OCTAVES;
      const twice = 2 * lag <= top ? acf[2 * lag]! : 0;
      return (acf[lag]! + 0.5 * twice) * Math.exp(-0.5 * octaves * octaves);
    };
    let best = this.minLag, bestScore = -Infinity;
    for (let lag = this.minLag; lag <= this.maxLag; lag++) {
      const s = score(lag);
      if (s > bestScore) { bestScore = s; best = lag; }
    }
    let lag = best;
    if (best > this.minLag && best < this.maxLag) {
      const a = score(best - 1), b = bestScore, d = score(best + 1);
      const denominator = a - 2 * b + d;
      if (denominator < 0) lag = best + (0.5 * (a - d)) / denominator;
    }

    // The beat's length refined by a comb: the length whose beats line up best with the onsets.
    let found = lag, foundScore = -Infinity;
    for (let p = lag - FINE_SPAN_HOPS; p <= lag + FINE_SPAN_HOPS + 1e-9; p += FINE_STEP_HOPS) {
      const s = this.bestPhase(p, n).score;
      if (s > foundScore) { foundScore = s; found = p; }
    }

    // Of the length found and its rivals, the one that fits best, refined again if it is a rival.
    let pick = found, pickFit = this.fit(found, n);
    for (const r of RIVALS) {
      const q = r * found;
      if (!this.inRange(q)) continue;
      const f = this.fit(q, n);
      if (f > pickFit) { pick = q; pickFit = f; }
    }
    if (pick !== found) {
      foundScore = -Infinity;
      for (let p = pick - FINE_SPAN_HOPS; p <= pick + FINE_SPAN_HOPS + 1e-9; p += FINE_STEP_HOPS) {
        const s = this.bestPhase(p, n).score;
        if (s > foundScore) { foundScore = s; found = p; }
      }
    }

    // Hysteresis: small changes blend in, a new tempo has to be heard three times.
    if (this.period === null) {
      this.period = found;
    } else if (Math.abs(found - this.period) / this.period <= BLEND_WITHIN) {
      this.period = (1 - BLEND_NEW) * this.period + BLEND_NEW * found;
      this.candidates.length = 0;
    } else {
      this.candidates.push(found);
      if (this.candidates.length > AGREE_COUNT) this.candidates.shift();
      if (this.candidates.length === AGREE_COUNT) {
        const avg = this.candidates.reduce((a, b) => a + b, 0) / AGREE_COUNT;
        if (this.candidates.every((p) => Math.abs(p - avg) / avg <= AGREE_WITHIN)) {
          this.period = avg;
          this.candidates.length = 0;
        }
      }
    }

    // Whole lags and the fine search can step just past 70 or 180 BPM; the engine would not take such a grid.
    const beat = Math.min(this.longestBeat, Math.max(this.shortestBeat, this.period * ONSET_HOP));
    this.period = beat / ONSET_HOP;

    // Strong when the beat stands out, and fits clearly better than each rival of its own length.
    let clear = true;
    const fitBeat = this.fit(this.period, n);
    for (const r of RIVALS) {
      const q = r * this.period;
      if (this.inRange(q) && this.fit(q, n) * (1 + RIVAL_MARGIN) > fitBeat) { clear = false; break; }
    }
    const strong = acf[best]! > CONFIDENT_SHARE && sum > SILENT_SUM && clear;
    this.strongInRow = strong ? this.strongInRow + 1 : 0;
    const phase = this.bestPhase(this.period, n).at;
    const startHop = this.lastHop - n + 1;
    this.current = {
      periodFrames: beat,
      anchorFrame: (startHop + phase) * ONSET_HOP + ONSET_HOP / 2 + LATENCY_FRAMES,
      confident: this.strongInRow >= CONFIDENT_COUNT,
    };
  }

  /** Whether a beat of `period` hops is one the tracker may report: 70 to 180 BPM. */
  private inRange(period: number): boolean {
    const frames = period * ONSET_HOP;
    return frames >= this.shortestBeat && frames <= this.longestBeat;
  }

  /**
   * How well a beat of `period` hops fits: the onset strength its comb meets per beat (at its best phase),
   * times one plus the smoothed strengths' autocorrelation at four of its beats, so that a beat whose bar
   * repeats fits better than a rival that lines up as well beat by beat.
   */
  private fit(period: number, n: number): number {
    const sm = this.smooth;
    let best = -Infinity;
    for (let b = n - 1; b > n - 1 - period; b -= PHASE_STEP_HOPS) {
      let s = 0, w = 0;
      for (let k = 0, pos = b; pos >= 0; k++, pos -= period) {
        const i = Math.floor(pos), f = pos - i;
        const v = i + 1 < n ? sm[i]! + f * (sm[i + 1]! - sm[i]!) : sm[i]!;
        s += v / (1 + k / 8);
        w += 1 / (1 + k / 8);
      }
      if (s / w > best) best = s / w;
    }
    return best * (1 + this.barCorrelation(4 * period, n));
  }

  /** The smoothed strengths' autocorrelation, as a share of their mean square, at a lag of `lag` hops (between whole hops). */
  private barCorrelation(lag: number, n: number): number {
    const i = Math.floor(lag), f = lag - i;
    if (i < 1 || i + 1 >= n - 1 || this.smoothEnergy <= 0) return 0;
    const c = this.smoothCentred;
    let a = 0, b = 0;
    for (let k = i; k < n; k++) a += c[k]! * c[k - i]!;
    for (let k = i + 1; k < n; k++) b += c[k]! * c[k - i - 1]!;
    a /= (n - i) * this.smoothEnergy;
    b /= (n - i - 1) * this.smoothEnergy;
    return a + f * (b - a);
  }

  /** The latest beat position (in hops from the window's start) whose comb, back through the window, meets the most onset strength. */
  private bestPhase(period: number, n: number): { at: number; score: number } {
    const sm = this.smooth;
    let at = n - 1, best = -Infinity;
    for (let b = n - 1; b > n - 1 - period; b -= PHASE_STEP_HOPS) {
      let s = 0;
      for (let k = 0, pos = b; pos >= 0; k++, pos -= period) {
        const i = Math.floor(pos), f = pos - i;
        const v = i + 1 < n ? sm[i]! + f * (sm[i + 1]! - sm[i]!) : sm[i]!;
        s += v / (1 + k / 8);
      }
      if (s > best) { best = s; at = b; }
    }
    return { at, score: best };
  }
}
