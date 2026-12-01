// Streaming: the Go Live panel, from states sent to it (as tests/app/hud.spec.ts does for the HUD).
import { expect, test, type Page } from '@playwright/test';
import { panelStatus } from '../../src/renderer/live/words';
import type { LiveState, StreamSettings } from '../../src/shared/stream';
import { launchApp, type AppHandle } from '../support/launch';

// A window being destroyed can still be listed, its page gone first: it is skipped (reading the page throws "Object has been destroyed").
const byPage = (part: string) => `BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.getURL().includes("/${part}/"))`;
const count = (part: string) => `BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && !w.webContents.isDestroyed() && w.webContents.getURL().includes("/${part}/")).length`;
const PANEL = byPage('live'); const ENGINE = byPage('engine');
const URL1 = 'https://test-abcd1234.trycloudflare.com', LAN = 'http://192.168.1.23:47474/';
const STREAM: StreamSettings = { kbps: 256, cap: 25, lan: true, dj: 'MiniDJ' };
const live = (o: Partial<LiveState>): LiveState => ({ status: 'off', url: null, lanUrl: null, listeners: 0, problem: null, ...o });

/** Stops engine states reaching the bus (each would send the panel the real state) and waits out the stale notice. */
async function quiet(h: AppHandle): Promise<void> {
  await expect.poll(async () => (await h.engineState()) !== null, { timeout: 10000 }).toBe(true);
  await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
  await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
}
const show = (h: AppHandle, l: LiveState, stream: StreamSettings = STREAM) => h.main(`(() => { const s = __minidj.bus.appState; s.live = ${JSON.stringify(l)}; s.stream = ${JSON.stringify(stream)}; ${PANEL}.webContents.send("ui:state", s); })()`);
const recordCommands = (h: AppHandle) => h.main('(() => { globalThis.__cmds = []; __minidj.bus.on("command", (c) => globalThis.__cmds.push(c)); })()');
const commands = (h: AppHandle) => h.main<unknown[]>('globalThis.__cmds');
/** Everything in the panel that overflows its own box (a field's text scrolls, so fields are left out). */
const cutOff = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.live, .live *')]
  .filter((el) => el.tagName !== 'INPUT' && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
  .map((el) => el.getAttribute('data-testid') ?? el.className));
async function openPanel(h: AppHandle): Promise<Page> {
  await h.main('__minidj.bus.command({ cmd: "showLivePanel" })');
  return h.windowByPath('/live/');
}

test('Go Live panel… opens one panel, frameless and focusable, and asking again brings it forward', async () => {
  const h = await launchApp();
  try {
    const panel = await openPanel(h);
    await expect(panel.getByTestId('live-root')).toBeVisible();
    expect(await h.main<number[]>(`${PANEL}.getSize()`)).toEqual([360, 440]);
    expect(await h.main<boolean>(`${PANEL}.isAlwaysOnTop()`)).toBe(false);
    expect(await h.main<boolean>(`${PANEL}.isFocusable()`)).toBe(true);
    await h.main('__minidj.bus.command({ cmd: "showLivePanel" })');
    await new Promise((r) => setTimeout(r, 500));
    expect(await h.main<number>(count('live'))).toBe(1);
  } finally { await h.close(); }
});

test('the panel shows each state in words, and nothing in it is cut off', async () => {
  const h = await launchApp();
  try {
    await quiet(h); const panel = await openPanel(h); await expect(panel.getByTestId('live-root')).toBeVisible();
    const states: LiveState[] = [
      live({}), live({ status: 'starting' }),
      live({ status: 'live', url: URL1, lanUrl: LAN, listeners: 3 }), live({ status: 'live', lanUrl: LAN, listeners: 1 }),
      ...(['link-dropped', 'link-changed', 'no-sound', 'no-network'] as const).map((problem) => live({ status: 'live', url: problem === 'link-dropped' ? null : URL1, lanUrl: LAN, listeners: 3, problem })),
      // A link whose program has lost its connection keeps its link while it tries to get it back.
      live({ status: 'live', url: URL1, lanUrl: LAN, listeners: 3, problem: 'link-dropped' }),
      ...(['tunnel-missing', 'tunnel-blocked', 'tunnel-failed', 'tunnel-timeout', 'tunnel-busy'] as const).map((problem) => live({ status: 'live', lanUrl: LAN, listeners: 2, problem })),
      ...(['tunnel-missing', 'tunnel-blocked', 'tunnel-failed', 'tunnel-timeout', 'tunnel-busy', 'stream-failed', 'no-network'] as const).map((problem) => live({ status: 'failed', problem })),
    ];
    let n = 0;
    for (const l of states) {
      for (const lan of [true, false]) {
        await show(h, l, { ...STREAM, lan });
        await expect(panel.getByTestId('live-status')).toHaveText(panelStatus(l).text);
        await expect(panel.getByTestId('live-link')).toHaveValue(l.url ?? '');
        await expect(panel.getByTestId('live-lan-row')).toHaveCount(l.lanUrl ? 1 : 0);
        if (l.lanUrl) await expect(panel.getByTestId('live-lan-link')).toHaveValue(l.lanUrl);
        await expect(panel.getByTestId('live-count')).toHaveText(`${l.listeners} OF 25 LISTENING`);
        await expect(panel.getByTestId('live-upload')).toHaveText('A full room uses about 7.0 Mbit/s of upload.');
        await expect(panel.getByTestId('live-firewall')).toHaveCount(lan ? 1 : 0);
        await expect(panel.getByTestId('live-retry')).toHaveCount(l.status === 'failed' ? 1 : 0);
        await expect(panel.getByTestId('live-wifi-instead')).toHaveCount(l.status === 'failed' ? 1 : 0);
        // STOP whenever Go Live is not off: after a failure it clears the failure, beside TRY AGAIN.
        await expect(panel.getByTestId('live-go')).toHaveText(l.status === 'off' ? 'GO LIVE' : 'STOP');
        expect(await cutOff(panel), `${JSON.stringify(l)} lan ${lan}`).toEqual([]);
        if (lan) await panel.screenshot({ path: `test-results/live-panel-${++n}.png` });
      }
    }
  } finally { await h.close(); }
});

test('every control sends its command', async () => {
  const h = await launchApp();
  try {
    await quiet(h); const panel = await openPanel(h); await expect(panel.getByTestId('live-root')).toBeVisible();
    await recordCommands(h);
    const LIVE = live({ status: 'live', url: URL1, lanUrl: LAN, listeners: 3 });
    // A setting changed by the last click sends the panel the real state within 33 ms: wait it out, then send ours.
    const act = async (state: LiveState, testId: string, ...expected: unknown[]) => {
      await new Promise((r) => setTimeout(r, 150)); await show(h, state); await expect(panel.getByTestId('live-status')).toHaveText(panelStatus(state).text);
      const before = (await commands(h)).length;
      await panel.getByTestId(testId).click();
      await expect.poll(async () => (await commands(h)).slice(before)).toEqual(expected);
    };
    await act(LIVE, 'live-copy', { cmd: 'copyLiveLink', which: 'public' });
    await expect(panel.getByTestId('live-copy')).toHaveText('COPIED');
    await expect(panel.getByTestId('live-copy')).toHaveText('COPY', { timeout: 3500 });
    await act(LIVE, 'live-lan-copy', { cmd: 'copyLiveLink', which: 'lan' });
    await act(LIVE, 'live-kbps-320', { cmd: 'setStream', stream: { kbps: 320 } });
    await act(LIVE, 'live-room-plus', { cmd: 'setStream', stream: { cap: 26 } });
    await act(LIVE, 'live-room-minus', { cmd: 'setStream', stream: { cap: 24 } });
    await act(LIVE, 'live-wifi', { cmd: 'setStream', stream: { lan: false } });
    await act(LIVE, 'live-go', { cmd: 'stopLive' });
    await act(live({ status: 'failed', problem: 'tunnel-timeout' }), 'live-retry', { cmd: 'goLive' });
    await act(live({ status: 'failed', problem: 'tunnel-timeout' }), 'live-wifi-instead', { cmd: 'setStream', stream: { lan: true } }, { cmd: 'goLive', wifiOnly: true });
    await act(live({ status: 'failed', problem: 'tunnel-timeout' }), 'live-go', { cmd: 'stopLive' });
    await act(live({}), 'live-go', { cmd: 'goLive' });
    await show(h, LIVE);
    const before = (await commands(h)).length;
    await panel.getByTestId('live-dj').fill('DJ Kat'); await panel.getByTestId('live-dj').press('Enter');
    await expect.poll(async () => (await commands(h)).slice(before)).toEqual([{ cmd: 'setStream', stream: { dj: 'DJ Kat' } }]);
  } finally { await h.close(); }
});

test('Escape and × close the panel, and closing it sends nothing', async () => {
  const h = await launchApp();
  try {
    await recordCommands(h);
    let panel = await openPanel(h); await expect(panel.getByTestId('live-root')).toBeVisible();
    // The window closes on the key going down, so the press itself may find its page gone.
    await panel.keyboard.press('Escape').catch(() => {});
    await expect.poll(() => h.main<number>(count('live')), { timeout: 3000 }).toBe(0);
    // Playwright too has seen that page go, so the next panel found is the new one.
    const first = panel; await expect.poll(() => first.isClosed(), { timeout: 3000 }).toBe(true);
    panel = await openPanel(h); await expect(panel.getByTestId('live-root')).toBeVisible();
    // The click closes the page it is in, so the click itself may find its page gone: then the page must be closed.
    const second = panel; await second.getByTestId('live-close').click().catch(async () => { await expect.poll(() => second.isClosed(), { timeout: 3000 }).toBe(true); });
    await expect.poll(() => h.main<number>(count('live')), { timeout: 3000 }).toBe(0);
    expect(await commands(h)).toEqual([{ cmd: 'showLivePanel' }, { cmd: 'showLivePanel' }]);
  } finally { await h.close(); }
});
