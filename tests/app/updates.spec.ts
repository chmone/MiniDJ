import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FakeUpdaterRecord } from '../../src/main/update/fakeUpdater';
import type { UpdateState } from '../../src/main/update/updateService';
import { launchApp, type AppHandle } from '../support/launch';

// The stand-in updater (MINIDJ_FAKE_UPDATER, test mode only) finds 9.9.9 at a check and records each install with its
// switches. The fake helper routes Spotify, so that each quit has music to give back.
function rig() {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-updates-'));
  const state = join(dir, 'helper.json'); const updater = join(dir, 'updater.json'); const data = join(dir, 'data');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false }));
  return {
    data,
    env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_UPDATER: updater, MINIDJ_USER_DATA: data },
    helper: () => JSON.parse(readFileSync(state, 'utf8')) as { cable: string; calls: string[][]; guardEnds?: string[] },
    record: () => JSON.parse(readFileSync(updater, 'utf8')) as FakeUpdaterRecord,
    log: () => readFileSync(join(data, 'minidj.log'), 'utf8'),
  };
}
const READY: UpdateState = { status: 'ready', version: '9.9.9', percent: null };
/** MiniDJ running with Spotify routed, and 9.9.9 downloaded. */
async function readyApp(r: ReturnType<typeof rig>): Promise<AppHandle> {
  const h = await launchApp({ env: r.env });
  await expect.poll(() => r.helper().calls.some((c) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
  await h.main('__minidj.updates.checkNow()');
  await expect.poll(() => h.main<UpdateState>('__minidj.updates.state'), { timeout: 10000 }).toEqual(READY);
  return h;
}

test('without a feed or a stand-in, updates are off', async () => {
  const h = await launchApp();
  try { expect(await h.main<UpdateState>('__minidj.updates.state')).toEqual({ status: 'off', version: null, percent: null }); } finally { await h.close(); }
});

test('Restart to update gives the music back first, then starts Setup silently with the restart switch and no test settings', async () => {
  const r = rig(); const h = await readyApp(r);
  try {
    // Chosen twice, then Quit at once (Review Focus 5): one quit, one Setup.
    const exited = h.waitForExit();
    await h.main('(__minidj.bus.command({ cmd: "restartToUpdate" }), __minidj.bus.command({ cmd: "restartToUpdate" }), __minidj.bus.command({ cmd: "quit" }))');
    expect(await exited).toBe(0);
    const installs = r.record().installs;
    expect(installs).toMatchObject([{ silent: true, forceRun: true, minidjVars: [], atQuit: false }]);
    expect(r.helper().cable).toBe('off'); expect(r.helper().calls.map((c) => c.join(' '))).toContain('audio route clear --pid 10');
    expect(r.helper().guardEnds).toEqual(['stopped']);
    // The guard was told to stand down, the last step of giving the music back, before Setup was started.
    const beat = join(r.data, 'guard.beat');
    expect(readFileSync(beat, 'utf8')).toBe('stop'); expect(Math.floor(statSync(beat).mtimeMs)).toBeLessThanOrEqual(installs[0]!.atMs);
    const log = r.log();
    for (const line of ['Update: found 9.9.9; downloading it', 'Update: 9.9.9 is downloaded; it installs when MiniDJ restarts or quits', 'Update: installing 9.9.9 now (Restart to update)']) expect(log).toContain(line);
    expect(log).not.toContain('installs as MiniDJ quits');
  } finally { await h.close(); }
});

test('an update that is ready installs as MiniDJ quits, without the restart switch', async () => {
  const r = rig(); const h = await readyApp(r);
  try {
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); expect(await exited).toBe(0);
    expect(r.record().installs).toMatchObject([{ silent: true, forceRun: false, minidjVars: [], atQuit: true }]);
    expect(r.helper().cable).toBe('off');
    expect(r.log()).toContain('Update: 9.9.9 installs as MiniDJ quits');
  } finally { await h.close(); }
});

test('a quit asked for by a second launch (--quit) installs nothing, and the log says the update stays downloaded', async () => {
  const r = rig(); const h = await readyApp(r);
  try {
    const exited = h.waitForExit();
    const second = await launchApp({ env: r.env, args: ['--quit'], expectExit: true });
    expect(second.exitCode).toBe(0); expect(await exited).toBe(0);
    expect(r.record().installs).toEqual([]);
    expect(r.helper().cable).toBe('off');
    expect(r.log()).toContain('Update: 9.9.9 stays downloaded: Setup or the uninstaller asked MiniDJ to quit');
  } finally { await h.close(); }
});

// The controller's ruling on R-u18: whether a quit installs is decided when its shutdown steps end, so an update whose
// download finishes while an ordinary quit is giving the music back installs at that quit. A helper that takes 2 s to
// switch the cable off holds the steps at least that long; the check starts just before the quit, and its download (a
// few milliseconds) is done long before they end.
test('an update that finishes downloading while an ordinary quit gives the music back installs at that quit', async () => {
  const r = rig(); const slow = join(mkdtempSync(join(tmpdir(), 'minidj-slow-')), 'slow-helper.mjs');
  writeFileSync(slow, `if (process.argv.slice(2).join(' ') === 'audio cable off') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);\nawait import(${JSON.stringify(pathToFileURL(resolve('tests/support/fake-helper.mjs')).href)});\n`);
  const h = await launchApp({ env: { ...r.env, MINIDJ_HELPER: slow } });
  try {
    await expect.poll(() => r.helper().calls.some((c) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
    const exited = h.waitForExit(); const quitAt = Date.now();
    await h.main('(__minidj.updates.checkNow(), __minidj.bus.command({ cmd: "quit" }))');
    expect(await exited).toBe(0);
    // The steps did wait for the slow switch-off: MiniDJ ended no sooner than 2 s after the quit.
    expect(r.helper().calls.map((c) => c.join(' '))).toContain('audio cable off'); expect(Date.now() - quitAt).toBeGreaterThanOrEqual(2000);
    expect(r.record().installs).toMatchObject([{ silent: true, forceRun: false, minidjVars: [], atQuit: true }]);
    const log = r.log();
    for (const line of ['Update: 9.9.9 is downloaded; it installs when MiniDJ restarts or quits', 'Update: 9.9.9 installs as MiniDJ quits']) expect(log).toContain(line);
  } finally { await h.close(); }
});
