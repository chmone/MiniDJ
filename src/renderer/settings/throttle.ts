/** While a slider moves, it sends at most one value this often. */
export const SLIDER_SEND_MS = 150;

export type ThrottledFn<T> = ((v: T) => void) & { flush(): void; cancel(): void };

/**
 * Calls `fn` at once when it has not run for `ms`, else once `ms` after its last run with the latest
 * value passed meanwhile, so a burst always ends on its last value. `flush` runs a waiting value now
 * (and counts as a run); `cancel` drops it. Only timers are used, so a page's clock does not matter.
 */
export function throttle<T>(fn: (v: T) => void, ms: number): ThrottledFn<T> {
  /** Running from each run until `ms` has passed. */
  let cooling: ReturnType<typeof setTimeout> | null = null;
  let waiting: { v: T } | null = null;
  const run = (v: T) => {
    if (cooling !== null) clearTimeout(cooling);
    cooling = setTimeout(cooled, ms);
    fn(v);
  };
  const cooled = () => {
    cooling = null;
    const w = waiting;
    waiting = null;
    if (w) run(w.v);
  };
  const call = (v: T) => {
    if (cooling === null) run(v);
    else waiting = { v };
  };
  return Object.assign(call, {
    flush: () => {
      const w = waiting;
      waiting = null;
      if (w) run(w.v);
    },
    cancel: () => {
      waiting = null;
    },
  });
}
