/** What `minidj-helper test gaps` prints: window `i` covers [startedAtMs + i*windowMs, startedAtMs + (i+1)*windowMs). */
export interface GapRecording { startedAtMs: number; windowMs: number; toneDb: number[] }

/**
 * The longest run of consecutive windows, starting at or after `fromMs`, in which the tone is not heard
 * (its level at or below `heardDb`, -45 by default; a level that is not a number is not heard). The first of
 * equally long runs wins. `startMs` is the run's first window's start in ms since 1970; `heardAgain` says
 * whether a heard window follows the run. Null when the tone is heard in every window from `fromMs` on.
 */
export function longestSilence(r: GapRecording, o: { fromMs: number; heardDb?: number }): { startMs: number; lengthMs: number; heardAgain: boolean } | null {
  const heardDb = o.heardDb ?? -45;
  let best: { startMs: number; windows: number; heardAgain: boolean } | null = null;
  let run: { startMs: number; windows: number } | null = null;
  const close = (heardAgain: boolean) => {
    if (run && (!best || run.windows > best.windows)) best = { ...run, heardAgain };
    run = null;
  };
  r.toneDb.forEach((level, i) => {
    const startMs = r.startedAtMs + i * r.windowMs;
    if (startMs < o.fromMs) return;
    if (typeof level === 'number' && level > heardDb) close(true);
    else if (run) run.windows++;
    else run = { startMs, windows: 1 };
  });
  close(false);
  const b = best as { startMs: number; windows: number; heardAgain: boolean } | null;
  return b ? { startMs: b.startMs, lengthMs: b.windows * r.windowMs, heardAgain: b.heardAgain } : null;
}

/**
 * The start (ms since 1970) of the first window starting at or after `fromMs` whose level is above `heardDb`
 * (-45 by default; a level that is not a number is not heard). Null when there is none.
 */
export function firstHeard(r: GapRecording, o: { fromMs: number; heardDb?: number }): number | null {
  const heardDb = o.heardDb ?? -45;
  for (let i = 0; i < r.toneDb.length; i++) {
    const startMs = r.startedAtMs + i * r.windowMs;
    const level = r.toneDb[i];
    if (startMs >= o.fromMs && typeof level === 'number' && level > heardDb) return startMs;
  }
  return null;
}

/**
 * The loudest level among the windows that start in [fromMs, toMs) (a level that is not a number counts as
 * -Infinity), and how many windows start there. `{ db: -Infinity, windows: 0 }` when none do.
 */
export function loudestBetween(r: GapRecording, fromMs: number, toMs: number): { db: number; windows: number } {
  let db = -Infinity;
  let windows = 0;
  r.toneDb.forEach((level, i) => {
    const startMs = r.startedAtMs + i * r.windowMs;
    if (startMs < fromMs || startMs >= toMs) return;
    windows++;
    if (typeof level === 'number' && level > db) db = level;
  });
  return { db, windows };
}

/**
 * The quietest level among the windows that start in [fromMs, toMs), leaving out the `ignore` quietest of them
 * (a level that is not a number counts as -Infinity), and how many windows start there. So a level above -45
 * with `ignore` 1 means the tone was heard in every window there but one. `{ db: Infinity }` when no window
 * is left.
 */
export function quietestBetween(r: GapRecording, fromMs: number, toMs: number, ignore = 0): { db: number; windows: number } {
  const levels: number[] = [];
  r.toneDb.forEach((level, i) => {
    const startMs = r.startedAtMs + i * r.windowMs;
    if (startMs < fromMs || startMs >= toMs) return;
    levels.push(typeof level === 'number' && !Number.isNaN(level) ? level : -Infinity);
  });
  levels.sort((a, b) => a - b);
  return { db: levels[ignore] ?? Infinity, windows: levels.length };
}
