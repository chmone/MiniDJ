import { BrowserWindow, dialog, Menu, screen, type MenuItemConstructorOptions, type MessageBoxOptions, type Rectangle } from 'electron';
import { EventEmitter } from 'node:events';
import type { Settings } from '../../shared/settings';
import { lookAheadOn } from '../../shared/lookAhead';
import type { AppState, RecordState, RoutingState } from '../../shared/state';
import type { LiveState } from '../../shared/stream';
import type { AppCommand, Bus } from '../bus';
import { liveMenuItems } from '../stream/liveMenu';
import type { QuitState } from '../quitState';
import { insertBeforeQuit, updateMenuItem, type UpdateMenuItem, type UpdateSource } from '../update/updateMenu';
import { monitorLabels } from '../settingsInfoFeed';
import { followLookAheadBounds, keepOnScreen, placeGuide, placeHud, resizeKeepingCorner, savedPosition, type Rect } from '../hudPlacement';
import { GUIDE_SIZE, GuideWindow } from './guideWindow';
import { IS_WINDOWS, uiWindowOptions, type UiLink } from './uiLink';

const OPACITY_PERCENTS = [100, 90, 80, 70, 60, 50, 40, 30, 20] as const;

/** What the menu's routing items depend on: the routing state and the platform. */
export interface RoutingMenu { state: RoutingState; windows: boolean }

/**
 * The routing items: the switch, which is off and cannot be used while MiniDJ may not use the cable;
 * on Windows the pages that can help; and where running Setup again is the way on, how to do that:
 * on every platform while MiniDJ may not use the cable, and on Windows when the cable is missing.
 */
function routingItems(s: Settings, r: RoutingMenu, send: (c: AppCommand) => void): MenuItemConstructorOptions[] {
  const notSetUp = r.state.problem === 'not-set-up';
  const items: MenuItemConstructorOptions[] = [
    { type: 'separator' },
    { label: 'Send apps through MiniDJ', type: 'checkbox', checked: s.routingOn && !notSetUp, enabled: !notSetUp, click: () => send({ cmd: 'setRouting', on: !s.routingOn }) },
  ];
  if (r.windows) items.push({ label: 'Open Windows volume mixer', click: () => send({ cmd: 'openVolumeMixer' }) });
  if (notSetUp || (r.windows && r.state.problem === 'no-cable')) items.push({ label: 'Set up the audio cable…', click: () => send({ cmd: 'cableSetupHelp' }) });
  if (r.windows && r.state.problem === 'mic-blocked') items.push({ label: 'Allow microphone access…', click: () => send({ cmd: 'openMicPrivacy' }) });
  return items;
}

/**
 * The HUD's right-click menu for the settings `s` and the attached displays; every item sends a
 * command. With `routing`, it also has the routing items. The Go Live group follows `live` (off when absent).
 */
export function hudMenuTemplate(s: Settings, displays: Rect[], send: (c: AppCommand) => void, routing?: RoutingMenu, live?: LiveState, record?: RecordState, lookAhead = false): MenuItemConstructorOptions[] {
  const percent = Math.round(s.hud.opacity * 100);
  return [
    { label: 'Settings…', click: () => send({ cmd: 'showSettings' }) },
    { type: 'separator' },
    { label: 'Keypad keys', type: 'checkbox', checked: s.keypadSwitchOn, click: () => send({ cmd: 'setKeypadSwitch', on: !s.keypadSwitchOn }) },
    { label: 'Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24', type: 'checkbox', checked: s.macroKeys, click: () => send({ cmd: 'setMacroKeys', on: !s.macroKeys }) },
    { type: 'separator' },
    { label: 'Compact view', type: 'radio', checked: s.hud.view === 'compact', click: () => { if (s.hud.view !== 'compact') send({ cmd: 'toggleHudView' }); } },
    { label: 'Large view', type: 'radio', checked: s.hud.view === 'large', click: () => { if (s.hud.view !== 'large') send({ cmd: 'toggleHudView' }); } },
    { type: 'separator' },
    { label: 'Anchor bottom left', type: 'radio', checked: s.hud.corner === 'bottom-left', click: () => send({ cmd: 'setCorner', corner: 'bottom-left' }) },
    { label: 'Anchor bottom right', type: 'radio', checked: s.hud.corner === 'bottom-right', click: () => send({ cmd: 'setCorner', corner: 'bottom-right' }) },
    {
      label: 'Monitor',
      submenu: monitorLabels(displays).map((label, index) => ({
        label, type: 'checkbox' as const, checked: s.hud.monitor === index,
        click: () => send({ cmd: 'setMonitor', index }),
      })),
    },
    {
      label: 'Opacity',
      submenu: OPACITY_PERCENTS.map((p) => ({
        label: `${p}%`, type: 'checkbox' as const, checked: percent === p, click: () => send({ cmd: 'setOpacity', value: p / 100 }),
      })),
    },
    // The tape's choices.
    { type: 'separator' },
    {
      label: 'When a loop ends',
      submenu: [
        { label: 'Rejoin Spotify', type: 'radio' as const, checked: s.loopEnd === 'rejoin', click: () => send({ cmd: 'setLoopEnd', end: 'rejoin' }) },
        { label: 'Carry on from the loop', type: 'radio' as const, checked: s.loopEnd === 'continue', click: () => send({ cmd: 'setLoopEnd', end: 'continue' }) },
      ],
    },
    { label: 'Hold effects stay on after a double press', type: 'checkbox', checked: s.holdLatch, click: () => send({ cmd: 'setHoldLatch', on: !s.holdLatch }) },
    { label: 'Look-ahead', type: 'checkbox', checked: lookAhead, click: () => send({ cmd: 'setLookAhead', on: !lookAhead }) },
    ...(routing ? routingItems(s, routing, send) : []),
    // Streaming (Go Live).
    { type: 'separator' },
    ...liveMenuItems(live).map((i): MenuItemConstructorOptions => ({ label: i.label, click: () => send(i.command) })),
    record?.on ? { label: 'Stop recording', click: () => send({ cmd: 'stopRecording' }) } : { label: 'Start recording', click: () => send({ cmd: 'startRecording' }) },
    { type: 'separator' },
    { label: 'Show keybinds', type: 'checkbox', checked: s.hud.guide, click: () => send({ cmd: 'showGuide', show: !s.hud.guide }) },
    { label: 'Hide to tray', click: () => send({ cmd: 'toggleHud' }) },
    { label: 'Quit MiniDJ', click: () => send({ cmd: 'quit' }) },
  ];
}

/** The HUD's menu with the update item just before Quit MiniDJ (a separator before it); `items` itself where updates are off. */
export function hudMenuWithUpdate(items: MenuItemConstructorOptions[], update: UpdateMenuItem | null, send: (c: AppCommand) => void): MenuItemConstructorOptions[] {
  if (!update) return items;
  const { command } = update;
  return insertBeforeQuit(items, { label: update.label, enabled: update.enabled, click: () => { if (command) send(command); } }, { type: 'separator' });
}

const rect = (r: Rectangle): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });
const workAreas = (): Rect[] => screen.getAllDisplays().map((d) => rect(d.workArea));

/**
 * The corner HUD and, with it, the keybind guide. Follows the settings (view, opacity, corner,
 * monitor, guide) and display changes, hides and shows on `toggleHud`, moves with drags and saves
 * where it was dropped. Closing the window (by the user or the system) hides it instead, unless the
 * app or the session is ending; a window that was destroyed all the same is made again on the
 * next show. Emits 'visibility' (a boolean) whenever it becomes hidden or shown, however that
 * happened. It never touches the engine.
 */
export class HudWindow extends EventEmitter {
  private win: BrowserWindow;
  private settings: Settings;
  private shown = true;
  private lookAhead = false;
  /** Where the window was before look-ahead grew it, and where growing put it. */
  private grown: { before: Rect; after: Rect } | null = null;
  private readonly guide: GuideWindow;

  constructor(private readonly bus: Bus, private readonly link: UiLink, settings: Settings, private readonly quit: QuitState, private readonly updates: UpdateSource | null = null) {
    super();
    this.settings = settings;
    this.guide = new GuideWindow(link, bus, settings, quit);
    this.win = this.create();
    bus.on('settings', (next: Settings) => this.follow(next));
    bus.on('app', (a: AppState) => this.followLookAhead(lookAheadOn(a.engine)));
    bus.on('command', (c: AppCommand) => { if (c.cmd === 'toggleHud') this.toggle(); });
    screen.on('display-removed', () => this.replace());
    screen.on('display-metrics-changed', () => this.replace());
    this.syncGuide();
  }

  private create(): BrowserWindow {
    const win = new BrowserWindow(uiWindowOptions(placeHud(this.settings.hud, workAreas(), this.lookAhead)));
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setOpacity(this.settings.hud.opacity);
    this.quit.watchWindow(win);
    win.once('ready-to-show', () => { if (this.visible && !win.isDestroyed()) win.showInactive(); });
    win.on('close', (e) => {
      if (!this.quit.mayPreventClose()) return;
      e.preventDefault();
      if (this.visible) this.toggle();
    });
    win.once('closed', () => {
      if (this.win !== win) return;
      this.setShown(false);
      this.guide.close();
    });
    this.link.attach(win.webContents, {
      dragBy: (dx, dy) => this.dragBy(dx, dy),
      dragEnd: () => this.savePosition(),
      contextMenu: () => this.popupMenu(),
      owner: win,
      columns: true,
    });
    win.loadURL('app://minidj/hud/index.html').catch((e: unknown) => console.error('HUD window: could not load', e));
    return win;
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
      this.moveTo(placeHud(hud, workAreas(), this.lookAhead));
    } else if (hud.view !== prev.view) {
      const bounds = this.win.getBounds();
      this.moveTo(resizeKeepingCorner(bounds, hud.view, hud.corner, rect(screen.getDisplayMatching(bounds).workArea), this.lookAhead));
      // A dragged position is kept up to date with the new size. Deferred, so this settings
      // change reaches every listener before the next one starts.
      if (hud.x !== null) setImmediate(() => this.savePosition());
    }
    if (hud.guide !== prev.guide) this.syncGuide();
  }

  /**
   * The strip appears or goes: the window grows or shrinks upward from its anchored corner. Nothing is saved:
   * the bottom edge is the same, unless growing near the top of the display moved it; then shrinking puts the
   * window back where it was, if it has not moved since.
   */
  private followLookAhead(on: boolean): void {
    if (on === this.lookAhead) return;
    this.lookAhead = on;
    if (!this.alive) return;
    const bounds = this.win.getBounds();
    const { view, corner } = this.settings.hud;
    const grown = this.grown;
    this.grown = null;
    this.moveTo(followLookAheadBounds(rect(bounds), view, corner, rect(screen.getDisplayMatching(bounds).workArea), on, grown));
    if (on) this.grown = { before: rect(bounds), after: rect(this.win.getBounds()) };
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
    const pos = savedPosition(rect(b), this.settings.hud.view, this.lookAhead);
    const id = screen.getDisplayMatching(b).id;
    const monitor = Math.max(0, screen.getAllDisplays().findIndex((d) => d.id === id));
    this.bus.command({ cmd: 'setHudPosition', x: pos.x, y: pos.y, monitor });
  }

  /** Whether the HUD is meant to be on screen. */
  get visible(): boolean {
    return this.shown;
  }

  /** Shows a message box: attached to the HUD while its window is there, on its own otherwise. */
  async showMessage(options: MessageBoxOptions): Promise<void> {
    if (this.alive) await dialog.showMessageBox(this.win, options);
    else await dialog.showMessageBox(options);
  }

  private setShown(v: boolean): void {
    if (v === this.shown) return;
    this.shown = v;
    this.emit('visibility', v);
  }

  private toggle(): void {
    this.setShown(!this.shown);
    if (!this.alive) {
      // Destroyed after all: a new window shows itself once it is ready.
      if (this.visible) this.win = this.create();
    } else if (this.visible) {
      this.win.showInactive();
    } else {
      this.win.hide();
    }
    this.syncGuide();
  }

  /** After a display change, the same placement rule as at start: a lost position falls back to the anchor. */
  private replace(): void {
    if (!this.alive) return;
    const to = placeHud(this.settings.hud, workAreas(), this.lookAhead);
    const b = this.win.getBounds();
    if (to.x !== b.x || to.y !== b.y || to.width !== b.width || to.height !== b.height) this.moveTo(to);
    else this.syncGuide();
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
    const routing: RoutingMenu = { state: this.bus.appState.routing, windows: IS_WINDOWS };
    const send = (c: AppCommand) => this.bus.command(c);
    const menu = Menu.buildFromTemplate(hudMenuWithUpdate(
      hudMenuTemplate(this.settings, displays, send, routing, this.bus.appState.live, this.bus.appState.record, this.lookAhead),
      this.updates ? updateMenuItem(this.updates.state) : null, send));
    // On Windows the menu needs a focusable window while it is open.
    if (IS_WINDOWS) this.win.setFocusable(true);
    menu.popup({
      window: this.win,
      callback: () => { if (IS_WINDOWS && this.alive) this.win.setFocusable(false); },
    });
  }
}
