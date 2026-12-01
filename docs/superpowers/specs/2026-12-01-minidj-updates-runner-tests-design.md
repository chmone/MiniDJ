# MiniDJ updates from GitHub Releases, and the full Windows runner tests

Date: 2026-12-01. Build 1, step 8 of the design (`2026-11-27-minidj-design.md`, sections 8, 9, 11 step 8 and 13).
The owner asked for this step to be planned without questions: every point that would have been a question is a
ruling at the end (R-u1 to R-u15), each with what it costs if it is wrong.

It builds on the draft plan `docs/superpowers/plans/2026-11-30-minidj-updates-runner-tests.md`. Its rulings hold:
R8.1 (electron-updater with the GitHub provider), R8.2 (an update installs only when the user restarts MiniDJ for it
or at the next quit) and R8.3 (the runner's newer version is the same code with a higher version, built in the same
run). R-u1, R-u4 and R-u9 below pin the details. What landed since is taken as given: the preview follow-ups
(`2026-11-30-minidj-preview-follow-ups.md`) and the controls and look (`2026-11-30-minidj-controls-and-look.md`),
with their amendments: settings version 2, the look's tokens in `src/renderer/hud/hud.css`, the runner's
`tests/support/taskkill.ts`, MiniDJ's own output on the runner checked by its level (it follows the cable's clock),
and the workflow's step time limits and "Check which tests ran" lists, which every new runner test must keep right.

## 1. What this is and why

Two things finish Build 1.

**Updates.** The design's goal 11 says the build pipeline "updates installed copies", and section 8 says "the app
checks GitHub Releases for a newer version and updates itself". Today MiniDJ does not: friends install each preview
over the last one by hand. After this step an installed MiniDJ looks at the repository's GitHub Releases now and
then, downloads a newer version in the background, and installs it when its user restarts it for that, or the next
time they quit it. The owner decides when there is a newer version, by publishing a release; until then nothing
happens. The point is that friends who installed MiniDJ once keep getting the owner's fixes without doing anything,
and that an update never costs them their music: Spotify must never be silent because MiniDJ is closed, crashed,
frozen or unhealthy, and an update is one more way of closing MiniDJ.

**The full Windows runner tests.** Section 9 lists what must pass on a Windows runner before a build is done. Most
of it is proven already (`docs/windows-proofs.md`, `tests/app/windows-e2e.spec.ts`). What is not:

- **A frozen MiniDJ.** Only a stand-in process was frozen (proof P10). MiniDJ itself never was.
- **Quit, with the music timed.** Quitting is proven to switch the cable off, but the routed tone coming back on the
  speakers within five seconds of a quit was never measured.
- **A music app started only after MiniDJ has gone** (quit, killed, frozen), while Windows still remembers its route
  to the cable. Proven only for the helper alone (P6), never with MiniDJ having set the route.
- **An update**, which no runner has done.
- **A real quick tunnel with a listener connecting through it.** This one belongs to the streaming step, which runs
  at the same time; this step only leaves its place (section 6.8).

Once these pass with the rest, Build 1 is handed to the owner with a checklist of what only a real PC can show.

## 2. Goals, non-goals, anti-goals

**Goals**

1. An installed MiniDJ finds a newer version published on `github.com/chmone/MiniDJ/releases`, downloads it in the
   background and installs it on **Restart to update**, or as it quits. Its settings and its VB-CABLE decision stay
   as they were.
2. The music is on the speakers the whole time an update installs, and the new MiniDJ takes it back when it starts.
3. A friend can see that an update is ready and choose when to restart; nothing installs while MiniDJ runs.
4. The runner proves, on the installed app: an update from a local copy of a release; a frozen MiniDJ giving the
   music back within five seconds and taking it back when it thaws; and quit, kill and freeze each giving the music
   back within five seconds, for an app playing at that moment and for one started after MiniDJ has gone.
5. Build 1 handed over: README, the Build 1 checklist, and the final table of section 9's runner tests with their
   run numbers.

**Non-goals**

- A code-signed installer or update (design section 2). Windows keeps showing "Windows protected your PC" for a
  Setup downloaded with a browser. An update that MiniDJ downloads itself carries no "downloaded from the internet"
  mark, so it is expected to install without that prompt; the Build 1 checklist asks a friend to confirm it.
- A public release. Nothing in this step creates one; the owner publishes releases by hand when they decide to.
- Release notes, a changelog window, update channels, staged roll-outs, or downgrades.
- A progress window while Setup installs an update.
- Differential (partial) downloads.
- The quick tunnel test (the streaming step's).
- Updating the first preview (0.1.0 builds before this step): they have no updater; they install Build 1 by hand once.

**Anti-goals: these make it a failure even if updates work**

- Spotify silent at any moment because an update is downloading, installing, or failed.
- An update installing without its user asking for it, other than at the quit the README describes.
- An uninstall, or a Setup the user runs by hand, followed by MiniDJ's own downloaded update installing anyway.
- An update that changes the user's settings, their VB-CABLE choice, or asks them anything.
- An update check or download that stops, delays or crashes MiniDJ, or fills its log.
- Anything that tells who the user is: no telemetry, no identifiers, nothing in requests beyond what any download sends.
- A runner test that passes without proving its point (each one shows that it could have failed).

## 3. Constraints

- Owner rules (binding): no public GitHub release and no pull request unless the owner asks; installers stay
  workflow artifacts; the repository is public (never commit VB-CABLE, cloudflared or `.superpowers/`); Spotify never
  silent because MiniDJ is closed, crashed, frozen or unhealthy; test hooks only in test mode (`MINIDJ_TEST=1`), in the
  app and in the helper; app tests through `tests/support/launch.ts`, with at least about 2 s of timing margin and the
  app closed in `finally`; documents for the owner in plain words; runner results in `docs/windows-proofs.md` with run
  numbers; never a model name in code, comments, docs or test names.
- Electron 45.5.0, electron-builder 26.18.0 (NSIS, one-click, per-user, `--publish never`), electron-vite 6.0.0
  (it keeps `dependencies` out of the main bundle, so a runtime dependency is packed by electron-builder into
  `app.asar` and loaded from there), TypeScript 7.0.2, Vitest 5.1.2, Playwright 1.63.0, Rust helper with `windows` 0.61.
- Everything in `src/` must run and pass on Linux with the helper absent or faked; nothing may import a Windows-only
  module at load time.
- The installer is not signed: an update can only be checked against a checksum, not a certificate.
- The GitHub runner has no published release to update from, and must not get one: the runner's update is served
  from the runner itself.
- A freeze on the runner must leave the guard (a `minidj-helper.exe` process) and the keyboard helper running, since
  the point is that the guard gives the music back while MiniDJ itself does nothing.
- The streaming step changes the same shared files at the same time (`src/main/index.ts`, `bus.ts`, `tray.ts`,
  `hudWindow.ts`, `src/shared/state.ts`, `electron-builder.yml`, `package.json`, `.github/workflows/windows.yml`,
  `tests/app/windows-e2e.spec.ts`). Changes to them here are small, additive and kept to late tasks.

## 4. How things work today (what this step touches)

- **Quitting.** Every quit runs `ShutdownSteps` (`src/main/shutdown.ts`, limit 3 s): the keys stop, routing lets go
  (routes cleared, cable off) and the guard is told to stand down, the log is flushed; then `app.quit()`. A second
  launch with `--quit` (Setup and the uninstaller do this) runs the same steps. When Windows ends the session no step
  runs; the cable is switched off at once from the `session-end` handler in `src/main/index.ts`.
- **Setup** (`installer/minidj.nsh`): `customCheckAppRunning` switches a managed cable off first, then asks a running
  MiniDJ to quit with `--quit` (waiting up to 10 s), then electron-builder ends whatever is left. `customInstall`
  installs VB-CABLE when there is none (asking Windows for admin rights, even in a silent run), decides
  managed/alone/none, keeps the record in `HKCU\Software\MiniDJ`, and leaves the cable off.
- **electron-builder** writes no update files: `electron-builder.yml` has `publish: null`.
- **The guard** (`native/helper/src/win/guard.rs`) switches the cable off when MiniDJ's process is gone or its beat
  is stale for 3 s of awake time. MiniDJ's `GuardClient` (`src/main/helper/guardClient.ts`) writes a beat every
  500 ms and looks after its guard every tenth beat (5 s); a guard found gone makes routing look at the cable again.
- **The runner** (`.github/workflows/windows.yml`): `proofs` (the helper alone), `installer` (builds
  `MiniDJ-Setup-<version>.exe`, uploads it as the `MiniDJ-Setup` artifact) and `e2e` in three legs: fresh (no cable),
  preinstalled (a cable and a yes on record), declined (a cable and no yes). The e2e job installs MiniDJ silently, runs
  `tests/app/windows-e2e.spec.ts`, upgrades and uninstalls (in the managed legs with MiniDJ playing), and checks that
  exactly the expected tests passed and skipped in each leg.

What happens today after a freeze, found while planning: the guard switches the cable off 3 s into the freeze, and
the music is on the speakers. When MiniDJ thaws, its guard client notices the guard gone only at its next tenth beat
(up to 5 s), while routing, which hears nothing from the switched-off cable, gives up after 5 s and waits 30 s before
trying again. Whichever comes first decides whether MiniDJ takes the music back about 2 s or about 35 s after the
thaw. The music is never silent either way, but a test of the thaw would be a coin toss. R-u12 makes it the first.

## 5. Approaches

### 5.1 How updates are found, downloaded and installed

| Approach | For | Against |
| --- | --- | --- |
| **electron-updater, GitHub provider (chosen; R8.1)** | Made for electron-builder's NSIS installers: reads the `latest.yml` electron-builder writes, downloads to its own cache, checks the SHA-512, runs Setup with the right switches (`--updated`, `/S`, `--force-run`). The repository is public, so no token. | One pinned dependency (about 1 MB with its own). Its default logging and quit-time install need taming (R-u4, R-u7). |
| Our own: GitHub's API, download, our own checksum, run Setup | No dependency, full control. | Redirects, proxies, partial downloads, resuming, NSIS switches: all ours to get right, on a path tested only on the runner. |
| Tell, don't install: "a new version is out" and a link | Simplest. | Not "updates itself" (section 8); friends would not update. |

### 5.2 How an update is trusted without a code-signing certificate

| Approach | For | Against |
| --- | --- | --- |
| **The SHA-512 in `latest.yml`, both from the same GitHub release over HTTPS (chosen; R-u3)** | electron-updater's default; nothing for the owner to manage. Catches a broken or cut-off download. | Trusts whoever can publish a release on the repository, which is the trust friends already give its installers. |
| A signature of our own (a public key in the app, the owner signs each release) | Survives a compromised release page. | A private key for the owner to keep and use for every release; a lost key strands every installed copy. |
| A code-signing certificate | Windows itself vouches. | Several hundred dollars a year; ruled out by the design. |

### 5.3 What the user sees

| Approach | For | Against |
| --- | --- | --- |
| **One item in the tray menu and in the HUD's right-click menu that follows the update's state, and "update ready" on the tray tooltip (chosen; R-u6)** | Where friends already look for MiniDJ's choices; no new window; nothing in the way of a game. | A friend who never opens a menu learns of an update only when it installs at their next quit, which is harmless. |
| A mark on the HUD itself | Seen at once. | The HUD's footer and header are being changed by the streaming and recording steps at the same time; a third claimant for that space. |
| A Windows notification, or a message box | Hard to miss. | A box takes focus from a game; a notification needs an app identity and is easily lost. |

### 5.4 When an update installs

R8.2 decided: on the user's restart for it, or at the next quit. What was open is which quits.

| Approach | For | Against |
| --- | --- | --- |
| **Every ordinary quit, but not a quit that Setup or the uninstaller asked for, nor the end of a Windows session (chosen; R-u4)** | An uninstall is never undone by MiniDJ reinstalling itself; a Setup run by hand never races a second Setup; Windows never cuts an install short at shutdown. | A friend who only ever ends MiniDJ by shutting Windows down gets the update at their first ordinary quit. |
| Every quit (electron-updater's default) | Nothing to add. | The uninstaller asks MiniDJ to quit, and MiniDJ would install itself again. |
| Only on Restart to update | Fully explicit. | Against R8.2; friends who never click it never update. |

### 5.5 How the runner proves an update without a public release

| Approach | For | Against |
| --- | --- | --- |
| **A second installer of the same commit with the next version, served from the runner itself (chosen; R8.3, R-u9)** | Exercises the real path: the installed app, electron-updater, the checksum, silent Setup, the restart. Nothing published. | Only the update mechanics are shown, not a real difference between versions. About 5 minutes more to build. |
| A draft or private release on GitHub | The real GitHub provider. | A draft is not visible to the updater; a pre-release is a public release, which the owner rules out. |
| A fake updater only | Fast, on Linux. | Proves the wiring, not the install. Kept as well, for a quick Linux check of the wiring (R-u8), not instead. |

Which legs: the update needs no cable, so it runs in all three, after the main test run. Fresh and declined take
Restart to update (declined showing that an update leaves a "no" alone); preinstalled takes the update at quit. The
upgrade and the uninstall that already run while MiniDJ plays each begin, from now on, with an update downloaded,
which must not install after Setup or the uninstaller asked MiniDJ to quit.

### 5.6 How a frozen MiniDJ is made on the runner

| Approach | For | Against |
| --- | --- | --- |
| **A helper test command that suspends every thread of every `MiniDJ.exe` process for a set time (chosen; R-u10)** | Documented Windows calls (a thread snapshot, `SuspendThread`, `ResumeThread`); the whole app frozen, as a hung PC would show it; the guard and the key helper are `minidj-helper.exe` and keep running; it ends by itself. Unit-testable parsing, as the helper's other test tools. | One more command in the shipped helper, refused outside a test run. |
| `NtSuspendProcess` | One call per process. | Undocumented. |
| Attaching as a debugger | Freezes a process in one call. | Ends the frozen process if the freezer dies; looks like debugging to anti-cheat and antivirus. |
| A PowerShell script with inline C# in the test | No helper change. | Compiled on each run, slower and harder to time; a second way of doing native things. |
| Freezing only MiniDJ's main process | A hang in one place. | The audio would go on while the main process is stuck: not what "frozen" means to a user. Not shown separately. |

### 5.7 How quickly MiniDJ takes the music back after a thaw

| Approach | For | Against |
| --- | --- | --- |
| **A late beat checks the guard at once (chosen; R-u12)** | A beat that comes more than 3 s after the last one means MiniDJ was frozen or the PC slept; checking then makes the thaw deterministic (about 2 to 7 s). One small, unit-tested change. | One process check after every sleep or stall. |
| Leave it, and let the runner test allow 45 s | No product change. | The owner's PC would take the music back after 2 s or after 35 s, by chance; a slow, loose test. |

## 6. The decided how

### 6.1 Finding and downloading

- **electron-updater 6.8.11**, pinned exactly in `dependencies` (R-u1). It is the release that came out with
  electron-builder 26.18.0 and uses the same `builder-util-runtime` (9.7.0).
- `electron-builder.yml`: `publish: { provider: github, owner: chmone, repo: MiniDJ }` instead of `publish: null`.
  Builds still run with `--publish never`, so nothing is uploaded; electron-builder now writes `app-update.yml` into
  the app's resources and `latest.yml` (and a `.blockmap`, unused) beside the installer.
- The updater exists only where it can work: a packaged MiniDJ on Windows. In test mode it exists only when a test
  asks for it: `MINIDJ_UPDATE_URL` (a feed URL; the installed app is pointed at a local copy of a release; the generic
  provider electron-updater uses for it takes a plain `http://127.0.0.1:<port>/` URL) or `MINIDJ_FAKE_UPDATER` (a
  file; a stand-in updater for the Linux app test, section 6.6). Everywhere else updates are "off" and nothing is
  shown. electron-updater is loaded (a dynamic import) only when one of these applies, so nothing of it loads on Linux
  or in an unpackaged run. In test mode the update service is reachable as `__minidj.updates`, beside `__minidj.bus`.
- Settings on the updater: `autoDownload` true, `autoInstallOnAppQuit` true (turned off for the quits in 6.3),
  `disableDifferentialDownload` true (R-u2), `disableWebInstaller` true, `allowPrerelease` left as electron-updater
  sets it (on only for a copy that is itself a pre-release), no channel, no downgrade. Its own logger is replaced:
  its info lines are dropped, its warnings logged once each (section 6.5); errors reach MiniDJ through its `error`
  event.
- **Schedule** (R-u2): the first check 60 s after MiniDJ starts, then every 6 hours, plus a check whenever the user
  chooses **Check for updates**. A check is skipped while one is under way, while a download runs, and once an update
  is ready (no more checks until it is installed).
- A newer version is downloaded at once, whole (about 110 MB), into electron-updater's cache under
  `%LOCALAPPDATA%\minidj-updater`. electron-updater refuses it unless its SHA-512 matches the `latest.yml` it came with
  (R-u3); no publisher check is made, since the app is not signed.
- **What GitHub sees**: requests for `https://github.com/chmone/MiniDJ/releases.atom`,
  `https://github.com/chmone/MiniDJ/releases/latest`, the release's `latest.yml` and, when there is an update, the
  installer: the ordinary requests of any download, with nothing that names the user or the PC.

### 6.2 What the user sees

One menu item, the same in the tray menu and in the HUD's right-click menu, placed just before **Quit MiniDJ** with a
separator before it. Its text follows the update's state (R-u6); `{v}` is the newer version, at most 32 characters:

| State | Item | Clicking it |
| --- | --- | --- |
| off (not a packaged Windows MiniDJ, or a test without a feed) | no item | |
| idle (not checked yet) | `Check for updates` | checks now |
| checking | `Checking for updates…` (greyed) | |
| current (the last check found nothing newer, or nothing is published) | `No update available · check again` | checks now |
| downloading | `Downloading update {v}… {p}%` (greyed; `{p}` a whole percentage, left out until known) | |
| ready | `Restart to update to {v}` | Restart to update |
| error (the last check or download failed) | `Update check failed · try again` | checks now |

While an update is ready, the tray tooltip ends with ` · update ready` (for example `MiniDJ · PLAYING · update ready`;
every tooltip stays under the 127 characters Windows shows). Nothing is drawn in the HUD panel, there are no message
boxes and no notifications. If a later builder adds any update UI to the HUD, it takes the look's tokens from
`hud.css` (`--legend` for the words, `--amber` for "ready").

**Restart to update**: MiniDJ runs its ordinary shutdown steps (the keys stop, the music goes back to the speakers,
the cable goes off, the guard stands down, the log is written), starts the downloaded Setup silently with
`--updated /S --force-run`, and quits. Setup takes about half a minute and shows nothing; the tray icon is gone
meanwhile. Setup switches the cable off again (harmless), finds MiniDJ already gone, replaces it, and starts the new
MiniDJ, which takes the music back by its usual rules (cable on, routes set, once it hears the cable).

The command does nothing unless an update is ready, and nothing while MiniDJ is already quitting. The shutdown steps
keep their 3 s limit: when it passes, Setup is started all the same. If Setup cannot be started, MiniDJ logs
`Update: could not start Setup for {v}` and quits as for an ordinary quit; electron-updater finds the download in its
cache at the next start's check, and it is ready again.

**Not choosing it**: at the next ordinary quit (Quit MiniDJ in either menu, or any other quit that runs the shutdown
steps), the shutdown steps run and then the same Setup runs silently with `--updated /S`, without starting MiniDJ.
The next time the user starts MiniDJ, it is the new version.

### 6.3 Quits that never install

- A quit asked for by a second launch with `--quit` (MiniDJ Setup run by hand, or the uninstaller): the update stays
  downloaded and is not installed at this quit (R-u4). Otherwise an uninstall would be followed by MiniDJ installing
  itself again, and a Setup run by hand would race a second one.
- The end of a Windows session (shutdown, restart, sign-out): the same. An NSIS install cut short by Windows could
  leave MiniDJ half replaced.
- A quit with a non-zero exit code: electron-updater already skips it.
- In each case the log says so once, and the download is used at a later ordinary quit or restart (electron-updater
  finds it in its cache at the next check).

### 6.4 Setup during an update

- Silent, no questions (R-u5). Every decision on record is kept: a managed cable stays managed, a cable left alone
  stays alone, the record in `HKCU\Software\MiniDJ` is unchanged, the guard's sign-in check and the "Restore normal
  sound" shortcut are rewritten as after any install.
- **An update never installs VB-CABLE.** Today a silent Setup on a PC with no cable runs VB-CABLE's installer, which
  makes Windows ask for admin rights out of nowhere. During an update (Setup started with `--updated`), Setup takes the
  cable as missing instead, as if the user had said no to Windows' prompt: no prompt, no installer run, the record
  cleared as in that case. A friend who wants the cable later runs Setup by hand, as the HUD's "Set up the audio
  cable…" already says.
- The music: MiniDJ gave it back before Setup started; Setup's own first step switches the cable off again; the new
  install leaves the cable off; the new MiniDJ takes it back. At no point is the cable on while no MiniDJ listens.
- **The environment**: before Setup starts, MiniDJ removes its own test settings (every `MINIDJ_` variable) from its
  environment, which Setup inherits (R-u8). Outside tests there are none; in a test run this makes Setup, and the
  MiniDJ that Setup starts, run as a person's would (in particular, not waiting for a test driver to attach).

### 6.5 Errors and the log

- "Nothing is published yet" (electron-updater's `ERR_UPDATER_NO_PUBLISHED_VERSIONS`, its
  `ERR_UPDATER_LATEST_VERSION_NOT_FOUND`, or a message containing `No published versions`) is not an error: the state
  becomes **current** (R-u7). Until the owner publishes a release, this is what every check finds.
- Any other failure (no internet, GitHub down, a malformed or missing `latest.yml`, a download cut off, a checksum that
  does not match, a version that is not newer) leaves nothing installed and the state **error** (or **current** for
  "not newer"); the next scheduled or chosen check tries again. Once an update is **ready**, a later failure does not
  hide it.
- Nothing is ever shown in a box. The log (`minidj.log`) gets one line per event, prefixed `Update: `, and each
  distinct failure once per run, as its first line cut to 300 characters:
  - `Update: found {v}; downloading it`
  - `Update: {v} is downloaded; it installs when MiniDJ restarts or quits`
  - `Update: installing {v} now (Restart to update)`
  - `Update: {v} installs as MiniDJ quits`
  - `Update: {v} stays downloaded: Setup or the uninstaller asked MiniDJ to quit`
  - `Update: {v} stays downloaded: Windows is ending the session`
  - `Update: no release is published yet`
  - `Update: the check or download failed: {first line of the error}`
  - `Update: could not start Setup for {v}`
- The log already turns the user's home folder into `~`, so paths in electron-updater's messages tell nothing.

### 6.6 Testing updates on Linux

The app tests run an unpackaged MiniDJ, where electron-updater does nothing. So a stand-in updater, loaded only in
test mode when `MINIDJ_FAKE_UPDATER` names a file, behaves as electron-updater does in the parts MiniDJ relies on: a
check finds version `9.9.9`, a download runs and finishes, `install()` is recorded in that file with its two switches
and whether any `MINIDJ_` variable was still in the environment, and at the app's `quit` event it installs unless
`autoInstallOnAppQuit` was turned off or an install was already started. The app test then shows, in a few seconds,
that Restart to update runs the shutdown steps and then installs with the restart switch, that an ordinary quit
installs without it, and that a `--quit` from a second launch installs nothing.

### 6.7 The runner's update

- **The newer version** (R8.3, R-u9): the installer job builds a second installer from the same build (`out/`,
  packaged again by electron-builder with `-c.extraMetadata.version=<next>` and `-c.directories.output=dist-next`),
  with the next patch version and `-e2e`: any pre-release part of `package.json`'s version is dropped, the patch
  number raised by one and `-e2e` added (`0.1.0` gives `0.1.1-e2e` today, `0.2.0` gives `0.2.1-e2e` after the
  hand-over, `0.2.0-beta.1` would give `0.2.1-e2e`; each is newer than its source). It goes into `dist-next/` with its
  `latest.yml`, uploaded as the artifact `MiniDJ-Setup-next` (kept 14 days, never published). The `MiniDJ-Setup`
  artifact gains the main build's `latest.yml`, which the owner attaches to a release beside the installer. The tests
  read the next version from the first `version:` line of `dist-next/latest.yml`.
- **The feed**: the e2e job downloads `MiniDJ-Setup-next`; the test serves that folder on `127.0.0.1` (a small HTTP
  server that answers only for the files in it, by name, whatever the query string), and starts the installed MiniDJ
  in test mode with `MINIDJ_UPDATE_URL` pointing at it, and its usual data folder (`%APPDATA%\MiniDJ`), as a person's
  MiniDJ has it.
- **A new job step**, after the main test run and before the upgrades: "Update MiniDJ from a local feed", running the
  two update tests (both titles start `update from a local feed:`), one of which runs in each leg:
  - **Restart to update** (fresh and declined): in fresh a tone player, routed through MiniDJ and muted there, so that
    the speakers (Scream) play only what comes straight from it; a check is asked for; within 120 s the update is
    ready with the next version; Restart to update; the tone is back on Scream within 5 s (measured in 20 ms windows
    from a recording that started before the command, as in 6.8); within 180 s the uninstall entry reads the next
    version, a `MiniDJ.exe` runs again and its log says it started with that version. In fresh, the new MiniDJ (no
    longer in test mode, so it takes its routed app from `settings.json`) takes hold of the cable within 60 s and the
    tone goes through it: the tone is in the cable's recording side (the job's helper, `test listen --capture "CABLE
    Output"`), and Scream plays MiniDJ's output by its level. Before the test, `%APPDATA%\MiniDJ\settings.json` is
    written as `{"version":2,"routedApps":["minidj-e2e-update.exe"]}` (every other setting takes its default, the
    input included), and whatever file was there is put back afterwards. In declined, the new MiniDJ leaves the cable
    alone (on, every endpoint, as before) and starts no guard (no helper process watches its beat file). Then the new
    MiniDJ is asked to quit with a second launch (`--quit`): it quits cleanly (its log says so), the cable is off
    (fresh) and the tone on Scream; and the machine is as after any Setup (the record, the markers, the sign-in check,
    the shortcut, the defaults).
  - **Update at quit** (preinstalled): as above up to "ready"; then MiniDJ quits normally; the tone is back on Scream
    within 5 s; within 180 s the uninstall entry reads the next version and no Setup is running; no `MiniDJ.exe` was
    started, and none is running 5 s later; the log says the update installs as MiniDJ quits; the machine as after
    any Setup.
- **The upgrade and the uninstall while MiniDJ plays** (managed legs, existing steps): MiniDJ is started with the feed
  too, and both wait for the update to be ready before Setup (0.1.0's, run by hand) or the uninstaller starts. After
  the existing checks, 45 s later: no `MiniDJ.exe` and no Setup running; after the upgrade the uninstall entry reads
  the hand-run Setup's version (not the next one); after the uninstall, MiniDJ is still uninstalled (no `MiniDJ.exe`,
  no uninstall entry); and the log says the update stayed downloaded because Setup or the uninstaller asked MiniDJ to
  quit. That log line is required, not only the outcome: NSIS lets one installer run at a time, so a second Setup
  started by mistake might stop by itself and leave the outcome looking right; the line shows that MiniDJ never
  started one.
- These tests read from outside what the new MiniDJ does (its log, the registry, its processes, the cable), since
  Setup starts it without a test driver.

### 6.8 The rest of section 9 on the runner

Three new tests in the main run, in the managed legs (where MiniDJ may use the cable), after the sleep test. Each uses
two tone players of its own (copies of the job's helper under names no other test uses), both routed by MiniDJ:

- **Before**: player L ("late") plays first; MiniDJ hears it, so its route to the cable is set and Windows remembers
  it; L stops. Player P ("playing") then plays through MiniDJ; MiniDJ is muted, so that Scream is silent while P goes
  through MiniDJ. A recording of Scream in 20 ms windows starts (the helper's `test gaps`, as the crash test uses).
- **MiniDJ goes**: quit (the same command as Quit MiniDJ), killed (`taskkill /F /T /IM MiniDJ.exe`, read with
  `tests/support/taskkill.ts`), or frozen for 20 s (section 6.9, run with the job's helper, the copy outside the
  install folder that the e2e job already uses for the machine's own checks).
- **P back**: the cable reads off (right after a quit; within 5 s of a kill, as the existing kill test requires; and
  for a freeze within 8 s, its time printed, since the guard's 3 s timeout makes it about 3.5 s), and in the recording
  the first window after MiniDJ went in which P is heard (above -45 dB) starts less than 5 s after it went (the
  design's five seconds, measured to 20 ms).
- **L started after MiniDJ has gone**: P stops; half a second later L starts again (for the freeze, while MiniDJ is
  still frozen, at least 2 s before the thaw); in the recording the first window after its start in which it is heard
  starts less than 5 s after its start.
- **That the check could fail**: after a quit and after a kill, the cable is switched on by the job's helper and L
  moves onto it by itself (Scream silent within 10 s), which shows Windows still remembered L's route; L's route is
  then cleared and the cable switched off. After the kill the guard's log says it acted because MiniDJ's process was
  gone (`parent`); after the freeze, because the beat stopped (`heartbeat`).
- **After the thaw** (freeze only): MiniDJ holds the cable again within 15 s of the thaw and takes L (still playing):
  muted, Scream is silent; unmuted, Scream plays MiniDJ's output by its level. Then MiniDJ quits and the cable is off.
- No test calls into MiniDJ (`h.main`, `h.dispatch`) while it is frozen: those calls would wait for the thaw.

The test titles, which the workflow's lists repeat exactly:

- `MiniDJ quit: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone`
- `MiniDJ killed: a routed app is back on the speakers within five seconds, and so is one started after MiniDJ has gone`
- `MiniDJ frozen: a routed app is back on the speakers within five seconds, and so is one started while it is frozen; MiniDJ takes the music back when it thaws`
- `update from a local feed: Restart to update installs the next version and starts it again`
- `update from a local feed: a downloaded update installs when MiniDJ quits`

**The quick tunnel** (section 9's "a real quick tunnel with a listener connecting through it") belongs to the
streaming step (its plan's Task 7). This step leaves its place: the streaming step adds its test's title to every
leg's list of tests that must pass (it runs in every leg), raises the main run's time limit by its test's own, and
fills its row in the final table (R-u14).

### 6.9 The freeze tool

`minidj-helper test freeze --exe <name> --ms <ms>` (R-u10):

- Refused unless `MINIDJ_TEST=1` is in its environment: exit 1 and
  `{"error":"test freeze runs only in a test run (MINIDJ_TEST=1)"}`.
- `--ms` is a whole number from 100 to 120000; `--exe` is required and not empty.
- It finds every process whose image name is `<name>` (ignoring case), other than itself, and suspends every thread
  of each, repeating the thread snapshot until a pass finds no thread of theirs left to suspend (at most 5 passes).
  With none found: exit 1 and `{"error":"no running process named <name>"}`.
- Right after suspending it prints, and flushes, `{"frozen":[<pids>],"threads":<n>,"atMs":<ms since 1970>}`. It
  waits `--ms`, resumes every thread it suspended, and prints
  `{"resumed":[<pids>],"threads":<n>,"atMs":<ms since 1970>,"ms":<ms>}` (exit 0).
- If anything fails after some threads were suspended, it resumes those before it reports the error. It cannot
  resume them if it is itself killed, so the tests never kill it: they wait for it, and end MiniDJ by force in
  `finally` if a test failed during a freeze (a suspended process can still be ended).

### 6.10 A late beat checks the guard (R-u12)

`GuardClient.beat()` notes when each beat runs (on a clock that cannot jump, `performance.now()` by default; a `now`
option for tests). A beat that runs more than `GUARD_TIMEOUT_MS` (3000 ms) after the one before looks after the guard
at once, as every tenth beat does: a guard found gone makes routing look at the cable again and, things being healthy,
launches a new one. After a 20 s freeze MiniDJ then lets go of the cable it believed it held and takes it again by
its usual rules, about 2 to 7 s after the thaw.

### 6.11 The workflow

- **installer job**: a step "Build the installer of the next version" after "Build the installer" (its own 15-minute
  limit), the next version computed from `package.json`; both installers checked for size (at least 80 MB, as now;
  the streaming step raises that floor for both) and for a `latest.yml` naming their own version; the `MiniDJ-Setup`
  artifact holds `dist/MiniDJ-Setup-*.exe` and `dist/latest.yml`; a new artifact `MiniDJ-Setup-next` holds
  `dist-next/MiniDJ-Setup-*.exe` and `dist-next/latest.yml`. Job limit 30 → 45 minutes.
- **e2e job**: downloads `MiniDJ-Setup-next` to `e2e-setup-next` (`MINIDJ_E2E_NEXT`, job-wide); "Test the installed
  app" 35 → 45 minutes (the sum of the tests' own limits in the fresh leg grows from 26 to 36 minutes); the new update
  step (12 minutes) and a "Show the state after the update" step; the upgrade with MiniDJ running 8 → 12 minutes and
  the uninstall with MiniDJ running 12 → 15 minutes (their tests' limits 180 → 300 s); job limit 90 → 120 minutes.
- **"Check which tests ran"**: the three new titles in the fresh and preinstalled lists; the skipped counts become
  fresh 5, preinstalled 7, declined 15 (the spec has 18 tests); the update step's results checked in every leg (fresh
  and declined: the Restart test passed and 1 skipped; preinstalled: the quit test passed and 1 skipped). The
  results file `windows-e2e-update-results.json` is uploaded and required.

### 6.12 Hand-over

- **Version** (R-u13): Build 1 is `0.2.0` (`npm version 0.2.0 --no-git-tag-version`, before the final run).
- **README**: the Status paragraph (MiniDJ now updates itself); a section "Updates" for friends (what MiniDJ checks
  and when, the menu item and the tooltip, Restart to update or the next quit, that nothing installs while MiniDJ
  runs, that settings and the VB-CABLE choice stay, that updates are checked against their checksum but not signed,
  that nothing about them is sent); a section "Publishing an update" for the owner (raise the version, push, wait
  for a green Windows proofs run, take its `MiniDJ-Setup` artifact, create a GitHub release tagged `v<version>`,
  not marked pre-release, with `MiniDJ-Setup-<version>.exe` and `latest.yml` attached; installed copies find it
  within six hours or a minute after their next start; a pre-release reaches only copies that are pre-releases);
  "What is in Build 1".
- **`docs/preview-checklist.md` becomes the Build 1 checklist**: everything only a PC can show, in the order a friend
  would try it, the earlier items kept, with items for updates (before any release: Check for updates says no update
  available; after the owner publishes one: the menu offers Restart to update within a minute of starting MiniDJ,
  choosing it keeps Spotify playing through the speakers and MiniDJ comes back by itself; quitting with an update
  ready gives the new version at the next start; if you said no to VB-CABLE, an update does not ask again) and the
  freeze item made precise.
- **`docs/windows-proofs.md`**: the new runs' numbers and figures, and a final table of section 9's runner tests, each
  with the test that proves it and the run that showed it, the quick tunnel's row filled by the streaming step.
- The plan's amendments, and a line at the top of the draft plan saying this plan replaced it.

## 7. Left to the builder

- The internal structure of the update service and the adapter around electron-updater, provided the interfaces and
  copy in the plan hold.
- How the stand-in updater schedules its events (timers of a few milliseconds are fine).
- The freeze tool's internals (handles, error text other than the two fixed messages).
- How the feed server streams files, provided it serves only the folder's own files by name.
- Wording of comments, and of test output lines (`say(...)`).
- The README's and the checklist's exact sentences, within the content listed in 6.12 and in plain words.

## 8. Rulings

- **R-u1 electron-updater 6.8.11, GitHub provider `chmone/MiniDJ`, builds still publish nothing.** The release that
  shipped with electron-builder 26.18.0 and shares its runtime library. *Cost if wrong:* one more pinned dependency
  (about 1 MB); GitHub sees each installed copy's address at each check, as for any download.
- **R-u2 First check 60 s after start, then every 6 h, plus Check for updates; whole downloads only.** *Cost if
  wrong:* a friend hears of a release up to 6 hours late (or at their next start); each update downloads the whole
  installer (about 110 MB) instead of a part.
- **R-u3 An update is trusted by the SHA-512 in the `latest.yml` beside it on the same release, over HTTPS; no
  publisher check, no signature of our own.** *Cost if wrong:* whoever can publish a release on the repository can put
  code on every installed copy, the same trust friends give its installers today.
- **R-u4 An update installs on Restart to update or at the next ordinary quit; never at a quit that a second launch
  with `--quit` asked for, nor when Windows ends the session.** *Cost if wrong:* a friend who only ever ends MiniDJ by
  shutting Windows down runs the old version until they quit it some other way.
- **R-u5 Update Setup is silent, asks nothing, keeps every decision on record, and never installs VB-CABLE.** *Cost if
  wrong:* a friend who said no to VB-CABLE is not offered it again by an update, only by running Setup by hand; there
  is no progress window during the half-minute install. Not exercised on the runner (every leg has a cable when it
  updates); the checklist asks for it.
- **R-u6 One menu item in the tray and HUD menus, and " · update ready" on the tooltip; nothing in the HUD panel, no
  boxes, no notifications.** *Cost if wrong:* a friend who never opens a menu learns of an update only when it
  installs at their next quit.
- **R-u7 "Nothing published" counts as up to date; other failures show "Update check failed · try again" until the
  next check; each distinct failure is logged once per run.** *Cost if wrong:* a broken release (its `latest.yml`
  missing) shows only as that menu item and a log line.
- **R-u8 Test mode: updates are off unless `MINIDJ_UPDATE_URL` (a feed) or `MINIDJ_FAKE_UPDATER` (a stand-in) is
  given; before an update's Setup starts, MiniDJ removes every `MINIDJ_` variable from its environment.** *Cost if
  wrong:* none for users, who have no such variables; a test that relied on Setup inheriting one would not get it.
- **R-u9 The runner's newer version is the next patch version with `-e2e`, computed from `package.json`; Restart to
  update in fresh and declined, update at quit in preinstalled; the upgrade and uninstall with MiniDJ running each
  start with an update downloaded.** (R8.3's `0.1.1-e2e` is today's value.) *Cost if wrong:* about 5 minutes more in
  the installer job and 3 to 5 more per e2e leg; a real difference between two versions is still not exercised.
- **R-u10 `test freeze` suspends every thread of every `MiniDJ.exe` for a set time, only in a test run.** *Cost if
  wrong:* one more test command in the shipped helper; a hang of MiniDJ's main process alone is not shown separately.
- **R-u11 Section 9's fail-open: quit, kill and freeze, each with an app playing and one started after MiniDJ has
  gone, timed in 20 ms windows, in both managed legs.** *Cost if wrong:* 4 to 5 minutes more per managed leg; the kill
  test's first half repeats the existing kill test, more precisely.
- **R-u12 A beat that comes more than 3 s after the last one checks the guard at once.** *Cost if wrong:* one process
  check after every sleep or stall of MiniDJ.
- **R-u13 Build 1 is version 0.2.0.** *Cost if wrong:* one line; preview users install Build 1 by hand once, as the
  preview could not update itself.
- **R-u14 The quick tunnel test is the streaming step's; this step leaves its place in the lists, the time limit and
  the table.** *Cost if wrong:* section 9's table is complete only once the streaming step's runner test is green.
- **R-u15 No update UI is drawn in the HUD; the update state stays out of `AppState`.** The tray and the HUD's menu read
  it from the update service in the main process, so the many tests that build an `AppState` are untouched and the
  streaming and recording steps' changes to the HUD do not meet this one. *Cost if wrong:* a HUD mark later needs the
  state passed to the renderer (one field and its tests).

## 9. Builder check

The document was read as a desktop-app and CI engineer who has to plan from it alone. What that reader still needed,
and where it is now settled (no question was left for the owner; the owner asked for rulings instead of questions):

1. **Restart to update when Setup cannot start, or the shutdown steps run out of time.** Answered in 6.2: Setup is
   started after the steps' 3 s limit all the same; if it cannot start, MiniDJ logs it and quits normally, and the
   download is ready again at the next start.
2. **A "no reinstall" check that could pass for the wrong reason** (NSIS's one-installer-at-a-time rule could stop a
   second Setup started by mistake). Answered in 6.7: the log line saying the update stayed downloaded is required as
   well as the outcome.
3. **How tests read the update's state, and whether a plain `http` feed works.** Answered in 6.1: `__minidj.updates`
   in test mode; the generic provider takes `http://127.0.0.1:<port>/`.
4. **The next version for a version that is already a pre-release.** Answered in 6.7 (the pre-release part is
   dropped, the patch raised, `-e2e` added), and the tests read it from `dist-next/latest.yml`.
5. **What the fresh leg's test writes to `settings.json`, and how its five seconds are measured.** Answered in 6.7.
6. **Which helper freezes MiniDJ, and which cable timings are required or only printed.** Answered in 6.8 (the job's
   helper; the cable off right after a quit, within 5 s of a kill, within 8 s of a freeze).
7. **Whether an update shows "Windows protected your PC".** A call: expected not to (MiniDJ's own download carries no
   internet mark), stated as expected in section 2 and put on the checklist rather than promised.
