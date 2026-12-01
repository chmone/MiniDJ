import type { KeyEvent, KeyId } from '../../keys/keyIds';
import type { KeyTableEntry } from '../../keys/table';
import { KEYPAD_KEYS, MACRO_KEYS } from '../../shared/settings';
import type { ChildLike, Spawner } from '../helper/jsonProcess';
import type { KeySource } from './keyService';

/** The wait before a helper that ended is started again; it doubles with each restart in a row… */
export const RESTART_FIRST_MS = 1000;
/** …up to this. */
export const RESTART_MAX_MS = 10000;
/** A helper that stayed up this long ended after a good run: the next wait is the first one again. */
export const RESTART_RESET_AFTER_MS = 30000;

/** At most this many distinct messages are remembered as already logged. */
const MAX_LOGGED = 50;

/**
 * What a line from the helper's `keys` says: a key going down or up, a change of Num Lock, that the hook
 * is in place, or that the letter keys of a keyboard without a numpad were armed or disarmed.
 */
export type KeyLine = { key: KeyEvent } | { numLockOff: boolean } | { ready: true; numLockOff: boolean } | { lettersArmed: boolean };

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The keys the hook names: the keypad's (`kp:8`, ...) and the macro keys (`home`, `f13` to `f24`). */
const KEY_IDS: ReadonlySet<string> = new Set([...KEYPAD_KEYS.map((k) => `kp:${k}`), ...MACRO_KEYS]);
const isKeyId = (v: unknown): v is KeyId => typeof v === 'string' && KEY_IDS.has(v);
/** The helper sends the modifiers as a byte of bits (see `MOD_CTRL` and the others). */
const isMods = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 255;

/** A line as `readLine` reads it: what `parseKeyLine` gives, or a problem the helper reports. */
type HelperLine = KeyLine | { error: string };

function readLine(line: string, timeMs: number): HelperLine | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isRecord(v)) return null;
  if ('k' in v) return isKeyId(v.k) && isMods(v.m) && typeof v.d === 'boolean' ? { key: { key: v.k, down: v.d, mods: v.m, timeMs } } : null;
  if ('ready' in v) return v.ready === true && typeof v.numLockOff === 'boolean' ? { ready: true, numLockOff: v.numLockOff } : null;
  if (typeof v.numLockOff === 'boolean') return { numLockOff: v.numLockOff };
  if (typeof v.lettersArmed === 'boolean') return { lettersArmed: v.lettersArmed };
  if (typeof v.error === 'string') return { error: v.error };
  return null;
}

/**
 * One line of the helper's output (`{"k","m","d"}`, `{"numLockOff"}`, `{"ready","numLockOff"}` or
 * `{"lettersArmed"}`), with a key event stamped `timeMs`. Null for anything else: a line that is not
 * JSON, one of another shape, a key the app does not know, and the helper's `{"error"}` lines.
 */
export function parseKeyLine(line: string, timeMs: number): KeyLine | null {
  const l = readLine(line, timeMs);
  return l === null || 'error' in l ? null : l;
}

export interface HelperKeySourceOptions {
  /** Milliseconds on a clock that cannot jump: stamps the keys and measures how long a helper stayed up. */
  now?: () => number;
  setTimer?: typeof setTimeout;
  /** Clears a timer from `setTimer`. Without it, a timer from an injected `setTimer` is left to go off, and does nothing once stopped. */
  clearTimer?: typeof clearTimeout;
  log?: (message: string) => void;
}

/**
 * Key events from the helper's global keyboard hook (`keys`, see `native/helper/src/win/hook.rs`),
 * which hears the keypad and the macro keys whatever program is in front and keeps the keys it
 * reports from reaching that program. The table goes to the helper as one line per change, and
 * again to every new helper; while the letter preset is on, the line says `"letters":true`, and the
 * helper's `{"lettersArmed"}` lines (Ctrl+Alt+F12) are passed on when they change what is so. The
 * source is available from the helper's `ready` line until the helper ends. A helper that ends, or
 * cannot be started, is started again after a wait of RESTART_FIRST_MS that doubles each time up to
 * RESTART_MAX_MS, and goes back to the first once a helper has stayed up RESTART_RESET_AFTER_MS.
 * When a helper ends, the source first says it is unavailable, then that the letter keys are no
 * longer armed (a new helper starts with them off), then reports a release for every key it believes
 * is down: a listener that lets go of everything at the first then sees no release that could pass
 * for a tap. `error` lines are logged once per message and change nothing; other lines that do not
 * parse are ignored. `stop` is final: it closes the helper's input, which ends it, and nothing
 * starts after it. Nothing here throws.
 */
export class HelperKeySource implements KeySource {
  private readonly now: () => number;
  private readonly setTimer: typeof setTimeout;
  private readonly clearTimer: typeof clearTimeout;
  private readonly log: (message: string) => void;
  private readonly keyCbs: ((e: KeyEvent) => void)[] = [];
  private readonly numLockCbs: ((off: boolean) => void)[] = [];
  private readonly availableCbs: ((available: boolean) => void)[] = [];
  private readonly lettersCbs: ((armed: boolean) => void)[] = [];
  /** The keys reported down and not up yet, with the modifiers of their press. */
  private readonly held = new Map<KeyId, number>();
  private readonly logged = new Set<string>();
  private child: ChildLike | null = null;
  /** The table as the line the helper is given. */
  private config: string | null = null;
  private ready = false;
  /** Whether the helper last said the letter keys are armed. */
  private lettersArmed = false;
  private started = false;
  private stopped = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private waitMs = RESTART_FIRST_MS;
  private spawnedAt = 0;

  constructor(private readonly spawn: Spawner, o: HelperKeySourceOptions = {}) {
    this.now = o.now ?? (() => performance.now());
    this.setTimer = o.setTimer ?? setTimeout;
    this.clearTimer = o.clearTimer ?? (o.setTimer ? () => {} : clearTimeout);
    this.log = o.log ?? ((m) => console.warn(m));
  }

  get available(): boolean {
    return this.ready;
  }

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    this.launch();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.restartTimer !== null) this.clearTimer(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    this.child = null;
    try {
      child?.stdin.end();
    } catch (e) {
      this.report(e);
    }
    this.letGo();
  }

  /** `letters`: the letter preset is on, so the helper may arm the letter keys (it says so on the line only then). */
  setTable(entries: KeyTableEntry[], switchOn: boolean, letters = false): void {
    const line = `${JSON.stringify({ switchOn, entries: entries.map((e) => ({ k: e.key, m: e.mods, nl: e.numLockOff })), ...(letters ? { letters: true } : {}) })}\n`;
    if (line === this.config) return;
    this.config = line;
    if (this.child) this.write(this.child, line);
  }

  onKey(cb: (e: KeyEvent) => void): void {
    this.keyCbs.push(cb);
  }

  onNumLock(cb: (off: boolean) => void): void {
    this.numLockCbs.push(cb);
  }

  onAvailable(cb: (available: boolean) => void): void {
    this.availableCbs.push(cb);
  }

  onLettersArmed(cb: (armed: boolean) => void): void {
    this.lettersCbs.push(cb);
  }

  private launch(): void {
    this.restartTimer = null;
    if (this.stopped) return;
    let child: ChildLike;
    try {
      child = this.spawn(['keys']);
    } catch (e) {
      this.report(`the keyboard helper could not be started: ${e instanceof Error ? e.message : String(e)}`);
      this.retry(0);
      return;
    }
    this.child = child;
    this.spawnedAt = this.now();
    child.onLine((line) => { if (this.child === child) this.line(line); });
    if (this.config !== null) this.write(child, this.config);
    child.onExit((code) => { if (this.child === child) this.ended(code); });
  }

  private write(child: ChildLike, line: string): void {
    try {
      child.stdin.write(line);
    } catch (e) {
      this.report(e);
    }
  }

  private line(text: string): void {
    const l = readLine(text, this.now());
    if (l === null) return;
    if ('error' in l) {
      this.report(`the keyboard helper says: ${l.error}`);
      return;
    }
    if ('key' in l) {
      this.key(l.key);
      return;
    }
    if ('lettersArmed' in l) {
      this.letters(l.lettersArmed);
      return;
    }
    // Num Lock first, so that a source that becomes available never shows an old Num Lock.
    this.emit(this.numLockCbs, l.numLockOff);
    if ('ready' in l && !this.ready) {
      this.ready = true;
      this.emit(this.availableCbs, true);
    }
  }

  /** A press of a key already down, or a release of one that is not, is not news. */
  private key(e: KeyEvent): void {
    if (e.down) {
      if (this.held.has(e.key)) return;
      this.held.set(e.key, e.mods);
    } else {
      if (!this.held.delete(e.key)) return;
    }
    this.emit(this.keyCbs, e);
  }

  /** The letter keys armed or disarmed; saying what is already so is not news. */
  private letters(armed: boolean): void {
    if (armed === this.lettersArmed) return;
    this.lettersArmed = armed;
    this.emit(this.lettersCbs, armed);
  }

  private ended(code: number | null): void {
    this.child = null;
    const upMs = this.now() - this.spawnedAt;
    this.report(code === null ? 'the keyboard helper ended without an exit code (it could not be started, or was killed)' : `the keyboard helper ended with exit code ${code}`);
    this.letGo();
    this.retry(upMs);
  }

  /** Unavailable now: says so, then that the letter keys are no longer armed, then reports a release for every key still held. */
  private letGo(): void {
    if (this.ready) {
      this.ready = false;
      this.emit(this.availableCbs, false);
    }
    // The helper took the letter keys with it: a new one starts with them off.
    this.letters(false);
    const t = this.now();
    const held = [...this.held];
    this.held.clear();
    for (const [key, mods] of held) this.emit(this.keyCbs, { key, down: false, mods, timeMs: t });
  }

  private retry(upMs: number): void {
    if (this.stopped) return;
    if (upMs >= RESTART_RESET_AFTER_MS) this.waitMs = RESTART_FIRST_MS;
    const wait = this.waitMs;
    this.waitMs = Math.min(this.waitMs * 2, RESTART_MAX_MS);
    this.restartTimer = this.setTimer(() => this.launch(), wait);
  }

  private emit<T>(cbs: ((v: T) => void)[], v: T): void {
    for (const cb of cbs) {
      try {
        cb(v);
      } catch (e) {
        this.report(e);
      }
    }
  }

  private report(e: unknown): void {
    const message = `Keys: ${e instanceof Error ? e.message : String(e)}`;
    if (this.logged.has(message)) return;
    if (this.logged.size >= MAX_LOGGED) this.logged.clear();
    this.logged.add(message);
    this.log(message);
  }
}
