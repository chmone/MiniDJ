import { expect, test } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeDir } from '../../support/removeDir';

// The test launcher removes a dead app's data folder with this: it must give up in bounded time.

test('a folder that can be removed at once is removed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-rm-')); mkdirSync(join(dir, 'a', 'b'), { recursive: true }); writeFileSync(join(dir, 'a', 'b', 'f'), 'x');
  expect(await removeDir(dir)).toBeNull(); expect(existsSync(dir)).toBe(false);
});

test('a removal that fails a few times is tried again until it works', async () => {
  let calls = 0;
  const result = await removeDir('/x', { everyMs: 10, remove: async () => { if (++calls < 3) throw Object.assign(new Error('ENOTEMPTY'), { code: 'ENOTEMPTY' }); } });
  expect(result).toBeNull(); expect(calls).toBe(3);
});

test('a removal that keeps failing gives up at the limit with the last error, and never rejects', async () => {
  let calls = 0; const t0 = Date.now();
  const result = await removeDir('/x', { limitMs: 1000, everyMs: 100, remove: async () => { calls++; throw new Error(`try ${calls}`); } });
  const elapsed = Date.now() - t0;
  expect(result?.message).toBe(`try ${calls}`); expect(calls).toBeGreaterThanOrEqual(2);
  // Never longer than the limit, however deep the tree (the slack is for a busy machine).
  expect(elapsed).toBeLessThan(1000 + 2000);
});

// Where an immutable folder can be made (Linux, as root), the real thing: a removal that always
// fails, two levels deep. Node's own retries took 40 s here for what was meant as five.
const immutable = (() => {
  if (process.platform !== 'linux') return null;
  const dir = mkdtempSync(join(tmpdir(), 'minidj-rm-')); const stuck = join(dir, 'a', 'stuck'); mkdirSync(stuck, { recursive: true });
  return spawnSync('chattr', ['+i', stuck]).status === 0 ? { dir, stuck } : null;
})();

test.skipIf(immutable === null)('a folder that cannot be removed is given up on within about five seconds', async () => {
  const t0 = Date.now();
  try {
    const result = await removeDir(immutable!.dir);
    expect(result).not.toBeNull();
    expect(Date.now() - t0).toBeLessThan(5000 + 2000);
  } finally {
    spawnSync('chattr', ['-i', immutable!.stuck]);
    await removeDir(immutable!.dir);
  }
});
