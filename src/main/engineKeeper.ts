// Keeps an engine window running: one whose page process dies, or that is destroyed, is replaced. No
// Electron import, so it is tested anywhere; src/main/windows/engineWindow.ts makes the real windows.

/** A new engine window is made this long after the last one went, doubling each time one goes again… */
export const ENGINE_RESTART_FIRST_MS = 1000;
/** …up to this. */
export const ENGINE_RESTART_MAX_MS = 30000;
/** A window that was up this long had a good run: the next wait is the first one again, and the failures start over. */
export const ENGINE_GOOD_RUN_MS = 30000;
/** This many windows in a row that went without a good run, and the engine counts as stopped (it is still tried). */
export const ENGINE_FAILURES_STOPPED = 3;

/** One engine window, as the keeper sees it. */
export interface KeptEngine {
  /** Calls `cb` once, with why, when the window's page process has gone or the window has been destroyed. */
  onGone(cb: (why: string) => void): void;
  /** Closes the window, if it is still there. */
  dispose(): void;
}

export interface EngineKeeperDeps {
  /** Makes an engine window, with the configuration of the moment, and connects it to the app. */
  make(): KeptEngine;
  /** Whether the app is ending: then nothing is made again. */
  quitting(): boolean;
  /** Whether the engine counts as stopped (the HUD says so); called when that changes. */
  setStopped(stopped: boolean): void;
  /** Milliseconds on a clock that cannot jump. */
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  log?: (message: string) => void;
}

/**
 * Makes the engine window, and a new one whenever the one that is up goes, other than at quit: after
 * ENGINE_RESTART_FIRST_MS, doubling each time up to ENGINE_RESTART_MAX_MS. A window that was up for
 * ENGINE_GOOD_RUN_MS starts the waits and the count of failures over. After ENGINE_FAILURES_STOPPED
 * failures in a row the engine counts as stopped, until an engine passes audio again (`flowing()`).
 * The window that went is closed just before the next is made. Nothing here throws.
 */
export class EngineKeeper {
  private current: KeptEngine | null = null;
  private madeAt = 0;
  private waitMs = ENGINE_RESTART_FIRST_MS;
  private failures = 0;
  private stopped = false;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly log: (message: string) => void;

  constructor(private readonly deps: EngineKeeperDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.log = deps.log ?? ((m) => console.warn(m));
  }

  /** Makes the first engine window. */
  start(): void {
    if (this.current === null) this.make(null);
  }

  /** Call when the engine passes audio: an engine that counted as stopped no longer does. */
  flowing(): void {
    this.setStopped(false);
  }

  private make(old: KeptEngine | null): void {
    if (this.deps.quitting()) return;
    try {
      old?.dispose();
    } catch (e) {
      this.log(`Engine: the window that went could not be closed: ${e instanceof Error ? e.message : String(e)}`);
    }
    let engine: KeptEngine;
    try {
      engine = this.deps.make();
    } catch (e) {
      // As if it had gone at once: tried again after the next wait.
      this.log(`Engine: a window could not be made: ${e instanceof Error ? e.message : String(e)}`);
      this.madeAt = this.now();
      this.gone(null, 'it could not be made');
      return;
    }
    this.current = engine;
    this.madeAt = this.now();
    engine.onGone((why) => this.gone(engine, why));
  }

  private gone(engine: KeptEngine | null, why: string): void {
    if (engine !== null && engine !== this.current) return;
    this.current = null;
    if (this.deps.quitting()) return;
    const upMs = this.now() - this.madeAt;
    if (upMs >= ENGINE_GOOD_RUN_MS) {
      this.waitMs = ENGINE_RESTART_FIRST_MS;
      this.failures = 0;
    }
    this.failures++;
    const wait = this.waitMs;
    this.waitMs = Math.min(this.waitMs * 2, ENGINE_RESTART_MAX_MS);
    this.log(`Engine: the audio engine went (${why}) after ${Math.round(upMs / 1000)} s; a new one in ${wait / 1000} s`);
    if (this.failures >= ENGINE_FAILURES_STOPPED) this.setStopped(true);
    this.setTimer(() => this.make(engine), wait);
  }

  private setStopped(stopped: boolean): void {
    if (stopped === this.stopped) return;
    this.stopped = stopped;
    try {
      this.deps.setStopped(stopped);
    } catch (e) {
      this.log(`Engine: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
