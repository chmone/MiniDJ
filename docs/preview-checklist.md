# MiniDJ preview checklist

Things to try on your own Windows PC. Each item says what to do and what should happen. Tick it when it does, and write a note when it does not (or when something surprised you). Items marked "if you can" need something you may not have.

Before you start: write down which Windows version you have (10 or 11), and which speakers or headphones are your default in Windows sound settings, and which microphone. You will compare them later.

Windows version: ______  Default speakers: ______  Default microphone: ______

## Installing

- [ ] **1. Install.** Run the installer (see the README). Windows says "Windows protected your PC": choose More info, then Run anyway. If VB-CABLE was not on your PC, a message says Windows will ask for permission, and then Windows asks: say yes. Both windows should appear in front of everything else, with readable text. When Setup ends, MiniDJ starts and the HUD appears at the bottom right. Then open Windows sound settings: your default speakers and microphone are the same as you wrote down.
  Note: ____________________

- [ ] **2. Setup when VB-CABLE was already installed (if you have it, or on a second PC).** Setup asks "Let MiniDJ use VB-CABLE?". The default button is No. Try No first: MiniDJ should install, the HUD should say `NOT SET UP`, and Spotify should keep playing normally through your speakers. Right-click the HUD: "Set up the audio cable…" explains that you should run Setup again. Run Setup again and answer Yes: the HUD should now work as in item 3. Your default speakers and microphone should still be unchanged.
  Note: ____________________

## First play

- [ ] **3. Start Spotify and play.** After a brief pause the music continues, now through MiniDJ. The HUD meter moves, and (in the large view) it shows SPOTIFY and PLAYING.
  Note: ____________________

- [ ] **4. Real Spotify, real music.** The preview's automated tests used a test tone, not Spotify. Play a few different tracks, pause and resume, skip tracks, and change Spotify's own volume. The sound should carry on without gaps or crackle. While Spotify is paused the HUD should say `NO SOUND`; when you resume, `PLAYING`.
  Note: ____________________

## The keys

- [ ] **5. Mix with the keypad.** Turn Num Lock off; the HUD badge says `KEYPAD ARMED`. `8` and `9` move HIGH, `5` and `6` MID, `2` and `3` LOW, `0` and `.` the filter, `1` and `4` the volume, `7` mutes, `+` is the clutch, `-` resets the bass, and `Enter` turns the filter on and off. A tap is a quick, smooth step. Holding turns the control slowly and it stays where it stopped. You hear each change, and the HUD numbers follow. There should be no clicks when you change anything.
  Note: ____________________

- [ ] **6. Keys with a game or another app in front.** Put a game or any other app in front. The keypad keys still work, and the game or app does not receive them. Turn Num Lock on: the keypad types numbers normally and the HUD badge says `NUM LOCK ON`.
  Note: ____________________

- [ ] **7. Shift with the keypad.** Open Notepad (or any text editor) with some text in it, and use a real keyboard. With Num Lock **on**, hold Shift and press keypad `8`: the cursor moves up, MiniDJ does not react, and the HUD badge still says `NUM LOCK ON`. With Num Lock **off**, hold Shift and press keypad `8`: text is selected, MiniDJ does not react, and the next plain keypad `8` still moves MiniDJ's HIGH.
  Note: ____________________

## The HUD and the tray

- [ ] **8. The HUD stays on top.** Run a game in borderless-windowed mode (or any full-screen-sized window). The HUD stays above it, and clicking or dragging it does not take focus from the game.
  Note: ____________________

- [ ] **9. The tray icon.** The MiniDJ icon is in the tray (check the hidden icons arrow). Clicking it hides the HUD, clicking again shows it. Its menu has Hide HUD / Show HUD, Keypad keys, Show keybinds and Quit MiniDJ, and each works. Hiding the HUD does not stop the music.
  Note: ____________________

- [ ] **10. Opacity, size and position.** Right-click the HUD. Try several Opacity choices, Compact view and Large view, and the two corners. The HUD changes each time. Quit and start MiniDJ again from the Start menu: it comes back as you left it.
  Note: ____________________

- [ ] **11. Two monitors with different scaling (if you have two).** Drag the HUD from one monitor to the other (for example one at 100% and one at 150% scaling). It stays sharp, does not jump or change size oddly, and the text is not cut off. Right-click, Monitor: you can send it to either monitor.
  Note: ____________________

- [ ] **12. The Windows pages the menu opens.** Right-click the HUD and choose "Open Windows volume mixer": the Windows volume mixer page opens. (The microphone privacy page is covered in item 16.)
  Note: ____________________

## Closing and crashing

- [ ] **13. Quit normally.** Choose "Quit MiniDJ" from the HUD or tray menu while Spotify plays. Spotify keeps playing through your speakers within a few seconds.
  Note: ____________________

- [ ] **14. End MiniDJ from Task Manager.** Open Task Manager and end MiniDJ (end every MiniDJ entry). Spotify carries on through your speakers within a few seconds. Count roughly how many seconds it was silent: ______ s. (The test machine could not show anything faster than about two seconds; real-world silence should be a few seconds at most.)
  Note: ____________________

- [ ] **15. Start MiniDJ again while Spotify plays.** Right after item 14, start MiniDJ from the Start menu. Spotify goes quiet for about a second while MiniDJ takes it back, then plays through MiniDJ again. How long was the silence? ______ s
  Note: ____________________

- [ ] **16. Windows' microphone switch.** While MiniDJ runs and Spotify plays through it, open Windows settings, Privacy & security, Microphone, and switch off **Let desktop apps access your microphone**. The HUD shows `MIC BLOCKED`, and Spotify plays through your speakers within a few seconds. Right-click the HUD: "Allow microphone access…" opens that same page. Switch it back on: MiniDJ takes Spotify back within about ten seconds and the HUD says `PLAYING`.
  Note: ____________________

- [ ] **17. If you can: freeze MiniDJ.** Open Resource Monitor (search for it in the Start menu), find the MiniDJ.exe entries on the CPU tab, right-click each and choose Suspend Process. Within about five seconds Spotify should play through your speakers. Then Resume Process on each (or end MiniDJ and start it again). This checks that a frozen MiniDJ, not only a closed one, gives the sound back.
  Note: ____________________

- [ ] **18. The "Restore normal sound" shortcut.** With MiniDJ running and Spotify playing through it, open the Start menu and run **Restore normal sound (MiniDJ)**. A message says the cable was switched off, it appears in front, and Spotify plays through your speakers. Start MiniDJ again to carry on.
  Note: ____________________

- [ ] **19. Sleep and wake.** With MiniDJ running and Spotify playing, put the PC to sleep and wake it. Spotify plays, either directly or through MiniDJ, and it comes back through MiniDJ within a few seconds with the HUD saying `PLAYING`.
  Note: ____________________

## Restarting

- [ ] **20. Restart without MiniDJ.** Restart the PC and do not start MiniDJ (MiniDJ does not start with Windows). Sign in and start Spotify. Spotify plays normally through your speakers.
  Note: ____________________

- [ ] **21. After a power cut (if you can).** With MiniDJ running and Spotify playing, press and hold the power button, or pull the plug (only if you are happy to do that; a forced restart is a fair stand-in). After signing in, do not start MiniDJ: Spotify plays normally through your speakers.
  Note: ____________________

## A long session

- [ ] **22. An hour of music.** Leave Spotify playing through MiniDJ for an hour, some of it with a game running. Listen for clicks, crackle, short dropouts or the sound going away. The HUD should stay on `PLAYING` throughout. Note any time it was not, and what you were doing.
  Note: ____________________

## Uninstalling

- [ ] **23. Uninstall.** Open Windows Settings, Apps, and uninstall MiniDJ. Messages appear in front. If MiniDJ installed VB-CABLE, you are asked whether to remove it as well (the default is No). If VB-CABLE was already there and you let MiniDJ use it, a message tells you it stays installed and is switched off, and how to switch it on again. Afterwards your default speakers and microphone are still as before, and Spotify plays normally.
  Note: ____________________

- [ ] **24. Uninstall after an existing cable (if you did item 2).** Do the same uninstall for a PC that had VB-CABLE before MiniDJ. Spotify plays normally, and the message about how to switch VB-CABLE back on is clear.
  Note: ____________________

## Please report what differs

If anything did not match what an item says, tell whoever gave you this preview. Say which item, what you saw, and what the HUD showed (its status word, and the keypad badge) at the time, and roughly what you did just before. A photo of the HUD or of a message box helps. Anything that was just odd or hard to understand is worth reporting too.

---

# Hand-over notes

## Differences from the Corner HUD you used before

- Normalize and Bass reset both reset the bass drop and bass boost toggles, so the next press starts from the same place.
- The large HUD keeps the footer: the input's name on the left, and "DRAG • RIGHT-CLICK SETTINGS" on the right.
- Right-click on the HUD opens a menu (keypad switch, macro keys, size, corner, monitor, opacity, key guide, Quit), not a settings window. There is no settings window in the preview. Which apps go through MiniDJ (Spotify only) is not something you can change from the HUD yet.
- The tray menu has Hide HUD / Show HUD, Keypad keys, Show keybinds and Quit. There is no mode switch, Go Live or settings entry, because there is only Music mode.
- If you ran the Corner HUD at the same time, both would grab the keypad. Do not arm both at once.

## What was proven, and what only your PC can show

On GitHub's Windows machine (Windows Server 2025, not a home PC), automated runs showed that a real VB-CABLE could be switched off and on without administrator rights; that an app's sound could be moved onto the cable and, when the cable was switched off, came back on the speakers in about two to four seconds, within the five-second promise, whether the MiniDJ stand-in was killed, frozen or its whole process tree was killed; that Windows moved a remembered app back onto the cable by itself; and that the installed app and the installer installed, upgraded and uninstalled correctly with no cable beforehand, with a cable and a yes recorded, and with a cable and no yes, without changing the default devices. Those runs used a test tone, injected keys, a stand-in process in MiniDJ's place for the killed and frozen cases, and recordings of two seconds, so they could not show anything faster than about two seconds. Only your PC can show how Spotify itself sounds, how a real keyboard and Windows' own Shift-with-keypad behaviour work, whether MiniDJ itself being ended gives the sound back, and how it holds up over a long session. That is what this checklist is for. The full record is in `docs/windows-proofs.md`.

## Known limits of the preview

- The installer is not signed, so Windows shows "Windows protected your PC".
- There are no updates: install the next preview over this one.
- Only keypad Music mode is in: no link (streaming), loops, effects or decks, and no settings window.
- MiniDJ does not start with Windows; start it from the Start menu.
- Spotify is the only app sent through MiniDJ.
- Setup and the uninstaller ask their questions (existing cable, removing the driver) only in an ordinary install; a silent install leaves an existing cable alone.
