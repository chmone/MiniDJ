// The stand-in updater for the app tests (MINIDJ_FAKE_UPDATER, test mode only): it behaves as
// electron-updater does in the parts MiniDJ relies on, and records what it would install in a file.
// Loaded only by a dynamic import in a test run. No Electron import.
import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import type { UpdaterLike } from './updateService';

/** The version every check finds. */
export const FAKE_VERSION = '9.9.9';

/** What the stand-in writes to its file: the checks made, and each install with its two switches. */
export interface FakeUpdaterRecord {
  checks: number;
  /** `minidjVars`: the MINIDJ_ variables still in the environment Setup would inherit. `atQuit`: made at the app's quit, not by `install()`. */
  installs: { silent: boolean; forceRun: boolean; minidjVars: string[]; atQuit: boolean; atMs: number }[];
}

/** Where the stand-in hears that the app quits (Electron's `app` is one). */
export interface QuitSource { once(event: 'quit', listener: (event: unknown, exitCode: number) => void): unknown }

/** When a check's events come, in ms after the check: found, half downloaded, downloaded. */
const FOUND_MS = 10;
const HALF_MS = 20;
const DOWNLOADED_MS = 30;

class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  private readonly record: FakeUpdaterRecord = { checks: 0, installs: [] };
  private downloaded = false;
  private installStarted = false;

  constructor(private readonly file: string, app: QuitSource, private readonly env: NodeJS.ProcessEnv) {
    super();
    this.save();
    // As electron-updater does: at the quit, a downloaded update installs silently, without starting
    // MiniDJ again, unless installing at quit was turned off, an install already started, or the app
    // quits with an error.
    app.once('quit', (_event, exitCode) => {
      if (exitCode !== 0 || !this.downloaded || !this.autoInstallOnAppQuit || this.installStarted) return;
      try {
        this.recordInstall(true, false, true);
      } catch (e) {
        // A throw here would reach Electron's quit; a missing install shows in the file all the same.
        console.error('Fake updater: could not record the install at quit', e);
      }
    });
  }

  checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null> {
    this.record.checks++;
    this.save();
    let finish!: () => void;
    const downloadPromise = new Promise<unknown>((resolve) => { finish = () => resolve([]); });
    return new Promise((resolve) => {
      setTimeout(() => {
        this.emit('update-available', { version: FAKE_VERSION });
        resolve({ downloadPromise });
      }, FOUND_MS);
      setTimeout(() => this.emit('download-progress', { percent: 50 }), HALF_MS);
      setTimeout(() => {
        // Downloaded before it is told, so that install() works from an 'update-downloaded' listener.
        this.downloaded = true;
        this.emit('update-downloaded', { version: FAKE_VERSION });
        finish();
      }, DOWNLOADED_MS);
    });
  }

  install(isSilent: boolean, isForceRunAfter: boolean): boolean {
    if (!this.downloaded || this.installStarted) return false;
    this.recordInstall(isSilent, isForceRunAfter, false);
    return true;
  }

  private recordInstall(silent: boolean, forceRun: boolean, atQuit: boolean): void {
    this.installStarted = true;
    const minidjVars = Object.keys(this.env).filter((name) => /^MINIDJ_/i.test(name));
    this.record.installs.push({ silent, forceRun, minidjVars, atQuit, atMs: Date.now() });
    this.save();
  }

  /** Writes the whole record, synchronously, so that a test reads it the moment the app has gone. */
  private save(): void {
    writeFileSync(this.file, JSON.stringify(this.record));
  }
}

/**
 * The stand-in updater, writing its record to `file` at once and after every change. A check finds
 * FAKE_VERSION and downloads it, told by the same events as electron-updater's, a few milliseconds
 * apart; it resolves once the update is found, with a `downloadPromise` that resolves once it is
 * downloaded. `install()` records an install (refused before a download, and after an install began).
 * It never emits 'error'.
 */
export function createFakeUpdater(file: string, app: QuitSource, env: NodeJS.ProcessEnv = process.env): UpdaterLike {
  return new FakeUpdater(file, app, env);
}
