# MiniDJ

MiniDJ is a small DJ app for Windows. Spotify's sound goes through MiniDJ on its way to your speakers, and you mix it with the numeric keypad: EQ, filter, volume, loops, effects and more. A small window that stays on top of everything, the HUD, shows what you are doing. You can let friends listen through a link (Go Live), and record what you play.

The sound gets from Spotify to MiniDJ through VB-CABLE, a "virtual audio cable": a pretend sound device that Setup installs. Spotify plays into one end of the cable, MiniDJ listens at the other end, and MiniDJ plays the result on your speakers. Whenever MiniDJ is closed, the cable is switched off and Spotify plays straight to your speakers, as if MiniDJ were not there.

## Contents

- [Status](#status)
- [Installing](#installing)
- [Using it](#using-it): the keypad, keys held together, the big moves
- [Loops and effects](#loops-and-effects): the Enter layer, and [look-ahead](#look-ahead-seeing-the-coming-bars)
- [The HUD and the tray](#the-hud-and-the-tray)
- [Go Live](#go-live): a link for your friends
- [Recording](#recording)
- [The settings window](#the-settings-window): keys, macro keys, sound, apps, Start with Windows, the Corner HUD
- [Updates](#updates)
- [If Spotify has no sound](#if-spotify-has-no-sound)
- [The log file](#the-log-file)
- [What is in Build 1](#what-is-in-build-1), and what comes in Build 2
- [Publishing an update](#publishing-an-update) (for the owner)
- [Third-party software and licences](#third-party-software-and-licences)
- [Uninstalling](#uninstalling)
- [For developers](#for-developers)

## Status

This is Build 1 (version 0.2.0), for Windows 10 and 11. It keeps everything the preview did and adds loops and effects, Go Live, recording, a settings window with a key editor, macro keys, letter keys for keyboards without a numpad, Start with Windows, and updates. The full list is under [What is in Build 1](#what-is-in-build-1).

The installer is not signed, so Windows warns about it when you run it (see below). From Build 1 on, MiniDJ updates itself from this project's GitHub Releases (see [Updates](#updates)). The previews (version 0.1.0) cannot update themselves: install Build 1 over the preview once, and MiniDJ keeps itself up to date from then on.

## Installing

1. Download the installer. Build 1's installer is the `MiniDJ-Setup` artifact of the newest Windows proofs run on the `main` branch that passed. An "artifact" is GitHub's name for the files a run of the project's tests produced. On the project's GitHub page, open Actions, choose Windows proofs on the left, open the newest run on `main` with a green tick, scroll down to Artifacts, and download `MiniDJ-Setup` (you need to be signed in to GitHub). GitHub keeps a run's artifacts for 14 days. If none is left, the owner can make a new one: Actions, Windows proofs, Run workflow on `main`; its `MiniDJ-Setup` is there about ten minutes later. The download is a zip file with `MiniDJ-Setup-<version>.exe` and `latest.yml` inside. Unzip it. You only need the `.exe`: `latest.yml` is there for publishing an update, and you can ignore it. Once the owner has published a release, you can also download `MiniDJ-Setup-<version>.exe` from the project's Releases page on GitHub.
2. Run the `.exe`. Windows will say **Windows protected your PC**, because the installer is not signed. Choose **More info**, then **Run anyway**.
3. Setup then does one of two things.
   - **VB-CABLE is not on your PC.** Setup tells you it is about to install VB-CABLE, and Windows asks for permission once. Say yes. The driver installs without further windows.
   - **VB-CABLE is already on your PC.** Setup asks whether MiniDJ may use it. The answer is No unless you choose Yes. MiniDJ keeps VB-CABLE switched off whenever MiniDJ is closed, so anything else that uses VB-CABLE would stop working in that time. If you answer No, MiniDJ leaves the cable alone and Spotify does not play through MiniDJ. To change a No, run Setup again. A Yes stays on record until you uninstall MiniDJ; to undo it, uninstall MiniDJ, install it again and answer No.
4. MiniDJ starts when Setup finishes. The HUD appears at the bottom right of your screen, with the key guide beside it.

MiniDJ may be running when you install: Setup asks it to quit first, and Spotify plays through your speakers until the new MiniDJ starts. Your settings stay as they were.

Installing does not change your default speakers or microphone, with one exception. If VB-CABLE was already on your PC, you let MiniDJ use it, and it was your default speakers (CABLE Input) or your default microphone (CABLE Output), it stops being the default. MiniDJ keeps the cable switched off whenever MiniDJ is closed, so Windows uses your other devices then. While MiniDJ runs, it moves your default speakers off the cable, because MiniDJ itself plays on your default speakers (unless you choose another device in the settings window), and it does the same for your default microphone if you have another one. If you uninstall MiniDJ and want VB-CABLE as your default again, set it in Windows sound settings.

Setup never waits for ever on Windows' sound system: if switching the cable off takes more than 10 seconds (or another of its steps more than 30), it gives up on that step and carries on, as it does when the step fails.

If you answered No, or refused the Windows permission prompt, MiniDJ still installs and runs. The HUD says `NOT SET UP` (after a No or a refused prompt) or, if the cable later disappears, `NO CABLE`. The right-click menu has "Set up the audio cable…", which explains that you need to run Setup again.

### Allow desktop apps to use the microphone

MiniDJ records Spotify's sound from the cable's recording side, and Windows treats that as a microphone. In Windows settings, under Privacy & security, then Microphone, the switch **Let desktop apps access your microphone** must be on. If it is off, the HUD shows `MIC BLOCKED` and Spotify keeps playing through your speakers. Right-click the HUD and choose "Allow microphone access…" to open that page. If you switch the setting off while MiniDJ plays, MiniDJ notices within about a second, the HUD shows `MIC BLOCKED`, and Spotify plays through your speakers again within a few seconds. When you switch the setting back on, MiniDJ takes Spotify back within a few seconds.

## Using it

Start Spotify and play something. After a brief pause the music continues, now through MiniDJ, and the HUD meter moves. In the large view (the default) the HUD shows SPOTIFY and, under it, PLAYING.

Spotify is the app MiniDJ takes to start with. In the settings window's Apps section you can tick other apps that make sound (a browser, another music player), or untick Spotify. Whatever goes through MiniDJ also goes into your recordings and to the friends listening when you Go Live, so leave games and voice chat unticked.

### The keypad

The keys are on the numeric keypad. Turn **Num Lock off** to arm the keypad. With Num Lock on, the keypad types numbers as usual and MiniDJ ignores it. The HUD badge says `KEYPAD ARMED` when the keys are live. If your keyboard has no numeric keypad, see [Keyboard without a numpad](#keyboard-without-a-numpad): Ctrl+Alt with letter keys can stand in for it.

| Key (Num Lock off) | What it does |
| --- | --- |
| `8` / `9` | High EQ down / up (1.92 dB a step) |
| `5` / `6` | Mid EQ down / up (1.92 dB a step) |
| `2` / `3` | Low EQ down / up (1.92 dB a step) |
| `0` / `.` | Filter darker / brighter |
| `Enter` | Turn the filter on or off. Tap it quickly (under half a second). Held, it gives the other keys their loops and effects (see [Loops and effects](#loops-and-effects)) |
| `1` / `4` | Volume down / up (2 dB a step) |
| `7` | Mute |
| `+` | Clutch: fades the music right down, press again to bring it back |
| `-` | Bass reset: the low EQ goes back to zero |
| `/` | Reset all: the EQ to zero, the filter centred and on, the volume to 0 dB, and mute, the clutch and the fade off, in one press. It also switches off effects you left on (see [Loops and effects](#what-switches-effects-off)) |
| `*` | Hold it, then press a key, for the big moves below. On its own it does nothing |

These are the keys and steps MiniDJ starts with. The settings window can give any key another job, and change how far each press moves.

A tap is a quick, smooth step. Holding a key turns the control steadily, about two seconds from the middle to either end, after a quarter of a second; it stays where it stops when you let go. While MiniDJ is armed it keeps these keys from reaching a game or any other app. Every other key passes through untouched.

The keypad keeps working while you hold other keys: Shift to run or Ctrl to crouch in a game, Alt, or a letter. The game still gets Shift, Ctrl or the letter; only the keypad key goes to MiniDJ. You can also hold two keypad keys at once: hold `9` and `3` together and the high and low EQ go up together. If you hold both keys of one control, such as `8` and `9`, the one you pressed last wins, and that control stops when you let go of it.

There are two exceptions. While you hold the Windows key, the keypad goes to Windows as usual, so that the Start menu does not pop up over your game. And while the keypad is armed, other programs' shortcuts that use Ctrl, Shift or Alt with the keypad keys MiniDJ uses do not work: for example Ctrl and keypad `+` to zoom a web page does MiniDJ's clutch instead, and typing special characters with Alt and keypad numbers does not work. Turn Num Lock on for those. In a desktop program (not a game), the program's menu bar may light up when you let go of Alt after pressing a keypad key; press Alt or Esc to leave it.

### Big moves: hold `*`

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

A big move happens once per press, smoothly, and stops at the ends. The key guide shows all of it: each key's own action on its first line, its move with `*` held on a grey second line, and its action with Enter held on a vermilion third line.

## Loops and effects

MiniDJ keeps the last 90 seconds of Spotify's sound in memory, like a tape that is always recording, and it listens for the beat. Loops and effects are made from that. They sit on the keypad with Enter held: hold Enter, then press a key. Enter works like a Shift key here, and the keys it changes are called "the Enter layer".

| Key, with Enter held | The key guide says | What it does |
| --- | --- | --- |
| `4` | Loop on / off | Loop the last beats; press again to leave the loop |
| `5` / `6` | Loop ÷ 2 / Loop × 2 | Halve / double the loop's length |
| `1` / `2` / `3` | Roll 1 beat / Roll ½ beat / Roll ¼ beat | Hold for a stutter of 1, ½ or ¼ beat |
| `7` | LP sweep | Hold: the music gets darker and darker |
| `9` | HP sweep | Hold: the music gets thinner and thinner |
| `8` | Echo | Hold for an echo |
| `0` | Reverb | Hold for a big room |
| `.` | Brake / back | Slow the music to a stop; press again to bring it back |
| `+` | Bass kill | Hold to take the bass out |
| `-` | Catch up | Jump back to where the song is now |
| `/` | Next effect | Choose the next extra effect |
| `*` | Hold effect | Hold to play the chosen extra effect |

Tapping Enter on its own still turns the filter on or off: a quick tap, under half a second, with no other keypad key pressed while it was down. Holding Enter longer, or with another key, never touches the filter. A key pressed with Enter held keeps that job until you let go of it, even if you let go of Enter first. The first layer key you hold wins: hold Enter, then `*`, and you get Hold effect; hold `*`, then Enter, and you get the filter back to the centre.

### Loops, rolls, the brake and catching up

- **Loop** (`4`). Repeats the beats that just played, 4 beats to start with. The loop is cut from what MiniDJ already recorded, so it starts and ends on the beat even if you pressed a little late. Press `4` again to leave it: the loop plays to the end of its round, then the music goes on as "When a loop ends" says (below).
- **Shorter and longer** (`5` and `6`). Halve or double the loop, from 1/8 of a beat up to 8 beats; the HUD shows the length (`LOOP 2`, `LOOP 8`). While a loop plays, halving keeps the half that is playing, and doubling reaches back into the music before the loop (as long as it is still within the last 90 seconds).
- **Rolls** (`1`, `2`, `3`). Hold for a stutter of 1, 1/2 or 1/4 beat. When you let go, the music is where the song is now, on the beat, as if it had kept running underneath. A roll always ends when you let go. Press another roll key while you hold one, and it switches at once. A roll pressed during a loop replaces the loop.
- **Brake** (`.`). Slows the music to a stop over about one beat, like a turntable switched off. Press `.` again to bring it back: it comes back on the next beat, where the song is now. While the music is braking or stopped, the loop, roll and catch-up keys do nothing.
- **When a loop ends.** Two choices, in the HUD's right-click menu under "When a loop ends", and in the settings window:
  - **Rejoin Spotify** (the default). The music jumps to where the song is now, as if it had kept running under the loop. This always lands on the beat.
  - **Carry on from the loop.** The music plays on from the end of the loop, so nothing is skipped. MiniDJ then plays a little behind Spotify, and the HUD shows how far behind, in amber (for example `-3.9 s`). MiniDJ catches up by itself at the next quiet moment, such as the gap between two songs, or at once when you press catch up. It never falls more than a minute behind: a loop that would take it further rejoins instead.
- **Catch up** (`-`). Only does something while MiniDJ plays behind Spotify (after "Carry on from the loop"): it jumps back to where the song is now.

### The effects

- **LP sweep** (`7`, held). A low-pass filter sweeps down while you hold the key, taking about two seconds to reach the bottom; let go and it opens back up in half a second.
- **HP sweep** (`9`, held). The same from the other side: a high-pass filter thins the music from the bass up, and comes back when you let go.
- **Echo** (`8`, held). Repeats what plays every 3/4 of a beat, each repeat quieter. Let go and the repeats die away.
- **Reverb** (`0`, held). Puts the music in a big room. Let go and it rings out, over about four beats.
- **Bass kill** (`+`, held). Takes the bass out while you hold the key, and brings it back when you let go.

Echo and reverb follow the tempo. Effects come after the volume, mute and clutch, as on a DJ mixer: if you mute or put the clutch down while an echo or reverb rings, its tail rings on and dies away by itself, and the HUD's meter shows it.

### The extra effects: Flanger, Phaser, Gate and Crush

MiniDJ has four more effects of its own. You use one at a time, as you used one loaded effect at a time in the Corner HUD:

- **Flanger**: the "jet" sweep, rising and falling once every 4 beats.
- **Phaser**: a swirl, once every 2 beats.
- **Gate**: chops the music on and off in sixteenths, on the beat.
- **Crush**: lo-fi grit, as if played through an old sampler.

Enter and `/` chooses the next one: Flanger, Phaser, Gate, Crush, then Flanger again. Enter and `*` plays the chosen one while you hold `*`. The large HUD always names the chosen one, grey while it is off and vermilion while it plays. Choosing while it plays switches at once. The choice starts at Flanger each time MiniDJ starts (and when its sound engine starts again).

### Keeping an effect on: the double press

"Hold effects stay on after a double press", in the HUD's right-click menu and in the settings window, is off to start with. With it on, press an effect key twice quickly (within 0.4 seconds) and the effect stays on after you let go, until you press that key again. It works for echo, reverb, both sweeps, the bass kill and the extra effect. A roll always ends when you let go.

### What switches effects off

- **Reset all** (`/`) also switches off effects left on by a double press (they ring out), and brings braked or stopped music back. Loops, rolls and a delay behind Spotify stay as they are: Enter and `4` ends a loop, Enter and `-` catches up. An effect whose key you are still holding stays on until you let go.
- **When the keypad stops being armed** (Num Lock on, the keypad switch off, or `KEYS UNAVAILABLE`), MiniDJ lets go of everything held or left on: effects ring out, a held roll ends, and braked music comes back. A loop keeps running. MiniDJ does this because the keypad's keys reach other apps then, so you could not switch an effect off.

### The tempo, and songs without one

Once MiniDJ is sure of a song's beat, usually a few seconds in, the large HUD shows its tempo on the Spotify line, for example `124 BPM` (beats per minute). Loops, rolls, echo, reverb, the brake and the extra effects all follow it. MiniDJ prefers no tempo to a wrong one:

- **Some songs show no tempo**: some breakbeats, songs whose drums push against the beat, and music in three (a waltz, for example). Loops and effects then use a fixed length: one "beat" is half a second, so a 4-beat loop lasts 2 seconds, and a loop ends where you pressed the key rather than on a beat.
- **Very fast songs** (about 170 BPM and up) may show half their tempo, for example 86 for a song at 172. Loops stay in time; they are just twice as long, so a 4-beat loop holds two bars instead of one. MiniDJ reads tempos between 70 and 180 BPM, so a song slower than 70 may show double its tempo, or none.

If the tempo shown is neither the song's, nor half or double it, write the song down in your checklist.

### Look-ahead: seeing the coming bars

Look-ahead lets you see the music before you hear it. MiniDJ plays the song a few bars late, and the HUD shows those bars on a small strip, so you can see a drop coming and time a sweep or a loop to it.

- **The switch.** Right-click the HUD and tick "Look-ahead". The tray menu has the same "Look-ahead" item. The settings window has a "Look-ahead" switch, under Loops and effects. You can also give "Look-ahead on / off" a key of your own in the key editor. It has no key to start with.
- **How far ahead.** 1, 2 or 4 bars. The start is 2 bars. Choose it under Loops and effects in the settings window. A new length is used the next time you switch look-ahead on. Without a tempo, a bar is 2 seconds, so you get 2, 4 or 8 seconds.
- **Switching on.** The last bars play once more, and the music comes in on the beat. After that you hear the song that many bars late, and you see what is coming. If the song has not played that long yet, MiniDJ waits for the first beat when it has.
- **Reading the strip.** The white line is now: what you hear. To its right is what is coming. Red is the bass, on the outside. Amber is the middle of the sound. Ivory is the highs, on the inside. Each colour is as thick as that part of the sound is loud, so where there is no red, there is no bass: watch for the red coming back to see a drop. Red lines are bars. Small ticks are beats. The first red line may not be the "one" of the song. MiniDJ cannot always tell, so use the beat ticks and your ears. With no tempo, there are no lines and no ticks. What you have already heard is drawn dimmer. While a loop, a roll or the brake is on, the strip is dimmed and shows what comes after it; after a "carry on" loop it holds still at the loop's end.
- **The HUD grows.** While look-ahead is on, the HUD gets taller to fit the strip. It grows upward, so its bottom edge stays where it was. When you switch it off, it goes back.
- **Switching off.** The music does not jump at once. It catches up with Spotify at the next quiet moment, such as the gap between two songs. To catch up at once, press Catch up (Enter and `-`). That also switches look-ahead off.
- **It starts off.** Look-ahead is off every time MiniDJ starts, and after an engine restart. MiniDJ never remembers that it was on. Only the length is saved.
- **What it costs.** You hear Spotify that many bars late. Spotify's own pause and skip take that long to be heard: press pause, and the music goes on for 2 more bars. Spotify's own screen runs ahead of the sound you hear. Go Live is the same: your friends hear what you hear, late.
- **If MiniDJ closes or crashes.** Spotify comes back on your speakers at the live point. That is a few seconds ahead of what you were hearing, so a few seconds of the song are skipped. Spotify is never silent.

### What the HUD and the key guide show

- **Large view.** The tempo on the Spotify line. Under PLAYING, the effects line: the loop (`LOOP 4` in grey; vermilion while it loops; `ROLL 1/4` while a roll plays; `BRAKE` while braking or stopped), the chosen extra effect (grey, or vermilion while it plays), each held effect that is on (`ECHO`, `REVERB`, `LP SWEEP`, `HP SWEEP`, `BASS KILL`), and how far behind Spotify MiniDJ plays, in amber (`-3.9 s`).
- **Compact view.** The status line adds what is on or behind, for example `PLAYING · LOOP 4  GATE`.
- The tempo and the effects line show only while music flows through MiniDJ.
- **The key guide.** Each key has a third line, in vermilion, with its Enter-layer job. The `*` key reads "Hold for the grey line", and the guide's foot reads "Grey line: hold * · Vermilion line: hold Enter".

## The HUD and the tray

Right-click the HUD for its menu:

- **Settings…** opens the settings window.
- **Keypad keys**: the keypad switch. When it is off, MiniDJ leaves the keypad alone, whatever Num Lock says.
- **Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24**: for keyboards with macro keys, such as G-keys (see [Macro keys](#macro-keys)).
- **Compact view** or **Large view**.
- **Anchor bottom left** or **Anchor bottom right**, **Monitor** (which screen), and **Opacity**.
- **When a loop ends** (Rejoin Spotify, or Carry on from the loop), and **Hold effects stay on after a double press** (see [Loops and effects](#loops-and-effects)).
- **Send apps through MiniDJ** (on to start with; off and greyed out when the HUD says `NOT SET UP`) and **Open Windows volume mixer**, and, when they can help, **Set up the audio cable…** and **Allow microphone access…**.
- The Go Live items: **Go Live** (**Stop the stream** while live; **Try again** and **Stop the stream** after Go Live failed), **Copy the link** while there is one, and **Go Live panel…** (see [Go Live](#go-live)).
- **Start recording** or **Stop recording** (see [Recording](#recording)).
- **Show keybinds** (the key guide, a second small window that opens beside the HUD at first and lists what each key does) and **Hide to tray**.
- The update item, such as **Check for updates** (see [Updates](#updates)), and **Quit MiniDJ**.

The tray icon sits at the bottom right of the taskbar (click the small arrow there if it is hidden). Clicking it shows and hides the HUD. Its menu has Hide HUD or Show HUD and Settings…; the Go Live items; Start recording or Stop recording, and Open the recordings folder; Keypad keys and Show keybinds; the update item; and Quit MiniDJ. Hold the mouse over the icon and its tooltip says what the music is doing, for example `MiniDJ · PLAYING`, followed by ` · LIVE 3` while you are live, ` · REC 12:34` while you record, and ` · update ready` when an update is waiting.

The large HUD's footer holds two marks at its left: the LIVE mark while Go Live is on (click it for the Go Live panel), and the REC mark, `○ REC`, which reads `● REC 12:34` in vermilion while you record (click it to start or stop a recording). On the right, "DRAG • RIGHT-CLICK SETTINGS" shows while neither mark is lit. The name of the input MiniDJ listens to has moved to the settings window (Sound).

### What the HUD tells you

The line under the music name shows what the music is doing. In the compact view it is the HUD's last line. The tray tooltip says the same. The small light by the title is lit orange-red while music comes through MiniDJ. Amber words need a key or a click from you; red ones mean something is wrong.

| HUD says | What it means, and what to do |
| --- | --- |
| `STARTING` | MiniDJ is getting its sound going. Wait a few seconds. It also shows while MiniDJ's sound engine is being started again after it stopped, and after Windows wakes from sleep until MiniDJ has Spotify back. Spotify plays through your speakers meanwhile. Once the engine runs, MiniDJ takes Spotify back with your controls where you left them: the volume, the EQ, the filter, mute and the clutch. |
| `PLAYING` | Spotify is coming through MiniDJ. |
| `MUTED` | You muted it with `7`. Press `7` again. |
| `CLUTCH` | The clutch is down. Press `+` again. |
| `NO SOUND` | MiniDJ is ready but nothing is playing. Press play in Spotify. |
| `NO INPUT` | MiniDJ cannot find the input it listens to (normally the cable's recording side). Restart MiniDJ; if it stays, run Setup again. If you chose another input in the settings window, check that it is plugged in. |
| `NO CABLE` | VB-CABLE is not available to MiniDJ. Run Setup again. |
| `NOT SET UP` | Setup has not finished setting up the cable. Run Setup again; if it asks whether MiniDJ may use VB-CABLE, answer Yes. |
| `NO SPEAKERS` | MiniDJ found no real speakers to fall back on, so it did not switch the cable on. It also lets go while it plays when the only other playback device goes away: it then switches the cable off, and Spotify plays on whatever Windows has left. Check that your speakers or headphones are plugged in and enabled in Windows sound settings. |
| `MIC BLOCKED` | The Windows microphone privacy switch for desktop apps is off. See [Installing](#allow-desktop-apps-to-use-the-microphone). |
| `NO GUARD` | The safety program that gives Spotify its sound back if MiniDJ stops could not start, so MiniDJ did not take Spotify. Spotify plays normally. Restart MiniDJ; if it stays, tell whoever gave you MiniDJ. |
| `HELPER LOST` | MiniDJ could not start its helper program, `minidj-helper.exe`, which switches the cable and moves Spotify. Antivirus software may have blocked it. MiniDJ keeps trying. If your antivirus blocked or quarantined the helper, allow it, then quit MiniDJ and start it again. If Spotify has no sound meanwhile, see [If Spotify has no sound](#if-spotify-has-no-sound): setting Spotify's output to Default in the volume mixer works without the helper. If it stays, tell whoever gave you MiniDJ. |
| `CHECK OUTPUT` | Spotify has not moved onto MiniDJ. This happens when Spotify has been told, in its own settings, to play on one particular device: Windows cannot move it then. Set Spotify's output device back to the default there. Do not choose CABLE Input in Spotify itself, because the cable is switched off whenever MiniDJ is closed. Or right-click the HUD, open the Windows volume mixer, and set Spotify's output to CABLE Input. Or restart Spotify. |
| `AUDIO STOPPED · RESTART MINIDJ` | MiniDJ's sound engine stopped three times in a row, each time soon after it was started again. Spotify plays through your speakers without MiniDJ. MiniDJ keeps trying: if an engine runs again, the message goes and MiniDJ takes Spotify back. Otherwise quit MiniDJ and start it again. Either way, tell whoever gave you MiniDJ, and send the log file (see below). |

The badge at the top of the HUD shows the keypad:

| Badge | What it means |
| --- | --- |
| `KEYPAD ARMED` | The keys are live. |
| `NUM LOCK ON` | Turn Num Lock off. |
| `KEYPAD OFF` | The keypad switch is off. Switch it on from the HUD's right-click menu, the tray menu or the settings window. |
| `LETTER KEYS ARMED` | The letter keys for a keyboard without a numpad are on (see [Keyboard without a numpad](#keyboard-without-a-numpad)). |
| `KEYS UNAVAILABLE` | MiniDJ could not get the keyboard. Restart MiniDJ; if it stays, tell whoever gave you MiniDJ. |

### When the PC sleeps

When Windows goes to sleep, MiniDJ first gives Spotify back to your speakers and switches the cable off, so nothing depends on MiniDJ while the PC sleeps. When the PC wakes, the HUD says `STARTING`, and MiniDJ takes Spotify back within a few seconds. If your speakers or headphones take a moment to come back after the wake (Bluetooth ones often do), MiniDJ tries again every two seconds for half a minute, and after that every half minute as usual.

## Go Live

Go Live gives your friends a link. They open it on a phone or a computer, press play, and hear what MiniDJ plays. You need an internet connection; your friends need nothing but a web browser. The link comes from a Cloudflare "quick tunnel": a free Cloudflare service that gives your PC a temporary web address without showing your own. MiniDJ brings the program that makes it, `cloudflared`; you need no Cloudflare account.

1. Choose **Go Live**: in the tray menu, in the HUD's right-click menu, or in the Go Live panel. MiniDJ opens the panel and makes the link. Within about ten seconds the link is on your clipboard (paste it anywhere), the panel shows it, and the HUD shows `LIVE 0`.
2. Send the link to your friends. They open it and press **PLAY**. They hear your mix a few seconds after you (about 3 to 5 seconds). A brand-new link can take up to a minute or so to reach everyone: if a friend's browser says the page cannot be reached, they wait a minute and reload.
3. The HUD counts them: `LIVE 3`. When someone leaves, the count comes down within about ten seconds. Someone who presses STOP drops out of the count until they play again, and one person with the page open in two tabs counts twice.
4. To end it, choose **Stop the stream** (in either menu) or **STOP** (in the panel). Quitting MiniDJ ends it too. Your friends' pages say "The stream has ended", and the link stops working within seconds.

Each Go Live makes a new link; an old link never works again. MiniDJ never goes live by itself: not when it starts, not after a crash, not after an update.

Your friends hear exactly what you hear from MiniDJ: after the volume, mute, EQ and effects (so muting with `7` mutes it for them too). Windows' own volume plays no part. Nothing your friends do changes your sound, and nothing about the stream can silence Spotify.

### What your friends see

The page shows the DJ name, how many are listening, a **PLAY** button (**STOP** while it plays), a volume slider, a light that is lit while it plays, and one line that says what is happening: Press play, Connecting…, Playing, Reconnecting…, The stream has ended, The room is full, or This browser can't play the stream.

- It works in Chrome, Edge, Firefox and Safari. On a computer it keeps playing in a background tab, so friends can play a game or watch a video meanwhile.
- **On an iPhone, use Safari**: it keeps playing with the phone locked, through the iPhone's own player. Other iPhone browsers stop when the screen locks, so the page tells them: "To keep listening with the screen locked, open this link in Safari." On an iPhone there is no volume slider; the phone's own buttons set the volume.
- **On Android, use Chrome.** It is made to keep playing with the phone locked too, but that is still to be confirmed on a real phone (it is on the checklist).
- The volume slider is remembered in that browser. Each Go Live link counts as a new website to the browser, so there the slider starts at 80 % again; the Wi-Fi link (below) keeps it.
- If the sound stalls or the connection drops, the page says Reconnecting… and tries again by itself.
- A friend who stops (or pauses) and presses play again comes back about 3 seconds behind the newest part of the stream: they hear what you play now (a few seconds late, as always), not where they stopped.
- "The stream has ended" shows when you stop or quit, or when the page has heard nothing from your PC for 30 seconds. Its **TRY AGAIN** button works if you are still live on that link, for example after a long internet drop on your side.

### The Go Live panel

**Go Live** opens it, and so do **Go Live panel…** and a click on the HUD's LIVE mark. It shows:

- a line saying what is happening;
- **LINK**, with **COPY**;
- **WI-FI LINK**, with **COPY**, while you share on the Wi-Fi (below);
- how many are listening (`3 OF 25 LISTENING`);
- **DJ NAME**: the name your friends see, `MiniDJ` to start with, up to 40 characters. MiniDJ never takes it from Windows; it is only what you type.
- **QUALITY**: 128, 192, 256 or 320 kbps (kilobits per second; 256 to start with). Higher sounds better and needs more upload. Changing it while live leaves a gap of a second or two for your friends.
- **ROOM**: how many friends can listen at once, 25 to start with, from 1 to 100. A friend who comes when the room is full sees "The room is full".
- How much upload a full room uses, for example "A full room uses about 7.0 Mbit/s of upload." Each friend takes the quality, plus about a tenth, from your internet's upload speed: 25 friends at 256 kbps need about 7.0 Mbit/s. If your friends' sound keeps stalling, choose a lower quality or a smaller room.
- **SHARE ON THIS WI-FI** (below);
- **GO LIVE**, which reads **STOP** while the link is being made, while you are live, and after a failure.

Escape or × closes the panel. Closing it does not stop the stream. The settings window's Go Live section has the same settings.

### The LIVE mark

| The HUD shows | When |
| --- | --- |
| `GOING LIVE`, with an amber light | The link is being made. |
| `LIVE 3`, vermilion | You are live, and 3 friends are listening. |
| `LIVE 3`, amber | You are live, but something needs your attention; the panel says what. |
| `NO LINK`, red | Go Live did not work; the panel says why. |

In the large view the mark sits at the left of the footer; in the compact view, at the right of the last line. Click it to open the panel.

### The Wi-Fi link, for friends at home

Switch on **SHARE ON THIS WI-FI** in the panel (or "Share on the local network too" in the settings window); it is off to start with. While you are live, the panel shows a second link, the Wi-Fi link, such as `http://192.168.1.23:47474/`. It works only for phones and computers on the same home network as your PC. It needs no internet, and the sound goes straight from your PC to them.

The first time, Windows Firewall asks whether MiniDJ may use the network. Allow it on private networks. If your PC moves to another network, the Wi-Fi link follows within about ten seconds (or the panel says "No home network found for a Wi-Fi link."). Switching the Wi-Fi link off while it is your only link stops the stream.

### When something goes wrong

Cloudflare's quick tunnels promise no uptime, so a link can drop:

- While the link has no connection, the HUD's LIVE mark turns amber to warn you, and the panel says "The link stopped working. Trying to get it back…". Meanwhile your friends' pages say Reconnecting… and keep trying. When the connection comes back, the same link works again and the mark turns vermilion.
- If the program that makes the link stops altogether, MiniDJ makes a new link by itself: it tries at once, and again after 5 and 15 seconds if that fails. The panel then says "The link has changed. Send your friends the new one." The new link is not copied for you: the mark stays amber until you copy it (**COPY** in the panel, or **Copy the link** in a menu). If all three tries fail, Go Live stops as if it could not start (below), or carries on with the Wi-Fi link alone if that is on.
- "No sound is reaching the stream." means MiniDJ has sent your friends no sound for five seconds, for example while its sound engine starts again.

If Go Live cannot make a link, the HUD shows `NO LINK` and the panel says why:

| The panel says | What to do |
| --- | --- |
| Cloudflare is busy making links right now. Try again in a minute. | Cloudflare refuses new links for a while when too many were made. Wait a minute, then try again. |
| Cloudflare could not make a link. Check the internet connection, then try again. | Check your internet, then try again. |
| Cloudflare did not answer within 30 seconds. Check the internet connection, then try again. | The same. |
| The program that makes the link is missing. Reinstalling MiniDJ puts it back (some antivirus programs remove it). | Reinstall MiniDJ, and tell your antivirus to allow `cloudflared.exe`. |
| Windows would not start the program that makes the link. An antivirus program may be blocking it. | Allow `cloudflared.exe` in your antivirus. |
| MiniDJ could not start the stream. Try again, or restart MiniDJ. | Try again, or restart MiniDJ. |

After a failure, the menus offer **Try again** and **Stop the stream**, and the panel offers **TRY AGAIN**, **SHARE ON THIS WI-FI INSTEAD** and **STOP**. Stop clears `NO LINK`. If the Wi-Fi link was already on, you stay live on the Wi-Fi alone, and the panel says why the public link failed; choosing Go Live again then tries only the public link.

### Privacy

- Your friends talk only to Cloudflare, never straight to your PC (except friends on your own Wi-Fi link), so they cannot see your internet address.
- MiniDJ never reads, shows or keeps your listeners' addresses, not even those Cloudflare passes along. The links never go into MiniDJ's log.
- The link is unlisted: only the people you send it to can find it. Spotify's terms do not cover playing music to other people, so what you stream is up to you.

## Recording

MiniDJ can record what it plays to a sound file.

- **Start and stop**: Start recording in the tray or the HUD's right-click menu; a click on the REC mark in the HUD's footer; Start recording in the settings window's Recording section; or a key you give the action "Record on / off" in the key editor (no key has it to start with; `/` with `*` held is free, or use a macro key). Stop the same way.
- **While it records**: `○ REC` turns into `● REC 12:34`, in vermilion, with the time so far. In the compact view the last line reads `PLAYING · REC 12:34`, and the tray tooltip adds ` · REC 12:34`.
- **What is recorded**: exactly what MiniDJ plays, after the volume, mute, EQ and effects (a mute is silence in the file). It is the same sound your friends hear when you Go Live.
- **Where**: in your Music folder, in MiniDJ › Recordings (for example `C:\Users\<you>\Music\MiniDJ\Recordings`). "Open the recordings folder" in the tray, or "Open the folder" in the settings window, opens it. The folder cannot be changed.
- **Names**: the date and time it started, for example `MiniDJ 2026-12-01 21-30-05.wav`. MiniDJ never writes over a file: if that name is taken, it adds ` (2)`.
- **The file**: WAV (a sound file every music player opens), 48 kHz, 16-bit stereo, which is about CD quality. That is about 660 MB an hour. A WAV file cannot grow past 4 GB, so after about five hours the recording carries on in a second file, `… part 2.wav`.
- If MiniDJ's sound engine starts again while you record, the recording goes on in the same file; the moment it was down is missing.
- Quitting MiniDJ stops the recording and closes the file properly. If MiniDJ crashes, or the PC loses power, the file keeps all but about the last ten seconds.
- If the disk fills up, or the file cannot be written, the recording stops and one message says so ("Recording stopped."), with the reason and the file that holds the recording up to then. The music goes on, and the file is kept.
- If a recording cannot start (its folder or its file cannot be made), no message pops up: the REC mark stays unlit, and the settings window's Recording section says why, in red, for example "The recordings folder could not be made."
- MiniDJ's log names a recording by its file name only, never by its folder.

## The settings window

Open it with **Settings…** in the tray menu, or at the top of the HUD's right-click menu. It is an ordinary window in MiniDJ's look, titled "MiniDJ settings", which you can move and resize. **Every change acts at once: there is no Save button.** To undo a change, set it back. Its sections, down the left:

- **Keys**: the key editor (below), the macro keys and the letter keys.
- **Feel**: how quickly the keys act (tap speed, the delay before a held key starts turning, and how long it takes from the middle to an end) and how far each press moves (the EQ, volume and filter steps, and the three big moves with `*`). The labels in the key guide follow your steps (`Highs +3 dB`). "Restore the default feel" puts them all back.
- **Sound**: where the music comes from, and where MiniDJ plays (below).
- **Apps**: Send apps through MiniDJ, and which apps (below).
- **Recording**: start or stop a recording, open the folder, the last recording's name and length, and, in red, why a recording could not start or stopped.
- **Loops and effects**: When a loop ends, and Hold effects stay on after a double press (the same choices as in the HUD's menu).
- **Go Live**: your DJ name, the quality, the listener limit, and Share on the local network too (the same as in the Go Live panel), with the upload they need.
- **General**: Start MiniDJ with Windows, Keypad keys, the HUD's view, corner, monitor and opacity, Show the keybind guide, and Copy from the Corner HUD… (only when the Corner HUD's settings are on the PC).
- **About**: MiniDJ's version, the credits, and where the log file is.

### The key editor

The Keys section shows the keypad as the key guide draws it. Each key shows what it does, and smaller lines for what it does with `*` held and with Enter held. Click a key, then choose from its lists on the right: **Press** (what the key does on its own), **Hold \* then press**, and **Hold Enter then press**. Every action MiniDJ has is in each list, and "No assignment". A change works at once, and the key guide follows.

You can give the same action to two keys. Such keys get an amber dot, and under the list it says where else the action is (`Also on 8`, `Also on * + 9`, `Also on F13`).

**Restore the default keys** asks first, then puts every key back as MiniDJ first had them, the macro keys included. The macro-keys switch stays as it is.

### Macro keys

For keyboards with macro keys, such as G-keys that you set up in the keyboard's own software (iCUE, for example). They are off to start with. Switch them on in the Keys section ("Ctrl + keypad, Ctrl+Home and F13 to F24") or in the HUD's right-click menu ("Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24"). With them on:

- Ctrl with a keypad key does what that keypad key does, even with Num Lock on. (With Num Lock off it always does.)
- Ctrl+Home and F13 to F24 can each be given an action: their lists are under the keypad picture in the Keys section.
- The macro keys you give an action are kept from other apps, whatever Num Lock says. The keypad switch must be on.
- Ctrl+Home counts only with Ctrl alone, and F13 to F24 only with no Ctrl, Shift or Alt held: Ctrl+Shift+Home or Ctrl+F13 reach the game as usual. A macro key does its own action even while you hold `*` or Enter.

### Keyboard without a numpad

Switch on **Keyboard without a numpad** in the Keys section. After that, Ctrl+Alt+F12 switches the letter keys on and off. While they are on, the HUD badge says `LETTER KEYS ARMED`, the key editor shows each key's letter, and Ctrl+Alt with these letters acts as a keypad key:

| Ctrl+Alt with | Acts as keypad key | Which, to start with, does |
| --- | --- | --- |
| `Q` / `A` | `9` / `8` | High EQ up / down |
| `W` / `S` | `6` / `5` | Mid EQ up / down |
| `E` / `D` | `3` / `2` | Low EQ up / down |
| `R` / `F` | `.` / `0` | Filter brighter / darker |
| `X` / `Z` | `4` / `1` | Volume up / down |
| `C` | `7` | Mute |
| `V` | `+` | Clutch |
| `B` | `-` | Bass reset |
| `H` | `/` | Reset all |
| `G` | `*` | Hold for the big moves |
| `T` | `Enter` | The filter on or off; hold for loops and effects |

They follow your own assignments and both layers: for example, hold Ctrl+Alt and `T`, then press `X`, for a loop. While the letter keys are on, Ctrl+Alt with these letters (which many keyboards also type with AltGr) is kept from other apps; every other key passes through. They work whatever Num Lock says, need the keypad switch on, and are switched off each time MiniDJ starts.

### Sound

- **Music comes from**: normally "VB-CABLE (CABLE Output)", the cable that brings Spotify's sound to MiniDJ. Under it, "Now in use:" names the input MiniDJ is listening to (it used to be in the HUD's footer). If you choose another input (a line input, a mixer, a microphone), MiniDJ stops using the cable: Spotify plays straight to your speakers, not through MiniDJ, and MiniDJ plays what comes from that input. Choose VB-CABLE again to send Spotify through MiniDJ.
- **Play on**: where you hear MiniDJ: "Windows default" (to start with) or one of your speakers or headphones. The cable is never offered here. If the device you chose is unplugged, it shows as "(not connected)", and MiniDJ plays on the Windows default until it is back, then goes back to it by itself. If it stops working while still plugged in (another app takes it over, or a Bluetooth link fails), MiniDJ plays on the Windows default at once, the device shows as "(not working)", and MiniDJ tries it again when a sound device is plugged in or out, or when you choose it again.
- **When MiniDJ gives Spotify back** (it quits, crashes or freezes, or the PC sleeps), Spotify plays on the Windows default device, not on the one chosen under Play on. If you want both on your headphones, make them the Windows default.

### Apps

"Send apps through MiniDJ" (on to start with) is the same switch as in the HUD's menu: when it is off, every app plays straight to your speakers. Under it are the apps making sound now (Playing or Quiet), and the ones you ticked that are not running. Tick an app to send it through MiniDJ; untick it to send it straight to your speakers again. Spotify is ticked to start with. An app shows in the list once it has made a sound. MiniDJ itself is never listed.

### Start with Windows

"Start MiniDJ with Windows", in the General section, is off to start with. With it on, MiniDJ starts when you sign in to Windows. If you switch MiniDJ off in Windows' own list of startup apps (Task Manager, Startup apps), Windows' switch wins. Uninstalling MiniDJ removes it; an update keeps it.

### Coming from the Corner HUD

If the Corner HUD's settings are on your PC, MiniDJ can copy them:

- On MiniDJ's very first start on a PC, it copies them by itself.
- At any time after that (for example if you used the preview first), choose **Copy from the Corner HUD…** in the settings window's General section. It asks first: "This replaces your keys and the HUD's layout with the Corner HUD's."

What is copied: your keypad keys, your macro keys (Ctrl+Home and F13 to F24; macro keys are then switched on), the keypad switch, the view (compact or large), the opacity, the corner and the monitor. A message lists what was copied and what was not. Not copied: F5 and F6 and any speakers or headphones key (MiniDJ has no output switch); separate Ctrl + keypad assignments (in MiniDJ, Ctrl with a keypad key does what the key does, so give such a G-key an F key from F13 to F24 instead); Ctrl with the top-row numbers; F keys other than F13 to F24; and where the Corner HUD was dragged to. The `*` and Enter lines keep MiniDJ's own.

MiniDJ and the Corner HUD both use the keypad, so do not have both armed at once. If MiniDJ finds the Corner HUD running (it looks 5 seconds and a minute after it starts), it says so once, "The Corner HUD is running.", and never again.

## Updates

MiniDJ updates itself from this project's GitHub Releases.

- It looks a minute after it starts, and then every six hours. **Check for updates**, in the tray menu or the HUD's right-click menu, looks at once.
- That item, just above Quit MiniDJ, says what is happening: Check for updates, Checking for updates…, No update available · check again, Downloading update 0.2.1… 40%, Restart to update to 0.2.1, or Update check failed · try again.
- A newer version downloads by itself in the background (about 110 MB). When it is ready, the menus offer **Restart to update to …** and the tray tooltip ends with ` · update ready`.
- It installs when you choose **Restart to update to …**, or the next time you quit MiniDJ. Nothing installs while MiniDJ runs, nor when Setup or the uninstaller closes MiniDJ, nor when Windows shuts down, restarts or signs you out: the update then waits for your next quit.
- While it installs, Spotify plays through your speakers. Setup takes about half a minute and shows nothing, and the tray icon is gone meanwhile. After Restart to update, the new MiniDJ starts by itself and takes Spotify back. After a quit, the next MiniDJ you start is the new version.
- Your settings and your VB-CABLE choice stay as they were. An update never asks anything and never installs VB-CABLE: to install VB-CABLE later, run Setup by hand.
- Before an update installs, MiniDJ checks it against the checksum (a fingerprint of the file) published with it, but updates are not signed. Nothing about you or your PC is sent: MiniDJ asks GitHub for the releases as any download does.
- Until the owner publishes a release, every check says "No update available · check again".
- The previews (version 0.1.0) cannot update themselves: install Build 1 over them once.

## If Spotify has no sound

Spotify should never be silent because of MiniDJ. Whenever MiniDJ goes away (you quit it, it crashes or freezes, you end it in Task Manager, the PC goes to sleep, or Setup, an update or the uninstaller closes it), Spotify plays through your speakers again within five seconds, on the Windows default device. If it does not, try these in order:

1. Start MiniDJ. It takes Spotify back.
2. Or open the Start menu and run **Restore normal sound (MiniDJ)**. It switches the cable off and a box says "Normal sound restored." If MiniDJ is running, the HUD then says `NO INPUT`, and about 35 seconds later MiniDJ switches the cable on again and takes Spotify back, after a short silence. If you do not want that, quit MiniDJ.
3. Or open Windows sound settings, make sure your speakers are on, and in the volume mixer set Spotify's output to Default.
4. Or uninstall MiniDJ (below).

## The log file

MiniDJ keeps a log of what it does: `minidj.log`, in the folder `%APPDATA%\MiniDJ` (type `%APPDATA%\MiniDJ` into the address bar of File Explorer and press Enter). It notes when MiniDJ started, each time it took Spotify's sound or gave it back and why, recordings, Go Live and updates, and any warnings. When the log reaches 1 MB it is renamed `minidj.log.old` and a new one is started. It holds no personal data: a folder path that starts in your user folder is written starting with `~` instead, so your user name is not in it, and it never holds the Go Live links, your listeners' addresses, your DJ name, your sound devices' names, or the folder of a recording (only its file name). Please send `minidj.log`, and `minidj.log.old` if there is one, with your checklist.

## What is in Build 1

- **Spotify through MiniDJ**, and any other app you choose, with Spotify never silent because MiniDJ is closed, crashed, frozen or asleep. The installer brings VB-CABLE.
- **The keypad mixer**: the EQ, filter, volume, mute, clutch and resets, the big moves with `*`, and the keypad working with other keys held and two keys at once.
- **Loops and effects** on the Enter layer: loops, rolls, the brake, catching up, beat following with the tempo on the HUD, echo, reverb, two filter sweeps, a bass kill, and MiniDJ's own Flanger, Phaser, Gate and Crush.
- **Go Live**: a link for friends anywhere, through Cloudflare, or a link for friends on your Wi-Fi.
- **Recording** to WAV files.
- **The settings window**, with a key editor, the feel and step sizes, sound devices, apps, recording, loops, Go Live and general choices.
- **Macro keys** (Ctrl with the keypad, Ctrl+Home, F13 to F24) for G-keys, and **letter keys** for keyboards without a numpad.
- **Start with Windows**, and the **Corner HUD's settings** copied.
- **The HUD, the key guide and the tray**, in MiniDJ's own look.
- **Updates** from GitHub Releases.

### Coming in Build 2: the decks

- Two decks that play your own music files, for real two-deck mixing, with Spotify still there beside them.
- DJ mode on the HUD and the keypad, beside today's Music mode: play, cue, stop, loops, sync and the decks' own EQ and filters.
- A library of your tracks with their tempo worked out, a queue, and built-in demo tracks.

## Publishing an update

This part is for the owner.

1. Raise the version in `package.json` (for example `npm version 0.2.1 --no-git-tag-version`), commit and push.
2. Wait until the Windows proofs run for that commit is green.
3. Download that run's `MiniDJ-Setup` artifact and unzip it: it holds `MiniDJ-Setup-<version>.exe` and `latest.yml`.
4. On GitHub, create a release tagged `v<version>` (for example `v0.2.1`), not marked as a pre-release, and attach both files.

Installed copies find it within six hours, or a minute after their next start. The repository is public, so anyone can download a release. A release marked as a pre-release reaches only copies that are pre-releases themselves (a version such as `0.3.0-beta.1`). Each release needs a higher version than the one before.

## Third-party software and licences

- **VB-CABLE**, by VB-Audio Software: the virtual audio cable that Setup installs, unmodified. VB-CABLE is donationware: if you find it useful, see www.vb-cable.com.
- **cloudflared 2026.11.2**, by Cloudflare, under the Apache License 2.0: makes the Go Live link (a Cloudflare quick tunnel). It is shipped unmodified, and checked against Cloudflare's published checksum when MiniDJ is built. Its source: https://github.com/cloudflare/cloudflared
- **LAME 3.100**, the MP3 encoder, under the GNU LGPL (version 2 or, at your option, any later version): turns the music into MP3 for your listeners. Its source: https://lame.sourceforge.io/. MiniDJ uses LAME as compiled to WebAssembly by **wasm-media-encoders 0.7.0** (MIT licence; https://github.com/arseneyr/wasm-media-encoders). LAME's WebAssembly file (`.wasm`) is a separate file, not built into MiniDJ's code, so you can replace it with your own build of LAME under the same name.
- **hls.js 1.7.4**, under the Apache License 2.0: plays the stream in your listeners' browsers; it is part of the listener page MiniDJ serves. Its source: https://github.com/video-dev/hls.js

Where they are in the installed app (MiniDJ installs into `%LOCALAPPDATA%\Programs\MiniDJ`):

- `resources\licenses\THIRD-PARTY-NOTICES.txt`: the notice for cloudflared, LAME, wasm-media-encoders and hls.js;
- `resources\licenses\LAME-COPYING.txt`, `resources\licenses\wasm-media-encoders-LICENSE.txt` and `resources\licenses\hls.js-LICENSE.txt`: their licence texts;
- `resources\bin\cloudflared-LICENSE.txt`, next to `cloudflared.exe`;
- LAME's WebAssembly file, in `resources\app.asar.unpacked\out\renderer\assets\` (its name starts with `mp3` and ends in `.wasm`).

The settings window's About section has the VB-CABLE and cloudflared credits.

## Uninstalling

Open Windows Settings, then Apps, find MiniDJ and uninstall it. If MiniDJ is running, the uninstaller asks it to quit first. Spotify plays normally afterwards. If you had switched on Start MiniDJ with Windows, it no longer starts with Windows. Your recordings stay in Music › MiniDJ › Recordings.

- If MiniDJ installed VB-CABLE, the uninstaller asks whether to remove it as well. The answer is No unless you choose Yes. If you keep it, it stays switched off.
- If VB-CABLE was already there and you let MiniDJ use it, it stays installed and switched off, and the uninstaller tells you how to switch it back on (CABLE Input and CABLE Output in Windows sound settings, and Spotify's output back to Default in the volume mixer).

## For developers

```
npm install
npm run check
```

`npm run check` runs the type check, the unit tests, the build and the app tests. App tests drive Electron and need a display; on Linux run them under a virtual one: `xvfb-run -a npm run test:app`. The listener page's browser tests (`npm run build && xvfb-run -a npm run test:browser`) play the stream in Playwright's Chromium and Firefox and need a sound output (CI uses a PulseAudio null sink). `npm run dist` builds the Windows installer, after `node scripts/fetch-vendor.mjs` has fetched VB-CABLE and `cloudflared` against their pinned checksums.

The Windows-only parts (the helper that switches the cable, moves apps onto it, reads keys and runs `cloudflared`, the guard that gives the sound back, and the installer) cannot be tested on Linux. They are tested by the `Windows proofs` workflow on GitHub's Windows machines: the `proofs` job runs the helper against a real cable, `installer` builds the installer (and a second one with the next version, for the update test) and `e2e` installs it, runs the app, goes live through a real quick tunnel, updates, upgrades and uninstalls it, in three variants (no cable beforehand, a cable already there with a yes recorded, and a cable already there with no yes). Build 1's green runs are Windows proofs run 46608218623 (#108), whose figures `docs/windows-proofs.md` records, and run 46692870025 (#110), with a fix from the pull request's review, which passed the same checks; CI passed on both commits. `docs/windows-proofs.md` records what the proofs showed and what they could not show. `docs/preview-checklist.md` is the Build 1 checklist: what to try by hand on a real PC.
