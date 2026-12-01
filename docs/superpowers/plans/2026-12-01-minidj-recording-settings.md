# MiniDJ Recording, Settings Window, Tray, Key Editor and Corner HUD Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 7: record the mix to WAV files in `Music\MiniDJ\Recordings`; one settings window in MiniDJ's own look where every choice acts at once (keys on every layer, feel and step sizes, sound devices, the apps sent through MiniDJ, recording, general choices, credits); the rest of the tray; a key editor with macro keys (Ctrl+Home, F13 to F24) that the hook learns; Start with Windows; the Corner HUD's settings copied on first run and on request; and a preset for keyboards without a numpad.

**Architecture:** The engine core copies the program bus, after the limiter, into a 4 s record ring; a worker in the engine window turns it into dithered 16-bit PCM in 100 ms chunks that the main process's `Recorder` appends to a `WavWriter`. Every setting the window shows changes through one validated `patchSettings` command (`applySettingsPatch`), so a section is one file and one line in a registry, and the parallel steps' fields need no new command. What is not a setting (device names, the apps making sound, displays) travels to the window as `SettingsInfo`. Self-contained modules come first; the wiring into shared files comes later, in smaller waves.

**Tech Stack:** As before: Electron 45.5.0 (Chromium 140), TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0, the Rust helper with `windows` 0.61. No new dependencies (React's own `react-dom/server` renders sections in the unit tests).

**Spec:** `docs/superpowers/specs/2026-12-01-minidj-recording-settings-design.md` (rulings R-r1 to R-r27, its builder check in Appendix B; the binding authority for this step), on top of `docs/superpowers/specs/2026-11-27-minidj-design.md` sections 5, 7, 8, 9, 11 and 13. Background whose decisions hold: the draft plan `2026-11-30-minidj-recording-settings.md` (rulings R7.1 to R7.5) and `2026-11-30-minidj-controls-and-look.md` (`KEY_LAYERS`, `musicStarKeys`, the look's tokens, settings version 2). Built on top of two steps merged first: streaming (`docs/superpowers/specs/2026-12-01-minidj-streaming-design.md`) and loops and effects (`docs/superpowers/specs/2026-12-01-minidj-loops-effects-design.md`).

## How to read this plan

- **Waves.** Tasks are numbered *wave.task*. All tasks of a wave can be built at the same time by different implementers: each touches only the files in its **Files** block, and those blocks are disjoint within a wave. A task uses only what earlier waves made (its **Interfaces → Consumes** says what). Start a wave once every task of the wave before it is merged.
- **The two steps merged first.** This plan is built on a branch that already has the streaming step and the loops-and-effects step merged. Only **Wave 7** needs what they add (it says so in its title); every other wave works with or without them. Where a task edits code those steps also changed (the core's `process()`, `EngineConfig`, `MUSIC_ACTIONS`, `Settings`, `AppState`, `AppCommand`, `index.ts`, test fixtures that list whole objects), keep what they added and add this step's part beside it. Names this plan takes from their designs: `musicEnterKeys`, `loopEnd` (`'rejoin' | 'continue'`), `holdLatch`, `Settings.stream` (`kbps`, `cap`, `lan`, `dj`), the `setStream` command, `AppState.live` (`LiveState`), the tray and HUD-menu group `Go Live` / `Stop the stream` / `Copy the link` / `Go Live panel…`, the HUD menu's `When a loop ends` submenu and `Hold effects stay on after a double press`, the LIVE mark. If the merged code names one of these differently, use the merged name and record the difference in this plan's amendments.
- **Proof numbers.** P21, P22 and P23 were the next free proof numbers when this plan was written. If a merged step has taken them, use the next free ones in the same order (macro keys, the Corner HUD's mutex, letter chords) and say so in the amendments.
- Run commands from the repository root. Each task ends with `npm run typecheck && npm test` green, plus the app tests it names (`npm run build && xvfb-run -a npx playwright test <files>`) and, for helper tasks, `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc` (CI runs both; add the target first with `rustup target add x86_64-pc-windows-msvc`).
- Test code in a task is to be written as given; values in it are this plan's decisions. "Add to the file's helper" means: extend the helper of that test file as described, nothing else changes in it.
- Commit after every task with the message given, ending with the executing session's attribution lines; never a model name anywhere.

## Global Constraints

- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy; nothing here (a recording, a settings change, a missing output device, a settings window that crashes) may silence it.
- Test hooks only in test mode (`MINIDJ_TEST=1`), in the app and in the helper. App tests launch through `tests/support/launch.ts`, keep at least about 2 s of timing margin, and close the app in `finally`.
- No allocation on the audio thread in steady state: the record tap is a `RingWriter.write` and a number field; the writer is made when the ring is attached.
- Listener addresses and the user's name never appear in the app's state, logs or files. A recording is logged by its file name only (a date and a time) and errors by their code only; `AppState.record.file` is a file name, never a folder; device names never go to the log or the `AppState`.
- Recording: the program bus after the limiter, before the probe; WAV, 48 kHz, stereo, 16-bit PCM with TPDF dither of ±1 LSB, each sample `round(x × 32767 + r1 + r2 − 1)` with `r1`, `r2` uniform in [0, 1), clamped to −32768…32767, little-endian, left then right; chunks of 4800 frames (100 ms); a 4 s ring; the header's sizes written again every 10 s followed by a background `fdatasync`, and at close with a final `fsync`; a chunk that would take a file past 3.5 GiB (3758096384 bytes of sound) starts `… part 2.wav`, `… part 3.wav`; names `MiniDJ <yyyy-mm-dd> <hh-mm-ss>.wav` in local time, ` (2)`, ` (3)` when taken; an existing file is never written over; the folder is `Music\MiniDJ\Recordings` (Electron's `music` path; in test mode `MINIDJ_MUSIC_DIR` when set).
- Recording's reasons, exactly: `The recordings folder could not be made.`, `The disk is full.`, `The recording could not be written.`
- Settings stay version 2. A field this step adds takes its default in any file that lacks it; no default of an existing field changes. New `AppState` fields are optional; new `EngineConfig` fields are read field by field.
- Step sizes: `eqDb` and `volumeDb` 0.5 to 6 (clamped), `filter` a whole number 1 to 3, `bigEqDb` and `bigVolumeDb` 1 to 12 (clamped), `bigFilter` a whole number 1 to 12; for the two whole numbers a fraction gives the default and a whole number out of range is clamped. Defaults 1.92, 2, 1, 6, 6, 4.
- The settings window: framed, resizable, 820 × 620 (at least 700 × 520), titled `MiniDJ settings`, no menu bar, a graphite background (`#141311`, the `--body` token) before its page loads, on the taskbar and focusable; made on `showSettings`, brought to the front if open, destroyed when closed. Its page never forwards keys and, like every MiniDJ page, cannot navigate or open windows. It wears the HUD's look: it imports `src/renderer/hud/hud.css`, and `settings.css` uses only the tokens (`--body`, `--panel`, `--edge`, `--ivory`, `--legend`, `--hot` for the one accent, `--amber` for duplicates and warnings, `--red` for errors only), Bahnschrift, a 6 px radius.
- Macro keys (Ctrl+Home with exactly Ctrl; F13 to F24 with no modifier) are captured only while macro keys are on, the key is assigned and the keypad switch is on, whatever Num Lock says; they never belong to a layer and never spoil a layer key's tap.
- The output device is chosen by its name; the cable (a name with `VB-Audio Virtual Cable`, or one starting `CABLE In`) is never offered or used; the Windows default plays while the chosen device is missing, and the engine goes back to it when it returns.
- The apps list is Windows' sound sessions, read every 3 s while the settings window is open; `MiniDJ.exe` is never listed and never kept in `routedApps`.
- Start with Windows: Electron's login item named `MiniDJ`, written only in a packaged app on Windows; an uninstall that is not an upgrade removes `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\MiniDJ` and its `StartupApproved\Run` entry.
- The Corner HUD: `%APPDATA%\VoicemeeterCornerHUD\settings.json` (in test mode only `MINIDJ_CORNER_HUD_DIR`'s, none when unset); running while it holds the mutex `Local\VoicemeeterCornerHUD_OneInstance`; checked 5 s and 60 s after start (in test mode `MINIDJ_CORNER_HUD_CHECKS_MS`), said once ever.
- Documents for the owner in plain words; Windows runner results in `docs/windows-proofs.md` with run numbers; nothing in `src/` imports a Windows-only module; the repository is public (never commit the VB-CABLE package, the cloudflared program or `.superpowers/`).

## Review Focus

1. **A recording that meets trouble: a full disk, a folder that cannot be made, the sound engine restarting, MiniDJ quitting.** Expected: the music never stops; a full disk stops the recording once with a plain message and keeps what was written, header included; a folder that cannot be made starts nothing and says why; a restarted engine goes on in the same file; a quit closes the file whole. Pinned in Tasks 1.2, 2.3, 4.3 and 5.1.
2. **A change from the settings page that the settings would not keep** (out of range, an unknown key, `MiniDJ.exe` among the apps, a stale value from a page that has not caught up). Expected: ignored whole, nothing half-applied, and the page shows what is stored. Pinned in Tasks 1.3, 2.1, 3.2 and 6.1.
3. **Macro keys with a game in front:** macro keys off, a macro key not assigned, Ctrl+Shift+Home or Ctrl+F13, or a macro key pressed while `*` or Enter is held. Expected: each of those reaches the game untouched, and an assigned one with its exact modifiers never does. Pinned in Tasks 1.8, 3.3 and 8.3.
4. **The owner's Corner HUD file:** fields MiniDJ cannot take (speakers and headphones keys, separate Ctrl + keypad assignments, F keys outside F13 to F24, the top-row numbers), a partial file, or a broken one. Expected: what can be taken is taken, what cannot is listed in the message, a broken file gives one log line and no message, and the next start copies nothing. Pinned in Tasks 3.4 and 6.1.
5. **The chosen output device unplugged and plugged back in, or the cable typed into `settings.json` by hand.** Expected: the music goes on on the Windows default, the window says `(not connected)`, the engine goes back to the device when it returns, and the cable is never played into. Pinned in Tasks 1.4, 3.1, 6.1 and 8.3.

## File Structure and waves

```
Wave 1  1.1  src/engine/recordDrain.ts                                      dither, 100 ms chunks from the record ring
        1.2  src/main/record/wavWriter.ts, tests/support/wav.ts (readWav)    the WAV file: header, sizes, parts, errors
        1.3  src/shared/settingsPatch.ts                                    applySettingsPatch: one validated patch
        1.4  src/engine/devices.ts                                          device lists, the output by name, never the cable
        1.5  src/main/soundApps.ts                                          the apps making sound
        1.6  src/main/loginItem.ts, installer/minidj.nsh                    Start with Windows, removed by an uninstall
        1.7  src/shared/actions.ts                                          step sizes, actionLabel, record_toggle
        1.8  native/helper/src/{keyid,decider,cli}.rs, tests/windows/proofs.mjs (P21)   Ctrl+Home and F13–F24 in the hook
Wave 2  2.1  src/shared/settings.ts, src/main/settingsStore.ts              the new settings fields; first run
        2.2  src/engine/{protocol,core,worklet}.ts, src/dsp/{musicChannel,stepControl}.ts, src/main/index.ts (one line)   step sizes and the record tap
        2.3  src/main/record/recorder.ts, src/shared/{state,status}.ts      the recorder; RecordState; recordTime
        2.4  native/helper/src/{cli.rs,win/mod.rs,win/cornerhud.rs}, tests/support/fake-helper.mjs, proofs (P22)   corner-hud
Wave 3  3.1  src/engine/{host,recorder.worker}.ts, src/preload/engine.ts, src/main/permissions.ts   the engine window
        3.2  src/main/bus.ts                                                 patches, recording, devices, app actions
        3.3  src/keys/{keyIds,table,pressTracker}.ts, src/main/keys/{helperKeySource,focusedKeySource}.ts,
             src/renderer/shared/keys.ts, tests/support/fake-helper.mjs       macro keys in the app
        3.4  src/main/cornerHud.ts, src/main/testHooks.ts                    the Corner HUD import and the running check
        3.5  src/renderer/settings/keyEditor.ts                              the key editor's model
        3.6  src/main/settingsInfoFeed.ts, src/shared/settingsInfo.ts        what the window is told beyond the settings
        3.7  src/main/windows/guideWindow.ts                                 the guide's labels follow the steps
Wave 4  4.1  src/renderer/settings/** (frame, controls, six sections), src/preload/ui.ts, electron.vite.config.ts
        4.2  src/main/windows/settingsWindow.ts                              the window
        4.3  src/main/record/attach.ts                                       recording wired to the bus
Wave 5  5.1  src/main/index.ts, src/main/testBridge.ts                       wiring A: recording, engine settings, login item
        5.2  src/renderer/settings/sections/keys.tsx, sections.ts, settings.css   the key editor section
Wave 6  6.1  src/main/index.ts                                               wiring B: the settings window, the Corner HUD
Wave 7  (after streaming and loops/effects are merged)
        7.1  src/main/tray.ts                                                the tray
        7.2  src/main/windows/hudWindow.ts                                   the HUD's menu
        7.3  src/renderer/hud/{Hud.tsx,format.ts,hud.css}                    the REC mark, the compact status
        7.4  src/renderer/settings/sections/{loops,streaming,about}.tsx, sections.ts   the other steps' sections
Wave 8  8.1  native/helper/src/{decider,cli}.rs, win/{hook,sendkeys}.rs, proofs (P23)   letter chords in the hook
        8.2  src/keys/keyIds.ts, src/main/keys/*, src/main/bus.ts, src/shared/state.ts, format.ts, keys.tsx   letter keys in the app
        8.3  tests/app/windows-e2e.spec.ts, .github/workflows/windows.yml, tests/windows/e2e-machine.ps1   the installed app on the runner
Wave 9  9.1  README.md, docs/preview-checklist.md, docs/windows-proofs.md, this plan   hand-over
```

---

## Wave 1

### Task 1.1: Dither and the record drain

Design 6.1 ("The engine side"), R-r1, R7.2. Plain TypeScript, run in the recorder worker (Task 3.1); nothing here runs on the audio thread.

**Files:**
- Create: `src/engine/recordDrain.ts`, `tests/unit/engine/recordDrain.test.ts`

**Interfaces:**
- Consumes: `RingHandles`, `RingReader` (`src/shared/ring.ts`).
- Produces:
  - `RECORD_CHUNK_FRAMES = 4800`, `RECORD_RING_SECONDS = 4`.
  - `toPcm16(l: Float32Array, r: Float32Array, frames: number, out: Uint8Array, random: () => number = Math.random): void` — writes `frames` frames into `out` (4 bytes a frame): each sample `Math.round(x * 32767 + random() + random() - 1)`, clamped to −32768…32767, as a little-endian Int16, left then right.
  - `class RecordDrain { constructor(ring: RingHandles, o?: { chunkFrames?: number; random?: () => number }); drain(): Uint8Array[]; rest(): Uint8Array[] }` — `drain()` takes every whole chunk (default 4800 frames) waiting in the ring, each as a new `Uint8Array` of `chunkFrames × 4` bytes (they are transferred to the main process); `rest()` is `drain()` followed by one shorter chunk with whatever frames are left, if any. Two `Float32Array` scratch planes of `chunkFrames` are made once.

- [ ] **Step 1: Write the failing tests** — `tests/unit/engine/recordDrain.test.ts`:

```ts
import { expect, test } from 'vitest';
import { RecordDrain, RECORD_CHUNK_FRAMES, RECORD_RING_SECONDS, toPcm16 } from '../../../src/engine/recordDrain';
import { createRing, RingWriter } from '../../../src/shared/ring';
import { sine, toneDb } from '../../support/measure';

/** A seeded uniform source in [0, 1), so the dither's statistics are the same on every run. */
const seeded = (seed = 1) => { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; };
const samples = (bytes: Uint8Array) => { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const l: number[] = [], r: number[] = []; for (let i = 0; i < bytes.byteLength; i += 4) { l.push(v.getInt16(i, true)); r.push(v.getInt16(i + 2, true)); } return { l, r }; };

test('a chunk is 100 ms and the ring holds 4 s', () => { expect(RECORD_CHUNK_FRAMES).toBe(4800); expect(RECORD_RING_SECONDS).toBe(4); });

test('16-bit samples are little-endian, left then right, rounded to the nearest step', () => {
  const out = new Uint8Array(8);
  toPcm16(Float32Array.of(0.5, -0.25), Float32Array.of(1 / 32767, -1), 2, out, () => 0.5); // r1 + r2 - 1 = 0: no dither
  expect([...out]).toEqual([0x00, 0x40, 0x01, 0x00, 0x00, 0xe0, 0x01, 0x80]); // 16384, 1, -8192, -32767
});

test('the dither is triangular, one step either side: on silence an eighth of the samples go down one, an eighth up one', () => {
  const n = 48000; const out = new Uint8Array(n * 4); const zero = new Float32Array(n);
  toPcm16(zero, zero, n, out, seeded());
  const { l, r } = samples(out); const all = [...l, ...r];
  expect(all.every((v) => v >= -1 && v <= 1)).toBe(true);
  const share = (k: number) => all.filter((v) => v === k).length / all.length;
  for (const k of [-1, 1]) { expect(share(k)).toBeGreaterThan(0.115); expect(share(k)).toBeLessThan(0.135); }
  expect(share(0)).toBeGreaterThan(0.735); expect(share(0)).toBeLessThan(0.765);
});

test('the level is kept: a 1 kHz tone at -6 dBFS comes back within 0.01 dB', () => {
  const n = 48000; const x = sine(1000, 0.5, n); const out = new Uint8Array(n * 4);
  toPcm16(x, x, n, out, seeded(7));
  const back = Float32Array.from(samples(out).l, (v) => v / 32767);
  expect(Math.abs(toneDb(back, 1000) - toneDb(x, 1000))).toBeLessThan(0.01);
});

test('full scale and beyond are clamped to the 16-bit range', () => {
  const out = new Uint8Array(16);
  toPcm16(Float32Array.of(1.5, 1, -1, -1.5), Float32Array.of(-1.5, 1, -1, 1.5), 4, out, seeded(3));
  const { l, r } = samples(out);
  expect([l[0], r[0], l[3], r[3]]).toEqual([32767, -32768, -32768, 32767]);
  expect(l[1]).toBeGreaterThanOrEqual(32766); expect(l[1]).toBeLessThanOrEqual(32767);
  expect(l[2]).toBeGreaterThanOrEqual(-32768); expect(l[2]).toBeLessThanOrEqual(-32766);
});

test("the drain takes whole 100 ms chunks in order across the ring's wrap, and rest() takes what is left", () => {
  const ring = createRing(10000); const w = new RingWriter(ring); const d = new RecordDrain(ring, { random: () => 0.5 });
  const ramp = (from: number, n: number) => { const l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { l[i] = (from + i) / 65536; r[i] = -(from + i) / 65536; } return [l, r] as const; };
  const [l1, r1] = ramp(0, 7000); expect(w.write(l1, r1, 7000)).toBe(7000);
  const first = d.drain(); expect(first.map((c) => c.byteLength)).toEqual([19200]);
  const [l2, r2] = ramp(7000, 7000); expect(w.write(l2, r2, 7000)).toBe(7000); // 2200 waiting + 7000, past the end of the ring
  const second = d.drain(); expect(second.map((c) => c.byteLength)).toEqual([19200]);
  const last = d.rest(); expect(last.map((c) => c.byteLength)).toEqual([4400 * 4]); expect(d.rest()).toEqual([]);
  const { l, r } = samples(Uint8Array.from([...first[0]!, ...second[0]!, ...last[0]!]));
  expect(l).toEqual(Array.from({ length: 14000 }, (_, i) => Math.round((i / 65536) * 32767)));
  expect(r).toEqual(Array.from({ length: 14000 }, (_, i) => Math.round((-i / 65536) * 32767) + 0)); // + 0: a 16-bit sample has no negative zero
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/recordDrain.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/engine/recordDrain.ts` as the Interfaces block says.
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/engine/recordDrain.ts tests/unit/engine/recordDrain.test.ts && git commit -m "Add the dither to 16 bits and the drain of 100 ms chunks for recordings"`

---

### Task 1.2: The WAV writer

Design 6.1 ("The file"), R-r3, R-r4. Ruling R-p9: every write is positional (the header at 0, 4 and 40, the sound at 44 plus what was written), so nothing depends on where the file pointer is.

**Files:**
- Create: `src/main/record/wavWriter.ts`, `tests/unit/main/wavWriter.test.ts`
- Modify: `tests/support/wav.ts` (add `readWav`)

**Interfaces:**
- Produces (`src/main/record/wavWriter.ts`):
  - `WAV_HEADER_BYTES = 44`, `HEADER_EVERY_MS = 10000`, `PART_LIMIT_BYTES = 3.5 * 2 ** 30` (3758096384 bytes of sound a file).
  - `interface WavFs { openSync(path: string, flags: 'wx'): number; writeSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number; fsyncSync(fd: number): void; fdatasync(fd: number, cb: (err: NodeJS.ErrnoException | null) => void): void; closeSync(fd: number): void }` — `node:fs` satisfies it.
  - `interface WavWriterOptions { headerEveryMs?: number; partLimitBytes?: number; now?: () => number; fs?: WavFs }` (defaults 10000, `PART_LIMIT_BYTES`, `Date.now`, `node:fs`).
  - `class WavWriter { static open(path: string, o?: WavWriterOptions): WavWriter; append(pcm: Uint8Array): void; close(): void; readonly files: readonly string[]; readonly frames: number }`:
    - `open` creates the file with flag `'wx'` (an existing file throws `EEXIST` and is untouched) and writes the 44-byte PCM header (48000 Hz, 2 channels, 16 bits, byte rate 192000, block align 4) with both sizes 0, in one `writeSync`.
    - `append` writes the bytes (whole frames) in one `writeSync`. Before it, a chunk that would take this file's sound past `partLimitBytes` (and the file has some) finishes the file (sizes, `fsyncSync`, `closeSync`) and opens `<path without .wav> part <n>.wav` (n = 2, 3, …) the same way. After a successful write, if `now() − last header update ≥ headerEveryMs`, the two sizes are written again (two 4-byte `writeSync`s at 4 and 40: RIFF size `36 + sound bytes`, data size `sound bytes`), then `fs.fdatasync(fd, cb)` runs in the background with its error ignored. The clock starts at `open`.
    - A write that throws rethrows the error (its `code` kept); a short write counts the bytes it did write, then throws an `Error` with `code: 'ENOSPC'`.
    - `close` writes the sizes, `fsyncSync`, `closeSync`; it always closes the descriptor, throws the first error after closing, and does nothing the second time.
    - `files` are the full paths written, in order; `frames` is all sound bytes written ÷ 4.
- Produces (`tests/support/wav.ts`): `readWav(path: string): { riffSize: number; format: number; channels: number; sampleRate: number; byteRate: number; blockAlign: number; bits: number; dataSize: number; fileSize: number; l: Float32Array; r: Float32Array }` — the header's fields of a canonical 44-byte 16-bit stereo PCM file and every whole frame after the header that is in the file (whatever the header says), as `int16 / 32767`.

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/wavWriter.test.ts`:

```ts
import * as fs from 'node:fs'; import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { HEADER_EVERY_MS, PART_LIMIT_BYTES, WavWriter, type WavFs } from '../../../src/main/record/wavWriter';
import { readWav } from '../../support/wav';

const dir = () => mkdtempSync(join(tmpdir(), 'minidj-wav-'));
/** `frames` frames of 16-bit stereo: the left counts up from `from`, the right down. */
const pcm = (frames: number, from = 0) => { const b = new Uint8Array(frames * 4); const v = new DataView(b.buffer); for (let i = 0; i < frames; i++) { v.setInt16(i * 4, (from + i) % 32768, true); v.setInt16(i * 4 + 2, -((from + i) % 32768), true); } return b; };
const header = (p: string) => { const { l: _l, r: _r, ...h } = readWav(p); return h; };

test('the limits: the header every 10 s, a new part at 3.5 GiB', () => { expect(HEADER_EVERY_MS).toBe(10000); expect(PART_LIMIT_BYTES).toBe(3758096384); });

test('a second of sound reads back under an exact 48 kHz 16-bit stereo header', () => {
  const p = join(dir(), 'x.wav'); const w = WavWriter.open(p);
  for (let i = 0; i < 10; i++) w.append(pcm(4800, i * 4800));
  w.close(); w.close(); // closing twice does nothing more
  expect(header(p)).toEqual({ riffSize: 36 + 192000, format: 1, channels: 2, sampleRate: 48000, byteRate: 192000, blockAlign: 4, bits: 16, dataSize: 192000, fileSize: 44 + 192000 });
  const f = readWav(p); expect(Math.round(f.l[12345]! * 32767)).toBe(12345); expect(Math.round(f.r[12345]! * 32767)).toBe(-12345);
  expect(readFileSync(p).subarray(0, 4).toString('ascii')).toBe('RIFF'); expect(w.frames).toBe(48000); expect(w.files).toEqual([p]);
});

test('while it records, the sizes in the header are brought up to date every 10 s, each time followed by a background sync', () => {
  let t = 0; const synced: number[] = [];
  const spy = { ...fs, fdatasync: (fd: number, cb: (e: NodeJS.ErrnoException | null) => void) => { synced.push(t); fs.fdatasync(fd, cb); } } as unknown as WavFs;
  const p = join(dir(), 'x.wav'); const w = WavWriter.open(p, { now: () => t, fs: spy });
  w.append(pcm(48000)); t = 9999; w.append(pcm(48000));
  expect(readWav(p).dataSize).toBe(0); // not yet: a crash now loses these two seconds from the header's count
  t = 10000; w.append(pcm(48000)); expect(header(p)).toMatchObject({ dataSize: 3 * 192000, riffSize: 36 + 3 * 192000 }); expect(synced).toEqual([10000]);
  t = 15000; w.append(pcm(48000)); expect(readWav(p).dataSize).toBe(3 * 192000);
  t = 20000; w.append(pcm(48000)); expect(readWav(p).dataSize).toBe(5 * 192000); expect(synced).toEqual([10000, 20000]);
  w.close(); expect(readWav(p).dataSize).toBe(5 * 192000);
});

test('a chunk that would take a file past its limit starts "… part 2.wav", then "… part 3.wav"', () => {
  const d = dir(); const p = join(d, 'MiniDJ 2026-12-01 21-05-09.wav'); const w = WavWriter.open(p, { partLimitBytes: 192000 });
  for (let i = 0; i < 25; i++) w.append(pcm(4800, i * 4800)); // 2.5 s in 100 ms chunks, 1 s a part
  w.close();
  expect(w.files).toEqual([p, join(d, 'MiniDJ 2026-12-01 21-05-09 part 2.wav'), join(d, 'MiniDJ 2026-12-01 21-05-09 part 3.wav')]);
  expect(w.files.map((f) => readWav(f).dataSize)).toEqual([192000, 192000, 96000]);
  expect(Math.round(readWav(w.files[1]!).l[0]! * 32767)).toBe(48000 % 32768); expect(w.frames).toBe(120000);
});

test('an existing file is never written over', () => {
  const p = join(dir(), 'x.wav'); writeFileSync(p, 'mine');
  expect(() => WavWriter.open(p)).toThrow(expect.objectContaining({ code: 'EEXIST' })); expect(readFileSync(p, 'utf8')).toBe('mine');
});

test('a full disk throws ENOSPC, a short write counts as one, and close keeps what was written in the header', () => { // Review Focus 1
  for (const mode of ['throw', 'short'] as const) {
    let writes = 0;
    const full = { ...fs, writeSync: (fd: number, b: Uint8Array, off: number, len: number, pos: number) => {
      if (++writes !== 4) return fs.writeSync(fd, b, off, len, pos);
      if (mode === 'throw') throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
      return fs.writeSync(fd, b, off, len / 2, pos);
    } } as unknown as WavFs;
    const p = join(dir(), 'x.wav'); const w = WavWriter.open(p, { fs: full }); // write 1: the header
    w.append(pcm(4800)); w.append(pcm(4800)); // writes 2 and 3
    expect(() => w.append(pcm(4800)), mode).toThrow(expect.objectContaining({ code: 'ENOSPC' }));
    w.close();
    const f = readWav(p); expect(f.dataSize, mode).toBe(mode === 'throw' ? 38400 : 38400 + 9600); expect(f.fileSize - 44, mode).toBe(f.dataSize);
  }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/wavWriter.test.ts` — Expected: FAIL, module not found (and no `readWav`).
- [ ] **Step 3: Implement** `readWav` and `WavWriter` as the Interfaces block says.
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/record/wavWriter.ts tests/unit/main/wavWriter.test.ts tests/support/wav.ts && git commit -m "Add a WAV writer that keeps its header current, starts a new part before 4 GB and never writes over a file"`

---

### Task 1.3: Settings patches

Design 6.2 ("Patches"), R-r9. Ruling R-p10: a patch may name only keys the settings already have at that place, at every depth (this also keeps `__proto__` and its kind out).

**Files:**
- Create: `src/shared/settingsPatch.ts`, `tests/unit/shared/settingsPatch.test.ts`

**Interfaces:**
- Consumes: `Settings`, `sanitizeSettings` (`src/shared/settings.ts`).
- Produces:
  - `type SettingsPatch = { readonly [K in keyof Settings]?: Settings[K] extends readonly unknown[] ? Settings[K] : Settings[K] extends object ? { readonly [J in keyof Settings[K]]?: Settings[K][J] } : Settings[K] }`.
  - `applySettingsPatch(base: Settings, patch: unknown): Settings | null` — merges `patch` into a copy of `base`: plain objects key by key (at every depth), arrays and other values whole. Returns `null` (the patch is to be ignored whole) when `patch` is not a plain object, names `version`, names at any depth a key that `base` does not have at that place (`Object.hasOwn`), or when `sanitizeSettings(merged)` differs in any way from `merged`. Otherwise returns `sanitizeSettings(merged)`. No Node import (the file sits in `src/shared`): the comparison is a small deep equality of plain values; `base` and `patch` are never changed.

- [ ] **Step 1: Write the failing tests** — `tests/unit/shared/settingsPatch.test.ts`:

```ts
import { expect, test } from 'vitest';
import { applySettingsPatch } from '../../../src/shared/settingsPatch';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';

const base = () => sanitizeSettings(null);

test('a patch changes exactly the fields it names: objects key by key, lists whole', () => {
  const s = applySettingsPatch(base(), { hud: { opacity: 0.5 }, musicKeys: { '9': 'clutch' }, routedApps: ['Game.exe'] })!;
  expect(s.hud).toEqual({ ...DEFAULT_SETTINGS.hud, opacity: 0.5 }); expect(s.musicKeys).toEqual({ ...DEFAULT_SETTINGS.musicKeys, '9': 'clutch' }); expect(s.routedApps).toEqual(['Game.exe']);
  expect({ ...s, hud: DEFAULT_SETTINGS.hud, musicKeys: DEFAULT_SETTINGS.musicKeys, routedApps: DEFAULT_SETTINGS.routedApps }).toEqual(DEFAULT_SETTINGS);
  expect(applySettingsPatch(base(), {})).toEqual(DEFAULT_SETTINGS);
});

test('a patch is ignored whole when anything in it would not be kept exactly as given', () => { // Review Focus 2
  for (const bad of [
    { hud: { opacity: 7 } }, // clamped to 1
    { hud: { opacity: 0.5 }, feel: { tapSeconds: 0.9 } }, // one bad field spoils the whole patch
    { musicKeys: { '9': 'explode' } }, { routedApps: [' Spotify.exe '] }, { hud: null }, { feel: 'fast' }, { macroKeys: 1 },
  ]) expect(applySettingsPatch(base(), bad), JSON.stringify(bad)).toBeNull();
});

test('a patch may not name the version, a field the settings do not have, or a key a field does not have', () => {
  for (const bad of [{ version: 2 }, { zzz: 1 }, { musicKeys: { zzz: 'clutch' } }, { hud: { colour: 'red' } }, JSON.parse('{"__proto__":{"macroKeys":true}}'), JSON.parse('{"hud":{"__proto__":{"x":1}}}')]) {
    expect(applySettingsPatch(base(), bad), JSON.stringify(bad)).toBeNull();
  }
  for (const bad of [null, 5, 'x', [], [{ macroKeys: true }]]) expect(applySettingsPatch(base(), bad), JSON.stringify(bad)).toBeNull();
});

test('the base is left as it was, and the result shares nothing with the patch', () => {
  const b = base(); const p = { routedApps: ['A.exe'], hud: { opacity: 0.5 } }; const s = applySettingsPatch(b, p)!;
  expect(b).toEqual(DEFAULT_SETTINGS); s.routedApps.push('B.exe'); s.hud.opacity = 1; expect(p).toEqual({ routedApps: ['A.exe'], hud: { opacity: 0.5 } });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/shared/settingsPatch.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/shared/settingsPatch.ts`.
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/shared/settingsPatch.ts tests/unit/shared/settingsPatch.test.ts && git commit -m "Add settings patches: applied whole or ignored whole"`

---

### Task 1.4: Device lists and the output by name

Design 6.6, R-r14.

**Files:**
- Create: `src/engine/devices.ts`, `tests/unit/engine/devices.test.ts`

**Interfaces:**
- Produces:
  - `interface EngineDevices { inputs: string[]; outputs: string[]; outputMissing: boolean }`; `type DeviceInfo = Pick<MediaDeviceInfo, 'kind' | 'label' | 'deviceId'>`.
  - `isCableOutput(label: string): boolean` — the label contains `VB-Audio Virtual Cable`, or starts with `CABLE In` (case as written); Voicemeeter's devices are not the cable.
  - `deviceLists(devices: readonly DeviceInfo[]): { inputs: string[]; outputs: string[] }` — `audioinput` and `audiooutput` labels, trimmed, each name once, in the order given, leaving out empty labels and the `deviceId`s `default` and `communications`; outputs leave out the cable.
  - `sinkFor(devices: readonly DeviceInfo[], chosen: string | null): string` — the `deviceId` of the first listed output whose trimmed label is exactly `chosen`; `''` (the Windows default) for `null`, a name not listed and the cable.
  - `engineDevices(devices, chosen): EngineDevices` — the lists, and `outputMissing: chosen !== null && !outputs.includes(chosen)`.
  - `parseEngineDevices(v: unknown): EngineDevices | null` — for the bus: a plain object with `inputs` and `outputs` arrays of at most 64 strings of at most 200 characters each and a boolean `outputMissing`; a fresh copy, else `null`.

- [ ] **Step 1: Write the failing tests** — `tests/unit/engine/devices.test.ts`:

```ts
import { expect, test } from 'vitest';
import { deviceLists, engineDevices, isCableOutput, parseEngineDevices, sinkFor, type DeviceInfo } from '../../../src/engine/devices';

const list: DeviceInfo[] = [
  { kind: 'audioinput', deviceId: 'default', label: 'Default - CABLE Output (VB-Audio Virtual Cable)' },
  { kind: 'audioinput', deviceId: 'communications', label: 'Communications - Microphone (USB Mic)' },
  { kind: 'audioinput', deviceId: 'a1', label: 'CABLE Output (VB-Audio Virtual Cable)' },
  { kind: 'audioinput', deviceId: 'a2', label: 'Microphone (USB Mic)' },
  { kind: 'audioinput', deviceId: 'a3', label: ' Microphone (USB Mic) ' },
  { kind: 'audiooutput', deviceId: 'default', label: 'Default - Speakers (Realtek)' },
  { kind: 'audiooutput', deviceId: 'communications', label: 'Communications - Headphones (USB)' },
  { kind: 'audiooutput', deviceId: 'o1', label: 'Speakers (Realtek)' },
  { kind: 'audiooutput', deviceId: 'o2', label: 'CABLE Input (VB-Audio Virtual Cable)' },
  { kind: 'audiooutput', deviceId: 'o3', label: 'CABLE In 16ch (VB-Audio Virtual Cable)' },
  { kind: 'audiooutput', deviceId: 'o4', label: 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)' },
  { kind: 'audiooutput', deviceId: 'o5', label: 'Headphones (USB)' },
  { kind: 'videoinput', deviceId: 'v1', label: 'Camera' },
  { kind: 'audiooutput', deviceId: 'o6', label: '' },
];

test("each name once, in Windows' order, without the Default and Communications entries; the outputs never hold the cable", () => {
  expect(deviceLists(list)).toEqual({
    inputs: ['CABLE Output (VB-Audio Virtual Cable)', 'Microphone (USB Mic)'],
    outputs: ['Speakers (Realtek)', 'VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)', 'Headphones (USB)'],
  });
});

test('what counts as the cable', () => {
  for (const l of ['CABLE Input (VB-Audio Virtual Cable)', 'CABLE In 16ch (VB-Audio Virtual Cable)', 'CABLE Input']) expect(isCableOutput(l), l).toBe(true);
  for (const l of ['VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)', 'Speakers (Realtek)', 'Cable TV Audio']) expect(isCableOutput(l), l).toBe(false);
});

test('the output played on is the chosen name, else the Windows default; the cable never', () => { // Review Focus 5
  expect(sinkFor(list, 'Headphones (USB)')).toBe('o5'); expect(sinkFor(list, null)).toBe(''); expect(sinkFor(list, 'Gone (USB)')).toBe('');
  expect(sinkFor(list, 'CABLE Input (VB-Audio Virtual Cable)')).toBe('');
  expect(engineDevices(list, 'Gone (USB)').outputMissing).toBe(true); expect(engineDevices(list, 'CABLE Input (VB-Audio Virtual Cable)').outputMissing).toBe(true);
  expect(engineDevices(list, 'Headphones (USB)').outputMissing).toBe(false); expect(engineDevices(list, null).outputMissing).toBe(false);
});

test('what the bus takes as device lists', () => {
  const d = { inputs: ['A'], outputs: ['B'], outputMissing: true };
  const copy = parseEngineDevices(d)!; expect(copy).toEqual(d); copy.inputs.push('C'); expect(d.inputs).toEqual(['A']);
  for (const bad of [null, [], { inputs: 'A', outputs: [], outputMissing: false }, { inputs: [1], outputs: [], outputMissing: false }, { inputs: [], outputs: [], outputMissing: 'no' },
    { inputs: Array(65).fill('x'), outputs: [], outputMissing: false }, { inputs: ['x'.repeat(201)], outputs: [], outputMissing: false }]) expect(parseEngineDevices(bad)).toBeNull();
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/devices.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/engine/devices.ts`.
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/engine/devices.ts tests/unit/engine/devices.test.ts && git commit -m "Add the device lists and the output chosen by name, never the cable"`

---

### Task 1.5: The apps making sound

Design 6.7, R-r15.

**Files:**
- Create: `src/main/soundApps.ts`, `tests/unit/main/soundApps.test.ts`

**Interfaces:**
- Consumes: `AudioCtl.sessions()` (`src/main/helper/audioCtl.ts`).
- Produces: `interface SoundApp { exe: string; playing: boolean }`; `listSoundApps(ctl: Pick<AudioCtl, 'sessions'>): Promise<SoundApp[]>` — one entry per program (`exe` compared without case, the first spelling kept), `playing` when any of its sessions is active, `MiniDJ.exe` (any case) and empty names left out, playing ones first, then by name without case. A failing `sessions()` rejects.

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/soundApps.test.ts`:

```ts
import { expect, test } from 'vitest';
import { NullAudioCtl } from '../../../src/main/helper/audioCtl';
import { listSoundApps } from '../../../src/main/soundApps';

const session = (pid: number, exe: string, active: boolean) => ({ pid, exe, device: 'Speakers', deviceId: 'spk', active });

test('one entry per program, playing first, then by name; MiniDJ itself and nameless sessions are left out', async () => {
  const ctl = { sessions: async () => [session(1, 'spotify.exe', false), session(2, 'Game.exe', false), session(3, 'Spotify.exe', true), session(4, 'MiniDJ.exe', true), session(5, '', true), session(6, 'chrome.exe', true), session(7, 'minidj.EXE', false)] };
  expect(await listSoundApps(ctl)).toEqual([{ exe: 'chrome.exe', playing: true }, { exe: 'spotify.exe', playing: true }, { exe: 'Game.exe', playing: false }]);
});

test('no helper: no apps; a helper that fails: the call fails', async () => {
  expect(await listSoundApps(new NullAudioCtl())).toEqual([]);
  await expect(listSoundApps({ sessions: async () => { throw new Error('helper gone'); } })).rejects.toThrow('helper gone');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/soundApps.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/main/soundApps.ts`.
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/soundApps.ts tests/unit/main/soundApps.test.ts && git commit -m "List the apps making sound, one entry per program, never MiniDJ itself"`

---

### Task 1.6: Start with Windows, and its removal by an uninstall

Design 6.9, R-r20.

**Files:**
- Create: `src/main/loginItem.ts`, `tests/unit/main/loginItem.test.ts`, `tests/unit/installer/loginItem.test.ts`
- Modify: `installer/minidj.nsh`

**Interfaces:**
- Produces (`src/main/loginItem.ts`):
  - `LOGIN_ITEM_NAME = 'MiniDJ'`.
  - `interface LoginItems { getLoginItemSettings(o: { path: string }): { launchItems?: { name: string }[] }; setLoginItemSettings(s: { openAtLogin: boolean; path: string; name: string }): void }` — Electron's `app` satisfies it.
  - `syncLoginItem(items: LoginItems, on: boolean, o: { packaged: boolean; platform: NodeJS.Platform; exePath: string }): boolean` — only in a packaged app on Windows: whether an entry named `MiniDJ` is among `launchItems` (whatever Task Manager says of it) is compared with `on`; when they differ it calls `setLoginItemSettings({ openAtLogin: on, path: exePath, name: 'MiniDJ' })` and returns true. Otherwise it writes nothing and returns false. A call that throws is logged with `console.warn('Start with Windows: …')` and gives false.
- Produces (`installer/minidj.nsh`): `!macro MiniDJ_RemoveLoginItem` deleting `HKCU "${MINIDJ_RUN_KEY}" "MiniDJ"` and `HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "MiniDJ"`; `customUnInstall` step 2 inserts it beside `MiniDJ_RemoveGuard` in the branch that is not an upgrade, and the upgrade branch's `DetailPrint` says it keeps MiniDJ's own sign-in entry too.

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/loginItem.test.ts`:

```ts
import { expect, test, vi } from 'vitest';
import { LOGIN_ITEM_NAME, syncLoginItem, type LoginItems } from '../../../src/main/loginItem';

const fake = (names: string[]) => {
  const calls: unknown[][] = [];
  const items: LoginItems = { getLoginItemSettings: (o) => (calls.push(['get', o]), { launchItems: names.map((name) => ({ name })) }), setLoginItemSettings: (s) => void calls.push(['set', s]) };
  return { calls, items, sets: () => calls.filter((c) => c[0] === 'set') };
};
const win = { packaged: true, platform: 'win32' as const, exePath: 'C:\\Apps\\MiniDJ\\MiniDJ.exe' };

test('in a packaged app on Windows the entry named MiniDJ is written when the setting is on and it is missing, and removed when off and present', () => {
  expect(LOGIN_ITEM_NAME).toBe('MiniDJ');
  const a = fake(['OneDrive']); expect(syncLoginItem(a.items, true, win)).toBe(true); expect(a.sets()).toEqual([['set', { openAtLogin: true, path: win.exePath, name: 'MiniDJ' }]]);
  const b = fake(['MiniDJ']); expect(syncLoginItem(b.items, false, win)).toBe(true); expect(b.sets()).toEqual([['set', { openAtLogin: false, path: win.exePath, name: 'MiniDJ' }]]);
});

test('an entry that agrees with the setting is left alone, even one switched off in Task Manager', () => {
  const a = fake(['MiniDJ', 'OneDrive']); expect(syncLoginItem(a.items, true, win)).toBe(false); expect(a.sets()).toEqual([]);
  const b = fake(['OneDrive']); expect(syncLoginItem(b.items, false, win)).toBe(false); expect(b.sets()).toEqual([]);
});

test('nothing is read or written outside a packaged app on Windows', () => {
  for (const o of [{ ...win, packaged: false }, { ...win, platform: 'linux' as const }]) { const a = fake([]); expect(syncLoginItem(a.items, true, o)).toBe(false); expect(a.calls).toEqual([]); }
});

test('a failing call is logged, never thrown', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const items: LoginItems = { getLoginItemSettings: () => ({ launchItems: [] }), setLoginItemSettings: () => { throw new Error('denied'); } };
  expect(syncLoginItem(items, true, win)).toBe(false); expect(warn.mock.calls[0]![0]).toMatch(/^Start with Windows: /); warn.mockRestore();
});
```

`tests/unit/installer/loginItem.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const nsh = readFileSync(new URL('../../../installer/minidj.nsh', import.meta.url), 'utf8');
const macro = (name: string) => { const at = nsh.indexOf(`!macro ${name}`); return nsh.slice(at, nsh.indexOf('!macroend', at)); };

test("an uninstall that is not an upgrade removes MiniDJ's sign-in entry and its Task Manager switch; an upgrade keeps them", () => {
  const remove = macro('MiniDJ_RemoveLoginItem');
  expect(remove).toContain('DeleteRegValue HKCU "${MINIDJ_RUN_KEY}" "MiniDJ"');
  expect(remove).toContain('DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run" "MiniDJ"');
  const un = macro('customUnInstall'); const step2 = un.slice(un.indexOf('${If} $miniDJUnUpgrade == 1'), un.indexOf('${EndIf}', un.indexOf('${If} $miniDJUnUpgrade == 1')));
  const [upgrade, other] = step2.split('${Else}');
  expect(other).toContain('!insertmacro MiniDJ_RemoveLoginItem'); expect(other).toContain('!insertmacro MiniDJ_RemoveGuard'); expect(upgrade).not.toContain('MiniDJ_RemoveLoginItem');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/loginItem.test.ts tests/unit/installer/loginItem.test.ts` — Expected: FAIL (module not found; no `MiniDJ_RemoveLoginItem`).
- [ ] **Step 3: Implement** `src/main/loginItem.ts` and the installer change.
- [ ] **Step 4: Run** the same, then `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/loginItem.ts tests/unit/main/loginItem.test.ts tests/unit/installer/loginItem.test.ts installer/minidj.nsh && git commit -m "Start MiniDJ with Windows as a sign-in entry named MiniDJ, removed by an uninstall"`

---

### Task 1.7: Step sizes, their labels, and the record key's action

Design 6.2 ("`Steps` and `DEFAULT_STEPS` live in `src/shared/actions.ts`"), 6.1 ("Controls"), R-r7, R-r11.

**Files:**
- Modify: `src/shared/actions.ts`
- Test: `tests/unit/shared/actions.test.ts`

**Interfaces:**
- Produces:
  - `interface Steps { eqDb: number; volumeDb: number; filter: number; bigEqDb: number; bigVolumeDb: number; bigFilter: number }`; `DEFAULT_STEPS: Steps` = `{ eqDb: 1.92, volumeDb: 2, filter: 1, bigEqDb: 6, bigVolumeDb: 6, bigFilter: 4 }`, frozen.
  - `sanitizeSteps(raw: unknown): Steps` — a fresh object, field by field: `eqDb`, `volumeDb` a finite number clamped to 0.5…6; `bigEqDb`, `bigVolumeDb` clamped to 1…12; `filter` a whole number clamped to 1…3, `bigFilter` a whole number clamped to 1…12; anything else (a fraction for the two whole numbers included) gives that field's default.
  - `formatAmount(n: number): string` — at most two decimals, no trailing zeros (`1.92`, `2`, `0.5`).
  - `actionLabel(id: MusicActionId | 'none', steps: Steps): string` — the EQ taps `Bass −a dB`, `Bass +a dB`, `Mids …`, `Highs …` with `a = formatAmount(eqDb)`; `Music −a dB` / `Music +a dB` with `volumeDb`; the big EQ moves with `bigEqDb`; `Music −a dB` / `Music +a dB` for the big volume moves with `bigVolumeDb`; filter taps and big filter moves `Filter darker` / `Filter brighter` for a step of 1, else `Filter n darker` / `Filter n brighter`; every other id `ACTION_LABELS[id]`. The minus is U+2212. With `DEFAULT_STEPS` it gives exactly `ACTION_LABELS[id]` for every id.
  - `MUSIC_ACTIONS` gains `record_toggle` at its end (after whatever the loops step appended), with `ACTION_LABELS.record_toggle = 'Record on / off'`. The music channel ignores it; the bus turns it into a command (Task 3.2).

- [ ] **Step 1: Write the failing tests** — add to `tests/unit/shared/actions.test.ts` (its import line gains `actionLabel, DEFAULT_STEPS, formatAmount, sanitizeSteps, type MusicActionId`):

```ts
test('the record key is the last action, with its label', () => {
  expect(MUSIC_ACTIONS.at(-1)).toBe('record_toggle'); expect(ACTION_LABELS.record_toggle).toBe('Record on / off');
});
test('the step sizes and their defaults', () => {
  expect(DEFAULT_STEPS).toEqual({ eqDb: 1.92, volumeDb: 2, filter: 1, bigEqDb: 6, bigVolumeDb: 6, bigFilter: 4 }); expect(Object.isFrozen(DEFAULT_STEPS)).toBe(true);
});
test('step sizes are checked field by field: decibels clamped, whole steps clamped, a fraction of a step or garbage gives the default', () => {
  expect(sanitizeSteps({ eqDb: 0.1, volumeDb: 9, filter: 5, bigEqDb: 0, bigVolumeDb: 20, bigFilter: 13 })).toEqual({ eqDb: 0.5, volumeDb: 6, filter: 3, bigEqDb: 1, bigVolumeDb: 12, bigFilter: 12 });
  expect(sanitizeSteps({ eqDb: 3, filter: 1.5, bigFilter: 2.5 })).toEqual({ ...DEFAULT_STEPS, eqDb: 3 });
  expect(sanitizeSteps({ filter: 0, bigFilter: -4 })).toEqual({ ...DEFAULT_STEPS, filter: 1, bigFilter: 1 });
  for (const raw of [null, 'x', [], { eqDb: 'big', volumeDb: Number.NaN, bigEqDb: Infinity }]) expect(sanitizeSteps(raw)).toEqual(DEFAULT_STEPS);
  const a = sanitizeSteps(null); a.eqDb = 5; expect(DEFAULT_STEPS.eqDb).toBe(1.92);
});
test('with the default steps every label is exactly the one shown today', () => {
  for (const id of [...MUSIC_ACTIONS, 'none'] as const) expect(actionLabel(id, DEFAULT_STEPS), id).toBe(ACTION_LABELS[id]);
});
test('labels follow the step sizes', () => {
  const steps = { eqDb: 3, volumeDb: 1.5, filter: 2, bigEqDb: 9, bigVolumeDb: 10.5, bigFilter: 1 };
  const ids: MusicActionId[] = ['high_up', 'mid_down', 'low_up', 'music_down', 'music_up', 'filter_down', 'filter_up', 'high_up_big', 'music_down_big', 'filter_down_big', 'filter_up_big', 'clutch'];
  expect(ids.map((id) => actionLabel(id, steps))).toEqual(['Highs +3 dB', 'Mids −3 dB', 'Bass +3 dB', 'Music −1.5 dB', 'Music +1.5 dB', 'Filter 2 darker', 'Filter 2 brighter', 'Highs +9 dB', 'Music −10.5 dB', 'Filter darker', 'Filter brighter', 'Clutch toggle']);
  expect([1.92, 2, 0.5, 1.234, 12].map(formatAmount)).toEqual(['1.92', '2', '0.5', '1.23', '12']);
});
```

(The minus signs in the expected labels are U+2212, as in `ACTION_LABELS`.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/shared/actions.test.ts` and `npm run typecheck` — Expected: FAIL (no `record_toggle`, no `Steps`).
- [ ] **Step 3: Implement** the additions to `src/shared/actions.ts`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/shared/actions.ts tests/unit/shared/actions.test.ts && git commit -m "Add step sizes, labels that follow them, and the record key's action"`

---

### Task 1.8: Ctrl+Home and F13 to F24 in the helper

Design 6.5 ("The hook"), R-r13. The hook already reads the modifiers for any key `identify` knows and the decider already compares them exactly, so the work is the key identities, the layer rule for keypad keys only, and the test sender.

**Files:**
- Modify: `native/helper/src/keyid.rs`, `native/helper/src/decider.rs`, `native/helper/src/cli.rs`, `tests/windows/proofs.mjs`

**Interfaces:**
- Produces (`keyid.rs`): `KeyId` gains `Home` and `F(u8)` (13 to 24); `name()` gives `home`, `f13` … `f24`; `parse` accepts exactly those; `pub fn is_keypad(self) -> bool` (false for `Home` and `F`); `identify(vk, scan, flags)` gives `Home` for virtual key 0x24 with the extended flag (0x24 without it stays keypad 7) and `F(13 + vk − 0x7C)` for 0x7C…0x87.
- Produces (`decider.rs`): in `Decider::key`, `under_enter` and `under_star` are false for a key that is not a keypad key, so a macro key is never swallowed for a layer nor marked with a layer bit; it is swallowed only by a table entry with its exact modifiers (Num Lock ignored when the entry says so, the switch required), as now.
- Produces (`cli.rs`): `SendKey` gains `Home` (codes `{ vk: 0x24, scan: 0x47, extended: true }`) and `F(u8)` for 13…24 (vk `0x7C + n − 13`, scans 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x76, not extended); `test sendkeys` accepts `home` and `f13` … `f24`, with `ctrl+` and `:down` / `:up` as for the other keys.
- Produces (`proofs.mjs`): P21 (below), `KEY_EVENTS` entries `home: (e) => e.vk === 0x24 && (e.flags & 1) === 1`, `f13: (e) => e.vk === 0x7c`, `f14: (e) => e.vk === 0x7d`, and the header comment's range up to P21.

- [ ] **Step 1: Write the failing Rust tests.** In `keyid.rs`'s test `physical_keypad_survives_num_lock`, `assert_eq!(identify(0x24, 0x47, 1), None);` becomes `assert_eq!(identify(0x24, 0x47, 1), Some(KeyId::Home));`. Add to its test module:

```rust
  #[test] fn home_and_f13_to_f24_are_macro_keys_and_keypad_7_stays_keypad_7() {
    assert_eq!(identify(0x24, 0x47, 1), Some(KeyId::Home)); assert_eq!(identify(0x24, 0x47, 0), Some(KeyId::Kp(7)));
    assert_eq!(identify(0x7C, 0x64, 0), Some(KeyId::F(13))); assert_eq!(identify(0x80, 0x68, 0), Some(KeyId::F(17))); assert_eq!(identify(0x87, 0x76, 0), Some(KeyId::F(24)));
    assert_eq!(identify(0x7B, 0x58, 0), None); assert_eq!(identify(0x88, 0, 0), None);
    assert!(!KeyId::Home.is_keypad() && !KeyId::F(13).is_keypad() && KeyId::Kp(7).is_keypad() && KeyId::KpEnter.is_keypad());
    assert_eq!(digit_reveals_num_lock(0x24, 0x47, 1), None);
  }
  #[test] fn macro_names_round_trip() {
    for k in ["home", "f13", "f14", "f20", "f24"] { assert_eq!(KeyId::parse(k).unwrap().name(), k); }
    for bad in ["f12", "f25", "f1", "F13", "Home", "f"] { assert!(KeyId::parse(bad).is_none(), "{bad}"); }
  }
```

In `decider.rs`'s test module:

```rust
  #[test] fn macro_keys_are_swallowed_with_exactly_their_modifiers_whatever_num_lock_says() { // Review Focus 3
    let mut d = Decider::new(true); d.set_config(cfg(&[("home", MOD_CTRL, false), ("f13", 0, false)]));
    assert_eq!(d.key(KeyId::Home, true, MOD_CTRL), Decision { swallow: true, emit: out(KeyId::Home, MOD_CTRL, true) });
    assert_eq!(d.key(KeyId::Home, false, 0), Decision { swallow: true, emit: out(KeyId::Home, MOD_CTRL, false) });
    assert_eq!(d.key(KeyId::Home, true, 0), PASS); d.key(KeyId::Home, false, 0);
    assert_eq!(d.key(KeyId::Home, true, MOD_CTRL | MOD_SHIFT), PASS); d.key(KeyId::Home, false, 0);
    assert_eq!(d.key(KeyId::F(13), true, 0), Decision { swallow: true, emit: out(KeyId::F(13), 0, true) }); d.key(KeyId::F(13), false, 0);
    assert_eq!(d.key(KeyId::F(13), true, MOD_CTRL), PASS); d.key(KeyId::F(13), false, 0);
    assert_eq!(d.key(KeyId::F(14), true, 0), PASS);
  }
  #[test] fn macro_keys_need_the_keypad_switch() {
    let mut d = Decider::new(false); let mut c = cfg(&[("f13", 0, false)]); c.switch_on = false; d.set_config(c); assert_eq!(d.key(KeyId::F(13), true, 0), PASS);
  }
  #[test] fn a_macro_key_under_a_held_layer_key_is_neither_marked_nor_kept_for_the_layer() { // Review Focus 3
    let mut d = Decider::new(false); d.set_config(cfg(&[("kp:*", 0, true), ("kp:enter", 0, true), ("f13", 0, false)]));
    d.key(KeyId::KpMul, true, 0);
    assert_eq!(d.key(KeyId::F(13), true, 0), Decision { swallow: true, emit: out(KeyId::F(13), 0, true) }); d.key(KeyId::F(13), false, 0);
    assert_eq!(d.key(KeyId::F(14), true, 0), PASS); d.key(KeyId::F(14), false, 0);
    assert_eq!(d.key(KeyId::Kp(9), true, 0), Decision { swallow: true, emit: out(KeyId::Kp(9), MOD_STAR, true) }); // the layer itself is as before
    d.key(KeyId::Kp(9), false, 0); d.key(KeyId::KpMul, false, 0);
    d.key(KeyId::KpEnter, true, 0); assert_eq!(d.key(KeyId::Home, true, MOD_CTRL), PASS); // not in this table: under Enter it still passes
  }
```

In `cli.rs`'s test module:

```rust
  #[test] fn sent_macro_keys_are_what_the_hook_identifies() {
    use crate::keyid::{identify, KeyId};
    let c = SendKey::Home.codes(true); assert_eq!(c, KeyCodes { vk: 0x24, scan: 0x47, extended: true }); assert_eq!(identify(c.vk.into(), c.scan.into(), c.extended as u32), Some(KeyId::Home));
    for n in 13..=24u8 { let c = SendKey::F(n).codes(false); assert_eq!(identify(c.vk.into(), c.scan.into(), c.extended as u32), Some(KeyId::F(n)), "F{n}"); }
    assert_eq!(SendKey::F(24).codes(true), KeyCodes { vk: 0x87, scan: 0x76, extended: false });
    assert_eq!(parse_sendkeys(&["ctrl+home", "f13", "f24:down"]), Ok(vec![KeyStep::Press { key: SendKey::Home, ctrl: true }, KeyStep::Press { key: SendKey::F(13), ctrl: false }, KeyStep::Down { key: SendKey::F(24), ctrl: false }]));
    for bad in ["f12", "f25", "end"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
  }
```

- [ ] **Step 2: Run** `cd native/helper && cargo test` — Expected: compile errors (`KeyId::Home`, `KeyId::F`, `SendKey::Home` not defined); once the variants alone exist, `a_macro_key_under_a_held_layer_key_…` fails (F13 marked 32, F14 swallowed).
- [ ] **Step 3: Implement** the three Rust changes.
- [ ] **Step 4: Run** `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc` — Expected: all pass; the Windows check compiles (the hook needs no change).
- [ ] **Step 5: Add P21** to `PROOFS` in `tests/windows/proofs.mjs`, after P20:

```js
  {
    id: 'P21',
    name: 'macro keys: Ctrl+Home and F13 through the real hook with Num Lock on, and nothing else',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, true, [{ k: 'home', m: 1, nl: false }, { k: 'f13', m: 0, nl: false }]);
      const out = await sendKeys(ctx, s, ['ctrl+home', 'f13', 'f14', 'ctrl+f13']);
      const want = [{ k: 'home', m: 1, d: true }, { k: 'home', m: 1, d: false }, { k: 'f13', m: 0, d: true }, { k: 'f13', m: 0, d: false }];
      const keysOk = sameKeys(out.keys, want);
      // Ctrl+Home and F13 never reach the window behind the hook; F14 (not in the table) and Ctrl+F13 (other modifiers) do.
      const witnessOk = !sawKey(out.witness, 'home') && out.witness.filter((e) => typeof e.vk === 'number' && KEY_EVENTS.f13(e)).length === 2 && sawKey(out.witness, 'f14');
      const numLockOn = s.independent === true && s.ready.numLockOff === false;
      return {
        pass: numLockOn && out.code === 0 && keysOk && witnessOk,
        detail: `ready numLockOff ${s.ready.numLockOff} (PowerShell: Num Lock ${s.independent ? 'on' : 'off'}); keys printed: ${keysText(out.keys)}; witness saw: ${witnessText(out.witness)}`,
      };
    },
  },
```

(The two F13 events the witness sees are Ctrl+F13's down and up; the plain F13's two never reach it.)

- [ ] **Step 6: Run** `node --check tests/windows/proofs.mjs` — Expected: no output. P21 runs on the Windows runner (the hand-over's green run).
- [ ] **Step 7: Commit** — `git add native/helper/src/keyid.rs native/helper/src/decider.rs native/helper/src/cli.rs tests/windows/proofs.mjs && git commit -m "Let the hook take Ctrl+Home and F13 to F24 when assigned, never as part of a layer, and prove it on the runner"`

---

## Wave 2

### Task 2.1: The new settings fields, and the first run

Design 6.2 (the table), 6.10 ("When"), R-r21.

**Files:**
- Modify: `src/shared/settings.ts`, `src/main/settingsStore.ts`
- Test: `tests/unit/shared/settings.test.ts`, `tests/unit/main/settingsStore.test.ts`, `tests/unit/shared/settingsPatch.test.ts`

**Interfaces:**
- Consumes: `Steps`, `DEFAULT_STEPS`, `sanitizeSteps` (Task 1.7); `applySettingsPatch` (Task 1.3, in its test).
- Produces (`settings.ts`):
  - `type MacroKey = 'home' | 'f13' | 'f14' | 'f15' | 'f16' | 'f17' | 'f18' | 'f19' | 'f20' | 'f21' | 'f22' | 'f23' | 'f24'`; `MACRO_KEYS: readonly MacroKey[]` in that order.
  - `Settings` gains `steps: Steps`, `musicMacroKeys: Record<MacroKey, MusicActionId | 'none'>`, `outputDevice: string | null`, `letterKeys: boolean`, `cornerHudWarned: boolean`; defaults `{ ...DEFAULT_STEPS }`, every macro key `'none'`, `null`, `false`, `false`.
  - `sanitizeSettings`: `steps` through `sanitizeSteps`; `musicMacroKeys` key by key like `musicKeys` (an unknown action is `none`, a missing key `none`, other keys dropped; built in `MACRO_KEYS` order); `outputDevice` a string trimmed to 1…200 characters, else `null`; the two booleans as booleans; `routedApps` leaves out `MiniDJ.exe` in any case, before it is cut to 16.
- Produces (`settingsStore.ts`): `get firstRun(): boolean` — true when the last `load()` found no `settings.json` (`ENOENT`); a file that is there but broken or unreadable is not a first run. `put(next: Settings): Settings` — sanitises `next`, makes it the settings and saves it even when nothing changed; returns a copy.

- [ ] **Step 1: Write the failing tests.** In `tests/unit/shared/settings.test.ts` (its imports gain `MACRO_KEYS` and `import { DEFAULT_STEPS } from '../../../src/shared/actions';`):

```ts
test('the new fields have their defaults, and a file written before them takes them', () => {
  expect(DEFAULT_SETTINGS.steps).toEqual(DEFAULT_STEPS); expect(DEFAULT_SETTINGS.outputDevice).toBeNull(); expect(DEFAULT_SETTINGS.letterKeys).toBe(false); expect(DEFAULT_SETTINGS.cornerHudWarned).toBe(false);
  expect(MACRO_KEYS).toEqual(['home', 'f13', 'f14', 'f15', 'f16', 'f17', 'f18', 'f19', 'f20', 'f21', 'f22', 'f23', 'f24']);
  expect(Object.values(DEFAULT_SETTINGS.musicMacroKeys)).toEqual(MACRO_KEYS.map(() => 'none'));
  expect(Object.values(DEFAULT_SETTINGS.musicKeys)).not.toContain('record_toggle');
  const old = sanitizeSettings({ version: 2, macroKeys: true, hud: { view: 'compact' } });
  expect(old).toMatchObject({ steps: DEFAULT_STEPS, outputDevice: null, letterKeys: false, cornerHudWarned: false, macroKeys: true }); expect(old.musicMacroKeys).toEqual(DEFAULT_SETTINGS.musicMacroKeys);
});
test('macro keys are checked key by key like the plain keys', () => {
  const s = sanitizeSettings({ musicMacroKeys: { home: 'clutch', f13: 'record_toggle', f14: 'explode', f12: 'clutch', zzz: 'clutch' } });
  expect(Object.keys(s.musicMacroKeys)).toEqual([...MACRO_KEYS]); expect([s.musicMacroKeys.home, s.musicMacroKeys.f13, s.musicMacroKeys.f14]).toEqual(['clutch', 'record_toggle', 'none']);
  expect(sanitizeSettings({ musicMacroKeys: 'no' }).musicMacroKeys).toEqual(DEFAULT_SETTINGS.musicMacroKeys);
});
test('the output device is a trimmed name of 1 to 200 characters, or the Windows default', () => {
  expect(sanitizeSettings({ outputDevice: '  Headphones (USB) ' }).outputDevice).toBe('Headphones (USB)');
  for (const bad of ['', '   ', 'x'.repeat(201), 7, null, {}]) expect(sanitizeSettings({ outputDevice: bad }).outputDevice).toBeNull();
  expect(sanitizeSettings({ outputDevice: 'x'.repeat(200) }).outputDevice).toHaveLength(200);
});
test('step sizes, the letter keys and the Corner HUD warning are kept when valid', () => {
  expect(sanitizeSettings({ steps: { eqDb: 3, bigFilter: 6 }, letterKeys: true, cornerHudWarned: true })).toMatchObject({ steps: { ...DEFAULT_STEPS, eqDb: 3, bigFilter: 6 }, letterKeys: true, cornerHudWarned: true });
  expect(sanitizeSettings({ letterKeys: 'yes', cornerHudWarned: 1 })).toMatchObject({ letterKeys: false, cornerHudWarned: false });
});
test('MiniDJ itself is never one of the apps sent through MiniDJ', () => {
  expect(sanitizeSettings({ routedApps: ['Spotify.exe', 'MiniDJ.exe', 'minidj.EXE', 'Game.exe'] }).routedApps).toEqual(['Spotify.exe', 'Game.exe']);
});
```

In `tests/unit/shared/settingsPatch.test.ts`:

```ts
test("the new fields take patches too, and MiniDJ in the apps spoils one", () => { // Review Focus 2
  expect(applySettingsPatch(base(), { steps: { eqDb: 3 }, musicMacroKeys: { f13: 'clutch' }, outputDevice: 'Headphones (USB)' })).toMatchObject({ steps: { eqDb: 3 }, musicMacroKeys: { f13: 'clutch' }, outputDevice: 'Headphones (USB)' });
  expect(applySettingsPatch(base(), { routedApps: ['Spotify.exe', 'MiniDJ.exe'] })).toBeNull(); expect(applySettingsPatch(base(), { steps: { filter: 1.5 } })).toBeNull();
});
```

In `tests/unit/main/settingsStore.test.ts`:

```ts
test('the first run is the one that finds no settings file; a broken file is not a first run', () => {
  const d = dir(); const a = new SettingsStore(d); a.load(); expect(a.firstRun).toBe(true);
  a.update((s) => { s.macroKeys = true; }); const b = new SettingsStore(d); b.load(); expect(b.firstRun).toBe(false);
  const e = dir(); writeFileSync(join(e, 'settings.json'), '{not json'); const c = new SettingsStore(e); c.load(); expect(c.firstRun).toBe(false);
});
test('put saves the settings even when nothing changed, sanitised', () => {
  const d = dir(); const s = new SettingsStore(d); s.load(); expect(s.put(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  expect(JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8'))).toEqual(DEFAULT_SETTINGS);
  expect(s.put({ ...DEFAULT_SETTINGS, hud: { ...DEFAULT_SETTINGS.hud, opacity: 9 } }).hud.opacity).toBe(1); expect(s.get().hud.opacity).toBe(1);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/shared tests/unit/main/settingsStore.test.ts` and `npm run typecheck` — Expected: FAIL (no new fields, no `firstRun`, no `put`).
- [ ] **Step 3: Implement** the fields, their sanitising, and the store's two members.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS (the existing settings tests compare with `DEFAULT_SETTINGS` and keep passing).
- [ ] **Step 5: Commit** — `git add src/shared/settings.ts src/main/settingsStore.ts tests/unit/shared/settings.test.ts tests/unit/shared/settingsPatch.test.ts tests/unit/main/settingsStore.test.ts && git commit -m "Add the settings for step sizes, macro keys, the output device, the letter keys and the Corner HUD warning"`

---

### Task 2.2: Step sizes and the record tap in the engine core

Design 6.1 ("The chain"), 5.5 ("Step sizes"), R-r1, R-r2, R-r11. Ruling R-p2: the record ring has its own message, `{ t: 'record' }` (the streaming design suggested `name: 'record'` on its tap message; the binding design gives recording its own message). Ruling R-p12: the thresholds that ease long moves (4 filter positions, 12 dB) stay as they are whatever the steps, so big steps still move without a click.

**Files:**
- Modify: `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/worklet.ts`, `src/dsp/musicChannel.ts`, `src/dsp/stepControl.ts`, `src/main/index.ts` (one line, below)
- Test: `tests/unit/engine/core.test.ts`, `tests/unit/engine/config.test.ts`, `tests/unit/dsp/musicChannel.test.ts`, `tests/unit/dsp/stepControl.test.ts`

**Interfaces:**
- Consumes: `Steps`, `DEFAULT_STEPS`, `sanitizeSteps` (Task 1.7); `RingWriter`, `RingHandles`.
- Produces (`protocol.ts`): `EngineConfig` gains `steps: Steps`, `output: string | null`, `record: number | null`; `parseEngineConfig` reads them field by field (`sanitizeSteps(o.steps)`; `output` a non-empty string, else `null`; `record` a whole number of at least 1, else `null`). `ToCore` gains `{ t: 'steps'; steps: Steps }` and `{ t: 'record'; ring: RingHandles | null }`. The core's `'state'` message gains `recordDropped: number`.
- Produces (`stepControl.ts`): `setStep(step: number): void` — from the next press.
- Produces (`musicChannel.ts`): `constructor(sampleRate: number, feel: Feel, start?: MusicSettings | null, steps: Steps = DEFAULT_STEPS)`; `setSteps(steps: Steps): void` (sanitised with `sanitizeSteps`): the EQ and volume taps, the filter tap (also in the dial's long-move check, which today adds `direction * 1`), and the big EQ, volume and filter moves use these sizes from the next press; holds keep their pace (it comes from the feel).
- Produces (`core.ts`): `constructor(o: { sampleRate: number; feel: Feel; music?: MusicSettings | null; steps?: Steps })`; `'steps'` goes to `channel.setSteps`; `'record'` with a valid ring makes a `RingWriter` for it and sets the dropped count to 0, with `null` drops the writer and sets the count to 0, with anything else (an absent or malformed ring) does nothing. In `process()`, right after `this.bus.process(...)` (beside the streaming step's tap, independent of it) and before the probe: `n = writer.write(outL, outR, frames)`, and `frames − n` is added to the dropped count. Each state carries `recordDropped`.
- Produces (`worklet.ts`): `processorOptions` carries `steps`, passed to the core.
- Produces (`index.ts`): the engine keeper's configuration (`keptEngineWindow({ inputMatch: …, feel: …, music: keptMusic, testMode }, …)`) gains `steps: DEFAULT_STEPS, output: null, record: null`, so that `npm run typecheck` passes with the three new required fields; Task 5.1 gives them their real values. Nothing else in `index.ts` changes here.

- [ ] **Step 1: Write the failing tests.** In `tests/unit/dsp/musicChannel.test.ts` (imports gain `DEFAULT_STEPS, type Steps`):

```ts
const stepsOf = (o: Partial<Steps>): Steps => ({ ...DEFAULT_STEPS, ...o });
test('taps and big moves go by the step sizes given, and holds keep their pace', () => {
  const ch = new MusicChannel(SR, DEFAULT_FEEL, null, stepsOf({ eqDb: 1, volumeDb: 3, filter: 2, bigEqDb: 4, bigVolumeDb: 10, bigFilter: 6 }));
  tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(1, 6); tap(ch, 'music_down'); expect(ch.state().gainDb).toBeCloseTo(-3, 6); tap(ch, 'filter_down'); expect(ch.state().filterPos).toBeCloseTo(-2, 6);
  tap(ch, 'high_up_big'); expect(ch.state().eqHighDb).toBeCloseTo(5, 6); tap(ch, 'music_down_big'); expect(ch.state().gainDb).toBeCloseTo(-13, 6); tap(ch, 'filter_down_big'); expect(ch.state().filterPos).toBeCloseTo(-8, 6);
  ch.handle({ id: 'mid_up', phase: 'down' }); run(ch, 0.25 + 1); ch.handle({ id: 'mid_up', phase: 'up' });
  expect(ch.state().eqMidDb).toBeGreaterThan(1 + 5.7); expect(ch.state().eqMidDb).toBeLessThan(1 + 6.3); // one 1 dB tap, then 6 dB a second
});
test('new step sizes apply from the next press, and a bad one is the default', () => {
  const ch = make(); tap(ch, 'high_up'); ch.setSteps(stepsOf({ eqDb: 3, bigEqDb: 2 })); tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(4.92, 6);
  tap(ch, 'high_down_big'); expect(ch.state().eqHighDb).toBeCloseTo(2.92, 6);
  ch.setSteps({ eqDb: 'x' } as unknown as Steps); tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(4.84, 6);
});
```

In `tests/unit/dsp/stepControl.test.ts` (import `Glide` from `../../../src/dsp/glide` if it is not imported):

```ts
test('a new step size applies from the next press', () => {
  const g = new Glide({ value: 0, min: -12, max: 12, sampleRate: 48000, tapSeconds: 0.01 }); const c = new StepControl(g, { step: 1, holdRatePerSecond: 0 }, 1);
  c.down(1); c.up(1); c.setStep(3); c.down(1); c.up(1); expect(g.target).toBe(4);
});
```

In `tests/unit/engine/core.test.ts` (imports gain `RingReader`, `DEFAULT_STEPS`; the new tests go after the file's `states` helper):

```ts
test('the record ring gets exactly what goes out, after the limiter', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
  run(core, 0.5, f.feed); const rec = createRing(SR); core.handle({ t: 'record', ring: rec });
  const { out } = run(core, 0.5, f.feed);
  const l = new Float32Array(SR), r = new Float32Array(SR); const n = new RingReader(rec).read(l, r, SR);
  expect(n).toBe(out.length); expect(l.subarray(0, n)).toEqual(out);
});
test('a record ring that is full counts the frames that did not fit, and a new ring or none starts the count again', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); core.handle({ t: 'record', ring: createRing(1000) });
  expect(states(run(core, 1).msgs).at(-1)!.recordDropped).toBe(46104); // the last state comes at 47104 frames; only the first 1000 fitted
  core.handle({ t: 'record', ring: createRing(SR) }); expect(states(run(core, 0.5).msgs).at(-1)!.recordDropped).toBe(0);
  core.handle({ t: 'record', ring: null }); expect(states(run(core, 0.1).msgs).at(-1)!.recordDropped).toBe(0);
});
test('a malformed record message is ignored', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); core.handle({ t: 'record', ring: createRing(1000) });
  for (const m of [{ t: 'record' }, { t: 'record', ring: {} }, { t: 'record', ring: 'x' }]) expect(() => core.handle(m as never)).not.toThrow();
  expect(states(run(core, 0.1).msgs).at(-1)!.recordDropped).toBeGreaterThan(0); // still the first ring, still counting
});
test('step sizes reach the music channel, at start and by message', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL, steps: { ...DEFAULT_STEPS, eqDb: 3 } });
  const tapHigh = () => { core.handle({ t: 'action', ev: { id: 'high_up', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'high_up', phase: 'up' } }); };
  tapHigh(); expect(states(run(core, 0.3).msgs).at(-1)!.music.eqHighDb).toBeCloseTo(3, 6);
  core.handle({ t: 'steps', steps: { ...DEFAULT_STEPS, eqDb: 1 } }); tapHigh(); expect(states(run(core, 0.3).msgs).at(-1)!.music.eqHighDb).toBeCloseTo(4, 6);
});
```

In `tests/unit/engine/config.test.ts` (import `DEFAULT_STEPS`): the file's `defaults` gains `steps: DEFAULT_STEPS, output: null, record: null`; the first test's `c` gains `steps: { ...DEFAULT_STEPS, eqDb: 3 }, output: 'Speakers', record: 2`; the expected object in "each wrong field falls back on its own" gains `steps: DEFAULT_STEPS, output: null, record: null`. Add:

```ts
test('the step sizes, the output device and the recording session a new engine starts with are read field by field', () => {
  expect(parseEngineConfig(JSON.stringify({ steps: { eqDb: 3 }, output: 'Headphones (USB)', record: 4 }))).toMatchObject({ steps: { ...DEFAULT_STEPS, eqDb: 3 }, output: 'Headphones (USB)', record: 4 });
  for (const bad of [{ output: '', record: 0 }, { output: 7, record: 1.5 }, { record: -2 }, {}]) expect(parseEngineConfig(JSON.stringify(bad)), JSON.stringify(bad)).toMatchObject({ steps: DEFAULT_STEPS, output: null, record: null });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp tests/unit/engine` and `npm run typecheck` — Expected: FAIL (no `setSteps`, `setStep`, `'record'`, `recordDropped`, config fields).
- [ ] **Step 3: Implement** the Interfaces block in the five files.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS (every existing music-channel test, the click tests included, keeps passing with the default steps).
- [ ] **Step 5: Commit** — `git add src/engine/protocol.ts src/engine/core.ts src/engine/worklet.ts src/dsp/musicChannel.ts src/dsp/stepControl.ts src/main/index.ts tests/unit/engine/core.test.ts tests/unit/engine/config.test.ts tests/unit/dsp/musicChannel.test.ts tests/unit/dsp/stepControl.test.ts && git commit -m "Give the engine step sizes from the settings and a record tap after the limiter"`

---

### Task 2.3: The recorder

Design 6.1 ("The main side", "State"), R-r3, R-r5, R-r6, R-r27. Ruling R-p14: `seconds` is whole seconds, and the bus carries a recording state from the start (`{ on: false, seconds: 0, file: null, reason: null }`, Task 4.3), so the REC mark reads `○ REC` at once.

**Files:**
- Create: `src/main/record/recorder.ts`, `tests/unit/main/recorder.test.ts`, `tests/unit/shared/status.test.ts`
- Modify: `src/shared/state.ts`, `src/shared/status.ts`

**Interfaces:**
- Consumes: `WavWriter` (Task 1.2).
- Produces (`state.ts`): `interface RecordState { on: boolean; seconds: number; file: string | null; reason: string | null }`; `AppState.record?: RecordState`.
- Produces (`status.ts`): `recordTime(seconds: number): string` — `m:ss` under an hour, `h:mm:ss` from an hour.
- Produces (`recorder.ts`):
  - `NO_FOLDER = 'The recordings folder could not be made.'`, `DISK_FULL = 'The disk is full.'`, `NOT_WRITTEN = 'The recording could not be written.'`.
  - `recordingName(d: Date): string` — `MiniDJ yyyy-mm-dd hh-mm-ss` in local time.
  - `type RecordWriter = Pick<WavWriter, 'append' | 'close' | 'frames'>`; `interface RecordFailure { reason: string; file: string }`.
  - `interface RecorderDeps { musicDir: string; engine(id: number | null): void; log(line: string): void; now?: () => Date; open?: (path: string) => RecordWriter; mkdir?: (dir: string) => void; exists?: (path: string) => boolean }` (defaults `new Date()`, `WavWriter.open`, `mkdirSync(dir, { recursive: true })`, `existsSync`).
  - `class Recorder extends EventEmitter` — emits `'state'` (a `RecordState`) and `'failed'` (a `RecordFailure`):
    - `readonly folder` = `join(musicDir, 'MiniDJ', 'Recordings')`; `get state(): RecordState` (a copy); `get session(): number | null` — the session the engine records into now (for a new engine window's configuration).
    - `start(): boolean` — already on: true, nothing more. Makes the folder; failing: reason `NO_FOLDER`, log `Recording: the recordings folder could not be made (<code>)`, false. Picks `recordingName(now())` + `.wav`, or ` (2).wav`, ` (3).wav`… while `exists`; opens it; failing: reason `DISK_FULL` for `ENOSPC` else `NOT_WRITTEN`, log `Recording: the file could not be made (<code>)`, false. Then the next session number (1, 2, …), `engine(id)`, state `{ on: true, seconds: 0, file, reason: null }` published, log `Recording started: <file>`, true.
    - `chunk(id, bytes)` — dropped unless `id` is the current session; else appended; `seconds = Math.floor(frames / 48000)`, published when it changes. An append that throws: `engine(null)`, the writer closed (its own error ignored), state `{ on: false, seconds, file, reason }` with `DISK_FULL` for `ENOSPC` else `NOT_WRITTEN`, published, `'failed'` emitted once with `{ reason, file }`, log `Recording stopped: <file>: <code>`.
    - `stop()` — not on: nothing. `engine(null)`, the writer closed (an error there is logged as `Recording: the file could not be closed (<code>)`), state on false with `file` and `seconds` kept, published, log `Recording stopped: <file> (<recordTime(seconds)>)`.
    - `toggle()` — `stop()` when on, else `start()`.
  - A log line names a file only, never a folder; a code is the error's `code`, or `error` when it has none.

- [ ] **Step 1: Write the failing tests** — `tests/unit/shared/status.test.ts`:

```ts
import { expect, test } from 'vitest';
import { recordTime } from '../../../src/shared/status';
test("a recording's time: m:ss under an hour, h:mm:ss from an hour", () => {
  expect([0, 9, 75, 3599, 3600, 3725, 36000].map(recordTime)).toEqual(['0:00', '0:09', '1:15', '59:59', '1:00:00', '1:02:05', '10:00:00']);
});
```

`tests/unit/main/recorder.test.ts`:

```ts
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { DISK_FULL, NO_FOLDER, NOT_WRITTEN, Recorder, recordingName, type RecordWriter } from '../../../src/main/record/recorder';
import { WavWriter } from '../../../src/main/record/wavWriter';
import type { RecordState } from '../../../src/shared/state';
import { readWav } from '../../support/wav';

const AT = new Date(2026, 11, 1, 21, 5, 9);
const NAME = 'MiniDJ 2026-12-01 21-05-09.wav';
const chunk = () => new Uint8Array(19200); // 100 ms
function rig(o: { open?: (p: string) => RecordWriter; music?: string } = {}) {
  const music = o.music ?? mkdtempSync(join(tmpdir(), 'minidj-music-'));
  const engine: (number | null)[] = []; const log: string[] = []; const states: RecordState[] = []; const failed: unknown[] = [];
  const r = new Recorder({ musicDir: music, engine: (id) => engine.push(id), log: (l) => log.push(l), now: () => AT, ...(o.open ? { open: o.open } : {}) });
  r.on('state', (s: RecordState) => states.push(s)); r.on('failed', (f) => failed.push(f));
  return { r, music, folder: join(music, 'MiniDJ', 'Recordings'), engine, log, states, failed };
}

test('names are a date and a time in local time', () => {
  expect(recordingName(AT)).toBe('MiniDJ 2026-12-01 21-05-09'); expect(recordingName(new Date(2027, 0, 2, 3, 4, 5))).toBe('MiniDJ 2027-01-02 03-04-05');
});
test('start makes the folder and the file, tells the engine and says so; a second start does nothing more', () => {
  const t = rig(); expect(t.r.start()).toBe(true);
  expect(t.r.folder).toBe(t.folder); expect(readdirSync(t.folder)).toEqual([NAME]); expect(t.engine).toEqual([1]); expect(t.r.session).toBe(1);
  expect(t.r.state).toEqual({ on: true, seconds: 0, file: NAME, reason: null }); expect(t.states.at(-1)).toEqual(t.r.state);
  expect(t.log).toEqual([`Recording started: ${NAME}`]); expect(t.r.start()).toBe(true); expect(t.engine).toEqual([1]);
});
test('chunks of the session are written, whole seconds are published as each passes, and stop closes the file', () => {
  const t = rig(); t.r.start(); for (let i = 0; i < 25; i++) t.r.chunk(1, chunk());
  expect(t.r.state.seconds).toBe(2); expect(t.states.map((s) => s.seconds)).toEqual([0, 1, 2]);
  t.r.stop(); expect(t.engine).toEqual([1, null]); expect(t.r.session).toBeNull();
  expect(t.r.state).toEqual({ on: false, seconds: 2, file: NAME, reason: null }); expect(readWav(join(t.folder, NAME)).dataSize).toBe(25 * 19200);
  expect(t.log.at(-1)).toBe(`Recording stopped: ${NAME} (0:02)`); t.r.stop(); expect(t.engine).toEqual([1, null]);
});
test('chunks of another session, or after the stop, are dropped; a new start is a new session and a new name', () => {
  const t = rig(); t.r.start(); t.r.chunk(2, chunk()); t.r.chunk(1, chunk()); t.r.stop(); t.r.chunk(1, chunk());
  expect(readWav(join(t.folder, NAME)).dataSize).toBe(19200);
  t.r.toggle(); expect(t.engine).toEqual([1, null, 2]); expect(t.r.state.file).toBe('MiniDJ 2026-12-01 21-05-09 (2).wav'); t.r.toggle(); expect(t.r.state.on).toBe(false);
});
test('a name that is taken gets (2), then (3): an existing file is never written over', () => {
  const t = rig(); mkdirSync(t.folder, { recursive: true }); writeFileSync(join(t.folder, NAME), 'keep'); writeFileSync(join(t.folder, 'MiniDJ 2026-12-01 21-05-09 (2).wav'), 'keep');
  t.r.start(); expect(t.r.state.file).toBe('MiniDJ 2026-12-01 21-05-09 (3).wav'); expect(readFileSync(join(t.folder, NAME), 'utf8')).toBe('keep');
});
test('a recordings folder that cannot be made: nothing starts, and the reason is given without a path', () => { // Review Focus 1
  const base = mkdtempSync(join(tmpdir(), 'minidj-music-')); writeFileSync(join(base, 'MiniDJ'), 'a file where the folder should be');
  const t = rig({ music: base }); expect(t.r.start()).toBe(false);
  expect(t.r.state).toEqual({ on: false, seconds: 0, file: null, reason: NO_FOLDER }); expect(t.engine).toEqual([]); expect(t.failed).toEqual([]);
  expect(t.log).toEqual([expect.stringMatching(/^Recording: the recordings folder could not be made \((ENOTDIR|EEXIST)\)$/)]); expect(t.log.join('\n')).not.toContain(base);
});
test('a full disk stops the recording, tells the engine, keeps what was written and says so once; another error is "could not be written"', () => { // Review Focus 1
  for (const [code, reason] of [['ENOSPC', DISK_FULL], ['EIO', NOT_WRITTEN]] as const) {
    let w: WavWriter | null = null; let n = 0;
    const t = rig({ open: (p) => { w = WavWriter.open(p); return { get frames() { return w!.frames; }, append: (b: Uint8Array) => { if (++n === 3) throw Object.assign(new Error('x'), { code }); w!.append(b); }, close: () => w!.close() }; } });
    t.r.start(); for (let i = 0; i < 4; i++) t.r.chunk(1, chunk());
    expect(t.engine, code).toEqual([1, null]); expect(t.r.state, code).toEqual({ on: false, seconds: 0, file: NAME, reason });
    expect(t.failed, code).toEqual([{ reason, file: NAME }]); expect(t.log.at(-1), code).toBe(`Recording stopped: ${NAME}: ${code}`);
    expect(readWav(join(t.folder, NAME)).dataSize, code).toBe(38400);
    expect(t.r.start(), code).toBe(true); expect(t.r.state.reason, code).toBeNull(); // a new start clears the reason
  }
});
test('a restarted engine goes on in the same session and file, and the state never names a folder', () => {
  const t = rig(); t.r.start(); t.r.chunk(1, chunk());
  expect(t.r.session).toBe(1); // what a new engine window is started with
  t.r.chunk(1, chunk()); t.r.stop();
  expect(readdirSync(t.folder)).toEqual([NAME]); expect(readWav(join(t.folder, NAME)).dataSize).toBe(38400); expect(JSON.stringify(t.states)).not.toContain(t.music);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/recorder.test.ts tests/unit/shared/status.test.ts` — Expected: FAIL, modules or exports not found.
- [ ] **Step 3: Implement** `recordTime`, `RecordState` with `AppState.record?`, and `Recorder`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/record/recorder.ts src/shared/state.ts src/shared/status.ts tests/unit/main/recorder.test.ts tests/unit/shared/status.test.ts && git commit -m "Add the recorder: names, sessions, whole seconds, a full disk and a missing folder"`

---

### Task 2.4: The helper tells whether the Corner HUD is running

Design 5.4 ("How it finds the Corner HUD running"), 6.10 ("Running"), R-r19.

**Files:**
- Create: `native/helper/src/win/cornerhud.rs`, `tests/unit/support/fakeHelper.test.ts`
- Modify: `native/helper/src/cli.rs`, `native/helper/src/win/mod.rs`, `tests/support/fake-helper.mjs`, `tests/windows/proofs.mjs`

**Interfaces:**
- Produces (`cli.rs`): `Command::CornerHud`, parsed from exactly `corner-hud` (a top-level command, like `keys`; anything after it is an error).
- Produces (`win/cornerhud.rs`): `pub fn run() -> Result<Value>` — opens the named mutex `Local\VoicemeeterCornerHUD_OneInstance` (`OpenMutexW` with `SYNCHRONIZE`, the handle closed at once) and prints `{"running":true}` when it opens or is refused with access denied (it exists), `{"running":false}` for `ERROR_FILE_NOT_FOUND`, and fails (exit 1, an `error` line) for anything else. `win/mod.rs` declares the module and runs it for `Command::CornerHud`. (The `windows` crate's exact calls are the builder's; `Win32_System_Threading` and `Win32_Foundation` are already features.)
- Produces (`fake-helper.mjs`): `corner-hud` prints `{"running": <the state's "cornerHud" === true>}` and exits 0, recording the call like every run; the header comment lists `"cornerHud"?: boolean`.
- Produces (`proofs.mjs`): P22 below, after P21, and the header's range up to P22.

- [ ] **Step 1: Write the failing tests.** In `cli.rs`'s test `parses_the_command_line`, add `assert_eq!(parse(&["corner-hud"]), Ok(Command::CornerHud)); assert!(parse(&["corner-hud", "--x"]).is_err());`. `tests/unit/support/fakeHelper.test.ts`:

```ts
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

const run = (state: object, ...args: string[]) => {
  const file = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(file, JSON.stringify(state));
  const r = spawnSync(process.execPath, [resolve('tests/support/fake-helper.mjs'), ...args], { env: { ...process.env, MINIDJ_FAKE_HELPER_STATE: file }, encoding: 'utf8' });
  return { code: r.status, json: JSON.parse(r.stdout.trim()), calls: JSON.parse(readFileSync(file, 'utf8')).calls };
};

test("the fake helper's corner-hud says what its state says, and records the call", () => {
  expect(run({ cornerHud: true }, 'corner-hud')).toEqual({ code: 0, json: { running: true }, calls: [['corner-hud']] });
  expect(run({}, 'corner-hud')).toMatchObject({ code: 0, json: { running: false } });
});
```

- [ ] **Step 2: Run** `cd native/helper && cargo test` and `npx vitest run tests/unit/support/fakeHelper.test.ts` — Expected: FAIL (`Command::CornerHud` missing; the fake answers `not implemented`).
- [ ] **Step 3: Implement** the command in the helper and in the fake.
- [ ] **Step 4: Run** `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc`, then `npm test` — Expected: PASS.
- [ ] **Step 5: Add P22** to `PROOFS` in `tests/windows/proofs.mjs`, after P21, with this constant beside the key tables:

```js
/** Holds the Corner HUD's single-instance mutex, as the Corner HUD does while it runs, until it is ended. */
const HOLD_CORNER_HUD = "$m = [System.Threading.Mutex]::new($true, 'Local\\VoicemeeterCornerHUD_OneInstance'); 'held'; Start-Sleep -Seconds 60";
```

```js
  {
    id: 'P22',
    name: "corner-hud sees the Corner HUD's single-instance mutex, and only while it is held",
    required: true,
    limitS: 60,
    async run(ctx) {
      const before = await ctx.helper(['corner-hud']);
      const holder = ctx.spawn('pwsh holding the mutex', 'pwsh', ['-NoProfile', '-NonInteractive', '-Command', HOLD_CORNER_HUD]);
      if (!(await holder.waitFor((l) => l.text.trim() === 'held', 15000))) throw new Precondition(`PowerShell did not take the mutex: ${holder.summary()}`);
      const during = await ctx.helper(['corner-hud']);
      holder.kill(); await Promise.race([holder.done, ctx.sleep(5000)]);
      const after = await ctx.helper(['corner-hud']);
      const says = (r, running) => r.code === 0 && r.json?.running === running;
      return {
        pass: says(before, false) && says(during, true) && says(after, false),
        detail: `before: ${resultText(before)}; while PowerShell held it: ${resultText(during)}; after: ${resultText(after)}`,
      };
    },
  },
```

- [ ] **Step 6: Run** `node --check tests/windows/proofs.mjs` — Expected: no output. P22 runs on the Windows runner.
- [ ] **Step 7: Commit** — `git add native/helper/src/cli.rs native/helper/src/win/mod.rs native/helper/src/win/cornerhud.rs tests/support/fake-helper.mjs tests/unit/support/fakeHelper.test.ts tests/windows/proofs.mjs && git commit -m "Let the helper tell whether the Corner HUD is running, by its single-instance mutex"`

---

## Wave 3

### Task 3.1: The engine window: recording, devices, the output device and step sizes

Design 6.1 ("The engine side"), 6.6, R-r1, R-r6, R-r14. Ruling R-p11: the host's warning about lost frames comes at most once every 10 s, so a busy computer cannot fill the log.

**Files:**
- Create: `src/engine/recorder.worker.ts`, `tests/app/engineWindow.spec.ts`
- Modify: `src/engine/host.ts`, `src/preload/engine.ts`, `src/main/permissions.ts`
- Test: `tests/unit/main/permissions.test.ts`

**Interfaces:**
- Consumes: `RecordDrain`, `RECORD_RING_SECONDS` (Task 1.1); `engineDevices`, `sinkFor`, `EngineDevices` (Task 1.4); `EngineConfig`, `ToCore` (Task 2.2); `createRing`.
- Produces (`preload/engine.ts`): `EngineCommand` gains `{ cmd: 'steps'; steps: Steps }`, `{ cmd: 'output'; label: string | null }`, `{ cmd: 'record'; id: number | null }`; `EngineBridge` gains `sendRecord(id: number, bytes: Uint8Array): void` (IPC `engine:record`, arguments `id, bytes`) and `sendDevices(d: EngineDevices): void` (IPC `engine:devices`).
- Produces (`recorder.worker.ts`): takes `{ t: 'start'; ring: RingHandles }` once, then every ≤ 50 ms posts each chunk of `RecordDrain.drain()` as `{ t: 'chunk'; bytes }` with its buffer transferred; on `{ t: 'stop' }` it posts what `rest()` gives and closes itself.
- Produces (`host.ts`), `startEngine(bridge, opts)` with `opts` gaining `steps?: Steps; output?: string | null; record?: number | null` (the engine page passes `bridge.config` as now):
  - **Steps:** kept like the feel; the `'steps'` command sends `{ t: 'steps' }` to the core and a rebuilt worklet gets them in `processorOptions`.
  - **Recording:** `'record'` with an id: if recording under another id, stop first; then a ring of `RECORD_RING_SECONDS × 48000` frames, `{ t: 'record', ring }` to the core, a new recorder worker started on it, and every chunk it posts forwarded as `bridge.sendRecord(id, bytes)` with the id that worker was started for. `'record'` with `null`: `{ t: 'record', ring: null }` to the core first, then `{ t: 'stop' }` to the worker. A worklet rebuilt after a processor error is given the ring again (as the input is). `opts.record` starts recording at once, so a new engine window goes on in the same session. When a state shows `recordDropped` above the count last warned about, and 10 s have passed since the last warning, `console.warn('recording: N frames were lost: the computer was too busy')`.
  - **Devices and the output:** the devices are listed at start, on every `devicechange` and on every `'output'` command (one listing at a time; one asked for meanwhile runs once more after it); after each, the context plays on `sinkFor(devices, output)` through `AudioContext.setSinkId` when that differs from the sink in use (a failure is warned about without the device's name and leaves the Windows default), and `bridge.sendDevices(engineDevices(devices, output))` is sent when it differs from the last one sent. `opts.output` is the choice at start; `'output'` changes it. (If the DOM types lack `setSinkId`, declare it locally, as `input.ts` declares `MediaStreamTrackProcessor`.)
- Produces (`permissions.ts`): `allowPermissionRequest('speaker-selection', …)` and `allowPermissionCheck('speaker-selection', …)` answer yes for the engine page only; nothing else changes.

- [ ] **Step 1: Write the failing tests.** In `tests/unit/main/permissions.test.ts`:

```ts
test('the engine page may choose its output device; no other page may', () => {
  expect(allowPermissionRequest('speaker-selection', { requestingUrl: ENGINE })).toBe(true); expect(allowPermissionCheck('speaker-selection', { requestingUrl: ENGINE })).toBe(true);
  expect(allowPermissionRequest('speaker-selection', { requestingUrl: 'app://minidj/settings/index.html' })).toBe(false);
  expect(allowPermissionCheck('speaker-selection', { requestingUrl: 'app://minidj/hud/index.html' })).toBe(false); expect(allowPermissionCheck('speaker-selection', {})).toBe(false);
});
```

`tests/app/engineWindow.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { DEFAULT_STEPS } from '../../src/shared/actions';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const LONG = { timeout: 15000 };
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
/** Keeps, in the main process, what the engine window sends on `channel`: a recording chunk as [session, bytes], device lists as they are. */
const keep = (h: AppHandle, channel: string) => h.main(`(() => { const got = (globalThis.__kept ??= {}); got[${JSON.stringify(channel)}] = [];
  ${ENGINE}.webContents.ipc.on(${JSON.stringify(channel)}, (_e, a, b) => got[${JSON.stringify(channel)}].push(b === undefined ? a : [a, b.length])); })()`);
const kept = <T>(h: AppHandle, channel: string) => h.main<T[]>(`globalThis.__kept[${JSON.stringify(channel)}]`);
const flowing = (h: AppHandle) => expect.poll(async () => (await h.engineState())?.input.status, LONG).toBe('ok');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('recording in the engine: 100 ms chunks of 16-bit stereo, tagged with their session, and none after the stop', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await flowing(h); await keep(h, 'engine:record');
    await h.engineCommand({ cmd: 'record', id: 7 }); await pause(3000); await h.engineCommand({ cmd: 'record', id: null }); await pause(2500); // the last part's way back to the main process: 2.5 s of margin
    const got = await kept<[number, number]>(h, 'engine:record');
    expect(got.every(([id]) => id === 7)).toBe(true); expect(got.every(([, n]) => n > 0 && n % 4 === 0)).toBe(true);
    // About 30 whole chunks in the 3 s between the two commands; the bounds leave 2 s for either command to be late.
    const whole = got.filter(([, n]) => n === 19200).length; expect(whole).toBeGreaterThanOrEqual(10); expect(whole).toBeLessThanOrEqual(50);
    expect(got.length - whole).toBeLessThanOrEqual(1); // the last part, at the stop
    await pause(2000); expect((await kept(h, 'engine:record')).length).toBe(got.length);
  } finally { await h.close(); }
});

test('the engine reports its devices, never lists the cable, and says when the chosen output is not there while the music plays on', async () => { // Review Focus 5
  const h = await launchApp({ fakeCapture: wav });
  try {
    await flowing(h); await keep(h, 'engine:devices');
    await h.engineCommand({ cmd: 'output', label: 'No Such Speakers' });
    await expect.poll(async () => (await kept<{ outputMissing: boolean }>(h, 'engine:devices')).at(-1)?.outputMissing, LONG).toBe(true);
    const d = (await kept<{ inputs: string[]; outputs: string[] }>(h, 'engine:devices')).at(-1)!;
    expect(d.inputs.some((n) => n.includes('Fake'))).toBe(true); expect(d.outputs.some((n) => n.includes('VB-Audio Virtual Cable') || n.startsWith('CABLE In'))).toBe(false);
    expect((await h.engineState())!.audioFlowing).toBe(true); expect((await h.probe([1000], 0.5)).toneDb[0]![0]).toBeGreaterThan(-22);
    await h.engineCommand({ cmd: 'output', label: null });
    await expect.poll(async () => (await kept<{ outputMissing: boolean }>(h, 'engine:devices')).at(-1)?.outputMissing, LONG).toBe(false);
  } finally { await h.close(); }
});

test('step sizes from the main process reach the music channel', async () => {
  const h = await launchApp();
  try {
    await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await h.engineCommand({ cmd: 'steps', steps: { ...DEFAULT_STEPS, eqDb: 3 } });
    await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' });
    await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(3, 5);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/permissions.test.ts` and `npm run build && xvfb-run -a npx playwright test tests/app/engineWindow.spec.ts` — Expected: FAIL (the permission is refused; no chunks, no device messages, the steps command is unknown).
- [ ] **Step 3: Implement** the worker, the host's three parts, the bridge and the permission.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/engineWindow.spec.ts tests/app/engine.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/engine/recorder.worker.ts src/engine/host.ts src/preload/engine.ts src/main/permissions.ts tests/unit/main/permissions.test.ts tests/app/engineWindow.spec.ts && git commit -m "Record, list the devices, play on the chosen output and take step sizes in the engine window"`

---

### Task 3.2: The bus: patches, recording, devices and app actions

Design 6.1 ("Controls"), 6.2 ("Patches"), 6.6, 6.12 ("App actions"), R-r7, R-r9. Ruling R-p18: when the engine goes away the bus forgets its device lists (`devices` becomes null and `'devices'` is emitted with null), so the window never shows a gone engine's lists as current.

**Files:**
- Modify: `src/main/bus.ts`
- Test: `tests/unit/main/bus.test.ts`

**Interfaces:**
- Consumes: `applySettingsPatch`, `SettingsPatch` (Task 1.3); `parseEngineDevices`, `EngineDevices` (Task 1.4); `record_toggle` (Task 1.7); `RecordState` (Task 2.3).
- Produces:
  - `AppCommand` gains `{ cmd: 'patchSettings'; patch: SettingsPatch }`, `{ cmd: 'startRecording' }`, `{ cmd: 'stopRecording' }`, `{ cmd: 'toggleRecording' }`, `{ cmd: 'showRecordings' }`, `{ cmd: 'showSettings' }`, `{ cmd: 'openVbCable' }`, `{ cmd: 'importCornerHud' }`. The last seven are announced only; `patchSettings` applies `applySettingsPatch(current, c.patch)`, and one it refuses is ignored entirely, like a malformed command (no `'settings'`, no `'app'`, no `'command'`).
  - `APP_ACTIONS: Readonly<Partial<Record<MusicActionId, AppCommand>>>` = `{ record_toggle: { cmd: 'toggleRecording' } }`. `dispatchAction(ev)`: an app action's `down` runs its command through `command()`, its `up` does nothing, and neither reaches the engine.
  - `attachEngine(wc)` also listens to `engine:record` (`id` a whole number ≥ 1 and `bytes` a `Uint8Array`, else dropped) → `emit('record', id, bytes)`, and to `engine:devices` (`parseEngineDevices`; dropped when null) → when different from the last, `devices` = it and `emit('devices', it)`. When the engine is lost, `devices` becomes null and `'devices'` is emitted with null (if it was not null).
  - `get devices(): EngineDevices | null`.
  - `get currentSettings(): Settings` — a copy of the stored settings (`settings.get()`); the settings window sends it to its page on every load (Task 4.2), since the store itself is the bus's own.
  - `setRecord(r: RecordState): void` — keeps a copy and emits `'app'` when it changed; `appState.record` is that copy from then on (absent before).

- [ ] **Step 1: Write the failing tests** in `tests/unit/main/bus.test.ts`. The file's `fakeEngine` gains `ipc: (channel: string, ...args: unknown[]) => ipc.emit(channel, {}, ...args)` in what it returns; add `const sentOf = (e: ReturnType<typeof fakeEngine>) => (e.wc as unknown as { sent: [string, unknown][] }).sent;`, and import `APP_ACTIONS`:

```ts
test('a settings patch changes the settings and says so; one that would not be kept exactly is ignored whole', () => { // Review Focus 2
  const store = testStore(); const bus = new Bus(store); const seen: string[] = []; for (const ev of ['settings', 'app', 'command']) bus.on(ev, () => seen.push(ev));
  bus.command({ cmd: 'patchSettings', patch: { hud: { opacity: 0.5 }, steps: { eqDb: 3 } } });
  expect(seen).toEqual(['settings', 'app', 'command']); expect(store.get().hud.opacity).toBe(0.5); expect(store.get().steps.eqDb).toBe(3); expect(bus.currentSettings).toEqual(store.get());
  seen.length = 0;
  bus.command({ cmd: 'patchSettings', patch: { hud: { opacity: 7 } } }); bus.command({ cmd: 'patchSettings', patch: { version: 3 } } as never); bus.command({ cmd: 'patchSettings' } as never);
  expect(seen).toEqual([]); expect(store.get().hud.opacity).toBe(0.5);
});
test('the record key toggles recording and never reaches the engine', () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const commands: AppCommand[] = []; bus.on('command', (c: AppCommand) => commands.push(c));
  bus.dispatchAction({ id: 'record_toggle', phase: 'down' }); bus.dispatchAction({ id: 'record_toggle', phase: 'up' }); bus.dispatchAction({ id: 'high_up', phase: 'down' });
  expect(commands).toEqual([{ cmd: 'toggleRecording' }]); expect(APP_ACTIONS).toEqual({ record_toggle: { cmd: 'toggleRecording' } });
  expect(sentOf(e)).toEqual([['engine:action', { id: 'high_up', phase: 'down' }]]);
});
test('recording chunks from the engine are passed on with their session; anything malformed is dropped', () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const got: [number, number][] = []; bus.on('record', (id: number, b: Uint8Array) => got.push([id, b.length]));
  e.ipc('engine:record', 3, new Uint8Array(8)); e.ipc('engine:record', 0, new Uint8Array(8)); e.ipc('engine:record', 1.5, new Uint8Array(8)); e.ipc('engine:record', 3, [1, 2]); e.ipc('engine:record', 3);
  expect(got).toEqual([[3, 8]]);
});
test("the engine's device lists are kept and passed on when they change, and forgotten when the engine goes", () => {
  const bus = new Bus(testStore()); const e = fakeEngine(); bus.attachEngine(e.wc); const got: unknown[] = []; bus.on('devices', (d) => got.push(d));
  const d = { inputs: ['CABLE Output (VB-Audio Virtual Cable)'], outputs: ['Speakers (Realtek)'], outputMissing: false };
  expect(bus.devices).toBeNull(); e.ipc('engine:devices', d); e.ipc('engine:devices', { ...d }); e.ipc('engine:devices', { inputs: 'x' });
  expect(got).toEqual([d]); expect(bus.devices).toEqual(d);
  e.destroy(); expect(bus.devices).toBeNull(); expect(got).toEqual([d, null]);
});
test('the recording state joins the app state once the recorder has said it', () => {
  const bus = new Bus(testStore()); const apps: AppState[] = []; bus.on('app', (s: AppState) => apps.push(s));
  expect(bus.appState.record).toBeUndefined(); const r = { on: true, seconds: 3, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null };
  bus.setRecord(r); bus.setRecord({ ...r }); expect(apps).toHaveLength(1); expect(bus.appState.record).toEqual(r);
});
test('the new commands are announced', () => {
  const bus = new Bus(testStore()); const commands: string[] = []; bus.on('command', (c: AppCommand) => commands.push(c.cmd));
  const cmds = ['startRecording', 'stopRecording', 'toggleRecording', 'showRecordings', 'showSettings', 'openVbCable', 'importCornerHud'] as const;
  for (const cmd of cmds) bus.command({ cmd }); expect(commands).toEqual([...cmds]);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/bus.test.ts` — Expected: FAIL (the commands are unknown, no `devices`, no `setRecord`).
- [ ] **Step 3: Implement** the Interfaces block in `src/main/bus.ts`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/bus.ts tests/unit/main/bus.test.ts && git commit -m "Let the bus apply settings patches, carry recording and the engine's devices, and turn the record key into a command"`

---

### Task 3.3: Macro keys in the app

Design 6.5 ("The app"), R-r12.

**Files:**
- Modify: `src/keys/keyIds.ts`, `src/keys/table.ts`, `src/keys/pressTracker.ts`, `src/main/keys/helperKeySource.ts`, `src/main/keys/focusedKeySource.ts`, `src/renderer/shared/keys.ts`, `tests/support/fake-helper.mjs`
- Test: `tests/unit/keys/pressTracker.test.ts`, `tests/unit/keys/table.test.ts`, `tests/unit/main/helperKeySource.test.ts`, `tests/unit/main/focusedKeySource.test.ts`, `tests/unit/renderer/keys.test.ts`, `tests/app/globalKeys.spec.ts`

**Interfaces:**
- Consumes: `MacroKey`, `MACRO_KEYS`, `Settings.musicMacroKeys` (Task 2.1).
- Produces (`keyIds.ts`): `type KeyId = \`kp:${KeypadKey}\` | MacroKey`; `MACRO_CODES: Readonly<Record<string, MacroKey>>` = `{ Home: 'home', F13: 'f13', …, F24: 'f24' }`; `isMacroKey(k: KeyId): k is MacroKey`.
- Produces (`table.ts`): the rules type adds `'musicMacroKeys'`; after the Ctrl entries, only while macro keys are on: `{ key: 'home', mods: MOD_CTRL, numLockOff: false }` when Ctrl+Home is assigned, then `{ key: 'f13', mods: 0, numLockOff: false }`… for each assigned F key in `MACRO_KEYS` order.
- Produces (`pressTracker.ts`): the rules type adds `'musicMacroKeys'`. A macro key is handled before any layer: with macro keys on and exactly its modifiers (Ctrl for Home, none for an F key; the layer bits are not modifiers), its action's `down` now and `up` at its release; otherwise it is held silent. It never belongs to a layer, never spoils a held layer key's tap, and `releaseAll` lifts it like any other.
- Produces: `helperKeySource.ts` takes `home` and `f13` … `f24` as key ids; `focusedKeySource.ts`'s `fromInput` maps `MACRO_CODES` as it maps the keypad's codes; `renderer/shared/keys.ts` forwards (and prevents) those codes too; `fake-helper.mjs`'s `KEY_NAMES` gains `home`, `f13` … `f24`.
- Every test that builds a `PressTracker` or calls `buildKeyTable` with a literal set of rules adds `musicMacroKeys: DEFAULT_SETTINGS.musicMacroKeys` to it (beside `musicEnterKeys`, which the loops step added).

- [ ] **Step 1: Write the failing tests.** In `tests/unit/keys/pressTracker.test.ts` (imports gain `type Settings`):

```ts
const macro = (keys: Partial<Settings['musicMacroKeys']>, macroKeys = true) => new PressTracker({ ...DEFAULT_SETTINGS, macroKeys, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, ...keys } });
test('with macro keys on, Ctrl+Home and F13 to F24 send their own actions', () => {
  const t = macro({ home: 'clutch', f13: 'high_up', f24: 'music_mute' });
  expect(t.handle(ev('home', true, 0, MOD_CTRL))).toEqual([{ id: 'clutch', phase: 'down' }]); expect(t.handle(ev('home', false, 10))).toEqual([{ id: 'clutch', phase: 'up' }]);
  expect(t.handle(ev('f13', true, 20))).toEqual([{ id: 'high_up', phase: 'down' }]); expect(t.handle(ev('f13', false, 30))).toEqual([{ id: 'high_up', phase: 'up' }]);
  expect(t.handle(ev('f24', true, 40))).toEqual([{ id: 'music_mute', phase: 'down' }]); expect(t.handle(ev('f14', true, 50))).toEqual([]);
});
test('macro keys do nothing with macro keys off, or with other modifiers than their own', () => { // Review Focus 3
  expect(macro({ f13: 'high_up', home: 'clutch' }, false).handle(ev('f13', true))).toEqual([]);
  const t = macro({ f13: 'high_up', home: 'clutch' });
  for (const [key, mods] of [['home', 0], ['home', MOD_CTRL | MOD_SHIFT], ['home', MOD_ALT], ['f13', MOD_CTRL], ['f13', MOD_SHIFT]] as const) {
    expect(t.handle(ev(key, true, 0, mods)), `${key} ${mods}`).toEqual([]); expect(t.handle(ev(key, false, 5)), `${key} ${mods}`).toEqual([]);
  }
});
test("a macro key is never part of a layer and does not spoil a layer key's tap", () => {
  const t = macro({ f13: 'high_up' });
  t.handle(ev('kp:enter', true, 0)); expect(t.handle(ev('f13', true, 50))).toEqual([{ id: 'high_up', phase: 'down' }]); t.handle(ev('f13', false, 80));
  expect(t.handle(ev('kp:enter', false, 200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
  t.handle(ev('kp:*', true, 1000)); expect(t.handle(ev('f13', true, 1010))).toEqual([{ id: 'high_up', phase: 'down' }]); t.handle(ev('f13', false, 1020));
  expect(t.handle(ev('f13', true, 1030, MOD_STAR))).toEqual([{ id: 'high_up', phase: 'down' }]);
});
test('releaseAll lifts a held macro action', () => { const t = macro({ f13: 'high_up' }); t.handle(ev('f13', true)); expect(t.releaseAll()).toEqual([{ id: 'high_up', phase: 'up' }]); });
```

In `tests/unit/keys/table.test.ts`:

```ts
test('macro keys add Ctrl+Home and the assigned F keys after the Ctrl entries, ignoring Num Lock, and only while macro keys are on', () => {
  const s = { ...rules(true), musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, home: 'clutch' as const, f13: 'high_up' as const, f20: 'music_mute' as const } };
  const n = buildKeyTable(rules(true)).length; // the keypad's plain and Ctrl entries (32 with the defaults)
  const t = buildKeyTable(s); expect(t).toHaveLength(n + 3);
  expect(t.slice(n)).toEqual([{ key: 'home', mods: MOD_CTRL, numLockOff: false }, { key: 'f13', mods: 0, numLockOff: false }, { key: 'f20', mods: 0, numLockOff: false }]);
  expect(buildKeyTable({ ...s, macroKeys: false }).some((e) => !e.key.startsWith('kp:'))).toBe(false);
  expect(buildKeyTable(rules(true)).some((e) => !e.key.startsWith('kp:'))).toBe(false); // nothing assigned, nothing asked for
});
```

In `tests/unit/main/helperKeySource.test.ts`:

```ts
test('macro keys from the hook are keys the app knows', () => {
  expect(parseKeyLine('{"k":"home","m":1,"d":true}', 3)).toEqual({ key: { key: 'home', down: true, mods: 1, timeMs: 3 } });
  expect(parseKeyLine('{"k":"f24","m":0,"d":false}', 4)).toEqual({ key: { key: 'f24', down: false, mods: 0, timeMs: 4 } }); expect(parseKeyLine('{"k":"f12","m":0,"d":true}', 0)).toBeNull();
});
```

In `tests/unit/main/focusedKeySource.test.ts`:

```ts
test("the windows' own keys: Home and F13 to F24 are macro keys, nothing else is", () => {
  expect(fromInput(inp('Home', 'keydown', { ctrlKey: true }), 2)).toEqual({ key: 'home', down: true, mods: MOD_CTRL, timeMs: 2 });
  expect(fromInput(inp('F13'), 0)?.key).toBe('f13'); expect(fromInput(inp('F24', 'keyup'), 0)?.key).toBe('f24'); expect(fromInput(inp('F12'), 0)).toBeNull(); expect(fromInput(inp('End'), 0)).toBeNull();
});
```

In `tests/unit/renderer/keys.test.ts`:

```ts
test('Home and F13 to F24 are forwarded and prevented as well', () => {
  const w = fakeWin(); const keys: UiKey[] = []; forwardKeys(w.win, { key: (k) => keys.push(k), blurred: () => {} });
  const f13 = w.fire('keydown', key('F13')); const home = w.fire('keydown', key('Home', { ctrlKey: true })); w.fire('keydown', key('F12'));
  expect(keys.map((k) => k.code)).toEqual(['F13', 'Home']); expect(f13.defaultPrevented).toBe(true); expect(home.defaultPrevented).toBe(true);
});
```

In `tests/app/globalKeys.spec.ts`, at the end:

```ts
test('macro keys through the hook: the table asks for Ctrl+Home and F13, and they act whatever Num Lock says', async () => {
  const f = fakeHelper(); const data = mkdtempSync(join(tmpdir(), 'minidj-data-'));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ version: 2, macroKeys: true, musicMacroKeys: { home: 'high_up', f13: 'low_up' } }));
  const h = await launchApp({ env: { ...f.env, MINIDJ_USER_DATA: data } });
  try {
    await expect.poll(async () => (await keypad(h)).available, LONG).toBe(true); await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await expect.poll(() => f.read().keyConfigs?.at(-1)?.entries ?? [], LONG).toContainEqual({ k: 'f13', m: 0, nl: false });
    expect(f.read().keyConfigs!.at(-1)!.entries).toContainEqual({ k: 'home', m: 1, nl: false });
    f.send('{"numLockOff":false}'); await expect.poll(async () => (await keypad(h)).numLockOff, LONG).toBe(false);
    f.send('{"k":"home","m":1,"d":true}', '{"k":"home","m":1,"d":false}', '{"k":"f13","m":0,"d":true}', '{"k":"f13","m":0,"d":false}');
    await expect.poll(() => high(h), LONG).toBeCloseTo(1.92, 5); await expect.poll(async () => (await h.engineState())!.music.eqLowDb, LONG).toBeCloseTo(1.92, 5);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/keys tests/unit/main/helperKeySource.test.ts tests/unit/main/focusedKeySource.test.ts tests/unit/renderer/keys.test.ts` and `npm run typecheck` — Expected: FAIL (unknown key ids, no macro entries).
- [ ] **Step 3: Implement** the Interfaces block.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/globalKeys.spec.ts tests/app/keys.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/keys/keyIds.ts src/keys/table.ts src/keys/pressTracker.ts src/main/keys/helperKeySource.ts src/main/keys/focusedKeySource.ts src/renderer/shared/keys.ts tests/support/fake-helper.mjs tests/unit/keys/pressTracker.test.ts tests/unit/keys/table.test.ts tests/unit/main/helperKeySource.test.ts tests/unit/main/focusedKeySource.test.ts tests/unit/renderer/keys.test.ts tests/app/globalKeys.spec.ts && git commit -m "Let macro keys assign Ctrl+Home and F13 to F24, outside every layer"`

---

### Task 3.4: The Corner HUD import and the running check

Design 6.10, 5.4, R-r16 to R-r19, R7.4. Ruling R-p6 (what the design leaves open): `music_ctrl_num_actions` counts as set when it has at least one assignment; a present `music_g_actions` sets every F13 to F24 key it leaves out to `none` (as `key_actions` does for the keypad); copying a corner or a monitor drops MiniDJ's own dragged position; the `*` layer (and the Enter layer) are left as they are; the dragged position is always listed as not copied.

**Files:**
- Create: `src/main/cornerHud.ts`, `tests/unit/main/cornerHud.test.ts`
- Modify: `src/main/testHooks.ts`
- Test: `tests/unit/main/testHooks.test.ts`

**Interfaces:**
- Consumes: `Settings`, `sanitizeSettings`, `KEYPAD_KEYS`, `MACRO_KEYS` (Task 2.1); `MUSIC_ACTIONS`.
- Produces (`cornerHud.ts`):
  - `readCornerHud(file: string): Record<string, unknown> | 'missing' | 'unreadable'` — `missing` for `ENOENT`; `unreadable` for any other read error, text that is not JSON (a byte-order mark is skipped) or JSON that is not a plain object.
  - `interface CornerHudImport { settings: Settings; copied: string[]; notCopied: string[] }`; `importCornerHud(raw: Record<string, unknown>, base: Settings): CornerHudImport` — `base` is not changed; `settings` is `sanitizeSettings` of the result. An action counts when it is a string in `MUSIC_ACTIONS`; anything else (`speakers`, `headphones`, unknown, missing) is `none`. In this order:
    1. `key_actions` (a plain object): every keypad key takes its action; then Enter, if `none`, becomes `filter_toggle` unless `keypad_profile_configured === true`; then `/`, if `none`, becomes `reset_all`. Copied: `The keypad keys`.
    2. `music_home_action` (a string): Ctrl+Home takes its action. `music_g_actions` (a plain object): each key whose lower case is `f13` … `f24` takes its action, F13 to F24 keys it leaves out become `none`, other keys are collected as they are written. Copied, when this step gave any macro key an action other than `none`: `The macro keys: ` + those keys (Ctrl+Home only when `music_home_action` was there, F13 to F24 only when `music_g_actions` was; MiniDJ's own assignments of keys the file does not speak of are neither changed nor listed) in `MACRO_KEYS` order, named `Ctrl+Home`, `F13`, … and joined with `, `.
    3. Macro keys come on when a macro key was assigned in steps 2 or `music_ctrl_num_actions` (a plain object) has a value other than `none`; copied `Macro keys switched on` when they were off.
    4. `exclusive_shortcuts`: the keypad switch is `false` only when it is `false`, else `true`; copied `The keypad switch (on)` / `(off)`.
    5. `view_mode` `small` or `compact` → compact, `large` → large; copied `The view (compact)` / `(large)`.
    6. `opacity` (finite) clamped to 0.2…1; copied `The opacity (N %)` with `N = Math.round(opacity × 100)`.
    7. `corner` `bottom-left` / `bottom-right`; copied `The corner (bottom left)` / `(bottom right)`.
    8. `monitor_index` a whole number ≥ 0; copied `The monitor (Monitor N+1)`.
    9. If a corner or a monitor was copied, `hud.x` and `hud.y` become null.
    - `notCopied`, in this order: always `F5 and F6, and any key set to speakers or headphones: MiniDJ has no switch between speakers and headphones.`; when `music_ctrl_num_actions` differs from `key_actions` on any keypad key (both read as above): `Separate Ctrl + keypad assignments: in MiniDJ, Ctrl with a keypad key does what the key does.`; when `capture_number_row === true`: `Ctrl with the top-row numbers.`; when step 2 collected keys: `F keys other than F13 to F24 (F5, F25).` (as written, joined with `, `); always `Where the Corner HUD was dragged to: MiniDJ's HUD starts at its corner.`
  - `cornerHudMessage(r: CornerHudImport)` → `{ type: 'info', buttons: ['OK'], message: 'MiniDJ copied your settings from the Corner HUD.', detail }`, `detail` being the lines `Copied:`, `• <each>`, an empty line, `Not copied:`, `• <each>`, an empty line, `MiniDJ and the Corner HUD both use the keypad: do not have both armed at once.`, joined with `\n`.
  - `CORNER_HUD_RUNNING` = `{ type: 'info', buttons: ['OK'], message: 'The Corner HUD is running.', detail: 'MiniDJ and the Corner HUD both use the keypad. Do not have both armed at once: turn one off with its keypad switch, or quit the Corner HUD.' }`.
  - `askCornerHudRunning(run: (args: string[]) => Promise<{ code: number; json: unknown }>): Promise<boolean | null>` — runs `['corner-hud']`; its `running` boolean when the exit is 0 and the answer has one, else `null`; a rejected run gives `null`.
  - `watchForCornerHud(o: { checksMs: readonly number[]; warned(): boolean; ask: (() => Promise<boolean | null>) | null; onRunning(): void; setTimer?: (fn: () => void, ms: number) => unknown }): void` — one timer per entry of `checksMs`; each asks only while `warned()` is false and there is an `ask`, and calls `onRunning` when the answer is true and nothing was said yet (at most once for all the checks).
- Produces (`testHooks.ts`), each counting only in a test run:
  - `testMusicDir(env): string | null` — `MINIDJ_MUSIC_DIR`, when set and non-empty.
  - `cornerHudFile(env, appData: string): string | null` — in a test run `join(MINIDJ_CORNER_HUD_DIR, 'settings.json')` when it is set, else null; outside one `join(appData, 'VoicemeeterCornerHUD', 'settings.json')`.
  - `cornerHudChecks(env): number[]` — `[5000, 60000]`, or in a test run `MINIDJ_CORNER_HUD_CHECKS_MS` (`"500,2500"`) when every part is a whole number from 0 to 600000.
  - `recordDialogs(env): boolean` — `MINIDJ_TEST_DIALOGS === 'record'`.

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/cornerHud.test.ts`:

```ts
import { mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { askCornerHudRunning, CORNER_HUD_RUNNING, cornerHudMessage, importCornerHud, readCornerHud, watchForCornerHud } from '../../../src/main/cornerHud';
import { DEFAULT_SETTINGS, KEYPAD_KEYS, sanitizeSettings } from '../../../src/shared/settings';

const SPEAKERS = 'F5 and F6, and any key set to speakers or headphones: MiniDJ has no switch between speakers and headphones.';
const DRAGGED = "Where the Corner HUD was dragged to: MiniDJ's HUD starts at its corner.";
const full = {
  key_actions: { '9': 'high_up', '8': 'high_down', '6': 'mid_up', '5': 'mid_down', '3': 'low_up', '2': 'low_down', '.': 'filter_up', '0': 'filter_down', '1': 'music_down', '4': 'music_up', '7': 'speakers', '+': 'clutch', '-': 'headphones', enter: 'filter_toggle', '*': 'music_bass_drop' },
  music_home_action: 'music_mute', music_g_actions: { F13: 'high_up', F14: 'clutch', F5: 'music_mute', F25: 'clutch' },
  music_ctrl_num_actions: { '9': 'high_up', '8': 'clutch' }, exclusive_shortcuts: false, view_mode: 'small', opacity: 0.7, corner: 'bottom-left', monitor_index: 1, capture_number_row: true,
  vdj_deck: 1, elka_preset: 'Live', // VirtualDJ and ELKA are outside MiniDJ: neither copied nor mentioned
};

test('a full Corner HUD file: keys, macro keys, the keypad switch, view, opacity, corner and monitor, and what could not be copied', () => { // Review Focus 4
  const base = sanitizeSettings({ hud: { x: 100, y: 200 } }); const r = importCornerHud(full, base);
  expect(r.settings.musicKeys).toEqual({ ...Object.fromEntries(KEYPAD_KEYS.map((k) => [k, 'none'])), '9': 'high_up', '8': 'high_down', '6': 'mid_up', '5': 'mid_down', '3': 'low_up', '2': 'low_down', '.': 'filter_up', '0': 'filter_down', '1': 'music_down', '4': 'music_up', '+': 'clutch', enter: 'filter_toggle', '*': 'music_bass_drop', '/': 'reset_all' });
  expect(r.settings.musicMacroKeys).toEqual({ ...DEFAULT_SETTINGS.musicMacroKeys, home: 'music_mute', f13: 'high_up', f14: 'clutch' });
  expect(r.settings).toMatchObject({ macroKeys: true, keypadSwitchOn: false, hud: { view: 'compact', opacity: 0.7, corner: 'bottom-left', monitor: 1, x: null, y: null } });
  expect(r.settings.musicStarKeys).toEqual(base.musicStarKeys); expect(base.hud.x).toBe(100);
  expect(r.copied).toEqual(['The keypad keys', 'The macro keys: Ctrl+Home, F13, F14', 'Macro keys switched on', 'The keypad switch (off)', 'The view (compact)', 'The opacity (70 %)', 'The corner (bottom left)', 'The monitor (Monitor 2)']);
  expect(r.notCopied).toEqual([SPEAKERS, 'Separate Ctrl + keypad assignments: in MiniDJ, Ctrl with a keypad key does what the key does.', 'Ctrl with the top-row numbers.', 'F keys other than F13 to F24 (F5, F25).', DRAGGED]);
});

test("a partial file: what is there is taken, the rest keeps MiniDJ's settings", () => { // Review Focus 4
  const base = sanitizeSettings({ macroKeys: false, hud: { view: 'large', opacity: 0.9, x: 5, y: 6 } });
  const r = importCornerHud({ view_mode: 'compact', opacity: 5 }, base);
  expect(r.settings.musicKeys).toEqual(base.musicKeys); expect(r.settings.musicMacroKeys).toEqual(base.musicMacroKeys);
  expect(r.settings).toMatchObject({ macroKeys: false, keypadSwitchOn: true, hud: { view: 'compact', opacity: 1, corner: base.hud.corner, x: 5, y: 6 } });
  expect(r.copied).toEqual(['The keypad switch (on)', 'The view (compact)', 'The opacity (100 %)']); expect(r.notCopied).toEqual([SPEAKERS, DRAGGED]);
});

test("Enter missing or unassigned becomes the filter switch unless the Corner HUD's profile was set up; / left unassigned becomes Reset all", () => {
  expect(importCornerHud({ key_actions: { '9': 'high_up' } }, DEFAULT_SETTINGS).settings.musicKeys).toMatchObject({ enter: 'filter_toggle', '/': 'reset_all', '8': 'none' });
  expect(importCornerHud({ key_actions: { enter: 'none' } }, DEFAULT_SETTINGS).settings.musicKeys.enter).toBe('filter_toggle');
  expect(importCornerHud({ key_actions: { '9': 'high_up' }, keypad_profile_configured: true }, DEFAULT_SETTINGS).settings.musicKeys.enter).toBe('none');
  expect(importCornerHud({ key_actions: { '/': 'clutch' } }, DEFAULT_SETTINGS).settings.musicKeys['/']).toBe('clutch');
});

test('macro keys come on when the Corner HUD had Ctrl+Home, a G-key or Ctrl + keypad assignments', () => {
  const off = sanitizeSettings({ macroKeys: false });
  expect(importCornerHud({ music_home_action: 'clutch' }, off).settings.macroKeys).toBe(true);
  expect(importCornerHud({ music_g_actions: { F18: 'clutch' } }, off).settings.macroKeys).toBe(true);
  expect(importCornerHud({ music_ctrl_num_actions: { '9': 'high_up' } }, off).settings.macroKeys).toBe(true);
  expect(importCornerHud({ music_ctrl_num_actions: { '9': 'none' }, music_home_action: 'none', music_g_actions: { F13: 'none' } }, off).settings.macroKeys).toBe(false);
  expect(importCornerHud({ music_g_actions: { F5: 'clutch' } }, off).settings.macroKeys).toBe(false);
});

test('reading the file: missing, unreadable, not an object, or the object', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'minidj-chud-')), 'settings.json');
  expect(readCornerHud(f)).toBe('missing'); writeFileSync(f, '{nope'); expect(readCornerHud(f)).toBe('unreadable'); writeFileSync(f, '[1]'); expect(readCornerHud(f)).toBe('unreadable');
  writeFileSync(f, '\uFEFF{"view_mode":"small"}'); expect(readCornerHud(f)).toEqual({ view_mode: 'small' }); // a byte-order mark first, as Windows editors write
});

test('wrong types in the file are ignored field by field', () => {
  const r = importCornerHud({ key_actions: 'x', music_g_actions: [1], view_mode: 3, opacity: 'x', corner: 'top-left', monitor_index: 1.5, exclusive_shortcuts: 'no' }, DEFAULT_SETTINGS);
  expect(r.settings).toEqual(DEFAULT_SETTINGS); expect(r.copied).toEqual(['The keypad switch (on)']);
});

test('what the user is told', () => {
  expect(cornerHudMessage({ settings: DEFAULT_SETTINGS, copied: ['The keypad keys', 'The view (compact)'], notCopied: ['Ctrl with the top-row numbers.'] })).toEqual({
    type: 'info', buttons: ['OK'], message: 'MiniDJ copied your settings from the Corner HUD.',
    detail: 'Copied:\n• The keypad keys\n• The view (compact)\n\nNot copied:\n• Ctrl with the top-row numbers.\n\nMiniDJ and the Corner HUD both use the keypad: do not have both armed at once.',
  });
  expect(CORNER_HUD_RUNNING).toEqual({ type: 'info', buttons: ['OK'], message: 'The Corner HUD is running.', detail: 'MiniDJ and the Corner HUD both use the keypad. Do not have both armed at once: turn one off with its keypad switch, or quit the Corner HUD.' });
});

test('asking the helper: its answer, or null when it cannot say', async () => {
  expect(await askCornerHudRunning(async () => ({ code: 0, json: { running: true } }))).toBe(true);
  expect(await askCornerHudRunning(async () => ({ code: 0, json: { running: false } }))).toBe(false);
  expect(await askCornerHudRunning(async () => ({ code: 1, json: { error: 'x' } }))).toBeNull();
  expect(await askCornerHudRunning(async () => { throw new Error('no helper'); })).toBeNull();
});

test('the running check runs at each time given, says it once, and never asks once warned or without a helper', async () => {
  const timers: [() => void, number][] = []; let warned = false; let asks = 0; const told: number[] = [];
  watchForCornerHud({ checksMs: [5000, 60000], warned: () => warned, ask: async () => { asks++; return true; }, onRunning: () => { told.push(asks); warned = true; }, setTimer: (fn, ms) => timers.push([fn, ms]) });
  expect(timers.map(([, ms]) => ms)).toEqual([5000, 60000]);
  timers[0]![0](); await vi.waitFor(() => expect(told).toEqual([1]));
  timers[1]![0](); await new Promise((r) => setTimeout(r, 10)); expect(told).toEqual([1]); expect(asks).toBe(1);
  const none: [() => void, number][] = []; watchForCornerHud({ checksMs: [5000], warned: () => false, ask: null, onRunning: () => told.push(-1), setTimer: (fn, ms) => none.push([fn, ms]) });
  none[0]![0](); await new Promise((r) => setTimeout(r, 10)); expect(told).toEqual([1]);
});
```

In `tests/unit/main/testHooks.test.ts` (imports gain the four functions and `join`):

```ts
test('the test settings for recordings, the Corner HUD and message boxes count only in a test run', () => {
  expect(testMusicDir({ MINIDJ_TEST: '1', MINIDJ_MUSIC_DIR: '/tmp/m' })).toBe('/tmp/m'); expect(testMusicDir({ MINIDJ_MUSIC_DIR: '/tmp/m' })).toBeNull(); expect(testMusicDir({ MINIDJ_TEST: '1' })).toBeNull();
  expect(cornerHudFile({ MINIDJ_TEST: '1', MINIDJ_CORNER_HUD_DIR: '/tmp/c' }, '/appdata')).toBe(join('/tmp/c', 'settings.json'));
  expect(cornerHudFile({ MINIDJ_TEST: '1' }, '/appdata')).toBeNull(); // a test run without one has no Corner HUD at all
  expect(cornerHudFile({ MINIDJ_CORNER_HUD_DIR: '/tmp/c' }, '/appdata')).toBe(join('/appdata', 'VoicemeeterCornerHUD', 'settings.json'));
  expect(cornerHudChecks({})).toEqual([5000, 60000]); expect(cornerHudChecks({ MINIDJ_TEST: '1', MINIDJ_CORNER_HUD_CHECKS_MS: '500,2500' })).toEqual([500, 2500]);
  expect(cornerHudChecks({ MINIDJ_CORNER_HUD_CHECKS_MS: '500' })).toEqual([5000, 60000]); expect(cornerHudChecks({ MINIDJ_TEST: '1', MINIDJ_CORNER_HUD_CHECKS_MS: 'x,-1' })).toEqual([5000, 60000]);
  expect(recordDialogs({ MINIDJ_TEST: '1', MINIDJ_TEST_DIALOGS: 'record' })).toBe(true); expect(recordDialogs({ MINIDJ_TEST_DIALOGS: 'record' })).toBe(false);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/cornerHud.test.ts tests/unit/main/testHooks.test.ts` — Expected: FAIL, module and exports not found.
- [ ] **Step 3: Implement** `src/main/cornerHud.ts` and the four test hooks.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/cornerHud.ts src/main/testHooks.ts tests/unit/main/cornerHud.test.ts tests/unit/main/testHooks.test.ts && git commit -m "Read the Corner HUD's settings into MiniDJ's, say what could not be copied, and ask whether it is running"`

---

### Task 3.5: The key editor's model

Design 6.4, 5.3, R-r10.

**Files:**
- Create: `src/renderer/settings/keyEditor.ts`, `tests/unit/renderer/keyEditor.test.ts`

**Interfaces:**
- Consumes: `KEY_LAYERS`, `KeyLayer` (`src/keys/layers.ts`); `actionLabel`, `MUSIC_ACTIONS`, `Steps` (Task 1.7); `Settings`, `DEFAULT_SETTINGS`, `KEYPAD_KEYS`, `MACRO_KEYS`, `KeypadKey`, `MacroKey` (Task 2.1); `SettingsPatch` (Task 1.3).
- Produces:
  - `interface EditorLayer { layer: KeyLayer; field: string }`.
  - `type Slot = { kind: 'plain'; key: KeypadKey } | { kind: 'layer'; layerKey: KeypadKey; field: string; key: KeypadKey } | { kind: 'macro'; key: MacroKey }`.
  - `layerField(layer: KeyLayer, s: Settings): string | null` — the name of the settings field whose value is the very object `layer.table(s)` returns (identity), else null.
  - `editorLayers(s: Settings): EditorLayer[]` — `KEY_LAYERS` in order, only those with a field.
  - `keyName(k: KeypadKey | MacroKey): string` — `Enter` for `enter`, `Ctrl+Home` for `home`, `F13` … `F24`, the keypad key otherwise.
  - `slotName(slot: Slot): string` — `9`, `Enter`, `* + 9`, `Enter + 4`, `Ctrl+Home`, `F13`.
  - `slotsOf(s: Settings, key: KeypadKey): Slot[]` — the plain slot, then one per editor layer whose table has the key (`Object.hasOwn`), never the layer key in its own layer.
  - `allSlots(s: Settings): Slot[]` — `slotsOf` of each key in `KEYPAD_KEYS` order, then the macro keys in `MACRO_KEYS` order.
  - `assignmentAt(s: Settings, slot: Slot): MusicActionId | 'none'`.
  - `duplicatesOf(s: Settings, slot: Slot): Slot[]` — the other slots of `allSlots` with the same action, in that order; none for `none`.
  - `keyHasDuplicate(s: Settings, key: KeypadKey): boolean` — any of `slotsOf(s, key)` has a duplicate.
  - `actionChoices(steps: Steps): { value: MusicActionId | 'none'; label: string }[]` — `none` (`No assignment`) first, then every action in `MUSIC_ACTIONS` order, labelled by `actionLabel`.
  - `slotPatch(slot: Slot, action: MusicActionId | 'none'): SettingsPatch` — `{ musicKeys: { [key]: action } }`, `{ [field]: { [key]: action } }`, `{ musicMacroKeys: { [key]: action } }`.
  - `restoreKeysPatch(s: Settings): SettingsPatch` — `musicKeys`, every editor layer's field and `musicMacroKeys` as in `DEFAULT_SETTINGS` (plain copies); `macroKeys` is not in it.

- [ ] **Step 1: Write the failing tests** — `tests/unit/renderer/keyEditor.test.ts`:

```ts
import { expect, test } from 'vitest';
import { KEY_LAYERS } from '../../../src/keys/layers';
import { DEFAULT_STEPS, MUSIC_ACTIONS } from '../../../src/shared/actions';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';
import { actionChoices, allSlots, duplicatesOf, editorLayers, keyHasDuplicate, layerField, restoreKeysPatch, slotName, slotPatch, slotsOf } from '../../../src/renderer/settings/keyEditor';

test('layers are found at run time: * is the musicStarKeys field, and a table that is not a settings field shows no layer', () => {
  const s = sanitizeSettings(null); const star = KEY_LAYERS.find((l) => l.key === '*')!;
  expect(layerField(star, s)).toBe('musicStarKeys'); expect(editorLayers(s).map((l) => [l.layer.key, l.field])).toContainEqual(['*', 'musicStarKeys']);
  expect(editorLayers(s).every((l) => (s as unknown as Record<string, unknown>)[l.field] === l.layer.table(s))).toBe(true);
  expect(layerField({ key: 'enter', bit: 16, table: () => ({ '9': 'clutch' }) }, s)).toBeNull(); // a copy, not the settings' own table
});
test('every layer whose table has keys has a settings field (a guard: no layer may vanish from the editor)', () => {
  const s = sanitizeSettings(null);
  for (const layer of KEY_LAYERS) if (Object.keys(layer.table(s)).length > 0) expect(layerField(layer, s), layer.key).not.toBeNull();
});
test("a key's slots: its plain action, then one per layer it belongs to, never the layer key in its own layer", () => {
  const s = sanitizeSettings(null);
  expect(slotsOf(s, '9').map(slotName)[0]).toBe('9'); expect(slotsOf(s, '9').map(slotName)).toContain('* + 9'); expect(slotsOf(s, '9')).toHaveLength(1 + editorLayers(s).length);
  expect(slotsOf(s, '*').map(slotName)).not.toContain('* + *'); expect(slotsOf(s, 'enter').map(slotName)).toContain('* + Enter');
  expect(allSlots(s).slice(-13).map(slotName)).toEqual(['Ctrl+Home', 'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20', 'F21', 'F22', 'F23', 'F24']);
});
test('duplicates are found over every table: plain, each layer and the macro keys; none for an unassigned slot', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' }, musicStarKeys: { ...DEFAULT_SETTINGS.musicStarKeys, '9': 'clutch' }, musicMacroKeys: { ...DEFAULT_SETTINGS.musicMacroKeys, f13: 'clutch' } });
  expect(duplicatesOf(s, slotsOf(s, '8')[0]!).map(slotName)).toEqual(['* + 9', '+', 'F13']); // + is the clutch by default
  expect([keyHasDuplicate(s, '8'), keyHasDuplicate(s, '9'), keyHasDuplicate(s, '5')]).toEqual([true, true, false]);
  expect(duplicatesOf(s, allSlots(s).find((x) => slotName(x) === 'F14')!)).toEqual([]);
});
test('the choices: No assignment, then every action in order, labelled with the current steps', () => {
  const c = actionChoices({ ...DEFAULT_STEPS, eqDb: 3 });
  expect(c[0]).toEqual({ value: 'none', label: 'No assignment' }); expect(c.slice(1).map((x) => x.value)).toEqual([...MUSIC_ACTIONS]);
  expect(c.find((x) => x.value === 'high_up')!.label).toBe('Highs +3 dB'); expect(c.find((x) => x.value === 'record_toggle')!.label).toBe('Record on / off');
});
test('each change is one patch of the table it belongs to', () => {
  const s = sanitizeSettings(null);
  expect(slotPatch(slotsOf(s, '9')[0]!, 'clutch')).toEqual({ musicKeys: { '9': 'clutch' } });
  expect(slotPatch(slotsOf(s, '9').find((x) => slotName(x) === '* + 9')!, 'none')).toEqual({ musicStarKeys: { '9': 'none' } });
  expect(slotPatch(allSlots(s).find((x) => slotName(x) === 'F13')!, 'high_up')).toEqual({ musicMacroKeys: { f13: 'high_up' } });
});
test('restoring the keys puts back the plain keys, every layer with a field and the macro keys, and leaves the macro-keys switch', () => {
  const s = sanitizeSettings({ macroKeys: true, musicKeys: { '9': 'clutch' }, musicStarKeys: { '9': 'none' }, musicMacroKeys: { f13: 'clutch' } });
  const p = restoreKeysPatch(s) as Record<string, unknown>;
  expect(p.musicKeys).toEqual(DEFAULT_SETTINGS.musicKeys); expect(p.musicMacroKeys).toEqual(DEFAULT_SETTINGS.musicMacroKeys);
  for (const l of editorLayers(s)) expect(p[l.field], l.field).toEqual((DEFAULT_SETTINGS as unknown as Record<string, unknown>)[l.field]);
  expect(Object.keys(p).sort()).toEqual(['musicKeys', 'musicMacroKeys', ...editorLayers(s).map((l) => l.field)].sort());
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/keyEditor.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/renderer/settings/keyEditor.ts`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/renderer/settings/keyEditor.ts tests/unit/renderer/keyEditor.test.ts && git commit -m "Add the key editor's model: layers found at run time, duplicates over every table, one patch per change"`

---

### Task 3.6: What the settings window is told beyond the settings

Design 6.2 ("Info"), 6.3, 6.7, R-r15.

**Files:**
- Create: `src/shared/settingsInfo.ts`, `src/main/settingsInfoFeed.ts`, `tests/unit/main/settingsInfoFeed.test.ts`

**Interfaces:**
- Consumes: `EngineDevices` (Task 1.4); `SoundApp` (Task 1.5).
- Produces (`src/shared/settingsInfo.ts`): `interface SettingsInfo { version: string; windows: boolean; inputs: string[]; outputs: string[]; outputMissing: boolean; apps: SoundApp[]; appsListable: boolean; displays: string[]; cornerHudFile: boolean }` (type imports only, so pages can import it).
- Produces (`src/main/settingsInfoFeed.ts`):
  - `APPS_EVERY_MS = 3000`; `monitorLabels(displays: readonly { width: number; height: number }[]): string[]` — `Monitor 1 (1920×1080)`, as the HUD's menu writes them.
  - `interface InfoSources { version: string; windows: boolean; devices(): EngineDevices | null; listApps(): Promise<SoundApp[]>; appsListable(): boolean; displays(): { width: number; height: number }[]; cornerHudFile(): boolean; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (t: unknown) => void }`.
  - `class SettingsInfoFeed extends EventEmitter` — emits `'info'` (a `SettingsInfo`): `get info(): SettingsInfo` (a copy; device lists empty and `outputMissing` false while `devices()` is null; `apps` the last list read); `start()` lists the apps now and every `APPS_EVERY_MS` until `stop()` (a second `start` does nothing); a list that differs from the last emits `'info'`; a listing that fails keeps the last list; `refresh()` reads the devices, the displays, `appsListable` and the Corner HUD file again and emits `'info'` when anything changed.

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/settingsInfoFeed.test.ts`:

```ts
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { EngineDevices } from '../../../src/engine/devices';
import { APPS_EVERY_MS, monitorLabels, SettingsInfoFeed, type InfoSources } from '../../../src/main/settingsInfoFeed';
import type { SoundApp } from '../../../src/main/soundApps';
import type { SettingsInfo } from '../../../src/shared/settingsInfo';

beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());
const sources = (o: Partial<InfoSources> & { apps?: SoundApp[][]; dev?: EngineDevices | null } = {}) => {
  const lists = o.apps ?? [[]]; let calls = 0;
  const src: InfoSources = { version: '1.2.3', windows: false, devices: () => o.dev ?? null, listApps: async () => lists[Math.min(calls++, lists.length - 1)]!, appsListable: () => true, displays: () => [{ width: 1920, height: 1080 }], cornerHudFile: () => false, ...o };
  return { src, calls: () => calls };
};

test('the displays are named as the HUD menu names them, and a polling period of 3 s', () => {
  expect(monitorLabels([{ width: 1920, height: 1080 }, { width: 2560, height: 1440 }])).toEqual(['Monitor 1 (1920×1080)', 'Monitor 2 (2560×1440)']); expect(APPS_EVERY_MS).toBe(3000);
});
test('what the window is told: the version, the platform, the devices, the displays and the Corner HUD file', () => {
  const f = new SettingsInfoFeed(sources({ dev: { inputs: ['A'], outputs: ['B'], outputMissing: true } }).src);
  expect(f.info).toEqual({ version: '1.2.3', windows: false, inputs: ['A'], outputs: ['B'], outputMissing: true, apps: [], appsListable: true, displays: ['Monitor 1 (1920×1080)'], cornerHudFile: false });
  expect(new SettingsInfoFeed(sources().src).info).toMatchObject({ inputs: [], outputs: [], outputMissing: false });
});
test('while started the apps are listed at once and every 3 s, the window is told only when the list changed, and stop ends it', async () => {
  const spotify = { exe: 'Spotify.exe', playing: true }; const game = { exe: 'Game.exe', playing: false };
  const s = sources({ apps: [[spotify], [spotify], [spotify, game]] }); const f = new SettingsInfoFeed(s.src); const told: SettingsInfo[] = []; f.on('info', (i: SettingsInfo) => told.push(i));
  f.start(); f.start(); await vi.advanceTimersByTimeAsync(0); expect(s.calls()).toBe(1); expect(told.map((i) => i.apps)).toEqual([[spotify]]);
  await vi.advanceTimersByTimeAsync(3000); expect(s.calls()).toBe(2); expect(told).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(3000); expect(told.at(-1)!.apps).toEqual([spotify, game]);
  f.stop(); await vi.advanceTimersByTimeAsync(9000); expect(s.calls()).toBe(3);
});
test('a listing that fails keeps the last list', async () => {
  let n = 0; const f = new SettingsInfoFeed(sources({ listApps: async () => { if (n++ > 0) throw new Error('helper gone'); return [{ exe: 'Spotify.exe', playing: true }]; } }).src);
  f.start(); await vi.advanceTimersByTimeAsync(3000); expect(f.info.apps).toEqual([{ exe: 'Spotify.exe', playing: true }]); f.stop();
});
test('a refresh tells the window only when something changed', () => {
  let dev: EngineDevices | null = null; let file = false; const f = new SettingsInfoFeed(sources({ devices: () => dev, cornerHudFile: () => file }).src); const told: SettingsInfo[] = []; f.on('info', (i: SettingsInfo) => told.push(i));
  f.refresh(); expect(told).toEqual([]);
  dev = { inputs: ['A'], outputs: [], outputMissing: false }; f.refresh(); file = true; f.refresh(); f.refresh();
  expect(told.map((i) => [i.inputs, i.cornerHudFile])).toEqual([[['A'], false], [['A'], true]]);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/settingsInfoFeed.test.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/shared/settingsInfo.ts src/main/settingsInfoFeed.ts tests/unit/main/settingsInfoFeed.test.ts && git commit -m "Gather what the settings window shows beyond the settings: devices, the apps making sound, displays"`

---

### Task 3.7: The key guide's labels follow the step sizes

Design 6.2 (`actionLabel`), R-r11.

**Files:**
- Modify: `src/main/windows/guideWindow.ts`
- Test: `tests/unit/main/hudMenu.test.ts`

**Interfaces:**
- Consumes: `actionLabel` (Task 1.7), `Settings.steps` (Task 2.1).
- Produces: `guideKeys(s)` labels every entry (the plain keys, the `*` layer, and the Enter layer's entries the loops step added) with `actionLabel(id, s.steps)` instead of `ACTION_LABELS[id]`; `STAR_KEY_LABEL` (or the loops step's wording of it) is unchanged.

- [ ] **Step 1: Write the failing test** in `tests/unit/main/hudMenu.test.ts`:

```ts
test("the guide's labels follow the step sizes", () => {
  const keys = guideKeys(sanitizeSettings({ steps: { eqDb: 3, bigEqDb: 9 } }));
  expect(keys).toContainEqual({ key: '9', label: 'Highs +3 dB' }); expect(keys).toContainEqual({ key: '*+9', label: 'Highs +9 dB' });
  expect(guideKeys(sanitizeSettings(null))).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/hudMenu.test.ts` — Expected: FAIL (`Highs +1.92 dB` for both steps).
- [ ] **Step 3: Implement** the change in `guideKeys`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/windows/guideWindow.ts tests/unit/main/hudMenu.test.ts && git commit -m "Let the key guide's labels follow the step sizes"`

---

## Wave 4

### Task 4.1: The settings page: its frame, the shared controls and six sections

Design 6.3, R-r8, R-r22, R-r25, R-r26. Rulings: R-p7 — `Restore the default feel` restores the whole Feel section (the three timings and the six steps); R-p13 — the sliders' steps are 0.01 s (tap), 0.05 s (hold delay), 0.5 s (centre to end), 0.01 dB (EQ and volume steps), 0.5 dB (big EQ and volume moves), whole filter steps, and 1 % of opacity, so every default can be set; R-p20 — sections are tested by rendering them with React's own `react-dom/server` in the unit tests (checked in a scratch build: a `.tsx` component imported into a Vitest test renders to markup with no new dependency). The Keys section joins in Task 5.2.

**Files:**
- Create: `src/renderer/settings/index.html`, `src/renderer/settings/main.tsx`, `src/renderer/settings/SettingsPage.tsx`, `src/renderer/settings/sections.ts`, `src/renderer/settings/controls.tsx`, `src/renderer/settings/throttle.ts`, `src/renderer/settings/settings.css`, `src/renderer/settings/sections/feel.tsx`, `src/renderer/settings/sections/sound.tsx`, `src/renderer/settings/sections/apps.tsx`, `src/renderer/settings/sections/recording.tsx`, `src/renderer/settings/sections/general.tsx`, `src/renderer/settings/sections/about.tsx`, `tests/unit/renderer/markup.ts`, `tests/unit/renderer/settingsSections.test.ts`, `tests/unit/renderer/throttle.test.ts`
- Modify: `src/preload/ui.ts`, `electron.vite.config.ts`, `tests/unit/renderer/look.test.ts`

**Interfaces:**
- Consumes: `Settings`, `DEFAULT_SETTINGS` (Task 2.1); `SettingsPatch` (Task 1.3); `SettingsInfo` (Task 3.6); `AppCommand` (Task 3.2); `RecordState` and `recordTime` (Task 2.3); `DEFAULT_FEEL`, `DEFAULT_STEPS`, `formatAmount` (Task 1.7).
- Produces (`preload/ui.ts`): `UiBridge` gains `onSettings(cb: (s: Settings) => void): void` (IPC `ui:settings`) and `onInfo(cb: (i: SettingsInfo) => void): void` (IPC `ui:info`).
- Produces (`electron.vite.config.ts`): the renderer input `settings: resolve('src/renderer/settings/index.html')`.
- Produces (`index.html`): as the HUD's, titled `MiniDJ settings`, with the same Content-Security-Policy.
- Produces (`main.tsx`): imports `'../hud/hud.css'` then `'./settings.css'`; keeps the latest settings, info and app state from the bridge; renders `SettingsPage` once settings have arrived, with `patch = (p) => bridge.command({ cmd: 'patchSettings', patch: p })` and `send = (c) => bridge.command(c)`; never calls `forwardKeys`; prevents dropped files and links, as the HUD page does.
- Produces (`sections.ts`): `interface SectionProps { settings: Settings; info: SettingsInfo | null; state: AppState | null; patch(p: SettingsPatch): void; send(c: AppCommand): void }`; `interface SettingsSection { id: string; title: string; Component: (p: SectionProps) => ReactNode }`; `SECTIONS: readonly SettingsSection[]` — `feel` (`Feel`), `sound` (`Sound`), `apps` (`Apps`), `recording` (`Recording`), `general` (`General`), `about` (`About`), each exported from its own file as `feelSection`, `soundSection`, …
- Produces (`SettingsPage.tsx`): `SettingsPage(p: SectionProps & { sections?: readonly SettingsSection[] })` — a root `data-testid="settings-root"`; a `<nav>` of buttons `data-testid="section-<id>"` with the titles, the chosen one with class `on`; a `<main data-testid="section-body">` with an `<h1>` title and the chosen section (the first at the start).
- Produces (`controls.tsx`):
  - `Toggle(p: { label: string; note?: string; on: boolean; disabled?: boolean; testId: string; onChange(on: boolean): void })` → `<button type="button" role="switch" aria-checked="true|false" class="toggle on|toggle" data-testid=…>` holding the label, then the note as `<p class="note">`.
  - `Slider(p: { label: string; value: number; min: number; max: number; step: number; format(v: number): string; testId: string; onChange(v: number): void })` → a `<label>`, `<input type="range" data-testid=…>` and `<output data-testid="<testId>-value">` showing `format` of the value while it moves; `onChange` gets at most one value every `SLIDER_SEND_MS`, always ending on the last.
  - `Choice<T extends string>(p: { label: string; value: T; options: readonly { value: T; label: string }[]; disabled?: boolean; testId: string; onChange(v: T): void })` → a native `<select data-testid=…>`.
  - `Row(p: { label: string; note?: string; children?: ReactNode })` → `<div class="row">` with the label, the children and the note.
- Produces (`throttle.ts`): `SLIDER_SEND_MS = 150`; `throttle<T>(fn: (v: T) => void, ms: number): ((v: T) => void) & { flush(): void; cancel(): void }` — at once when it has not run for `ms`, else once `ms` after its last run with the latest value; `flush` runs a waiting value now; `cancel` drops it.
- Produces (the sections; text in quotes is exact, test ids in brackets):
  - **Feel:** sliders [`feel-tapSeconds`] `Tap speed` 0.01…0.5 step 0.01, [`feel-holdDelaySeconds`] `Hold delay` 0.1…2 step 0.05, [`feel-holdSecondsCentreToEnd`] `Hold from the centre to an end` 1…30 step 0.5, each shown as `formatAmount(v) + ' s'`; [`steps-eqDb`] `EQ step` and [`steps-volumeDb`] `Volume step` 0.5…6 step 0.01, [`steps-bigEqDb`] `Big EQ move` and [`steps-bigVolumeDb`] `Big volume move` 1…12 step 0.5, shown as `formatAmount(v) + ' dB'`; [`steps-filter`] `Filter step` 1…3 step 1 and [`steps-bigFilter`] `Big filter move` 1…12 step 1, shown as `1 step` / `N steps`. Each patches its one field (`{ feel: { tapSeconds: v } }`, `{ steps: { eqDb: v } }`). The button [`feel-restore`] `Restore the default feel` patches `{ feel: { ...DEFAULT_FEEL }, steps: { ...DEFAULT_STEPS } }`.
  - **Sound:** [`sound-input`] `Music comes from`: first `CABLE Output` labelled `VB-CABLE (CABLE Output)`, then every input of `info.inputs` whose name does not contain `cable output` (any case), by its full name; the setting, if it is none of these, is added as itself; choosing patches `{ musicInputMatch: v }`. [`sound-in-use`] `Now in use: <state.engine.input.label>` (`Now in use: nothing yet` without one). [`sound-output`] `Play on`: `''` labelled `Windows default`, then `info.outputs`; a chosen device that is missing (`info.outputMissing`, or not in the list) is offered as `<name> (not connected)` and [`sound-output-note`] says `Playing on the Windows default until it is back.`; choosing patches `{ outputDevice: v === '' ? null : v }`. While `state.routing.problem === 'not-set-up'`, [`sound-no-cable`] says `MiniDJ is not using VB-CABLE on this PC. Run MiniDJ Setup again to use it.`
  - **Apps:** the toggle [`apps-routing`] `Send apps through MiniDJ` sends `{ cmd: 'setRouting', on }`, disabled while the routing problem is `not-set-up`. Then one row per app of `info.apps`, then per routed app not among them (compared without case), never `MiniDJ.exe`: a checkbox `<input type="checkbox" data-testid="app-<exe>">` labelled with the file name, ticked when it is in `routedApps`, and a note [`app-<exe>-note`] `Playing`, `Quiet` or `Not running`; ticking patches `routedApps` with the app added at the end or removed (compared without case). Without `info.appsListable`, [`apps-unlisted`] says `This PC cannot list the apps making sound.`
  - **Recording:** the button [`record-button`] `Start recording` / `Stop recording` (by `state.record.on`) sends `startRecording` / `stopRecording`; `Recordings go to Music › MiniDJ › Recordings.` and the button [`record-folder`] `Open the folder` (sends `showRecordings`); [`record-format`] `WAV, 48 kHz, 16-bit stereo: about 660 MB an hour. A recording longer than about five hours continues in a second file.`; [`record-last`] `Recording: <file> (<time>)` while on, `Last recording: <file> (<time>)` when off with a file (time by `recordTime`); the reason, when there is one, in [`record-reason`] with class `error`.
  - **General:** toggles [`general-start`] `Start MiniDJ with Windows` (patches `startWithWindows`; off Windows it still saves, with the note `Takes effect on Windows only.`), [`general-keypad`] `Keypad keys` (patches `keypadSwitchOn`), [`general-guide`] `Show the keybind guide` (patches `{ hud: { guide } }`); choices [`general-view`] `HUD view` (`compact` `Compact`, `large` `Large`; patches `{ hud: { view } }`), [`general-corner`] `Corner` (`bottom-left` `Bottom left`, `bottom-right` `Bottom right`; sends `setCorner`), [`general-monitor`] `Monitor` (`info.displays`, the values the indexes as strings; sends `setMonitor` with the number); the slider [`general-opacity`] `HUD opacity` 0.2…1 step 0.01 shown as `N %`, patching `{ hud: { opacity } }`. When `info.cornerHudFile`, the button [`general-corner-hud`] `Copy from the Corner HUD…` shows, in its place, `This replaces your keys and the HUD's layout with the Corner HUD's.` with [`general-corner-hud-confirm`] `Copy` (sends `importCornerHud`, then closes) and [`general-corner-hud-cancel`] `Cancel`.
  - **About:** [`about-version`] `MiniDJ <info.version>`; `VB-CABLE is made by VB-Audio. It is donationware: ` and the button [`about-vb-cable`] `www.vb-cable.com` (sends `openVbCable`); [`about-log`] `MiniDJ's log is %APPDATA%\MiniDJ\minidj.log.`
- Produces (`settings.css`): the page's own rules, using only the tokens (no colour literal); it overrides `hud.css`'s `html, body, #root` only for scrolling and the background (`var(--body)`).
- Produces (`tests/unit/renderer/markup.ts`, test support; every helper matches its test id literally, escaping it before building any regular expression, since ids such as `cap-+`, `capline-9-*` and `app-Spotify.exe` hold `+`, `*` and `.`): `markup(c, props)` (`renderToStaticMarkup(createElement(c, props))`, which puts no `<!-- -->` between adjacent pieces of text, checked in the scratch build); `tag(html, testId)` — the element's start tag or `''`; `text(html, testId)` — its text with tags removed and `&amp; &lt; &gt; &quot; &#x27;` decoded, or null (for elements with no nested element of the same name); `selected(html, testId)` — the value of the select's option marked `selected=""`, or null; `options(html, testId)` — the select's `[value, label]` pairs.

- [ ] **Step 1: Write the failing tests** — `tests/unit/renderer/throttle.test.ts`:

```ts
import { expect, test, vi } from 'vitest';
import { SLIDER_SEND_MS, throttle } from '../../../src/renderer/settings/throttle';
test('a slider sends at once, then at most once every 150 ms, always ending on the last value', () => {
  vi.useFakeTimers(); const got: number[] = []; const t = throttle((v: number) => got.push(v), SLIDER_SEND_MS);
  expect(SLIDER_SEND_MS).toBe(150);
  t(1); expect(got).toEqual([1]); t(2); t(3); vi.advanceTimersByTime(149); expect(got).toEqual([1]); vi.advanceTimersByTime(1); expect(got).toEqual([1, 3]);
  t(4); t.flush(); expect(got).toEqual([1, 3, 4]); t(5); t.cancel(); vi.advanceTimersByTime(500); expect(got).toEqual([1, 3, 4]);
  vi.useRealTimers();
});
```

`tests/unit/renderer/settingsSections.test.ts`:

```ts
import { expect, test } from 'vitest';
import { SettingsPage } from '../../../src/renderer/settings/SettingsPage';
import { SECTIONS, type SectionProps } from '../../../src/renderer/settings/sections';
import { sanitizeSettings } from '../../../src/shared/settings';
import type { SettingsInfo } from '../../../src/shared/settingsInfo';
import type { AppState } from '../../../src/shared/state';
import { markup, options, selected, tag, text } from './markup';

const INFO: SettingsInfo = { version: '0.2.0', windows: true, inputs: ['CABLE Output (VB-Audio Virtual Cable)', 'Microphone (USB Mic)'], outputs: ['Speakers (Realtek)', 'Headphones (USB)'], outputMissing: false,
  apps: [{ exe: 'Spotify.exe', playing: true }, { exe: 'Game.exe', playing: false }, { exe: 'MiniDJ.exe', playing: true }], appsListable: true, displays: ['Monitor 1 (1920×1080)', 'Monitor 2 (2560×1440)'], cornerHudFile: false };
const STATE = { engine: { seq: 1, audioFlowing: true, input: { status: 'ok', label: 'CABLE Output (VB-Audio Virtual Cable)', fillMs: 80, underruns: 0 }, music: { gainDb: 0, muted: false, clutched: false, fadedOut: false, eqLowDb: 0, eqMidDb: 0, eqHighDb: 0, filterPos: 0, filterOn: true, peakDb: [-20, -20] } },
  mode: 'music', keypad: { switchOn: true, numLockOff: true, armed: true, available: true }, hud: { view: 'large', opacity: 0.94 }, source: { label: 'SPOTIFY' }, routing: { cable: 'on', holding: true, apps: ['Spotify.exe'], problem: null } } as unknown as AppState;
const props = (o: Partial<SectionProps> = {}): SectionProps => ({ settings: sanitizeSettings(null), info: INFO, state: STATE, patch: () => {}, send: () => {}, ...o });
const render = (id: string, o?: Partial<SectionProps>) => markup(SECTIONS.find((s) => s.id === id)!.Component, props(o));

test('the page: its sections down the left in order, the first one open', () => {
  expect(SECTIONS.map((s) => [s.id, s.title])).toEqual([['feel', 'Feel'], ['sound', 'Sound'], ['apps', 'Apps'], ['recording', 'Recording'], ['general', 'General'], ['about', 'About']]);
  const html = markup(SettingsPage, props());
  expect(tag(html, 'settings-root')).not.toBe(''); expect(tag(html, 'section-feel')).toContain('class="on"'); expect(text(html, 'section-sound')).toBe('Sound');
  expect(html).toContain('<h1>Feel</h1>');
});
test('Feel: each slider shows its value, and its range lets every default be set', () => {
  const html = render('feel');
  expect(['feel-tapSeconds', 'feel-holdDelaySeconds', 'feel-holdSecondsCentreToEnd', 'steps-eqDb', 'steps-volumeDb', 'steps-filter', 'steps-bigEqDb', 'steps-bigVolumeDb', 'steps-bigFilter'].map((id) => text(html, `${id}-value`)))
    .toEqual(['0.06 s', '0.25 s', '2 s', '1.92 dB', '2 dB', '1 step', '6 dB', '6 dB', '4 steps']);
  expect(tag(html, 'steps-eqDb')).toMatch(/min="0.5"/); expect(tag(html, 'steps-eqDb')).toMatch(/max="6"/); expect(tag(html, 'steps-eqDb')).toMatch(/step="0.01"/);
  expect(tag(html, 'feel-holdDelaySeconds')).toMatch(/step="0.05"/); expect(text(html, 'feel-restore')).toBe('Restore the default feel');
});
test('Sound: the cable offered by its short name, other inputs by theirs, the outputs, and a missing output as not connected', () => {
  let html = render('sound');
  expect(options(html, 'sound-input')).toEqual([['CABLE Output', 'VB-CABLE (CABLE Output)'], ['Microphone (USB Mic)', 'Microphone (USB Mic)']]); expect(selected(html, 'sound-input')).toBe('CABLE Output');
  expect(text(html, 'sound-in-use')).toBe('Now in use: CABLE Output (VB-Audio Virtual Cable)');
  expect(options(html, 'sound-output')).toEqual([['', 'Windows default'], ['Speakers (Realtek)', 'Speakers (Realtek)'], ['Headphones (USB)', 'Headphones (USB)']]); expect(selected(html, 'sound-output')).toBe('');
  expect(text(html, 'sound-output-note')).toBeNull(); expect(text(html, 'sound-no-cable')).toBeNull();
  html = render('sound', { settings: sanitizeSettings({ outputDevice: 'Gone (USB)' }), info: { ...INFO, outputMissing: true } });
  expect(options(html, 'sound-output')).toContainEqual(['Gone (USB)', 'Gone (USB) (not connected)']); expect(selected(html, 'sound-output')).toBe('Gone (USB)');
  expect(text(html, 'sound-output-note')).toBe('Playing on the Windows default until it is back.');
  html = render('sound', { state: { ...STATE, routing: { ...STATE.routing, problem: 'not-set-up' } } });
  expect(text(html, 'sound-no-cable')).toBe('MiniDJ is not using VB-CABLE on this PC. Run MiniDJ Setup again to use it.');
});
test('Apps: the apps making sound, then the chosen ones not running, never MiniDJ itself', () => {
  let html = render('apps', { settings: sanitizeSettings({ routedApps: ['Spotify.exe', 'Old.exe'] }) });
  expect(tag(html, 'apps-routing')).toContain('aria-checked="true"');
  expect([...html.matchAll(/data-testid="app-([^"]+)"/g)].map((m) => m[1]!).filter((x) => !x.endsWith('-note'))).toEqual(['Spotify.exe', 'Game.exe', 'Old.exe']);
  expect([tag(html, 'app-Spotify.exe'), tag(html, 'app-Old.exe')].every((t) => t.includes('checked=""'))).toBe(true); expect(tag(html, 'app-Game.exe')).not.toContain('checked=""');
  expect(['app-Spotify.exe-note', 'app-Game.exe-note', 'app-Old.exe-note'].map((id) => text(html, id))).toEqual(['Playing', 'Quiet', 'Not running']);
  expect(tag(html, 'app-MiniDJ.exe')).toBe('');
  html = render('apps', { info: { ...INFO, apps: [], appsListable: false } }); expect(text(html, 'apps-unlisted')).toBe('This PC cannot list the apps making sound.');
});
test('Recording: start or stop, where the files go, the format, the last recording and its error', () => {
  let html = render('recording'); expect(text(html, 'record-button')).toBe('Start recording'); expect(html).toContain('Recordings go to Music › MiniDJ › Recordings.');
  expect(text(html, 'record-format')).toBe('WAV, 48 kHz, 16-bit stereo: about 660 MB an hour. A recording longer than about five hours continues in a second file.');
  html = render('recording', { state: { ...STATE, record: { on: true, seconds: 75, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null } } });
  expect(text(html, 'record-button')).toBe('Stop recording'); expect(text(html, 'record-last')).toBe('Recording: MiniDJ 2026-12-01 21-05-09.wav (1:15)');
  html = render('recording', { state: { ...STATE, record: { on: false, seconds: 75, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: 'The disk is full.' } } });
  expect(text(html, 'record-last')).toBe('Last recording: MiniDJ 2026-12-01 21-05-09.wav (1:15)'); expect(text(html, 'record-reason')).toBe('The disk is full.'); expect(tag(html, 'record-reason')).toContain('error');
});
test("General: the choices as they are set, and the Corner HUD's button only when its file is there", () => {
  let html = render('general', { settings: sanitizeSettings({ startWithWindows: true, hud: { view: 'compact', corner: 'bottom-left', monitor: 1, opacity: 0.94 } }) });
  expect(tag(html, 'general-start')).toContain('aria-checked="true"'); expect(tag(html, 'general-keypad')).toContain('aria-checked="true"');
  expect([selected(html, 'general-view'), selected(html, 'general-corner'), selected(html, 'general-monitor')]).toEqual(['compact', 'bottom-left', '1']);
  expect(options(html, 'general-monitor')).toEqual([['0', 'Monitor 1 (1920×1080)'], ['1', 'Monitor 2 (2560×1440)']]); expect(text(html, 'general-opacity-value')).toBe('94 %');
  expect(tag(html, 'general-corner-hud')).toBe('');
  html = render('general', { info: { ...INFO, cornerHudFile: true, windows: false } });
  expect(text(html, 'general-corner-hud')).toBe('Copy from the Corner HUD…'); expect(tag(html, 'general-start')).not.toContain('disabled'); expect(html).toContain('Takes effect on Windows only.');
});
test('About: the version, VB-CABLE as donationware with its address, and where the log is', () => {
  const html = render('about');
  expect(text(html, 'about-version')).toBe('MiniDJ 0.2.0'); expect(html).toContain('VB-CABLE is made by VB-Audio. It is donationware: '); expect(text(html, 'about-vb-cable')).toBe('www.vb-cable.com');
  expect(text(html, 'about-log')).toBe("MiniDJ's log is %APPDATA%\\MiniDJ\\minidj.log.");
});
```

In `tests/unit/renderer/look.test.ts`, add `'src/renderer/settings/settings.css'` to the list of files checked for the old palette, and:

```ts
test("the settings page wears the HUD's look: its stylesheet uses the tokens only, and the page loads the HUD's", () => {
  const css = read('src/renderer/settings/settings.css'); expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/); expect(css).not.toMatch(/\b(rgb|hsl)a?\(/);
  expect(read('src/renderer/settings/main.tsx')).toContain("import '../hud/hud.css'"); expect(read('src/renderer/settings/main.tsx')).not.toContain('forwardkeys');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** the files and changes of the Interfaces block (`markup.ts` first: the tests read through it).
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build` — Expected: PASS, and the build writes `out/renderer/settings/index.html`.
- [ ] **Step 5: Commit** — `git add src/renderer/settings/index.html src/renderer/settings/main.tsx src/renderer/settings/SettingsPage.tsx src/renderer/settings/sections.ts src/renderer/settings/controls.tsx src/renderer/settings/throttle.ts src/renderer/settings/settings.css src/renderer/settings/sections/feel.tsx src/renderer/settings/sections/sound.tsx src/renderer/settings/sections/apps.tsx src/renderer/settings/sections/recording.tsx src/renderer/settings/sections/general.tsx src/renderer/settings/sections/about.tsx src/preload/ui.ts electron.vite.config.ts tests/unit/renderer/markup.ts tests/unit/renderer/settingsSections.test.ts tests/unit/renderer/throttle.test.ts tests/unit/renderer/look.test.ts && git commit -m "Add the settings page: sections down the left, controls that act at once, in the HUD's look"`

---

### Task 4.2: The settings window

Design 6.3 (the window), R-r8, R-r25.

**Files:**
- Create: `src/main/windows/settingsWindow.ts`, `tests/unit/main/settingsWindow.test.ts`

**Interfaces:**
- Consumes: `Bus` with `currentSettings` (Task 3.2); `UiLink` (`attach`, `src/main/windows/uiLink.ts`); `SettingsInfoFeed` (Task 3.6); `APP_ORIGIN` (`uiLink.ts`).
- Produces:
  - `SETTINGS_TITLE = 'MiniDJ settings'`; `settingsWindowOptions(preload: string): BrowserWindowConstructorOptions` = `{ width: 820, height: 620, minWidth: 700, minHeight: 520, title: SETTINGS_TITLE, show: false, backgroundColor: '#141311', autoHideMenuBar: true, resizable: true, focusable: true, skipTaskbar: false, webPreferences: { preload, sandbox: false, contextIsolation: true, nodeIntegration: false } }`.
  - `class SettingsWindow { constructor(bus: Bus, link: Pick<UiLink, 'attach'>, feed: Pick<SettingsInfoFeed, 'info' | 'start' | 'stop' | 'on' | 'off'>, preload = join(import.meta.dirname, '../preload/ui.mjs')); show(): void; get isOpen(): boolean }`:
    - `show()` makes the window when there is none (options above, `removeMenu()`, shown on `ready-to-show`, attached with `link.attach(wc, { loaded, owner: win })`, loading `app://minidj/settings/index.html`, `feed.start()`); when there is one, restores it if minimised, shows it and focuses it.
    - On every page load it sends `ui:settings` (`bus.currentSettings`) and `ui:info` (`feed.info`); while open it sends `ui:settings` on each `'settings'` from the bus and `ui:info` on each `'info'` from the feed — only to a window that is not destroyed and shows a page of `APP_ORIGIN`.
    - On `'closed'` it calls `feed.stop()`, removes its bus and feed listeners and forgets the window; a page process that is gone (`render-process-gone`) destroys the window, so the next `show()` makes a fresh one.

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/settingsWindow.test.ts`:

```ts
import { EventEmitter } from 'node:events'; import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

interface Win extends EventEmitter { destroyed: boolean; minimised: boolean; focused: number; url: string; sent: [string, unknown][]; webContents: EventEmitter; destroy(): void }
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class BrowserWindow extends EventEmitter {
    static made: BrowserWindow[] = [];
    destroyed = false; minimised = false; focused = 0; url = ''; readonly sent: [string, unknown][] = [];
    readonly webContents = Object.assign(new EventEmitter(), { send: (c: string, p: unknown) => void this.sent.push([c, p]), isDestroyed: () => this.destroyed, getURL: () => this.url });
    constructor(readonly options: Record<string, unknown>) { super(); BrowserWindow.made.push(this); }
    removeMenu() {} loadURL(u: string) { this.url = u; return Promise.resolve(); } isDestroyed() { return this.destroyed; } isMinimized() { return this.minimised; }
    restore() { this.minimised = false; } show() {} focus() { this.focused++; } destroy() { this.destroyed = true; this.emit('closed'); }
  }
  return { BrowserWindow };
});
const FakeWin = ((await import('electron')) as unknown as { BrowserWindow: { made: Win[] } }).BrowserWindow;
const { SettingsWindow, settingsWindowOptions, SETTINGS_TITLE } = await import('../../../src/main/windows/settingsWindow');
const { Bus } = await import('../../../src/main/bus');
const { SettingsStore } = await import('../../../src/main/settingsStore');

const INFO = { version: '1', windows: false, inputs: [], outputs: [], outputMissing: false, apps: [], appsListable: false, displays: [], cornerHudFile: false };
function rig() {
  FakeWin.made.length = 0; const store = new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-sw-'))); const bus = new Bus(store);
  const hooks: { loaded?: () => void }[] = []; const link = { attach: (_wc: unknown, h: { loaded?: () => void } = {}) => void hooks.push(h) };
  const feed = Object.assign(new EventEmitter(), { info: INFO, start: vi.fn(), stop: vi.fn() });
  return { store, bus, hooks, feed, w: new SettingsWindow(bus, link as never, feed as never, '/preload/ui.mjs') };
}

test('the window: framed, 820 × 620 and at least 700 × 520, titled, graphite before it loads, on the taskbar, focusable, no menu bar', () => {
  expect(settingsWindowOptions('/p.mjs')).toMatchObject({ width: 820, height: 620, minWidth: 700, minHeight: 520, title: 'MiniDJ settings', show: false, backgroundColor: '#141311', autoHideMenuBar: true, resizable: true, focusable: true, skipTaskbar: false, webPreferences: { preload: '/p.mjs', contextIsolation: true, nodeIntegration: false } });
  expect(SETTINGS_TITLE).toBe('MiniDJ settings'); expect(settingsWindowOptions('/p.mjs')).not.toHaveProperty('frame');
});
test('show makes one window, and asking again brings it back to the front', () => {
  const r = rig(); r.w.show(); expect(FakeWin.made).toHaveLength(1); expect(FakeWin.made[0]!.url).toBe('app://minidj/settings/index.html'); expect(r.feed.start).toHaveBeenCalledTimes(1);
  FakeWin.made[0]!.minimised = true; r.w.show(); expect(FakeWin.made).toHaveLength(1); expect(FakeWin.made[0]!.minimised).toBe(false); expect(FakeWin.made[0]!.focused).toBe(1); expect(r.w.isOpen).toBe(true);
});
test('the page is sent the settings and the info when it loads, and again whenever they change, while it is open', () => {
  const r = rig(); r.w.show(); const win = FakeWin.made[0]!; r.hooks[0]!.loaded!();
  expect(win.sent.map(([c]) => c)).toEqual(['ui:settings', 'ui:info']); expect(win.sent[0]![1]).toEqual(r.store.get()); expect(win.sent[1]![1]).toEqual(INFO);
  r.bus.command({ cmd: 'setMacroKeys', on: true }); expect((win.sent.at(-1)![1] as { macroKeys: boolean }).macroKeys).toBe(true);
  r.feed.emit('info', { ...INFO, version: '2' }); expect(win.sent.at(-1)).toEqual(['ui:info', { ...INFO, version: '2' }]);
});
test('closing forgets the window and stops the info; a page that crashed is closed; the next show makes a new window', () => {
  const r = rig(); r.w.show(); const first = FakeWin.made[0]!; first.destroy(); expect(r.feed.stop).toHaveBeenCalledTimes(1); expect(r.w.isOpen).toBe(false);
  const before = first.sent.length; r.bus.command({ cmd: 'setMacroKeys', on: true }); r.feed.emit('info', INFO); expect(first.sent).toHaveLength(before);
  r.w.show(); expect(FakeWin.made).toHaveLength(2); FakeWin.made[1]!.webContents.emit('render-process-gone', {}, { reason: 'crashed' }); expect(FakeWin.made[1]!.destroyed).toBe(true);
  r.w.show(); expect(FakeWin.made).toHaveLength(3);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/settingsWindow.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/main/windows/settingsWindow.ts`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/windows/settingsWindow.ts tests/unit/main/settingsWindow.test.ts && git commit -m "Add the settings window: one framed window, brought to the front when asked again"`

---

### Task 4.3: Recording wired to the bus

Design 6.1 ("Controls", "Errors"), R-r7, R-r27.

**Files:**
- Create: `src/main/record/attach.ts`, `tests/unit/main/recordAttach.test.ts`

**Interfaces:**
- Consumes: `Recorder`, `RecordFailure` (Task 2.3); `Bus` with `setRecord` and `'record'` (Task 3.2).
- Produces:
  - `recordingStoppedMessage(f: RecordFailure)` → `{ type: 'warning', buttons: ['OK'], message: 'Recording stopped.', detail: \`${f.reason} The recording up to then is in ${f.file}.\` }`.
  - `interface RecordingDeps { showMessage(o: ReturnType<typeof recordingStoppedMessage>): Promise<void>; openFolder(dir: string): Promise<void>; mkdir(dir: string): void; log(line: string): void }`.
  - `attachRecording(bus: Bus, recorder: Recorder, deps: RecordingDeps): void` — `bus.setRecord(recorder.state)` at once and on every `'state'`; bus commands `startRecording`, `stopRecording`, `toggleRecording` → `recorder.start()`, `.stop()`, `.toggle()`; `showRecordings` → `deps.mkdir(recorder.folder)` then `deps.openFolder(recorder.folder)` (a failure of either is logged as `Recording: the recordings folder could not be opened (<code>)`, no path); bus `'record'` (id, bytes) → `recorder.chunk(id, bytes)`; recorder `'failed'` → `deps.showMessage(recordingStoppedMessage(f))` (a rejection is logged).

- [ ] **Step 1: Write the failing tests** — `tests/unit/main/recordAttach.test.ts`:

```ts
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { expect, test } from 'vitest';
import { Bus } from '../../../src/main/bus';
import { attachRecording, recordingStoppedMessage } from '../../../src/main/record/attach';
import { Recorder } from '../../../src/main/record/recorder';
import { SettingsStore } from '../../../src/main/settingsStore';

function rig(open?: (p: string) => { frames: number; append(b: Uint8Array): void; close(): void }) {
  const bus = new Bus(new SettingsStore(mkdtempSync(join(tmpdir(), 'minidj-ra-')))); const music = mkdtempSync(join(tmpdir(), 'minidj-music-'));
  const engine: (number | null)[] = []; const shown: unknown[] = []; const opened: string[] = []; const log: string[] = [];
  const recorder = new Recorder({ musicDir: music, engine: (id) => engine.push(id), log: (l) => log.push(l), ...(open ? { open } : {}) });
  attachRecording(bus, recorder, { showMessage: async (o) => void shown.push(o), openFolder: async (d) => void opened.push(d), mkdir: (d) => mkdirSync(d, { recursive: true }), log: (l) => log.push(l) });
  return { bus, recorder, engine, shown, opened, log };
}

test('the bus carries a recording state from the start, and the commands start, stop and toggle the recorder', () => {
  const r = rig(); expect(r.bus.appState.record).toEqual({ on: false, seconds: 0, file: null, reason: null });
  r.bus.command({ cmd: 'startRecording' }); expect(r.bus.appState.record!.on).toBe(true); expect(r.engine).toEqual([1]);
  r.bus.emit('record', 1, new Uint8Array(48000 * 4)); expect(r.bus.appState.record!.seconds).toBe(1);
  r.bus.command({ cmd: 'toggleRecording' }); expect(r.bus.appState.record!.on).toBe(false); r.bus.command({ cmd: 'toggleRecording' }); expect(r.bus.appState.record!.on).toBe(true);
  r.bus.command({ cmd: 'stopRecording' }); expect(r.engine).toEqual([1, null, 2, null]);
});
test('Open the recordings folder makes it first, then asks for it to be opened', async () => {
  const r = rig(); r.bus.command({ cmd: 'showRecordings' }); await new Promise((res) => setTimeout(res, 0));
  expect(r.opened).toEqual([r.recorder.folder]); expect(existsSync(r.recorder.folder)).toBe(true);
});
test('a recording that fails says so once, in a message box naming the reason and the file', () => { // Review Focus 1
  let n = 0; const r = rig(() => ({ frames: 0, append: () => { if (++n === 2) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); }, close: () => {} }));
  r.bus.command({ cmd: 'startRecording' }); const file = r.recorder.state.file!;
  for (let i = 0; i < 3; i++) r.bus.emit('record', 1, new Uint8Array(19200));
  expect(r.shown).toEqual([recordingStoppedMessage({ reason: 'The disk is full.', file })]);
  expect(recordingStoppedMessage({ reason: 'The disk is full.', file: 'MiniDJ 2026-12-01 21-05-09.wav' })).toEqual({ type: 'warning', buttons: ['OK'], message: 'Recording stopped.', detail: 'The disk is full. The recording up to then is in MiniDJ 2026-12-01 21-05-09.wav.' });
  expect(r.bus.appState.record).toMatchObject({ on: false, reason: 'The disk is full.' });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/recordAttach.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/main/record/attach.ts`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/record/attach.ts tests/unit/main/recordAttach.test.ts && git commit -m "Wire recording to the bus: its commands, its chunks, its state and its one message"`

---

## Wave 5

### Task 5.1: Wiring A: recording, the engine's new settings, Start with Windows, and the test seams

Design 6.1, 6.6, 6.9, R-r6, R-r20. Ruling R-p5 (test hooks, test mode only): with `MINIDJ_TEST_DIALOGS=record` the new message boxes (recording, the Corner HUD) are kept in `__minidj.messages` instead of shown, because the first-run box comes before a test could replace the dialog; and every address or folder MiniDJ would open is kept in `__minidj.opened` instead of opened. The existing cable-help box keeps its own path, unchanged.

**Files:**
- Modify: `src/main/index.ts`, `src/main/testBridge.ts`
- Create: `tests/app/record.spec.ts`, `tests/app/engineSettings.spec.ts`

**Interfaces:**
- Consumes: `Recorder` (2.3), `attachRecording` (4.3), `syncLoginItem` (1.6), `testMusicDir`, `recordDialogs` (3.4), the bus (3.2), the engine commands (3.1).
- Produces (`index.ts`):
  - `showMessage(o: MessageBoxOptions): Promise<void>` — with `recordDialogs(process.env)`, pushes `o` onto `globalThis.__minidj.messages` (made on first use); otherwise `hud.showMessage(o)`. `openExternal(url)` and `openFolder(dir)` — in test mode push onto `globalThis.__minidj.opened`; otherwise `shell.openExternal(url)` and `shell.openPath(dir)` (a non-empty answer from `openPath` rejects with `Error('the folder could not be opened')`).
  - A `Recorder` made before the engine keeper: `musicDir` = `testMusicDir(process.env) ?? app.getPath('music')`, `engine: (id) => bus.engineCommand({ cmd: 'record', id })`, `log: (line) => log.write('info', line)`; `attachRecording(bus, recorder, { showMessage, openFolder, mkdir: (d) => mkdirSync(d, { recursive: true }), log })`; in test mode `__minidj.recorder = recorder`.
  - The shutdown step `'stop the recording'` (`recorder.stop()`) right after `'stop the keys'`.
  - The engine keeper's configuration's `steps`, `output` and `record` (`DEFAULT_STEPS`, `null`, `null` since Task 2.2) become `steps: current.steps, output: current.outputDevice, record: recorder.session` (beside what the other steps added).
  - On `'settings'`: changed `steps` → `bus.engineCommand({ cmd: 'steps', steps: next.steps })`; changed `outputDevice` → `{ cmd: 'output', label: next.outputDevice }`; changed `startWithWindows` → `syncLoginItem(app, next.startWithWindows, { packaged: app.isPackaged, platform: process.platform, exePath: process.execPath })`. The same `syncLoginItem` call with `current.startWithWindows` once at start.
  - The command `openVbCable` → `openExternal('https://www.vb-cable.com')`, on every platform; nothing a page sends chooses the address.
- Produces (`testBridge.ts`): the global's type gains `messages?: MessageBoxOptions[]; opened?: string[]; recorder?: Recorder`.

- [ ] **Step 1: Write the failing app tests** — `tests/app/record.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { AppState } from '../../src/shared/state';
import { launchApp, type AppHandle } from '../support/launch'; import { toneDb } from '../support/measure'; import { readWav, testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const LONG = { timeout: 15000 };
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const NAME = /^MiniDJ \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.wav$/;
const music = () => mkdtempSync(join(tmpdir(), 'minidj-music-'));
const recordOf = async (h: AppHandle) => (await h.main<AppState>('__minidj.bus.appState')).record;
const flowing = (h: AppHandle) => expect.poll(async () => (await h.engineState())?.input.status, LONG).toBe('ok');
const command = (h: AppHandle, cmd: string) => h.main(`__minidj.bus.command({ cmd: "${cmd}" })`);
const secondsAtLeast = (h: AppHandle, n: number) => expect.poll(async () => (await recordOf(h))?.seconds ?? 0, LONG).toBeGreaterThanOrEqual(n);
const restartEngine = async (h: AppHandle) => {
  const first = await h.main<number>(`${ENGINE}.id`); await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
  await expect.poll(() => h.main<number>(`${ENGINE}?.id ?? -1`), { timeout: 20000 }).not.toBe(first); await flowing(h);
};

test('a recording of the test signal: both tones at their level, each on its own side, in Music/MiniDJ/Recordings, logged by its name only', async () => {
  const dir = music(); const data = mkdtempSync(join(tmpdir(), 'minidj-data-')); let file = '';
  const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir, MINIDJ_USER_DATA: data } });
  try {
    await flowing(h); expect(await recordOf(h)).toEqual({ on: false, seconds: 0, file: null, reason: null });
    await command(h, 'startRecording'); await secondsAtLeast(h, 3); await command(h, 'stopRecording');
    const r = (await recordOf(h))!; expect(r.on).toBe(false); expect(r.file).toMatch(NAME); file = r.file!;
    expect(JSON.stringify(await h.main('__minidj.bus.appState'))).not.toContain(dir);
  } finally { await h.close(); }
  expect(readdirSync(join(dir, 'MiniDJ', 'Recordings'))).toEqual([file]);
  const f = readWav(join(dir, 'MiniDJ', 'Recordings', file));
  expect([f.sampleRate, f.channels, f.bits]).toEqual([48000, 2, 16]); expect(f.dataSize).toBe(f.fileSize - 44); expect(f.l.length / 48000).toBeGreaterThanOrEqual(3); expect(f.l.length / 48000).toBeLessThan(7); // stopped once 3 s were seen: 2 s more of margin for the poll and a slow machine
  const from = f.l.length - 96000;
  expect(toneDb(f.l, 440, 48000, from)).toBeGreaterThan(-22); expect(toneDb(f.l, 440, 48000, from)).toBeLessThan(-18); expect(toneDb(f.r, 440, 48000, from)).toBeLessThan(-60);
  expect(toneDb(f.r, 620, 48000, from)).toBeGreaterThan(-22); expect(toneDb(f.r, 620, 48000, from)).toBeLessThan(-18); expect(toneDb(f.l, 620, 48000, from)).toBeLessThan(-60);
  const log = readFileSync(join(data, 'minidj.log'), 'utf8');
  expect(log).toContain(` INFO Recording started: ${file}\n`); expect(log).toMatch(new RegExp(` INFO Recording stopped: ${file.replace(/[.()]/g, '\\$&')} \\(0:0[3-6]\\)\\n`)); expect(log).not.toContain(dir);
});

test('quitting while recording closes the file with everything in its header', async () => { // Review Focus 1
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    await flowing(h); await command(h, 'startRecording'); await secondsAtLeast(h, 2);
    const exited = h.waitForExit(); await command(h, 'quit'); await exited;
  } finally { await h.close(); } // after the quit this only removes the data folder; before it (a failure), it closes the app
  const [file] = readdirSync(join(dir, 'MiniDJ', 'Recordings')); const f = readWav(join(dir, 'MiniDJ', 'Recordings', file!));
  expect(f.dataSize).toBe(f.fileSize - 44); expect(f.riffSize).toBe(f.fileSize - 8); expect(f.dataSize / 192000).toBeGreaterThanOrEqual(2);
});

test('a recordings folder that cannot be made: nothing starts, the reason is given, and the music goes on', async () => { // Review Focus 1
  const base = music(); writeFileSync(join(base, 'MiniDJ'), 'a file where the folder should be');
  const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: base } });
  try {
    await flowing(h); await command(h, 'startRecording');
    await expect.poll(() => recordOf(h), LONG).toEqual({ on: false, seconds: 0, file: null, reason: 'The recordings folder could not be made.' });
    expect((await h.engineState())!.audioFlowing).toBe(true);
  } finally { await h.close(); }
});

test('a sound engine that restarts while recording goes on in the same file', async () => { // Review Focus 1
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    await flowing(h); await command(h, 'startRecording'); await secondsAtLeast(h, 2);
    await restartEngine(h); const at = (await recordOf(h))!.seconds; await secondsAtLeast(h, at + 2);
    expect((await recordOf(h))!.on).toBe(true); await command(h, 'stopRecording');
  } finally { await h.close(); }
  const files = readdirSync(join(dir, 'MiniDJ', 'Recordings')); expect(files).toHaveLength(1);
  expect(readWav(join(dir, 'MiniDJ', 'Recordings', files[0]!)).dataSize / 192000).toBeGreaterThanOrEqual(4);
});

test('the record key starts and stops a recording, and Open the recordings folder makes it and asks for it', async () => {
  const dir = music(); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } });
  try {
    await flowing(h);
    for (const on of [true, false]) { await h.dispatch({ id: 'record_toggle', phase: 'down' }); await h.dispatch({ id: 'record_toggle', phase: 'up' }); await expect.poll(async () => (await recordOf(h))?.on, LONG).toBe(on); }
    await command(h, 'showRecordings'); await expect.poll(() => h.main<string[]>('__minidj.opened ?? []'), LONG).toEqual([join(dir, 'MiniDJ', 'Recordings')]);
    expect(existsSync(join(dir, 'MiniDJ', 'Recordings'))).toBe(true);
  } finally { await h.close(); }
});
```

`tests/app/engineSettings.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';

const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const LONG = { timeout: 15000 };
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const flowing = (h: AppHandle) => expect.poll(async () => (await h.engineState())?.input.status, LONG).toBe('ok');
const missing = (h: AppHandle) => h.main<boolean | null>('__minidj.bus.devices?.outputMissing ?? null');
const tapHigh = async (h: AppHandle) => { await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); };

test('step sizes and the output device reach the engine, and an engine started again starts with them', async () => { // Review Focus 5
  const h = await launchApp({ fakeCapture: wav });
  try {
    await flowing(h); await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { steps: { eqDb: 3 }, outputDevice: "No Such Speakers" } })');
    await expect.poll(() => missing(h), LONG).toBe(true); await tapHigh(h); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(3, 5);
    const first = await h.main<number>(`${ENGINE}.id`); await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
    await expect.poll(() => h.main<number>(`${ENGINE}?.id ?? -1`), { timeout: 20000 }).not.toBe(first); await flowing(h);
    await expect.poll(() => missing(h), LONG).toBe(true); // told by the new engine, which started with the choice
    await tapHigh(h); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(6, 5);
    await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: null } })'); await expect.poll(() => missing(h), LONG).toBe(false);
    expect((await h.engineState())!.audioFlowing).toBe(true);
  } finally { await h.close(); }
});

test('the VB-CABLE address is the only one opened, and Start with Windows is saved without writing anything outside a packaged app', async () => {
  const h = await launchApp();
  try {
    await h.main('__minidj.bus.command({ cmd: "openVbCable" })'); await expect.poll(() => h.main<string[]>('__minidj.opened ?? []'), LONG).toEqual(['https://www.vb-cable.com']);
    await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { startWithWindows: true } })');
    await expect.poll(() => h.main<boolean>('__minidj.settings.get().startWithWindows'), LONG).toBe(true);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npm run build && xvfb-run -a npx playwright test tests/app/record.spec.ts tests/app/engineSettings.spec.ts` — Expected: FAIL (no recording state; nothing records; the engine keeps the default steps).
- [ ] **Step 3: Implement** the wiring and the test bridge's type.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app` — Expected: PASS (the whole app suite: the shutdown order and the engine configuration touch every test).
- [ ] **Step 5: Commit** — `git add src/main/index.ts src/main/testBridge.ts tests/app/record.spec.ts tests/app/engineSettings.spec.ts && git commit -m "Wire recording, the engine's step sizes and output device, and Start with Windows into the app"`

---

### Task 5.2: The key editor

Design 6.4, R-r10. Ruling R-p19: the key editor opens with `9` chosen (the design leaves the first choice open). The letter keys' switch and the letters on the caps come with the letter preset (Task 8.2).

**Files:**
- Create: `src/renderer/settings/sections/keys.tsx`
- Modify: `src/renderer/settings/sections.ts`, `src/renderer/settings/settings.css`
- Test: `tests/unit/renderer/settingsSections.test.ts`

**Interfaces:**
- Consumes: the model (Task 3.5); `Toggle`, `Choice`, `SectionProps` (Task 4.1); `actionLabel` (1.7).
- Produces (`keys.tsx`):
  - `keysSection: SettingsSection = { id: 'keys', title: 'Keys', Component: KeysSection }`, first in `SECTIONS`.
  - `KeyPicture(p: { settings: Settings; selected: KeypadKey; onSelect(k: KeypadKey): void })` — the guide's keypad (the Num cell `Num` / `Off arms the keys`, then the sixteen keys at the guide's positions: `+` and Enter two rows tall, `0` two columns wide). Each key is `<button type="button" data-testid="cap-<key>" class="cap">` (with ` selected` when chosen and ` dup` when `keyHasDuplicate`) holding its name, its plain action's label (`actionLabel` with the current steps), one line per editor layer it belongs to, `<span data-testid="capline-<key>-<layerKey>">` reading `<layer key's name> <label>` (`—` for `none`), and on a layer key's own cap `<span data-testid="caphold-<key>">Hold: <name> line</span>`. A click calls `onSelect`.
  - `KeyInspector(p: { settings: Settings; keyId: KeypadKey; patch(p: SettingsPatch): void })` — `<h2>Key <name></h2>`, then per slot of `slotsOf`: a `Choice` of `actionChoices(settings.steps)`, labelled `Press` [`key-press`] for the plain slot and `Hold <name> then press` [`key-layer-<layerKey>`] for a layer slot, choosing patches `slotPatch(slot, v)`; under it, when the slot has duplicates, [`<choice's test id>-dups`] `Also on <slot names joined by ', '>`. For an editor layer whose key this is, the note [`key-layer-<layerKey>-note`] `Held, it gives the other keys their <name> line.`
  - `MacroKeys(p: { settings: Settings; patch(p: SettingsPatch): void })` — `<h2>Macro keys</h2>`, the toggle [`macro-switch`] `Ctrl + keypad, Ctrl+Home and F13 to F24` patching `macroKeys`, then a wrapper [`macros`] with class `macros` (and ` dim` while macro keys are off; still usable) holding one `Choice` per macro key [`macro-<key>`] labelled `Ctrl+Home`, `F13` … `F24`, with duplicates said as above.
  - `KeysSection(p: SectionProps)` — the picture beside the inspector (the chosen key kept in component state, first `9`, kept while settings change), the macro keys under them, and [`keys-restore`] `Restore the default keys`, which shows in its place `Put every key back as MiniDJ first had them? The macro-keys switch stays as it is.` with [`keys-restore-yes`] `Restore` (patches `restoreKeysPatch(settings)`) and [`keys-restore-no`] `Cancel`.
- Produces (`settings.css`): caps on `--panel` with an `--edge` border, the chosen cap's edge `--hot`, the duplicate mark an `--amber` dot, `dim` at reduced opacity.

- [ ] **Step 1: Write the failing tests** in `tests/unit/renderer/settingsSections.test.ts` (imports gain `KeyInspector, KeyPicture, MacroKeys` from `../../../src/renderer/settings/sections/keys`, `DEFAULT_SETTINGS`, `KEYPAD_KEYS`, `MACRO_KEYS`, and `MUSIC_ACTIONS`). Its first test now expects Keys first: `[['keys', 'Keys'], ['feel', 'Feel'], …]`, `tag(html, 'section-keys')` with `class="on"`, and `<h1>Keys</h1>`. Add:

```ts
test('Keys: the keypad as the guide draws it, each key with its action, its * line, and the layer key with its hold line', () => {
  const html = markup(KeyPicture, { settings: sanitizeSettings(null), selected: '9', onSelect: () => {} });
  expect([...html.matchAll(/data-testid="cap-([^"]+)"/g)].map((m) => m[1]).sort()).toEqual([...KEYPAD_KEYS].sort());
  expect(text(html, 'cap-9')).toContain('Highs +1.92 dB'); expect(text(html, 'capline-9-*')).toBe('* Highs +6 dB'); expect(text(html, 'capline-/-*')).toBe('* —');
  expect(text(html, 'caphold-*')).toBe('Hold: * line'); expect(tag(html, 'capline-*-*')).toBe('');
  expect(tag(html, 'cap-9')).toMatch(/class="cap selected"/); expect(html).toContain('Off arms the keys');
});
test("Keys: the chosen key's dropdowns, a layer key's note, and every action in each list", () => {
  const s = sanitizeSettings(null);
  let html = markup(KeyInspector, { settings: s, keyId: '9', patch: () => {} });
  expect(html).toContain('<h2>Key 9</h2>'); expect(selected(html, 'key-press')).toBe('high_up'); expect(selected(html, 'key-layer-*')).toBe('high_up_big');
  expect(options(html, 'key-press')[0]).toEqual(['none', 'No assignment']); expect(options(html, 'key-press')).toHaveLength(1 + MUSIC_ACTIONS.length);
  html = markup(KeyInspector, { settings: s, keyId: '*', patch: () => {} });
  expect(text(html, 'key-layer-*-note')).toBe('Held, it gives the other keys their * line.'); expect(tag(html, 'key-layer-*')).toBe('');
});
test('Keys: a key given twice is marked on both caps and named in the inspector', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' } });
  const pic = markup(KeyPicture, { settings: s, selected: '8', onSelect: () => {} });
  expect(tag(pic, 'cap-8')).toMatch(/\bdup\b/); expect(tag(pic, 'cap-+')).toMatch(/\bdup\b/); expect(tag(pic, 'cap-5')).not.toMatch(/\bdup\b/);
  expect(text(markup(KeyInspector, { settings: s, keyId: '8', patch: () => {} }), 'key-press-dups')).toBe('Also on +');
});
test('Keys: the macro keys, dimmed while they are off, each with its dropdown', () => {
  let html = markup(MacroKeys, { settings: sanitizeSettings(null), patch: () => {} });
  expect(tag(html, 'macro-switch')).toContain('aria-checked="false"'); expect(text(html, 'macro-switch')).toContain('Ctrl + keypad, Ctrl+Home and F13 to F24');
  expect([...html.matchAll(/<select[^>]*data-testid="macro-([^"]+)"/g)].map((m) => m[1])).toEqual([...MACRO_KEYS]); expect(tag(html, 'macros')).toMatch(/\bdim\b/);
  html = markup(MacroKeys, { settings: sanitizeSettings({ macroKeys: true, musicMacroKeys: { f13: 'clutch' } }), patch: () => {} });
  expect(tag(html, 'macros')).not.toMatch(/\bdim\b/); expect(selected(html, 'macro-f13')).toBe('clutch'); expect(text(html, 'macro-f13-dups')).toBe('Also on +');
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/settingsSections.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `keys.tsx`, its line in `SECTIONS` (first) and its styles.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/renderer/settings/sections/keys.tsx src/renderer/settings/sections.ts src/renderer/settings/settings.css tests/unit/renderer/settingsSections.test.ts && git commit -m "Add the key editor: the keypad with every layer, a dropdown per layer, duplicates marked, and the macro keys"`

---

## Wave 6

### Task 6.1: Wiring B: the settings window and the Corner HUD

Design 6.3, 6.7, 6.10, R-r15 to R-r19, R-r25.

**Files:**
- Modify: `src/main/index.ts`
- Create: `tests/app/settings.spec.ts`, `tests/app/cornerHud.spec.ts`

**Interfaces:**
- Consumes: `SettingsWindow` (4.2), `SettingsInfoFeed` and `monitorLabels` (3.6), `listSoundApps` (1.5), the Corner HUD functions and test hooks (3.4), `SettingsStore.firstRun` and `put` (2.1), `showMessage` (5.1).
- Produces (`index.ts`):
  - **First run**, right after `settings.load()` and before the bus and the windows are made: with `cornerFile = cornerHudFile(process.env, app.getPath('appData'))`, when `settings.firstRun` and `cornerFile` is not null: `readCornerHud(cornerFile)` gives an object → `current = settings.put(importCornerHud(raw, current).settings)`, `log.write('info', "Copied the Corner HUD's keys and layout")`, and once the HUD window is made `showMessage(cornerHudMessage(result))`; `'unreadable'` → `log.write('info', "The Corner HUD's settings could not be read; nothing was copied")` and nothing else; `'missing'` → nothing.
  - **The button:** the command `importCornerHud` reads the file again (nothing happens without one); an object → `bus.command({ cmd: 'patchSettings', patch })` with the result's settings without `version`, the same log line, and `showMessage(cornerHudMessage(result))`; `'unreadable'` → the log line above.
  - **Running:** `watchForCornerHud({ checksMs: cornerHudChecks(process.env), warned: () => current.cornerHudWarned, ask: helper ? () => askCornerHudRunning((args) => runJson(helper, args, HELPER_CALL_LIMIT_MS)) : null, onRunning: () => { log.write('info', 'The Corner HUD is running'); void showMessage(CORNER_HUD_RUNNING); bus.command({ cmd: 'patchSettings', patch: { cornerHudWarned: true } }); } })`.
  - **The window:** `appsCtl = helper ? new HelperAudioCtl(helper) : new NullAudioCtl()`; a `SettingsInfoFeed` with `version: app.getVersion()`, `windows: process.platform === 'win32'`, `devices: () => bus.devices`, `listApps: () => listSoundApps(appsCtl)`, `appsListable: () => appsCtl.available`, `displays: () => screen.getAllDisplays().map((d) => d.bounds)`, `cornerHudFile: () => cornerFile !== null && existsSync(cornerFile)`; `feed.refresh()` on the bus's `'devices'` and on `screen`'s `display-added`, `display-removed` and `display-metrics-changed`; a `SettingsWindow(bus, link, feed)`; the command `showSettings` → `settingsWindow.show()`.

- [ ] **Step 1: Write the failing app tests** — `tests/app/settings.spec.ts`:

```ts
import { expect, test, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import type { Settings } from '../../src/shared/settings';
import { launchApp, type AppHandle } from '../support/launch';

const LONG = { timeout: 15000 };
const WINS = 'BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes("/settings/"))';
const settingsOf = (h: AppHandle) => h.main<Settings>('__minidj.settings.get()');
/** Opens the settings window as the tray and the HUD's menu do, and finds its page. */
async function open(h: AppHandle): Promise<Page> { await h.main('__minidj.bus.command({ cmd: "showSettings" })'); const p = await h.windowByPath('/settings/'); await expect(p.getByTestId('settings-root')).toBeVisible(LONG); return p; }
/** Moves a range input as a hand does: its value changes and React hears an input event. */
const slide = (p: Page, testId: string, value: number) => p.getByTestId(testId).evaluate((el, v) => {
  const input = el as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(v));
  input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
}, value);
const fake = (sessions: { pid: number; exe: string; active: boolean }[]) => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: sessions.map((s) => ({ ...s, device: 'Speakers', deviceId: 'spk' })), calls: [], defaultIsCable: false }));
  return { env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state }, read: () => JSON.parse(readFileSync(state, 'utf8')) };
};

test('Settings… opens one framed window titled MiniDJ settings; asking again brings it to the front; closed, it is made again', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await h.main('__minidj.bus.command({ cmd: "showSettings" })'); await new Promise((r) => setTimeout(r, 2000)); // a second window would show by then
    expect(await h.main<number>(`${WINS}.length`)).toBe(1); expect(await h.main<string>(`${WINS}[0].getTitle()`)).toBe('MiniDJ settings');
    expect(await h.main<number[]>(`${WINS}[0].getMinimumSize()`)).toEqual([700, 520]); expect(await h.main<boolean>(`${WINS}[0].isFocusable()`)).toBe(true);
    const [w, ht] = await h.main<number[]>(`${WINS}[0].getSize()`); expect(w).toBeGreaterThanOrEqual(700); expect(ht).toBeGreaterThanOrEqual(520);
    expect(await p.locator('nav [data-testid^="section-"]').allTextContents()).toEqual(['Keys', 'Feel', 'Sound', 'Apps', 'Recording', 'General', 'About']);
    await p.screenshot({ path: 'test-results/settings-keys.png' });
    await h.main(`${WINS}[0].close()`); await expect.poll(() => h.main<number>(`${WINS}.length`), LONG).toBe(0);
    await open(h); expect(await h.main<number>(`${WINS}.length`)).toBe(1);
  } finally { await h.close(); }
});

test('the key editor changes a key at once, marks a duplicate, and the key guide follows; Restore puts the keys back', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    const p = await open(h); await p.getByTestId('section-keys').click(); await p.getByTestId('cap-9').click();
    await p.getByTestId('key-press').selectOption('clutch'); await expect.poll(async () => (await settingsOf(h)).musicKeys['9'], LONG).toBe('clutch');
    await expect(guide.getByTestId('guide-key-9')).toContainText('Clutch toggle');
    await expect(p.getByTestId('cap-9')).toHaveClass(/\bdup\b/); await expect(p.getByTestId('cap-+')).toHaveClass(/\bdup\b/); await expect(p.getByTestId('key-press-dups')).toHaveText('Also on +');
    await p.getByTestId('key-layer-*').selectOption('none'); await expect.poll(async () => (await settingsOf(h)).musicStarKeys['9'], LONG).toBe('none');
    await p.getByTestId('macro-f13').selectOption('high_up'); await expect.poll(async () => (await settingsOf(h)).musicMacroKeys.f13, LONG).toBe('high_up');
    await p.getByTestId('keys-restore').click(); await p.getByTestId('keys-restore-yes').click();
    await expect.poll(async () => (await settingsOf(h)).musicKeys['9'], LONG).toBe('high_up'); expect((await settingsOf(h)).musicMacroKeys.f13).toBe('none');
  } finally { await h.close(); }
});

test('a step size changes the labels and what a key does; Restore the default feel puts it back', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    const p = await open(h); await p.getByTestId('section-feel').click();
    await slide(p, 'steps-eqDb', 3); await expect(p.getByTestId('steps-eqDb-value')).toHaveText('3 dB');
    await expect.poll(async () => (await settingsOf(h)).steps.eqDb, LONG).toBe(3); await expect(guide.getByTestId('guide-key-9')).toContainText('Highs +3 dB');
    await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(3, 5);
    await p.getByTestId('feel-restore').click(); await expect.poll(async () => (await settingsOf(h)).steps.eqDb, LONG).toBe(1.92);
  } finally { await h.close(); }
});

test('a change the settings would not keep is ignored, and the page goes on showing what is stored', async () => { // Review Focus 2
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-feel').click(); await slide(p, 'steps-eqDb', 3); await expect.poll(async () => (await settingsOf(h)).steps.eqDb, LONG).toBe(3);
    await p.evaluate(() => (window as unknown as { minidj: { command(c: unknown): void } }).minidj.command({ cmd: 'patchSettings', patch: { steps: { eqDb: 60 } } }));
    await new Promise((r) => setTimeout(r, 2000)); expect((await settingsOf(h)).steps.eqDb).toBe(3); await expect(p.getByTestId('steps-eqDb-value')).toHaveText('3 dB');
  } finally { await h.close(); }
});

test('an output that is not connected shows as such while the music plays on, and choosing the default clears it', async () => { // Review Focus 5
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-sound').click();
    await h.main('__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: "No Such Speakers" } })');
    await expect(p.getByTestId('sound-output').locator('option:checked')).toHaveText('No Such Speakers (not connected)', LONG);
    await expect(p.getByTestId('sound-output-note')).toHaveText('Playing on the Windows default until it is back.');
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, LONG).toBe(true);
    await p.getByTestId('sound-output').selectOption(''); await expect.poll(async () => (await settingsOf(h)).outputDevice, LONG).toBeNull();
  } finally { await h.close(); }
});

test('the apps come from the helper, MiniDJ is never among them, and ticking an app sends it through MiniDJ', async () => {
  const f = fake([{ pid: 10, exe: 'Spotify.exe', active: true }, { pid: 11, exe: 'Game.exe', active: false }, { pid: 12, exe: 'MiniDJ.exe', active: true }]);
  const h = await launchApp({ env: f.env });
  try {
    const p = await open(h); await p.getByTestId('section-apps').click();
    await expect(p.getByTestId('app-Spotify.exe')).toBeChecked(LONG); await expect(p.getByTestId('app-Spotify.exe-note')).toHaveText('Playing');
    await expect(p.getByTestId('app-Game.exe')).not.toBeChecked(); await expect(p.getByTestId('app-Game.exe-note')).toHaveText('Quiet'); await expect(p.getByTestId('app-MiniDJ.exe')).toHaveCount(0);
    await p.getByTestId('app-Game.exe').check(); await expect.poll(async () => (await settingsOf(h)).routedApps, LONG).toEqual(['Spotify.exe', 'Game.exe']);
  } finally { await h.close(); }
});

test('About names VB-CABLE as donationware and opens only its address; the page can neither leave itself nor open a window', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await p.getByTestId('section-about').click();
    await expect(p.getByTestId('section-body')).toContainText('VB-CABLE is made by VB-Audio. It is donationware:');
    await p.getByTestId('about-vb-cable').click(); await expect.poll(() => h.main<string[]>('__minidj.opened ?? []'), LONG).toEqual(['https://www.vb-cable.com']);
    await p.evaluate(() => { window.open('https://example.com/'); location.href = 'https://example.com/'; }); await new Promise((r) => setTimeout(r, 2000));
    expect(p.url()).toBe('app://minidj/settings/index.html'); expect(await h.main<number>(`${WINS}.length`)).toBe(1);
  } finally { await h.close(); }
});

test('Start with Windows, the keypad switch and the HUD view are saved and followed at once', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    const p = await open(h); await p.getByTestId('section-general').click();
    await p.getByTestId('general-start').click(); await expect.poll(async () => (await settingsOf(h)).startWithWindows, LONG).toBe(true);
    await p.getByTestId('general-keypad').click(); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD OFF', LONG);
    await p.getByTestId('general-view').selectOption('compact'); await expect.poll(() => h.main<number[]>('BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/")).getSize()'), LONG).toEqual([240, 154]);
  } finally { await h.close(); }
});

test('the settings page never sends keys: a keypad key typed in it does not reach the music', async () => {
  const h = await launchApp();
  try {
    const p = await open(h); await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    await p.bringToFront(); await p.getByTestId('settings-root').click(); await p.keyboard.press('Numpad9'); await new Promise((r) => setTimeout(r, 2000));
    expect((await h.engineState())!.music.eqHighDb).toBe(0);
  } finally { await h.close(); }
});
```

`tests/app/cornerHud.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import type { Settings } from '../../src/shared/settings';
import { launchApp, type AppHandle } from '../support/launch';

const LONG = { timeout: 15000 };
const HUD = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/hud/"))';
const settingsOf = (h: AppHandle) => h.main<Settings>('__minidj.settings.get()');
const messages = (h: AppHandle) => h.main<{ message: string }[]>('__minidj.messages ?? []');
const dataDir = () => mkdtempSync(join(tmpdir(), 'minidj-data-'));
const logOf = (data: string) => readFileSync(join(data, 'minidj.log'), 'utf8');
const count = (text: string, part: string) => text.split(part).length - 1;
const cornerDir = (file: unknown) => { const d = mkdtempSync(join(tmpdir(), 'minidj-chud-')); writeFileSync(join(d, 'settings.json'), typeof file === 'string' ? file : JSON.stringify(file)); return d; };
const started = (h: AppHandle) => expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);

test("on first run the Corner HUD's keys and layout are copied and said once, and the next start copies nothing", async () => { // Review Focus 4
  const data = dataDir(); const corner = cornerDir({ key_actions: { '9': 'clutch', enter: 'filter_toggle' }, view_mode: 'small', opacity: 0.7, corner: 'bottom-left', music_g_actions: { F13: 'high_up' } });
  const env = { MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_DIR: corner, MINIDJ_TEST_DIALOGS: 'record' };
  let h = await launchApp({ env });
  try {
    await expect.poll(async () => (await messages(h)).map((m) => m.message), LONG).toEqual(['MiniDJ copied your settings from the Corner HUD.']);
    expect(await settingsOf(h)).toMatchObject({ macroKeys: true, hud: { view: 'compact', opacity: 0.7, corner: 'bottom-left' }, musicMacroKeys: { f13: 'high_up' }, musicKeys: { '9': 'clutch', '8': 'none', '/': 'reset_all' } });
    expect(await h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]); expect(existsSync(join(data, 'settings.json'))).toBe(true);
  } finally { await h.close(); }
  expect(count(logOf(data), " INFO Copied the Corner HUD's keys and layout\n")).toBe(1);
  h = await launchApp({ env });
  try { await started(h); await new Promise((r) => setTimeout(r, 2000)); expect(await messages(h)).toEqual([]); } finally { await h.close(); }
});

test('a Corner HUD file that cannot be read is ignored: no message, one log line', async () => { // Review Focus 4
  const data = dataDir(); const h = await launchApp({ env: { MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_DIR: cornerDir('{not json'), MINIDJ_TEST_DIALOGS: 'record' } });
  try { await started(h); await new Promise((r) => setTimeout(r, 2000)); expect(await messages(h)).toEqual([]); expect((await settingsOf(h)).hud.view).toBe('large'); } finally { await h.close(); }
  expect(count(logOf(data), "The Corner HUD's settings could not be read; nothing was copied")).toBe(1);
});

test('Copy from the Corner HUD… copies on request, after asking', async () => {
  const data = dataDir(); writeFileSync(join(data, 'settings.json'), JSON.stringify({ version: 2 })); // not a first run
  const h = await launchApp({ env: { MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_DIR: cornerDir({ view_mode: 'small', corner: 'bottom-left' }), MINIDJ_TEST_DIALOGS: 'record' } });
  try {
    await h.main('__minidj.bus.command({ cmd: "showSettings" })'); const p = await h.windowByPath('/settings/'); await p.getByTestId('section-general').click();
    await expect(p.getByTestId('general-corner-hud')).toHaveText('Copy from the Corner HUD…', LONG); expect(await messages(h)).toEqual([]);
    await p.getByTestId('general-corner-hud').click(); await p.getByTestId('general-corner-hud-confirm').click();
    await expect.poll(async () => (await settingsOf(h)).hud, LONG).toMatchObject({ view: 'compact', corner: 'bottom-left' });
    expect((await messages(h)).map((m) => m.message)).toEqual(['MiniDJ copied your settings from the Corner HUD.']);
  } finally { await h.close(); }
});

test('a running Corner HUD is told once ever', async () => {
  const state = join(mkdtempSync(join(tmpdir(), 'minidj-fh-')), 'state.json'); writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false, cornerHud: true }));
  const data = dataDir(); const env = { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_USER_DATA: data, MINIDJ_CORNER_HUD_CHECKS_MS: '500,2500', MINIDJ_TEST_DIALOGS: 'record' };
  let h = await launchApp({ env });
  try {
    await expect.poll(async () => (await messages(h)).map((m) => m.message), LONG).toEqual(['The Corner HUD is running.']);
    await new Promise((r) => setTimeout(r, 4500)); expect(await messages(h)).toHaveLength(1); expect((await settingsOf(h)).cornerHudWarned).toBe(true);
  } finally { await h.close(); }
  expect(count(logOf(data), 'The Corner HUD is running')).toBe(1);
  h = await launchApp({ env });
  try { await started(h); await new Promise((r) => setTimeout(r, 4500)); expect(await messages(h)).toEqual([]); } finally { await h.close(); }
  expect((JSON.parse(readFileSync(state, 'utf8')).calls as string[][]).filter((c) => c[0] === 'corner-hud')).toHaveLength(1); // asked once in all
});
```

- [ ] **Step 2: Run** `npm run build && xvfb-run -a npx playwright test tests/app/settings.spec.ts tests/app/cornerHud.spec.ts` — Expected: FAIL (no settings window opens; nothing is copied).
- [ ] **Step 3: Implement** the wiring.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app` — Expected: PASS. Look at `test-results/settings-keys.png`: the graphite page, the keypad picture, the inspector beside it, nothing overlapping.
- [ ] **Step 5: Commit** — `git add src/main/index.ts tests/app/settings.spec.ts tests/app/cornerHud.spec.ts && git commit -m "Open the settings window from the app, and copy the Corner HUD's settings on first run and on request"`

---

## Wave 7 (after streaming and loops/effects are merged)

These four tasks put this step's items beside what the two other steps added to the same places: the tray's and the HUD menu's Go Live group, the LIVE mark, the loops step's menu items, its compact-status parts and its Enter layer. Before starting, read the merged `src/main/tray.ts`, `src/main/windows/hudWindow.ts`, `src/renderer/hud/Hud.tsx`, `format.ts`, `src/keys/layers.ts`, `src/shared/settings.ts` and their tests. The other steps' labels and names below come from their designs; where the merged code differs, use the merged ones in code and tests, and record each difference in the amendments.

### Task 7.1: The tray

Design 6.8 ("Tray menu", "Tooltip"), R-r7. Ruling R-p3: the Go Live group sits second, between the HUD-and-Settings group and the recording group (neither design placed it in the tray).

**Files:**
- Modify: `src/main/tray.ts`
- Test: `tests/unit/main/tray.test.ts`

**Interfaces:**
- Consumes: `RecordState`, `recordTime` (2.3); the commands `showSettings`, `startRecording`, `stopRecording`, `showRecordings` (3.2); the streaming step's Go Live items and `AppState.live`.
- Produces:
  - `trayGroups(s: AppState, hudVisible: boolean): TrayMenuItem[][]` — in order: [`Hide HUD` / `Show HUD` (`toggleHud`), `Settings…` (`showSettings`)]; the streaming step's Go Live group as it made it; [`Start recording` (`startRecording`) or, while `s.record?.on`, `Stop recording` (`stopRecording`), then `Open the recordings folder` (`showRecordings`)]; [`Keypad keys` (checkbox, `toggleKeypadSwitch`), `Show keybinds` (`showGuide` true)]; [`Quit MiniDJ`].
  - `buildTrayMenu(s, hudVisible)` — the groups joined by `{ label: '', type: 'separator' }`. No label ever carries a running time.
  - `trayToolTip(s)` — `MiniDJ · <status>`, then the streaming step's ` · LIVE N` while live, then ` · REC <recordTime(seconds)>` while recording; under 128 characters.

- [ ] **Step 1: Write the failing tests.** In `tests/unit/main/tray.test.ts` (the `state` and `playing` fixtures as the streaming step left them; import `RecordState`), the test "the menu reflects the HUD and the keypad switch" is replaced by:

```ts
const rec = (on: boolean, seconds = 0): RecordState => ({ on, seconds, file: on ? 'MiniDJ 2026-12-01 21-05-09.wav' : null, reason: null });
const live3 = { status: 'live' as const, url: null, lanUrl: null, listeners: 3, problem: null };
test('the tray menu: the HUD and Settings, Go Live, recording, the keypad, then Quit, in groups', () => {
  const m = buildTrayMenu({ ...state(true), record: rec(false) }, true);
  expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Settings…', '', 'Go Live', 'Go Live panel…', '', 'Start recording', 'Open the recordings folder', '', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']);
  expect(['Settings…', 'Start recording', 'Open the recordings folder', 'Quit MiniDJ'].map((l) => m.find((i) => i.label === l)!.command)).toEqual([{ cmd: 'showSettings' }, { cmd: 'startRecording' }, { cmd: 'showRecordings' }, { cmd: 'quit' }]);
  const on = buildTrayMenu({ ...state(false), record: rec(true, 75) }, false);
  expect(on[0]!.label).toBe('Show HUD'); expect(on.find((i) => i.command?.cmd === 'stopRecording')!.label).toBe('Stop recording');
  expect(on.find((i) => i.label === 'Keypad keys')).toMatchObject({ type: 'checkbox', checked: false }); expect(on.some((i) => /\d:\d\d/.test(i.label))).toBe(false);
});
test('the tooltip adds the recording time while recording, after LIVE', () => {
  expect(trayToolTip({ ...playing(), record: rec(true, 75) })).toBe('MiniDJ · PLAYING · REC 1:15'); expect(trayToolTip({ ...playing(), record: rec(true, 3725) })).toBe('MiniDJ · PLAYING · REC 1:02:05');
  expect(trayToolTip({ ...playing(), record: rec(false) })).toBe('MiniDJ · PLAYING'); expect(trayToolTip({ ...playing(), live: live3, record: rec(true, 75) })).toBe('MiniDJ · PLAYING · LIVE 3 · REC 1:15');
  expect(trayToolTip({ ...playing(), engineStopped: true, live: { ...live3, listeners: 100 }, record: rec(true, 359999) }).length).toBeLessThan(128);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/tray.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the groups and the tooltip.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/tray.ts tests/unit/main/tray.test.ts && git commit -m "Give the tray Settings, recording and the recordings folder, in groups beside Go Live"`

---

### Task 7.2: The HUD's menu

Design 6.8 ("The HUD's menu"), R7.1, R-r7. Ruling R-p3: the recording item comes right after the Go Live group, both after the routing items and before `Show keybinds`.

**Files:**
- Modify: `src/main/windows/hudWindow.ts`
- Test: `tests/unit/main/hudMenu.test.ts`

**Interfaces:**
- Consumes: `RecordState` (2.3); `monitorLabels` (3.6); the commands of 3.2.
- Produces: `hudMenuTemplate(…, record?: RecordState)` — the recording state as a new last parameter (after any the streaming step added). The first item is `Settings…` (`showSettings`), then a separator, then the items of today; `Start recording` (`startRecording`) or, while `record?.on`, `Stop recording` (`stopRecording`) right after the Go Live group, followed by a separator before `Show keybinds`; the monitor labels come from `monitorLabels`. `popupMenu()` passes `this.bus.appState.record`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/main/hudMenu.test.ts`. The labels in "the menu has the items in order and reflects the settings" become:

```ts
    'Settings…', 'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right', 'Monitor', 'Opacity',
    'When a loop ends', 'Hold effects stay on after a double press', 'Go Live', 'Go Live panel…', 'Start recording', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
```

with `expect(items[1]!.type).toBe('separator');` added; in "every item sends a command through the bus", `click(find('Settings…'))` first and `click(find('Start recording'))` before `Show keybinds`, the expected list gaining `{ cmd: 'showSettings' }` first and `{ cmd: 'startRecording' }` before `{ cmd: 'showGuide', show: false }`. Add:

```ts
test('while recording the item says Stop recording, and it comes after the routing items and Go Live', () => {
  const sent: AppCommand[] = []; const rec = { on: true, seconds: 12, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null };
  const items = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c), { state: routing(), windows: true }, rec);
  const l = labels(items); expect(l).not.toContain('Start recording');
  expect(l.indexOf('Stop recording')).toBeGreaterThan(l.indexOf('Send apps through MiniDJ')); expect(l.indexOf('Stop recording')).toBeGreaterThan(l.indexOf('Go Live'));
  expect(l.indexOf('Stop recording')).toBe(l.indexOf('Show keybinds') - 1);
  (items.find((i) => i.label === 'Stop recording')!.click as () => void)(); expect(sent).toEqual([{ cmd: 'stopRecording' }]);
});
```

(If the streaming step added a parameter before `record`, pass what its own tests pass there.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/main/hudMenu.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the items and pass the recording state from `popupMenu`.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/main/windows/hudWindow.ts tests/unit/main/hudMenu.test.ts && git commit -m "Put Settings first in the HUD's menu, and recording before the key guide"`

---

### Task 7.3: The REC mark and the compact status

Design 6.8 ("The HUD"), R7.3, R-r7. Ruling R-p4: the footer's right-hand hint `DRAG  •  RIGHT-CLICK SETTINGS` shows only while no mark is lit (REC off and Go Live off): `LIVE 100` with `● REC 1:02:05` needs the room (measured from the HUD's sizes: about 195 px from x 19 against the hint's start near x 155).

**Files:**
- Modify: `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `src/renderer/hud/hud.css`
- Test: `tests/unit/renderer/format.test.ts`, `tests/app/hud.spec.ts`

**Interfaces:**
- Consumes: `RecordState`, `recordTime` (2.3); the streaming step's LIVE mark; the loops step's compact status parts.
- Produces (`format.ts`): `recMark(r: RecordState | undefined): { text: string; on: boolean }` — `○ REC` (not recording, or no state yet), `● REC <recordTime(seconds)>` while recording; `withRec(line: string, status: StatusText, r: RecordState | undefined): string` — `line + ' · REC ' + recordTime(seconds)` while recording, `line` otherwise and whenever `status` is `ENGINE_STOPPED_TEXT`.
- Produces (`Hud.tsx`): in the large view the footer's left holds `<div className="el marks" data-testid="footer-marks">` (left 19, centred on y 284): the streaming step's LIVE mark, moved into it as that step draws it, then the REC mark `<button type="button" className="mark rec" data-testid="rec-mark">` (`mark rec on` while recording) with `recMark`'s text; its pointer-down does not start a drag and its click sends `{ cmd: 'toggleRecording' }`. The input's name is no longer drawn. The hint (`data-testid="footer-hint"`) is drawn only while no mark is lit. In the compact view the status line reads `withRec(<the loops step's line>, status, s.record)`, cut with an ellipsis before the LIVE mark when it shows.
- Produces (`hud.css`): `.hud .marks` a row with a 10 px gap, placed by its vertical centre; `.hud .mark` 11 px, weight 600, `0.08em` letter spacing, `--legend`, no border or background, a pointer cursor; `.hud .mark.rec.on` `--hot`.

- [ ] **Step 1: Write the failing tests** — in `tests/unit/renderer/format.test.ts` (import `recMark, withRec, ENGINE_STOPPED_TEXT`):

```ts
test('the REC mark, and the compact status while recording', () => {
  const rec = (on: boolean, seconds: number) => ({ on, seconds, file: 'MiniDJ 2026-12-01 21-05-09.wav', reason: null });
  expect(recMark(undefined)).toEqual({ text: '○ REC', on: false }); expect(recMark(rec(false, 12))).toEqual({ text: '○ REC', on: false });
  expect(recMark(rec(true, 75))).toEqual({ text: '● REC 1:15', on: true }); expect(recMark(rec(true, 3725)).text).toBe('● REC 1:02:05');
  expect(withRec('PLAYING', 'PLAYING', rec(true, 75))).toBe('PLAYING · REC 1:15'); expect(withRec('PLAYING', 'PLAYING', undefined)).toBe('PLAYING');
  expect(withRec(ENGINE_STOPPED_TEXT, ENGINE_STOPPED_TEXT, rec(true, 5))).toBe(ENGINE_STOPPED_TEXT);
});
```

In `tests/app/hud.spec.ts` (the file's `wav`, `HUD`, `ENGINE` helpers; `mkdtempSync`, `tmpdir`, `join` are imported):

```ts
test('the REC mark: grey at rest, vermilion with the time while recording, a click toggles it, and the input name is gone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-music-')); const h = await launchApp({ fakeCapture: wav, env: { MINIDJ_MUSIC_DIR: dir } }); const hud = await h.windowByPath('/hud/');
  try {
    const mark = hud.getByTestId('rec-mark'); const colour = () => mark.evaluate((el) => getComputedStyle(el).color);
    await expect(hud.getByTestId('status-text')).toHaveText('PLAYING', { timeout: 10000 });
    await expect(mark).toHaveText('○ REC'); expect(await colour()).toBe('rgb(163, 154, 139)'); await expect(hud.getByTestId('footer-marks')).not.toContainText('Fake');
    await mark.click(); await expect(mark).toHaveText(/^● REC 0:0\d$/, { timeout: 10000 }); expect(await colour()).toBe('rgb(255, 90, 31)');
    await expect(hud.getByTestId('footer-hint')).toHaveCount(0); await hud.screenshot({ path: 'test-results/hud-rec.png' });
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect(hud.getByTestId('status-text')).toHaveText(/^PLAYING · REC 0:\d\d$/, { timeout: 10000 });
    await hud.screenshot({ path: 'test-results/hud-rec-compact.png' }); await h.main('__minidj.bus.command({ cmd: "toggleHudView" })');
    await hud.getByTestId('rec-mark').click(); await expect(hud.getByTestId('rec-mark')).toHaveText('○ REC', { timeout: 10000 }); await expect(hud.getByTestId('footer-hint')).toBeVisible();
  } finally { await h.close(); }
});

test('every mark fits the large footer, and the hint gives way while one is lit', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState()) !== null, { timeout: 15000 }).toBe(true);
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const show = (part: object) => h.main(`(() => { const s = { ...__minidj.bus.appState, ...${JSON.stringify(part)} }; ${HUD}.webContents.send("ui:state", s); })()`);
    const box = async (id: string) => (await hud.getByTestId(id).boundingBox())!;
    await show({ record: { on: false, seconds: 0, file: null, reason: null } }); await expect(hud.getByTestId('footer-hint')).toBeVisible();
    expect((await box('footer-marks')).x + (await box('footer-marks')).width).toBeLessThan((await box('footer-hint')).x);
    await show({ record: { on: true, seconds: 3725, file: 'x.wav', reason: null }, live: { status: 'live', url: null, lanUrl: null, listeners: 100, problem: null } });
    await expect(hud.getByTestId('footer-hint')).toHaveCount(0); await expect(hud.getByTestId('rec-mark')).toHaveText('● REC 1:02:05');
    const m = await box('footer-marks'); expect(m.x + m.width).toBeLessThanOrEqual(345);
    const over = await hud.getByTestId('footer-marks').evaluate((el) => el.scrollWidth > el.clientWidth + 1); expect(over).toBe(false);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/format.test.ts` and `npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the format functions, the marks, the hint rule, the compact line and the styles.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts` — Expected: PASS, the existing layout tests included. Look at `test-results/hud-rec.png` and `hud-rec-compact.png`.
- [ ] **Step 5: Commit** — `git add src/renderer/hud/Hud.tsx src/renderer/hud/format.ts src/renderer/hud/hud.css tests/unit/renderer/format.test.ts tests/app/hud.spec.ts && git commit -m "Show REC on the HUD: a mark that toggles recording, and the time on the compact status line"`

---

### Task 7.4: The other steps' sections, and their layer and fields in the editor and the import

Design Appendix A, 6.12, R-r24. Rulings: R-p1 — this plan builds the two sections Appendix A describes, and the `cloudflared` credit, because those steps were built before the settings window existed; R-p16 — the quality choice offers 128, 192, 256 and 320 kbps, the merged streaming step's range (Appendix A's 510 comes from the earlier streaming plan, which used another codec); R-p17 — each control sends exactly what the other step's own control for it sends (the HUD menu's loop items, the Go Live panel's `setStream`), so a change made here reaches a running stream or loop deck the same way.

**Files:**
- Create: `src/renderer/settings/sections/loops.tsx`, `src/renderer/settings/sections/streaming.tsx`
- Modify: `src/renderer/settings/sections.ts`, `src/renderer/settings/sections/about.tsx`
- Test: `tests/unit/renderer/settingsSections.test.ts`, `tests/unit/renderer/keyEditor.test.ts`, `tests/unit/main/cornerHud.test.ts`, `tests/app/settings.spec.ts`

**Interfaces:**
- Consumes: `Settings.loopEnd`, `holdLatch`, `musicEnterKeys` (loops step); `Settings.stream` and the `setStream` command (streaming step); `Toggle`, `Choice`, `Slider` (4.1).
- Produces:
  - `loopsSection = { id: 'loops', title: 'Loops and effects', Component }`: the choice [`loops-end`] `When a loop ends` (`rejoin` `Rejoin Spotify`, `continue` `Carry on from the loop`) and the toggle [`loops-latch`] `Hold effects stay on after a double press`.
  - `streamingSection = { id: 'streaming', title: 'Go Live', Component }`: the text box [`stream-dj`] `DJ name` (sent on losing focus, trimmed and with control characters removed, only when 1 to 40 characters remain), the choice [`stream-kbps`] `Quality` (`128` … `320`, labelled `128 kbps` …), the slider [`stream-cap`] `Listener limit` 1…100 step 1 shown as `N listeners`, the toggle [`stream-lan`] `Share on the local network too`; each sends `{ cmd: 'setStream', stream: { <field>: <value> } }`.
  - `SECTIONS` places `loops` then `streaming` between `recording` and `general`.
  - About adds [`about-cloudflared`] `The Go Live link uses cloudflared by Cloudflare, under the Apache License 2.0.`

- [ ] **Step 1: Write the failing tests.** In `tests/unit/renderer/settingsSections.test.ts` the first test's section list becomes `keys, feel, sound, apps, recording, loops, streaming, general, about` (titles `… 'Recording', 'Loops and effects', 'Go Live', 'General' …`). Add:

```ts
test('Loops and effects, as set', () => {
  const html = render('loops', { settings: sanitizeSettings({ loopEnd: 'continue', holdLatch: true }) });
  expect(options(html, 'loops-end')).toEqual([['rejoin', 'Rejoin Spotify'], ['continue', 'Carry on from the loop']]); expect(selected(html, 'loops-end')).toBe('continue');
  expect(tag(html, 'loops-latch')).toContain('aria-checked="true"');
});
test('Go Live, as set', () => {
  const html = render('streaming', { settings: sanitizeSettings({ stream: { kbps: 320, cap: 10, lan: true, dj: 'Night' } }) });
  expect(tag(html, 'stream-dj')).toContain('value="Night"'); expect(options(html, 'stream-kbps')).toEqual([['128', '128 kbps'], ['192', '192 kbps'], ['256', '256 kbps'], ['320', '320 kbps']]);
  expect(selected(html, 'stream-kbps')).toBe('320'); expect(text(html, 'stream-cap-value')).toBe('10 listeners'); expect(tag(html, 'stream-lan')).toContain('aria-checked="true"');
});
test('About names cloudflared and its licence', () => { expect(text(render('about'), 'about-cloudflared')).toBe('The Go Live link uses cloudflared by Cloudflare, under the Apache License 2.0.'); });
test("Keys: Enter's cap shows its hold line now that its layer is a settings field", () => {
  const html = markup(KeyPicture, { settings: sanitizeSettings(null), selected: '9', onSelect: () => {} });
  expect(text(html, 'caphold-enter')).toBe('Hold: Enter line'); expect(tag(html, 'capline-9-enter')).not.toBe('');
});
```

In `tests/unit/renderer/keyEditor.test.ts`:

```ts
test('with the loops step merged, the Enter layer is shown first: its field is musicEnterKeys', () => {
  const s = sanitizeSettings(null);
  expect(editorLayers(s).map((l) => [l.layer.key, l.field])).toEqual([['enter', 'musicEnterKeys'], ['*', 'musicStarKeys']]);
  expect(slotsOf(s, '9').map(slotName)).toEqual(['9', 'Enter + 9', '* + 9']);
});
```

In `tests/unit/main/cornerHud.test.ts`:

```ts
test("the import leaves the other steps' settings as they are", () => {
  const base = sanitizeSettings({ loopEnd: 'continue', holdLatch: true, stream: { kbps: 320, cap: 10, lan: true, dj: 'Night' } }); const s = importCornerHud(full, base).settings;
  expect(s.musicEnterKeys).toEqual(base.musicEnterKeys); expect([s.loopEnd, s.holdLatch, s.stream]).toEqual([base.loopEnd, base.holdLatch, base.stream]);
});
```

In `tests/app/settings.spec.ts`, the first test's section list gains `'Loops and effects', 'Go Live'` between `'Recording'` and `'General'`; add:

```ts
test("the other steps' sections change their settings as their own controls do", async () => {
  const h = await launchApp();
  try {
    const p = await open(h);
    await p.getByTestId('section-loops').click(); await p.getByTestId('loops-end').selectOption('continue'); await expect.poll(async () => (await settingsOf(h)).loopEnd, LONG).toBe('continue');
    await p.getByTestId('section-streaming').click(); await p.getByTestId('stream-kbps').selectOption('320'); await expect.poll(async () => (await settingsOf(h)).stream.kbps, LONG).toBe(320);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer tests/unit/main/cornerHud.test.ts` — Expected: FAIL (no sections; the guard and import tests pass already, which shows the run-time layers and the untouched fields work).
- [ ] **Step 3: Implement** the two sections, their lines in `SECTIONS` and the credit.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/settings.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/renderer/settings/sections/loops.tsx src/renderer/settings/sections/streaming.tsx src/renderer/settings/sections.ts src/renderer/settings/sections/about.tsx tests/unit/renderer/settingsSections.test.ts tests/unit/renderer/keyEditor.test.ts tests/unit/main/cornerHud.test.ts tests/app/settings.spec.ts && git commit -m "Add the Loops and Go Live sections to the settings window, and the cloudflared credit"`

---

## Wave 8

### Task 8.1: Letter chords in the helper

Design 6.11, R7.5, R-r23. Ruling R-p8: Ctrl+Alt+F12 and the letter chords are taken only while the keypad switch is on, like everything else the hook takes.

**Files:**
- Modify: `native/helper/src/decider.rs`, `native/helper/src/win/hook.rs`, `native/helper/src/cli.rs`, `native/helper/src/win/sendkeys.rs`, `tests/windows/proofs.mjs`

**Interfaces:**
- Produces (`decider.rs`):
  - `MOD_LETTER: u8 = 64`; `Config` gains `letters: bool` (wire `"letters"`, optional, `false` when missing).
  - `pub fn letter_key(vk: u32) -> Option<KeyId>` — Q 9, A 8, W 6, S 5, E 3, D 2, R `.`, F 0, T Enter, X 4, Z 1, C 7, V `+`, B `-`, G `*`, H `/` (virtual keys 0x41–0x5A).
  - `#[derive(Debug, PartialEq, Eq)] pub struct LetterDecision { pub swallow: bool, pub emit: Option<KeyOut>, pub armed: Option<bool> }`; `pub fn letters_on(&self) -> bool` (`letters && switch_on`).
  - `pub fn letter(&mut self, vk: u32, down: bool, mods: u8) -> LetterDecision` — F12 (0x7B) pressed with exactly Ctrl+Alt while `letters_on`: armed flips, swallowed, `armed: Some(new)`, and its release is swallowed. A mapped letter pressed with exactly Ctrl+Alt while armed and `letters_on`: swallowed, emits `{ key, mods: MOD_LETTER, down: true }` (a repeat is swallowed and emits nothing); its release, whatever the modifiers then, is swallowed and emits `{ key, mods: MOD_LETTER, down: false }`. Anything else passes (`{ swallow: false, emit: None, armed: None }`). Num Lock plays no part.
  - `set_config` returns `Option<bool>`: `Some(false)` when the change ends the preset (letters or the switch off) while armed; held chords still pair their releases. `release_all` also releases the held chords (with `MOD_LETTER`); being armed is kept. A new helper starts disarmed.
- Produces (`hook.rs`): for a key `identify` does not know, while `letters_on()`, a mapped letter or F12 is read with its modifiers and decided by `letter`; its key line is printed, and `{"lettersArmed":true}` / `{"lettersArmed":false}` when `armed` is `Some`; `configure` prints `{"lettersArmed":false}` when `set_config` returns `Some(false)`.
- Produces (`cli.rs`): `KeyStep::{Press, Down, Up}` gain `alt: bool`; tokens are `[ctrl+][alt+]<key>[:down|:up]`; `SendKey::Letter(char)` covers `a`…`z` (vk `0x41 + n`, set-1 scan codes a 0x1E, b 0x30, c 0x2E, d 0x20, e 0x12, f 0x21, g 0x22, h 0x23, i 0x17, j 0x24, k 0x25, l 0x26, m 0x32, n 0x31, o 0x18, p 0x19, q 0x10, r 0x13, s 0x1F, t 0x14, u 0x16, v 0x2F, w 0x11, x 0x2D, y 0x15, z 0x2C); `f12` (vk 0x7B, scan 0x58) joins F13 to F24. The existing tests' `KeyStep` values gain `alt: false`, and `decider.rs`'s test helper `cfg` builds its `Config` with `letters: false`; `"b"` leaves the bad-token list of `sendkeys_halves_and_bad_tokens` and `"f12"` the bad list of `sent_macro_keys_are_what_the_hook_identifies`.
- Produces (`sendkeys.rs`): with `alt`, Alt (vk 0x12, scan 0x38) goes down after Ctrl and up before it, around the key's halves, and is released even when the key fails.
- Produces (`proofs.mjs`): `keySession(ctx, numLockOn, entries, extra = {})` sends `{ switchOn: true, entries, ...extra }`; `KEY_EVENTS` gains `q: (e) => e.vk === 0x51`, `g: (e) => e.vk === 0x47`, `f12: (e) => e.vk === 0x7b`; P23 after P22.

- [ ] **Step 1: Write the failing Rust tests** in `decider.rs`'s test module:

```rust
  const QV: u32 = 0x51; const GV: u32 = 0x47; const F12: u32 = 0x7B; const CA: u8 = MOD_CTRL | MOD_ALT;
  const NONE: LetterDecision = LetterDecision { swallow: false, emit: None, armed: None };
  fn lcfg(letters: bool) -> Config { let mut c = cfg(&[("kp:9", 0, true)]); c.letters = letters; c }
  fn armed(num_lock_on: bool) -> Decider { let mut d = Decider::new(num_lock_on); d.set_config(lcfg(true)); d.letter(F12, true, CA); d.letter(F12, false, CA); d }
  #[test] fn ctrl_alt_f12_arms_and_disarms_the_letters_only_with_the_preset_on() {
    let mut d = Decider::new(false); d.set_config(lcfg(false)); assert_eq!(d.letter(F12, true, CA), NONE); d.letter(F12, false, CA);
    d.set_config(lcfg(true));
    assert_eq!(d.letter(F12, true, CA), LetterDecision { swallow: true, emit: None, armed: Some(true) }); assert!(d.letter(F12, false, 0).swallow);
    assert_eq!(d.letter(F12, true, MOD_CTRL), NONE); d.letter(F12, false, 0);
    assert_eq!(d.letter(F12, true, CA).armed, Some(false));
  }
  #[test] fn armed_letters_act_as_keypad_keys_with_their_own_mark_whatever_num_lock_says() {
    let mut d = armed(true);
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: out(KeyId::Kp(9), MOD_LETTER, true), armed: None });
    assert_eq!(d.letter(QV, true, CA), LetterDecision { swallow: true, emit: None, armed: None }); // a repeat
    assert_eq!(d.letter(QV, false, 0), LetterDecision { swallow: true, emit: out(KeyId::Kp(9), MOD_LETTER, false), armed: None }); // Ctrl and Alt came up first
    assert_eq!(d.letter(GV, true, CA).emit, out(KeyId::KpMul, MOD_LETTER, true)); d.letter(GV, false, CA);
    assert_eq!(d.letter(QV, true, MOD_CTRL), NONE); d.letter(QV, false, 0);
    assert_eq!(d.letter(0x4A, true, CA), NONE); // J is not one of them
  }
  #[test] fn unarmed_letters_pass_and_the_preset_ends_with_the_switch_while_held_chords_still_end() {
    let mut d = Decider::new(false); d.set_config(lcfg(true)); assert_eq!(d.letter(QV, true, CA), NONE); d.letter(QV, false, CA);
    let mut d = armed(false); d.letter(QV, true, CA);
    let mut off = lcfg(true); off.switch_on = false; assert_eq!(d.set_config(off), Some(false));
    assert_eq!(d.letter(QV, false, 0).emit, out(KeyId::Kp(9), MOD_LETTER, false)); assert_eq!(d.letter(GV, true, CA), NONE);
  }
  #[test] fn release_all_ends_held_letter_chords_and_keeps_them_armed() {
    let mut d = armed(false); d.letter(QV, true, CA);
    assert_eq!(d.release_all(), vec![KeyOut { key: KeyId::Kp(9), mods: MOD_LETTER, down: false }]); assert_eq!(d.letter(QV, false, 0), NONE);
    assert!(d.letter(QV, true, CA).swallow);
  }
  #[test] fn the_letters_of_the_preset() {
    let want = [(0x51, KeyId::Kp(9)), (0x41, KeyId::Kp(8)), (0x57, KeyId::Kp(6)), (0x53, KeyId::Kp(5)), (0x45, KeyId::Kp(3)), (0x44, KeyId::Kp(2)), (0x52, KeyId::KpDot), (0x46, KeyId::Kp(0)),
      (0x54, KeyId::KpEnter), (0x58, KeyId::Kp(4)), (0x5A, KeyId::Kp(1)), (0x43, KeyId::Kp(7)), (0x56, KeyId::KpAdd), (0x42, KeyId::KpSub), (0x47, KeyId::KpMul), (0x48, KeyId::KpDiv)];
    for (vk, k) in want { assert_eq!(letter_key(vk), Some(k), "{vk:#x}"); } assert_eq!(letter_key(0x4A), None); assert_eq!(letter_key(0x7B), None);
    assert!(parse_config(r#"{"switchOn":true,"entries":[],"letters":true}"#).unwrap().letters); assert!(!parse_config(r#"{"switchOn":true,"entries":[]}"#).unwrap().letters);
  }
```

and in `cli.rs`'s test module:

```rust
  #[test] fn parses_letter_chords_and_f12() {
    assert_eq!(parse_sendkeys(&["ctrl+alt+q", "ctrl+alt+f12", "ctrl+alt+g:down", "q:up"]), Ok(vec![
      KeyStep::Press { key: SendKey::Letter('q'), ctrl: true, alt: true }, KeyStep::Press { key: SendKey::F(12), ctrl: true, alt: true },
      KeyStep::Down { key: SendKey::Letter('g'), ctrl: true, alt: true }, KeyStep::Up { key: SendKey::Letter('q'), ctrl: false, alt: false }]));
    assert_eq!(SendKey::Letter('q').codes(false), KeyCodes { vk: 0x51, scan: 0x10, extended: false }); assert_eq!(SendKey::F(12).codes(false), KeyCodes { vk: 0x7B, scan: 0x58, extended: false });
    for bad in ["alt+ctrl+q", "ctrl+alt+", "ctrl+alt+kp"] { assert!(parse_sendkeys(&[bad]).is_err(), "{bad}"); }
  }
```

- [ ] **Step 2: Run** `cd native/helper && cargo test` — Expected: compile errors (`MOD_LETTER`, `letter`, `alt` missing).
- [ ] **Step 3: Implement** the decider, the hook's lines, the test sender, and update the existing tests as the Interfaces block says.
- [ ] **Step 4: Run** `cd native/helper && cargo test && cargo check --target x86_64-pc-windows-msvc` — Expected: all pass.
- [ ] **Step 5: Add P23** to `PROOFS` in `tests/windows/proofs.mjs`:

```js
  {
    id: 'P23',
    name: 'letter chords act as keypad keys once Ctrl+Alt+F12 arms them, and only then',
    required: true,
    limitS: 60,
    async run(ctx) {
      const s = await keySession(ctx, true, [{ k: 'kp:9', m: 0, nl: true }], { letters: true });
      const before = await sendKeys(ctx, s, ['ctrl+alt+q']);
      const arm = await sendKeys(ctx, s, ['ctrl+alt+f12']);
      const chords = await sendKeys(ctx, s, ['ctrl+alt+q', 'ctrl+alt+g:down', 'ctrl+alt+q', 'ctrl+alt+g:up', 'ctrl+alt+q:down', 'q:up']);
      const want = [{ k: 'kp:9', m: 64, d: true }, { k: 'kp:9', m: 64, d: false }, { k: 'kp:*', m: 64, d: true }, { k: 'kp:9', m: 64, d: true }, { k: 'kp:9', m: 64, d: false }, { k: 'kp:*', m: 64, d: false }, { k: 'kp:9', m: 64, d: true }, { k: 'kp:9', m: 64, d: false }];
      const ok = before.code === 0 && keyLines(before.keys).length === 0 && sawKey(before.witness, 'q') && arm.keys.some((l) => l.lettersArmed === true) && !sawKey(arm.witness, 'f12')
        && sameKeys(chords.keys, want) && !sawKey(chords.witness, 'q') && !sawKey(chords.witness, 'g');
      return { pass: ok, detail: `unarmed: ${keysText(before.keys)}, witness ${witnessText(before.witness)}; arming printed ${JSON.stringify(arm.keys)}; armed: ${keysText(chords.keys)}, witness ${witnessText(chords.witness)}` };
    },
  },
```

- [ ] **Step 6: Run** `node --check tests/windows/proofs.mjs` — Expected: no output.
- [ ] **Step 7: Commit** — `git add native/helper/src/decider.rs native/helper/src/win/hook.rs native/helper/src/cli.rs native/helper/src/win/sendkeys.rs tests/windows/proofs.mjs && git commit -m "Arm letter chords with Ctrl+Alt+F12 for keyboards without a numpad, and prove them on the runner"`

---

### Task 8.2: The letter keys in the app

Design 6.11, 6.4 ("Keyboard without a numpad"), R7.5, R-r23.

**Files:**
- Modify: `src/keys/keyIds.ts`, `src/main/keys/keyService.ts`, `src/main/keys/helperKeySource.ts`, `src/main/keys/focusedKeySource.ts`, `src/main/bus.ts`, `src/shared/state.ts`, `src/renderer/hud/format.ts`, `src/renderer/settings/keyEditor.ts`, `src/renderer/settings/sections/keys.tsx`, `tests/support/fake-helper.mjs`
- Test: `tests/unit/main/keyService.test.ts`, `tests/unit/main/helperKeySource.test.ts`, `tests/unit/main/bus.test.ts`, `tests/unit/renderer/format.test.ts`, `tests/unit/renderer/keyEditor.test.ts`, `tests/unit/renderer/settingsSections.test.ts`
- Create: `tests/app/letterKeys.spec.ts`

**Interfaces:**
- Produces: `MOD_LETTER = 64` (`keyIds.ts`). `KeySource.setTable(entries, switchOn, letters: boolean)` and `KeySource.onLettersArmed(cb: (armed: boolean) => void): void` (the windows' source never calls it). `HelperKeySource` adds `"letters":true` to the configuration line only while it is on; reads `{"lettersArmed": boolean}` lines and passes them on; a helper that ends while armed says `false` (after saying it is unavailable). `KeyService` passes `letterKeys`, keeps the armed state, publishes it with `bus.setKeypad({ numLockOff, available, lettersArmed })`, and accepts a press that carries `MOD_LETTER` whatever Num Lock says (the switch on and the source available are still needed). `KeypadSource` gains `lettersArmed?: boolean`; `AppState.keypad` gains `lettersArmed?: true`, there only while armed. `BadgeText` gains `LETTER KEYS ARMED` (after `KEYPAD OFF`, before `NUM LOCK ON`), coloured `var(--ivory)`. `LETTER_OF: Readonly<Record<KeypadKey, string>>` in `keyEditor.ts` (the R7.5 letters). In the key editor, the toggle [`letter-switch`] `Keyboard without a numpad` patches `letterKeys`, with the note `Ctrl+Alt+F12 switches the letter keys on and off. While they are on, Ctrl+Alt with the letter on a key acts as that key. They start switched off each time MiniDJ starts.`; while `letterKeys` is on each cap shows `<span class="cap-letter" data-testid="capletter-<key>">` with its letter. The fake helper keeps `letters: true` in the configuration it records when the line has it.

- [ ] **Step 1: Write the failing tests.** In `tests/unit/main/helperKeySource.test.ts`:

```ts
test('the letter preset goes to the helper only while it is on, and the armed state comes back', () => {
  const r = rig(); const s = new HelperKeySource(r.spawn, { setTimer: r.setTimer }); const armed: boolean[] = []; s.onLettersArmed((a) => armed.push(a)); s.start();
  s.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true, false); expect(JSON.parse(r.kids[0]!.written[0]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }] });
  s.setTable([{ key: 'kp:8', mods: 0, numLockOff: true }], true, true); expect(JSON.parse(r.kids[0]!.written[1]!)).toEqual({ switchOn: true, entries: [{ k: 'kp:8', m: 0, nl: true }], letters: true });
  r.kids[0]!.line('{"ready":true,"numLockOff":true}'); r.kids[0]!.line('{"lettersArmed":true}'); r.kids[0]!.exit(1); expect(armed).toEqual([true, false]);
});
```

In `tests/unit/main/keyService.test.ts` (import `MOD_LETTER`): its `FakeSource` keeps the third argument, `setTable(t: KeyTableEntry[], on: boolean, letters = false) { this.tables.push([t, on, letters]); }` (`tables` typed `[KeyTableEntry[], boolean, boolean][]`), and gains `lettersCbs: ((armed: boolean) => void)[] = []`, `onLettersArmed(cb: (armed: boolean) => void) { this.lettersCbs.push(cb); }` and `lettersArmed(a: boolean) { for (const cb of this.lettersCbs) cb(a); }`. Add:

```ts
test('the letter preset goes to the source, armed letters are published, and their keys count whatever Num Lock says', () => {
  const { src, svc, bus, settings, actions } = setup(); settings.update((s) => { s.letterKeys = true; }); svc.start();
  expect(src.tables.at(-1)![2]).toBe(true);
  src.numLock(false); src.key('kp:9', true, 0); expect(actions).toEqual([]); // Num Lock on: a plain keypad key is not taken
  src.lettersArmed(true); expect(bus.appState.keypad.lettersArmed).toBe(true);
  src.key('kp:9', true, 10, MOD_LETTER); expect(actions).toEqual([{ id: 'high_up', phase: 'down' }]); src.key('kp:9', false, 20); expect(actions.at(-1)).toEqual({ id: 'high_up', phase: 'up' });
  src.lettersArmed(false); expect('lettersArmed' in bus.appState.keypad).toBe(false);
});
```

In `tests/unit/main/bus.test.ts`:

```ts
test('the letter keys being armed shows in the keypad state, and only while they are', () => {
  const bus = new Bus(testStore()); bus.setKeypad({ numLockOff: false, available: true, lettersArmed: true }); expect(bus.appState.keypad).toMatchObject({ lettersArmed: true, numLockOff: false });
  bus.setKeypad({ numLockOff: false, available: true, lettersArmed: false }); expect('lettersArmed' in bus.appState.keypad).toBe(false);
});
```

In `tests/unit/renderer/format.test.ts`: in the badge test, `BADGE_COLOUR` gains `'LETTER KEYS ARMED': 'var(--ivory)'`, and add:

```ts
test('the badge says when the letter keys are armed, before Num Lock', () => {
  const k = { switchOn: true, numLockOff: false, armed: false, available: true };
  expect(badgeText({ ...k, lettersArmed: true })).toBe('LETTER KEYS ARMED'); expect(badgeText(k)).toBe('NUM LOCK ON');
  expect(badgeText({ ...k, switchOn: false, lettersArmed: true })).toBe('KEYPAD OFF'); expect(badgeText({ ...k, available: false, lettersArmed: true })).toBe('KEYS UNAVAILABLE');
});
```

In `tests/unit/renderer/keyEditor.test.ts`:

```ts
test('the letters of the preset for keyboards without a numpad', () => {
  expect(LETTER_OF).toEqual({ '9': 'Q', '8': 'A', '6': 'W', '5': 'S', '3': 'E', '2': 'D', '.': 'R', '0': 'F', enter: 'T', '4': 'X', '1': 'Z', '7': 'C', '+': 'V', '-': 'B', '*': 'G', '/': 'H' });
});
```

In `tests/unit/renderer/settingsSections.test.ts`:

```ts
test('Keys: the letter preset, and each cap with its letter while it is on', () => {
  expect(tag(render('keys'), 'letter-switch')).toContain('aria-checked="false"'); expect(tag(render('keys'), 'capletter-9')).toBe('');
  const html = render('keys', { settings: sanitizeSettings({ letterKeys: true }) });
  expect(tag(html, 'letter-switch')).toContain('aria-checked="true"'); expect(text(html, 'capletter-9')).toBe('Q'); expect(text(html, 'capletter-enter')).toBe('T');
  expect(html).toContain('Ctrl+Alt+F12 switches the letter keys on and off.');
});
```

`tests/app/letterKeys.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path';
import { launchApp } from '../support/launch';

const LONG = { timeout: 15000 };
test('the letter preset: the hook is asked for it, the badge says when the letters are armed, and their keys act whatever Num Lock says', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'minidj-fh-')); const state = join(dir, 'state.json'), feed = join(dir, 'keys.txt');
  writeFileSync(state, JSON.stringify({ cable: 'off', sessions: [], calls: [], defaultIsCable: false })); writeFileSync(feed, '');
  const send = (...lines: string[]) => appendFileSync(feed, lines.map((l) => `${l}\n`).join(''));
  const data = mkdtempSync(join(tmpdir(), 'minidj-data-')); writeFileSync(join(data, 'settings.json'), JSON.stringify({ version: 2, letterKeys: true }));
  const h = await launchApp({ env: { MINIDJ_HELPER: resolve('tests/support/fake-helper.mjs'), MINIDJ_FAKE_HELPER_STATE: state, MINIDJ_FAKE_KEYS: feed, MINIDJ_FORCE_HELPER_KEYS: '1', MINIDJ_USER_DATA: data } });
  const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(() => JSON.parse(readFileSync(state, 'utf8')).keyConfigs?.at(-1)?.letters, LONG).toBe(true);
    await expect.poll(async () => (await h.engineState()) !== null, LONG).toBe(true);
    send('{"numLockOff":false}'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON', LONG);
    send('{"lettersArmed":true}'); await expect(hud.getByTestId('armed-badge')).toHaveText('LETTER KEYS ARMED', LONG);
    send('{"k":"kp:9","m":64,"d":true}', '{"k":"kp:9","m":64,"d":false}'); await expect.poll(async () => (await h.engineState())!.music.eqHighDb, LONG).toBeCloseTo(1.92, 5);
    send('{"lettersArmed":false}'); await expect(hud.getByTestId('armed-badge')).toHaveText('NUM LOCK ON', LONG);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/main tests/unit/renderer` — Expected: FAIL.
- [ ] **Step 3: Implement** the Interfaces block.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/letterKeys.spec.ts tests/app/globalKeys.spec.ts tests/app/hud.spec.ts` — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/keys/keyIds.ts src/main/keys/keyService.ts src/main/keys/helperKeySource.ts src/main/keys/focusedKeySource.ts src/main/bus.ts src/shared/state.ts src/renderer/hud/format.ts src/renderer/settings/keyEditor.ts src/renderer/settings/sections/keys.tsx tests/support/fake-helper.mjs tests/unit/main/keyService.test.ts tests/unit/main/helperKeySource.test.ts tests/unit/main/bus.test.ts tests/unit/renderer/format.test.ts tests/unit/renderer/keyEditor.test.ts tests/unit/renderer/settingsSections.test.ts tests/app/letterKeys.spec.ts && git commit -m "Let a keyboard without a numpad play: the letter preset in the key editor, its keys, and LETTER KEYS ARMED on the badge"`

---

### Task 8.3: The installed app on the Windows runner

Design 6.14 ("Windows runner"). Ruling R-p15: the uninstall and upgrade checks write MiniDJ's sign-in entry themselves just before Setup or the uninstaller runs, because a MiniDJ started with Start with Windows off removes the entry (as it should), so no earlier test can leave one for those steps.

**Files:**
- Modify: `tests/app/windows-e2e.spec.ts`, `.github/workflows/windows.yml`, `tests/windows/e2e-machine.ps1`

**Interfaces:**
- Consumes: everything above; the e2e file's helpers (`startWitness`, `sendKeys`, `inFront`, `runHelper`, `toneStarted`, `engineNow`, `probe440`, `onScreamLevel`, `regValue`, `regDelete`, `RUN_KEY`, `closeLeftOpen`, `say`, `sleep`); `readWav` (1.2), `toneDb`.
- Produces: five tests, after "keypad keys work with another window in front, and only when armed", with exactly these titles (the workflow lists them):
  1. `macro keys: F13 and Ctrl+Home act with Notepad in front and do not reach it, and pass through with macro keys off` (every leg);
  2. `a recording of the routed tone lands in Music\MiniDJ\Recordings at 48 kHz, 16-bit stereo, and the log names only the file` (managed legs);
  3. `a running Corner HUD is told once` (every leg);
  4. `Start with Windows writes MiniDJ's sign-in entry and removes it` (every leg);
  5. `the outputs never list the cable; a chosen output plays, and a missing one falls back to the Windows default` (managed legs).
- Produces (`windows.yml`, "Check which tests ran"): the five titles as variables; fresh and preinstalled pass all five more (skipped unchanged), declined passes 1, 3 and 4 more and skips two more (on top of whatever the merged steps' tests did to these lists).
- Produces (`e2e-machine.ps1`): `$ApprovedKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'`; `Install` with `-Upgrade` writes `Run\MiniDJ` (`"<install folder>\MiniDJ.exe"`) and `StartupApproved\Run\MiniDJ` (binary `02 00 00 00 00 00 00 00 00 00 00 00`) before Setup, `Check`s both are still there after it ("an upgrade keeps MiniDJ's sign-in entry"), then removes both; `Uninstall` writes both before running the uninstaller; `CheckUninstalled` `Check`s both are gone ("the uninstaller removed MiniDJ's sign-in entry and its Task Manager switch").

- [ ] **Step 1: Write the tests** in `tests/app/windows-e2e.spec.ts` (imports gain `rmSync`, `readWav` from `../support/wav`, `toneDb` from `../support/measure`; beside `isKp9` add `const isF13 = (e: WitnessEvent) => e.vk === 0x7c;` and `const isHome = (e: WitnessEvent) => e.vk === 0x24 && (e.flags & 1) === 1;`):

```ts
test('macro keys: F13 and Ctrl+Home act with Notepad in front and do not reach it, and pass through with macro keys off', async () => { // Review Focus 3
  test.setTimeout(120000);
  const witness = startWitness(100); let h: AppHandle | null = null; let pad: ChildProcess | null = null;
  try {
    expect(await witness.ready(10000)).toBe(true);
    h = await launchApp({ executablePath: exe }); const app = h;
    const keypad = async () => { const k = (await app.main<AppState>('__minidj.bus.appState')).keypad; say(`keypad: ${JSON.stringify(k)}`); return k; };
    const treble = async () => { const v = (await app.engineState())!.music.eqHighDb; say(`eqHighDb: ${v}`); return v; };
    await expect.poll(async () => (await keypad()).available, { timeout: 15000 }).toBe(true); await expect.poll(async () => (await app.engineState()) !== null, { timeout: 15000 }).toBe(true);
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { macroKeys: true, musicMacroKeys: { home: "high_up", f13: "high_down" } } })');
    pad = spawn('notepad.exe'); pad.once('error', (e) => say(`notepad.exe could not run: ${e.message}`)); await sleep(2000);
    await expect.poll(() => inFront().split(':')[0]!.toLowerCase(), { timeout: 15000 }).toBe('notepad');
    // Macro keys act whatever Num Lock says: shown with it on.
    const numLockWasOff = (await keypad()).numLockOff; if (numLockWasOff) sendKeys('numlock');
    await expect.poll(async () => (await keypad()).numLockOff, { timeout: 10000 }).toBe(false);
    let from = witness.events.length;
    sendKeys('f13'); await expect.poll(() => treble()).toBeCloseTo(-1.92, 1); sendKeys('ctrl+home'); await expect.poll(() => treble()).toBeCloseTo(0, 1);
    await sleep(2000); const taken = witness.events.slice(from); say(`the witness saw, with macro keys on: ${keysText(taken)}`);
    expect(taken.filter((e) => isF13(e) || isHome(e))).toEqual([]);
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { macroKeys: false } })'); await sleep(2500); // the new table reaches the hook
    from = witness.events.length; sendKeys('f13'); await sleep(2000); const passed = witness.events.slice(from); say(`the witness saw, with macro keys off: ${keysText(passed)}`);
    expect(passed.filter(isF13).length).toBeGreaterThan(0); expect(await treble()).toBeCloseTo(0, 1);
    if (numLockWasOff) sendKeys('numlock'); pad.kill(); h = null; await app.close();
  } finally { pad?.kill(); witness.stop(); await closeLeftOpen(h); }
});

test('a recording of the routed tone lands in Music\\MiniDJ\\Recordings at 48 kHz, 16-bit stereo, and the log names only the file', async () => {
  test.skip(!managed, 'the declined leg: no app is sent through MiniDJ');
  test.setTimeout(150000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120'], { windowsHide: true }); let h: AppHandle | null = null; let file = '';
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } }); const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok'); await expect.poll(() => probe440(app), { timeout: 15000 }).toBeGreaterThan(-45);
    const music = await app.app.evaluate(({ app: electronApp }) => electronApp.getPath('music'));
    await app.main('__minidj.bus.command({ cmd: "startRecording" })');
    await expect.poll(async () => (await app.main<AppState>('__minidj.bus.appState')).record?.seconds ?? 0, { timeout: 20000 }).toBeGreaterThanOrEqual(4);
    await app.main('__minidj.bus.command({ cmd: "stopRecording" })');
    const r = (await app.main<AppState>('__minidj.bus.appState')).record!; file = join(music, 'MiniDJ', 'Recordings', r.file!); say(`recorded ${r.file} (${r.seconds} s)`);
    const logFile = join(app.userData, 'minidj.log'); h = null; await app.close({ keepData: true });
    const f = readWav(file); expect([f.sampleRate, f.channels, f.bits]).toEqual([48000, 2, 16]); expect(f.dataSize).toBe(f.fileSize - 44);
    const level = toneDb(f.l, 440, 48000, f.l.length - 48000); say(`the tone in the last second of the recording: ${level.toFixed(1)} dB`); expect(level).toBeGreaterThan(-45);
    const log = readFileSync(logFile, 'utf8'); expect(log).toContain(`Recording started: ${r.file}`); expect(log).not.toMatch(/Recordings[\\/]/);
    await app.removeData();
  } finally { await closeLeftOpen(h); tone.kill(); if (file) rmSync(file, { force: true }); }
});

test('a running Corner HUD is told once', async () => {
  test.setTimeout(90000);
  const holder = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-Command', "$m = [System.Threading.Mutex]::new($true, 'Local\\VoicemeeterCornerHUD_OneInstance'); 'held'; Start-Sleep -Seconds 60"], { windowsHide: true });
  let h: AppHandle | null = null;
  try {
    await new Promise<void>((resolve, reject) => { const t = setTimeout(() => reject(new Error('PowerShell did not take the mutex within 15 s')), 15000); holder.stdout?.on('data', (c: Buffer) => { if (c.toString().includes('held')) { clearTimeout(t); resolve(); } }); });
    h = await launchApp({ executablePath: exe, env: { MINIDJ_CORNER_HUD_CHECKS_MS: '2000,4000', MINIDJ_TEST_DIALOGS: 'record' } }); const app = h;
    const messages = async () => (await app.main<{ message: string }[]>('__minidj.messages ?? []')).map((m) => m.message);
    await expect.poll(messages, { timeout: 20000 }).toEqual(['The Corner HUD is running.']);
    await sleep(4000); expect(await messages()).toHaveLength(1); expect(await app.main<boolean>('__minidj.settings.get().cornerHudWarned')).toBe(true);
    const logFile = join(app.userData, 'minidj.log'); h = null; await app.close({ keepData: true });
    expect(readFileSync(logFile, 'utf8').split('The Corner HUD is running').length - 1).toBe(1); await app.removeData();
  } finally { holder.kill(); await closeLeftOpen(h); }
});

test("Start with Windows writes MiniDJ's sign-in entry and removes it", async () => {
  let h: AppHandle | null = null;
  try {
    expect(regValue(RUN_KEY, 'MiniDJ')).toBeNull();
    h = await launchApp({ executablePath: exe }); const app = h;
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { startWithWindows: true } })');
    await expect.poll(() => regValue(RUN_KEY, 'MiniDJ')?.toLowerCase() ?? '', { timeout: 10000 }).toContain(exe.toLowerCase());
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { startWithWindows: false } })');
    await expect.poll(() => regValue(RUN_KEY, 'MiniDJ'), { timeout: 10000 }).toBeNull();
    h = null; await app.close();
  } finally { await closeLeftOpen(h); if (regValue(RUN_KEY, 'MiniDJ') !== null) regDelete(RUN_KEY, 'MiniDJ'); }
});

test('the outputs never list the cable; a chosen output plays, and a missing one falls back to the Windows default', async () => { // Review Focus 5
  test.skip(!managed, 'the declined leg: no app is sent through MiniDJ');
  test.setTimeout(150000);
  const tone = spawn(helper, ['test', 'tone', '--hz', '440', '--seconds', '120'], { windowsHide: true }); let h: AppHandle | null = null;
  try {
    say(`test tone started: ${await toneStarted(tone)}`);
    h = await launchApp({ executablePath: exe, env: { MINIDJ_ROUTED_APPS: 'minidj-helper.exe', MINIDJ_INPUT_MATCH: 'CABLE Output' } }); const app = h;
    await expect.poll(async () => (await engineNow(app))?.input.status, { timeout: 30000 }).toBe('ok');
    const devices = () => app.main<{ inputs: string[]; outputs: string[]; outputMissing: boolean } | null>('__minidj.bus.devices');
    await expect.poll(async () => (await devices())?.outputs.length ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
    const d = (await devices())!; say(`outputs offered: ${d.outputs.join(' | ')}`);
    expect(d.outputs.filter((n) => n.includes(CABLE) || n.startsWith('CABLE In'))).toEqual([]);
    const scream = d.outputs.find((n) => n.includes('Scream')); expect(scream, 'Scream is offered').toBeTruthy();
    await app.main(`__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: ${JSON.stringify(scream)} } })`);
    await expect.poll(async () => (await devices())?.outputMissing, { timeout: 10000 }).toBe(false); await expect.poll(() => onScreamLevel(), { timeout: 15000 }).toBeGreaterThan(-30);
    await app.main('__minidj.bus.command({ cmd: "patchSettings", patch: { outputDevice: "No Such Speakers" } })');
    await expect.poll(async () => (await devices())?.outputMissing, { timeout: 10000 }).toBe(true); await expect.poll(() => onScreamLevel(), { timeout: 15000 }).toBeGreaterThan(-30); // Scream is the default
    expect(readFileSync(join(app.userData, 'minidj.log'), 'utf8')).not.toContain('No Such Speakers'); // device names are never logged
    h = null; await app.close();
  } finally { await closeLeftOpen(h); tone.kill(); }
});
```

- [ ] **Step 2: Add** the five titles to "Check which tests ran" in `.github/workflows/windows.yml` (variables `$macro`, `$recording`, `$cornerRunning`, `$loginItem`, `$outputs`; fresh and preinstalled pass all five, declined `$macro`, `$cornerRunning`, `$loginItem` and two more skipped), and the sign-in entry steps to `tests/windows/e2e-machine.ps1` as the Interfaces block says.
- [ ] **Step 3: Verify** `npm run typecheck`; `npx playwright test --config playwright.e2e.config.ts --list` lists the five new titles; `pwsh -NoProfile -Command "[System.Management.Automation.Language.Parser]::ParseFile('tests/windows/e2e-machine.ps1', [ref]$null, [ref]$null) | Out-Null"` where PowerShell is installed (CI parses it on the runner otherwise). They run on the Windows runner (the hand-over's green run).
- [ ] **Step 4: Commit** — `git add tests/app/windows-e2e.spec.ts .github/workflows/windows.yml tests/windows/e2e-machine.ps1 && git commit -m "Check on the Windows runner: macro keys with Notepad in front, a real recording, the Corner HUD told once, the sign-in entry and the outputs"`

---

## Wave 9

### Task 9.1: Hand-over (the controller, after the green run)

**Files:** `README.md`, `docs/preview-checklist.md`, `docs/windows-proofs.md`, this plan's amendments.

- [ ] **Step 1:** Push, and get CI (linux, windows) and Windows proofs (proofs P1 to P23, installer, e2e fresh, preinstalled, declined) green on one commit; the installer artifact (`MiniDJ-Setup`) of that run is what the owner gets.
- [ ] **Step 2:** `docs/windows-proofs.md`: a section "Recording, the settings window, macro keys and the Corner HUD" with the run's number, commit and machine image; what P21 printed and what the witness saw (Ctrl+Home and F13 taken with Num Lock on, F14 and Ctrl+F13 passed); P22's three answers; P23's lines (unarmed `Ctrl+Alt+Q` reaching the window, the armed chords as `m64` keypad keys, the release after Ctrl and Alt came up); the installed app's five checks (the treble's moves and the witness, the recording's header and the tone's level and the log line, the one Corner HUD message, the sign-in entry written and removed, kept by the upgrade and removed by the uninstall, the outputs offered); and under "What this does not prove": a recording longer than a few seconds, a real full disk and a real power cut, a real Corner HUD (its mutex only), real G-keys, the settings window on a high-DPI screen.
- [ ] **Step 3:** `README.md`, in plain words: **Recording** (Record in the tray, the HUD's menu, the REC mark, the settings window or a key you assign; the files in Music › MiniDJ › Recordings, named by date and time; WAV, 48 kHz, 16-bit; about 660 MB an hour; after about five hours a second file; a crash keeps all but the last ten seconds or so; a full disk stops it with a message and keeps what was recorded); **The settings window** (opened from the tray or the HUD's right-click menu; each section in a sentence; changes act at once, there is no Save); **Keys** (the key editor, the `*` and Enter lines, duplicates marked, Restore the default keys; step sizes in Feel); **Macro keys** (off by default; Ctrl with a keypad key, Ctrl+Home and F13 to F24; with them on, those keys are kept from other apps when assigned, whatever Num Lock says); **Keyboard without a numpad** (the switch, Ctrl+Alt+F12, the letters, the badge; while armed, Ctrl+Alt with those letters, AltGr on many keyboards, is kept from other apps; switched off at every start); **Sound** (where the music comes from; Play on; a device that is unplugged plays on the Windows default until it is back; the cable is never offered); **Start with Windows**; **Coming from the Corner HUD** (copied on the first start, or with Copy from the Corner HUD…; what is not copied; the warning when both run); the credits (VB-CABLE by VB-Audio, donationware, www.vb-cable.com).
- [ ] **Step 4:** `docs/preview-checklist.md`, new items in plain words: record a set of at least an hour and play it back (no clicks, no gaps, the right length); pull the plug on a recording's disk or fill it, if you can spare one; open the settings window from the tray and from the HUD; change a key in the key editor and use it at once; change a step size and feel it; macro keys from your own keyboard macros (Ctrl with keypad keys, Ctrl+Home, F13 to F18) with a game in front; choose your headphones under Play on, unplug them and plug them back in; Start with Windows on, restart the PC, then off; on your PC, Copy from the Corner HUD… (your keys, the compact view, the corner and the opacity), and the warning with the Corner HUD running; the letter keys with Ctrl+Alt+F12.
- [ ] **Step 5:** This plan's "Amendments made during execution": what changed while carrying it out (with each the ruling it amends, and its cost if wrong), the merged steps' names that differed from their designs (Wave 7), and the green run's numbers. Commit and push.

---

## Pre-flight (done before execution)

The plan was checked against the code on this branch before it was handed over: every task against itself, the pairs of tasks that share files or interfaces, conflicts with the code, tests that could not fail first, and timing margins. Where a test could be run without the rest of the step, it was: in a scratch copy of the repository, the code each Interfaces block describes was written just far enough to run the task's own tests, then thrown away. What ran there, and passed: all of Wave 1 (the TypeScript tasks with `npm test` and `npm run typecheck`, Task 1.8 with `cargo test` and the Windows `cargo check`; Task 1.8's layer test was seen failing without the decider change); Tasks 2.1, 2.2 (its exact counts included), 2.3, 3.2, 3.4, 3.5, 3.6, 4.2, 4.3, the throttle of 4.1, and Task 8.1's Rust tests; the whole unit suite stayed green with them. The app tests (Waves 3, 5, 6, 7, 8) and the Windows runner's need the whole step and were read, not run. What the check changed in this plan:

- Task 2.2 makes three fields of the engine's configuration required, which `src/main/index.ts` builds: the typecheck would have failed until Task 5.1. Task 2.2 now gives them their defaults there in one line (it is the only Wave 2 task in that file), and Task 5.1 replaces them.
- Task 1.1's drain test compared against `-0`, which no 16-bit sample holds.
- The settings window had no way to read the settings from the bus: Task 3.2 adds `bus.currentSettings`, and Task 4.2 sends it, with its test now checking what is sent.
- Task 3.3's macro table test no longer counts on 32 keypad entries (it measures them), so the merged loops step cannot break it.
- The Corner HUD rule for listing copied macro keys is now exact (R-p6), and its byte-order-mark test spells the mark as an escape instead of an invisible character.
- The markup helpers match test ids literally (`cap-+`, `capline-9-*` hold regular-expression characters); `renderToStaticMarkup` was checked to put nothing between adjacent pieces of text.
- Commits name their files one by one: Task 7.4 staged all of `tests/unit/renderer`, which held Task 7.3's work in the same wave.
- Timing: every fixed wait in an app test is now at least 2 s, the engine's chunk count and the recording's length leave 2 s for a late command, and "quitting while recording" closes its app in `finally`.
- Task 8.1 says that the decider's test helper `cfg` gains `letters: false`.

## Hand-over for the controller

- **Before Wave 1:** the branch must already hold the streaming and loops-and-effects steps, merged. Read their hand-over commits and amendments; Wave 7 uses their names, and Tasks 2.2, 3.1, 5.1 and 8.3 edit files they changed (keep their parts).
- **Order:** the waves in order; within a wave the tasks in any order or at once, each by its own implementer and reviewed on its own (`superpowers:subagent-driven-development`). Merge a whole wave before starting the next. Waves 1 to 6 and 8 do not depend on the merged steps' code; Wave 7 does (its title says so).
- **Per task:** the steps as written (the failing test first, then the code); `npm run typecheck && npm test` green before every commit, plus the task's app tests or `cargo` commands. A reviewer checks the task against its Interfaces block and the Global Constraints, and that its tests failed before the change.
- **Shared seams to watch:** `Settings` and its sanitising (2.1), `applySettingsPatch` (1.3) and the bus's `patchSettings` (3.2) are what every section uses; the record ring's message (2.2) and the host's worker (3.1) are the only path for recorded sound; `index.ts` is edited only in Tasks 2.2 (one line: the engine's configuration gains the three new fields at their defaults), 5.1 and 6.1.
- **Known flaky tests** (from the earlier plans): "The HUD announces every change of visibility" fails about one run in ten on the tree before this plan ("Target page, context or browser has been closed"): run it again before calling a run red. "The session ending switches the cable off at once" failed twice in about twenty runs of the controls work. Note either in the amendments if seen.
- **The green run:** after Wave 8, push; CI and Windows proofs must pass on one commit, with P21 to P23 among the proofs and the five new installed-app tests in each leg's list (Task 8.3). Then Wave 9.
- **What only the owner's PC shows** goes into the checklist (Task 9.1, Step 4): an hour's recording, his G-keys, his Corner HUD file and the Corner HUD running, his headphones, a real restart with Start with Windows.

## Rulings (beyond the design)

The design's rulings R-r1 to R-r27 and the draft's R7.1 to R7.5 stand. These were decided while planning, each with what it costs if wrong:

- **R-p1 This plan builds the Loops and Go Live sections and the `cloudflared` credit** (Appendix A), in Wave 7: those steps were built before the settings window existed, so nothing else would. *Cost if wrong:* if one of those steps added its own section after all, two sections would show; one line in `SECTIONS` removes it.
- **R-p2 Recording has its own engine message, `{ t: 'record'; ring }`,** as the binding design says (R-r2), rather than the streaming design's suggestion of `name: 'record'` on its tap message. *Cost if wrong:* two message kinds where one could do.
- **R-p3 The Go Live group sits second in the tray, and right before the recording item in the HUD's menu.** Neither design placed it in the tray. *Cost if wrong:* order only; each is one line.
- **R-p4 The large footer's hint gives way while a mark is lit.** `LIVE 100` with `● REC 1:02:05` would run into `DRAG • RIGHT-CLICK SETTINGS`. *Cost if wrong:* the hint is not shown while recording or live.
- **R-p5 New message boxes and opened addresses go through test seams** (`MINIDJ_TEST_DIALOGS=record`, `__minidj.messages`, `__minidj.opened`), test mode only, because the first-run box comes before a test could replace the dialog. *Cost if wrong:* the native box itself is not exercised by the app tests (the cable-help box still is).
- **R-p6 Corner HUD details the design leaves open:** `music_ctrl_num_actions` is set when it has an assignment; a present `music_g_actions` clears the F13–F24 keys it leaves out, and only the macro keys the file speaks of are changed and listed as copied; a copied corner or monitor drops MiniDJ's own dragged position; the `*` and Enter layers are untouched (not reset); the dragged position is always listed as not copied. *Cost if wrong:* the owner's own `*`-layer changes survive an import he might have expected to reset them; one more line in the message.
- **R-p7 `Restore the default feel` restores the six steps too.** They sit in the same section. *Cost if wrong:* a user who wanted only the timings back sets the steps again.
- **R-p8 Ctrl+Alt+F12 and the letter chords need the keypad switch on,** like everything the hook takes. *Cost if wrong:* with the keypad switched off the letters cannot be armed either.
- **R-p9 The WAV writer writes at fixed positions only.** *Cost if wrong:* none known; it never depends on where the file pointer is.
- **R-p10 A patch may name only keys the settings have, at every depth.** *Cost if wrong:* a future setting with free-form keys (none today) needs a whole-value patch.
- **R-p11 The engine's warning about lost recorded frames comes at most once every 10 s.** *Cost if wrong:* a log shows the count growing in 10 s steps rather than at every report.
- **R-p12 The thresholds that ease long moves stay at 4 filter positions and 12 dB whatever the step sizes.** *Cost if wrong:* a big step of 12 positions takes 0.15 s, as a long dial move does today.
- **R-p13 The sliders' steps:** 0.01 s, 0.05 s, 0.5 s for the timings; 0.01 dB for the EQ and volume steps; 0.5 dB for the big moves; whole filter steps; 1 % of opacity. *Cost if wrong:* a value between two steps can only be typed into `settings.json`.
- **R-p14 A recording's time is whole seconds, and the bus carries a recording state from the start,** so the REC mark reads `○ REC` before any recording. *Cost if wrong:* none known.
- **R-p15 The runner's uninstall and upgrade checks write MiniDJ's sign-in entry themselves** before Setup or the uninstaller runs. *Cost if wrong:* the entry those steps remove or keep is the test's, not one the app wrote (the app's writing is checked by its own test).
- **R-p16 The Go Live section offers 128 to 320 kbps,** the merged streaming step's range, not Appendix A's 510. *Cost if wrong:* none; the streaming step's settings refuse 510.
- **R-p17 The other steps' sections send what those steps' own controls send** (`setStream`, the HUD menu's loop items). *Cost if wrong:* none known; a change there reaches a running stream or loop deck as theirs do.
- **R-p18 The bus forgets the engine's device lists when the engine goes.** *Cost if wrong:* the Sound section is empty for the second or two a restarting engine takes.
- **R-p19 The key editor opens with `9` chosen.** *Cost if wrong:* one click to choose another key.
- **R-p20 Sections are unit-tested by rendering them with `react-dom/server`,** which React already ships. *Cost if wrong:* none known; the app tests cover clicks and selections.

## Amendments made during execution

(None yet.)

## Whole-step review and its fix wave

The whole-step review found no Critical findings, three Important and nine Minor, and three flaky tests. One fix wave
answered them all.

**Each finding, and what changed**

- **I-1, a chosen output that fails while Windows still lists it was never noticed.** `src/engine/output.ts` watches it: the audio context's `error` event, a refused switch to it, or 2 s without sound on it while the context runs each play the Windows default at once. The context never restarts on the failed device. The device is tried again on a device change or a new choice. An error on the Windows default is retried each second. The lists carry `outputFailed`, and the Sound section marks the device "(not working)".
- **I-2, a recording at a Windows session end kept a short header.** The session-end handler ends it after the cable step, before returning. The waiting sound is written and the header counts it all. The file closes without an fsync.
- **I-3, an input other than VB-CABLE silenced Spotify.** Routing holds the cable only while the input setting is the cable's (`listensToCable`). With another input it lets go and takes nothing, and the Sound section says Spotify plays straight to the speakers. Back on the cable, routing works as before.
- **M-1, a record command lost while a new engine window loads.** Each new engine page's first report asks it to record again (as R-p30).
- **M-2, WAV writer edge cases.** A failed header write closes and removes its file. Sizes count whole frames, and a short write's stray bytes are cut off. Part names take ` (2)` like the first file. The failure box names every part.
- **M-3, the Corner HUD file's text in the message box.** Only F-key names are listed, at most twelve plus a count. The monitor is copied up to Monitor 16. The byte-order mark is an escape.
- **M-4, a letter or F12 held as the letter preset came on could lose its release.** The hook hands the decider every press of the preset's 17 keys. It reads modifiers only for a new press while the chords are on. A release-all keeps the letters that passed.
- **M-5, input device names in the log and the AppState.** The log says "the cable" or "the chosen input". The AppState carries the engine state without the input's name. "Now in use" comes on the settings window's own channel (`EngineDevices.inUse`, `SettingsInfo.inUse`).
- **M-6, fallbacks send Spotify to the Windows default.** No change; see the rulings.
- **M-7, a recording that cannot start is reported only in the settings window.** No change; see the rulings.
- **M-8, file calls on the main thread.** Every file call of a recording is asynchronous, one at a time, in order, each write at a fixed position (R-p9). The session end alone stays synchronous (I-2).
- **M-9, cleanups.** The unused step constants and the HUD test's stand-in recorder are gone. The HUD menu reads `Macro keys: Ctrl + keypad, Ctrl+Home, F13 to F24`.
- **Flaky tests.** `keys.spec` waits for the engine's first state. `livePanel.spec` waits for the closed page, and treats a click that closes its own page as done. `routing.spec`'s session-end test delays the Corner HUD check and counts only cable commands, with 2 s of margin. The settings and live-panel window lookups skip a window whose page is being destroyed, which failed about one run in ten here.

**The controller's rulings**

- **I-1:** play on the Windows default at once, say so in the settings window, and retry on a device change. The user must never hear nothing because of the chosen output.
- **I-2:** the session-end path finishes the recording before it returns.
- **I-3:** with an input other than the cable, routing sends no apps into the cable and gives back what it holds. The Sound section says so. Choosing the cable again restores routing.
- **M-1:** ask the new engine to record again once it reports.
- **M-6:** kept as it is. Giving Spotify back means back to normal Windows playback, and the hand-over's README will say so.
- **M-7:** the earlier ruling stands: no message box over a game.
- **M-8:** asynchronous and in order, keeping R-p9.

**The fix wave's own rulings**, each with its cost if wrong

- **F-1 "Another input" goes by the input setting, also in a test run.** A setting change reaches the engine as at start, so a test run's engine keeps hearing `MINIDJ_INPUT_MATCH`. *Cost:* a typed setting naming the cable other than "CABLE Output" or "VB-Audio Virtual Cable" counts as another input.
- **F-2 2 s without sound on a running chosen device counts as a failure too.** *Cost:* a device that is slow to start is marked not working until the next device change.
- **F-3 Any device change Windows reports retries the device, with no back-off.** *Cost:* a device that keeps failing gives a short gap at each retry.
- **F-4 The input's name stays in the engine's state to the main process (`bus.engineState`), and is stripped from the AppState.** The runner's checks, in another wave's file, read it there. *Cost:* the name is held in the main process's memory, and never logged or saved.
- **F-5 M-1 asks again for the recording only, as ruled.** *Cost:* Play on, step and feel changes made while a new engine window loads wait for the next change.
- **F-6 A release-all keeps passed letters.** *Cost:* after a desktop switch that ate a passed letter's key-up, its next press cannot be a chord.
- **F-7 A stop waits at most 1 s, from its call, for every file still closing before quitting gives the music back.** That includes a file stopped just before. *Cost:* on a slower disk at quit, the header can be up to 10 s short, as after a crash.
- **F-8 30 s of sound waiting for the disk stops the recording as "could not be written".** *Cost:* a disk that comes back after a longer pause loses the rest of that recording.
- **F-9 G-key names in the Corner HUD's file that are not F keys are left out of its message.** *Cost:* such a name goes unmentioned.

## Review of pull request #1

- **An app unticked while MiniDJ held the cable kept its route into it** (Codex's review, P1). The Apps section saved the new list, but the routing manager only ever looked at the apps chosen now: its poll never cleared the route of an app taken off the list, and letting go cleared only the chosen apps' routes. So an unticked app went on through MiniDJ (its effects, a recording and Go Live), and the route outlived a quit. Fixed in a8a9e52: the routing manager remembers which apps it sent into the cable during the current hold. Each poll clears the route of an app no longer chosen, once per process, and of any unchosen app found playing into the cable (a route Windows remembered); letting go clears both. Four unit tests pin it (R-c-pr1). *Cost:* an app someone routed to the cable by hand in Windows' volume mixer is sent back to its own device while MiniDJ holds the cable.
