import { RingReader, type RingHandles } from '../shared/ring';

export const RECORD_CHUNK_FRAMES = 4800; // 100 ms at 48 kHz
export const RECORD_RING_SECONDS = 4;

/** Float planes to little-endian 16-bit stereo with TPDF dither of one step either side. */
export function toPcm16(l: Float32Array, r: Float32Array, frames: number, out: Uint8Array, random: () => number = Math.random): void {
  const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const q = (x: number) => Math.max(-32768, Math.min(32767, Math.round(x * 32767 + random() + random() - 1)));
  for (let i = 0; i < frames; i++) {
    v.setInt16(i * 4, q(l[i]!), true);
    v.setInt16(i * 4 + 2, q(r[i]!), true);
  }
}

export class RecordDrain {
  private readonly reader: RingReader;
  private readonly chunkFrames: number;
  private readonly random: () => number;
  private readonly l: Float32Array;
  private readonly r: Float32Array;

  constructor(ring: RingHandles, o: { chunkFrames?: number; random?: () => number } = {}) {
    this.reader = new RingReader(ring);
    this.chunkFrames = o.chunkFrames ?? RECORD_CHUNK_FRAMES;
    this.random = o.random ?? Math.random;
    this.l = new Float32Array(this.chunkFrames);
    this.r = new Float32Array(this.chunkFrames);
  }

  /** Every whole chunk waiting in the ring, each a fresh array. */
  drain(): Uint8Array[] {
    const chunks: Uint8Array[] = [];
    while (this.reader.available() >= this.chunkFrames) chunks.push(this.take(this.chunkFrames));
    return chunks;
  }

  /** drain(), then one shorter chunk with what is left, if any. */
  rest(): Uint8Array[] {
    const chunks = this.drain();
    const left = this.reader.available();
    if (left > 0) chunks.push(this.take(left));
    return chunks;
  }

  private take(frames: number): Uint8Array {
    const n = this.reader.read(this.l, this.r, frames);
    const out = new Uint8Array(n * 4);
    toPcm16(this.l, this.r, n, out, this.random);
    return out;
  }
}
