// MiniDJ's log file, for testers to send with their checklist: `minidj.log` in the app's data folder
// (%APPDATA%\MiniDJ on Windows). No Electron import.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';

/** The log's file name, in the app's data folder. */
export const LOG_NAME = 'minidj.log';
/** The log is kept below this size: then it becomes `minidj.log.old` (replacing the one before) and a new one starts. */
export const LOG_MAX_BYTES = 1024 * 1024;
/** At most this many lines wait to be written; beyond it the oldest are dropped, and the log says so. */
const MAX_PENDING = 2000;

export type LogLevel = 'info' | 'warn' | 'error';

/** A user's folder in a Windows path (C:\Users\<name>, also in its short 8.3 form) or a Linux one (/home/<name>). */
const USER_FOLDER = /([A-Za-z]:[\\/]+Users[\\/]+)[^\\/:*?"<>|\r\n]+/gi;
const HOME_FOLDER = /(\/home\/)[^/\s]+/g;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `text` without what could tell who the person is: the user's own home folder becomes `~` (first,
 * so it wins wherever it is), then any other user's folder under C:\Users or /home becomes `<user>`.
 */
export function scrub(text: string, home: string = homedir()): string {
  let out = text;
  if (home.length > 3) {
    // Only where the home is the whole folder: what follows must not continue a folder name (on Windows a space does).
    const after = /^[A-Za-z]:/.test(home) ? '(?![^\\\\/:*?"<>|\\r\\n])' : '(?![^\\\\/\\s:*?"<>|])';
    for (const form of new Set([home, home.replaceAll('\\', '/'), home.replaceAll('/', '\\')])) out = out.replace(new RegExp(escapeRegExp(form) + after, 'gi'), '~');
  }
  return out.replace(USER_FOLDER, '$1<user>').replace(HOME_FOLDER, '$1<user>');
}

export interface LogFileOptions {
  /** The folder the log goes in; made when the first line is written. */
  dir: string;
  maxBytes?: number;
  now?: () => Date;
  /** The home folder, taken out of every line (see `scrub`). */
  home?: string;
}

/**
 * Timestamped lines in `minidj.log`. `write` never throws and never waits: lines are written in
 * order in the background, a batch at a time, without blocking the main process. At LOG_MAX_BYTES
 * the file becomes `minidj.log.old` and a new one starts. A line that cannot be written is lost, and
 * nothing else happens. Lines are scrubbed of the person's folder names before they are kept.
 */
export class LogFile {
  private readonly file: string;
  private readonly old: string;
  private readonly maxBytes: number;
  private readonly now: () => Date;
  private readonly home: string;
  private pending: string[] = [];
  private dropped = 0;
  /** The file's size as last known; null until it has been looked at (again, after a failure). */
  private size: number | null = null;
  private writing: Promise<void> | null = null;

  constructor(private readonly o: LogFileOptions) {
    this.file = join(o.dir, LOG_NAME);
    this.old = `${this.file}.old`;
    this.maxBytes = o.maxBytes ?? LOG_MAX_BYTES;
    this.now = o.now ?? (() => new Date());
    this.home = o.home ?? homedir();
  }

  write(level: LogLevel, text: string): void {
    try {
      this.pending.push(this.line(level, text));
      if (this.pending.length > MAX_PENDING) this.dropped += this.pending.splice(0, this.pending.length - MAX_PENDING).length;
      this.writing ??= this.drain();
    } catch {
      // A log must never take its caller down.
    }
  }

  /** Resolves once every line written so far is in the file, or was given up. */
  async flush(): Promise<void> {
    while (this.writing) await this.writing;
  }

  /** Writes the lines still waiting, at once: for the last moment of the process. Never throws. */
  flushSync(): void {
    try {
      const text = this.take(Infinity);
      if (text === '') return;
      mkdirSync(this.o.dir, { recursive: true });
      let size = 0;
      try { size = statSync(this.file).size; } catch { size = 0; }
      if (size > 0 && size + Buffer.byteLength(text) > this.maxBytes) renameSync(this.file, this.old);
      appendFileSync(this.file, text);
    } catch {
      // Lost.
    }
  }

  private line(level: LogLevel, text: string): string {
    const body = scrub(text, this.home).replace(/\r\n?/g, '\n').replace(/\n/g, '\n  ');
    return `${this.now().toISOString()} ${level.toUpperCase()} ${body}\n`;
  }

  /** The next lines to write, up to about `budget` bytes, after a note of any that were dropped. */
  private take(budget: number): string {
    let text = '';
    if (this.dropped > 0) {
      text = this.line('warn', `(${this.dropped} earlier lines were dropped: too many at once)`);
      this.dropped = 0;
    }
    let n = 0;
    while (n < this.pending.length && (n === 0 || text.length + this.pending[n]!.length <= budget)) text += this.pending[n++]!;
    this.pending.splice(0, n);
    return text;
  }

  private async drain(): Promise<void> {
    try {
      // The caller goes on first.
      await Promise.resolve();
      while (this.pending.length > 0 || this.dropped > 0) await this.append(this.take(Math.max(1, Math.floor(this.maxBytes / 4))));
    } finally {
      this.writing = null;
      if (this.pending.length > 0 || this.dropped > 0) this.writing = this.drain();
    }
  }

  private async append(text: string): Promise<void> {
    try {
      if (this.size === null) {
        await mkdir(this.o.dir, { recursive: true });
        this.size = await stat(this.file).then((s) => s.size, () => 0);
      }
      const bytes = Buffer.byteLength(text);
      if (this.size > 0 && this.size + bytes > this.maxBytes) {
        await rename(this.file, this.old);
        this.size = 0;
      }
      await appendFile(this.file, text);
      this.size += bytes;
    } catch {
      // Lost; the size is looked at again next time.
      this.size = null;
    }
  }
}

/** Sends the console's warnings and errors to `log` as well; they still reach the console. */
export function captureConsole(log: LogFile, c: { warn(...args: unknown[]): void; error(...args: unknown[]): void } = console): void {
  for (const level of ['warn', 'error'] as const) {
    const original = c[level].bind(c);
    c[level] = (...args: unknown[]) => {
      original(...args);
      log.write(level, format(...args));
    };
  }
}
