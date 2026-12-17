# MiniDJ Build 1 checklist

Things to try on your own Windows PC with Build 1 (version 0.2.0), the installer from the newest Windows proofs run on main that passed (the README says where to find it). Each item says what to do and what should happen. Tick it when it does, and write a note when it does not (or when something surprised you). Items marked "if you can" need something you may not have. The Go Live items need a friend who can listen (or a phone or second computer of your own, on another network). The update items need the owner to publish an update first: do them when that has happened.

Before you start: write down which Windows version you have (10 or 11), and which speakers or headphones are your default in Windows sound settings, and which microphone. You will compare them later. Also write down whether your keyboard has a numeric keypad, and whether it has macro keys (such as G-keys).

Windows version: ______  Default speakers: ______  Default microphone: ______
Numeric keypad (yes or no): ______  Macro keys or G-keys (yes or no): ______

## Installing

- [ ] **1. Install.** Run the installer (see the README). Windows says "Windows protected your PC": choose More info, then Run anyway. If VB-CABLE was not on your PC, a message says Windows will ask for permission, and then Windows asks: say yes. Both windows should appear in front of everything else, with readable text. When Setup ends, MiniDJ starts and the HUD appears at the bottom right, with a second small window beside it, the key guide. Then open Windows sound settings: your default speakers and microphone are the same as you wrote down.
  Note: ____________________

- [ ] **2. Setup when VB-CABLE was already installed (if you have it, or on a second PC).** Setup asks "Let MiniDJ use VB-CABLE?". The default button is No. Try No first: MiniDJ should install, the HUD should say `NOT SET UP`, and Spotify should keep playing normally through your speakers. Right-click the HUD: "Set up the audio cable…" explains that you should run Setup again. Run Setup again and answer Yes (a Yes stays on record until you uninstall MiniDJ): the HUD should now work as in item 3. Your default speakers and microphone should still be unchanged, unless VB-CABLE itself was one of them: then it no longer is (the README explains why).
  Note: ____________________

## First play

- [ ] **3. Start Spotify and play.** After a brief pause the music continues, now through MiniDJ. The HUD meter moves, and (in the large view) it shows SPOTIFY and PLAYING.
  Note: ____________________

- [ ] **4. Real Spotify, real music.** MiniDJ's automated tests use a test tone, not Spotify. Play a few different tracks, pause and resume, skip tracks, and change Spotify's own volume. The sound should carry on without gaps or crackle. While Spotify is paused the HUD should say `NO SOUND`; when you resume, `PLAYING`.
  Note: ____________________

## The keys

- [ ] **5. Mix with the keypad (if your keyboard has a numeric keypad).** Turn Num Lock off; the HUD badge says `KEYPAD ARMED`. `8` and `9` move HIGH, `5` and `6` MID, `2` and `3` LOW, `0` and `.` the filter, `1` and `4` the volume, `7` mutes, `+` is the clutch, `-` resets the bass, and a quick tap of `Enter` (under half a second) turns the filter on and off. Holding `Enter`, or holding it with another key, does not touch the filter. A tap is a quick, smooth step. Holding turns the control steadily, about two seconds from the middle to the top, never speeding up, and it stays where it stopped. You hear each change, and the HUD numbers follow. There should be no clicks when you change anything.
  Note: ____________________

- [ ] **6. Keys with a game or another app in front (keypad needed).** Put a game or any other app in front. The keypad keys still work, and the game or app does not receive them. In a game, also hold Shift to run or Ctrl to crouch while you press keypad keys: they still work for MiniDJ, and you keep running or crouching. Turn Num Lock on: the keypad types numbers normally and the HUD badge says `NUM LOCK ON`.
  Note: ____________________

- [ ] **7. Shift, Ctrl and Alt with the keypad (keypad needed).** Open Notepad (or any text editor) with a few lines of text in it, click at the end of the last line, and use a real keyboard. With Num Lock **off**, hold Shift and press keypad `8`: MiniDJ's HIGH goes down a step, and nothing is selected in Notepad. Do the same holding Ctrl, then Alt, then Ctrl and Shift together: each time HIGH goes down a step and the cursor in Notepad stays where it is. (After Alt, Notepad's menu may light up when you let go of Alt; press Esc.) Hold the Windows key and press keypad `9`: MiniDJ does not react, and the Start menu does not open when you let go (Notepad may move its cursor). Click at the end of the last line again. With Num Lock **on**, hold Shift and press keypad `8`: the cursor moves up, MiniDJ does not react, and the HUD badge still says `NUM LOCK ON`.
  Note: ____________________

- [ ] **8. Reset all (keypad needed).** Move the EQ, the filter and the volume around, mute with `7`, put the clutch down with `+` and turn the filter off with `Enter`. Press `/`: everything comes home in one press (EQ flat, filter centred and on, volume +0.0 dB, not muted, clutch up), smoothly, with no click.
  Note: ____________________

- [ ] **9. Big moves (keypad needed).** Hold `*` and press `9`: the highs jump 6 dB in one smooth move; `*` with `8`, `6`, `5`, `3`, `2` does the same for the other bands, `*` with `4` and `1` for the volume, `*` with `.` and `0` moves the filter 4 steps. Holding the key does not repeat. `*` pressed and released on its own does nothing.
  Note: ____________________

- [ ] **10. EQ kill and centre (keypad needed).** `*` with `7` takes all three bands right down; `*` with `7` again brings them back as they were. `*` with `-` sets the bands to zero, `*` with `+` drops the bass (and raises it on the next press), and `*` with `Enter` centres the filter. Listen on a bass-heavy track: there should be no tick when the bass goes down or comes back.
  Note: ____________________

- [ ] **11. Big moves with a game in front (keypad needed).** As item 6, with a game in front: neither `*` nor a key pressed while it is held reaches the game.
  Note: ____________________

- [ ] **12. Two keypad keys at once (keypad needed).** Hold keypad `9` and keypad `3` together for about a second: HIGH and LOW both go up, steadily and together, and both stop when you let go. Press `/` to bring everything back to the middle. Hold `9`, and while you hold it, tap `3` once: LOW moves one step, and HIGH keeps going up until you let go of `9`. Hold `*`, then press `9` and `3` together: both jump 6 dB. Try it with a game in front too: the game receives none of these keys.
  Note: ____________________

## The HUD and the tray

- [ ] **13. The HUD stays on top.** Run a game in borderless-windowed mode (or any full-screen-sized window). The HUD stays above it, and clicking or dragging it does not take focus from the game.
  Note: ____________________

- [ ] **14. The tray icon.** The MiniDJ icon is in the tray (check the hidden icons arrow). Clicking it hides the HUD, clicking again shows it. Its menu has Hide HUD / Show HUD, Settings…, Go Live, Go Live panel…, Start recording, Open the recordings folder, Keypad keys, Show keybinds, the update item (Check for updates, or No update available · check again) and Quit MiniDJ. Hide HUD / Show HUD, Keypad keys, Show keybinds and Quit MiniDJ each work (the others have items of their own below). Show keybinds shows the key guide window, and the HUD's right-click menu can hide it again. Hiding the HUD does not stop the music. Hold the mouse over the icon: its tooltip says `MiniDJ · PLAYING` while Spotify plays through MiniDJ (or the same word as the HUD at other times).
  Note: ____________________

- [ ] **15. Opacity, size and position.** Right-click the HUD. Try several Opacity choices, Compact view and Large view, and the two corners. The HUD changes each time. In the compact view its last line shows the music status (for example `PLAYING`), and the word fits. Quit and start MiniDJ again from the Start menu: it comes back as you left it.
  Note: ____________________

- [ ] **16. The new look.** The HUD and the key guide have MiniDJ's own look: a dark graphite panel, an orange-red light by the title while music plays, and LED-style bars. In the large view the footer shows `○ REC` at its left. Check that everything is readable at your display scaling, that the numbers show in Windows' Bahnschrift (square-cut figures), and that the key guide's second line (the moves with `*` held) is readable.
  Note: ____________________

- [ ] **17. Two monitors with different scaling (if you have two).** Drag the HUD from one monitor to the other (for example one at 100% and one at 150% scaling). It stays sharp, does not jump or change size oddly, and the text is not cut off. Right-click, Monitor: you can send it to either monitor.
  Note: ____________________

- [ ] **18. The Windows pages the menu opens.** Right-click the HUD and choose "Open Windows volume mixer": the Windows volume mixer page opens. (The microphone privacy page is covered in item 57.)
  Note: ____________________

## Loops and effects (keypad needed)

These keys sit on the Enter layer: hold keypad Enter, then press the key. The README explains each one.

- [ ] **19. The tempo on the HUD.** Play songs of several kinds: house or techno, hip-hop, pop, rock, drum and bass, a slow ballad, and a waltz if you have one. A few seconds into each, the large HUD shows a tempo on the SPOTIFY line, such as `124 BPM`. It should be the song's tempo, or half or double it, or no tempo at all; never another tempo. Some songs are expected to show none (some breakbeats, songs whose drums push against the beat, music in three), and very fast songs (about 170 BPM and up) may show half. Write down every song that showed a tempo that was not the song's, nor half or double it, and the songs that showed none.
  Songs and the tempo shown: ____________________
  Note: ____________________

- [ ] **20. Loops land on the beat.** On songs of several kinds, hold Enter and press `4`: the last four beats repeat, starting and ending on the beat, with no click where the loop starts again, and `LOOP 4` turns vermilion on the HUD. While it loops, press Enter and `5`, then Enter and `6`: the loop halves and doubles, staying on the beat. Press Enter and `4` again: the loop plays to the end of its round, then the music jumps to where the song is now, on the beat (that is "Rejoin Spotify", the default). On a song that shows no tempo, the loop is 2 seconds long and starts where you pressed.
  Note: ____________________

- [ ] **21. Carry on from the loop, and catching up.** Right-click the HUD, When a loop ends, Carry on from the loop. Start a loop and end it: the music plays on from the loop's end, and the HUD shows how far behind the song it is, in amber (for example `-4.0 s`). Press Enter and `-`: MiniDJ catches up to the song at once, without a click. Do it again and let the song play to its end: MiniDJ catches up by itself in the gap before the next song. (If Spotify's Crossfade setting is on there may be no gap; write that down.) Set When a loop ends back to Rejoin Spotify.
  Note: ____________________

- [ ] **22. Rolls.** Hold Enter and hold `1`: the last beat stutters for as long as you hold it; let go and the music is where the song is now, on the beat. Try `2` and `3` (half and quarter beat), and while holding one roll key press another: it switches at once.
  Note: ____________________

- [ ] **23. The brake.** Press Enter and `.`: the music slows to a stop over about a beat, like a turntable switched off. Press Enter and `.` again: it comes back on the beat, where the song is now. Brake again, and this time press `/` (Reset all) while it is stopped: the music comes back.
  Note: ____________________

- [ ] **24. Sweeps, echo, reverb and the bass kill.** On a few songs, hold Enter with `7` (the low-pass sweep), `9` (the high-pass sweep), `8` (echo), `0` (reverb) and `+` (bass kill), each for a few seconds. Each should sound right and in time, and come in and go out without a click; the sweeps go back smoothly, and echo and reverb ring out when you let go. Then let an echo ring and mute with `7` at once: the tail rings on and dies away by itself, and the meter shows it. Does that feel right?
  Note: ____________________

- [ ] **25. The extra effects.** Hold Enter and hold `*`: the flanger plays, and `FLANGER` turns vermilion on the HUD. Press Enter and `/` to choose the next: `PHASER`, `GATE`, `CRUSH`, then `FLANGER` again; the HUD names the chosen one in grey. Try each: the flanger's jet sweep, the phaser's swirl, the gate chopping the music on the beat, the crush's grit. While you hold Enter and `*`, press `/`: the effect switches at once, with no click. Quit MiniDJ and start it again: the chosen effect is `FLANGER` again.
  Note: ____________________

- [ ] **26. Effects that stay on after a double press.** Right-click the HUD and tick "Hold effects stay on after a double press". Press Enter and `8` twice quickly: the echo stays on after you let go; press Enter and `8` once more: it stops and rings out. The same works for reverb, both sweeps, the bass kill and the extra effect, while a roll still ends when you let go. Leave an effect on this way and press `/`: it switches off and rings out (a running loop keeps running). Leave one on and turn Num Lock on: it switches off too. Untick the menu item when you are done.
  Note: ____________________

- [ ] **27. Enter's tap.** A quick tap of Enter on its own still turns the filter on and off (the FILT row dims and brightens). Hold Enter for a second and let go, or use it with another key: the filter does not change.
  Note: ____________________

- [ ] **28. The Enter layer with a game in front.** Put a game in front and use loops and effects for a while: the game receives none of these keys (neither Enter nor the number keys).
  Note: ____________________

- [ ] **29. The key guide and the HUD's effects line.** The key guide's third line (vermilion, under each key's grey line) is readable at your display scaling, and nothing in the guide is cut off. Its foot reads "Grey line: hold * · Vermilion line: hold Enter". Switch to the compact view and start a loop and an effect: the last line adds them (for example `PLAYING · LOOP 4  ECHO`).
  Note: ____________________

## Look-ahead

Look-ahead plays the song a few bars late and shows the coming bars on a strip. Use real songs. The README explains it.

- [ ] **29a. Switching on in the middle of a song.** Play a song with a clear beat. Right-click the HUD and tick "Look-ahead". The HUD grows upward and a strip appears. The last bars play once more, and the repeat lands on the beat, with no click. Then the song goes on, a few bars late. Do the same on a song with no tempo shown: it should repeat at once, with no click.
  Note: ____________________

- [ ] **29b. Seeing a drop before you hear it.** Switch look-ahead on, on a song with a drop. Watch the strip: you should see the drop come in from the right before you hear it. Hold Enter with `7` (the low-pass sweep) so that the sweep ends as the drop is heard. Can you time it? Write down how well it worked.
  Note: ____________________

- [ ] **29c. A loop with look-ahead on.** Switch it on, then hold Enter and press `4`. The strip dims while the loop plays and keeps showing what comes after it. (After a "carry on" loop it holds still at the loop's end instead.) End the loop: the music goes on at the look-ahead point, with no jump and no click, and the strip moves again.
  Note: ____________________

- [ ] **29d. Switching off.** Switch look-ahead off. The strip goes away and the HUD goes back down. The music does not jump at once. It catches up in the next quiet moment, such as the gap between two songs, with no click. (If Spotify's Crossfade setting is on there may be no gap; write that down.)
  Note: ____________________

- [ ] **29e. The Catch up key.** Switch it on, wait for the repeat, then press Enter and `-`. The music jumps to where the song is now, with no click, and look-ahead is off. Pause Spotify while it is on: the music goes on for the length you chose before it stops. Does the README say so clearly?
  Note: ____________________

- [ ] **29f. 1, 2 and 4 bars.** In the settings window, under Loops and effects, choose 1 bar, then 2, then 4. Each time, switch look-ahead on. The music is that many bars late: about 2, 4 and 8 seconds at 120 BPM. A new length changes nothing while look-ahead is already on.
  Note: ____________________

- [ ] **29g. The strip over a game.** Put a game in front. At your usual HUD opacity, can you read the strip: bass, mids, highs, the white line, the bar lines? Write down anything you cannot read.
  Note: ____________________

- [ ] **29h. Go Live with look-ahead on.** Start Go Live, then switch look-ahead on. Your friends hear what you hear, late, and the sound has no hole or click. Switch it off: they hear the catch-up the same way you do.
  Note: ____________________

- [ ] **29i. Growing and shrinking.** Switch look-ahead on and off in the large and the compact view, with the HUD in the bottom right and the bottom left. The HUD grows upward and goes back down, and its bottom edge does not move. Drag it somewhere else while it is on, switch it off and on again: it does not jump. Drag it to the top of the screen and switch look-ahead on and off: it comes back to where you left it.
  Note: ____________________

- [ ] **29j. It starts off.** Switch it on and quit MiniDJ. Start it again: look-ahead is off, and the menu shows it off.
  Note: ____________________

- [ ] **29k. The brake and the gate on the next song.** Switch look-ahead on, and leave it on into the next song, one with another tempo. Press the brake (Enter and `.`), then press it again: the music comes back on a beat of what you hear. Then choose the Gate (Enter and `/`) and hold Enter and `*`: its chops keep to the beat you hear.
  Note: ____________________

## The settings window

- [ ] **30. Open the settings window.** Choose Settings… in the tray menu: a window titled "MiniDJ settings" opens, in MiniDJ's look, with its sections down the left (Keys, Feel, Sound, Apps, Recording, Loops and effects, Go Live, General, About). Close it, then open it from the top of the HUD's right-click menu. Everything should be readable at your display scaling, you can make the window bigger and smaller, and the music never stops.
  Note: ____________________

- [ ] **31. Change a key.** In Keys, click keypad `9` and choose another action under Press, for example "Clutch toggle": press `9`, and it works at once; the key guide shows the new label. Give the same action to a second key: both get an amber dot, and the list says "Also on …". Then choose Restore the default keys, and Restore: `9` raises HIGH again.
  Note: ____________________

- [ ] **32. Change a step size.** In Feel, move EQ step to 3 dB: one tap of `9` now raises HIGH by 3 dB, and the key guide reads "Highs +3 dB". Try Big EQ move and Hold from the centre to an end as well, and feel the difference. Restore the default feel puts everything back.
  Note: ____________________

- [ ] **33. Your headphones under Play on (if you have two sound devices).** Keep your speakers as the Windows default for this item. In Sound, choose your headphones under Play on: MiniDJ, and Spotify through it, now plays on them. Unplug them: the music keeps playing, now on the Windows default, and the settings window shows them as "(not connected)". Plug them back in: MiniDJ goes back to them by itself. Then quit MiniDJ while Spotify plays: Spotify plays on the Windows default device, not on the headphones. Set Play on back as you like it.
  How long was the music silent when you unplugged them? ______ s
  Note: ____________________

- [ ] **33a. Bluetooth headphones under Play on (if you have them).** With Spotify playing through MiniDJ, choose your Bluetooth headphones under Play on. Switch the headphones off, wait ten seconds and switch them on again: once they have reconnected, the music comes back on them by itself. Then put the PC to sleep and wake it, with the headphones on: once they have reconnected, the music plays on them again, and Play on still shows them chosen, not "(not connected)" or "(not working)". Write down if the music ever stays on the Windows default afterwards.
  Back on the headphones after reconnecting? ______ After the wake? ______
  Note: ____________________

- [ ] **33b. A sound device that stops working while it is still listed (if you can).** Choose your headphones or a USB sound device under Play on. Then make it stop working without unplugging it: for example, start a program that takes the device for itself (some music players can, with a setting called exclusive mode or WASAPI exclusive). Within a few seconds the music plays on the Windows default, and Sound shows the device as "(not working)", with a note that MiniDJ tries it again when a sound device is plugged in or out. Close that program, then plug any sound device in or out (or choose another device under Play on and then this one again): MiniDJ plays on it again. Write down what happened if it differs.
  How long was the music silent when it stopped working? ______ s
  Note: ____________________

- [ ] **34. Another input (if you have one, such as a line input or a microphone).** In Sound, choose it under Music comes from: Spotify plays straight to your speakers, not through MiniDJ, and MiniDJ plays what comes from that input. (With a microphone, wear headphones, or the speakers may howl.) Choose "VB-CABLE (CABLE Output)" again: within a few seconds Spotify plays through MiniDJ again.
  Note: ____________________

- [ ] **35. Other apps through MiniDJ.** With the settings window on Apps, play a video in your browser: the browser shows in the list as Playing. Tick it: its sound now goes through MiniDJ (the keypad's EQ changes it). Untick it: it plays straight to your speakers again. MiniDJ itself is never in the list.
  Note: ____________________

- [ ] **36. Macro keys (if your keyboard has macro keys or G-keys).** In your keyboard's own software (iCUE, for example), set some macro keys to send Ctrl with keypad keys, Ctrl+Home, and F13 to F18. In MiniDJ's Keys section, switch on "Ctrl + keypad, Ctrl+Home and F13 to F24", and give Ctrl+Home and F13 to F18 actions. With a game in front, with Num Lock on and with it off: each macro key does its action, and the game does not receive it. Switch macro keys off (also in the HUD's menu: "Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24"): Ctrl+Home and the F keys reach the game again, and MiniDJ ignores them. Write down which keys your macros send.
  Keys my macros send: ____________________
  Note: ____________________

- [ ] **37. Letter keys (on a keyboard without a numpad, such as a laptop's, or on any keyboard).** In Keys, switch on Keyboard without a numpad, then press Ctrl+Alt+F12: the HUD badge says `LETTER KEYS ARMED`. Open Notepad: Ctrl+Alt+Q raises HIGH and types nothing, Ctrl+Alt+V puts the clutch down, and Ctrl+Alt with T held, then X, starts a loop. Press Ctrl+Alt+F12 again: the badge changes back, and Ctrl+Alt+Q reaches Notepad again (on some keyboards it types a character). Quit and start MiniDJ: the letter keys start switched off.
  Note: ____________________

- [ ] **38. Coming from the Corner HUD (if the Corner HUD is on your PC).** In General, choose Copy from the Corner HUD…, then Copy. A message lists what was copied and what was not. Check that your keys, your macro keys, the compact or large view, the corner and the opacity match your Corner HUD, and that the list of what was not copied is right. Then start the Corner HUD, and start MiniDJ again within a minute: a message says "The Corner HUD is running." (if MiniDJ has not said so before; it says it only once ever). Do not have both armed at once.
  Note: ____________________

## Recording

- [ ] **39. Record a set.** Click `○ REC` in the HUD's footer: it turns into `● REC` with a running time, and the tray tooltip shows `REC` too. Mix for at least an hour, with loops, effects and a few mutes. Stop with the REC mark. Choose Open the recordings folder in the tray: the file is named by the date and time, about 660 MB per hour. Play it in a music player: no clicks, no gaps, the right length, and it sounds like what you heard (mutes are silent). Also start and stop a short recording from the HUD's menu and from the settings window's Recording section, which shows the last recording's name and length.
  Length of the set: ______  File size: ______
  Note: ____________________

- [ ] **40. End MiniDJ while recording (if you can).** Start a recording, wait a minute, then end MiniDJ in Task Manager. Spotify plays through your speakers within five seconds. Start MiniDJ again and play the file: it plays all of the recording except, at most, about the last ten seconds.
  Note: ____________________

- [ ] **41. A full or unplugged disk (if you can spare a disk, never the one Windows is on).** Move your Music folder to that disk (in File Explorer, right-click Music, Properties, Location), start a recording, and fill the disk with other files (or, if it is a USB disk, unplug it while it records). The music keeps playing, and one message says "Recording stopped." with the reason and the file name; after a full disk, the file plays up to that moment. Put the Music folder back afterwards.
  Note: ____________________

## Go Live

- [ ] **42. Go Live.** While Spotify plays through MiniDJ, choose Go Live in the tray menu. The Go Live panel opens. Within about ten seconds it shows a link that starts with `https://` and ends in `trycloudflare.com`, the link is on the clipboard (paste it into Notepad to check), and the HUD shows `LIVE 0`. Your own sound does not change at any moment.
  Seconds until the link was there: ______ s
  Note: ____________________

- [ ] **43. A friend on a computer.** Send the link to a friend on another network. If their browser says the page cannot be reached, they wait a minute and reload: a brand-new link can take that long to reach everyone. They press PLAY: within a few seconds they hear your mix, a few seconds behind you; the HUD says `LIVE 1` and their page says "1 listening". They switch to another tab and play a game or watch a video for ten minutes: your mix keeps playing for them. Mute with `7`: they hear silence a few seconds later. When they close the page, `LIVE 1` goes back to `LIVE 0` within about ten seconds.
  Did the link need a reload, and about how long after you sent it did it open? ______
  Note: ____________________

- [ ] **44. A friend on an iPhone.** In Safari they press PLAY, then lock the phone for ten minutes: they keep hearing your mix (the iPhone plays it with its own player). In another iPhone browser (Chrome, for example), the page says "To keep listening with the screen locked, open this link in Safari."
  Note: ____________________

- [ ] **45. A friend on Android.** In Chrome they press PLAY, then lock the phone for ten minutes. Write down whether the sound kept playing, and if it stopped, after how long. (This has not been proven yet.)
  Kept playing with the phone locked (yes or no, and for how long): ______
  Note: ____________________

- [ ] **46. Mobile data, Wi-Fi, and moving between them.** A friend on a phone listens on mobile data, then on a Wi-Fi. Once, they walk out of the Wi-Fi's reach (or switch the phone's Wi-Fi off) while listening: the page may say Reconnecting…, then plays on by itself.
  Note: ____________________

- [ ] **47. Pause and play.** A friend presses STOP (or pauses from the lock screen), waits a minute and presses PLAY: they come back about three seconds behind the newest part of the stream, hearing what you play now (a few seconds late, as at the start), not where they stopped. Try it once with a friend on an iPhone, in Safari: after they press PLAY again, mute with `7` and ask them to tell you when it goes quiet. It should take about as long as when they first started listening (a few seconds), not a minute. On an iPhone it may take up to about three seconds longer.
  On an iPhone, seconds until it went quiet: ______ s
  Note: ____________________

- [ ] **48. The Wi-Fi link at home.** In the panel, switch on SHARE ON THIS WI-FI. The first time, Windows Firewall asks whether MiniDJ may use the network: allow it on private networks. It asks only once. A WI-FI LINK appears, starting with `http://` and your PC's home address. Open it on a phone on the same Wi-Fi and press PLAY: it plays, and the HUD counts it.
  Note: ____________________

- [ ] **49. Quality and room.** With a friend listening, change QUALITY in the panel from 128 to 320 kbps (each change leaves them a gap of a second or two): the two should sound audibly different. Set ROOM to 1 while one friend listens: a second friend sees "The room is full". Set both back.
  Note: ____________________

- [ ] **50. Pull the network.** While a friend listens, unplug your network cable (or switch off your Wi-Fi) for 30 seconds. Write down what the HUD showed (expected: the LIVE mark turns amber, and the panel says "The link stopped working. Trying to get it back…") and what your friend's page said (expected: Reconnecting…). Plug it back in: within a minute the mark is vermilion again and your friend hears you again on the same link. If instead the panel says "The link has changed. Send your friends the new one.", send them the new link: copying it with COPY turns the mark vermilion. Spotify keeps playing for you all the time.
  What the HUD and the panel said: ____________  What the friend's page said: ____________
  Note: ____________________

- [ ] **51. Stop, Quit, and a crash.** Choose Stop the stream: within about ten seconds your friend's page says "The stream has ended", and the link no longer opens. Go Live again (a new link), send it, and choose Quit MiniDJ: the page says "The stream has ended". Start MiniDJ, Go Live again, send the link, and end MiniDJ in Task Manager: within seconds the link stops working, and Task Manager shows no `cloudflared.exe` left running.
  Note: ____________________

- [ ] **52. A failed Go Live.** Unplug your network and choose Go Live: within about half a minute the HUD shows `NO LINK` in red, and the panel says why (Cloudflare could not make a link, or did not answer). The tray and HUD menus offer Try again and Stop the stream; the panel offers TRY AGAIN, SHARE ON THIS WI-FI INSTEAD and STOP. Choose Stop the stream: `NO LINK` goes. Plug the network back in. If you ever see "Cloudflare is busy making links right now. Try again in a minute.", write it down: waiting a minute and trying again should work.
  Note: ____________________

- [ ] **53. An hour live.** Go Live for an hour with at least one friend listening, while you mix (some of it with a game running). Ask your friend to note any gaps or stutters. Your own sound should never change, and the HUD should show `LIVE` throughout.
  What your friend heard: ____________________
  Note: ____________________

## Closing and crashing

- [ ] **54. Quit normally.** Choose "Quit MiniDJ" from the HUD or tray menu while Spotify plays. Spotify keeps playing through your speakers within a few seconds (five at most).
  Note: ____________________

- [ ] **55. End MiniDJ from Task Manager.** Open Task Manager (Ctrl+Shift+Esc). On the Processes tab, under Apps, right-click MiniDJ and choose End task. If you see `minidj-helper.exe` listed on its own (under Background processes), leave it running: it is MiniDJ's safety program, and it is what gives Spotify its sound back. Spotify carries on through your speakers within a few seconds (five at most). Count roughly how many seconds it was silent: ______ s. (The test machine could not show anything faster than about two seconds; real-world silence should be a few seconds at most.)
  Note: ____________________

- [ ] **56. Start MiniDJ again while Spotify plays.** Right after item 55, start MiniDJ from the Start menu. Spotify goes quiet for only a moment while MiniDJ takes it back (on the test machine, about a fifth of a second), then plays through MiniDJ again. How long was the silence? ______ s
  Note: ____________________

- [ ] **57. Windows' microphone switch.** While MiniDJ runs and Spotify plays through it, open Windows settings, Privacy & security, Microphone, and switch off **Let desktop apps access your microphone**. On the test machine MiniDJ noticed within about a second, the HUD showed `MIC BLOCKED`, and the music played through the speakers again within a few seconds. Watch and write down what the HUD says and how long Spotify was silent, as a real PC may differ. Right-click the HUD: if it says `MIC BLOCKED`, "Allow microphone access…" opens that same page. Switch the setting back on: on the test machine MiniDJ took the music back within a few seconds. Check that it does so here too, and that the HUD then says `PLAYING`.
  What the HUD said: ____________  Seconds of silence: ______ s
  Note: ____________________

- [ ] **58. If you can: freeze MiniDJ.** Open Resource Monitor (search for it in the Start menu). On its CPU tab, tick every MiniDJ.exe, then right-click each one and choose Suspend Process (confirm if Windows asks). Leave `minidj-helper.exe` alone: it is MiniDJ's safety program. Within five seconds Spotify plays through your speakers. Now start a second music app or a video: it plays on your speakers too. Then choose Resume Process on every MiniDJ.exe: within about fifteen seconds MiniDJ takes Spotify back, and the HUD says `PLAYING`. This checks that a frozen MiniDJ, not only a closed one, gives the sound back.
  Note: ____________________

- [ ] **59. The "Restore normal sound" shortcut.** With MiniDJ running and Spotify playing through it, open the Start menu and run **Restore normal sound (MiniDJ)**. A box that says "Normal sound restored." appears in front, and Spotify plays through your speakers. Then watch for a minute: does MiniDJ take Spotify back by itself, and what does the HUD say? (It should say `NO INPUT`, and MiniDJ should take Spotify back about 35 seconds later, after a short silence.) If it does not, quit MiniDJ and start it again.
  Note: ____________________

- [ ] **60. Sleep and wake.** With MiniDJ running and Spotify playing through it, put the PC to sleep (Start, Power, Sleep). Just before the PC sleeps, Spotify moves to your speakers. Wake the PC: the HUD says `STARTING` for a few seconds, then MiniDJ takes Spotify back and the HUD says `PLAYING`. Spotify should never be silent for more than a few seconds. If you use Bluetooth or USB headphones, try it once with them as well. If your PC offers Hibernate, try that too: after you switch the PC on and sign in, MiniDJ should take Spotify back in the same way. How many seconds after the wake did the HUD say `PLAYING`? ______ s
  If something went differently, send the log file: it says when Windows told MiniDJ it was going to sleep and waking up.
  Note: ____________________

## Restarting

- [ ] **61. Restart without MiniDJ.** With Start MiniDJ with Windows off (as it is to start with), restart the PC and do not start MiniDJ. Sign in and start Spotify. Spotify plays normally through your speakers.
  Note: ____________________

- [ ] **62. Start with Windows.** In the settings window's General section, switch on Start MiniDJ with Windows. Restart the PC and sign in: MiniDJ starts by itself (the HUD appears), and when you play Spotify it goes through MiniDJ. Switch the setting off and restart again: MiniDJ does not start.
  Note: ____________________

- [ ] **63. After a power cut (if you can).** With MiniDJ running and Spotify playing, hold the power button until the PC powers off, or pull the plug. Only do this if you are happy to: save your work in other apps first, because unsaved work will be lost. After signing in, do not start MiniDJ: Spotify plays normally through your speakers.
  Note: ____________________

## A long session

- [ ] **64. An hour of music.** Leave Spotify playing through MiniDJ for an hour, some of it with a game running. Listen for clicks, crackle, short dropouts or the sound going away. The HUD should stay on `PLAYING` throughout. Note any time it was not, and what you were doing.
  Note: ____________________

## While MiniDJ plays

- [ ] **65. Unplug your only speakers or headset (if you can).** This is for a PC whose only sound device is a headset or USB speakers (no other speakers switched on). While Spotify plays through MiniDJ, unplug the headset, or the speakers' USB cable. Within a few seconds the HUD should say `NO SPEAKERS`. Plug it back in: there must be no howl, echo or loud noise, and Spotify plays on it again (press play if Spotify paused). Within about half a minute MiniDJ takes Spotify back, and the HUD says `PLAYING`. (If your PC has other sound devices too, the music should simply move to one of them.)
  What the HUD said: ____________
  Note: ____________________

- [ ] **66. Windows' main microphone switch.** As in item 57, but switch off **Microphone access**, the main switch at the top of the same page (Privacy & security, Microphone), instead of the one for desktop apps. Spotify should play through your speakers again within a few seconds, and the HUD should say `MIC BLOCKED`. Switch it back on: MiniDJ should take the music back within a few seconds, and the HUD should say `PLAYING`. A real PC may differ from what is expected here, so watch and write down what happens.
  What the HUD said: ____________  Seconds of silence: ______ s
  Note: ____________________

- [ ] **67. A menu held open.** While Spotify plays through MiniDJ, right-click the tray icon and leave its menu open for ten seconds without choosing anything. Then do the same with the HUD's right-click menu. The music should keep playing all the time, through MiniDJ or straight from your speakers, and never go silent for more than a few seconds. Close each menu with Esc: within a minute at most the HUD says `PLAYING`. Write down whether the sound changed while a menu was open.
  Note: ____________________

- [ ] **68. Spotify's own output device (if your Spotify lets you choose one).** In Spotify's own settings, choose your speakers by name as its output device, instead of the default. Play something. Spotify should keep playing through your speakers, never silent, and within about ten seconds the HUD should say `CHECK OUTPUT`. Then set Spotify's output device back to the default, and restart Spotify if it does not move: within a few seconds it plays through MiniDJ again, and the HUD says `PLAYING`.
  Note: ____________________

- [ ] **69. Install over a running MiniDJ (with a newer build, or with the same installer again).** While Spotify plays through MiniDJ, run Setup (after Windows' "Windows protected your PC", choose More info, then Run anyway). Within a few seconds Spotify plays through your speakers: Setup asks MiniDJ to quit first. When Setup ends, MiniDJ starts again, takes Spotify back, and the HUD says `PLAYING`. If Setup says that MiniDJ is still running and offers to close it, write that down. How long was Spotify silent after you chose Run anyway? ______ s
  Note: ____________________

## Updates

- [ ] **70. Before any update is published.** In the tray menu, and in the HUD's right-click menu, just above Quit MiniDJ, there is an update item. Choose Check for updates (or No update available · check again): within a few seconds it reads "No update available · check again".
  Note: ____________________

- [ ] **71. After the owner publishes an update.** Start MiniDJ and play Spotify through it. Within about a minute the update item reads Downloading update …, and soon after Restart to update to …, and the tray tooltip ends with "update ready". Choose Restart to update to …: Spotify keeps playing, through your speakers; the tray icon goes away for about half a minute; then MiniDJ comes back by itself with the new version (the settings window's About section shows it), takes Spotify back, and the HUD says `PLAYING`. Your settings are as before. Did Windows show "Windows protected your PC"? (It is expected not to.)
  Seconds until MiniDJ was back: ______ s  "Windows protected your PC" shown (yes or no): ______
  Note: ____________________

- [ ] **72. Quitting with an update ready (with the next update, or on a second PC instead of item 71).** When the menus offer Restart to update to …, choose Quit MiniDJ instead: Spotify plays through your speakers. Wait a minute, then start MiniDJ: it is the new version, and Spotify was never silent.
  Note: ____________________

- [ ] **73. An update without VB-CABLE (if you can: on a PC without VB-CABLE, because you refused Windows' permission prompt in item 1, or where you answered No in item 2).** When an update installs, Windows shows no permission prompt, no driver is installed, and the HUD says `NOT SET UP` as before.
  Note: ____________________

## Uninstalling

- [ ] **74. Uninstall.** Open Windows Settings, Apps, and uninstall MiniDJ. Messages appear in front. If MiniDJ installed VB-CABLE, you are asked whether to remove it as well (the default is No). If VB-CABLE was already there and you let MiniDJ use it, a message tells you it stays installed and is switched off, and how to switch it on again. Afterwards your default speakers and microphone are still as before (unless VB-CABLE was one of them, as in item 2), Spotify plays normally, and your recordings are still in Music › MiniDJ › Recordings.
  Note: ____________________

- [ ] **75. Uninstall after an existing cable (if you did item 2).** Do the same uninstall for a PC that had VB-CABLE before MiniDJ. Spotify plays normally, and the message about how to switch VB-CABLE back on is clear.
  Note: ____________________

## Please report what differs

If anything did not match what an item says, tell whoever gave you MiniDJ. Say which item, what you saw, and what the HUD showed (its status word, the keypad badge, and the LIVE or REC mark) at the time, and roughly what you did just before. For the Go Live items, say which phone or computer and which browser your friend used, and whether they were on mobile data or a Wi-Fi. A photo of the HUD or of a message box helps. Anything that was just odd or hard to understand is worth reporting too. Send MiniDJ's log file with your checklist (the README says where it is).

---

# Hand-over notes

## Differences from the Corner HUD you used before

- The bass drop and boost now has a key (`*` then `+`); normalize still has none. `/` is Reset all, and holding `*` gives the big moves.
- Holding Enter gives the loops and effects. The Corner HUD's loaded effects (Kilohearts plug-ins in ELKA) are replaced by MiniDJ's own Flanger, Phaser, Gate and Crush, used the same way: one chosen at a time (Enter and `/` chooses) and one key to play it (Enter and `*`). No plug-ins or other programs are needed.
- The look is MiniDJ's own (graphite, an orange-red light and LED-style bars), not the Corner HUD's navy.
- The large HUD's footer has the LIVE and REC marks on the left, and "DRAG • RIGHT-CLICK SETTINGS" on the right while neither mark is lit. The input's name moved to the settings window (Sound, Now in use).
- Right-click on the HUD opens a menu (Settings… first, then the keypad switch, macro keys, size, corner, monitor, opacity, the loop choices, send apps through MiniDJ, the Windows volume mixer, Go Live, recording, the key guide, hide to tray, updates and Quit). Settings… opens the settings window, where every key, step size, sound device and app sent through MiniDJ can be changed. The key guide opens beside the HUD at first.
- The tray menu has Hide HUD / Show HUD, Settings…, Go Live, recording, Keypad keys, Show keybinds, updates and Quit. There is no mode switch, because there is only Music mode until Build 2 adds DJ mode.
- Your Corner HUD's keys and layout can be copied with Copy from the Corner HUD… (settings window, General). Separate Ctrl + keypad assignments are not copied: in MiniDJ, Ctrl with a keypad key does what the key does, so give such a G-key an F key (F13 to F24) instead. The speakers and headphones keys are gone.
- If you ran the Corner HUD at the same time, both would grab the keypad. Do not arm both at once. MiniDJ tells you once if it finds the Corner HUD running.

## What was proven, and what only your PC can show

Run 46608218623 (#108) of the Windows proofs workflow, on GitHub's Windows machine, passed all its checks, and so did run 46692870025 (#110), with a fix from the pull request's review (an app you untick in Apps goes straight back to your speakers); CI, on Linux and Windows, passed on both. Your installer comes from the newest such run on main. Earlier runs on that machine showed the following, and run #108 passed the same checks again (`docs/windows-proofs.md` has each run's number and figures):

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

New in Build 1, run #108 also showed:

- **Quit, kill and freeze.** When MiniDJ quit, was killed, or was frozen for 20 seconds, the routed tone was back on the speakers within five seconds each time (measured to a fiftieth of a second), and so was a second app started after MiniDJ had gone (or while it was frozen). After the freeze, MiniDJ took the music back within fifteen seconds of thawing.
- **The Enter layer** through the real keyboard hook, with Notepad in front: echo held on and off, a loop on and back to live, the phaser chosen and held. Notepad received none of these keys, and Enter's tap did not toggle the filter.
- **Keys held together**: Shift, and Ctrl with Alt, held with a keypad key; the Windows key letting the keypad key through; two keypad keys down at once. In the installed app, Shift with `9` raised the treble, and `9` and `3` held together raised treble and bass, with nothing reaching Notepad.
- **Macro keys**: Ctrl+Home and F13 acted with Num Lock on and did not reach Notepad; with macro keys off, F13 passed through.
- **Letter keys**: once Ctrl+Alt+F12 armed them, Ctrl+Alt with the letters acted as keypad keys, and only then.
- **The Corner HUD**: its "already running" marker was seen, and only while it was held; the installed MiniDJ said so once.
- **Recording**: a recording of the routed tone landed in Music\MiniDJ\Recordings as a 48 kHz, 16-bit stereo WAV at the tone's level, and the log named only the file.
- **Start with Windows** wrote MiniDJ's sign-in entry and removed it; an upgrade kept it and an uninstall removed it.
- **Play on** never listed the cable; a chosen output played, and a missing one fell back to the Windows default.
- **Go Live with a real Cloudflare quick tunnel**: a browser opened the link over the internet and heard MiniDJ, and MiniDJ counted one listener. Made-up addresses sent along with a request appeared nowhere in MiniDJ's files, and neither did the link. Stop ended the friend's page ("The stream has ended") and the link, and left no `cloudflared.exe` running; a MiniDJ killed while live left none either. The Wi-Fi link played at the machine's own address.
- **Updates**, from a local copy of a release served on the machine itself: Restart to update installed the next version and started it again, with the tone back on the speakers within five seconds; an update downloaded before a quit installed as MiniDJ quit, without starting it; an upgrade and an uninstall run while an update was downloaded did not install it.
- **The listener page** (in CI, on Linux) played the stream in Chromium and Firefox, and kept playing for 20 seconds in a background tab in Chromium.

Those runs used a test tone, a virtual sound device and keys sent by a program, on Windows Server, with the app in its test mode. Only your PC can show how MiniDJ behaves on Windows 10 or 11 at home: Spotify itself on real songs, and your own speakers or headphones (Bluetooth ones after a reconnect and a wake, and a device that stops working while still listed); a real keyboard (Shift, Ctrl or Alt with the keypad, two keypad keys at once, your macro keys or G-keys, letter keys), and a game in front; loops landing on the beat and the tempo on real songs, and how each effect sounds; friends listening on their phones and computers, on other networks, with an iPhone's own player and an Android phone locked, over a long session; a recording longer than a few seconds, a full disk and a power cut; the settings window at your display scaling; a real Corner HUD; Start with Windows after a real restart; an update from a real GitHub release, whether Windows warns about it, and an update on a PC without VB-CABLE. It can also show the questions and messages of an ordinary install and uninstall, including Windows' permission prompt, and MiniDJ started from the Start menu. A frozen MiniDJ on your own PC, real sleep and hibernation, long sessions and anything faster than the two-second recordings could show are also yours to check. That is what this checklist is for. The full record is in `docs/windows-proofs.md`.

## Known limits of Build 1

- The installer and the updates are not signed. Windows shows "Windows protected your PC" for a Setup downloaded with a browser. An update that MiniDJ downloads itself is expected not to show it (item 71 checks).
- The previews (version 0.1.0) do not update themselves: install Build 1 over them once. Installing over the very first preview runs that preview's own uninstaller, which still waits without a time limit for the cable to switch off; from the second preview on, every step of Setup and the uninstaller has a limit.
- Updates were tried on the test machine from a local copy of a release, not from GitHub itself. Until the owner publishes a release, every check finds no update. An update waits for an ordinary quit: if MiniDJ is only ever closed by shutting Windows down, the update keeps waiting.
- Go Live depends on Cloudflare's free quick tunnels, which promise no uptime and give a new link each time. A brand-new link can take up to a minute or so to open for everyone. Friends hear the mix 3 to 5 seconds after you.
- A locked Android phone is not yet proven to keep playing (item 45). If Chrome on Android stops when the phone locks, Build 1 has no other way to play there yet. On an iPhone, only Safari keeps playing with the screen locked.
- The tempo was tested on made-up drum patterns, not real songs (item 19). MiniDJ prefers no tempo to a wrong one: some songs show no tempo and get fixed-length loops, and very fast songs (about 170 BPM and up) may show half their tempo, with loops twice as long.
- The effects have fixed settings: no knobs for speed, depth or mix. Only one extra effect plays at a time, and the choice starts at Flanger each time MiniDJ starts.
- Ctrl with a keypad key always does what the key does: there is no separate Ctrl layer.
- Recordings are WAV only, always in Music › MiniDJ › Recordings, with no pause.
- Only Music mode is in: the decks and DJ mode come in Build 2.
- Setup and the uninstaller ask their questions (existing cable, removing the driver) only in an ordinary install; a silent install leaves an existing cable alone.
- A game in exclusive full screen may cover the HUD; borderless-windowed mode keeps the HUD on top (item 13).
