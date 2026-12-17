// When the cable is switched off as Windows ends the session. No Electron import: the clock is passed in.
//
// By the time a window hears `session-end`, Windows no longer lets a new process start: the helper then
// exits at once with 0xC000026B (STATUS_DLL_INIT_FAILED_LOGOFF), the cable stays on across the restart,
// and Spotify stays sent into it, silent, until something switches it off. So the cable is switched off
// already at the shutdown request (`query-session-end`), while the helper can still run. `session-end`
// tries once more, in case that did not work; trying costs a few milliseconds when it cannot.
//
// A shutdown request may be cancelled (another app vetoes it, or the user does). MiniDJ is then left
// holding no input, as after "Restore normal sound", and routing takes the cable back by its own rules.

/**
 * Every window hears each shutdown request, within a moment of the others: requests closer together
 * than this are the same request, and the cable is switched off once for them.
 */
export const SAME_REQUEST_MS = 5000;

const monotonicNow = (): number => performance.now();

export class SessionEndCable {
  private lastRequest = -Infinity;
  private ended = false;

  /** `now` is the clock every time is read from (it must only move forward). Tests pass their own. */
  constructor(private readonly now: () => number = monotonicNow) {}

  /** At a window's `query-session-end`: whether to switch the cable off now. */
  atRequest(): boolean {
    const t = this.now();
    if (t - this.lastRequest < SAME_REQUEST_MS) return false;
    this.lastRequest = t;
    return true;
  }

  /** At a window's `session-end`: true for the first window only. */
  atEnd(): boolean {
    if (this.ended) return false;
    this.ended = true;
    return true;
  }
}
