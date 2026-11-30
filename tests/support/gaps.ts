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
