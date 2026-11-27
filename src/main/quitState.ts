// The one place that knows whether the app (or the user's session) is ending, so that no window
// stands in the way of the system or of a quit. No Electron import: the sources are passed in.

/**
 * What can end the app. On Linux and macOS, SIGTERM and SIGINT already reach the app as a normal
 * quit (`before-quit`, then the windows close, then `will-quit`), so they need no signal of their own.
 * On Windows, `before-quit` is not emitted for a shutdown, restart or logout; the windows'
 * `query-session-end` and `session-end` events are.
 */
export type QuitSignal = 'before-quit' | 'will-quit' | 'session-end' | 'query-session-end';

/** Whether a window's close may be prevented (and turned into a hide), given the quit signals seen so far. */
export function mayPreventClose(seen: readonly QuitSignal[]): boolean {
  return seen.length === 0;
}

interface Emitter { on(event: string, listener: (...args: unknown[]) => void): unknown }

export class QuitState {
  private readonly signals: QuitSignal[] = [];

  note(s: QuitSignal): void {
    if (!this.signals.includes(s)) this.signals.push(s);
  }

  get seen(): readonly QuitSignal[] {
    return this.signals;
  }

  get quitting(): boolean {
    return !this.mayPreventClose();
  }

  mayPreventClose(): boolean {
    return mayPreventClose(this.signals);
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
