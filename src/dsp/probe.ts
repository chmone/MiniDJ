export interface ProbeResult {
  id: number;
  rmsDb: [number, number];
  toneDb: [number[], number[]];
}

const FLOOR_DB = -200;
const MIN_AMPLITUDE = 1e-10;

/** A running level measurement over a fixed number of frames: Goertzel per tone, plus RMS. */
export class Probe {
  private id = 0;
  private remaining = 0;
  private total = 0;
  private coeffs = new Float64Array(0);
  private s1 = [new Float64Array(0), new Float64Array(0)];
  private s2 = [new Float64Array(0), new Float64Array(0)];
  private squares = new Float64Array(2);

  start(id: number, freqs: number[], frames: number, sampleRate: number): void {
    this.id = id;
    this.total = frames;
    this.remaining = frames;
    this.coeffs = Float64Array.from(freqs, (hz) => 2 * Math.cos((2 * Math.PI * hz) / sampleRate));
    this.s1 = [new Float64Array(freqs.length), new Float64Array(freqs.length)];
    this.s2 = [new Float64Array(freqs.length), new Float64Array(freqs.length)];
    this.squares = new Float64Array(2);
  }

  feed(l: Float32Array, r: Float32Array, frames: number): ProbeResult | null {
    if (this.remaining <= 0) return null;
    const n = Math.min(frames, this.remaining);
    const { coeffs, squares } = this;
    const tones = coeffs.length;
    for (let ch = 0; ch < 2; ch++) {
      const x = ch === 0 ? l : r;
      const s1 = this.s1[ch]!;
      const s2 = this.s2[ch]!;
      let sq = 0;
      for (let i = 0; i < n; i++) sq += x[i]! * x[i]!;
      squares[ch]! += sq;
      for (let k = 0; k < tones; k++) {
        const c = coeffs[k]!;
        let a = s1[k]!;
        let b = s2[k]!;
        for (let i = 0; i < n; i++) {
          const s0 = x[i]! + c * a - b;
          b = a;
          a = s0;
        }
        s1[k] = a;
        s2[k] = b;
      }
    }
    this.remaining -= n;
    return this.remaining === 0 ? this.finish() : null;
  }

  private finish(): ProbeResult {
    const total = this.total;
    const level = (amp: number) => {
      if (!(amp > MIN_AMPLITUDE)) return FLOOR_DB;
      const db = 20 * Math.log10(amp);
      return Number.isFinite(db) ? Math.max(FLOOR_DB, db) : FLOOR_DB;
    };
    const tone = (ch: number) =>
      Array.from(this.coeffs, (c, k) => {
        const a = this.s1[ch]![k]!;
        const b = this.s2[ch]![k]!;
        const power = a * a + b * b - c * a * b;
        return level((2 * Math.sqrt(Math.max(0, power))) / total);
      });
    const rms = (ch: number) => level(Math.sqrt(this.squares[ch]! / total));
    return { id: this.id, rmsDb: [rms(0), rms(1)], toneDb: [tone(0), tone(1)] };
  }
}
