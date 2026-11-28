// The one place that knows whether the app (or the user's session) is ending, so that no window
// stands in the way of the system or of a quit. No Electron import: the sources are passed in.

/**
 * What can end the app. On Linux and macOS, SIGTERM and SIGINT already reach the app as a normal
 * quit (`before-quit`, then the windows close, then `will-quit`), so they need no signal of their own.
 * On Windows, `before-quit` is not emitted for a shutdown, restart or logout; the windows'
 * `query-session-end` and `session-end` events are.
 */
export type QuitSignal = 'before-quit' | 'will-quit' | 'session-end' | 'query-session-end';

/**
 * A shutdown request (`query-session-end`) allows closes for this long. It may be cancelled (another
 * app vetoes it, or the user does), and then no `session-end` follows and the app keeps running.
 */
export const QUERY_SESSION_END_WINDOW_MS = 10000;

export interface SeenSignal { signal: QuitSignal; at: number }

/**
 * Whether a window's close may be prevented (and turned into a hide) at time `now` (ms), given the
 * quit signals seen so far. Any signal but a shutdown request ends that for good; a shutdown
 * request does only for QUERY_SESSION_END_WINDOW_MS after the latest one. `now` and every `at` must
 * be readings of the same clock.
 */
export function mayPreventClose(seen: readonly SeenSignal[], now: number): boolean {
  let lastRequest = -Infinity;
  for (const s of seen) {
    if (s.signal !== 'query-session-end') return false;
    lastRequest = Math.max(lastRequest, s.at);
  }
  return now - lastRequest > QUERY_SESSION_END_WINDOW_MS;
}

interface Emitter { on(event: string, listener: (...args: unknown[]) => void): unknown }

/**
 * Milliseconds on a clock that only moves forward. The system time (`Date.now()`) will not do: it
 * jumps when it is set or synchronised. A jump ahead would end a shutdown request's window early, and
 * a close would then be turned into a hide while the system shuts down; a jump back would hold the
 * window open.
 */
const monotonicNow = (): number => performance.now();

/**
 * The signals seen so far, with when they came. It runs no timer: a shutdown request wears off by
 * comparing times when a window asks, so there is nothing to clear and nothing keeps the process alive.
 */
export class QuitState {
  private readonly signals: SeenSignal[] = [];

  /** `now` is the clock every time is read from. The app uses the default; tests pass their own. */
  constructor(private readonly now: () => number = monotonicNow) {}

  note(signal: QuitSignal): void {
    const at = this.now();
    const known = this.signals.find((s) => s.signal === signal);
    if (known) known.at = at;
    else this.signals.push({ signal, at });
  }

  get seen(): readonly QuitSignal[] {
    return this.signals.map((s) => s.signal);
  }

  get quitting(): boolean {
    return !this.mayPreventClose();
  }

  /** Whether the app or the session is ending for good: any signal but a shutdown request, which may be withdrawn. */
  get ending(): boolean {
    return this.signals.some((s) => s.signal !== 'query-session-end');
  }

  mayPreventClose(): boolean {
    return mayPreventClose(this.signals, this.now());
  }

  /** Listens to the app's `before-quit` and `will-quit`. */
  watchApp(app: Emitter): void {
    app.on('before-quit', () => this.note('before-quit'));
    app.on('will-quit', () => this.note('will-quit'));
  }

  /** Listens to a window's session-end events (Windows only); they are noted, never prevented. */
  watchWindow(win: Emitter): void {
    win.on('query-session-end', () => this.note('query-session-end'));
    win.on('session-end', () => this.note('session-end'));
  }
}
