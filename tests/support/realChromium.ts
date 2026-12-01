// Playwright's Chromium started as an ordinary browser, for the background-tab test: Playwright keeps the pages it
// drives visible (focus emulation) and starts Chromium with switches that keep background timers running, so a
// background tab would prove nothing. Here Chromium starts without those switches and is attached over CDP without
// Playwright's defaults: a tab behind another is really hidden, as in a listener's browser (R-p15).
import { chromium, type BrowserContext } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeDir } from './removeDir';

export async function launchRealChromium(): Promise<{ context: BrowserContext; close(): Promise<void> }> {
  const profile = mkdtempSync(join(tmpdir(), 'minidj-chromium-'));
  // On Linux a Chromium started directly needs --no-sandbox unless its sandbox helper is set up: not as root, and not
  // on CI runners that restrict unprivileged user namespaces (Ubuntu's, which ended it at start). The sandbox has
  // nothing to do with how a background tab is throttled, which is what this browser is for.
  const args = ['--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'about:blank'];
  const child = spawn(chromium.executablePath(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise<string>((resolve, reject) => {
    let err = '';
    const timer = setTimeout(() => reject(new Error(`Chromium did not start: ${err.slice(-500)}`)), 20000);
    child.stderr!.on('data', (d: Buffer) => {
      err += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]!);
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chromium ended (code ${code}): ${err.slice(-500)}`));
    });
  });
  const browser = await chromium.connectOverCDP(ws, { noDefaults: true } as never);
  return {
    context: browser.contexts()[0]!,
    close: async () => {
      await browser.close().catch(() => {});
      child.kill();
      await removeDir(profile);
    },
  };
}
