import { app, BrowserWindow, session } from 'electron';
import { join } from 'node:path';
import { DEFAULT_FEEL } from '../shared/actions';
import { handleAppProtocol, registerAppScheme } from './appProtocol';
import { Bus } from './bus';
import { createEngineWindow } from './windows/engineWindow';

const testMode = process.env.MINIDJ_TEST === '1';

/** The input that carries the music: the cable's recording side, or the fake device in tests. */
const inputMatch = testMode ? (process.env.MINIDJ_INPUT_MATCH ?? '') : 'CABLE Output';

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

const bus = new Bus();

void app.whenReady().then(async () => {
  handleAppProtocol(join(import.meta.dirname, '../renderer'));
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
  session.defaultSession.setPermissionCheckHandler(() => true);
  if (testMode) {
    (globalThis as Record<string, unknown>).BrowserWindow = BrowserWindow;
    (await import('./testBridge')).installTestBridge(bus);
  }
  const engine = createEngineWindow({ inputMatch, feel: DEFAULT_FEEL, testMode });
  bus.attachEngine(engine.webContents);
});
