// Streaming: the LIVE mark on the HUD, from states sent to the HUD (as tests/app/hud.spec.ts does).
import { expect, test, type Page } from '@playwright/test';
import { launchApp, type AppHandle } from '../support/launch';
import type { LiveState } from '../../src/shared/stream';

const byPage = (part: string) => `BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/${part}/"))`;
const HUD = byPage('hud'); const ENGINE = byPage('engine');

const STARTING: LiveState = { status: 'starting', url: null, lanUrl: null, listeners: 0, problem: null };
const LIVE3: LiveState = { status: 'live', url: 'https://test-abcd1234.trycloudflare.com', lanUrl: null, listeners: 3, problem: null };
const LIVE0_WARN: LiveState = { status: 'live', url: 'https://test-abcd1234.trycloudflare.com', lanUrl: null, listeners: 0, problem: 'no-sound' };
const LIVE100: LiveState = { status: 'live', url: 'https://test-abcd1234.trycloudflare.com', lanUrl: null, listeners: 100, problem: null };
const FAILED: LiveState = { status: 'failed', url: null, lanUrl: null, listeners: 0, problem: 'tunnel-timeout' };
const OFF: LiveState = { status: 'off', url: null, lanUrl: null, listeners: 0, problem: null };

const LEGEND = 'rgb(163, 154, 139)', HOT = 'rgb(255, 90, 31)', AMBER = 'rgb(255, 176, 32)', RED = 'rgb(255, 77, 94)';

/** Stops engine states reaching the bus and waits out its stale notice, so the HUD shows only the states sent here. */
async function quiet(h: AppHandle): Promise<void> {
  await expect.poll(async () => (await h.engineState()) !== null, { timeout: 10000 }).toBe(true);
  await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
  await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
}

/** Sends the HUD the app state with `live`, the engine flowing (unless `engine` says otherwise) and `patch` applied. */
function show(h: AppHandle, live: LiveState, patch = ''): Promise<unknown> {
  return h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, music: { ...s.engine.music, muted: false, clutched: false } }; s.routing = { ...s.routing, problem: null }; s.live = ${JSON.stringify(live)}; ${patch}; ${HUD}.webContents.send("ui:state", s); })()`);
}

const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;
const colourOf = (page: Page, testId: string, prop: string) => page.getByTestId(testId).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

test("the LIVE mark shows each live state in both views, in the look's colours", async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await quiet(h);
    const cases = [[STARTING, 'GOING LIVE', LEGEND, AMBER], [LIVE3, 'LIVE 3', HOT, HOT], [LIVE0_WARN, 'LIVE 0', AMBER, AMBER], [FAILED, 'NO LINK', RED, RED]] as const;
    for (const view of ['large', 'compact'] as const) {
      if (view === 'compact') { await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]); }
      for (const [live, text, textColour, lightColour] of cases) {
        await show(h, live);
        await expect(hud.getByTestId('live-mark-text')).toHaveText(text);
        expect(await colourOf(hud, 'live-mark-text', 'color')).toBe(textColour);
        expect(await colourOf(hud, 'live-mark-light', 'background-color')).toBe(lightColour);
        expect(await colourOf(hud, 'live-mark-light', 'box-shadow') !== 'none').toBe(live === LIVE3);
        if (view === 'large') await expect(hud.getByTestId('footer-hint')).toHaveCount(0);
        else { const b = await box(hud, 'live-mark'); expect(b.x + b.width).toBeLessThanOrEqual(228.5); }
        await hud.screenshot({ path: `test-results/hud-live-${live.status}${live.problem ? `-${live.problem}` : ''}-${view}.png` });
      }
      await show(h, OFF);
      await expect(hud.getByTestId('live-mark')).toHaveCount(0);
      if (view === 'large') await expect(hud.getByTestId('footer-hint')).toBeVisible();
    }
  } finally { await h.close(); }
});

test('a click on the mark opens the panel and does not drag the HUD', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await quiet(h);
    await h.main('(() => { globalThis.__cmds = []; __minidj.bus.on("command", (c) => globalThis.__cmds.push(c)); })()');
    await show(h, LIVE3);
    await hud.getByTestId('live-mark').click();
    await expect.poll(() => h.main<unknown[]>('globalThis.__cmds')).toContainEqual({ cmd: 'showLivePanel' });
    const before = await h.main<number[]>(`${HUD}.getPosition()`);
    const b = await box(hud, 'live-mark');
    await hud.mouse.move(b.x + 4, b.y + b.height / 2); await hud.mouse.down(); await hud.mouse.move(b.x + 44, b.y + b.height / 2, { steps: 4 }); await hud.mouse.up();
    await new Promise((r) => setTimeout(r, 300));
    expect(await h.main<number[]>(`${HUD}.getPosition()`)).toEqual(before);
  } finally { await h.close(); }
});

test('every status text fits beside every mark in the compact view, and the mark beside the footer in the large view', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await quiet(h);
    const marks = [STARTING, LIVE100, FAILED];
    for (const live of marks) {
      await show(h, live);
      await expect(hud.getByTestId('live-mark')).toHaveCount(1);
      // The hint gives way while the mark is lit; the mark, and REC after it, stay inside the footer.
      await expect(hud.getByTestId('footer-hint')).toHaveCount(0);
      const row = await box(hud, 'footer-marks');
      expect(row.x + row.width, `${live.status} in the footer`).toBeLessThanOrEqual(345);
    }
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    const statuses: [string, string][] = [
      ['PLAYING', ''], ['STARTING', 's.engine = null'], ['MUTED', 's.engine.music.muted = true'], ['CLUTCH', 's.engine.music.clutched = true'],
      ['NO SOUND', 's.engine.input.status = "silent"'], ['NO INPUT', 's.engine.input.status = "missing"'],
      ...([['not-following', 'CHECK OUTPUT'], ['no-cable', 'NO CABLE'], ['no-speakers', 'NO SPEAKERS'], ['mic-blocked', 'MIC BLOCKED'], ['no-guard', 'NO GUARD'], ['not-set-up', 'NOT SET UP'], ['helper-blocked', 'HELPER LOST']] as const)
        .map(([problem, text]): [string, string] => [text, `s.routing.problem = ${JSON.stringify(problem)}`]),
    ];
    for (const [text, patch] of statuses) {
      for (const live of marks) {
        await show(h, live, patch);
        await expect(hud.getByTestId('status-text')).toHaveText(text);
        await expect(hud.getByTestId('live-mark')).toHaveCount(1);
        const status = await box(hud, 'status-text'); const mark = await box(hud, 'live-mark');
        expect(status.x + status.width, `${text} beside ${live.status}`).toBeLessThanOrEqual(mark.x - 4);
      }
    }
    // The loops step's longest compact line (the status, then what is on or behind) is cut before every mark.
    const everything = 's.engine.tape = { loopBeats: 4, mode: "roll", rollBeats: 0.25, exiting: false, behindMs: 60000 }; s.engine.fx = { echo: true, reverb: true, sweepLp: true, sweepHp: true, bassKill: true, extra: "crush", extraOn: true }';
    for (const live of marks) {
      await show(h, live, everything);
      await expect(hud.getByTestId('status-text')).toContainText('PLAYING · ROLL 1/4  CRUSH');
      const status = await box(hud, 'status-text'); const mark = await box(hud, 'live-mark');
      expect(status.x + status.width, `the effects line beside ${live.status}`).toBeLessThanOrEqual(mark.x - 4);
      expect(status.x).toBeGreaterThanOrEqual(11);
    }
    await hud.screenshot({ path: 'test-results/hud-live-compact-fx-fit.png' });
    await show(h, OFF, everything);
    await expect(hud.getByTestId('live-mark')).toHaveCount(0);
    const whole = await box(hud, 'status-text'); expect(whole.x + whole.width).toBeLessThanOrEqual(240 - 11);
    await hud.screenshot({ path: 'test-results/hud-live-compact-fit.png' });
    await show(h, LIVE3, 's.engineStopped = true');
    await expect(hud.getByTestId('status-text')).toHaveText('AUDIO STOPPED · RESTART MINIDJ');
    await expect(hud.getByTestId('live-mark')).toHaveCount(0);
  } finally { await h.close(); }
});
