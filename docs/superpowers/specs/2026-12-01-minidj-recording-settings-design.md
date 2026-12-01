# MiniDJ recording, settings window, tray, key editor and Corner HUD import: design

Date: 2026-12-01. Build 1, step 7 (design section 11). Status: written under the owner's standing
instruction to go ahead without being asked. Every choice that would have been a question to the
owner is a ruling in section 8, with what it costs if it is wrong.

It builds on, and does not reopen:

- the design, `docs/superpowers/specs/2026-11-27-minidj-design.md` (sections 5, 7, 8, 9, 11, 13);
- the draft plan `docs/superpowers/plans/2026-11-30-minidj-recording-settings.md`, whose rulings
  R7.1 to R7.5 stand: right-click keeps its menu with `Settings…` first (R7.1); recordings are 16-bit
  with TPDF dither (R7.2); the HUD footer's input name moves to the settings window (R7.3); the Corner
  HUD's `music_home_action` and `music_g_actions` turn macro keys on and its `exclusive_shortcuts` maps
  to the keypad switch (R7.4); the no-numpad preset is armed by Ctrl+Alt+F12 and its letters act as
  keypad keys (R7.5);
- the controls-and-look plan `docs/superpowers/plans/2026-11-30-minidj-controls-and-look.md` and its
  amendments: `/` is Reset all; a held `*` gives the keys a second set of actions (`musicStarKeys`)
  under one rule for both layer keys (`KEY_LAYERS` in `src/keys/layers.ts`); the look's tokens in
  `src/renderer/hud/hud.css` (graphite, ivory, vermilion, amber, rose; Bahnschrift); settings
  version 2 with its migration of preview files.

Two other steps are being planned at the same time: streaming (Go Live) and loops and effects (the
Enter layer, `musicEnterKeys`, more effects). This step must leave room for their settings and their
actions without depending on their code (section 6.12).

## 1. What this step is, and why

The design promises five things that are still missing:

1. **Record** the mix to a file: "Record writes the same mix the stream carries to a WAV file in
   `Music\MiniDJ\Recordings`" (design section 5, "Recording").
2. **A settings window**: "Every assignment and every step size can be changed in settings"; the apps
   sent through MiniDJ, the input and output devices, starting with Windows, macro keys, and the
   VB-CABLE credit all live there (sections 5, 7 and 8). Right now every choice beyond the HUD's
   right-click menu needs a hand-edited `settings.json`.
3. **The rest of the tray**: "The tray icon shows or hides the HUD and offers the mode switch, Go Live,
   copy link, settings and quit" (section 5, "The HUD window").
4. **A key editor**, including the owner's keyboard macros: "A setting, off by default, also accepts
   Ctrl with a keypad key as that key, whatever Num Lock says, and lets Ctrl+Home and F13 to F24 be
   assigned. This is how the owner's keyboard macros drive the current HUD."
5. **Coming from the Corner HUD**: "On first run, if the Corner HUD's settings file exists, MiniDJ
   copies the key assignments, macro-key settings, view, opacity, corner and monitor from it. The
   speakers and headphones keys are not carried over. [...] MiniDJ says so once if it finds the HUD
   running."

Who it is for: the owner, who has the Corner HUD with his own keys and an iCUE keyboard whose G-keys
send Ctrl+Home, Ctrl+keypad and F13 to F18; and friends, who install MiniDJ and should never need to
open `settings.json`. Success looks like this: the owner installs the new build, presses "Copy from
the Corner HUD", and his G-keys and layout work; anyone can record a set, change a key, pick their
headphones and start MiniDJ with Windows from one window that looks like the HUD.

## 2. Goals, non-goals, anti-goals

**Goals**

1. Record the program bus after the limiter (what the stream will carry) to WAV files in
   `Music\MiniDJ\Recordings`, from the tray, the HUD (its menu and its REC mark), the settings window
   and an assignable key.
2. A recording survives what can go wrong: a full disk stops it with a plain message; a crash or a
   power cut leaves a file that plays up to the last ten seconds; a sound engine that restarts goes on
   recording into the same file; no file ever passes the WAV size limit.
3. One settings window, in MiniDJ's own look, where every control acts at once: keys (every layer),
   feel and step sizes, sound devices, the apps sent through MiniDJ, recording, general choices, and
   the credits.
4. A key editor that edits the plain keys and every layer that exists when it runs (`*` now, Enter when
   the loops step adds it), with every action that exists when it runs, and macro keys (Ctrl+Home,
   F13 to F24).
5. The hook reports Ctrl+Home and F13 to F24 when they are assigned, and keeps them from other apps.
6. The tray offers the HUD, settings, recording and quit, with the recording time in its tooltip.
7. The Corner HUD's keys and layout are copied on first run, and on request from the settings window;
   what could not be copied is said; a running Corner HUD is mentioned once.
8. Start with Windows works, and an uninstall removes it.
9. A preset for keyboards without a numpad (R7.5's layout), in a wave of its own.

**Non-goals**

- Formats other than WAV, a choice of recording folder, a "pause recording" button, or a track list
  beside the recording (design section 12 keeps "now playing" for later).
- Repairing the header of a recording cut short by a crash at the next start (the file plays up to its
  last header update).
- A Ctrl layer of its own: Ctrl with a keypad key does what the key does (the design's words), even
  where the Corner HUD had separate Ctrl assignments (section 6.10).
- The streaming step's and the loops step's own sections in the settings window (Appendix A says what
  they put there); the mode switch in the tray (DJ mode is Build 2); Go Live and copy link in the tray
  (the streaming step adds them).
- Editing the Corner HUD's own file, or uninstalling it.

**Anti-goals: a failure even if it works**

- Spotify silent because of anything here: a recording, a settings change, a chosen output device that
  is gone, a settings window that crashes. The music must keep playing through all of them.
- MiniDJ playing into the cable, or recording itself: the cable is never offered or used as an output,
  and MiniDJ's own process is never a routed app.
- A click or a dropout in the music because a recording started, stopped or failed.
- The user's name or a full folder path in the app's state, its log or its files: a recording is
  logged by its file name only (a date and a time).
- A key typed in a game reaching MiniDJ when it is not assigned, or a macro key swallowed when macro
  keys are off.
- A settings window that saves something other than what it shows, or loses a change.

## 3. Constraints

- The project's rules: Spotify is never silent because MiniDJ is closed, crashed, frozen or unhealthy;
  test hooks only in test mode (`MINIDJ_TEST=1`), in the app and in the helper; app tests launch
  through `tests/support/launch.ts`, keep at least about 2 s of timing margin and close the app in
  `finally`; no allocation on the audio thread in steady state; documents for the owner in plain
  words; Windows runner results in `docs/windows-proofs.md` with run numbers; never a model name in
  code, comments, docs or test names; nothing in `src/` imports a Windows-only module.
- Electron 45.5.0 (Chromium 140), TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0, the
  Rust helper with `windows` 0.61. No new dependencies.
- The audio graph runs at 48 kHz; the core processes 128-frame blocks in an AudioWorklet in the hidden
  engine window. Shared rings (`src/shared/ring.ts`) already carry the input from a worker to the
  core; the same kind of ring can carry the output to a worker.
- The main process owns files, settings, the tray and windows; renderers are sandboxed from Node
  (`nodeIntegration: false`, context isolation) and reach the main process only through their preloads.
- Electron's session permission handlers grant only the engine page's audio input today
  (`src/main/permissions.ts`); choosing an output device may also need the `speaker-selection`
  permission for that page.
- WAV's sizes are 32-bit: a file cannot pass 4 GiB. At 48 kHz, 16-bit stereo, that is about 6.2 hours.
- The Corner HUD (`chmone/Voicemeeter-VirtualDJ-HUD`, read for this design) keeps its settings in
  `%APPDATA%\VoicemeeterCornerHUD\settings.json` and holds the named mutex
  `Local\VoicemeeterCornerHUD_OneInstance` while it runs (`overlay.py`, `hold_single_instance`).
- Settings files are written in full by every MiniDJ version; settings are version 2. A field this step
  adds must take its default in any file that lacks it, and no default of an existing field changes.

## 4. How the parts work today

- **Settings.** `src/shared/settings.ts` defines `Settings` (version 2) and `sanitizeSettings`, which
  keeps every valid field and replaces every invalid one with its default. `SettingsStore` loads,
  sanitises and saves `settings.json` in the app's data folder. The bus (`src/main/bus.ts`) changes
  settings only through `AppCommand`s, each validated in `settingsPatch()`; a malformed command is
  ignored entirely. It emits `settings` and `app` (the `AppState`), and the UI windows get the
  `AppState` through `UiLink`, throttled to 33 ms.
- **Keys.** The hook in the helper (`native/helper/src/win/hook.rs`, `decider.rs`, `keyid.rs`) knows
  keypad keys only. `buildKeyTable` sends it the keys to capture; it swallows those, and every keypad
  key pressed while a captured layer key (Enter or `*`) is down, marking them with the layer's bit
  (16, 32). The press tracker (`src/keys/pressTracker.ts`) turns key events into actions under the
  layer rule of `KEY_LAYERS`. With macro keys on, Ctrl with a keypad key counts as the key, whatever
  Num Lock says (the table's `numLockOff: false` entries). With the keypad switch off nothing is
  captured, macro keys included.
- **The engine.** `EngineCore.process()` reads the input ring, runs the music channel, then the
  program bus (the limiter), then the level probe. The host (`src/engine/host.ts`) runs the worklet and
  the input worker, forwards commands from the main process, and reports state. The engine window is
  made again by the engine keeper whenever it dies; its configuration (`EngineConfig`) is passed when
  it is made.
- **Windows.** The HUD and the guide are frameless, always on top and never focused on Windows; they
  share `src/preload/ui.ts`. Right-click on the HUD opens a native menu (`hudMenuTemplate`). The tray
  (`src/main/tray.ts`) has Hide HUD, Keypad keys, Show keybinds and Quit, and a tooltip with the music's
  status.
- **Routing.** The routing manager lists the apps' sound sessions through the helper
  (`audio sessions`: pid, file name, device, active) and routes the chosen apps (`routedApps`).

## 5. Approaches considered

### 5.1 Recording: where the tap sits, and what is written

| Approach | For | Against |
| --- | --- | --- |
| **A tap in the engine core after the limiter, into a shared ring; a worker in the engine window turns it into dithered 16-bit PCM in 100 ms chunks; the main process writes the WAV file (chosen)** | Exactly the program bus the stream carries. Nothing is allocated on the audio thread (a ring write, as the input already does). The DSP (dither) is plain TypeScript, tested offline. Files stay in the main process, which owns them. About 192 KB a second over IPC. | The main process must keep up (it has four seconds of ring to fall behind by). |
| A second worklet node after the engine's, posting each 128-frame block | No ring to manage. | A message per block (375 a second) allocates on the audio thread; breaks the project's rule. |
| `MediaRecorder` on the engine's output | A few lines. | It writes compressed WebM, not WAV (the design says WAV only), and its timing is outside MiniDJ's control. |
| Recording from the stream's Opus packets | One encoder for both. | Lossy, and it would depend on the streaming step's code. |

The bit depth is settled (R7.2: 16-bit, TPDF dither). Splitting before the WAV limit, as the draft
planned, is kept over RF64 or W64, which some players do not open.

### 5.2 The settings window: its structure, and how a setting changes

| Approach | For | Against |
| --- | --- | --- |
| **One framed window, sections down the left; each section a component in a registry; every control acts at once through one validated "patch" command (chosen)** | A step adds a section with one file and one line. A new settings field needs no new command: the bus applies any patch that `sanitizeSettings` keeps exactly as given, and ignores the rest whole. Nothing to save, nothing lost. | No "Cancel": a change is live at once (undo is setting it back). |
| One long scrolling page with a table of contents | Everything findable by scrolling. | The key editor makes the page very long, and a slider on the page is easy to move while scrolling. |
| Small dialogs from the menus, as the Corner HUD's Tk popups were | Close to what the owner knows. | Many windows, each with its own Save; no room for the key editor. |
| A command per setting (the draft's `setSteps`, `setMusicKey`, ...) instead of one patch | Each payload checked by its own code. | Every step that adds a setting must add a command in `bus.ts` too, which the parallel steps would each edit; the sanitiser already checks every field. |

### 5.3 The key editor, and the layers

| Approach | For | Against |
| --- | --- | --- |
| **A keypad picture like the key guide: each key shows its plain action and one line per layer; choosing a key opens its actions, one dropdown per layer (chosen)** | The same picture the owner reads in the guide every day. Everything a key does is in one place. One, two or three layers fit without a new layout. Layers are found at run time. | Reading one whole layer means looking at one line of each key rather than one list. |
| Layer tabs (Keys, Hold `*`, Hold Enter) over one keypad picture, as keyboard tools such as VIA do | Good for designing one layer. | Hides the other layers; a key's three actions are three clicks apart. |
| A table: a row per key, a column of dropdowns per layer | Compact, keyboard-friendly. | Does not look like a keypad, and the owner thinks in keys. |

How the editor finds the layers without knowing the loops step: `KEY_LAYERS` lists the layer keys and
how to read each table; the editor looks for the settings field that is that very table
(`layerField`, section 6.4). The `*` table is `musicStarKeys`; Enter's table is empty today, so Enter
has no line yet; once the loops step makes Enter's table `musicEnterKeys`, the editor shows it with no
change here. The actions come from `MUSIC_ACTIONS` and their labels, so the loops step's actions appear
in every dropdown by themselves.

### 5.4 The Corner HUD import: what it maps, what it cannot, and finding it running

What it maps:

| Approach | For | Against |
| --- | --- | --- |
| **Map the keys, macro keys, keypad switch, view, opacity, corner and monitor; drop what MiniDJ has no place for and say so; run on first run and from a button (chosen)** | Faithful where MiniDJ can be; honest where it cannot. The button reaches the owner, whose first run was the preview. | One more button. |
| Literal first run only, silent | Exactly the design's words. | The owner, the only person with a Corner HUD, ran the preview already: the import would never happen for him. |
| Also turn the Corner HUD's separate Ctrl+keypad assignments into a Ctrl layer | Nothing of his iCUE setup lost. | A third kind of layer the design does not have ("Ctrl with a keypad key as that key"); it is reported instead, and F13 to F24 remain for G-keys that need actions of their own. |

How it finds the Corner HUD running:

| Approach | For | Against |
| --- | --- | --- |
| **Its single-instance mutex, through the helper (chosen)** | Exact: the Corner HUD holds `Local\VoicemeeterCornerHUD_OneInstance` exactly while it runs, however it was started. | A small helper command. |
| Process command lines (`python` with `overlay.py`) | No helper change. | Needs WMI or PowerShell (about a second), and guesses how it was started (pythonw, a virtual environment, a `.bat`). |
| Its window title | Simple. | Its window can be hidden in the tray, and any window can carry that title. |

### 5.5 Smaller choices

- **The output device.** Chosen: `AudioContext.setSinkId` in the engine, by the device's name, the cable
  never listed or used, the Windows default whenever the chosen device is missing. Rejected: always
  the Windows default (the design says "unless the user picks another"); an `<audio>` element sink (a
  second path with more delay).
- **Step sizes.** Chosen: the three tap steps and the three big moves are settings, and the action
  labels follow them (`Highs +3 dB`). Rejected: fixed labels, which would lie once a step changed.
- **Macro keys' model.** Chosen: a table of their own, `musicMacroKeys` (Ctrl+Home, F13 to F24), never
  in a layer. Rejected: adding them to the keypad keys, which `KEYPAD_KEYS`, the guide, the table order
  and the layers all assume are the sixteen keypad keys.
- **The apps list.** Chosen: Windows' sound sessions, listed by the helper every 3 s while the settings
  window is open. Rejected: every running program (the user cannot tell which make sound; MiniDJ can
  only route a program once it has a sound session anyway).

## 6. The decided how

### 6.1 Recording

**The chain.** `EngineCore` gets a record tap: while a record ring is attached, every processed block,
after the program bus (the limiter) and before the probe, is written into it with `RingWriter.write`
(nothing allocated). Frames that do not fit are counted (`recordDropped` in the core's state message),
and the host warns once per growth ("recording: N frames were lost: the computer was too busy"), which
reaches the log as the engine's warnings do. The tap sits exactly where the streaming step's broadcast
tap will sit; the two are independent copies of the same frames (R-r2).

**The engine side.** `{ cmd: 'record', id }` with a session number starts recording (a 4 s ring, the
core told, `recorder.worker.ts` started); `{ cmd: 'record', id: null }` stops it (the core told first,
then the worker takes what is left and ends). The worker drains the ring every 50 ms with
`RecordDrain`: whole 4800-frame chunks (100 ms), converted by `toPcm16` with TPDF dither of ±1 LSB
(each sample `round(x × 32767 + r1 + r2 − 1)`, `r1`, `r2` uniform in [0, 1), clamped to 16 bits),
written little-endian, left then right. Each chunk goes to the main process tagged with its session
number (`engine:record`, a `Uint8Array`). A worklet rebuilt after a processor error is given the ring
again, as the input is. A new engine window made by the keeper starts with `record` in its
configuration, so it goes on recording into the same session (R-r6).

**The main side.** A `Recorder` owns the session:

- **Start** makes `Music\MiniDJ\Recordings` (Electron's `music` path; in test mode `MINIDJ_MUSIC_DIR`),
  names the file `MiniDJ <yyyy-mm-dd> <hh-mm-ss>.wav` in local time (` (2)`, ` (3)`… when that name is
  taken: an existing file is never written over), opens it, tells the engine, and logs
  `Recording started: <file name>`.
- **Chunks** of the current session are appended by `WavWriter`; chunks of an ended session are
  dropped (R-r5). `seconds` is the frames written over 48000, and the state is published when the whole
  second changes.
- **The file**: a 44-byte PCM header (48000 Hz, 2 channels, 16 bits); the sizes in it are written again
  every 10 s, followed by a background `fdatasync`, and at close with a final `fsync` (R-r4). A chunk
  that would take a file past 3.5 GiB starts the next part, `… part 2.wav`, `… part 3.wav` (R-r3).
- **Stop** tells the engine, closes the file at once (what is still in flight, at most about 0.15 s, is
  dropped) and logs `Recording stopped: <file name> (m:ss)`. Quitting stops a recording as a shutdown
  step, after the keys stop.
- **Errors.** A folder that cannot be made: the recording does not start, reason
  `The recordings folder could not be made.` A write that fails: the recording stops, the engine is
  told, the file is closed with what was written; reason `The disk is full.` for `ENOSPC` (and for a
  short write), else `The recording could not be written.`; the log gets the error code only, never a
  path; a message box says `Recording stopped.` with the reason and the file name (R-r27). The music
  and everything else go on.

**State.** `AppState.record?: RecordState` with `RecordState = { on: boolean; seconds: number;
file: string | null; reason: string | null }`. `file` is a file name, never a folder. The field is
optional in the type, so no other step's test fixtures change (R-r21).

**Controls.** `startRecording`, `stopRecording`, `toggleRecording` and `showRecordings` (opens the
folder, making it first) are commands; the tray, the HUD's menu, the HUD's REC mark (a button), the
settings window's Recording section, and the action `record_toggle` (label `Record on / off`,
unassigned by default) all send them. `record_toggle` is an app action: the bus turns its press into
`toggleRecording` and never sends it to the engine (R-r7). The same mechanism takes the streaming
step's Go Live key later.

### 6.2 The settings model

`Settings` gains, all with defaults that a file without them takes (version stays 2, R-r21):

| Field | Default | Checked as |
| --- | --- | --- |
| `steps: Steps` (`eqDb`, `volumeDb`, `filter`, `bigEqDb`, `bigVolumeDb`, `bigFilter`) | `1.92, 2, 1, 6, 6, 4` | `eqDb` and `volumeDb` 0.5 to 6 (clamped); `filter` a whole number 1 to 3; `bigEqDb` and `bigVolumeDb` 1 to 12; `bigFilter` a whole number 1 to 12 (a fraction gives the default, a whole number out of range is clamped) |
| `musicMacroKeys: Record<MacroKey, action or 'none'>`, `MacroKey` = `home`, `f13` … `f24` | all `none` | key by key, like `musicKeys` |
| `outputDevice: string | null` | `null` (the Windows default) | trimmed, 1 to 200 characters, else `null` |
| `letterKeys: boolean` | `false` | boolean |
| `cornerHudWarned: boolean` | `false` | boolean |

`routedApps` also drops `MiniDJ.exe` in any case: MiniDJ's own sound must never be sent into the cable
it records. `Steps` and `DEFAULT_STEPS` live in `src/shared/actions.ts` beside `Feel`;
`actionLabel(id, steps)` gives an action's label with those step amounts, and gives exactly
`ACTION_LABELS[id]` for the defaults (so nothing that shows labels today changes).

**Patches.** `applySettingsPatch(base, patch)` merges a patch into the settings: plain objects key by
key, arrays and other values whole. It returns `null`, and the patch is ignored whole, when the patch is
not a plain object, names `version` or a field the settings do not have, or sets anything
`sanitizeSettings` would not keep exactly as given (R-r9). The bus's `patchSettings` command uses it.
The existing commands stay, and the settings window uses them where they do more than set a field
(`setCorner` and `setMonitor` also drop a dragged position).

**Info.** What the settings window shows that is not a setting travels as `SettingsInfo`: the app's
version, the input and output device names, whether the chosen output is missing, the apps making sound
(`{ exe, playing }`), whether apps can be listed at all, the displays (`Monitor 1 (1920×1080)`, as the
HUD's menu writes them), whether the Corner HUD's settings file is there, and whether this is Windows.

### 6.3 The settings window

- One framed, resizable window, 820 × 620 (at least 700 × 520), titled `MiniDJ settings`, with no menu
  bar, a graphite background before its page loads, on the taskbar and focusable. It is made on
  `showSettings` (the HUD's menu, the tray), brought to the front if it is open, and destroyed when
  closed. It uses the UI preload, which gains `onSettings` (`ui:settings`, the full settings, sent when
  the page loads and on every change) and `onInfo` (`ui:info`, sent when the page loads and whenever a
  part of it changes); it gets the `AppState` like the HUD. Its page never forwards keys (R-r25) and,
  like every MiniDJ page, cannot navigate or open windows.
- **The page.** A sidebar of sections from a registry, `SECTIONS` in
  `src/renderer/settings/sections.ts`, in this order: **Keys**, **Feel**, **Sound**, **Apps**,
  **Recording**, **General**, **About**. Each section is a React component given the settings, the info,
  the app state, `patch(p)` and `send(c)`. Shared controls: a toggle, a slider (it shows its value while
  it moves and sends at most one patch every 150 ms, the last value always), a choice (a native
  `select`), a row with a label and a note.
- **The look** is the HUD's (R-r22): the page imports `hud.css` for the tokens and the font, and
  `settings.css` uses only the tokens: `--body` background, `--panel` for raised parts (the sidebar,
  key caps, controls), `--edge` hairlines, `--ivory` text, `--legend` labels and notes, `--hot` for the
  one accent (the selected section's mark, a selected key, a toggle that is on, the slider's fill),
  `--amber` for duplicates and warnings, `--red` for errors only; Bahnschrift; 6 px radius.
- **Feel**: tap speed (0.01 to 0.5 s), hold delay (0.1 to 2 s), hold from the centre to an end (1 to
  30 s), and the six steps; each a slider with its value (`0.06 s`, `1.92 dB`, `2 steps`), and
  `Restore the default feel`.
- **Sound**: `Music comes from` (the inputs; the default `CABLE Output` match is offered as
  `VB-CABLE (CABLE Output)`, any other input by its full name), `Now in use:` with the input's name (it
  moved here from the HUD's footer, R7.3), and `Play on` (`Windows default` and the outputs; a chosen
  device that is missing shows as `<name> (not connected)` with `Playing on the Windows default until
  it is back.`). Without the cable consent, a note says so.
- **Apps**: `Send apps through MiniDJ` (the routing switch), then a row per app making sound now (from
  the helper) and per chosen app that is not running, each with a tick box; ticking changes
  `routedApps`. `MiniDJ.exe` is never listed. Without a helper: `This PC cannot list the apps making
  sound.`
- **Recording**: `Start recording` / `Stop recording`, `Recordings go to Music › MiniDJ › Recordings.`
  with `Open the folder`, the format (`WAV, 48 kHz, 16-bit stereo: about 660 MB an hour. A recording
  longer than about five hours continues in a second file.`), the last recording's name and length, and
  the last error in red.
- **General**: `Start MiniDJ with Windows`, `Keypad keys`, the HUD's view, corner, monitor and opacity,
  `Show the keybind guide`, and, when the Corner HUD's settings file exists, `Copy from the Corner HUD…`
  with an inline confirmation.
- **About**: `MiniDJ <version>`; `VB-CABLE is made by VB-Audio. It is donationware: www.vb-cable.com`,
  the address a button that opens it in the browser (`openVbCable`; the main process opens only that
  fixed address); where the log is (`%APPDATA%\MiniDJ\minidj.log`). The streaming step adds its
  `cloudflared` credit here (Appendix A).

### 6.4 The key editor

- **The picture**: the keypad as the guide draws it (the Num cell, then sixteen keys, `+` and Enter two
  rows tall, `0` two columns wide). Each key shows its name, its plain action, and one smaller line per
  layer that has a settings field, prefixed with the layer key (`* Highs +6 dB`); the layer key's own
  cap shows its own action and, under it, `Hold: * line` (or `Hold: Enter line`). Clicking a key selects
  it (a `--hot` edge); the selection is kept while settings change.
- **The inspector**, beside the picture: the key's name, then one dropdown per row: `Press` (its plain
  action), and `Hold * then press` (and `Hold Enter then press`) for each layer the key belongs to. A
  layer key's own row in its own layer is a note instead: `Held, it gives the other keys their * line.`
  Every dropdown lists `No assignment` and then every action in `MUSIC_ACTIONS` order, labelled with
  `actionLabel` and the current steps.
- **Layers at run time**: `editorLayers(settings)` is `KEY_LAYERS` in order, each with
  `layerField(layer, settings)`: the name of the settings field whose value is the very object
  `layer.table(settings)` returns, or `null` (Enter's empty table today). Only layers with a field are
  shown. A guard test pins that every layer whose table has keys has a field, so a layer whose table
  stops being a settings field (a copy instead of the field itself) fails a test instead of vanishing.
- **Duplicates** are allowed and marked (R-r10): an amber dot on the cap and, in the inspector,
  `Also on 8` / `Also on * + 9` / `Also on F13`, over every table (plain, each layer, macro keys).
- **Macro keys**, under the picture: `Macro keys` with the switch `Ctrl + keypad, Ctrl+Home and F13 to
  F24` (`macroKeys`), and a dropdown for each of Ctrl+Home and F13 to F24 (dimmed, still editable,
  while macro keys are off).
- **Keyboard without a numpad**: a switch (`letterKeys`); while on, each cap also shows its letter
  (`Q` on 9, ...) and a note explains Ctrl+Alt+F12.
- **Restore the default keys** (with an inline confirmation) patches the plain keys, every layer with a
  field and the macro keys back to their defaults; the macro-keys switch stays as it is.
- Every change is a `patchSettings` (`{ musicKeys: { '9': 'clutch' } }`, `{ [field]: { '9': 'none' } }`).

### 6.5 Macro keys: Ctrl+Home and F13 to F24

- **The hook** identifies the navigation Home key (virtual key 0x24 with the extended flag; keypad 7
  with Num Lock off stays keypad 7) and F13 to F24 (virtual keys 0x7C to 0x87). It reports and swallows
  them only when the table holds them (exact modifiers: Ctrl alone for Home, none for F13 to F24), with
  Num Lock ignored and the keypad switch required, as for Ctrl+keypad. The layer rule stays for keypad
  keys only: a macro key pressed while `*` or Enter is held is never swallowed for the layer and never
  marked with a layer bit (R-r13). `test sendkeys` learns `home` and `f13` to `f24`.
- **The app**: `KeyId` gains `home` and `f13` … `f24`. `buildKeyTable` adds, after the Ctrl entries
  and only while macro keys are on, `{ home, Ctrl, numLockOff: false }` when Home is assigned and
  `{ fNN, none, numLockOff: false }` for each assigned F key. The press tracker gives a macro key its
  `musicMacroKeys` action (exactly Ctrl for Home, no modifier for F keys); macro keys never belong to a
  layer and never spoil a layer key's tap (R-r12). The windows' own keys (development and tests off
  Windows) map `Home` and `F13` … `F24` too.

### 6.6 Devices

- The engine lists the devices on start and on every `devicechange`, and reports
  `EngineDevices = { inputs, outputs, outputMissing }` to the main process (`engine:devices`). The lists
  are device names, each once, in Windows' order, without the "Default" and "Communications" entries;
  outputs never include the cable (a name with `VB-Audio Virtual Cable`, or one starting `CABLE In`),
  while other VB-Audio devices such as Voicemeeter's stay listed.
- `{ cmd: 'output', label }` and `EngineConfig.output`: the engine plays on the output with that exact
  name through `setSinkId`; on the Windows default (`''`) for `null`, for a name not listed and for the
  cable; `outputMissing` is true while a chosen name is not there, and the engine switches back when the
  device returns (R-r14). The engine page is granted `speaker-selection` as well as audio input.
- Device names are kept in the settings (the user chose that device) but never logged and never put in
  the `AppState`: they travel on the settings window's own channel.

### 6.7 Apps

`listSoundApps(ctl)` turns the helper's sessions into one entry per program (`exe` compared without
case, the first spelling kept), `playing` when any of its sessions is active, `MiniDJ.exe` and empty
names left out, playing ones first, then by name. The settings window's main side lists them every 3 s
while the window is open, and sends `ui:info` only when the list changed.

### 6.8 The tray, the HUD's menu and the HUD

- **Tray menu**: `Hide HUD` / `Show HUD`, `Settings…`, separator, `Start recording` / `Stop recording`,
  `Open the recordings folder`, separator, `Keypad keys` (tick), `Show keybinds`, separator,
  `Quit MiniDJ`. The menu is made of groups, so the streaming step adds its Go Live group with one line.
  Its labels never carry a running time (a menu rebuilt every second can close while open).
- **Tooltip**: `MiniDJ · <status>`, then ` · REC m:ss` while recording (`h:mm:ss` from an hour).
- **The HUD's menu**: `Settings…` first, then a separator, then the items of today; `Start recording` /
  `Stop recording` comes after the routing items, before `Show keybinds`.
- **The HUD**: in the large view the footer's left end holds the marks: `○ REC` (`--legend`) or
  `● REC m:ss` (`--hot`), a button (`data-testid="rec-mark"`) that toggles recording; the input's name
  is no longer there (R7.3). The marks are a list, so the streaming step puts `● LIVE N` before REC.
  In the compact view the status line reads `PLAYING · REC m:ss` while recording.

### 6.9 Start with Windows

In a packaged app on Windows, `startWithWindows` is applied with Electron's login item under the name
`MiniDJ` (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run\MiniDJ`, MiniDJ's own path): when the
setting changes, and at each start when the login item disagrees with the setting. The uninstaller
removes that value (and its `StartupApproved` entry), except in an upgrade, where the new install's
first start writes it again from the kept settings (R-r20). Outside a packaged app nothing is written.

### 6.10 Coming from the Corner HUD

**When.** On first run (no `settings.json` of MiniDJ's own before it loaded) when the Corner HUD's file
exists; and whenever the user presses `Copy from the Corner HUD…` (R-r16). The file is
`%APPDATA%\VoicemeeterCornerHUD\settings.json`; in test mode it comes from `MINIDJ_CORNER_HUD_DIR`, and
from nowhere when that is not set. A file that cannot be read or is not a JSON object is ignored: no
message, one log line (`The Corner HUD's settings could not be read; nothing was copied`). After a
first-run import the settings are saved at once, so the next start is not a first run.

**What is copied** (R-r17, R-r18):

| Corner HUD | MiniDJ |
| --- | --- |
| `key_actions` (keys `0`–`9`, `.`, `/`, `*`, `-`, `+`, `enter`) | `musicKeys`. The Corner HUD leaves unassigned keys out of the file, so a key missing from a present `key_actions` is `none`; `speakers`, `headphones` and unknown actions are `none`; no `key_actions` (or not an object) keeps MiniDJ's keys. As the Corner HUD's own loading does, Enter missing or `none` becomes `filter_toggle` unless `keypad_profile_configured` is true. A `/` left unassigned becomes Reset all, as the preview's files did (R-c10). |
| `music_home_action` | `musicMacroKeys.home` |
| `music_g_actions` (`F13`, `F14`, …) | `musicMacroKeys.f13` … `f24`; keys outside F13 to F24 are not copied |
| either of the two above with an assignment, or `music_ctrl_num_actions` set | `macroKeys` on (R7.4, R-r18) |
| `exclusive_shortcuts` (its keypad's on/off; true when missing) | `keypadSwitchOn` (R7.4) |
| `view_mode` `small` / `large` (`compact` accepted) | `hud.view` `compact` / `large` |
| `opacity` | `hud.opacity` (clamped to 20–100 %) |
| `corner` `bottom-left` / `bottom-right` | `hud.corner`, with the dragged position dropped |
| `monitor_index` (a whole number of 0 or more) | `hud.monitor` |

`musicStarKeys` keeps MiniDJ's defaults. **Not copied, and said so**: F5 and F6 and any `speakers` or
`headphones` assignment (MiniDJ has no output switch); separate Ctrl + keypad assignments
(`music_ctrl_num_actions` that differ from the keys: in MiniDJ, Ctrl with a keypad key does what the
key does); Ctrl with the top-row numbers (`capture_number_row`); F keys outside F13 to F24; the HUD's
dragged position. Everything of VirtualDJ, ELKA and Voicemeeter is outside MiniDJ and not mentioned.

**What the user is told**: a message box, `MiniDJ copied your settings from the Corner HUD.`, with the
list of what was copied, the list of what was not, and `MiniDJ and the Corner HUD both use the keypad:
do not have both armed at once.` The log says `Copied the Corner HUD's keys and layout`. From the
settings window, the same box follows the copy.

**Running.** 5 s and 60 s after start (in test mode, `MINIDJ_CORNER_HUD_CHECKS_MS`), while
`cornerHudWarned` is false and there is a helper, MiniDJ asks the helper (`corner-hud`, which opens the
Corner HUD's mutex). If it is running: a message box, `The Corner HUD is running.`, with `MiniDJ and the
Corner HUD both use the keypad. Do not have both armed at once: turn one off with its keypad switch, or
quit the Corner HUD.`; the log line `The Corner HUD is running`; and `cornerHudWarned` set, so it is
said once ever (R-r19).

### 6.11 The keyboard without a numpad

R7.5's layout, as the draft wrote it: with `letterKeys` on, Ctrl+Alt+F12 switches the letter keys on and
off (it is captured then, and only then); while they are on, Ctrl+Alt with these letters acts as the
keypad key, through the same assignments and layers (`T` is Enter, `G` is `*`): `Q` 9, `A` 8, `W` 6,
`S` 5, `E` 3, `D` 2, `R` `.`, `F` 0, `T` Enter, `X` 4, `Z` 1, `C` 7, `V` `+`, `B` `-`, `G` `*`, `H` `/`.
The hook reports such a chord as the keypad key with a mark of its own (bit 64), whatever Num Lock says,
and pairs its release with its press even when Ctrl or Alt came up first. They start switched off at
every launch. The hook reports the switch (`{"lettersArmed": true}`), and the HUD's badge reads
`LETTER KEYS ARMED` while they are on. It is its own wave; nothing else depends on it (R-r23).

### 6.12 Room for the other steps

- **Settings sections**: a step adds `src/renderer/settings/sections/<name>.tsx` and one line in
  `SECTIONS`; its fields are already patchable through `patchSettings` once its `sanitizeSettings`
  checks them. Appendix A gives the exact contents of the loops-and-effects and streaming sections; this
  step builds neither (R-r24).
- **Key editor**: new actions appear by themselves; the Enter layer appears by itself once its table is
  a settings field.
- **App actions**: a key action that the main process handles (`record_toggle`, later a Go Live key) is
  one entry in the bus's table of app actions.
- **Tray and HUD**: groups in the tray menu and marks in the HUD's footer take one line each.
- **Shared files**: new `AppState` fields are optional; new `EngineConfig` fields are read field by
  field. The streaming step's broadcast tap and this step's record tap are separate fields of the core.
  Where the steps touch the same lines (the core's `process()`, `MUSIC_ACTIONS`, `EngineConfig`, the HUD's
  footer and menu), the merge is the union of both.

### 6.13 Privacy and safety

- Recording file names are a date and a time. The log names files only, and error codes, never paths.
  `AppState.record.file` is a file name; the folder is shown as words (`Music › MiniDJ › Recordings`).
- The settings window opens only fixed addresses (`www.vb-cable.com`) and fixed folders (the recordings
  folder) through main-process commands; it cannot navigate.
- MiniDJ never routes `MiniDJ.exe` and never plays into the cable.
- Device names and the apps' file names reach only the settings window and `settings.json`.

### 6.14 Testing, and what the Windows runner proves

- **Unit**: the WAV writer (header, sizes kept current, parts, a full disk, never over an existing
  file); the dither and the drain (level kept, dither shape, clamping, order across the ring's wrap);
  the settings model, patches and labels; the step sizes in the music channel; the core's record tap
  and dropped frames; the engine configuration; device lists; the press tracker and the key table with
  macro keys; the Corner HUD import (a full file, a partial one, garbage, Enter's rule, `/`, macro
  evidence, the report text); the recorder (names, collisions, errors, sessions, seconds); the bus (the
  patch command, app actions, record and devices messages); the key editor's model (layers found at run
  time, duplicates, restore); the settings page's sections rendered to markup; the tray and the menus;
  the HUD's marks.
- **App tests (Linux)**: a recording of the test signal (both tones at their level, on their side);
  quitting while recording; a folder that cannot be made; a sound engine that restarts while
  recording; the settings window (opening once, the key editor, a step size, an output that is missing,
  the apps list from the fake helper, About and its link, Start with Windows saved); the Corner HUD
  import on first run and not on the next, a broken file, the button, and the running warning with the
  fake helper; the HUD's REC mark.
- **Windows runner**: the helper alone: macro keys through the real hook with Num Lock on (P21), the
  Corner HUD's mutex seen by `corner-hud` (P22), letter chords (P23). The installed app: F13 and
  Ctrl+Home act with Notepad in front and do not reach it, and pass through with macro keys off; a
  recording of the routed tone in the real `Music\MiniDJ\Recordings` (48 kHz, 16-bit, stereo, the
  tone's level, the log naming the file and never the folder); a running Corner HUD told once; Start
  with Windows writing and removing its entry; the outputs never listing the cable, a chosen output
  playing and a missing one falling back.

## 7. Left to the builder

The page's exact pixel layout within the stated sizes and tokens; the components' internal structure;
how the slider throttles; the dropdowns' widths; the wording of notes not quoted here; how the worker
schedules its drains within 50 ms; the exact `windows` crate calls for opening the mutex; the order of
rows within a section beyond what is listed; the CSS class names; whether the Recorder uses an
`EventEmitter` or callbacks, so long as the plan's interfaces hold.

## 8. Rulings

Each was a question for the owner; under the instruction to go ahead it is decided here.

- **R-r1 The record tap and the chain.** The core copies the program bus after the limiter into a 4 s
  shared ring; a worker in the engine window dithers it to 16-bit PCM in 100 ms chunks; the main process
  writes the file. *Cost if wrong:* about 192 KB a second over IPC; a main process that fell four
  seconds behind (it never has) would lose audio, and the log would say so.
- **R-r2 Recording is independent of streaming.** Its own ring, its own command and its own message;
  the draft's renaming of the streaming plan's `broadcast` message into a shared `tap` is dropped.
  *Cost if wrong:* two ring writes per block where one could do (about 0.02 ms each).
- **R-r3 File names and parts.** `MiniDJ <yyyy-mm-dd> <hh-mm-ss>.wav` in local time; ` (2)`, ` (3)` when
  taken; past 3.5 GiB, `… part 2.wav`. *Cost if wrong:* a set over about five hours is two files in a
  player; two recordings started in the same second get a number.
- **R-r4 Crash safety.** The header's sizes every 10 s and a background `fdatasync` after each; plain
  writes between. *Cost if wrong:* a power cut can lose the last ten seconds and whatever Windows had
  not yet put on disk; a crash of MiniDJ alone loses only the header's last ten seconds (players that
  trust the header stop there).
- **R-r5 Stop is immediate.** The file closes at once; the last 0.15 s or less still in flight is not
  written; chunks of an ended session are dropped. *Cost if wrong:* a recording ends a fraction of a
  second early.
- **R-r6 A restarted sound engine goes on recording into the same file.** The time it was down is
  missing from the file. *Cost if wrong:* the file is shorter than the clock by that gap, with a join
  where it restarted.
- **R-r7 Recording's controls.** Tray, HUD menu, the HUD's REC mark (a button), the settings window,
  and `record_toggle` (unassigned by default) as an app action that never reaches the engine. *Cost if
  wrong:* a stray click on REC starts a recording, and a second click stops it.
- **R-r8 The settings window.** One framed window, sections from a registry, every control live, no
  Save or Cancel. *Cost if wrong:* a change cannot be cancelled, only set back.
- **R-r9 One validated patch command.** A patch is applied whole or ignored whole; any value
  `sanitizeSettings` would change makes it ignored. *Cost if wrong:* any MiniDJ page can set any
  setting (all pages are MiniDJ's own and checked as such).
- **R-r10 The key editor.** The guide's keypad picture with a line per layer and an inspector with a
  dropdown per layer; layers and actions found at run time; duplicates marked, never refused. *Cost if
  wrong:* a whole layer is read one key at a time.
- **R-r11 Step sizes are settings, and labels follow them.** The three tap steps and the three big moves.
  *Cost if wrong:* six sliders more; the guide's labels change with the steps.
- **R-r12 Macro keys have a table of their own and no layers.** A macro key pressed while `*` is held
  does its own action and does not spoil `*`'s tap. *Cost if wrong:* a macro key cannot have a `*`
  variant (another F key can take that action).
- **R-r13 The hook knows Home and F13 to F24.** Reported only when in the table, with exact modifiers;
  the layer rule is for keypad keys only. *Cost if wrong:* Ctrl+Shift+Home or Ctrl+F13 pass through to
  the game (they are not what the G-keys send).
- **R-r14 The output device by its name.** Never the cable; the Windows default while it is missing,
  back when it returns; names never logged. *Cost if wrong:* two devices with the same name cannot be
  told apart (the first is used).
- **R-r15 The apps list is Windows' sound sessions.** Every 3 s while the settings window is open.
  *Cost if wrong:* an app that has made no sound since it started is not listed until it does (MiniDJ
  could not route it before then anyway); a helper run every 3 s while the window is open.
- **R-r16 First run and a button.** The Corner HUD is copied on first run and from `Copy from the Corner
  HUD…`, because the owner's first run was the preview. *Cost if wrong:* none for friends (no file, no
  button); one more button for the owner.
- **R-r17 What the import maps.** As the table in section 6.10, `small` being compact, a `/` left
  unassigned becoming Reset all, the `*` layer kept at MiniDJ's defaults, and what it cannot copy said
  in the message. *Cost if wrong:* a `/` the owner cleared on purpose gets Reset all (one dropdown to
  clear); a Corner HUD G-key that sent Ctrl with a keypad key for a different action does the key's
  action until it is moved to an F key.
- **R-r18 A set `music_ctrl_num_actions` also turns macro keys on** (it shows the Corner HUD was driven
  by Ctrl+keypad macros), extending R7.4. *Cost if wrong:* Ctrl with keypad keys is kept from other
  apps even with Num Lock on, as the Corner HUD did; one switch turns it off.
- **R-r19 A running Corner HUD is found by its mutex**, 5 s and 60 s after start, and said once ever.
  *Cost if wrong:* a Corner HUD started more than a minute after MiniDJ is not mentioned in that run
  (it is at the next start, until said once).
- **R-r20 Start with Windows is Electron's login item, named `MiniDJ`.** Written when the setting
  changes and corrected at start in a packaged app; removed by an uninstall, not by an upgrade. *Cost
  if wrong:* if the user switched it off in Task Manager, Windows keeps it off while the setting reads
  on (Windows' own switch wins).
- **R-r21 Additions that leave other steps alone.** New `AppState` fields optional; new settings fields
  default when absent; version stays 2; new `EngineConfig` fields read field by field. *Cost if wrong:*
  none known.
- **R-r22 The settings window wears the HUD's look.** It imports `hud.css` and overrides only scrolling
  and the background. *Cost if wrong:* a later change to the HUD's base rules reaches the settings page
  too.
- **R-r23 The no-numpad preset stays in this step**, as the draft placed it, in its own wave that
  nothing else needs; it starts switched off at every launch. *Cost if wrong:* one task that could have
  waited; until it lands, friends without a numpad cannot mix.
- **R-r24 Other steps add their own sections.** Appendix A gives their contents; this step builds none.
  *Cost if wrong:* until a step adds its section, its settings stay where that step put them (the
  HUD's menu, the Go Live panel).
- **R-r25 The settings window does not forward keys.** *Cost if wrong:* off Windows, keypad keys typed
  in it do not reach the music (on Windows the hook takes them while armed, from any window).
- **R-r26 One recordings folder.** `Music\MiniDJ\Recordings`, no choice. *Cost if wrong:* a user who
  wants another folder moves files by hand.
- **R-r27 A failed recording says so once.** A message box with the reason and the file; the REC mark
  goes back to `○ REC`; the reason stays in the settings window. *Cost if wrong:* a message box can
  appear over a game in the rare case of a full disk.

## Appendix A. The sections the other steps add

Each is a file in `src/renderer/settings/sections/` and one line in `SECTIONS` (between Recording and
General), using the shared controls and `patch()`. Neither is built by this step.

- **Loops and effects** (`loops.tsx`, id `loops`, title `Loops and effects`), once `Settings` has
  `loopEnd` and `holdLatch`: `When a loop ends` with two choices, `Rejoin Spotify` (`loopEnd:
  'rejoin'`) and `Carry on from the loop` (`'continue'`); and the switch `Hold effects stay on after a
  double press` (`holdLatch`). Its test renders the section for `sanitizeSettings({ loopEnd:
  'continue', holdLatch: true })` and finds `Carry on from the loop` chosen and the switch on.
- **Streaming** (`streaming.tsx`, id `streaming`, title `Go Live`), once `Settings` has `stream`:
  `DJ name` (a text box, 1 to 40 characters, sent on change of focus), `Quality` (128, 192, 256, 320 and
  510 kbps), `Listener limit` (1 to 100), `Share on the local network too` (`stream.lan`); and in About,
  `The Go Live link uses cloudflared by Cloudflare, under the Apache License 2.0.` Its test renders it
  for `sanitizeSettings({ stream: { kbps: 320, cap: 10, lan: true, dj: 'Night' } })`.

## Appendix B. The builder check

This session had no tool for handing the document to a separate reader, so the check was done here
by reading the document as a desktop-app engineer who had not seen the conversation, with the
prompt's question: what would I still need answered before planning, where a wrong guess would
matter? The questions found, and how each was settled in the text above:

1. *Does the record tap come before or after the probe, and does a mute reach the file?* After the
   limiter and before the probe; a mute is recorded as silence, as the stream would carry it
   (section 6.1).
2. *What happens to chunks in flight when Stop is pressed, or when a new recording starts at once?*
   Session numbers; chunks of an ended session are dropped (6.1, R-r5).
3. *What does a restarted engine do mid-recording?* It starts with `record` in its configuration and
   goes on in the same file (6.1, R-r6).
4. *How does the settings window learn things that are not settings (devices, apps, displays)?* The
   `SettingsInfo` channel (6.2, 6.3).
5. *How does a section change a field the bus does not know (the parallel steps' fields)?* The patch
   command and `applySettingsPatch` (6.2, R-r9).
6. *How does the key editor learn which settings field holds a layer?* `layerField` by identity, with a
   guard test (6.4).
7. *Which modifiers count for Ctrl+Home and F keys, and do they need the keypad switch?* Exactly Ctrl
   for Home, none for F keys; the switch is required, as for Ctrl+keypad (6.5).
8. *Is the Corner HUD's `view_mode` "compact" or "small"?* `small` (from `overlay.py`); `compact`
   accepted too (6.10).
9. *Where does the owner's import come from if his first run was the preview?* The button (R-r16).
10. *What exactly counts as "the cable" when listing outputs, given Voicemeeter is also VB-Audio's?*
    `VB-Audio Virtual Cable` or a name starting `CABLE In` (6.6).
11. *Is the login item written in test mode on the runner?* Whenever the app is packaged, so the
    installed app on the runner writes it and the built app in Linux tests does not (6.9).
12. *What does `MiniDJ.exe` in the apps list do?* It is never listed and never kept in `routedApps`
    (6.2, 6.7).
