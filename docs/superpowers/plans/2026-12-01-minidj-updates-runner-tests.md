# MiniDJ Updates from GitHub Releases and the Full Windows Runner Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 8: an installed MiniDJ finds a newer version on the repository's GitHub Releases, downloads it in the background and installs it when its user chooses Restart to update or at the next ordinary quit, never leaving Spotify silent; the Windows runner proves an update, a frozen MiniDJ, and quit, kill and freeze each giving the music back within five seconds, also for an app started after MiniDJ has gone; then Build 1 is handed over.

**Architecture:** An `UpdateService` in the main process (plain TypeScript, no Electron import) holds the update state, the schedule and the quit rules, and drives an `UpdaterLike`: electron-updater's `NsisUpdater`, loaded by a dynamic import only in a packaged MiniDJ on Windows or in a test run with a feed, or, in the Linux app tests, a stand-in that records what it would install. The tray and the HUD's menu show one item that follows the state; installing is MiniDJ's ordinary shutdown followed by Setup, run silently. The runner builds a second installer of the same commit with the next version, serves it from `127.0.0.1` and updates the installed copy; a helper test command freezes MiniDJ; a late heartbeat makes MiniDJ look after its guard at once.

**Tech Stack:** Electron 45.5.0, electron-builder 26.18.0 (NSIS), electron-vite 6.0.0, TypeScript 7.0.2, Vitest 5.1.2, Playwright 1.63.0, the Rust helper (`windows` 0.61); new: `electron-updater` 6.8.11.

**Spec:** `docs/superpowers/specs/2026-12-01-minidj-updates-runner-tests-design.md` (binding: rulings R-u1 to R-u15, its builder check in section 9), on top of `docs/superpowers/specs/2026-11-27-minidj-design.md` sections 8, 9, 11 (step 8) and 13. This plan replaces the draft `docs/superpowers/plans/2026-11-30-minidj-updates-runner-tests.md`, whose rulings R8.1 to R8.3 hold. Earlier plans whose amendments hold: `2026-11-27-minidj-core.md`, `2026-11-27-minidj-windows.md`, `2026-11-30-minidj-preview-follow-ups.md` and `2026-11-30-minidj-controls-and-look.md` (among them `tests/support/taskkill.ts`, MiniDJ's own output checked on the runner by its level, settings version 2, and the workflow's step time limits and "Check which tests ran" lists, which every runner test added here keeps right).

## How to read this plan

- **Waves.** Tasks are numbered *wave.task*. The tasks of one wave touch disjoint files and can be built at the same time by different implementers; a wave starts once every task of the waves before it is merged. Each task's **Interfaces** block says what it uses from earlier tasks and what later tasks rely on.
- **Waves 1 and 2 can start now.** They create new files, or change files that neither the streaming step nor the loops/effects step touches.
- **Waves 3 to 6 start only after the streaming step and the loops/effects step are merged** into the branch this step is built on. They change files those steps change (`package.json`, `package-lock.json`, `electron-builder.yml`, `src/main/bus.ts`, `src/main/tray.ts`, `src/main/windows/hudWindow.ts`, `src/main/index.ts`, `src/main/testBridge.ts` and their unit tests, `tests/app/windows-e2e.spec.ts`, `.github/workflows/windows.yml`), or depend on tasks that do. Read the merged version of each shared file first. Every edit here is additive; where an edit names a count, a time limit or a list, it says what to add to whatever the merged file holds, and gives today's value as the example.
- **Task 1.3 (the freeze tool)** changes `native/helper/src/{cli.rs,main.rs,testhooks.rs,win/mod.rs}`. The streaming design touches the helper only in its fallback (R-s7: a job object in the helper if the runner shows `cloudflared` outliving MiniDJ). If that fallback was built and merged first, rebase onto it: the two additions sit side by side in the same match arms.
- Run commands from the repository root. Every task ends with `npm run typecheck && npm test` green (and `cd native/helper && cargo test` for the helper), plus the app or runner tests it names. App tests on Linux run as `npm run build && xvfb-run -a npx playwright test <files>`.
- Commit after every task, ending the message with the executing session's attribution lines. Never a model name in code, comments, docs or test names.

## Global Constraints

- Owner rules: no public GitHub release and no pull request unless the owner asks; installers stay workflow artifacts (the update artifacts are never published); the repository is public (never commit VB-CABLE, `cloudflared` or `.superpowers/`).
- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy; an update is one more way of closing MiniDJ.
- Test hooks only in test mode (`MINIDJ_TEST=1`), in the app and in the helper. App tests through `tests/support/launch.ts`, with at least about 2 s of timing margin and the app closed in `finally`.
- Documents for the owner in plain words; runner results in `docs/windows-proofs.md` with run numbers.
- Everything in `src/` runs and passes on Linux with the helper absent or faked; nothing imports a Windows-only module at load time; nothing of electron-updater loads on Linux or in an unpackaged run.
- `electron-updater` **6.8.11**, pinned exactly in `dependencies` (it ships `builder-util-runtime` 9.7.0, as electron-builder 26.18.0 does). `electron-builder.yml`: `publish: { provider: github, owner: chmone, repo: MiniDJ }`; builds still run with `--publish never`.
- Updates exist only in a packaged MiniDJ on Windows. In a test run they exist only when `MINIDJ_UPDATE_URL` (a feed, `http://127.0.0.1:<port>/`, generic provider) or `MINIDJ_FAKE_UPDATER` (a file; the stand-in) is set. Everywhere else the state is `off` and nothing is shown.
- Updater settings: `autoDownload` true, `autoInstallOnAppQuit` true (turned off for the quits below), `disableDifferentialDownload` true, `disableWebInstaller` true, `allowPrerelease` as electron-updater sets it, no channel, no downgrade, `requestHeaders` `{ 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' }` (R-u17). Its logger: info, debug and error lines dropped; warnings logged once each.
- Schedule: the first check 60 s after MiniDJ starts, then every 6 hours, plus **Check for updates**. No check while one runs, while a download runs, once an update is ready, or once MiniDJ is quitting. Whole downloads only, trusted by the SHA-512 in the `latest.yml` beside them; no publisher check.
- The menu item, the same in the tray and the HUD's right-click menu, just before **Quit MiniDJ** with a separator before it; `{v}` is at most 32 characters, `{p}` a whole percentage left out until known:

  | State | Item | Clicking it |
  | --- | --- | --- |
  | off | no item | |
  | idle | `Check for updates` | checks now |
  | checking | `Checking for updates…` (greyed) | |
  | current | `No update available · check again` | checks now |
  | downloading | `Downloading update {v}…` or `Downloading update {v}… {p}%` (greyed) | |
  | ready | `Restart to update to {v}` | Restart to update |
  | error | `Update check failed · try again` | checks now |

- While an update is ready the tray tooltip ends with ` · update ready`; every tooltip stays under 128 characters. Nothing is drawn in the HUD panel, no message boxes, no notifications; the update state stays out of `AppState` (R-u15).
- An update installs only on **Restart to update** (the shutdown steps, then Setup with `--updated /S --force-run`, then MiniDJ quits) or at an ordinary quit (the shutdown steps, then Setup with `--updated /S`, no restart). Never at a quit asked for by a second launch with `--quit`, never at the end of a Windows session, never at a non-zero exit. The shutdown steps keep their 3 s limit; Setup is started after it all the same.
- Before Setup starts, MiniDJ removes every `MINIDJ_` variable from its own environment (which Setup inherits).
- An update never installs VB-CABLE: during a Setup started with `--updated`, a missing cable is taken as the user's no.
- The log lines, exactly (each distinct failure once per run, its first line cut to 300 characters):
  `Update: found {v}; downloading it` · `Update: {v} is downloaded; it installs when MiniDJ restarts or quits` · `Update: installing {v} now (Restart to update)` · `Update: {v} installs as MiniDJ quits` · `Update: {v} stays downloaded: Setup or the uninstaller asked MiniDJ to quit` · `Update: {v} stays downloaded: Windows is ending the session` · `Update: no release is published yet` · `Update: the check or download failed: {first line}` · `Update: could not start Setup for {v}` · `Update: the updater warned: {first line}` (R-u22).
- "Nothing published" (`ERR_UPDATER_NO_PUBLISHED_VERSIONS`, `ERR_UPDATER_LATEST_VERSION_NOT_FOUND`, or a message containing `No published versions`) counts as up to date.
- `minidj-helper test freeze --exe <name> --ms <ms>`: refused unless `MINIDJ_TEST=1` (exit 1, `{"error":"test freeze runs only in a test run (MINIDJ_TEST=1)"}`); `--ms` a whole number from 100 to 120000; prints `{"frozen":[<pids>],"threads":<n>,"atMs":<ms since 1970>}` once every thread is suspended and `{"resumed":[<pids>],"threads":<n>,"atMs":<ms since 1970>,"ms":<ms>}` at the end; none found: exit 1, `{"error":"no running process named <name>"}`.
- A heartbeat that runs more than `GUARD_TIMEOUT_MS` (3000 ms) after the one before looks after the guard at once (R-u12).
- The runner's next version: drop any pre-release part of `package.json`'s version, raise the patch by one, add `-e2e` (`0.1.0` → `0.1.1-e2e`; `0.2.0` → `0.2.1-e2e`). The tests read it from the first `version:` line of the next build's `latest.yml`.
- The runner test titles, which the workflow's lists repeat exactly:
  - `MiniDJ quit: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone`
  - `MiniDJ killed: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone`
  - `MiniDJ frozen: a routed app is back on the speakers within five seconds, and so is one started while it is frozen; MiniDJ takes the music back when it thaws`
  - `update from a local feed: Restart to update installs the next version and starts it again`
  - `update from a local feed: a downloaded update installs when MiniDJ quits`
- Build 1 is version `0.2.0` (R-u13).

## Review Focus

1. **A `--quit` from Setup or the uninstaller, or an ordinary quit, arriving while an update is still downloading, which then finishes during the 3 s of shutdown steps.** Expected (as the controller ruled on R-u18, and the fix wave amended): at a `--quit` nothing installs at that quit (and Setup run by hand never races a second Setup); at an ordinary quit the update installs at that quit, since whether a quit installs is decided when its steps end; an update that finishes after the steps installs at a later ordinary quit or restart; and a `--quit` that comes while another quit's steps run decides that quit as a `--quit`. Pinned in Task 1.1 (`an update that finishes downloading after a quit's shutdown steps ended does not install at that quit`) and in `tests/app/updates.spec.ts` (`an update that finishes downloading while an ordinary quit gives the music back installs at that quit`, and the two `a --quit that comes while … gives the music back keeps the update from installing at that quit`).
2. **A download that fails after its check has settled** (electron-updater's `downloadPromise` rejects with nobody waiting on it). Expected: no unhandled rejection and no crash; the menu offers to try again. Pinned in Task 1.1 (`a download that fails after its check has settled is caught`).
3. **A check that ends without any answer** (an updater that turned out inactive, or a provider that resolves nothing). Expected: the menu does not stay greyed on "Checking for updates…" for the rest of the run. Pinned in Task 1.1 (`a check that ends without any answer does not stay on checking`).
4. **A real sleep of the PC with the guard alive.** The first heartbeat after the wake is late, so it looks after the guard. Expected: nothing changes: no new guard, no let-go, no "no guard" moment. Pinned in Task 1.2 (`after a sleep the late beat finds the guard alive and changes nothing`).
5. **Restart to update clicked twice, or Quit chosen while Restart to update's shutdown steps run.** Expected: one quit, one Setup, started once. Pinned in Task 1.1 (the Restart to update test calls it twice) and Task 4.1 (its Restart to update app test sends Restart to update twice and then Quit, and requires exactly one install, with the restart switch).

## Rulings made while planning

The design's rulings R-u1 to R-u15 hold. These are added; each says what it costs if it is wrong.

- **R-u16 The managed legs put the main build back after the update step.** The design runs the update step before the upgrade and the uninstall with MiniDJ running, and wants both of those to start with an update downloaded. After the update step, though, the installed MiniDJ is the next version, for which the feed holds nothing newer, so neither could ever have an update ready. A step "Put the main build back after the update" runs the main build's Setup silently in the managed legs (the declined leg's own upgrade step does the same already). *Cost if wrong:* about half a minute and one more silent Setup per managed leg.
- **R-u17 Every copy sends the same fixed staging id.** electron-updater 6.8.11 makes a random id for each install (`.updaterId` in the data folder) and sends it as `x-user-staging-id` with every request: an identifier, against the design's "nothing that names the user or the PC". MiniDJ sets the updater's public `requestHeaders` so that the header always carries `00000000-0000-0000-0000-000000000000`, and the runner's feed checks that no other value arrives. *Cost if wrong:* staged roll-outs, which MiniDJ does not use, could not tell copies apart; the random file is still written locally, never sent.
- **R-u18 Whether an update installs at a quit is decided when that quit's shutdown steps end, by the first quit that reaches that point.** An update that finishes downloading during a quit installs at a later quit; the end of a Windows session always turns installing at quit off, even after another quit began. *Cost if wrong:* such an update installs one quit later. (As ruled by the controller: an update whose download ends during an ordinary quit's steps installs at that quit. Amended by the fix wave: a second launch's `--quit` that comes before the steps end decides the quit as a `--quit`, and one after them still turns installing at quit off until the app's quit event; see the last section.)
- **R-u19 A check that settles with no answer, and an updater that cannot be loaded, count as failures** (state `error`, logged once), so the menu never stays greyed. The next check loads again. *Cost if wrong:* none worth naming.
- **R-u20 "No MiniDJ was started" after an update at quit is read from MiniDJ's log.** Every MiniDJ that starts writes its start line there; Setup's own `MiniDJ.exe --quit` launch (made if MiniDJ is still on its way out) writes nothing and ends at once, so a process count could see it for a moment. The test also requires that no `MiniDJ.exe` runs 5 s after the install. *Cost if wrong:* a MiniDJ that started and died before writing its first line would go unseen; nothing would be running then either.
- **R-u21 The fail-open schedule:** P stops 6 s after MiniDJ went (8 s after the freeze began) and L starts 0.5 s later; the recordings run 18 s (amended: L starts 1 s after P's process has ended, and the fix wave starts the recordings 3 s ahead and runs them 19.5 s); each measurement first shows Scream silent where it begins (every window below -70 dB before MiniDJ went, and between P's stop and L's start), so that it could have failed. *Cost if wrong:* another schedule would mean changing three numbers.
- **R-u22 Updater warnings are logged as `Update: the updater warned: {first line}`,** each distinct one once per run. *Cost if wrong:* a reworded log line.

## File structure and waves

```
Wave 1 (now)  1.1  src/main/update/{updateService,updateMenu}.ts (+ tests)          the update state, schedule, quit rules; the menu item
              1.2  src/main/helper/guardClient.ts (+ test)                              a late beat looks after the guard (R-u12)
              1.3  native/helper/src/{cli,main,testhooks}.rs, win/{mod,freeze}.rs       test freeze
              1.4  tests/support/{gaps,feedServer}.ts (+ tests)                         first heard, loudest, a local feed
              1.5  installer/minidj.nsh                                                 an update never installs VB-CABLE
Wave 2 (now)  2.1  src/main/update/{updaterKind,fakeUpdater}.ts (+ tests)               which updater, and the stand-in
--- after the streaming step and the loops/effects step are merged ---
Wave 3        3.1  package.json, package-lock.json, electron-builder.yml,
                   src/main/update/loadUpdater.ts (+ test)                              electron-updater and update metadata
              3.2  src/main/{bus,tray}.ts, src/main/windows/hudWindow.ts (+ tests)      the commands, the tray, the HUD's menu
              3.3  tests/app/windows-e2e.spec.ts, .github/workflows/windows.yml         quit, kill and freeze on the runner
Wave 4        4.1  src/main/{index,testBridge}.ts, tests/app/updates.spec.ts            updates wired into MiniDJ; Linux app tests
Wave 5        5.1  tests/app/windows-e2e.spec.ts, .github/workflows/windows.yml         updates on the runner
Wave 6        6.1  package.json (0.2.0), README.md, docs/preview-checklist.md,
                   docs/windows-proofs.md, the plans                                    the controller's hand-over
```

---

## Wave 1 (can start now)

### Task 1.1: The update service and its menu item

The heart of the step, with no Electron and no electron-updater: it is driven through `UpdaterLike`, which electron-updater's `NsisUpdater` (Task 3.1) and the stand-in (Task 2.1) both provide.

**Files:**
- Create: `src/main/update/updateService.ts`, `src/main/update/updateMenu.ts`
- Test: `tests/unit/main/updateService.test.ts`, `tests/unit/main/updateMenu.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces (`src/main/update/updateService.ts`, no Electron import):

```ts
export const FIRST_CHECK_MS = 60_000;
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
export const MAX_VERSION_CHARS = 32;
export const MAX_LOGGED_CHARS = 300;
export type UpdateStatus = 'off' | 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'error';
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
export class UpdateService extends EventEmitter {   // emits 'state' (UpdateState, a copy) on every change
  constructor(o: UpdateServiceOptions);
  get state(): UpdateState;                         // a copy
  start(): void;
  stop(): void;
  checkNow(): Promise<void>;
  restartToUpdate(): void;
  beforeQuit(kind: QuitKind): void;                 // never throws
}
export function stripTestSettings(env: NodeJS.ProcessEnv): void;
export function isNothingPublished(e: unknown): boolean;
```

- Produces (`src/main/update/updateMenu.ts`):

```ts
export type UpdateCommand = { cmd: 'checkForUpdates' } | { cmd: 'restartToUpdate' };
export interface UpdateMenuItem { label: string; enabled: boolean; command: UpdateCommand | null }
/** What the tray and the HUD's menu need of the update service. */
export interface UpdateSource { readonly state: UpdateState; on(event: 'state', listener: (s: UpdateState) => void): unknown }
export const UPDATE_READY_TIP = ' · update ready';
export function updateMenuItem(s: UpdateState): UpdateMenuItem | null;
/** A copy of `items` with `item` just before the first item labelled 'Quit MiniDJ' (at the end if there is none), with `separator` before it unless the item before it already is one (`type === 'separator'`). */
export function insertBeforeQuit<T extends { label?: string; type?: string }>(items: readonly T[], item: T, separator: T): T[];
```

The service's rules (the tests pin each):
- The state starts `off` (`load` null) or `idle`; version and percent are null except while `downloading` (version, percent once known) and `ready` (version). `'state'` is emitted only when something changed.
- `start()`: nothing when `off` or started already; else one check after `FIRST_CHECK_MS`, then one every `CHECK_EVERY_MS` from then on. `stop()` clears both timers.
- `checkNow()` resolves at once when the state is `off`, `checking`, `downloading` or `ready`, or once `beforeQuit` or `restartToUpdate` has been called. Otherwise: state `checking`, set before its first `await` (so a second call made at once is skipped); on the first check (or after a failed load) `load(warn)`, then `autoDownload = true`, `autoInstallOnAppQuit = true` and the listeners, once; then `checkForUpdates()`. When its promise fulfils, a `downloadPromise` in the result gets a `catch` that does nothing (failures come as `'error'` events), and a state still `checking` becomes a failure: `the check ended without an answer`. A rejection, or a failed load, while still `checking` is a failure with its own error.
- `'update-available'`: `downloading`, its version cut to 32 characters, percent null; logs `found`. `'download-progress'`: while `downloading`, percent = `Math.floor(percent)` kept within 0 to 100. `'update-downloaded'`: `ready`, logs `is downloaded`. `'update-not-available'`: a `checking` state becomes `current`.
- `'error'` and every failure: once `beforeQuit` has let an install go ahead (`'restart'` with `install()` returning true, or `'ordinary'` with an update ready), an `'error'` event logs `Update: could not start Setup for {v}` once: electron-updater 6.8.11 starts Setup without waiting, so `install()` returns true even when Setup then fails to start, and that failure arrives later as an `'error'` event. Otherwise, while `ready`, logged once and nothing else. Otherwise a nothing-published error makes the state `current` and logs `Update: no release is published yet` once; any other makes it `error` and logs `Update: the check or download failed: {first line}` once. The first line is the error's message (or `String(e)`) up to its first line break, cut to 300 characters. At most 50 distinct lines are remembered; then the memory starts afresh.
- `warn(message)` logs `Update: the updater warned: {first line}` once per distinct text.
- `restartToUpdate()`: nothing unless the state is `ready` and it was not asked before; then `requestQuit()`. When that returns false, nothing more (and a later call may try again); when true, logs `installing … now (Restart to update)`.
- `beforeQuit(kind)` marks MiniDJ as quitting (no check starts after it, loaded or not) and acts at the first call only; a later `'session-end'` still sets `autoInstallOnAppQuit = false`. Nothing more when the updater was never loaded. `'restart'` with an update ready: `stripTestSettings(env)`, then `install(true, true)`; false or an exception logs `could not start Setup for {v}` and sets `autoInstallOnAppQuit = false`. `'ordinary'` with an update ready: logs `{v} installs as MiniDJ quits`, `stripTestSettings(env)`, `autoInstallOnAppQuit = true` (electron-updater installs at the app's `quit`). `'ordinary'` without one: `autoInstallOnAppQuit = false`. `'second-launch'` and `'session-end'`: `autoInstallOnAppQuit = false`, and with an update ready the matching `stays downloaded` line.
- `stripTestSettings` deletes every key matching `/^MINIDJ_/i`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/main/updateService.test.ts`:

```ts
import { EventEmitter } from 'node:events';
import { afterEach, expect, test, vi } from 'vitest';
import { CHECK_EVERY_MS, FIRST_CHECK_MS, MAX_VERSION_CHARS, UpdateService, stripTestSettings, type UpdateState, type UpdaterLike } from '../../../src/main/update/updateService';

/** An updater whose check does what `onCheck` says before its promise settles with `result`. */
class Fake extends EventEmitter implements UpdaterLike {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  checks = 0;
  installs: [boolean, boolean][] = [];
  installResult = true;
  onCheck: (u: Fake) => void = () => {};
  result: Promise<{ downloadPromise?: Promise<unknown> | null } | null> = Promise.resolve({ downloadPromise: null });
  checkForUpdates() { this.checks++; this.onCheck(this); return this.result; }
  install(silent: boolean, forceRun: boolean) { this.installs.push([silent, forceRun]); return this.installResult; }
}
const found = (u: Fake, version = '0.2.1') => u.emit('update-available', { version });
const progress = (u: Fake, percent: number) => u.emit('download-progress', { percent });
const downloaded = (u: Fake, version = '0.2.1') => u.emit('update-downloaded', { version });
const nothingNewer = (u: Fake) => u.emit('update-not-available', { version: '0.1.0' });
const failed = (u: Fake, message: string, code?: string) => u.emit('error', Object.assign(new Error(message), code ? { code } : {}));
const readyOnCheck = (u: Fake) => { found(u); downloaded(u); };

function rig(o: { quitOk?: boolean } = {}) {
  const u = new Fake(); const log: string[] = []; const states: UpdateState[] = []; let quits = 0;
  const env: NodeJS.ProcessEnv = { MINIDJ_TEST: '1', minidj_user_data: '/x', PATH: '/bin' };
  const s = new UpdateService({ load: async () => u, log: (l) => log.push(l), requestQuit: () => { quits++; return o.quitOk ?? true; }, env });
  s.on('state', (st: UpdateState) => states.push(st));
  return { u, s, log, states, env, quits: () => quits };
}
afterEach(() => { vi.useRealTimers(); });

test('without an updater, updates are off: no check, no restart, nothing logged', async () => {
  vi.useFakeTimers(); const log: string[] = []; let quits = 0;
  const s = new UpdateService({ load: null, log: (l) => log.push(l), requestQuit: () => { quits++; return true; } });
  expect(s.state).toEqual({ status: 'off', version: null, percent: null });
  s.start(); await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + CHECK_EVERY_MS); await s.checkNow(); s.restartToUpdate(); s.beforeQuit('ordinary');
  expect(s.state.status).toBe('off'); expect(quits).toBe(0); expect(log).toEqual([]);
});

test('the first check comes 60 s after the start, then one every 6 hours', async () => {
  vi.useFakeTimers(); const r = rig(); r.u.onCheck = nothingNewer;
  expect([FIRST_CHECK_MS, CHECK_EVERY_MS, MAX_VERSION_CHARS]).toEqual([60000, 21600000, 32]);
  expect(r.s.state.status).toBe('idle');
  r.s.start(); r.s.start();
  await vi.advanceTimersByTimeAsync(59999); expect(r.u.checks).toBe(0);
  await vi.advanceTimersByTimeAsync(1); expect(r.u.checks).toBe(1); expect(r.s.state.status).toBe('current');
  await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1); expect(r.u.checks).toBe(1);
  await vi.advanceTimersByTimeAsync(1); expect(r.u.checks).toBe(2);
  await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS); expect(r.u.checks).toBe(3);
  r.s.stop(); await vi.advanceTimersByTimeAsync(2 * CHECK_EVERY_MS); expect(r.u.checks).toBe(3);
});

test('a newer version is downloaded at once and becomes ready, each step logged', async () => {
  const r = rig(); r.u.onCheck = (u) => { found(u); progress(u, 37.8); progress(u, 37.9); progress(u, 140); downloaded(u); };
  await r.s.checkNow();
  expect([r.u.autoDownload, r.u.autoInstallOnAppQuit]).toEqual([true, true]);
  expect(r.states).toEqual([
    { status: 'checking', version: null, percent: null },
    { status: 'downloading', version: '0.2.1', percent: null },
    { status: 'downloading', version: '0.2.1', percent: 37 },
    { status: 'downloading', version: '0.2.1', percent: 100 },
    { status: 'ready', version: '0.2.1', percent: null },
  ]);
  expect(r.log).toEqual(['Update: found 0.2.1; downloading it', 'Update: 0.2.1 is downloaded; it installs when MiniDJ restarts or quits']);
});

test('nothing newer, and nothing published yet, both count as up to date; the latter is logged once', async () => {
  const r = rig(); r.u.onCheck = nothingNewer; await r.s.checkNow();
  expect(r.s.state).toEqual({ status: 'current', version: null, percent: null }); expect(r.log).toEqual([]);
  for (const [message, code] of [
    ['No published versions on GitHub', 'ERR_UPDATER_NO_PUBLISHED_VERSIONS'],
    ['No published versions on GitHub', 'ERR_XML_MISSED_ELEMENT'],
    ['Unable to find latest version on GitHub (https://github.com/chmone/MiniDJ/releases/latest), please ensure a production release exists', 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND'],
  ] as const) {
    r.u.onCheck = (u) => failed(u, message, code); await r.s.checkNow();
    expect(r.s.state.status).toBe('current');
  }
  expect(r.log).toEqual(['Update: no release is published yet']);
});

test('any other failure shows as error until the next check, logged once per distinct first line, cut to 300 characters', async () => {
  const r = rig(); r.u.onCheck = (u) => failed(u, 'net::ERR_INTERNET_DISCONNECTED\n    at ElectronHttpExecutor'); await r.s.checkNow();
  expect(r.s.state).toEqual({ status: 'error', version: null, percent: null });
  await r.s.checkNow();
  r.u.onCheck = (u) => failed(u, `sha512 checksum mismatch ${'x'.repeat(400)}`); await r.s.checkNow();
  r.u.onCheck = nothingNewer; await r.s.checkNow();
  expect(r.s.state.status).toBe('current');
  expect(r.log).toEqual(['Update: the check or download failed: net::ERR_INTERNET_DISCONNECTED', `Update: the check or download failed: sha512 checksum mismatch ${'x'.repeat(275)}`]);
});

test('no check starts while one runs, while a download runs, or once an update is ready', async () => {
  vi.useFakeTimers(); const r = rig(); let settle!: () => void;
  r.u.result = new Promise((res) => { settle = () => res({ downloadPromise: null }); });
  void r.s.checkNow(); void r.s.checkNow(); await vi.advanceTimersByTimeAsync(0); expect(r.u.checks).toBe(1);
  found(r.u); await r.s.checkNow(); expect(r.u.checks).toBe(1);
  downloaded(r.u); settle(); await vi.advanceTimersByTimeAsync(0);
  r.s.start(); await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + 2 * CHECK_EVERY_MS); await r.s.checkNow();
  expect(r.u.checks).toBe(1); expect(r.s.state.status).toBe('ready');
});

test('no check starts once MiniDJ is quitting', async () => {
  const r = rig(); r.s.beforeQuit('ordinary'); await r.s.checkNow(); expect(r.u.checks).toBe(0); expect(r.s.state.status).toBe('idle');
});

test('a failure once an update is ready leaves it ready', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  failed(r.u, 'something else broke');
  expect(r.s.state).toEqual({ status: 'ready', version: '0.2.1', percent: null });
  expect(r.log.at(-1)).toBe('Update: the check or download failed: something else broke');
});

test('a check that ends without any answer does not stay on checking', async () => {
  const r = rig(); r.u.result = Promise.resolve(null); await r.s.checkNow();
  expect(r.s.state.status).toBe('error');
  expect(r.log).toEqual(['Update: the check or download failed: the check ended without an answer']);
});

test('a check refused without an error event, and an updater that cannot be loaded, are failures; the next check loads again', async () => {
  const r = rig(); r.u.onCheck = (u) => { u.result = Promise.reject(new Error('boom')); }; await r.s.checkNow();
  expect(r.s.state.status).toBe('error'); expect(r.log).toEqual(['Update: the check or download failed: boom']);
  const log: string[] = []; const u = new Fake(); u.onCheck = nothingNewer; let loads = 0;
  const s = new UpdateService({ load: async () => { loads++; if (loads === 1) throw new Error('Cannot find module electron-updater'); return u; }, log: (l) => log.push(l), requestQuit: () => true });
  await s.checkNow(); expect(s.state.status).toBe('error');
  await s.checkNow(); expect(s.state.status).toBe('current'); expect(loads).toBe(2);
  expect(log).toEqual(['Update: the check or download failed: Cannot find module electron-updater']);
});

test('a download that fails after its check has settled is caught: no unhandled rejection', async () => {
  const r = rig();
  r.u.onCheck = (u) => { found(u); u.result = Promise.resolve({ downloadPromise: Promise.reject(new Error('cut off')) }); };
  await r.s.checkNow(); failed(r.u, 'cut off'); await new Promise((res) => setTimeout(res, 20));
  expect(r.s.state.status).toBe('error'); expect(r.log.at(-1)).toBe('Update: the check or download failed: cut off');
});

test('Restart to update asks MiniDJ to quit, and starts Setup silently with the restart switch once the steps are done, without MINIDJ_ settings', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  r.s.restartToUpdate();
  expect(r.quits()).toBe(1); expect(r.u.installs).toEqual([]);
  expect(r.log.at(-1)).toBe('Update: installing 0.2.1 now (Restart to update)');
  r.s.beforeQuit('restart');
  expect(r.u.installs).toEqual([[true, true]]); expect(r.env).toEqual({ PATH: '/bin' });
  r.s.restartToUpdate(); r.s.beforeQuit('restart');
  expect(r.quits()).toBe(1); expect(r.u.installs).toEqual([[true, true]]);
});

test('Restart to update does nothing unless an update is ready, nor while MiniDJ is already quitting', async () => {
  const r = rig(); r.s.restartToUpdate(); expect(r.quits()).toBe(0);
  const q = rig({ quitOk: false }); q.u.onCheck = readyOnCheck; await q.s.checkNow();
  q.s.restartToUpdate(); expect(q.quits()).toBe(1);
  expect(q.log.filter((l) => l.includes('installing'))).toEqual([]); expect(q.u.installs).toEqual([]);
});

test('Setup that cannot be started is logged, and nothing installs at the quit either', async () => {
  for (const make of [() => false, () => { throw new Error('spawn EACCES'); }]) {
    const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
    r.u.install = (silent, forceRun) => { r.u.installs.push([silent, forceRun]); return make(); };
    r.s.restartToUpdate(); r.s.beforeQuit('restart');
    expect(r.log.at(-1)).toBe('Update: could not start Setup for 0.2.1'); expect(r.u.autoInstallOnAppQuit).toBe(false);
  }
});

test('a Setup that fails to start after install() said yes is logged as Setup that could not start, once', async () => {
  for (const kind of ['restart', 'ordinary'] as const) {
    const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
    if (kind === 'restart') r.s.restartToUpdate();
    r.s.beforeQuit(kind); failed(r.u, 'spawn UNKNOWN'); failed(r.u, 'spawn UNKNOWN');
    expect(r.log.filter((l) => l.includes('Setup') || l.includes('failed'))).toEqual(['Update: could not start Setup for 0.2.1']);
  }
});

test('an ordinary quit with an update ready lets it install as MiniDJ quits, without MINIDJ_ settings', async () => {
  const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
  r.s.beforeQuit('ordinary');
  expect(r.u.autoInstallOnAppQuit).toBe(true); expect(r.u.installs).toEqual([]); expect(r.env).toEqual({ PATH: '/bin' });
  expect(r.log.at(-1)).toBe('Update: 0.2.1 installs as MiniDJ quits');
  r.s.beforeQuit('session-end'); expect(r.u.autoInstallOnAppQuit).toBe(false);
});

test('a quit that Setup, the uninstaller or the end of the session asked for never installs, and says so once', async () => {
  for (const [kind, why] of [['second-launch', 'Setup or the uninstaller asked MiniDJ to quit'], ['session-end', 'Windows is ending the session']] as const) {
    const r = rig(); r.u.onCheck = readyOnCheck; await r.s.checkNow();
    r.s.beforeQuit(kind); r.s.beforeQuit(kind);
    expect(r.u.autoInstallOnAppQuit).toBe(false); expect(r.u.installs).toEqual([]);
    expect(r.log.filter((l) => l.includes('stays downloaded'))).toEqual([`Update: 0.2.1 stays downloaded: ${why}`]);
    expect(r.env).toHaveProperty('MINIDJ_TEST');
  }
});

test('an update that finishes downloading during a quit does not install at that quit', async () => {
  for (const kind of ['ordinary', 'second-launch'] as const) {
    const r = rig(); r.u.onCheck = (u) => found(u); await r.s.checkNow();
    r.s.beforeQuit(kind); downloaded(r.u);
    expect(r.u.autoInstallOnAppQuit).toBe(false); expect(r.env).toHaveProperty('MINIDJ_TEST');
    expect(r.log.filter((l) => l.includes('installs as MiniDJ quits'))).toEqual([]);
  }
});

test('the version shown is at most 32 characters', async () => {
  const r = rig(); const long = `1.2.3-${'x'.repeat(40)}`; r.u.onCheck = (u) => { found(u, long); downloaded(u, long); }; await r.s.checkNow();
  expect(r.s.state.version).toBe(long.slice(0, 32)); expect(r.log[0]).toBe(`Update: found ${long.slice(0, 32)}; downloading it`);
});

test('updater warnings are logged once each', async () => {
  const u = new Fake(); u.onCheck = nothingNewer; const log: string[] = []; let warn!: (m: string) => void;
  const s = new UpdateService({ load: async (w) => { warn = w; return u; }, log: (l) => log.push(l), requestQuit: () => true });
  await s.checkNow(); warn('Cannot parse blockmap\n  at x'); warn('Cannot parse blockmap\n  at y');
  expect(log).toEqual(['Update: the updater warned: Cannot parse blockmap']);
});

test('stripTestSettings removes every MINIDJ_ variable, whatever its case, and nothing else', () => {
  const env: NodeJS.ProcessEnv = { MINIDJ_TEST: '1', MiniDJ_User_Data: '/x', minidj_helper: 'h', PATH: '/bin', MINIDJX: 'kept' };
  stripTestSettings(env); expect(env).toEqual({ PATH: '/bin', MINIDJX: 'kept' });
});
```

`tests/unit/main/updateMenu.test.ts`:

```ts
import { expect, test } from 'vitest';
import { UPDATE_READY_TIP, insertBeforeQuit, updateMenuItem } from '../../../src/main/update/updateMenu';
import type { UpdateStatus } from '../../../src/main/update/updateService';
const at = (status: UpdateStatus, version: string | null = null, percent: number | null = null) => updateMenuItem({ status, version, percent });
const check = { cmd: 'checkForUpdates' } as const;

test('the menu item follows the update state', () => {
  expect(at('off')).toBeNull();
  expect(at('idle')).toEqual({ label: 'Check for updates', enabled: true, command: check });
  expect(at('checking')).toEqual({ label: 'Checking for updates…', enabled: false, command: null });
  expect(at('current')).toEqual({ label: 'No update available · check again', enabled: true, command: check });
  expect(at('downloading', '0.2.1')).toEqual({ label: 'Downloading update 0.2.1…', enabled: false, command: null });
  expect(at('downloading', '0.2.1', 37)).toEqual({ label: 'Downloading update 0.2.1… 37%', enabled: false, command: null });
  expect(at('ready', '0.2.1')).toEqual({ label: 'Restart to update to 0.2.1', enabled: true, command: { cmd: 'restartToUpdate' } });
  expect(at('error')).toEqual({ label: 'Update check failed · try again', enabled: true, command: check });
  expect(UPDATE_READY_TIP).toBe(' · update ready');
});

test('the item goes just before Quit MiniDJ, with one separator before it', () => {
  const sep = { label: '', type: 'separator' }; const item = { label: 'X' }; const l = (xs: { label?: string }[]) => xs.map((x) => x.label);
  const withSep = [{ label: 'A' }, sep, { label: 'Quit MiniDJ' }];
  expect(l(insertBeforeQuit(withSep, item, sep))).toEqual(['A', '', 'X', 'Quit MiniDJ']);
  expect(l(insertBeforeQuit([{ label: 'A' }, { label: 'B' }, { label: 'Quit MiniDJ' }], item, sep))).toEqual(['A', 'B', '', 'X', 'Quit MiniDJ']);
  expect(l(insertBeforeQuit([{ label: 'A' }], item, sep))).toEqual(['A', '', 'X']);
  expect(l(withSep)).toEqual(['A', '', 'Quit MiniDJ']);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/main/updateService.test.ts tests/unit/main/updateMenu.test.ts`
Expected: FAIL, the modules do not exist.

- [ ] **Step 3: Implement `src/main/update/updateService.ts` and `src/main/update/updateMenu.ts`** as the Interfaces block and the rules above say. `UpdateService` extends `node:events`' `EventEmitter`; the timers are `setTimeout`/`setInterval` (fake timers drive them in the tests).

- [ ] **Step 4: Run them to see them pass**, then `npm run typecheck && npm test`.

- [ ] **Step 5: Commit**

```bash
git add src/main/update/updateService.ts src/main/update/updateMenu.ts tests/unit/main/updateService.test.ts tests/unit/main/updateMenu.test.ts
git commit -m "Add the update service: the update state, the schedule, the quit rules and the menu item"
```

---

### Task 1.2: A late beat looks after the guard at once (R-u12)

**Files:**
- Modify: `src/main/helper/guardClient.ts` (`GuardOptions`, `GuardClient.beat`, the class comment)
- Test: `tests/unit/main/guardClient.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `GuardOptions.now?: () => number` (a clock that cannot jump; `performance.now()` by default). `beat()` notes when each beat runs; a beat that runs more than `GUARD_TIMEOUT_MS` after the one before (the first beat is never late) looks after the guard at once, exactly as every tenth beat does. Nothing else changes.

- [ ] **Step 1: Write the failing tests** (after the existing tests that use `rig()`):

```ts
// R-u12: a beat more than GUARD_TIMEOUT_MS after the last one (MiniDJ was frozen, or the PC slept) looks after the guard at once.
test('a beat more than three seconds after the last one looks after the guard at once', async () => {
  const r = rig(); let t = 0; let gone = 0;
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, now: () => t, onGone: () => { gone++; } });
  await g.start(); t = 500; await g.beat();
  r.alive = false;
  t = 3500; await g.beat();
  expect([gone, r.launches.length]).toEqual([0, 1]);
  t = 6501; await g.beat();
  expect([gone, r.launches.length]).toEqual([1, 2]); expect(g.guarded).toBe(true);
});

test('after a sleep the late beat finds the guard alive and changes nothing', async () => {
  const r = rig(); let t = 0; let gone = 0; const states: boolean[] = [];
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => true, now: () => t, onGone: () => { gone++; }, onGuarded: (v) => { states.push(v); } });
  await g.start(); t = 500; await g.beat(); t = 3_600_500; await g.beat();
  expect([gone, r.launches.length]).toEqual([0, 1]); expect(states).toEqual([true]); expect(r.beats).toEqual(['bad 0', 'ok 1', 'ok 2']);
});

test('a late beat while things are unhealthy finds the guard gone, and the new one waits for health', async () => {
  const r = rig(); let t = 0; let healthy = true;
  const g = new GuardClient(r.deps, { pid: 1, beatFile: 'f', healthy: () => healthy, now: () => t });
  await g.start(); t = 500; await g.beat();
  r.alive = false; healthy = false; t = 20500; await g.beat();
  expect(g.guarded).toBe(false); expect(r.launches).toHaveLength(1);
  healthy = true; for (let i = 0; i < 8; i++) { t += 500; await g.beat(); }
  expect(r.launches).toHaveLength(2); expect(g.guarded).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/guardClient.test.ts` — Expected: FAIL (`now` is ignored; the late beats do not check).
- [ ] **Step 3: Implement** `now` and the late beat in `GuardClient.beat()`; say in the class comment that a late beat looks after the guard at once, and why (after a freeze MiniDJ lets go of the cable the guard switched off and takes it again by its usual rules, about 2 to 7 s after the thaw).
- [ ] **Step 4: Run** the same — Expected: PASS, with every earlier test of the file. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit**

```bash
git add src/main/helper/guardClient.ts tests/unit/main/guardClient.test.ts
git commit -m "Look after the guard at once when a heartbeat comes late, as after a freeze or a sleep"
```

---

### Task 1.3: The freeze tool

**Files:**
- Modify: `native/helper/src/cli.rs` (`Command::Freeze`, `parse_test`, tests), `native/helper/src/testhooks.rs` (the refusal, tests), `native/helper/src/main.rs` (the refusal before `run_platform`), `native/helper/src/win/mod.rs` (`mod freeze;` and the dispatch)
- Create: `native/helper/src/win/freeze.rs`

**Interfaces:**
- Consumes: the existing `Opts` parser, `HelperError`, `Context`.
- Produces:
  - `cli.rs`: `pub const MIN_FREEZE_MS: u64 = 100; pub const MAX_FREEZE_MS: u64 = 120_000;` and `Command::Freeze { exe: String, ms: u64 }`, parsed from `test freeze --exe <name> --ms <ms>`: both required, `--exe` not empty or blank, `--ms` a whole number from 100 to 120000, nothing else accepted.
  - `testhooks.rs`: `pub const FREEZE_REFUSED: &str = "test freeze runs only in a test run (MINIDJ_TEST=1)";` and `pub fn freeze_refusal(test: Option<&str>) -> Option<&'static str>` (`None` only for `Some("1")`).
  - `main.rs`: for `Command::Freeze`, `freeze_refusal(MINIDJ_TEST)` is asked first; a refusal prints `{"error":"<FREEZE_REFUSED>"}` and exits 1, on every platform. After it, as for every command, off Windows `windows-only` and exit 2.
  - `win/freeze.rs`: `pub fn run(exe: &str, ms: u64) -> Result<Value>`. It finds every process whose image name equals `exe` ignoring case (a `TH32CS_SNAPPROCESS` snapshot), leaving out its own process; none: `Err(Other("no running process named <exe>"))`. It suspends every thread of those processes (a `TH32CS_SNAPTHREAD` snapshot, `OpenThread(THREAD_SUSPEND_RESUME)`, `SuspendThread`), taking the snapshot again until a pass suspends no new thread, at most 5 passes; a thread it cannot open or suspend (one that ended) is skipped, and no thread suspended at all is an error. It then prints, and flushes, `{"frozen":[<pids ascending>],"threads":<n>,"atMs":<ms since 1970>}`, sleeps `ms`, resumes every thread it suspended (a thread that cannot be resumed because its process ended is not an error), closes the handles, and returns `{"resumed":[<pids ascending>],"threads":<n>,"atMs":<ms since 1970>,"ms":<measured ms between the two atMs>}` for `main` to print (exit 0). On any error after some threads were suspended it resumes those first, then returns the error. The `windows` features in `Cargo.toml` already cover these calls (`Win32_System_Diagnostics_ToolHelp`, `Win32_System_Threading`).

- [ ] **Step 1: Write the failing tests**

In `cli.rs`'s tests:

```rust
  #[test] fn parses_test_freeze() {
    assert_eq!(parse(&["test", "freeze", "--exe", "MiniDJ.exe", "--ms", "20000"]), Ok(Command::Freeze { exe: "MiniDJ.exe".into(), ms: 20000 }));
    assert_eq!(parse(&["test", "freeze", "--ms", "100", "--exe", "a.exe"]), Ok(Command::Freeze { exe: "a.exe".into(), ms: 100 }));
    assert_eq!(parse(&["test", "freeze", "--exe", "a.exe", "--ms", "120000"]), Ok(Command::Freeze { exe: "a.exe".into(), ms: 120000 }));
    for bad in ["99", "120001", "0", "-5", "1.5", "x", ""] { assert!(parse(&["test", "freeze", "--exe", "a.exe", "--ms", bad]).is_err(), "{bad}"); }
    assert!(parse(&["test", "freeze", "--ms", "1000"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", "", "--ms", "1000"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", " ", "--ms", "1000"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", "a.exe"]).is_err());
    assert!(parse(&["test", "freeze", "--exe", "a.exe", "--ms", "1000", "--pid", "4"]).is_err());
  }
```

In `testhooks.rs`'s tests:

```rust
  #[test] fn freezing_is_refused_outside_a_test_run() {
    assert_eq!(freeze_refusal(Some("1")), None);
    for v in [None, Some("0"), Some("true"), Some(""), Some(" 1")] { assert_eq!(freeze_refusal(v), Some(FREEZE_REFUSED), "{v:?}"); }
    assert_eq!(FREEZE_REFUSED, "test freeze runs only in a test run (MINIDJ_TEST=1)");
  }
```

- [ ] **Step 2: Run** `cd native/helper && cargo test` — Expected: FAIL to compile (`Command::Freeze`, `freeze_refusal` missing).
- [ ] **Step 3: Implement** the parser, the refusal, `main.rs`'s check and `win/freeze.rs` as the Interfaces block says.
- [ ] **Step 4: Verify**

Run: `cd native/helper && cargo test && rustup target add x86_64-pc-windows-msvc && cargo check --target x86_64-pc-windows-msvc` (as the CI's Linux job does; the target may already be there)
Expected: all tests pass; the Windows build checks clean (the existing `windows` features cover every call).

Run: `cd native/helper && cargo run -q -- test freeze --exe MiniDJ.exe --ms 100; echo "exit $?"; MINIDJ_TEST=1 cargo run -q -- test freeze --exe MiniDJ.exe --ms 100; echo "exit $?"`
Expected: `{"error":"test freeze runs only in a test run (MINIDJ_TEST=1)"}`, `exit 1`, then `{"error":"windows-only"}`, `exit 2`.

The freezing itself is proven on the runner by Task 3.3's freeze test (its `frozen` line, the guard acting on `heartbeat`, and MiniDJ taking the music back after the thaw).

- [ ] **Step 5: Commit**

```bash
git add native/helper/src/cli.rs native/helper/src/testhooks.rs native/helper/src/main.rs native/helper/src/win/mod.rs native/helper/src/win/freeze.rs
git commit -m "Add a test tool that freezes every thread of a program for a while, only in a test run"
```

---

### Task 1.4: Runner test support: first heard, loudest, and a local feed

**Files:**
- Modify: `tests/support/gaps.ts`, `tests/unit/support/gaps.test.ts`
- Create: `tests/support/feedServer.ts`, `tests/unit/support/feedServer.test.ts`

**Interfaces:**
- Consumes: `GapRecording` (`tests/support/gaps.ts`).
- Produces (`tests/support/gaps.ts`):
  - `firstHeard(r: GapRecording, o: { fromMs: number; heardDb?: number }): number | null` — the start (ms since 1970) of the first window starting at or after `fromMs` whose level is above `heardDb` (-45 by default; a level that is not a number is not heard); null if none.
  - `loudestBetween(r: GapRecording, fromMs: number, toMs: number): { db: number; windows: number }` — the loudest level of the windows that start in `[fromMs, toMs)` (a level that is not a number counts as `-Infinity`) and how many windows start there; `{ db: -Infinity, windows: 0 }` when none do.
- Produces (`tests/support/feedServer.ts`):
  - `interface FeedRequest { method: string; path: string; headers: Record<string, string> }` (`path` without its query string, percent-decoded once; header names in lower case, repeated values joined with `, `).
  - `interface Feed { url: string; requests: FeedRequest[]; close(): Promise<void> }`.
  - `serveFolder(dir: string): Promise<Feed>` — an HTTP server on `127.0.0.1` at a free port, `url` = `http://127.0.0.1:<port>/`. It reads the names of the files directly in `dir` once, at start. A request's path is its URL up to the first `?`, percent-decoded once, never normalised; it is served only when it is `/` followed by exactly one of those names: `GET` with the file's bytes, `HEAD` without, both `200` with `Content-Length` and `Content-Type: application/octet-stream`. Any other path is `404` with an empty body, any other method `405`. Every request is recorded before it is answered.
  - `latestVersion(yml: string): string | null` — the value of the first line that starts with `version:`, with surrounding quotes and spaces removed; null without one.

- [ ] **Step 1: Write the failing tests**

Add to `tests/unit/support/gaps.test.ts` (and import `firstHeard`, `loudestBetween`):

```ts
test('the first window in which the tone is heard, at or after a moment', () => {
  expect(firstHeard(rec([...quiet(10), ...heard(5)]), { fromMs: 1000 })).toBe(1200);
  expect(firstHeard(rec([...heard(3), ...quiet(5), ...heard(2)]), { fromMs: 1050 })).toBe(1160);
  expect(firstHeard(rec(quiet(10)), { fromMs: 1000 })).toBeNull();
  expect(firstHeard(rec([-45, -44.9]), { fromMs: 1000 })).toBe(1020);
  expect(firstHeard(rec([Number.NaN, -12]), { fromMs: 1000 })).toBe(1020);
  expect(firstHeard(rec([-60, -12]), { fromMs: 1000, heardDb: -70 })).toBe(1000);
});
test('the loudest window between two moments, and how many windows start there', () => {
  expect(loudestBetween(rec([-200, -80, -75, -12]), 1000, 1060)).toEqual({ db: -75, windows: 3 });
  expect(loudestBetween(rec([-200, -12]), 1000, 1000)).toEqual({ db: -Infinity, windows: 0 });
  expect(loudestBetween(rec([Number.NaN, -90]), 1000, 1040)).toEqual({ db: -90, windows: 2 });
  expect(loudestBetween(rec([-12, -200, -200]), 1010, 1060)).toEqual({ db: -200, windows: 2 });
});
```

`tests/unit/support/feedServer.test.ts`:

```ts
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { latestVersion, serveFolder } from '../../support/feedServer';

/** The status of a request whose path is sent exactly as given (fetch would normalise it). */
const rawStatus = (url: string, path: string, method = 'GET') => new Promise<number>((resolve, reject) => {
  const u = new URL(url);
  const req = request({ host: u.hostname, port: Number(u.port), path, method }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
  req.on('error', reject); req.end();
});

test('the feed serves the files directly in its folder, by name, whatever the query string, and nothing else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-feed-'));
  const yml = 'version: 0.1.1-e2e\npath: MiniDJ-Setup-0.1.1-e2e.exe\n';
  writeFileSync(join(dir, 'latest.yml'), yml); writeFileSync(join(dir, 'MiniDJ-Setup-0.1.1-e2e.exe'), Buffer.alloc(70000, 7));
  mkdirSync(join(dir, 'sub')); writeFileSync(join(dir, 'sub', 'x.txt'), 'no');
  const feed = await serveFolder(dir);
  try {
    expect(feed.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const a = await fetch(`${feed.url}latest.yml?noCache=1jq5k2`); expect(a.status).toBe(200); expect(await a.text()).toBe(yml);
    const b = await fetch(`${feed.url}MiniDJ-Setup-0.1.1-e2e.exe`, { headers: { 'X-User-Staging-Id': '00000000-0000-0000-0000-000000000000' } });
    expect(b.status).toBe(200); expect(b.headers.get('content-length')).toBe('70000');
    expect(Buffer.from(await b.arrayBuffer()).equals(Buffer.alloc(70000, 7))).toBe(true);
    expect(await rawStatus(feed.url, '/latest.yml', 'HEAD')).toBe(200);
    for (const path of ['/', '/sub', '/sub/x.txt', '/../latest.yml', '/%2e%2e/latest.yml', '/missing.yml', '/LATEST.YML', '/latest.yml/']) expect(await rawStatus(feed.url, path), path).toBe(404);
    expect(await rawStatus(feed.url, '/latest.yml', 'POST')).toBe(405);
    expect(feed.requests.slice(0, 2).map((r) => [r.method, r.path])).toEqual([['GET', '/latest.yml'], ['GET', '/MiniDJ-Setup-0.1.1-e2e.exe']]);
    expect(feed.requests[1]!.headers['x-user-staging-id']).toBe('00000000-0000-0000-0000-000000000000');
  } finally {
    await feed.close();
  }
});

test('the version is read from the first version line of a latest.yml', () => {
  expect(latestVersion('version: 0.1.1-e2e\nfiles:\n  - url: MiniDJ-Setup-0.1.1-e2e.exe\n')).toBe('0.1.1-e2e');
  expect(latestVersion("files: []\nversion: '0.2.1-e2e'\nversion: 9.9.9\n")).toBe('0.2.1-e2e');
  expect(latestVersion('no version here')).toBeNull();
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/support/gaps.test.ts tests/unit/support/feedServer.test.ts` — Expected: FAIL (missing exports, missing module).
- [ ] **Step 3: Implement** the two functions in `gaps.ts` and `tests/support/feedServer.ts` (Node's `http` and `fs.createReadStream`).
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit**

```bash
git add tests/support/gaps.ts tests/unit/support/gaps.test.ts tests/support/feedServer.ts tests/unit/support/feedServer.test.ts
git commit -m "Add the runner tests' first-heard and loudest readings, and a local feed that serves a release's files"
```

---

### Task 1.5: An update never installs VB-CABLE

**Files:**
- Modify: `installer/minidj.nsh` (its header comment and `MiniDJ_InstallCable`)

**Interfaces:**
- Consumes: electron-builder's `${isUpdated}`, true when Setup was started with `--updated` (electron-updater starts it so). electron-builder defines it in the script header it writes before it includes this file (`computeCommonInstallerScriptHeader`: `scriptGenerator.flags(["updated", ...])`, then `include`), so it can be used in the macros here; it tests the parameter with StdUtils into `$R9`, which this file does not use.
- Produces: in `MiniDJ_InstallCable` (step b, exit code 3: no cable), when `${isUpdated}`: no message box, no VB-CABLE setup run, no Windows prompt; `DetailPrint "MiniDJ: an update does not install VB-CABLE"`, `$miniDJExit` set to 3, and the macro carries on to its existing "still missing" branch: the record's `CableInstalledByMiniDJ` and `ManageCable` cleared, `$miniDJCable` = `none` (and its message box is already `${IfNot} ${Silent}`, so none shows in an update). Without `--updated` everything is as before.

- [ ] **Step 1: Edit** `MiniDJ_InstallCable`: wrap its existing first part (the message box, `MiniDJ_RunCableSetup "-i -h"` and the status polling) in `${If} ${isUpdated}` … `${Else}` … `${EndIf}` as above, with a comment in plain words: an update never installs the cable, because Windows would ask for admin rights out of nowhere; it is taken as missing, as when the user says no to Windows' prompt, and running Setup by hand installs it. Add one line to the header comment's account of step b saying the same.
- [ ] **Step 2: Check** by reading the diff: the `${If} $miniDJExit == 0` block after it is unchanged and reached in both branches; nothing else in the file changed. On the runner, the fresh leg's Setup (started without `--updated`) must still install the cable: the first runner run after this task (Task 3.3's push) shows it in `the installer left the machine as it found it`. An update on a PC without a cable is not exercised on the runner (R-u5); the Build 1 checklist asks for it.
- [ ] **Step 3: Commit**

```bash
git add installer/minidj.nsh
git commit -m "Never install VB-CABLE during an update: take a missing cable as the user's no"
```

---

## Wave 2 (can start now, after wave 1)

### Task 2.1: Which updater, and the stand-in updater

**Files:**
- Create: `src/main/update/updaterKind.ts`, `src/main/update/fakeUpdater.ts`
- Test: `tests/unit/main/updaterKind.test.ts`, `tests/unit/main/fakeUpdater.test.ts`

**Interfaces:**
- Consumes: `UpdaterLike`, `UpdaterEvent` (Task 1.1).
- Produces (`src/main/update/updaterKind.ts`, no Electron import):
  - `type UpdaterKind = { kind: 'off' } | { kind: 'github' } | { kind: 'feed'; url: string } | { kind: 'fake'; file: string }`
  - `updaterKind(o: { packaged: boolean; platform: NodeJS.Platform; env: NodeJS.ProcessEnv }): UpdaterKind` — outside a test run (`MINIDJ_TEST` not `'1'`): `github` for a packaged MiniDJ on `win32`, else `off`, whatever the test settings say. In a test run: `fake` when `MINIDJ_FAKE_UPDATER` is set (on any platform, packaged or not; it wins over a feed); else `feed` when `MINIDJ_UPDATE_URL` is set and MiniDJ is packaged on `win32`; else `off`.
- Produces (`src/main/update/fakeUpdater.ts`, no Electron import; loaded only by a dynamic import in a test run, Task 3.1):
  - `const FAKE_VERSION = '9.9.9'`
  - `interface FakeUpdaterRecord { checks: number; installs: { silent: boolean; forceRun: boolean; minidjVars: string[]; atQuit: boolean; atMs: number }[] }`
  - `interface QuitSource { once(event: 'quit', listener: (event: unknown, exitCode: number) => void): unknown }` (Electron's `app` is one)
  - `createFakeUpdater(file: string, app: QuitSource, env: NodeJS.ProcessEnv = process.env): UpdaterLike` — an `EventEmitter` with `autoDownload` and `autoInstallOnAppQuit` (both start true). It writes `file` (the whole record, as JSON, synchronously) at once with `{ checks: 0, installs: [] }`, and again after every change. `checkForUpdates()` counts a check and emits, on timers of 10, 20 and 30 ms, `'update-available'` `{ version: '9.9.9' }`, `'download-progress'` `{ percent: 50 }` and `'update-downloaded'` `{ version: '9.9.9' }`; it resolves after the first with `{ downloadPromise }`, which resolves after the last. `install(silent, forceRun)` returns false and records nothing before a download or once an install has started; otherwise it records `{ silent, forceRun, minidjVars, atQuit: false, atMs: Date.now() }`, where `minidjVars` are the names in `env` matching `/^MINIDJ_/i` at that moment, and returns true. At `app`'s `'quit'` (once), with exit code 0, a finished download, `autoInstallOnAppQuit` true and no install started, it records an install `{ silent: true, forceRun: false, …, atQuit: true }`. It never emits `'error'`.

- [ ] **Step 1: Write the failing tests**

`tests/unit/main/updaterKind.test.ts`:

```ts
import { expect, test } from 'vitest';
import { updaterKind } from '../../../src/main/update/updaterKind';
const k = (packaged: boolean, platform: NodeJS.Platform, env: NodeJS.ProcessEnv = {}) => updaterKind({ packaged, platform, env });
const t = { MINIDJ_TEST: '1' };
const url = 'http://127.0.0.1:5555/';

test('updates exist only in a packaged MiniDJ on Windows, or in a test run that asks for them', () => {
  expect(k(true, 'win32')).toEqual({ kind: 'github' });
  expect([k(false, 'win32'), k(true, 'linux'), k(false, 'linux')]).toEqual([{ kind: 'off' }, { kind: 'off' }, { kind: 'off' }]);
  // Outside a test run the test settings count for nothing.
  expect(k(true, 'win32', { MINIDJ_UPDATE_URL: url, MINIDJ_FAKE_UPDATER: '/f.json' })).toEqual({ kind: 'github' });
  expect(k(false, 'linux', { MINIDJ_FAKE_UPDATER: '/f.json' })).toEqual({ kind: 'off' });
  // In a test run, only when asked.
  expect(k(true, 'win32', t)).toEqual({ kind: 'off' });
  expect(k(true, 'win32', { ...t, MINIDJ_UPDATE_URL: url })).toEqual({ kind: 'feed', url });
  expect(k(false, 'win32', { ...t, MINIDJ_UPDATE_URL: url })).toEqual({ kind: 'off' });
  expect(k(false, 'linux', { ...t, MINIDJ_FAKE_UPDATER: '/f.json' })).toEqual({ kind: 'fake', file: '/f.json' });
  expect(k(true, 'win32', { ...t, MINIDJ_FAKE_UPDATER: '/f.json', MINIDJ_UPDATE_URL: url })).toEqual({ kind: 'fake', file: '/f.json' });
});
```

`tests/unit/main/fakeUpdater.test.ts`:

```ts
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FAKE_VERSION, createFakeUpdater, type FakeUpdaterRecord } from '../../../src/main/update/fakeUpdater';

function rig() {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-fake-updater-')), 'updater.json');
  const app = new EventEmitter(); const env: NodeJS.ProcessEnv = { MINIDJ_TEST: '1', PATH: '/bin' };
  const u = createFakeUpdater(file, app, env);
  return { app, env, u, read: () => JSON.parse(readFileSync(file, 'utf8')) as FakeUpdaterRecord };
}
const download = async (u: ReturnType<typeof rig>['u']) => { const r = await u.checkForUpdates(); await r?.downloadPromise; };

test('a check finds 9.9.9 and downloads it, telling it as electron-updater does', async () => {
  const r = rig(); expect(r.read()).toEqual({ checks: 0, installs: [] }); expect(FAKE_VERSION).toBe('9.9.9');
  const seen: string[] = [];
  for (const e of ['update-available', 'download-progress', 'update-downloaded'] as const) r.u.on(e, (a) => seen.push(`${e} ${JSON.stringify(a)}`));
  await download(r.u);
  expect(seen).toEqual(['update-available {"version":"9.9.9"}', 'download-progress {"percent":50}', 'update-downloaded {"version":"9.9.9"}']);
  expect(r.read().checks).toBe(1);
});

test('install records its two switches and the MINIDJ_ variables still set, and starts once', async () => {
  const r = rig(); await download(r.u);
  delete r.env.MINIDJ_TEST; r.env.MINIDJ_LEFT_OVER = 'x';
  expect(r.u.install(true, true)).toBe(true); expect(r.u.install(true, false)).toBe(false);
  r.app.emit('quit', {}, 0);
  expect(r.read().installs).toMatchObject([{ silent: true, forceRun: true, minidjVars: ['MINIDJ_LEFT_OVER'], atQuit: false }]);
});

test('at the quit it installs a downloaded update, silently and without the restart switch, unless that was turned off', async () => {
  const a = rig(); await download(a.u); a.app.emit('quit', {}, 0);
  expect(a.read().installs).toMatchObject([{ silent: true, forceRun: false, minidjVars: ['MINIDJ_TEST'], atQuit: true }]);
  const b = rig(); await download(b.u); b.u.autoInstallOnAppQuit = false; b.app.emit('quit', {}, 0); expect(b.read().installs).toEqual([]);
  const c = rig(); await download(c.u); c.app.emit('quit', {}, 1); expect(c.read().installs).toEqual([]);
  const d = rig(); d.app.emit('quit', {}, 0); expect(d.read().installs).toEqual([]); expect(d.u.install(true, true)).toBe(false);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/updaterKind.test.ts tests/unit/main/fakeUpdater.test.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** both modules as the Interfaces block says.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit**

```bash
git add src/main/update/updaterKind.ts src/main/update/fakeUpdater.ts tests/unit/main/updaterKind.test.ts tests/unit/main/fakeUpdater.test.ts
git commit -m "Decide where updates exist, and add the stand-in updater for the app tests"
```

---

## Wave 3 (after the streaming step and the loops/effects step are merged)

Merge or rebase onto the branch that has both steps before starting. Tasks 3.1, 3.2 and 3.3 touch disjoint files.

### Task 3.1: electron-updater, and update metadata in the build

**Files:**
- Modify: `package.json`, `package-lock.json`, `electron-builder.yml`
- Create: `src/main/update/loadUpdater.ts`
- Test: `tests/unit/main/loadUpdater.test.ts`

**Interfaces:**
- Consumes: `UpdaterKind` (Task 2.1), `QuitSource` and `createFakeUpdater` (Task 2.1, through a dynamic import), `UpdaterLike` (Task 1.1).
- Produces (`src/main/update/loadUpdater.ts`, no static import of `electron-updater` or of `./fakeUpdater`):
  - `const STAGING_ID_SENT = '00000000-0000-0000-0000-000000000000'`
  - `loadUpdater(kind: UpdaterKind, app: QuitSource, warn: (message: string) => void): Promise<UpdaterLike>` — `off`: rejects with `updates are off here`. `fake`: `(await import('./fakeUpdater')).createFakeUpdater(kind.file, app)`. `github` and `feed`: electron-updater's `NsisUpdater`, made with `{ provider: 'generic', url: kind.url }` for a feed and with no options for GitHub (it then reads the `app-update.yml` that electron-builder writes into the app's resources), then `logger` = `{ info() {}, debug() {}, error() {}, warn: (m) => warn(String(m)) }`, `autoDownload` true, `autoInstallOnAppQuit` true, `disableDifferentialDownload` true, `disableWebInstaller` true, `requestHeaders` = `{ 'x-user-staging-id': STAGING_ID_SENT }` (R-u17; electron-updater merges these over its own random id on every request). Returned as an `UpdaterLike` (a thin object forwarding to it, if the types need one). `allowPrerelease`, the channel and `allowDowngrade` are left as electron-updater sets them.

The import, which must work whether Node gives the CommonJS package's named exports or only its `default`:

```ts
type Lib = typeof import('electron-updater');
const loaded = (await import('electron-updater')) as Lib & { default?: Lib };
const NsisUpdater = loaded.NsisUpdater ?? loaded.default?.NsisUpdater;
if (!NsisUpdater) throw new Error('electron-updater has no NsisUpdater');
```

- [ ] **Step 1: Write the failing test** `tests/unit/main/loadUpdater.test.ts`:

```ts
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { STAGING_ID_SENT, loadUpdater } from '../../../src/main/update/loadUpdater';

test('a test run that names a stand-in gets it, and nothing loads where updates are off', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-load-')), 'updater.json'); const app = new EventEmitter();
  const u = await loadUpdater({ kind: 'fake', file }, app, () => {});
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ checks: 0, installs: [] });
  expect([u.autoDownload, u.autoInstallOnAppQuit]).toEqual([true, true]);
  await expect(loadUpdater({ kind: 'off' }, app, () => {})).rejects.toThrow('updates are off here');
  expect(STAGING_ID_SENT).toBe('00000000-0000-0000-0000-000000000000');
});
```

(The `github` and `feed` kinds need Electron's main process; the runner's update tests, Task 5.1, prove them, including the staging id the feed receives.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/loadUpdater.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Add the dependency:** `npm install --save-exact electron-updater@6.8.11`. Then `npm ls electron-updater builder-util-runtime` — Expected: `electron-updater@6.8.11`, and `builder-util-runtime@9.7.0` only (shared with electron-builder 26.18.0). `package.json`'s `dependencies` read `"electron-updater": "6.8.11"` beside `react` and `react-dom`.
- [ ] **Step 4: Edit `electron-builder.yml`:** replace `publish: null` and its comment with

```yaml
# Updates come from this repository's GitHub Releases (electron-updater; see src/main/update/). Builds still
# publish nothing (`--publish never`): electron-builder writes app-update.yml into the app's resources, and
# latest.yml beside the installer, which the owner attaches to a release together with the installer.
publish:
  provider: github
  owner: chmone
  repo: MiniDJ
```

and keep whatever the streaming step added to the file. electron-builder packs production dependencies into `app.asar` by itself (`files` lists only `out/**`, `package.json` and the icon, and electron-builder adds `node_modules` production dependencies in any case), and electron-vite 6 keeps `dependencies` out of the main bundle (`build.externalizeDeps` defaults to true), so `import('electron-updater')` is resolved at run time from `app.asar`.
- [ ] **Step 5: Implement `src/main/update/loadUpdater.ts`** as the Interfaces block says.
- [ ] **Step 6: Verify**

Run: `npx vitest run tests/unit/main/loadUpdater.test.ts && npm run typecheck && npm test && npm run build && grep -n "electron-updater" out/main/*.js`
Expected: PASS; the build succeeds; `grep` finds only a dynamic `import("electron-updater")`, no `from "electron-updater"` and no `require("electron-updater")`, so nothing of it loads until a check on Windows. Then `xvfb-run -a npm run test:app` stays green (nothing calls the loader yet).
- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json electron-builder.yml src/main/update/loadUpdater.ts tests/unit/main/loadUpdater.test.ts
git commit -m "Add electron-updater, pinned, and let the build write update metadata while publishing nothing"
```

---

### Task 3.2: The update commands, the tray and the HUD's menu

**Files:**
- Modify: `src/main/bus.ts`, `src/main/tray.ts`, `src/main/windows/hudWindow.ts`
- Test: `tests/unit/main/bus.test.ts`, `tests/unit/main/tray.test.ts`, `tests/unit/main/hudMenu.test.ts`

**Interfaces:**
- Consumes: `UpdateCommand`, `UpdateMenuItem`, `UpdateSource`, `UPDATE_READY_TIP`, `updateMenuItem`, `insertBeforeQuit` (Task 1.1).
- Produces:
  - `bus.ts`: `AppCommand` gains `| UpdateCommand` (`{ cmd: 'checkForUpdates' }`, `{ cmd: 'restartToUpdate' }`); both are only announced (`settingsPatch` returns null for them), never stored.
  - `tray.ts`: `TrayMenuItem` gains `enabled?: boolean` (the template passes `enabled: false` to Electron). `buildTrayMenu(s, hudVisible, update: UpdateMenuItem | null = null)` returns the menu as today when `update` is null, and otherwise `insertBeforeQuit(menu, { label, enabled, command }, { label: '', type: 'separator' })` (a null command is left out). `trayToolTip(s, updateReady = false)` appends `UPDATE_READY_TIP` after everything else it says (the streaming step's ` · LIVE n` included). `createTray(bus, iconPath, hud, updates?: UpdateSource)` builds the menu and the tooltip from `updates?.state` too, and refreshes on its `'state'` events.
  - `hudWindow.ts`: `export function hudMenuWithUpdate(items: MenuItemConstructorOptions[], update: UpdateMenuItem | null, send: (c: AppCommand) => void): MenuItemConstructorOptions[]` — `items` itself when `update` is null, else `insertBeforeQuit(items, { label, enabled, click: () => { if (command) send(command); } }, { type: 'separator' })`. `hudMenuTemplate` keeps its signature. `HudWindow`'s constructor gains a last parameter `updates: UpdateSource | null = null`; `popupMenu` builds `hudMenuWithUpdate(hudMenuTemplate(…), this.updates ? updateMenuItem(this.updates.state) : null, send)`.

The tests below compare with the menus as merged, so they hold whatever the streaming and loops/effects steps added; they assume, as today, that the tray has a separator right before Quit MiniDJ and the HUD's menu does not.

- [ ] **Step 1: Write the failing tests**

`tests/unit/main/bus.test.ts`:

```ts
test('the update commands are only announced', () => {
  const store = testStore(); const bus = new Bus(store); const seen: AppCommand[] = []; let settings = 0;
  bus.on('command', (c: AppCommand) => seen.push(c)); bus.on('settings', () => { settings++; });
  const before = store.get();
  bus.command({ cmd: 'checkForUpdates' }); bus.command({ cmd: 'restartToUpdate' });
  expect(seen).toEqual([{ cmd: 'checkForUpdates' }, { cmd: 'restartToUpdate' }]); expect(settings).toBe(0); expect(store.get()).toEqual(before);
});
```

`tests/unit/main/tray.test.ts` (import `updateMenuItem` from `../../../src/main/update/updateMenu`; `playing()` is the file's existing helper):

```ts
test('the update item sits just before Quit MiniDJ, after the separator, and follows the update state', () => {
  const s = playing(); const plain = buildTrayMenu(s, true);
  const ready = buildTrayMenu(s, true, updateMenuItem({ status: 'ready', version: '0.2.1', percent: null }));
  const at = ready.findIndex((i) => i.label === 'Restart to update to 0.2.1');
  expect(ready[at + 1]?.label).toBe('Quit MiniDJ'); expect(ready[at - 1]?.type).toBe('separator');
  expect(ready.filter((_, i) => i !== at)).toEqual(plain);
  expect(ready[at]).toMatchObject({ enabled: true, command: { cmd: 'restartToUpdate' } });
  const checking = buildTrayMenu(s, true, updateMenuItem({ status: 'checking', version: null, percent: null }));
  const busy = checking.find((i) => i.label === 'Checking for updates…')!;
  expect(busy.enabled).toBe(false); expect(busy.command).toBeUndefined();
  expect(buildTrayMenu(s, true, null)).toEqual(plain);
});

test('the tooltip ends with update ready while an update is ready, within the 127 characters Windows shows', () => {
  expect(trayToolTip(playing(), true)).toBe(`${trayToolTip(playing())} · update ready`);
  for (const problem of [null, 'helper-missing', 'helper-blocked', 'no-cable', 'no-speakers', 'not-following', 'mic-blocked', 'no-guard', 'not-set-up'] as const) {
    expect(trayToolTip({ ...playing(), engineStopped: true, routing: { cable: 'off', holding: false, apps: [], problem } }, true).length).toBeLessThan(128);
  }
});
```

(If the streaming step's tooltip test builds a live state, add the longest live count to the loop as well.)

`tests/unit/main/hudMenu.test.ts` (take `hudMenuWithUpdate` from the same dynamic import as `hudMenuTemplate`; `routing()` and `labels()` are the file's existing helpers; adapt the `hudMenuTemplate` call to its merged parameters):

```ts
test('the update item sits just before Quit MiniDJ with a separator before it, and sends its command', () => {
  const sent: AppCommand[] = []; const send = (c: AppCommand) => sent.push(c);
  const base = hudMenuTemplate(sanitizeSettings(null), displays, send, { state: routing(), windows: true });
  const ready = hudMenuWithUpdate(base, updateMenuItem({ status: 'ready', version: '0.2.1', percent: null }), send);
  expect(labels(ready)).toEqual([...labels(base).slice(0, -1), 'Restart to update to 0.2.1', 'Quit MiniDJ']);
  expect(ready.at(-3)?.type).toBe('separator');
  (ready.at(-2)!.click as () => void)(); expect(sent).toEqual([{ cmd: 'restartToUpdate' }]);
  const busy = hudMenuWithUpdate(base, updateMenuItem({ status: 'downloading', version: '0.2.1', percent: 37 }), send);
  expect(busy.at(-2)).toMatchObject({ label: 'Downloading update 0.2.1… 37%', enabled: false });
  (busy.at(-2)!.click as () => void)(); expect(sent).toHaveLength(1);
  expect(labels(hudMenuWithUpdate(base, updateMenuItem({ status: 'idle', version: null, percent: null }), send)).at(-2)).toBe('Check for updates');
  expect(hudMenuWithUpdate(base, null, send)).toEqual(base);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/bus.test.ts tests/unit/main/tray.test.ts tests/unit/main/hudMenu.test.ts` — Expected: FAIL (the commands are ignored as unknown, the parameters and `hudMenuWithUpdate` do not exist).
- [ ] **Step 3: Implement** as the Interfaces block says.
- [ ] **Step 4: Run** the same — Expected: PASS, with every earlier test of the three files (the menus without an update item are unchanged). Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit**

```bash
git add src/main/bus.ts src/main/tray.ts src/main/windows/hudWindow.ts tests/unit/main/bus.test.ts tests/unit/main/tray.test.ts tests/unit/main/hudMenu.test.ts
git commit -m "Put the update item in the tray and the HUD's menu, and update ready on the tray tooltip"
```

---

### Task 3.3: Quit, kill and freeze on the runner

Section 9's fail-open tests with MiniDJ itself: three tests in the managed legs, right after the sleep test, each with an app playing when MiniDJ goes (P) and one started after it has gone (L).

**Files:**
- Modify: `tests/app/windows-e2e.spec.ts`, `.github/workflows/windows.yml`

**Interfaces:**
- Consumes: Task 1.2 (the late beat; the freeze test's thaw depends on it), Task 1.3 (`test freeze`), Task 1.4 (`firstHeard`, `loudestBetween`); the spec's existing helpers (`playerCopy`, `toneStarted`, `runHelper`, `runHelperAsync`, `runJob`, `onScreamJob`, `onScreamLevelJob`, `cableStateJob`, `defaultsNow`, `engineNow`, `probe440`, `routingNow`, `printSessions`, `printSessionsAfter`, `guardEvents`, `closeLeftOpen`, `killedMiniDJ`, the `SessionRow` type).
- Produces: the three test titles in Global Constraints; `freezeMiniDJ(ms)` and `activeDevices(exeName)` in the spec.

- [ ] **Step 1: Write the tests.** Add `firstHeard, loudestBetween` to the import from `../support/gaps`. After the sleep test, add:

```ts
/**
 * The routed players of the three fail-open tests below: L ("late") plays first and is started again after MiniDJ has
 * gone; P ("playing") plays through MiniDJ when it goes. Copies of the job's helper under names no other test uses.
 */
const GONE = {
  quit: { late: 'minidj-e2e-quit-late.exe', playing: 'minidj-e2e-quit-playing.exe' },
  kill: { late: 'minidj-e2e-kill-late.exe', playing: 'minidj-e2e-kill-playing.exe' },
  freeze: { late: 'minidj-e2e-freeze-late.exe', playing: 'minidj-e2e-freeze-playing.exe' },
} as const;
/** How long the freeze test keeps MiniDJ frozen. */
const FREEZE_MS = 20000;
/** When P stops after MiniDJ went: past the five seconds in which it must be back, and for the freeze long before the thaw. L starts half a second later. */
const P_STOPS_AFTER_MS = { quit: 6000, kill: 6000, freeze: 8000 } as const;
const FREEZE_REFUSED = 'test freeze runs only in a test run (MINIDJ_TEST=1)';
/** The devices of the active sound sessions of `exeName`, as the job's helper lists them. */
const activeDevices = (exeName: string) => ((runHelper(['audio', 'sessions'], jobHelper).json?.sessions ?? []) as SessionRow[])
  .filter((x) => x.exe.toLowerCase() === exeName.toLowerCase() && x.active).map((x) => x.device);

interface FrozenLine { frozen: number[]; threads: number; atMs: number }
interface ResumedLine { resumed: number[]; threads: number; atMs: number; ms: number }
/**
 * Freezes every MiniDJ.exe for `ms` with the job's helper (`test freeze` runs only in a test run, so MINIDJ_TEST=1 is
 * set for it alone). `frozen` resolves with its first line, once every thread is suspended; `done` once it has resumed
 * them and ended. It is never killed: a killed freezer could not resume MiniDJ.
 */
function freezeMiniDJ(ms: number) {
  const child = spawn(jobHelper, ['test', 'freeze', '--exe', 'MiniDJ.exe', '--ms', String(ms)], { windowsHide: true, env: { ...process.env, MINIDJ_TEST: '1' } });
  let out = '';
  child.stdout?.setEncoding('utf8');
  const lines = () => out.split(/\r?\n/).filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return { unreadable: l }; } });
  const frozen = new Promise<FrozenLine>((resolve, reject) => {
    child.stdout?.on('data', (chunk: string) => { out += chunk; const f = lines().find((j) => Array.isArray(j.frozen)); if (f) resolve(f as unknown as FrozenLine); });
    child.once('close', (code) => reject(new Error(`test freeze ended (${code}) without freezing MiniDJ: ${clip(out) || 'no output'}`)));
    child.once('error', (e) => reject(new Error(`test freeze could not run: ${e.message}`)));
  });
  frozen.catch(() => {});
  const done = new Promise<{ status: number | null; resumed: ResumedLine | null }>((resolve) => {
    child.once('close', (code) => resolve({ status: code, resumed: (lines().find((j) => Array.isArray(j.resumed)) as unknown as ResumedLine | undefined) ?? null }));
    child.once('error', () => resolve({ status: null, resumed: null }));
  });
  return { frozen, done };
}

// Section 9's fail-open, with MiniDJ itself: quit, killed and frozen, each with a routed app playing when MiniDJ goes
// (P) and one started only after it has gone (L), whose route Windows still remembers. Scream is recorded in 20 ms
// windows from before MiniDJ goes; each five seconds is measured from it, after showing Scream silent where the
// measurement begins, so that it could have failed. Nothing calls into MiniDJ while it is frozen: such a call would
// wait for the thaw.
async function musicBackWhenGone(how: 'quit' | 'kill' | 'freeze'): Promise<void> {
  const names = GONE[how];
  const late = playerCopy(names.late);
  const playing = playerCopy(names.playing);
  const tones: ChildProcess[] = [];
  const play = (path: string) => { const t = spawn(path, ['test', 'tone', '--hz', '440', '--seconds', '190'], { windowsHide: true }); tones.push(t); return t; };
  let h: AppHandle | null = null;
  let freezer: ReturnType<typeof freezeMiniDJ> | null = null;
  try {
    // Before: L plays first and MiniDJ hears it, so its route to the cable is set and Windows remembers it; L stops.
    const first = play(late); say(`L (${late}) started: ${await toneStarted(first)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: `${names.late},${names.playing}`, MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    await printSessionsAfter('when MiniDJ heard L', names.late, async () => { await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45); });
    first.kill(); await sleep(1000);
    // P plays through MiniDJ, which is muted, so that Scream is silent while P goes through MiniDJ.
    const p = play(playing); say(`P (${playing}) started: ${await toneStarted(p)}`);
    await printSessionsAfter('when MiniDJ heard P', names.playing, async () => { await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45); });
    await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    if (how === 'freeze') {
      // The freeze tool refuses outside a test run, and that leaves MiniDJ as it was.
      expect(runHelper(['test', 'freeze', '--exe', 'MiniDJ.exe', '--ms', '100'], jobHelper)).toEqual({ status: 1, json: { error: FREEZE_REFUSED } });
      expect((await routingNow(app)).holding).toBe(true);
    }
    const recording = runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '18', '--window-ms', '20'], 80000, jobHelper);
    await sleep(1500);
    // MiniDJ goes.
    let wentAt: number;
    let kill: TaskkillResult | null = null;
    if (how === 'quit') {
      const exited = app.waitForExit(); wentAt = Date.now();
      await app.main('__minidj.bus.command({ cmd: "quit" })');
      expect(await exited).toBe(0);
      expect(cableStateJob()).toBe('disabled');
    } else if (how === 'kill') {
      wentAt = Date.now();
      kill = spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
      await expect.poll(cableStateJob, { timeout: 5000 }).toBe('disabled');
    } else {
      freezer = freezeMiniDJ(FREEZE_MS);
      const frozen = await freezer.frozen; wentAt = frozen.atMs;
      say(`test freeze: ${JSON.stringify(frozen)}`);
      expect(frozen.frozen.length).toBeGreaterThan(0); expect(frozen.threads).toBeGreaterThan(0);
      await expect.poll(cableStateJob, { timeout: 8000 }).toBe('disabled');
    }
    const offMs = Date.now() - wentAt;
    // P stops; half a second later L starts again (for the freeze, while MiniDJ is still frozen).
    await sleep(Math.max(0, wentAt + P_STOPS_AFTER_MS[how] - Date.now()));
    const pStoppedAt = Date.now(); p.kill(); await sleep(500);
    const lStartedAt = Date.now(); const again = play(late); say(`L started again: ${await toneStarted(again)}`);
    const r = await recording; expect(r.status).toBe(0);
    const rec = r.json as GapRecording;
    const before = loudestBetween(rec, rec.startedAtMs, wentAt);
    const pBack = firstHeard(rec, { fromMs: wentAt });
    const between = loudestBetween(rec, pStoppedAt + 200, lStartedAt);
    const lBack = firstHeard(rec, { fromMs: lStartedAt });
    say(`MiniDJ ${how}: the cable read off ${offMs} ms after; P was first heard on Scream ${pBack === null ? 'never' : `${pBack - wentAt} ms after`}; L, started ${lStartedAt - wentAt} ms after, was first heard ${lBack === null ? 'never' : `${lBack - lStartedAt} ms after its start`}; before: ${before.windows} windows, loudest ${before.db.toFixed(1)} dB; between P and L: loudest ${between.db.toFixed(1)} dB`);
    expect(before.windows).toBeGreaterThanOrEqual(25); expect(before.db).toBeLessThan(-70);
    expect(between.db).toBeLessThan(-70);
    expect(pBack).not.toBeNull(); expect(pBack!).toBeLessThan(pStoppedAt); expect(pBack! - wentAt).toBeLessThan(5000);
    expect(lBack).not.toBeNull(); expect(lBack! - lStartedAt).toBeLessThan(5000);
    if (how !== 'freeze') {
      // That L's figure could have failed: Windows still remembered L's route. Switched on, the cable takes L by itself,
      // onto the cable itself, while Scream stays the default (so it is L's own route, not a default that moved).
      runJob('audio', 'cable', 'on'); await expect.poll(cableStateJob, { timeout: 15000 }).toBe('active');
      await expect.poll(() => onScreamJob(440), { timeout: 10000 }).toBeLessThan(-70);
      printSessions('with the cable switched on by the test', names.late);
      expect(defaultsNow().renderName).toContain('Scream');
      expect(activeDevices(names.late)).toEqual([expect.stringContaining('CABLE Input')]);
      runJob('audio', 'route', 'clear', '--exe', names.late);
      runJob('audio', 'cable', 'off'); await expect.poll(cableStateJob, { timeout: 15000 }).toBe('disabled');
    }
    if (how === 'quit') {
      // MiniDJ switched the cable off itself; its guard did nothing.
      expect(await app.guardLog()).not.toContain('cable-off');
    }
    if (how === 'kill') {
      say(`taskkill /F /T /IM MiniDJ.exe: ${kill!.error ? `could not run (${kill!.error.message})` : `exit ${kill!.status}`}: ${clip(`${kill!.stdout ?? ''}${kill!.stderr ?? ''}`.trim(), 2000)}`);
      expect(kill!.error).toBeUndefined(); expect(killedMiniDJ(kill!), 'taskkill ended MiniDJ itself').toBe(true);
      const ended = await Promise.race([app.waitForExit().then((code) => `exit code ${code}`), sleep(10000).then(() => null)]);
      say(`the app's process: ${ended ?? 'still running 10 s after the kill'}`); expect(ended).not.toBeNull();
      expect(guardEvents(await app.guardLog())).toContainEqual({ event: 'cable-off', reason: 'parent' });
    }
    if (how === 'freeze') {
      const done = await freezer!.done; freezer = null;
      say(`test freeze ended: exit ${done.status}, ${JSON.stringify(done.resumed)}`);
      expect(done.status).toBe(0); expect(done.resumed).not.toBeNull();
      const thawedAt = done.resumed!.atMs;
      // After the thaw MiniDJ takes the music back by its usual rules: it holds the cable again within 15 s and takes L, still playing.
      await expect.poll(async () => (await routingNow(app)).holding, { timeout: Math.max(2000, thawedAt + 15000 - Date.now()) }).toBe(true);
      const holdMs = Date.now() - thawedAt;
      say(`after the thaw: MiniDJ held the cable ${holdMs} ms after it`);
      expect(holdMs).toBeLessThan(15000);
      // MiniDJ is still muted (its probe measures after the mute, so it would read silence): L through MiniDJ shows as
      // Scream falling silent; unmuted, MiniDJ hears L and Scream plays MiniDJ's output.
      await printSessionsAfter('after the thaw, when Scream fell silent', names.late, async () => { await expect.poll(() => onScreamJob(440), { timeout: 15000 }).toBeLessThan(-70); });
      await app.dispatch({ id: 'music_mute', phase: 'down' });
      await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
      await expect.poll(() => onScreamLevelJob()).toBeGreaterThan(-30);
      const exited = app.waitForExit(); await app.main('__minidj.bus.command({ cmd: "quit" })'); await exited;
      expect(cableStateJob()).toBe('disabled');
      const events = guardEvents(await app.guardLog());
      expect(events).toContainEqual({ event: 'cable-off', reason: 'heartbeat' }); expect(events).not.toContainEqual({ event: 'cable-off', reason: 'parent' });
    }
    h = null; await app.close();
  } finally {
    if (freezer) {
      // A test that failed during the freeze: MiniDJ is ended by force (a suspended process can still be ended), and the freezer runs out by itself.
      spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { timeout: 15000, windowsHide: true });
      await Promise.race([freezer.done, sleep(FREEZE_MS + 30000)]);
    }
    await closeLeftOpen(h);
    for (const t of tones) t.kill();
    for (const name of [names.late, names.playing]) runHelper(['audio', 'route', 'clear', '--exe', name], jobHelper);
    // runHelper never throws, so nothing here can hide the test's own error.
    if (runHelper(['audio', 'cable', 'status'], jobHelper).json?.render?.state !== 'disabled') runHelper(['audio', 'cable', 'off'], jobHelper);
  }
}

test('MiniDJ quit: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(200000);
  await musicBackWhenGone('quit');
});

test('MiniDJ killed: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(200000);
  await musicBackWhenGone('kill');
});

test('MiniDJ frozen: a routed app is back on the speakers within five seconds, and so is one started while it is frozen; MiniDJ takes the music back when it thaws', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(200000);
  await musicBackWhenGone('freeze');
});
```

(The import from `../support/taskkill` becomes `killedMiniDJ, type TaskkillResult`; `spawnSync`'s result with `encoding: 'utf8'` is a `TaskkillResult`.)

- [ ] **Step 2: Change the workflow** (`.github/workflows/windows.yml`, the e2e job):
  - "Test the installed app": `timeout-minutes` **+10** (35 → 45 if nothing else changed it), and in its comment the sum of the tests' own limits in the fresh leg +10 minutes (about 26 → 36, plus what the streaming and loops/effects steps added): the three tests have 200 s each.
  - "Check which tests ran": add

```pwsh
          $quitGone = 'MiniDJ quit: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone'
          $killGone = 'MiniDJ killed: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone'
          $frozen = 'MiniDJ frozen: a routed app is back on the speakers within five seconds, and so is one started while it is frozen; MiniDJ takes the music back when it thaws'
```

    append `$quitGone, $killGone, $frozen` to the fresh and preinstalled `$passed` lists, and raise the declined leg's `$skipped` by 3 (10 → 13 if nothing else changed it); fresh and preinstalled keep their skipped counts. Extend the comment above the step: the three fail-open tests run in the managed legs.
- [ ] **Step 3: Verify**

Run: `npm run typecheck && npx playwright test --config playwright.e2e.config.ts --list`
Expected: types check; the list shows the three new titles in the file (they skip off Windows). Then push the branch with the session's attribution (the controller pushes, never to a pull request) and watch the Windows proofs run: every job green; in the fresh and preinstalled legs the three tests passed, each printing its figures; the declined leg skipped them. If a figure fails, record the run and what it showed as an amendment before changing anything.
- [ ] **Step 4: Commit**

```bash
git add tests/app/windows-e2e.spec.ts .github/workflows/windows.yml
git commit -m "Prove on the runner that quit, kill and a frozen MiniDJ give the music back within five seconds, also to an app started after MiniDJ has gone"
```

---

## Wave 4 (after wave 3)

### Task 4.1: Updates wired into MiniDJ, and the app tests

**Files:**
- Modify: `src/main/index.ts`, `src/main/testBridge.ts`
- Create: `tests/app/updates.spec.ts`

**Interfaces:**
- Consumes: `UpdateService` (Task 1.1), `updaterKind` (Task 2.1), `loadUpdater` (Task 3.1), `createTray(…, updates)` and `HudWindow(…, updates)` (Task 3.2), the `checkForUpdates` and `restartToUpdate` commands (Task 3.2).
- Produces: `globalThis.__minidj.updates` (test mode only), typed in `testBridge.ts` as `updates?: UpdateService`.

The wiring in `src/main/index.ts`, inside the ready callback:
- Right after `const helper = …` (before the `session-end` handler is registered):

```ts
// Updates from GitHub Releases: only in a packaged MiniDJ on Windows, or in a test run that asks for them
// (MINIDJ_UPDATE_URL, MINIDJ_FAKE_UPDATER). Nothing of the updater loads before the first check.
const kind = updaterKind({ packaged: app.isPackaged, platform: process.platform, env: process.env });
const updates = new UpdateService({
  load: kind.kind === 'off' ? null : (warn) => loadUpdater(kind, app, warn),
  log: (line) => log.write('info', line),
  requestQuit: () => quitAfterSteps('restart'),
});
```

- In the `session-end` handler, right after `sessionEnded = true;`: `updates.beforeQuit('session-end');` (before the cable is looked at; it only sets a flag and may log a line, which the handler's `flushSync` writes).
- `createTray(…, hud, updates)` and `new HudWindow(bus, link, current, quit, updates)` (keeping whatever arguments the merged code passes).
- A command listener: `checkForUpdates` → `void updates.checkNow()`, `restartToUpdate` → `updates.restartToUpdate()`.
- `quitAfterSteps` takes the kind of quit, returns whether it started one, and tells the update service after the steps, before `app.quit()`:

```ts
const quitAfterSteps = (kind: 'ordinary' | 'second-launch' | 'restart' = 'ordinary'): boolean => {
  if (quitting) return false;
  quitting = true;
  void shutdown.run().finally(() => {
    stepsDone = true;
    updates.beforeQuit(kind);
    app.quit();
  });
  return true;
};
```

  The `quit` command and `before-quit` call it with `'ordinary'` (also the default, so a call the streaming or loops/effects step added without an argument stays an ordinary quit); the second launch's `--quit` with `'second-launch'`. Because it returns at once while MiniDJ is quitting, a `--quit` that arrives during a quit (Setup's own, made when an update's Setup finds MiniDJ still on its way out) changes nothing and writes no "stays downloaded" line.
- After everything else is set up: `updates.start()`; and in test mode `globalThis.__minidj!.updates = updates;` beside `hud`.

- [ ] **Step 1: Write the failing app tests** `tests/app/updates.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FakeUpdaterRecord } from '../../src/main/update/fakeUpdater';
import type { UpdateState } from '../../src/main/update/updateService';
import { launchApp, type AppHandle } from '../support/launch';

// The stand-in updater (MINIDJ_FAKE_UPDATER, test mode only) finds 9.9.9 at a check and records each install with its
// switches. The fake helper routes Spotify, so that each quit has music to give back.
function rig() {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-updates-'));
  const state = join(dir, 'helper.json'); const updater = join(dir, 'updater.json'); const data = join(dir, 'data');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [{ pid: 10, exe: 'Spotify.exe', device: 'Speakers', deviceId: 'spk', active: true }], calls: [], defaultIsCable: false }));
  return {
    data,
    env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_UPDATER: updater, MINIDJ_USER_DATA: data },
    helper: () => JSON.parse(readFileSync(state, 'utf8')) as { cable: string; calls: string[][]; guardEnds?: string[] },
    record: () => JSON.parse(readFileSync(updater, 'utf8')) as FakeUpdaterRecord,
    log: () => readFileSync(join(data, 'minidj.log'), 'utf8'),
  };
}
const READY: UpdateState = { status: 'ready', version: '9.9.9', percent: null };
/** MiniDJ running with Spotify routed, and 9.9.9 downloaded. */
async function readyApp(r: ReturnType<typeof rig>): Promise<AppHandle> {
  const h = await launchApp({ env: r.env });
  await expect.poll(() => r.helper().calls.some((c) => c.join(' ') === 'audio route set --pid 10'), { timeout: 10000 }).toBe(true);
  await h.main('__minidj.updates.checkNow()');
  await expect.poll(() => h.main<UpdateState>('__minidj.updates.state'), { timeout: 10000 }).toEqual(READY);
  return h;
}

test('without a feed or a stand-in, updates are off', async () => {
  const h = await launchApp();
  try { expect(await h.main<UpdateState>('__minidj.updates.state')).toEqual({ status: 'off', version: null, percent: null }); } finally { await h.close(); }
});

test('Restart to update gives the music back first, then starts Setup silently with the restart switch and no test settings', async () => {
  const r = rig(); const h = await readyApp(r);
  try {
    // Chosen twice, then Quit at once (Review Focus 5): one quit, one Setup.
    const exited = h.waitForExit();
    await h.main('(__minidj.bus.command({ cmd: "restartToUpdate" }), __minidj.bus.command({ cmd: "restartToUpdate" }), __minidj.bus.command({ cmd: "quit" }))');
    expect(await exited).toBe(0);
    const installs = r.record().installs;
    expect(installs).toMatchObject([{ silent: true, forceRun: true, minidjVars: [], atQuit: false }]);
    expect(r.helper().cable).toBe('off'); expect(r.helper().calls.map((c) => c.join(' '))).toContain('audio route clear --pid 10');
    expect(r.helper().guardEnds).toEqual(['stopped']);
    // The guard was told to stand down, the last step of giving the music back, before Setup was started.
    const beat = join(r.data, 'guard.beat');
    expect(readFileSync(beat, 'utf8')).toBe('stop'); expect(Math.floor(statSync(beat).mtimeMs)).toBeLessThanOrEqual(installs[0]!.atMs);
    const log = r.log();
    for (const line of ['Update: found 9.9.9; downloading it', 'Update: 9.9.9 is downloaded; it installs when MiniDJ restarts or quits', 'Update: installing 9.9.9 now (Restart to update)']) expect(log).toContain(line);
    expect(log).not.toContain('installs as MiniDJ quits');
  } finally { await h.close(); }
});

test('an update that is ready installs as MiniDJ quits, without the restart switch', async () => {
  const r = rig(); const h = await readyApp(r);
  try {
    const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); expect(await exited).toBe(0);
    expect(r.record().installs).toMatchObject([{ silent: true, forceRun: false, minidjVars: [], atQuit: true }]);
    expect(r.helper().cable).toBe('off');
    expect(r.log()).toContain('Update: 9.9.9 installs as MiniDJ quits');
  } finally { await h.close(); }
});

test('a quit asked for by a second launch (--quit) installs nothing, and the log says the update stays downloaded', async () => {
  const r = rig(); const h = await readyApp(r);
  try {
    const exited = h.waitForExit();
    const second = await launchApp({ env: r.env, args: ['--quit'], expectExit: true });
    expect(second.exitCode).toBe(0); expect(await exited).toBe(0);
    expect(r.record().installs).toEqual([]);
    expect(r.helper().cable).toBe('off');
    expect(r.log()).toContain('Update: 9.9.9 stays downloaded: Setup or the uninstaller asked MiniDJ to quit');
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npm run build && xvfb-run -a npx playwright test tests/app/updates.spec.ts` — Expected: FAIL (`__minidj.updates` is undefined).
- [ ] **Step 3: Implement** the wiring above and the test bridge's type.
- [ ] **Step 4: Run** `npm run build && xvfb-run -a npx playwright test tests/app/updates.spec.ts tests/app/lifecycle.spec.ts tests/app/routing.spec.ts tests/app/guard.spec.ts` — Expected: PASS (the quits still give the music back as before). Then the whole check: `npm run typecheck && npm test && xvfb-run -a npm run test:app`.
- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts src/main/testBridge.ts tests/app/updates.spec.ts
git commit -m "Check GitHub Releases for updates and install one on Restart to update or at the next ordinary quit"
```

---

## Wave 5 (after wave 4)

### Task 5.1: Updates on the runner

The runner builds the next version, serves it from the runner itself, and updates the installed MiniDJ: Restart to update in the fresh and declined legs, update at quit in the preinstalled leg; the upgrade and the uninstall with MiniDJ running each start with an update downloaded, which must not install.

**Files:**
- Modify: `.github/workflows/windows.yml`, `tests/app/windows-e2e.spec.ts`

**Interfaces:**
- Consumes: Task 1.4 (`serveFolder`, `latestVersion`, `firstHeard`, `loudestBetween`), Task 3.1 (`STAGING_ID_SENT`; the build's `latest.yml` and `app-update.yml`), Task 4.1 (`__minidj.updates`, the `restartToUpdate` command), Task 3.3 (the spec as it stands).
- Produces: the two update test titles; the artifacts `MiniDJ-Setup` (now with `latest.yml`) and `MiniDJ-Setup-next`; the results file `windows-e2e-update-results.json`.

- [ ] **Step 1: The installer job** (`.github/workflows/windows.yml`):
  - After "Build the installer", a step:

```yaml
      # The runner's update (R8.3, R-u9): the same build packaged again with the next patch version and -e2e, into
      # dist-next/ with its own latest.yml. Never published: the e2e job serves it from the runner itself.
      - name: Build the installer of the next version
        timeout-minutes: 15
        shell: pwsh
        run: |
          $v = (Get-Content package.json -Raw | ConvertFrom-Json).version
          if ($v -notmatch '^(\d+)\.(\d+)\.(\d+)') { Write-Host "::error::cannot read the version '$v' in package.json"; exit 1 }
          $next = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)-e2e"
          Write-Host "the next version: $next (package.json has $v)"
          "MINIDJ_NEXT_VERSION=$next" >> $env:GITHUB_ENV
          npx electron-builder --win nsis --x64 --publish never "-c.extraMetadata.version=$next" "-c.directories.output=dist-next"
          exit $LASTEXITCODE
```

  - "Check the installer's size" becomes "Check both installers": for `dist` and `dist-next` each, exactly one `MiniDJ-Setup-*.exe`, at least the step's floor (80 MB today, or the floor the streaming step set), and a `latest.yml` whose first `version:` line names that installer (`MiniDJ-Setup-<version>.exe`); `dist`'s version is `package.json`'s and `dist-next`'s is `$env:MINIDJ_NEXT_VERSION`. Each failure is an `::error::` line and exit 1; success prints each name, size and version.
  - "Upload the installer": `path` becomes `dist/MiniDJ-Setup-*.exe` and `dist/latest.yml` (a list), so the artifact holds the installer and the `latest.yml` the owner attaches to a release.
  - After it, "Upload the installer of the next version": `actions/upload-artifact@v4`, `timeout-minutes: 5`, `name: MiniDJ-Setup-next`, `path` `dist-next/MiniDJ-Setup-*.exe` and `dist-next/latest.yml`, `retention-days: 14`, `if-no-files-found: error`.
  - The job's `timeout-minutes` **+15** (30 → 45).
- [ ] **Step 2: The e2e job:**
  - Job-wide `env`: `MINIDJ_E2E_NEXT: ${{ github.workspace }}\e2e-setup-next`, with a comment: the next version's installer and its `latest.yml`, which the spec serves as a local copy of a release.
  - After "Download the installer": "Download the installer of the next version" (`actions/download-artifact@v4`, `timeout-minutes: 5`, `name: MiniDJ-Setup-next`, `path: e2e-setup-next`). The install step's search (`MiniDJ-Setup-*.exe` in `e2e-setup`) still finds exactly one file: `latest.yml` does not match.
  - After "Show the state after the tests", three steps:

```yaml
      # An update from a local copy of a release (R-u9): Restart to update in fresh and declined, the update at quit in
      # preinstalled. The installed app is pointed at the next version's installer, served by the spec on 127.0.0.1.
      - name: Update MiniDJ from a local feed
        id: update
        if: always() && steps.install.outcome != 'skipped'
        timeout-minutes: 12
        env:
          MINIDJ_E2E_STEP: update
          MINIDJ_E2E_RESULTS: windows-e2e-update-results.json
        run: npx playwright test --config playwright.e2e.config.ts --grep "update from a local feed:"
      - name: Show the state after the update
        if: always() && steps.update.outcome != 'skipped'
        timeout-minutes: 2
        run: pwsh -NoProfile -File tests/windows/e2e-machine.ps1 -Action Show -Leg $env:MINIDJ_E2E_CABLE -Helper e2e-helper/minidj-helper.exe -Label 'after the update' -NoAppRunning
      # R-u16: the upgrade and the uninstall with MiniDJ running start with an update downloaded, so the installed
      # MiniDJ must be one the next version updates: the main build goes back on first. (The declined leg's own
      # upgrade step does that there.)
      - name: Put the main build back after the update
        if: always() && steps.update.outcome != 'skipped' && matrix.cable != 'declined'
        timeout-minutes: 8
        run: pwsh -NoProfile -File tests/windows/e2e-machine.ps1 -Action Install -Upgrade -Leg $env:MINIDJ_E2E_CABLE -Helper e2e-helper/minidj-helper.exe -Setup $env:MINIDJ_E2E_SETUP -Label 'the main build put back after the update'
```

  - "Run Setup again while MiniDJ plays (an upgrade)": `timeout-minutes` **+4** (8 → 12); "Uninstall MiniDJ silently while MiniDJ plays": **+3** (12 → 15); their comments say each now starts with an update downloaded, which must not install.
  - "Check which tests ran": add

```pwsh
          $updateRestart = 'update from a local feed: Restart to update installs the next version and starts it again'
          $updateQuit = 'update from a local feed: a downloaded update installs when MiniDJ quits'
```

    raise every leg's main-run `$skipped` by 2 (the two update tests skip there: fresh 3 → 5, preinstalled 5 → 7, declined 13 → 15 if nothing else changed them; the spec then has 18 tests, plus those the streaming and loops/effects steps added), and after the upgrade's check:

```pwsh
          $updatePassed = if ($env:MINIDJ_E2E_CABLE -eq 'preinstalled') { $updateQuit } else { $updateRestart }
          pwsh -NoProfile -File tests/windows/e2e-machine.ps1 -Action CheckResults -Leg $env:MINIDJ_E2E_CABLE -Helper e2e-helper/minidj-helper.exe -Results windows-e2e-update-results.json -Passed $updatePassed -Skipped 1 -Label 'the update from a local feed'
          if ($LASTEXITCODE -ne 0) { $failed++ }
```

  - "Upload the e2e results" gains `windows-e2e-update-results.json`; "Check that every result file was written" adds it to the files every leg must have.
  - The job's `timeout-minutes` **+30** (90 → 120).
- [ ] **Step 3: The spec** (`tests/app/windows-e2e.spec.ts`):
  - The header comment: `MINIDJ_E2E_NEXT` (the next version's installer and `latest.yml`), and `MINIDJ_E2E_STEP` may be `update`. Imports: `rmSync, writeFileSync` from `node:fs`; `serveFolder, latestVersion, type Feed` from `../support/feedServer`; `type UpdateState` from `../../src/main/update/updateService`; `STAGING_ID_SENT` from `../../src/main/update/loadUpdater`. `step`'s type gains `'update'`.
  - Move the checks of `the installer left the machine as it found it`, from `const s = run('audio', 'cable', 'status');` to its end, unchanged, into `function expectMachineAsAfterSetup(): void`, and call it there.
  - Helpers, after `MINIDJ_DATA`:

```ts
/** The next version's installer and its latest.yml, downloaded by the job: served as a local copy of a release. */
const NEXT_DIR = process.env.MINIDJ_E2E_NEXT ?? '';
/** The next version: the first version line of the next build's latest.yml. */
function nextVersion(): string {
  const v = latestVersion(readFileSync(join(NEXT_DIR, 'latest.yml'), 'utf8'));
  if (!v) throw new Error(`no version line in ${join(NEXT_DIR, 'latest.yml')}`);
  say(`the next version: ${v}`);
  return v;
}
/** The version of the installer the job runs by hand (MINIDJ_E2E_SETUP is MiniDJ-Setup-<version>.exe). */
function setupVersion(): string {
  const m = /^MiniDJ-Setup-(.+)\.exe$/i.exec(basename(process.env.MINIDJ_E2E_SETUP ?? ''));
  if (!m) throw new Error(`no version in the installer's name ${process.env.MINIDJ_E2E_SETUP}`);
  return m[1]!;
}
/** The version Windows lists for MiniDJ under Apps (its uninstall entry); null when there is none. */
const uninstallVersion = (): string | null => powershell('the uninstall entry', "Get-ChildItem -LiteralPath 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } | Where-Object { $_.DisplayName -like 'MiniDJ*' } | ForEach-Object { $_.DisplayVersion }").split(/\r?\n/)[0]?.trim() || null;
/** The image names of the running processes. */
function runningImages(): string[] {
  const r = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return (r.stdout ?? '').split(/\r?\n/).map((l) => /^"([^"]+)"/.exec(l)?.[1] ?? '').filter(Boolean);
}
/** Setup, run by hand or by the updater, the uninstaller and its temporary copy. */
const INSTALLER_IMAGE = /^(minidj-setup.*|uninstall minidj|un_a|au_)\.exe$/i;
const runningNow = () => { const images = runningImages(); return { minidj: images.some((n) => n.toLowerCase() === 'minidj.exe'), installer: images.some((n) => INSTALLER_IMAGE.test(n)) }; };
const logSize = (file: string) => (existsSync(file) ? readFileSync(file).length : 0);
/** What was added to `file` after its first `from` bytes. */
const logSince = (file: string, from: number) => (existsSync(file) ? readFileSync(file).subarray(from).toString('utf8') : '');
/** This process's environment without MiniDJ's test settings: a MiniDJ started with it runs as a person's does. */
const personEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^MINIDJ_/i.test(k)));
/** Asks the running MiniDJ to check, and waits up to 120 s for the next version to be downloaded. */
async function updateReady(app: AppHandle, next: string): Promise<void> {
  await app.main('__minidj.updates.checkNow()');
  await expect.poll(async () => { const s = await app.main<UpdateState>('__minidj.updates.state'); say(`update: ${JSON.stringify(s)}`); return s; }, { timeout: 120000, intervals: [2000] }).toEqual({ status: 'ready', version: next, percent: null });
}
/** MiniDJ asked the feed only for latest.yml and the installer (with `installer`, the installer was asked for), and every request carried the fixed staging id or none (R-u17). */
function expectFeedRequests(feed: Feed, next: string, o: { installer: boolean }): void {
  const installer = `/MiniDJ-Setup-${next}.exe`;
  say(`the feed was asked for: ${feed.requests.map((r) => `${r.method} ${r.path}${r.headers['x-user-staging-id'] ? ` (x-user-staging-id ${r.headers['x-user-staging-id']})` : ''}`).join(', ') || 'nothing'}`);
  expect(feed.requests.filter((r) => r.path !== '/latest.yml' && r.path !== installer)).toEqual([]);
  expect(feed.requests.some((r) => r.path === '/latest.yml')).toBe(true);
  if (o.installer) expect(feed.requests.some((r) => r.path === installer)).toBe(true);
  expect(feed.requests.filter((r) => (r.headers['x-user-staging-id'] ?? STAGING_ID_SENT) !== STAGING_ID_SENT)).toEqual([]);
}
```

  - `musicBackWhile(action)`: before the tone starts, `const next = nextVersion(); const feed = await serveFolder(NEXT_DIR);`; the tone's `--seconds 170` becomes `290` (the wait for the update can take 120 s more); the launch's `env` gains `MINIDJ_UPDATE_URL: feed.url`; once MiniDJ holds the cable and is muted, before `const t0 = Date.now()`, `await updateReady(app, next);`. After the existing checks:

```ts
    // The update MiniDJ had downloaded must not install after Setup or the uninstaller asked MiniDJ to quit. NSIS runs
    // one installer at a time, so a second Setup started by mistake could stop by itself and leave this looking right:
    // MiniDJ's log line is required as well.
    await sleep(Math.max(0, start + 45000 - Date.now()));
    const left = runningNow(); say(`45 s after the ${action} started: MiniDJ running ${left.minidj}, an installer running ${left.installer}`);
    expect(left).toEqual({ minidj: false, installer: false });
    if (action === 'upgrade') { const v = uninstallVersion(); expect(v).toBe(setupVersion()); expect(v).not.toBe(next); }
    else { expect(existsSync(exe)).toBe(false); expect(uninstallVersion()).toBeNull(); }
    expect(logSince(logFile, logFrom)).toContain(`Update: ${next} stays downloaded: Setup or the uninstaller asked MiniDJ to quit`);
    expectFeedRequests(feed, next, { installer: false });
```

    Its `finally` becomes:

```ts
  } finally {
    for (const b of background) await b.stop();
    // A MiniDJ still running here belongs to a test that failed before Setup or the uninstaller asked it to quit. It
    // is ended by force: an ordinary quit (closing it) would install the downloaded update beside the next job steps.
    if (runningNow().minidj) spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { timeout: 15000, windowsHide: true });
    await closeLeftOpen(h);
    tone.kill();
    await feed.close();
  }
```

    Both tests' `test.setTimeout(180000)` become `300000`.
  - At the end of the file, the update tests:

```ts
/** The routed player of the update tests: a copy of the job's helper under a name of its own, which the settings file below names too. */
const UPDATE_EXE = 'minidj-e2e-update.exe';

// An update from a local copy of a release. The installed MiniDJ runs in test mode with its usual data folder and
// MINIDJ_UPDATE_URL pointing at the spec's feed; what the MiniDJ that Setup starts does (not in test mode, without a
// test driver) is read from outside: its log, the registry, its processes and the cable. That MiniDJ is an ordinary
// packaged copy, so a minute after it starts it checks GitHub as any copy does: its log may then say
// `Update: no release is published yet` (or name a real release), which nothing here relies on.
async function updateFromFeed(how: 'restart' | 'quit'): Promise<void> {
  const next = nextVersion();
  const feed = await serveFolder(NEXT_DIR);
  const settingsFile = join(MINIDJ_DATA, 'settings.json');
  const settingsBefore = existsSync(settingsFile) ? readFileSync(settingsFile) : null;
  const logFile = join(MINIDJ_DATA, 'minidj.log');
  const beatFile = join(MINIDJ_DATA, 'guard.beat');
  const player = playerCopy(UPDATE_EXE);
  const tone = spawn(player, ['test', 'tone', '--hz', '440', '--seconds', '600'], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    // A person's settings file, so that the MiniDJ Setup starts routes the tone player; every other setting takes its default.
    mkdirSync(MINIDJ_DATA, { recursive: true });
    writeFileSync(settingsFile, JSON.stringify({ version: 2, routedApps: [UPDATE_EXE] }));
    say(`test tone (${player}) started: ${await toneStarted(tone)}`);
    expect(onScreamJob(440)).toBeGreaterThan(-45);
    const logFrom = logSize(logFile);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_USER_DATA: '', MINIDJ_UPDATE_URL: feed.url, MINIDJ_ROUTED_APPS: UPDATE_EXE, MINIDJ_INPUT_MATCH: 'CABLE Output' } });
    const app = h;
    if (managed) {
      // Through MiniDJ, which is muted: Scream plays only what comes straight from the tone.
      await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
      await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
      await app.dispatch({ id: 'music_mute', phase: 'down' }); await expect.poll(() => onScreamJob(440)).toBeLessThan(-70);
    }
    await updateReady(app, next);
    const recording = managed ? runHelperAsync(['test', 'gaps', '--loopback', 'Scream', '--hz', '440', '--seconds', '20', '--window-ms', '20'], 80000, jobHelper) : null;
    await sleep(1500);
    const exited = app.waitForExit(); const wentAt = Date.now();
    await app.main(how === 'restart' ? '__minidj.bus.command({ cmd: "restartToUpdate" })' : '__minidj.bus.command({ cmd: "quit" })');
    expect(await exited).toBe(0); h = null;
    if (recording) {
      // The music is back on Scream within five seconds of the command, measured to 20 ms.
      const r = await recording; expect(r.status).toBe(0); const rec = r.json as GapRecording;
      const before = loudestBetween(rec, rec.startedAtMs, wentAt); const back = firstHeard(rec, { fromMs: wentAt });
      say(`${how}: the tone was first heard on Scream ${back === null ? 'never' : `${back - wentAt} ms after the command`} (before it: ${before.windows} windows, loudest ${before.db.toFixed(1)} dB)`);
      expect(before.windows).toBeGreaterThanOrEqual(25); expect(before.db).toBeLessThan(-70);
      expect(back).not.toBeNull(); expect(back! - wentAt).toBeLessThan(5000);
    }
    if (how === 'restart') {
      // Within 180 s Setup has installed the next version and started it, and the new MiniDJ wrote its start line.
      const startLine = ` INFO MiniDJ ${next} started on win32`;
      await expect.poll(() => {
        const v = uninstallVersion(); const now = runningNow(); const started = logSince(logFile, logFrom).includes(startLine);
        say(`after Restart to update: the uninstall entry reads ${v ?? 'nothing'}; MiniDJ running ${now.minidj}; its start line ${started ? 'written' : 'not yet'}`);
        return v === next && now.minidj && started;
      }, { timeout: 180000, intervals: [2000] }).toBe(true);
      const startedAt = logSince(logFile, logFrom).indexOf(startLine);
      if (managed) {
        // It takes its routed app from settings.json, holds the cable within 60 s and takes the tone: the tone is in the
        // cable's recording side, and Scream plays MiniDJ's output.
        await expect.poll(() => logSince(logFile, logFrom).indexOf('Routing: took hold of the cable', startedAt) > startedAt, { timeout: 60000, intervals: [2000] }).toBe(true);
        expect(cableStateJob()).toBe('active');
        await expect.poll(() => runJob('test', 'listen', '--capture', 'CABLE Output', '--hz', '440', '--seconds', '2').toneDb as number, { timeout: 30000 }).toBeGreaterThan(-45);
        await expect.poll(() => onScreamLevelJob(), { timeout: 15000 }).toBeGreaterThan(-30);
        expect(guardsWatching(beatFile)).toHaveLength(1);
      } else {
        // An update leaves a no alone: the cable stays on, on every endpoint, and no guard is started.
        await sleep(10000);
        expectEveryEndpoint('active');
        expect(guardsWatching(beatFile)).toEqual([]);
        expect(onScreamJob(440)).toBeGreaterThan(-45);
      }
      // Asked to quit as Setup asks, it quits cleanly.
      const q = spawnSync(exe, ['--quit'], { encoding: 'utf8', timeout: 30000, windowsHide: true, env: personEnv() });
      say(`MiniDJ.exe --quit: exit ${q.status}`); expect(q.status).toBe(0);
      await expect.poll(() => runningNow().minidj, { timeout: 20000 }).toBe(false);
      const log = logSince(logFile, logFrom);
      say(`MiniDJ's log, as written in this test:\n${log.trim()}`);
      for (const line of [`Update: found ${next}; downloading it`, `Update: ${next} is downloaded; it installs when MiniDJ restarts or quits`, `Update: installing ${next} now (Restart to update)`]) expect(log).toContain(line);
      expect(log.indexOf('A second launch asked MiniDJ to quit (--quit)', startedAt)).toBeGreaterThan(startedAt);
      if (managed) expect(log.indexOf('Routing: let go of the cable: MiniDJ is quitting', startedAt)).toBeGreaterThan(startedAt);
      // Only the new MiniDJ's quit: the old one's Restart to update may run past the steps' limit (Setup starts all the same).
      expect(log.slice(startedAt)).not.toContain('Shutdown: the steps did not finish');
    } else {
      // Within 180 s the update has installed and no installer is left running; no MiniDJ was started (R-u20).
      await expect.poll(() => {
        const v = uninstallVersion(); const now = runningNow();
        say(`after the quit: the uninstall entry reads ${v ?? 'nothing'}; an installer running ${now.installer}`);
        return v === next && !now.installer;
      }, { timeout: 180000, intervals: [2000] }).toBe(true);
      await sleep(5000);
      expect(runningNow().minidj).toBe(false);
      const log = logSince(logFile, logFrom);
      say(`MiniDJ's log, as written in this test:\n${log.trim()}`);
      expect(log).toContain(`Update: ${next} installs as MiniDJ quits`);
      expect(log).not.toContain(` INFO MiniDJ ${next} started`);
    }
    if (managed) expect(cableStateJob()).toBe('disabled'); else expectEveryEndpoint('active');
    await expect.poll(() => onScreamJob(440), { timeout: 10000 }).toBeGreaterThan(-45);
    expectMachineAsAfterSetup();
    expectFeedRequests(feed, next, { installer: true });
  } finally {
    // A MiniDJ still running here belongs to a test that failed: it is ended by force, because an ordinary quit
    // (closing it) would install the downloaded update beside the next job steps.
    if (h || runningNow().minidj) spawnSync('taskkill', ['/F', '/T', '/IM', 'MiniDJ.exe'], { timeout: 15000, windowsHide: true });
    await closeLeftOpen(h);
    tone.kill();
    runHelper(['audio', 'route', 'clear', '--exe', UPDATE_EXE], jobHelper);
    if (settingsBefore === null) rmSync(settingsFile, { force: true }); else writeFileSync(settingsFile, settingsBefore);
    await feed.close();
  }
}

test('update from a local feed: Restart to update installs the next version and starts it again', async () => {
  test.skip(step !== 'update' || leg === 'preinstalled', 'its own job step (MINIDJ_E2E_STEP=update), in the fresh and declined legs');
  test.setTimeout(540000);
  await updateFromFeed('restart');
});

test('update from a local feed: a downloaded update installs when MiniDJ quits', async () => {
  test.skip(step !== 'update' || leg !== 'preinstalled', 'its own job step (MINIDJ_E2E_STEP=update), in the preinstalled leg');
  test.setTimeout(420000);
  await updateFromFeed('quit');
});
```

- [ ] **Step 4: Verify**

Run: `npm run typecheck && npx playwright test --config playwright.e2e.config.ts --list`
Expected: types check; the list shows both update titles. Push (the controller) and watch the Windows proofs run: the installer job builds both installers, uploads `MiniDJ-Setup` (installer and `latest.yml`) and `MiniDJ-Setup-next`; in each leg the update step passes one update test and skips the other; the managed legs put the main build back, and their upgrade and uninstall with MiniDJ running pass with the update downloaded and not installed; "Check which tests ran" passes in every leg. A failure: record the run and what it showed as an amendment before changing anything.
- [ ] **Step 5: Commit**

```bash
git add .github/workflows/windows.yml tests/app/windows-e2e.spec.ts
git commit -m "Prove an update from a local copy of a release on the runner, with the music given back while it installs"
```

---

## Wave 6: the hand-over (the controller)

### Task 6.1: Version 0.2.0, the green run and the documents

**Files:**
- Modify: `package.json`, `package-lock.json` (the version), `README.md`, `docs/preview-checklist.md`, `docs/windows-proofs.md`, this plan (its amendments), `docs/superpowers/plans/2026-11-30-minidj-updates-runner-tests.md` (one line at its top)

- [ ] **Step 1: The version** (R-u13): `npm version 0.2.0 --no-git-tag-version`; commit "Make Build 1 version 0.2.0". The runner's next version becomes `0.2.1-e2e` by itself.
- [ ] **Step 2: The green run.** Push; wait for CI (Linux and Windows) and the Windows proofs (the proofs, the installer and all three e2e legs) to pass on one commit. Note the run numbers and ids, the commit, the machine image, and the figures each new test printed. No release is created, and no pull request is opened.
- [ ] **Step 3: `README.md`**, in plain words:
  - **Status:** Build 1; what it does (Spotify through MiniDJ with the keypad, loops and effects, Go Live, as those steps' hand-overs describe); it is not signed; it now updates itself.
  - **Installing:** the `MiniDJ-Setup` artifact also holds `latest.yml`, which friends can ignore.
  - A section **Updates** for friends: MiniDJ looks at its GitHub Releases a minute after it starts and every six hours; the menu item in the tray and the HUD's menu (Check for updates, then its other states) and ` · update ready` on the tray tooltip; a newer version downloads by itself (about 110 MB) and installs when you choose **Restart to update to …** or the next time you quit MiniDJ; nothing installs while MiniDJ runs, nor when Setup or the uninstaller closes it, nor when Windows shuts down; Spotify plays through the speakers while Setup runs (about half a minute, with no window and no tray icon), and the new MiniDJ takes it back; the settings and the VB-CABLE choice stay as they were, and an update never installs VB-CABLE (run Setup by hand for that); updates are checked against the checksum published with them but are not signed; nothing about you or your PC is sent; the first preview (0.1.0) cannot update itself: install Build 1 over it once.
  - A section **Publishing an update** for the owner: raise the version in `package.json`, push, wait for a green Windows proofs run, take its `MiniDJ-Setup` artifact, create a GitHub release tagged `v<version>`, not marked pre-release, with `MiniDJ-Setup-<version>.exe` and `latest.yml` attached; installed copies find it within six hours, or a minute after their next start; a pre-release reaches only copies that are pre-releases themselves.
  - **What is in Build 1:** a short list of everything Build 1 does, and what comes in Build 2 (the decks).
  - The tray's menu description gains the update item.
- [ ] **Step 4: `docs/preview-checklist.md` becomes the Build 1 checklist.** Title "MiniDJ Build 1 checklist"; everything only a PC can show, in the order a friend would try it, the earlier items kept (and the loops/effects and streaming items those steps added), with these added or changed:
  - Before any release: the tray and HUD menus show **Check for updates**; choosing it shows **No update available · check again** within a few seconds.
  - After the owner publishes a release: within a minute of starting MiniDJ the menu offers **Restart to update to …** and the tray tooltip ends with "update ready"; choosing it keeps Spotify playing through the speakers, the tray icon goes for about half a minute, and MiniDJ comes back by itself with the new version and takes Spotify back. Write down whether Windows showed "Windows protected your PC" for it (it is expected not to).
  - Quitting with an update ready: the next start is the new version, and Spotify was never silent.
  - If you said no to VB-CABLE, an update does not ask again and installs no driver (no Windows prompt).
  - Item 17 (freeze) made precise: in Resource Monitor's CPU tab, tick every MiniDJ.exe and choose Suspend Process (leave `minidj-helper.exe` alone); within five seconds Spotify plays through the speakers; start a second music app or video now and check it plays on the speakers too; Resume Process on every MiniDJ.exe: within about fifteen seconds MiniDJ takes Spotify back and the HUD says PLAYING.
  - The hand-over notes: what the runner proved (adding the three fail-open tests and the update) and what only a PC can show; the known limits (an update is not signed, Windows may still warn about a Setup downloaded with a browser).
- [ ] **Step 5: `docs/windows-proofs.md`:** a section "Build 1: updates and the full runner tests" with the run (number, id, commit, image) and, in plain words with figures: for quit, kill and freeze in both managed legs, the cable off, P back and L back in ms (and the freeze's hold after the thaw); the update in each leg (time to ready, the install, the new MiniDJ's start, the tone back in ms); the upgrade and the uninstall with an update downloaded (no install 45 s later, the log line); the staging id the feed saw; and that the MiniDJ Setup started checked GitHub a minute after it started, as every copy does (what its log said then). Then the final table of section 9's runner tests, each with what proves it and the run that showed it:

  | Section 9's runner test | Proven by | Run |
  | --- | --- | --- |
  | The keyboard hook with synthetic key presses | proofs P13 to P16, P19, P20; e2e `keypad keys work with another window in front, and only when armed` (and the loops/effects step's Enter-layer test) | |
  | Installing the cable, with default devices unchanged afterwards | e2e `the installer left the machine as it found it` (the fresh leg's Setup installs the cable) and the job's "Check the defaults with the cable on" | |
  | A helper playing a tone is routed to the cable and its sound arrives in MiniDJ | proof P3; e2e `a routed app plays through MiniDJ` | |
  | Fail-open: MiniDJ quit | e2e `MiniDJ quit: …` | |
  | Fail-open: MiniDJ killed | e2e `MiniDJ killed: …` (and `a routed app plays through MiniDJ, and survives MiniDJ being killed`) | |
  | Fail-open: MiniDJ frozen | e2e `MiniDJ frozen: …` | |
  | The same with the helper started only after MiniDJ has gone | the second half of each of the three above (proof P6 for the helper alone) | |
  | A real quick tunnel with a listener connecting through it | the streaming step's runner test (its row filled by that step, R-u14) | |
  | The installer build and a launch of the packaged app | the installer job; every e2e test launches the installed MiniDJ | |
  | (Section 8) The app updates itself from GitHub Releases | e2e `update from a local feed: …` (both), the upgrade and the uninstall with an update downloaded | |

  Update "What this does not prove": a frozen MiniDJ is now shown with MiniDJ itself; updates were tried from a local copy of a release, not from GitHub; an update on a PC without VB-CABLE, and whether Windows warns about an update's Setup, are on the checklist.
- [ ] **Step 6: The plans:** this plan's "Amendments made during execution" (every change, with its run); at the top of `docs/superpowers/plans/2026-11-30-minidj-updates-runner-tests.md`, the line `> Replaced by 2026-12-01-minidj-updates-runner-tests.md, which builds on the design 2026-12-01-minidj-updates-runner-tests-design.md; its rulings R8.1 to R8.3 hold.`
- [ ] **Step 7: Commit** — "Hand over Build 1: updates in the README, the Build 1 checklist and the runner's final results".

---

## Amendments made during execution

- **Pre-flight (before execution).** A fresh reader scanned the whole plan against the design, the code at commit 05ecaa5 and the libraries' own source (electron-updater 6.8.11, electron-builder 26.18.0) and found ten points, none blocking. Separately, every test in this plan was type-checked against stubs of the planned interfaces (with electron-updater 6.8.11's types: its `NsisUpdater` is assignable to `UpdaterLike` as it is); the unit tests of Tasks 1.1, 1.2, 1.3, 1.4, 2.1, 3.1 and 3.2 and the Linux app tests of Task 4.1 passed against scratch implementations of the stated rules, with the whole unit suite and the quit-related app tests still green; the freeze tool's Windows calls passed `cargo check` with the existing features; and with `electron-updater` in `dependencies` the main bundle keeps only a dynamic `import("electron-updater")`. Changes made: `checkNow()` marks `checking` before its first `await`; a Setup that fails to start after `install()` said yes (electron-updater starts it without waiting) is logged as `could not start Setup` (a new Task 1.1 test); a failed update test ends MiniDJ by force, so that no ordinary quit installs the update beside the next job steps; `musicBackWhile`'s tone plays 290 s; the Restart test's shutdown check reads only the new MiniDJ's lines; the new MiniDJ's own GitHub check is said in the spec and the hand-over; `quitAfterSteps` defaults to an ordinary quit; Task 1.3 adds the Windows target before its check; the fail-open tests' remembered-route check also requires Scream to stay the default and L's active session to be on the cable; their `finally` uses calls that cannot throw.
- **R-u18, as the controller ruled during execution.** Whether a quit installs is decided when its shutdown steps end, so an update whose download ends while an ordinary quit gives the music back installs at that quit (builder U4 added the app test). Review Focus 1 and R-u18 now say so; the fix wave's M1 adds that a `--quit` during the steps decides the quit as a `--quit`.
- **The runner's fail-open checks, as the runs showed.** Test changes only: MiniDJ's own figures (the cable off, P back, L back) were within their limits in every one of these runs.
  - Runs 46579372820 (#87) and 46581232377 (#91): P's last sound was still heard 200 ms and more after P was told to stop. The test now stops P once its process has ended, then waits a second before starting L, with silence required over that second's last half (c5708e8, 24896ef; R-u21's schedule, one number changed).
  - Run 46593726141 (#100): the silence check counted a window that ran past L's start. It now counts only windows that end before L starts (7aaed53).
  - Run 46597875052 (#103): after a silence the recorder can place the first sound up to 50 ms early (its read slack), so each silence check ends 50 ms plus a window before the next start (9705012, R-c-t2).
  - Runs 46597875052 (#103), 46600895661 (#104) and 46603872865 (#107): Windows made the re-enabled cable the default again before the remembered-route check, and in #107 kept it the default although the helper made Scream the default every second for 20 s. The check now puts Scream back first (9705012, e9c6846). When Windows keeps the cable the default, the quit and kill tests leave out only that one check and say so in the log (0a1349e, R-c-t4).
- **The workflow.** One Windows proofs run at a time per branch: a started run finishes, and only the newest waiting push runs next (7a107c6, after a first try at 4fc88a2 that cancelled started runs; R-c-ci1). The e2e job's limit, 220 minutes, stays above the sum of its steps' limits (208 minutes in the preinstalled leg; R-c-ci2). The "Check which tests ran" lists hold every runner test of Build 1: of the main run's 26 tests, fresh 21 passed and 5 skipped, preinstalled 19 and 7, declined 9 and 17.
- **The green run.** Windows proofs run 46608218623 (#108), on 0a1349e, passed all five jobs, and CI run 46608218741 (#171) passed on the same commit. `docs/windows-proofs.md` has its figures.
- **Parked for the next build (R-c-t5).** Run #108 showed that the freeze test's "held the cable after the thaw" figure (36 ms and 26 ms) and its 15 s check read MiniDJ's state from before the freeze, which still named P, so they cannot fail. The take-back is checked for real by what follows (Scream silent within 15 s of the thaw: about 6.4 s in fresh and 4.1 s in preinstalled, then MiniDJ hearing L once unmuted). The fix is to wait for a take-hold made after the thaw, for example the log's `Routing: took hold of the cable` after it, or the state first showing the cable lost. Also not shown by the run: the update-started MiniDJ's first GitHub check (it was asked to quit before a minute had passed), and the time an update at quit took to install (the test first looked 17.5 s after the quit, when it was done).

## Whole-step review and its fix wave

The whole-step review of this step (at b66fe6d, Task 5.1 left out) found nothing Critical, one Important finding that is older than this step, and seven Minor ones. The fix wave, on top of ed81dff:

- **I1 (Important): the helper ran its other test commands for anyone.** Every `minidj-helper test …` command now refuses outside a test run (exit 1, `{"error":"test <name> runs only in a test run (MINIDJ_TEST=1)"}`; test freeze's message unchanged), and the Windows dispatch asks again. The runner's test commands get `MINIDJ_TEST=1`, and only they: the e2e spec, the proofs, setup-audio.ps1's recording check and test muted-capture's own tone. The keypad test checks on the runner that the installed helper refuses its key witness and key presses outside a test run.
- **M1: a `--quit` during another quit's steps let the update's Setup start.** Such a `--quit` now decides that quit as a `--quit`: nothing installs, and the log says the update stays downloaded. One that comes after the steps, before the app's quit event, still turns installing at quit off. Two Linux app tests hold the steps at the cable's switch-off while a second launch asks MiniDJ to quit, after Quit MiniDJ and after Restart to update.
- **M2: with only pre-releases published, a copy that is not one said "Update check failed".** electron-updater's wrapped 404 for `releases/latest` now counts as nothing published; a network or server failure on that request still counts as a failure. A unit test drives electron-updater 6.8.11's own GitHub provider.
- **M3: the cast in `loadUpdater` hid whether electron-updater still fits.** Removed: the type check now covers it.
- **M4: a check or download that hangs left the menu greyed for the run.** A check unsettled after 5 minutes, and a download that tells nothing for 10 minutes, count as failed (state error, logged once); a check that settles late changes nothing.
- **M5: a check could start during the shutdown steps.** Every quit now begins with `updates.quitBegins()`: the schedule stops and the menu starts no check.
- **M6: about 1 s to show Scream silent before MiniDJ went.** The fail-open tests' recording starts 3 s ahead and runs 19.5 s; the update test's recording also leads by 3 s.
- **M7: nits.** The unit test title says it covers a download that ends after the steps; Review Focus 1, R-u18 and R-u21 say what holds now; the installer's header says an update never installs VB-CABLE.
- **The review's recommendation 4.** The log is written at once after the update decision, so "{v} installs as MiniDJ quits" is in the file before the update's Setup starts.
- **The builders' rulings the review did not accept.** U3-a's cast is gone (M3); U4's "the schedule is not stopped when a quit begins" is fixed (M5).

Rulings made in the fix wave, each with what it costs if it is wrong:

- **F1 A check already under way when a quit begins goes on; only new checks are refused.** Otherwise M5 would undo R-u18. An updater that finishes loading during the steps is used; one that finishes after the quit was decided is not kept. *Cost if wrong:* a check asked for just before a quit can still load electron-updater and download during the steps, as before.
- **F2 The time limits are 5 minutes for a check and 10 minutes without word for a download.** *Cost if wrong:* on a stalled link the menu says "Update check failed · try again" a little early or late; the next check meets electron-updater's request still under way and is timed again.
- **F3 A `--quit` after the steps counts until the app's quit event.** At that event electron-updater starts an ordinary quit's Setup; after it, a `--quit` (that Setup's own, or another) changes nothing. *Cost if wrong:* a `--quit` that lands during the quit event itself still meets the update's Setup, the leftover risk the review left with R-u4.
- **F4 Every helper command is listed by name as a test command or not (`Command::test_hook`).** A new command must be put on one side to compile. *Cost if wrong:* none worth naming.
- **F5 The runner's helper calls take `MINIDJ_TEST=1` from their first argument being `test`, and lose it otherwise.** *Cost if wrong:* a helper call outside `test` that relied on inheriting `MINIDJ_TEST` would not get it; none does today.

Left for the runner: the installed release helper refusing outside a test run, every test command working with `MINIDJ_TEST=1` on Windows (the proofs, the set-up and all three e2e legs), the freeze test's refusal check, and the new recording leads. The review's recommendations 6 (the gap between P and L, from the new logs) and 7 (whether MiniDJ's Setup outlives MiniDJ in the runner's job) are for the next runs.
