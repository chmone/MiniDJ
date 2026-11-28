import { expect, test } from 'vitest';
import { foundHelper, resolveHelper } from '../../../src/main/helper/helperPath';
test('the helper is found by override, then by platform', () => { expect(resolveHelper({ MINIDJ_HELPER: '/x/fake.mjs' }, '/res', '/app', 'linux')).toMatchObject({ prefix: ['/x/fake.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }); expect(resolveHelper({ MINIDJ_HELPER: 'C:\\h.exe' }, '/res', '/app', 'win32')).toMatchObject({ command: 'C:\\h.exe', prefix: [] }); expect(resolveHelper({}, '/res', '/app', 'linux')).toBeNull(); });

// Beyond the brief: the wrapper against the fake helper, which speaks the real helper's language.

import { chmodSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { HelperAudioCtl, NullAudioCtl, SESSION_END_LIMIT_MS, switchCableOffNow } from '../../../src/main/helper/audioCtl';
import { endRunsForExit, runJson } from '../../../src/main/helper/jsonProcess';

const FAKE = resolve('tests/support/fake-helper.mjs');

function fakeCtl(state: Record<string, unknown>, timeoutMs?: number) {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-ctl-')), 'state.json');
  writeFileSync(file, JSON.stringify({ calls: [], sessions: [], defaultIsCable: false, ...state }));
  const helper = resolveHelper({ MINIDJ_HELPER: FAKE }, '/res', '/app', process.platform)!;
  helper.env.MINIDJ_FAKE_HELPER_STATE = file;
  const log: string[] = [];
  const ctl = new HelperAudioCtl(helper, { log: (m) => log.push(m), ...(timeoutMs ? { timeoutMs } : {}) });
  const run = (...args: string[]) => runJson(helper, args, 5000);
  return { ctl, log, run, file, read: () => JSON.parse(readFileSync(file, 'utf8')) as { cable: string; calls: string[][]; sessions: { pid: number; deviceId: string }[] } };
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
  // Like the real helper: a pid is routed whether or not it has a session, so with no cable it is an error.
  await expect(f.ctl.routeSet(11)).rejects.toThrow(/cable is missing/);
  await expect(f.ctl.routeSet(10)).rejects.toThrow(/cable is missing/);
  expect(f.ctl.available).toBe(true);
});

test('the fake helper routes like the real one: by pid without looking at the sessions, by exe through them', async () => {
  const spotify = { pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true };
  const absent = fakeCtl({ cable: 'absent', sessions: [spotify] });
  expect(await absent.run('audio', 'route', 'set', '--pid', '11')).toMatchObject({ code: 3, json: { present: false } });
  expect(await absent.run('audio', 'route', 'set', '--exe', 'spotify.exe')).toMatchObject({ code: 3, json: { present: false } });
  // Nothing to route is no error, cable or no cable: only an exe with no session gives nothing.
  expect(await absent.run('audio', 'route', 'set', '--exe', 'chrome.exe')).toEqual({ code: 0, json: { pids: [] } });
  // Clearing needs no cable.
  expect(await absent.run('audio', 'route', 'clear', '--pid', '11')).toEqual({ code: 0, json: { pids: [11] } });
  expect(await absent.run('audio', 'route', 'clear', '--exe', 'Spotify.exe')).toEqual({ code: 0, json: { pids: [10] } });
  expect(await absent.run('audio', 'route', 'clear', '--exe', 'chrome.exe')).toEqual({ code: 0, json: { pids: [] } });
  const present = fakeCtl({ cable: 'on', sessions: [spotify] });
  expect(await present.run('audio', 'route', 'set', '--pid', '11')).toEqual({ code: 0, json: { pids: [11] } });
  expect(await present.run('audio', 'route', 'set', '--exe', 'SPOTIFY.EXE')).toEqual({ code: 0, json: { pids: [10] } });
  expect(await present.run('audio', 'route', 'set', '--exe', 'chrome.exe')).toEqual({ code: 0, json: { pids: [] } });
  expect(await present.run('audio', 'route', 'clear', '--pid', '11')).toEqual({ code: 0, json: { pids: [11] } });
  // Bad arguments are refused as the real parser refuses them.
  expect((await present.run('audio', 'route', 'set')).code).toBe(1);
  expect((await present.run('audio', 'route', 'set', '--pid', 'x')).code).toBe(1);
  expect((await present.run('audio', 'route', 'set', '--pid', '1', '--exe', 'a.exe')).code).toBe(1);
});

test('the fake helper has the defaults as Windows does: a switched-off cable is never the default, a remembered one is again once on', async () => {
  const f = fakeCtl({ cable: 'off', defaultIsCable: true });
  expect(await f.ctl.avoidCableDefaults()).toEqual({ changed: [], fallback: 'Speakers' });
  await f.ctl.cableOn();
  expect(await f.ctl.avoidCableDefaults()).toEqual({ changed: ['render.console', 'render.multimedia', 'render.communications'], fallback: 'Speakers' });
  expect(await f.ctl.avoidCableDefaults()).toEqual({ changed: [], fallback: 'Speakers' });
  // With no other playback device, a cable that is on is the default, and there is nowhere to move it.
  const alone = fakeCtl({ cable: 'on', fallback: null });
  expect(await alone.ctl.avoidCableDefaults()).toEqual({ changed: [], fallback: null });
});

test('the fake helper keeps every call when it is run several times at once', async () => {
  const f = fakeCtl({ cable: 'off' });
  await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2 ? f.ctl.cableStatus() : f.ctl.sessions())));
  expect(f.read().calls).toHaveLength(8);
});

test('the fake helper takes over a lock left by a run that died, without letting two runs in at once', async () => {
  const f = fakeCtl({ cable: 'off' });
  // A lock whose holder is gone, as a killed run would leave it.
  writeFileSync(`${f.file}.lock`, '999999999 dead-run');
  const old = new Date(Date.now() - 60000); utimesSync(`${f.file}.lock`, old, old);
  await Promise.all(Array.from({ length: 16 }, () => f.ctl.sessions()));
  expect(f.read().calls).toHaveLength(16);
});

test('when the app ends, helper runs still going are killed unless they switch the cable off or clear a route', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-slow-'));
  const script = join(dir, 'slow.mjs');
  writeFileSync(script, 'setTimeout(() => {}, 1500);\n');
  const helper = resolveHelper({ MINIDJ_HELPER: script }, '/res', '/app', process.platform)!;
  const ended: string[] = [];
  const track = (args: string[]) => runJson(helper, args, 10000).then((r) => { ended.push(`${args.join(' ')} ${r.code}`); });
  const runs = [['audio', 'cable', 'on'], ['audio', 'route', 'set', '--pid', '1'], ['audio', 'sessions'], ['audio', 'cable', 'off'], ['audio', 'route', 'clear', '--pid', '1']].map(track);
  await new Promise((r) => setTimeout(r, 300));
  endRunsForExit();
  await new Promise((r) => setTimeout(r, 500));
  expect(ended.sort()).toEqual(['audio cable on -1', 'audio route set --pid 1 -1', 'audio sessions -1']);
  await Promise.all(runs);
  expect(ended.filter((e) => e.endsWith(' 0')).sort()).toEqual(['audio cable off 0', 'audio route clear --pid 1 0']);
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

// The final review, I2: a helper that cannot be started (an antivirus blocking or quarantining it, a
// passing EACCES) is tried again after a growing delay, not given up for good.

test('a helper that cannot be started is not tried again before a second, and works again once it can be started', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-blocked-'));
  const exe = join(dir, 'minidj-helper');
  const state = join(dir, 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', calls: [], sessions: [], defaultIsCable: false }));
  let t = 0; const log: string[] = [];
  const ctl = new HelperAudioCtl({ command: exe, prefix: [], env: { MINIDJ_FAKE_HELPER_STATE: state } }, { now: () => t, log: (m) => log.push(m) });
  expect(ctl).toMatchObject({ available: true, blocked: false });
  await expect(ctl.cableStatus()).rejects.toThrow(/could not be started/);
  expect(ctl).toMatchObject({ available: false, blocked: true });
  // The helper can be started now, but it is not tried again within the delay.
  writeFileSync(exe, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`); chmodSync(exe, 0o755);
  t = 999; await expect(ctl.cableStatus()).rejects.toThrow(/could not be started/);
  expect(ctl).toMatchObject({ available: false, blocked: true });
  t = 1000; expect(ctl).toMatchObject({ available: true, blocked: true });
  expect(await ctl.cableStatus()).toMatchObject({ present: true, renderState: 'disabled' });
  expect(ctl).toMatchObject({ available: true, blocked: false });
  expect(log).toHaveLength(2); expect(log[0]).toMatch(/could not be started/); expect(log[1]).toMatch(/started again/);
});

test('the delay before the helper is tried again doubles up to thirty seconds, and starts over after it worked', async () => {
  const exe = join(mkdtempSync(join(tmpdir(), 'minidj-blocked-')), 'minidj-helper');
  let t = 0;
  const ctl = new HelperAudioCtl({ command: exe, prefix: [], env: {} }, { now: () => t, log: () => {} });
  const waits: (number | null)[] = [];
  for (let i = 0; i < 7; i++) {
    await expect(ctl.cableOff()).rejects.toThrow(/could not be started/);
    const failedAt = t;
    // A minute at most: a helper never tried again would wait for ever.
    while (!ctl.available && t - failedAt <= 60000) t += 100;
    waits.push(ctl.available ? t - failedAt : null);
  }
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
});

test('a helper that is not there when MiniDJ starts was never found; one that is there is taken', () => {
  const there = new Set(['/node', '/x/fake.mjs', 'C:\\h.exe']); const exists = (p: string) => there.has(p);
  expect(foundHelper({ command: 'C:\\h.exe', prefix: [], env: {} }, exists)).toMatchObject({ command: 'C:\\h.exe' });
  expect(foundHelper({ command: '/node', prefix: ['/x/fake.mjs'], env: {} }, exists)).toMatchObject({ prefix: ['/x/fake.mjs'] });
  expect(foundHelper({ command: '/nonexistent/helper.exe', prefix: [], env: {} }, exists)).toBeNull();
  expect(foundHelper({ command: '/node', prefix: ['/x/gone.mjs'], env: {} }, exists)).toBeNull();
  expect(foundHelper(null, exists)).toBeNull();
});

// The final review, M2: when Windows ends the session no shutdown steps run, so the cable is switched
// off at once, waiting at most about one and a half seconds for the helper.

test('the cable is switched off at once, the helper waited for to its end', () => {
  const f = fakeCtl({ cable: 'on' });
  const helper = resolveHelper({ MINIDJ_HELPER: FAKE }, '/res', '/app', process.platform)!; helper.env.MINIDJ_FAKE_HELPER_STATE = f.file;
  expect(switchCableOffNow(helper)).toMatchObject({ code: 0 });
  expect(f.read().cable).toBe('off'); expect(f.read().calls).toEqual([['audio', 'cable', 'off']]);
});

test('a helper that hangs as the session ends is given up after about a second and a half', () => {
  const script = join(mkdtempSync(join(tmpdir(), 'minidj-hang-')), 'hang.mjs'); writeFileSync(script, 'setTimeout(() => {}, 60000);\n');
  const helper = resolveHelper({ MINIDJ_HELPER: script }, '/res', '/app', process.platform)!;
  const started = Date.now();
  expect(switchCableOffNow(helper)).toMatchObject({ code: null });
  expect(Date.now() - started).toBeLessThan(SESSION_END_LIMIT_MS + 2000);
  expect(SESSION_END_LIMIT_MS).toBe(1500);
});

test('a helper that cannot be started as the session ends is no error', () => {
  expect(switchCableOffNow({ command: '/nonexistent/minidj-helper.exe', prefix: [], env: {} })).toMatchObject({ code: null });
});

test('the null controller is unavailable and answers with empty results', async () => {
  const n = new NullAudioCtl();
  expect(n.available).toBe(false);
  expect(await n.cableStatus()).toEqual({ present: false, renderId: null, renderState: null, captureState: null });
  expect(await n.sessions()).toEqual([]); expect(await n.routeSet(1)).toEqual([]); expect(await n.routeClear(1)).toEqual([]);
  expect(await n.avoidCableDefaults()).toEqual({ changed: [], fallback: null });
});
