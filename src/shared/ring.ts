/**
 * Single-writer, single-reader, lock-free stereo ring over SharedArrayBuffer.
 *
 * `header` holds two counters, frames written and frames read. They count modulo a span that is
 * the largest multiple of `capacity` fitting in 31 bits, so a frame's place in the planes is always
 * `counter % capacity`, however long the ring has run and whenever a side is constructed. Only the
 * writer stores the first counter and only the reader the second, each after copying its frames.
 * `data` holds two planes of `capacity` floats: left, then right.
 */
export interface RingHandles { header: SharedArrayBuffer; data: SharedArrayBuffer; capacity: number }

/** Whether `v`, as it arrived in a message, is a ring's handles: two shared buffers and a finite capacity. */
export function isRing(v: unknown): v is RingHandles {
  const r = v as RingHandles | null;
  return !!r && r.header instanceof SharedArrayBuffer && r.data instanceof SharedArrayBuffer && Number.isFinite(r.capacity);
}

const WRITTEN = 0;
const READ = 1;
const MAX_CAPACITY = 2 ** 30; // keeps the span at least twice the capacity, so full and empty differ

function spanOf(capacity: number): number {
  return capacity * Math.floor(2 ** 31 / capacity);
}

export function createRing(capacityFrames: number): RingHandles {
  const capacity = Math.floor(capacityFrames);
  if (!(capacity > 0 && capacity <= MAX_CAPACITY)) throw new RangeError(`ring capacity must be 1 to ${MAX_CAPACITY} frames`);
  return {
    header: new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT),
    data: new SharedArrayBuffer(2 * capacity * Float32Array.BYTES_PER_ELEMENT),
    capacity,
  };
}

class RingSide {
  protected readonly header: Int32Array;
  protected readonly data: Float32Array;
  protected readonly capacity: number;
  protected readonly span: number;

  constructor(h: RingHandles) {
    this.header = new Int32Array(h.header);
    this.data = new Float32Array(h.data);
    this.capacity = h.capacity;
    this.span = spanOf(h.capacity);
  }

  protected used(written: number, read: number): number {
    const d = written - read;
    return d < 0 ? d + this.span : d;
  }
}

export class RingWriter extends RingSide {
  /** Writes as many frames as fit and returns that number; never overwrites unread frames. */
  write(l: Float32Array, r: Float32Array, frames: number): number {
    const { header, data, capacity } = this;
    const written = Atomics.load(header, WRITTEN);
    const n = Math.max(0, Math.min(Math.floor(frames), capacity - this.used(written, Atomics.load(header, READ))));
    let idx = written % capacity;
    for (let i = 0; i < n; i++) {
      data[idx] = l[i]!;
      data[capacity + idx] = r[i]!;
      if (++idx === capacity) idx = 0;
    }
    Atomics.store(header, WRITTEN, (written + n) % this.span);
    return n;
  }
}

export class RingReader extends RingSide {
  available(): number {
    return this.used(Atomics.load(this.header, WRITTEN), Atomics.load(this.header, READ));
  }

  /** Reads up to `frames` frames into the start of l and r and returns how many were read. */
  read(l: Float32Array, r: Float32Array, frames: number): number {
    const { header, data, capacity } = this;
    const read = Atomics.load(header, READ);
    const n = Math.max(0, Math.min(Math.floor(frames), this.used(Atomics.load(header, WRITTEN), read)));
    let idx = read % capacity;
    for (let i = 0; i < n; i++) {
      l[i] = data[idx]!;
      r[i] = data[capacity + idx]!;
      if (++idx === capacity) idx = 0;
    }
    Atomics.store(header, READ, (read + n) % this.span);
    return n;
  }

  /** Discards up to `frames` frames. */
  skip(frames: number): void {
    const read = Atomics.load(this.header, READ);
    const n = Math.max(0, Math.min(Math.floor(frames), this.available()));
    Atomics.store(this.header, READ, (read + n) % this.span);
  }
}
