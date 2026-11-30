/** A ring of the most recent input, addressed by absolute frame position (frame 0 is the first frame ever written). */
export class Tape {
  readonly capacity: number;
  /** Absolute frame position after the last write. */
  written = 0;
  private readonly planes: [Float32Array, Float32Array];

  constructor(o: { seconds: number; sampleRate: number }) {
    this.capacity = Math.round(o.seconds * o.sampleRate);
    this.planes = [new Float32Array(this.capacity), new Float32Array(this.capacity)];
  }

  write(l: Float32Array, r: Float32Array, frames: number): void {
    const cap = this.capacity;
    // Only the last `capacity` frames of an oversized write can survive.
    const skip = frames > cap ? frames - cap : 0;
    let idx = (this.written + skip) % cap;
    for (let i = skip; i < frames; i++) {
      this.planes[0][idx] = l[i]!;
      this.planes[1][idx] = r[i]!;
      if (++idx === cap) idx = 0;
    }
    this.written += frames;
  }

  has(frame: number, frames = 1): boolean {
    return frame >= Math.max(0, this.written - this.capacity) && frame + frames <= this.written;
  }

  read(frame: number, l: Float32Array, r: Float32Array, frames: number, offset = 0): void {
    const cap = this.capacity;
    const lo = Math.max(0, this.written - cap);
    for (let i = 0; i < frames; i++) {
      const f = frame + i;
      if (f >= lo && f < this.written) {
        const idx = f % cap;
        l[offset + i] = this.planes[0][idx]!;
        r[offset + i] = this.planes[1][idx]!;
      } else {
        l[offset + i] = 0;
        r[offset + i] = 0;
      }
    }
  }

  /** 4-point cubic Hermite at a fractional position; 0 where any needed frame is not held. */
  sample(channel: 0 | 1, position: number): number {
    const i = Math.floor(position);
    if (!this.has(i - 1, 4)) return 0;
    const t = position - i;
    const p = this.planes[channel];
    const cap = this.capacity;
    const y0 = p[(i - 1) % cap]!, y1 = p[i % cap]!, y2 = p[(i + 1) % cap]!, y3 = p[(i + 2) % cap]!;
    const c1 = 0.5 * (y2 - y0);
    const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
    return ((c3 * t + c2) * t + c1) * t + y1;
  }
}
