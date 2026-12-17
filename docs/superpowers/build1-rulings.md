# MiniDJ Build 1 rulings

These are the decisions taken on the owner's behalf while Build 1 was built (the preview follow-ups, the controls and look, loops and effects, the keys change, Go Live, recording and settings, updates and the Windows runner tests), each with what it costs if it is wrong. The IDs are those used in the specs and plans under `docs/superpowers/` and in the builders' reports. "Cost inferred" marks a cost the source did not state.

**Step 0: the preview follow-ups**
1. **R0.1:** MiniDJ lets go when Windows sleeps and takes hold again one second after waking once its sound flows; the guard counts awake time only. *If wrong:* a PC that sends no sleep notice keeps the cable through the sleep and relies on the usual rules after waking.
2. **R0.2:** Routes Windows remembers for running apps are cleared on every take-hold, not only after a crash. *If wrong:* a little more time (0.1 to 0.3 s) before the cable goes on, and a per-app output you set in Windows' mixer is reset.
3. **R0.3:** An engine restart keeps volume, EQ, filter, mute and clutch; the bass drop/cut direction is not kept. *If wrong:* someone expecting a restart to unmute finds it still muted (the HUD says MUTED).
4. **R0.4:** Setup gives "switch the cable off" 10 seconds and every other helper call 30 seconds. *If wrong:* a slow switch-off is cut off and the cable stays on until MiniDJ starts or you act.
5. **R0.5:** The compact HUD's status line makes it 22 px taller. *If wrong:* the compact HUD covers a little more of the screen.
6. **R0.6:** The runner measures silence in 20 ms windows (tone "not heard" at or below -45 dB), before and after, on two machines. *If wrong:* machine-to-machine variation blurs a small difference.
7. **R0.11:** The route check decides per program from its active sessions, so an old inactive session on the cable does not count as routed. *If wrong:* an app with a second active stream pinned elsewhere is re-routed every 2 s and shows CHECK OUTPUT after 6 s.
8. **R0.7:** After sleep or wake the engine counts as not flowing until its next report. *If wrong:* a take-hold after waking waits for one more engine report.
9. **R0.8:** For 30 s after waking a refused take-hold is retried every 2 s and the status stays STARTING. *If wrong:* up to 15 extra helper calls, and a real refusal is shown up to 30 s late.
10. **R0.9:** While asleep, 30 s of engine flow counts as a wake, so a lost wake notice cannot leave MiniDJ let go. *If wrong:* a machine that runs on over 30 s after the sleep notice is taken as awake.
11. **R0.10:** HELPER LOST outranks STARTING in the status. *If wrong:* none worth naming.
12. **R0.12:** The restored-settings check also compares at 8 kHz and 100 Hz, because at 1 kHz the EQ and filter barely change the level. *If wrong:* none worth naming (cost inferred).
13. **R-pf1:** The new music-state field was added to all four test files that build a music state (bus, routing, tray, format), not three. *If wrong:* a type check failure; none worth naming (cost inferred).
14. **R0.13:** The runner's "heard" times leave out the 4 s pause the diagnostics added, and session listings come after the tone is heard. *If wrong:* none worth naming (cost inferred).
15. **R0.14:** The 30 s wake rule counts only engine reports that kept coming (a gap over 2 s restarts it). *If wrong:* an ordinary wake could be logged as "taken as awake" (cost inferred).
16. **R0.15:** The fix wave also took the review's small fixes (quick-retry told as the wake, upgraded compact HUD kept on screen, Setup not asking a timed-out helper 29 more times, and similar). *If wrong:* none worth naming (cost inferred).
17. **R0.16:** A saved HUD position is kept where at least 40 px show, then moved wholly onto that display. *If wrong:* a HUD you pushed partly off a screen edge comes back wholly on screen at the next start.
18. **R0.17:** Six runner checks that MiniDJ itself plays the tone use the overall level (above -30 dB), not the 440 Hz level. *If wrong:* those checks would also pass for any sound at that level; the muted check before each still shows the tone went through MiniDJ.

**Controls and look**
1. **R-c1:** Holds are faster: 2 s from centre to end after a 0.25 s delay, still steady. *If wrong:* a slow sweep needs a lighter touch; the old pace is two settings away.
2. **R-c2:** `/` is a new "Reset all": EQ, filter, volume, mute and clutch go home, each eased, in one press. *If wrong:* one press undoes a deliberate mute or low volume too.
3. **R-c3:** Big moves sit on a held `*` layer; `*` alone does nothing; the layer is assignable and shown on the guide. *If wrong:* `*` acts as a shift key; clearing the layer makes it an ordinary key again.
4. **R-c4:** The look is replaced by a hardware-mixer look: graphite, ivory, one vermilion accent, LED ladders, Bahnschrift with fallbacks. *If wrong:* you may not like the colours; each is one token.
5. **R-c5 (R-order):** The controls plan runs before streaming and before the rest of the tape plan. *If wrong:* the tape plan's Enter layer and colours would have been built without the shared layer module and redone.
6. **R-c6:** Big moves act once per press from where the control is heading, do not repeat, and stop on the filter centre. *If wrong:* crossing low-pass to high-pass takes two presses; holding `*`+`9` raises highs once.
7. **R-c7:** The EQ kill remembers the three bands; the second press restores them; reset forgets it; an engine restart does not carry it. *If wrong:* after a restart while killed, the next press kills again; a nudge made while killed is undone.
8. **R-c8:** Enter and `*` follow one rule: a quick tap gives their own action, held they give a layer, the first held wins. *If wrong:* an action on `*` itself acts only on a quick tap.
9. **R-c9:** The hook keeps every keypad key under a held `*`, as under Enter. *If wrong:* a keypad key with nothing on the layer is kept from the game and does nothing.
10. **R-c10:** Settings version 2 moves a preview's file: `/` goes to Reset all and exactly-old hold timings go to the new ones. *If wrong:* someone who typed exactly the old timings by hand gets the new ones.
11. **R-c11:** The key guide stays 366 x 318, with the `*` line in small type under each label. *If wrong:* small text on the second line; a third line needs a taller guide.
12. **R-c12:** PLAYING and KEYPAD ARMED are ivory, warnings amber, faults rose red; the icon takes the palette. *If wrong:* MUTED, once red, now reads as a warning; the icon looks different.
13. **R-c13:** New action labels (Highs -6 dB, Filter 4 darker, Reset all, and so on) are short enough for one line in a key cell. *If wrong:* wording only.
14. **R-pf6:** Took the pre-flight scan's nine fixes: stronger Rust tests, bigger timing margins, a real-hook proof (P20), refused-modifier keys start no layer. *If wrong:* one more proof to run on the runner.
15. **R-c14:** The filter's side change is made seamless, so crossing the centre at speed no longer clicks. *If wrong:* a little more work per audio chunk near the centre.
16. **R-c15:** Dial moves longer than 4 positions ease over at least 0.15 s. *If wrong:* the reset's filter part takes 0.15 s instead of 0.06 s.
17. **R-c15b:** "Longer than 4" is judged from the dial's current value, so taps during a fast dial move also ease over 0.15 s. *If wrong:* a tap pressed during a fast dial move takes 0.15 s.
18. **R-c16:** A layer bit from the hook counts only while that layer's own key is not held, so `*` under Enter leaves no stale layer. *If wrong:* none worth naming.
19. **R-c18:** Row labels HIGH/MID/LOW/FILT stay 13/12 px; only the section line is 11 px. *If wrong:* labels a little larger than the plan's text.
20. **R-c17:** The kill and crash runner tests accept taskkill's exit 128 when its report shows MiniDJ's process tree ended. *If wrong:* a taskkill that ended nothing is caught by the "MiniDJ ended" check instead of the exit code.
21. **R-c19:** One fix wave took the review's minors; EQ moves over 12 dB ease over 0.15 s so a bass boost killed does not zipper. *If wrong:* the kill from a boost takes 0.15 s instead of 0.06 s.
22. **R-c19b:** "More than 12 dB" counts the three bands' summed travel for the kill, restore, EQ reset and Reset all. *If wrong:* these resets take 0.15 s.

**Step 1: loops and effects (with the tape)**
1. **F1 (tape):** The tape never "holds" a frame before position 0, even before it is full. *If wrong:* a loop cut near the very start could read frames that were never recorded (cost inferred).
2. **F34 (tape):** The raised-cosine crossfade ramp gets its own test file (0 at the start, 1 from the end on). *If wrong:* none worth naming (cost inferred).
3. **R5.1:** Rejoin and continue happen at the end of the loop's cycle, also when the loop is switched off early. *If wrong:* switching off an 8-beat loop can take up to 8 beats; "next beat" is one line.
4. **R5.2 (extended by R-l5):** Effects come after the fader, so a tail rings on after a mute or clutch, then dies away. *If wrong:* a user expecting mute to silence a tail at once hears it ring for a second or two.
5. **R5.3:** The large HUD's `3-BAND EQ` label gives its line to the loop and effects line. *If wrong:* the old label is gone.
6. **R5.4:** Effect settings by ear: echo 3/4 beat, feedback 0.5, reverb 4 beats, sweeps 2 s down and 0.5 s back, bass kill 160 Hz, latch window 0.4 s. *If wrong:* your checklist will say; each is one constant.
7. **R5.5:** Halving a loop keeps the half that is playing; doubling reaches back into what was recorded before it. *If wrong:* a DJ used to "loop out moves" gear finds doubling extends backwards; it stays on the beat.
8. **R5.6 (as amended by F35):** A roll replaces a running loop, the brake ends any loop, and catch-up acts only when delayed. *If wrong:* a roll inside a loop is not possible, and catch-up during a loop does nothing.
9. **R5.7:** The tracker's grid comes from the live input, not from what plays. *If wrong:* none known; the grid describes tape positions, which is what loops cut.
10. **R5.8:** The latch covers echo, reverb, both sweeps and the bass kill; a loop roll always ends on release. *If wrong:* a user who double-presses a roll key gets an ordinary roll.
11. **R5.9:** The compact status line also names the active loop and effects. *If wrong:* the compact view shows a little more text, cut with an ellipsis.
12. **R-l1:** The extra effects are Flanger, Phaser, Gate and Crush, MiniDJ's own versions of the Corner HUD's effects. *If wrong:* a favourite (chorus, noise riser, pitch) is missing; each more effect is one module.
13. **R-l2:** One extra effect is chosen at a time; Enter+`/` chooses the next, Enter+`*` holds it, forward only. *If wrong:* up to three presses to reach an effect, and no two extra effects together.
14. **R-l3:** Choosing while the extra effect sounds switches at once, old fading out and new in over 10 ms. *If wrong:* a user expecting the change to wait for the next press hears it at once.
15. **R-l4:** The choice is not remembered: Flanger at every start and after an engine restart. *If wrong:* a favourite must be chosen again after each start, up to three presses.
16. **R-l5:** The extra effect comes first among the effects, after the fader. *If wrong:* echo and reverb tails keep their recorded colour, and a gate held over an echo is filled by its repeats.
17. **R-l6:** Extra effects follow the beat as the echo does (timing taken from the grid when switched on; 0.5 s beat without a tempo). *If wrong:* a sweep's turning points miss bar lines; a tempo change is heard only at the next press.
18. **R-l7:** Settings by ear: flanger 5 to 0.2 ms, phaser six stages, gate full cut with 4 ms edges, crush 8 kHz and 6 bits, all fading over 10 ms. *If wrong:* your checklist says so; each is one constant.
19. **R-l8:** The latch covers the extra effect too, and the keypad going unarmed lets go of everything held or latched. *If wrong:* a latched gate ends when Num Lock comes on.
20. **R-l9:** Reset all also lets go of latched effects, which ring out; loops, rolls, the brake and a delay stay. *If wrong:* a latched effect you wanted must be latched again; a user expecting `/` to end a loop presses Enter+`4`.
21. **R-l10:** Loop and effect labels are short enough for one 9 px line (Loop on / off, Roll 1 beat, LP sweep, Brake / back, and so on). *If wrong:* wording only.
22. **R-l11:** The guide gets a third line (Enter layer in vermilion), a foot legend, and grows to 366 x 384. *If wrong:* a taller guide; colour-blind users read the layers from position instead.
23. **R-l12:** The large HUD always names the chosen extra effect (grey while off); the compact view only while it is on. *If wrong:* a little more text on the effects line.
24. **R-l13:** The level meter reads the sound after the effects. *If wrong:* the meter moves while a tail rings through a mute, which is what is heard.
25. **R-l14:** Settings stay version 2; the Enter layer, loop end and latch come in with defaults when a file lacks them. *If wrong:* none expected; a hand-edited wrong value gets the default.
26. **R-l15:** The large HUD's source name is cut with an ellipsis before the tempo (from x 20, at most 190 px). *If wrong:* a long app name shows shortened.
27. **R-l16:** The build goes in waves, new modules first and wiring last. *If wrong:* more waves than a single builder would need; a little narrowing code in the core.
28. **R-l17:** The engine state's tempo, tape and effects parts are optional. *If wrong:* each reader handles their absence (the HUD shows nothing for them).
29. **R-l18:** The brake holds the deck until brought back: loop, roll and catch-up keys do nothing while it slows or stands. *If wrong:* a roll pressed during a brake is ignored.
30. **R-l19:** Reset all lets go of latched effects whose key is up; one held down stays on until release. *If wrong:* a user holding an effect while pressing `/` keeps hearing it until they let go.
31. **R-l20:** A gap in the onset hops forgets the tempo until the tracker's next estimate. *If wrong:* after a stalled worker, loops use the 0.5 s beat for a few seconds.
32. **R-l21:** Each audio node gets its own onset ring and epoch, and grids are passed on only for the current epoch. *If wrong:* none expected.
33. **R-l22:** The extra effect's actions are named `fx_next` and `fx_hold`, labelled "Next effect" and "Hold effect". *If wrong:* a name only.
34. **loops-preflight/1:** The core checks the `tape` option the way it checks the `tape` message. *If wrong:* none worth naming (cost inferred).
35. **loops-preflight/2:** The compact line adds loop and effect parts only while audio flows, so STARTING and AUDIO STOPPED always show whole. *If wrong:* a loop or effect is not named in the compact line while the engine starts or stops (cost inferred).
36. **loops-preflight/3:** The guide's foot margin is 2 px, leaving 2.4 px a row. *If wrong:* a tight fit in the guide (cost inferred).
37. **loops-amend/1:** The effects module runs every extra effect's processing, even those off, because skipping the flanger's delay line clicked at -28 dB on switch-on. *If wrong:* a click when the flanger is switched on.
38. **loops-amend/2:** The beat tracker needs 3 s of history and three agreeing estimates; known limits: half tempo at 172 BPM, off-beat lock for syncopated starts. *If wrong:* some music shows half tempo or none; the checklist asks for real tracks.
39. **loops-amend/3:** The deck runs one crossfade at a time (newest request wins; halve/double wait until the play position is clear of the loop's end). *If wrong:* a press during a crossfade starts up to 0.3 s late (cost inferred).
40. **loops-amend/4:** The compact status line is cut at 215 px rather than 216. *If wrong:* the line ends 1 px off the plan's figure; none worth naming.
41. **loops-review/1:** After the whole-step review, a loop's copy is made at most 8192 frames a block, reading the rest from the tape. *If wrong:* the longest loop's copy would again take 4 to 8 ms in one block on a slower PC.
42. **loops-fix/1:** A roll's grid points are its fraction of the grid's own beat, with the loop end rounded to a frame. *If wrong:* a roll ends within a frame or two of where it used to.
43. **loops-fix/2:** A loop or roll pressed while another plays is cut from what that one plays, not from the tape (later replaced by R-c-l5 for rolls). *If wrong:* a user expecting the loop to hold the music under a roll hears the stutter held.
44. **loops-fix/3:** A loop cut from another loop's cycle always rejoins at its end, even with "carry on". *If wrong:* with "carry on", that kind of loop comes back to live instead of playing on behind.
45. **loops-fix/4:** With two copies, a new loop or roll waits while the playing loop still reads the copy it would overwrite (later replaced by loops-followup/6: three copies). *If wrong:* a press in that window starts up to 0.1 s late.
46. **loops-fix/5:** A late exit in continue mode crossfades over what remains to where the end carries on (later amended by loops-followup/7: never shorter than the 5 ms seam). *If wrong:* a few ms of the next cycle are heard.
47. **loops-fix/6:** Reset all and release-all also drop a brake still waiting for a crossfade. *If wrong:* a brake pressed in the same 10 ms as Reset all is lost.
48. **loops-fix/7:** The large HUD blanks (not dims) its effects line and tempo while audio does not flow. *If wrong:* the line is empty while MiniDJ starts or stops; dimming is one condition.
49. **loops-fix/8:** The core keeps its own two-value loop-end check instead of importing the shared one. *If wrong:* one duplicated literal check.
50. **loops-fix/9:** Each sweep's cutoff is worked out every 16 frames, for the middle of them. *If wrong:* nothing audible; one constant.
51. **loops-fix/10:** The tracker's fit assumes bars of four beats, adds 5/4 as a rival, and needs a 10 % margin (later replaced by loops-followup/1). *If wrong:* music in three gets a wrong tempo, or ambiguous songs read wrong.
52. **loops-fix/11:** The six tracker tests assert the plan's figures (0.03 BPM, 4 ms) instead of looser ones. *If wrong:* a later retuning must keep that accuracy or change those numbers on purpose.
53. **loops-fix/12:** The survey test checks every estimate and wants at least 45 of 50 confident per style at 12 s, one file per style. *If wrong:* less slack for retuning.
54. **loops-followup/ctrl-1:** The controller ruled that the tracker is never confident when a rival tempo scores close by comb alignment or by autocorrelation, each alone. *If wrong:* more songs show no tempo.
55. **loops-followup/1:** Each score is measured over the beat and its bar, at the best octave, and "close" means "as good or better". *If wrong:* a rival just behind on one score alone does not block a tempo; a wider margin trades tempi for caution.
56. **loops-followup/2:** The comb check on its own is kept, though on these patterns it only costs tempi (47 and 91 instead of 49 and 97). *If wrong:* six patterns in a hundred show no tempo that otherwise would.
57. **loops-followup/3:** A bar's autocorrelation is measured only once the window holds one and a half bars. *If wrong:* slow music is judged without its bar for its first seconds.
58. **loops-followup/4:** A new survey of music in three (waltz, waltz with hats, rock in three, kick on every beat); 6/8 is left out. *If wrong:* 6/8 shows the dotted-quarter tempo.
59. **loops-followup/5:** A cut through a loop still waiting for its end waits for that end. *If wrong:* a roll pressed in that moment starts up to half a grid spacing late (0.43 s at 70 BPM at most).
60. **loops-followup/6:** A roll cut from a loop gives way to a stretch of that loop, using a third copy of the deck (2.6 MB). *If wrong:* a user who wanted the roll's stutter held hears the loop.
61. **loops-followup/7:** A late exit's floor is the 5 ms seam, not 10 ms. *If wrong:* a few milliseconds of the next cycle are heard.
62. **loops-followup/8:** A head exactly at its end counts as at its end (unchanged). *If wrong:* on that one frame, a quarter-beat difference in where a loop pressed during a roll goes on from.
63. **loops-followup/9:** A test presses every key at random on 100 random fractional grids and checks for zeros, NaNs and steps. *If wrong:* about 7 s of test time.

**Keys held together**
1. **K1:** While the keypad is armed, a keypad key works with any mix of Ctrl, Shift and Alt held, and never reaches the program in front. *If wrong:* Alt+keypad shortcuts of other programs (Alt+Left as Back, Alt codes) do not work while armed; Num Lock on gives them back.
2. **K2:** With Win held, a keypad key goes to Windows as before, also under the `*` and Enter layers. *If wrong:* holding Win stops the keypad from working.
3. **K3:** MiniDJ sends no keystroke of its own to stop Windows treating an Alt release as a lone Alt press. *If wrong:* now and then a menu bar takes the focus after Alt and a keypad key in a desktop program; Alt or Esc leaves it.
4. **K4:** Modifiers held are still reported but no longer change what a key does; macro keys keep needing exactly their own modifiers. *If wrong:* none stated (cost inferred: a modifier-specific key assignment would not be possible).
5. **K5:** Two keypad keys held at once each act on their own (two controls move together); `*` and Enter stay layer keys. *If wrong:* none stated (cost inferred: a held key's tap behaves as a tap, not as a layer).
6. **keys-together/1:** An armed keypad entry takes its key with any Ctrl, Alt and Shift and ignores its own modifier byte. *If wrong:* a future table sending a modifier-specific armed entry would match with fewer modifiers than it names.
7. **keys-together/2:** Ctrl with a keypad key counts with macro keys off too, while Num Lock is off; the macro setting adds only Ctrl with Num Lock on, Ctrl+Home and F13 to F24. *If wrong:* someone who kept macro keys off so Ctrl+keypad reaches another program loses that while armed.
8. **keys-together/3:** A keypad key pressed with Win is held silent before the tracker looks at any layer, so it spoils no Enter or `*` tap in MiniDJ's own windows. *If wrong:* a quick Enter tapped around a Win and keypad key in a MiniDJ window toggles the filter.
9. **keys-together/4:** The helper's `test sendkeys` gains `alt+`, `shift+` and `win+` prefixes and stays ungated, as before (later replaced by R-c-h1: every helper test command now runs only in a test run). *If wrong:* until R-c-h1, an installed helper could be asked to inject Shift, Alt or Win.
10. **keys-together/5:** `test sendkeys` sends Shift, Alt and left Win with the generic key codes and left scan codes, as it already does for Ctrl. *If wrong:* the runner proof P23 fails and the left-specific codes are needed.
11. **keys-together/6:** The runner proof P23 is required, runs after P22, and sends its keys in one call in the design's order. *If wrong:* one failing part fails the whole of P23; its detail still prints every key line.
12. **keys-together/7:** The installed-app check is a new test in every leg, not extra steps in the existing keypad test. *If wrong:* one more app launch per leg (about a minute) and three list edits in the workflow.
13. **keys-together/8:** The engine test is a new file driven through the engine core, not added to existing test files. *If wrong:* one more small test file.
14. **keys-together/9:** The two app tests hold both keys from the bottom of both bands until both pass a mark, instead of a fixed two seconds. *If wrong:* about 2 s of margin is gone and a release that never came could look like one that did.
15. **keys-together/10:** Five press-tracker tests that pinned the old modifier rule were rewritten to K1, besides the one the brief named. *If wrong:* the brief's "keep every existing test passing" was meant more strictly than the design allows.
16. **keys-together/11:** K3 needs no code; the README and checklist say Alt or Esc leaves a lit menu bar. *If wrong:* nothing to undo.
17. **keys-together/12:** The record of Windows runs is left alone, because P23 has not run yet (later done: `docs/windows-proofs.md` records P23 from the runner). *If wrong:* the record lacks P23 until someone writes up the runner's result.

**Step 2: Go Live (streaming)**
1. **R-s1:** The stream is HLS (a live playlist of short segments over ordinary requests), played by the browser's own player. *If wrong:* friends hear the mix a few seconds after the DJ, so a DJ talking on voice chat is ahead of the music.
2. **R-s2:** The codec is MP3 at 48 kHz stereo, 128 to 320 kbps, 256 by default; 510 is gone. *If wrong:* if an iPhone will not play it, segments become AAC (192 kbps at most), and listeners get slightly less quality per bit.
3. **R-s3:** The page plays through the browser's media element only, so it has no level meter, just a light. *If wrong:* the page shows no level; if Android stops hls.js with the screen locked, Android moves to Chrome's own player.
4. **R-s4:** Listeners are 3 to 5 s behind: 1.008 s segments, 10 in the playlist, 60 s kept, starting about three segments from the live edge. *If wrong:* the delay of R-s1; two requests a second per listener.
5. **R-s5:** The tap sits after the limiter, the encoder runs in a worker of the engine window, and an engine window made again goes on encoding, marked as a discontinuity. *If wrong:* an encoder over 1 s behind loses that audio for listeners only, never the DJ.
6. **R-s6:** `cloudflared` 2026.11.2 (not 2026.8.0), always with `--no-autoupdate` and a home folder of its own. *If wrong:* a newer version may fix more; moving is one lock entry and one runner run.
7. **R-s7:** Windows ends `cloudflared` with MiniDJ through the job Node puts its children in; a process-id file is the second line (the runner seemed to show it outliving a killed MiniDJ, so R-c-s4 built the helper's job; runs #103 and #104 then showed the test had killed the launch's wrapper, and with MiniDJ itself killed `cloudflared` ended at once). *If wrong:* if the runner shows it outliving a killed MiniDJ, the helper starts it in a job of its own (Rust work).
8. **R-s8:** A link is ready once `cloudflared` reports a registered connection (within 30 s); it restarts only when its program has ended, and a new link is shown, not copied. *If wrong:* a friend opening the link in its first seconds may need to reload.
9. **R-s9:** The Wi-Fi link listens on the PC's private address only, port 47474, plain HTTP, off by default and only while live. *If wrong:* a PC on several networks may pick the wrong one; Windows asks its firewall question once.
10. **R-s10:** Go Live from the tray or menu starts at once, opens the panel and copies the first working link; it never starts by itself. *If wrong:* a DJ who wanted to choose quality first changes it while live, at the cost of a one-to-two-second gap.
11. **R-s11:** The Go Live panel is a frameless window in the HUD's look and holds the stream settings until the settings window arrives. *If wrong:* the settings live in two places once the settings window exists.
12. **R-s12:** The LIVE mark takes the large footer's left in place of the input's name, and the compact line's right; vermilion live, amber with a warning, red with no link. *If wrong:* the input's name is hidden while live; NO LINK stays red until you stop or retry.
13. **R-s13:** Settings stay version 2, and the DJ name is typed by the DJ, never taken from Windows or logged. *If wrong:* none expected; a later version bump must change the migration's condition.
14. **R-s14:** The log says what happened, never the links or anyone's address; `cloudflared`'s error line is scrubbed. *If wrong:* a scrub that missed something would write it to the log.
15. **R-s15:** Stop puts the end in the playlist and keeps answering for 3 s; quitting never waits on the stream. *If wrong:* the public link answers for about 5 s after Stop; a listener who missed the end sees Reconnecting first.
16. **R-s16:** Listeners are counted by sessions that fetched the playlist in the last 10 s, and the room is checked when they join. *If wrong:* a paused listener drops out of the count until they play again; two tabs count twice.
17. **R-s17:** Cloudflare may cache segments, which are named once and never reused; the upload estimate assumes it does not. *If wrong:* none; the DJ would upload less than the panel says.
18. **R-s18:** MP3 comes from LAME compiled to WebAssembly from a pinned npm package, with the `.wasm` shipped as a separate replaceable file and LGPL notices. *If wrong:* swapping the encoder later behind the same interface.
19. **R-s19:** The listener page has its own build into `out/listen/`, bundles hls.js, and uses a strict own-origin content policy. *If wrong:* one more build step to adjust.
20. **R-s20:** Segments are packed MP3 with ID3 timestamps; Firefox is proved in Linux CI, with MPEG-TS as the contingent fallback. *If wrong:* one more segment writer.
21. **R-s21:** `cloudflared`'s pinned SHA-256 comes only from Cloudflare's published checksums; trust on first use is not allowed. *If wrong:* an older `cloudflared`.
22. **R-s22:** The encoder reads a 2 s ring; past 1 s behind, the oldest audio is dropped and a discontinuity marked. *If wrong:* a gap listeners hear when the PC is overloaded.
23. **R-s23:** The whole chain with a real quick tunnel runs only on the Windows runner (two attempts, 5 minute limit); Linux CI uses a fake `cloudflared`. *If wrong:* a slow runner day fails the test and it is re-run.
24. **R-s24:** The server serves at most 2 segment responses at a time per listener and 150 in all, else 503 with a retry hint. *If wrong:* a listener on a crowded stream waits a second longer.
25. **R-s25:** The listener page's icon is an inline SVG drawn in the new look. *If wrong:* none worth naming.
26. **R-p1 (streaming):** The live and stream parts of the app state are optional in the type; the bus always fills them. *If wrong:* a reader that forgets the default reads undefined; one line each.
27. **R-p2:** "Share on this Wi-Fi instead" sends the Wi-Fi setting, then Go Live with a Wi-Fi-only flag. *If wrong:* one more field on one command.
28. **R-p3:** Segment addresses carry the session id so the per-listener limit can count them. *If wrong:* Cloudflare cannot serve one cached copy to several listeners.
29. **R-p4:** Joining answers "ended" once the stream has ended. *If wrong:* none; the page would learn it a moment later.
30. **R-p5:** The page's icon is an SVG from the page's own files, so the policy stays own-origin only. *If wrong:* one small request per listener.
31. **R-p6:** The test-mode readout gains the other side's tone level and latency. *If wrong:* none; test mode only.
32. **R-p7:** hls.js runs without its worker, as the light build has none. *If wrong:* demuxing on the page's main thread, in a tab that plays sound and is not throttled.
33. **R-p8:** Falling behind discards the half-built segment, so every segment is exactly 42 frames. *If wrong:* up to one more second lost in an overload that already costs a gap.
34. **R-p9:** An epoch is a random number per encoder start. *If wrong:* a one-in-two-billion chance a restart is not marked as a discontinuity.
35. **R-p10:** After a drop, retries come at once, then 5 s and 15 s after each failure; after the third the stream goes on over Wi-Fi if on, else fails. *If wrong:* a DJ on a flaky network presses Try again.
36. **R-p11:** One problem shows at a time, in a fixed order (tunnel faults, link dropped, no sound, link changed, no network). *If wrong:* a lesser warning shows only once the first clears.
37. **R-p12:** The tunnel's environment has no `TUNNEL_*` variables, so it cannot become someone's named tunnel. *If wrong:* none.
38. **R-p13:** The installer job checks `cloudflared.exe`'s hash, the licences and the `.wasm`, and its size floor rises from 80 to 95 MB. *If wrong:* the floor alone might not catch a missing program; the explicit check does.
39. **R-p14:** Both new packages are dev dependencies, and the LAME `.wasm` is unpacked from the app archive so it can be replaced (LGPL). *If wrong:* none.
40. **R-p15:** The background-tab test uses a Chromium it starts itself; in Firefox it runs only if the page reads hidden, else it is skipped. *If wrong:* Firefox's background behaviour may stay unproven in CI; your checklist covers it.
41. **R-p16:** The Linux job starts a PulseAudio null sink before browser tests. *If wrong:* one apt install per run.
42. **R-p17:** A test-mode variable shortens the tunnel's 30 s limit in app tests. *If wrong:* none.
43. **R-p18:** The Go Live panel does not forward keypad keys (it holds a text field). *If wrong:* none on Windows, where the hook takes the keys anyway.
44. **R-p19:** The pinned `cloudflared` 2026.11.2 checksum was read from its release page and agrees with GitHub's digest; no "do not use" note. *If wrong:* the fetch refuses the download and the build stops (fails safe).
45. **R-p20:** Stop ends the encoder at once; sockets and the tunnel end after the 3 s. *If wrong:* none.
46. **R-p21:** A public link made by pressing Go Live again (while live on Wi-Fi alone) is copied; only a restart-rule link is not. *If wrong:* the clipboard changes when the DJ asked for a link.
47. **R-p22:** The panel's status lines are fixed plain-words sentences (for example "Press Go Live to make a link for your friends."). *If wrong:* wording, one constant each.
48. **R-p23:** The engine logs an encoder failure at most once per stream command; main logs restarts once per Go Live. *If wrong:* a fault that repeats shows once.
49. **R-p24:** The tray's Go Live group sits above "Show keybinds", as in the HUD menu. *If wrong:* none.
50. **R-p25:** HEAD is answered like GET without a body; a known route with another method gets 405. *If wrong:* none.
51. **R-p26:** Playlist and segment requests answer 400 for a malformed session id. *If wrong:* none; the page makes the ids.
52. **R-p27:** Firefox's browser tests are proven in Linux CI only, as its download is refused in the build environment. *If wrong:* a Firefox failure shows only after the push; then the MPEG-TS task.
53. **R-p28:** LAME's licence text is the GNU LGPL version 2 text from SPDX. *If wrong:* none; it is the licence LAME 3.100 names.
54. **R-p29:** The test of the browser's own player runs only in Apple's browser, since Chromium's player cannot read packed MP3 and the page never picks it. *If wrong:* Apple's player stays unproven by tests; your iPhone check proves it.
55. **R-p30:** Each new engine page's first report is asked to stream again while Go Live is on. *If wrong:* one more stream command per engine start, changing nothing at the same quality.
56. **R-p31:** The panel's DJ name field stops at 40 UTF-16 units while settings accept 40 characters (parked). *If wrong:* a name with many emoji is cut shorter than 40 characters.
57. **R-p32:** The Android fallback to Chrome's own player does not work with packed MP3; it would need the MPEG-TS writer (parked). *If wrong:* a locked Android phone stops the sound until then; the page still plays with the screen on.
58. **R-p33:** The e2e job's vendor fetch also downloads `cloudflared`, which that job does not use (parked). *If wrong:* about 40 MB more downloaded per leg.
59. **stream-A1 (A-1):** The streaming step was built by one orchestrator alone, with its own pre-flight and review, because it could not start subagents. *If wrong:* no independent eyes on the code before the controller's review and CI.
60. **stream-A3 (A-3):** The panel's firewall line is shortened to "If Windows asks, allow private networks." so it fits the panel. *If wrong:* wording only (cost inferred).
61. **streaming-merge/1:** The compact status line ends 4 px before the LIVE mark, cut with an ellipsis, measured in the page. *If wrong:* a long compact line is cut shorter whenever a mark shows (cost inferred).
62. **R-f1:** The link-dropped signal is `cloudflared`'s own readiness answer on a private loopback port, asked every second; 5 s without a connection shows link-dropped. *If wrong:* if a later version stops printing the metrics line the watch never starts; a very busy PC shows the warning that long.
63. **R-f2:** The link-dropped words read "The link stopped working. Trying to get it back…". *If wrong:* wording.
64. **R-f3:** A lost connection is not logged. *If wrong:* the log does not show internet drops.
65. **R-f4:** After a failure the menus read Try again and Stop the stream, and the panel's foot button reads STOP. *If wrong:* wording.
66. **R-f5:** A new player may take 10 s to start, then 5 s more each try, at most 30 s; a stall makes a new one only after it has played. *If wrong:* a start that never plays waits 10 to 30 s to be remade; a 3 s stall now shows Reconnecting.
67. **R-f6:** Two faults are added: `tunnel-busy` ("Cloudflare is busy making links right now…") and `stream-failed`. *If wrong:* a 429 that a later `cloudflared` words differently is shown as a plain tunnel failure again.
68. **R-f7:** Each stream socket keeps at most 256 connections; a request has 10 s for its headers and 15 s in all. *If wrong:* a client that cannot send headers within 10 s is cut off.
69. **R-f8:** Page files named by their content are cached for a year; the page, info and playlist stay no-store. *If wrong:* none expected; a changed file gets a new name.
70. **R-f9:** Leftover `cloudflared` clean-up runs after start-up, matches the full path, and the first tunnel waits for it. *If wrong:* where PowerShell is blocked a real leftover is not ended; a Go Live in the first seconds may wait.
71. **R-f10:** A Go Live pressed during Stop's 3 s shows starting at once; Stop then cancels it. *If wrong:* none.
72. **R-f11:** A retry joins again only once its session has lapsed (10 s since last renewed), otherwise it keeps its seat. *If wrong:* in a full room a listener hears "room is full" one try later.
73. **R-f12:** The helper's `tunnel run` refuses rather than run `cloudflared` outside its job, passes its output through, and a packaged MiniDJ without the helper starts it directly. *If wrong:* where Windows will not nest the job Go Live says so; without the helper a killed MiniDJ may leave it running.
74. **R-f13:** A player's lag counts from the end of what it may seek to; it moves to hls.js's live position, never backwards, only once it has played. *If wrong:* if Safari's range ends 3 segments short, Apple's player returns about 6 s behind.
75. **R-f14:** The catch-up is a seek as play begins into what is already buffered, not a faster playback rate. *If wrong:* the listener hears the music jump forward as it resumes.
76. **R-f15:** Every stop of the player, so every start, counts a try; the start allowance still runs during the download. *If wrong:* on a very slow first load the page says Reconnecting while hls.js arrives.
77. **R-f16:** "Ready" needs `cloudflared` still running and the time limit not reached; a `stop()` during a start is left as it was. *If wrong:* a `cloudflared` that ends just after registering shows as a failed start (Try again).
78. **R-f17:** No fallback to the older job call; the new process is checked to be in the job, else ended and refused. *If wrong:* where Windows will not nest the job, Go Live says the link's program is blocked.

**Step 3: recording, settings, tray, key editor and Corner HUD import**
1. **R7.1:** Right-click keeps its menu, with `Settings…` first. *If wrong:* one more click to the settings window.
2. **R7.2:** Recordings are 16-bit with dither, CD quality, about 660 MB an hour. *If wrong:* 24-bit would take half as much again, for detail below the limiter's noise.
3. **R7.3:** The footer's input name moves to the settings window, making room for LIVE and REC. *If wrong:* the input name is one window away.
4. **R7.4:** The Corner HUD's macro-key settings turn MiniDJ's macro keys on; its keypad on/off maps to MiniDJ's keypad switch. *If wrong:* you flip one setting.
5. **R7.5:** The no-numpad preset is armed by Ctrl+Alt+F12 and its letters act as keypad keys. *If wrong:* while armed, Ctrl+Alt+letter (AltGr on many European layouts) cannot type its character; disarming gives it back.
6. **R-r1:** The core copies the program bus after the limiter into a 4 s ring; a worker dithers it to 16-bit chunks and the main process writes the file. *If wrong:* about 192 KB a second over IPC; a main process 4 s behind would lose audio and the log would say so.
7. **R-r2:** Recording is independent of streaming: its own ring, command and message. *If wrong:* two ring writes per block where one could do (about 0.02 ms each).
8. **R-r3:** Files are `MiniDJ <date> <time>.wav` in local time, with ` (2)` when taken and `part 2` past 3.5 GiB. *If wrong:* a set over about five hours is two files; two starts in the same second get a number.
9. **R-r4:** The header's sizes are updated every 10 s with a background sync; plain writes between. *If wrong:* a power cut can lose the last ten seconds; a MiniDJ crash loses only the header's last ten seconds.
10. **R-r5:** Stop is immediate: the file closes at once and the last 0.15 s or less in flight is not written. *If wrong:* a recording ends a fraction of a second early.
11. **R-r6:** A restarted sound engine goes on recording into the same file; the time it was down is missing. *If wrong:* the file is shorter than the clock by that gap, with a join where it restarted.
12. **R-r7:** Recording's controls are the tray, HUD menu, the HUD's REC mark (a button), the settings window and an unassigned `record_toggle` action. *If wrong:* a stray click on REC starts a recording, and a second stops it.
13. **R-r8:** The settings window is one framed window with sections from a registry, every control live, no Save or Cancel. *If wrong:* a change cannot be cancelled, only set back.
14. **R-r9:** One validated patch command: a patch is applied whole or ignored whole. *If wrong:* any MiniDJ page can set any setting (all pages are MiniDJ's own).
15. **R-r10:** The key editor is the guide's keypad picture with a line per layer and an inspector; duplicates are marked, never refused. *If wrong:* a whole layer is read one key at a time.
16. **R-r11:** The three tap steps and three big moves are settings, and labels follow them. *If wrong:* six sliders more; the guide's labels change with the steps.
17. **R-r12:** Macro keys have a table of their own and no layers; one pressed under `*` does its own action and does not spoil `*`'s tap. *If wrong:* a macro key cannot have a `*` variant.
18. **R-r13:** The hook knows Home and F13 to F24, reported only when in the table with exact modifiers. *If wrong:* Ctrl+Shift+Home or Ctrl+F13 pass through to the game.
19. **R-r14:** The output device is chosen by name, never the cable; the Windows default plays while it is missing; names are never logged. *If wrong:* two devices with the same name cannot be told apart.
20. **R-r15:** The apps list is Windows' sound sessions, refreshed every 3 s while the settings window is open. *If wrong:* an app that has made no sound since it started is not listed; a helper runs every 3 s.
21. **R-r16:** The Corner HUD is copied on first run and from a `Copy from the Corner HUD…` button. *If wrong:* none for friends (no file, no button); one more button for the owner.
22. **R-r17:** The import maps as in the design's table: `small` becomes compact, an unassigned `/` becomes Reset all, the `*` layer stays at defaults, and what cannot be copied is said. *If wrong:* a `/` you cleared on purpose gets Reset all.
23. **R-r18:** A set `music_ctrl_num_actions` also turns macro keys on. *If wrong:* Ctrl with keypad keys is kept from other apps even with Num Lock on; one switch turns it off.
24. **R-r19:** A running Corner HUD is found by its mutex 5 s and 60 s after start and said once ever. *If wrong:* a Corner HUD started over a minute after MiniDJ is not mentioned in that run.
25. **R-r20:** Start with Windows is Electron's login item named `MiniDJ`, corrected at start in a packaged app and removed by an uninstall, not an upgrade. *If wrong:* if you switched it off in Task Manager, Windows keeps it off while the setting reads on.
26. **R-r21:** New state fields are optional, new settings default when absent, the version stays 2. *If wrong:* none known.
27. **R-r22:** The settings window wears the HUD's look, importing its styles and overriding only scrolling and background. *If wrong:* a later change to the HUD's base rules reaches the settings page too.
28. **R-r23:** The no-numpad preset stays in this step, in its own wave, switched off at every launch. *If wrong:* one task that could have waited; friends without a numpad cannot mix until it lands.
29. **R-r24:** Other steps add their own settings sections; this step builds none. *If wrong:* until a step adds its section, its settings stay where that step put them.
30. **R-r25:** The settings window does not forward keys. *If wrong:* off Windows, keypad keys typed in it do not reach the music.
31. **R-r26:** One recordings folder, `Music\MiniDJ\Recordings`, no choice. *If wrong:* a user who wants another folder moves files by hand.
32. **R-r27:** A failed recording says so once: a message box with the reason; REC goes back to off; the reason stays in settings. *If wrong:* a message box can appear over a game in the rare case of a full disk.
33. **R-p1 (recording):** This plan builds the Loops and Go Live sections and the `cloudflared` credit, since those steps came before the settings window. *If wrong:* if those steps added their own sections, two would show; one line removes it.
34. **R-p2 (recording):** Recording has its own engine message rather than a name on the streaming tap message. *If wrong:* two message kinds where one could do.
35. **R-p3 (recording):** The Go Live group sits second in the tray and right before the recording item in the HUD menu. *If wrong:* order only; each is one line.
36. **R-p4 (recording):** The large footer's hint gives way while a mark is lit. *If wrong:* the hint is not shown while recording or live.
37. **R-p5 (recording):** New message boxes and opened addresses go through test-mode seams. *If wrong:* the native box itself is not exercised by the app tests.
38. **R-p6 (recording):** Corner HUD import details: a present G-key list clears the F13-F24 keys it omits, only keys the file speaks of are changed, `*` and Enter layers are untouched, the dragged position is not copied. *If wrong:* your own `*`-layer changes survive an import you expected to reset them.
39. **R-p7 (recording):** `Restore the default feel` restores the six steps too. *If wrong:* a user who wanted only the timings back sets the steps again.
40. **R-p8 (recording):** Ctrl+Alt+F12 and the letter chords need the keypad switch on. *If wrong:* with the keypad switched off the letters cannot be armed either.
41. **R-p9 (recording):** The WAV writer writes at fixed positions only. *If wrong:* none known.
42. **R-p10 (recording):** A patch may name only keys the settings have, at every depth. *If wrong:* a future setting with free-form keys needs a whole-value patch.
43. **R-p11 (recording):** The engine warns about lost recorded frames at most once every 10 s. *If wrong:* the log shows the count growing in 10 s steps.
44. **R-p12 (recording):** The thresholds that ease long moves stay at 4 filter positions and 12 dB whatever the step sizes. *If wrong:* a big step of 12 positions takes 0.15 s.
45. **R-p13 (recording):** The sliders' steps are fixed (0.01, 0.05, 0.5 s for timings; 0.01 dB; 0.5 dB big moves; whole filter steps; 1 % opacity). *If wrong:* a value between two steps can only be typed into `settings.json`.
46. **R-p14 (recording):** A recording's time is whole seconds, and the bus carries a recording state from the start so REC reads off before any recording. *If wrong:* none known.
47. **R-p15 (recording):** The runner's uninstall and upgrade checks write MiniDJ's sign-in entry themselves first. *If wrong:* the entry those steps remove or keep is the test's, not the app's.
48. **R-p16 (recording):** The Go Live section offers 128 to 320 kbps, the streaming step's range, not 510. *If wrong:* none; the streaming step refuses 510.
49. **R-p17 (recording):** The other steps' sections send what those steps' own controls send. *If wrong:* none known.
50. **R-p18 (recording):** The bus forgets the engine's device lists when the engine goes. *If wrong:* the Sound section is empty for the second or two a restarting engine takes.
51. **R-p19 (recording):** The key editor opens with `9` chosen. *If wrong:* one click to choose another key.
52. **R-p20 (recording):** Sections are unit-tested by rendering them with React's own server renderer. *If wrong:* none known; app tests cover clicks.
53. **rec-w1-a/1 (rec-w2-a/2):** Commit trailers use the brief's attribution line verbatim, not the session reminder's. *If wrong:* amend two commit messages.
54. **rec-w1-a/2:** After a part rollover, a failure finishing the old file propagates and no new part is opened. *If wrong:* recording stops on a full disk, as intended.
55. **rec-w1-a/3:** The background sync callback ignores errors and may fire after close. *If wrong:* none worth naming (cost inferred).
56. **rec-w1-b/1:** Action labels match step-driven ids by pattern, not a table. *If wrong:* a future id fitting the pattern but not following a step would need an exception.
57. **rec-w1-b/2:** Step amounts are rounded to at most two decimals with no trailing zeros. *If wrong:* half-cent float edge cases round by float value.
58. **rec-w1-b/3:** Applying a patch deep-copies its values so the result shares nothing with the patch. *If wrong:* a little extra copying per patch.
59. **rec-w1-d/1:** The helper's "is a keypad key" test is an exhaustive match, so a new key id will not compile until decided. *If wrong:* none; a few more lines.
60. **rec-w1-d/2:** Key names are matched exactly (F13 to F24 with exactly two digits). *If wrong:* an odd hand-typed spelling is refused.
61. **rec-w1-d/3:** Proof P21 sits right after P20 in the proof list, as the plan says. *If wrong:* order only.
62. **rec-w1-d/4:** The new helper tests sit beside their siblings, clear of the places the freeze parcel edits. *If wrong:* none; position only.
63. **rec-w1-d/5:** The helper's F-key sender clamps 13 to 24, so it never panics. *If wrong:* none.
64. **rec-w2-a/1:** The plan's tests for those tasks were written after the code in one pass, not red first. *If wrong:* none worth naming (same tests, same result).
65. **rec-w2-b/1:** The long-dial-move threshold gets its own constant (4), separate from the big filter step. *If wrong:* none in behaviour; one more named constant.
66. **rec-w2-b/2:** The music channel sanitises the steps it is given at construction, as for later changes. *If wrong:* one small object made at construction.
67. **rec-w2-b/3:** A `steps` message without steps is ignored, as the existing `feel` message is. *If wrong:* a payload-less message keeps the current steps (no sender sends one).
68. **rec-w2-b/4:** The record ring is validated with the core's existing ring check; the writer is made before state changes. *If wrong:* a hand-made short ring would fault the processor, which the host rebuilds.
69. **rec-w2-b/5:** In the engine config, `output` is any non-empty string and `record` any whole number of at least 1. *If wrong:* a whitespace-only device name would count as a missing device; the Windows default plays.
70. **rec-w2-b/6:** The worklet's steps option is optional and falls back to the defaults. *If wrong:* none known.
71. **rec-w3-a/1:** The bus applies a settings patch with a direct put (only when different) instead of an update. *If wrong:* none (same stored result).
72. **rec-w3-a/2:** The bus listens to the engine's record and devices messages before the engine side is merged. *If wrong:* none worth naming (cost inferred).
73. **rec-w3-b/1:** Home and F13 to F24 are forwarded from MiniDJ's own windows with default prevented; the tracker decides what acts. *If wrong:* plain Home does nothing of its own in the HUD and guide, where it never did.
74. **rec-w3-b/2:** The press tracker reads a macro key's modifiers as it reads the keypad's: only Ctrl, Alt, Shift and Win count. *If wrong:* nothing known; the hook sends no other bit.
75. **rec-w3-b/3:** The tracker's macro-key helpers (key lookup, modifier table, membership test) are internal additions beyond the plan's interface. *If wrong:* nothing; they are internal exports.
76. **rec-w3-b/4:** Macro keys need the keypad switch on in the app as in the hook, pinned by a test. *If wrong:* macro keys wanted with the keypad switched off would need an exception in both gates.
77. **rec-w3-d/1:** "Separate Ctrl + keypad assignments" is listed as not copied only when that map exists and differs from the main one. *If wrong:* one extra or missing line in the not-copied list.
78. **rec-w3-d/2:** The import works on a copy of the base settings, leaving the original unchanged. *If wrong:* none known.
79. **rec-w3-e/1:** A sound engine rebuilt after an error is given the same record ring again, not a fresh one. *If wrong:* the rebuild would have to restart the worker too.
80. **rec-w3-e/2:** A `record` command for the session already being recorded changes nothing. *If wrong:* a main process that reused an id for a new session would get no fresh ring.
81. **rec-w3-e/3:** A `record` id that is not a whole number from 1 is ignored; an `output` label that is not a non-empty string means the Windows default. *If wrong:* none known.
82. **rec-w3-e/4:** The lost-frames warning's "last warned" count resets when the core's count goes down, not at hand-over; the 10 s spacing is kept. *If wrong:* the first warning for a new ring can come 21 ms late.
83. **rec-w3-e/5:** A failed output switch for a chosen device ends on the Windows default. *If wrong:* one more switch after a failure.
84. **rec-w3-e/6:** A failing device listing counts as no devices; the Windows default plays; the warning is said once per distinct error. *If wrong:* during a failing listing the window shows no devices.
85. **rec-w3-e/7:** Output warnings name the error by its name only, since a message can carry the device id. *If wrong:* a less detailed log line.
86. **rec-w3-e/8:** A recorder worker that throws is warned about once and left running; a start that cannot make its ring or worker starts nothing. *If wrong:* a dead recorder is noticed in the log rather than recovered; the music is never touched.
87. **rec-w3-e/9:** The sink in use is read from the audio context, not kept in a variable. *If wrong:* none known.
88. **rec-w3-e/10:** The recorder worker does not check the ring's shape itself, as the host is its only sender. *If wrong:* none known; a bad ring would throw into the worker's handler.
89. **rec-w4-a/1:** Sliders and choices take an optional plain-words note line under the label. *If wrong:* none for callers; a reviewer may count it as beyond the interface.
90. **rec-w4-a/2:** A slider shows the hand's value until the stored value matches, then the stored value 1 s after the hand stops; a pending value is sent on page hide. *If wrong:* with a slow main process the thumb jumps back and forward once.
91. **rec-w4-a/3:** Apps tick boxes show a tick at once and return to the stored list once it matches, or after 1 s. *If wrong:* a refused tick shows for up to a second.
92. **rec-w4-a/4:** The Corner dropdown adds `Where you dragged it` while a dragged position exists. *If wrong:* one option more than the plan lists, only after a drag.
93. **rec-w4-a/5:** A stored monitor beyond the displays is offered as `Monitor N (not connected)`. *If wrong:* none known.
94. **rec-w4-a/6:** Without an apps list a chosen app's row has no note, and "unlisted" shows only once the info says so. *If wrong:* rows without a note on PCs without the helper.
95. **rec-w4-a/7:** A chosen output is marked `(not connected)` only once the info has arrived. *If wrong:* a missing device is unmarked for the fraction of a second before info arrives.
96. **rec-w4-a/8:** The Sound section's two device dropdowns take the row's whole width. *If wrong:* those dropdowns do not line up with other sections' controls.
97. **rec-w4-a/9:** The routing switch shows off and disabled while not set up, and the apps list is dimmed while routing is off. *If wrong:* none known.
98. **rec-w4-a/10:** The settings page scrolls inside its main area with the sidebar fixed. *If wrong:* none known.
99. **rec-w4-a/11:** The page sets a dark colour scheme and accent colour so scrollbars, lists and tick boxes stay in the look. *If wrong:* Chromium picks the tick mark's own colour.
100. **rec-w4-a/12:** A toggle's note is a paragraph after the button, not inside it. *If wrong:* none known.
101. **rec-w4-a/13:** The settings window's words beyond the plan's quoted strings (intros, group headings, notes) were written by the builder in plain language. *If wrong:* wording only.
102. **rec-w4-a/14:** Only the log path and the recording line are selectable text. *If wrong:* none known.
103. **rec-w4-a/15:** Controls share a column of 228 to 300 px, and below 760 px the sidebar narrows; everything fits 700 x 520. *If wrong:* none known.
104. **rec-w5-a/1:** The Music folder falls back to `Music` in the home folder if Electron cannot find it. *If wrong:* on such a machine recordings go there instead of MiniDJ failing to start.
105. **rec-w5-a/2:** The HUD menu's two Windows settings pages go through the same test seam for opened addresses. *If wrong:* in a runner test those pages are recorded instead of opened.
106. **rec-w5-a/4:** Windows ending the session does not stop a recording (later replaced by rec-review/I-2). *If wrong:* a recording cut off by a Windows restart keeps what was written but its header can be up to 10 s behind.
107. **rec-w5-b/1:** The Enter layer is left out of the key editor until a later task, behind one list entry. *If wrong:* until then the editor neither shows nor changes the Enter layer.
108. **rec-w5-b/2:** While the Enter layer is hidden, duplicates are counted only among shown slots; Restore the default keys still restores it. *If wrong:* a duplicate with an Enter-layer slot goes unmarked for a while.
109. **rec-w5-b/3:** The layer key leading each line is shown in ivory bold, and the line reads like `* Highs +6 dB`. *If wrong:* styling only.
110. **rec-w5-b/4:** A key's layer rows follow the layer order in both the cap and the inspector. *If wrong:* on Enter's key the note comes before "Hold * then press".
111. **rec-w5-b/5:** Key editor layout: inspector 184 to 212 px beside the keypad, cap text 13/12/10 px, macro dropdowns two to a row. *If wrong:* looks only.
112. **rec-w5-b/6:** Restore the default keys moves keyboard focus only when used from the keyboard. *If wrong:* General's confirmation behaves differently for keyboard users.
113. **rec-w5-b/7:** The key editor's words beyond the plan's strings (intro, macro switch note) were written by the builder. *If wrong:* wording only.
114. **rec-w5-b/8:** Caps carry `aria-pressed` and the keypad is a labelled group; the Num cell has no cap id. *If wrong:* none known.
115. **rec-w5-b/9:** The chosen key survives settings changes but returns to 9 when the section is shown again. *If wrong:* one click after switching sections.
116. **rec-w6/1:** The recording wiring's imports sit in their own block, to keep clear of the updates parcel. *If wrong:* none.
117. **rec-w6/2:** The first-run box is sent after the streaming wiring, not right after the HUD is made. *If wrong:* none known; the box comes a few statements later.
118. **rec-w6/3:** Every message box the wiring shows ends with a catch and a console warning. *If wrong:* none.
119. **rec-w6/4:** The Corner-HUD-running box options are passed as a copy with its own buttons array. *If wrong:* none.
120. **rec-w6/5:** The two Corner HUD log lines are named once as constants, shared by first run and the button. *If wrong:* none.
121. **rec-w6/6:** The spec's adaptation to the Enter-layer task is in the merge commit, not a third commit. *If wrong:* it could be split into its own commit with the same content.
122. **rec-w7-a/1:** One commit trailer used the later system reminder's attribution line instead of the brief's. *If wrong:* amend the two trailers.
123. **rec-w7-b/2:** The HUD test has a test-only stand-in recorder because recording was not yet wired at that base (now dead). *If wrong:* about 15 lines of test to delete.
124. **rec-w7-b/3:** The LIVE mark is placed in the row by styling rather than editing the mark's own code, while a streaming fix wave ran. *If wrong:* a small styling override to remove (cost inferred).
125. **rec-w7-b/4:** "Lit" means REC on or Go Live not off, so the footer hint also gives way during GOING LIVE and NO LINK. *If wrong:* no hint while those marks show.
126. **rec-w7-b/5:** REC also shows on the compact line while STARTING. *If wrong:* a few more characters on that line.
127. **rec-w7-b/6:** The REC mark has a hover tooltip (Start recording or Stop recording). *If wrong:* one attribute.
128. **rec-w7-b/7:** The REC mark uses tabular figures so its width does not jitter as seconds tick. *If wrong:* none known.
129. **rec-w7-c/1:** The settings page test file is left to Task 6.1 to avoid an add/add conflict. *If wrong:* none known.
130. **rec-w7-c/2:** The Loops section sends the HUD menu's own loop-end and latch commands, not a patch. *If wrong:* none known.
131. **rec-w7-c/3:** The DJ name box sends on losing focus or Enter, takes at most 40 characters, and cleans the name. *If wrong:* a name with many emoji may be cut shorter than expected (cost inferred).
132. **rec-w7-c/4:** The listener limit reads `1 listener` or `N listeners`. *If wrong:* wording only.
133. **rec-w7-c/5:** A line under the listener limit states the upload it would use, from the same arithmetic as the panel. *If wrong:* none known (cost inferred).
134. **rec-w7-c/6:** The settings page gets a text box style in the same look, its text selectable. *If wrong:* none known.
135. **rec-w7-c/7:** The listener-limit value keeps a fixed width so its slider track does not change width. *If wrong:* that track is 13 px shorter than other sliders'.
136. **rec-w7-c/8:** A switch's focus ring goes round its whole row, note included, changing General, Apps and Keys switches too. *If wrong:* looks only.
137. **rec-w7-c/9:** The Loops and Go Live intros and notes were written by the builder in plain words. *If wrong:* wording only.
138. **rec-w7-c/10:** The `cloudflared` credit is a plain line with no link. *If wrong:* one more line if a link is wanted later.
139. **rec-w8-a/1:** The letter-chord proof is P24, since P23 was taken by keys held together. *If wrong:* a renumbering in the hand-over text.
140. **rec-w8-a/4:** A letter's or F12's modifiers are read only when the chords are on. *If wrong:* none known.
141. **rec-w8-a/5:** The chords keep exactly Ctrl+Alt; K1 and K4 stay for keypad keys. *If wrong:* Ctrl+Alt+Shift with a letter reaches the program in front.
142. **rec-w8-a/6:** The letter chords take no part in the hook's `*` and Enter layers. *If wrong:* on a keyboard with a numpad, an unassigned keypad key reaches the game while a G chord is held.
143. **rec-w8-a/7:** `alt+ctrl+q` stays a valid `test sendkeys` token. *If wrong:* none.
144. **rec-w8-a/8:** The letters wire-format function lives beside the key line function so it is unit-tested on Linux. *If wrong:* none.
145. **rec-w8-b/1:** The letter on a key cap sits on the name line in the legend's grey through a token-based inline style. *If wrong:* a 14 px ivory line of its own under the name.
146. **rec-w8-b/2:** The preset's switch sits in its own `Letter keys` group after macro keys and before Restore the default keys. *If wrong:* placement only.
147. **rec-w8-b/3:** A press with the letter mark needs only the switch on and the source available. *If wrong:* none known.
148. **rec-w8-b/4:** When a helper ends while armed, the source says `false` after "unavailable" and before releases of held keys. *If wrong:* none known.
149. **rec-w8-b/5:** The key service forgets the armed state at stop. *If wrong:* none known; stop happens only at quit.
150. **rec-w8-b/6:** Num Lock coming on lifts held letter chords along with everything else. *If wrong:* a chord held while switching Num Lock on stops at once.
151. **rec-w8-b/7:** With both armed, the badge reads `LETTER KEYS ARMED`, not `KEYPAD ARMED`. *If wrong:* wording only.
152. **rec-w8-b/8:** The helper key source's `letters` option defaults to false. *If wrong:* none.
153. **rec-w8-b/9:** The fake helper answers a non-boolean `letters` with an error line and keeps the last configuration. *If wrong:* none for the app.
154. **rec-w8-c/1:** The five new installed-app tests go after the keys-held-together test. *If wrong:* nothing; each test stands alone.
155. **rec-w8-c/2:** The installed-app step's limit is 62 min, 6 over its tests' 56. *If wrong:* a minute either way.
156. **rec-w8-c/3:** The job's limit grows by the same 10 minutes (100 to 110), not to the literal sum of step limits (later superseded by R-c-ci2). *If wrong:* a long run's later steps could be cut off.
157. **rec-w8-c/4:** After an upgrade the check compares both sign-in values with what the script wrote, not just that they exist. *If wrong:* a reformatted entry would fail it.
158. **rec-w8-c/5:** The runner script prints the sign-in entry in every action. *If wrong:* one log line per state print.
159. **rec-w8-c/6:** A missing registry key is made only after checking it is missing. *If wrong:* none.
160. **rec-w8-c/7:** Uninstall writes the entry right before the uninstaller starts. *If wrong:* none.
161. **rec-w8-c/8:** The commit carries a body under the plan's subject line. *If wrong:* none.
162. **rec-review/I-2:** The session-end path finishes the recording before it returns (replacing rec-w5-a/4). *If wrong:* at Windows shutdown a slow disk could still leave the header short (cost inferred).
163. **rec-review/M-1:** A new sound engine is asked to record again on its first report. *If wrong:* a record command lost while the engine window loads would leave recording silent (cost inferred).
164. **rec-review/M-8:** File calls of a recording are asynchronous and in order, keeping fixed-position writes. *If wrong:* none worth naming (cost inferred).
165. **F-1:** "Another input" goes by the input setting, also in a test run. *If wrong:* a typed setting naming the cable other than the two usual names counts as another input.
166. **F-2:** 2 s without sound on a running chosen device counts as a failure. *If wrong:* a device slow to start is marked not working until the next device change.
167. **F-3:** Any device change Windows reports retries the chosen device, with no back-off. *If wrong:* a device that keeps failing gives a short gap at each retry.
168. **F-4:** The input's name stays in the engine state inside the main process and is stripped from the app state. *If wrong:* the name is held in main-process memory, never logged or saved.
169. **F-5:** The engine re-asks only for the recording after a new window loads. *If wrong:* Play on, step and feel changes made while it loads wait for the next change.
170. **F-6:** A release-all keeps passed letters. *If wrong:* after a desktop switch ate a passed letter's key-up, its next press cannot be a chord.
171. **F-7:** A stop waits at most 1 s for every file still closing before quitting gives the music back. *If wrong:* on a slower disk at quit the header can be up to 10 s short.
172. **F-8:** 30 s of sound waiting for the disk stops the recording as "could not be written". *If wrong:* a disk that comes back after a longer pause loses the rest of that recording.
173. **F-9:** G-key names in the Corner HUD file that are not F keys are left out of its message. *If wrong:* such a name goes unmentioned.

**Step 4: updates and the Windows runner tests**
1. **R-u1 (R8.1):** Updates use electron-updater 6.8.11 with GitHub releases of the repository; builds still publish nothing. *If wrong:* one more pinned dependency (about 1 MB); GitHub sees each copy's address at each check.
2. **R-u2:** First check 60 s after start, then every 6 h, plus Check for updates; whole downloads only. *If wrong:* a friend hears of a release up to 6 hours late; each update downloads the whole installer (about 110 MB).
3. **R-u3:** An update is trusted by the SHA-512 in the release's `latest.yml` over HTTPS; no publisher check or signature of our own. *If wrong:* whoever can publish a release can put code on every installed copy, the same trust friends give installers today.
4. **R-u4 (R8.2):** An update installs on Restart to update or at the next ordinary quit; never at a `--quit` or when Windows ends the session. *If wrong:* a friend who only ever shuts Windows down runs the old version.
5. **R-u5:** Update Setup is silent, asks nothing, keeps every decision on record, and never installs VB-CABLE. *If wrong:* a friend who said no to the cable is not offered it again by an update; no progress window during the half-minute install.
6. **R-u6:** One menu item in the tray and HUD menus and " · update ready" on the tooltip; no boxes or notifications. *If wrong:* a friend who never opens a menu learns of an update only when it installs at their next quit.
7. **R-u7:** "Nothing published" counts as up to date; other failures show "Update check failed · try again", each logged once per run. *If wrong:* a broken release shows only as that menu item and a log line.
8. **R-u8:** In test mode updates are off unless a feed or stand-in is given; before an update's Setup starts MiniDJ removes every `MINIDJ_` variable from its environment. *If wrong:* none for users; a test relying on Setup inheriting one would not get it.
9. **R-u9 (R8.3):** The runner's newer version is the next patch version with `-e2e`; restart-to-update in fresh and declined, update at quit in preinstalled. *If wrong:* about 5 more minutes in the installer job and 3 to 5 per e2e leg.
10. **R-u10:** `test freeze` suspends every thread of every `MiniDJ.exe` for a set time, only in a test run. *If wrong:* one more test command in the shipped helper.
11. **R-u11:** Fail-open tests (quit, kill, freeze), each with an app playing and one started afterwards, timed in 20 ms windows in both managed legs. *If wrong:* 4 to 5 minutes more per managed leg.
12. **R-u12:** A beat more than 3 s after the last one checks the guard at once. *If wrong:* one process check after every sleep or stall of MiniDJ.
13. **R-u13:** Build 1 is version 0.2.0. *If wrong:* one line; preview users install Build 1 by hand once.
14. **R-u14:** The quick tunnel test stays the streaming step's; this step leaves its place in the lists, time limit and table. *If wrong:* the table is complete only once the streaming runner test is green.
15. **R-u15:** No update UI is drawn in the HUD, and the update state stays out of the app state. *If wrong:* a HUD mark later needs the state passed to the renderer (one field and its tests).
16. **R-u16:** The managed legs put the main build back after the update step. *If wrong:* about half a minute and one more silent Setup per managed leg.
17. **R-u17:** Every copy sends the same fixed all-zero staging id, not electron-updater's random one. *If wrong:* staged roll-outs, which MiniDJ does not use, could not tell copies apart.
18. **R-u18:** Whether an update installs at a quit is decided when that quit's shutdown steps end, by the first quit to reach that point. *If wrong:* such an update installs one quit later.
19. **R-u19:** A check that settles with no answer, and an updater that cannot load, count as failures so the menu never stays greyed. *If wrong:* none worth naming.
20. **R-u20:** "No MiniDJ was started" after an update at quit is read from MiniDJ's log, plus no `MiniDJ.exe` running 5 s after install. *If wrong:* a MiniDJ that started and died before its first log line would go unseen.
21. **R-u21:** Fail-open schedule: P stops after MiniDJ goes, L starts later, recordings run long, and each measurement first shows silence where it begins. *If wrong:* another schedule means changing three numbers.
22. **R-u22:** Updater warnings are logged as `Update: the updater warned: …`, each distinct one once per run. *If wrong:* a reworded log line.
23. **upd-w12-A/1:** A later session end that undoes an ordinary quit's install also logs "stays downloaded: Windows is ending the session". *If wrong:* the log's last word would be a false "installs as MiniDJ quits".
24. **upd-w12-A/2:** An updater that finishes loading after MiniDJ began to quit is dropped, and the state goes back. *If wrong:* a fresh updater would keep install-at-quit on after the quit was decided.
25. **upd-w12-A/3:** `checkNow()` returns at once while an earlier check is unfinished. *If wrong:* a false "ended without an answer" could be logged.
26. **upd-w12-A/4:** For Restart to update, the version is marked installing just before the install call, so an error event is logged as "could not start Setup". *If wrong:* a failed Setup start would go unlogged.
27. **upd-w12-A/5:** An updater event without a version shows `?`; a progress event without a finite number is ignored. *If wrong:* a menu reading `Restart to update to ?` in a malformed case.
28. **upd-w12-A/6:** Exceptions from listeners, quit requests or event handling are caught and reported with a console warning, never passed into the updater or the quit. *If wrong:* a bug would be logged instead of surfacing.
29. **upd-w12-A/7:** Stopping then starting the update schedule starts it again. *If wrong:* none.
30. **upd-w12-A/8:** The menu shows the version and percentage as the service keeps them. *If wrong:* none for states the service makes.
31. **upd-w12-A/9:** Inserting before quit into an empty menu puts the separator first. *If wrong:* a menu starting with a separator (not reachable today).
32. **upd-w12-A/10:** An empty `MINIDJ_FAKE_UPDATER` or `MINIDJ_UPDATE_URL` counts as not given. *If wrong:* none.
33. **upd-w12-A/11:** The stand-in updater's download promise resolves with an empty list. *If wrong:* none; nothing reads it.
34. **upd-w12-A/12:** The stand-in counts the update as downloaded before announcing it, and a failed record write at quit is caught. *If wrong:* a throw inside the quit event could disturb the quit.
35. **upd-w12-A/13:** The stand-in looks at install-at-quit only at the quit. *If wrong:* none; the service never turns it back on once off.
36. **upd-w12-B/1:** A clock that throws is logged once and counts as "not late", so the tenth beat still checks the guard. *If wrong:* a check on every beat if the clock keeps failing.
37. **upd-w12-B/2:** The late check reads the clock right after the beat is written. *If wrong:* nothing measurable.
38. **upd-w12-B/3:** Each freeze pass takes one process-and-thread snapshot and finds processes by name again. *If wrong:* a reused process id could be frozen (cost inferred).
39. **upd-w12-B/4:** Threads are opened with suspend/resume plus synchronise rights. *If wrong:* a failed resume could not be told from an ended thread.
40. **upd-w12-B/5:** A live thread that cannot be resumed fails the command after every other thread is resumed. *If wrong:* a partly frozen MiniDJ would pass as a clean thaw.
41. **upd-w12-B/6:** The freeze command asks for the test-mode refusal again itself, besides `main.rs`. *If wrong:* none; the gate cannot be dropped unnoticed.
42. **upd-w12-B/7:** `main.rs`'s gate is a pure, unit-tested function. *If wrong:* nothing.
43. **upd-w12-B/8:** The frozen and resumed lists name only processes where a thread was suspended or resumed. *If wrong:* a process found but not frozen is not listed.
44. **upd-w12-B/9:** A failure to print the `frozen` line resumes everything at once and fails. *If wrong:* a freeze whose output nobody reads ends early.
45. **upd-w12-B/10:** The `resumed` line's milliseconds are the wall-clock difference, floored at 0. *If wrong:* a wall-clock step during the freeze shows in the figure.
46. **upd-w12-B/11:** Both output lines are built with the same JSON helper as other helper output, so keys come out alphabetically. *If wrong:* none; consumers parse JSON.
47. **upd-w3-a/1:** The updater is cast to the narrow interface through `unknown` (later shown unnecessary: the types fit, cast removed in review M3). *If wrong:* a type mismatch would be hidden.
48. **upd-w3-c/1:** The e2e job's own limit stays at 100 minutes in that task. *If wrong:* a fresh-leg run where many tests hang could be cut at 100 minutes (later raised, see upd-w5/1).
49. **upd-w3-c/2:** The three new test titles go after the `$sleep` entry in both lists. *If wrong:* none.
50. **upd-w4/1:** The session-end handler's early return now flushes the log. *If wrong:* one synchronous log append at session end.
51. **upd-w4/2:** The update block in `index.ts` sits right after the HUD test-bridge lines, not at the end of the ready callback. *If wrong:* moving one block.
52. **upd-w4/3:** The update imports go in their own block between the Streaming and Recording blocks. *If wrong:* a trivial merge conflict.
53. **upd-w4/4:** The quit command and before-quit rely on the ordinary-quit default. *If wrong:* none.
54. **upd-w4/5:** One app test was added pinning that an update finishing during an ordinary quit's steps installs at that quit. *If wrong:* one more app test of about 6 s.
55. **upd-w4/6:** The update schedule is not stopped when a quit begins (later fixed in review M5 and F1). *If wrong:* one stop line at the start of the quit.
56. **upd-w5/1:** The e2e job's limit is 210 minutes, above the sum of its steps' limits, so result uploads are never cut off. *If wrong:* a run where every step hung would hold the branch's next run for up to 210 minutes (later R-c-ci2: 220).
57. **upd-w5/2:** The installer job keeps the plan's +15 minutes (30 to 45) without that rule. *If wrong:* a very slow runner could end it before the second upload; a re-run fixes it.
58. **upd-w5/3:** The feed check requires the fixed staging id on every request, not "the fixed id or none". *If wrong:* a request with no header would fail an update test.
59. **upd-w5/4:** The update test's cleanup clears the player's route before stopping the tone. *If wrong:* none; the clear is idempotent.
60. **upd-w5/5:** "Check both installers" reports every failure of both folders before exiting. *If wrong:* only the shape of the output differs.
61. **upd-w5/6:** New update helpers and tests sit in their own sections, leaving room for the recording step's tests. *If wrong:* readability only.
62. **F1 (updates fix):** A check already under way when a quit begins goes on; only new checks are refused. *If wrong:* a check asked for just before a quit can still load the updater and download during the steps.
63. **F2 (updates fix):** Time limits are 5 minutes for a check and 10 minutes without word for a download. *If wrong:* on a stalled link the menu says "Update check failed" a little early or late.
64. **F3 (updates fix):** A `--quit` after the steps counts until the app's quit event. *If wrong:* a `--quit` landing during the quit event itself still meets the update's Setup.
65. **F4 (updates fix):** Every helper command is classified by name as a test command or not. *If wrong:* none worth naming.
66. **F5 (updates fix):** The runner's helper calls take test mode from a first argument `test` and lose it otherwise. *If wrong:* a non-test helper call relying on inherited test mode would not get it; none does.

**The controller's own rulings**
1. **R-c-l1:** The loops step gets an independent whole-step review after merge. *If wrong:* one more review seat.
2. **R-c-l2 (I-2):** The beat tracker prefers no tempo to a wrong one: never confident when a non-octave rival scores close. *If wrong:* some songs show no tempo and loop at the fixed length.
3. **R-c-l3 (m-1):** A braked or stopped deck fades back to live on Reset all and when the keys become unavailable; loops keep running. *If wrong:* a brake held through Reset all comes back to live music.
4. **R-c-l4:** The loops fix wave's own regressions get one narrow follow-up fix instead of being parked. *If wrong:* one more agent run.
5. **R-c-l5:** A new stretch is cut through what plays only from a loop head; a roll pressed during a roll from live cuts from the tape. *If wrong:* none worth naming.
6. **R-c-l6:** The tracker's rival check measures each score over the beat and its bar at its best octave, with zero margin: never confidently wrong in the surveys. *If wrong:* a rival just below could slip through on real music; your real-track checklist is the check.
7. **R-c-s1 (I-1):** While live, MiniDJ watches cloudflared's connection and shows link-dropped when there is none for a few seconds. *If wrong:* a short blip shows a warning for a few seconds.
8. **R-c-s2 (I-2):** After a failed Go Live the tray, menu and panel offer Stop the stream, which clears the failure and NO LINK. *If wrong:* none worth naming.
9. **R-c-s3 (I-3):** The listener page's 3 s rebuild applies only to a stall after playing; a new player gets a longer first-fragment allowance with back-off. *If wrong:* a dead stream takes a little longer to show as ended.
10. **R-c-s4 (R-s7 fallback):** The helper starts cloudflared in a job of its own that ends with MiniDJ, because the runner seemed to show cloudflared outliving a killed MiniDJ (later shown to be the test killing the wrong process, R-c-t3; the helper's job stays as a second guard). *If wrong:* Rust work for a case Windows might have covered on users' PCs.
11. **R-c-s5:** On play after a pause, a listener more than about 5 s behind goes to about 3 s behind. *If wrong:* a listener who wanted to stay behind cannot.
12. **R-c-k1:** The HUD menu's macro keys item reads "Macro keys: Ctrl + keypad, F13 to F24" (the recording step's M-9 later added Ctrl+Home: it reads "Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24"). *If wrong:* wording only.
13. **R-c-a1:** Subagents' commits may carry their own session's attribution line instead of the controller's, accepted as accurate. *If wrong:* mixed trailers in the history.
14. **R-c-ui1 (rec-w5-b/3):** An unassigned key shows a dash on its cap in the key editor; the dropdowns say "No assignment". *If wrong:* wording only.
15. **R-c-t1:** The quick-tunnel runner test sends only the forwarded headers Cloudflare lets a client set, and waits out a 429 (20, 40, 60 s). *If wrong:* a longer test when Cloudflare is busy; a 429 over 2 minutes still fails it.
16. **R-c-t2:** Fail-open checks allow for the recorder's 50 ms read slack, and the remembered-route check makes Scream the default again if Windows made the cable default. *If wrong:* none worth naming.
17. **R-c-t3:** The tunnel test kills MiniDJ's own main process, because the process the tool starts is the launch wrapper. *If wrong:* none.
18. **R-c-t4:** When Windows keeps the cable the default for 20 s, the quit and kill tests skip only the remembered-route check and say so. *If wrong:* on such runs the tests do not prove Windows remembered L's route, only that L was back within five seconds.
19. **R-c-r1 (rec-w5-a/3, M-7):** A recording that cannot start shows no message box; the reason goes to state, settings and log. *If wrong:* a user pressing record during a game learns why it did not start only in Settings.
20. **R-c-r2 (rec-w7-b/1):** REC's time goes right after the status word on the compact line, before the loops step's effects. *If wrong:* one line to swap back.
21. **R-c-r3 (rec-w8-a/2, rec-w8-a/3):** The hook passes the decider the release of a chord still held after its preset is turned off, and a letter that passed through keeps passing until released. *If wrong:* none worth naming.
22. **R-c-r4 (I-3):** While the engine listens to an input that is not the cable, routing does not send apps into the cable, and settings say Spotify plays straight to the speakers. *If wrong:* a user cannot have both, which was never possible.
23. **R-c-r5 (I-1):** An output device that fails while still listed makes the engine play on the Windows default at once, marked not working, and the chosen device is retried on a device change. *If wrong:* none worth naming.
24. **R-c-r6 (M-6):** Every fallback gives Spotify back to the Windows default, not the "Play on" device; documented in the README. *If wrong:* during a fallback Spotify plays on the Windows default device.
25. **R-c-r7:** Device names stay out of the log and app state; only the settings window's device lists carry them. *If wrong:* none worth naming.
26. **R-c-r8:** The recording re-review's four minor items are parked for the next build rather than moving the green run's commit. *If wrong:* in rare cases music plays on the default device, or a just-stopped recording loses its last seconds.
27. **R-c-u1:** An update finishing during an ordinary quit's 3 s steps installs at that quit; the updates plan's Review Focus 1 is amended. *If wrong:* it installs one quit earlier than worded.
28. **R-c-u2:** The freeze runner test keeps its 1 to 2 s margin (about 3-4 s against the 5 s limit). *If wrong:* the freeze test may be flaky on a slow runner.
29. **R-c-u3:** Fail-open tests' gap from P's process ending to L's start is 1 s, with Scream silent over its last half. *If wrong:* a second more per test.
30. **R-c-h1:** Every helper `test` command is refused outside a test run, and the runner's calls set test mode. *If wrong:* a missed runner call site fails until fixed.
31. **R-c-ci1:** The Windows workflow runs one proofs run at a time per branch; only the newest waiting push runs next. *If wrong:* an intermediate commit may never get its own Windows run; re-run it by hand.
32. **R-c-ci2:** The e2e job's time limit stays above the sum of its steps' limits (220 minutes against 208). *If wrong:* a rare long wait for the next run.
33. **R-c-d1:** The installer artifact keeps the workflow's 14 days (run #108's until 15 December 2026); the README says so and how the owner makes a new one, instead of changing the workflow, which would need a new run and would not extend run #108's artifact. *If wrong:* after 15 December a friend following the README finds no installer until the owner starts a run (about ten minutes to the installer) or shares a copy.
34. **R-c-d2:** The checklist's new items are 33a, 33b and a line in item 47, so the item numbers that other items and the README refer to stay. *If wrong:* none worth naming.
35. **R-c-d3:** The three other replaced 2026-11-30 plans (streaming, tape-loops-effects, recording-settings) also get a top line naming what replaced them, as the updates plan asked for its own. *If wrong:* none worth naming.
36. **R-c-t5:** The freeze test's "held the cable after the thaw" figure and its 15 s check read MiniDJ's state from before the freeze, so they could not fail; they stay as they are in Build 1, parked as a test fix for the next build, because the take-back itself (the speakers silent within 15 s of the thaw, then MiniDJ hearing the late app) is checked for real and a fix needs a new Windows run. *If wrong:* until fixed, the runner's log prints a hold time that means nothing (the proofs document says so).
37. **R-c-r9:** The engine window's settings, among them the Play on device's name and a chosen input's name, stay on the engine process's command line, where Electron already puts the user-data path (which holds the Windows user name); passing them by message after the window loads is parked for the next build (the recording re-review's out-of-scope note). *If wrong:* a program on the PC that reads process command lines can see those device names while MiniDJ runs; nothing is written to a file or the log.
38. **R-c-d4:** The final hand-over names the rulings most likely to matter and points to this file for all of them, because the full list runs to about 15,000 words. *If wrong:* one file to open for the rest.
39. **R-c-pr1:** An app unticked while MiniDJ holds the cable is sent back to its own device on the next poll (about 2 s), once per process; so is any unticked app found playing into the cable, and letting go clears both (Codex's review of pull request #1). *If wrong:* an app someone routed to the cable by hand in Windows' volume mixer is sent back to its own device while MiniDJ holds the cable.
40. **R-c-pr2:** The blocked-microphone runner test's cable reads may be up to 2 s apart (it was 0.5 s), after run #109 measured a 560 ms gap while no read found the cable on; a cable left on for the 5 s MiniDJ waits for an input would still be seen. *If wrong:* a switch-on shorter than about 2 s could pass unseen on the runner; the routing unit tests still pin that the cable is never switched on while access is denied.
41. **R-c-pr3:** The tunnel runner test gives a brand-new link up to 3 minutes to load, and its request through the tunnel up to 3 minutes, says why each load failed, and has 10 minutes in all (the step 67 minutes, the job 225), after Cloudflare's new links took 10 to 30 s in runs #109 to #111 and once more than 60 s; main's failed leg in run #111 was re-run once. *If wrong:* a run where Cloudflare is really down takes a few minutes longer to fail.
42. **R-c-pr4:** MiniDJ still shows and copies a link as soon as cloudflared has registered it; checking first that the link opens is left for the next build, and the README and the checklist tell friends to wait a minute and reload. *If wrong:* a friend who opens the link in its first moments may see "cannot be reached" for up to a minute.

**Look-ahead (0.2.1)**
1. **R-la1:** The strip's arithmetic is `lookAheadMath.ts`, and a unit test fails when two script files differ only in case. *If wrong:* none worth naming.
2. **R-la2:** During a rejoin loop the strip dims and keeps moving with the point it will return to; it holds still only after a "carry on" loop (the design was amended). *If wrong:* the strip shows the bars after the loop rather than freezing.
3. **R-la3:** The runner's look-ahead test lets its tones end on their own and allows up to two stray 20 ms fragments in each silence check, printing them. *If wrong:* a delay shorter than 40 ms could pass unseen; any real delay fills every window.
4. **R-la4:** The look-ahead runner test runs after "a cable remembered as the default …", and that test allows 5 s for Scream to become the default (MiniDJ's 2 s check plus 2 s). *If wrong:* the cause of Windows keeping the cable the default after the look-ahead test stays unknown.
5. **R-la5:** Main's shutdown fix (pull request #3) was merged into the branch, not rebased onto, because the branch's history was already pushed. *If wrong:* one merge commit more in the history.
6. **R-la6:** The input reader's fade-in of old samples after an input underrun (about -64 to -84 dBFS) is left for later. *If wrong:* a faint trace of earlier sound after a dropout of the cable.

---
**Counts**
- Step 0, preview follow-ups: 18
- Controls and look: 22
- Step 1, loops and effects (with the tape): 63
- Keys held together: 17
- Step 2, Go Live (streaming): 78
- Step 3, recording, settings, tray, key editor, Corner HUD import: 173
- Step 4, updates and runner tests: 66
- The controller's own rulings: 42
- Look-ahead (0.2.1): 6
- Total: 485

**Notes**
- The tape plan's rulings R5.1 to R5.9 are under Step 1, where the loops design keeps them.
- R-c1 to R-c19b and R-pf6 are the controls-and-look plan's own series, not the controller's R-c-… rulings.
