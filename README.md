# MiniDJ

MiniDJ takes Spotify's sound through a virtual audio cable, lets you mix it with the numeric keypad (EQ, filter, volume, mute and more), and plays it on your speakers. A small always-on-top window, the HUD, shows what you are doing.

## Status

This is a preview. It does one thing: Spotify through MiniDJ, with the keypad in Music mode. The link (streaming to listeners), loops, effects and decks are not in yet.

The preview is for Windows 10 and 11. It is not signed and does not update itself: to try the next preview, install it over this one. MiniDJ may be running when you do: Setup asks it to quit first, and Spotify plays through your speakers until the new MiniDJ starts.

## Installing

1. Download the installer. It comes from the workflow run you were pointed to: open the run, scroll to Artifacts, and download `MiniDJ-Setup`. That is a zip file with `MiniDJ-Setup-<version>.exe` inside. Unzip it.
2. Run the `.exe`. Windows will say **Windows protected your PC**, because the installer is not signed. Choose **More info**, then **Run anyway**.
3. Setup then does one of two things.
   - **VB-CABLE is not on your PC.** Setup tells you it is about to install VB-CABLE, and Windows asks for permission once. Say yes. The driver installs without further windows.
   - **VB-CABLE is already on your PC.** Setup asks whether MiniDJ may use it. The answer is No unless you choose Yes. MiniDJ keeps VB-CABLE switched off whenever MiniDJ is closed, so anything else that uses VB-CABLE would stop working in that time. If you answer No, MiniDJ leaves the cable alone and Spotify does not play through MiniDJ. To change a No, run Setup again. A Yes stays on record until you uninstall MiniDJ; to undo it, uninstall MiniDJ, install it again and answer No.
4. MiniDJ starts when Setup finishes. The HUD appears at the bottom right of your screen.

Installing does not change your default speakers or microphone, with one exception. If VB-CABLE was already on your PC, you let MiniDJ use it, and it was your default speakers (CABLE Input) or your default microphone (CABLE Output), it stops being the default. MiniDJ keeps the cable switched off whenever MiniDJ is closed, so Windows uses your other devices then. While MiniDJ runs, it moves your default speakers off the cable, because MiniDJ itself plays on your default speakers, and it does the same for your default microphone if you have another one. If you uninstall MiniDJ and want VB-CABLE as your default again, set it in Windows sound settings.

Setup never waits for ever on Windows' sound system: if switching the cable off takes more than 10 seconds (or another of its steps more than 30), it gives up on that step and carries on, as it does when the step fails.

If you answered No, or refused the Windows permission prompt, MiniDJ still installs and runs. The HUD says `NOT SET UP` (after a No or a refused prompt) or, if the cable later disappears, `NO CABLE`. The right-click menu has "Set up the audio cable…", which explains that you need to run Setup again.

### Allow desktop apps to use the microphone

MiniDJ records Spotify's sound from the cable's recording side, and Windows treats that as a microphone. In Windows settings, under Privacy & security, then Microphone, the switch **Let desktop apps access your microphone** must be on. If it is off, the HUD shows `MIC BLOCKED` and Spotify keeps playing through your speakers. Right-click the HUD and choose "Allow microphone access…" to open that page. If you switch the setting off while MiniDJ plays, MiniDJ notices within about a second, the HUD shows `MIC BLOCKED`, and Spotify plays through your speakers again within a few seconds. When you switch the setting back on, MiniDJ takes Spotify back within a few seconds.

## Using it

Start Spotify and play something. After a brief pause the music continues, now through MiniDJ, and the HUD meter moves. In the large view (the default) the HUD shows SPOTIFY and, under it, PLAYING.

The keys are on the numeric keypad. If your keyboard has none, you can still try everything else in this preview (the HUD, the tray, closing and restarting), but not the mixing. Turn **Num Lock off** to arm the keypad. With Num Lock on, the keypad types numbers as usual and MiniDJ ignores it. The HUD badge says `KEYPAD ARMED` when the keys are live.

| Key (Num Lock off) | What it does |
| --- | --- |
| `8` / `9` | High EQ down / up (1.92 dB a step) |
| `5` / `6` | Mid EQ down / up (1.92 dB a step) |
| `2` / `3` | Low EQ down / up (1.92 dB a step) |
| `0` / `.` | Filter darker / brighter |
| `Enter` | Turn the filter on or off. Tap it quickly (under half a second); holding it, or holding it with another key, does nothing |
| `1` / `4` | Volume down / up (2 dB a step) |
| `7` | Mute |
| `+` | Clutch: fades the music right down, press again to bring it back |
| `-` | Bass reset: the low EQ goes back to zero |
| `/` | Reset all: the EQ to zero, the filter centred and on, the volume to 0 dB, and mute, the clutch and the fade off, in one press |
| `*` | Hold it, then press a key, for the big moves below. On its own it does nothing |

A tap is a quick, smooth step. Holding a key turns the control steadily, about two seconds from the middle to either end, after a quarter of a second; it stays where it stops when you let go. While MiniDJ is armed it keeps these keys from reaching a game or any other app. Every other key passes through untouched.

The keypad keeps working while you hold other keys: Shift to run or Ctrl to crouch in a game, Alt, or a letter. The game still gets Shift, Ctrl or the letter; only the keypad key goes to MiniDJ. You can also hold two keypad keys at once: hold `9` and `3` together and the high and low EQ go up together. If you hold both keys of one control, such as `8` and `9`, the one you pressed last wins, and that control stops when you let go of it.

There are two exceptions. While you hold the Windows key, the keypad goes to Windows as usual, so that the Start menu does not pop up over your game. And while the keypad is armed, other programs' shortcuts that use Ctrl, Shift or Alt with the keypad keys MiniDJ uses do not work: for example Ctrl and keypad `+` to zoom a web page does MiniDJ's clutch instead, and typing special characters with Alt and keypad numbers does not work. Turn Num Lock on for those. In a desktop program (not a game), the program's menu bar may light up when you let go of Alt after pressing a keypad key; press Alt or Esc to leave it.

Hold `*` and press a key for a big move:

| Key, with `*` held | What it does |
| --- | --- |
| `8` / `9` | High EQ down / up 6 dB |
| `5` / `6` | Mid EQ down / up 6 dB |
| `2` / `3` | Low EQ down / up 6 dB |
| `0` / `.` | Filter 4 steps darker / brighter |
| `1` / `4` | Volume down / up 6 dB |
| `7` | EQ kill: all three bands right down. Press it again to bring them back as they were |
| `-` | EQ reset: the three bands back to zero |
| `+` | Bass drop and boost: the bass right down, then, on the next press, up |
| `Enter` | The filter back to the centre |

A big move happens once per press, smoothly, and stops at the ends. The key guide shows both: each key's own action on its first line, and its move with `*` held on the second.

Right-click the HUD for its menu: switching the keypad on and off, compact or large view, which corner and monitor it sits on, its opacity, and showing or hiding the key guide, and the ones named below. The key guide is a second small window that opens beside the HUD at first; it lists the keys. Other items: "Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24" (for keyboards with macro keys, such as G-keys: with it on, Ctrl with the keypad works even with Num Lock on, and you can give Ctrl+Home and F13 to F24 jobs in the settings), "Send apps through MiniDJ" (on by default; it is off and greyed out when `NOT SET UP`), "Open Windows volume mixer", and "Hide to tray". The tray icon sits at the bottom right of the taskbar (click the small arrow there if it is hidden). Clicking it shows and hides the HUD, and its menu has Hide/Show HUD, the keypad switch, Show keybinds and Quit.

### What the HUD tells you

The line under the music name shows what the music is doing. In the compact view it is the HUD's last line. Hold the mouse over the tray icon and its tooltip says the same, for example `MiniDJ · PLAYING`. The small light by the title is lit orange-red while music comes through MiniDJ. Amber words need a key or a click from you; red ones mean something is wrong.

| HUD says | What it means, and what to do |
| --- | --- |
| `STARTING` | MiniDJ is getting its sound going. Wait a few seconds. It also shows while MiniDJ's sound engine is being started again after it stopped, and after Windows wakes from sleep until MiniDJ has Spotify back. Spotify plays through your speakers meanwhile. Once the engine runs, MiniDJ takes Spotify back with your controls where you left them: the volume, the EQ, the filter, mute and the clutch. |
| `PLAYING` | Spotify is coming through MiniDJ. |
| `MUTED` | You muted it with `7`. Press `7` again. |
| `CLUTCH` | The clutch is down. Press `+` again. |
| `NO SOUND` | MiniDJ is ready but nothing is playing. Press play in Spotify. |
| `NO INPUT` | MiniDJ cannot find the cable's recording side. Restart MiniDJ; if it stays, run Setup again. |
| `NO CABLE` | VB-CABLE is not available to MiniDJ. Run Setup again. |
| `NOT SET UP` | Setup has not finished setting up the cable. Run Setup again; if it asks whether MiniDJ may use VB-CABLE, answer Yes. |
| `NO SPEAKERS` | MiniDJ found no real speakers to fall back on, so it did not switch the cable on. It also lets go while it plays when the only other playback device goes away: it then switches the cable off, and Spotify plays on whatever Windows has left. Check that your speakers or headphones are plugged in and enabled in Windows sound settings. |
| `MIC BLOCKED` | The Windows microphone privacy switch for desktop apps is off. See above. |
| `NO GUARD` | The safety program that gives Spotify its sound back if MiniDJ stops could not start, so MiniDJ did not take Spotify. Spotify plays normally. Restart MiniDJ; if it stays, tell whoever gave you the preview. |
| `HELPER LOST` | MiniDJ could not start its helper program, `minidj-helper.exe`, which switches the cable and moves Spotify. Antivirus software may have blocked it. MiniDJ keeps trying. If your antivirus blocked or quarantined the helper, allow it, then quit MiniDJ and start it again. If Spotify has no sound meanwhile, see "If Spotify has no sound" below: setting Spotify's output to Default in the volume mixer works without the helper. If it stays, tell whoever gave you the preview. |
| `CHECK OUTPUT` | Spotify has not moved onto MiniDJ. This happens when Spotify has been told, in its own settings, to play on one particular device: Windows cannot move it then. Set Spotify's output device back to the default there. Do not choose CABLE Input in Spotify itself, because the cable is switched off whenever MiniDJ is closed. Or right-click the HUD, open the Windows volume mixer, and set Spotify's output to CABLE Input. Or restart Spotify. |
| `AUDIO STOPPED · RESTART MINIDJ` | MiniDJ's sound engine stopped three times in a row, each time soon after it was started again. Spotify plays through your speakers without MiniDJ. MiniDJ keeps trying: if an engine runs again, the message goes and MiniDJ takes Spotify back. Otherwise quit MiniDJ and start it again. Either way, tell whoever gave you the preview, and send the log file (see below). |

The badge at the top of the HUD shows the keypad:

| Badge | What it means |
| --- | --- |
| `KEYPAD ARMED` | The keys are live. |
| `NUM LOCK ON` | Turn Num Lock off. |
| `KEYPAD OFF` | The keypad switch is off. Switch it on from the HUD's right-click menu or the tray menu. |
| `KEYS UNAVAILABLE` | MiniDJ could not get the keyboard. Restart MiniDJ; if it stays, tell whoever gave you the preview. |

### When the PC sleeps

When Windows goes to sleep, MiniDJ first gives Spotify back to your speakers and switches the cable off, so nothing depends on MiniDJ while the PC sleeps. When the PC wakes, the HUD says `STARTING`, and MiniDJ takes Spotify back within a few seconds. If your speakers or headphones take a moment to come back after the wake (Bluetooth ones often do), MiniDJ tries again every two seconds for half a minute, and after that every half minute as usual.

## If Spotify has no sound

Spotify should never be silent because MiniDJ is closed or has crashed. If it is, try these in order:

1. Start MiniDJ. It takes Spotify back.
2. Or open the Start menu and run **Restore normal sound (MiniDJ)**. It switches the cable off and a box says "Normal sound restored." If MiniDJ is running, the HUD then says `NO INPUT`, and about 35 seconds later MiniDJ switches the cable on again and takes Spotify back, after a short silence. If you do not want that, quit MiniDJ.
3. Or open Windows sound settings, make sure your speakers are on, and in the volume mixer set Spotify's output to Default.
4. Or uninstall MiniDJ (below).

## The log file

MiniDJ keeps a log of what it does: `minidj.log`, in the folder `%APPDATA%\MiniDJ` (type `%APPDATA%\MiniDJ` into the address bar of File Explorer and press Enter). It notes when MiniDJ started, each time it took Spotify's sound or gave it back and why, and any warnings. When the log reaches 1 MB it is renamed `minidj.log.old` and a new one is started. It holds no personal data: a folder path that starts in your user folder is written starting with `~` instead, so your user name is not in it. Please send `minidj.log`, and `minidj.log.old` if there is one, with your checklist.

## About VB-CABLE

MiniDJ installs VB-CABLE, a virtual audio driver by VB-Audio Software. VB-CABLE is donationware. If you find it useful, see www.vb-cable.com.

## Uninstalling

Open Windows Settings, then Apps, find MiniDJ and uninstall it. If MiniDJ is running, the uninstaller asks it to quit first. Spotify plays normally afterwards.

- If MiniDJ installed VB-CABLE, the uninstaller asks whether to remove it as well. The answer is No unless you choose Yes. If you keep it, it stays switched off.
- If VB-CABLE was already there and you let MiniDJ use it, it stays installed and switched off, and the uninstaller tells you how to switch it back on (CABLE Input and CABLE Output in Windows sound settings, and Spotify's output back to Default in the volume mixer).

## For developers

```
npm install
npm run check
```

`npm run check` runs the type check, the unit tests, the build and the app tests. App tests drive Electron and need a display; on Linux run them under a virtual one: `xvfb-run -a npm run test:app`. `npm run dist` builds the Windows installer.

The Windows-only parts (the helper that switches the cable, moves apps onto it and reads keys, the guard that gives the sound back, and the installer) cannot be tested on Linux. They are tested by the `Windows proofs` workflow on GitHub's Windows machines: the `proofs` job runs the helper against a real cable, `installer` builds the installer and `e2e` installs it, runs the app, upgrades and uninstalls it, in three variants (no cable beforehand, a cable already there with a yes recorded, and a cable already there with no yes). `docs/windows-proofs.md` records what the proofs showed and what they could not show. `docs/preview-checklist.md` is the list to try by hand on a real PC.
