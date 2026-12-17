import type { BrowserWindowConstructorOptions, WebContents } from 'electron';
import { join } from 'node:path';
import { MUSIC_ACTIONS, type ActionEvent } from '../../shared/actions';
import type { ColumnBatch } from '../../shared/lookAhead';
import type { AppState } from '../../shared/state';
import { parseUiKey } from '../keys/focusedKeySource';
import type { AppCommand, Bus } from '../bus';

/** The UI windows are sent the app state at most this often. */
export const UI_STATE_INTERVAL_MS = 33;

/** Windows gives a non-focusable window no keyboard focus, so it never takes focus from a game. */
export const IS_WINDOWS = process.platform === 'win32';

/**
 * What the HUD and the guide have in common: frameless, transparent, always on top, off the
 * taskbar, fixed in size, and (on Windows) never focused. Elsewhere they stay focusable so
 * development keys work.
 */
export function uiWindowOptions(bounds: { x: number; y: number; width: number; height: number }): BrowserWindowConstructorOptions {
  return {
    ...bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: !IS_WINDOWS,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/ui.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  };
}

export type Throttled<T> = ((v: T) => void) & { cancel(): void };

/**
 * Calls `fn` at once when it has not run for `ms`, otherwise once `ms` after its last run with
 * the latest value passed in the meantime, so a burst never leaves an old value as the last one.
 */
export function throttleLatest<T>(fn: (v: T) => void, ms: number): Throttled<T> {
  let lastAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { v: T } | null = null;
  const run = (v: T) => {
    lastAt = Date.now();
    fn(v);
  };
  const call = (v: T) => {
    if (timer !== null) {
      pending = { v };
      return;
    }
    const wait = lastAt + ms - Date.now();
    if (wait <= 0) {
      run(v);
      return;
    }
    pending = { v };
    timer = setTimeout(() => {
      timer = null;
      const p = pending;
      pending = null;
      if (p) run(p.v);
    }, wait);
  };
  return Object.assign(call, {
    cancel: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  });
}

const ACTION_IDS: readonly string[] = MUSIC_ACTIONS;

/** A clean copy of `v` if it is a well-formed action, else null. */
export function parseActionEvent(v: unknown): ActionEvent | null {
  if (typeof v !== 'object' || v === null) return null;
  const { id, phase } = v as Record<string, unknown>;
  if (typeof id !== 'string' || !ACTION_IDS.includes(id) || (phase !== 'down' && phase !== 'up')) return null;
  return { id: id as ActionEvent['id'], phase };
}

/** What a window may ask of the main process beyond actions and commands; each is optional. */
export interface UiWindowHooks {
  dragBy?(dx: number, dy: number): void;
  dragEnd?(): void;
  contextMenu?(): void;
  /** Runs each time the window's page has loaded. */
  loaded?(): void;
  /** The window itself: when it is hidden or closed, its keys count as released (a hidden window gets no blur). */
  owner?: { on(event: 'hide' | 'closed', listener: () => void): unknown };
  /** Look-ahead: the window draws the strip, so it is sent each batch of band columns (`ui:columns`). */
  columns?: boolean;
}

type KeyListener = (e: { sender: unknown }, ...args: unknown[]) => void;

/**
 * Delivers the key messages of the app's windows to whoever listens, shaped like `ipcMain.on`:
 * the event carries the sending window as `sender`.
 */
class KeyChannel {
  private readonly listeners = new Map<string, KeyListener[]>();

  on(channel: string, listener: KeyListener): this {
    this.listeners.set(channel, [...(this.listeners.get(channel) ?? []), listener]);
    return this;
  }

  emit(channel: string, sender: unknown, ...args: unknown[]): void {
    for (const l of this.listeners.get(channel) ?? []) l({ sender }, ...args);
  }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Every page of the app is served from here. */
export const APP_ORIGIN = 'app://minidj/';
const isAppUrl = (url: unknown): boolean => typeof url === 'string' && url.startsWith(APP_ORIGIN);
/** Whether an IPC message came from a frame showing one of the app's own pages. */
const fromAppPage = (e: { senderFrame?: { url: string } | null }): boolean => isAppUrl(e.senderFrame?.url);

/**
 * Keeps `wc` on the page it was loaded with: no navigation (a dropped file or link, or a script
 * setting `location`) and no new windows. Loading a page with `loadURL` and reloading still work.
 */
export function guardWebContents(wc: WebContents): void {
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('will-redirect', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
}

/**
 * The link between the bus and the UI windows. Sends every attached window the app state (throttled,
 * and at once when its page loads) and takes their messages, which are untrusted: actions must be
 * well formed, commands go to the bus (which validates them), and drags carry finite numbers only;
 * anything from a frame that is not one of the app's own pages is ignored, and such a page is sent nothing.
 * Each window is listened to on its own `ipc`, so a message reaches only the hooks of its sender.
 * Look-ahead: each batch of band columns goes at once (`ui:columns`), not throttled, to the windows attached
 * with `columns` (the HUD) and no others.
 */
export class UiLink {
  private readonly windows = new Set<WebContents>();
  /** The windows that draw the look-ahead strip. */
  private readonly columnWindows = new Set<WebContents>();
  private readonly broadcast: Throttled<AppState>;
  /** Key messages from the windows, once checked: `ui:key` with a well-formed key, and `ui:blur`. */
  readonly keyChannel = new KeyChannel();

  constructor(private readonly bus: Bus, intervalMs = UI_STATE_INTERVAL_MS) {
    this.broadcast = throttleLatest((s: AppState) => {
      for (const wc of this.windows) if (this.showsAppPage(wc)) wc.send('ui:state', s);
    }, intervalMs);
    bus.on('app', this.broadcast);
    // Look-ahead: each batch of columns at once, unthrottled, since every batch holds columns the others do not.
    bus.on('columns', (b: ColumnBatch) => {
      for (const wc of this.columnWindows) if (this.showsAppPage(wc)) wc.send('ui:columns', b);
    });
  }

  attach(wc: WebContents, hooks: UiWindowHooks = {}): void {
    this.windows.add(wc);
    if (hooks.columns === true) this.columnWindows.add(wc);
    wc.on('did-finish-load', () => {
      if (!this.showsAppPage(wc)) return;
      wc.send('ui:state', this.bus.appState);
      hooks.loaded?.();
    });
    wc.ipc.on('ui:action', (e, ev: unknown) => {
      const action = fromAppPage(e) ? parseActionEvent(ev) : null;
      if (action) this.bus.dispatchAction(action);
    });
    wc.ipc.on('ui:command', (e, c: unknown) => { if (fromAppPage(e)) this.bus.command(c as AppCommand); });
    wc.ipc.on('ui:dragBy', (e, dx: unknown, dy: unknown) => {
      if (fromAppPage(e) && finite(dx) && finite(dy)) hooks.dragBy?.(dx, dy);
    });
    wc.ipc.on('ui:dragEnd', (e) => { if (fromAppPage(e)) hooks.dragEnd?.(); });
    wc.ipc.on('ui:contextMenu', (e) => { if (fromAppPage(e)) hooks.contextMenu?.(); });
    wc.ipc.on('ui:key', (e, raw: unknown) => {
      const key = fromAppPage(e) ? parseUiKey(raw) : null;
      if (key) this.keyChannel.emit('ui:key', wc, key);
    });
    wc.ipc.on('ui:blur', (e) => { if (fromAppPage(e)) this.keyChannel.emit('ui:blur', wc); });
    const blurred = () => this.keyChannel.emit('ui:blur', wc);
    hooks.owner?.on('hide', blurred);
    hooks.owner?.on('closed', blurred);
    wc.once('destroyed', () => {
      this.windows.delete(wc);
      this.columnWindows.delete(wc);
      blurred();
    });
  }

  private showsAppPage(wc: WebContents): boolean {
    return !wc.isDestroyed() && isAppUrl(wc.getURL());
  }
}
