import { BrowserWindow } from 'electron';
import { join } from 'node:path';
import type { QuitState } from '../quitState';
import type { UiLink } from './uiLink';

/** The Go Live panel's size; its page is laid out for exactly this. */
export const LIVE_PANEL_SIZE = { width: 360, height: 440 } as const;

/**
 * Streaming: the Go Live panel, a window of its own in the HUD's look. One at a time: asking again brings the
 * open one forward. Frameless (dragged by its header band), focusable (it holds a text field), in the taskbar
 * while open, not always on top. It exists only while open: closing it destroys the window and does nothing to
 * the stream. It talks to the main process through the UI preload, as the HUD does.
 */
export class LiveWindow {
  private win: BrowserWindow | null = null;

  constructor(private readonly link: UiLink, private readonly quit: QuitState) {}

  get isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed();
  }

  /** Opens the panel, or brings the open one forward. */
  show(): void {
    const open = this.win;
    if (open && !open.isDestroyed()) {
      if (open.isMinimized()) open.restore();
      open.show();
      open.focus();
      return;
    }
    const win = new BrowserWindow({
      ...LIVE_PANEL_SIZE,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: false,
      alwaysOnTop: false,
      focusable: true,
      center: true,
      title: 'MiniDJ Go Live',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/ui.mjs'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    this.win = win;
    this.quit.watchWindow(win);
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      win.show();
      win.focus();
    });
    win.once('closed', () => { if (this.win === win) this.win = null; });
    this.link.attach(win.webContents, { owner: win });
    win.loadURL('app://minidj/live/index.html').catch((e: unknown) => console.error('Go Live panel: could not load', e));
  }

  close(): void {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
