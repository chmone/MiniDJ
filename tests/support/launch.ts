import { _electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export type AppHandle = {
  app: ElectronApplication;
  engine: Page;
  windowByPath(part: string): Promise<Page>;
  main<T>(fn: string): Promise<T>;
  close(): Promise<void>;
};

const root = resolve(import.meta.dirname, '../..');
const electronPath = createRequire(import.meta.url)('electron') as string;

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

/** Launches the built app (run `npm run build` first). */
export async function launchApp(opts: { env?: Record<string, string>; fakeCapture?: string } = {}): Promise<AppHandle> {
  const userData = await mkdtemp(join(tmpdir(), 'minidj-'));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  Object.assign(env, { MINIDJ_TEST: '1', MINIDJ_USER_DATA: userData }, opts.env);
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

  return {
    app,
    engine,
    windowByPath,
    main: <T>(expr: string) => app.evaluate((_, e) => (0, eval)(e) as T, expr),
    close: async () => {
      await app.close().catch(() => {});
      await rm(userData, { recursive: true, force: true });
    },
  };
}
