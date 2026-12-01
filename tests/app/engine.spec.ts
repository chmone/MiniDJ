import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { MusicActionId } from '../../src/shared/actions';
import { launchApp } from '../support/launch'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const tap = async (h: Awaited<ReturnType<typeof launchApp>>, id: MusicActionId, times = 1) => { for (let i = 0; i < times; i++) { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); } await new Promise((r) => setTimeout(r, 400)); };
test('the cable stand-in is heard at the right pitch, level and side', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok'); expect((await h.engineState())!.audioFlowing).toBe(true);
  const p = await h.probe([100, 440, 620, 1000, 8000], 1); expect(p.toneDb[0][3]).toBeGreaterThan(-21.5); expect(p.toneDb[0][3]).toBeLessThan(-18.5); expect(p.toneDb[0][1]).toBeGreaterThan(-22); expect(p.toneDb[1][1]).toBeLessThan(-60); expect(p.toneDb[1][2]).toBeGreaterThan(-22); expect(p.toneDb[0][2]).toBeLessThan(-60);
  await h.close();
});
test('EQ, filter and mute act on the sound', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok'); const base = await h.probe([100, 1000, 8000], 1);
  await tap(h, 'low_down', 7); const cut = await h.probe([100, 1000, 8000], 1); expect(cut.toneDb[0][0]).toBeLessThan(base.toneDb[0][0]! - 6); expect(Math.abs(cut.toneDb[0][2]! - base.toneDb[0][2]!)).toBeLessThan(1);
  await tap(h, 'music_normalize'); await tap(h, 'filter_down', 12); const lp = await h.probe([100, 1000, 8000], 1); expect(lp.toneDb[0][2]).toBeLessThan(base.toneDb[0][2]! - 40); expect(Math.abs(lp.toneDb[0][0]! - base.toneDb[0][0]!)).toBeLessThan(1.5);
  await tap(h, 'music_mute'); const mute = await h.probe([1000], 0.5); expect(mute.toneDb[0][0]).toBeLessThan(-90);
  await h.close();
});
test('ten seconds of input cause no underruns', async () => { const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok'); const before = (await h.engineState())!.input.underruns; await new Promise((r) => setTimeout(r, 10000)); expect((await h.engineState())!.input.underruns).toBe(before); await h.close(); });
test('the input can vanish and return', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
  await h.engineCommand({ cmd: 'test:dropInput' }); await expect.poll(async () => (await h.engineState())?.input.status).toBe('missing'); await expect.poll(async () => (await h.probe([1000], 0.5)).toneDb[0][0], { timeout: 5000 }).toBeLessThan(-90); expect((await h.engineState())!.audioFlowing).toBe(true);
  await h.engineCommand({ cmd: 'test:restoreInput' }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 5000 }).toBe('ok'); expect((await h.probe([1000], 0.5)).toneDb[0][0]).toBeGreaterThan(-22);
  await h.close();
});
// The final review, I5: an engine window whose page process dies is replaced.
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
/**
 * Kills the page process of the engine window that is up, once one other than window `notId` (the one
 * killed last, which reads as crashed only a moment later) has loaded: the window's id, or null when
 * there is none such yet.
 */
const killEngine = (h: Awaited<ReturnType<typeof launchApp>>, notId = -1) => h.main<number | null>(`(() => { const w = ${ENGINE}; if (!w || w.id === ${notId} || w.webContents.isLoading() || w.webContents.isCrashed()) return null; w.webContents.forcefullyCrashRenderer(); return w.id; })()`);

test('an engine whose page process is killed is replaced, and audio flows again', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    const first = await h.main<number>(`${ENGINE}.id`);
    expect(await killEngine(h)).toBe(first);
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect((await h.engineState())!.audioFlowing).toBe(true);
    expect(await h.main<number>(`${ENGINE}.id`)).not.toBe(first);
    expect(await h.main<number>('BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes("/engine/")).length')).toBe(1);
    expect((await h.probe([1000], 0.5)).toneDb[0][0]).toBeGreaterThan(-22);
  } finally {
    await h.close();
  }
});

test('an engine that dies again and again: the HUD says the audio stopped, and once one runs the message goes', async () => {
  const h = await launchApp({ fakeCapture: wav }); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    // Three windows in a row, each killed as soon as it has loaded.
    let last = -1;
    for (let i = 0; i < 3; i++) await expect.poll(async () => { const id = await killEngine(h, last); if (id !== null) last = id; return id !== null; }, { timeout: 20000 }).toBe(true);
    await expect(hud.getByTestId('status-text')).toHaveText('AUDIO STOPPED · RESTART MINIDJ', { timeout: 15000 });
    await hud.screenshot({ path: 'test-results/hud-engine-stopped.png' });
    // The next one is left to run: once it passes audio, the message goes.
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 30000 }).toBe('ok');
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
  } finally {
    await h.close();
  }
});

test('an engine whose window stops responding is not reported as flowing', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
  // Block the engine window's main thread for about five seconds, without waiting for it.
  await h.engine.evaluate(() => { setTimeout(() => { const end = Date.now() + 5000; while (Date.now() < end); }, 0); });
  await expect.poll(async () => (await h.engineState())!.audioFlowing, { timeout: 5000 }).toBe(false);
  await expect.poll(async () => (await h.engineState())!.audioFlowing, { timeout: 10000 }).toBe(true);
  await expect.poll(async () => (await h.engineState())!.input.status, { timeout: 5000 }).toBe('ok');
  await h.close();
});

test('an engine replaced after its page process died keeps the EQ, filter, volume and mute', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    const flat = await h.probe([100, 1000, 8000], 0.5);
    for (const id of ['high_up', 'high_up', 'low_down', 'low_down', 'low_down', 'low_down', 'filter_down', 'filter_down', 'filter_down', 'music_down', 'music_down'] as const) { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); }
    await expect.poll(async () => (await h.engineState())?.music.gainDb, { timeout: 5000 }).toBeCloseTo(-4, 5);
    await expect.poll(async () => (await h.engineState())?.music.eqLowDb, { timeout: 5000 }).toBeCloseTo(-7.68, 5);
    const before = await h.probe([100, 1000, 8000], 0.5);
    expect(before.toneDb[0]![0]!).toBeLessThan(flat.toneDb[0]![0]! - 5);
    const first = await h.main<number>(`${ENGINE}.id`); expect(await killEngine(h)).toBe(first);
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect(await h.main<number>(`${ENGINE}.id`)).not.toBe(first);
    const m = (await h.engineState())!.music;
    expect(m.eqHighDb).toBeCloseTo(3.84, 5); expect(m.filterPos).toBeCloseTo(-3, 5); expect(m.gainDb).toBeCloseTo(-4, 5); expect(m.filterOn).toBe(true); expect(m.muted).toBe(false); expect(m.eqLowDb).toBeCloseTo(-7.68, 5);
    const after = await h.probe([100, 1000, 8000], 0.5);
    for (let i = 0; i < 3; i++) expect(Math.abs(after.toneDb[0]![i]! - before.toneDb[0]![i]!)).toBeLessThan(0.5);
    await expect((await h.windowByPath('/hud/')).getByTestId('eq-high-value')).toHaveText('+3.8');
    await h.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(async () => (await h.engineState())?.music.muted).toBe(true);
    const second = await h.main<number>(`${ENGINE}.id`); await expect.poll(() => killEngine(h, first), { timeout: 10000 }).toBe(second);
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect((await h.engineState())!.music.muted).toBe(true);
  } finally { await h.close(); }
});
