import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
const high = async (h: Awaited<ReturnType<typeof launchApp>>) => (await h.engineState())!.music.eqHighDb;
test('a tap is one step and a hold turns steadily until release', async () => {
  const h = await launchApp();
  try {
    const hud = await h.windowByPath('/hud/'); await hud.bringToFront(); await hud.getByTestId('hud-root').click();
    // A key pressed before the engine's first state would be lost, and the state read would be null.
    await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true);
    await hud.keyboard.press('Numpad9'); await expect.poll(() => high(h)).toBeCloseTo(1.92, 1);
    // From the bottom of the band, so that the hold has 22 dB to turn through before it could reach the top.
    for (let i = 0; i < 8; i++) { await h.dispatch({ id: 'high_down', phase: 'down' }); await h.dispatch({ id: 'high_down', phase: 'up' }); }
    await expect.poll(() => high(h)).toBe(-12);
    // The hold turns 6 dB a second: its rate is measured between two readings 1 s apart, once it turns (past the press's own step).
    await hud.keyboard.down('Numpad9'); await expect.poll(() => high(h), { intervals: [20] }).toBeGreaterThan(-12 + 1.92 + 0.2);
    const from = await high(h); const fromAt = Date.now();
    await new Promise((r) => setTimeout(r, 1000));
    const to = await high(h); const toAt = Date.now(); await hud.keyboard.up('Numpad9');
    const rate = (to - from) / ((toAt - fromAt) / 1000); expect(rate).toBeGreaterThan(4.2); expect(rate).toBeLessThan(7.8);
    // The release reaches the engine a moment after the key goes up, and the hold stops there at once: the
    // value it must stay at is read once two readings agree (a hold that went on would never agree).
    let v = Number.NaN;
    await expect.poll(async () => { const now = await high(h); const still = Math.abs(now - v) < 0.01; v = now; return still; }, { timeout: 5000 }).toBe(true);
    await new Promise((r) => setTimeout(r, 700)); expect(await high(h)).toBeCloseTo(v, 1);
  } finally { await h.close(); }
});
test('Enter toggles the filter on a quick release', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true); await hud.keyboard.press('NumpadEnter'); await expect.poll(async () => (await h.engineState())!.music.filterOn).toBe(false); await h.close(); });
test('switching the keypad off stops keys', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await hud.keyboard.press('Numpad9'); await new Promise((r) => setTimeout(r, 2000)); expect(await high(h)).toBe(0); await h.close(); });
test('losing focus while holding stops the turn', async () => {
  const h = await launchApp();
  try {
    const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click();
    // The engine's first state: before it, its page does not hear actions yet (as the other tests here wait for it).
    await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true);
    // From the bottom of the band: a turn that went on would need over 3 s to reach the top, so it cannot hide there.
    for (let i = 0; i < 7; i++) { await h.dispatch({ id: 'high_down', phase: 'down' }); await h.dispatch({ id: 'high_down', phase: 'up' }); }
    await expect.poll(() => high(h)).toBe(-12);
    await hud.keyboard.down('Numpad9'); await new Promise((r) => setTimeout(r, 900));
    await hud.evaluate(() => window.dispatchEvent(new Event('blur'))); await new Promise((r) => setTimeout(r, 600));
    const v = await high(h); await new Promise((r) => setTimeout(r, 1000)); expect(await high(h)).toBeCloseTo(v, 1);
  } finally { await h.close(); }
});
test('* held with a key makes a big move, * alone does nothing, and / brings everything home', async () => {
  const h = await launchApp();
  try {
    const hud = await h.windowByPath('/hud/'); await hud.bringToFront(); await hud.getByTestId('hud-root').click();
    const music = async () => (await h.engineState())!.music;
    await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
    // * alone changes nothing at all: the whole music state is the same two seconds after it.
    const snapshot = async () => { const m = await music(); return { gainDb: m.gainDb, eqLowDb: m.eqLowDb, eqMidDb: m.eqMidDb, eqHighDb: m.eqHighDb, filterPos: m.filterPos, filterOn: m.filterOn, muted: m.muted, clutched: m.clutched }; };
    const before = await snapshot();
    await hud.keyboard.down('NumpadMultiply'); await hud.keyboard.up('NumpadMultiply'); await new Promise((r) => setTimeout(r, 2000));
    expect(await snapshot()).toEqual(before);
    await hud.keyboard.down('NumpadMultiply'); await hud.keyboard.press('Numpad9'); await hud.keyboard.press('Numpad1'); await hud.keyboard.up('NumpadMultiply');
    await expect.poll(async () => { const m = await music(); return [m.eqHighDb, m.gainDb]; }).toEqual([6, -6]);
    await hud.keyboard.press('Numpad7'); await expect.poll(async () => (await music()).muted).toBe(true);
    await hud.keyboard.press('NumpadDivide');
    await expect.poll(async () => { const m = await music(); return [m.eqHighDb, m.gainDb, m.muted]; }).toEqual([0, 0, false]);
  } finally { await h.close(); }
});
