import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { MusicActionId } from '../../src/shared/actions';
import { LOOK_AHEAD_RESTART_LINE } from '../../src/main/lookAhead';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const HUD = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/"))';
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const tap = async (h: AppHandle, id: MusicActionId) => { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); };
const la = (h: AppHandle) => async () => (await h.engineState())?.lookAhead;
const ready = (h: AppHandle, timeout = 10000) => expect.poll(async () => (await h.engineState())?.input.status, { timeout }).toBe('ok');
const bounds = (h: AppHandle) => h.main<{ x: number; y: number; width: number; height: number }>(`${HUD}.getBounds()`);
const sizeOf = async (h: AppHandle) => { const b = await bounds(h); return [b.width, b.height]; };
const bottomOf = async (h: AppHandle) => { const b = await bounds(h); return b.y + b.height; };
const patch = (h: AppHandle, p: string) => h.main(`__minidj.bus.command({ cmd: "patchSettings", patch: ${p} })`);

test('look-ahead: it starts off; the switch, the key and the catch-up key turn it on and off', async () => {
  const h = await launchApp({ fakeCapture: wav }); const get = la(h);
  try {
    await ready(h);
    expect((await get())?.bars).toBe(0);
    await h.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
    await expect.poll(async () => (await h.engineState())?.tape?.behindMs, { timeout: 10000 }).toBe(4000); expect((await get())?.bars).toBe(2);
    await tap(h, 'look_ahead'); await expect.poll(async () => (await get())?.bars, { timeout: 5000 }).toBe(0);
    expect((await h.engineState())?.tape).toMatchObject({ mode: 'delayed', behindMs: 4000 });
    await tap(h, 'look_ahead'); await expect.poll(async () => (await get())?.bars, { timeout: 5000 }).toBe(2);
    await new Promise((r) => setTimeout(r, 2000)); expect((await h.engineState())?.tape?.behindMs).toBe(4000);
    await tap(h, 'catch_up'); await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 5000 }).toBe('live'); expect((await get())?.bars).toBe(0);
  } finally { await h.close(); }
});

test('look-ahead: the HUD grows 72 px upward while it is on, shows the coming bars and the length in force, and shrinks back', async () => {
  test.setTimeout(90000);
  const h = await launchApp({ fakeCapture: wav }); const get = la(h);
  try {
    await ready(h); const hud = await h.windowByPath('/hud/');
    await expect.poll(() => sizeOf(h)).toEqual([366, 306]);
    const bottom = await bottomOf(h);
    await expect(hud.getByTestId('look-ahead-strip')).toHaveCount(0);
    await h.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
    await expect.poll(() => sizeOf(h), { timeout: 10000 }).toEqual([366, 378]); expect(await bottomOf(h)).toBe(bottom);
    await expect(hud.getByTestId('look-ahead-strip')).toHaveCount(1); await expect(hud.getByTestId('look-ahead-canvas')).toBeVisible();
    await expect(hud.getByTestId('look-ahead-caption')).toHaveText('LOOK-AHEAD · 2 BARS');
    await expect(hud.getByTestId('look-ahead-behind')).toHaveText('−4.0 s', { timeout: 10000 });
    await hud.screenshot({ path: 'test-results/hud-look-ahead.png' });
    // The canvas draws: past "now" (right of 0.4 of the width) it has lit pixels, since the tape holds sound.
    const lit = () => hud.getByTestId('look-ahead-canvas').evaluate((el) => {
      const c = el as HTMLCanvasElement; const g = c.getContext('2d')!; const x0 = Math.floor(c.width * 0.4);
      const d = g.getImageData(x0, 0, c.width - x0, c.height).data; let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
      return n;
    });
    await expect.poll(lit, { timeout: 10000 }).toBeGreaterThan(100);
    await patch(h, '{ lookAhead: { bars: 4 } }');
    await new Promise((r) => setTimeout(r, 2000));
    await expect(hud.getByTestId('look-ahead-caption')).toHaveText('LOOK-AHEAD · 2 BARS'); expect((await get())?.bars).toBe(2);
    await tap(h, 'look_ahead'); await expect.poll(async () => (await get())?.bars, { timeout: 5000 }).toBe(0);
    await expect.poll(() => sizeOf(h), { timeout: 5000 }).toEqual([366, 306]); expect(await bottomOf(h)).toBe(bottom);
    await expect(hud.getByTestId('look-ahead-strip')).toHaveCount(0);
    await tap(h, 'look_ahead'); await expect.poll(async () => (await get())?.bars, { timeout: 5000 }).toBe(4);
    await expect(hud.getByTestId('look-ahead-caption')).toHaveText('LOOK-AHEAD · 4 BARS');
    await expect(hud.getByTestId('look-ahead-behind')).toHaveText('−8.0 s', { timeout: 15000 });
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })');
    await expect.poll(() => sizeOf(h), { timeout: 5000 }).toEqual([240, 184]); expect(await bottomOf(h)).toBe(bottom);
    await expect(hud.getByTestId('look-ahead-caption')).toHaveCount(0);
    await tap(h, 'look_ahead'); await expect.poll(async () => (await get())?.bars, { timeout: 5000 }).toBe(0);
    await expect.poll(() => sizeOf(h), { timeout: 5000 }).toEqual([240, 154]); expect(await bottomOf(h)).toBe(bottom);
  } finally { await h.close(); }
});

test('look-ahead: an engine started again turns it off, says so in the log, and the HUD shrinks back', async () => {
  test.setTimeout(90000);
  const h = await launchApp({ fakeCapture: wav }); const get = la(h);
  try {
    await ready(h);
    await h.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
    await expect.poll(async () => (await get())?.bars, { timeout: 10000 }).toBe(2);
    await expect.poll(() => sizeOf(h), { timeout: 10000 }).toEqual([366, 378]);
    await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
    await ready(h, 20000);
    await expect.poll(async () => (await get())?.bars, { timeout: 10000 }).toBe(0);
    await expect.poll(() => sizeOf(h), { timeout: 10000 }).toEqual([366, 306]);
    await expect.poll(() => readFileSync(join(h.userData, 'minidj.log'), 'utf8'), { timeout: 10000 }).toContain(LOOK_AHEAD_RESTART_LINE);
  } finally { await h.close(); }
});

test('look-ahead: the settings keep the length but not the switch', async () => {
  test.setTimeout(90000);
  // A built app removes its data folder when it ends, so the settings file is copied out first.
  const data = mkdtempSync(join(tmpdir(), 'minidj-la-data-'));
  const first = await launchApp({ fakeCapture: wav });
  try {
    await ready(first);
    await patch(first, '{ lookAhead: { bars: 4 } }');
    await first.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
    await expect.poll(async () => (await first.engineState())?.lookAhead?.bars, { timeout: 10000 }).toBe(4);
    writeFileSync(join(data, 'settings.json'), readFileSync(join(first.userData, 'settings.json')));
  } finally { await first.close(); }
  const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_USER_DATA: data } });
  try {
    expect(await h.main('__minidj.settings.get().lookAhead')).toEqual({ bars: 4 });
    await ready(h); await new Promise((r) => setTimeout(r, 3000));
    expect((await h.engineState())?.lookAhead?.bars).toBe(0);
    expect(await sizeOf(h)).toEqual([366, 306]);
  } finally { await h.close(); }
});

test('look-ahead: on then off near the top of the screen puts the HUD back where it was', async () => { // whole-step review, finding 7
  test.setTimeout(90000);
  const h = await launchApp({ fakeCapture: wav }); const get = la(h);
  try {
    await ready(h); await h.windowByPath('/hud/');
    await expect.poll(() => sizeOf(h)).toEqual([366, 306]);
    const top = await h.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea.y);
    await h.main(`${HUD}.setPosition(${HUD}.getBounds().x, ${top + 10})`);
    await expect.poll(async () => (await bounds(h)).y).toBe(top + 10);
    const before = await bounds(h);
    await h.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
    await expect.poll(async () => (await get())?.bars, { timeout: 10000 }).toBe(2);
    // Grown 72 px but kept on the screen: its top is at the screen's top, so its bottom edge moved down.
    await expect.poll(() => bounds(h), { timeout: 10000 }).toEqual({ ...before, y: top, height: 378 });
    await h.main('__minidj.bus.command({ cmd: "setLookAhead", on: false })');
    await expect.poll(async () => (await get())?.bars, { timeout: 5000 }).toBe(0);
    await expect.poll(() => bounds(h), { timeout: 5000 }).toEqual(before);
  } finally { await h.close(); }
});
