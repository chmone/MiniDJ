import * as nodeFs from 'node:fs';

export const WAV_HEADER_BYTES = 44;
export const HEADER_EVERY_MS = 10000;
export const PART_LIMIT_BYTES = 3.5 * 2 ** 30;
/**
 * Sound waiting for the disk beyond this (30 s of it) means the disk has stopped answering: the recording stops as one that
 * could not be written, rather than holding ever more of it in memory.
 */
export const MAX_WAITING_BYTES = 30 * 192000;

type Done<T = void> = (err: NodeJS.ErrnoException | null, value: T) => void;

/**
 * The file calls the writer makes: asynchronous ones, which wait on the disk in the background so that a slow or unreachable
 * disk never holds up the main process, and two synchronous ones for the end of the Windows session, when nothing may wait.
 */
export interface WavFs {
  open(path: string, flags: 'wx', cb: Done<number>): void;
  write(fd: number, buffer: Uint8Array, offset: number, length: number, position: number, cb: Done<number>): void;
  fsync(fd: number, cb: (err: NodeJS.ErrnoException | null) => void): void;
  fdatasync(fd: number, cb: (err: NodeJS.ErrnoException | null) => void): void;
  ftruncate(fd: number, len: number, cb: (err: NodeJS.ErrnoException | null) => void): void;
  close(fd: number, cb: (err: NodeJS.ErrnoException | null) => void): void;
  unlink(path: string, cb: (err: NodeJS.ErrnoException | null) => void): void;
  writeSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number;
  closeSync(fd: number): void;
}

/** A file name not taken yet: `<base>.wav`, then `<base> (2).wav`, `<base> (3).wav`… An existing file is never written over. */
export function freeName(base: string, n: number): string {
  return n < 2 ? `${base}.wav` : `${base} (${n}).wav`;
}

/** How many names are tried before giving up: a folder full of them is not a folder to record into. */
export const NAME_TRIES = 1000;

const call = <T>(f: (cb: Done<T>) => void): Promise<T> => new Promise((resolve, reject) => f((e, v) => (e ? reject(e) : resolve(v))));
const done = (f: (cb: (err: NodeJS.ErrnoException | null) => void) => void): Promise<void> => call<void>((cb) => f((e) => cb(e, undefined)));

/** Opens the first free name among `<base>.wav`, `<base> (2).wav`… for writing only (`wx`: never one that exists). */
export async function openFree(fs: Pick<WavFs, 'open'>, base: string): Promise<{ fd: number; path: string }> {
  for (let n = 1; ; n++) {
    const path = freeName(base, n);
    try {
      return { fd: await call<number>((cb) => fs.open(path, 'wx', cb)), path };
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code !== 'EEXIST' || n >= NAME_TRIES) throw e;
    }
  }
}

const shortWrite = (): Error => Object.assign(new Error('The disk is full.'), { code: 'ENOSPC' });
const stalled = (): Error => Object.assign(new Error('The disk has stopped answering.'), { code: 'ETIMEDOUT' });

export interface WavWriterOptions { headerEveryMs?: number; partLimitBytes?: number; now?: () => number; fs?: WavFs }

/** A 44-byte PCM header, 48000 Hz, 2 channels, 16 bits, for `bytes` of sound. */
function header(bytes = 0): Uint8Array {
  const b = Buffer.alloc(WAV_HEADER_BYTES);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36 + bytes, 4);
  b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(192000, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(bytes, 40);
  return b;
}

/** Sound bytes in whole frames: what a header counts. */
const whole = (bytes: number): number => bytes - (bytes % 4);

/**
 * One file operation, done in turn: sound written at its fixed place in the current file (R-p9), the header brought up to date,
 * the current file finished and the next part opened, or the current file finished.
 */
type Op = { t: 'write'; bytes: Uint8Array; at: number } | { t: 'sizes' } | { t: 'part' } | { t: 'close' };

/**
 * A WAV recording, 48 kHz, 16-bit stereo, written in the background: every file call is asynchronous and they are done one at
 * a time in the order they were asked for, each write at a fixed position. The header's sizes are brought up to date every
 * HEADER_EVERY_MS, followed by a background `fdatasync`, and at the close, followed by an `fsync`. A file that would pass
 * PART_LIMIT_BYTES of sound goes on in the next part. The first failure (a full disk, a short write, a disk that stopped
 * answering) ends the writing: `failed` resolves with it, and a close keeps what was written, its header included.
 */
export class WavWriter {
  private readonly fs: WavFs;
  private readonly headerEveryMs: number;
  private readonly partLimit: number;
  private readonly now: () => number;
  private readonly base: string;
  private readonly paths: string[] = [];
  private fd = -1;
  /** Sound bytes taken for the current file (where the next write goes), and for the finished parts. */
  private takenBytes = 0;
  private doneBytes = 0;
  /** Sound bytes written into the current file. */
  private fileBytes = 0;
  private lastHeader = 0;
  private readonly queue: Op[] = [];
  private busy: Op | null = null;
  private readonly idle: (() => void)[] = [];
  private waitingBytes = 0;
  private syncing: Promise<void> = Promise.resolve();
  private failure: unknown = null;
  private closing: Promise<void> | null = null;
  private closeDone: { resolve(): void; reject(e: unknown): void } | null = null;
  /** The end of the Windows session took over (see `endNow`): the file it finished, and the sound its header counts. */
  private ended: { fd: number; bytes: number; closed: boolean } | null = null;
  private tellFailure!: (e: unknown) => void;
  /** Resolves with the first failure; never, while the writing goes well. */
  readonly failed: Promise<unknown> = new Promise((resolve) => { this.tellFailure = resolve; });

  private constructor(o: WavWriterOptions, first: { fd: number; path: string }, base: string) {
    this.fs = o.fs ?? (nodeFs as unknown as WavFs);
    this.headerEveryMs = o.headerEveryMs ?? HEADER_EVERY_MS;
    this.partLimit = o.partLimitBytes ?? PART_LIMIT_BYTES;
    this.now = o.now ?? Date.now;
    this.base = base;
    this.took(first);
  }

  /**
   * Opens the first free name among `<base>.wav`, `<base> (2).wav`… (an existing file is never written over) and writes its
   * header. A header that cannot be written (a full disk) closes the file and removes it, then rejects.
   */
  static async create(base: string, o: WavWriterOptions = {}): Promise<WavWriter> {
    const fs = o.fs ?? (nodeFs as unknown as WavFs);
    const file = await openFree(fs, base);
    await WavWriter.startFile(fs, file);
    return new WavWriter(o, file, base);
  }

  private static async startFile(fs: WavFs, file: { fd: number; path: string }): Promise<void> {
    try {
      const n = await call<number>((cb) => fs.write(file.fd, header(), 0, WAV_HEADER_BYTES, 0, cb));
      if (n < WAV_HEADER_BYTES) throw shortWrite();
    } catch (e) {
      await done((cb) => fs.close(file.fd, cb)).catch(() => undefined);
      await done((cb) => fs.unlink(file.path, cb)).catch(() => undefined);
      throw e;
    }
  }

  /** Resolves once every operation asked for so far is done (for a failed writer, once nothing is under way). */
  settled(): Promise<void> {
    if (this.busy === null && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idle.push(resolve));
  }

  /** The files written, the first one's name first. */
  get files(): readonly string[] { return this.paths; }
  /** Whole frames taken for writing. */
  get frames(): number { return Math.floor((this.doneBytes + this.takenBytes) / 4); }

  private took(file: { fd: number; path: string }): void {
    this.fd = file.fd;
    this.fileBytes = 0;
    this.paths.push(file.path);
    this.lastHeader = this.now();
  }

  /** Takes a chunk of sound; it is written in turn. Nothing is taken once the writer failed, closes or was ended. */
  append(pcm: Uint8Array): void {
    if (this.failure !== null || this.closing || this.ended) return;
    if (this.waitingBytes + pcm.byteLength > MAX_WAITING_BYTES) {
      this.fail(stalled());
      return;
    }
    if (this.takenBytes > 0 && this.takenBytes + pcm.byteLength > this.partLimit) {
      this.queue.push({ t: 'part' });
      this.doneBytes += this.takenBytes;
      this.takenBytes = 0;
    }
    this.queue.push({ t: 'write', bytes: pcm, at: WAV_HEADER_BYTES + this.takenBytes });
    this.takenBytes += pcm.byteLength;
    this.waitingBytes += pcm.byteLength;
    if (this.now() - this.lastHeader >= this.headerEveryMs) {
      this.lastHeader = this.now();
      this.queue.push({ t: 'sizes' });
    }
    this.pump();
  }

  /**
   * Finishes the file after everything taken before it: the sizes for what was written, a part of a frame left by a short write
   * cut off, an `fsync`, the close. Resolves once it is closed; rejects with the first thing that failed (it is closed all the same).
   */
  close(): Promise<void> {
    if (this.closing) return this.closing;
    if (this.ended) return (this.closing = Promise.resolve());
    this.closing = new Promise<void>((resolve, reject) => { this.closeDone = { resolve, reject }; });
    this.queue.push({ t: 'close' });
    this.pump();
    return this.closing;
  }

  /**
   * The end of the Windows session, when the app is ended soon after: synchronously, the sound still waiting for the disk is
   * written at its place, the header counts everything (with a write still under way taken as done), and the file is closed,
   * without an `fsync` (Windows writes its cache to disk as it shuts down). Nothing more is written after it.
   */
  endNow(): void {
    // Closed already, or a close under way (it finishes the file by itself): nothing to do.
    if (this.ended || this.fd < 0 || this.busy?.t === 'close') return;
    const fd = this.fd;
    let bytes = this.fileBytes;
    if (this.busy?.t === 'write') bytes = this.busy.at - WAV_HEADER_BYTES + this.busy.bytes.byteLength;
    let first: unknown = null;
    if (this.failure === null && this.busy?.t !== 'part') {
      for (const op of this.queue) {
        if (op.t === 'part' || op.t === 'close') break;
        if (op.t !== 'write') continue;
        try {
          const n = this.fs.writeSync(fd, op.bytes, 0, op.bytes.byteLength, op.at);
          bytes = op.at - WAV_HEADER_BYTES + n;
          if (n < op.bytes.byteLength) break;
        } catch (e) {
          first = e;
          break;
        }
      }
    }
    this.queue.length = 0;
    // A close that was waiting its turn is done by this.
    this.closeDone?.resolve();
    // A part being opened has no file of its own yet to finish: the parts before it are finished already.
    if (this.busy?.t === 'part') {
      this.ended = { fd: -1, bytes: 0, closed: true };
      return;
    }
    this.ended = { fd, bytes: whole(bytes), closed: false };
    try { this.fs.writeSync(fd, header(whole(bytes)), 0, WAV_HEADER_BYTES, 0); } catch (e) { first ??= e; }
    // With a call still under way on the file, it is left open: the app's end closes it.
    if (this.busy === null) this.closeEnded();
    if (first !== null) throw first;
  }

  /** After the end of the session: closes the file it finished, once nothing is under way on it. */
  private closeEnded(): void {
    const e = this.ended;
    if (!e || e.closed) return;
    e.closed = true;
    try { this.fs.closeSync(e.fd); } catch { /* the app is ending */ }
  }

  private fail(e: unknown): void {
    if (this.failure !== null) return;
    this.failure = e;
    // What was waiting is not written; a close still finishes the file with what was.
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i]!.t !== 'close') this.queue.splice(i, 1);
    this.waitingBytes = 0;
    this.tellFailure(e);
  }

  private pump(): void {
    if (this.busy !== null) return;
    const op = this.queue.shift();
    if (!op) {
      for (const resolve of this.idle.splice(0)) resolve();
      return;
    }
    this.busy = op;
    this.run(op).then(
      () => this.after(op, null),
      (e: unknown) => this.after(op, e),
    );
  }

  private after(op: Op, e: unknown): void {
    this.busy = null;
    if (op.t === 'write') this.waitingBytes = Math.max(0, this.waitingBytes - op.bytes.byteLength);
    if (this.ended) {
      // A header that was under way when the session ended may have landed after the final one: the final one goes again.
      if (op.t === 'sizes' && !this.ended.closed) try { this.fs.writeSync(this.ended.fd, header(this.ended.bytes), 0, WAV_HEADER_BYTES, 0); } catch { /* the app is ending */ }
      if (op.t === 'part') try { if (this.fd >= 0) this.fs.closeSync(this.fd); } catch { /* the app is ending */ }
      this.closeEnded();
      for (const resolve of this.idle.splice(0)) resolve();
      return;
    }
    if (op.t === 'close') {
      if (e === null) this.closeDone?.resolve();
      else this.closeDone?.reject(e);
    } else if (e !== null) {
      this.fail(e);
    }
    this.pump();
  }

  private async run(op: Op): Promise<void> {
    switch (op.t) {
      case 'write': {
        const n = await call<number>((cb) => this.fs.write(this.fd, op.bytes, 0, op.bytes.byteLength, op.at, cb));
        this.fileBytes = op.at - WAV_HEADER_BYTES + n;
        if (n < op.bytes.byteLength) throw shortWrite();
        return;
      }
      case 'sizes': {
        await this.writeHeader();
        // In the background: the next writes do not wait for it, and a finish waits for it before it closes the file.
        const fd = this.fd;
        this.syncing = done((cb) => this.fs.fdatasync(fd, cb)).catch(() => undefined);
        return;
      }
      case 'part': {
        // The next part, by the first file's rule: `… part 2.wav`, or `… part 2 (2).wav` when that is taken.
        await this.finishFile();
        const file = await openFree(this.fs, `${this.base} part ${this.paths.length + 1}`);
        await WavWriter.startFile(this.fs, file);
        this.took(file);
        return;
      }
      case 'close':
        return this.finishFile();
    }
  }

  private async writeHeader(): Promise<void> {
    const n = await call<number>((cb) => this.fs.write(this.fd, header(whole(this.fileBytes)), 0, WAV_HEADER_BYTES, 0, cb));
    if (n < WAV_HEADER_BYTES) throw shortWrite();
  }

  /** The sizes, a part of a frame cut off, an fsync and the close, each tried whatever the one before did; throws the first failure. */
  private async finishFile(): Promise<void> {
    if (this.fd < 0) return;
    const fd = this.fd;
    let first: unknown = null;
    const step = async (f: () => Promise<void>) => { try { await f(); } catch (e) { first ??= e; } };
    await step(() => this.writeHeader());
    // A short write can leave part of a frame after the sound: the file ends with the last whole one, as its header says.
    if (whole(this.fileBytes) !== this.fileBytes) await step(() => done((cb) => this.fs.ftruncate(fd, WAV_HEADER_BYTES + whole(this.fileBytes), cb)));
    await this.syncing;
    await step(() => done((cb) => this.fs.fsync(fd, cb)));
    await step(() => done((cb) => this.fs.close(fd, cb)));
    this.fd = -1;
    if (first !== null) throw first;
  }
}
