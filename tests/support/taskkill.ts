/** The part of a `spawnSync` result that `killedMiniDJ` reads. */
export interface TaskkillResult { error?: Error; status: number | null; stdout?: string | null; stderr?: string | null }

/**
 * Whether `taskkill /F /T /IM MiniDJ.exe` ended MiniDJ itself. Exit 0 is the plain case. Exit 128 is accepted
 * too: it means a child that could not be ended (e.g. one already on its way out) while the rest were. MiniDJ
 * itself is the root of the tree taskkill ended: the SUCCESS line whose parent is not among the PIDs it
 * terminated. Every process that could not be ended must be a child of an ended one. In the failing run every line named a parent, MiniDJ's own too:
 * "SUCCESS: The process with PID 9516 (child process of PID 7648) has been terminated." (7648 is the test runner).
 */
export function killedMiniDJ(r: TaskkillResult): boolean {
  if (r.error) return false;
  if (r.status === 0) return true;
  if (r.status !== 128) return false;
  const found = [...`${r.stdout ?? ''}${r.stderr ?? ''}`.matchAll(/SUCCESS: The process with PID (\d+)(?: \(child process of PID (\d+)\))? has been terminated/g)]
    .map((m) => ({ pid: m[1], parent: m[2] }));
  const ended = new Set(found.map((f) => f.pid));
  const root = found.some((f) => f.parent === undefined || !ended.has(f.parent));
  // A process that could not be ended is fine only inside the ended tree: its parent was itself ended. One whose parent was not ended (or is
  // not named) may be MiniDJ's own process surviving.
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const failed = [...text.matchAll(/ERROR: The process with PID (\d+)(?: \(child process of PID (\d+)\))? could not be terminated/g)];
  return root && failed.every((m) => m[2] !== undefined && ended.has(m[2]));
}
