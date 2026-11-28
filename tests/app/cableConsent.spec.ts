import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
test("without Setup's yes the cable is never touched", async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'on', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false }));
  const read = () => JSON.parse(readFileSync(state, 'utf8')); const cableCalls = () => read().calls.filter((c: string[]) => c[0] === 'audio' || c[0] === 'guard');
  const h = await launchApp({ env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_CABLE_CONSENT: '0' } });
  try {
    const hud = await h.windowByPath('/hud/');
    await expect(hud.getByText('NOT SET UP')).toBeVisible(); await expect.poll(async () => (await h.engineState())?.audioFlowing, { timeout: 15000 }).toBe(true); await new Promise((r) => setTimeout(r, 3000));
    expect(cableCalls()).toEqual([]); expect(read().cable).toBe('on');
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited; expect(cableCalls()).toEqual([]); expect(read().cable).toBe('on');
  } finally {
    await h.close();
  }
});

// Beyond the brief: what the app says and listens to without a yes, how it says to change that, the
// keyboard helper, and a test run's yes.

import type { ExposedEngineBridge } from '../../src/preload/engine';
import type { AppState, RoutingState } from '../../src/shared/state';
import type { AppHandle } from '../support/launch';

/** Generous limits for anything that waits on a process or on the engine. */
const LONG = { timeout: 15000 };
const NOT_SET_UP: RoutingState = { cable: 'unavailable', holding: false, apps: [], problem: 'not-set-up' };
const HELP = 'MiniDJ is not using the VB-CABLE audio driver on this PC, so Spotify does not play through MiniDJ.\n\nRun MiniDJ Setup again. It installs VB-CABLE, or asks whether MiniDJ may use the one that is already there.';

const routingOf = async (h: AppHandle) => (await h.main<AppState>('__minidj.bus.appState')).routing;
/** The input the engine was told to listen to when it started. */
const startInput = (h: AppHandle) => h.engine.evaluate(() => (window as unknown as { minidjEngine: ExposedEngineBridge }).minidjEngine.config.inputMatch);

/** A fake helper whose state file starts with the cable `cable`. */
function fakeHelper(cable: 'on' | 'off') {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fh-'));
  const state = join(dir, 'state.json'), feed = join(dir, 'keys.txt');
  writeFileSync(state, JSON.stringify({ cable, sessions: [], calls: [], defaultIsCable: false })); writeFileSync(feed, '');
  const read = () => JSON.parse(readFileSync(state, 'utf8')) as { cable: string; calls: string[][]; keyConfigs?: unknown[] };
  return {
    env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: feed },
    read,
    cableCalls: () => read().calls.filter((c) => c[0] === 'audio' || c[0] === 'guard'),
  };
}

/** Catches the app's message boxes where they would be shown: their options, and the URL of the window each is attached to. */
async function catchMessageBoxes(h: AppHandle): Promise<() => Promise<{ parent: string | null; options: unknown }[]>> {
  await h.app.evaluate(({ dialog, BrowserWindow }) => {
    const shown: { parent: string | null; options: unknown }[] = [];
    (globalThis as Record<string, unknown>).__messageBoxes = shown;
    dialog.showMessageBox = async (...args: unknown[]) => {
      shown.push({ parent: args[0] instanceof BrowserWindow ? args[0].webContents.getURL() : null, options: args.at(-1) });
      return { response: 0, checkboxChecked: false };
    };
  });
  return () => h.main('globalThis.__messageBoxes');
}

test('without a yes the app says so from the start, is not told to listen to the cable, and "Set up the audio cable…" says on the HUD how to change that', async () => {
  // Told to listen to the cable, as the installed app is.
  const h = await launchApp({ env: { MINIDJ_CABLE_CONSENT: '0', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
  try {
    expect(await routingOf(h)).toEqual(NOT_SET_UP);
    await expect.poll(() => startInput(h), LONG).toBe('');
    await h.windowByPath('/hud/');
    const shown = await catchMessageBoxes(h);
    await h.main('__minidj.bus.command({ cmd: "cableSetupHelp" })');
    await expect.poll(shown, LONG).toEqual([{ parent: 'app://minidj/hud/index.html', options: { type: 'info', buttons: ['OK'], message: HELP } }]);
    // With the HUD's window gone, the box is shown on its own.
    await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/hud/'))?.destroy());
    await h.main('__minidj.bus.command({ cmd: "cableSetupHelp" })');
    await expect.poll(async () => (await shown()).length, LONG).toBe(2);
    expect((await shown())[1]).toEqual({ parent: null, options: { type: 'info', buttons: ['OK'], message: HELP } });
    expect(await routingOf(h)).toEqual(NOT_SET_UP);
  } finally {
    await h.close();
  }
});

test('without a yes the keyboard helper still runs, and no cable command does', async () => {
  const f = fakeHelper('on');
  const h = await launchApp({ env: { ...f.env, MINIDJ_FORCE_HELPER_KEYS: '1', MINIDJ_CABLE_CONSENT: '0' } });
  try {
    await expect.poll(async () => (await h.main<AppState>('__minidj.bus.appState')).keypad.available, LONG).toBe(true);
    await expect.poll(() => (f.read().keyConfigs ?? []).length, LONG).toBeGreaterThan(0);
    expect(f.read().calls).toContainEqual(['keys']);
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(f.cableCalls()).toEqual([]); expect(f.read().cable).toBe('on');
  } finally {
    await h.close();
  }
});

test("a test run's yes lets the app use the cable and listen to it", async () => {
  const f = fakeHelper('off');
  const h = await launchApp({ env: { ...f.env, MINIDJ_CABLE_CONSENT: '1', MINIDJ_INPUT_MATCH: 'CABLE Output' } });
  try {
    await expect.poll(() => startInput(h), LONG).toBe('CABLE Output');
    // Switched on once the engine flows (and, as that input is missing here, let go again later).
    await expect.poll(() => f.read().calls.some((c) => c.join(' ') === 'audio cable on'), LONG).toBe(true);
    expect((await routingOf(h)).problem).not.toBe('not-set-up');
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
    expect(f.read().cable).toBe('off');
  } finally {
    await h.close();
  }
});
