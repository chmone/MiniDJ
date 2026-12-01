import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { chmodSync, renameSync } from 'node:fs'; import { createRequire } from 'node:module';
import { launchApp } from '../support/launch';
const fake = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) }; };
test('the app switches the cable on, routes Spotify, and undoes both on quit', async () => {
  const f = fake(); const h = await launchApp({ env: f.env }); const hud = await h.windowByPath('/hud/');
  await expect.poll(() => f.read().cable, { timeout: 10000 }).toBe('on'); await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true); await expect(hud.getByText('SPOTIFY')).toBeVisible();
  const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(f.read().cable).toBe('off'); expect(f.read().calls.some((c: string[]) => c.join(' ') === 'audio route clear --pid 10')).toBe(true);
});
test('a route Windows remembered from a crash is cleared before the cable goes on, and Spotify is routed only once MiniDJ hears the cable', async () => {
  const f = fake(); writeFileSync(f.state, JSON.stringify({ ...f.read(), sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true, routed: true }] }));
  const h = await launchApp({ env: f.env });
  try {
    await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 15000 }).toBe(true);
    const calls = (f.read().calls as string[][]).map((c) => c.join(' '));
    const cleared = calls.indexOf('audio route clear --pid 10'), on = calls.indexOf('audio cable on'), set = calls.indexOf('audio route set --pid 10');
    expect(cleared).toBeGreaterThanOrEqual(0); expect(on).toBeGreaterThan(cleared); expect(set).toBeGreaterThan(on);
  } finally { await h.close(); }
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

// The final review, I2: a helper that cannot be started in the middle of a session (an antivirus taking
// it away, say). The app says so, still counts the cable as on, and at quit leaves it to the guard.
test('a helper taken away mid-session: the HUD says HELPER LOST, and the quit leaves the guard to switch the cable off', async () => {
  const f = fake(); const dir = mkdtempSync(join(tmpdir(), 'minidj-blocked-'));
  const wrapper = join(dir, 'minidj-helper'); const away = join(dir, 'minidj-helper.quarantined');
  const electron = createRequire(import.meta.url)('electron') as string;
  writeFileSync(wrapper, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${electron}" "${resolve('tests/support/fake-helper.mjs')}" "$@"\n`); chmodSync(wrapper, 0o755);
  const h = await launchApp({ env: { ...f.env, MINIDJ_HELPER: wrapper } });
  try {
    await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
    renameSync(wrapper, away);
    const hud = await h.windowByPath('/hud/');
    await expect(hud.getByTestId('status-text')).toHaveText('HELPER LOST', { timeout: 10000 });
    expect((await h.main<{ routing: { cable: string; problem: string } }>('__minidj.bus.appState')).routing).toMatchObject({ cable: 'on', problem: 'helper-blocked' });
    expect(f.read().cable).toBe('on');
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    // MiniDJ could not switch the cable off and did not stand its guard down: the guard switched it off once MiniDJ had gone.
    expect(f.read().cable).toBe('off'); expect(f.read().guardEnds).toEqual(['parent']);
  } finally {
    await h.close();
  }
});

// The final review, I6: a log file in the app's data folder, for testers to send.
test('minidj.log has the start, each take-hold and let-go with its reason, and the warnings, without the home folder', async () => {
  const f = fake(); const data = mkdtempSync(join(tmpdir(), 'minidj-log-data-'));
  const h = await launchApp({ env: { ...f.env, MINIDJ_USER_DATA: data } });
  await expect.poll(() => f.read().calls.some((c: string[]) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
  await h.main('console.warn("could not open " + process.env.HOME + "/MiniDJ/x")');
  const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
  const text = readFileSync(join(data, 'minidj.log'), 'utf8');
  expect(text).toMatch(/^\S+Z INFO MiniDJ \d+\.\d+\.\d+ started on linux /);
  expect(text).toContain(' INFO Routing: took hold of the cable: MiniDJ started\n');
  expect(text).toContain(' WARN could not open ~/MiniDJ/x\n');
  expect(text).toContain(' INFO Routing: let go of the cable: MiniDJ is quitting\n');
  expect(text).not.toContain(`${process.env.HOME}/MiniDJ`);
});

// The final review, M2: Windows ending the session runs no shutdown steps; the cable goes off at once.
const HUD_WINDOW = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/"))';
test('the session ending switches the cable off at once, before Windows ends the app', async () => {
  const f = fake(); const h = await launchApp({ env: f.env });
  try {
    await expect.poll(() => f.read().cable, { timeout: 10000 }).toBe('on');
    // Windows sends every window the end of the session; the cable is off when the handler returns.
    await h.main(`${HUD_WINDOW}.emit("session-end", { reasons: ["logoff"] })`);
    expect(f.read().cable).toBe('off');
    expect((f.read().calls as string[][]).map((c) => c.join(' ')).at(-1)).toBe('audio cable off');
  } finally {
    await h.close();
  }
});

test('the session ending with the cable already off runs no helper command', async () => {
  const f = fake(); writeFileSync(f.state, JSON.stringify({ ...f.read(), cable: 'absent' }));
  // The Corner HUD check, 5 s after start, is a helper command of its own: it is put off past the end of this test.
  const h = await launchApp({ env: { ...f.env, MINIDJ_CORNER_HUD_CHECKS_MS: '600000' } });
  try {
    await expect.poll(async () => (await h.main<{ routing: { problem: string } }>('__minidj.bus.appState')).routing.problem, { timeout: 10000 }).toBe('no-cable');
    // The cable's commands only: the end of the session would run `audio cable off`, before its handler returns.
    const audio = () => (f.read().calls as string[][]).filter((c) => c[0] === 'audio').length;
    const before = audio();
    await h.main(`${HUD_WINDOW}.emit("session-end", { reasons: ["shutdown"] })`);
    expect(audio()).toBe(before);
    await new Promise((r) => setTimeout(r, 2000)); // and none comes after
    expect(audio()).toBe(before);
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
