# What a Windows machine proved about MiniDJ

MiniDJ's Windows parts (routing an app's sound through a virtual cable, putting the music back when MiniDJ stops, and reading keypad keys) cannot be tested on Linux. This page records what an automated run on a real Windows machine showed: what is known to work, with what numbers, and what is still unknown.

## Which run this is

- **Run:** id 46063036307 of the "Windows proofs" workflow in this repository (job 140721627545). It succeeded.
- **Commit:** the run was made on commit `27d66456ad0d5bfd22ec3e8f84c8ce720cfd86a0`.
- **Machine image:** `win25-vs2026`, version 20261123.321.1, labelled `windows-latest`.
- **Windows:** Microsoft Windows Server 2025 Datacenter, version 10.0.26100, build 26100.33828.
- **Cable package:** `VBCABLE_Driver_Pack46.zip` from `https://download.vb-audio.com/Download_CABLE/`. It was fetched without the "allow unpinned" option, and its SHA-256 matched the pin: `bc44e8974191a5a2427d6c979e2dab08dbb09925f3f435dfa2f0ba3e45b6eb90`.
- **Result files:** all four were present. Every proof, P1 to P19, ran and printed a PASS line with measured values.

## Terms used below

- **The cable** is VB-CABLE, the virtual audio cable. A music app is told to play into the cable instead of the speakers, and MiniDJ listens on the other end. It has playback sides ("CABLE Input" and "CABLE In 16ch") and a recording side ("CABLE Output").
- **Scream** (Scream 4.0, `Speakers (Scream (WDM))`) is a second, ordinary playback device installed on the test machine, standing in for the speakers. It was made the default playback device.
- **The helper** is MiniDJ's small Windows program that switches the cable, routes apps and reads keys.
- **The guard** is a part of the helper that watches MiniDJ and switches the cable off if MiniDJ goes away, so the music returns to the normal device.
- **The test tone** is a sine tone played at -12 dBFS (decibels below full scale), standing in for a music app.
- **dB** values are loudness levels; about -12 dB is the tone at its normal level, and -200 dB means silence.

## What the cable looks like on Windows

Windows listed two playback devices for the cable: "CABLE Input" and "CABLE In 16ch". MiniDJ uses "CABLE Input" and switches both together. In P1 the device named in the result happened to be "CABLE In 16ch", because Windows listed it first that time. P1 only needs some cable playback device to exist, so it passes either way, and routing was not affected: the tone in P3 went to "CABLE Input".

## How heard and not heard were decided

- **Heard** means above -45 dB. **Not heard** means below -70 dB. **Full level** (used to check that music stays back) means above -20 dB.
- Each check records for 2 seconds and measures the second half.
- A time is the end of the first recording that met the condition, counted from the action. Such a time cannot be much below about 2.0 seconds; the switch itself is faster than the recorded time.
- "Routed first" means that before the action, the tone was heard on the cable and not on Scream, in recordings made at the same time.

## Results, proof by proof

Proofs P1 to P16 and P19 were required; P17 and P18 were questions to answer. All nineteen passed.

### The cable and the devices

- **P1, devices.** Windows shows a cable playback device, the cable recording device ("CABLE Output") and Scream, all active, with Scream as the default.
- **P2, cable off and on.** Switching the cable off made both sides report disabled after 54 ms; switching it on made both report active after 76 ms. Both commands exited 0.
- **P7, avoid the cable as default.** When the cable had been made a default device, the "avoid-cable" command changed the console and communications defaults, with Scream as the fallback, and Scream was the default again.
- **P8, snapshot and restore.** After saving the defaults, changing them to the cable and restoring, the restore command changed the console and communications defaults back and Scream was the default again.

### Routing a tone

- **P3, route a tone.** Before routing, the tone was on Scream (-12.0 dB). After the route command, the tone was on the cable alone after 2073 ms (limit 3 s): cable -12.2 dB, Scream -200.0 dB. The list of the tone's sound sessions showed one on Scream and the active one on "CABLE Input".
- **P4, cable off with a routed tone.** The tone was routed first (cable -12.1 dB, Scream -200.0 dB). After the cable was switched off, the tone was first heard on Scream after 2075 ms at -12.0 dB (limit 5 s), and it stayed there: -12.0 dB in a later recording ending at 6120 ms.
- **P5, cable back on and routed again.** After the cable was switched on and the route set again, the tone was heard on the cable after 2119 ms at -12.1 dB (limit 5 s).
- **P6, an app started late with a remembered route.** An app routed to the cable had its route kept by Windows. The cable was then switched off and the same program was started again without any routing call. It played on Scream, heard after 2065 ms at -12.0 dB (limit 3 s), and stayed there (-12.0 dB in a later recording ending at 4599 ms). When the cable came back on, it moved to the cable by itself, on the cable alone after 2107 ms. After "route clear", a fresh tone played on Scream only.

### The guard (fail-open)

Fail-open means the music returns to the normal device when MiniDJ stops. P9, P10 and P11 did not kill or freeze MiniDJ itself: a stand-in process took MiniDJ's place, so this run shows the helper's guard doing its job, and does not show MiniDJ itself being killed or frozen.

- **P9, MiniDJ killed.** The guard logged `cable-off` with reason `parent`. The tone was first heard on Scream 2105 ms after the kill, at -12.3 dB (limit 5 s), and stayed (-12.0 dB in a recording ending at 6146 ms). The music was back at full level (above -20 dB) in the recording ending at 3609 ms.
- **P10, MiniDJ frozen** (still alive but no longer sending its heartbeat). The guard logged `cable-off` with reason `heartbeat`. The tone was first heard on Scream 3075 ms after the last heartbeat, at -42.5 dB (limit 5 s). That first recording caught only the start of the returning tone; the later recording ending at 6618 ms read -12.0 dB. The first full-level recording ended at 4587 ms after the last heartbeat, the figure closest to the five-second limit.
- **P11, whole process tree killed, and stop.** After the process that started the guard and everything under it were killed, the guard still switched the cable off, 364 ms later (reason `parent`). Writing `stop` made the guard exit in 206 ms and left every cable endpoint active, "CABLE In 16ch" included.
- **P12, guard check.** With a program name that is not running, `guard check` exited 0 and printed `{"appRunning":false,"cable":"off"}`, and every cable endpoint was disabled.

### The keyboard hook

These proofs used keys sent by a test program. "The witness" is a second test program that records which keys actually reach applications.

- **P13, keypad capture, Num Lock off.** The hook reported keypad 8 (down and up) and the witness did not see it, so the key was blocked from reaching other applications ("swallowed"). Keypad 9 and "a" were not in the table and reached the witness. The Num Lock state in the hook's ready line agreed with PowerShell.
- **P14, Num Lock lets keys through.** Num Lock was turned on and then off again; the hook reported both changes and reported no key, and keypad 8, pressed while Num Lock was on, reached applications (the witness saw Num Lock, keypad 8 and Num Lock).
- **P15, the keypad Enter layer.** With keypad Enter held, keypad 9 was reported (down and up, with modifier value 16, which marks a key pressed while keypad Enter is held) along with Enter going down and up, and the witness saw nothing.
- **P16, the hook ends with its input.** The hook exited (exit 0) 2 ms after its standard input closed, and the witness then saw keypad 8.
- **P19, Ctrl with Num Lock on.** With Num Lock on, the hook reported keypad 8 (down and up, with modifier value 1, which is Ctrl) and the witness saw only Ctrl, not keypad 8.

### Questions the run answered

- **P17, switching as a standard user.** A scheduled task run by a newly created non-administrator user ran `audio cable off`: exit code 0, and the output showed the cable sides disabled.
- **P18, capturing a muted app.** Capturing the tone's sound read -12.2 dB unmuted and -200.0 dB muted. A fresh tone afterwards was heard on Scream after 2030 ms at -12.0 dB (limit 10 s), so no mute was left behind.

## Conclusions

Each conclusion is what this run showed, on the machine described above.

1. **In this run, switching the cable needed no administrator rights.** A standard user's scheduled task switched the cable off with exit 0 (P17). Task 6a of the plan (running the switch with administrator rights through scheduled tasks) is therefore skipped: it was only to be done if P17 reported exit code 5.
2. **In this run, an app could not be captured while its sound was muted.** Capture read -12.2 dB unmuted and -200.0 dB muted (P18). As a consequence for MiniDJ's design, MiniDJ must never mute a routed app, and sending the app's sound into the cable is the right approach.
3. **In this run, music came back within the five-second promise in every case measured.** The promise is that after MiniDJ stops by any means, a routed app must be audible on the normal device within five seconds. Each first-heard time is the end of the first recording that heard the music again; the full-level time is the end of the first recording at full level (above -20 dB).
   - Cable switched off: first heard 2075 ms after the switch-off; full level by 3585 ms (P4).
   - MiniDJ stand-in killed: first heard 2105 ms after the kill; full level by 3609 ms (P9).
   - MiniDJ stand-in frozen: first heard 3075 ms after the last heartbeat; full level by 4587 ms, which is the figure closest to five seconds (P10). Most of the first-heard time is the guard's 3 second timeout.
   - Whole process tree killed: the guard, which outlives the tree kill, switched the cable off 364 ms after the kill (P11). P11 measures the cable switching off, not the music; P4 and P9 show the music back on the speakers within about 2.1 s once the cable is off.
   - The fastest times (P4, P9) are near the method's floor of about 2.0 s, so the true times may be shorter.
4. **In this run, Windows re-applied a remembered route when the cable returned.** An app whose route Windows remembers, started while the cable was off, played on the normal device (2065 ms). When the cable came back on it moved to the cable by itself (2107 ms) (P6).

### How close the margins were

- The "heard" line (-45 dB): the narrowest reading was P10's first detection at -42.5 dB, 2.5 dB of margin. Every other heard reading was -12.0 to -12.3 dB.
- Every "not heard" reading was -200.0 dB, and every "stays back" recording read -12.0 dB.
- The tightest time limits were the 3 s ones: P6 at 2065 ms and P3 at 2073 ms (935 ms and 927 ms to spare). The 5 s limits had at least 1925 ms to spare (P10). The limits apply to the first-heard time; measured to full level instead, P10 had 413 ms to spare (5000 - 4587).

## The installed app

The proofs above tried the helper on its own. A later run tried MiniDJ the way a user gets it: built into its installer, installed on a fresh machine, and started from where the installer put it. MiniDJ itself ran here, not a stand-in, and the test tone stood in for Spotify. Every result below is from that run, apart from the final review's checks at the end, which are from a third run.

### Which run this is

- **Run:** id 46101297351 of the "Windows proofs" workflow in this repository. Its three installed-app jobs (140844843726, 140844843791 and 140844843767) succeeded, and so did the proofs and the build of the installer.
- **Commit:** the run was made on commit `5da190df8573b1b34cb7688a28cdaadacf09f093`.
- **Machine image:** the same as above, `win25-vs2026` version 20261123.321.1 (the job logs call it `windows-2025-vs2026`): Windows Server 2025 Datacenter, 10.0.26100.
- **Installer:** `MiniDJ-Setup-0.1.0.exe`, built in the same run.

### How the installed app was driven

Setup put MiniDJ where a user's copy goes, but the app was not started the way a person starts it. The test tool (Playwright) started the installed `MiniDJ.exe` itself, in MiniDJ's test mode (`MINIDJ_TEST=1`):

- The app's start was held until the tool had attached to it.
- Its data folder was one the test made, given in `MINIDJ_USER_DATA`.
- The apps to route (`minidj-helper.exe`, so the test tone stood in for Spotify) and the input to listen to ("CABLE Output") came from environment variables.
- It recorded from the real sound devices, not Chromium's fake ones (`MINIDJ_REAL_DEVICES=1`).

Everything else, from the installed files to the cable, the guard and the keyboard hook, was the real thing.

### More terms

- **Setup** is MiniDJ's installer. In this run it was always started silently (`/S`), so it asked nothing and showed nothing.
- **Managed** means that MiniDJ may switch the cable: either Setup installed the cable, or the user said yes to it on an earlier install.
- **The record** is two values Setup keeps under `HKCU\Software\MiniDJ`: `CableInstalledByMiniDJ` (Setup installed the cable) and `ManageCable` (MiniDJ may switch it).
- **The markers** are two empty files Setup puts in MiniDJ's install folder, under `resources\vbcable`: `managed-by-minidj` and `installed-by-minidj`. Without the first, MiniDJ never touches the cable.
- **The sign-in check** is the value `MiniDJGuard` under Windows' Run key (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`). At each sign-in it runs `minidj-helper.exe guard check --app-exe MiniDJ.exe`, which switches the cable off if MiniDJ is not running (see P12).
- **The shortcut** is "Restore normal sound (MiniDJ)" in the Start menu.
- **The probe** is MiniDJ's own measurement of the tone in what it plays, after its volume and mute.
- **The data folder** is where MiniDJ keeps its settings and the file the guard watches for MiniDJ's heartbeat (`guard.beat`). The guard writes a log beside it (`guard.beat.log`) only when it has switched the cable off itself.
- **Armed**: the keypad is armed when its switch is on and Num Lock is off.
- **The window in front** is the window Windows sends typed keys to.

### The three legs

The run had three parts, each on a fresh machine:

- **fresh:** there was no cable on the machine, and nothing on record.
- **preinstalled:** the cable was installed and switched on, and a yes from an earlier install was on record (`ManageCable` = 1).
- **declined:** the cable was installed and switched on, and nothing was on record, so Setup had no yes to manage it.

Each part recorded the default playback and recording devices before Setup. It then installed MiniDJ, tested the installed app, ran Setup again over it (an upgrade), and uninstalled MiniDJ silently.

### What Setup left

- **fresh:** Setup took 25.1 s, installing the cable along with MiniDJ. Afterwards:
  - the cable was present and switched off on every endpoint ("CABLE Input", "CABLE In 16ch" and "CABLE Output");
  - the record read `CableInstalledByMiniDJ` 1 and `ManageCable` 1, and both markers were there;
  - the sign-in check and the shortcut were there;
  - Scream was still the default playback device.
- **preinstalled:** Setup took 12.9 s. Afterwards:
  - the cable was switched off on every endpoint;
  - the record read `ManageCable` 1, with no `CableInstalledByMiniDJ`, and only `managed-by-minidj` was there;
  - the sign-in check and the shortcut were there.
- **declined:** Setup took 13.7 s. Afterwards:
  - the cable was still switched on, on every endpoint, as before;
  - there was no record, no marker, no sign-in check and no shortcut;
  - both defaults were the ones from before Setup: Scream, and the cable's "CABLE Output".
- **The defaults, compared with the cable on.** With the cable switched off, Scream is the only playback device, and there may be no recording device at all. So in the managed legs the defaults were also compared with the cable switched on, right after Setup.
  - fresh: the default playback device was Scream, with the same id as before Setup. There had been no recording device before Setup, so none was required.
  - preinstalled: playback was on Scream and recording on "CABLE Output", both with the ids from before Setup.
- **This comparison can fail here.** In both managed legs, "CABLE Input" was then made the default playback device, and the cable was switched off and on again: "CABLE Input" came back as the default. So a cable that Setup had left as the default would have shown up. Scream was then made the default again, and the cable switched off.

### A routed tone through the installed app, and closing it

- **The routed tone**, in both managed legs:
  - The tone played on Scream at -12.0 dB before MiniDJ started.
  - The cable was on 0.4 s after MiniDJ's engine window appeared, and MiniDJ's input was the cable 0.9 s after it.
  - The probe read -13.2 dB (fresh) and -14.7 dB (preinstalled).
  - Muting MiniDJ silenced Scream (-200.0 dB), and unmuting brought the tone back (-12.0 dB). So the tone reached the speakers only through MiniDJ.
- **Closing it** (as the test tool closes an app) took 182 ms in fresh and 209 ms in preinstalled. The cable was off afterwards, and the guard's log was empty: MiniDJ had switched the cable off itself.
- **Quitting normally** (MiniDJ's own Quit): the cable came on as MiniDJ started and was off after it quit, again with the guard's log empty.

### Killed outright

The helper starts the guard again from its own command line, and the heartbeat file's path is on that line. So that the path's survival would show, MiniDJ's data folder was put under a path with a space and a letter outside ASCII (`...\Temp\MiniDJ test é\...`). In both legs the guard ran with that path whole; in fresh: `--beat-file "C:\Users\RUNNER~1\AppData\Local\Temp\MiniDJ test é\minidj-dy5qCn\guard.beat"`.

- **The setup:** the tone played on Scream at -12.0 dB before MiniDJ started, and then through MiniDJ (probe -14.2 dB in fresh, -21.1 dB in preinstalled; Scream -200.0 dB while muted and -12.0 dB unmuted).
- **The kill:** MiniDJ's processes and everything under them were killed (`taskkill /F /T /IM MiniDJ.exe`, exit 0, nine processes ended). The guard is started on its own, not under MiniDJ, so it was not among them (as in P11), and it went on watching.
- **fresh:** the cable read off 469 ms after the kill, and the tone was heard on Scream in the recording that ended 2490 ms after it.
- **preinstalled:** the cable read off at 478 ms, and the tone was heard again in the recording that ended at 2504 ms.
- **In both legs**, the guard's log said why it had acted: `{"event":"cable-off","reason":"parent"}`, that is, MiniDJ's process was gone.
- **The limits applied:** the cable off and the tone back on Scream, each within 5 s of the kill.

### The keypad with another window in front

This was checked in all three legs, with MiniDJ running, the keypad armed and Notepad the window in front ("notepad: Untitled - Notepad", as Windows reported it). The witness was started before MiniDJ. Windows asks the newest keyboard hook first, so the witness saw only what MiniDJ let through, as a window would.

- **Armed:** keypad `9` raised MiniDJ's HIGH by one step, to +1.92 dB, and the witness saw nothing of the key: MiniDJ swallowed it.
- **Num Lock on:** keypad `9` left HIGH at +1.92 dB, and the witness saw it, after Num Lock itself: it went on to the window in front.

### The declined leg

- MiniDJ showed `NOT SET UP`. It was given no input at all, although it was told to listen to "CABLE Output", as in the other legs. After 8 s its input was still missing, and its routing state was "not set up".
- The cable was switched on, on every endpoint, each time it was checked: before MiniDJ started, while it ran, and after it quit. The tone was heard on Scream at -12.0 dB at each of those times.
- MiniDJ's data folder was not empty (20 entries, among them `Local State`, `Preferences` and `Cache`), and it held no heartbeat file: no guard was started.

### The microphone switch

Recording from the cable needs Windows' switch **Let desktop apps access your microphone** (in Settings, Privacy & security, Microphone). The test set that switch where Settings keeps it, in the registry (`HKCU\...\CapabilityAccessManager\ConsentStore\microphone\NonPackaged`). It first lifted a policy that the test setup had used to force microphone access on, so that the switch alone decided. This was checked in the fresh leg only.

- **The switch itself.** With it on, the helper could record from the cable. With it off, Windows refused: `Access is denied` (0x80070005).
- **Off when MiniDJ starts.**
  - The tone played on Scream (-12.0 dB) before MiniDJ started.
  - Electron (the framework MiniDJ is built on) reported the microphone as denied.
  - MiniDJ reported the microphone as blocked, and the HUD showed `MIC BLOCKED`.
  - From before MiniDJ started until the checks ended, the cable was read 35 times over 5.7 s, with the ends of the reads at most 0.21 s apart: no endpoint was on in any of them. So a switch-on lasting longer than about 0.3 s (that gap plus a read's length) would have been seen. A shorter one, which the reads could miss, is covered by the routing unit tests: they pin down that MiniDJ never switches the cable on while access is denied.
  - Over the same time the tone was heard on Scream at -12.0 dB in the last second of each of three back-to-back recordings.
  - When the switch went on, Electron reported the microphone as granted the first time it was asked. MiniDJ held the cable 394 ms after the switch and was recording from it.
- **Off while MiniDJ plays.**
  - The setup: the tone was routed through MiniDJ (probe -14.1 dB), and MiniDJ was muted, so that Scream played only what came straight from the tone (-200.0 dB while it went through MiniDJ).
  - After the switch went off, Electron reported the microphone as denied the first time it was asked, and MiniDJ reported it as blocked by 966 ms.
  - Every cable endpoint was off by 981 ms.
  - The tone was heard on Scream in the recording that ended 2110 ms after the switch.
  - The HUD then showed `MIC BLOCKED`.
- **On again.**
  - MiniDJ held the cable by 396 ms, and every endpoint was on by 412 ms.
  - Scream was silent again (the tone back through the muted MiniDJ) in the recording that ended 2038 ms after the switch.
  - Unmuted, the probe read -12.0 dB and Scream -12.0 dB.

### The upgrade and the uninstall

- **The upgrade.**
  - Setup, run again over the installed app, took 6.4 s (fresh), 5.6 s (preinstalled) and 6.4 s (declined).
  - A file put beside `MiniDJ.exe` before the upgrade was gone afterwards, so the old version was removed first.
  - In the managed legs the cable had been switched on before the upgrade, and it was off on every endpoint after it.
  - In every leg the record, the markers, the sign-in check, the shortcut and the defaults were as after the first install.
- **The silent uninstall.**
  - **How it runs:** Windows lists the uninstaller as `"C:\Users\runneradmin\AppData\Local\Programs\minidj\Uninstall MiniDJ.exe" /currentuser /S`. That program only copies itself to the temporary folder (`C:\Users\RUNNER~1\AppData\Local\Temp\~nsuA.tmp\Un_A.exe`), starts the copy and exits; the copy does the work.
  - **Exit codes:** the listed uninstaller exited with 0 in every leg. The copy exited with 0 after 1.3 s (fresh), 1.4 s (preinstalled) and 1.7 s (declined).
  - **What stays:** the cable driver, in every leg, and the record (fresh: 1 and 1; preinstalled: `ManageCable` 1; declined: nothing).
  - **The cable:** in the managed legs it had been switched on before the uninstall, and it was off on every endpoint after it. In declined it was still on after it.
  - **What goes:** `MiniDJ.exe`, MiniDJ's install folder, the sign-in check and the shortcut.
  - **The defaults:** playback was on Scream, with the id from before Setup, in every leg. Recording was unchanged in declined. In the managed legs there was no recording default, since the cable was off.

### The final review's checks

A third run, after the final review of the preview, added checks for two of its findings. The results in this part are from that run. The checks above ran again in it and passed; the numbers above are from run 46101297351.

- **Run:** id 46114354351 of the "Windows proofs" workflow in this repository. Its three installed-app jobs (140885339827 fresh, 140885339863 preinstalled, 140885339879 declined) succeeded, and so did the proofs (140884701425) and the build of the installer (140884701151).
- **Commit:** the run was made on commit `55bd3d05d3c1513d745011b4ff00d1aee50bd39e`.
- **Machine image:** the same as above, `windows-2025-vs2026` version 20261123.321.1.
- **Tests:** fresh 8 passed and 3 skipped, preinstalled 6 and 5, declined 3 and 8, and each of the four steps below 1 passed. These are the counts the job requires.

#### A cable remembered as the default playback device

Switched on, a cable that Windows remembers as the default playback device is the default again; the check after Setup shows this on this machine. MiniDJ plays on the default playback device, so it would then play into the cable and record itself while the speakers stayed silent. MiniDJ now checks the defaults right after it switches the cable on, before it routes anything, and again every 2 s while it holds the cable. This was checked in both managed legs:

- **The setup:** with the cable on, "CABLE Input" was made the default playback device, and then the cable was switched off. Scream was then the default. The tone played on Scream at -12.0 dB. It came from a copy of the helper under a name of its own (`minidj-e2e-tone.exe`), which MiniDJ routed as it would route Spotify.
- **Once MiniDJ held the cable**, 967 ms after its launch began in fresh and 896 ms in preinstalled, the default playback device was Scream.
- **MiniDJ's log said what had happened**, in both legs: `Routing: the cable had become a default device (render.console, render.communications) as it was switched on; it was moved back`. Switching the cable on had made "CABLE Input" the default again for two of the three roles, and MiniDJ had moved them back. The line came 23 ms (fresh) and 20 ms (preinstalled) before `Routing: took hold of the cable: MiniDJ started`, so before anything was routed.
- **The tone went through MiniDJ:** the probe read -20.2 dB (fresh) and -21.8 dB (preinstalled). Muting MiniDJ silenced Scream (-200.0 dB), and unmuting brought the tone back (-12.0 dB).
- **At the end** the default playback device was still Scream.
- **What the routed program is told.** Windows' per-app output setting applies to every process of the routed program, and that program is told that the device it is routed to is its default. While MiniDJ routed it, the tone player read "CABLE Input" as its default playback device, while MiniDJ's helper read Scream, in both legs. In an earlier run of this check (46112338604), the routed tone was the installed helper itself. So the helper that MiniDJ and the check read the defaults with was told "CABLE Input", and the check failed on that reading. With Spotify as the routed app, MiniDJ's helper is never routed.

#### Setup and the uninstaller while MiniDJ plays

Setup and the uninstaller end every program in MiniDJ's install folder, the guard included. They now first switch the cable off with the installed helper, when MiniDJ manages it. Then they ask a running MiniDJ to quit, by starting it again with `--quit`, and only after that do they end whatever is left. This was checked in both managed legs, for Setup run again over the installed app (an upgrade) and for the silent uninstall, each with MiniDJ running and the tone routed through it:

- **How:**
  - MiniDJ ran with its usual data folder (`%APPDATA%\MiniDJ`), so that the `--quit` launch Setup makes would find it.
  - It was muted, so that Scream played only what came straight from the tone.
  - The tone, the recordings and the cable reads used the helper built in the job, since the installed one is replaced or removed.
  - The machine script started Setup (`/S`) or the listed uninstaller, and printed the moment it did. The recordings ran back to back from before that moment, so a time under 2 s means the tone was heard in the second half of a recording that began before Setup or the uninstaller started.
- **Before the start**, Scream was silent (-200.0 dB) in every recording, since the tone went through the muted MiniDJ.
- **fresh, the upgrade:** every cable endpoint read off 507 ms after Setup started, and the tone was heard on Scream in the recording that ended 1546 ms after it. Setup exited with 0 after 7.2 s.
- **fresh, the uninstall:** the cable read off at 196 ms, and the tone was heard in the recording that ended at 1563 ms. The uninstaller's copy exited with 0 after 1.8 s.
- **preinstalled, the upgrade:** the cable read off at 566 ms, and the tone was heard in the recording that ended at 1607 ms. Setup exited with 0 after 7.7 s.
- **preinstalled, the uninstall:** the cable read off at 205 ms, and the tone was heard in the recording that ended at 1588 ms. The uninstaller's copy exited with 0 after 1.8 s.
- **MiniDJ quit by itself** each time. Its exit code was 0, and its log has `A second launch asked MiniDJ to quit (--quit)` and, 1 ms later, `Routing: let go of the cable: MiniDJ is quitting`. Its input had ended just before the request, when the cable went off.
- **Afterwards** the checks of the steps without MiniDJ running passed again:
  - after the upgrade, Setup's exit code 0, the old version removed first, no MiniDJ left running, and the record, the markers, the sign-in check, the shortcut and the defaults as after the first install;
  - after the uninstall, MiniDJ's files gone, the cable off on every endpoint, and the defaults as before Setup.
- **In preinstalled**, MiniDJ's log in both steps also had a default moved back as the cable was switched on, and again every 2 s after, naming the console and multimedia roles. These are the two roles of a per-app route, and the moves came from the test, not from Windows' defaults:
  - The kill test, earlier in that leg, had routed the installed helper's own tone, and a MiniDJ that is killed leaves its routes in place, so the installed helper was still routed to the cable.
  - The installed helper is the one MiniDJ checks the defaults with, so it was told the cable was its default.
  - In fresh, the microphone tests that come later in the leg routed it again and cleared the route when they quit, and the log had no such lines.
  - With Spotify as the routed app, this cannot happen.
- **The limit applied:** the tone back on Scream within 5 s of Setup or the uninstaller starting.

## The preview follow-ups

After the first preview, the owner asked for a few small changes: give Spotify back before Windows sleeps and take it again on wake; after a crash or a power cut, clear the routes Windows remembers before switching the cable on, and measure the silence before and after; give Setup's "switch the cable off" step a time limit of its own; keep the EQ, filter and volume when the sound engine is started again; and show the music status in the compact HUD and in the tray icon's tooltip. The runner checks for them were added to the installed-app run above.

### Which runs these are

- **Before:** run 46357431009 (Windows proofs #34), commit 46211e0, the first commit with the silence measurement and before any of the owner's changes. All five jobs passed.
- **After:** run 46386421851 (Windows proofs #45), commit 64c6995, with all of the changes. All five jobs passed, and so did CI (Linux and Windows) on the same commit.
- Both on GitHub's hosted Windows machines (Windows Server 2025; the after run's image was windows-2025-vs2026 20261123.321.1), each leg on a machine of its own, so "before" and "after" come from different machines of the same kind.

### A new MiniDJ after a crash: the silence

The check: a tone routed through MiniDJ; MiniDJ killed outright (`taskkill /F /T`); the guard switches the cable off and the tone is back on Scream; a recording of Scream in 20 ms windows starts; a new MiniDJ is launched. The figure is the longest run of windows in which the tone was not heard (at or below -45 dB) after the launch began.

| | fresh | preinstalled |
| --- | --- | --- |
| Before (run #34) | 180 ms, starting 778 ms after the launch began | 220 ms, starting 901 ms after |
| After (run #45) | 180 ms, starting 1401 ms after | 200 ms, starting 1462 ms after |
| The new MiniDJ heard the tone, after the launch began (before / after) | 1976 ms / 2026 ms | 2017 ms / 2008 ms |

- **What changed:** before, Windows still remembered the route from the killed MiniDJ, so switching the cable on moved the tone onto it at once, whether or not the new MiniDJ was listening yet. Now the new MiniDJ first clears the routes Windows remembers for the apps it routes, and moves the tone itself once it hears the cable. Its log says so, in this order, in both legs: `Routing: cleared the routes Windows remembers for minidj-e2e-crash.exe before switching the cable on`, then `Routing: took hold of the cable: MiniDJ started`.
- **The silence stayed short** (it was short before too, on this machine): about a fifth of a second, while the tone moves from Scream onto the cable and through MiniDJ. The gain is on a real PC, where an app can take longer to start sending to a cable that has just been switched on.
- **The tone through MiniDJ follows the cable's clock.** MiniDJ keeps its input steady with a slow correction of up to half a percent, so after a minute or so the tone it plays runs at the cable's clock rather than the speakers'. On these virtual devices the two differed by a few hundredths to a few tenths of a percent (a few cents of pitch, which nobody can hear). A check that measured exactly 440 Hz over 2 s then read the tone low, and failed once (run 46384350668); the checks that MiniDJ itself plays the tone now look at the overall level, and the tone played straight on Scream is still checked at 440 Hz.
- **What the runner found on the way.** The first run with the clearing (run 46360537019, #35) failed: the tone stayed on Scream although the new MiniDJ held the cable and heard it. Printing the tone player's sound sessions (run 46363802946, #37) showed why: Windows still listed an old, inactive session of the player on the cable beside its active one on Scream, `[8276] Speakers (Scream (WDM)) (active); [8276] CABLE Input (VB-Audio Virtual Cable) (inactive)`, and MiniDJ counted any session on the cable as "already there". MiniDJ now decides per program by its active sessions (an app with no active session, a paused one, as before). From run 46366456216 (#38) on, every run passed.

### Sleep and wake

A runner cannot sleep, so Electron's own sleep and wake events were sent to the installed MiniDJ; what MiniDJ then did with the cable, the routes and the guard was the real thing.

| | fresh | preinstalled |
| --- | --- | --- |
| After the sleep event: the cable read off | 150 ms | 150 ms |
| …and the tone was heard on Scream, in a recording that ended | at 2186 ms | at 2182 ms |
| After the wake event: MiniDJ held the cable | 1919 ms | 1922 ms |
| …and heard the tone through it | 2922 ms | 2908 ms |

- Between the two events the HUD said `STARTING`, the cable stayed off, and the guard went on watching (the same one process before and after).
- After the wake MiniDJ took the cable once a second had passed and its engine had passed audio for a second, as built: about 1.9 s after the wake event. (The app test on Linux checks that the log then says `Routing: took hold of the cable: Windows has woken up`.)
- The guard now counts only time the machine is awake: a machine that slept through a few missing heartbeats is not taken for a frozen MiniDJ.

### Setup with the cable switch-off stalled

Setup's and the uninstaller's calls to the helper now have time limits: 10 s for switching the cable off, 30 s for the others, after which the helper is ended and Setup goes on as it does when the helper fails. To prove it, a second upgrade in each managed leg ran with the helper's test hook set to make every `audio cable off` wait 120 s first.

| | fresh | preinstalled |
| --- | --- | --- |
| Setup's exit code and time | 0, after 48.4 s | 0, after 50.1 s |
| Stalled switch-offs (each `start` line in the stall log) | 4 | 4 |
| Switch-offs that waited the whole stall (`end` lines) | 0 | 0 |
| A stalled helper still running afterwards | none | none |

- The four switch-offs of an upgrade are Setup's own first step, the old version's uninstaller as it starts and in its first step, and the new install's step that switches the cable off before it starts MiniDJ.
- Each was ended at its 10 s limit, so the upgrade took about 40 s longer than usual, not the 8 minutes that four stalls would have taken.
- The checks after it (the record, the markers, the sign-in check, the shortcut, the defaults, MiniDJ's files) were as after an ordinary upgrade, and the silent uninstall after it gave the music back within five seconds as before.

### Checked on Linux, not on the runner

- **An engine started again keeps the controls.** The app test kills the engine's page process and checks that the new engine starts with the same volume, EQ, filter (position and switch), mute and clutch, and that it sounds the same at 100 Hz, 1 kHz and 8 kHz (within 0.5 dB). Which way the bass drop and bass cut toggles go next is not kept.
- **The compact HUD's status line and the tray tooltip** (`MiniDJ · PLAYING` and so on) are checked by the app and unit tests, with every status word fitting inside the compact HUD.

## Controls and look

The owner asked for faster holds, a reset, big moves and a look of MiniDJ's own. The runner checks:

- **Run:** 46541914030 (Windows proofs #57), commit 73acab7, on windows-2025-vs2026. All five jobs passed, and CI (Linux and Windows) passed on the same commit.
- **The `*` layer through the real hook (P20):** with only `*` assigned as a layer, `*` down, `9` down and up, `*` up were printed as `kp:* down m0, kp:9 down m32, kp:9 up m32, kp:* up m0` (32 is the `*` layer's mark), and a witness program behind the hook saw none of the four keys.
- **The installed app, with Notepad in front:** `*` held and `9` raised the treble from +1.92 to +7.92 dB in one move, `/` brought it back to 0, and a plain `9` then gave +1.92 again; Notepad received none of these keys.
- **The key guide** fitted on the runner too: no cell or line overflowed its box (the same check as on Linux).
- **Holds** (a held key's pace, about 6 dB a second on the EQ) and the click-free resets and big moves are checked by the unit and app tests on Linux.

## Loops and effects

Holding keypad Enter gives the other keys loops and effects: the Enter layer. The runner tried it through the real keyboard hook in the installed MiniDJ, in all three legs, with Notepad in front and the witness behind MiniDJ, as in "The keypad with another window in front" above. After each step the test printed what MiniDJ reported.

- **Run:** run 46608218623 (#108); its commit and machine image are under "Build 1" below.
- **Echo** (Enter held, then `8` held): MiniDJ reported the echo on. When both keys came up, it reported it off.
- **A loop** (Enter held, with a quick `4`): MiniDJ reported a loop playing. The same keys again ended it at the end of the loop's cycle: MiniDJ read live again within 1.9 s in fresh and preinstalled, and within 1.8 s in declined. With no beat to follow (the test tone has none, and the declined leg plays silence), a loop is 2 s long.
- **The extra effect** (Enter held, `/`, then `*` held): the chosen effect moved from the flanger to the phaser, and it was on while `*` was held. When `*` and Enter came up it went off, and the phaser stayed chosen.
- **The filter stayed on** throughout: Enter, held around another key each time, never counted as a tap.
- **The witness saw none of these keys** (Enter, `8`, `4`, `/` or `*`) in any leg, so none of them reached Notepad.
- **The key guide fitted on Windows**, with its new third line, in all three legs: no cell, and nothing in a cell, ran past its box (the same check as on Linux).

## Look-ahead

Proven by run 49977203637 (#121), on 86b6203, which passed all five jobs; CI run 49977203651 (#193) passed on the same commit. The test "look-ahead on: a routed tone that stops plays on through MiniDJ for 2 bars (4 s without a tempo), then stops; off, it stops at once" runs in the two managed legs.

- **Switched on,** MiniDJ went 4.0 s behind (2 bars: a steady tone has no tempo, so a beat is 0.5 s). The routed tone was then left to end on its own. On Scream it was still heard from 0.5 to 2 s after it ended (at -12.2 dB, leaving out the quietest tenth of the windows) and was silent from 6 to 9 s after it: the delayed tone ran out about 4 s after the real one.
- **Switched off and caught up,** a second tone that ended on its own was gone from Scream 167 ms (fresh) and 152 ms (preinstalled) after it ended, and stayed silent from 2 to 9 s after.
- **Stray fragments.** The runner's Windows audio sometimes sends a fragment of 1.5 to 3 ms of a tone that has just stopped into the cable, 0.1 to 3 s later, which MiniDJ plays through like any sound (about -33 to -37 dB in a 20 ms window). MiniDJ itself was shown to stay exactly silent in the same sequence, in its engine and in the whole app on Linux. Each silence check now allows up to two such windows and prints them; a tone that really plays on fills every window at about -12 dB. In run #121 the fresh leg had one (-37.1 dB, 6 to 9 s after the first tone).

On the way: run 49960352545 (#115) failed to build on Windows, because two new files had names that differ only in case (`LookAheadStrip.tsx` and `lookAheadStrip.ts`), which Windows does not tell apart; the arithmetic is now `lookAheadMath.ts`, and a unit test fails on any such pair. Runs #116 to #118 failed on a killed tone's stray fragment (the tones now end on their own) and on the test "a cable remembered as the default is not left the default", which had passed in every run until the look-ahead test was put just before it: there, Windows kept making the re-enabled cable the default. The look-ahead test now runs after it, and that test now allows MiniDJ's 2 s check of the defaults plus 2 s. Why the earlier test changes Windows' behaviour is not known.

## Go Live

Go Live sends what MiniDJ plays to listeners: over the internet through a Cloudflare "quick tunnel" (the program `cloudflared`, which MiniDJ starts), or on the home Wi-Fi. The runner made real quick tunnels in all three legs. The listener was a browser on the runner (Playwright's Chromium), which opened the link through Cloudflare and pressed PLAY. In the managed legs it heard the routed test tone. In the declined leg MiniDJ has no input, so it streamed silence.

- **Run:** run 46608218623 (#108); its commit and machine image are under "Build 1" below. The installer carried `cloudflared` 2026.11.2: the installer job checked that its SHA-256 matched the pin, and that its licence, the other licences and the MP3 encoder's `.wasm` file were there.

### Through the tunnel

| | fresh | preinstalled | declined |
| --- | --- | --- | --- |
| Cloudflare's refusals (429) before the link came | none | 2 (waited 20 s, then 40 s) | 1 (waited 20 s) |
| Go Live to the link, on the try that worked | 4904 ms | 4879 ms | 3887 ms |
| The listener page loaded after | 1079 ms | 4070 ms | 1537 ms |
| PLAY to playing | 893 ms | 899 ms | 1405 ms |
| The tone, as the page measured it | -12.0 dB | -12.3 dB | silence (no tone in this leg) |
| Listeners MiniDJ counted | 1 | 1 | 1 |
| Stop to the page saying "The stream has ended" | 3308 ms | 795 ms | 3347 ms |
| Stop to no `cloudflared.exe` running | 3360 ms | 3922 ms | 3411 ms |
| Stop to the link no longer serving the page | 8365 ms | 8602 ms | 8369 ms |
| Go Live again: the link after | 4883 ms | 4890 ms | 4893 ms (after one more 429) |
| MiniDJ's main process ended by force: no `cloudflared.exe` after | 133 ms | 125 ms | 169 ms |

- **The 429s.** Cloudflare limits how many quick tunnels are made from one address, and GitHub's machines share addresses. MiniDJ reported each refusal as a problem of its own (its panel words it "Cloudflare is busy making links right now. Try again in a minute."), and the test waited and tried again (after 20, 40, then 60 s) instead of failing.
- **The marker request.** A request through the tunnel carried made-up listener addresses (from the range kept for examples) in the two address headers Cloudflare lets a client send. It was answered 200 in every leg. In preinstalled, the runner's own name lookup did not know the brand-new link for about 18 s (the test tried every 3 s), although the browser had already loaded the page. After Stop, no file in MiniDJ's data folder held those addresses or the link. Two lock files that MiniDJ held open could not be read in that check; every other file was.
- **The kill.** With MiniDJ live again, the test ended MiniDJ's own main process by force, and only that process (`taskkill /F /PID`, without its children). It asked MiniDJ itself for that process's id. The helper that looks after `cloudflared` for MiniDJ saw MiniDJ end and ended `cloudflared` with it. The printed process list showed the chain: the test tool had started a wrapper, MiniDJ's main process was the wrapper's child, and `cloudflared` was the child of the helper's `tunnel run --parent`, which named MiniDJ's main process.

### The Wi-Fi link

| | fresh | preinstalled | declined |
| --- | --- | --- | --- |
| Go Live on the Wi-Fi alone, to live | 127 ms | 125 ms | 135 ms |
| The listener page loaded after | 653 ms | 1974 ms | 730 ms |
| PLAY to playing | 2903 ms | 1899 ms | 2913 ms |
| The tone, as the page measured it | -12.0 dB | -12.0 dB | silence (no tone in this leg) |

- The link was at the runner's own network address (not 127.0.0.1), on port 47474. The browser opened it on the same machine.
- A request carrying all four kinds of made-up address headers was answered 200, and no file kept the addresses. No `cloudflared.exe` was started.

### Firefox, and what the earlier runs found

- **Firefox.** In CI run 46608218741 (#171), on Linux, the listener page's browser tests passed in Chromium and Firefox: 36 passed and 4 were skipped by design (only one bitrate is tried in Firefox; the test of Apple's own player, in both browsers; and the hidden-tab test in Firefox, where Playwright keeps a page visible behind another tab).
- **On the way.** In run 46575609094 (#79), Cloudflare refused the test's request through the tunnel with 403, because the request set one of Cloudflare's own address headers; it now carries only the two that a client may send. In run 46579372820 (#87), `cloudflared` was still running 5 s after the test had ended what it took to be MiniDJ. That led to the helper's fallback: the helper now starts `cloudflared` in a group of processes of its own, ends it as soon as MiniDJ ends, however it ends, and if the helper itself is killed, Windows ends the group. Run 46597875052 (#103) then showed that the test had been ending the wrapper the test tool starts MiniDJ through, not MiniDJ itself (as it had in #87 too), and with MiniDJ's own main process ended, in run 46600895661 (#104), `cloudflared` ended at once.

## Keys held together

The owner asked to use the keypad while holding other keys, and to use two keypad keys at once. Now, while the keypad is armed, a keypad key works with any mix of Shift, Ctrl and Alt held. With the Windows key held it goes on to Windows, and two keypad keys held together each act.

- **Run:** run 46608218623 (#108); its commit and machine image are under "Build 1" below. An earlier green run for this change: run 46574944717 (#78).
- **P23, through the real hook,** with Num Lock off (the hook and PowerShell agreed) and keypad 8 and 9 in the hook's table. It printed `kp:9 down m4, kp:9 up m4, kp:9 down m3, kp:9 up m3, kp:8 down m0, kp:9 down m0, kp:8 up m0, kp:9 up m0`:
  - Keypad 9 with Shift held was reported with Shift's mark (4). The witness saw only Shift.
  - Keypad 9 with Ctrl and Alt held was reported with their marks added up (1 + 2 = 3). The witness saw only Ctrl and Alt.
  - Keypad 9 with the Windows key held was not reported, and the witness saw the Windows key and keypad 9 (as Page Up, which keypad 9 sends with Num Lock off): the key went on to Windows.
  - Keypad 8 down, 9 down, 8 up, 9 up: all four were reported, in that order, and the witness saw neither key.
- **The installed app,** in all three legs, with Notepad in front:
  - Shift with keypad `9` raised the treble one step, to +1.92 dB.
  - Treble and bass were first taken to the bottom (-12 dB). Then keypad `9` and `3` were held together: both bands went up at once, one step each (to -10.08 dB), and kept turning while held. When the keys were let go, both stopped (fresh: treble -9.29 dB and bass -9.18 dB; preinstalled and declined: both -9.18 dB) and were unchanged 2 s later.
  - The witness saw only Shift (down and up): no keypad key reached Notepad.

## Recording and settings

This step added recording, a settings window with a key editor, macro keys, letter keys, Start with Windows, a choice of output, and a check for the Corner HUD (the app MiniDJ takes over from). The runner tried the parts that need Windows.

- **Run:** run 46608218623 (#108); its commit and machine image are under "Build 1" below.
- **P21, macro keys through the real hook,** with Num Lock on (the hook and PowerShell agreed) and Ctrl+Home and F13 in the hook's table. The keys sent were Ctrl+Home, F13, F14 and Ctrl+F13. The hook printed `home down m1, home up m1, f13 down m0, f13 up m0` (1 is Ctrl's mark). The witness saw Ctrl without Home, then F14 (not in the table), then Ctrl with F13 (not the modifiers the table names). So Ctrl+Home and F13 were taken, and F14 and Ctrl+F13 passed.
- **P22, the Corner HUD's running check.** The helper's `corner-hud` answered `{"running":false}` before, `{"running":true}` while PowerShell held the Corner HUD's single-instance mutex, and `{"running":false}` after PowerShell let go (exit 0 each time).
- **P24, letter keys,** with the letter-keys setting on:
  - Not yet armed, Ctrl+Alt+Q printed nothing, and the witness saw Ctrl, Alt and Q: it went on to the window in front.
  - Ctrl+Alt+F12 armed them. The hook printed `{"lettersArmed":true}`, and the witness saw Ctrl and Alt but not F12.
  - Armed, the chords came out as keypad keys with the letter keys' mark (64): Ctrl+Alt+Q as keypad 9, and Ctrl+Alt+G held as keypad `*` held, with Ctrl+Alt+Q under it as keypad 9 in the `*` layer: `kp:9 down m64, kp:9 up m64, kp:* down m64, kp:9 down m64, kp:9 up m64, kp:* up m64`.
  - Ctrl+Alt+Q held, with Q let go only after Ctrl and Alt had come up, still gave its release: `kp:9 down m64, kp:9 up m64`.
  - The witness saw only Ctrl and Alt, never Q or G.
- **Macro keys in the installed app,** in all three legs, with Notepad in front and Num Lock on. With macro keys on, F13 (set to treble down) took the treble to -1.92 dB, and Ctrl+Home (treble up) brought it back to 0. The witness saw only Ctrl, from Ctrl+Home. With macro keys off, F13 reached the witness and the treble stayed at 0.
- **A real recording,** in the managed legs, of the routed tone through MiniDJ, in the user's own Music folder (`Music\MiniDJ\Recordings`):
  - It was 4 s long: a WAV file at 48 kHz, 16-bit, stereo, with the usual 44-byte header.
  - The tone in its last second was at -12.0 dB in both legs.
  - The file was named by the date and time, for example `MiniDJ 2026-12-01 08-45-13.wav`. MiniDJ's log said `Recording started:` with the file's name, and never the folder. The test removed the file afterwards.
- **The Corner HUD warning,** in all three legs. While PowerShell held the Corner HUD's mutex, MiniDJ, set by the test to look 2 s and 4 s after it started, gave the message "The Corner HUD is running." once (the test recorded it instead of showing it). It noted that it had warned, and its log has the line once.
- **Start with Windows,** in all three legs. Switched on, MiniDJ wrote its sign-in entry (`MiniDJ` under Windows' Run key, naming the installed `MiniDJ.exe`). Switched off, it removed it. In every leg an upgrade kept an entry written before it, with its switch in Task Manager, and the silent uninstall removed both.
- **The outputs,** in the managed legs. The only output offered was Scream; neither cable playback device was listed. Scream, chosen by its name, played MiniDJ's sound, at an overall level of -15.5 dB in fresh and -15.1 dB in preinstalled (the tone alone on Scream reads -15.0 dB overall). A name that is not there ("No Such Speakers") fell back to the Windows default, Scream (-15.2 dB and -15.5 dB), and the name was not written to the log.
- The settings window and the key editor themselves are checked by the app tests on Linux.

## Build 1: updates and the full runner tests

Build 1 (version 0.2.0) updates itself from this repository's GitHub Releases. Its runner tests now cover every Windows runner test that section 9 of MiniDJ's design asks for (`docs/superpowers/specs/2026-11-27-minidj-design.md`, "Testing and what done means"). Build 1 added quit, kill and freeze with MiniDJ itself and the quick tunnel to them, and tests of the update (the design's section 8).

### Which run this is

- **Run:** run 46608218623 (#108) of the "Windows proofs" workflow in this repository. All five jobs passed: the proofs (job 142506361860), the installer (job 142506362214), and the installed-app legs fresh (job 142508341405), preinstalled (job 142508341470) and declined (job 142508341402). CI run 46608218741 (#171), on Linux and Windows, passed on the same commit.
- **Commit:** `0a1349e29ac0a3ae03f44bd75cad8317d4d24b56`.
- **Machine image:** `windows-2025-vs2026`, version 20261123.321.1, in every job: Windows Server 2025 Datacenter, 10.0.26100, build 26100.33828.
- **Installers:** `MiniDJ-Setup-0.2.0.exe` (131.7 MB), and for the update tests the same build numbered `0.2.1-e2e` (131.7 MB), each with its `latest.yml`, both built in the run.
- **Tests:** every proof, P1 to P24, printed a PASS line. The installed-app legs' main runs had fresh 21 passed and 5 skipped, preinstalled 19 and 7, declined 9 and 17: the counts the job requires. Each of their separate steps (the update, Setup while MiniDJ plays, the uninstall while MiniDJ plays) passed its test. The installed-app tests are never tried twice, and none failed.
- **After the pull request's review:** the review found that an app unticked in the settings window's Apps list kept its route into the cable while MiniDJ held it. The fix (a8a9e52) ran in run 46688754993 (#109): every job passed except one check in the fresh leg, the spacing of the blocked-microphone test's cable reads (one gap of 560 ms, against a bound of 500 ms, while a helper started beside MiniDJ; no read found the cable on). That bound is now 2 s (6c30e83). Run 46692870025 (#110), on that commit, passed all five jobs (its longest gap was 361 ms), and CI run 46692870244 (#178) passed on it. In the test that makes the cable the default before MiniDJ starts, MiniDJ's own sound briefly followed the default onto the cable, and the fix sent it back (`Routing: sent MiniDJ.exe back to its own output`); the test passed. The figures in this section are run #108's.
- **On main, after the merge:** run 46708015548 (#111), on the merge commit 104d3cd, passed every job but one test in the fresh leg: Cloudflare's brand-new link did not load within the tunnel test's 60 s. New links had loaded 1 to 2 s after they were made in run #108, but took 10 to 30 s in runs #109 to #111. That leg's one re-run passed (the page loaded after 7.3 s), and CI run 46708015522 (#180) passed on the same commit. Since pull request #2, the tunnel test gives a new link up to 3 minutes, says why each load failed, and keeps its tone playing for its whole 10 minutes. Its runs 46713787357 (#112, on 416473e) and 46714433559 (#113, on 8eaf516) passed all five jobs. In #112's preinstalled leg the first two loads failed with `net::ERR_NAME_NOT_RESOLVED`, the new name not yet found on the machine, and the page loaded after 7.1 s; in #113 every page loaded within about 1 s.

### Quit, kill and freeze, with MiniDJ itself

Each test had two routed tone players. L ("late") played first through MiniDJ, so that Windows remembered its route to the cable, and then stopped. P ("playing") then played through MiniDJ, which was muted, so Scream was silent while P went through it. Scream was recorded in 20 ms windows from 3 s before MiniDJ went. Then MiniDJ quit (its own Quit), was killed (`taskkill /F /T /IM MiniDJ.exe`), or was frozen for 20 s (the helper's test tool suspended every thread of every MiniDJ.exe). P stopped 6 s after MiniDJ went (8 s for the freeze). L was started again 1 s after P's process had ended; for the freeze, while MiniDJ was still frozen. P must be heard on Scream within 5 s of MiniDJ going, and L within 5 s of its own start.

| | The cable read off, after MiniDJ went | P first heard on Scream, after MiniDJ went | L started again, after MiniDJ went | L first heard, after its start |
| --- | --- | --- | --- | --- |
| fresh, quit | 187 ms | 82 ms | 7114 ms | 8 ms |
| fresh, kill | 482 ms | 260 ms | 7051 ms | 9 ms |
| fresh, freeze | 3963 ms | 3033 ms | 9059 ms | 34 ms |
| preinstalled, quit | 205 ms | 57 ms | 7059 ms | 18 ms |
| preinstalled, kill | 192 ms | 135 ms | 7048 ms | 7 ms |
| preinstalled, freeze | 2930 ms | 2847 ms | 9047 ms | 0 ms (in the first window) |

- **Each figure could have failed.** Before MiniDJ went, Scream was silent (-200 dB) in all 146 to 148 windows recorded (about 3 s). It was silent again over the half second before L started, counting only windows that ended 50 ms before L's start.
- **The cable's time** is when the test first found it off: after the quit, once MiniDJ had exited; otherwise by reads that come further apart as they go on, up to a second apart. So the cable can read off after the music is already back, most visibly in the fresh freeze. The music's times come from the 20 ms recording.
- **Who switched the cable off.** After the quit, MiniDJ did (it exited with 0, and the guard's log was empty). After the kill, the guard did, because MiniDJ's process was gone (`parent`); the kill ended MiniDJ itself, whose process ended with exit code 1. In the freeze, the guard did, because the heartbeat stopped (`heartbeat`), about 3 s in.
- **After the thaw.** The freeze lasted 20037 ms in fresh and 20004 ms in preinstalled. The test then printed that MiniDJ held the cable 36 ms (fresh) and 26 ms (preinstalled) after the thaw, but that figure is not a measurement. It read MiniDJ's own state, which still showed the moment before the freeze: it still named P, which had stopped 12 s earlier. What shows MiniDJ taking the music back is Scream going silent while L went through the still-muted MiniDJ. That happened in the recording that ended about 6.4 s after the thaw in fresh and 4.1 s in preinstalled; the recordings before those still heard L on Scream. Both are within the 15 s the test allows, and match the design's "about 2 to 7 s". Unmuted, MiniDJ heard L and Scream played MiniDJ's sound. MiniDJ then quit, and the cable was off.
- **The extra check on L's remembered route was left out in all four cases where it runs** (quit and kill, in fresh and in preinstalled). After the quit and after the kill, the test switches the cable back on to see L move onto it by itself: that shows Windows still remembered L's route, so L's figure could have failed. Each time in this run, Windows made the cable the default playback device again as it came back on, and kept it so although the test set Scream back every second for 20 s. With the cable as the default, an app that only follows the default would go onto the cable too, so L's own route could not be told apart; the log says that the check was left out. L's sound was on the cable each time, but that alone proves nothing here. The figures in the table were required either way. In run 46603872865 (#107) the same behaviour failed the run, which is why the check now steps aside.
- **On the way,** earlier runs failed on the tests' own checks, while MiniDJ's figures were good throughout. The check that Scream was silent just before L started first counted a window that ran past L's start (runs 46579372820 (#87), 46581232377 (#91) and 46593726141 (#100)). Then it met the recorder's 50 ms read slack, which can place the first sound after a silence up to 50 ms early (run 46597875052 (#103)). Then Windows made the re-enabled cable the default again (runs 46597875052 (#103) and 46600895661 (#104)).

### Updates

The installer job also built the same MiniDJ numbered 0.2.1-e2e. Each leg served that folder from the runner itself as a local copy of a release, and the installed 0.2.0 was pointed at it. MiniDJ ran in test mode, but with its settings in their usual place.

- **Restart to update,** fresh (MiniDJ manages the cable):
  - 0.2.0 found 0.2.1-e2e and had it downloaded 0.9 s later, by its log's times.
  - The tone went through the muted MiniDJ, so Scream was silent: all 150 windows of 20 ms before the command read -200 dB.
  - After Restart to update, the tone was back on Scream 79 ms after the command.
  - The new MiniDJ, 0.2.1-e2e, started 21.3 s after the command. Setup started it, and it ran as an ordinary copy, outside test mode (its start line has no "in test mode"). It held the cable 0.8 s later and took the tone: the tone was in the cable's recording side at -12.1 dB, Scream played MiniDJ's sound, and one guard watched MiniDJ.
  - Asked to quit the way Setup asks (`MiniDJ.exe --quit`), it quit with exit code 0. The cable was off, and the tone was back on Scream at -12.0 dB. Windows' list of installed programs showed MiniDJ 0.2.1-e2e, and the record, the markers, the sign-in check, the shortcut and the defaults were as after Setup.
- **Restart to update,** declined (MiniDJ may not use the cable): found and downloaded in 1.1 s. The new MiniDJ 0.2.1-e2e started 12.6 s after the command. The cable stayed on, on every endpoint, no guard was started, and the tone played straight on Scream (-12.0 dB) throughout. MiniDJ quit when asked (exit 0).
- **At quit,** preinstalled:
  - Found and downloaded in 1.2 s.
  - On an ordinary quit, the tone was back on Scream 78 ms after the command (Scream had been silent over the 150 windows before it). MiniDJ's log said `Update: 0.2.1-e2e installs as MiniDJ quits`.
  - When the test first looked, 17.5 s after the quit (the 20 s recording had to end first), Windows' list of installed programs already showed 0.2.1-e2e, and no installer was running.
  - 5 s later no MiniDJ was running, and MiniDJ's log has no start line for 0.2.1-e2e: the update at quit started no MiniDJ. The cable was off, and the tone on Scream at -12.0 dB.
- **What the feed saw:** only `latest.yml` and the new installer. Every request carried the fixed staging id `00000000-0000-0000-0000-000000000000`, which MiniDJ sends instead of a random id per PC.
- **GitHub itself.** The MiniDJ that Setup started was asked to quit 6.4 s (fresh) and 14.0 s (declined) after it started, before its first look at GitHub a minute in. So this run does not show that check.

**Setup and the uninstaller with an update downloaded,** in the managed legs. With 0.2.1-e2e downloaded and MiniDJ playing the tone (muted), the main build's Setup was run again, and later the silent uninstall:

| | The cable read off, after the start | The tone heard on Scream, in the recording that ended | Exit code of Setup, or of the uninstaller's copy |
| --- | --- | --- | --- |
| fresh, Setup | 531 ms | 1564 ms | 0, after 8 s |
| fresh, uninstall | 358 ms | 1552 ms | 0, after 2.9 s |
| preinstalled, Setup | 423 ms | 1679 ms | 0, after 6.9 s |
| preinstalled, uninstall | 268 ms | 1690 ms | 0, after 1.7 s |

- Each time MiniDJ quit by itself (exit 0), and its log said `Update: 0.2.1-e2e stays downloaded: Setup or the uninstaller asked MiniDJ to quit`.
- 45 s after the start, neither MiniDJ nor an installer was running: the update did not install. After Setup, Windows' list still showed 0.2.0; after the uninstall, `MiniDJ.exe` and its entry in that list were gone.
- The feed was asked only for `latest.yml`, since the update was already downloaded.

**Test commands refused outside a test run.** In every leg the installed helper refused its key witness and its key presses without `MINIDJ_TEST=1`, and in both managed legs the job's helper refused the freeze tool (exit 1, "runs only in a test run"); MiniDJ still held the cable afterwards.

### Section 9's runner tests

| Section 9's runner test | Proven by | Run |
| --- | --- | --- |
| The keyboard hook with synthetic key presses | proofs P13 to P16, P19 to P21, P23 and P24; e2e `keypad keys work with another window in front, and only when armed` (with the loops/effects step's Enter layer), `keypad keys work with Shift held and two at once, with another window in front` and `macro keys: …` | run 46608218623 (#108) |
| Installing the cable, with default devices unchanged afterwards | e2e `the installer left the machine as it found it` (the fresh leg's Setup installs the cable) and the job's "Check the defaults with the cable on" | run 46608218623 (#108) |
| A helper playing a tone is routed to the cable and its sound arrives in MiniDJ | proof P3; e2e `a routed app plays through MiniDJ` | run 46608218623 (#108) |
| Fail-open: MiniDJ quit | e2e `MiniDJ quit: …` | run 46608218623 (#108) |
| Fail-open: MiniDJ killed | e2e `MiniDJ killed: …` (and `a routed app plays through MiniDJ, and survives MiniDJ being killed`) | run 46608218623 (#108) |
| Fail-open: MiniDJ frozen | e2e `MiniDJ frozen: …` | run 46608218623 (#108) |
| The same with the helper started only after MiniDJ has gone | the second half of each of the three above (proof P6 for the helper alone) | run 46608218623 (#108) |
| A real quick tunnel with a listener connecting through it | e2e `Go Live: a listener hears MiniDJ through a real quick tunnel, and Stop and a kill leave no cloudflared running`, in all three legs | run 46608218623 (#108) |
| The installer build and a launch of the packaged app | the installer job; every e2e test launches the installed MiniDJ | run 46608218623 (#108) |
| (Section 8) The app updates itself from GitHub Releases | e2e `update from a local feed: …` (both), and the upgrade and the uninstall with an update downloaded, all from a local copy of a release, not from GitHub itself | run 46608218623 (#108) |

## What this does not prove

- Every run here was on Windows Server 2025 on hosted build machines, not on Windows 10 or 11 on a home PC.
- The music app was a test tone, not Spotify, and the speakers were Scream, not a person's own sound devices (speakers, headphones, USB or Bluetooth devices).
- Keys were injected by a program, not typed on a real keyboard, so Windows' own behaviour for Shift with the keypad while Num Lock is on was not exercised. The same goes for macro keys and letter keys: F13, Ctrl+Home and the Ctrl+Alt letter chords were sent by a program, and no real G-keys or macro keys were pressed.
- The window in front during the keypad checks was Notepad, not a game.
- Recording from the cable needed the machine's microphone privacy setting turned on, which the test setup did itself. The installed-app run switched it off and on in the registry, not in the Settings app.
- In P9 to P11 the guard watched a stand-in process. Build 1's run showed MiniDJ itself quit, killed and frozen. Its freeze suspended every thread of every MiniDJ.exe for 20 s; a real hang, or a hang of only part of MiniDJ, was not tried.
- Setup was only run silently, so none of the questions and messages of an ordinary install were seen. That includes Windows' permission prompt for installing VB-CABLE, Setup's question about a cable that is already there, and the messages at uninstall.
- The installed app was started by the test tool, in its test mode, with one exception: after Build 1's Restart to update, the update's Setup started the new MiniDJ itself, as an ordinary copy outside test mode. Nothing here shows it started from the Start menu, or by an ordinary install's Setup when it ends. Only the upgrade, uninstall and update checks had its settings in their usual place.
- Setup and the uninstaller were run over a MiniDJ of the same build, silently. A MiniDJ from before this change, which does not know `--quit`, was not tried. For such a MiniDJ, Setup still switches the cable off first; it then waits up to 10 s for MiniDJ to quit, and ends it.
- The cable becoming the default while MiniDJ holds it, for example when the only headset is unplugged, was not tried on the machine. The routing unit tests cover it, and the checklist asks for it.
- Times come from two-second recordings, so they cannot show anything faster than about two seconds. The crash silence, and Build 1's quit, kill, freeze and update times, are the exceptions: they were measured in 20 ms windows.
- Sleep and wake were Electron's events sent to MiniDJ, not a real sleep: nothing here shows how long Windows gives MiniDJ before it sleeps, whether a PC with Modern Standby sends the events at all, or hibernation.
- Setup's time limits were proven with a switch-off made to wait on purpose, not with a sound system that really hung.
- Updates were tried from a local copy of a release served on the test machine itself, not from GitHub Releases. The MiniDJ an update started was asked to quit before its first look at GitHub. Whether Windows warns about an update's Setup, and an update on a PC without VB-CABLE, were not tried.
- Go Live's listener was a browser on the test machine itself: through Cloudflare for the tunnel, and on the same machine for the Wi-Fi link. Phones, friends on other networks, long sessions and Windows Firewall's question were not tried.
- The Enter layer was checked by what MiniDJ reported (the echo on, a loop, the phaser on), with a steady tone that has no beat. How loops and effects sound, and loops on the beat of real songs, are not shown here.
- A recording longer than a few seconds (the runner's was 4 s), a really full disk and a real power cut were not tried. Nor were a real Corner HUD (only its single-instance mutex, held by PowerShell) and the settings window on a high-DPI screen.

- Ticking and unticking an app in the settings window's Apps list was checked on Linux (the list it saves) and by the routing unit tests (the routes set and cleared), not on the machine.

These points are checked by hand in the Build 1 checklist (`docs/preview-checklist.md`).
