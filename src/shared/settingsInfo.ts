import type { SoundApp } from '../main/soundApps';

/** What the settings window is told beyond the settings. */
export interface SettingsInfo {
  version: string;
  windows: boolean;
  inputs: string[];
  outputs: string[];
  outputMissing: boolean;
  /** The chosen output is listed but stopped working: the Windows default plays until Windows reports a change in its devices. */
  outputFailed: boolean;
  apps: SoundApp[];
  appsListable: boolean;
  displays: string[];
  cornerHudFile: boolean;
}
