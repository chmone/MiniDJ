import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('a second launch exits and the first keeps running', async () => { const h = await launchApp(); const userData = await h.main<string>('__minidj.userData'); const second = await launchApp({ env: { MINIDJ_USER_DATA: userData }, expectExit: true }); expect(second.exitCode).toBe(0); await expect.poll(async () => (await h.engineState()) !== null, { timeout: 10000 }).toBe(true); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
test('quit closes the app cleanly', async () => { const h = await launchApp(); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); expect(await exited).toBe(0); });
