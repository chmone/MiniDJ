import { BrowserWindow, type WebContents } from 'electron';
import { join } from 'node:path';
import { ENGINE_CONFIG_ARG, type EngineConfig } from '../../engine/protocol';
import type { KeptEngine } from '../engineKeeper';

/**
 * An engine window as the engine keeper sees it: made with `config` and connected with `attach`, and
 * gone when its page process has ended (crashed, killed) or the window has been destroyed.
 */
export function keptEngineWindow(config: EngineConfig, attach: (wc: WebContents) => void): KeptEngine {
  const win = createEngineWindow(config);
  attach(win.webContents);
  return {
    onGone(cb) {
      let told = false;
      const gone = (why: string) => {
        if (told) return;
        told = true;
        cb(why);
      };
      win.webContents.on('render-process-gone', (_e, d) => gone(`its page process ended: ${d.reason}`));
      win.once('closed', () => gone('its window was closed'));
    },
    dispose() {
      if (!win.isDestroyed()) win.destroy();
    },
  };
}

export function createEngineWindow(config: EngineConfig): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      backgroundThrottling: false,
      preload: join(import.meta.dirname, '../preload/engine.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [ENGINE_CONFIG_ARG + JSON.stringify(config)],
    },
  });
  // The engine's own warnings and errors would otherwise be visible nowhere.
  win.webContents.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') console.error(`[engine] ${e.message}`);
  });
  win.loadURL('app://minidj/engine/index.html').catch((e: unknown) => console.error('engine window: could not load', e));
  return win;
}
