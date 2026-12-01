# MiniDJ loops and effects, with MiniDJ's own versions of the extra effects

Date: 2026-12-01. Status: written to be built. The owner asked for this step to go ahead
without questions, so every point that would have been a question is a ruling at the end
(R-l1 to R-l16), each with what it costs if it is wrong.

This design finishes Build 1 step 5 of the main design
(`docs/superpowers/specs/2026-11-27-minidj-design.md`, sections 5 "How controls feel" and
"Loops and effects on Spotify", 7 "Audio engine" and "The tape", 9 and 13) and adds the owner's
new request. It builds on two plans: `docs/superpowers/plans/2026-11-30-minidj-tape-loops-effects.md`
(the tape plan; its Task 1 is done) and `docs/superpowers/plans/2026-11-30-minidj-controls-and-look.md`
(done). What those decided stands; this document only adds to it and says where it has to bend.

## 1. What this is and why

MiniDJ keeps the last ninety seconds of Spotify on a tape and listens for the beat. This step
makes that useful: loops cut from the tape, loop rolls, a turntable brake, catching up to live,
and the effects the main design promised (echo, reverb, two filter sweeps, a bass kill), all on
the keypad with Enter held, all switched in and out without a click and in time with the music.

The owner then asked for more: "the repo has additional fx that could be cool to have/include".
The repo is the old Corner HUD. Besides the kHs Filter (MiniDJ's filter dial already replaces
it), the Corner HUD could remote-control "loaded effects": up to 48 Kilohearts plug-ins wired
into ELKA, one selected at a time, switched on and off by bypass (`overlay.py`: `fx_slots`,
`active_fx_id`, `apply_effect_bypass`; its example line was `Reverb=4 / Flanger=6`). MiniDJ hosts
no plug-ins and needs nothing else installed, so "include the extra effects" means: pick the
few of those effects a DJ would reach for, build them as MiniDJ's own, and keep the Corner
HUD's way of using them, one chosen effect at a time with one key to switch it on.

Why it matters to the owner: the main design's goal 5 ("loops and effects on Spotify") and the
owner's wish that MiniDJ feels like DJ equipment. DJ mixers carry a small bank of effects of
exactly this kind; the Corner HUD gave the owner a way to reach them, and losing that would be
a step back.

## 2. What exists now

- **Done** (tape plan Task 1): `src/dsp/tape.ts` (the 90 s ring by absolute frame position),
  `src/dsp/beatGrid.ts` (grid arithmetic, the 0.5 s fallback beat), `src/dsp/crossfade.ts`
  (the raised-cosine ramp).
- **Done** (controls and look): faster holds; `/` is Reset all; a held `*` layer of big moves;
  `src/keys/layers.ts` with `KEY_LAYERS`, one rule for both layer keys, Enter's table still
  empty; the hook's Enter bit (16) and `*` bit (32) already keep every keypad key from other
  apps while a layer key is held; the key guide shows the `*` layer as a second line
  (`guide-star-<k>`, 366 × 318); the HUD's own look (tokens `--hot`, `--legend`, `--amber`, …);
  settings version 2.
- **Not built**: everything else in the tape plan (its Tasks 2–11 and their pre-flight
  amendments F1–F39). Their test code and figures were checked against reference code and hold,
  except where the controls-and-look work changed the ground under them (section 6.10).
- The engine today: input → `MusicChannel` (EQ, filter, fader) → limiter. The core reports
  state every 1024 frames. Actions reach the core from the keys, the HUD and tests alike.

## 3. Goals, non-goals and anti-goals

**Goals**

1. Everything in the tape plan: the tape feeding a loop deck (loops of 1/8 to 8 beats, rolls of
   1, 1/2 and 1/4 beat, rejoin and continue, catch-up by key and at a gap, at most 60 s
   behind), the brake, beat following in a worker, echo, reverb, the low-pass and high-pass
   sweeps, the bass kill and the hold latch.
2. Four extra effects of MiniDJ's own: **Flanger, Phaser, Gate and Crush** (R-l1), reached from
   the keypad (R-l2), following the beat where that means something (R-l6).
3. The Enter layer on the shared layer rule, with all fifteen keys assigned; the key guide's
   third line; the tempo and an effects line on the HUD; the loop-end and latch choices in
   the HUD menu.
4. The project's rules hold throughout: no click from any change, no allocation on the audio
   thread in steady state, Spotify never silent because of MiniDJ.
5. A plan the owner's implementers can build in parallel: numbered waves of tasks that touch
   separate files (section 6.10).

**Non-goals**

- Hosting plug-ins, talking to ELKA, Voicemeeter or Kilohearts (the main design's non-goal
  stands). Only the idea of the "loaded effects" carries over.
- Knobs for the effects (rate, depth, mix). Each effect has fixed settings, chosen by ear
  (R-l7). The main design's settings window may add knobs later.
- Two extra effects at once, a menu item to choose the extra effect, or remembering the choice
  between runs (R-l2, R-l4).
- The other items of the main design's section 12.3 (noise riser, sample pads), pitch effects,
  reverse playback, and loops that pause Spotify.
- DJ mode's Enter layer (Build 2).
- New rows on the HUD, or a different size for it.

**Anti-goals (failures even if it works)**

- Any click when an effect, the extra effect, the choice of extra effect, a loop, a roll or the
  brake switches in or out, or when they combine with mute and the clutch.
- An effect that changes the sound at all while it is off.
- A held effect that stays on after its key is released (other than by the latch the user
  asked for), or a layer key reaching the game.
- An effect that leaves the music much louder than it came in.
- Text cut off in the key guide or on the HUD.
- Allocation on the audio thread in steady state.

## 4. Constraints

- The engine runs at 48 kHz in 128-frame blocks; all sound work is plain TypeScript in
  `src/dsp`, unit-tested offline; nothing in `src/` imports a Windows-only module.
- No new dependencies.
- Test hooks only with `MINIDJ_TEST=1`; app tests launch through `tests/support/launch.ts`,
  keep at least about 2 s of timing margin and close the app in `finally`.
- The keypad has sixteen keys and all are taken: thirteen Enter-layer keys are decided
  (section 5 of the main design), and the `*` layer is full but for `/`. Only Enter+`/`,
  Enter+`*` and `*`+`/` are free.
- The guide's labels must fit one 9 px line in a key cell (68 px on Linux's wider fallback
  font); the HUD and guide use only the look's tokens, red for faults alone.
- Runner results go in `docs/windows-proofs.md` with run numbers; documents for the owner in
  plain words; never a model name anywhere.

## 5. Approaches

### Which extra effects

| Approach | For | Against |
| --- | --- | --- |
| **The mixer set: Flanger, Phaser, Gate, Crush (chosen)** | The four colour and rhythm effects every DJ mixer has (Pioneer's Flanger, Phaser, Trans and Crush). All four are in the Kilohearts family the Corner HUD drove (kHs Flanger, Phaser, Trance Gate, Bitcrush), and three are on the main design's own "more effects" list. Each is small, has no tail, can be exactly off at rest and click-free on switching. | Flanger and phaser are cousins. No build-up effect. |
| A build-up set: Flanger, Gate, a noise riser, reverse | More variety. | A noise riser makes sound of its own and needs level handling; reverse belongs to the tape (like the brake) and tangles with loops, continue and catch-up. Twice the work and risk. |
| A large bank, like the Corner HUD's 48 slots | Most choice. | Most of Kilohearts' range (ring mod, frequency shifter, comb, stereo, chorus) is not DJ material; every effect needs tuning and tests; cycling through a long list on a keypad is slow. |

The mixer set gives the most DJ value for the least risk, and stays closest to what the owner
actually used. Ruling R-l1.

### How the keypad reaches them

| Approach | For | Against |
| --- | --- | --- |
| **Choose and hold (chosen):** Enter+`/` picks the next extra effect, Enter+`*` holds the chosen one | Exactly the Corner HUD's model: one effect loaded, one key switches it. Uses two of the three free keys and leaves the decided layout alone. More effects later cost no keys. The HUD always shows which one is chosen. | Up to three presses to reach an effect; two extra effects cannot play together. |
| One key per effect | No choosing. | Only three free keys, one of them on the big-move layer: three effects at most, spread over two layers, no room to grow. |
| An effect bank: Enter+`/` flips the Enter layer's effect keys between two sets | Every effect one press away once the bank is set. | A hidden mode changes what a held key does; the guide cannot show both sets; it reopens the decided layout. |

Ruling R-l2.

### Where they sit in the sound

| Approach | For | Against |
| --- | --- | --- |
| **First among the effects, after the fader (chosen):** fader → extra effect → bass kill → sweeps → echo → reverb | Colour first, time last, as effect racks are wired. Echo and reverb tails ring on after the extra effect is let go. A sweep darkens a crushed sound rather than leaving its grit on top. One effects module, as the tape plan has it. | A tail keeps the colour it had while it was recorded; a gate held over an echo is filled in by the echo's repeats. |
| Last, after the reverb | A "master" flanger or gate over everything. | Crush on a reverb tail is harsh; a gate chops tails the user let ring. |
| Before the fader | Like a mixer's colour effects. | No audible gain for effects without tails, and a second place for effects. |

Ruling R-l5.

### How the key guide shows a third set of keys

| Approach | For | Against |
| --- | --- | --- |
| **A third line in each key, in vermilion, with a legend in the guide's foot (chosen)** | Every key's three meanings in one place, as hardware prints shifted functions in a second colour. Measured to fit. | The guide grows from 318 to 384 px tall. |
| A second guide page or a toggle | Smaller guide. | The user has to switch pages while playing. |
| Show only the Enter layer while Enter is held | Clever. | The guide would flicker during play, and the HUD never takes focus to know. |

Ruling R-l11.

## 6. The design

### 6.1 The tape, loops, rolls, brake, catch-up and beat following

As the tape plan's Global Constraints, Tasks 3–5 and amendments F1–F4, F25, F31, F33, F35, F37
say, unchanged: a `LoopDeck` writes the live input to the tape and plays live, loop, roll,
delayed or braking heads from it; loops are cut to the beat from what was already recorded,
with 5 ms seams; rejoin (the default) and continue happen at the end of the loop's cycle
(R5.1); halving keeps the playing half, doubling reaches back (R5.5); a roll replaces a running
loop and always rejoins (R5.6); the brake slows to a stop over one beat and comes back on the
beat; without a confident tempo one beat is 0.5 s. One addition: `LoopDeck.releaseAll()` lets
go of a held roll as its key's release would, for when the keypad stops being armed (the tape
plan asked the core for this but gave the deck no way to do it).

An onset detector in the audio thread writes onset strengths to a shared ring; a beat tracker
in a worker turns them into a grid (tempo, beat phase, confidence) that comes back to the core
(R5.7: the grid follows the live input, not what plays).

### 6.2 Echo, reverb, sweeps, bass kill and the latch

As the tape plan's Task 6 and amendments F5–F9, F26, F30, F31: echo every 3/4 beat with
feedback 0.5, its time taken when it opens; Freeverb-style reverb of 4 beats (1.2 to 3.5 s,
2.5 s without a tempo); sweeps of 2 s down and 0.5 s back; a 160 Hz bass kill in 30 ms; the
latch (`holdLatch`, off by default) keeps a hold effect on after a quick double press (within
0.4 s) until the next press. Tails ring out. Parameters by ear (R5.4).

### 6.3 The extra effects

All four share these rules:

- **On and off.** Each has a wet share that moves one frame at a time along a raised-cosine
  curve between 0 and 480 frames (10 ms): towards full while on, towards none while off,
  reversing smoothly if switched again midway. At none it is exactly off: the sound passes
  untouched.
- **The beat.** Where an effect has a timing, it takes it from the beat grid when it is
  switched on and keeps it while it sounds, as the echo does with its time; without a
  confident tempo it uses the 0.5 s beat (R-l6).
- **One at a time.** One extra effect is chosen (Flanger to start with). Enter+`*` holds it;
  Enter+`/` chooses the next: Flanger → Phaser → Gate → Crush → Flanger. Choosing while it
  sounds switches at once: the old one fades out and the new one fades in, both over their
  10 ms (R-l3). The HUD shows the chosen one.

| Effect | What it does | Settings (R-l7) |
| --- | --- | --- |
| **Flanger** | The jet sweep: the sound plus a copy delayed by a few milliseconds, fed back, the delay sweeping slowly. | One sweep cycle every 4 beats (2 s without a tempo). The delay runs from 5 ms at the press down to 0.2 ms half a cycle later and back, evenly in pitch (exponentially), on a raised-cosine curve, so each press starts the same way: low, dense notches rising. Feedback 0.5; the wet sound is half the dry plus half the delayed. Its delay line runs, at the 5 ms end, even while it is off, so switching on finds the true past (measured: without that, switching on clicks at −26 dB on the click measure; with it, −102 dB). |
| **Phaser** | The swirl: six all-pass stages whose turning frequency sweeps, mixed half and half with the dry sound, which puts moving notches in the spectrum. | One cycle every 2 beats (1 s without a tempo); the turning frequency runs from 200 Hz at the press to 4 kHz half a cycle later and back, on the same curve. No feedback. |
| **Gate** | The trance gate: the sound chopped on and off in sixteenths, on the beat. | Steps of 1/4 beat; open for the first half of each step, closed (silent) for the second; 4 ms raised-cosine edges. With a confident tempo the steps start on the grid's beats; without one, a step starts at the press and lasts 0.125 s. |
| **Crush** | Lo-fi grit: fewer samples and fewer levels. | Each sample held for 6 frames (8 kHz), counted from the press; each held value rounded to 1/32 (6 bits). |

Measured with reference code (section 6.9): all four are exactly off at rest; switching
flanger, phaser and gate on and off over a steady tone stays at −80 dB or less on the click
measure, also when the choice changes while held; the crush follows its formula to the last
bit; flanger and phaser repeat exactly once a cycle; the gate opens to unity and closes to
silence on the grid; average level on noise changes by −3.4 dB (flanger) and −1.4 dB (phaser),
and 0 dB for the others.

### 6.4 The effects chain

input → onset detector (reads only) → loop deck (tape) → EQ → filter → fader → **extra effect**
→ bass kill → low-pass sweep → high-pass sweep → echo → reverb → limiter.

Effects come after the fader, so a tail rings on through a mute or the clutch and then dies
away (the tape plan's R5.2, extended by R-l5). The HUD's level meter reads the sound after the
effects and before the limiter, so it moves while a tail rings (R-l13).

### 6.5 Keys: the Enter layer

The Enter layer becomes Enter's table in `KEY_LAYERS` (the controls-and-look plan's hand-over
note); the tracker, the key table and the hook need nothing more. Defaults, with the guide's
labels (R-l10):

| Key, with Enter held | Action | Label |
| --- | --- | --- |
| `4` | Loop on or off | Loop on / off |
| `5` / `6` | Halve / double the loop | Loop ÷ 2 / Loop × 2 |
| `1` / `2` / `3` | Hold for a roll of 1, 1/2, 1/4 beat | Roll 1 beat / Roll ½ beat / Roll ¼ beat |
| `7` / `9` | Hold for the low-pass / high-pass sweep | LP sweep / HP sweep |
| `8` / `0` | Hold for echo / reverb | Echo / Reverb |
| `.` | Brake; again to bring it back | Brake / back |
| `+` | Hold to kill the bass | Bass kill |
| `-` | Catch up to live | Catch up |
| `/` | Choose the next extra effect | Next effect |
| `*` | Hold the chosen extra effect | Hold effect |

Tapping Enter alone still toggles the filter on its release, only if no other keypad key was
pressed meanwhile and it was down under 0.5 s. A layer key's release always reaches its own
action, even after Enter came up. The first layer key held wins: `*` pressed under Enter is the
Enter layer's `*` (the extra effect), Enter pressed under `*` is the `*` layer's Enter (filter
to centre), as today.

The latch covers the extra effect as well as echo, reverb, both sweeps and the bass kill; a roll
always ends on release (R5.8, extended by R-l8). When the keypad stops being armed (Num Lock
on, the keypad switch off, keys unavailable), held and latched effects and a held roll are let
go, tails ringing out (R-l8). Reset all (`/`) also lets go of latched effects; loops, rolls,
the brake and a delay stay as they are (R-l9).

Settings gain `musicEnterKeys` (assignable like the other two tables), `loopEnd`
(`rejoin` or `continue`) and `holdLatch`. They stay at version 2: a file without the new fields
gets their defaults (R-l14).

### 6.6 What the HUD and the guide show

**HUD, large view.** The tempo, when the tracker is confident, as `124 BPM` on the source row,
right-aligned at x 268, 12 px, `--legend`; the source name is cut with an ellipsis before it
(R-l15). The line at y 124 that read `3-BAND EQ` becomes the effects line (R5.3), from x 20,
cut with an ellipsis at x 345, its parts two spaces apart:

1. the loop: `LOOP 4` in `--legend` (`LOOP 1/8` … `LOOP 8`), `--hot` while looping; `ROLL 1/4`
   in `--hot` while rolling; `BRAKE` in `--hot` while braking or stopped;
2. the chosen extra effect, always: `FLANGER`, `PHASER`, `GATE` or `CRUSH`, `--legend` while
   off, `--hot` while on (R-l12);
3. each hold effect that is on, `--hot`: `ECHO`, `REVERB`, `LP SWEEP`, `HP SWEEP`, `BASS KILL`;
4. how far behind live, `--amber`, when behind: `-3.9 s`.

**HUD, compact view.** The status line becomes the status, then ` · ` and the parts that are
`--hot` or `--amber` (`PLAYING · LOOP 4  GATE`), cut with an ellipsis; the status alone when
none is (R5.9).

**Key guide.** Each key's cell keeps its name, its label and its grey `*` line, and gains a
third line in vermilion (`--hot`), 9 px, with its Enter-layer label (`guide-enter-<k>`; Enter
itself has none). The `*` cell, which has no `*` line, reads "Hold for the grey line". The
legend moves from the header to a foot line: "Grey line: hold *   ·   Vermilion line: hold
Enter", naming only the layers in use. The guide grows to 366 × 384 (R-l11; measured on Linux's
wider fallback font: 368 is the least height at which nothing is cut off; 384 leaves about
3 px a row).

### 6.7 Menus

The HUD's right-click menu gains, after Opacity: a separator, a submenu "When a loop ends"
(radio items "Rejoin Spotify" and "Carry on from the loop") and a checkbox "Hold effects stay
on after a double press". Both are settings and reach the engine at once and at every engine
start.

### 6.8 How it runs

- The core owns the deck, the effects and the onset detector; actions are routed by id: loop,
  roll, brake and catch-up to the deck; echo, reverb, sweeps, bass kill, Next effect and Hold
  effect to the effects module, with the core's frame position; Reset all to the music channel
  and to the effects (for the latches); everything else to the music channel as now.
- The core reports `tempo` (to one decimal, null unless confident), `tape` (the deck's state)
  and `fx` (each hold effect on or off, the chosen extra effect and whether it is on) with
  every state, and the host passes them on.
- The beat tracker runs in a worker the engine page starts; the grid comes back through the
  host. A rebuilt worklet node is sent no grid until the worker has a new one, because its
  frame clock starts again.
- `loopEnd` and `holdLatch` travel in the engine's start configuration and as a command when
  they change.
- The effects module takes its own action ids (the extra effect's included), so it can be
  built before the shared action list has them; the core narrows the shared ids to them.

### 6.9 Testing, and what done means

- Unit tests for each part as the tape plan specifies, plus, for the extra effects: exactly off
  at rest; the click measure (peak after a 4th-order 8 kHz high-pass, under −60 dBFS) for
  flanger, phaser and gate switched on and off at sixteen phases, and while the choice moves
  between them; the flanger's delay read back from clicks at five points of its cycle; flanger
  and phaser output repeating exactly once a cycle and not at half a cycle; the phaser's notch
  at 200 Hz at the press and 4 kHz half a cycle later; the gate's open and closed windows on
  and off the grid; the crush against its formula, frame for frame; level bounds on noise.
  These figures were checked with reference code before the plan was written.
- The effects module: the choice cycle, holding, the latch, release-all, Reset all's
  unlatching, the order (a low-pass sweep after the crush removes its grit).
- The core: loops before the EQ, echo through the core, release-all, the tempo, malformed
  messages ignored, effects and mute over a running loop without a click, a tail ringing
  through a mute with the meter moving, the extra effect and Reset all through the core.
- App tests: a 120 BPM rhythm is followed; a loop on and off; the extra effect chosen and held;
  the HUD's tempo and effects line in both views; the guide's third line with nothing cut off;
  the loop-end and latch choices reaching the engine.
- The Windows runner: the Enter layer through the real hook (echo held, a loop on and off, the
  next extra effect chosen and held), no key reaching the window in front, Enter's tap not
  toggling the filter.
- Done: all of that green on Linux and the Windows runner on one commit, an installer
  artifact, and the owner's checklist gains what only a PC can show (loops on real tracks
  landing on the beat, the tempo matching the song, how each effect feels).

### 6.10 Build order: waves

The work is split into tasks that separate implementers can build at the same time. Tasks in
one wave touch different files and use only what earlier waves made. New, self-contained
modules come first; the wiring into shared files (actions, settings, keys, the engine core, the
HUD, the guide, the main process) comes later, in smaller waves (R-l16):

1. **Wave 1:** the loop deck with the test signals; echo, reverb, sweeps, bass kill and latch;
   flanger and phaser; gate and crush.
2. **Wave 2:** the brake; beat following; the effects module; the new action ids and labels.
3. **Wave 3:** the Enter layer (settings, layers, tracker, table, the guide's key list); the
   engine core (state, protocol, chain, routing).
4. **Wave 4:** the HUD; the guide page; the engine host (worker, rings, configuration); the
   Enter layer on the Windows runner.
5. **Wave 5:** the loop-end and latch choices from the menu to the engine.
6. **Wave 6:** hand-over: the green run, README, checklist, proofs.

Where the controls-and-look work changed the ground under the tape plan: the Enter layer reuses
`KEY_LAYERS` (no new tracker rules); its guide entries are a third line `guide-enter-<k>` (the
tape plan's `guide-layer-<k>`, its bottom legend and its 366 × 360 size are dropped); colours
are tokens (`--hot` for its "green", `--legend` for "muted", `--amber` for "orange"); the tests
it rewrote for the press tracker, the key table and the guide start from today's files (which
carry `musicStarKeys`, and where `/` is Reset all); its labels are shortened to fit a 9 px line.

## 7. Left to the builder

The algorithms' insides where the tests do not pin them (filter forms in the beat tracker, the
tracker's tuning within the tests, how a class keeps its counters), helper code in tests, CSS
beyond the sizes and colours given, the README's wording, and how the worker reads its ring.

## 8. Rulings

- **R-l1 The extra effects are Flanger, Phaser, Gate and Crush**, MiniDJ's own versions of the
  Kilohearts effects (kHs Flanger, Phaser, Trance Gate, Bitcrush) the Corner HUD could switch.
  *Cost if wrong:* a favourite of the owner's (chorus, a noise riser, pitch) is missing; each
  more effect is one module and one more step in the cycle.
- **R-l2 One extra effect is chosen at a time; Enter+`/` chooses the next, Enter+`*` holds it.**
  The cycle runs forward only. *Cost if wrong:* up to three presses to reach an effect, and no
  two extra effects together.
- **R-l3 Choosing while the extra effect sounds switches at once**, the old one fading out and
  the new one in over 10 ms each. *Cost if wrong:* a user expecting the change to wait for the
  next press hears it at once.
- **R-l4 The choice is not remembered**: Flanger at every start, and after the engine is started
  again. *Cost if wrong:* a favourite must be chosen again after each start, up to three
  presses.
- **R-l5 The extra effect comes first among the effects, after the fader**: fader → extra effect
  → bass kill → sweeps → echo → reverb. *Cost if wrong:* echo and reverb tails keep the colour
  they were recorded with, and a gate held over an echo is filled by its repeats; moving the
  effect is one line in the effects module.
- **R-l6 The extra effects follow the beat as the echo does**: their timing (flanger cycle 4
  beats, phaser cycle 2 beats, gate steps of 1/4 beat) is taken from the grid when switched on
  and kept while they sound; the gate's steps start on the grid's beats; flanger and phaser
  start their sweep at the same end at each press; without a confident tempo, the 0.5 s beat
  and, for the gate, steps from the press. *Cost if wrong:* a sweep's turning points do not
  land on bar lines; a tempo change while an effect sounds is heard only at its next press.
- **R-l7 Settings by ear**: flanger 5 to 0.2 ms, feedback 0.5, half wet; phaser six stages,
  200 Hz to 4 kHz, half wet, no feedback; gate a full cut with 4 ms edges; crush to 8 kHz and 6
  bits; all fade over 10 ms. *Cost if wrong:* the owner's checklist says so; each is one
  constant.
- **R-l8 The latch covers the extra effect too, and the keypad going unarmed lets go of
  everything held or latched** (the tape plan's R5.8 and Task 6 extended). Once the keypad is
  unarmed its keys reach the game, so an effect left latched could not be switched off without
  arming it again. *Cost if wrong:* a latched gate ends when Num Lock comes on.
- **R-l9 Reset all also lets go of latched effects**, which ring out; loops, rolls, the brake and
  a delay behind live stay as they are. Reset all is "everything home", and a latched effect is
  a switch left on, like mute; a loop is where the music plays from, with its own key.
  *Cost if wrong:* a latched effect the user wanted to keep must be latched again after `/`; a
  user expecting `/` to end a loop presses Enter+`4`.
- **R-l10 Labels short enough for one 9 px line**: `Loop on / off`, `Loop ÷ 2`, `Loop × 2`,
  `Roll 1 beat`, `Roll ½ beat`, `Roll ¼ beat`, `LP sweep`, `HP sweep`, `Echo`, `Reverb`,
  `Brake / back`, `Bass kill`, `Catch up`, `Next effect`, `Hold effect` (they replace the tape
  plan's longer ones; `Low-pass sweep` and `High-pass sweep` wrapped in their cells when
  measured). *Cost if wrong:* wording only; each is one string.
- **R-l11 The guide's third line**: the Enter layer in vermilion under the grey `*` line, the
  legend in a foot line ("Grey line: hold *   ·   Vermilion line: hold Enter"), the `*` cell
  reading "Hold for the grey line", and the guide at 366 × 384. *Cost if wrong:* a taller guide
  (it still fits above the HUD on a 1080-line display; on a smaller one it is kept on screen as
  today); colour carries meaning that a colour-blind user reads from position instead.
- **R-l12 The large HUD always names the chosen extra effect** (grey while off), so Enter+`*`
  never surprises; the compact view names it only while it is on. *Cost if wrong:* a little more
  text on the effects line, cut with an ellipsis when everything is on.
- **R-l13 The level meter reads the sound after the effects.** *Cost if wrong:* the meter moves
  while a tail rings through a mute, which is what is heard.
- **R-l14 Settings stay version 2**; `musicEnterKeys`, `loopEnd` and `holdLatch` come in with
  their defaults when a file lacks them, which is every file written so far. *Cost if wrong:*
  none expected; a hand-edited file with a wrong value there gets the default.
- **R-l15 The large HUD's source name is cut with an ellipsis before the tempo** (from x 20, at
  most 190 px). *Cost if wrong:* a long app name shows shortened.
- **R-l16 The build goes in waves**, new modules first and the wiring last (section 6.10); the
  effects module takes its own action ids to make that possible. *Cost if wrong:* more waves than
  a single builder would need; a little narrowing code in the core.

The tape plan's rulings R5.1–R5.9 stand as amended there, with R5.2 extended by R-l5 and R5.8
by R-l8.

## 9. Builder check

No subagent could be started in the session that wrote this, so, as the brainstorming skill
allows, the check was done by reading the document as an audio software engineer who has to plan
from it without asking. Nothing that only the owner could answer came up: the four points that
would have been the owner's (which effects, which keys, remembering the choice, what Reset all
does) are rulings already. The questions, and where each is settled:

| Question a builder would ask | Pile | Answer |
| --- | --- | --- |
| Does an effect see the absolute frame position, so the gate can line up with the grid? | Minor, my call | Yes: switching an extra effect on passes the core's frame position of the next block; the effect counts frames from there. |
| Is the gate still on the beat while a loop runs or MiniDJ plays behind live? | Answered | Yes: loops and delays are whole beats (or whole loop lengths cut on the grid), so the music stays on the grid the core's frame clock describes. During the brake there is no beat to keep. |
| Is the meter taken before or after the limiter? | Minor, my call | After the effects and before the limiter, so it shows what MiniDJ made of the sound, not the limiter's work. |
| What does Next effect do while the effect is fading out after its key came up? | Minor, my call | It only changes the choice; the old effect finishes its fade-out and the new one stays off until Hold effect. |
| Are left and right modulated the same way? | Minor, my call | Yes: one sweep, one gate pattern and one hold for both channels, so nothing moves in the stereo image. |
| What does the effects line show before the engine has reported? | Minor, my call | Nothing, as the EQ rows show a dash: the parts come from the engine's state. |
| Does a crushed value above full scale stay there? | Minor, my call | Yes; the limiter after the effects deals with it, as with an EQ boost. |
| Does the latch window count in real time or in audio frames? | Minor, my call | In the core's frames, passed with each key action, as the tape plan's latch does. |
| Does anything carry the Enter layer into the plans that follow? | Minor, my call | The recording plan's key editor gains a picture for the Enter layer, and its Corner HUD import leaves `musicEnterKeys` at its defaults. |
