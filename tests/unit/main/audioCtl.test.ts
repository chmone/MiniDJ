import { expect, test } from 'vitest';
import { resolveHelper } from '../../../src/main/helper/helperPath';
test('the helper is found by override, then by platform', () => { expect(resolveHelper({ MINIDJ_HELPER: '/x/fake.mjs' }, '/res', '/app', 'linux')).toMatchObject({ prefix: ['/x/fake.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }); expect(resolveHelper({ MINIDJ_HELPER: 'C:\\h.exe' }, '/res', '/app', 'win32')).toMatchObject({ command: 'C:\\h.exe', prefix: [] }); expect(resolveHelper({}, '/res', '/app', 'linux')).toBeNull(); });

// Beyond the brief: the wrapper against the fake helper, which speaks the real helper's language.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { HelperAudioCtl, NullAudioCtl } from '../../../src/main/helper/audioCtl';

const FAKE = resolve('tests/support/fake-helper.mjs');

function fakeCtl(state: Record<string, unknown>, timeoutMs?: number) {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-ctl-')), 'state.json');
  writeFileSync(file, JSON.stringify({ calls: [], sessions: [], defaultIsCable: false, ...state }));
  const helper = resolveHelper({ MINIDJ_HELPER: FAKE }, '/res', '/app', process.platform)!;
  helper.env.MINIDJ_FAKE_HELPER_STATE = file;
  const log: string[] = [];
  const ctl = new HelperAudioCtl(helper, { log: (m) => log.push(m), ...(timeoutMs ? { timeoutMs } : {}) });
  return { ctl, log, read: () => JSON.parse(readFileSync(file, 'utf8')) as { cable: string; calls: string[][]; sessions: { pid: number; deviceId: string }[] } };
}

test('the cable commands parse the helper\'s output, and an absent cable is no error', async () => {
  const on = fakeCtl({ cable: 'off' });
  expect(await on.ctl.cableStatus()).toMatchObject({ present: true, renderState: 'disabled', captureState: 'disabled' });
  const after = await on.ctl.cableOn();
  expect(after).toMatchObject({ present: true, renderState: 'active', captureState: 'active' });
  expect(after.renderId).toEqual(expect.any(String));
  await on.ctl.cableVolumeFull();
  expect((await on.ctl.cableOff()).renderState).toBe('disabled');
  expect(on.read().calls).toEqual([['audio', 'cable', 'status'], ['audio', 'cable', 'on'], ['audio', 'cable', 'volume-full'], ['audio', 'cable', 'off']]);
  const absent = fakeCtl({ cable: 'absent' });
  expect(await absent.ctl.cableStatus()).toEqual({ present: false, renderId: null, renderState: null, captureState: null });
  expect(await absent.ctl.cableOff()).toMatchObject({ present: false });
  expect(absent.ctl.available).toBe(true);
});

test('sessions, routes and defaults go through the helper', async () => {
  const f = fakeCtl({ cable: 'on', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], defaultIsCable: true });
  const { renderId } = await f.ctl.cableStatus();
  expect(await f.ctl.avoidCableDefaults()).toEqual({ changed: ['render.console', 'render.multimedia', 'render.communications'], fallback: 'Speakers' });
  expect(await f.ctl.routeSet(10)).toEqual([10]);
  expect((await f.ctl.sessions())[0]).toMatchObject({ pid: 10, deviceId: renderId });
  expect(await f.ctl.routeClear(10)).toEqual([10]);
  expect((await f.ctl.sessions())[0]).toMatchObject({ pid: 10, deviceId: 'spk' });
  expect(f.read().calls).toContainEqual(['audio', 'route', 'set', '--pid', '10']);
});

test('a route with no cable is an error, and the helper stays available', async () => {
  const f = fakeCtl({ cable: 'absent', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }] });
  // Like the real helper: nothing to route is no error, cable or no cable.
  expect(await f.ctl.routeSet(11)).toEqual([]);
  await expect(f.ctl.routeSet(10)).rejects.toThrow(/cable is missing/);
  expect(f.ctl.available).toBe(true);
});

test('the fake helper keeps every call when it is run several times at once', async () => {
  const f = fakeCtl({ cable: 'off' });
  await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? f.ctl.cableStatus() : f.ctl.sessions())));
  expect(f.read().calls).toHaveLength(8);
});

test('a helper that does not answer in time is given up', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-hang-'));
  const script = join(dir, 'hang.mjs');
  writeFileSync(script, 'setTimeout(() => {}, 60000);\n');
  const helper = resolveHelper({ MINIDJ_HELPER: script }, '/res', '/app', process.platform)!;
  const ctl = new HelperAudioCtl(helper, { timeoutMs: 300, log: () => {} });
  const started = Date.now();
  await expect(ctl.cableStatus()).rejects.toThrow(/did not answer/);
  expect(Date.now() - started).toBeLessThan(3000);
  expect(ctl.available).toBe(true);
});

test('a helper that cannot be started marks the controller unavailable and is reported once', async () => {
  const log: string[] = [];
  const ctl = new HelperAudioCtl({ command: '/nonexistent/minidj-helper.exe', prefix: [], env: {} }, { log: (m) => log.push(m) });
  expect(ctl.available).toBe(true);
  await expect(ctl.cableStatus()).rejects.toThrow();
  expect(ctl.available).toBe(false);
  await expect(ctl.cableOff()).rejects.toThrow();
  await expect(ctl.sessions()).rejects.toThrow();
  expect(log).toHaveLength(1);
});

test('the null controller is unavailable and answers with empty results', async () => {
  const n = new NullAudioCtl();
  expect(n.available).toBe(false);
  expect(await n.cableStatus()).toEqual({ present: false, renderId: null, renderState: null, captureState: null });
  expect(await n.sessions()).toEqual([]); expect(await n.routeSet(1)).toEqual([]); expect(await n.routeClear(1)).toEqual([]);
  expect(await n.avoidCableDefaults()).toEqual({ changed: [], fallback: null });
});
