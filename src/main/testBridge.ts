// Loaded only when MINIDJ_TEST=1: gives app tests a handle on the main process's objects.
import type { Bus } from './bus';
import type { SettingsStore } from './settingsStore';
import type { GoLive } from './stream/goLive';
import type { HudWindow } from './windows/hudWindow';

declare global {
  var __minidj: { bus: Bus; settings: SettingsStore; userData: string; hud?: HudWindow; goLive?: GoLive } | undefined;
}

export function installTestBridge(bus: Bus, settings: SettingsStore, userData: string): void {
  globalThis.__minidj = { bus, settings, userData };
}
