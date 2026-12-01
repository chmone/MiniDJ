// Loaded only when MINIDJ_TEST=1: gives app tests a handle on the main process's objects.
import type { MessageBoxOptions } from 'electron';
import type { Bus } from './bus';
import type { Recorder } from './record/recorder';
import type { SettingsStore } from './settingsStore';
import type { GoLive } from './stream/goLive';
import type { UpdateService } from './update/updateService';
import type { HudWindow } from './windows/hudWindow';

declare global {
  /**
   * `messages`: the message boxes kept instead of shown (MINIDJ_TEST_DIALOGS=record); `opened`: the
   * addresses and folders kept instead of opened. Each is made when its first entry comes.
   */
  var __minidj: {
    bus: Bus; settings: SettingsStore; userData: string; hud?: HudWindow; goLive?: GoLive;
    messages?: MessageBoxOptions[]; opened?: string[]; recorder?: Recorder;
    /** Updates: the update service, set in every test run (its state is `off` unless the test asks for updates). */
    updates?: UpdateService;
  } | undefined;
}

export function installTestBridge(bus: Bus, settings: SettingsStore, userData: string): void {
  globalThis.__minidj = { bus, settings, userData };
}
