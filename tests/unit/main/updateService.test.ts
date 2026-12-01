import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { afterEach, expect, test, vi } from 'vitest';
import { CHECK_EVERY_MS, CHECK_LIMIT_MS, DOWNLOAD_QUIET_LIMIT_MS, FIRST_CHECK_MS, MAX_VERSION_CHARS, UpdateService, isNothingPublished, stripTestSettings, type UpdateState, type UpdaterLike } from '../../../src/main/update/updateService';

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
    // Every release a pre-release: electron-updater 6.8.11 wraps the 404 of releases/latest (see the provider test below).
    [`Cannot parse releases feed: Error: Unable to find latest version on GitHub (https://github.com/chmone/MiniDJ/releases/latest), please ensure a production release exists: HttpError: 404 Not Found\n"method: GET"\nHeaders: {},\nXML:\n<feed/>`, 'ERR_UPDATER_INVALID_RELEASE_FEED'],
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
  // The same wrapping as "no production release", around a network failure, is a failure.
  const offline = 'Cannot parse releases feed: Error: Unable to find latest version on GitHub (https://github.com/chmone/MiniDJ/releases/latest), please ensure a production release exists: Error: net::ERR_INTERNET_DISCONNECTED';
  r.u.onCheck = (u) => failed(u, `${offline}\n    at x`, 'ERR_UPDATER_INVALID_RELEASE_FEED'); await r.s.checkNow();
  expect(r.s.state.status).toBe('error');
  r.u.onCheck = nothingNewer; await r.s.checkNow();
  expect(r.s.state.status).toBe('current');
  expect(r.log).toEqual(['Update: the check or download failed: net::ERR_INTERNET_DISCONNECTED', `Update: the check or download failed: sha512 checksum mismatch ${'x'.repeat(275)}`, `Update: the check or download failed: ${offline.slice(0, 300)}`]);
});

// electron-updater 6.8.11's own GitHub provider, given GitHub's answers by a stand-in for its HTTP client (the 404 made
// as its client makes one): what a copy that is not a pre-release sees, and whether MiniDJ counts it as nothing published.
test('a repository whose releases are all pre-releases is nothing published, as electron-updater 6.8.11 reports it; a failure on the same request is not', async () => {
  const require = createRequire(import.meta.url);
  const { GitHubProvider } = require('electron-updater/out/providers/GitHubProvider.js') as { GitHubProvider: new (...a: unknown[]) => { getLatestVersion(): Promise<unknown> } };
  const { createHttpError } = require('builder-util-runtime') as { createHttpError: (response: { statusCode: number; statusMessage: string; headers: Record<string, string> }, description: string) => Error };
  const semver = require('semver') as { parse(v: string): unknown };
  const feed = (entries: string) => `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>tag:github.com,2008:https://github.com/chmone/MiniDJ/releases</id><title>Release notes from MiniDJ</title><updated>2026-12-01T00:00:00Z</updated>${entries}</feed>`;
  const prerelease = '<entry><id>tag:github.com,2008:Repository/1/v0.3.0-beta.1</id><updated>2026-12-01T00:00:00Z</updated><link rel="alternate" type="text/html" href="https://github.com/chmone/MiniDJ/releases/tag/v0.3.0-beta.1"/><title>v0.3.0-beta.1</title><content type="html">No content.</content></entry>';
  const notFound = (statusMessage: string) => createHttpError({ statusCode: 404, statusMessage, headers: { server: 'github.com' } }, 'method: GET url: https://github.com/chmone/MiniDJ/releases/latest\n\nPlease double check that your authentication token is correct.');
  /** What getLatestVersion rejects with when GitHub gives the atom feed `atom` and `latest` answers releases/latest. */
  const failureOf = async (atom: string, latest?: () => Promise<string>): Promise<unknown> => {
    const executor = {
      request(options: { path: string }) {
        const path = options.path.split('?')[0]!;
        if (path.endsWith('/releases.atom')) return Promise.resolve(atom);
        if (path.endsWith('/releases/latest') && latest) return latest();
        return Promise.reject(new Error(`unexpected request ${path}`));
      },
    };
    const updater = { allowPrerelease: false, channel: null, currentVersion: semver.parse('0.2.0'), fullChangelog: false };
    const provider = new GitHubProvider({ provider: 'github', owner: 'chmone', repo: 'MiniDJ' }, updater, { executor, platform: 'win32', isUseMultipleRangeRequest: false });
    return provider.getLatestVersion().then(() => null, (e: unknown) => e);
  };
  const code = (e: unknown) => (e as { code?: string } | null)?.code;
  // No release at all.
  const none = await failureOf(feed(''));
  expect([code(none), isNothingPublished(none)]).toEqual(['ERR_XML_MISSED_ELEMENT', true]);
  // Only pre-releases: releases/latest is 404, with the status text (HTTP/1.1) or without it (HTTP/2).
  for (const text of ['Not Found', '']) {
    const only = await failureOf(feed(prerelease), () => Promise.reject(notFound(text)));
    expect([code(only), isNothingPublished(only)]).toEqual(['ERR_UPDATER_INVALID_RELEASE_FEED', true]);
  }
  // The same request failing otherwise: the network, or GitHub itself.
  for (const failure of [new Error('net::ERR_INTERNET_DISCONNECTED'), createHttpError({ statusCode: 500, statusMessage: 'Internal Server Error', headers: {} }, 'method: GET')]) {
    const e = await failureOf(feed(prerelease), () => Promise.reject(failure));
    expect([code(e), isNothingPublished(e)]).toEqual(['ERR_UPDATER_INVALID_RELEASE_FEED', false]);
  }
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

test('no check starts from the schedule or the menu once the quit begins, before its shutdown steps end', async () => {
  vi.useFakeTimers(); const r = rig(); r.u.onCheck = nothingNewer;
  r.s.start(); r.s.quitBegins();
  await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + 2 * CHECK_EVERY_MS); await r.s.checkNow();
  r.s.start(); await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS);
  expect(r.u.checks).toBe(0); expect(r.s.state.status).toBe('idle');
});

test('an updater still loading as the quit begins is used, its check being under way; one that loads after the quit was decided is not kept', async () => {
  const loading = () => {
    const u = new Fake(); u.onCheck = nothingNewer; let loaded!: (x: Fake) => void;
    const s = new UpdateService({ load: () => new Promise((res) => { loaded = res; }), log: () => {}, requestQuit: () => true });
    return { u, s, loaded: () => loaded(u) };
  };
  const during = loading(); const a = during.s.checkNow();
  during.s.quitBegins(); during.loaded(); await a;
  expect([during.u.checks, during.u.autoInstallOnAppQuit, during.s.state.status]).toEqual([1, true, 'current']);
  const after = loading(); const b = after.s.checkNow();
  after.s.quitBegins(); after.s.beforeQuit('ordinary'); after.loaded(); await b;
  expect([after.u.checks, after.u.autoInstallOnAppQuit, after.s.state.status]).toEqual([0, false, 'idle']);
});

test('a check under way as the quit begins still ends, and an update it downloads during the steps installs at that ordinary quit', async () => {
  const r = rig(); r.u.onCheck = nothingNewer; await r.s.checkNow();
  let settle!: () => void; r.u.result = new Promise((res) => { settle = () => res({ downloadPromise: null }); }); r.u.onCheck = () => {};
  const check = r.s.checkNow(); expect(r.u.checks).toBe(2);
  r.s.quitBegins(); found(r.u); downloaded(r.u); settle(); await check;
  expect(r.s.state).toEqual({ status: 'ready', version: '0.2.1', percent: null });
  r.s.beforeQuit('ordinary');
  expect(r.u.autoInstallOnAppQuit).toBe(true); expect(r.log.at(-1)).toBe('Update: 0.2.1 installs as MiniDJ quits');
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

test('a check that never settles counts as failed after five minutes, logged once, and the next check may start', async () => {
  vi.useFakeTimers(); const r = rig(); expect([CHECK_LIMIT_MS, DOWNLOAD_QUIET_LIMIT_MS]).toEqual([300000, 600000]);
  r.u.result = new Promise(() => {});
  void r.s.checkNow(); await vi.advanceTimersByTimeAsync(CHECK_LIMIT_MS - 1);
  expect(r.s.state.status).toBe('checking'); await r.s.checkNow(); expect(r.u.checks).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(r.s.state).toEqual({ status: 'error', version: null, percent: null });
  expect(r.log).toEqual(['Update: the check or download failed: the check got no answer within 5 minutes']);
  // electron-updater hands the next check the request still under way: it is timed again, and not logged again.
  void r.s.checkNow(); expect([r.u.checks, r.s.state.status]).toEqual([2, 'checking']);
  await vi.advanceTimersByTimeAsync(CHECK_LIMIT_MS);
  expect(r.s.state.status).toBe('error'); expect(r.log).toHaveLength(1);
});

test('a check that settles after its time ran out changes nothing, even while a newer check runs', async () => {
  vi.useFakeTimers(); const r = rig(); let settleFirst!: () => void;
  r.u.result = new Promise((res) => { settleFirst = () => res(null); });
  void r.s.checkNow(); await vi.advanceTimersByTimeAsync(CHECK_LIMIT_MS); expect(r.s.state.status).toBe('error');
  let settleSecond!: () => void; r.u.result = new Promise((res) => { settleSecond = () => res({ downloadPromise: null }); });
  const second = r.s.checkNow(); expect(r.s.state.status).toBe('checking');
  settleFirst(); await vi.advanceTimersByTimeAsync(0);
  // The first check's "no answer" is not the second's, and its end lets no third check start beside the second.
  expect(r.s.state.status).toBe('checking'); await r.s.checkNow(); expect(r.u.checks).toBe(2);
  nothingNewer(r.u); settleSecond(); await second;
  expect(r.s.state.status).toBe('current'); expect(r.log).toEqual(['Update: the check or download failed: the check got no answer within 5 minutes']);
  // An updater still loading when the check's time runs out is not kept: the next check loads its own.
  const u = new Fake(); u.onCheck = nothingNewer; const resolvers: ((x: Fake) => void)[] = [];
  const s = new UpdateService({ load: () => new Promise((res) => { resolvers.push(res); }), log: () => {}, requestQuit: () => true });
  void s.checkNow(); await vi.advanceTimersByTimeAsync(CHECK_LIMIT_MS); expect(s.state.status).toBe('error');
  const late = new Fake(); resolvers[0]!(late); await vi.advanceTimersByTimeAsync(0);
  const next = s.checkNow(); resolvers[1]!(u); await next;
  expect([late.checks, u.checks, s.state.status]).toEqual([0, 1, 'current']);
});

test('a download that tells nothing for ten minutes counts as failed; one that moves slowly does not, nor one that is done', async () => {
  vi.useFakeTimers(); const r = rig(); r.u.onCheck = (u) => found(u); await r.s.checkNow();
  // Any word now and then keeps it going, even one that moves nothing shown.
  for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(DOWNLOAD_QUIET_LIMIT_MS - 1); progress(r.u, 37.2 + i * 0.1); }
  expect(r.s.state).toEqual({ status: 'downloading', version: '0.2.1', percent: 37 });
  await vi.advanceTimersByTimeAsync(DOWNLOAD_QUIET_LIMIT_MS - 1); expect(r.s.state.status).toBe('downloading');
  await vi.advanceTimersByTimeAsync(1);
  expect(r.s.state).toEqual({ status: 'error', version: null, percent: null });
  expect(r.log.at(-1)).toBe('Update: the check or download failed: the download made no progress for 10 minutes');
  // Should it end after all, the update is ready.
  downloaded(r.u); expect(r.s.state.status).toBe('ready');
  // One that never tells anything after it was found, likewise.
  const n = rig(); n.u.onCheck = (u) => found(u); await n.s.checkNow();
  await vi.advanceTimersByTimeAsync(DOWNLOAD_QUIET_LIMIT_MS); expect(n.s.state.status).toBe('error');
  const q = rig(); q.u.onCheck = readyOnCheck; await q.s.checkNow();
  await vi.advanceTimersByTimeAsync(2 * DOWNLOAD_QUIET_LIMIT_MS);
  expect(q.s.state.status).toBe('ready'); expect(q.log.filter((l) => l.includes('failed'))).toEqual([]);
});

test('once MiniDJ is quitting, the time limits do nothing', async () => {
  vi.useFakeTimers();
  const a = rig(); a.u.onCheck = nothingNewer; await a.s.checkNow(); a.u.result = new Promise(() => {}); a.u.onCheck = () => {};
  void a.s.checkNow(); a.s.quitBegins(); await vi.advanceTimersByTimeAsync(2 * CHECK_LIMIT_MS);
  expect(a.s.state.status).toBe('checking'); expect(a.log).toEqual([]);
  const b = rig(); b.u.onCheck = (u) => found(u); await b.s.checkNow(); b.s.beforeQuit('ordinary');
  await vi.advanceTimersByTimeAsync(2 * DOWNLOAD_QUIET_LIMIT_MS);
  expect(b.s.state.status).toBe('downloading'); expect(b.log.filter((l) => l.includes('failed') || l.includes('Setup'))).toEqual([]);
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

test('an update that finishes downloading after a quit\'s shutdown steps ended does not install at that quit', async () => {
  for (const kind of ['ordinary', 'second-launch'] as const) {
    const r = rig(); r.u.onCheck = (u) => found(u); await r.s.checkNow();
    r.s.beforeQuit(kind); downloaded(r.u);
    expect(r.u.autoInstallOnAppQuit).toBe(false); expect(r.env).toHaveProperty('MINIDJ_TEST');
    expect(r.log.filter((l) => l.includes('installs as MiniDJ quits'))).toEqual([]);
  }
});

// A second launch's --quit after an ordinary quit's steps ended, but before the app's quit event (when electron-updater
// would start Setup), is Setup run by hand or the uninstaller: the update must not install at that quit either.
test('a --quit after an ordinary quit\'s steps ended keeps the update from installing at that quit, and says so once; after Restart to update it changes nothing', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  r.s.beforeQuit('ordinary'); expect(r.u.autoInstallOnAppQuit).toBe(true);
  r.s.beforeQuit('second-launch'); r.s.beforeQuit('second-launch'); r.s.beforeQuit('session-end');
  expect(r.u.autoInstallOnAppQuit).toBe(false); expect(r.u.installs).toEqual([]);
  expect(r.log.filter((l) => l.includes('stays downloaded'))).toEqual(['Update: 0.2.1 stays downloaded: Setup or the uninstaller asked MiniDJ to quit']);
  // Restart to update started Setup when the steps ended; that Setup's own --quit comes later and changes nothing.
  const q = rig(); q.u.onCheck = readyOnCheck; await q.s.checkNow(); q.s.restartToUpdate(); q.s.beforeQuit('restart');
  q.s.beforeQuit('second-launch');
  expect(q.u.installs).toEqual([[true, true]]); expect(q.log.filter((l) => l.includes('stays downloaded') || l.includes('could not'))).toEqual([]);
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
