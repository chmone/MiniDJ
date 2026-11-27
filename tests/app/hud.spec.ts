import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('the HUD shows live values and stays out of the way', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  expect(await h.main<boolean>('BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/hud/")).isAlwaysOnTop()')).toBe(true);
  await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0'); await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); await expect(hud.getByTestId('eq-high-value')).toHaveText('+1.9');
  for (let i = 0; i < 3; i++) { await h.dispatch({ id: 'filter_down', phase: 'down' }); await h.dispatch({ id: 'filter_down', phase: 'up' }); } await expect(hud.getByTestId('filter-value')).toHaveText('LP 7.5kHz');
  await hud.screenshot({ path: 'test-results/hud-large.png' });
  // The keybind guide opens with the HUD and shows the key table from the settings.
  const guide = await h.windowByPath('/guide/');
  await expect(guide.getByTestId('guide-key-9')).toContainText('Highs +1.92 dB'); await expect(guide.getByTestId('guide-key-enter')).toContainText('Toggle music filter');
  await guide.screenshot({ path: 'test-results/guide.png' });
  await h.close();
});
test('the view toggle resizes around the corner and is remembered', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); const size = () => h.main<number[]>('BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/hud/")).getSize()');
  expect(await size()).toEqual([366, 306]); await hud.getByTestId('view-toggle').click(); await expect.poll(size).toEqual([240, 132]); await hud.screenshot({ path: 'test-results/hud-compact.png' });
  expect(await h.main<string>('__minidj.settings.get().hud.view')).toBe('compact'); await h.close();
});
test('the keypad switch shows on the badge', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD ARMED'); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD OFF'); await h.close(); });
test('hiding the HUD leaves the engine running', async () => { const h = await launchApp(); await h.main('__minidj.bus.command({ cmd: "toggleHud" })'); await new Promise((r) => setTimeout(r, 1500)); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
