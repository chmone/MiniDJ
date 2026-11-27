/**
 * Single-writer, single-reader, lock-free stereo ring over SharedArrayBuffer.
 *
 * `header` holds two unsigned 32-bit counters, frames written and frames read, which wrap freely.
 * Only the writer stores the first and only the reader stores the second. `data` holds two planes
 * of `capacity` floats: left, then right. Each side keeps its own index into the planes, so the
 * counters may wrap past 2^32 whatever the capacity.
 */
export interface RingHandles { header: SharedArrayBuffer; data: SharedArrayBuffer; capacity: number }

const WRITTEN = 0;
const READ = 1;

export function createRing(capacityFrames: number): RingHandles {
  const capacity = Math.floor(capacityFrames);
  if (!(capacity > 0)) throw new RangeError('ring capacity must be at least one frame');
  return {
    header: new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT),
    data: new SharedArrayBuffer(2 * capacity * Float32Array.BYTES_PER_ELEMENT),
    capacity,
  };
}

export class RingWriter {
  private readonly header: Int32Array;
  private readonly data: Float32Array;
  private readonly capacity: number;
  private index: number;

  constructor(h: RingHandles) {
    this.header = new Int32Array(h.header);
    this.data = new Float32Array(h.data);
    this.capacity = h.capacity;
    this.index = (Atomics.load(this.header, WRITTEN) >>> 0) % this.capacity;
  }

  /** Writes as many frames as fit and returns that number; never overwrites unread frames. */
  write(l: Float32Array, r: Float32Array, frames: number): number {
    const { header, data, capacity } = this;
    const written = Atomics.load(header, WRITTEN) >>> 0;
    const used = (written - (Atomics.load(header, READ) >>> 0)) >>> 0;
    const n = Math.max(0, Math.min(Math.floor(frames), capacity - used));
    let idx = this.index;
    for (let i = 0; i < n; i++) {
      data[idx] = l[i]!;
      data[capacity + idx] = r[i]!;
      if (++idx === capacity) idx = 0;
    }
    this.index = idx;
    Atomics.store(header, WRITTEN, (written + n) | 0);
    return n;
  }
}

export class RingReader {
  private readonly header: Int32Array;
  private readonly data: Float32Array;
  private readonly capacity: number;
  private index: number;

  constructor(h: RingHandles) {
    this.header = new Int32Array(h.header);
    this.data = new Float32Array(h.data);
    this.capacity = h.capacity;
    this.index = (Atomics.load(this.header, READ) >>> 0) % this.capacity;
  }

  available(): number {
    return ((Atomics.load(this.header, WRITTEN) >>> 0) - (Atomics.load(this.header, READ) >>> 0)) >>> 0;
  }

  /** Reads up to `frames` frames into the start of l and r and returns how many were read. */
  read(l: Float32Array, r: Float32Array, frames: number): number {
    const { data, capacity } = this;
    const n = Math.max(0, Math.min(Math.floor(frames), this.available()));
    let idx = this.index;
    for (let i = 0; i < n; i++) {
      l[i] = data[idx]!;
      r[i] = data[capacity + idx]!;
      if (++idx === capacity) idx = 0;
    }
    this.advance(n, idx);
    return n;
  }

  /** Discards up to `frames` frames. */
  skip(frames: number): void {
    const n = Math.max(0, Math.min(Math.floor(frames), this.available()));
    this.advance(n, (this.index + n) % this.capacity);
  }

  private advance(n: number, idx: number): void {
    this.index = idx;
    const read = Atomics.load(this.header, READ) >>> 0;
    Atomics.store(this.header, READ, (read + n) | 0);
  }
}
