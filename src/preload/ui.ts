// Preload for the HUD, the keybind guide and the settings window: the only door between those pages and
// the main process.
// Callbacks receive plain data only; no Electron or Node object reaches the page.
import { contextBridge, ipcRenderer } from 'electron';
import type { AppCommand } from '../main/bus';
import type { UiKey } from '../main/keys/focusedKeySource';
import type { ActionEvent } from '../shared/actions';
import type { ColumnBatch } from '../shared/lookAhead';
import type { Settings } from '../shared/settings';
import type { SettingsInfo } from '../shared/settingsInfo';
import type { AppState } from '../shared/state';

/** One key of the guide's table: the key's id (as in the settings) and its action's label. */
export interface GuideKey { key: string; label: string }

export interface UiBridge {
  onState(cb: (s: AppState) => void): void;
  /** The HUD: each batch of band columns for the look-ahead strip, as the engine reports them. */
  onColumns(cb: (b: ColumnBatch) => void): void;
  onGuide(cb: (keys: GuideKey[]) => void): void;
  /** The settings window: the full settings, when its page loads and on every change. */
  onSettings(cb: (s: Settings) => void): void;
  /** The settings window: what it shows beyond the settings, when its page loads and whenever a part of it changes. */
  onInfo(cb: (i: SettingsInfo) => void): void;
  action(ev: ActionEvent): void;
  command(c: AppCommand): void;
  dragBy(dx: number, dy: number): void;
  dragEnd(): void;
  contextMenu(): void;
  key(e: UiKey): void;
  blurred(): void;
}

const bridge: UiBridge = {
  onState: (cb) => void ipcRenderer.on('ui:state', (_e, s: AppState) => cb(s)),
  onColumns: (cb) => void ipcRenderer.on('ui:columns', (_e, b: ColumnBatch) => cb(b)),
  onGuide: (cb) => void ipcRenderer.on('ui:guide', (_e, keys: GuideKey[]) => cb(keys)),
  onSettings: (cb) => void ipcRenderer.on('ui:settings', (_e, s: Settings) => cb(s)),
  onInfo: (cb) => void ipcRenderer.on('ui:info', (_e, i: SettingsInfo) => cb(i)),
  action: (ev) => ipcRenderer.send('ui:action', ev),
  command: (c) => ipcRenderer.send('ui:command', c),
  dragBy: (dx, dy) => ipcRenderer.send('ui:dragBy', dx, dy),
  dragEnd: () => ipcRenderer.send('ui:dragEnd'),
  contextMenu: () => ipcRenderer.send('ui:contextMenu'),
  key: (e) => ipcRenderer.send('ui:key', e),
  blurred: () => ipcRenderer.send('ui:blur'),
};

contextBridge.exposeInMainWorld('minidj', bridge);
