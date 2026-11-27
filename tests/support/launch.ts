import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

/** Launches the built app (run `npm run build` first). */
export async function launchApp(opts: { env?: Record<string, string>; fakeCapture?: string } = {}): Promise<AppHandle> {
  if (open) await open.handle.close();

  const userData = await mkdtemp(join(tmpdir(), 'minidj-'));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  Object.assign(env, { MINIDJ_TEST: '1', MINIDJ_USER_DATA: userData, MINIDJ_INPUT_MATCH: 'Fake' }, opts.env);
  if (opts.fakeCapture) env.MINIDJ_FAKE_CAPTURE = opts.fakeCapture;

  let app: ElectronApplication;
  try {
    app = await _electron.launch({ executablePath: electronPath, args: ['.', '--no-sandbox'], cwd: root, env });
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
    close: async () => {
      if (open?.handle === handle) open = null;
      await app.close().catch(() => {});
      await rm(userData, { recursive: true, force: true });
    },
  };
  open = { handle, child: app.process() };
  return handle;
}
