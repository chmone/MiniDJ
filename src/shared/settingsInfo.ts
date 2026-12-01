import type { SoundApp } from '../main/soundApps';

/** What the settings window is told beyond the settings. */
export interface SettingsInfo {
  version: string;
  windows: boolean;
  inputs: string[];
  outputs: string[];
  outputMissing: boolean;
  apps: SoundApp[];
  appsListable: boolean;
  displays: string[];
  cornerHudFile: boolean;
}
