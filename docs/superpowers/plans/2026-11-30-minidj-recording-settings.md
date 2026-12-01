> Replaced by 2026-12-01-minidj-recording-settings.md, which builds on the design 2026-12-01-minidj-recording-settings-design.md; its rulings R7.1 to R7.5 hold.

# MiniDJ Recording, Settings, Tray, Key Editor and Corner HUD Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 7: Record writes the mix the stream carries to a WAV file in `Music\MiniDJ\Recordings`; a settings window holds every choice (keys and step sizes, feel, the apps sent through MiniDJ, input and output devices, loops, streaming, start with Windows, macro keys); the tray offers everything the design names; and on first run MiniDJ copies the Corner HUD's keys and layout.

**Architecture:** The engine core gets a second output tap beside the stream's: a record ring, read by a recorder worker in the engine window that turns the floats into dithered 16-bit PCM and sends it to the main process in 100 ms chunks, where a `WavWriter` appends to the file and keeps its header current. The settings window is a normal framed React window speaking the same bus commands as the HUD. Keys gain an editor and, behind the macro-key setting, Ctrl+Home and F13 to F24, which the Rust hook learns to report. A small importer reads the Corner HUD's `settings.json` once.

**Tech Stack:** As before. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`, sections 5 ("Music mode" — which apps, macro keys; "Rules for keys"; "The HUD window"; "Coming from the Corner HUD"; "Recording"; "Closing and removing" — start with Windows), 7 ("Audio engine" — output device; "Bringing Spotify in" — input choice; "Keyboard"), 8 (VB-CABLE credit in the settings window), 9, 13. Builds on the streaming plan's broadcast tap (`2026-11-30-minidj-streaming.md`, Task 2).

## Global Constraints

- **Recording** writes the same mix the stream carries (the program bus after the limiter) to a WAV file in `Music\MiniDJ\Recordings` (Electron's `music` path, then `MiniDJ/Recordings`). WAV only. 48 kHz, stereo, 16-bit PCM with TPDF dither. Named `MiniDJ <yyyy-mm-dd> <hh-mm-ss>.wav` (local time); a recording that reaches 3.5 GB continues in `… (2).wav`, then `(3)`, so no file passes the WAV limit of 4 GB. The header is brought up to date every 10 s, so a crash leaves a file that plays up to the last update.
- **Every key assignment and every step size can be changed in settings.** Steps: EQ 1.92 dB (0.5 to 6), volume 2 dB (0.5 to 6), filter 1 position (1 to 3). Feel: tap 0.06 s, hold delay 0.35 s, hold centre-to-end 6 s (the existing ranges).
- **Macro keys** (off by default) also accept Ctrl with a keypad key as that key, whatever Num Lock says, and let **Ctrl+Home and F13 to F24** be assigned. The hook reports those keys only while the setting is on and they are assigned.
- **A preset for keyboards without a numpad** uses a toggle hotkey to arm and Ctrl+Alt letter chords (layout: ruling R7.5, Task 5b).
- **Which apps:** Spotify by default; settings list the apps currently making sound, and any of them can be sent through MiniDJ. Everything else stays on its normal path.
- **Output** follows the Windows default device unless the user picks another; **the cable is never offered as an output**. The input is `CABLE Output` unless the user picks another (so other cables and mixers work).
- **Starting with Windows** is a setting, off by default.
- **The tray** shows or hides the HUD and offers Go Live, copy link, Record, settings and quit (the mode switch arrives with DJ mode in Build 2).
- **Right-click opens settings**: the HUD's right-click menu gains `Settings…` at its top (the menu stays, ruling R7.1).
- **Corner HUD import**, on first run only (no `settings.json` of MiniDJ's own yet) and only if `%APPDATA%\VoicemeeterCornerHUD\settings.json` exists: the key assignments, macro-key settings, view, opacity, corner and monitor. The speakers and headphones keys are not carried over. If the Corner HUD is running, MiniDJ says once that the two should not have their keypads armed at the same time.
- The settings window and README name VB-CABLE as a VB-Audio product, link to `www.vb-cable.com` and say it is donationware; they name `cloudflared` and its licence.
- Unchanged: Spotify never silent because of MiniDJ; test hooks only in test mode; app tests through `tests/support/launch.ts` with 2 s margins and `finally`; listener addresses and the user's name never in state, logs or files (a recording's file name carries a date, never the user's name); plain-words documents; runner results with run numbers; commit per task with the attribution lines; no model names.

## Review Focus

1. **The disk fills, the folder cannot be made, or the file is locked mid-recording.** Expected: recording stops with a plain message (`Recording stopped: the disk is full`), what was written stays playable, audio and the stream go on. Pinned in Task 2.
2. **MiniDJ crashes or the PC loses power while recording.** Expected: the file plays up to its last header update (at most 10 s lost). Pinned in Task 1.
3. **A key assigned twice, or an Enter-layer assignment that collides with a plain one.** Expected: the editor allows it (it is the user's choice) but marks the duplicates; the key table sent to the hook has no duplicate entries. Pinned in Task 5.
4. **A Corner HUD settings file that is old, partial, or not JSON.** Expected: whatever can be read is taken, the rest keeps MiniDJ's defaults, and a broken file is ignored without a message box. Pinned in Task 7.
5. **The chosen output device is unplugged.** Expected: the engine falls back to the Windows default and the settings window shows it as missing; it switches back when the device returns. Pinned in Task 4.

## File Structure

```
src/main/record/wavWriter.ts      WavWriter: header, 16-bit append, periodic header update, split at 3.5 GB
src/main/record/recorder.ts       Recorder: start/stop, file naming, chunks from the engine, errors → state
src/engine/recorder.worker.ts     reads the record ring, dithers to 16-bit, posts 100 ms chunks
src/engine/core.ts, host.ts       the record tap beside the stream tap
src/main/windows/settingsWindow.ts  the settings window
src/renderer/settings/            the settings page: Keys, Feel, Sound, Apps, Loops, Streaming, General, About
src/shared/settings.ts            steps, macro keys (home, f13–f24), output device, start with Windows
src/keys/*, native/helper/src/keyid.rs, decider.rs   Ctrl+Home and F13–F24
src/main/cornerHud.ts             reads the Corner HUD's settings; detects it running
src/main/tray.ts, src/main/windows/hudWindow.ts, src/renderer/hud/Hud.tsx   Record, Settings, the REC mark
```

---

### Task 1: The WAV writer

**Files:** Create `src/main/record/wavWriter.ts`, `tests/unit/main/wavWriter.test.ts`.

**Interfaces:** `class WavWriter { static open(path: string, o?: { headerEveryMs?: number /* 10000 */; splitBytes?: number /* 3.5 GiB */; now?: () => number }): WavWriter; append(pcm: Int16Array /* interleaved stereo */): void; close(): void; readonly files: string[]; readonly frames: number }` — writes a 44-byte PCM header (48000 Hz, 2 channels, 16 bits) with sizes kept current at least every `headerEveryMs` and at `close`; at `splitBytes` of data it closes the file and opens `<name> (2).wav`, `(3)`…; synchronous file calls (`fs.openSync`, `writeSync`) so a crash loses at most what the last write did not reach; throws on a write error (the recorder handles it).

- [ ] **Step 1: Failing tests** — a file of 1 s of a known pattern reads back (header fields exact, data equal); after appends without `close`, the header sizes equal the data written as of the last update (`headerEveryMs: 0` makes every append update it); a `splitBytes` of 48000 × 4 makes three files from 2.5 s, named `x.wav`, `x (2).wav`, `x (3).wav`, the last with 0.5 s; `close` twice is harmless.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS). **Step 5: Commit** — "Add a WAV writer that keeps its header current and splits before 4 GB"

### Task 2: Recording through the engine

**Files:** Create `src/engine/recorder.worker.ts`, `src/main/record/recorder.ts`; modify `src/engine/protocol.ts`, `core.ts`, `host.ts`, `src/preload/engine.ts`, `src/main/bus.ts`, `src/shared/state.ts`, `src/main/index.ts`; tests `tests/unit/engine/core.test.ts`, `tests/unit/main/recorder.test.ts`, `tests/app/record.spec.ts`.

**Interfaces:**
- `ToCore` `{ t: 'broadcast' }` becomes `{ t: 'tap'; name: 'stream' | 'record'; ring: RingHandles | null }` (the stream plan's message renamed; both taps get the same post-limiter frames).
- `EngineCommand` gains `{ cmd: 'record'; on: boolean }`: the host attaches a 2 s record ring and starts `recorder.worker.ts`, which converts to 16-bit with TPDF dither (two uniform random values in ±0.5 LSB summed) and posts 4800-frame chunks; the host forwards them with the bridge's `sendRecord(chunk: Int16Array)`; the bus emits `'record'`.
- `Recorder`: `start(): { ok: true; file: string } | { ok: false; reason: string }` (makes the folder; refuses while recording), `stop(): void`, `onChunk(pcm)`; on any write error it stops and sets the reason (`The disk is full.` for `ENOSPC`, `The recording folder could not be written.` otherwise). `AppState.record = { on: boolean; seconds: number; file: string | null; reason: string | null }` — `file` is the file name only (never the folder, which holds the user's name).
- `AppCommand` gains `startRecording`, `stopRecording`, `toggleRecording`, `showRecordings`; `MusicActionId` gains `record_toggle` (`Record on / off`, unassigned by default). Quitting stops a recording cleanly (a shutdown step).

- [ ] **Step 1: Failing tests** — the core feeds both taps; the recorder's state and errors with a fake writer (`ENOSPC` → `The disk is full.`, audio unaffected); the app test: with the test signal, `startRecording` for 3 s then `stopRecording` → a WAV in the test's music folder (in test mode `MINIDJ_MUSIC_DIR`) of 3 ± 0.3 s whose left channel carries 440 Hz and right 620 Hz at the level the engine probe reads (± 1 dB); `record.on` true then false; the state never carries a path with a folder.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS). **Step 5: Commit** — "Record the mix to WAV files in Music\\MiniDJ\\Recordings"

### Task 3: Settings model: steps, macro keys, output device, start with Windows

**Files:** Modify `src/shared/settings.ts`, `src/shared/actions.ts`, `src/dsp/musicChannel.ts`, `src/engine/protocol.ts`, `src/main/bus.ts`, `src/main/index.ts`; tests in `tests/unit/shared/settings.test.ts`, `tests/unit/dsp/musicChannel.test.ts`, `tests/unit/main/bus.test.ts`.

**Interfaces:**
- `Settings.steps = { eqDb: 1.92, volumeDb: 2, filterPositions: 1 }` (ranges in Global Constraints); the engine config carries them and `{ cmd: 'steps' }` updates them; `MusicChannel` uses them instead of the constants for taps (holds keep their rates).
- `Settings.macro = { home: MusicActionId | 'none'; f: Record<'f13' … 'f24', MusicActionId | 'none'> }` (all `none`), used only while `macroKeys` is on.
- `Settings.outputDevice: string | null` (a device label; null = the Windows default); `Settings.startWithWindows` already exists: `index.ts` applies it with `app.setLoginItemSettings({ openAtLogin })` on Windows (only in a packaged app).
- `AppCommand`s: `setSteps`, `setFeel`, `setMusicKey { layer: 'plain' | 'enter'; key; action }`, `setMacroKey { key: 'home' | 'f13' … 'f24'; action }`, `resetKeys`, `setOutputDevice { label: string | null }`, `setInputMatch { match: string }`, `setRoutedApps { apps: string[] }`, `setStartWithWindows { on }`, `setDjName`… each validated as the existing ones are (a bad payload ignored entirely).

- [ ] **Step 1: Failing tests** — sanitising each new field (ranges, unknown actions → `none`, keys outside the list dropped); a channel with steps 1 dB / 3 dB / 2 positions taps by those; each command's validation. **Step 2–4.** **Step 5: Commit** — "Settings for step sizes, macro keys, the output device and starting with Windows"

### Task 4: Devices: the output choice and the input choice

**Files:** Modify `src/engine/host.ts`, `src/engine/input.ts`, `src/preload/engine.ts`, `src/main/bus.ts`; tests `tests/unit/engine/input.test.ts`, `tests/app/engine.spec.ts`.

**Interfaces:** the engine reports `devices: { outputs: string[]; inputs: string[]; output: string | null; outputMissing: boolean }` in its state (labels only; any label containing `CABLE Input` or `VB-Audio` is left out of `outputs`); `{ cmd: 'output'; label: string | null }` → `AudioContext.setSinkId` with the matching device id, the default when null or not found (`outputMissing` true while a chosen label is absent), switching back when it appears (on `devicechange`). The input choice reuses `inputMatch`.
- [ ] **Step 1: Failing tests** — `outputs` never lists a cable (unit, with a fake device list); the app test lists Chromium's fake devices and a choice of an unknown label reports `outputMissing` while audio keeps flowing. **Step 2–4.** **Step 5: Commit** — "Choose the output and input devices; never offer the cable as an output"

### Task 5: Ctrl+Home and F13 to F24 through the hook

**Files:** Modify `native/helper/src/keyid.rs`, `native/helper/src/decider.rs` (and the table parsing in `native/helper/src/win/hook.rs` if needed), `src/keys/keyIds.ts`, `src/keys/table.ts`, `src/keys/pressTracker.ts`, `src/main/keys/helperKeySource.ts`, `src/main/keys/focusedKeySource.ts`; tests in Rust and `tests/unit/keys/*`, `tests/unit/main/helperKeySource.test.ts`, and a runner check in `tests/app/windows-e2e.spec.ts` (keypad test: with macro keys on and F13 assigned to `high_up`, `test sendkeys f13` raises HIGH and the witness does not see F13; with macro keys off, F13 passes through).

**Interfaces:** `KeyId` gains `'home'` (only with Ctrl) and `'f13'` … `'f24'`; `buildKeyTable` adds `{ key: 'home', mods: MOD_CTRL, numLockOff: false }` and `{ key: 'f13', mods: 0, numLockOff: false }`… only for assigned macro keys while `macroKeys` is on; the hook reports and swallows exactly those (Ctrl+Home is the navigation Home with Ctrl, not keypad 7); `test sendkeys` learns `f13`…`f24` and `home`. The table sent to the hook never holds a duplicate entry. The hook still never reports any other key outside the keypad.
- [ ] **Steps:** failing Rust and TS tests (identification by virtual key and scan code; the decider swallows only table entries; duplicates removed) → implement → pass → `cargo check --target x86_64-pc-windows-msvc` → commit — "Let macro keys assign Ctrl+Home and F13 to F24"

### Task 5b: The preset for keyboards without a numpad

**Files:** Modify `native/helper/src/keyid.rs`, `decider.rs`, `cli.rs` (`test sendkeys` gains `ctrl+alt+<letter>`, `ctrl+alt+f12`), `src/keys/*`, `src/main/keys/*`, `src/shared/settings.ts`, `src/shared/state.ts`, `src/renderer/hud/format.ts`; tests in Rust, `tests/unit/keys/*`, and the runner's keypad test.

**Interfaces:** `Settings.letterKeys: boolean` (off). While on, **Ctrl+Alt+F12** toggles the letter keys armed (it is always captured then, and only then); while armed, Ctrl+Alt with these letters acts as the keypad key named, through the same assignments and the same Enter layer (Ctrl+Alt+T held is keypad Enter held): `Q` 9, `A` 8, `W` 6, `S` 5, `E` 3, `D` 2, `R` `.`, `F` 0, `T` Enter, `X` 4, `Z` 1, `C` 7, `V` `+`, `B` `-`, `G` `*`, `H` `/`. The hook reports and swallows only those chords, only while armed; unarmed, nothing but Ctrl+Alt+F12. The HUD badge reads `LETTER KEYS ARMED` / `LETTER KEYS OFF` while the preset is on. The README warns that while armed, Ctrl+Alt+letter chords (AltGr on many keyboards) are kept from other apps.
- [ ] **Steps:** failing Rust and TS tests (the toggle; each chord maps to its keypad key, Enter layer included; nothing reported unarmed; press and release paired) and a runner check (`ctrl+alt+f12`, then `ctrl+alt+q` raises HIGH and the witness sees nothing; disarmed, `ctrl+alt+q` reaches the witness) → implement → pass → commit — "A preset for keyboards without a numpad: Ctrl+Alt+F12 arms letter chords that act as the keypad"

### Task 6: The settings window

**Files:** Create `src/main/windows/settingsWindow.ts`, `src/renderer/settings/{index.html,main.tsx,settings.css}`; modify `electron.vite.config.ts` (entry), `src/preload/ui.ts` (the page's needs: the settings, the apps making sound, the device lists), `src/main/bus.ts`, `src/main/windows/hudWindow.ts` (`Settings…` first in the menu), `src/main/tray.ts`; tests `tests/app/settings.spec.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/unit/main/tray.test.ts`.

**Interfaces:** one framed, resizable window (720 × 560), opened by `showSettings` (HUD menu, tray, a second `Settings…` while open brings it to the front). Sections down the left: **Keys** (the key editor: a keypad picture for the plain layer and one for the Enter layer, each key a dropdown of every Music action's label; macro keys Ctrl+Home and F13–F24 under them while macro keys are on; duplicates marked with a small orange dot and `also on <key>`; `Restore the default keys`), **Feel** (tap speed, hold delay, hold speed, the three step sizes, each a slider with its value), **Sound** (output device: `Windows default` and the devices; input: the inputs, `CABLE Output` first), **Apps** (the apps making sound now, from the routing manager's last session list, each with a checkbox `Send through MiniDJ`; apps already chosen but not running listed too; Spotify checked by default), **Loops and effects** (loop end, hold latch), **Streaming** (DJ name, quality, cap, local network), **General** (start with Windows, macro keys, the keypad switch, HUD opacity), **About** (version; `VB-CABLE is made by VB-Audio. It is donationware: www.vb-cable.com` with the link opening in the browser; `The Go Live link uses cloudflared by Cloudflare, under the Apache License 2.0`). Every control sends its command at once (no Save button) and follows the state.
- [ ] **Steps:** failing app tests (open from the menu; change a key, a step, the output, an app; the settings file and the HUD follow; the About text and its link's URL; the window never navigates) → implement → pass → commit — "Add the settings window with the key editor"

### Task 7: Coming from the Corner HUD

**Files:** Create `src/main/cornerHud.ts`; modify `src/main/index.ts`, `src/main/settingsStore.ts` (whether the file existed before load); tests `tests/unit/main/cornerHud.test.ts`, `tests/app/lifecycle.spec.ts`.

**Interfaces:** `importCornerHud(raw: unknown, base: Settings): { settings: Settings; imported: boolean }` — from the Corner HUD's `settings.json`: `key_actions` (keys `0`–`9`, `.`, `/`, `*`, `-`, `+`, `enter`; a key missing from a present `key_actions` is `none`, as the Corner HUD treats it; `speakers`, `headphones` and unknown actions become `none`; no `key_actions` at all keeps MiniDJ's defaults), `music_home_action` → `macro.home`, `music_g_actions` (`F13`–`F24`) → `macro.f`, `macroKeys` on when either has an assignment, `view_mode` (`large`/`compact`), `opacity` (0.2 to 1), `corner` (`bottom-left`/`bottom-right`), `monitor_index` (a whole number ≥ 0); nothing else. `cornerHudRunning(processes: { name: string; commandLine: string }[]): boolean` — a Python process whose command line holds `overlay.py` from a `Voicemeeter` folder, or `CornerHUD`. On first run with the file present: the import, a log line `Copied the Corner HUD's keys and layout`, and a one-time message box saying what was copied; at every start, if the Corner HUD is running and the message has not been shown before: `The Corner HUD is running. MiniDJ and the Corner HUD both use the keypad: do not arm both at once.` (remembered in the settings as `cornerHudWarned`). In test mode the Corner HUD folder comes from `MINIDJ_CORNER_HUD_DIR`.
- [ ] **Steps:** failing tests (a full file, a partial one, garbage, a missing file; speakers keys dropped; the running check) and an app test (a fake Corner HUD folder: first launch imports and the HUD opens compact at bottom-left with its opacity; a second launch imports nothing) → implement → pass → commit — "Copy the Corner HUD's keys and layout on first run"

### Task 8: The tray and the HUD's REC mark

**Files:** Modify `src/main/tray.ts`, `src/main/windows/hudWindow.ts`, `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`; tests `tests/unit/main/tray.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/unit/renderer/format.test.ts`, `tests/app/hud.spec.ts`.

**Interfaces:** tray menu: `Hide HUD`/`Show HUD`, `Go Live…`/`Stop the stream`, `Copy the link` (live only), `Start recording`/`Stop recording`, `Show recordings`, `Settings…`, separator, `Keypad keys`, `Show keybinds`, separator, `Quit MiniDJ`. The HUD's large footer: `● LIVE N` (green, while live) and `● REC m:ss` (red, while recording) / `○ REC` (muted) — the mock-up's footer — replacing the input's name, which moves into the settings window's Sound section. The tooltip: `MiniDJ · <status>` plus ` · LIVE N` and ` · REC m:ss` when on.
- [ ] **Steps:** failing tests → implement → pass → commit — "The tray offers Go Live, the link, recording and settings; the HUD shows LIVE and REC"

### Task 9: Hand-over (the controller, after the green run)

- [ ] Push; every job green on one commit. README: recording (where, format, the split, what a crash keeps), the settings window section by section, macro keys and F13–F24, the output and input choices, start with Windows, the Corner HUD import and the warning. Checklist: recording an hour plays back cleanly; the settings take effect at once; the key editor with a real keypad; macro keys from the owner's keyboard macros (Ctrl+keypad, Ctrl+Home, F13–F24); output switching to headphones; start with Windows; the Corner HUD import on the owner's PC (its keys, compact view, corner and opacity) and the warning with the Corner HUD running. `docs/windows-proofs.md`: the macro-key runner check. Amendments.

## Rulings

- **R7.1 Right-click keeps its menu, with `Settings…` first.** The design says right-click opens settings; the preview's menu holds quick choices the owner already uses. *Cost if wrong:* one more click to the settings window.
- **R7.2 16-bit with TPDF dither**, CD quality, an hour about 660 MB. *Cost if wrong:* 24-bit would take half as much again, for detail below the limiter's noise.
- **R7.3 The footer's input name moves to the settings window**, to make room for LIVE and REC as the mock-up shows. *Cost if wrong:* the input name is one window away.
- **R7.4 Macro keys:** the Corner HUD's `music_home_action` and `music_g_actions` turn MiniDJ's macro keys on; its `exclusive_shortcuts` (its keypad's own on/off) maps to MiniDJ's keypad switch. *Cost if wrong:* the owner flips one setting.
- **R7.5 The no-numpad preset's layout:** Ctrl+Alt+F12 arms it (function keys are never AltGr characters); its letters act as keypad keys, so the key editor's assignments and the Enter layer apply to both. *Cost if wrong:* while armed, Ctrl+Alt+letter (AltGr on many European layouts) cannot type its character; disarming gives it back.

## Amendments made during execution

(None yet.)
