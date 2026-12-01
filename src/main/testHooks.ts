// The test settings that are read before anything else of the app runs. Like every MINIDJ_* test
// setting, they count only in a test run (MINIDJ_TEST=1, which the test launcher sets): an installed
// MiniDJ never takes its data folder or its helper from whatever happens to be in its environment.

import { join } from 'node:path';

const testRun = (env: NodeJS.ProcessEnv): boolean => env.MINIDJ_TEST === '1';

/** The folder recordings go to in a test run (MINIDJ_MUSIC_DIR); null outside one, or when none is asked for. */
export function testMusicDir(env: NodeJS.ProcessEnv): string | null {
  return testRun(env) && env.MINIDJ_MUSIC_DIR ? env.MINIDJ_MUSIC_DIR : null;
}

/**
 * The Corner HUD's settings file. In a test run it is in the folder MINIDJ_CORNER_HUD_DIR names, and a
 * test run without one has no Corner HUD at all; outside a test run it is in the user's data folder.
 */
export function cornerHudFile(env: NodeJS.ProcessEnv, appData: string): string | null {
  if (testRun(env)) return env.MINIDJ_CORNER_HUD_DIR ? join(env.MINIDJ_CORNER_HUD_DIR, 'settings.json') : null;
  return join(appData, 'VoicemeeterCornerHUD', 'settings.json');
}

/** When to check whether the Corner HUD is running, in ms after start; a test run may name its own times. */
export function cornerHudChecks(env: NodeJS.ProcessEnv): number[] {
  const dflt = [5000, 60000];
  if (!testRun(env) || !env.MINIDJ_CORNER_HUD_CHECKS_MS) return dflt;
  const parts = env.MINIDJ_CORNER_HUD_CHECKS_MS.split(',').map((s) => s.trim());
  return parts.every((s) => /^\d+$/.test(s) && Number(s) <= 600000) ? parts.map(Number) : dflt;
}

/** In a test run, message boxes and opened addresses are recorded instead of shown (MINIDJ_TEST_DIALOGS=record). */
export function recordDialogs(env: NodeJS.ProcessEnv): boolean {
  return testRun(env) && env.MINIDJ_TEST_DIALOGS === 'record';
}

/** The data folder a test run asks for (MINIDJ_USER_DATA); null outside a test run, or when none is asked for. */
export function testUserData(env: NodeJS.ProcessEnv): string | null {
  return testRun(env) && env.MINIDJ_USER_DATA ? env.MINIDJ_USER_DATA : null;
}

/** The environment to look the helper up in: a stand-in helper (MINIDJ_HELPER) counts only in a test run. */
export function helperLookupEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (testRun(env) || env.MINIDJ_HELPER === undefined) return env;
  const { MINIDJ_HELPER: _ignored, ...rest } = env;
  return rest;
}
