import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { MusicActionId } from '../../src/shared/actions';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const tap = async (h: AppHandle, id: MusicActionId) => { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); };
/** Continue is on when a loop switched off plays on behind Spotify (a steady tone has no tempo: a 4-beat loop is 2 s). */
async function expectContinue(h: AppHandle) {
  await tap(h, 'loop_toggle'); await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 5000 }).toBe('loop');
  await tap(h, 'loop_toggle'); await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 6000 }).toBe('delayed');
}
/** The latch is on when a quick double press keeps the echo on; the four presses go in one go, well inside the 0.4 s. */
async function expectLatch(h: AppHandle) {
  await h.main('(() => { for (const phase of ["down", "up", "down", "up"]) __minidj.bus.dispatchAction({ id: "echo", phase }); })()');
  await expect.poll(async () => (await h.engineState())?.fx?.echo, { timeout: 5000 }).toBe(true);
  await new Promise((r) => setTimeout(r, 1000)); expect((await h.engineState())?.fx?.echo).toBe(true);
}
test('the loop-end choice and the latch reach the running engine at once', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    await h.main('__minidj.bus.command({ cmd: "setLoopEnd", end: "continue" })'); await h.main('__minidj.bus.command({ cmd: "setHoldLatch", on: true })');
    expect(await h.main('({ loopEnd: __minidj.settings.get().loopEnd, holdLatch: __minidj.settings.get().holdLatch })')).toEqual({ loopEnd: 'continue', holdLatch: true });
    await expectContinue(h); await expectLatch(h);
  } finally { await h.close(); }
});
test('an engine started again starts with the loop-end choice and the latch', async () => {
  test.setTimeout(90000);
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    await h.main('__minidj.bus.command({ cmd: "setLoopEnd", end: "continue" })'); await h.main('__minidj.bus.command({ cmd: "setHoldLatch", on: true })');
    const first = await h.main<number>(`${ENGINE}.id`);
    await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect(await h.main<number>(`${ENGINE}.id`)).not.toBe(first);
    expect((await h.engineState())?.fx?.echo).toBe(false);
    await expectContinue(h); await expectLatch(h);
  } finally { await h.close(); }
});
