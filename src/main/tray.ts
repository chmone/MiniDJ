import { Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import { existsSync } from 'node:fs';
import type { EventEmitter } from 'node:events';
import type { AppState } from '../shared/state';
import { statusText } from '../shared/status';
import type { AppCommand, Bus } from './bus';
import { liveMenuItems } from './stream/liveMenu';

export interface TrayMenuItem {
  label: string;
  type?: 'checkbox' | 'separator';
  checked?: boolean;
  command?: AppCommand;
}

/** The tray menu for the app state `s` and whether the HUD is showing. A separator has an empty label. */
export function buildTrayMenu(s: AppState, hudVisible: boolean): TrayMenuItem[] {
  return [
    { label: hudVisible ? 'Hide HUD' : 'Show HUD', command: { cmd: 'toggleHud' } },
    { label: 'Keypad keys', type: 'checkbox', checked: s.keypad.switchOn, command: { cmd: 'toggleKeypadSwitch' } },
    // Streaming (Go Live).
    { label: '', type: 'separator' },
    ...liveMenuItems(s.live),
    { label: '', type: 'separator' },
    { label: 'Show keybinds', command: { cmd: 'showGuide', show: true } },
    { label: '', type: 'separator' },
    { label: 'Quit MiniDJ', command: { cmd: 'quit' } },
  ];
}

/**
 * The tray icon's tooltip: the app's name, what the music is doing and, while live, the listener count (short
 * enough for the 127 characters Windows shows).
 */
export function trayToolTip(s: AppState): string {
  const live = s.live?.status === 'live' ? ` · LIVE ${s.live.listeners}` : '';
  return `MiniDJ · ${statusText(s)}${live}`;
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
      click: () => { if (command) send(command); },
    };
  });
}

/**
 * Puts the app's icon in the tray, with a menu that follows the app state and the HUD, every item
 * sending its command through the bus; a click on the icon toggles the HUD. A platform without a
 * tray, or a missing icon file, only logs a warning: nothing else depends on the tray.
 */
export function createTray(bus: Bus, iconPath: string, hud: HudVisibility): void {
  try {
    if (!existsSync(iconPath)) {
      console.warn(`Tray: the icon file ${iconPath} is missing; running without a tray`);
      return;
    }
    const tray = new Tray(nativeImage.createFromPath(iconPath));
    let toolTip = trayToolTip(bus.appState);
    tray.setToolTip(toolTip);
    let lastKey = '';
    const refresh = () => {
      const tip = trayToolTip(bus.appState);
      if (tip !== toolTip) { toolTip = tip; tray.setToolTip(tip); }
      const items = buildTrayMenu(bus.appState, hud.visible);
      const key = JSON.stringify(items);
      if (key === lastKey) return;
      lastKey = key;
      tray.setContextMenu(Menu.buildFromTemplate(template(items, (c) => bus.command(c))));
    };
    refresh();
    bus.on('app', refresh);
    hud.on('visibility', refresh);
    tray.on('click', () => bus.command({ cmd: 'toggleHud' }));
  } catch (e) {
    console.warn('Tray: could not be created; running without a tray', e);
  }
}
