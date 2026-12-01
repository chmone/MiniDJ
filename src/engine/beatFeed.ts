import { HOP_NUMBER_SPAN } from '../dsp/beat/onset';
import { BeatTracker } from '../dsp/beat/tracker';
import type { BeatGrid } from '../dsp/beatGrid';
import { RingReader, type RingHandles } from '../shared/ring';

/** Frames read from the onset ring at a time. */
const CHUNK = 512;

function sameGrid(a: BeatGrid | null, b: BeatGrid | null): boolean {
  if (a === null || b === null) return a === b;
  return a.periodFrames === b.periodFrames && a.anchorFrame === b.anchorFrame && a.confident === b.confident;
}

/**
 * The beat worker's work, without the worker: reads the onset ring the engine core writes (one frame a hop:
 * the strength, then the hop number modulo HOP_NUMBER_SPAN), counts the hop numbers on past their wrap,
 * feeds a BeatTracker, and says when its grid changed.
 */
export class BeatFeed {
  private readonly reader: RingReader;
  private readonly tracker: BeatTracker;
  private readonly l = new Float32Array(CHUNK);
  private readonly r = new Float32Array(CHUNK);
  /** The last full hop number, or -1 before the first. */
  private last = -1;
  private told: BeatGrid | null = null;

  constructor(o: { ring: RingHandles; sampleRate: number }) {
    this.reader = new RingReader(o.ring);
    this.tracker = new BeatTracker({ sampleRate: o.sampleRate });
  }

  /** Reads everything new; the tracker's grid when it differs from the last one told (null at first), else undefined. */
  poll(): BeatGrid | null | undefined {
    for (;;) {
      const n = this.reader.read(this.l, this.r, CHUNK);
      for (let i = 0; i < n; i++) {
        const h = this.r[i]!;
        const full = this.last < 0 ? h : this.last + ((((h - (this.last % HOP_NUMBER_SPAN)) % HOP_NUMBER_SPAN) + HOP_NUMBER_SPAN) % HOP_NUMBER_SPAN);
        this.tracker.push(full, this.l[i]!);
        this.last = full;
      }
      if (n < CHUNK) break;
    }
    const grid = this.tracker.grid();
    if (sameGrid(grid, this.told)) return undefined;
    this.told = grid === null ? null : { ...grid };
    return this.told;
  }
}
