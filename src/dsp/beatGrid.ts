export interface BeatGrid { periodFrames: number; anchorFrame: number; confident: boolean }

/** One "beat" when there is no confident tempo. */
export const FALLBACK_BEAT_SECONDS = 0.5;

export function beatFrames(grid: BeatGrid | null, beats: number, sampleRate: number): number {
  return (grid && grid.confident ? grid.periodFrames : FALLBACK_BEAT_SECONDS * sampleRate) * beats;
}

/** The grid point anchor + k * spacing nearest to `frame`; a tie goes to the later point. */
export function nearestPoint(grid: BeatGrid, frame: number, spacingFrames: number): number {
  return grid.anchorFrame + Math.floor((frame - grid.anchorFrame) / spacingFrames + 0.5 + 1e-9) * spacingFrames;
}

/** The first grid point at or after `frame`. */
export function nextPoint(grid: BeatGrid, frame: number, spacingFrames: number): number {
  return grid.anchorFrame + Math.ceil((frame - grid.anchorFrame) / spacingFrames - 1e-9) * spacingFrames;
}

export function bpmOf(grid: BeatGrid, sampleRate: number): number {
  return (60 * sampleRate) / grid.periodFrames;
}
