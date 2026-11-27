export const LIMITER_CEILING = 0.8913;
export const LIMITER_LOOKAHEAD_FRAMES = 240;
const RELEASE_SECONDS = 0.08;

/**
 * Look-ahead peak limiter. Both channels share one gain. The audio is delayed by
 * LIMITER_LOOKAHEAD_FRAMES; the gain applied to a frame is never above what that frame needs.
 */
export class Limiter {
  private readonly lookahead = LIMITER_LOOKAHEAD_FRAMES;
  private readonly releaseCoef: number;
  // Delayed audio, one ring per channel.
  private readonly delayL = new Float32Array(LIMITER_LOOKAHEAD_FRAMES);
  private readonly delayR = new Float32Array(LIMITER_LOOKAHEAD_FRAMES);
  private delayPos = 0;
  // Monotonic queue for the sliding minimum over lookahead + 1 frames.
  private readonly qCap = LIMITER_LOOKAHEAD_FRAMES + 2;
  private readonly qVal = new Float64Array(LIMITER_LOOKAHEAD_FRAMES + 2);
  private readonly qIdx = new Float64Array(LIMITER_LOOKAHEAD_FRAMES + 2);
  private qHead = 0;
  private qSize = 0;
  private frameCount = 0;
  // Released gain and its moving average.
  private gain = 1;
  private readonly avgRing = new Float64Array(LIMITER_LOOKAHEAD_FRAMES).fill(1);
  private avgPos = 0;

  constructor(sampleRate: number) {
    this.releaseCoef = 1 - Math.exp(-1 / (RELEASE_SECONDS * sampleRate));
  }

  process(l: Float32Array, r: Float32Array, frames: number): void {
    const { lookahead, qCap, qVal, qIdx, avgRing, delayL, delayR, releaseCoef } = this;
    // Recompute the running sum from the stored values so rounding never accumulates.
    let sum = 0;
    for (let i = 0; i < lookahead; i++) sum += avgRing[i]!;
    let qHead = this.qHead;
    let qSize = this.qSize;
    let gain = this.gain;
    let avgPos = this.avgPos;
    let delayPos = this.delayPos;
    let count = this.frameCount;
    for (let n = 0; n < frames; n++) {
      // A non-finite sample counts as silence so it can never poison the gain or the delay line.
      const rawL = l[n]!;
      const rawR = r[n]!;
      const inL = Number.isFinite(rawL) ? rawL : 0;
      const inR = Number.isFinite(rawR) ? rawR : 0;
      const level = Math.max(Math.abs(inL), Math.abs(inR));
      const need = level > LIMITER_CEILING ? LIMITER_CEILING / level : 1;

      // Sliding minimum over the last lookahead + 1 frames.
      while (qSize > 0) {
        const tail = (qHead + qSize - 1) % qCap;
        if (qVal[tail]! < need) break;
        qSize--;
      }
      const slot = (qHead + qSize) % qCap;
      qVal[slot] = need;
      qIdx[slot] = count;
      qSize++;
      if (qIdx[qHead]! <= count - lookahead - 1) {
        qHead = (qHead + 1) % qCap;
        qSize--;
      }
      const windowMin = qVal[qHead]!;
      count++;

      // Instant attack, exponential release.
      gain += (1 - gain) * releaseCoef;
      if (gain > windowMin) gain = windowMin;

      // Moving average over lookahead frames.
      sum += gain - avgRing[avgPos]!;
      avgRing[avgPos] = gain;
      avgPos = avgPos + 1 === lookahead ? 0 : avgPos + 1;
      let avg = sum / lookahead;
      if (avg > 1 - 1e-12) avg = 1;

      // Delayed audio times the smoothed gain.
      const outL = delayL[delayPos]!;
      const outR = delayR[delayPos]!;
      delayL[delayPos] = inL;
      delayR[delayPos] = inR;
      delayPos = delayPos + 1 === lookahead ? 0 : delayPos + 1;
      l[n] = outL * avg;
      r[n] = outR * avg;
    }
    this.qHead = qHead;
    this.qSize = qSize;
    this.gain = gain;
    this.avgPos = avgPos;
    this.delayPos = delayPos;
    this.frameCount = count;
  }
}
