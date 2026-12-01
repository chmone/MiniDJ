import * as nodeFs from 'node:fs';

export const WAV_HEADER_BYTES = 44;
export const HEADER_EVERY_MS = 10000;
export const PART_LIMIT_BYTES = 3.5 * 2 ** 30;

export interface WavFs {
  openSync(path: string, flags: 'wx'): number;
  writeSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number;
  fsyncSync(fd: number): void;
  fdatasync(fd: number, cb: (err: NodeJS.ErrnoException | null) => void): void;
  ftruncateSync(fd: number, len: number): void;
  closeSync(fd: number): void;
  unlinkSync(path: string): void;
}

/** A file name not taken yet: `<base>.wav`, then `<base> (2).wav`, `<base> (3).wav`… An existing file is never written over. */
export function freeName(base: string, n: number): string {
  return n < 2 ? `${base}.wav` : `${base} (${n}).wav`;
}

/** How many names are tried before giving up: a folder full of them is not a folder to record into. */
export const NAME_TRIES = 1000;

/** Opens the first free name among `<base>.wav`, `<base> (2).wav`… for writing only (`wx`: never one that exists). */
export function openFree(fs: Pick<WavFs, 'openSync'>, base: string): { fd: number; path: string } {
  for (let n = 1; ; n++) {
    const path = freeName(base, n);
    try {
      return { fd: fs.openSync(path, 'wx'), path };
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code !== 'EEXIST' || n >= NAME_TRIES) throw e;
    }
  }
}

const shortWrite = (): Error => Object.assign(new Error('The disk is full.'), { code: 'ENOSPC' });

export interface WavWriterOptions { headerEveryMs?: number; partLimitBytes?: number; now?: () => number; fs?: WavFs }

function header(): Uint8Array {
  const b = Buffer.alloc(WAV_HEADER_BYTES);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36, 4);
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
  b.writeUInt32LE(0, 40);
  return b;
}

export class WavWriter {
  private readonly fs: WavFs;
  private readonly headerEveryMs: number;
  private readonly partLimit: number;
  private readonly now: () => number;
  private readonly base: string;
  private readonly paths: string[] = [];
  private fd = -1;
  private fileBytes = 0; // sound bytes in the current file
  private doneBytes = 0; // sound bytes in finished files
  private lastHeader = 0;
  private closed = false;

  private constructor(o: WavWriterOptions, first: { fd: number; path: string }, base: string) {
    this.fs = o.fs ?? (nodeFs as unknown as WavFs);
    this.headerEveryMs = o.headerEveryMs ?? HEADER_EVERY_MS;
    this.partLimit = o.partLimitBytes ?? PART_LIMIT_BYTES;
    this.now = o.now ?? Date.now;
    this.base = base;
    this.took(first);
  }

  /** Opens `path` (never one that exists) and writes its header; a header that cannot be written leaves no file behind. */
  static open(path: string, o: WavWriterOptions = {}): WavWriter {
    const fs = o.fs ?? (nodeFs as unknown as WavFs);
    const fd = fs.openSync(path, 'wx');
    WavWriter.startFile(fs, fd, path);
    return new WavWriter(o, { fd, path }, path.replace(/\.wav$/i, ''));
  }

  /** Writes a new file's header; if that fails (a full disk), closes the file and removes it, then throws. */
  private static startFile(fs: WavFs, fd: number, path: string): void {
    try {
      if (fs.writeSync(fd, header(), 0, WAV_HEADER_BYTES, 0) < WAV_HEADER_BYTES) throw shortWrite();
    } catch (e) {
      try { fs.closeSync(fd); } catch { /* the failure is what is reported */ }
      try { fs.unlinkSync(path); } catch { /* nothing more can be done */ }
      throw e;
    }
  }

  get files(): readonly string[] { return this.paths; }
  /** Whole frames written: a short write's part of a frame does not count. */
  get frames(): number { return Math.floor((this.doneBytes + this.fileBytes) / 4); }

  private took(file: { fd: number; path: string }): void {
    this.fd = file.fd;
    this.fileBytes = 0;
    this.paths.push(file.path);
    this.lastHeader = this.now();
  }

  /** The sound in the current file, in whole frames: what the header counts. */
  private get wholeBytes(): number { return this.fileBytes - (this.fileBytes % 4); }

  private writeSizes(): void {
    const bytes = this.wholeBytes;
    const b = Buffer.alloc(4);
    b.writeUInt32LE(36 + bytes, 0);
    this.fs.writeSync(this.fd, b, 0, 4, 4);
    const d = Buffer.alloc(4);
    d.writeUInt32LE(bytes, 0);
    this.fs.writeSync(this.fd, d, 0, 4, 40);
  }

  private finishFile(): void {
    if (this.fd < 0) return; // a part that could not be opened: the files before it are finished already
    let first: unknown;
    const step = (f: () => void) => { try { f(); } catch (e) { first ??= e; } };
    step(() => this.writeSizes());
    // A short write can leave part of a frame after the sound: the file ends with the last whole one, as its header says.
    if (this.wholeBytes !== this.fileBytes) step(() => this.fs.ftruncateSync(this.fd, WAV_HEADER_BYTES + this.wholeBytes));
    step(() => this.fs.fsyncSync(this.fd));
    step(() => this.fs.closeSync(this.fd));
    this.fd = -1;
    if (first) throw first;
  }

  /** The next part, by the first file's rule: `… part 2.wav`, or `… part 2 (2).wav` when that is taken. */
  private openPart(): void {
    const file = openFree(this.fs, `${this.base} part ${this.paths.length + 1}`);
    WavWriter.startFile(this.fs, file.fd, file.path);
    this.took(file);
  }

  append(pcm: Uint8Array): void {
    if (this.closed) return;
    if (this.fileBytes > 0 && this.fileBytes + pcm.byteLength > this.partLimit) {
      const bytes = this.fileBytes;
      this.finishFile();
      this.doneBytes += bytes;
      this.openPart();
    }
    const n = this.fs.writeSync(this.fd, pcm, 0, pcm.byteLength, WAV_HEADER_BYTES + this.fileBytes);
    this.fileBytes += n;
    if (n < pcm.byteLength) throw shortWrite();
    if (this.now() - this.lastHeader >= this.headerEveryMs) {
      this.writeSizes();
      this.lastHeader = this.now();
      this.fs.fdatasync(this.fd, () => {});
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.finishFile();
  }

  /**
   * The end of the Windows session, when the app is ended soon after: the sizes for everything written and the file closed, at
   * once and without an fsync (Windows writes its cache to disk as it shuts down). Writing nothing more after it.
   */
  endNow(): void {
    if (this.closed) return;
    this.closed = true;
    let first: unknown;
    try { this.writeSizes(); } catch (e) { first = e; }
    try { this.fs.closeSync(this.fd); } catch (e) { first ??= e; }
    this.fd = -1;
    if (first) throw first;
  }
}
