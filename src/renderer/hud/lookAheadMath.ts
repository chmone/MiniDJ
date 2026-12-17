import type { BeatGrid } from '../../dsp/beatGrid';
import { BEATS_PER_BAR, COLUMN_SECONDS, HUD_COLUMN_SECONDS, type ColumnBatch, type LookAheadBars, type LookAheadState } from '../../shared/lookAhead';

/** How much of the strip lies before "now", as a share of the length. */
export const PAST_SHARE = 0.45;
/** What has been heard is drawn this faint. */
export const PAST_ALPHA = 0.3;
/** The strip's opacity during a loop, roll or brake. */
export const DIM_OPACITY = 0.45;
/** "Now" never runs on further than this past the last report, in ms. */
export const MAX_ADVANCE_MS = 250;
/** Where the strip sits in the HUD, in px. */
export const STRIP = {
  large: { captionY: 48, labelX: 20, behindRight: 345, bezelTop: 56, bezelSide: 12, canvasHeight: 38 },
  compact: { bezelTop: 31, bezelSide: 11, canvasHeight: 18 },
} as const;

export function lookAheadCaption(bars: LookAheadBars): string {
  return `LOOK-AHEAD · ${bars} ${bars === 1 ? 'BAR' : 'BARS'}`;
}

/** The time the deck is behind, as '−3.9 s' (U+2212). */
export function behindText(ms: number): string {
  return `−${(ms / 1000).toFixed(1)} s`;
}

export function stripRange(now: number, lengthFrames: number): { from: number; to: number } {
  return { from: now - PAST_SHARE * lengthFrames, to: now + lengthFrames };
}

export function nowX(width: number): number {
  return Math.round((width * PAST_SHARE) / (1 + PAST_SHARE));
}

/** The frames pixel column `x` covers, from (inclusive) to (exclusive). */
export function pixelFrames(x: number, width: number, range: { from: number; to: number }): [number, number] {
  const span = range.to - range.from;
  return [range.from + (x * span) / width, range.from + ((x + 1) * span) / width];
}

/** Beat marks in [from, to) from the grid; every fourth beat from the anchor is a bar. None without a confident grid. */
export function beatMarks(grid: BeatGrid | null, from: number, to: number): { frame: number; bar: boolean }[] {
  const out: { frame: number; bar: boolean }[] = [];
  if (!grid || !grid.confident || !(grid.periodFrames > 0)) return out;
  const p = grid.periodFrames;
  for (let k = Math.ceil((from - grid.anchorFrame) / p); grid.anchorFrame + k * p < to; k++) {
    out.push({ frame: grid.anchorFrame + k * p, bar: (((k % BEATS_PER_BAR) + BEATS_PER_BAR) % BEATS_PER_BAR) === 0 });
  }
  return out;
}

/** The share of the strip's half height each band's ring can take at full level: bass, mids, highs (together the whole). */
export const BAND_SHARES = [0.45, 0.35, 0.2] as const;

/**
 * Half heights of the three nested bars, stacked from the centre out: highs innermost, then mids, then bass
 * outermost, each ring as thick as its own band is loud. So the red edge is the bass alone: a column without
 * bass has none, and a column with only highs is ivory only.
 */
export function bandHeights(bands: ArrayLike<number>, unit: number): { hot: number; amber: number; ivory: number } {
  const lo = (bands[0] ?? 0) / 255, mi = (bands[1] ?? 0) / 255, hi = (bands[2] ?? 0) / 255;
  const ivory = hi * BAND_SHARES[2] * unit;
  const amber = ivory + mi * BAND_SHARES[1] * unit;
  return { hot: amber + lo * BAND_SHARES[0] * unit, amber, ivory };
}

/** The tape frame "now" marks at wall time `nowMs`. */
export function stripNow(s: Pick<LookAheadState, 'heardFrame' | 'heardMoves' | 'at' | 'sampleRate'>, nowMs: number): number {
  if (!s.heardMoves) return s.heardFrame;
  const ms = Math.min(Math.max(nowMs - s.at, 0), MAX_ADVANCE_MS);
  return s.heardFrame + (ms * s.sampleRate) / 1000;
}

/** Keeps the previous "now" when the new one is only a little behind it, so the strip does not jitter backwards. */
export function steadyNow(prev: number | null, next: number, sampleRate: number): number {
  return prev !== null && next < prev && prev - next < 0.1 * sampleRate ? prev : next;
}

export function stripDimmed(mode: string | undefined): boolean {
  return mode === 'loop' || mode === 'roll' || mode === 'brake' || mode === 'stopped';
}

/** The HUD's recent columns: a ring of 3-byte columns. Column i covers frames [i × columnFrames, (i + 1) × columnFrames). */
export class ColumnStore {
  private readonly data: Uint8Array;
  private cf = 0;
  private end = 0; // one past the newest held column
  private begin = 0; // the oldest held column
  constructor(private readonly capacity = Math.round(HUD_COLUMN_SECONDS / COLUMN_SECONDS)) {
    this.data = new Uint8Array(capacity * 3);
  }

  add(b: ColumnBatch): void {
    const n = Math.floor(b.bands.length / 3);
    if (n === 0 || b.columnFrames < 1) return;
    const start = Math.floor(b.first / b.columnFrames);
    if (b.columnFrames !== this.cf || start < this.end || this.end === this.begin) {
      this.cf = b.columnFrames; this.begin = this.end = start;
    }
    // A forward gap reads as silence.
    for (let c = Math.max(this.end, start - this.capacity); c < start; c++) this.data.fill(0, (c % this.capacity) * 3, (c % this.capacity) * 3 + 3);
    for (let i = Math.max(0, n - this.capacity); i < n; i++) {
      const o = ((start + i) % this.capacity) * 3;
      this.data[o] = b.bands[i * 3]!; this.data[o + 1] = b.bands[i * 3 + 1]!; this.data[o + 2] = b.bands[i * 3 + 2]!;
    }
    this.end = start + n;
    this.begin = Math.max(this.begin, this.end - this.capacity);
  }

  /** The loudest of each band over the held columns that overlap [from, to), into out[0..2]; false when none is held. */
  peak(from: number, to: number, out: Uint8Array): boolean {
    if (this.end === this.begin) return false;
    const a = Math.max(Math.floor(from / this.cf), this.begin);
    const z = Math.min(Math.ceil(to / this.cf), this.end);
    if (a >= z) return false;
    let lo = 0, mi = 0, hi = 0;
    for (let c = a; c < z; c++) {
      const o = (c % this.capacity) * 3;
      if (this.data[o]! > lo) lo = this.data[o]!;
      if (this.data[o + 1]! > mi) mi = this.data[o + 1]!;
      if (this.data[o + 2]! > hi) hi = this.data[o + 2]!;
    }
    out[0] = lo; out[1] = mi; out[2] = hi;
    return true;
  }
}
