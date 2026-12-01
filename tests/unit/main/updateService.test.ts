import { EventEmitter } from 'node:events';
import { afterEach, expect, test, vi } from 'vitest';
import { CHECK_EVERY_MS, FIRST_CHECK_MS, MAX_VERSION_CHARS, UpdateService, stripTestSettings, type UpdateState, type UpdaterLike } from '../../../src/main/update/updateService';

/** An updater whose check does what `onCheck` says before its promise settles with `result`. */
class Fake extends EventEmitter implements UpdaterLike {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  checks = 0;
  installs: [boolean, boolean][] = [];
  installResult = true;
  onCheck: (u: Fake) => void = () => {};
  result: Promise<{ downloadPromise?: Promise<unknown> | null } | null> = Promise.resolve({ downloadPromise: null });
  checkForUpdates() { this.checks++; this.onCheck(this); return this.result; }
  install(silent: boolean, forceRun: boolean) { this.installs.push([silent, forceRun]); return this.installResult; }
}
const found = (u: Fake, version = '0.2.1') => u.emit('update-available', { version });
const progress = (u: Fake, percent: number) => u.emit('download-progress', { percent });
const downloaded = (u: Fake, version = '0.2.1') => u.emit('update-downloaded', { version });
const nothingNewer = (u: Fake) => u.emit('update-not-available', { version: '0.1.0' });
const failed = (u: Fake, message: string, code?: string) => u.emit('error', Object.assign(new Error(message), code ? { code } : {}));
const readyOnCheck = (u: Fake) => { found(u); downloaded(u); };

function rig(o: { quitOk?: boolean } = {}) {
  const u = new Fake(); const log: string[] = []; const states: UpdateState[] = []; let quits = 0;
  const env: NodeJS.ProcessEnv = { MINIDJ_TEST: '1', minidj_user_data: '/x', PATH: '/bin' };
  const s = new UpdateService({ load: async () => u, log: (l) => log.push(l), requestQuit: () => { quits++; return o.quitOk ?? true; }, env });
  s.on('state', (st: UpdateState) => states.push(st));
  return { u, s, log, states, env, quits: () => quits };
}
afterEach(() => { vi.useRealTimers(); });

test('without an updater, updates are off: no check, no restart, nothing logged', async () => {
  vi.useFakeTimers(); const log: string[] = []; let quits = 0;
  const s = new UpdateService({ load: null, log: (l) => log.push(l), requestQuit: () => { quits++; return true; } });
  expect(s.state).toEqual({ status: 'off', version: null, percent: null });
  s.start(); await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + CHECK_EVERY_MS); await s.checkNow(); s.restartToUpdate(); s.beforeQuit('ordinary');
  expect(s.state.status).toBe('off'); expect(quits).toBe(0); expect(log).toEqual([]);
});

test('the first check comes 60 s after the start, then one every 6 hours', async () => {
  vi.useFakeTimers(); const r = rig(); r.u.onCheck = nothingNewer;
  expect([FIRST_CHECK_MS, CHECK_EVERY_MS, MAX_VERSION_CHARS]).toEqual([60000, 21600000, 32]);
  expect(r.s.state.status).toBe('idle');
  r.s.start(); r.s.start();
  await vi.advanceTimersByTimeAsync(59999); expect(r.u.checks).toBe(0);
  await vi.advanceTimersByTimeAsync(1); expect(r.u.checks).toBe(1); expect(r.s.state.status).toBe('current');
  await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1); expect(r.u.checks).toBe(1);
  await vi.advanceTimersByTimeAsync(1); expect(r.u.checks).toBe(2);
  await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS); expect(r.u.checks).toBe(3);
  r.s.stop(); await vi.advanceTimersByTimeAsync(2 * CHECK_EVERY_MS); expect(r.u.checks).toBe(3);
});

test('a newer version is downloaded at once and becomes ready, each step logged', async () => {
  const r = rig(); r.u.onCheck = (u) => { found(u); progress(u, 37.8); progress(u, 37.9); progress(u, 140); downloaded(u); };
  await r.s.checkNow();
  expect([r.u.autoDownload, r.u.autoInstallOnAppQuit]).toEqual([true, true]);
  expect(r.states).toEqual([
    { status: 'checking', version: null, percent: null },
    { status: 'downloading', version: '0.2.1', percent: null },
    { status: 'downloading', version: '0.2.1', percent: 37 },
    { status: 'downloading', version: '0.2.1', percent: 100 },
    { status: 'ready', version: '0.2.1', percent: null },
  ]);
  expect(r.log).toEqual(['Update: found 0.2.1; downloading it', 'Update: 0.2.1 is downloaded; it installs when MiniDJ restarts or quits']);
});

test('nothing newer, and nothing published yet, both count as up to date; the latter is logged once', async () => {
  const r = rig(); r.u.onCheck = nothingNewer; await r.s.checkNow();
  expect(r.s.state).toEqual({ status: 'current', version: null, percent: null }); expect(r.log).toEqual([]);
  for (const [message, code] of [
    ['No published versions on GitHub', 'ERR_UPDATER_NO_PUBLISHED_VERSIONS'],
    ['No published versions on GitHub', 'ERR_XML_MISSED_ELEMENT'],
    ['Unable to find latest version on GitHub (https://github.com/chmone/MiniDJ/releases/latest), please ensure a production release exists', 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND'],
  ] as const) {
    r.u.onCheck = (u) => failed(u, message, code); await r.s.checkNow();
    expect(r.s.state.status).toBe('current');
  }
  expect(r.log).toEqual(['Update: no release is published yet']);
});

test('any other failure shows as error until the next check, logged once per distinct first line, cut to 300 characters', async () => {
  const r = rig(); r.u.onCheck = (u) => failed(u, 'net::ERR_INTERNET_DISCONNECTED\n    at ElectronHttpExecutor'); await r.s.checkNow();
  expect(r.s.state).toEqual({ status: 'error', version: null, percent: null });
  await r.s.checkNow();
  r.u.onCheck = (u) => failed(u, `sha512 checksum mismatch ${'x'.repeat(400)}`); await r.s.checkNow();
  r.u.onCheck = nothingNewer; await r.s.checkNow();
  expect(r.s.state.status).toBe('current');
  expect(r.log).toEqual(['Update: the check or download failed: net::ERR_INTERNET_DISCONNECTED', `Update: the check or download failed: sha512 checksum mismatch ${'x'.repeat(275)}`]);
});

test('no check starts while one runs, while a download runs, or once an update is ready', async () => {
  vi.useFakeTimers(); const r = rig(); let settle!: () => void;
  r.u.result = new Promise((res) => { settle = () => res({ downloadPromise: null }); });
  void r.s.checkNow(); void r.s.checkNow(); await vi.advanceTimersByTimeAsync(0); expect(r.u.checks).toBe(1);
  found(r.u); await r.s.checkNow(); expect(r.u.checks).toBe(1);
  downloaded(r.u); settle(); await vi.advanceTimersByTimeAsync(0);
  r.s.start(); await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + 2 * CHECK_EVERY_MS); await r.s.checkNow();
  expect(r.u.checks).toBe(1); expect(r.s.state.status).toBe('ready');
});

test('no check starts once MiniDJ is quitting', async () => {
  const r = rig(); r.s.beforeQuit('ordinary'); await r.s.checkNow(); expect(r.u.checks).toBe(0); expect(r.s.state.status).toBe('idle');
});

test('a failure once an update is ready leaves it ready', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  failed(r.u, 'something else broke');
  expect(r.s.state).toEqual({ status: 'ready', version: '0.2.1', percent: null });
  expect(r.log.at(-1)).toBe('Update: the check or download failed: something else broke');
});

test('a check that ends without any answer does not stay on checking', async () => {
  const r = rig(); r.u.result = Promise.resolve(null); await r.s.checkNow();
  expect(r.s.state.status).toBe('error');
  expect(r.log).toEqual(['Update: the check or download failed: the check ended without an answer']);
});

test('a check refused without an error event, and an updater that cannot be loaded, are failures; the next check loads again', async () => {
  const r = rig(); r.u.onCheck = (u) => { u.result = Promise.reject(new Error('boom')); }; await r.s.checkNow();
  expect(r.s.state.status).toBe('error'); expect(r.log).toEqual(['Update: the check or download failed: boom']);
  const log: string[] = []; const u = new Fake(); u.onCheck = nothingNewer; let loads = 0;
  const s = new UpdateService({ load: async () => { loads++; if (loads === 1) throw new Error('Cannot find module electron-updater'); return u; }, log: (l) => log.push(l), requestQuit: () => true });
  await s.checkNow(); expect(s.state.status).toBe('error');
  await s.checkNow(); expect(s.state.status).toBe('current'); expect(loads).toBe(2);
  expect(log).toEqual(['Update: the check or download failed: Cannot find module electron-updater']);
});

test('a download that fails after its check has settled is caught: no unhandled rejection', async () => {
  const r = rig();
  r.u.onCheck = (u) => { found(u); u.result = Promise.resolve({ downloadPromise: Promise.reject(new Error('cut off')) }); };
  await r.s.checkNow(); failed(r.u, 'cut off'); await new Promise((res) => setTimeout(res, 20));
  expect(r.s.state.status).toBe('error'); expect(r.log.at(-1)).toBe('Update: the check or download failed: cut off');
});

test('Restart to update asks MiniDJ to quit, and starts Setup silently with the restart switch once the steps are done, without MINIDJ_ settings', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  r.s.restartToUpdate();
  expect(r.quits()).toBe(1); expect(r.u.installs).toEqual([]);
  expect(r.log.at(-1)).toBe('Update: installing 0.2.1 now (Restart to update)');
  r.s.beforeQuit('restart');
  expect(r.u.installs).toEqual([[true, true]]); expect(r.env).toEqual({ PATH: '/bin' });
  r.s.restartToUpdate(); r.s.beforeQuit('restart');
  expect(r.quits()).toBe(1); expect(r.u.installs).toEqual([[true, true]]);
});

test('Restart to update does nothing unless an update is ready, nor while MiniDJ is already quitting', async () => {
  const r = rig(); r.s.restartToUpdate(); expect(r.quits()).toBe(0);
  const q = rig({ quitOk: false }); q.u.onCheck = readyOnCheck; await q.s.checkNow();
  q.s.restartToUpdate(); expect(q.quits()).toBe(1);
  expect(q.log.filter((l) => l.includes('installing'))).toEqual([]); expect(q.u.installs).toEqual([]);
});

test('Setup that cannot be started is logged, and nothing installs at the quit either', async () => {
  for (const make of [() => false, () => { throw new Error('spawn EACCES'); }]) {
    const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
    r.u.install = (silent, forceRun) => { r.u.installs.push([silent, forceRun]); return make(); };
    r.s.restartToUpdate(); r.s.beforeQuit('restart');
    expect(r.log.at(-1)).toBe('Update: could not start Setup for 0.2.1'); expect(r.u.autoInstallOnAppQuit).toBe(false);
  }
});

test('a Setup that fails to start after install() said yes is logged as Setup that could not start, once', async () => {
  for (const kind of ['restart', 'ordinary'] as const) {
    const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
    if (kind === 'restart') r.s.restartToUpdate();
    r.s.beforeQuit(kind); failed(r.u, 'spawn UNKNOWN'); failed(r.u, 'spawn UNKNOWN');
    expect(r.log.filter((l) => l.includes('Setup') || l.includes('failed'))).toEqual(['Update: could not start Setup for 0.2.1']);
  }
});

test('an ordinary quit with an update ready lets it install as MiniDJ quits, without MINIDJ_ settings', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  r.s.beforeQuit('ordinary');
  expect(r.u.autoInstallOnAppQuit).toBe(true); expect(r.u.installs).toEqual([]); expect(r.env).toEqual({ PATH: '/bin' });
  expect(r.log.at(-1)).toBe('Update: 0.2.1 installs as MiniDJ quits');
  r.s.beforeQuit('session-end'); expect(r.u.autoInstallOnAppQuit).toBe(false);
});

test('a quit that Setup, the uninstaller or the end of the session asked for never installs, and says so once', async () => {
  for (const [kind, why] of [['second-launch', 'Setup or the uninstaller asked MiniDJ to quit'], ['session-end', 'Windows is ending the session']] as const) {
    const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
    r.s.beforeQuit(kind); r.s.beforeQuit(kind);
    expect(r.u.autoInstallOnAppQuit).toBe(false); expect(r.u.installs).toEqual([]);
    expect(r.log.filter((l) => l.includes('stays downloaded'))).toEqual([`Update: 0.2.1 stays downloaded: ${why}`]);
    expect(r.env).toHaveProperty('MINIDJ_TEST');
  }
});

test('an update that finishes downloading during a quit does not install at that quit', async () => {
  for (const kind of ['ordinary', 'second-launch'] as const) {
    const r = rig(); r.u.onCheck = (u) => found(u); await r.s.checkNow();
    r.s.beforeQuit(kind); downloaded(r.u);
    expect(r.u.autoInstallOnAppQuit).toBe(false); expect(r.env).toHaveProperty('MINIDJ_TEST');
    expect(r.log.filter((l) => l.includes('installs as MiniDJ quits'))).toEqual([]);
  }
});

test('the version shown is at most 32 characters', async () => {
  const r = rig(); const long = `1.2.3-${'x'.repeat(40)}`; r.u.onCheck = (u) => { found(u, long); downloaded(u, long); }; await r.s.checkNow();
  expect(r.s.state.version).toBe(long.slice(0, 32)); expect(r.log[0]).toBe(`Update: found ${long.slice(0, 32)}; downloading it`);
});

test('updater warnings are logged once each', async () => {
  const u = new Fake(); u.onCheck = nothingNewer; const log: string[] = []; let warn!: (m: string) => void;
  const s = new UpdateService({ load: async (w) => { warn = w; return u; }, log: (l) => log.push(l), requestQuit: () => true });
  await s.checkNow(); warn('Cannot parse blockmap\n  at x'); warn('Cannot parse blockmap\n  at y');
  expect(log).toEqual(['Update: the updater warned: Cannot parse blockmap']);
});

test('stripTestSettings removes every MINIDJ_ variable, whatever its case, and nothing else', () => {
  const env: NodeJS.ProcessEnv = { MINIDJ_TEST: '1', MiniDJ_User_Data: '/x', minidj_helper: 'h', PATH: '/bin', MINIDJX: 'kept' };
  stripTestSettings(env); expect(env).toEqual({ PATH: '/bin', MINIDJX: 'kept' });
});
