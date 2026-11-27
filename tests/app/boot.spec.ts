import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('app boots with an isolated hidden engine window', async () => {
  const h = await launchApp();
  expect(h.engine.url()).toBe('app://minidj/engine/index.html');
  expect(await h.engine.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await h.main<boolean>('BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes("/engine/") && !w.isVisible())')).toBe(true);
  await h.close();
});
