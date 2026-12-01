# MiniDJ preview checklist

Things to try on your own Windows PC. Each item says what to do and what should happen. Tick it when it does, and write a note when it does not (or when something surprised you). Items marked "if you can" need something you may not have.

Before you start: write down which Windows version you have (10 or 11), and which speakers or headphones are your default in Windows sound settings, and which microphone. You will compare them later.

Windows version: ______  Default speakers: ______  Default microphone: ______

## Installing

- [ ] **1. Install.** Run the installer (see the README). Windows says "Windows protected your PC": choose More info, then Run anyway. If VB-CABLE was not on your PC, a message says Windows will ask for permission, and then Windows asks: say yes. Both windows should appear in front of everything else, with readable text. When Setup ends, MiniDJ starts and the HUD appears at the bottom right, with a second small window beside it, the key guide. Then open Windows sound settings: your default speakers and microphone are the same as you wrote down.
  Note: ____________________

- [ ] **2. Setup when VB-CABLE was already installed (if you have it, or on a second PC).** Setup asks "Let MiniDJ use VB-CABLE?". The default button is No. Try No first: MiniDJ should install, the HUD should say `NOT SET UP`, and Spotify should keep playing normally through your speakers. Right-click the HUD: "Set up the audio cable…" explains that you should run Setup again. Run Setup again and answer Yes (a Yes stays on record until you uninstall MiniDJ): the HUD should now work as in item 3. Your default speakers and microphone should still be unchanged, unless VB-CABLE itself was one of them: then it no longer is (the README explains why).
  Note: ____________________

## First play

- [ ] **3. Start Spotify and play.** After a brief pause the music continues, now through MiniDJ. The HUD meter moves, and (in the large view) it shows SPOTIFY and PLAYING.
  Note: ____________________

- [ ] **4. Real Spotify, real music.** The preview's automated tests used a test tone, not Spotify. Play a few different tracks, pause and resume, skip tracks, and change Spotify's own volume. The sound should carry on without gaps or crackle. While Spotify is paused the HUD should say `NO SOUND`; when you resume, `PLAYING`.
  Note: ____________________

## The keys

- [ ] **5. Mix with the keypad (if your keyboard has a numeric keypad).** Turn Num Lock off; the HUD badge says `KEYPAD ARMED`. `8` and `9` move HIGH, `5` and `6` MID, `2` and `3` LOW, `0` and `.` the filter, `1` and `4` the volume, `7` mutes, `+` is the clutch, `-` resets the bass, and a quick tap of `Enter` (under half a second) turns the filter on and off. Holding `Enter`, or holding it with another key, does nothing. A tap is a quick, smooth step. Holding turns the control steadily, about two seconds from the middle to the top, never speeding up, and it stays where it stopped. You hear each change, and the HUD numbers follow. There should be no clicks when you change anything.
  Note: ____________________

- [ ] **6. Keys with a game or another app in front (keypad needed).** Put a game or any other app in front. The keypad keys still work, and the game or app does not receive them. In a game, also hold Shift to run or Ctrl to crouch while you press keypad keys: they still work for MiniDJ, and you keep running or crouching. Turn Num Lock on: the keypad types numbers normally and the HUD badge says `NUM LOCK ON`.
  Note: ____________________

- [ ] **7. Shift, Ctrl and Alt with the keypad (keypad needed).** Open Notepad (or any text editor) with a few lines of text in it, click at the end of the last line, and use a real keyboard. With Num Lock **off**, hold Shift and press keypad `8`: MiniDJ's HIGH goes down a step, and nothing is selected in Notepad. Do the same holding Ctrl, then Alt, then Ctrl and Shift together: each time HIGH goes down a step and the cursor in Notepad stays where it is. (After Alt, Notepad's menu may light up when you let go of Alt; press Esc.) Hold the Windows key and press keypad `9`: MiniDJ does not react, and the Start menu does not open when you let go (Notepad may move its cursor). Click at the end of the last line again. With Num Lock **on**, hold Shift and press keypad `8`: the cursor moves up, MiniDJ does not react, and the HUD badge still says `NUM LOCK ON`.
  Note: ____________________

- [ ] **7a. Reset all (keypad needed).** Move the EQ, the filter and the volume around, mute with `7`, put the clutch down with `+` and turn the filter off with `Enter`. Press `/`: everything comes home in one press (EQ flat, filter centred and on, volume +0.0 dB, not muted, clutch up), smoothly, with no click.
  Note: ____________________

- [ ] **7b. Big moves (keypad needed).** Hold `*` and press `9`: the highs jump 6 dB in one smooth move; `*` with `8`, `6`, `5`, `3`, `2` does the same for the other bands, `*` with `4` and `1` for the volume, `*` with `.` and `0` moves the filter 4 steps. Holding the key does not repeat. `*` pressed and released on its own does nothing.
  Note: ____________________

- [ ] **7c. EQ kill and centre (keypad needed).** `*` with `7` takes all three bands right down; `*` with `7` again brings them back as they were. `*` with `-` sets the bands to zero, `*` with `+` drops the bass (and raises it on the next press), and `*` with `Enter` centres the filter. Listen on a bass-heavy track: there should be no tick when the bass goes down or comes back.
  Note: ____________________

- [ ] **7d. Big moves with a game in front (keypad needed).** As item 6, with a game in front: neither `*` nor a key pressed while it is held reaches the game.
  Note: ____________________

- [ ] **7e. Two keypad keys at once (keypad needed).** Hold keypad `9` and keypad `3` together for about a second: HIGH and LOW both go up, steadily and together, and both stop when you let go. Press `/` to bring everything back to the middle. Hold `9`, and while you hold it, tap `3` once: LOW moves one step, and HIGH keeps going up until you let go of `9`. Hold `*`, then press `9` and `3` together: both jump 6 dB. Try it with a game in front too: the game receives none of these keys.
  Note: ____________________

## The HUD and the tray

- [ ] **8. The HUD stays on top.** Run a game in borderless-windowed mode (or any full-screen-sized window). The HUD stays above it, and clicking or dragging it does not take focus from the game.
  Note: ____________________

- [ ] **9. The tray icon.** The MiniDJ icon is in the tray (check the hidden icons arrow). Clicking it hides the HUD, clicking again shows it. Its menu has Hide HUD / Show HUD, Keypad keys, Show keybinds and Quit MiniDJ, and each works. Show keybinds shows the key guide window, and the HUD's right-click menu can hide it again. Hiding the HUD does not stop the music. Hold the mouse over the icon: its tooltip says `MiniDJ · PLAYING` while Spotify plays through MiniDJ (or the same word as the HUD at other times).
  Note: ____________________

- [ ] **10. Opacity, size and position.** Right-click the HUD. Try several Opacity choices, Compact view and Large view, and the two corners. The HUD changes each time. In the compact view its last line shows the music status (for example `PLAYING`), and the word fits. Quit and start MiniDJ again from the Start menu: it comes back as you left it.
  Note: ____________________

- [ ] **10a. The new look.** The HUD and the key guide have MiniDJ's own look: a dark graphite panel, an orange-red light by the title while music plays, and LED-style bars. Check that everything is readable at your display scaling, that the numbers show in Windows' Bahnschrift (square-cut figures), and that the key guide's second line (the moves with `*` held) is readable.
  Note: ____________________

- [ ] **11. Two monitors with different scaling (if you have two).** Drag the HUD from one monitor to the other (for example one at 100% and one at 150% scaling). It stays sharp, does not jump or change size oddly, and the text is not cut off. Right-click, Monitor: you can send it to either monitor.
  Note: ____________________

- [ ] **12. The Windows pages the menu opens.** Right-click the HUD and choose "Open Windows volume mixer": the Windows volume mixer page opens. (The microphone privacy page is covered in item 16.)
  Note: ____________________

## Closing and crashing

- [ ] **13. Quit normally.** Choose "Quit MiniDJ" from the HUD or tray menu while Spotify plays. Spotify keeps playing through your speakers within a few seconds.
  Note: ____________________

- [ ] **14. End MiniDJ from Task Manager.** Open Task Manager (Ctrl+Shift+Esc). On the Processes tab, under Apps, right-click MiniDJ and choose End task. If you see `minidj-helper.exe` listed on its own (under Background processes), leave it running: it is MiniDJ's safety program, and it is what gives Spotify its sound back. Spotify carries on through your speakers within a few seconds. Count roughly how many seconds it was silent: ______ s. (The test machine could not show anything faster than about two seconds; real-world silence should be a few seconds at most.)
  Note: ____________________

- [ ] **15. Start MiniDJ again while Spotify plays.** Right after item 14, start MiniDJ from the Start menu. Spotify goes quiet for only a moment while MiniDJ takes it back (on the test machine, about a fifth of a second), then plays through MiniDJ again. How long was the silence? ______ s
  Note: ____________________

- [ ] **16. Windows' microphone switch.** While MiniDJ runs and Spotify plays through it, open Windows settings, Privacy & security, Microphone, and switch off **Let desktop apps access your microphone**. On the test machine MiniDJ noticed within about a second, the HUD showed `MIC BLOCKED`, and the music played through the speakers again within a few seconds. Watch and write down what the HUD says and how long Spotify was silent, as a real PC may differ. Right-click the HUD: if it says `MIC BLOCKED`, "Allow microphone access…" opens that same page. Switch the setting back on: on the test machine MiniDJ took the music back within a few seconds. Check that it does so here too, and that the HUD then says `PLAYING`.
  What the HUD said: ____________  Seconds of silence: ______ s
  Note: ____________________

- [ ] **17. If you can: freeze MiniDJ.** Open Resource Monitor (search for it in the Start menu), find the MiniDJ.exe entries on the CPU tab, right-click each and choose Suspend Process. Within about five seconds Spotify should play through your speakers. Then Resume Process on each (or end MiniDJ and start it again). This checks that a frozen MiniDJ, not only a closed one, gives the sound back.
  Note: ____________________

- [ ] **18. The "Restore normal sound" shortcut.** With MiniDJ running and Spotify playing through it, open the Start menu and run **Restore normal sound (MiniDJ)**. A box that says "Normal sound restored." appears in front, and Spotify plays through your speakers. Then watch for a minute: does MiniDJ take Spotify back by itself, and what does the HUD say? (It should say `NO INPUT`, and MiniDJ should take Spotify back about 35 seconds later, after a short silence.) If it does not, quit MiniDJ and start it again.
  Note: ____________________

- [ ] **19. Sleep and wake.** With MiniDJ running and Spotify playing through it, put the PC to sleep (Start, Power, Sleep). Just before the PC sleeps, Spotify moves to your speakers. Wake the PC: the HUD says `STARTING` for a few seconds, then MiniDJ takes Spotify back and the HUD says `PLAYING`. Spotify should never be silent for more than a few seconds. If you use Bluetooth or USB headphones, try it once with them as well. If your PC offers Hibernate, try that too: after you switch the PC on and sign in, MiniDJ should take Spotify back in the same way. How many seconds after the wake did the HUD say `PLAYING`? ______ s
  If something went differently, send the log file: it says when Windows told MiniDJ it was going to sleep and waking up.
  Note: ____________________

## Restarting

- [ ] **20. Restart without MiniDJ.** Restart the PC and do not start MiniDJ (MiniDJ does not start with Windows). Sign in and start Spotify. Spotify plays normally through your speakers.
  Note: ____________________

- [ ] **21. After a power cut (if you can).** With MiniDJ running and Spotify playing, hold the power button until the PC powers off, or pull the plug. Only do this if you are happy to: save your work in other apps first, because unsaved work will be lost. After signing in, do not start MiniDJ: Spotify plays normally through your speakers.
  Note: ____________________

## A long session

- [ ] **22. An hour of music.** Leave Spotify playing through MiniDJ for an hour, some of it with a game running. Listen for clicks, crackle, short dropouts or the sound going away. The HUD should stay on `PLAYING` throughout. Note any time it was not, and what you were doing.
  Note: ____________________

## While MiniDJ plays

- [ ] **23. Unplug your only speakers or headset (if you can).** This is for a PC whose only sound device is a headset or USB speakers (no other speakers switched on). While Spotify plays through MiniDJ, unplug the headset, or the speakers' USB cable. Within a few seconds the HUD should say `NO SPEAKERS`. Plug it back in: there must be no howl, echo or loud noise, and Spotify plays on it again (press play if Spotify paused). Within about half a minute MiniDJ takes Spotify back, and the HUD says `PLAYING`. (If your PC has other sound devices too, the music should simply move to one of them.)
  What the HUD said: ____________
  Note: ____________________

- [ ] **24. Windows' main microphone switch.** As in item 16, but switch off **Microphone access**, the main switch at the top of the same page (Privacy & security, Microphone), instead of the one for desktop apps. Spotify should play through your speakers again within a few seconds, and the HUD should say `MIC BLOCKED`. Switch it back on: MiniDJ should take the music back within a few seconds, and the HUD should say `PLAYING`. A real PC may differ from what is expected here, so watch and write down what happens.
  What the HUD said: ____________  Seconds of silence: ______ s
  Note: ____________________

- [ ] **25. A menu held open.** While Spotify plays through MiniDJ, right-click the tray icon and leave its menu open for ten seconds without choosing anything. Then do the same with the HUD's right-click menu. The music should keep playing all the time, through MiniDJ or straight from your speakers, and never go silent for more than a few seconds. Close each menu with Esc: within a minute at most the HUD says `PLAYING`. Write down whether the sound changed while a menu was open.
  Note: ____________________

- [ ] **26. Spotify's own output device (if your Spotify lets you choose one).** In Spotify's own settings, choose your speakers by name as its output device, instead of the default. Play something. Spotify should keep playing through your speakers, never silent, and within about ten seconds the HUD should say `CHECK OUTPUT`. Then set Spotify's output device back to the default, and restart Spotify if it does not move: within a few seconds it plays through MiniDJ again, and the HUD says `PLAYING`.
  Note: ____________________

- [ ] **27. Install over a running MiniDJ (with a newer preview, or with the same installer again).** While Spotify plays through MiniDJ, run Setup (after Windows' "Windows protected your PC", choose More info, then Run anyway). Within a few seconds Spotify plays through your speakers: Setup asks MiniDJ to quit first. When Setup ends, MiniDJ starts again, takes Spotify back, and the HUD says `PLAYING`. If Setup says that MiniDJ is still running and offers to close it, write that down. How long was Spotify silent after you chose Run anyway? ______ s
  Note: ____________________

## Uninstalling

- [ ] **28. Uninstall.** Open Windows Settings, Apps, and uninstall MiniDJ. Messages appear in front. If MiniDJ installed VB-CABLE, you are asked whether to remove it as well (the default is No). If VB-CABLE was already there and you let MiniDJ use it, a message tells you it stays installed and is switched off, and how to switch it on again. Afterwards your default speakers and microphone are still as before (unless VB-CABLE was one of them, as in item 2), and Spotify plays normally.
  Note: ____________________

- [ ] **29. Uninstall after an existing cable (if you did item 2).** Do the same uninstall for a PC that had VB-CABLE before MiniDJ. Spotify plays normally, and the message about how to switch VB-CABLE back on is clear.
  Note: ____________________

## Please report what differs

If anything did not match what an item says, tell whoever gave you this preview. Say which item, what you saw, and what the HUD showed (its status word, and the keypad badge) at the time, and roughly what you did just before. A photo of the HUD or of a message box helps. Anything that was just odd or hard to understand is worth reporting too. Send MiniDJ's log file with your checklist (the README says where it is).

---

# Hand-over notes

## Differences from the Corner HUD you used before

- The bass drop and boost now has a key (`*` then `+`); normalize still has none. `/` is Reset all, and holding `*` gives the big moves.
- The look is MiniDJ's own (graphite, an orange-red light and LED-style bars), not the Corner HUD's navy.
- The large HUD keeps the footer: the input's name on the left, and "DRAG • RIGHT-CLICK SETTINGS" on the right.
- Right-click on the HUD opens a menu (keypad switch, macro keys, size, corner, monitor, opacity, send apps through MiniDJ, open the Windows volume mixer, key guide, hide to tray, Quit), not a settings window. The key guide opens beside the HUD at first. There is no settings window in the preview. Which apps go through MiniDJ (Spotify only) is not something you can change from the HUD yet.
- The tray menu has Hide HUD / Show HUD, Keypad keys, Show keybinds and Quit. There is no mode switch, Go Live or settings entry, because there is only Music mode.
- If you ran the Corner HUD at the same time, both would grab the keypad. Do not arm both at once.

## What was proven, and what only your PC can show

On GitHub's Windows machine, automated runs showed the following:

- The helper could switch a real VB-CABLE on and off, and move an app's sound onto it and back.
- Setup installed, upgraded and uninstalled MiniDJ in the three situations tested: no VB-CABLE before; VB-CABLE already there and a yes to using it; and VB-CABLE already there with no yes, where MiniDJ never touched it.
- The installed MiniDJ played a routed test tone through itself, muted and unmuted it, and quit normally.
- When MiniDJ was killed outright, the cable was off within about half a second and the sound was back on the other speakers within about two and a half seconds.
- With the keypad armed, its keys were kept from Notepad in front. With Num Lock on, they were passed through.
- Holding `*` and pressing a key reached MiniDJ as a big move, and neither key reached the program in front; `/` reset everything.
- MiniDJ coped with Windows' microphone switch being turned off and on.
- Setup and the uninstaller, run while MiniDJ played, put the sound back on the speakers within about one and a half seconds.
- A VB-CABLE that Windows remembered as the default playback device was moved off again.
- After MiniDJ was killed, a new MiniDJ cleared the routes Windows remembered before it switched the cable on, and took the tone back after a silence of about a fifth of a second.
- With Windows' sleep and wake signals sent to it, MiniDJ gave the tone back to the speakers within about two seconds and took it back through MiniDJ about three seconds after the wake.
- Setup with its cable switch-off made to hang on purpose still finished, in under a minute.

Those runs used a test tone, a virtual sound device and keys sent by a program, on Windows Server, with the app in its test mode. Only your PC can show how MiniDJ behaves on Windows 10 or 11 at home: Spotify itself and your own speakers or headphones, a real keyboard (including Shift, Ctrl or Alt with the keypad, and two keypad keys at once), and a game in front. It can also show the questions and messages of an ordinary install and uninstall, including Windows' permission prompt, and MiniDJ started from the Start menu. A frozen MiniDJ, real sleep and hibernation, long sessions and anything faster than the two-second recordings could show are also yours to check. That is what this checklist is for. The full record is in `docs/windows-proofs.md`.

## Known limits of the preview

- The installer is not signed, so Windows shows "Windows protected your PC".
- There are no updates: install the next preview over this one. Installing this preview over the first one runs the first one's uninstaller, which still waits without a time limit for the cable to switch off; from this preview on, every step of Setup and the uninstaller has a limit.
- Only keypad Music mode is in: no link (streaming), loops, effects or decks, and no settings window.
- MiniDJ does not start with Windows; start it from the Start menu.
- Spotify is the only app sent through MiniDJ.
- Setup and the uninstaller ask their questions (existing cable, removing the driver) only in an ordinary install; a silent install leaves an existing cable alone.
