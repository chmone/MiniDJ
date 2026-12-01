import { BrowserWindow, type BrowserWindowConstructorOptions } from 'electron';
import { join } from 'node:path';
import type { Settings } from '../../shared/settings';
import type { SettingsInfo } from '../../shared/settingsInfo';
import type { Bus } from '../bus';
import type { SettingsInfoFeed } from '../settingsInfoFeed';
import { APP_ORIGIN, type UiLink } from './uiLink';

export const SETTINGS_TITLE = 'MiniDJ settings';

/** A framed, resizable window in the HUD's graphite, on the taskbar and focusable. */
export function settingsWindowOptions(preload: string): BrowserWindowConstructorOptions {
  return {
    width: 820,
    height: 620,
    minWidth: 700,
    minHeight: 520,
    title: SETTINGS_TITLE,
    show: false,
    backgroundColor: '#141311',
    autoHideMenuBar: true,
    resizable: true,
    focusable: true,
    skipTaskbar: false,
    webPreferences: { preload, sandbox: false, contextIsolation: true, nodeIntegration: false },
  };
}

type Feed = Pick<SettingsInfoFeed, 'info' | 'start' | 'stop' | 'on' | 'off'>;

/** The settings window: one at a time, made on demand and destroyed when closed. */
export class SettingsWindow {
  private win: BrowserWindow | null = null;
  private cleanup: (() => void) | null = null;

  constructor(
    private readonly bus: Bus,
    private readonly link: Pick<UiLink, 'attach'>,
    private readonly feed: Feed,
    private readonly preload = join(import.meta.dirname, '../preload/ui.mjs'),
  ) {}

  get isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed();
  }

  show(): void {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return;
    }
    const win = new BrowserWindow(settingsWindowOptions(this.preload));
    this.win = win;
    win.removeMenu();
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });

    const live = (): boolean => !win.isDestroyed() && !win.webContents.isDestroyed() && win.webContents.getURL().startsWith(APP_ORIGIN);
    const sendSettings = (s: Settings) => { if (live()) win.webContents.send('ui:settings', s); };
    const sendInfo = (i: SettingsInfo) => { if (live()) win.webContents.send('ui:info', i); };
    const onSettings = (s: Settings) => sendSettings(s);
    const onInfo = (i: SettingsInfo) => sendInfo(i);
    this.bus.on('settings', onSettings);
    this.feed.on('info', onInfo);
    this.cleanup = () => {
      this.bus.off('settings', onSettings);
      this.feed.off('info', onInfo);
    };

    win.once('closed', () => {
      this.cleanup?.();
      this.cleanup = null;
      this.feed.stop();
      if (this.win === win) this.win = null;
    });
    win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
    this.link.attach(win.webContents, {
      loaded: () => {
        sendSettings(this.bus.currentSettings);
        sendInfo(this.feed.info);
      },
      owner: win,
    });
    this.feed.start();
    win.loadURL(`${APP_ORIGIN}settings/index.html`).catch((e: unknown) => console.error('settings window: could not load', e));
  }
}
