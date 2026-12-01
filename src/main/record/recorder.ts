import { EventEmitter } from 'node:events';
import { mkdir as makeDir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RecordState } from '../../shared/state';
import { recordTime } from '../../shared/status';
import { WavWriter } from './wavWriter';

export const NO_FOLDER = 'The recordings folder could not be made.';
export const DISK_FULL = 'The disk is full.';
export const NOT_WRITTEN = 'The recording could not be written.';
/**
 * A stop waits at most this long for its file to be closed: quitting gives the music back after it. A slow disk goes on closing
 * the file in the background.
 */
export const STOP_WAIT_MS = 1000;

const pad = (n: number): string => String(n).padStart(2, '0');

/** `MiniDJ yyyy-mm-dd hh-mm-ss` in local time. */
export function recordingName(d: Date): string {
  return `MiniDJ ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

/** What the recorder needs of a WAV writer (see src/main/record/wavWriter.ts). */
export interface RecordWriter {
  /** The files written, the first one first. */
  readonly files: readonly string[];
  readonly frames: number;
  /** Resolves with the writer's first failure. */
  readonly failed: Promise<unknown>;
  append(pcm: Uint8Array): void;
  close(): Promise<void>;
  endNow(): void;
}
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
  /** Opens a new recording's first file by its name without `.wav` (the first free one of `<base>.wav`, `<base> (2).wav`…). */
  open?: (base: string) => Promise<RecordWriter>;
  mkdir?: (dir: string) => Promise<void>;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

const codeOf = (e: unknown): string => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && c !== '' ? c : 'error';
};

/**
 * Owns the recording: the file, the session the engine records into, and the state shown on the bus. Every file call is
 * asynchronous (a slow or unreachable disk never holds up the main process); starts and stops run one at a time, in the order
 * they were asked for. A failure the disk reports stops the recording once, keeping what was written.
 */
export class Recorder extends EventEmitter {
  readonly folder: string;
  private current: RecordState = { on: false, seconds: 0, file: null, reason: null };
  private writer: RecordWriter | null = null;
  private id: number | null = null;
  private last = 0;
  private turn: Promise<unknown> = Promise.resolve();
  /** The closes of files still under way. */
  private readonly closing = new Set<Promise<void>>();
  /** Windows ended the session: nothing starts any more. */
  private sessionEnded = false;
  private readonly now: () => Date;
  private readonly open: (base: string) => Promise<RecordWriter>;
  private readonly mkdir: (dir: string) => Promise<void>;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;

  constructor(private readonly deps: RecorderDeps) {
    super();
    this.folder = join(deps.musicDir, 'MiniDJ', 'Recordings');
    this.now = deps.now ?? (() => new Date());
    this.open = deps.open ?? ((base) => WavWriter.create(base));
    this.mkdir = deps.mkdir ?? (async (d) => { await makeDir(d, { recursive: true }); });
    this.setTimer = deps.setTimer ?? ((fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; });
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

  /** Runs `f` after every start and stop asked for before it. */
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const run = this.turn.then(f, f);
    this.turn = run.catch(() => undefined);
    return run;
  }

  /** Starts a recording; resolves with whether one is on. */
  start(): Promise<boolean> {
    return this.inTurn(() => this.begin());
  }

  /**
   * Stops the recording; resolves once every file still closing is closed (this one's, and one stopped just before, as by
   * "Stop recording" right before quitting), or STOP_WAIT_MS after the call at the most: a start still waiting on a slow disk,
   * or a slow close, goes on in the background, and quitting goes on to give the music back.
   */
  stop(): Promise<void> {
    return this.within(this.inTurn(async () => { this.end(); }).then(() => this.closed()));
  }

  toggle(): Promise<void> {
    return this.within(this.inTurn(async () => {
      if (this.current.on) this.end();
      else await this.begin();
    }).then(() => this.closed()));
  }

  /** `p`, or STOP_WAIT_MS from now, whichever comes first. */
  private within(p: Promise<void>): Promise<void> {
    return Promise.race([p, new Promise<void>((resolve) => { this.setTimer(resolve, STOP_WAIT_MS); })]);
  }

  /** Keeps a file's close until it is done, for `closed()`. */
  private track(p: Promise<void>): void {
    this.closing.add(p);
    void p.finally(() => this.closing.delete(p));
  }

  /** Resolves once every file still closing is closed. */
  private closed(): Promise<void> {
    return Promise.all([...this.closing]).then(() => undefined);
  }

  private async begin(): Promise<boolean> {
    if (this.current.on) return true;
    if (this.sessionEnded) return false;
    try {
      await this.mkdir(this.folder);
    } catch (e) {
      this.deps.log(`Recording: the recordings folder could not be made (${codeOf(e)})`);
      this.publish({ on: false, seconds: 0, file: null, reason: NO_FOLDER });
      return false;
    }
    let writer: RecordWriter;
    try {
      writer = await this.open(join(this.folder, recordingName(this.now())));
    } catch (e) {
      const code = codeOf(e);
      this.deps.log(`Recording: the file could not be made (${code})`);
      this.publish({ on: false, seconds: 0, file: null, reason: code === 'ENOSPC' ? DISK_FULL : NOT_WRITTEN });
      return false;
    }
    if (this.sessionEnded) {
      // Windows ended the session while the file was being made.
      try { writer.endNow(); } catch { /* the app is ending */ }
      return false;
    }
    const file = basename(writer.files[0] ?? '');
    const id = ++this.last;
    this.writer = writer;
    this.id = id;
    void writer.failed.then((e) => this.writerFailed(writer, id, e));
    this.deps.engine(id);
    this.publish({ on: true, seconds: 0, file, reason: null });
    this.deps.log(`Recording started: ${file}`);
    return true;
  }

  /** Stops at once: the engine is told, the state and the log say so, and the file closes in the background (see `closed`). */
  private end(): void {
    const w = this.writer;
    if (!this.current.on || !w) return;
    this.deps.engine(null);
    this.writer = null;
    this.id = null;
    this.track(w.close().catch((e: unknown) => this.deps.log(`Recording: the file could not be closed (${codeOf(e)})`)));
    this.publish({ on: false, seconds: this.current.seconds, file: this.current.file, reason: null });
    this.deps.log(`Recording stopped: ${this.current.file} (${recordTime(this.current.seconds)})`);
  }

  chunk(id: number, bytes: Uint8Array): void {
    const w = this.writer;
    if (!w || id !== this.id) return;
    w.append(bytes);
    const seconds = Math.floor(w.frames / 48000);
    if (seconds !== this.current.seconds) this.publish({ ...this.current, seconds });
  }

  /** The disk failed the recording: it stops, the engine is told, the file keeps what was written, and it is said once. */
  private writerFailed(w: RecordWriter, id: number, e: unknown): void {
    if (this.writer !== w || this.id !== id) return;
    const code = codeOf(e);
    const reason = code === 'ENOSPC' ? DISK_FULL : NOT_WRITTEN;
    const file = this.current.file ?? '';
    this.deps.engine(null);
    this.writer = null;
    this.id = null;
    this.track(w.close().catch(() => { /* the failure is already being reported */ }));
    // Every file of the recording: one past about five hours runs into parts.
    const files = w.files.length > 0 ? w.files.map((p) => basename(p)) : [file];
    this.publish({ on: false, seconds: this.current.seconds, file: this.current.file, reason });
    this.emit('failed', { reason, file: inWords(files) } satisfies RecordFailure);
    this.deps.log(`Recording stopped: ${file}: ${code}`);
  }

  /**
   * Windows is ending the session (shutdown, restart, sign-out): no shutdown step runs, and the app is ended soon after. A recording
   * under way ends here, before this returns, with its header counting everything recorded (what is still on its way from the
   * engine, at most about 0.15 s, is not, as for a stop). Nothing starts after it.
   */
  endNow(): void {
    this.sessionEnded = true;
    const w = this.writer;
    if (!this.current.on || !w) return;
    this.deps.engine(null);
    this.writer = null;
    this.id = null;
    try {
      w.endNow();
    } catch (e) {
      this.deps.log(`Recording: the file could not be finished (${codeOf(e)})`);
    }
    this.publish({ on: false, seconds: this.current.seconds, file: this.current.file, reason: null });
    this.deps.log(`Recording stopped as Windows ended the session: ${this.current.file} (${recordTime(this.current.seconds)})`);
  }
}
