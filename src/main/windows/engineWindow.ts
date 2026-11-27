import { BrowserWindow } from 'electron';
import { join } from 'node:path';
import { ENGINE_CONFIG_ARG, type EngineConfig } from '../../engine/protocol';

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
