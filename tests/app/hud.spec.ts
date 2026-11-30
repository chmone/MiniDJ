import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
test('the HUD shows live values and stays out of the way', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  expect(await h.main<boolean>('BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/hud/")).isAlwaysOnTop()')).toBe(true);
  await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0'); await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); await expect(hud.getByTestId('eq-high-value')).toHaveText('+1.9');
  for (let i = 0; i < 3; i++) { await h.dispatch({ id: 'filter_down', phase: 'down' }); await h.dispatch({ id: 'filter_down', phase: 'up' }); } await expect(hud.getByTestId('filter-value')).toHaveText('LP 7.5kHz');
  await hud.screenshot({ path: 'test-results/hud-large.png' }); await h.close();
});
test('the view toggle resizes around the corner and is remembered', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); const size = () => h.main<number[]>('BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/hud/")).getSize()');
  expect(await size()).toEqual([366, 306]); await hud.getByTestId('view-toggle').click(); await expect.poll(size).toEqual([240, 154]); await hud.screenshot({ path: 'test-results/hud-compact.png' });
  expect(await h.main<string>('__minidj.settings.get().hud.view')).toBe('compact'); await h.close();
});
test('the keypad switch shows on the badge', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD ARMED'); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD OFF'); await h.close(); });
test('hiding the HUD leaves the engine running', async () => { const h = await launchApp(); await h.main('__minidj.bus.command({ cmd: "toggleHud" })'); await new Promise((r) => setTimeout(r, 1500)); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });

// Window lookups in the main process, by the page each window shows.
const byPage = (part: string) => `BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/${part}/"))`;
const count = (part: string) => `BrowserWindow.getAllWindows().filter(w => w.webContents.getURL().includes("/${part}/")).length`;
const HUD = byPage('hud'); const GUIDE = byPage('guide'); const ENGINE = byPage('engine');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('the keybind guide opens with the HUD and shows the key table from the settings', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-key-9')).toContainText('Highs +1.92 dB'); await expect(guide.getByTestId('guide-key-enter')).toContainText('Toggle music filter');
    await expect(guide.getByTestId('guide-key-/')).toContainText('Reset all'); await expect(guide.getByTestId('guide-key-*')).toContainText('Hold for the second line');
    await guide.screenshot({ path: 'test-results/guide.png' });
  } finally { await h.close(); }
});
test('the guide shows the * layer on a second line of each key, with a legend, and nothing in it is cut off', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-star-9')).toHaveText('Highs +6 dB');
    await expect(guide.getByTestId('guide-star-7')).toHaveText('EQ kill toggle');
    await expect(guide.getByTestId('guide-star-enter')).toHaveText('Filter to centre');
    await expect(guide.getByTestId('guide-star-+')).toHaveText('Bass drop / boost');
    await expect(guide.getByTestId('guide-star-/')).toHaveText('');
    await expect(guide.getByTestId('guide-star-*')).toHaveCount(0);
    await expect(guide.getByTestId('guide-legend')).toHaveText('Second line: hold *');
    expect(await h.main<number[]>(`${GUIDE}.getSize()`)).toEqual([366, 318]);
    // Every cell, and everything in it, shows whole: nothing overflows its box.
    const cutOff = await guide.evaluate(() => [...document.querySelectorAll('.guide-head, .key, .key *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.getAttribute('data-testid') ?? el.className));
    expect(cutOff).toEqual([]);
    await guide.screenshot({ path: 'test-results/guide-star-layer.png' });
  } finally { await h.close(); }
});

test('closing the HUD window hides it, and it comes back live', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await h.windowByPath('/guide/');
  await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0');
  const id = await h.main<number>(`${HUD}.id`); const win = `BrowserWindow.fromId(${id})`;
  await h.main(`${win}.close()`);
  await expect.poll(() => h.main<boolean>(`${win}.isVisible()`)).toBe(false);
  expect(await h.main<boolean>(`${win}.isDestroyed()`)).toBe(false);
  await expect.poll(() => h.main<number>(count('guide'))).toBe(0);
  expect((await h.engineState())!.audioFlowing).toBe(true);
  await h.main('__minidj.bus.command({ cmd: "toggleHud" })');
  await expect.poll(() => h.main<boolean>(`${win}.isVisible()`)).toBe(true);
  await expect.poll(() => h.main<number>(count('guide'))).toBe(1);
  await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); await expect(hud.getByTestId('eq-high-value')).toHaveText('+1.9');
  await h.close();
});

test('closing the guide window turns the guide off, and moving the HUD does not reopen it', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await h.windowByPath('/guide/');
  await h.main(`${GUIDE}.close()`);
  await expect.poll(() => h.main<boolean>('__minidj.settings.get().hud.guide')).toBe(false);
  await hud.evaluate(() => { window.minidj.dragBy(-20, -20); window.minidj.dragEnd(); });
  await h.main('__minidj.bus.command({ cmd: "setCorner", corner: "bottom-left" })');
  await h.main('__minidj.bus.command({ cmd: "toggleHudView" })');
  await pause(500);
  expect(await h.main<number>(count('guide'))).toBe(0);
  await h.close();
});

test('the HUD page can neither navigate away nor open windows', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0');
  const id = await h.main<number>(`${HUD}.id`); const before = await h.main<number>('BrowserWindow.getAllWindows().length');
  await hud.evaluate(() => { window.open('https://example.com/'); });
  await hud.evaluate(() => { location.href = 'https://example.com/'; }).catch(() => {});
  await pause(1000);
  expect(await h.main<string>(`BrowserWindow.fromId(${id}).webContents.getURL()`)).toBe('app://minidj/hud/index.html');
  expect(await h.main<number>('BrowserWindow.getAllWindows().length')).toBe(before);
  // The HUD page is still there and live. (Read in the page: after the cancelled navigation the
  // test runner's locators can lose track of the frame.)
  expect(await hud.evaluate(() => document.querySelector('[data-testid="eq-high-value"]')?.textContent)).toBe('+0.0');
  await h.close();
});

test('long filter texts fit beside the bar in both views', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
  // Stop engine states reaching the bus, and wait out its one stale notice, so the page shows only the states sent here.
  await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
  await pause(3300);
  // With nothing arriving and the meter empty, the page asks for no animation frames.
  await hud.evaluate(() => { const w = window as unknown as { frames_: number }; w.frames_ = 0; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { w.frames_++; return raf(cb); }; });
  await pause(500);
  expect(await hud.evaluate(() => (window as unknown as { frames_: number }).frames_)).toBe(0);
  expect(await hud.getByTestId('meter-fill').evaluate((el) => (el as HTMLElement).style.width)).toMatch(/^(0\.0%)?$/);
  const show = (pos: number) => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, music: { ...s.engine.music, filterPos: ${pos}, filterOn: true } }; ${HUD}.webContents.send("ui:state", s); })()`);
  for (const view of ['large', 'compact'] as const) {
    if (view === 'compact') { await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]); await pause(200); }
    const width = view === 'large' ? 366 : 240;
    for (const [pos, text] of [[-0.1, 'LP 19.6kHz'], [12, 'HP 2.6kHz']] as const) {
      await show(pos);
      await expect(hud.getByTestId('filter-value')).toHaveText(text);
      const value = (await hud.getByTestId('filter-value').boundingBox())!; const track = (await hud.getByTestId('filter-track').boundingBox())!;
      expect(value.x).toBeGreaterThanOrEqual(track.x + track.width + 4);
      expect(value.x + value.width).toBeLessThanOrEqual(width - 8);
      await hud.screenshot({ path: `test-results/hud-${view}-filter-${pos < 0 ? 'lp' : 'hp'}.png` });
    }
  }
  await h.close();
});

test('every routing problem the HUD names fits before the meter', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
  // Only the states sent here reach the page (as in the test above).
  await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
  await pause(3300);
  const meterLeft = await hud.getByTestId('meter-fill').evaluate((el) => el.parentElement!.getBoundingClientRect().x);
  for (const [problem, text] of [['not-following', 'CHECK OUTPUT'], ['no-cable', 'NO CABLE'], ['no-speakers', 'NO SPEAKERS'], ['mic-blocked', 'MIC BLOCKED'], ['no-guard', 'NO GUARD'], ['not-set-up', 'NOT SET UP'], ['helper-blocked', 'HELPER LOST']] as const) {
    await h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" } }; s.routing = { ...s.routing, problem: ${JSON.stringify(problem)} }; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(hud.getByTestId('status-text')).toHaveText(text);
    const box = (await hud.getByTestId('status-text').boundingBox())!;
    expect(box.x + box.width, text).toBeLessThanOrEqual(meterLeft - 4);
  }
  await hud.screenshot({ path: 'test-results/hud-helper-blocked.png' });
  await h.close();
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  test(`a ${signal} to the app ends it promptly, even with the HUD up`, async () => {
    const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0');
    // This test's own launch: the process that launchApp just started.
    const child = h.app.process();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const exited = new Promise<boolean>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) resolve(true);
      child.once('exit', () => resolve(true));
      timer = setTimeout(() => resolve(false), 5000);
    });
    child.kill(signal);
    const ok = await exited;
    clearTimeout(timer);
    // Closed before any failure is reported, so nothing is left running.
    await h.close();
    expect(ok).toBe(true);
  });
}

test('the HUD announces every change of visibility', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0');
  await h.main('(() => { globalThis.__seen = []; __minidj.hud.on("visibility", (v) => globalThis.__seen.push(v)); })()');
  expect(await h.main<boolean>('__minidj.hud.visible')).toBe(true);
  await h.main(`${HUD}.close()`);
  await expect.poll(() => h.main<boolean[]>('globalThis.__seen')).toEqual([false]);
  expect(await h.main<boolean>('__minidj.hud.visible')).toBe(false);
  await h.main('__minidj.bus.command({ cmd: "toggleHud" })');
  await expect.poll(() => h.main<boolean[]>('globalThis.__seen')).toEqual([false, true]);
  await h.main('__minidj.bus.command({ cmd: "toggleHud" })');
  await expect.poll(() => h.main<boolean[]>('globalThis.__seen')).toEqual([false, true, false]);
  // A window destroyed outright is announced as hidden, and the next show makes a new one.
  await h.main('__minidj.bus.command({ cmd: "toggleHud" })');
  await h.main(`${HUD}.destroy()`);
  await expect.poll(() => h.main<boolean[]>('globalThis.__seen')).toEqual([false, true, false, true, false]);
  await h.main('__minidj.bus.command({ cmd: "toggleHud" })');
  await expect.poll(() => h.main<boolean[]>('globalThis.__seen')).toEqual([false, true, false, true, false, true]);
  await expect.poll(() => h.main<boolean>(`${HUD}?.isVisible() ?? false`)).toBe(true);
  await h.close();
});

test('the compact view shows the music status, and every status fits inside it', async () => {
  const h = await launchApp({ fakeCapture: wav }); const hud = await h.windowByPath('/hud/');
  try {
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
    // Stop engine states reaching the bus, and wait out its one stale notice (after it the bus reads the
    // engine as not flowing), so the page shows only the states sent here.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    for (const [problem, text] of [['not-following', 'CHECK OUTPUT'], ['no-cable', 'NO CABLE'], ['mic-blocked', 'MIC BLOCKED'], ['helper-blocked', 'HELPER LOST']] as const) {
      await h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" } }; s.routing = { ...s.routing, problem: ${JSON.stringify(problem)} }; ${HUD}.webContents.send("ui:state", s); })()`);
      await expect(hud.getByTestId('status-text')).toHaveText(text);
    }
    await h.main(`(() => { const s = __minidj.bus.appState; s.engineStopped = true; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(hud.getByTestId('status-text')).toHaveText('AUDIO STOPPED · RESTART MINIDJ');
    const box = (await hud.getByTestId('status-text').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(11); expect(box.x + box.width).toBeLessThanOrEqual(240 - 11);
    await hud.screenshot({ path: 'test-results/hud-compact-status.png' });
  } finally { await h.close(); }
});
