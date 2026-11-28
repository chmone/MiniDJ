import type { MessageBoxOptions } from 'electron';
import { join } from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/settings';

/**
 * Whether MiniDJ may switch and use the cable. Setup asks before MiniDJ manages a cable that was
 * already on the PC, and records a yes with an empty marker file in the install folder (see
 * installer/minidj.nsh). A development run (not packaged) may use the cable. Only a test run
 * (MINIDJ_TEST=1) can say otherwise, with MINIDJ_CABLE_CONSENT set to 0 or 1.
 */
export function mayUseCable(o: { env: NodeJS.ProcessEnv; packaged: boolean; resourcesPath: string; exists: (path: string) => boolean }): boolean {
  const told = o.env.MINIDJ_TEST === '1' ? o.env.MINIDJ_CABLE_CONSENT : undefined;
  if (told === '0' || told === '1') return told === '1';
  if (!o.packaged) return true;
  return o.exists(join(o.resourcesPath, 'vbcable', 'managed-by-minidj'));
}

/**
 * The input the engine is given: the setting, except that without consent the default setting (the
 * cable) selects no input. MiniDJ does not listen to a cable it was told to leave alone, but an input
 * the user chose by changing the setting is used.
 */
export function engineInputMatch(setting: string, mayUse: boolean): string {
  return !mayUse && setting === DEFAULT_SETTINGS.musicInputMatch ? '' : setting;
}

/** What "Set up the audio cable…" shows: running Setup again is how MiniDJ comes to a cable it may use. */
export const CABLE_SETUP_HELP: MessageBoxOptions = {
  type: 'info',
  buttons: ['OK'],
  message: 'MiniDJ is not using the VB-CABLE audio driver on this PC, so Spotify does not play through MiniDJ.\n\nRun MiniDJ Setup again. It installs VB-CABLE, or asks whether MiniDJ may use the one that is already there.',
};
