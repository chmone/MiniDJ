import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FAKE_VERSION, createFakeUpdater, type FakeUpdaterRecord } from '../../../src/main/update/fakeUpdater';

function rig() {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-fake-updater-')), 'updater.json');
  const app = new EventEmitter(); const env: NodeJS.ProcessEnv = { MINIDJ_TEST: '1', PATH: '/bin' };
  const u = createFakeUpdater(file, app, env);
  return { app, env, u, read: () => JSON.parse(readFileSync(file, 'utf8')) as FakeUpdaterRecord };
}
const download = async (u: ReturnType<typeof rig>['u']) => { const r = await u.checkForUpdates(); await r?.downloadPromise; };

test('a check finds 9.9.9 and downloads it, telling it as electron-updater does', async () => {
  const r = rig(); expect(r.read()).toEqual({ checks: 0, installs: [] }); expect(FAKE_VERSION).toBe('9.9.9');
  const seen: string[] = [];
  for (const e of ['update-available', 'download-progress', 'update-downloaded'] as const) r.u.on(e, (a) => seen.push(`${e} ${JSON.stringify(a)}`));
  await download(r.u);
  expect(seen).toEqual(['update-available {"version":"9.9.9"}', 'download-progress {"percent":50}', 'update-downloaded {"version":"9.9.9"}']);
  expect(r.read().checks).toBe(1);
});

test('install records its two switches and the MINIDJ_ variables still set, and starts once', async () => {
  const r = rig(); await download(r.u);
  delete r.env.MINIDJ_TEST; r.env.MINIDJ_LEFT_OVER = 'x';
  expect(r.u.install(true, true)).toBe(true); expect(r.u.install(true, false)).toBe(false);
  r.app.emit('quit', {}, 0);
  expect(r.read().installs).toMatchObject([{ silent: true, forceRun: true, minidjVars: ['MINIDJ_LEFT_OVER'], atQuit: false }]);
});

test('at the quit it installs a downloaded update, silently and without the restart switch, unless that was turned off', async () => {
  const a = rig(); await download(a.u); a.app.emit('quit', {}, 0);
  expect(a.read().installs).toMatchObject([{ silent: true, forceRun: false, minidjVars: ['MINIDJ_TEST'], atQuit: true }]);
  const b = rig(); await download(b.u); b.u.autoInstallOnAppQuit = false; b.app.emit('quit', {}, 0); expect(b.read().installs).toEqual([]);
  const c = rig(); await download(c.u); c.app.emit('quit', {}, 1); expect(c.read().installs).toEqual([]);
  const d = rig(); d.app.emit('quit', {}, 0); expect(d.read().installs).toEqual([]); expect(d.u.install(true, true)).toBe(false);
});
