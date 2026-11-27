import { BrowserWindow, Menu, screen, type MenuItemConstructorOptions, type Rectangle } from 'electron';
import type { Settings } from '../../shared/settings';
import type { AppCommand, Bus } from '../bus';
import { keepOnScreen, placeGuide, placeHud, resizeKeepingCorner, type Rect } from '../hudPlacement';
import { GUIDE_SIZE, GuideWindow } from './guideWindow';
import { IS_WINDOWS, uiWindowOptions, type UiLink } from './uiLink';

const OPACITY_PERCENTS = [100, 90, 80, 70, 60, 50, 40, 30, 20] as const;

/** The HUD's right-click menu for the settings `s` and the attached displays; every item sends a command. */
export function hudMenuTemplate(s: Settings, displays: Rect[], send: (c: AppCommand) => void): MenuItemConstructorOptions[] {
  const percent = Math.round(s.hud.opacity * 100);
  return [
    { label: 'Keypad keys', type: 'checkbox', checked: s.keypadSwitchOn, click: () => send({ cmd: 'setKeypadSwitch', on: !s.keypadSwitchOn }) },
    { label: 'Macro keys: Ctrl + keypad', type: 'checkbox', checked: s.macroKeys, click: () => send({ cmd: 'setMacroKeys', on: !s.macroKeys }) },
    { type: 'separator' },
    { label: 'Compact view', type: 'radio', checked: s.hud.view === 'compact', click: () => { if (s.hud.view !== 'compact') send({ cmd: 'toggleHudView' }); } },
    { label: 'Large view', type: 'radio', checked: s.hud.view === 'large', click: () => { if (s.hud.view !== 'large') send({ cmd: 'toggleHudView' }); } },
    { type: 'separator' },
    { label: 'Anchor bottom left', type: 'radio', checked: s.hud.corner === 'bottom-left', click: () => send({ cmd: 'setCorner', corner: 'bottom-left' }) },
    { label: 'Anchor bottom right', type: 'radio', checked: s.hud.corner === 'bottom-right', click: () => send({ cmd: 'setCorner', corner: 'bottom-right' }) },
    {
      label: 'Monitor',
      submenu: displays.map((d, index) => ({
        label: `Monitor ${index + 1} (${d.width}×${d.height})`, type: 'checkbox' as const, checked: s.hud.monitor === index,
        click: () => send({ cmd: 'setMonitor', index }),
      })),
    },
    {
      label: 'Opacity',
      submenu: OPACITY_PERCENTS.map((p) => ({
        label: `${p}%`, type: 'checkbox' as const, checked: percent === p, click: () => send({ cmd: 'setOpacity', value: p / 100 }),
      })),
    },
    { type: 'separator' },
    { label: 'Show keybinds', type: 'checkbox', checked: s.hud.guide, click: () => send({ cmd: 'showGuide', show: !s.hud.guide }) },
    { label: 'Hide to tray', click: () => send({ cmd: 'toggleHud' }) },
    { label: 'Quit MiniDJ', click: () => send({ cmd: 'quit' }) },
  ];
}

const rect = (r: Rectangle): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });
const workAreas = (): Rect[] => screen.getAllDisplays().map((d) => rect(d.workArea));

/**
 * The corner HUD and, with it, the keybind guide. Follows the settings (view, opacity, corner,
 * monitor, guide), hides and shows on `toggleHud`, moves with drags and saves where it was dropped.
 * It never touches the engine.
 */
export class HudWindow {
  readonly win: BrowserWindow;
  private settings: Settings;
  private visible = true;
  private readonly guide: GuideWindow;

  constructor(private readonly bus: Bus, link: UiLink, settings: Settings) {
    this.settings = settings;
    this.guide = new GuideWindow(link, bus, settings);
    const win = new BrowserWindow(uiWindowOptions(placeHud(settings.hud, workAreas())));
    this.win = win;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setOpacity(settings.hud.opacity);
    win.once('ready-to-show', () => { if (this.visible && !win.isDestroyed()) win.showInactive(); });
    link.attach(win.webContents, {
      dragBy: (dx, dy) => this.dragBy(dx, dy),
      dragEnd: () => this.savePosition(),
      contextMenu: () => this.popupMenu(),
    });
    bus.on('settings', (next: Settings) => this.follow(next));
    bus.on('command', (c: AppCommand) => { if (c.cmd === 'toggleHud') this.toggle(); });
    win.loadURL('app://minidj/hud/index.html').catch((e: unknown) => console.error('HUD window: could not load', e));
    this.syncGuide();
  }

  private get alive(): boolean {
    return !this.win.isDestroyed();
  }

  private follow(next: Settings): void {
    const prev = this.settings.hud;
    this.settings = next;
    if (!this.alive) return;
    const hud = next.hud;
    if (hud.opacity !== prev.opacity) this.win.setOpacity(hud.opacity);
    // A corner or monitor was chosen (which drops a dragged position): go to that anchor.
    if (hud.x === null && (prev.x !== null || hud.corner !== prev.corner || hud.monitor !== prev.monitor)) {
      this.moveTo(placeHud(hud, workAreas()));
    } else if (hud.view !== prev.view) {
      const bounds = this.win.getBounds();
      this.moveTo(resizeKeepingCorner(bounds, hud.view, hud.corner, rect(screen.getDisplayMatching(bounds).workArea)));
      // A dragged position is kept up to date with the new size. Deferred, so this settings
      // change reaches every listener before the next one starts.
      if (hud.x !== null) setImmediate(() => this.savePosition());
    }
    if (hud.guide !== prev.guide) this.syncGuide();
  }

  private moveTo(r: Rect): void {
    // A window that is not resizable may refuse a new size on some platforms.
    this.win.setResizable(true);
    this.win.setBounds(r);
    this.win.setResizable(false);
    this.syncGuide();
  }

  private dragBy(dx: number, dy: number): void {
    if (!this.alive) return;
    const b = this.win.getBounds();
    const next = keepOnScreen({ ...rect(b), x: b.x + Math.round(dx), y: b.y + Math.round(dy) }, workAreas());
    this.win.setPosition(next.x, next.y);
    this.syncGuide();
  }

  private savePosition(): void {
    if (!this.alive) return;
    const b = this.win.getBounds();
    const id = screen.getDisplayMatching(b).id;
    const monitor = Math.max(0, screen.getAllDisplays().findIndex((d) => d.id === id));
    this.bus.command({ cmd: 'setHudPosition', x: b.x, y: b.y, monitor });
  }

  private toggle(): void {
    if (!this.alive) return;
    this.visible = !this.visible;
    if (this.visible) this.win.showInactive();
    else this.win.hide();
    this.syncGuide();
  }

  /** The guide is open while the HUD is visible and the setting asks for it, and sits by the HUD. */
  private syncGuide(): void {
    if (!this.alive || !this.visible || !this.settings.hud.guide) {
      this.guide.close();
      return;
    }
    const hud = rect(this.win.getBounds());
    const display = rect(screen.getDisplayMatching(hud).workArea);
    this.guide.show(placeGuide(hud, GUIDE_SIZE, this.settings.hud.corner, display));
  }

  private popupMenu(): void {
    if (!this.alive) return;
    const displays = screen.getAllDisplays().map((d) => rect(d.bounds));
    const menu = Menu.buildFromTemplate(hudMenuTemplate(this.settings, displays, (c) => this.bus.command(c)));
    // On Windows the menu needs a focusable window while it is open.
    if (IS_WINDOWS) this.win.setFocusable(true);
    menu.popup({
      window: this.win,
      callback: () => { if (IS_WINDOWS && this.alive) this.win.setFocusable(false); },
    });
  }
}
