> Replaced by 2026-12-01-minidj-updates-runner-tests.md, which builds on the design 2026-12-01-minidj-updates-runner-tests-design.md; its rulings R8.1 to R8.3 hold.

# MiniDJ Updates and the Full Windows Runner Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 8: an installed MiniDJ checks GitHub Releases for a newer version, downloads it in the background and installs it when the user restarts it (giving Spotify back to the speakers first, as any quit does); and the Windows runner proves every test design section 9 lists, including a frozen MiniDJ and a music app started only after MiniDJ has gone. Build 1 is then handed over.

**Architecture:** `electron-updater`'s NSIS updater with the GitHub provider (`chmone/MiniDJ`); electron-builder writes `app-update.yml` into the app and `latest.yml` beside the installer, and still publishes nothing (`--publish never`). An `UpdateService` in the main process checks, downloads, and exposes the state; installing is MiniDJ's ordinary quit followed by the updater's silent Setup, which already switches the cable off first. In test mode a local feed replaces GitHub. The runner builds a second installer with a higher version, serves it locally, and updates an installed copy. A helper test command freezes a process, so MiniDJ itself can be frozen on the runner.

**Tech Stack:** As before, plus `electron-updater` (pinned). Rust helper: `test freeze`.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`, sections 8 ("The app checks GitHub Releases for a newer version and updates itself"; "Test builds are delivered as workflow artifacts. A public release is created only when the owner says so"), 9 (the Windows runner tests), 11 step 8.

## Global Constraints

- **No public release is created** by this work; installers stay workflow artifacts. The updater reads `https://github.com/chmone/MiniDJ/releases` and finds nothing until the owner publishes one.
- **Installing an update never leaves Spotify silent:** it is a normal quit (the shutdown steps give the music back), then Setup run silently (which switches the cable off first, as `customCheckAppRunning` does), then the new MiniDJ starts and takes Spotify back.
- MiniDJ never restarts itself to update without the user asking: a downloaded update installs when the user chooses `Restart to update`, or at the next ordinary quit.
- The installer is not code-signed; the updater must not refuse an unsigned update (no publisher check), and it accepts an update only if its SHA-512 matches `latest.yml`, as electron-updater does by default.
- Section 9's Windows runner tests, all required: the keyboard hook with synthetic key presses; installing the cable with default devices unchanged afterwards; a helper playing a tone routed to the cable and its sound arriving in MiniDJ; fail-open — with that helper routed, MiniDJ quit, then killed, then frozen, each time the helper's tone on the normal device within five seconds, and the same with the helper started only after MiniDJ has gone; a real quick tunnel with a listener connecting through it; the installer build and a launch of the packaged app.
- Unchanged project rules (Spotify never silent; test hooks only in test mode; app tests through `launch.ts` with 2 s margins and `finally`; no listener addresses or user name in state, logs or files; plain-words documents; runner results with run numbers; commit per task; no model names).

## Review Focus

1. **No internet, GitHub down, or a `latest.yml` that is malformed or names a lower version.** Expected: nothing shown, nothing installed, a log line at most once per start; MiniDJ unaffected. Pinned in Task 1.
2. **A download cut off half-way, or a file whose checksum does not match.** Expected: nothing installed; tried again at the next check. Pinned in Task 1.
3. **The user quits while an update is downloading.** Expected: an ordinary quit; the download resumes or restarts next time. Pinned in Task 1.
4. **Restart to update while MiniDJ holds the cable and Spotify plays.** Expected: the tone back on the speakers within five seconds, Setup runs, the new version starts and takes it back. Pinned in Task 3.
5. **A frozen MiniDJ that later wakes up.** Expected: the guard has switched the cable off; MiniDJ notices and takes hold again by its usual rules, never leaving Spotify silent. Pinned in Task 4.

---

### Task 1: The update service

**Files:** Create `src/main/update/updateService.ts`; add `electron-updater` to `package.json`; modify `electron-builder.yml` (`publish: { provider: github, owner: chmone, repo: MiniDJ }`, still built with `--publish never`), `src/shared/state.ts` (`update: { status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error'; version: string | null; percent: number | null }`), `src/main/bus.ts` (`checkForUpdate`, `restartToUpdate`), `src/main/index.ts`, `src/main/tray.ts`, `src/main/windows/hudWindow.ts`; tests `tests/unit/main/updateService.test.ts`.

**Interfaces:** `class UpdateService { constructor(o: { updater: UpdaterLike; now?; setTimer?; log?; quit: () => void }); start(): void; checkNow(): Promise<void>; restartToUpdate(): void }` — `UpdaterLike` is the part of electron-updater's `autoUpdater` it uses (`checkForUpdates`, `on('update-available' | 'update-not-available' | 'download-progress' | 'update-downloaded' | 'error')`, `quitAndInstall(isSilent, isForceRunAfter)`, `autoDownload`, `autoInstallOnAppQuit`, `allowPrerelease`, `setFeedURL`). First check 60 s after start, then every 6 h; `autoDownload` true; `autoInstallOnAppQuit` true; `restartToUpdate` (only when `ready`) runs MiniDJ's shutdown steps through the app's own quit path and then `quitAndInstall(true, true)`. Errors become `error` with no message box, logged once per distinct message. Only in a packaged app; in test mode `MINIDJ_UPDATE_URL` sets a generic feed. The tray and the HUD menu show `Restart to update to <version>` when ready; the tooltip adds ` · update ready`.
- [ ] **Steps:** failing unit tests with a fake updater (each event's state; the schedule; a lower version or a malformed feed → idle; a failed download → error, tried again at the next check; restart only when ready; nothing in an unpackaged app) → implement → pass → full check → commit — "Check GitHub Releases for updates and install one on restart"

### Task 2: Freezing a process on the runner

**Files:** Modify `native/helper/src/cli.rs` (`test freeze --exe <name> --ms <ms>` and `--pid <pid>`), create `native/helper/src/win/freeze.rs`; tests in `cli.rs`.

**Interfaces:** suspends every thread of every process with that image name (or that pid) except the helper itself, for `--ms`, then resumes them all; prints `{ "frozen": [pids], "ms": n }`; resumes on any error, and on Ctrl+C or its own end. Uses `OpenThread(THREAD_SUSPEND_RESUME)` with a ToolHelp thread snapshot.
- [ ] **Steps:** failing parse tests → implement → `cargo check --target x86_64-pc-windows-msvc` → commit — "Add a test tool that freezes a process for a while"

### Task 3: Updating an installed copy on the runner

**Files:** Modify `.github/workflows/windows.yml` (the installer job builds a second installer with `-c.extraMetadata.version=0.1.1-e2e` into `dist-next/` and uploads it with its `latest.yml` as `MiniDJ-Setup-next`), `tests/app/windows-e2e.spec.ts` (a new test in the managed legs), `tests/windows/e2e-machine.ps1` (if a step is needed), the workflow's lists.

- [ ] **Step 1:** The test: a tone routed through the installed MiniDJ 0.1.0 (as the other tests do); a local HTTP server on `127.0.0.1` serves `dist-next/latest.yml` and the installer it names; MiniDJ launched with `MINIDJ_UPDATE_URL` pointing at it; within 120 s `update.status` is `ready` with version `0.1.1-e2e`; `restartToUpdate`; the tone back on Scream within 5 s; within 120 s the uninstall registry entry reads `0.1.1-e2e`, a `MiniDJ.exe` runs again, and the cable comes back on and the tone goes through it (Scream silent when that MiniDJ is muted through a second launch's command, or, if that cannot be driven, the cable on and the tone off Scream); the new MiniDJ is asked to quit with `--quit`; the record, markers, sign-in check and shortcut are as after the first install.
- [ ] **Step 2:** typecheck, list, commit — "Prove an update from a local feed on the runner, with the music given back while it installs"

### Task 4: The rest of section 9 on the runner

**Files:** Modify `tests/app/windows-e2e.spec.ts`, the workflow's lists.

- [ ] **Step 1:** In the managed legs: **frozen** — with the tone routed through the installed MiniDJ, `test freeze --exe MiniDJ.exe --ms 9000` (the job's helper): the cable off and the tone on Scream within 5 s of the freeze; the guard's log says `heartbeat`; after the thaw MiniDJ notices the cable off and, within 20 s, takes hold again and the tone goes through it. **Started after MiniDJ has gone** — for quit, kill and freeze in turn: MiniDJ routes a first tone (so Windows remembers the route), MiniDJ goes (quit / `taskkill /F /T` / frozen 9 s), that tone is stopped, and a new tone of the same program started: heard on Scream within 5 s of its start (and while frozen, within 5 s of the freeze), never on the cable.
- [ ] **Step 2:** `docs/windows-proofs.md` gains a table of section 9's runner tests, each with the test that proves it and the run number.
- [ ] **Step 3:** typecheck, list, commit — "Prove a frozen MiniDJ and music started after MiniDJ has gone on the runner"

### Task 5: Build 1 hand-over (the controller, after the green run)

- [ ] Push; every job green on one commit. README: updates (how MiniDJ finds them, `Restart to update`, that nothing is installed without asking, that the owner publishes releases), and a "What is in Build 1" summary. `docs/preview-checklist.md` becomes the Build 1 checklist: everything only a PC can show, in the order a friend would try it, with the earlier items kept. `docs/windows-proofs.md` final. Every plan's amendments complete.

## Rulings

- **R8.1 electron-updater, GitHub provider**, as electron-builder sets it up. *Cost if wrong:* one more pinned dependency; GitHub's API limits (60 requests an hour per address) are far above one check per 6 h.
- **R8.2 Updates install on the user's restart or the next quit, never by themselves.** *Cost if wrong:* a friend who never quits runs an old version until they do.
- **R8.3 The runner's "newer version" is the same code with version `0.1.1-e2e`**, built in the same run. *Cost if wrong:* nothing about a real version difference is shown beyond the update mechanics.

## Amendments made during execution

(None yet.)
