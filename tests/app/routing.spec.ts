import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
const fake = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) }; };
test('the app switches the cable on, routes Spotify, and undoes both on quit', async () => {
  const f = fake(); const h = await launchApp({ env: f.env }); const hud = await h.windowByPath('/hud/');
  await expect.poll(() => f.read().cable, { timeout: 10000 }).toBe('on'); await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true); await expect(hud.getByText('SPOTIFY')).toBeVisible();
  const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(f.read().cable).toBe('off'); expect(f.read().calls.some((c: string[]) => c.join(' ') === 'audio route clear --pid 10')).toBe(true);
});
test('a missing helper leaves the app running and says so', async () => { const h = await launchApp({ env: { MINIDJ_HELPER: '/nonexistent/helper.exe' } }); await expect.poll(async () => (await h.main<{ routing: { problem: string } }>('__minidj.bus.appState')).routing.problem).toBe('helper-missing'); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });

// Beyond the brief: the shutdown steps run however the app is asked to quit.
test('a SIGTERM also clears the routes and switches the cable off before the app ends', async () => {
  const f = fake(); const h = await launchApp({ env: f.env });
  await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
  const exited = h.waitForExit(); h.app.process().kill('SIGTERM'); await exited;
  expect(f.read().cable).toBe('off'); expect(f.read().calls.some((c: string[]) => c.join(' ') === 'audio route clear --pid 10')).toBe(true);
});

// The final review, C1: a cable that Windows remembers as the default becomes the default again when it
// is switched on. The app puts the default right before it routes anything into the cable.
test('a cable remembered as the default is moved back once it is on, before Spotify is routed', async () => {
  const f = fake(); writeFileSync(f.state, JSON.stringify({ ...f.read(), defaultIsCable: true }));
  const h = await launchApp({ env: f.env });
  try {
    await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
    const calls = (f.read().calls as string[][]).map((c) => c.join(' '));
    const on = calls.indexOf('audio cable on'); const set = calls.indexOf('audio route set --pid 10');
    expect(on).toBeGreaterThanOrEqual(0); expect(set).toBeGreaterThan(on);
    expect(calls.slice(on + 1, set)).toContain('audio defaults avoid-cable');
    expect(f.read().defaultIsCable).toBe(false);
  } finally {
    await h.close();
  }
});

test('a helper that never answers does not keep the app from quitting', async () => {
  const hang = join(mkdtempSync(join(tmpdir(), 'minidj-hang-')), 'hang.mjs'); writeFileSync(hang, 'setTimeout(() => {}, 8000);\n');
  const h = await launchApp({ env: { MINIDJ_HELPER: hang } });
  await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, { timeout: 10000 }).toBe(true);
  const started = Date.now(); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })');
  expect(await exited).toBe(0); expect(Date.now() - started).toBeLessThan(6000);
});
