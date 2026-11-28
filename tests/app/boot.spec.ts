import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
// The final review, M8: only the engine page may record, and it has a content security policy like the others.
test('only the engine page may record, and the engine page has a content security policy under which it opens its input', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    expect(await h.engine.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? null)).toBe("default-src 'self'; script-src 'self'; style-src 'self'");
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    // An inline script in the engine page does not run.
    expect(await h.engine.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__inlineRan = true'; document.head.appendChild(s); return (window as unknown as { __inlineRan?: boolean }).__inlineRan ?? false; })).toBe(false);
    // Asked whether it may record, the HUD is told no and the engine yes. (In a test run Chromium's
    // stand-in media prompt answers the requests themselves; these are the app's own answers.)
    const microphone = (page: typeof hud) => page.evaluate(() => navigator.permissions.query({ name: 'microphone' as PermissionName }).then((s) => s.state));
    expect(await microphone(hud)).toBe('denied');
    expect(await microphone(h.engine)).toBe('granted');
  } finally {
    await h.close();
  }
});

test('app boots with an isolated hidden engine window', async () => {
  const h = await launchApp();
  expect(h.engine.url()).toBe('app://minidj/engine/index.html');
  expect(await h.engine.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await h.main<boolean>('BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes("/engine/") && !w.isVisible())')).toBe(true);
  await h.close();
});
