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

The proofs above tried the helper on its own. A later run tried MiniDJ the way a user gets it: built into its installer, installed on a fresh machine, and started from where the installer put it. MiniDJ itself ran here, not a stand-in, and the test tone stood in for Spotify. The results below are from that run.

### Which run this is

- **Run:** id 46098239012 of the "Windows proofs" workflow in this repository. Its three installed-app jobs (140835267588, 140835267550 and 140835267625) succeeded, and so did the proofs and the build of the installer.
- **Commit:** the run was made on commit `24fc5b01d559c3470bce01ab17983a426ae6f18a`.
- **Machine image:** the same as above: `windows-2025-vs2026`, version 20261123.321.1, Windows Server 2025 Datacenter, 10.0.26100.
- **Installer:** `MiniDJ-Setup-0.1.0.exe`, built in the same run.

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

- **fresh:** Setup took 27.8 s, installing the cable along with MiniDJ. Afterwards:
  - the cable was present and switched off on every endpoint ("CABLE Input", "CABLE In 16ch" and "CABLE Output");
  - the record read `CableInstalledByMiniDJ` 1 and `ManageCable` 1, and both markers were there;
  - the sign-in check and the shortcut were there;
  - Scream was still the default playback device.
- **preinstalled:** Setup took 15.3 s. Afterwards:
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

- **The routed tone.**
  - The tone played on Scream at -12.0 dB before MiniDJ started.
  - MiniDJ switched the cable on within half a second of its windows being up (0.3 s in fresh, 0.4 s in preinstalled), and its input was the cable within a second.
  - The probe read -13.7 dB (fresh) and -13.1 dB (preinstalled).
  - Muting MiniDJ silenced Scream (-200.0 dB in both legs), and unmuting brought the tone back (-12.0 dB). So the tone reached the speakers only through MiniDJ.
- **Closing it** (as the test tool closes an app) took 247 ms in fresh and 191 ms in preinstalled. The cable was off afterwards, and the guard's log was empty: MiniDJ had switched the cable off itself.
- **Quitting normally** (MiniDJ's own Quit): the cable came on as MiniDJ started and was off after it quit, again with the guard's log empty.

### Killed outright

The helper starts the guard again from its own command line, and the heartbeat file's path is on that line. So that the path's survival would show, MiniDJ's data folder was put under a path with a space and a letter outside ASCII (`...\Temp\MiniDJ test é\...`). The guard ran with that path whole: `--beat-file "C:\Users\RUNNER~1\AppData\Local\Temp\MiniDJ test é\minidj-XAEdGI\guard.beat"`.

With the tone routed through MiniDJ, every MiniDJ process and everything they had started were killed (`taskkill /F /T`, exit 0). The probe had read -21.3 dB in fresh and -16.5 dB in preinstalled.

- **fresh:** the cable read off 486 ms after the kill, and the tone was heard on Scream in the recording that ended 2511 ms after it.
- **preinstalled:** the cable read off at 197 ms, and the tone was heard again in the recording that ended at 2216 ms.
- **In both legs**, the guard's log said why it had acted: `{"event":"cable-off","reason":"parent"}`, that is, MiniDJ's process was gone. The limits were 5 s for the cable and 6 s for the tone.

### The keypad with another window in front

This was checked in all three legs, with MiniDJ running, the keypad armed and Notepad the window in front ("notepad: Untitled - Notepad", as Windows reported it). The witness was started before MiniDJ. Windows asks the newest keyboard hook first, so the witness saw only what MiniDJ let through, as a window would.

- **Armed:** keypad `9` raised MiniDJ's HIGH by one step, to +1.92 dB, and the witness saw nothing of the key: MiniDJ swallowed it.
- **Num Lock on:** keypad `9` left HIGH at +1.92 dB, and the witness saw it (and Num Lock): it went on to the window in front.

### The declined leg

- MiniDJ showed `NOT SET UP`. It was given no input at all, although it was told to listen to "CABLE Output", as in the other legs. After 8 s its input was still missing, and its routing state was "not set up".
- The cable stayed switched on, on every endpoint, while MiniDJ ran and after it quit. The tone stayed on Scream (-12.0 dB each time it was checked).
- MiniDJ's data folder held Chromium's usual files and no heartbeat file: no guard was started.

### The microphone switch

Recording from the cable needs Windows' switch **Let desktop apps access your microphone** (in Settings, Privacy & security, Microphone). The test set that switch where Settings keeps it, in the registry (`HKCU\...\CapabilityAccessManager\ConsentStore\microphone\NonPackaged`). It first lifted a policy that the test setup had used to force microphone access on, so that the switch alone decided. This was checked in the fresh leg only.

- **The switch itself.** With it on, the helper could record from the cable. With it off, Windows refused: `Access is denied` (0x80070005).
- **Off when MiniDJ starts.**
  - Electron (the framework MiniDJ is built on) reported the microphone as denied.
  - MiniDJ showed `MIC BLOCKED` and did not switch the cable on: it was off at five checks over five seconds.
  - When the switch went on, Electron reported the microphone as granted at once. MiniDJ held the cable 913 ms after the switch and was recording from it.
- **Off while MiniDJ plays.**
  - The setup: the tone was routed through MiniDJ (probe -12.0 dB), and MiniDJ was muted, so that Scream played only what came straight from the tone (-200.0 dB while it went through MiniDJ).
  - After the switch went off, MiniDJ reported the microphone as blocked by 929 ms. That is the state the HUD shows as `MIC BLOCKED`.
  - Every cable endpoint was off by 946 ms.
  - The tone was heard on Scream in the recording that ended 2048 ms after the switch.
- **On again.**
  - MiniDJ held the cable by 406 ms, and every endpoint was on by 422 ms.
  - Scream was silent again (the tone back through the muted MiniDJ) in the recording that ended 2046 ms after the switch.
  - Unmuted, the probe read -12.2 dB and Scream -12.0 dB.

### The upgrade and the uninstall

- **The upgrade.**
  - Setup, run again over the installed app, took 6.3 s (fresh), 5.3 s (preinstalled) and 6.1 s (declined).
  - A file put beside `MiniDJ.exe` before the upgrade was gone afterwards, so the old version was removed first.
  - In the managed legs the cable had been switched on before the upgrade, and it was off on every endpoint after it.
  - In every leg the record, the markers, the sign-in check, the shortcut and the defaults were as after the first install.
- **The silent uninstall.** The uninstaller that Windows lists (`"...\Uninstall MiniDJ.exe" /currentuser /S`) only copies itself to the temporary folder (`~nsuA.tmp\Un_A.exe`), starts the copy and exits; the copy does the work. The uninstaller that Windows lists exited with 0 in every leg. The copy exited with 0 after 2.2 s (fresh), 1.2 s (preinstalled) and 2.9 s (declined).
  - **What stays:** the cable driver, in every leg, and the record (fresh: 1 and 1; preinstalled: `ManageCable` 1; declined: nothing).
  - **The cable:** in the managed legs it had been switched on before the uninstall, and it was off on every endpoint after it. In declined it stayed on.
  - **What goes:** `MiniDJ.exe` and its folder, the sign-in check and the shortcut.
  - **The defaults:** playback stayed on Scream, with the id from before Setup, in every leg. Recording was unchanged in declined. In the managed legs there was no recording default, since the cable was off.

## What this does not prove

- Both runs were on Windows Server 2025 on hosted build machines, not on Windows 10 or 11 on a home PC.
- The music app was a test tone, not Spotify, and the speakers were Scream, not a person's own sound devices (speakers, headphones, USB or Bluetooth devices).
- Keys were injected by a program, not typed on a real keyboard, so Windows' own behaviour for Shift with the keypad while Num Lock is on was not exercised.
- The window in front during the keypad checks was Notepad, not a game.
- Recording from the cable needed the machine's microphone privacy setting turned on, which the test setup did itself. The installed-app run switched it off and on in the registry, not in the Settings app.
- In P9 to P11 the guard watched a stand-in process. The installed-app run showed MiniDJ itself killed, but a frozen MiniDJ was shown only with the stand-in (P10).
- Setup was only run silently, so none of the questions and messages of an ordinary install were seen. That includes Windows' permission prompt for installing VB-CABLE, Setup's question about a cable that is already there, and the messages at uninstall.
- Times come from two-second recordings, so they cannot show anything faster than about two seconds.

These points are checked by hand in the preview checklist (`docs/preview-checklist.md`), which is written when the preview is handed over.
