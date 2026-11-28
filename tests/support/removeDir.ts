import { rm } from 'node:fs/promises';

/** How long removing a dead app's data folder is tried for, and how long it waits between tries. */
export const REMOVE_LIMIT_MS = 5000;
export const REMOVE_EVERY_MS = 250;

/**
 * Removes `dir` and everything in it, trying the whole tree again every `everyMs` until `limitMs`
 * have passed, and resolves with null once it is gone or with the last error. It never rejects.
 *
 * Node's own `maxRetries` is not used: it retries at every level of the tree with a growing delay,
 * so the wait multiplies with the tree's depth (measured: `maxRetries: 6, retryDelay: 240`, meant
 * as five seconds, gave up after 40 s on a folder two levels deep).
 */
export async function removeDir(dir: string, o: { limitMs?: number; everyMs?: number; remove?: (dir: string) => Promise<void> } = {}): Promise<Error | null> {
  const { limitMs = REMOVE_LIMIT_MS, everyMs = REMOVE_EVERY_MS, remove = (d) => rm(d, { recursive: true, force: true }) } = o;
  const deadline = Date.now() + limitMs;
  for (;;) {
    try {
      await remove(dir);
      return null;
    } catch (e) {
      if (Date.now() + everyMs > deadline) return e instanceof Error ? e : new Error(String(e));
      await new Promise((r) => setTimeout(r, everyMs));
    }
  }
}
