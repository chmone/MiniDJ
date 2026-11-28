import { spawnSync } from 'node:child_process';
import type { HelperCommand } from './helperPath';
import { runJson, SpawnError } from './jsonProcess';

export interface CableStatus { present: boolean; renderId: string | null; renderState: string | null; captureState: string | null }
export interface SessionInfo { pid: number; exe: string; device: string; deviceId: string; active: boolean }

/** The sound controls the routing manager uses. Every call may fail; none needs administrator rights. */
export interface AudioCtl {
  /** Whether the helper can be run now: false when there is none, and while one that could not be started waits to be tried again. */
  readonly available: boolean;
  /** Whether there is a helper that could not be started the last time it was tried (it is tried again after a while). */
  readonly blocked?: boolean;
  cableStatus(): Promise<CableStatus>;
  cableOn(): Promise<CableStatus>;
  cableOff(): Promise<CableStatus>;
  cableVolumeFull(): Promise<void>;
  avoidCableDefaults(): Promise<{ changed: string[]; fallback: string | null }>;
  sessions(): Promise<SessionInfo[]>;
  routeSet(pid: number): Promise<number[]>;
  routeClear(pid: number): Promise<number[]>;
}

/** How long one helper call may take. */
export const HELPER_CALL_LIMIT_MS = 5000;
/** A helper that could not be started is tried again after this long, doubling each time it fails again… */
export const HELPER_RETRY_FIRST_MS = 1000;
/** …up to this. Once it starts, the next wait is the first one again. */
export const HELPER_RETRY_MAX_MS = 30000;

/** The helper's exit codes (`native/helper/src/win/mod.rs`). */
const EXIT_OK = 0;
const EXIT_CABLE_MISSING = 3;
const EXIT_ACCESS_DENIED = 5;

const NO_CABLE: CableStatus = { present: false, renderId: null, renderState: null, captureState: null };

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function cableStatusOf(j: Json): CableStatus {
  const render = isRecord(j.render) ? j.render : null;
  const capture = isRecord(j.capture) ? j.capture : null;
  return { present: j.present === true, renderId: str(render?.id), renderState: str(render?.state), captureState: str(capture?.state) };
}

function pidsOf(j: Json): number[] {
  return Array.isArray(j.pids) ? j.pids.filter((p): p is number => Number.isInteger(p)) : [];
}

function sessionOf(v: unknown): SessionInfo | null {
  if (!isRecord(v) || !Number.isInteger(v.pid)) return null;
  return { pid: v.pid as number, exe: str(v.exe) ?? '', device: str(v.device) ?? '', deviceId: str(v.deviceId) ?? '', active: v.active === true };
}

/**
 * The helper on the command line: each call runs it once, with a time limit. A helper that cannot
 * be started (an antivirus blocking it, say) is blocked: until it is tried again, after
 * HELPER_RETRY_FIRST_MS doubling up to HELPER_RETRY_MAX_MS, it is unavailable and every call fails
 * at once with the same error. The first call after the wait tries it again. Becoming blocked and
 * starting again are reported once each.
 */
export class HelperAudioCtl implements AudioCtl {
  private refused: Error | null = null;
  private retryAt = 0;
  private waitMs = HELPER_RETRY_FIRST_MS;
  private readonly timeoutMs: number;
  private readonly log: (message: string) => void;
  private readonly now: () => number;

  constructor(private readonly helper: HelperCommand, o: { timeoutMs?: number; log?: (message: string) => void; now?: () => number } = {}) {
    this.timeoutMs = o.timeoutMs ?? HELPER_CALL_LIMIT_MS;
    this.log = o.log ?? ((m) => console.warn(m));
    this.now = o.now ?? (() => performance.now());
  }

  get available(): boolean {
    return this.refused === null || this.now() >= this.retryAt;
  }

  get blocked(): boolean {
    return this.refused !== null;
  }

  /** Runs `args`; resolves with the printed JSON on success, or on `allowMissing` for exit 3. */
  private async run(args: string[], allowMissing = false): Promise<Json> {
    if (this.refused && !this.available) throw this.refused;
    let result;
    try {
      result = await runJson(this.helper, args, this.timeoutMs);
    } catch (e) {
      if (e instanceof SpawnError) {
        if (this.refused === null) this.log(`Helper: ${e.message}; it is tried again after a while`);
        this.refused = e;
        this.retryAt = this.now() + this.waitMs;
        this.waitMs = Math.min(this.waitMs * 2, HELPER_RETRY_MAX_MS);
      }
      throw e;
    }
    if (this.refused !== null) {
      this.refused = null;
      this.waitMs = HELPER_RETRY_FIRST_MS;
      this.log('Helper: it could be started again');
    }
    const j = isRecord(result.json) ? result.json : {};
    if (result.code === EXIT_OK || (allowMissing && result.code === EXIT_CABLE_MISSING)) return j;
    const what = `helper ${args.join(' ')}`;
    if (result.code === EXIT_CABLE_MISSING) throw new Error(`${what}: the cable is missing`);
    if (result.code === EXIT_ACCESS_DENIED) throw new Error(`${what}: access denied: ${str(j.error) ?? ''}`);
    throw new Error(`${what} failed (exit ${result.code}): ${str(j.error) ?? 'no message'}`);
  }

  private async cable(op: string): Promise<CableStatus> {
    return cableStatusOf(await this.run(['audio', 'cable', op], true));
  }

  cableStatus(): Promise<CableStatus> { return this.cable('status'); }
  cableOn(): Promise<CableStatus> { return this.cable('on'); }
  cableOff(): Promise<CableStatus> { return this.cable('off'); }
  async cableVolumeFull(): Promise<void> { await this.cable('volume-full'); }

  async avoidCableDefaults(): Promise<{ changed: string[]; fallback: string | null }> {
    const j = await this.run(['audio', 'defaults', 'avoid-cable']);
    const changed = Array.isArray(j.changed) ? j.changed.filter((c): c is string => typeof c === 'string') : [];
    return { changed, fallback: str(j.fallback) };
  }

  async sessions(): Promise<SessionInfo[]> {
    const j = await this.run(['audio', 'sessions']);
    return Array.isArray(j.sessions) ? j.sessions.map(sessionOf).filter((s): s is SessionInfo => s !== null) : [];
  }

  async routeSet(pid: number): Promise<number[]> { return pidsOf(await this.run(['audio', 'route', 'set', '--pid', String(pid)])); }
  async routeClear(pid: number): Promise<number[]> { return pidsOf(await this.run(['audio', 'route', 'clear', '--pid', String(pid)])); }
}

/** How long the end of the Windows session may wait for the helper to switch the cable off. */
export const SESSION_END_LIMIT_MS = 1500;

/**
 * Switches the cable off at once, waiting for the helper at most `timeoutMs` (then it is given up):
 * for the end of the Windows session, when no shutdown step runs and Windows ends the app soon
 * after. Blocks the main process meanwhile, which is what is wanted then. Never throws. Returns the
 * helper's exit code (null when it could not be started or was given up) and how long it took.
 */
export function switchCableOffNow(helper: HelperCommand, timeoutMs = SESSION_END_LIMIT_MS): { code: number | null; ms: number } {
  const t0 = performance.now();
  try {
    const r = spawnSync(helper.command, [...helper.prefix, 'audio', 'cable', 'off'], { env: { ...process.env, ...helper.env }, timeout: timeoutMs, windowsHide: true, stdio: 'ignore' });
    return { code: r.error ? null : r.status, ms: performance.now() - t0 };
  } catch {
    return { code: null, ms: performance.now() - t0 };
  }
}

/** No helper on this machine: nothing to control, and every call answers with nothing. */
export class NullAudioCtl implements AudioCtl {
  readonly available = false;
  readonly blocked = false;
  async cableStatus(): Promise<CableStatus> { return { ...NO_CABLE }; }
  async cableOn(): Promise<CableStatus> { return { ...NO_CABLE }; }
  async cableOff(): Promise<CableStatus> { return { ...NO_CABLE }; }
  async cableVolumeFull(): Promise<void> {}
  async avoidCableDefaults(): Promise<{ changed: string[]; fallback: string | null }> { return { changed: [], fallback: null }; }
  async sessions(): Promise<SessionInfo[]> { return []; }
  async routeSet(_pid: number): Promise<number[]> { return []; }
  async routeClear(_pid: number): Promise<number[]> { return []; }
}
