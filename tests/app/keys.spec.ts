import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
const high = async (h: Awaited<ReturnType<typeof launchApp>>) => (await h.engineState())!.music.eqHighDb;
test('a tap is one step and a hold turns slowly until release', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.bringToFront(); await hud.getByTestId('hud-root').click();
  await hud.keyboard.press('Numpad9'); await expect.poll(() => high(h)).toBeCloseTo(1.92, 1);
  await hud.keyboard.down('Numpad9'); await new Promise((r) => setTimeout(r, 1850)); await hud.keyboard.up('Numpad9'); const v = await high(h); expect(v).toBeGreaterThan(1.92 + 1.92 + 2.2); expect(v).toBeLessThan(1.92 + 1.92 + 4.2);
  await new Promise((r) => setTimeout(r, 700)); expect(await high(h)).toBeCloseTo(v, 1); await h.close();
});
test('Enter toggles the filter on a quick release', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await hud.keyboard.press('NumpadEnter'); await expect.poll(async () => (await h.engineState())!.music.filterOn).toBe(false); await h.close(); });
test('switching the keypad off stops keys', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await hud.keyboard.press('Numpad9'); await new Promise((r) => setTimeout(r, 500)); expect(await high(h)).toBe(0); await h.close(); });
test('losing focus while holding stops the turn', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await hud.keyboard.down('Numpad9'); await new Promise((r) => setTimeout(r, 900));
  await hud.evaluate(() => window.dispatchEvent(new Event('blur'))); await new Promise((r) => setTimeout(r, 300)); const v = await high(h); await new Promise((r) => setTimeout(r, 1000)); expect(await high(h)).toBeCloseTo(v, 1); await h.close();
});
