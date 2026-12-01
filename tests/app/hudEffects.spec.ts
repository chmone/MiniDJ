import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
const byPage = (part: string) => `BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/${part}/"))`;
const HUD = byPage('hud'); const ENGINE = byPage('engine');
const HOT = 'rgb(255, 90, 31)', LEGEND = 'rgb(163, 154, 139)', AMBER = 'rgb(255, 176, 32)';
test('the tempo, the loop and the effects show on the HUD, and the longest line stays inside, in both views', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
    // Only the states sent here reach the page: stop the engine's, and wait out the bus's stale notice.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const tape = (o: object = {}) => ({ loopBeats: 4, mode: 'live', rollBeats: null, exiting: false, behindMs: 0, ...o });
    const fx = (o: object = {}) => ({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, extra: 'flanger', extraOn: false, ...o });
    const show = (engine: object, source = 'SPOTIFY') => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, ...${JSON.stringify(engine)} }; s.source = { label: ${JSON.stringify(source)} }; s.routing = { ...s.routing, problem: null }; ${HUD}.webContents.send("ui:state", s); })()`);
    const looping = { tempo: 124, tape: tape({ mode: 'loop' }), fx: fx({ echo: true }) };
    const gated = { tempo: 124, tape: tape({ mode: 'loop' }), fx: fx({ extra: 'gate', extraOn: true }) };
    const behind = { tempo: null, tape: tape({ mode: 'delayed', behindMs: 3900 }), fx: fx() };
    const everything = { tempo: 124, tape: tape({ mode: 'roll', rollBeats: 0.25, behindMs: 60000 }), fx: fx({ echo: true, reverb: true, sweepLp: true, sweepHp: true, bassKill: true, extra: 'crush', extraOn: true }) };
    const parts = hud.locator('[data-testid^="fx-"]');
    const colours = () => parts.evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
    // Large view: the tempo on the source row, the parts on their own line.
    await show(looping); await expect(hud.getByTestId('tempo')).toHaveText('124 BPM'); await expect(parts).toHaveText(['LOOP 4', 'FLANGER', 'ECHO']);
    expect(await colours()).toEqual([HOT, LEGEND, HOT]);
    await show(gated); await expect(parts).toHaveText(['LOOP 4', 'GATE']); expect(await colours()).toEqual([HOT, HOT]);
    await show(behind); await expect(hud.getByTestId('tempo')).toHaveCount(0); await expect(parts).toHaveText(['LOOP 4', 'FLANGER', '-3.9 s']); expect(await colours()).toEqual([LEGEND, LEGEND, AMBER]);
    await show(everything, 'A MUSIC PLAYER WITH A VERY LONG NAME INDEED');
    await expect(parts).toHaveText(['ROLL 1/4', 'CRUSH', 'ECHO', 'REVERB', 'LP SWEEP', 'HP SWEEP', 'BASS KILL', '-60.0 s']);
    const line = (await hud.getByTestId('effects').boundingBox())!; expect(line.x + line.width).toBeLessThanOrEqual(345 + 1);
    const name = (await hud.getByTestId('source-label').boundingBox())!; const tempo = (await hud.getByTestId('tempo').boundingBox())!;
    expect(name.x + name.width).toBeLessThanOrEqual(20 + 190 + 1); expect(tempo.x).toBeGreaterThan(name.x + name.width);
    await hud.screenshot({ path: 'test-results/hud-large-fx.png' });
    // While the audio does not flow, the line and the tempo are blank, as the compact line leaves them out: a silent or stopped engine's are no longer true.
    await show(looping); await expect(parts).toHaveCount(3);
    await h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: false }; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(parts).toHaveCount(0); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    await show(looping); await expect(hud.getByTestId('tempo')).toHaveText('124 BPM');
    await h.main(`(() => { const s = { ...__minidj.bus.appState, engineStopped: true }; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(hud.getByTestId('status-text')).toHaveText('AUDIO STOPPED · RESTART MINIDJ');
    await expect(parts).toHaveCount(0); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    // Before the engine has said anything about them, the line is empty.
    await h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true }; delete s.engine.tape; delete s.engine.fx; delete s.engine.tempo; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(parts).toHaveCount(0); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    // Compact view: the hot and amber parts follow the status in its line; no tempo.
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await show(looping); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · LOOP 4  ECHO'); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    await show(gated); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · LOOP 4  GATE');
    await show(behind); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · -3.9 s');
    await show({ tempo: null, tape: tape(), fx: fx() }); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING');
    await show(everything); await expect(hud.getByTestId('status-text')).toContainText('PLAYING · ROLL 1/4  CRUSH');
    const box = (await hud.getByTestId('status-text').boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(11); expect(box.x + box.width).toBeLessThanOrEqual(240 - 11);
    await hud.screenshot({ path: 'test-results/hud-compact-fx.png' });
  } finally { await h.close(); }
});
