// Cuts the encoder's MP3 byte stream into segments of SEGMENT_FRAMES whole frames. Plain TypeScript, used by
// the engine's stream worker and by the tests' fixtures.
import type { StreamKbps } from '../shared/stream';
import { frameBytes, isFrameHeader, SEGMENT_FRAMES, segmentBytes } from './segment';

export class SegmentCutter {
  private readonly frameSize: number;
  private readonly segmentSize: number;
  /** Bytes after the last whole frame: the start of the next one. */
  private pending = new Uint8Array(0);
  /** The segment being built, and how much of it is filled with whole frames. */
  private segment: Uint8Array;
  private filled = 0;
  private skippedBytes = 0;

  constructor(private readonly kbps: StreamKbps) {
    this.frameSize = frameBytes(kbps);
    this.segmentSize = segmentBytes(kbps);
    this.segment = new Uint8Array(this.segmentSize);
  }

  /** Bytes skipped to find a frame header (stays 0 with LAME). */
  get skipped(): number {
    return this.skippedBytes;
  }

  /** Adds encoder output; returns every segment completed by it, each exactly segmentBytes(kbps) bytes in a buffer of its own. */
  push(bytes: Uint8Array): Uint8Array[] {
    const buf = new Uint8Array(this.pending.length + bytes.length);
    buf.set(this.pending, 0);
    buf.set(bytes, this.pending.length);
    const out: Uint8Array[] = [];
    let o = 0;
    while (buf.length - o >= 4) {
      if (!isFrameHeader(buf, o, this.kbps)) {
        o++;
        this.skippedBytes++;
        continue;
      }
      if (buf.length - o < this.frameSize) break;
      this.segment.set(buf.subarray(o, o + this.frameSize), this.filled);
      this.filled += this.frameSize;
      o += this.frameSize;
      if (this.filled === SEGMENT_FRAMES * this.frameSize) {
        out.push(this.segment);
        this.segment = new Uint8Array(this.segmentSize);
        this.filled = 0;
      }
    }
    this.pending = buf.slice(o);
    return out;
  }

  /** Forgets the whole frames gathered since the last segment; a partial frame is kept, as the encoder's stream goes on. */
  dropPartialSegment(): void {
    this.filled = 0;
  }
}
