// Loaded only when MINIDJ_TEST=1: gives app tests a handle on the main process's objects.
import type { Bus } from './bus';
import type { SettingsStore } from './settingsStore';

declare global {
  var __minidj: { bus: Bus; settings: SettingsStore } | undefined;
}

export function installTestBridge(bus: Bus, settings: SettingsStore): void {
  globalThis.__minidj = { bus, settings };
}
