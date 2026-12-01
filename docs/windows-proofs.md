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

## What this does not prove

- Every run here was on Windows Server 2025 on hosted build machines, not on Windows 10 or 11 on a home PC.
- The music app was a test tone, not Spotify, and the speakers were Scream, not a person's own sound devices (speakers, headphones, USB or Bluetooth devices).
- Keys were injected by a program, not typed on a real keyboard, so Windows' own behaviour for Shift with the keypad while Num Lock is on was not exercised.
- The window in front during the keypad checks was Notepad, not a game.
- Recording from the cable needed the machine's microphone privacy setting turned on, which the test setup did itself. The installed-app run switched it off and on in the registry, not in the Settings app.
- In P9 to P11 the guard watched a stand-in process. The installed-app run showed MiniDJ itself killed, but a frozen MiniDJ was shown only with the stand-in (P10).
- Setup was only run silently, so none of the questions and messages of an ordinary install were seen. That includes Windows' permission prompt for installing VB-CABLE, Setup's question about a cable that is already there, and the messages at uninstall.
- The installed app was started by the test tool, in its test mode. Nothing here shows it started as a person starts it, from the Start menu or by Setup when it ends. Only the third run's upgrade and uninstall checks had its settings in their usual place.
- Setup and the uninstaller were run over a MiniDJ of the same build, silently. A MiniDJ from before this change, which does not know `--quit`, was not tried. For such a MiniDJ, Setup still switches the cable off first; it then waits up to 10 s for MiniDJ to quit, and ends it.
- The cable becoming the default while MiniDJ holds it, for example when the only headset is unplugged, was not tried on the machine. The routing unit tests cover it, and the preview checklist asks for it.
- Times come from two-second recordings, so they cannot show anything faster than about two seconds (the crash silence is the exception: it was measured in 20 ms windows).
- Sleep and wake were Electron's events sent to MiniDJ, not a real sleep: nothing here shows how long Windows gives MiniDJ before it sleeps, whether a PC with Modern Standby sends the events at all, or hibernation.
- Setup's time limits were proven with a switch-off made to wait on purpose, not with a sound system that really hung.

These points are checked by hand in the preview checklist (`docs/preview-checklist.md`).
