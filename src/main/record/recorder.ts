import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { RecordState } from '../../shared/state';
import { recordTime } from '../../shared/status';
import { WavWriter } from './wavWriter';

export const NO_FOLDER = 'The recordings folder could not be made.';
export const DISK_FULL = 'The disk is full.';
export const NOT_WRITTEN = 'The recording could not be written.';

const pad = (n: number): string => String(n).padStart(2, '0');

/** `MiniDJ yyyy-mm-dd hh-mm-ss` in local time. */
export function recordingName(d: Date): string {
  return `MiniDJ ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

export type RecordWriter = Pick<WavWriter, 'append' | 'close' | 'endNow' | 'frames'> & { readonly files?: readonly string[] };
/** Why a recording stopped, and where it is: its file, or its files in words when it ran into parts. */
export interface RecordFailure { reason: string; file: string }

/** Names in words: `A`, `A and B`, `A, B and C`. */
export function inWords(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;
}

export interface RecorderDeps {
  musicDir: string;
  engine(id: number | null): void;
  log(line: string): void;
  now?: () => Date;
  open?: (path: string) => RecordWriter;
  mkdir?: (dir: string) => void;
  exists?: (path: string) => boolean;
}

const codeOf = (e: unknown): string => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && c !== '' ? c : 'error';
};

/** Owns the recording: the file, the session the engine records into, and the state shown on the bus. */
export class Recorder extends EventEmitter {
  readonly folder: string;
  private current: RecordState = { on: false, seconds: 0, file: null, reason: null };
  private writer: RecordWriter | null = null;
  private id: number | null = null;
  private last = 0;
  private readonly now: () => Date;
  private readonly open: (path: string) => RecordWriter;
  private readonly mkdir: (dir: string) => void;
  private readonly exists: (path: string) => boolean;

  constructor(private readonly deps: RecorderDeps) {
    super();
    this.folder = join(deps.musicDir, 'MiniDJ', 'Recordings');
    this.now = deps.now ?? (() => new Date());
    this.open = deps.open ?? ((p) => WavWriter.open(p));
    this.mkdir = deps.mkdir ?? ((d) => { mkdirSync(d, { recursive: true }); });
    this.exists = deps.exists ?? existsSync;
  }

  get state(): RecordState { return { ...this.current }; }

  /** The session the engine records into now (for a new engine window's configuration). */
  get session(): number | null { return this.id; }

  /**
   * A new engine page has reported for the first time. One that was still starting when it was told to record did not hear it
   * (it listens only once its worklet has loaded): it is told again, as Go Live asks it to stream again (R-p30). Telling an
   * engine that records into this session already changes nothing.
   */
  engineStarted(): void {
    if (this.id !== null) this.deps.engine(this.id);
  }

  private publish(s: RecordState): void {
    this.current = s;
    this.emit('state', { ...s });
  }

  start(): boolean {
    if (this.current.on) return true;
    try {
      this.mkdir(this.folder);
    } catch (e) {
      this.deps.log(`Recording: the recordings folder could not be made (${codeOf(e)})`);
      this.publish({ on: false, seconds: 0, file: null, reason: NO_FOLDER });
      return false;
    }
    const base = recordingName(this.now());
    let file = `${base}.wav`;
    for (let n = 2; this.exists(join(this.folder, file)); n++) file = `${base} (${n}).wav`;
    let writer: RecordWriter;
    try {
      writer = this.open(join(this.folder, file));
    } catch (e) {
      const code = codeOf(e);
      this.deps.log(`Recording: the file could not be made (${code})`);
      this.publish({ on: false, seconds: 0, file: null, reason: code === 'ENOSPC' ? DISK_FULL : NOT_WRITTEN });
      return false;
    }
    this.writer = writer;
    this.id = ++this.last;
    this.deps.engine(this.id);
    this.publish({ on: true, seconds: 0, file, reason: null });
    this.deps.log(`Recording started: ${file}`);
    return true;
  }

  chunk(id: number, bytes: Uint8Array): void {
    const w = this.writer;
    if (!w || id !== this.id) return;
    try {
      w.append(bytes);
    } catch (e) {
      const code = codeOf(e);
      const reason = code === 'ENOSPC' ? DISK_FULL : NOT_WRITTEN;
      const file = this.current.file ?? '';
      this.deps.engine(null);
      this.writer = null;
      this.id = null;
      try { w.close(); } catch { /* the failure is already being reported */ }
      // Every file of the recording: one past about five hours runs into parts.
      const files = w.files && w.files.length > 0 ? w.files.map((p) => basename(p)) : [file];
      this.publish({ on: false, seconds: this.current.seconds, file: this.current.file, reason });
      this.emit('failed', { reason, file: inWords(files) } satisfies RecordFailure);
      this.deps.log(`Recording stopped: ${file}: ${code}`);
      return;
    }
    const seconds = Math.floor(w.frames / 48000);
    if (seconds !== this.current.seconds) this.publish({ ...this.current, seconds });
  }

  stop(): void {
    if (!this.current.on) return;
    this.deps.engine(null);
    const w = this.writer;
    this.writer = null;
    this.id = null;
    try {
      w?.close();
    } catch (e) {
      this.deps.log(`Recording: the file could not be closed (${codeOf(e)})`);
    }
    this.publish({ on: false, seconds: this.current.seconds, file: this.current.file, reason: null });
    this.deps.log(`Recording stopped: ${this.current.file} (${recordTime(this.current.seconds)})`);
  }

  toggle(): void {
    if (this.current.on) this.stop();
    else this.start();
  }

  /**
   * Windows is ending the session (shutdown, restart, sign-out): no shutdown step runs, and the app is ended soon after. A recording
   * under way ends here, before this returns, with its header counting everything recorded (what is still on its way from the
   * engine, at most about 0.15 s, is not, as for a stop).
   */
  endNow(): void {
    if (!this.current.on) return;
    this.deps.engine(null);
    const w = this.writer;
    this.writer = null;
    this.id = null;
    try {
      w?.endNow();
    } catch (e) {
      this.deps.log(`Recording: the file could not be finished (${codeOf(e)})`);
    }
    this.publish({ on: false, seconds: this.current.seconds, file: this.current.file, reason: null });
    this.deps.log(`Recording stopped as Windows ended the session: ${this.current.file} (${recordTime(this.current.seconds)})`);
  }
}
