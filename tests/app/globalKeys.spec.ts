// tests/app/globalKeys.spec.ts
import { expect, test } from '@playwright/test';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';
test('keys from the helper drive the engine without any window focused, and Num Lock disarms', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fh-')); const state = join(dir, 'state.json'), keys = join(dir, 'keys.txt'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); writeFileSync(keys, '');
  const h = await launchApp({ env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: keys, MINIDJ_FORCE_HELPER_KEYS: '1' } }); const hud = await h.windowByPath('/hud/');
  await expect.poll(() => (JSON.parse(readFileSync(state, 'utf8')).keyConfigs ?? []).length, { timeout: 10000 }).toBeGreaterThan(0); expect(JSON.parse(readFileSync(state, 'utf8')).keyConfigs.at(-1).entries).toContainEqual({ k: 'kp:9', m: 0, nl: true });
  // Beyond the brief: a key sent before the engine runs would be lost, so wait for its first state.
  await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true);
  appendFileSync(keys, '{"k":"kp:9","m":0,"d":true}\n{"k":"kp:9","m":0,"d":false}\n'); await expect.poll(async () => (await h.engineState())!.music.eqHighDb).toBeCloseTo(1.92, 1);
  appendFileSync(keys, '{"numLockOff":false}\n'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON'); await h.close();
});
// Beyond the brief: the badge shows at once, perhaps before the engine's first state, so that is waited for (15 s at most) before it is read.
test('without a helper the badge says keys are unavailable', async () => { const h = await launchApp({ env: { MINIDJ_HELPER: '/nonexistent/helper.exe', MINIDJ_FORCE_HELPER_KEYS: '1' } }); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYS UNAVAILABLE'); await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });

// Beyond the brief: one key source at a time, letting go when disarmed or when the helper dies,
// the restart, quitting, and the windows' keys where no helper is found.

import { MUSIC_EQ_LIMIT_DB } from '../../src/shared/music';
import type { AppState } from '../../src/shared/state';
import type { AppHandle } from '../support/launch';

/** Generous limits for anything that waits on a process or on the engine. */
const LONG = { timeout: 15000 };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

type FakeState = { keyConfigs?: { switchOn: boolean; entries: { k: string; m: number; nl: boolean }[] }[]; keyPids?: number[] };

/** A fresh fake helper: its state file, its key feed, the environment that makes the app use its hook, and a way to feed it lines. */
function fakeHelper() {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fh-'));
  const state = join(dir, 'state.json'), feed = join(dir, 'keys.txt');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); writeFileSync(feed, '');
  return {
    env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: feed, MINIDJ_FORCE_HELPER_KEYS: '1' },
    read: () => JSON.parse(readFileSync(state, 'utf8')) as FakeState,
    send: (...lines: string[]) => appendFileSync(feed, lines.map((l) => `${l}\n`).join('')),
  };
}

const keypad = async (h: AppHandle) => (await h.main<AppState>('__minidj.bus.appState')).keypad;
const high = async (h: AppHandle) => (await h.engineState())!.music.eqHighDb;

/** Launches the app on the fake helper's hook and waits until a key from it can reach a running engine. */
async function launchOnHook(f: ReturnType<typeof fakeHelper>): Promise<AppHandle> {
  const h = await launchApp({ env: f.env });
  await expect.poll(async () => (await keypad(h)).available, LONG).toBe(true);
  await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
  return h;
}

/**
 * Takes the high band to its bottom, then holds keypad 9 through the hook until the band is turning
 * (past the one step of a tap). A turn that nobody let go of would then need over 3 s to reach the top.
 */
async function holdNine(h: AppHandle, f: ReturnType<typeof fakeHelper>): Promise<void> {
  for (let i = 0; i < 7; i++) { await h.dispatch({ id: 'high_down', phase: 'down' }); await h.dispatch({ id: 'high_down', phase: 'up' }); }
  await expect.poll(() => high(h), LONG).toBe(-MUSIC_EQ_LIMIT_DB);
  f.send('{"k":"kp:9","m":0,"d":true}');
  await expect.poll(() => high(h), { ...LONG, intervals: [50] }).toBeGreaterThan(-MUSIC_EQ_LIMIT_DB + 1.92 + 0.3);
}

/**
 * Waits until the high band has stopped moving, then checks that it stays put for two more seconds
 * and stopped well short of its end, where a turn nobody let go of would also come to rest.
 */
async function expectLetGo(h: AppHandle): Promise<void> {
  const movement = async () => { const a = await high(h); await pause(300); return Math.abs((await high(h)) - a); };
  await expect.poll(movement, { timeout: 10000 }).toBeLessThan(0.01);
  const v = await high(h); await pause(2000);
  expect(Math.abs((await high(h)) - v)).toBeLessThan(0.05);
  expect(v).toBeLessThan(MUSIC_EQ_LIMIT_DB - 1);
}

/** Whether `pid` is running; one that has ended but not been reaped yet is not (as in launch.ts). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return true;
  }
}

test('while the hook is in use, keys pressed in MiniDJ\'s own window do not drive the engine', async () => {
  const f = fakeHelper(); const h = await launchOnHook(f); const hud = await h.windowByPath('/hud/');
  await hud.getByTestId('hud-root').click(); await hud.keyboard.press('Numpad9');
  await pause(2000); expect(await high(h)).toBe(0);
  f.send('{"k":"kp:9","m":0,"d":true}', '{"k":"kp:9","m":0,"d":false}'); await expect.poll(() => high(h), LONG).toBeCloseTo(1.92, 1);
  await h.close();
});

test('Num Lock coming on lets go of a held key at once, without waiting for its release', async () => {
  const f = fakeHelper(); const h = await launchOnHook(f); const hud = await h.windowByPath('/hud/');
  await holdNine(h, f);
  f.send('{"numLockOff":false}'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON', LONG);
  await expectLetGo(h);
  await h.close();
});

test('a helper that dies lets go of a held key, and a new one is started with the table', async () => {
  const f = fakeHelper(); const h = await launchOnHook(f); const hud = await h.windowByPath('/hud/');
  const first = f.read().keyPids![0]!;
  await holdNine(h, f);
  process.kill(first, 'SIGKILL');
  await expectLetGo(h);
  // A second helper, given the table, and keys work again through it.
  await expect.poll(() => f.read().keyPids?.length ?? 0, LONG).toBe(2);
  await expect.poll(async () => (await keypad(h)).available, LONG).toBe(true);
  await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD ARMED', LONG);
  await expect.poll(() => f.read().keyConfigs?.length ?? 0, LONG).toBe(2);
  expect(f.read().keyConfigs!.at(-1)!.entries).toContainEqual({ k: 'kp:9', m: 0, nl: true });
  const before = await high(h);
  f.send('{"k":"kp:8","m":0,"d":true}', '{"k":"kp:8","m":0,"d":false}'); await expect.poll(() => high(h), LONG).toBeCloseTo(before - 1.92, 1);
  await h.close();
});

test('quitting the app ends its helper', async () => {
  const f = fakeHelper(); const h = await launchOnHook(f);
  expect(f.read().keyConfigs?.length ?? 0).toBeGreaterThan(0);
  const pids = f.read().keyPids!; expect(pids).toHaveLength(1); expect(running(pids[0]!)).toBe(true);
  const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); expect(await exited).toBe(0);
  await expect.poll(() => running(pids[0]!), LONG).toBe(false);
  expect(f.read().keyPids).toEqual(pids);
});

test('the keys-unavailable badge clears the title in both views: the compact view keeps only its first word', async () => {
  const h = await launchApp({ env: { MINIDJ_HELPER: '/nonexistent/helper.exe', MINIDJ_FORCE_HELPER_KEYS: '1' } }); const hud = await h.windowByPath('/hud/');
  const badge = hud.getByTestId('armed-badge'); const title = hud.getByTestId('hud-title'); await expect(badge).toHaveText('KEYS UNAVAILABLE', LONG);
  for (const [view, text] of [['large', 'MINIDJ · MUSIC'], ['compact', 'MINIDJ']] as const) {
    await expect(hud.getByTestId('hud-root')).toHaveAttribute('data-view', view, LONG); await expect(title).toHaveText(text);
    const t = (await title.boundingBox())!; const b = (await badge.boundingBox())!; const toggle = (await hud.getByTestId('view-toggle').boundingBox())!;
    expect(b.x).toBeGreaterThan(t.x + t.width + 10); expect(b.x + b.width).toBeLessThan(toggle.x);
    if (view === 'large') await hud.getByTestId('view-toggle').click();
  }
  // Once keys are back, so is the whole title.
  await h.main('__minidj.bus.setKeypad({ numLockOff: true, available: true })'); await expect(badge).toHaveText('KEYPAD ARMED', LONG); await expect(title).toHaveText('MINIDJ · MUSIC');
  await h.close();
});

test('with no helper to be found, MiniDJ\'s own window still gives keys, and the badge says keys are unavailable', async () => {
  const h = await launchApp({ env: { MINIDJ_HELPER: '', MINIDJ_FORCE_HELPER_KEYS: '1' } }); const hud = await h.windowByPath('/hud/');
  await expect(hud.getByTestId('armed-badge')).toHaveText('KEYS UNAVAILABLE', LONG);
  await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
  await hud.getByTestId('hud-root').click(); await hud.keyboard.press('Numpad9'); await expect.poll(() => high(h), LONG).toBeCloseTo(1.92, 1);
  await h.close();
});
test('through the hook, * held then a key gives the * layer, and so does a key carrying the * bit', async () => {
  const f = fakeHelper(); const h = await launchOnHook(f);
  try {
    const entries = f.read().keyConfigs!.at(-1)!.entries;
    expect(entries).toContainEqual({ k: 'kp:*', m: 0, nl: true }); expect(entries).toContainEqual({ k: 'kp:/', m: 0, nl: true });
    f.send('{"k":"kp:*","m":0,"d":true}', '{"k":"kp:9","m":0,"d":true}', '{"k":"kp:9","m":0,"d":false}', '{"k":"kp:*","m":0,"d":false}');
    await expect.poll(() => high(h), LONG).toBeCloseTo(6, 5);
    f.send('{"k":"kp:3","m":32,"d":true}', '{"k":"kp:3","m":32,"d":false}');
    await expect.poll(async () => (await h.engineState())!.music.eqLowDb, LONG).toBeCloseTo(6, 5);
    f.send('{"k":"kp:/","m":0,"d":true}', '{"k":"kp:/","m":0,"d":false}');
    await expect.poll(async () => { const m = (await h.engineState())!.music; return [m.eqHighDb, m.eqLowDb]; }, LONG).toEqual([0, 0]);
  } finally { await h.close(); }
});
test('through the hook, Enter held gives the Enter layer: an effect held past Enter, a loop, the extra effect chosen and held, and Num Lock lets go', async () => { // Review Focus 2, R-l8
  const f = fakeHelper(); const h = await launchOnHook(f);
  try {
    const engine = async () => (await h.engineState())!; const filterOn = (await engine()).music.filterOn;
    f.send('{"k":"kp:enter","m":0,"d":true}', '{"k":"kp:8","m":16,"d":true}');
    await expect.poll(async () => (await engine()).fx?.echo, LONG).toBe(true);
    f.send('{"k":"kp:enter","m":0,"d":false}'); await pause(500); expect((await engine()).fx?.echo).toBe(true); // Enter came up first: the echo lasts until 8 does
    f.send('{"k":"kp:8","m":16,"d":false}'); await expect.poll(async () => (await engine()).fx?.echo, LONG).toBe(false);
    f.send('{"k":"kp:enter","m":0,"d":true}', '{"k":"kp:4","m":16,"d":true}', '{"k":"kp:4","m":16,"d":false}', '{"k":"kp:enter","m":0,"d":false}');
    await expect.poll(async () => (await engine()).tape?.mode, LONG).toBe('loop');
    f.send('{"k":"kp:/","m":16,"d":true}', '{"k":"kp:/","m":16,"d":false}', '{"k":"kp:*","m":16,"d":true}'); // keys carrying the Enter bit, Enter not held here
    await expect.poll(async () => (await engine()).fx, LONG).toMatchObject({ extra: 'phaser', extraOn: true });
    f.send('{"numLockOff":false}'); // the keypad stops being armed: the held extra effect is let go at once
    await expect.poll(async () => (await engine()).fx?.extraOn, LONG).toBe(false);
    const e = await engine(); expect(e.music.filterOn).toBe(filterOn); expect(e.tape?.mode).toBe('loop');
  } finally { await h.close(); }
});
test('macro keys through the hook: the table asks for Ctrl+Home and F13, and they act whatever Num Lock says', async () => {
  const f = fakeHelper(); const data = mkdtempSync(join(tmpdir(), 'minidj-data-'));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ version: 2, macroKeys: true, musicMacroKeys: { home: 'high_up', f13: 'low_up' } }));
  const h = await launchApp({ env: { ...f.env, MINIDJ_USER_DATA: data } });
  try {
    await expect.poll(async () => (await keypad(h)).available, LONG).toBe(true); await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await expect.poll(() => f.read().keyConfigs?.at(-1)?.entries ?? [], LONG).toContainEqual({ k: 'f13', m: 0, nl: false });
    expect(f.read().keyConfigs!.at(-1)!.entries).toContainEqual({ k: 'home', m: 1, nl: false });
    f.send('{"numLockOff":false}'); await expect.poll(async () => (await keypad(h)).numLockOff, LONG).toBe(false);
    f.send('{"k":"home","m":1,"d":true}', '{"k":"home","m":1,"d":false}', '{"k":"f13","m":0,"d":true}', '{"k":"f13","m":0,"d":false}');
    await expect.poll(() => high(h), LONG).toBeCloseTo(1.92, 5); await expect.poll(async () => (await h.engineState())!.music.eqLowDb, LONG).toBeCloseTo(1.92, 5);
  } finally { await h.close(); }
});
// Keys held together. Holding 9 and 3 from the bottom of both bands until both are above -2 dB takes about
// 1.7 s (one step, then 6 dB a second from a quarter of a second on); a hold nobody let go of would then
// need over 2 s more to come within 1 dB of the top.
test('through the hook, Shift held with keypad 9 raises the treble, and keypad 9 and 3 held together turn treble and bass up together', async () => {
  const f = fakeHelper(); const h = await launchApp({ env: f.env });
  try {
    await expect.poll(async () => (await keypad(h)).available, LONG).toBe(true); await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    const low = async () => (await h.engineState())!.music.eqLowDb;
    const bands = async () => [await high(h), await low()];
    // The hook reports the key with Shift's mark (4): the key does what it always does.
    f.send('{"k":"kp:9","m":4,"d":true}', '{"k":"kp:9","m":4,"d":false}');
    await expect.poll(() => high(h), LONG).toBeCloseTo(1.92, 5);
    for (let i = 0; i < 8; i++) for (const id of ['high_down', 'low_down'] as const) { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); }
    await expect.poll(bands, LONG).toEqual([-MUSIC_EQ_LIMIT_DB, -MUSIC_EQ_LIMIT_DB]);
    // Both held at once: both turn, each well past the one step a tap gives.
    f.send('{"k":"kp:9","m":0,"d":true}', '{"k":"kp:3","m":0,"d":true}');
    await expect.poll(async () => Math.min(...(await bands())), { ...LONG, intervals: [50] }).toBeGreaterThan(-2);
    f.send('{"k":"kp:9","m":0,"d":false}', '{"k":"kp:3","m":0,"d":false}');
    // Let go: both stop well short of the top and stay where they stopped.
    const movement = async () => { const a = await bands(); await pause(300); const b = await bands(); return Math.max(Math.abs(b[0]! - a[0]!), Math.abs(b[1]! - a[1]!)); };
    await expect.poll(movement, { timeout: 10000 }).toBeLessThan(0.01);
    const v = await bands(); await pause(2000); const w = await bands();
    expect(Math.abs(w[0]! - v[0]!)).toBeLessThan(0.05); expect(Math.abs(w[1]! - v[1]!)).toBeLessThan(0.05);
    expect(Math.max(...v)).toBeLessThan(MUSIC_EQ_LIMIT_DB - 1);
  } finally { await h.close(); }
});
test('a stopped brake comes back to live with Reset all, and when Num Lock comes on, the keypad is switched off or the helper dies', async () => { // m-1
  const f = fakeHelper(); const h = await launchOnHook(f);
  try {
    const mode = async () => (await h.engineState())?.tape?.mode;
    const armed = async () => (await keypad(h)).armed;
    // No tempo in the fake device's sound: the brake stops in half a second, and comes back at once.
    const brake = async () => { await h.dispatch({ id: 'brake', phase: 'down' }); await h.dispatch({ id: 'brake', phase: 'up' }); await expect.poll(mode, LONG).toBe('stopped'); };
    await brake(); f.send('{"k":"kp:/","m":0,"d":true}', '{"k":"kp:/","m":0,"d":false}'); await expect.poll(mode, LONG).toBe('live'); // Reset all, from the keypad
    await brake(); f.send('{"numLockOff":false}'); await expect.poll(mode, LONG).toBe('live');
    f.send('{"numLockOff":true}'); await expect.poll(armed, LONG).toBe(true);
    await brake(); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await expect.poll(mode, LONG).toBe('live');
    await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: true })'); await expect.poll(armed, LONG).toBe(true);
    await brake(); process.kill(f.read().keyPids![0]!, 'SIGKILL'); await expect.poll(mode, LONG).toBe('live');
  } finally { await h.close(); }
});
