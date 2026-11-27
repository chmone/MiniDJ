import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** How to run the helper: `command` with `prefix` before the helper's own arguments, and extra environment. */
export interface HelperCommand { command: string; prefix: string[]; env: Record<string, string> }

const EXE = 'minidj-helper.exe';

/**
 * Where the helper is. `MINIDJ_HELPER` wins: a path ending `.mjs` is a script run by this
 * executable acting as Node (tests use a fake helper this way), anything else is run itself. Else,
 * on Windows only, the copy packaged with the app, then the one built in the source tree. Else null.
 */
export function resolveHelper(env: NodeJS.ProcessEnv, resourcesPath: string, appPath: string, platform: NodeJS.Platform): HelperCommand | null {
  const override = env.MINIDJ_HELPER;
  if (override) {
    if (override.toLowerCase().endsWith('.mjs')) return { command: process.execPath, prefix: [override], env: { ELECTRON_RUN_AS_NODE: '1' } };
    return { command: override, prefix: [], env: {} };
  }
  if (platform !== 'win32') return null;
  for (const candidate of [join(resourcesPath, 'bin', EXE), join(appPath, 'native', 'helper', 'target', 'release', EXE)]) {
    if (existsSync(candidate)) return { command: candidate, prefix: [], env: {} };
  }
  return null;
}
