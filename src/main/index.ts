import { app, BrowserWindow, session } from 'electron';
import { join } from 'node:path';
import { handleAppProtocol, registerAppScheme } from './appProtocol';
import type { Settings } from '../shared/settings';
import { Bus } from './bus';
import { FocusedKeySource } from './keys/focusedKeySource';
import { KeyService } from './keys/keyService';
import { QuitState } from './quitState';
import { SettingsStore } from './settingsStore';
import { createEngineWindow } from './windows/engineWindow';
import { HudWindow } from './windows/hudWindow';
import { guardWebContents, UiLink } from './windows/uiLink';

const testMode = process.env.MINIDJ_TEST === '1';

if (process.env.MINIDJ_USER_DATA) app.setPath('userData', process.env.MINIDJ_USER_DATA);

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (testMode) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
  if (process.env.MINIDJ_FAKE_CAPTURE) {
    app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.MINIDJ_FAKE_CAPTURE);
  }
}

registerAppScheme();

// Whether the app is ending, for every window that would otherwise turn a close into a hide.
const quit = new QuitState();
quit.watchApp(app);

// No window of the app may leave its own page or open another window.
app.on('web-contents-created', (_e, wc) => guardWebContents(wc));

void app.whenReady().then(async () => {
  const settings = new SettingsStore(app.getPath('userData'));
  let current = settings.load();
  const bus = new Bus(settings);
  handleAppProtocol(join(import.meta.dirname, '../renderer'));
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
  session.defaultSession.setPermissionCheckHandler(() => true);
  if (testMode) {
    (globalThis as Record<string, unknown>).BrowserWindow = BrowserWindow;
    (await import('./testBridge')).installTestBridge(bus, settings);
  }
  // The input that carries the music: from the settings, or the fake device in tests.
  const inputMatch = testMode ? (process.env.MINIDJ_INPUT_MATCH ?? '') : current.musicInputMatch;
  const engine = createEngineWindow({ inputMatch, feel: current.feel, testMode });
  bus.attachEngine(engine.webContents);
  const link = new UiLink(bus);
  const hud = new HudWindow(bus, link, current, quit);
  // Keys come from MiniDJ's own windows on every platform for now.
  const keys = new KeyService(new FocusedKeySource(link.keyChannel), bus, settings);
  keys.start();
  // Whatever a held key was turning is let go when the app ends.
  app.once('before-quit', () => keys.stop());
  if (testMode) globalThis.__minidj!.hud = hud;
  bus.on('settings', (next: Settings) => {
    const prev = current;
    current = next;
    if (JSON.stringify(next.feel) !== JSON.stringify(prev.feel)) bus.engineCommand({ cmd: 'feel', feel: next.feel });
    if (next.musicInputMatch !== prev.musicInputMatch) bus.engineCommand({ cmd: 'inputMatch', match: next.musicInputMatch });
  });
});
