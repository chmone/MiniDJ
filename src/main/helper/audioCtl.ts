import type { HelperCommand } from './helperPath';
import { runJson, SpawnError } from './jsonProcess';

export interface CableStatus { present: boolean; renderId: string | null; renderState: string | null; captureState: string | null }
export interface SessionInfo { pid: number; exe: string; device: string; deviceId: string; active: boolean }

/** The sound controls the routing manager uses. Every call may fail; none needs administrator rights. */
export interface AudioCtl {
  readonly available: boolean;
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
 * be started makes this controller unavailable for good; that is reported once, and every later
 * call fails at once without trying again.
 */
export class HelperAudioCtl implements AudioCtl {
  private broken: Error | null = null;
  private readonly timeoutMs: number;
  private readonly log: (message: string) => void;

  constructor(private readonly helper: HelperCommand, o: { timeoutMs?: number; log?: (message: string) => void } = {}) {
    this.timeoutMs = o.timeoutMs ?? HELPER_CALL_LIMIT_MS;
    this.log = o.log ?? ((m) => console.warn(m));
  }

  get available(): boolean {
    return this.broken === null;
  }

  /** Runs `args`; resolves with the printed JSON on success, or on `allowMissing` for exit 3. */
  private async run(args: string[], allowMissing = false): Promise<Json> {
    if (this.broken) throw this.broken;
    let result;
    try {
      result = await runJson(this.helper, args, this.timeoutMs);
    } catch (e) {
      if (e instanceof SpawnError) {
        this.broken = e;
        this.log(`Helper: ${e.message}; routing is off until MiniDJ is restarted`);
      }
      throw e;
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

/** No helper on this machine: nothing to control, and every call answers with nothing. */
export class NullAudioCtl implements AudioCtl {
  readonly available = false;
  async cableStatus(): Promise<CableStatus> { return { ...NO_CABLE }; }
  async cableOn(): Promise<CableStatus> { return { ...NO_CABLE }; }
  async cableOff(): Promise<CableStatus> { return { ...NO_CABLE }; }
  async cableVolumeFull(): Promise<void> {}
  async avoidCableDefaults(): Promise<{ changed: string[]; fallback: string | null }> { return { changed: [], fallback: null }; }
  async sessions(): Promise<SessionInfo[]> { return []; }
  async routeSet(_pid: number): Promise<number[]> { return []; }
  async routeClear(_pid: number): Promise<number[]> { return []; }
}
