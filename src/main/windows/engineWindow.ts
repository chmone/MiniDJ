import { BrowserWindow } from 'electron';
import { join } from 'node:path';

export function createEngineWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      backgroundThrottling: false,
      preload: join(import.meta.dirname, '../preload/engine.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  void win.loadURL('app://minidj/engine/index.html');
  return win;
}
