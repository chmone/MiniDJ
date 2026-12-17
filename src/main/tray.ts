import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { existsSync } from 'node:fs';
import type { EventEmitter } from 'node:events';
import { lookAheadOn } from '../shared/lookAhead';
import type { AppState } from '../shared/state';
import { recordTime, statusText } from '../shared/status';
import type { AppCommand, Bus } from './bus';
import { liveMenuItems } from './stream/liveMenu';
import { insertBeforeQuit, updateMenuItem, UPDATE_READY_TIP, type UpdateMenuItem, type UpdateSource } from './update/updateMenu';

export interface TrayMenuItem {
  label: string;
  type?: 'checkbox' | 'separator';
  checked?: boolean;
  enabled?: boolean;
  command?: AppCommand;
}

const SEP: TrayMenuItem = { label: '', type: 'separator' };

/**
 * The tray menu's groups, in order: the HUD and Settings; Go Live; recording; Look-ahead; the keypad and the
 * key guide; Quit MiniDJ. No label carries a running time.
 */
export function trayGroups(s: AppState, hudVisible: boolean): TrayMenuItem[][] {
  return [
    [
      { label: hudVisible ? 'Hide HUD' : 'Show HUD', command: { cmd: 'toggleHud' } },
      { label: 'Settings…', command: { cmd: 'showSettings' } },
    ],
    // Streaming (Go Live).
    liveMenuItems(s.live),
    [
      s.record?.on ? { label: 'Stop recording', command: { cmd: 'stopRecording' } } : { label: 'Start recording', command: { cmd: 'startRecording' } },
      { label: 'Open the recordings folder', command: { cmd: 'showRecordings' } },
    ],
    [{ label: 'Look-ahead', type: 'checkbox', checked: lookAheadOn(s.engine), command: { cmd: 'setLookAhead', on: !lookAheadOn(s.engine) } }],
    [
      { label: 'Keypad keys', type: 'checkbox', checked: s.keypad.switchOn, command: { cmd: 'toggleKeypadSwitch' } },
      { label: 'Show keybinds', command: { cmd: 'showGuide', show: true } },
    ],
    [{ label: 'Quit MiniDJ', command: { cmd: 'quit' } }],
  ];
}

/** The tray menu for the app state `s` and whether the HUD is showing. A separator has an empty label. */
export function buildTrayMenu(s: AppState, hudVisible: boolean, update: UpdateMenuItem | null = null): TrayMenuItem[] {
  const menu = trayGroups(s, hudVisible).flatMap((g, i) => (i === 0 ? g : [SEP, ...g]));
  if (!update) return menu;
  const item: TrayMenuItem = { label: update.label, enabled: update.enabled, ...(update.command ? { command: update.command } : {}) };
  return insertBeforeQuit(menu, item, SEP);
}

/**
 * The tray icon's tooltip: the app's name, what the music is doing, the listener count while live and
 * the recording time while recording (short enough for the 127 characters Windows shows).
 */
export function trayToolTip(s: AppState, updateReady = false): string {
  const live = s.live?.status === 'live' ? ` · LIVE ${s.live.listeners}` : '';
  const rec = s.record?.on ? ` · REC ${recordTime(s.record.seconds)}` : '';
  return `MiniDJ · ${statusText(s)}${live}${rec}${updateReady ? UPDATE_READY_TIP : ''}`;
}

/** What the tray needs to know of the HUD: whether it shows, and when that changes. */
export type HudVisibility = Pick<EventEmitter, 'on'> & { readonly visible: boolean };

function template(items: TrayMenuItem[], send: (c: AppCommand) => void): MenuItemConstructorOptions[] {
  return items.map((i) => {
    if (i.type === 'separator') return { type: 'separator' as const };
    const { command } = i;
    return {
      label: i.label,
      ...(i.type ? { type: i.type } : {}),
      ...(i.checked !== undefined ? { checked: i.checked } : {}),
      ...(i.enabled !== undefined ? { enabled: i.enabled } : {}),
      click: () => { if (command) send(command); },
    };
  });
}

/**
 * Puts the app's icon in the tray, with a menu that follows the app state and the HUD, every item
 * sending its command through the bus; a click on the icon toggles the HUD. A platform without a
 * tray, or a missing icon file, only logs a warning: nothing else depends on the tray.
 */
export function createTray(bus: Bus, iconPath: string, hud: HudVisibility, updates?: UpdateSource): void {
  try {
    if (!existsSync(iconPath)) {
      console.warn(`Tray: the icon file ${iconPath} is missing; running without a tray`);
      return;
    }
    const tray = new Tray(nativeImage.createFromPath(iconPath));
    const tipNow = () => trayToolTip(bus.appState, updates?.state.status === 'ready');
    let toolTip = tipNow();
    tray.setToolTip(toolTip);
    let lastKey = '';
    const refresh = () => {
      const tip = tipNow();
      if (tip !== toolTip) { toolTip = tip; tray.setToolTip(tip); }
      const items = buildTrayMenu(bus.appState, hud.visible, updates ? updateMenuItem(updates.state) : null);
      const key = JSON.stringify(items);
      if (key === lastKey) return;
      lastKey = key;
      tray.setContextMenu(Menu.buildFromTemplate(template(items, (c) => bus.command(c))));
    };
    refresh();
    bus.on('app', refresh);
    hud.on('visibility', refresh);
    updates?.on('state', refresh);
    tray.on('click', () => bus.command({ cmd: 'toggleHud' }));
  } catch (e) {
    console.warn('Tray: could not be created; running without a tray', e);
  }
}
