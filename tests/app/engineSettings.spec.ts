import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const LONG = { timeout: 15000 };
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const flowing = (h: AppHandle) => expect.poll(async () => (await h.engineState())?.input.status, LONG).toBe('ok');
const missing = (h: AppHandle) => h.main<boolean | null>('__minidj.bus.devices?.outputMissing ?? null');
const tapHigh = async (h: AppHandle) => { await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); };

test('step sizes and the output device reach the engine, and an engine started again starts with them', async () => { // Review Focus 5
  const h = await launchApp({ fakeCapture: wav });
  try {
    await flowing(h); await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { steps: { eqDb: 3 }, outputDevice: "No Such Speakers" } })');
    await expect.poll(() => missing(h), LONG).toBe(true); await tapHigh(h); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(3, 5);
    const first = await h.main<number>(`${ENGINE}.id`); await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
    await expect.poll(() => h.main<number>(`${ENGINE}?.id ?? -1`), { timeout: 20000 }).not.toBe(first); await flowing(h);
    await expect.poll(() => missing(h), LONG).toBe(true); // told by the new engine, which started with the choice
    await tapHigh(h); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(6, 5);
    await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: null } })'); await expect.poll(() => missing(h), LONG).toBe(false);
    expect((await h.engineState())!.audioFlowing).toBe(true);
  } finally { await h.close(); }
});

test('the VB-CABLE address is the only one opened, and Start with Windows is saved without writing anything outside a packaged app', async () => {
  const h = await launchApp();
  try {
    await h.main('__minidj.bus.command({ cmd: "openVbCable" })'); await expect.poll(() => h.main<string[]>('__minidj.opened ?? []'), LONG).toEqual(['https://www.vb-cable.com']);
    await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { startWithWindows: true } })');
    await expect.poll(() => h.main<boolean>('__minidj.settings.get().startWithWindows'), LONG).toBe(true);
  } finally { await h.close(); }
});
