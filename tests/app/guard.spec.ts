import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
const setup = () => { const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); return { state, env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, cable: () => JSON.parse(readFileSync(state, 'utf8')).cable as string }; };
test('killing the app outright still switches the cable off', async () => { const f = setup(); const h = await launchApp({ env: f.env }); await expect.poll(f.cable, { timeout: 10000 }).toBe('on'); h.app.process().kill('SIGKILL'); await expect.poll(f.cable, { timeout: 5000 }).toBe('off'); });
test('a clean quit leaves no guard behind to act later', async () => { const f = setup(); const h = await launchApp({ env: f.env }); await expect.poll(f.cable, { timeout: 10000 }).toBe('on'); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(f.cable()).toBe('off'); writeFileSync(f.state, JSON.stringify({ ...JSON.parse(readFileSync(f.state, 'utf8')), cable: 'on' })); await new Promise((r) => setTimeout(r, 5000)); expect(f.cable()).toBe('on'); });

// Beyond the brief: a guard watches before the cable goes on, and without one the cable stays off.

const calls = (state: string) => (JSON.parse(readFileSync(state, 'utf8')).calls as string[][]).map((c) => c.join(' '));

test('the guard is launched before the cable is first switched on', async () => {
  const f = setup(); const h = await launchApp({ env: f.env });
  await expect.poll(f.cable, { timeout: 10000 }).toBe('on');
  const list = calls(f.state);
  const guard = list.findIndex((c) => c.startsWith('guard watch --parent ') && !c.includes('--foreground'));
  const on = list.indexOf('audio cable on');
  expect(guard).toBeGreaterThanOrEqual(0); expect(on).toBeGreaterThan(guard);
  expect(list[guard]).toMatch(/^guard watch --parent \d+ --beat-file .*guard\.beat --timeout-ms 3000$/);
  await h.close();
});

test('a guard that cannot be launched keeps the cable off and the HUD says NO GUARD', async () => {
  const f = setup(); writeFileSync(f.state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false, guardFails: true }));
  const h = await launchApp({ env: f.env }); const hud = await h.windowByPath('/hud/');
  await expect(hud.getByText('NO GUARD')).toBeVisible({ timeout: 10000 });
  await expect.poll(async () => (await h.main<{ routing: { problem: string } }>('__minidj.bus.appState')).routing.problem).toBe('no-guard');
  // Long enough for a launch to be tried again at a check, which fails again.
  await new Promise((r) => setTimeout(r, 6000));
  expect(calls(f.state)).not.toContain('audio cable on'); expect(f.cable()).toBe('off');
  expect(calls(f.state).filter((c) => c.startsWith('guard watch')).length).toBeGreaterThanOrEqual(2);
  await h.close();
});
