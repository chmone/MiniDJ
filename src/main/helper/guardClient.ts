import { writeFileSync } from 'node:fs';
import type { RoutingState } from '../../shared/state';
import { RELEASE_AFTER_MS } from '../routing';
import type { HelperCommand } from './helperPath';
import { runJson } from './jsonProcess';

/** How often the app writes a beat. */
export const GUARD_BEAT_MS = 500;
/** How long the guard waits without a fresh `ok` beat before it switches the cable off. */
export const GUARD_TIMEOUT_MS = 3000;
/** Every this many beats the client checks that its guard is still there. */
export const GUARD_CHECK_EVERY_BEATS = 10;
/** How long launching the guard may take. */
export const GUARD_LAUNCH_LIMIT_MS = 5000;

/**
 * This many beat writes failing in a row (about a second) mean the beats are not reaching the
 * guard. One failure alone (a virus scanner or the indexer holding the file for a moment) is only
 * logged: the guard itself waits three seconds for news.
 */
const WRITES_FAILED_FOR_NO_GUARD = 2;

/** At most this many distinct messages are remembered as already logged. */
const MAX_LOGGED = 50;

/**
 * What a beat says. It is `bad` only when the cable may be on while the engine has not been
 * passing audio for longer than the routing manager allows itself to let go (plus a second): the
 * manager always gets the first chance, and `bad` is the backup for a manager that could not.
 */
export function beatHealthy(cable: RoutingState['cable'], sinceAudioMs: number): boolean {
  return cable !== 'on' || sinceAudioMs <= RELEASE_AFTER_MS + 1000;
}

/** How long ago the engine last passed audio, on a clock that cannot jump; never counts from the start. */
export class AudioClock {
  private last: number;

  constructor(private readonly now: () => number = () => performance.now()) {
    this.last = now();
  }

  /** Call with every engine state: whether it is passing audio (a stale state is not). */
  onEngine(flowing: boolean): void {
    if (flowing) this.last = this.now();
  }

  sinceAudioMs(): number {
    return this.now() - this.last;
  }
}

/** What the client needs: a way to launch the guard, to write the beat file, and to see a process. */
export interface GuardDeps { launch(args: string[]): Promise<{ pid: number } | null>; writeBeat(text: string): void; isAlive(pid: number): boolean }

export interface GuardOptions {
  /** The process the guard watches: the app's main process. */
  pid: number;
  beatFile: string;
  /** Whether this beat is `ok` (see `beatHealthy`). */
  healthy: () => boolean;
  log?: (message: string) => void;
  /** Called with `guarded` each time it changes. */
  onGuarded?: (guarded: boolean) => void;
  /** Called when the guard is found gone: it may have switched the cable off. */
  onGone?: () => void;
  /** A clock in milliseconds that cannot jump, for telling a late beat (`performance.now()` by default). */
  now?: () => number;
}

/**
 * Keeps a guard watching beside the app: launches it, writes the beat file it watches, launches a
 * new one when the old one has gone (only while things are healthy: an unhealthy beat would only
 * make the new one act too), and tells it to stand down at a clean quit. `guarded` says whether a
 * guard is believed to be watching and the beats are reaching it (not two writes failed in a row); without that, MiniDJ must not
 * hold the cable. A beat is written before anything else and never waits for a launch; launches do
 * not overlap. Nothing here throws: failures are logged once per distinct message.
 *
 * The guard is looked after every tenth beat, and at once after a late beat: one that runs more than
 * GUARD_TIMEOUT_MS after the beat before (the first beat is never late), because MiniDJ was frozen or
 * the PC slept. After a freeze the guard has switched the cable off and gone. Finding that at once,
 * before routing gives up on the silent cable and waits half a minute, makes MiniDJ let go of the
 * cable it believed it held and take it again by its usual rules, about 2 to 7 s after the thaw,
 * rather than by chance up to about 35 s after it. After a sleep the guard is still there, and the
 * late beat changes nothing.
 */
export class GuardClient {
  private n = 0;
  /** When the last beat ran, on `now`; null before the first. */
  private lastBeatAt: number | null = null;
  private pid: number | null = null;
  /** A guard is believed to be watching (launched and not found gone, or being launched again). */
  private watching = false;
  /** Beat writes that have failed in a row. */
  private failedWrites = 0;
  private launching = false;
  private launchCount = 0;
  private stopped = false;
  private reported = false;
  private readonly log: (message: string) => void;
  private readonly now: () => number;
  private readonly logged = new Set<string>();

  constructor(private readonly deps: GuardDeps, private readonly o: GuardOptions) {
    this.log = o.log ?? ((m) => console.warn(m));
    this.now = o.now ?? (() => performance.now());
  }

  /** How many launches have been started. */
  get launches(): number {
    return this.launchCount;
  }

  get guarded(): boolean {
    return this.watching && this.failedWrites < WRITES_FAILED_FOR_NO_GUARD;
  }

  /** Writes `bad 0` (so a `stop` left by the last quit cannot send the new guard away) and launches the guard. */
  async start(): Promise<void> {
    if (this.stopped || this.launchCount > 0) return;
    this.write('bad 0');
    await this.launch();
  }

  /**
   * Writes the next beat, then looks after the guard every GUARD_CHECK_EVERY_BEATS beats, and at once
   * when this beat runs more than GUARD_TIMEOUT_MS after the one before.
   */
  async beat(): Promise<void> {
    if (this.stopped) return;
    this.n++;
    this.write(`${this.isHealthy() ? 'ok' : 'bad'} ${this.n}`);
    const late = this.noteBeatTime();
    if (late || this.n % GUARD_CHECK_EVERY_BEATS === 0) await this.check();
  }

  /** Tells the guard to stand down. Call it only once the cable is known not to be on. Nothing is written after. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.write('stop');
  }

  private async check(): Promise<void> {
    if (this.launching || this.stopped) return;
    if (this.pid !== null) {
      if (this.alive(this.pid)) return;
      this.report(`the guard (process ${this.pid}) has gone`);
      this.pid = null;
      try {
        this.o.onGone?.();
      } catch (e) {
        this.report(e);
      }
      if (!this.isHealthy()) {
        this.watching = false;
        this.changed();
        return;
      }
      // Healthy: launched again at once, and no reason to let go meanwhile.
      await this.launch();
      return;
    }
    if (this.isHealthy()) await this.launch();
  }

  private async launch(): Promise<void> {
    this.launching = true;
    this.launchCount++;
    const args = ['guard', 'watch', '--parent', String(this.o.pid), '--beat-file', this.o.beatFile, '--timeout-ms', String(GUARD_TIMEOUT_MS)];
    let result: { pid: number } | null = null;
    try {
      result = await this.deps.launch(args);
      if (result === null) this.report('the guard could not be launched');
      else if (!Number.isInteger(result.pid) || result.pid <= 0) {
        this.report(`the guard launch gave no process id: ${JSON.stringify(result)}`);
        result = null;
      }
    } catch (e) {
      this.report(e);
      result = null;
    } finally {
      this.launching = false;
    }
    if (this.stopped) return;
    this.pid = result?.pid ?? null;
    this.watching = result !== null;
    this.changed();
  }

  private write(text: string): void {
    try {
      this.deps.writeBeat(text);
      this.failedWrites = 0;
    } catch (e) {
      this.failedWrites++;
      this.report(e);
    }
    if (!this.stopped) this.changed();
  }

  /**
   * Notes when this beat runs and says whether that is more than GUARD_TIMEOUT_MS after the beat
   * before. A clock that fails says not late: the tenth beat still looks after the guard.
   */
  private noteBeatTime(): boolean {
    let at: number;
    try {
      at = this.now();
    } catch (e) {
      this.report(e);
      return false;
    }
    const late = this.lastBeatAt !== null && at - this.lastBeatAt > GUARD_TIMEOUT_MS;
    this.lastBeatAt = at;
    return late;
  }

  private alive(pid: number): boolean {
    try {
      return this.deps.isAlive(pid);
    } catch (e) {
      // Not knowing is not taken as gone: a second guard would only be launched beside the first.
      this.report(e);
      return true;
    }
  }

  private isHealthy(): boolean {
    try {
      return this.o.healthy();
    } catch (e) {
      this.report(e);
      return false;
    }
  }

  private changed(): void {
    const now = this.guarded;
    if (this.reported === now) return;
    this.reported = now;
    try {
      this.o.onGuarded?.(now);
    } catch (e) {
      this.report(e);
    }
  }

  private report(e: unknown): void {
    const message = `Guard: ${e instanceof Error ? e.message : String(e)}`;
    if (this.logged.has(message)) return;
    if (this.logged.size >= MAX_LOGGED) this.logged.clear();
    this.logged.add(message);
    this.log(message);
  }
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Whether the process `pid` is running (a process that may not be signalled still is). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The guard client's needs met by the helper: `guard watch` to launch, a plain file for the beats. */
export function helperGuardDeps(helper: HelperCommand, beatFile: string): GuardDeps {
  return {
    async launch(args) {
      const { code, json } = await runJson(helper, args, GUARD_LAUNCH_LIMIT_MS);
      const j = isRecord(json) ? json : {};
      if (code !== 0) throw new Error(`helper ${args.slice(0, 2).join(' ')} failed (exit ${code}): ${typeof j.error === 'string' ? j.error : 'no message'}`);
      if (j.started !== true || !Number.isInteger(j.pid)) throw new Error(`helper ${args.slice(0, 2).join(' ')} printed no process id`);
      return { pid: j.pid as number };
    },
    writeBeat: (text) => writeFileSync(beatFile, text),
    isAlive: processAlive,
  };
}
