import type { BeatGrid } from '../dsp/beatGrid';

export const LOOK_AHEAD_BARS = [1, 2, 4] as const;
export type LookAheadBars = (typeof LOOK_AHEAD_BARS)[number];
export const DEFAULT_LOOK_AHEAD_BARS: LookAheadBars = 2;
export const isLookAheadBars = (v: unknown): v is LookAheadBars => LOOK_AHEAD_BARS.includes(v as LookAheadBars);
export const BEATS_PER_BAR = 4;
/** How far the HUD window grows upward while look-ahead is on, in px. */
export const LOOK_AHEAD_GROWTH_PX = { large: 72, compact: 30 } as const;
export const COLUMN_SECONDS = 0.01;
/** The most columns one batch holds (30 s); a longer batch keeps its newest columns. */
export const MAX_BATCH_COLUMNS = 3000;
/** The HUD keeps this many seconds of columns (9000 columns). */
export const HUD_COLUMN_SECONDS = 90;

/** Columns one after another: column i starts at frame `first + i * columnFrames`; `bands` is bass, mids, highs per column, each 0..255. */
export interface ColumnBatch { first: number; columnFrames: number; bands: number[] }
/** The deck's look-ahead: `bars` 0 and `frames` 0 while off. `heardFrame`: the tape frame the strip's "now" marks. `heardMoves`: whether it advances with time. */
export interface DeckLookAhead { bars: 0 | LookAheadBars; frames: number; heardFrame: number; heardMoves: boolean }
export interface CoreLookAhead extends DeckLookAhead { grid: BeatGrid | null; sampleRate: number }
/** `at`: Date.now() when the engine host received the core's report. */
export interface LookAheadState extends CoreLookAhead { at: number }

/** A checked copy of a column batch, or null when it is not a well-formed one. */
export function parseColumnBatch(v: unknown): ColumnBatch | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const { first, columnFrames, bands } = o;
  if (!Number.isInteger(first) || (first as number) < 0) return null;
  if (!Number.isInteger(columnFrames) || (columnFrames as number) < 1 || (columnFrames as number) > 48000) return null;
  if (!Array.isArray(bands) || bands.length < 3 || bands.length > 3 * MAX_BATCH_COLUMNS || bands.length % 3 !== 0) return null;
  for (const b of bands) if (!Number.isInteger(b) || (b as number) < 0 || (b as number) > 255) return null;
  return { first: first as number, columnFrames: columnFrames as number, bands: [...(bands as number[])] };
}

/** `b` joined onto `a` when it follows on exactly (same column length, next frame); otherwise `b` alone. Keeps the newest `MAX_BATCH_COLUMNS`. */
export function appendColumns(a: ColumnBatch | null, b: ColumnBatch | null): ColumnBatch | null {
  if (b === null) return a;
  if (a === null || b.columnFrames !== a.columnFrames || b.first !== a.first + (a.bands.length / 3) * a.columnFrames) return b;
  const bands = a.bands.concat(b.bands);
  const extra = bands.length / 3 - MAX_BATCH_COLUMNS;
  if (extra <= 0) return { first: a.first, columnFrames: a.columnFrames, bands };
  return { first: a.first + extra * a.columnFrames, columnFrames: a.columnFrames, bands: bands.slice(extra * 3) };
}

export function lookAheadOn(engine: { lookAhead?: { bars: number } } | null | undefined): boolean {
  return (engine?.lookAhead?.bars ?? 0) > 0;
}
