import type { IpcMain } from 'electron';
import { MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_WIN, keyOfCode, type KeyEvent, type KeyId } from '../../keys/keyIds';
import type { KeyTableEntry } from '../../keys/table';
import type { KeySource } from './keyService';

/** A key event as a MiniDJ page reports it. */
export interface UiKey { type: 'keydown' | 'keyup'; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat: boolean }

/** A clean copy of `v` if it is a well-formed key message, else null. */
export function parseUiKey(v: unknown): UiKey | null {
  if (typeof v !== 'object' || v === null) return null;
  const { type, code, ctrlKey, altKey, shiftKey, metaKey, repeat } = v as Record<string, unknown>;
  if ((type !== 'keydown' && type !== 'keyup') || typeof code !== 'string') return null;
  if (typeof ctrlKey !== 'boolean' || typeof altKey !== 'boolean' || typeof shiftKey !== 'boolean' || typeof metaKey !== 'boolean' || typeof repeat !== 'boolean') return null;
  return { type, code, ctrlKey, altKey, shiftKey, metaKey, repeat };
}

/** The key event for a keypad or macro key message (Home, F13 to F24), or null for any other key and for auto-repeat. */
export function fromInput(input: UiKey, timeMs: number): KeyEvent | null {
  const key = input.repeat ? null : keyOfCode(input.code);
  if (key === null) return null;
  const mods = (input.ctrlKey ? MOD_CTRL : 0) | (input.altKey ? MOD_ALT : 0) | (input.shiftKey ? MOD_SHIFT : 0) | (input.metaKey ? MOD_WIN : 0);
  return { key, down: input.type === 'keydown', mods, timeMs };
}

/** What the source listens on: the main process's `ipcMain`, or anything that delivers messages the same way. */
export type KeyIpc = Pick<IpcMain, 'on'> | { on(channel: string, listener: (e: { sender: unknown }, ...args: unknown[]) => void): unknown };

type Listener = (e: { sender: unknown }, ...args: unknown[]) => void;

/**
 * Key events from MiniDJ's own windows (`ui:key`, `ui:blur`). It keeps its own record of which keys
 * it believes are down, and which sender pressed them, so a blur (or a window that went away) lifts
 * exactly those and a key-up it never saw go down is ignored. It cannot know the Num Lock state and
 * reports it as off.
 */
export class FocusedKeySource implements KeySource {
  readonly available = true;
  private started = false;
  private subscribed = false;
  private readonly keyCbs: ((e: KeyEvent) => void)[] = [];
  private readonly numLockCbs: ((off: boolean) => void)[] = [];
  private readonly down = new Map<KeyId, unknown>();

  constructor(private readonly ipc: KeyIpc, private readonly now: () => number = () => performance.now()) {}

  start(): void {
    this.started = true;
    for (const cb of this.numLockCbs) cb(true);
    if (this.subscribed) return;
    this.subscribed = true;
    const on = this.ipc.on.bind(this.ipc) as (channel: string, l: Listener) => unknown;
    on('ui:key', (e, raw) => this.onMessage(e.sender, raw));
    on('ui:blur', (e) => this.lift(e.sender));
  }

  stop(): void {
    this.started = false;
    this.down.clear();
  }

  /** The window system delivers whichever keys arrive, so there is nothing to register; the letter preset is the hook's alone. */
  setTable(_entries: KeyTableEntry[], _switchOn: boolean, _letters: boolean): void {}

  onKey(cb: (e: KeyEvent) => void): void {
    this.keyCbs.push(cb);
  }

  onNumLock(cb: (off: boolean) => void): void {
    this.numLockCbs.push(cb);
  }

  /** Always available, so there is never a change to report. */
  onAvailable(_cb: (available: boolean) => void): void {}

  /** The windows' own keys have no letter preset (Ctrl+Alt+F12 arms the hook's), so they never say it is armed. */
  onLettersArmed(_cb: (armed: boolean) => void): void {}

  private emit(e: KeyEvent): void {
    for (const cb of this.keyCbs) cb(e);
  }

  private onMessage(sender: unknown, raw: unknown): void {
    if (!this.started) return;
    const input = parseUiKey(raw);
    const ev = input && fromInput(input, this.now());
    if (!ev) return;
    if (ev.down) {
      if (this.down.has(ev.key)) return;
      this.down.set(ev.key, sender);
    } else {
      if (!this.down.has(ev.key)) return;
      this.down.delete(ev.key);
    }
    this.emit(ev);
  }

  /** Key-ups for every key `sender` holds. */
  private lift(sender: unknown): void {
    if (!this.started) return;
    for (const [key, from] of [...this.down]) {
      if (from !== sender) continue;
      this.down.delete(key);
      this.emit({ key, down: false, mods: 0, timeMs: this.now() });
    }
  }
}
