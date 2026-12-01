// Which updater MiniDJ uses, if any. No Electron import: whether MiniDJ is packaged, the platform and
// the environment are passed in.

/**
 * `github`: electron-updater on this repository's GitHub Releases. `feed`: electron-updater on a feed
 * at `url` (the runner's local copy of a release). `fake`: the stand-in updater, which records what it
 * would install in `file` (the Linux app tests). `off`: no updater, and nothing about updates is shown.
 */
export type UpdaterKind = { kind: 'off' } | { kind: 'github' } | { kind: 'feed'; url: string } | { kind: 'fake'; file: string };

/**
 * Updates exist only where they can work: in a packaged MiniDJ on Windows. Outside a test run
 * (MINIDJ_TEST not '1') that is `github`, whatever test settings are in the environment. In a test run
 * they exist only when a test asks for them: the stand-in when MINIDJ_FAKE_UPDATER names a file (on
 * any platform, packaged or not; it wins over a feed), else a feed when MINIDJ_UPDATE_URL is given and
 * MiniDJ is packaged on Windows. A test setting that is empty counts as not given.
 */
export function updaterKind(o: { packaged: boolean; platform: NodeJS.Platform; env: NodeJS.ProcessEnv }): UpdaterKind {
  const installedOnWindows = o.packaged && o.platform === 'win32';
  if (o.env.MINIDJ_TEST !== '1') return installedOnWindows ? { kind: 'github' } : { kind: 'off' };
  const file = o.env.MINIDJ_FAKE_UPDATER;
  if (file) return { kind: 'fake', file };
  const url = o.env.MINIDJ_UPDATE_URL;
  if (url && installedOnWindows) return { kind: 'feed', url };
  return { kind: 'off' };
}
