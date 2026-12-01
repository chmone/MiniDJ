import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { STAGING_ID_SENT, loadUpdater } from '../../../src/main/update/loadUpdater';

test('a test run that names a stand-in gets it, and nothing loads where updates are off', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-load-')), 'updater.json'); const app = new EventEmitter();
  const u = await loadUpdater({ kind: 'fake', file }, app, () => {});
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ checks: 0, installs: [] });
  expect([u.autoDownload, u.autoInstallOnAppQuit]).toEqual([true, true]);
  await expect(loadUpdater({ kind: 'off' }, app, () => {})).rejects.toThrow('updates are off here');
  expect(STAGING_ID_SENT).toBe('00000000-0000-0000-0000-000000000000');
});
