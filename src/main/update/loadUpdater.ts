// Loads the updater MiniDJ uses, at the first check. Nothing here imports electron-updater or the stand-in
// statically: both come in by a dynamic import, only for the kind that needs them, so nothing of
// electron-updater loads on Linux or in an unpackaged run. No Electron import.
import type { UpdaterKind } from './updaterKind';
import type { QuitSource } from './fakeUpdater';
import type { UpdaterLike } from './updateService';

/** The staging id every request carries, so that electron-updater's random one never singles a machine out (R-u17). */
export const STAGING_ID_SENT = '00000000-0000-0000-0000-000000000000';

export async function loadUpdater(kind: UpdaterKind, app: QuitSource, warn: (message: string) => void): Promise<UpdaterLike> {
  if (kind.kind === 'off') throw new Error('updates are off here');
  if (kind.kind === 'fake') return (await import('./fakeUpdater')).createFakeUpdater(kind.file, app);
  type Lib = typeof import('electron-updater');
  const loaded = (await import('electron-updater')) as Lib & { default?: Lib };
  const NsisUpdater = loaded.NsisUpdater ?? loaded.default?.NsisUpdater;
  if (!NsisUpdater) throw new Error('electron-updater has no NsisUpdater');
  const u = kind.kind === 'feed' ? new NsisUpdater({ provider: 'generic', url: kind.url }) : new NsisUpdater();
  u.logger = { info() {}, debug() {}, error() {}, warn: (m: unknown) => warn(String(m)) };
  u.autoDownload = true;
  u.autoInstallOnAppQuit = true;
  u.disableDifferentialDownload = true;
  u.disableWebInstaller = true;
  u.requestHeaders = { 'x-user-staging-id': STAGING_ID_SENT };
  // No cast: a later electron-updater whose checkForUpdates, install or events changed shape must fail to compile here.
  return u;
}
