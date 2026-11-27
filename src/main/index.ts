import { app, BrowserWindow, session } from 'electron';
import { join } from 'node:path';
import { handleAppProtocol, registerAppScheme } from './appProtocol';
import { createEngineWindow } from './windows/engineWindow';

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

void app.whenReady().then(() => {
  handleAppProtocol(join(import.meta.dirname, '../renderer'));
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));
  session.defaultSession.setPermissionCheckHandler(() => true);
  createEngineWindow();
  if (testMode) (globalThis as Record<string, unknown>).BrowserWindow = BrowserWindow;
});
