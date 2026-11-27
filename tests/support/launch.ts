import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { ProbeResult } from '../../src/dsp/probe';
import type { Bus } from '../../src/main/bus';
import type { EngineCommand } from '../../src/preload/engine';
import type { ActionEvent } from '../../src/shared/actions';
import type { EngineState } from '../../src/shared/state';

export type AppHandle = {
  app: ElectronApplication;
  engine: Page;
  windowByPath(part: string): Promise<Page>;
  main<T>(fn: string): Promise<T>;
  dispatch(ev: ActionEvent): Promise<void>;
  engineState(): Promise<EngineState | null>;
  probe(freqs: number[], seconds: number): Promise<ProbeResult>;
  engineCommand(c: EngineCommand): Promise<void>;
  /** Resolves with the exit code once the app's process has ended (at once if it already has). */
  waitForExit(): Promise<number>;
  close(): Promise<void>;
};

const root = resolve(import.meta.dirname, '../..');
const electronPath = createRequire(import.meta.url)('electron') as string;

/** The bus the test bridge puts on the main process's global object. */
type MainGlobal = { __minidj?: { bus: Bus } };

/** Resolves with the first window whose URL contains `part`, waiting for it to appear. */
async function findWindow(app: ElectronApplication, part: string, timeoutMs = 30000): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const page of app.windows()) {
      if (page.url().includes(part)) return page;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No window with a URL containing "${part}" appeared within ${timeoutMs} ms`);
}

// Tests run one at a time. A test that fails before calling close() leaves its app open; the next
// launch closes it, and so does the end of the test process.
let open: { handle: AppHandle; child: ChildProcess } | null = null;
process.once('exit', () => {
  // Only synchronous work is possible here, and Playwright's connection may already be gone.
  if (open && open.child.exitCode === null && open.child.signalCode === null) open.child.kill();
});

const exitCodeOf = (child: ChildProcess) => new Promise<number>((res) => {
  if (child.exitCode !== null) res(child.exitCode);
  else if (child.signalCode !== null) res(-1);
  else child.once('exit', (code) => res(code ?? -1));
});

/**
 * Launches the built app (run `npm run build` first). With `expectExit` the app is expected to end
 * by itself (a second copy of a running app): it is started as a plain process, left alone by the
 * "close the leftover app" logic, and the result is its exit code.
 */
export type LaunchOptions = {
  env?: Record<string, string>;
  fakeCapture?: string;
  /**
   * An installed app to launch (such as `MiniDJ.exe`) instead of the built one. It records from the
   * real sound devices (MINIDJ_REAL_DEVICES=1), and its input is MINIDJ_INPUT_MATCH from this
   * process's environment or `env`, not the fake device.
   */
  executablePath?: string;
};
export async function launchApp(opts: LaunchOptions & { expectExit: true }): Promise<{ exitCode: number }>;
export async function launchApp(opts?: LaunchOptions & { expectExit?: false }): Promise<AppHandle>;
export async function launchApp(opts: LaunchOptions & { expectExit?: boolean } = {}): Promise<AppHandle | { exitCode: number }> {
  // The built app is run by Electron from the source tree; an installed one is run as it is.
  const command = opts.executablePath ?? electronPath;
  const args = opts.executablePath ? [] : ['.', '--no-sandbox'];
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

  const userData = await mkdtemp(join(tmpdir(), 'minidj-'));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  Object.assign(env, defaults, { MINIDJ_USER_DATA: userData }, opts.env);
  if (opts.fakeCapture) env.MINIDJ_FAKE_CAPTURE = opts.fakeCapture;

  let app: ElectronApplication;
  try {
    app = await _electron.launch({ executablePath: command, args, cwd, env });
  } catch (e) {
    await rm(userData, { recursive: true, force: true });
    throw e;
  }

  const windowByPath = (part: string) => findWindow(app, part);
  let engine: Page;
  try {
    engine = await windowByPath('/engine/');
  } catch (e) {
    await app.close().catch(() => {});
    await rm(userData, { recursive: true, force: true });
    throw e;
  }

  const handle: AppHandle = {
    app,
    engine,
    windowByPath,
    main: <T>(expr: string) => app.evaluate((_, e) => (0, eval)(e) as T, expr),
    dispatch: (ev) => app.evaluate((_, ev) => (globalThis as MainGlobal).__minidj!.bus.dispatchAction(ev), ev),
    engineState: () => app.evaluate(() => (globalThis as MainGlobal).__minidj?.bus.engineState ?? null),
    probe: (freqs, seconds) => app.evaluate((_, [f, s]) => (globalThis as MainGlobal).__minidj!.bus.probe(f, s), [freqs, seconds] as const),
    engineCommand: (c) => app.evaluate((_, c) => (globalThis as MainGlobal).__minidj!.bus.engineCommand(c), c),
    waitForExit: () => exitCodeOf(app.process()),
    close: async () => {
      if (open?.handle === handle) open = null;
      await app.close().catch(() => {});
      await rm(userData, { recursive: true, force: true });
    },
  };
  const child = app.process();
  open = { handle, child };
  // An app that ends by itself is no leftover; its data directory goes with it.
  child.once('exit', () => {
    if (open?.handle === handle) open = null;
    void rm(userData, { recursive: true, force: true });
  });
  return handle;
}
