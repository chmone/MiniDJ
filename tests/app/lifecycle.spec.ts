import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('a second launch exits and the first keeps running', async () => { const h = await launchApp(); const userData = await h.main<string>('__minidj.userData'); const second = await launchApp({ env: { MINIDJ_USER_DATA: userData }, expectExit: true }); expect(second.exitCode).toBe(0); await expect.poll(async () => (await h.engineState()) !== null, { timeout: 10000 }).toBe(true); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
test('quit closes the app cleanly', async () => { const h = await launchApp(); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); expect(await exited).toBe(0); });

// The final review, I3: MiniDJ Setup and its uninstaller ask a running MiniDJ to quit cleanly, by
// launching it again with --quit, before anything is ended by force.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
const fake = (cable: 'on' | 'off') => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable, sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) as { cable: string; calls: string[][]; guardEnds?: string[] } }; };

test('a launch with --quit makes the running MiniDJ quit cleanly: routes cleared, cable off, guard stood down', async () => {
  const f = fake('off'); const h = await launchApp({ env: f.env });
  await expect.poll(() => f.read().calls.some((c) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
  const userData = await h.main<string>('__minidj.userData');
  const exited = h.waitForExit();
  const second = await launchApp({ env: { ...f.env, MINIDJ_USER_DATA: userData }, args: ['--quit'], expectExit: true });
  expect(second.exitCode).toBe(0);
  expect(await exited).toBe(0);
  expect(f.read().cable).toBe('off'); expect(f.read().calls.map((c) => c.join(' '))).toContain('audio route clear --pid 10');
  expect(f.read().guardEnds).toEqual(['stopped']);
});

test('a launch with --quit while no MiniDJ runs ends at once and touches nothing', async () => {
  const f = fake('on');
  const r = await launchApp({ env: f.env, args: ['--quit'], expectExit: true });
  expect(r.exitCode).toBe(0); expect(f.read().calls).toEqual([]); expect(f.read().cable).toBe('on');
});
