import * as nodeFs from 'node:fs';

export const WAV_HEADER_BYTES = 44;
export const HEADER_EVERY_MS = 10000;
export const PART_LIMIT_BYTES = 3.5 * 2 ** 30;

export interface WavFs {
  openSync(path: string, flags: 'wx'): number;
  writeSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number;
  fsyncSync(fd: number): void;
  fdatasync(fd: number, cb: (err: NodeJS.ErrnoException | null) => void): void;
  closeSync(fd: number): void;
}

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

  private constructor(path: string, o: WavWriterOptions) {
    this.fs = o.fs ?? (nodeFs as unknown as WavFs);
    this.headerEveryMs = o.headerEveryMs ?? HEADER_EVERY_MS;
    this.partLimit = o.partLimitBytes ?? PART_LIMIT_BYTES;
    this.now = o.now ?? Date.now;
    this.base = path.replace(/\.wav$/i, '');
    this.openFile(path);
  }

  static open(path: string, o: WavWriterOptions = {}): WavWriter {
    return new WavWriter(path, o);
  }

  get files(): readonly string[] { return this.paths; }
  get frames(): number { return (this.doneBytes + this.fileBytes) / 4; }

  private openFile(path: string): void {
    const fd = this.fs.openSync(path, 'wx');
    this.fd = fd;
    this.fileBytes = 0;
    this.paths.push(path);
    this.lastHeader = this.now();
    this.fs.writeSync(fd, header(), 0, WAV_HEADER_BYTES, 0);
  }

  private writeSizes(): void {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(36 + this.fileBytes, 0);
    this.fs.writeSync(this.fd, b, 0, 4, 4);
    const d = Buffer.alloc(4);
    d.writeUInt32LE(this.fileBytes, 0);
    this.fs.writeSync(this.fd, d, 0, 4, 40);
  }

  private finishFile(): void {
    let first: unknown;
    const step = (f: () => void) => { try { f(); } catch (e) { first ??= e; } };
    step(() => this.writeSizes());
    step(() => this.fs.fsyncSync(this.fd));
    step(() => this.fs.closeSync(this.fd));
    this.fd = -1;
    if (first) throw first;
  }

  append(pcm: Uint8Array): void {
    if (this.closed) return;
    if (this.fileBytes > 0 && this.fileBytes + pcm.byteLength > this.partLimit) {
      const bytes = this.fileBytes;
      this.finishFile();
      this.doneBytes += bytes;
      this.openFile(`${this.base} part ${this.paths.length + 1}.wav`);
    }
    const n = this.fs.writeSync(this.fd, pcm, 0, pcm.byteLength, WAV_HEADER_BYTES + this.fileBytes);
    this.fileBytes += n;
    if (n < pcm.byteLength) throw Object.assign(new Error('The disk is full.'), { code: 'ENOSPC' });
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
