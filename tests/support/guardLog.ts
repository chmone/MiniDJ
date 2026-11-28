import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the real guard wrote beside the beat file in an app's data folder (`guard.beat.log`): it writes
 * there only when it switched the cable off itself, so '' (no log) means it never acted. A folder with
 * no `guard.beat` is refused: the app ran no guard there, or it is not the app's folder, and a missing
 * log would then only say that the wrong place was looked in. A log that is there but cannot be read is
 * an error too.
 */
export function readGuardLog(userData: string): string {
  const beat = join(userData, 'guard.beat');
  if (!existsSync(beat)) throw new Error(`there is no guard.beat in ${userData}: the app ran no guard there, or this is not its data folder`);
  try {
    return readFileSync(`${beat}.log`, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw e;
  }
}
