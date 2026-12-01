// Updates from GitHub Releases: the update state, when to check, and what each kind of quit does with
// a downloaded update. No Electron import and no electron-updater import: the updater is loaded by
// `load` at the first check, and driven through `UpdaterLike`.
import { EventEmitter } from 'node:events';

/** The first check comes this long after MiniDJ starts. */
export const FIRST_CHECK_MS = 60_000;
/** After the first check, one every six hours. */
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** A version is shown and logged cut to this many characters. */
export const MAX_VERSION_CHARS = 32;
/** A failure or a warning is logged as its first line, cut to this many characters. */
export const MAX_LOGGED_CHARS = 300;
/** At most this many distinct lines are remembered as already logged; then the memory starts afresh. */
const MAX_REMEMBERED = 50;
/**
 * A check that has not settled this long after it began counts as failed. Under Electron an updater request can hang
 * without failing: electron-updater's own time limit starts on a `socket` event that Electron's requests never emit.
 */
export const CHECK_LIMIT_MS = 5 * 60_000;
/** A download that has told nothing (no progress) for this long counts as failed, for the same reason. */
export const DOWNLOAD_QUIET_LIMIT_MS = 10 * 60_000;

export type UpdateStatus = 'off' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'error';
/** `version` is set only while downloading and ready; `percent` only while downloading, once known. */
export interface UpdateState { status: UpdateStatus; version: string | null; percent: number | null }
export type UpdaterEvent = 'update-available' | 'update-not-available' | 'download-progress' | 'update-downloaded' | 'error';
/** The part of electron-updater's NsisUpdater that MiniDJ uses (the stand-in has the same). */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null>;
  install(isSilent: boolean, isForceRunAfter: boolean): boolean;
  on(event: UpdaterEvent, listener: (arg: unknown) => void): unknown;
}
/**
 * How MiniDJ quits: an ordinary quit (Quit MiniDJ, or any other quit that runs the shutdown steps), one
 * that a second launch with --quit asked for (Setup or the uninstaller), the end of the Windows
 * session, or Restart to update.
 */
export type QuitKind = 'ordinary' | 'second-launch' | 'session-end' | 'restart';
export interface UpdateServiceOptions {
  /** Loads the updater at the first check; null where updates are off. `warn` logs an updater warning once. */
  load: ((warn: (message: string) => void) => Promise<UpdaterLike>) | null;
  /** Writes one line to minidj.log. */
  log: (line: string) => void;
  /** Starts MiniDJ's quit for Restart to update (the shutdown steps, then beforeQuit('restart'), then the app quits); false when MiniDJ is already quitting. */
  requestQuit: () => boolean;
  /** The environment Setup inherits (process.env by default). */
  env?: NodeJS.ProcessEnv;
}

/** Why a quit leaves a downloaded update for later, as the log says it. */
const STAYS_BECAUSE: Record<'second-launch' | 'session-end', string> = {
  'second-launch': 'Setup or the uninstaller asked MiniDJ to quit',
  'session-end': 'Windows is ending the session',
};

/** Removes every `MINIDJ_` variable (whatever its case) from `env`, so that Setup, and the MiniDJ it starts, run as a person's would. */
export function stripTestSettings(env: NodeJS.ProcessEnv): void {
  for (const key of Object.keys(env)) if (/^MINIDJ_/i.test(key)) delete env[key];
}

/** The error's message, or `String(e)` for anything that has none. */
function messageOf(e: unknown): string {
  try {
    const message = typeof e === 'object' && e !== null ? (e as { message?: unknown }).message : undefined;
    return typeof message === 'string' && message !== '' ? message : String(e);
  } catch {
    return 'an error that cannot be put into words';
  }
}

/** The message up to its first line break, cut to MAX_LOGGED_CHARS. */
function firstLine(e: unknown): string {
  return (messageOf(e).split(/[\r\n]/, 1)[0] ?? '').slice(0, MAX_LOGGED_CHARS);
}

/**
 * Whether `e` says that no release is published yet, which counts as up to date. That includes a repository whose
 * releases are all pre-releases, seen from a copy that is not one: GitHub then answers 404 for `releases/latest`, which
 * electron-updater 6.8.11 reports as ERR_UPDATER_LATEST_VERSION_NOT_FOUND wrapped in ERR_UPDATER_INVALID_RELEASE_FEED.
 * Only that 404 counts: the same wrapping carries a network failure on that request, which is a failure.
 */
export function isNothingPublished(e: unknown): boolean {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  if (code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' || code === 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND') return true;
  const message = messageOf(e);
  if (message.includes('No published versions')) return true;
  return code === 'ERR_UPDATER_INVALID_RELEASE_FEED' && /please ensure a production release exists: (?:HttpError: )?404\b/.test(message);
}

/** `timer`, which then never keeps the process alive by itself. */
function unref<T>(timer: T): T {
  (timer as { unref?: () => void }).unref?.();
  return timer;
}

/** The version an updater event carries, cut to MAX_VERSION_CHARS; `fallback` (or `?`) when it carries none. */
function versionOf(arg: unknown, fallback: string | null): string {
  const version = typeof arg === 'object' && arg !== null ? (arg as { version?: unknown }).version : undefined;
  return (typeof version === 'string' && version !== '' ? version : (fallback ?? '?')).slice(0, MAX_VERSION_CHARS);
}

/**
 * The update state, the schedule and the quit rules. The state starts `off` (no `load`: nothing is
 * ever checked, shown or logged) or `idle`. `start()` checks FIRST_CHECK_MS later, then every
 * CHECK_EVERY_MS; `checkNow()` checks at once. No check starts while one runs, while a download runs,
 * once an update is ready, or once MiniDJ is quitting (from `quitBegins()`, as its shutdown steps
 * start). A check that has not settled after CHECK_LIMIT_MS, and a download that has told nothing for
 * DOWNLOAD_QUIET_LIMIT_MS, count as failed, so the menu never stays greyed. A newer version is
 * downloaded at once (electron-updater's `autoDownload`); once it is ready it installs on Restart to
 * update (the shutdown steps, then Setup with the restart switch) or at an ordinary quit, never at a
 * quit that a second launch asked for or at the end of the session. Whether a quit installs is decided
 * by the first `beforeQuit`, which comes when that quit's shutdown steps end (the end of the session
 * comes at once; a second launch's --quit during the steps is passed as that quit's kind): an update
 * that finishes downloading after it waits for a later quit. Failures are logged once per distinct
 * first line; nothing published yet counts as up to date. Nothing here throws into the updater or
 * into the quit. Emits 'state' (an UpdateState, a copy) on every change.
 */
export class UpdateService extends EventEmitter {
  private current: UpdateState;
  private readonly env: NodeJS.ProcessEnv;
  /** Set once a load has succeeded (before MiniDJ's quit was decided); it is then kept for the run. */
  private updater: UpdaterLike | null = null;
  private firstTimer: ReturnType<typeof setTimeout> | null = null;
  private everyTimer: ReturnType<typeof setInterval> | null = null;
  /** A `checkNow()` has not finished yet (its load or its check has not settled, and its time has not run out). */
  private busy = false;
  /** The number of the latest check. One that is no longer the latest (its time ran out) changes nothing when it settles. */
  private checkSerial = 0;
  /** The time limits of the check under way and of the download under way. */
  private checkLimit: ReturnType<typeof setTimeout> | null = null;
  private downloadLimit: ReturnType<typeof setTimeout> | null = null;
  /** Set once MiniDJ began to quit (`quitBegins()` or the first `beforeQuit`): no check starts after it. */
  private quitBegun = false;
  /** Set by the first `beforeQuit`, which decides what happens to a downloaded update. */
  private decided = false;
  /** Restart to update has asked MiniDJ to quit, and it agreed. */
  private restartAsked = false;
  /** The version whose Setup `beforeQuit` let go ahead (started, or to start as MiniDJ quits); null before. */
  private installing: string | null = null;
  /** An ordinary quit let the update install as MiniDJ quits, which the end of the session, or a later --quit, can still undo. */
  private installAtQuit = false;
  private readonly logged = new Set<string>();

  constructor(private readonly o: UpdateServiceOptions) {
    super();
    this.current = { status: o.load ? 'idle' : 'off', version: null, percent: null };
    this.env = o.env ?? process.env;
  }

  get state(): UpdateState {
    return { ...this.current };
  }

  start(): void {
    if (this.current.status === 'off' || this.quitBegun || this.firstTimer !== null || this.everyTimer !== null) return;
    this.firstTimer = setTimeout(() => {
      this.firstTimer = null;
      this.everyTimer = setInterval(() => { void this.checkNow(); }, CHECK_EVERY_MS);
      void this.checkNow();
    }, FIRST_CHECK_MS);
  }

  stop(): void {
    if (this.firstTimer !== null) clearTimeout(this.firstTimer);
    if (this.everyTimer !== null) clearInterval(this.everyTimer);
    this.firstTimer = null;
    this.everyTimer = null;
  }

  /**
   * MiniDJ begins to quit (its shutdown steps start; `beforeQuit` follows once they end): the schedule stops, and no
   * check starts from now on, from the schedule or from the menu. A check or download under way goes on, no longer
   * timed: an update it downloads before the steps end installs at that quit, if it is an ordinary one (R-u18).
   */
  quitBegins(): void {
    this.quitBegun = true;
    this.stop();
    this.clearCheckLimit();
    this.clearDownloadLimit();
  }

  /** Checks now, unless a check may not start (see the class comment). Never rejects. */
  async checkNow(): Promise<void> {
    const from = this.current.status;
    const load = this.o.load;
    if ((from !== 'idle' && from !== 'current' && from !== 'error') || !load || this.busy || this.quitBegun || this.restartAsked) return;
    // Before the first await, so that a second call made at once is skipped.
    this.busy = true;
    const check = ++this.checkSerial;
    this.setState({ status: 'checking', version: null, percent: null });
    this.armCheckLimit(check);
    try {
      let u = this.updater;
      if (!u) {
        const loaded = await load(this.warn);
        // This check's time ran out while the updater loaded: it is not kept, and the next check loads again.
        if (check !== this.checkSerial) return;
        if (this.decided) {
          // MiniDJ's quit was decided (its steps ended) while the updater loaded, without it: it is not kept, and no
          // check starts. A check under way while the steps run goes on, as one past its load does.
          this.setState({ status: from, version: null, percent: null });
          return;
        }
        this.adopt(loaded);
        u = loaded;
      }
      const result = await u.checkForUpdates();
      // A download that fails later rejects this with nobody waiting on it; the failure itself comes as an 'error' event.
      const download = result?.downloadPromise;
      if (download) void Promise.resolve(download).catch(() => {});
      // An updater that turned out inactive, or a provider that resolved nothing, told nothing: the menu must not stay on "checking".
      if (check === this.checkSerial && this.current.status === 'checking') this.fail(new Error('the check ended without an answer'));
    } catch (e) {
      // A refused check (its 'error' event, if any, came first and settled the state) or an updater that could not be loaded; the next check loads again.
      if (check === this.checkSerial && this.current.status === 'checking') this.fail(e);
    } finally {
      if (check === this.checkSerial) {
        this.busy = false;
        this.clearCheckLimit();
      }
    }
  }

  /** Restart to update: asks MiniDJ to quit, once, while an update is ready; Setup starts in `beforeQuit('restart')`. */
  restartToUpdate(): void {
    const version = this.current.version;
    if (this.current.status !== 'ready' || version === null || this.restartAsked || this.quitBegun) return;
    this.restartAsked = true;
    let agreed = false;
    try {
      agreed = this.o.requestQuit();
    } catch (e) {
      console.warn('Update: could not ask MiniDJ to quit for Restart to update', e);
    }
    // MiniDJ is already quitting: nothing more, and a later call may try again.
    if (!agreed) { this.restartAsked = false; return; }
    this.o.log(`Update: installing ${version} now (Restart to update)`);
  }

  /**
   * Called as MiniDJ quits: when a quit's shutdown steps have ended (or at once, for the end of the
   * session). The first call decides what happens to a downloaded update; a later one changes
   * nothing, except that the end of the session, or a second launch's --quit, still turns installing
   * at quit off. (MiniDJ passes a --quit only until the app's `quit` event, when an update that
   * installs at quit has its Setup started.) Never throws.
   */
  beforeQuit(kind: QuitKind): void {
    try {
      const first = !this.decided;
      this.decided = true;
      this.quitBegins();
      const u = this.updater;
      if (!u) return;
      if (!first) {
        if (kind === 'session-end' || kind === 'second-launch') this.laterQuitKeepsIt(u, kind);
        return;
      }
      const version = this.current.status === 'ready' ? this.current.version : null;
      if (kind === 'restart' && version !== null) {
        stripTestSettings(this.env);
        // Set before the call: an updater may report a Setup it cannot start as an 'error' event during it.
        this.installing = version;
        let started = false;
        try {
          started = u.install(true, true);
        } catch {
          // Said below, as for a refusal.
        }
        if (!started) {
          this.installing = null;
          this.logOnce(`Update: could not start Setup for ${version}`);
          u.autoInstallOnAppQuit = false;
        }
      } else if (kind === 'ordinary' && version !== null) {
        this.o.log(`Update: ${version} installs as MiniDJ quits`);
        stripTestSettings(this.env);
        // electron-updater installs at the app's quit while this is on.
        u.autoInstallOnAppQuit = true;
        this.installing = version;
        this.installAtQuit = true;
      } else {
        u.autoInstallOnAppQuit = false;
        if (version !== null && (kind === 'second-launch' || kind === 'session-end')) this.o.log(`Update: ${version} stays downloaded: ${STAYS_BECAUSE[kind]}`);
      }
    } catch (e) {
      console.warn('Update: could not act on the quit', e);
    }
  }

  /**
   * The end of the session, or a second launch's --quit, after another quit's steps ended: never install at this quit
   * (Windows could cut the install short; Setup or the uninstaller would race MiniDJ's own Setup); say so if that quit
   * was to install it.
   */
  private laterQuitKeepsIt(u: UpdaterLike, kind: 'second-launch' | 'session-end'): void {
    u.autoInstallOnAppQuit = false;
    if (!this.installAtQuit) return;
    const version = this.installing;
    this.installAtQuit = false;
    this.installing = null;
    this.o.log(`Update: ${version} stays downloaded: ${STAYS_BECAUSE[kind]}`);
  }

  /** Counts the check numbered `check` as failed if it has not settled CHECK_LIMIT_MS after it began. */
  private armCheckLimit(check: number): void {
    this.clearCheckLimit();
    this.checkLimit = unref(setTimeout(() => {
      this.checkLimit = null;
      if (check !== this.checkSerial || this.quitBegun) return;
      // The check is no longer the latest, so it changes nothing when it settles at last; the next one may start.
      this.checkSerial++;
      this.busy = false;
      if (this.current.status === 'checking') this.safely(() => this.fail(new Error(`the check got no answer within ${CHECK_LIMIT_MS / 60_000} minutes`)));
    }, CHECK_LIMIT_MS));
  }

  private clearCheckLimit(): void {
    if (this.checkLimit !== null) clearTimeout(this.checkLimit);
    this.checkLimit = null;
  }

  /** Counts the download as failed if it tells nothing for DOWNLOAD_QUIET_LIMIT_MS from now. */
  private armDownloadLimit(): void {
    this.clearDownloadLimit();
    if (this.quitBegun) return;
    this.downloadLimit = unref(setTimeout(() => {
      this.downloadLimit = null;
      if (this.quitBegun || this.current.status !== 'downloading') return;
      this.safely(() => this.fail(new Error(`the download made no progress for ${DOWNLOAD_QUIET_LIMIT_MS / 60_000} minutes`)));
    }, DOWNLOAD_QUIET_LIMIT_MS));
  }

  private clearDownloadLimit(): void {
    if (this.downloadLimit !== null) clearTimeout(this.downloadLimit);
    this.downloadLimit = null;
  }

  /** Logs an updater warning, once per distinct first line. */
  private readonly warn = (message: string): void => {
    try {
      this.logOnce(`Update: the updater warned: ${firstLine(message)}`);
    } catch (e) {
      console.warn('Update: could not log an updater warning', e);
    }
  };

  /** Takes a freshly loaded updater into use: downloads at once, installs at quit, and is listened to. */
  private adopt(u: UpdaterLike): void {
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.on('update-available', (a) => this.safely(() => this.onAvailable(a)));
    u.on('update-not-available', () => this.safely(() => this.onNotAvailable()));
    u.on('download-progress', (a) => this.safely(() => this.onProgress(a)));
    u.on('update-downloaded', (a) => this.safely(() => this.onDownloaded(a)));
    u.on('error', (e) => this.safely(() => this.fail(e)));
    this.updater = u;
  }

  private onAvailable(arg: unknown): void {
    const version = versionOf(arg, null);
    this.o.log(`Update: found ${version}; downloading it`);
    this.setState({ status: 'downloading', version, percent: null });
    this.armDownloadLimit();
  }

  private onNotAvailable(): void {
    if (this.current.status === 'checking') this.setState({ status: 'current', version: null, percent: null });
  }

  private onProgress(arg: unknown): void {
    if (this.current.status !== 'downloading') return;
    // Any word from the download, even one that changes nothing shown, shows that it is not stuck.
    this.armDownloadLimit();
    const percent = typeof arg === 'object' && arg !== null ? (arg as { percent?: unknown }).percent : undefined;
    if (typeof percent !== 'number' || !Number.isFinite(percent)) return;
    this.setState({ ...this.current, percent: Math.min(100, Math.max(0, Math.floor(percent))) });
  }

  private onDownloaded(arg: unknown): void {
    const version = versionOf(arg, this.current.version);
    this.o.log(`Update: ${version} is downloaded; it installs when MiniDJ restarts or quits`);
    this.setState({ status: 'ready', version, percent: null });
  }

  /**
   * An 'error' event, or a check that failed. Once `beforeQuit` let Setup go ahead, it is Setup that
   * could not start (electron-updater starts it without waiting, so that failure comes later as an
   * event). While an update is ready, it is only logged. Otherwise nothing published yet is up to
   * date, and anything else shows as `error` until the next check.
   */
  private fail(e: unknown): void {
    if (this.installing !== null) {
      this.logOnce(`Update: could not start Setup for ${this.installing}`);
    } else if (this.current.status === 'ready') {
      this.logOnce(`Update: the check or download failed: ${firstLine(e)}`);
    } else if (isNothingPublished(e)) {
      this.logOnce('Update: no release is published yet');
      this.setState({ status: 'current', version: null, percent: null });
    } else {
      this.logOnce(`Update: the check or download failed: ${firstLine(e)}`);
      this.setState({ status: 'error', version: null, percent: null });
    }
  }

  private logOnce(line: string): void {
    if (this.logged.has(line)) return;
    if (this.logged.size >= MAX_REMEMBERED) this.logged.clear();
    this.logged.add(line);
    this.o.log(line);
  }

  private setState(next: UpdateState): void {
    // A download's time limit ends with the download.
    if (next.status !== 'downloading') this.clearDownloadLimit();
    const c = this.current;
    if (c.status === next.status && c.version === next.version && c.percent === next.percent) return;
    this.current = next;
    try {
      this.emit('state', { ...next });
    } catch (e) {
      console.warn('Update: a listener to the update state failed', e);
    }
  }

  /** Runs an updater event's handler; a mistake in it must never reach the updater. */
  private safely(handle: () => void): void {
    try {
      handle();
    } catch (e) {
      console.warn('Update: could not handle an updater event', e);
    }
  }
}
