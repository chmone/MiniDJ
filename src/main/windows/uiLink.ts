import type { BrowserWindowConstructorOptions, WebContents } from 'electron';
import { join } from 'node:path';
import { MUSIC_ACTIONS, type ActionEvent } from '../../shared/actions';
import type { AppState } from '../../shared/state';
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
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * The link between the bus and the UI windows. Sends every attached window the app state (throttled,
 * and at once when its page loads) and takes their messages, which are untrusted: actions must be
 * well formed, commands go to the bus (which validates them), and drags carry finite numbers only.
 * Each window is listened to on its own `ipc`, so a message reaches only the hooks of its sender.
 */
export class UiLink {
  private readonly windows = new Set<WebContents>();
  private readonly broadcast: Throttled<AppState>;

  constructor(private readonly bus: Bus, intervalMs = UI_STATE_INTERVAL_MS) {
    this.broadcast = throttleLatest((s: AppState) => {
      for (const wc of this.windows) if (!wc.isDestroyed()) wc.send('ui:state', s);
    }, intervalMs);
    bus.on('app', this.broadcast);
  }

  attach(wc: WebContents, hooks: UiWindowHooks = {}): void {
    this.windows.add(wc);
    wc.on('did-finish-load', () => {
      if (!wc.isDestroyed()) wc.send('ui:state', this.bus.appState);
      hooks.loaded?.();
    });
    wc.ipc.on('ui:action', (_e, ev: unknown) => {
      const action = parseActionEvent(ev);
      if (action) this.bus.dispatchAction(action);
    });
    wc.ipc.on('ui:command', (_e, c: unknown) => this.bus.command(c as AppCommand));
    wc.ipc.on('ui:dragBy', (_e, dx: unknown, dy: unknown) => {
      if (finite(dx) && finite(dy)) hooks.dragBy?.(dx, dy);
    });
    wc.ipc.on('ui:dragEnd', () => hooks.dragEnd?.());
    wc.ipc.on('ui:contextMenu', () => hooks.contextMenu?.());
    wc.once('destroyed', () => this.windows.delete(wc));
  }
}
