import { BrowserWindow } from 'electron';
import type { GuideKey } from '../../preload/ui';
import { actionLabel } from '../../shared/actions';
import { KEY_LAYERS, layerInUse } from '../../keys/layers';
import { ENTER_LAYER_KEYS, KEYPAD_KEYS, STAR_LAYER_KEYS, type Settings } from '../../shared/settings';
import type { Bus } from '../bus';
import type { Rect } from '../hudPlacement';
import type { QuitState } from '../quitState';
import { uiWindowOptions, type UiLink } from './uiLink';

/** The guide's size; its page is laid out for exactly this. */
export const GUIDE_SIZE = { width: 366, height: 384 } as const;

/** What the `*` key's cell says when `*` has no action of its own but holds a layer (its line is drawn in grey). */
export const STAR_KEY_LABEL = 'Hold for the grey line';

/** The Music key table: every keypad key with the label of the action it is assigned, then the `*` layer, then the Enter layer. */
export function guideKeys(s: Settings): GuideKey[] {
  const star = KEY_LAYERS.find((l) => l.key === '*')!;
  const keys = KEYPAD_KEYS.map((key) => ({
    key,
    label: key === '*' && s.musicKeys['*'] === 'none' && layerInUse(star, s) ? STAR_KEY_LABEL : actionLabel(s.musicKeys[key], s.steps),
  }));
  return [
    ...keys,
    ...STAR_LAYER_KEYS.map((k) => ({ key: `*+${k}`, label: actionLabel(s.musicStarKeys[k], s.steps) })),
    ...ENTER_LAYER_KEYS.map((k) => ({ key: `enter+${k}`, label: actionLabel(s.musicEnterKeys[k], s.steps) })),
  ];
}

/**
 * The keybind guide: a small always-on-top window that shows the key table. It exists only while
 * shown; closing it destroys the window, so nothing of it keeps running. A window closed by the
 * user or the system (not because the app or the session is ending) turns the guide off in the settings.
 */
export class GuideWindow {
  private win: BrowserWindow | null = null;
  private keys: GuideKey[];

  constructor(private readonly link: UiLink, private readonly bus: Bus, settings: Settings, private readonly quit: QuitState) {
    this.keys = guideKeys(settings);
    bus.on('settings', (next: Settings) => {
      this.keys = guideKeys(next);
      this.sendKeys();
    });
  }

  get isOpen(): boolean {
    return this.win !== null && !this.win.isDestroyed();
  }

  /** Opens the guide at `at`, or moves it there if it is open. */
  show(at: Rect): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.setBounds(at);
      return;
    }
    const win = new BrowserWindow(uiWindowOptions(at));
    this.win = win;
    win.setAlwaysOnTop(true, 'screen-saver');
    this.quit.watchWindow(win);
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.showInactive(); });
    win.once('close', () => {
      if (this.win !== win) return;
      // Forgotten first, so the settings change this causes does not try to close it again.
      this.win = null;
      if (this.quit.mayPreventClose()) this.bus.command({ cmd: 'showGuide', show: false });
    });
    win.once('closed', () => { if (this.win === win) this.win = null; });
    this.link.attach(win.webContents, { loaded: () => this.sendKeys(), owner: win });
    win.loadURL('app://minidj/guide/index.html').catch((e: unknown) => console.error('guide window: could not load', e));
  }

  close(): void {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  private sendKeys(): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('ui:guide', this.keys);
  }
}
