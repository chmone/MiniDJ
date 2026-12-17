# MiniDJ Look-ahead Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Look-ahead switch for Music mode. It is off at every start. Switched on, MiniDJ plays Spotify 1, 2 or 4 bars late on purpose (2 by default): on the next beat the last bars play again, then the song carries on that far behind. A strip at the top of the HUD shows the coming bars as a scrolling waveform in bass, mids and highs, with beat and bar marks and a "now" line, drawn at screen rate. Switched off, MiniDJ catches up in the next gap between songs, or at once with the catch-up key.

**Architecture:** The deck (`src/dsp/loopDeck.ts`) gets a look-ahead length. Its `delayed` mode falls back to that length, and every return that used to go to live goes there instead. A new `BandColumns` (`src/dsp/bandColumns.ts`) measures the live input as it goes onto the tape: one 3-byte column every 10 ms. The core's state carries the columns made since its last state, the deck's heard position and the grid. The engine host collects columns between its throttled sends and sends them on their own channel (`engine:columns`). The bus checks them, and the UI link passes them to the windows without throttling (`ui:columns`). The HUD keeps 90 s of columns and draws the strip on a canvas every animation frame. Its window grows 72 px (large) or 30 px (compact) upward from the anchored corner. The `look_ahead` key action goes straight to the engine, as `catch_up` does, and the engine keeps the length it gets from the tape settings. Main adds a command to switch look-ahead, the menu items and the restart log line.

**Tech Stack:** Electron 45.5.0, electron-vite 6.0.0, TypeScript 7.0.2, React 19, the existing AudioWorklet, Vitest 5.1.2, Playwright 1.63.0. The Rust helper is unchanged. No new dependency.

**Spec:** docs/superpowers/specs/2026-12-17-minidj-look-ahead-design.md

## Global Constraints

- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy. Look-ahead changes nothing in routing, the guard or the fail-open paths.
- Look-ahead never inserts a silence of its own. A fall-back waits until the tape holds the whole length.
- The engine runs at 48000 Hz. The tape, the columns, the grid and the heard position all count frames from the core's first processed frame.
- Lengths are 1, 2 or 4 bars, which is 4, 8 or 16 beats. The default is 2 bars. A bar is 4 beats counted from the grid's anchor.
- Without a confident tempo a beat is 0.5 s (`FALLBACK_BEAT_SECONDS`), so 1, 2 and 4 bars are 2, 4 and 8 s (96000, 192000 and 384000 frames).
- The length in frames is fixed at switch-on as `Math.round(beatFrames(grid, 4 * bars, sampleRate))`. A later grid or a new setting does not change it until the next switch-on.
- Switching on: the fall-back happens on the next beat of what is heard, or at once without a confident tempo. It crossfades over `SWITCH_SECONDS` (0.01 s, 480 frames). A deck already at least the length behind does not repeat anything.
- While on: no quiet-stretch catch-up. Rejoin exits of loops and rolls and the brake's return go to the look-ahead point (live − length). "Carry on" still carries on from the loop's end.
- Switching off brings back the quiet-stretch catch-up (under −50 dBFS RMS for 0.4 s, then a 0.3 s crossfade). The catch-up key switches look-ahead off and crossfades to live in 0.08 s.
- Look-ahead is off at every start and after every engine restart. Whether it is on is never saved.
- Setting: `lookAhead: { bars: 1 | 2 | 4 }`, default `{ bars: 2 }`. Settings stay `version: 2`.
- Action: `look_ahead`, labelled "Look-ahead on / off", goes after `record_toggle` and is on no key by default.
- Columns: each is `Math.round(0.01 × sampleRate)` frames (480 at 48 kHz) and holds 3 bytes: bass below 200 Hz, mids 200 Hz to 2.5 kHz, highs above 2.5 kHz. Each byte is the band's peak over the column, mapped from −60..0 dBFS onto 0..255. They are measured on the input before the deck, the channel, the effects and the limiter.
- The HUD keeps 9000 columns (90 s, 27 kB).
- HUD size: large 366 × 306, 366 × 378 while on (everything below the header 72 px lower). Compact 240 × 154, 240 × 184 while on. The window grows upward from its anchored bottom corner.
- Strip: from 0.45 × length before "now" to the length after it. What has been heard is drawn at 0.3 alpha. Bar marks are 2 px `--hot` lines. Beat ticks are 1 × 4 px ivory at 0.55 alpha, top and bottom. There are no marks without a confident grid. During a loop, roll or brake the strip is dimmed (opacity 0.45) and held at the return point.
- Bezel: 1 px `#4a453f` border, gradient `#2a2723` → `#191714`, 7 px radius, 3 px padding. Screen: `#0b0a09`, inset shadow, 4 px radius. Every colour is a `:root` token in `src/renderer/hud/hud.css`.
- No allocation in the worklet's audio path: no `new`, array or object literal in `process()` paths. The core's state messages (every 1024 frames) are the only exception.
- Test hooks only in test mode (`MINIDJ_TEST=1`).
- App tests launch through `tests/support/launch.ts`, never rely on less than about 2 s of timing margin, and close the app in `finally`.
- Listener addresses and the owner's user name never appear in the app's state, logs or files.
- Documents for the owner and friends are in plain words. Runner results go in `docs/windows-proofs.md` with run numbers.
- Never a model name in code or docs. No version bump, no release, no pull request.
- Commit messages end with exactly the two attribution lines from the session's instructions: the `Co-Authored-By:` line, and `Claude-Session: https://claude.ai/code/session_01S3JQNm1ja2UPvQFLETeTsV`.
- Each task ends with `npm run typecheck && npm test` green. A task that names app tests also runs `npm run build && xvfb-run -a npx playwright test <files>`.

## Review Focus

1. **Switching on in the first seconds after a start or an engine restart**, before the tape holds the whole length. Expected: the fall-back waits for the first beat at which it does, and never plays the tape's unwritten zeros. Test: Task 2.1, "waits until the tape holds the whole length".
2. **The catch-up key while a fall-back is waiting for its beat, or during a loop.** Expected: look-ahead goes off, nothing falls back later, and the loop's exit goes live. Test: Task 2.1, "the catch-up key cancels a waiting fall-back, and during a loop sends its exit live".
3. **The tempo arriving or changing after switching on.** Expected: the length stays what it was at switch-on, returns go to that point, and the beat marks follow the new grid. Tests: Task 2.1, "the length stays as it was at switch-on when the tempo changes", and Task 2.3, "beat and bar marks come from the grid in the state".
4. **The HUD dragged while look-ahead is on, then MiniDJ started again** (look-ahead off), or the view switched while on. Expected: the bottom edge stays where it was dropped, not 72 px higher. Test: Task 2.4, "a position saved while look-ahead is on brings the window back with the same bottom edge".
5. **An engine restart or a rebuilt audio processor**, after which frames start from 0 again. Expected: the host does not merge columns across cores, and the HUD forgets the old picture instead of drawing it at the new positions. Tests: Task 1, "appendColumns starts afresh when frames do not follow on", and Task 2.3, "a batch from before the newest column starts the store afresh".

## How to read this plan

- **Waves.** Tasks are numbered *wave.task*. The tasks of a wave run at the same time in separate git worktrees. Each touches only the files in its **Files** block, and those blocks do not overlap within a wave. A task uses only what earlier waves made (its **Consumes**). Start a wave once every task of the previous wave is merged.
- Run commands from the repository root.
- "Copy the helpers" means copying the named lines of an existing test file verbatim into the new test file.

## Cross-task interfaces (fixed here; every task uses these names exactly)

**`src/shared/lookAhead.ts`** (Task 1):

```ts
export const LOOK_AHEAD_BARS = [1, 2, 4] as const;
export type LookAheadBars = (typeof LOOK_AHEAD_BARS)[number];
export const DEFAULT_LOOK_AHEAD_BARS: LookAheadBars = 2;
export function isLookAheadBars(v: unknown): v is LookAheadBars;
export const BEATS_PER_BAR = 4;
export const LOOK_AHEAD_GROWTH_PX = { large: 72, compact: 30 } as const;
export const COLUMN_SECONDS = 0.01;
export const MAX_BATCH_COLUMNS = 3000;          // 30 s; a longer batch keeps its newest columns
export const HUD_COLUMN_SECONDS = 90;           // the HUD keeps 9000 columns
/** Columns one after another: column i starts at frame `first + i * columnFrames`; `bands` is bass, mids, highs per column, each 0..255. */
export interface ColumnBatch { first: number; columnFrames: number; bands: number[] }
/** The deck's look-ahead: `bars` 0 and `frames` 0 while off. `heardFrame`: the tape frame the strip's "now" marks. `heardMoves`: whether it advances with time. */
export interface DeckLookAhead { bars: 0 | LookAheadBars; frames: number; heardFrame: number; heardMoves: boolean }
export interface CoreLookAhead extends DeckLookAhead { grid: BeatGrid | null; sampleRate: number }
/** `at`: Date.now() when the engine host received the core's report. */
export interface LookAheadState extends CoreLookAhead { at: number }
export function parseColumnBatch(v: unknown): ColumnBatch | null;
export function appendColumns(a: ColumnBatch | null, b: ColumnBatch | null): ColumnBatch | null;
export function lookAheadOn(engine: { lookAhead?: { bars: number } } | null | undefined): boolean;
```

**State and settings** (Task 1): `EngineState.lookAhead?: LookAheadState` (and so `AppEngineState`). `Settings.lookAhead: { bars: LookAheadBars }`. `TapeSettings` becomes `{ loopEnd: LoopEnd; holdLatch: boolean; lookAheadBars: LookAheadBars }`, and `DEFAULT_TAPE.lookAheadBars = 2`.

**Commands and messages:**

| Where | Name | Shape | Made in |
|---|---|---|---|
| `AppCommand` (bus.ts) | `setLookAhead` | `{ cmd: 'setLookAhead'; on: boolean }`, announced only (no settings change); a non-boolean `on` is ignored | Task 1 |
| `EngineCommand` (preload/engine.ts) | `lookAhead` | `{ cmd: 'lookAhead'; on: boolean }` | Task 1 |
| `EngineCommand` | `tape` | `{ cmd: 'tape'; loopEnd; holdLatch; lookAheadBars: LookAheadBars }` | Task 1 |
| `EngineBridge` | `sendColumns` | `sendColumns(b: ColumnBatch): void` → IPC `engine:columns` | Task 1 |
| `ToCore` (protocol.ts) | `lookAhead` | `{ t: 'lookAhead'; on: boolean }` | Task 3.1 |
| `ToCore` | `tape` | gains `lookAheadBars?: LookAheadBars`; a message whose `lookAheadBars` is present but not 1, 2 or 4 is ignored whole | Task 3.1 |
| `FromCore` state | | gains `lookAhead: CoreLookAhead; columns: ColumnBatch \| null` | Task 3.1 |
| Bus event | `'columns'` | `(b: ColumnBatch)`, from the attached engine's `engine:columns`, checked with `parseColumnBatch` | Task 3.1 |
| UI IPC | `ui:columns` | each bus `'columns'` batch, sent at once to every attached window showing an app page | Task 3.1 |
| `UiBridge` (preload/ui.ts) | `onColumns` | `onColumns(cb: (b: ColumnBatch) => void): void` | Task 3.2 |

**Deck** (Task 2.1, `src/dsp/loopDeck.ts`): `setLookAhead(bars: LookAheadBars | null): void` (null switches off; switching on while on changes nothing), `toggleLookAhead(bars: LookAheadBars): void`, `lookAhead(): DeckLookAhead`. `catchUp()` also switches look-ahead off.

**Columns** (Task 2.2, `src/dsp/bandColumns.ts`): `class BandColumns { constructor(sampleRate: number); readonly columnFrames: number; process(l: Float32Array, r: Float32Array, frames: number): void; take(): ColumnBatch | null }` and `bandByte(peak: number): number`.

**HUD helpers** (Task 2.3, `src/renderer/hud/lookAheadStrip.ts`): `ColumnStore`, `stripRange`, `nowX`, `pixelFrames`, `beatMarks`, `bandHeights`, `stripNow`, `steadyNow`, `stripDimmed`, `lookAheadCaption`, `behindText`, `STRIP`, `PAST_SHARE`, `PAST_ALPHA`, `DIM_OPACITY`, `MAX_ADVANCE_MS` (signatures in Task 2.3).

**Placement** (Task 2.4, `src/main/hudPlacement.ts`): `hudSize(view, lookAhead = false)`, `placeHud(s, displays, lookAhead = false)`, `resizeKeepingCorner(current, to, corner, display, lookAhead = false)`, `savedPosition(bounds, view, lookAhead): { x: number; y: number }`. `hudMenuTemplate(..., record?, lookAhead = false)` takes a 7th argument.

**Main** (Task 2.5, `src/main/lookAhead.ts`): `attachLookAhead(bus: Pick<Bus, 'on' | 'engineCommand'>, log: (line: string) => void): void` and `LOOK_AHEAD_RESTART_LINE = 'Look-ahead went off: the audio engine started again, and its tape is empty'`. The engine host's own warning (Task 3.1) is `engine: look-ahead went off: the audio processor started again, and its tape is empty`.

**Test ids** (Task 3.2, used by Task 4.1): `look-ahead-strip`, `look-ahead-caption`, `look-ahead-behind`, `look-ahead-canvas`, `hud-below` (the wrapper of everything below the header). Settings window (Task 2.5): `loops-lookahead`, `loops-lookahead-bars`.

**CSS tokens** (Task 3.2): `--bezel-edge: #4a453f; --bezel-top: #2a2723; --bezel-bottom: #191714; --screen: #0b0a09`.

## File Structure

```
Wave 1  1    src/shared/lookAhead.ts (new)             look-ahead types, constants, the column batch checks
             src/shared/state.ts                       EngineState.lookAhead
             src/shared/actions.ts                     the look_ahead action and its label
             src/shared/settings.ts                    lookAhead.bars, its default and cleaning
             src/main/bus.ts                           the setLookAhead command
             src/preload/engine.ts                     EngineCommand lookAhead and tape bars; sendColumns
             src/engine/protocol.ts                    TapeSettings.lookAheadBars and its parsing
             src/engine/host.ts                        the tape command keeps the bars (one line)
             src/main/index.ts                         the bars go into every engine's tape settings
Wave 2  2.1  src/dsp/loopDeck.ts                       the deck's look-ahead behaviour
        2.2  src/dsp/bandColumns.ts (new)              the three-band 10 ms columns
        2.3  src/renderer/hud/lookAheadStrip.ts (new)  the strip's arithmetic and the HUD's column store
        2.4  src/main/hudPlacement.ts                  sizes and positions with the strip
             src/main/windows/hudWindow.ts             the window follows look-ahead; the menu item
             src/main/tray.ts                          the tray item
        2.5  src/main/lookAhead.ts (new)               the switch command and the restart log line
             src/main/index.ts                         wires it
             src/renderer/settings/sections/loops.tsx  the Look-ahead group
Wave 3  3.1  src/engine/protocol.ts, core.ts, host.ts  the core measures and reports; the host batches columns
             src/main/bus.ts, src/main/windows/uiLink.ts  columns to the HUD
        3.2  src/renderer/hud/LookAheadStrip.tsx (new) the strip on screen (canvas, rAF)
             src/renderer/hud/Hud.tsx, main.tsx, hud.css  the layout shift, the column store, the tokens
             src/preload/ui.ts                         onColumns
Wave 4  4.1  tests/app/lookAhead.spec.ts (new)         Linux app tests
        4.2  tests/app/windows-e2e.spec.ts, .github/workflows/windows.yml   the Windows runner test
        4.3  README.md, docs/preview-checklist.md, docs/windows-proofs.md    documents
```

---

## Task 1: Contracts (Wave 1)

**Files:**
- Create: `src/shared/lookAhead.ts`, `tests/unit/shared/lookAhead.test.ts`
- Modify: `src/shared/state.ts`, `src/shared/actions.ts`, `src/shared/settings.ts`, `src/main/bus.ts`, `src/preload/engine.ts`, `src/engine/protocol.ts`, `src/engine/host.ts`, `src/main/index.ts`
- Test: `tests/unit/shared/actions.test.ts`, `tests/unit/shared/settings.test.ts`, `tests/unit/main/bus.test.ts`, `tests/unit/engine/config.test.ts`

**Interfaces:**
- Consumes: `BeatGrid` (`src/dsp/beatGrid.ts`), `AppCommand`/`settingsPatch` (bus.ts), `parseTapeSettings` (protocol.ts).
- Produces: everything listed under "`src/shared/lookAhead.ts`" and "State and settings" above, plus `AppCommand` `setLookAhead`, `EngineCommand` `lookAhead` and `tape.lookAheadBars`, and `EngineBridge.sendColumns`.

- [ ] **Step 1: Write the failing tests.**

`tests/unit/shared/lookAhead.test.ts`:
```ts
test('the lengths, the default, the growth and the column constants', () => {
  expect(LOOK_AHEAD_BARS).toEqual([1, 2, 4]); expect(DEFAULT_LOOK_AHEAD_BARS).toBe(2); expect(BEATS_PER_BAR).toBe(4);
  expect(LOOK_AHEAD_GROWTH_PX).toEqual({ large: 72, compact: 30 }); expect(COLUMN_SECONDS).toBe(0.01);
  expect(HUD_COLUMN_SECONDS).toBe(90); expect(MAX_BATCH_COLUMNS).toBe(3000);
  expect([1, 2, 4, 3, '2', null].map(isLookAheadBars)).toEqual([true, true, true, false, false, false]);
});
test('parseColumnBatch keeps a well-formed batch as a copy and refuses anything else', () => {
  const b = { first: 960, columnFrames: 480, bands: [0, 128, 255, 1, 2, 3] };
  const p = parseColumnBatch(b); expect(p).toEqual(b); expect(p).not.toBe(b); expect(p!.bands).not.toBe(b.bands);
  for (const bad of [null, 'x', [], { ...b, first: -480 }, { ...b, first: 1.5 }, { ...b, columnFrames: 0 }, { ...b, columnFrames: 48001 },
    { ...b, bands: 'x' }, { ...b, bands: [] }, { ...b, bands: [1, 2] }, { ...b, bands: [1, 2, 256] }, { ...b, bands: [1, 2, -1] },
    { ...b, bands: [1, 2, 1.5] }, { ...b, bands: [1, 2, '3'] }, { ...b, bands: new Array(3 * 3001).fill(0) }]) expect(parseColumnBatch(bad)).toBeNull();
});
test('appendColumns joins batches that follow on, keeping the newest 3000 columns', () => {
  const a = { first: 0, columnFrames: 480, bands: [1, 1, 1] }, b = { first: 480, columnFrames: 480, bands: [2, 2, 2] };
  expect(appendColumns(null, b)).toEqual(b); expect(appendColumns(a, null)).toEqual(a); expect(appendColumns(null, null)).toBeNull();
  expect(appendColumns(a, b)).toEqual({ first: 0, columnFrames: 480, bands: [1, 1, 1, 2, 2, 2] });
  const big = { first: 0, columnFrames: 480, bands: new Array(3 * 3000).fill(5) };
  const joined = appendColumns(big, { first: 3000 * 480, columnFrames: 480, bands: [9, 9, 9] })!;
  expect(joined.first).toBe(480); expect(joined.bands.length).toBe(9000); expect(joined.bands.slice(-3)).toEqual([9, 9, 9]);
});
test('appendColumns starts afresh when frames do not follow on', () => { // Review Focus 5
  const a = { first: 4800, columnFrames: 480, bands: [1, 1, 1] }, b = { first: 0, columnFrames: 480, bands: [2, 2, 2] };
  expect(appendColumns(a, b)).toEqual(b);
  expect(appendColumns(a, { first: 6240, columnFrames: 480, bands: [3, 3, 3] })).toEqual({ first: 6240, columnFrames: 480, bands: [3, 3, 3] });
  expect(appendColumns(a, { first: 5280, columnFrames: 441, bands: [3, 3, 3] })).toEqual({ first: 5280, columnFrames: 441, bands: [3, 3, 3] });
});
test('lookAheadOn reads the engine state', () => {
  expect([null, undefined, {}, { lookAhead: { bars: 0 } }, { lookAhead: { bars: 2 } }].map(lookAheadOn)).toEqual([false, false, false, false, true]);
});
```
`tests/unit/shared/actions.test.ts`: in the loop-actions test change `MUSIC_ACTIONS.slice(34, -1)` to `slice(34, -2)`. Replace the record-key test with:
```ts
test('the record key, then the look-ahead switch, are the last actions, with their labels', () => {
  expect(MUSIC_ACTIONS.slice(-2)).toEqual(['record_toggle', 'look_ahead']);
  expect(ACTION_LABELS.record_toggle).toBe('Record on / off'); expect(ACTION_LABELS.look_ahead).toBe('Look-ahead on / off');
});
```
`tests/unit/shared/settings.test.ts`:
```ts
test('look-ahead: two bars by default, 1, 2 or 4 kept, anything else the default; never on or off', () => {
  expect(DEFAULT_SETTINGS.lookAhead).toEqual({ bars: 2 });
  for (const bars of [1, 2, 4] as const) expect(sanitizeSettings({ lookAhead: { bars } }).lookAhead).toEqual({ bars });
  for (const raw of [{ bars: 3 }, { bars: '4' }, null, 'x', { on: true }]) expect(sanitizeSettings({ lookAhead: raw }).lookAhead).toEqual({ bars: 2 });
  expect(Object.keys(sanitizeSettings({ lookAhead: { bars: 4, on: true } }).lookAhead)).toEqual(['bars']);
  expect(applySettingsPatch(DEFAULT_SETTINGS, { lookAhead: { bars: 4 } })!.lookAhead).toEqual({ bars: 4 });
  expect(applySettingsPatch(DEFAULT_SETTINGS, { lookAhead: { bars: 3 } })).toBeNull();
  expect(sanitizeSettings({ lookAhead: { bars: 4 } }).version).toBe(2);
  for (const layer of [DEFAULT_SETTINGS.musicKeys, DEFAULT_SETTINGS.musicStarKeys, DEFAULT_SETTINGS.musicEnterKeys, DEFAULT_SETTINGS.musicMacroKeys]) expect(Object.values(layer)).not.toContain('look_ahead');
});
```
`tests/unit/main/bus.test.ts` (with the file's own bus and settings set-up):
```ts
test('setLookAhead is announced and changes no setting; a malformed one is ignored', () => {
  const commands: AppCommand[] = []; bus.on('command', (c: AppCommand) => commands.push(c)); const before = bus.currentSettings;
  bus.command({ cmd: 'setLookAhead', on: true }); bus.command({ cmd: 'setLookAhead', on: 'yes' } as never);
  expect(commands).toEqual([{ cmd: 'setLookAhead', on: true }]); expect(bus.currentSettings).toEqual(before);
});
```
`tests/unit/engine/config.test.ts`:
```ts
test('the tape settings carry the look-ahead length: 1, 2 or 4 kept, anything else 2', () => {
  expect(parseEngineConfig(JSON.stringify({ tape: { loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 4 } })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 4 });
  expect(parseEngineConfig(JSON.stringify({ tape: { lookAheadBars: 3 } })).tape.lookAheadBars).toBe(2);
  expect(parseEngineConfig(undefined).tape.lookAheadBars).toBe(2); expect(DEFAULT_TAPE.lookAheadBars).toBe(2);
});
```
The four existing `.tape).toEqual({ loopEnd, holdLatch })` lines in config.test.ts gain `lookAheadBars: 2`.

- [ ] **Step 2: Run them.** `npx vitest run tests/unit/shared tests/unit/main/bus.test.ts tests/unit/engine/config.test.ts`. Expected: they fail because `src/shared/lookAhead.ts` does not exist and `look_ahead`, `lookAhead` and `lookAheadBars` are missing.

- [ ] **Step 3: Implement.**
  - `src/shared/lookAhead.ts`: the declarations listed above. `parseColumnBatch` checks the following. `first` is an integer ≥ 0. `columnFrames` is an integer from 1 to 48000. `bands` is an array of length 3 to 3 × `MAX_BATCH_COLUMNS` and a multiple of 3, and every entry is an integer from 0 to 255. It returns a fresh copy. `appendColumns` joins `b` onto `a` only when `b.columnFrames === a.columnFrames` and `b.first === a.first + (a.bands.length / 3) * a.columnFrames`; otherwise it returns `b`. It keeps the newest `MAX_BATCH_COLUMNS` and moves `first` on to match. `lookAheadOn` is `(engine?.lookAhead?.bars ?? 0) > 0`.
  - `src/shared/state.ts`: `EngineState` gains `lookAhead?: LookAheadState` (absent until an engine that has it reports).
  - `src/shared/actions.ts`: append `'look_ahead'` to `MUSIC_ACTIONS`, with `look_ahead: 'Look-ahead on / off'` in `ACTION_LABELS`.
  - `src/shared/settings.ts`: `lookAhead: { bars: LookAheadBars }` in `Settings`, `{ bars: 2 }` in `DEFAULT_SETTINGS`. Clean it to `{ bars: isRecord(r.lookAhead) && isLookAheadBars(r.lookAhead.bars) ? r.lookAhead.bars : d.lookAhead.bars }`.
  - `src/main/bus.ts`: add `| { cmd: 'setLookAhead'; on: boolean }` to `AppCommand`, and to `settingsPatch` add `case 'setLookAhead': return isBool(c.on) ? null : 'ignore';`.
  - `src/preload/engine.ts`: the `tape` command gains `lookAheadBars: LookAheadBars`. Add `| { cmd: 'lookAhead'; on: boolean }` and `EngineBridge.sendColumns(b: ColumnBatch): void`, implemented as `ipcRenderer.send('engine:columns', b)`.
  - `src/engine/protocol.ts`: `TapeSettings.lookAheadBars`, `DEFAULT_TAPE = { loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 2 }`. `parseTapeSettings` adds `lookAheadBars: isLookAheadBars(t.lookAheadBars) ? t.lookAheadBars : DEFAULT_LOOK_AHEAD_BARS`.
  - `src/engine/host.ts`: the `tape` command case becomes `tape = { loopEnd: c.loopEnd, holdLatch: c.holdLatch, lookAheadBars: c.lookAheadBars }`.
  - `src/main/index.ts`: the engine keeper's `tape` becomes `{ loopEnd: current.loopEnd, holdLatch: current.holdLatch, lookAheadBars: current.lookAhead.bars }`. The settings listener sends `{ cmd: 'tape', loopEnd, holdLatch, lookAheadBars: next.lookAhead.bars }` when any of the three changed.

- [ ] **Step 4: Run.** `npm run typecheck && npm test`. Expected: all pass.

- [ ] **Step 5: Commit.**
```
git add src/shared/lookAhead.ts src/shared/state.ts src/shared/actions.ts src/shared/settings.ts src/main/bus.ts src/preload/engine.ts src/engine/protocol.ts src/engine/host.ts src/main/index.ts tests/unit/shared/lookAhead.test.ts tests/unit/shared/actions.test.ts tests/unit/shared/settings.test.ts tests/unit/main/bus.test.ts tests/unit/engine/config.test.ts
git commit   # "Add look-ahead's shared types, its action and its saved length, and carry the length to the engine" + the attribution lines
```

---

## Task 2.1: The deck's look-ahead (Wave 2)

**Files:**
- Modify: `src/dsp/loopDeck.ts`
- Test (create): `tests/unit/dsp/loopDeckLookAhead.test.ts`

**Interfaces:**
- Consumes: `LookAheadBars`, `DeckLookAhead`, `BEATS_PER_BAR` (Task 1); `beatFrames`, `nextPoint` (beatGrid.ts).
- Produces: `LoopDeck.setLookAhead(bars: LookAheadBars | null): void`, `LoopDeck.toggleLookAhead(bars: LookAheadBars): void`, `LoopDeck.lookAhead(): DeckLookAhead`. `LoopDeck.catchUp()` also switches look-ahead off. `LoopDeckState` is unchanged.

- [ ] **Step 1: Write the failing tests.** Copy the helpers from `tests/unit/dsp/loopDeck.test.ts` lines 6–28 (`B`, `grid`, `feed`, `music`, `deck`, `at`). Import `sine` and `maxDelta` from `tests/support/measure` and `LoopDeck` from the deck. `L = at(8)` is two bars at 120 BPM. The tests below write `play(d, m, from, to)` for `feed(d, m.l, m.r, at(from), at(to))`; add that wrapper. `const peak = (x: Float32Array) => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);`
```ts
test('switching on falls back by exactly the look-ahead length on the next beat', () => {
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2);
  expect(d.lookAhead()).toMatchObject({ bars: 2, frames: at(8) });
  const out = play(d, m, 20.3, 30);
  expect(out.l.subarray(0, at(21) - at(20.3))).toEqual(m.l.subarray(at(20.3), at(21)));
  expect(out.l.subarray(at(21) + 480 - at(20.3))).toEqual(m.l.subarray(at(13) + 480, at(22)));
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  expect(d.lookAhead()).toEqual({ bars: 2, frames: at(8), heardFrame: at(22), heardMoves: true });
});
test('the fall-back is crossfaded: no step and no quiet millisecond', () => {
  const d = deck(), l = sine(437.3, 0.5, at(30)), r = l.slice(); feed(d, l, r, 0, at(20.3)); d.setLookAhead(2);
  const out = feed(d, l, r, at(20.3), at(30)); expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.3);
  const from = at(21) - at(20.3) - 480; for (let i = from; i < from + 1920; i += 48) expect(peak(out.l.subarray(i, i + 48))).toBeGreaterThan(0.2);
});
test('waits until the tape holds the whole length', () => { // Review Focus 1
  const d = deck(), m = music(at(20)); play(d, m, 0, 2.5); d.setLookAhead(2); const out = play(d, m, 2.5, 14);
  expect(out.l.subarray(0, at(8) - at(2.5))).toEqual(m.l.subarray(at(2.5), at(8)));
  expect(out.l.subarray(at(8) + 480 - at(2.5))).toEqual(m.l.subarray(480, at(6)));
});
test('no quiet-stretch catch-up while on; switching off moves nothing and brings it back', () => {
  const d = deck(), m = music(at(60)); for (const [a, b] of [[34, 36], [50, 52]]) { m.l.fill(0, at(a), at(b)); m.r.fill(0, at(a), at(b)); }
  play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 44); expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  d.setLookAhead(null); expect(d.lookAhead()).toMatchObject({ bars: 0, frames: 0 }); expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  play(d, m, 44, 54); expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('loop and roll exits and the brake return to the look-ahead point', () => {
  for (const exit of ['loop', 'roll', 'brake'] as const) {
    const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1);
    if (exit === 'loop') { d.loopToggle(); play(d, m, 24.1, 25.5); d.loopToggle(); }
    if (exit === 'roll') { d.rollDown(1); play(d, m, 24.1, 25.5); d.rollUp(1); }
    if (exit === 'brake') { d.brakeToggle(); play(d, m, 24.1, 25.5); d.brakeToggle(); }
    const out = play(d, m, 25.5, 36);
    expect(d.state(), exit).toMatchObject({ mode: 'delayed', behindMs: 4000 });
    expect(out.l.subarray(out.l.length - at(4))).toEqual(m.l.subarray(at(24), at(28)));
  }
});
test('switched on during a loop from live, the exit goes to the look-ahead point', () => {
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.1); d.loopToggle(); play(d, m, 20.1, 21); d.setLookAhead(2); d.loopToggle(); play(d, m, 21, 32);
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
});
test('the catch-up key switches look-ahead off and goes live in 0.08 s', () => {
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24);
  d.catchUp(); expect(d.lookAhead()).toMatchObject({ bars: 0, frames: 0 });
  const out = play(d, m, 24, 28); expect(out.l.subarray(3840)).toEqual(m.l.subarray(at(24) + 3840, at(28)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('the catch-up key cancels a waiting fall-back, and during a loop sends its exit live', () => { // Review Focus 2
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2); d.catchUp();
  expect(play(d, m, 20.3, 26).l).toEqual(m.l.subarray(at(20.3), at(26))); expect(d.lookAhead().bars).toBe(0);
  const e = deck(); play(e, m, 0, 20.3); e.setLookAhead(2); play(e, m, 20.3, 24.1); e.loopToggle(); play(e, m, 24.1, 25); e.catchUp(); e.loopToggle(); play(e, m, 25, 32);
  expect(e.state()).toMatchObject({ mode: 'live', behindMs: 0 }); expect(e.lookAhead().bars).toBe(0);
});
test('already at least the length behind: nothing repeats', () => {
  const d = deck('continue'), m = music(at(48)); play(d, m, 0, 20.1); d.loopToggle(); play(d, m, 20.1, 25); d.loopToggle(); play(d, m, 25, 30);
  d.setLookAhead(2); const out = play(d, m, 30, 40);
  expect(out.l).toEqual(m.l.subarray(at(22), at(32))); expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  expect(d.lookAhead()).toMatchObject({ bars: 2, frames: at(8) });
});
test('without a tempo the fall-back is the fallback beats, at once', () => {
  const d = new LoopDeck({ sampleRate: 48000 }), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2);
  const out = play(d, m, 20.3, 30);
  expect(out.l.subarray(480)).toEqual(m.l.subarray(at(20.3) + 480 - 192000, at(30) - 192000));
  expect(d.lookAhead()).toMatchObject({ bars: 2, frames: 192000 });
  for (const [bars, frames] of [[1, 96000], [4, 384000]] as const) { const e = new LoopDeck({ sampleRate: 48000 }); play(e, m, 0, 20.3); e.setLookAhead(bars); expect(e.lookAhead().frames).toBe(frames); }
});
test('the length stays as it was at switch-on when the tempo changes', () => { // Review Focus 3
  const d = deck(), m = music(at(48)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24);
  d.setGrid({ periodFrames: 20000, anchorFrame: 0, confident: true }); expect(d.lookAhead().frames).toBe(at(8));
  d.loopToggle(); play(d, m, 24, 26); d.loopToggle(); play(d, m, 26, 36);
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000 });
});
test('the heard position: the return point, moving with live on rejoin, held at the loop end when it carries on', () => {
  const d = deck(), m = music(at(40)); play(d, m, 0, 20.3); d.setLookAhead(2); play(d, m, 20.3, 24.1); d.loopToggle(); play(d, m, 24.1, 26);
  expect(d.lookAhead()).toMatchObject({ heardFrame: at(26) - at(8), heardMoves: true });
  const e = deck('continue'); play(e, m, 0, 20.3); e.setLookAhead(2); play(e, m, 20.3, 24.1); e.loopToggle(); play(e, m, 24.1, 26);
  expect(e.lookAhead()).toMatchObject({ heardFrame: at(16), heardMoves: false });
  const b = deck(); play(b, m, 0, 20.3); b.setLookAhead(2); play(b, m, 20.3, 24.1); b.brakeToggle(); play(b, m, 24.1, 26);
  expect(b.lookAhead()).toMatchObject({ heardFrame: at(26) - at(8), heardMoves: true });
});
test('a new length while on waits for the next switch-on; toggle switches', () => {
  const d = deck(); d.setLookAhead(2); d.setLookAhead(4); expect(d.lookAhead().bars).toBe(2);
  d.toggleLookAhead(4); expect(d.lookAhead()).toMatchObject({ bars: 0, frames: 0 });
  d.toggleLookAhead(4); expect(d.lookAhead()).toMatchObject({ bars: 4, frames: at(16) });
});
```

- [ ] **Step 2: Run it.** `npx vitest run tests/unit/dsp/loopDeckLookAhead.test.ts`. Expected: fail, because `setLookAhead is not a function`.

- [ ] **Step 3: Implement in `src/dsp/loopDeck.ts`.** These fields are all set up in the constructor, so the audio path allocates nothing: `lookAheadBars: 0 | LookAheadBars = 0`, `lookAheadFrames = 0`, `fallbackAt = -1`.
  - `setLookAhead(bars)`: `null` sets bars and frames to 0 and `fallbackAt` to −1. A non-null value while off sets the bars and `frames = Math.round(beatFrames(this.grid, BEATS_PER_BAR * bars, this.sampleRate))`. A non-null value while on does nothing. `toggleLookAhead(bars)` calls `setLookAhead(on ? null : bars)`.
  - `catchUp()` calls `setLookAhead(null)` first, then does what it does today.
  - `returnDelay(t)`: `lookAheadFrames` when on and `this.tape.has(t - lookAheadFrames)`, else 0. It replaces the `0` in `atLoopEdges`'s `toTape(canCarryOn ? delay : 0, …)` and in `backFromBrake`. In `backFromBrake` the mode becomes `'delayed'` when the delay is above 0.
  - Scheduling, at the start of `process()` after `runPending`: when on, `fallbackAt < 0`, not fading, `cur.kind === TAPE_HEAD` and `cur.delay < lookAheadFrames`, set `fallbackAt`. With a confident grid it is `Math.round(nextPoint(grid, Math.max(now − cur.delay, lookAheadFrames − cur.delay), beat)) + cur.delay`. Otherwise it is `Math.max(now, lookAheadFrames)`. A head that is not on the tape clears `fallbackAt`.
  - In the per-frame loop, at the first `t ≥ fallbackAt` with `!fading` and `cur.kind === TAPE_HEAD`: `toTape(lookAheadFrames, switchFrames)` and `fallbackAt = -1`.
  - The quiet-stretch block runs only while look-ahead is off.
  - `lookAhead()`: on the tape, `heardFrame = now − cur.delay` and `heardMoves = true`. In a loop with `loopEnd === 'continue'` and `cur.copy.source === null`: `heardFrame = cur.copy.end`, `heardMoves = false`. Otherwise (a rejoin loop, a roll, a brake, stopped): `heardFrame = now − returnDelay(now)`, `heardMoves = true`.

- [ ] **Step 4: Run.** `npx vitest run tests/unit/dsp` (the old deck tests must still pass), then `npm run typecheck && npm test`.

- [ ] **Step 5: Commit.** `git add src/dsp/loopDeck.ts tests/unit/dsp/loopDeckLookAhead.test.ts`. Message: "The deck plays a few bars behind on look-ahead: it falls back on the beat, returns to that point, and the catch-up key switches it off".

---

## Task 2.2: The engine's columns (Wave 2)

**Files:**
- Create: `src/dsp/bandColumns.ts`, `tests/unit/dsp/bandColumns.test.ts`

**Interfaces:**
- Consumes: `ColumnBatch`, `COLUMN_SECONDS` (Task 1); `Svf` (`src/dsp/svf.ts`).
- Produces: `class BandColumns { constructor(sampleRate: number); readonly columnFrames: number; process(l, r, frames): void; take(): ColumnBatch | null }`, `bandByte(peak: number): number`, `COLUMN_RING = 64`.

- [ ] **Step 1: Write the failing tests.**
```ts
const SR = 48000;
const run = (c: BandColumns, l: Float32Array, r = l, block = 128) => { for (let i = 0; i < l.length; i += block) { const n = Math.min(block, l.length - i); c.process(l.subarray(i, i + n), r.subarray(i, i + n), n); } };
const cols = (b: ColumnBatch) => Array.from({ length: b.bands.length / 3 }, (_, i) => b.bands.slice(3 * i, 3 * i + 3));
test('a column is 10 ms: 480 frames at 48 kHz, 441 at 44.1 kHz', () => { expect(new BandColumns(48000).columnFrames).toBe(480); expect(new BandColumns(44100).columnFrames).toBe(441); });
test('bytes map -60..0 dBFS onto 0..255', () => { expect([1, 2, 0.5, 0.001, 0.0005, 0].map(bandByte)).toEqual([255, 255, 229, 0, 0, 0]); expect(bandByte(10 ** (-15 / 20))).toBe(191); });
test.each([[60, 0], [1000, 1], [8000, 2]])('a %i Hz tone lands in its own band', (hz, band) => {
  const c = new BandColumns(SR); const x = sine(hz, 0.5, SR / 2); run(c, x); const steady = cols(c.take()!).slice(10);
  for (const col of steady) { expect(col[band]).toBeGreaterThanOrEqual(220); for (let k = 0; k < 3; k++) if (k !== band) expect(col[band]! - col[k]!).toBeGreaterThanOrEqual(60); }
});
test('silence is 0', () => { const c = new BandColumns(SR); run(c, new Float32Array(SR / 4)); expect(c.take()!.bands.every((v) => v === 0)).toBe(true); });
test('columns are numbered by their start frame and none is lost across blocks', () => {
  const x = sine(1000, 0.5, 4800); const whole = new BandColumns(SR); whole.process(x, x, 4800); const ref = whole.take()!;
  expect(ref).toMatchObject({ first: 0, columnFrames: 480 }); expect(ref.bands.length).toBe(30);
  const c = new BandColumns(SR); let i = 0; for (const n of [100, 1, 379, 1000, 7, 3313]) { c.process(x.subarray(i, i + n), x.subarray(i, i + n), n); i += n; }
  expect(c.take()).toEqual(ref); expect(c.take()).toBeNull();
  c.process(x.subarray(0, 960), x.subarray(0, 960), 960); expect(c.take()).toMatchObject({ first: 4800 });
});
test('left untaken, only the newest 64 columns are kept, numbered as they were made', () => {
  const c = new BandColumns(SR); run(c, new Float32Array(480 * 100)); const b = c.take()!; expect(b.first).toBe(480 * 36); expect(b.bands.length).toBe(3 * 64);
});
test('the split costs well under 1 % of the audio time', () => {
  const c = new BandColumns(SR); const x = sine(440, 0.5, 60 * SR); const t0 = performance.now(); run(c, x); expect(performance.now() - t0).toBeLessThan(600);
});
```

- [ ] **Step 2: Run it.** `npx vitest run tests/unit/dsp/bandColumns.test.ts`. Expected: fail, because the module is missing.

- [ ] **Step 3: Implement `src/dsp/bandColumns.ts`.** `columnFrames = Math.round(COLUMN_SECONDS * sampleRate)`. The split works on the mono sum `(l + r) / 2` with four `Svf` sections at Q `Math.SQRT1_2`: bass = low-pass 200 Hz; mids = high-pass 200 Hz into low-pass 2500 Hz; highs = high-pass 2500 Hz applied to the 200 Hz high-pass output. This was checked in a scratch run: a −6 dBFS tone gives its own band 229 and the others at most 161. Plain `x − bass − highs` leaves a tone in the mids only 7 dB down, so it is not used. Keep a running peak per band, and when a column completes store its three `bandByte`s in a preallocated `Uint8Array(3 * COLUMN_RING)` ring with a count of columns made. `bandByte(p)` is `p <= 0 ? 0 : clamp(Math.round((20 * Math.log10(p) + 60) * 255 / 60), 0, 255)`. Call `flushDenormals()` on each section once per `process` call. `take()` runs outside the audio path (the core calls it while building a state). It returns `null` when nothing is new, else a fresh batch of the untaken columns (at most `COLUMN_RING`, the newest) with `first = index × columnFrames`.

- [ ] **Step 4: Run.** `npm run typecheck && npm test`.

- [ ] **Step 5: Commit.** `git add src/dsp/bandColumns.ts tests/unit/dsp/bandColumns.test.ts`. Message: "Measure the live input in bass, mids and highs, one small column every 10 ms".

---

## Task 2.3: The strip's arithmetic and the HUD's column store (Wave 2)

**Files:**
- Create: `src/renderer/hud/lookAheadStrip.ts`, `tests/unit/renderer/lookAheadStrip.test.ts`

**Interfaces:**
- Consumes: `ColumnBatch`, `LookAheadState`, `LookAheadBars`, `BEATS_PER_BAR`, `COLUMN_SECONDS`, `HUD_COLUMN_SECONDS` (Task 1); `BeatGrid`.
- Produces:
```ts
export const PAST_SHARE = 0.45, PAST_ALPHA = 0.3, DIM_OPACITY = 0.45, MAX_ADVANCE_MS = 250;
export const STRIP = { large: { captionY: 48, labelX: 20, behindRight: 345, bezelTop: 56, bezelSide: 12, canvasHeight: 38 }, compact: { bezelTop: 31, bezelSide: 11, canvasHeight: 18 } } as const;
export function lookAheadCaption(bars: LookAheadBars): string;           // 'LOOK-AHEAD · 1 BAR', 'LOOK-AHEAD · 2 BARS'
export function behindText(ms: number): string;                         // '−3.9 s' (U+2212)
export function stripRange(now: number, lengthFrames: number): { from: number; to: number };
export function nowX(width: number): number;                            // Math.round(width * PAST_SHARE / (1 + PAST_SHARE))
export function pixelFrames(x: number, width: number, range: { from: number; to: number }): [number, number];
export function beatMarks(grid: BeatGrid | null, from: number, to: number): { frame: number; bar: boolean }[];
export function bandHeights(bands: ArrayLike<number>, unit: number): { hot: number; amber: number; ivory: number };
export function stripNow(s: Pick<LookAheadState, 'heardFrame' | 'heardMoves' | 'at' | 'sampleRate'>, nowMs: number): number;
export function steadyNow(prev: number | null, next: number, sampleRate: number): number;
export function stripDimmed(mode: string | undefined): boolean;         // loop, roll, brake, stopped
export class ColumnStore {
  constructor(capacity?: number);                                       // default HUD_COLUMN_SECONDS / COLUMN_SECONDS = 9000
  add(b: ColumnBatch): void;
  /** The loudest of each band over the held columns that overlap [from, to), into out[0..2]; false when none is held. */
  peak(from: number, to: number, out: Uint8Array): boolean;
}
```

- [ ] **Step 1: Write the failing tests.**
```ts
test('the caption and the time behind', () => {
  expect([1, 2, 4].map((b) => lookAheadCaption(b as LookAheadBars))).toEqual(['LOOK-AHEAD · 1 BAR', 'LOOK-AHEAD · 2 BARS', 'LOOK-AHEAD · 4 BARS']);
  expect([3900, 4000, 8000].map(behindText)).toEqual(['−3.9 s', '−4.0 s', '−8.0 s']);
});
test('the window: 0.45 of the length before now, the length after, for each length', () => {
  for (const L of [96000, 192000, 384000]) expect(stripRange(1_000_000, L)).toEqual({ from: 1_000_000 - 0.45 * L, to: 1_000_000 + L });
  expect([nowX(334), nowX(210)]).toEqual([104, 65]);
});
test('pixels map to frames across the window', () => {
  const range = { from: 0, to: 334 * 480 }; expect(pixelFrames(0, 334, range)).toEqual([0, 480]); expect(pixelFrames(333, 334, range)).toEqual([333 * 480, 334 * 480]);
});
test('beat and bar marks come from the grid in the state', () => { // Review Focus 3
  const g = { periodFrames: 24000, anchorFrame: 1000, confident: true };
  expect(beatMarks(g, 0, 100000)).toEqual([[1000, true], [25000, false], [49000, false], [73000, false], [97000, true]].map(([frame, bar]) => ({ frame, bar })));
  expect(beatMarks({ ...g, anchorFrame: 49000 }, 0, 100000).map((m) => m.bar)).toEqual([false, false, true, false, false]);
  expect(beatMarks({ ...g, confident: false }, 0, 100000)).toEqual([]); expect(beatMarks(null, 0, 100000)).toEqual([]);
});
test('band heights: bass outermost, mids, highs innermost', () => {
  expect(bandHeights([255, 0, 0], 16)).toEqual({ hot: 16, amber: 0, ivory: 0 }); expect(bandHeights([0, 255, 0], 16)).toEqual({ hot: 16, amber: 12, ivory: 0 });
  expect(bandHeights([0, 0, 255], 16)).toEqual({ hot: 16, amber: 12, ivory: 7.2 }); expect(bandHeights([0, 0, 0], 16)).toEqual({ hot: 0, amber: 0, ivory: 0 });
});
test('now advances with time for at most 250 ms, never backwards a little, and holds still at a fixed return point', () => {
  const s = { heardFrame: 1000, heardMoves: true, at: 10_000, sampleRate: 48000 };
  expect([stripNow(s, 10_100), stripNow(s, 11_000), stripNow(s, 9_000)]).toEqual([5800, 13000, 1000]);
  expect(stripNow({ ...s, heardMoves: false }, 11_000)).toBe(1000);
  expect([steadyNow(null, 900, 48000), steadyNow(1000, 900, 48000), steadyNow(10000, 5199, 48000), steadyNow(1000, 2000, 48000)]).toEqual([900, 1000, 5199, 2000]);
  expect(['loop', 'roll', 'brake', 'stopped', 'live', 'delayed', undefined].map(stripDimmed)).toEqual([true, true, true, true, false, false, false]);
});
test('the store gives the loudest of each band over the columns a pixel covers', () => {
  const st = new ColumnStore(), out = new Uint8Array(3); st.add({ first: 0, columnFrames: 480, bands: [10, 20, 30, 40, 5, 6] });
  expect(st.peak(0, 960, out)).toBe(true); expect([...out]).toEqual([40, 20, 30]);
  expect(st.peak(480, 481, out)).toBe(true); expect([...out]).toEqual([40, 5, 6]); expect(st.peak(960, 2000, out)).toBe(false);
});
test('a batch from before the newest column starts the store afresh; a gap reads as silence; 9000 columns are kept', () => { // Review Focus 5
  const st = new ColumnStore(), out = new Uint8Array(3);
  st.add({ first: 0, columnFrames: 480, bands: [1, 1, 1] }); st.add({ first: 960, columnFrames: 480, bands: [2, 2, 2] }); st.add({ first: 0, columnFrames: 480, bands: [7, 7, 7] });
  expect(st.peak(960, 1440, out)).toBe(false); expect(st.peak(0, 480, out)).toBe(true); expect([...out]).toEqual([7, 7, 7]);
  st.add({ first: 1440, columnFrames: 480, bands: [3, 3, 3] }); expect(st.peak(480, 1440, out)).toBe(true); expect([...out]).toEqual([0, 0, 0]);
  const big = new ColumnStore(); big.add({ first: 0, columnFrames: 480, bands: new Array(3 * 3000).fill(1) });
  for (let k = 1; k <= 3; k++) big.add({ first: k * 3000 * 480, columnFrames: 480, bands: new Array(3 * 3000).fill(1) });
  expect(big.peak(0, 480 * 3000, out)).toBe(false); expect(big.peak(480 * 3000, 480 * 3001, out)).toBe(true);
  big.add({ first: 12000 * 480, columnFrames: 441, bands: [1, 1, 1] }); expect(big.peak(480 * 3000, 480 * 3001, out)).toBe(false);
});
```

- [ ] **Step 2: Run it.** `npx vitest run tests/unit/renderer/lookAheadStrip.test.ts`. Expected: fail, because the module is missing.

- [ ] **Step 3: Implement.** The signatures and tests above determine the functions. Pinned rules:
  - `bandHeights`: with `lo, mi, hi = byte / 255`, `hot = max(lo, mi, hi) × unit`, `amber = max(mi, hi) × 0.75 × unit`, `ivory = hi × 0.45 × unit`.
  - `stripNow`: `heardMoves ? heardFrame + clamp(nowMs − at, 0, MAX_ADVANCE_MS) × sampleRate / 1000 : heardFrame`.
  - `steadyNow`: keeps `prev` when `next < prev` and `prev − next < 0.1 × sampleRate`, else returns `next`.
  - `pixelFrames`: `[from + x × span / width, from + (x + 1) × span / width)`.
  - `ColumnStore`: column `i` covers `[i × cf, (i + 1) × cf)`. It is cleared when `columnFrames` changes or when a batch starts before the newest held column ends. A forward gap is filled with zeros. Only the newest `capacity` columns are held.

- [ ] **Step 4: Run.** `npm run typecheck && npm test`.

- [ ] **Step 5: Commit.** `git add src/renderer/hud/lookAheadStrip.ts tests/unit/renderer/lookAheadStrip.test.ts`. Message: "Work out the look-ahead strip: its time window, marks, heights and the HUD's 90 s of columns".

---

## Task 2.4: The HUD window, the HUD menu and the tray (Wave 2)

**Files:**
- Modify: `src/main/hudPlacement.ts`, `src/main/windows/hudWindow.ts`, `src/main/tray.ts`
- Test: `tests/unit/main/hudPlacement.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/unit/main/tray.test.ts`

**Interfaces:**
- Consumes: `LOOK_AHEAD_GROWTH_PX`, `lookAheadOn` (Task 1); `AppCommand` `setLookAhead` (Task 1).
- Produces: `hudSize(view: 'compact' | 'large', lookAhead = false): { width: number; height: number }`, `placeHud(s, displays, lookAhead = false): Rect`, `resizeKeepingCorner(current, to, corner, display, lookAhead = false): Rect`, `savedPosition(bounds: Rect, view: 'compact' | 'large', lookAhead: boolean): { x: number; y: number }`, `hudMenuTemplate(s, displays, send, routing?, live?, record?, lookAhead = false)`. The tray group is `[{ label: 'Look-ahead', type: 'checkbox', checked, command: { cmd: 'setLookAhead', on: !checked } }]`, placed after the recording group.

- [ ] **Step 1: Write the failing tests.**
`hudPlacement.test.ts`:
```ts
test('with look-ahead the HUD is 72 px taller in the large view and 30 px in the compact view', () => {
  expect([hudSize('large'), hudSize('large', true), hudSize('compact', true)]).toEqual([{ width: 366, height: 306 }, { width: 366, height: 378 }, { width: 240, height: 184 }]);
  expect(placeHud(DEFAULT_SETTINGS.hud, one, true)).toEqual({ x: 1530, y: 632, width: 366, height: 378 });
});
test('switching look-ahead grows and shrinks the window upward from its anchored corner, in either view', () => {
  expect(resizeKeepingCorner({ x: 1530, y: 704, width: 366, height: 306 }, 'large', 'bottom-right', one[0]!, true)).toEqual({ x: 1530, y: 632, width: 366, height: 378 });
  expect(resizeKeepingCorner({ x: 1530, y: 632, width: 366, height: 378 }, 'large', 'bottom-right', one[0]!, false)).toEqual({ x: 1530, y: 704, width: 366, height: 306 });
  expect(resizeKeepingCorner({ x: 1530, y: 632, width: 366, height: 378 }, 'compact', 'bottom-right', one[0]!, true)).toEqual({ x: 1656, y: 826, width: 240, height: 184 });
});
test('a position saved while look-ahead is on brings the window back with the same bottom edge', () => { // Review Focus 4
  const dropped = { x: 100, y: 228, width: 366, height: 378 }; const saved = savedPosition(dropped, 'large', true); expect(saved).toEqual({ x: 100, y: 300 });
  const back = placeHud({ ...DEFAULT_SETTINGS.hud, ...saved }, one); expect(back.y + back.height).toBe(dropped.y + dropped.height);
  expect(placeHud({ ...DEFAULT_SETTINGS.hud, ...saved }, one, true)).toEqual(dropped);
  expect(savedPosition({ x: 24, y: 856, width: 240, height: 154 }, 'compact', false)).toEqual({ x: 24, y: 856 });
});
```
`hudMenu.test.ts`: in the order test, insert `'Look-ahead'` after `'Hold effects stay on after a double press'`. Add:
```ts
test('the Look-ahead item follows the latch, shows whether it is on and sends setLookAhead', () => {
  const sent: AppCommand[] = []; const on = hudMenuTemplate(sanitizeSettings(null), displays, (c) => sent.push(c), undefined, undefined, undefined, true);
  const l = on.filter((i) => i.type !== 'separator').map((i) => i.label); expect(l.indexOf('Look-ahead')).toBe(l.indexOf('Hold effects stay on after a double press') + 1);
  const item = on.find((i) => i.label === 'Look-ahead')!; expect(item).toMatchObject({ type: 'checkbox', checked: true }); (item.click as () => void)();
  const off = menu(); expect(off.find('Look-ahead').checked).toBe(false); off.click(off.find('Look-ahead'));
  expect([...sent, ...off.sent]).toEqual([{ cmd: 'setLookAhead', on: false }, { cmd: 'setLookAhead', on: true }]);
});
```
`tray.test.ts`: in the first test, the expected labels get `'', 'Look-ahead'` after `'Open the recordings folder'`. Add:
```ts
test('the tray item shows look-ahead and switches it', () => {
  const lookAhead = { bars: 2, frames: 192000, heardFrame: 0, heardMoves: true, grid: null, sampleRate: 48000, at: 0 } as const;
  const onMenu = buildTrayMenu({ ...playing(), engine: { ...playing().engine!, lookAhead } }, true);
  expect(onMenu.find((i) => i.label === 'Look-ahead')).toMatchObject({ type: 'checkbox', checked: true, command: { cmd: 'setLookAhead', on: false } });
  expect(buildTrayMenu(playing(), true).find((i) => i.label === 'Look-ahead')).toMatchObject({ checked: false, command: { cmd: 'setLookAhead', on: true } });
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/unit/main/hudPlacement.test.ts tests/unit/main/hudMenu.test.ts tests/unit/main/tray.test.ts`. Expected: fail, because `hudSize` and `savedPosition` are missing and there is no Look-ahead item.

- [ ] **Step 3: Implement.**
  - `hudPlacement.ts`: `hudSize` adds `LOOK_AHEAD_GROWTH_PX[view]` to the height when on. `placeHud` places a saved `x, y` at `y − growth` with the taller size; the anchor uses `hudSize`. `resizeKeepingCorner` uses `hudSize(to, lookAhead)`. `savedPosition` returns `{ x, y: y + growth }` when on.
  - `hudWindow.ts`: add a field `lookAhead = false`. Subscribe with `bus.on('app', (s: AppState) => this.followLookAhead(lookAheadOn(s.engine)))`. On a change it calls `moveTo(resizeKeepingCorner(bounds, view, corner, workArea, on))` and saves nothing. `create`, `replace` and the view change in `follow` pass `this.lookAhead`. `savePosition` sends `savedPosition(bounds, view, this.lookAhead)`. `popupMenu` passes `lookAheadOn(this.bus.appState.engine)` as the 7th argument. The item goes right after "Hold effects stay on after a double press".
  - `tray.ts`: the group described above.

- [ ] **Step 4: Run.** `npm run typecheck && npm test`.

- [ ] **Step 5: Commit.** `git add src/main/hudPlacement.ts src/main/windows/hudWindow.ts src/main/tray.ts tests/unit/main/hudPlacement.test.ts tests/unit/main/hudMenu.test.ts tests/unit/main/tray.test.ts`. Message: "Grow the HUD upward while look-ahead is on, and put a Look-ahead switch in the HUD menu and the tray".

---

## Task 2.5: The switch in main and in the settings window (Wave 2)

**Files:**
- Create: `src/main/lookAhead.ts`, `tests/unit/main/lookAhead.test.ts`
- Modify: `src/main/index.ts`, `src/renderer/settings/sections/loops.tsx`
- Test: `tests/unit/renderer/settingsSections.test.ts`

**Interfaces:**
- Consumes: `AppCommand` `setLookAhead`, `EngineCommand` `lookAhead`, `lookAheadOn`, `Settings.lookAhead`, `LOOK_AHEAD_BARS` (Task 1).
- Produces: `attachLookAhead(bus: Pick<Bus, 'on' | 'engineCommand'>, log: (line: string) => void): void`, `LOOK_AHEAD_RESTART_LINE`, and the settings controls `loops-lookahead` (switch) and `loops-lookahead-bars` (choice `'1' | '2' | '4'`).

- [ ] **Step 1: Write the failing tests.**
`tests/unit/main/lookAhead.test.ts`:
```ts
function fakeBus() { const e = new EventEmitter(); const sent: EngineCommand[] = []; return Object.assign(e, { sent, engineCommand: (c: EngineCommand) => void sent.push(c) }); }
const engine = (bars: number) => ({ lookAhead: { bars } }) as unknown as EngineState;
test('the switch command reaches the engine', () => {
  const bus = fakeBus(); attachLookAhead(bus as never, () => {});
  bus.emit('command', { cmd: 'setLookAhead', on: true }); bus.emit('command', { cmd: 'setLookAhead', on: false }); bus.emit('command', { cmd: 'toggleHud' });
  expect(bus.sent).toEqual([{ cmd: 'lookAhead', on: true }, { cmd: 'lookAhead', on: false }]);
});
test('an engine that goes while look-ahead is on gives one log line; one switched off first gives none', () => {
  const bus = fakeBus(), lines: string[] = []; attachLookAhead(bus as never, (l) => lines.push(l));
  bus.emit('engine', engine(2), false); bus.emit('engine', null, false); bus.emit('engine', null, false); expect(lines).toEqual([LOOK_AHEAD_RESTART_LINE]);
  bus.emit('engine', engine(2), false); bus.emit('engine', engine(0), false); bus.emit('engine', null, false); expect(lines).toHaveLength(1);
  expect(LOOK_AHEAD_RESTART_LINE).toBe('Look-ahead went off: the audio engine started again, and its tape is empty');
});
```
`settingsSections.test.ts`:
```ts
test('Loops and effects: the Look-ahead switch follows the engine, the length follows the settings', () => {
  const lookAhead = { bars: 2, frames: 192000, heardFrame: 0, heardMoves: true, grid: null, sampleRate: 48000, at: 0 };
  const on = render('loops', { settings: sanitizeSettings({ lookAhead: { bars: 4 } }), state: { ...STATE, engine: { ...STATE.engine, lookAhead } } as never });
  expect(tag(on, 'loops-lookahead')).toContain('aria-checked="true"'); expect(selected(on, 'loops-lookahead-bars')).toBe('4');
  expect(options(on, 'loops-lookahead-bars')).toEqual([['1', '1 bar'], ['2', '2 bars'], ['4', '4 bars']]);
  const off = render('loops'); expect(tag(off, 'loops-lookahead')).toContain('aria-checked="false"'); expect(selected(off, 'loops-lookahead-bars')).toBe('2');
  expect(tag(render('loops', { state: { ...STATE, engine: null } as never }), 'loops-lookahead')).toContain('disabled');
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/unit/main/lookAhead.test.ts tests/unit/renderer/settingsSections.test.ts`. Expected: fail, because the module and the controls are missing.

- [ ] **Step 3: Implement.**
  - `src/main/lookAhead.ts`: on a `'command'` with `cmd === 'setLookAhead'`, call `bus.engineCommand({ cmd: 'lookAhead', on: c.on })`. On `'engine'` it keeps `wasOn = lookAheadOn(s)`. When `s === null` and `wasOn`, it logs `LOOK_AHEAD_RESTART_LINE` once and sets `wasOn = false`.
  - `index.ts`: `attachLookAhead(bus, (line) => log.write('info', line))` right after `keeper.start()`.
  - `loops.tsx`: add `<h2>Look-ahead</h2>` and a `group` after the existing group, holding:
    - `<Toggle label="Look-ahead" … on={lookAheadOn(state?.engine)} disabled={!state?.engine} testId="loops-lookahead" onChange={(on) => send({ cmd: 'setLookAhead', on })} />`, with the note: "Plays Spotify a few bars late on purpose and shows the coming bars at the top of the HUD, so you can time a move to land where the picture changes. Switching it on plays the last bars again once, on the beat. It is off each time MiniDJ starts."
    - `<Choice label="How far ahead" … value={String(settings.lookAhead.bars)} options={[['1','1 bar'],['2','2 bars'],['4','4 bars']]} testId="loops-lookahead-bars" onChange={(v) => patch({ lookAhead: { bars: Number(v) as LookAheadBars } })} />`, with the note: "A new length takes effect the next time you switch look-ahead on."

- [ ] **Step 4: Run.** `npm run typecheck && npm test`.

- [ ] **Step 5: Commit.** `git add src/main/lookAhead.ts src/main/index.ts src/renderer/settings/sections/loops.tsx tests/unit/main/lookAhead.test.ts tests/unit/renderer/settingsSections.test.ts`. Message: "Switch look-ahead from the menus and the settings window, choose how far ahead, and log when an engine restart turns it off".

---

## Task 3.1: The core measures and reports; the columns reach the HUD's window (Wave 3)

**Files:**
- Modify: `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/host.ts`, `src/main/bus.ts`, `src/main/windows/uiLink.ts`
- Test (create): `tests/unit/engine/coreLookAhead.test.ts`. Modify: `tests/unit/main/bus.test.ts`, `tests/unit/main/uiLink.test.ts`

**Interfaces:**
- Consumes: `LoopDeck.setLookAhead/toggleLookAhead/lookAhead` (2.1), `BandColumns` (2.2), `parseColumnBatch`, `appendColumns`, `isLookAheadBars`, `CoreLookAhead`, `LookAheadState`, `EngineBridge.sendColumns` (Task 1).
- Produces: `ToCore` `{ t: 'lookAhead'; on: boolean }`, `ToCore` tape `lookAheadBars?`, `FromCore` state `lookAhead: CoreLookAhead; columns: ColumnBatch | null`, `EngineState.lookAhead` filled by the host with `at: Date.now()`, bus event `'columns'`, and UI IPC `ui:columns`.

- [ ] **Step 1: Write the failing tests.** In `coreLookAhead.test.ts`, copy the helpers from `tests/unit/engine/core.test.ts` lines 10–12 and 21–23 (`SR`, `run`, `feeder`, `runBlocks`, `states`, `g120`).
```ts
test('the state carries the deck look-ahead, the grid and the sample rate', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
  core.handle({ t: 'grid', grid: g120 }); run(core, 5, f.feed); core.handle({ t: 'lookAhead', on: true });
  const s = states(run(core, 2, f.feed).msgs).at(-1)!;
  expect(s.lookAhead).toMatchObject({ bars: 2, frames: 192000, heardMoves: true, grid: g120, sampleRate: 48000 }); expect(s.lookAhead.heardFrame).toBe(s.frames - 192000);
  expect(s.tape.behindMs).toBe(4000);
  core.handle({ t: 'lookAhead', on: false }); expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.lookAhead.bars).toBe(0);
});
test('the look_ahead key toggles with the length from the tape settings; a bad length is ignored with its message', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 9, f.feed);
  core.handle({ t: 'tape', loopEnd: 'rejoin', holdLatch: false, lookAheadBars: 4 }); core.handle({ t: 'tape', loopEnd: 'continue', holdLatch: true, lookAheadBars: 3 } as never);
  core.handle({ t: 'action', ev: { id: 'look_ahead', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'look_ahead', phase: 'up' } });
  expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.lookAhead).toMatchObject({ bars: 4, frames: 384000 });
  core.handle({ t: 'action', ev: { id: 'catch_up', phase: 'down' } }); expect(states(run(core, 0.1, f.feed).msgs).at(-1)!.lookAhead.bars).toBe(0);
  expect(() => core.handle({ t: 'lookAhead' } as never)).not.toThrow();
});
test('every column arrives once, numbered by its start frame, whatever the block size', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
  const ss = states(runBlocks(core, 1.2, 100, f.feed).msgs); const batches = ss.flatMap((s) => (s.columns ? [s.columns] : []));
  expect(batches[0]!.first).toBe(0);
  for (let i = 1; i < batches.length; i++) expect(batches[i]!.first).toBe(batches[i - 1]!.first + (batches[i - 1]!.bands.length / 3) * 480);
  expect(batches.reduce((n, b) => n + b.bands.length / 3, 0)).toBe(Math.floor(ss.at(-1)!.frames / 480));
});
test('the columns are measured before the music channel: a mute does not change them', () => {
  const bands = (mute: boolean) => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR });
    if (mute) core.handle({ t: 'action', ev: { id: 'music_mute', phase: 'down' } }); return states(run(core, 1, f.feed).msgs).flatMap((s) => s.columns?.bands ?? []); };
  expect(bands(true)).toEqual(bands(false));
});
```
`bus.test.ts`:
```ts
test('columns from the attached engine are checked and passed on; others are dropped', () => {
  const got: unknown[] = []; bus.on('columns', (b) => got.push(b)); const a = fakeEngine(); bus.attachEngine(a.wc);
  const b = { first: 0, columnFrames: 480, bands: [1, 2, 3] }; a.ipc('engine:columns', b); a.ipc('engine:columns', { ...b, bands: [1, 2] });
  const n = fakeEngine(); bus.attachEngine(n.wc); a.ipc('engine:columns', b); expect(got).toEqual([b]);
});
```
`uiLink.test.ts`:
```ts
test('columns go to every window showing a MiniDJ page at once, unthrottled', () => {
  const a = fakeWindow(), foreign = fakeWindow(); (foreign.wc as unknown as { url: string }).url = 'https://example.com/'; link.attach(a.wc); link.attach(foreign.wc); // the file's bus and link
  const b1 = { first: 0, columnFrames: 480, bands: [1, 1, 1] }, b2 = { first: 480, columnFrames: 480, bands: [2, 2, 2] };
  bus.emit('columns', b1); bus.emit('columns', b2);
  expect(a.sent.filter(([c]) => c === 'ui:columns').map(([, v]) => v)).toEqual([b1, b2]); expect(foreign.sent.some(([c]) => c === 'ui:columns')).toBe(false);
});
```

- [ ] **Step 2: Run them.** `npx vitest run tests/unit/engine/coreLookAhead.test.ts tests/unit/main/bus.test.ts tests/unit/main/uiLink.test.ts`. Expected: fail, because the state has no `lookAhead` and no columns, and there is no `'columns'` event.

- [ ] **Step 3: Implement.**
  - `protocol.ts`: the `ToCore` and `FromCore` additions listed under Interfaces.
  - `core.ts`: add fields `columns = new BandColumns(sampleRate)` and `lookAheadBars: LookAheadBars` (from the config's tape, 2 by default). In `process`, call `this.columns.process(outL, outR, frames)` right before `this.deck.process`. In `dispatch`: `'lookAhead'` calls `this.deck.setLookAhead(msg.on === true ? this.lookAheadBars : null)`. The `'tape'` message is ignored whole when `lookAheadBars` is present and fails `isLookAheadBars`; otherwise it keeps it. In `action`: `case 'look_ahead': if (down) this.deck.toggleLookAhead(this.lookAheadBars); return;`. `makeState` adds `lookAhead: { ...this.deck.lookAhead(), grid: this.grid, sampleRate: this.sampleRate }` and `columns: this.columns.take()`.
  - `host.ts`: add `let columns: ColumnBatch | null = null`. On each core state, `columns = appendColumns(columns, msg.columns)`, and `core.lookAhead = { ...msg.lookAhead, at: Date.now() }`. `send()` puts `lookAhead: core.lookAhead` in the state, then `if (columns) { bridge.sendColumns(columns); columns = null; }`. Add `case 'lookAhead': toCore({ t: 'lookAhead', on: c.on === true }); return;`. In `build()`, when a node is rebuilt (`core` is not null) and `core.lookAhead.bars > 0`, call `console.warn('engine: look-ahead went off: the audio processor started again, and its tape is empty')`.
  - `bus.ts`: `wc.ipc.on('engine:columns', (_e, v) => { const b = this.engine === wc ? parseColumnBatch(v) : null; if (b) this.emit('columns', b); })`.
  - `uiLink.ts`: in the constructor, `bus.on('columns', (b: ColumnBatch) => { for (const wc of this.windows) if (this.showsAppPage(wc)) wc.send('ui:columns', b); })`.

- [ ] **Step 4: Run.** `npm run typecheck && npm test`, then `npm run build && xvfb-run -a npx playwright test tests/app/engine.spec.ts tests/app/tape.spec.ts tests/app/loopSettings.spec.ts`. Expected: all pass, the engine unchanged without look-ahead.

- [ ] **Step 5: Commit.** `git add src/engine/protocol.ts src/engine/core.ts src/engine/host.ts src/main/bus.ts src/main/windows/uiLink.ts tests/unit/engine/coreLookAhead.test.ts tests/unit/main/bus.test.ts tests/unit/main/uiLink.test.ts`. Message: "The engine measures the coming bars and reports where it plays; the columns travel to the HUD on their own channel".

---

## Task 3.2: The strip on the HUD (Wave 3)

**Files:**
- Create: `src/renderer/hud/LookAheadStrip.tsx`, `tests/unit/renderer/hudLookAhead.test.ts`
- Modify: `src/renderer/hud/Hud.tsx`, `src/renderer/hud/main.tsx`, `src/renderer/hud/hud.css`, `src/preload/ui.ts`

**Interfaces:**
- Consumes: everything in Task 2.3; `lookAheadOn`, `LOOK_AHEAD_GROWTH_PX`, `ColumnBatch` (Task 1); `ui:columns` (Task 3.1, delivered once merged; the unit tests do not need it).
- Produces: `UiBridge.onColumns(cb: (b: ColumnBatch) => void): void`. `Hud` gains a prop `columns?: ColumnStore`. `LookAheadStrip(p: { view: 'compact' | 'large'; engine: AppEngineState; columns?: ColumnStore })`. Test ids `look-ahead-strip`, `look-ahead-caption`, `look-ahead-behind`, `look-ahead-canvas`, `hud-below`. CSS tokens `--bezel-edge`, `--bezel-top`, `--bezel-bottom`, `--screen`.

- [ ] **Step 1: Write the failing tests** (`hudLookAhead.test.ts`, using `markup`, `tag` and `text` from `./markup`):
```ts
const lookAhead = { bars: 2, frames: 192000, heardFrame: 0, heardMoves: true, grid: null, sampleRate: 48000, at: 0 };
const tape = (o = {}) => ({ loopBeats: 4, mode: 'delayed', rollBeats: null, exiting: false, behindMs: 4000, ...o });
const state = (view: 'large' | 'compact', engineExtra: object): AppState => ({ /* the tray test's state(true), with hud.view = view and an engine as tray.test's playing() */ ...engineExtra } as never);
const hud = (s: AppState) => markup(Hud, { state: s, bridge: {} as UiBridge, fallbackView: 'large', columns: new ColumnStore() });
test('off: no strip, nothing moved', () => { const h = hud(state('large', {})); expect(tag(h, 'look-ahead-strip')).toBe(''); expect(tag(h, 'hud-below')).toMatch(/top:0[;"]/); });
test('on, large: the caption with the length in force and the time behind, everything below the header 72 px lower', () => {
  const h = hud(state('large', { lookAhead, tape: tape() }));
  expect(text(h, 'look-ahead-caption')).toBe('LOOK-AHEAD · 2 BARS'); expect(text(h, 'look-ahead-behind')).toBe('−4.0 s');
  expect(tag(h, 'hud-below')).toContain('top:72px'); expect(tag(h, 'look-ahead-canvas')).toContain('height="38"');
});
test('on, compact: a 30 px strip without a caption', () => {
  const h = hud(state('compact', { lookAhead, tape: tape() })); expect(tag(h, 'look-ahead-strip')).not.toBe(''); expect(tag(h, 'look-ahead-caption')).toBe('');
  expect(tag(h, 'hud-below')).toContain('top:30px'); expect(tag(h, 'look-ahead-canvas')).toContain('height="18"');
});
test('during a loop the strip is dimmed', () => { expect(tag(hud(state('large', { lookAhead, tape: tape({ mode: 'loop' }) })), 'look-ahead-strip')).toContain('data-dim="true"'); });
```
(Write the `state` helper out in full, following `tests/unit/main/tray.test.ts`'s `state` and `playing`, with `engine: { ...playing().engine, ...engineExtra }` and `hud: { view, opacity: 0.94 }`.)

- [ ] **Step 2: Run it.** `npx vitest run tests/unit/renderer/hudLookAhead.test.ts`. Expected: fail, because there is no strip and no `hud-below`.

- [ ] **Step 3: Implement.**
  - `preload/ui.ts`: `onColumns: (cb) => void ipcRenderer.on('ui:columns', (_e, b: ColumnBatch) => cb(b))`.
  - `main.tsx`: `const columns = new ColumnStore(); bridge.onColumns((b) => columns.add(b));`, then pass `columns` to `Hud`.
  - `Hud.tsx`: compute `on = lookAheadOn(engine)` and `shift = on ? LOOK_AHEAD_GROWTH_PX[view] : 0`. Everything except the band, the light, the title, the badge, the view toggle and the first rule goes inside `<div className="el" data-testid="hud-below" style={{ left: 0, right: 0, top: shift, height: 0 }}>`. Children keep their coordinates. While `on`, render `<LookAheadStrip view={view} engine={engine} columns={p.columns} />` before the wrapper.
  - `LookAheadStrip.tsx`:
    - Root: `<div className="el la-strip" data-testid="look-ahead-strip" data-dim={stripDimmed(engine.tape?.mode)}>`.
    - Large view only: a caption `Text` at `STRIP.large.captionY` with the label style, size 11, at `x = labelX` (test id `look-ahead-caption`, `lookAheadCaption(bars)`). Then an amber size-12 `Text` with `right = 366 − behindRight` (test id `look-ahead-behind`, `behindText(engine.tape?.behindMs ?? 0)`).
    - A bezel `div.la-bezel` at `top: bezelTop`, `left/right: bezelSide`, holding `div.la-screen` with `<canvas data-testid="look-ahead-canvas" height={canvasHeight}>`.
    - A `requestAnimationFrame` loop, started in `useEffect` and cancelled on unmount. Each frame it reads the latest engine state from a ref. It takes `now = steadyNow(prev, stripNow(lookAhead, Date.now()), sampleRate)` and `range = stripRange(now, frames)`. It sizes the canvas to `clientWidth × devicePixelRatio`. For each CSS pixel, when `columns.peak(...pixelFrames(x, w, range), out)`, it fills the three centred bars from `bandHeights(out, canvasHeight / 2 − 3)` in `--hot`, `--amber` and `--ivory` (read once with `getComputedStyle`), at `PAST_ALPHA` left of `nowX(w)`. Then it draws the `beatMarks(lookAhead.grid, range.from, range.to)`: bars as 2 px `--hot` full height, beats as 1 × 4 px ivory at 0.55 alpha top and bottom. Last comes the 2 px ivory now line at `nowX(w)` with a 10 × 6 px triangle at the top.
  - `hud.css`: add the four tokens to `:root`. Add `.hud .la-bezel { box-sizing: border-box; padding: 3px; border: 1px solid var(--bezel-edge); border-radius: 7px; background: linear-gradient(var(--bezel-top), var(--bezel-bottom)); }`, `.hud .la-screen { border-radius: 4px; background: var(--screen); box-shadow: inset 0 2px 6px #000d, inset 0 0 0 1px #000; overflow: hidden }` (with the two shadow colours as tokens too), `.hud .la-screen canvas { display: block; width: 100% }`, and `.hud .la-strip[data-dim='true'] .la-screen { opacity: 0.45 }`.

- [ ] **Step 4: Run.** `npm run typecheck && npm test`, then `npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts tests/app/hudEffects.spec.ts tests/app/liveMark.spec.ts`. Expected: all pass, and the layout is unchanged with look-ahead off.

- [ ] **Step 5: Commit.** `git add src/renderer/hud/LookAheadStrip.tsx src/renderer/hud/Hud.tsx src/renderer/hud/main.tsx src/renderer/hud/hud.css src/preload/ui.ts tests/unit/renderer/hudLookAhead.test.ts`. Message: "Show the coming bars in a framed strip at the top of the HUD, scrolling at screen rate".

---

## Task 4.1: Linux app tests (Wave 4)

**Files:**
- Create: `tests/app/lookAhead.spec.ts`. A bug the tests find is fixed where it lies and named in the report.

**Interfaces:**
- Consumes: everything above. `LOOK_AHEAD_RESTART_LINE` comes from `src/main/lookAhead.ts`, and `testSignal` from `tests/support/wav` (steady tones: no tempo, so 2 bars is 4 s).

- [ ] **Step 1: Write the tests.** Each one launches with `launchApp({ fakeCapture: wav })`, waits for `input.status === 'ok'` (timeout 10000) and closes in `finally`. `HUD` is the main-process lookup of the HUD window, as in `hud.spec.ts`. `la = async () => (await h.engineState())?.lookAhead`.
```ts
test('look-ahead: it starts off; the switch, the key and the catch-up key turn it on and off', async () => {
  expect((await la())?.bars).toBe(0);
  await h.main('__minidj.bus.command({ cmd: "setLookAhead", on: true })');
  await expect.poll(async () => (await h.engineState())?.tape?.behindMs, { timeout: 10000 }).toBe(4000); expect((await la())?.bars).toBe(2);
  await tap(h, 'look_ahead'); await expect.poll(async () => (await la())?.bars, { timeout: 5000 }).toBe(0);
  expect((await h.engineState())?.tape).toMatchObject({ mode: 'delayed', behindMs: 4000 });
  await tap(h, 'look_ahead'); await expect.poll(async () => (await la())?.bars, { timeout: 5000 }).toBe(2);
  await new Promise((r) => setTimeout(r, 2000)); expect((await h.engineState())?.tape?.behindMs).toBe(4000);
  await tap(h, 'catch_up'); await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 5000 }).toBe('live'); expect((await la())?.bars).toBe(0);
});
test('look-ahead: the HUD grows 72 px upward while it is on, shows the coming bars and the length in force, and shrinks back', async () => {
  // bounds() = HUD.getBounds(); the bottom edge (y + height) stays put throughout.
  // On: [366, 378]; strip visible; caption 'LOOK-AHEAD · 2 BARS'; behind '−4.0 s'; screenshot test-results/hud-look-ahead.png.
  // The canvas right of now has lit pixels: poll look-ahead-canvas.evaluate(count of pixels with alpha > 0 in x > 0.4 × width) > 100.
  // patchSettings lookAhead.bars 4: the caption stays '2 BARS'. Off: [366, 306], the strip gone. On: '4 BARS', '−8.0 s' (poll 15000).
  // toggleHudView: [240, 184], no caption; off: [240, 154].
});
test('look-ahead: an engine started again turns it off, says so in the log, and the HUD shrinks back', async () => {
  test.setTimeout(90000); // on, then ENGINE.webContents.forcefullyCrashRenderer(); poll input ok again (20000), lookAhead.bars 0, HUD [366, 306];
  // poll readFileSync(join(h.userData, 'minidj.log'), 'utf8') toContain(LOOK_AHEAD_RESTART_LINE) (timeout 10000).
});
test('look-ahead: the settings keep the length but not the switch', async () => {
  test.setTimeout(90000); // patch bars 4, switch on; close({ keepData: true }); launch again with env MINIDJ_USER_DATA = first.userData;
  // settings.get().lookAhead is { bars: 4 }; after input ok and 3 s more, lookAhead.bars is 0 and the HUD is [366, 306]; close, then removeData().
});
```
Write each commented test out in full with these exact values. Copy `tap` from `tests/app/loopSettings.spec.ts` line 7.

- [ ] **Step 2: Run.** `npm run build && xvfb-run -a npx playwright test tests/app/lookAhead.spec.ts`. Expected: pass. A failure is a bug in Waves 1 to 3: fix it, add a unit test for it in the owning task's test file, and run again.

- [ ] **Step 3: Run everything.** `npm run check`. Expected: all green.

- [ ] **Step 4: Commit.** `git add tests/app/lookAhead.spec.ts` and any fixed files. Message: "Test look-ahead in the running app: the switches, the HUD's growth and strip, an engine restart and the saved length".

---

## Task 4.2: The Windows runner test (Wave 4)

**Files:**
- Modify: `tests/app/windows-e2e.spec.ts`, `.github/workflows/windows.yml`

**Interfaces:**
- Consumes: `AppCommand` `setLookAhead`; the e2e file's `spawnHelper`, `toneStarted`, `launchApp`, `engineNow`, `probe440`, `runHelperAsync`, `jobHelper`, `loudestBetween`, `say`, `closeLeftOpen`, `managed`.

- [ ] **Step 1: Write the test** after "a routed app plays through MiniDJ", following that test's set-up (routed `minidj-helper.exe`, `MINIDJ_INPUT_MATCH: 'CABLE Output'`):
```ts
test('look-ahead on: a routed tone that stops plays on through MiniDJ for 2 bars (4 s without a tempo), then stops; off, it stops at once', async () => {
  test.skip(!managed, 'the declined leg: MiniDJ may not use the cable');
  test.setTimeout(150000);
  // tone A (spawnHelper test tone 440 Hz 120 s); launch; input ok (30000); probe440 > -45 (15000).
  // setLookAhead on; poll tape.behindMs === 4000 (10000); wait 5 s so the 4 s behind are all tone.
  // Record Scream: runHelperAsync(['test','gaps','--loopback','Scream','--hz','440','--seconds','14','--window-ms','20'], 60000, jobHelper); sleep 1500;
  // killedAt = Date.now(); tone A killed. Wait for the recording; r = its GapRecording.
  // expect(loudestBetween(r, killedAt + 500, killedAt + 2000).db).toBeGreaterThan(-45)   (heard: 2 s before the 4 s end)
  // expect(loudestBetween(r, killedAt + 6000, killedAt + 9000).db).toBeLessThanOrEqual(-45) (silent: 2 s after it)
  // setLookAhead off; tap catch_up; poll tape.mode === 'live'; tone B (a second spawnHelper); probe440 > -45 (30000).
  // Record again (14 s), sleep 1500, kill tone B: expect(loudestBetween(r2, killedAt2 + 2000, killedAt2 + 9000).db).toBeLessThanOrEqual(-45).
  // say() each level; close in finally with closeLeftOpen; kill both tones in finally.
});
```
Write it out in full with these exact values.

- [ ] **Step 2: Update `.github/workflows/windows.yml`.**
  - In "Check which tests ran", add `$lookAhead = 'look-ahead on: a routed tone that stops plays on through MiniDJ for 2 bars (4 s without a tempo), then stops; off, it stops at once'`. Add `$lookAhead` to the `fresh` and `preinstalled` `$passed` lists after `$routed`. Change the `declined` `$skipped` from 17 to 18.
  - "Test the installed app": `timeout-minutes: 67` → `70`, and its comment's "about 61 minutes" → "about 63.5".
  - The job: `timeout-minutes: 225` → `228`, and its comment's sums 213 / 212 / 184 → 216 / 215 / 184.

- [ ] **Step 3: Check locally.** Run `npm run typecheck`, then `npx playwright test --config playwright.e2e.config.ts --list | grep "look-ahead on:"`. Expected: the test is listed once. It runs only on the Windows runner. The controller records its run numbers in `docs/windows-proofs.md` after the next run.

- [ ] **Step 4: Commit.** `git add tests/app/windows-e2e.spec.ts .github/workflows/windows.yml`. Message: "Test look-ahead on the Windows runner: a stopped tone plays on for the look-ahead length with it on, and stops at once with it off".

---

## Task 4.3: Documents (Wave 4)

**Files:**
- Modify: `README.md`, `docs/preview-checklist.md`, `docs/windows-proofs.md`

- [ ] **Step 1: README.** Add a subsection "### Look-ahead: seeing the coming bars" under "## Loops and effects", after "### The tempo, and songs without one". In plain words it says:
  - what it does, where the switch is (the HUD menu, the tray, Settings → Loops and effects, and any key you give "Look-ahead on / off");
  - 1, 2 or 4 bars, 2 by default, 4, 8 or 16 s without a tempo;
  - that switching on plays the last bars again once, on the beat;
  - how to read the strip (red bass outside, amber mids, ivory highs inside, the white line is now, red lines are bars and may not fall on the "one");
  - that the HUD grows upward while it is on;
  - that off, it catches up in the next gap, or at once with Catch up (Enter + `-`), which also switches it off;
  - that it is off at every start and after an engine restart;
  - that if MiniDJ closes or crashes, Spotify comes back on the speakers at the live point, a few seconds ahead of what you heard.
  
  Add the subsection to the Contents list.
- [ ] **Step 2: Checklist.** Add "## Look-ahead" after "## Loops and effects (keypad needed)", with checkbox items in the file's style:
  - switch on and off on real songs (the repeat lands on the beat, no click);
  - time a filter sweep to a drop you see coming in the strip;
  - read the strip over a game at your usual opacity;
  - Go Live with look-ahead on (friends hear what you hear);
  - the HUD grows upward and back without jumping, in both views and both corners;
  - Catch up switches it off.
- [ ] **Step 3: Proofs.** Add "## Look-ahead" to `docs/windows-proofs.md`: "Not yet run. The runner test 'look-ahead on: …' (its full name) will be recorded here with its run numbers after the first run on the runner."
- [ ] **Step 4: Check.** `npm test` (the documents' own checks, if any, stay green). Read each new paragraph once for plain words and for any model name.
- [ ] **Step 5: Commit.** `git add README.md docs/preview-checklist.md docs/windows-proofs.md`. Message: "Explain look-ahead to the owner and friends, and list what to try on the real PC".

---

## Spec coverage

| Spec point | Task |
|---|---|
| One switch, off at every start, 1/2/4 bars, default 2, length saved and not the switch, version 2 | 1, 2.5, 4.1 |
| Switching on: next beat, crossfaded, fallback beats without a tempo, no repeat when already behind, after a loop when back on the tape | 2.1 |
| While on: no gap catch-up, returns to the look-ahead point, carry on unchanged | 2.1 |
| Switching off: gap catch-up back; the catch-up key catches up and switches off | 2.1, 3.1, 4.1 |
| A new length while on waits for the next switch-on; the strip shows the length in force | 2.1, 3.2, 4.1 |
| Engine restart turns it off, the menu shows off, the log says why | 2.5, 3.1, 4.1 |
| Menu items (HUD menu, tray), settings group, `look_ahead` action | 1, 2.4, 2.5 |
| Columns: 10 ms, three bands, −60..0 dBFS bytes, numbered by start frame, before the channel, no allocation, under 1 % | 2.2, 3.1 |
| The state carries the new columns, the heard position and the grid; main passes columns; the HUD keeps 90 s | 1, 3.1, 2.3, 3.2 |
| The strip's place, size (72 / 30 px), frame, caption, content, marks, opacity, hold-still during loops, screen-rate scrolling | 2.3, 2.4, 3.2, 4.1 |
| Windows runner proof; owner's checklist; README; proofs placeholder | 4.2, 4.3 |
| Routing, guard, fail-open, recording and Go Live unchanged | no task touches them |
