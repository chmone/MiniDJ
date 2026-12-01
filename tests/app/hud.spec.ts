import { expect, test } from '@playwright/test';
import { guideCutOff } from '../support/guideFit';
import { launchApp, type AppHandle } from '../support/launch';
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
    await expect(guide.getByTestId('guide-key-/')).toContainText('Reset all'); await expect(guide.getByTestId('guide-key-*')).toContainText('Hold for the grey line');
    await guide.screenshot({ path: 'test-results/guide.png' });
  } finally { await h.close(); }
});
test('the guide shows the * layer and the Enter layer on lines of their own, with a legend in its foot, and nothing in it is cut off', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-star-9')).toHaveText('Highs +6 dB');
    await expect(guide.getByTestId('guide-star-enter')).toHaveText('Filter to centre');
    await expect(guide.getByTestId('guide-star-/')).toHaveText('');
    await expect(guide.getByTestId('guide-star-*')).toHaveCount(0);
    for (const [k, text] of [['4', 'Loop on / off'], ['5', 'Loop ÷ 2'], ['6', 'Loop × 2'], ['1', 'Roll 1 beat'], ['2', 'Roll ½ beat'], ['3', 'Roll ¼ beat'], ['7', 'LP sweep'], ['9', 'HP sweep'],
      ['8', 'Echo'], ['0', 'Reverb'], ['.', 'Brake / back'], ['+', 'Bass kill'], ['-', 'Catch up'], ['/', 'Next effect'], ['*', 'Hold effect']] as const) {
      await expect(guide.getByTestId(`guide-enter-${k}`), k).toHaveText(text);
    }
    await expect(guide.getByTestId('guide-enter-enter')).toHaveCount(0);
    await expect(guide.getByTestId('guide-legend')).toHaveText('Grey line: hold * · Vermilion line: hold Enter');
    expect(await guide.getByTestId('guide-enter-9').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 90, 31)');
    expect(await h.main<number[]>(`${GUIDE}.getSize()`)).toEqual([366, 384]);
    // Every cell, and everything in it, shows whole; the foot sits under the keypad, inside the window.
    expect(await guideCutOff(guide)).toEqual([]);
    const foot = (await guide.getByTestId('guide-legend').boundingBox())!; const pad = (await guide.locator('.pad').boundingBox())!;
    expect(foot.y).toBeGreaterThanOrEqual(pad.y + pad.height); expect(foot.y + foot.height).toBeLessThanOrEqual(384);
    await guide.screenshot({ path: 'test-results/guide-layers.png' });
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

test('the HUD and the guide have a look of their own: graphite, ivory, vermilion LED ladders, Bahnschrift', async () => {
  const h = await launchApp({ fakeCapture: wav }); const hud = await h.windowByPath('/hud/'); const guide = await h.windowByPath('/guide/');
  try {
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
    // The status light is lit vermilion while the sound flows.
    await expect(hud.getByTestId('status-dot')).toHaveAttribute('data-live', 'true');
    expect(await hud.getByTestId('status-dot').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 90, 31)');
    const tokens = await hud.evaluate(() => { const s = getComputedStyle(document.documentElement); return Object.fromEntries(['--body', '--panel', '--edge', '--rule', '--ivory', '--legend', '--dim', '--led-off', '--hot', '--amber', '--red'].map((n) => [n, s.getPropertyValue(n).trim()])); });
    expect(tokens).toEqual({ '--body': '#141311', '--panel': '#1d1b18', '--edge': '#3a3631', '--rule': '#2c2925', '--ivory': '#f2ecdf', '--legend': '#a39a8b', '--dim': '#5f5850', '--led-off': '#2b2824', '--hot': '#ff5a1f', '--amber': '#ffb020', '--red': '#ff4d5e' });
    const css = (testId: string, prop: string) => hud.getByTestId(testId).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
    expect(await css('hud-root', 'background-color')).toBe('rgb(20, 19, 17)'); expect(await css('hud-root', 'border-top-left-radius')).toBe('6px');
    expect(await hud.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^Bahnschrift, /);
    expect(await css('status-text', 'color')).toBe('rgb(242, 236, 223)');
    // The meter: 24 segments, the lit ones vermilion, and only whole segments light.
    const meter = await hud.getByTestId('meter-fill').evaluate((el) => ({ lit: el.querySelectorAll('.seg').length, under: el.parentElement!.querySelectorAll(':scope > .meter-row > .seg').length, colour: getComputedStyle(el.querySelector('.seg')!).backgroundColor }));
    expect(meter).toEqual({ lit: 24, under: 24, colour: 'rgb(255, 90, 31)' });
    const filled = () => hud.getByTestId('meter-fill').evaluate((el) => parseFloat((el as HTMLElement).style.width || '0') / (100 / 24));
    await expect.poll(filled, { timeout: 5000 }).toBeGreaterThan(0);
    const n = await filled(); expect(Math.abs(n - Math.round(n))).toBeLessThan(0.03);
    // The ladders, from states sent here: stop the engine's, and wait out the bus's stale notice.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const show = (music: object, problem: string | null = null) => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, music: { ...s.engine.music, ...${JSON.stringify(music)} } }; s.routing = { ...s.routing, problem: ${JSON.stringify(problem)} }; ${HUD}.webContents.send("ui:state", s); })()`);
    const ladder = (testId: string) => hud.getByTestId(testId).evaluate((el) => {
      const segs = [...el.querySelectorAll('.seg')]; const mid = segs.findIndex((s) => s.classList.contains('mid'));
      const on = segs.flatMap((s, i) => (s.classList.contains('on') ? [i - mid] : []));
      return { count: segs.length, mid, on, colour: on.length ? getComputedStyle(segs[on[0]! + mid]!).backgroundColor : null };
    });
    await show({ eqHighDb: 3.84, eqMidDb: -12, eqLowDb: 0, filterPos: -3, filterOn: true });
    await expect(hud.getByTestId('eq-high-value')).toHaveText('+3.8');
    expect(await ladder('eq-high-ladder')).toEqual({ count: 25, mid: 12, on: [1, 2, 3, 4], colour: 'rgb(255, 90, 31)' });
    expect(await ladder('eq-mid-ladder')).toEqual({ count: 25, mid: 12, on: [-12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1], colour: 'rgb(255, 90, 31)' });
    expect(await ladder('eq-low-ladder')).toEqual({ count: 25, mid: 12, on: [], colour: null });
    expect(await ladder('filter-track')).toEqual({ count: 25, mid: 12, on: [-3, -2, -1], colour: 'rgb(255, 90, 31)' });
    await show({ filterPos: -3, filterOn: false }); await expect.poll(async () => (await ladder('filter-track')).colour).toBe('rgb(95, 88, 80)');
    await show({}, 'no-cable'); await expect(hud.getByTestId('status-text')).toHaveText('NO CABLE'); expect(await css('status-text', 'color')).toBe('rgb(255, 77, 94)');
    await show({}, 'not-following'); await expect(hud.getByTestId('status-text')).toHaveText('CHECK OUTPUT'); expect(await css('status-text', 'color')).toBe('rgb(255, 176, 32)');
    await hud.screenshot({ path: 'test-results/hud-look-large.png' });
    // The guide: the same body, vermilion key names, the second line in the legend colour.
    expect(await guide.getByTestId('guide-root').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(20, 19, 17)');
    expect(await guide.getByTestId('guide-key-9').evaluate((el) => getComputedStyle(el.querySelector('.key-name')!).color)).toBe('rgb(255, 90, 31)');
    expect(await guide.getByTestId('guide-star-9').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(163, 154, 139)');
    await guide.screenshot({ path: 'test-results/guide-look.png' });
    // The compact view: the same ladders.
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await show({ eqHighDb: 3.84, eqMidDb: -12, eqLowDb: 0, filterPos: -3, filterOn: true });
    await expect.poll(async () => (await ladder('eq-high-ladder')).on).toEqual([1, 2, 3, 4]);
    await hud.screenshot({ path: 'test-results/hud-look-compact.png' });
  } finally { await h.close(); }
});

/**
 * Until the app has a recorder of its own on the bus (the wiring task makes it), the test plays its part: each
 * toggleRecording turns recording on or off, and while on, the time counts whole seconds as the recorder's does.
 * Once the app has one (its bus carries a recording state from the start), this does nothing.
 */
const standInRecorder = (h: AppHandle) => h.main(`(() => {
  const m = globalThis.__minidj; if (m.recorder || m.bus.appState.record) return;
  let on = false, seconds = 0, timer;
  const say = () => m.bus.setRecord({ on, seconds, file: on ? 'MiniDJ 2026-12-01 21-05-09.wav' : null, reason: null });
  m.bus.on('command', (c) => {
    if (c.cmd !== 'toggleRecording') return;
    on = !on; seconds = 0; clearInterval(timer);
    if (on) timer = setInterval(() => { seconds++; say(); }, 1000);
    say();
  });
  say();
})()`);

test('the REC mark: grey at rest, vermilion with the time while recording, a click toggles it, and the input name is gone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-music-')); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } }); const hud = await h.windowByPath('/hud/');
  try {
    await standInRecorder(h);
    const mark = hud.getByTestId('rec-mark'); const colour = () => mark.evaluate((el) => getComputedStyle(el).color);
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
    await expect(mark).toHaveText('○ REC'); expect(await colour()).toBe('rgb(163, 154, 139)'); await expect(hud.getByTestId('footer-marks')).not.toContainText('Fake');
    await mark.click(); await expect(mark).toHaveText(/^● REC 0:0\d$/, { timeout: 10000 }); expect(await colour()).toBe('rgb(255, 90, 31)');
    await expect(hud.getByTestId('footer-hint')).toHaveCount(0); await hud.screenshot({ path: 'test-results/hud-rec.png' });
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect(hud.getByTestId('status-text')).toHaveText(/^PLAYING · REC 0:\d\d$/, { timeout: 10000 });
    await hud.screenshot({ path: 'test-results/hud-rec-compact.png' }); await h.main('__minidj.bus.command({ cmd: "toggleHudView" })');
    await hud.getByTestId('rec-mark').click(); await expect(hud.getByTestId('rec-mark')).toHaveText('○ REC', { timeout: 10000 }); await expect(hud.getByTestId('footer-hint')).toBeVisible();
  } finally { await h.close(); }
});

test('pressing on the REC mark sends toggleRecording and does not drag the HUD', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-music-')); const h = await launchApp({ env: { MINIDJ_MUSIC_DIR: dir } }); const hud = await h.windowByPath('/hud/');
  try {
    await expect(hud.getByTestId('rec-mark')).toHaveText('○ REC');
    await h.main('(() => { globalThis.__cmds = []; __minidj.bus.on("command", (c) => globalThis.__cmds.push(c)); })()');
    const before = await h.main<number[]>(`${HUD}.getPosition()`);
    const b = (await hud.getByTestId('rec-mark').boundingBox())!;
    await hud.mouse.move(b.x + 4, b.y + b.height / 2); await hud.mouse.down(); await hud.mouse.move(b.x + 30, b.y + b.height / 2, { steps: 4 }); await hud.mouse.up();
    await expect.poll(() => h.main<unknown[]>('globalThis.__cmds')).toContainEqual({ cmd: 'toggleRecording' });
    expect(await h.main<number[]>(`${HUD}.getPosition()`)).toEqual(before);
  } finally { await h.close(); }
});

test('every mark fits the large footer, and the hint gives way while one is lit', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true);
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const show = (part: object) => h.main(`(() => { const s = { ...__minidj.bus.appState, ...${JSON.stringify(part)} }; ${HUD}.webContents.send("ui:state", s); })()`);
    const box = async (id: string) => (await hud.getByTestId(id).boundingBox())!;
    await show({ record: { on: false, seconds: 0, file: null, reason: null } }); await expect(hud.getByTestId('footer-hint')).toBeVisible();
    expect((await box('footer-marks')).x + (await box('footer-marks')).width).toBeLessThan((await box('footer-hint')).x);
    await show({ record: { on: true, seconds: 3725, file: 'x.wav', reason: null }, live: { status: 'live', url: null, lanUrl: null, listeners: 100, problem: null } });
    await expect(hud.getByTestId('footer-hint')).toHaveCount(0); await expect(hud.getByTestId('rec-mark')).toHaveText('● REC 1:02:05');
    const m = await box('footer-marks'); expect(m.x + m.width).toBeLessThanOrEqual(345);
    const over = await hud.getByTestId('footer-marks').evaluate((el) => el.scrollWidth > el.clientWidth + 1); expect(over).toBe(false);
  } finally { await h.close(); }
});

test('recording and live: both marks side by side in the large footer, and in the compact view every status word whole and REC before the effects', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true);
    // Only the states sent here reach the page: stop the engine's, and wait out the bus's stale notice.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const REC = { on: true, seconds: 3725, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null };
    const OFF = { status: 'off', url: null, lanUrl: null, listeners: 0, problem: null };
    const LIVES = [
      { status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null },
      { status: 'live', url: null, lanUrl: null, listeners: 100, problem: null },
      { status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-timeout' },
    ];
    // The app state with the music flowing, recording for 1:02:05, Go Live as given, then `patch`.
    const show = (live: object, patch = '') => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, music: { ...s.engine.music, muted: false, clutched: false } }; s.routing = { ...s.routing, problem: null }; s.record = ${JSON.stringify(REC)}; s.live = ${JSON.stringify(live)}; ${patch}; ${HUD}.webContents.send("ui:state", s); })()`);
    const box = async (id: string) => (await hud.getByTestId(id).boundingBox())!;
    // Large view: the hint has gone, the LIVE mark comes first and REC after it, apart and level, both inside the footer.
    for (const live of LIVES) {
      await show(live);
      await expect(hud.getByTestId('live-mark')).toHaveCount(1); await expect(hud.getByTestId('rec-mark')).toHaveText('● REC 1:02:05');
      await expect(hud.getByTestId('footer-hint')).toHaveCount(0);
      const row = await box('footer-marks'); const lm = await box('live-mark'); const rm = await box('rec-mark');
      expect(lm.x, live.status).toBeGreaterThanOrEqual(row.x); expect(rm.x, live.status).toBeGreaterThanOrEqual(lm.x + lm.width + 8); expect(rm.x + rm.width, live.status).toBeLessThanOrEqual(row.x + row.width + 0.5);
      expect(row.x + row.width, live.status).toBeLessThanOrEqual(345);
      expect(Math.abs((lm.y + lm.height / 2) - (rm.y + rm.height / 2)), live.status).toBeLessThan(1.5);
      if (live.status === 'live') await hud.screenshot({ path: 'test-results/hud-rec-live-large.png' });
    }
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    // Whether the compact line's first `n` characters show whole: they end before its right edge, less the
    // ellipsis that takes the end of a line that is cut.
    const shows = (n: number) => hud.getByTestId('status-text').evaluate((el, n) => {
      const range = document.createRange(); range.setStart(el.firstChild!, 0); range.setEnd(el.firstChild!, n);
      const css = getComputedStyle(el); const ctx = document.createElement('canvas').getContext('2d')!; ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
      const cut = el.scrollWidth > el.clientWidth ? ctx.measureText('…').width : 0;
      return range.getBoundingClientRect().right <= el.getBoundingClientRect().right - cut + 0.5;
    }, n);
    const statuses: [string, string][] = [
      ['PLAYING', ''], ['STARTING', 's.engine = null'], ['MUTED', 's.engine.music.muted = true'], ['CLUTCH', 's.engine.music.clutched = true'],
      ['NO SOUND', 's.engine.input.status = "silent"'], ['NO INPUT', 's.engine.input.status = "missing"'],
      ...([['not-following', 'CHECK OUTPUT'], ['no-cable', 'NO CABLE'], ['no-speakers', 'NO SPEAKERS'], ['mic-blocked', 'MIC BLOCKED'], ['no-guard', 'NO GUARD'], ['not-set-up', 'NOT SET UP'], ['helper-blocked', 'HELPER LOST']] as const)
        .map(([problem, text]): [string, string] => [text, `s.routing.problem = ${JSON.stringify(problem)}`]),
    ];
    for (const [text, patch] of statuses) {
      for (const live of LIVES) {
        await show(live, patch);
        await expect(hud.getByTestId('status-text')).toHaveText(`${text} · REC 1:02:05`);
        const status = await box('status-text'); const mark = await box('live-mark');
        expect(status.x + status.width, `${text} beside ${live.status}`).toBeLessThanOrEqual(mark.x - 4);
        expect(await shows(text.length), `${text} whole beside ${live.status}`).toBe(true);
      }
    }
    // The loops step's parts come after REC, so a long line loses them first: while playing, REC shows whole beside every mark.
    const everything = 's.engine.tape = { loopBeats: 4, mode: "roll", rollBeats: 0.25, exiting: false, behindMs: 60000 }; s.engine.fx = { echo: true, reverb: true, sweepLp: true, sweepHp: true, bassKill: true, extra: "crush", extraOn: true }';
    for (const live of LIVES) {
      await show(live, everything);
      await expect(hud.getByTestId('status-text')).toContainText('PLAYING · REC 1:02:05 · ROLL 1/4  CRUSH');
      const status = await box('status-text'); const mark = await box('live-mark');
      expect(status.x + status.width, `the effects line beside ${live.status}`).toBeLessThanOrEqual(mark.x - 4); expect(status.x).toBeGreaterThanOrEqual(11);
      expect(await shows('PLAYING · REC'.length), `REC whole beside ${live.status}`).toBe(true);
      if (live.status === 'live') await hud.screenshot({ path: 'test-results/hud-rec-live-compact.png' });
    }
    await show(OFF, everything);
    await expect(hud.getByTestId('live-mark')).toHaveCount(0);
    const whole = await box('status-text'); expect(whole.x + whole.width).toBeLessThanOrEqual(240 - 11); expect(await shows('PLAYING · REC 1:02:05'.length)).toBe(true);
    // An engine that stopped needs the whole line: no REC and no LIVE mark there.
    await show(LIVES[1]!, 's.engineStopped = true');
    await expect(hud.getByTestId('status-text')).toHaveText('AUDIO STOPPED · RESTART MINIDJ'); await expect(hud.getByTestId('live-mark')).toHaveCount(0);
    const stopped = await box('status-text'); expect(stopped.x).toBeGreaterThanOrEqual(11); expect(stopped.x + stopped.width).toBeLessThanOrEqual(240 - 11);
  } finally { await h.close(); }
});
