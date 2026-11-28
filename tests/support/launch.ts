import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { ProbeResult } from '../../src/dsp/probe';
import type { Bus } from '../../src/main/bus';
import type { EngineCommand } from '../../src/preload/engine';
import type { ActionEvent } from '../../src/shared/actions';
import type { EngineState } from '../../src/shared/state';
import { readGuardLog } from './guardLog';
import { removeDir, REMOVE_LIMIT_MS } from './removeDir';

export type AppHandle = {
  app: ElectronApplication;
  engine: Page;
  windowByPath(part: string): Promise<Page>;
  main<T>(fn: string): Promise<T>;
  dispatch(ev: ActionEvent): Promise<void>;
  engineState(): Promise<EngineState | null>;
  probe(freqs: number[], seconds: number): Promise<ProbeResult>;
  engineCommand(c: EngineCommand): Promise<void>;
  /**
   * Resolves with the exit code once the app's process, and any fake guard it started, has ended (at
   * once if they have). Rejects if a fake guard is still running 5 s after the app ended (it is killed).
   */
  waitForExit(): Promise<number>;
  /**
   * Closes the app and removes its data folder (`keepData` leaves it, for `guardLog()`). An installed
   * app that has not quit 15 s after being asked is ended by force, and then close() rejects. It
   * also rejects if a fake guard is still running 5 s after the app ended (it is killed).
   */
  close(opts?: { keepData?: boolean }): Promise<void>;
  /** The app's data folder. An installed app's is kept after it ends, until close() or removeData(). */
  userData: string;
  /**
   * For an installed app only: once it has ended (and its guard has had time to act), what the guard
   * wrote beside its beat file (`guard.beat.log`): it writes there only when it switched the cable off
   * itself. '' when there is no log. Rejects if the app's data folder holds no `guard.beat` (the app
   * ran no guard, or the folder is not the app's), if the log cannot be read, and for a built app.
   */
  guardLog(): Promise<string>;
  /** Removes the app's data folder. */
  removeData(): Promise<void>;
};

const root = resolve(import.meta.dirname, '../..');
const electronPath = createRequire(import.meta.url)('electron') as string;

/** The bus the test bridge puts on the main process's global object. */
type MainGlobal = { __minidj?: { bus: Bus } };

/** Resolves with the first window whose URL contains `part`, waiting for it to appear. */
async function findWindow(app: ElectronApplication, part: string, timeoutMs = 30000, log?: (text: string) => void): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  let nextLog = Date.now() + 5000;
  while (Date.now() < deadline) {
    for (const page of app.windows()) {
      if (page.url().includes(part)) return page;
    }
    if (log && Date.now() >= nextLog) {
      log(`still no window with "${part}"; windows: ${app.windows().map((w) => w.url()).join(', ') || 'none'}`);
      nextLog += 5000;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No window with a URL containing "${part}" appeared within ${timeoutMs} ms (windows: ${app.windows().map((w) => w.url()).join(', ') || 'none'})`);
}

/**
 * Closes the app. An installed one gets 15 s to quit by itself; then it and everything it started
 * are ended, so that a hung close cannot hold up the test run. Resolves with whether that force was
 * needed.
 */
async function closeApp(app: ElectronApplication, child: ChildProcess, installed: boolean, log: (text: string) => void): Promise<boolean> {
  if (!installed) {
    await app.close().catch(() => {});
    return false;
  }
  const t0 = Date.now();
  const closed = await Promise.race([app.close().then(() => true, () => true), new Promise<false>((r) => setTimeout(() => r(false), 15000))]);
  if (closed) {
    log(`closed after ${Date.now() - t0} ms`);
    return false;
  }
  log(`did not close within 15 s: ending process ${child.pid} and everything it started`);
  if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'inherit', timeout: 15000 });
  else child.kill('SIGKILL');
  return true;
}

/** How long the guard is given, after the app has gone, to act on it (it looks every 250 ms). */
const GUARD_SETTLE_MS = 3000;

// Tests run one at a time. A test that fails before calling close() leaves its app open; the next
// launch closes it, and so does the end of the test process.
let open: { handle: AppHandle; child: ChildProcess } | null = null;
process.once('exit', () => {
  // Only synchronous work is possible here, and Playwright's connection may already be gone.
  if (open && open.child.exitCode === null && open.child.signalCode === null) open.child.kill();
});

/** Whether `pid` is running; one that has ended but not been reaped yet is not. */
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

/**
 * Once the app has ended, waits for the fake helper's guards (their process ids are in its state
 * file) to end too: each either was told to stop or acts on its parent being gone. One still
 * running after `timeoutMs` is a fault: it is killed, so that none outlives the test, and reported.
 */
async function guardsEnded(stateFile: string | undefined, timeoutMs = 5000): Promise<void> {
  if (!stateFile) return;
  const guards = () => {
    try {
      const pids = (JSON.parse(readFileSync(stateFile, 'utf8')) as { guards?: number[] }).guards ?? [];
      return pids.filter(running);
    } catch {
      return [];
    }
  };
  const deadline = Date.now() + timeoutMs;
  while (guards().length > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  const left = guards();
  if (left.length === 0) return;
  for (const pid of left) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // It ended by itself just now; the error below still says it was late.
    }
  }
  // A killed process takes a moment to end: the error comes once none is left running.
  const killedBy = Date.now() + 5000;
  while (left.some(running) && Date.now() < killedBy) await new Promise((r) => setTimeout(r, 50));
  throw new Error(`fake guard(s) ${left.join(', ')} still running ${timeoutMs} ms after the app ended`);
}

const exitCodeOf = (child: ChildProcess) => new Promise<number>((res) => {
  if (child.exitCode !== null) res(child.exitCode);
  else if (child.signalCode !== null) res(-1);
  else child.once('exit', (code) => res(code ?? -1));
});

export type LaunchOptions = {
  env?: Record<string, string>;
  fakeCapture?: string;
  /**
   * An installed app to launch (such as `MiniDJ.exe`) instead of the built one. It records from the
   * real sound devices (MINIDJ_REAL_DEVICES=1), and its input is MINIDJ_INPUT_MATCH from this
   * process's environment or `env`, not the fake device.
   */
  executablePath?: string;
  /** The folder the app's data folder is made in (it must exist); the system's temporary folder by default. */
  dataParent?: string;
  /** More command-line arguments for the app (such as `--quit`). */
  args?: string[];
};

/**
 * Launches the built app (run `npm run build` first), or the installed one named by `executablePath`.
 * With `expectExit` the app is expected to end by itself (a second copy of a running app): it is
 * started as a plain process, left alone by the "close the leftover app" logic, and the result is its
 * exit code. An installed app's launch is logged step by step, with its own output.
 */
export async function launchApp(opts: LaunchOptions & { expectExit: true }): Promise<{ exitCode: number }>;
export async function launchApp(opts?: LaunchOptions & { expectExit?: false }): Promise<AppHandle>;
export async function launchApp(opts: LaunchOptions & { expectExit?: boolean } = {}): Promise<AppHandle | { exitCode: number }> {
  // The built app is run by Electron from the source tree; an installed one is run as it is.
  const command = opts.executablePath ?? electronPath;
  const args = [...(opts.executablePath ? [] : ['.', '--no-sandbox']), ...(opts.args ?? [])];
  const cwd = opts.executablePath ? dirname(opts.executablePath) : root;
  const defaults: Record<string, string> = opts.executablePath
    ? { MINIDJ_TEST: '1', MINIDJ_REAL_DEVICES: '1' }
    : { MINIDJ_TEST: '1', MINIDJ_INPUT_MATCH: 'Fake' };
  if (opts.expectExit) {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    Object.assign(env, defaults, opts.env);
    if (opts.fakeCapture) env.MINIDJ_FAKE_CAPTURE = opts.fakeCapture;
    const child = spawn(command, args, { cwd, env, stdio: 'ignore' });
    const timer = setTimeout(() => child.kill(), 60000);
    try {
      return { exitCode: await exitCodeOf(child) };
    } finally {
      clearTimeout(timer);
    }
  }
  if (open) await open.handle.close();

  const userData = await mkdtemp(join(opts.dataParent ?? tmpdir(), 'minidj-'));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  Object.assign(env, defaults, { MINIDJ_USER_DATA: userData }, opts.env);
  if (opts.fakeCapture) env.MINIDJ_FAKE_CAPTURE = opts.fakeCapture;

  const stateFile = opts.env?.MINIDJ_FAKE_HELPER_STATE;
  // After a launch that failed: the app's guards end first (they write beside the beat file in the
  // data folder), then the folder goes. Neither may hide the launch's own error.
  const cleanUpAfterFailure = async () => {
    await guardsEnded(stateFile).catch((e: unknown) => console.warn(`after a failed launch: ${(e as Error).message}`));
    await removeUserData();
  };
  const installed = opts.executablePath !== undefined;
  // Every launch through Playwright is held until Playwright has attached, the built app as much as
  // an installed one: with MINIDJ_TEST_HOLD=1 the app creates nothing until Playwright calls
  // `__playwright_run()` as it attaches (see src/main/index.ts). Playwright puts in its own start-up
  // loader, which holds the app the same way, only when it starts Electron itself; given an
  // `executablePath`, as both launches here are, it does not. Unheld, the app loads its windows
  // before Playwright has attached, and Playwright then waits for a page load it has already
  // missed: about one launch in 25 hung until the test's time limit, which looked like Electron
  // taking over a minute to start. Not set for the plain spawns of `expectExit` above: nothing
  // attaches to them, so a first copy would wait for ever (a second copy exits before `ready`).
  env.MINIDJ_TEST_HOLD = '1';
  const t0 = Date.now();
  const log = (text: string) => { if (installed) console.log(`[launch +${((Date.now() - t0) / 1000).toFixed(1)}s] ${text}`); };
  // The app's own child processes (Chromium's, and on Windows its helpers) can still write to or
  // hold files in its data directory for a moment after it has ended, above all when it was killed
  // outright. So, for every kind of launch and on every path, the whole directory is tried again
  // every 250 ms for at most five seconds (see removeDir), and a failure is only reported: it never
  // fails a test, and never holds one up for longer than that.
  const removeUserData = async () => {
    const e = await removeDir(userData);
    if (e) console.warn(`could not remove ${userData} within ${REMOVE_LIMIT_MS} ms: ${e.message}`);
  };
  log(`starting ${command}`);
  let app: ElectronApplication;
  try {
    // An installed app that never answers fails the launch after a minute, with Playwright's log.
    app = await _electron.launch({ executablePath: command, args, cwd, env, ...(installed ? { timeout: 60000 } : {}) });
  } catch (e) {
    log(`launch failed: ${(e as Error).message}`);
    // Playwright ends the process it started, which may not end the app itself.
    if (installed && process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { stdio: 'inherit', timeout: 15000 });
    await cleanUpAfterFailure();
    throw e;
  }
  // Taken now: once the app has ended, Playwright's app.process() no longer answers.
  const child = app.process();
  if (installed) {
    log(`connected; process ${child.pid}`);
    for (const [name, stream] of [['stdout', child.stdout], ['stderr', child.stderr]] as const) {
      stream?.on('data', (chunk: Buffer) => { for (const line of chunk.toString('utf8').split(/\r?\n/)) if (line.trim()) log(`app ${name}: ${line}`); });
    }
  }

  const windowByPath = (part: string) => findWindow(app, part, 30000, installed ? log : undefined);
  let engine: Page;
  try {
    engine = await windowByPath('/engine/');
    log(`engine window: ${engine.url()}`);
  } catch (e) {
    log(`no engine window: ${(e as Error).message}`);
    await closeApp(app, child, installed, log).catch(() => {});
    await cleanUpAfterFailure();
    throw e;
  }

  // Once per launch: the app's process has ended, and then so have its fake guards. Everything that
  // needs that awaits this one wait, so that a guard that outlives its app is reported, not raced.
  const gone = exitCodeOf(child).then(() => guardsEnded(stateFile));
  let goneAwaited = false;
  const handle: AppHandle = {
    app,
    engine,
    windowByPath,
    main: <T>(expr: string) => app.evaluate((_, e) => (0, eval)(e) as T, expr),
    dispatch: (ev) => app.evaluate((_, ev) => (globalThis as MainGlobal).__minidj!.bus.dispatchAction(ev), ev),
    engineState: () => app.evaluate(() => (globalThis as MainGlobal).__minidj?.bus.engineState ?? null),
    probe: (freqs, seconds) => app.evaluate((_, [f, s]) => (globalThis as MainGlobal).__minidj!.bus.probe(f, s), [freqs, seconds] as const),
    engineCommand: (c) => app.evaluate((_, c) => (globalThis as MainGlobal).__minidj!.bus.engineCommand(c), c),
    waitForExit: async () => {
      const code = await exitCodeOf(child);
      goneAwaited = true;
      await gone;
      return code;
    },
    close: async ({ keepData = false } = {}) => {
      if (open?.handle === handle) open = null;
      let forced = false;
      try {
        goneAwaited = true;
        forced = await closeApp(app, child, installed, log);
        // A guard that outlives its app is a fault, and is reported after the directory has gone.
        await gone;
      } finally {
        if (!keepData) await removeUserData();
      }
      // An app that did not quit when asked is a fault, even though the test run could go on.
      if (forced) throw new Error('the installed app did not quit within 15 s of being asked to, and was ended by force (see the [launch] lines above)');
    },
    userData,
    guardLog: async () => {
      // A built app's guard is the fake helper's, which writes no log: an empty answer would say nothing.
      if (!installed) throw new Error('guardLog() reads the real guard\'s log beside an installed app\'s beat file; this app is not an installed one');
      await exitCodeOf(child);
      await new Promise((r) => setTimeout(r, GUARD_SETTLE_MS));
      const text = readGuardLog(userData);
      log(`guard.beat.log: ${text.trim() || '(none)'}`);
      return text;
    },
    removeData: async () => { await removeUserData(); },
  };
  open = { handle, child };
  // An app that ends by itself is no leftover; its data directory goes with it, once its guards
  // (which write their log beside the beat file there) have ended. A guard that lingers is
  // reported by waitForExit() or close(), which await the same wait; if neither is called, it is
  // only logged. An installed app's folder is kept until the test has read the guard's log there.
  void gone.catch((e: unknown) => { if (!goneAwaited) console.warn((e as Error).message); }).then(() => { if (!installed) void removeUserData(); });
  child.once('exit', () => {
    if (open?.handle === handle) open = null;
  });
  return handle;
}
