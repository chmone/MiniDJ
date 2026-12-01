import type { ReactNode } from 'react';
import type { AppCommand } from '../../main/bus';
import type { Settings } from '../../shared/settings';
import type { SettingsInfo } from '../../shared/settingsInfo';
import type { SettingsPatch } from '../../shared/settingsPatch';
import type { AppState } from '../../shared/state';
import { aboutSection } from './sections/about';
import { appsSection } from './sections/apps';
import { feelSection } from './sections/feel';
import { generalSection } from './sections/general';
import { keysSection } from './sections/keys';
import { loopsSection } from './sections/loops';
import { recordingSection } from './sections/recording';
import { soundSection } from './sections/sound';
import { streamingSection } from './sections/streaming';

/**
 * What every section is given: the stored settings, what the window is told beyond them (null until it
 * has been), the app state (null until it has come), `patch` for any change of the settings (applied
 * whole or ignored whole by the main process, which then sends the settings as stored) and `send` for
 * the commands that do more than set a field.
 */
export interface SectionProps {
  settings: Settings;
  info: SettingsInfo | null;
  state: AppState | null;
  patch(p: SettingsPatch): void;
  send(c: AppCommand): void;
}

export interface SettingsSection {
  id: string;
  title: string;
  Component: (p: SectionProps) => ReactNode;
}

/**
 * The sections down the page's left, in this order. A section is a file in `./sections` and one line
 * here; its fields need nothing more than `patch` once `sanitizeSettings` keeps them.
 */
export const SECTIONS: readonly SettingsSection[] = [
  keysSection,
  feelSection,
  soundSection,
  appsSection,
  recordingSection,
  loopsSection,
  streamingSection,
  generalSection,
  aboutSection,
];
