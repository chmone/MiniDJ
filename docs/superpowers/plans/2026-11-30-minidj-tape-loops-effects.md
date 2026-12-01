> Task 1 (the tape and the beat grid) was built from this plan; Tasks 2 to 11 are replaced by 2026-12-01-minidj-loops-effects.md, which builds on the design 2026-12-01-minidj-loops-effects-design.md.

# MiniDJ Tape, Beat Following, Loops and Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 1 step 5: MiniDJ keeps the last ninety seconds of Spotify on a tape, follows its beat, and plays loops, loop rolls, brake, catch-up, echo, reverb, filter sweeps and a bass kill from the keypad's Enter layer, each switched in and out on the beat and without clicks.

**Architecture:** All sound work stays in plain TypeScript under `src/dsp/`, unit-tested offline. The audio worklet's `EngineCore` gains a chain: input → `LoopDeck` (which writes the live input to a 90 s `Tape` and plays live, loop, roll, delayed or braking heads from it) → the existing `MusicChannel` (EQ, filter, fader) → `MusicFx` (bass kill, sweeps, echo, reverb) → program bus. An `OnsetDetector` in the worklet turns the live input into onset strengths and writes them to a shared ring; a `BeatTracker` in its own worker reads them, and its beat grid comes back to the core through the engine host. Keys: an Enter layer of assignments, reported by the existing hook with the Enter modifier.

**Tech Stack:** As before (Electron 45.5.0, TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`, sections 5 "Loops and effects on Spotify" and "How controls feel", 7 "The tape: loops, brake and beat following" and "Audio engine", 9 (tests), 13 (decisions). Earlier plans: `2026-11-27-minidj-core.md`, `2026-11-27-minidj-windows.md`, `2026-11-30-minidj-preview-follow-ups.md` (their amendments hold).

## Global Constraints

- The engine runs at 48000 Hz; one render quantum is 128 frames. Frame positions are counted from the core's start, the same clock for the tape, the onsets and the beat grid.
- The tape holds the last **90 s** of the Spotify channel's incoming sound, before EQ and effects. EQ, filter and effects come after it, so they act on a loop.
- **Loop lengths** run from **1/8 to 8 beats**, in powers of two, **default 4**. Loop rolls: **1, 1/2 and 1/4 beat**, held; they always rejoin.
- **Rejoin** (default) and **Continue** are the two loop-end behaviours (setting `loopEnd`). Continue may fall at most **60 s** behind, then rejoins by itself; it catches up by itself at the next quiet gap in the live input, or at once on the catch-up key.
- **Brake** slows to a stop over about **one beat**; bringing it back rejoins live on the beat.
- Without a confident tempo, loops and effects use fixed times: one "beat" is **0.5 s**, loops end where the key was pressed, and the HUD shows no tempo.
- Every control change, loop, effect and transition is click-free: no discontinuity in the sound. Effects with tails (echo, reverb) ring out after release.
- The Enter layer (keypad Enter held, then a key), defaults: `4` loop on/off, `5`/`6` halve/double, `1`/`2`/`3` roll 1, 1/2, 1/4 beat, `7` low-pass sweep (held), `9` high-pass sweep (held), `8` echo (held), `0` reverb (held), `.` brake (toggle), `+` bass kill (held), `-` catch up, `/` and `*` none. Tapping Enter alone still toggles the filter, on release, only if no other keypad key was pressed while it was down and it was held under 0.5 s.
- A setting (`holdLatch`, off by default) makes a hold effect stay on after a quick double press, until pressed again.
- The beat tracker runs off the audio thread. The HUD shows the tempo only when the tracker is confident.
- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy (unchanged). Test hooks only in test mode (`MINIDJ_TEST=1`). App tests launch through `tests/support/launch.ts`, keep at least about 2 s of timing margin, and close the app in `finally`. Documents in plain words; runner results in `docs/windows-proofs.md` with run numbers. Commit after every task with the session's attribution lines; never a model name. Nothing in `src/` imports a Windows-only module.
- Keep the audio thread allocation-free in steady state: no `new` or array/object literals inside `process()` paths, except the core's existing state messages.

## Review Focus

1. **The tempo changes or the tracker loses confidence while a loop runs.** Expected: the running loop keeps its length and content (it was cut when pressed); only the next loop, roll, echo time or brake uses the new grid. Pinned in Task 3.
2. **A key pressed on the Enter layer while Enter is released first** (Enter up before the layer key's up). Expected: the layer key's release still reaches the same action, so a held effect ends; Enter's release does not toggle the filter. Pinned in Task 7.
3. **Continue mode, then a loop that would take the delay past 60 s** (and a loop held so long that its stretch would have left the 90 s tape). Expected: the loop keeps playing from its own copy; at its end it rejoins live instead of continuing. Pinned in Task 3.
4. **Silence, noise or speech in, instead of music.** Expected: no confident tempo, no BPM on the HUD; loops and echo use the fixed 0.5 s beat; nothing jumps when confidence comes and goes. Pinned in Task 5.
5. **Every effect switched on and off over a steady tone, in every combination with a loop and with mute.** Expected: no discontinuity; a tail that rings into a mute is silenced by the mute's fade, not cut. Pinned in Tasks 6 and 8.

## File Structure

```
src/dsp/tape.ts           Tape: 90 s stereo ring with absolute frame positions, integer and interpolated reads
src/dsp/beatGrid.ts       BeatGrid type and grid arithmetic (nearest/next boundary, beat length, fallback)
src/dsp/crossfade.ts      raised-cosine ramp shared by the deck and the effects
src/dsp/loopDeck.ts       LoopDeck: live / loop / roll / delayed / brake heads over the tape; LoopDeckState
src/dsp/beat/onset.ts     OnsetDetector: live input → onset strength every 256 frames
src/dsp/beat/tracker.ts   BeatTracker: onset strengths → tempo, beat phase, confidence
src/dsp/fx/echo.ts  src/dsp/fx/reverb.ts  src/dsp/fx/sweep.ts  src/dsp/fx/bassKill.ts
src/dsp/fx/latch.ts       HoldLatch: double-press latching of hold effects
src/dsp/fx/musicFx.ts     MusicFx: the four effects, their actions, latching and FxState
src/shared/actions.ts     the new action ids and labels
src/shared/settings.ts    musicEnterKeys, loopEnd, holdLatch
src/shared/state.ts       EngineState.tempo, .tape, .fx
src/keys/pressTracker.ts  the Enter layer
src/keys/table.ts         Enter captured whenever the layer has an assignment
src/engine/protocol.ts    EngineConfig.tape; ToCore grid/onsets/tape messages
src/engine/core.ts        the chain, routing of actions, onsets, grid
src/engine/beat.worker.ts the tracker's worker
src/engine/host.ts        onset ring, worker, grid forwarding
src/main/index.ts  src/main/bus.ts  src/main/windows/hudWindow.ts (menu items)  src/main/windows/guideWindow.ts
src/renderer/hud/Hud.tsx  src/renderer/hud/format.ts  src/renderer/guide/main.tsx
tests/support/rhythm.ts   generated drum patterns, and a WAV of one for the fake microphone
```

---

### Task 1: The tape and the beat grid

**Files:**
- Create: `src/dsp/tape.ts`, `src/dsp/beatGrid.ts`, `src/dsp/crossfade.ts`
- Test: `tests/unit/dsp/tape.test.ts`, `tests/unit/dsp/beatGrid.test.ts`

**Interfaces:**
- Produces: `class Tape { constructor(o: { seconds: number; sampleRate: number }); readonly capacity: number; readonly written: number; write(l: Float32Array, r: Float32Array, frames: number): void; has(frame: number, frames?: number): boolean; read(frame: number, l: Float32Array, r: Float32Array, frames: number, offset?: number): void; sample(channel: 0 | 1, position: number): number }`. `written` is the absolute frame position after the last write; `has(f, n)` is true when frames `[f, f + n)` are all still held (`f >= written - capacity && f + n <= written`); `read` copies held frames into `l`/`r` starting at `offset` (frames not held read as 0); `sample` interpolates a fractional position with 4-point cubic Hermite (0 where any needed frame is not held). No allocation after construction.
- Produces: `interface BeatGrid { periodFrames: number; anchorFrame: number; confident: boolean }`; `FALLBACK_BEAT_SECONDS = 0.5`; `beatFrames(grid: BeatGrid | null, beats: number, sampleRate: number): number` (the confident period × beats, else 0.5 s × beats); `nearestPoint(grid: BeatGrid, frame: number, spacingFrames: number): number` (the grid point `anchor + k·spacing` nearest to `frame`, ties to the later one); `nextPoint(grid, frame, spacingFrames): number` (the first point `>= frame`); `bpmOf(grid: BeatGrid, sampleRate: number): number` (= 60 · rate / period).
- Produces: `raisedCosine(i: number, n: number): number` — 0 at `i = 0`, 1 at `i >= n`, `(1 − cos(π·i/n)) / 2` between.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/dsp/tape.test.ts
import { expect, test } from 'vitest';
import { Tape } from '../../../src/dsp/tape';
const ramp = (from: number, n: number) => Float32Array.from({ length: n }, (_, i) => from + i);
test('the tape keeps the last 90 seconds by absolute position', () => {
  const t = new Tape({ seconds: 90, sampleRate: 48000 }); expect(t.capacity).toBe(90 * 48000);
  const small = new Tape({ seconds: 0.01, sampleRate: 48000 }); // 480 frames
  for (let f = 0; f < 1000; f += 100) small.write(ramp(f, 100), ramp(-f, 100), 100);
  expect(small.written).toBe(1000);
  expect(small.has(520, 480)).toBe(true); expect(small.has(519, 1)).toBe(false); expect(small.has(990, 11)).toBe(false);
  const l = new Float32Array(5), r = new Float32Array(5); small.read(998, l, r, 5);
  expect([...l]).toEqual([998, 999, 0, 0, 0]); expect([...r]).toEqual([-802, -801, 0, 0, 0]); // the right plane of the write at 900 holds -900 + i
});
test('a fractional position is interpolated, and a position not held reads silence', () => {
  const t = new Tape({ seconds: 1, sampleRate: 48000 }); t.write(ramp(0, 4800), ramp(0, 4800), 4800);
  expect(t.sample(0, 100.5)).toBeCloseTo(100.5, 6); expect(t.sample(1, 2000.25)).toBeCloseTo(2000.25, 6);
  expect(t.sample(0, 4799.5)).toBe(0); expect(t.sample(0, -3)).toBe(0);
});
// tests/unit/dsp/beatGrid.test.ts
import { expect, test } from 'vitest';
import { beatFrames, bpmOf, nearestPoint, nextPoint, type BeatGrid } from '../../../src/dsp/beatGrid';
const g: BeatGrid = { periodFrames: 24000, anchorFrame: 1000, confident: true };
test('grid arithmetic', () => {
  expect(nearestPoint(g, 49000, 24000)).toBe(49000); expect(nearestPoint(g, 60000, 24000)).toBe(49000); expect(nearestPoint(g, 61001, 24000)).toBe(73000);
  expect(nearestPoint(g, 61000, 24000)).toBe(73000); expect(nearestPoint(g, 500, 24000)).toBe(1000); expect(nearestPoint(g, 7100, 6000)).toBe(7000);
  expect(nextPoint(g, 49000, 24000)).toBe(49000); expect(nextPoint(g, 49001, 24000)).toBe(73000);
  expect(beatFrames(g, 4, 48000)).toBe(96000); expect(beatFrames({ ...g, confident: false }, 4, 48000)).toBe(96000 /* 4 × 0.5 s */);
  expect(beatFrames({ ...g, periodFrames: 23225.8 }, 0.125, 48000)).toBeCloseTo(2903.225, 3); expect(beatFrames(null, 1, 48000)).toBe(24000);
  expect(bpmOf(g, 48000)).toBe(120); expect(bpmOf({ ...g, periodFrames: 23225.8 }, 48000)).toBeCloseTo(124.0, 1);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/tape.test.ts tests/unit/dsp/beatGrid.test.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** the three modules (two `Float32Array` planes, a write index modulo capacity, `written` kept as a plain number).
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/dsp/tape.ts src/dsp/beatGrid.ts src/dsp/crossfade.ts tests/unit/dsp/tape.test.ts tests/unit/dsp/beatGrid.test.ts && git commit -m "Add the tape and the beat grid arithmetic"`

---

### Task 2: Test signals: clicks, tones and drum patterns

**Files:**
- Create: `tests/support/rhythm.ts`, `tests/unit/support/rhythm.test.ts`

**Interfaces:**
- Produces: `clickTrack(o: { frames: number; periodFrames: number; anchorFrame?: number; sampleRate?: number }): { l: Float32Array; r: Float32Array }` — a 1-frame impulse at every beat; the impulse of beat `k` (counting from the anchor, `k ≥ 0`) has height `0.2 + 0.001·k`, so a beat's place can be read back from its height.
- Produces: `drumPattern(o: { bpm: number; seconds: number; style: 'four' | 'house' | 'swing' | 'syncopated' | 'breaks'; sampleRate?: number; startSeconds?: number }): { l: Float32Array; r: Float32Array; beats: number[] }` — `beats` are the true beat times in seconds. Sounds: kick = a sine falling from 120 to 50 Hz, 150 ms decay, peak 0.8; snare = noise plus 190 Hz, 120 ms decay, peak 0.4; hat = noise above 7 kHz, 30 ms, peak 0.15; a deterministic noise source (a seeded linear congruential generator) so runs repeat. Styles: `four` kick every beat, hat on the off-beats; `house` as four plus snare on 2 and 4; `swing` kick on 1 and 3, snare on 2 and 4, hats on swung eighths (the off-beat at 2/3 of the beat); `syncopated` kick on 1, the "and" of 2 and the "and" of 3, snare on 2 and 4, straight eighth hats; `breaks` kick on 1 and the "and" of 3, snare on 2 and 4 with a ghost snare on the "a" of 4, sixteenth hats.
- Produces: `rhythmWav(path: string, bpm: number, seconds: number): void` — `drumPattern({ style: 'house' })` at 48 kHz, written with `writeWav` (for the fake microphone; Chromium loops the file, so `seconds` is a whole number of bars).

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from 'vitest';
import { clickTrack, drumPattern } from '../../support/rhythm';
test('a click track marks every beat with a height that says which beat it is', () => {
  const c = clickTrack({ frames: 100000, periodFrames: 24000, anchorFrame: 1000 });
  const at = [...c.l.keys()].filter((i) => c.l[i]! !== 0);
  expect(at).toEqual([1000, 25000, 49000, 73000, 97000]); expect(c.l[49000]).toBeCloseTo(0.202, 6); expect(c.r[97000]).toBeCloseTo(0.204, 6);
});
test('drum patterns are repeatable and their beats are where they say', () => {
  const a = drumPattern({ bpm: 120, seconds: 4, style: 'house' }), b = drumPattern({ bpm: 120, seconds: 4, style: 'house' });
  expect(a.l).toEqual(b.l); expect(a.beats).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
  let peak = 0; for (const x of a.l) peak = Math.max(peak, Math.abs(x)); expect(peak).toBeLessThan(1); expect(peak).toBeGreaterThan(0.5);
  expect(drumPattern({ bpm: 90, seconds: 4, style: 'swing', startSeconds: 0.25 }).beats[0]).toBe(0.25);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/support/rhythm.test.ts` — FAIL; **implement**; run again — PASS.
- [ ] **Step 3: Commit** — `git add tests/support/rhythm.ts tests/unit/support/rhythm.test.ts && git commit -m "Add generated clicks and drum patterns for the tape and tracker tests"`

---

### Task 3: The loop deck: loops, rolls, rejoin, continue and catch-up

The heart of the tape. Read design section 7 "The tape" before starting.

**Files:**
- Create: `src/dsp/loopDeck.ts`, `tests/unit/dsp/loopDeck.test.ts`

**Interfaces:**
- Consumes: `Tape`, `BeatGrid`, `beatFrames`, `nearestPoint`, `nextPoint`, `raisedCosine` (Task 1); `clickTrack` (Task 2, tests only).
- Produces:

```ts
export type LoopEnd = 'rejoin' | 'continue';
export const LOOP_BEATS = [0.125, 0.25, 0.5, 1, 2, 4, 8] as const;
export const SEAM_SECONDS = 0.005;      // the crossfade at every loop seam
export const SWITCH_SECONDS = 0.01;     // into a loop that started a little in the past; into live at a rejoin
export const CATCH_UP_SECONDS = 0.08;   // the catch-up key
export const GAP_CATCH_UP_SECONDS = 0.3; // catching up in a gap
export const GAP_DB = -50; export const GAP_SECONDS = 0.4; // a gap: live input under −50 dBFS RMS for 0.4 s
export const MAX_BEHIND_SECONDS = 60;
export interface LoopDeckState { loopBeats: number; mode: 'live' | 'loop' | 'roll' | 'delayed' | 'brake' | 'stopped'; rollBeats: number | null; exiting: boolean; behindMs: number }
export class LoopDeck {
  constructor(o: { sampleRate: number; tapeSeconds?: number /* default 90 */ });
  setGrid(grid: BeatGrid | null): void;
  setLoopEnd(end: LoopEnd): void;
  loopToggle(): void; halve(): void; double(): void;
  rollDown(beats: number): void; rollUp(beats: number): void;
  catchUp(): void;
  brakeToggle(): void;        // Task 4
  process(l: Float32Array, r: Float32Array, frames: number): void; // writes the live input to the tape, then replaces l/r with what plays
  state(): LoopDeckState;
}
```

**Behaviour** (the tests below pin each line; "now" is the frame position at the start of the next `process`, "p" the tape position playing now — `now` when live, `now − D` when delayed):

1. Live: output is the input, sample for sample.
2. `loopToggle()` from live or delayed: `L = round(beatFrames(grid, loopBeats))`. With a confident grid, `E = nearestPoint(grid, p, min(beatFrames(grid, 1), L))`; without one, `E = p`. The loop plays `[E − L, E)`. The state's `mode` is `loop` from the press on, also while it waits for `E` (`roll` likewise for a roll). If `E > p`, playback goes on until it reaches `E`, then wraps to `E − L`. If `E <= p`, it switches at once to `E − L + ((p − E) mod L)`, with a `SWITCH_SECONDS` crossfade from what was playing. The grid at the press decides; later grid changes do not move a running loop.
3. **Seams.** Every wrap, the first one included, crossfades over `SEAM_SECONDS` *before* the loop's start: during the last `seam` frames of a cycle (loop positions `[E − seam, E)`), the output blends from the loop's end to the material just before its start (`[E − L − seam, E − L)`), so the cycle begins exactly on `E − L`'s first frame and nothing at or after `E` is ever played. The deck copies `[E − L − seam, E)` into a buffer of its own as soon as it is on the tape, so a loop can run indefinitely.
4. `loopToggle()` while looping marks it `exiting`; a second press before the cycle ends cancels that. At the end of the current cycle: `rejoin` crossfades over the last `SWITCH_SECONDS` of the cycle from the loop to live, so the next cycle's first frame is live (D becomes 0); `continue` plays on from `E` with no crossfade (the delay D is then a whole number of cycles), unless D would exceed `MAX_BEHIND_SECONDS`, when it rejoins instead.
5. `halve()`/`double()` while not looping change `loopBeats` within `LOOP_BEATS`. While looping, `halve()` keeps the half of the loop that holds the play position; `double()` extends the loop backwards (`[E − 2L, E)`), if that stretch is still on the tape, and does nothing at 8 beats or when it is not. The play position never jumps.
6. `rollDown(b)` (b in 1, 0.5, 0.25): as a loop of `b` beats (quantised to `min(1 beat, b beats)`), replacing a loop that runs; `rollUp(b)` (the same `b`) exits at the end of the current roll cycle and always rejoins live, whatever `loopEnd` says. A second roll key pressed while one is held switches to it at once (from the current play position); releasing the first then does nothing.
7. `catchUp()`: when delayed (and not looping), a `CATCH_UP_SECONDS` crossfade to live at once; otherwise nothing.
8. When delayed, a live input under `GAP_DB` RMS for `GAP_SECONDS` starts a `GAP_CATCH_UP_SECONDS` crossfade to live, so the deck lands in the gap's silence.
9. `state().behindMs` is D in milliseconds (0 when live); `exiting` says a loop end is due; `rollBeats` is the held roll's length or null.

- [ ] **Step 1: Write the failing tests.** Helpers in the test file: `B = 24000` (a beat at 120 BPM); `grid = { periodFrames: B, anchorFrame: 0, confident: true }`; `feed(deck, l, r, from, to)` runs `process` in 128-frame blocks over input `[from, to)` and returns `{ l, r }` of the output, indexed from `from`; `clicksIn(out, from)` returns `[absolute position, height]` for every output sample above 0.1; `beatsOf(clicks)` maps those to `[Math.round(pos / B), Math.round((h - 0.2) * 1000)]` (output beat, input beat); `music(frames)` = `clickTrack` plus a 220 Hz sine of amplitude 0.05 on both channels (a click track alone is quieter than `GAP_DB` and would count as a gap); `sine`, `maxDelta`, `rmsDb` from `tests/support/measure.ts`. Where a test uses `music()`, `clicksIn` still finds only the clicks (the tone stays under 0.1).

```ts
const deck = (end: LoopEnd = 'rejoin') => { const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid(grid); d.setLoopEnd(end); return d; };
const at = (beats: number) => Math.round(beats * B);
test('a loop repeats the four beats that ended at the nearest beat, beat for beat', () => {
  const d = deck(); const c = clickTrack({ frames: at(31), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle();
  const out = feed(d, c.l, c.r, at(20.1), at(30));
  expect(beatsOf(clicksIn(out, at(20.1)))).toEqual([[21, 17], [22, 18], [23, 19], [24, 16], [25, 17], [26, 18], [27, 19], [28, 16], [29, 17]]);
  for (const [pos] of clicksIn(out, at(20.1))) expect(pos % B).toBe(0);
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4, exiting: false, behindMs: 0 });
});
test('a loop pressed just before a beat waits for it', () => {
  const d = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
  feed(d, c.l, c.r, 0, at(19.9)); d.loopToggle();
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(19.9), at(26)), at(19.9)))).toEqual([[20, 16], [21, 17], [22, 18], [23, 19], [24, 16], [25, 17]]);
});
test('every seam is click-free, even when the loop is not a whole number of cycles of a tone', () => {
  const d = deck(); const l = sine(437.3, 0.5, at(24)), r = l.slice();
  feed(d, l, r, 0, at(8.1)); d.loopToggle(); const out = feed(d, l, r, at(8.1), at(24));
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.3);
});
test('loop off rejoins live at the end of the cycle, on the beat', () => {
  const d = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle(); feed(d, c.l, c.r, at(20.1), at(21.5)); d.loopToggle();
  expect(d.state()).toMatchObject({ mode: 'loop', exiting: true });
  const out = feed(d, c.l, c.r, at(21.5), at(26));
  expect(beatsOf(clicksIn(out, at(21.5)))).toEqual([[22, 18], [23, 19], [24, 24], [25, 25]]);
  expect(out.l.subarray(at(24) - at(21.5))).toEqual(c.l.subarray(at(24), at(26)));
  expect(d.state()).toMatchObject({ mode: 'live', exiting: false, behindMs: 0 });
});
test('a second press before the cycle ends keeps the loop', () => {
  const d = deck(); const c = clickTrack({ frames: at(31), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle(); feed(d, c.l, c.r, at(20.1), at(21.5)); d.loopToggle(); d.loopToggle();
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(21.5), at(26)), at(21.5)))).toEqual([[22, 18], [23, 19], [24, 16], [25, 17]]);
});
test('continue plays on from the loop end and says how far behind it is', () => {
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle();
  const out = feed(d, m.l, m.r, at(25), at(32));
  // The cycle that held beat 25 ends at beat 28; from there it plays the input from beat 20 on, 8 beats late.
  expect(out.l.subarray(at(28) - at(25))).toEqual(m.l.subarray(at(20), at(24)));
  expect(d.state()).toMatchObject({ mode: 'delayed', behindMs: 4000, exiting: false });
});
test('catch-up jumps to live at once', () => {
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle(); feed(d, m.l, m.r, at(25), at(30));
  d.catchUp(); const out = feed(d, m.l, m.r, at(30), at(34));
  expect(out.l.subarray(3840)).toEqual(m.l.subarray(at(30) + 3840, at(34)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('a gap in the live input catches up by itself, landing in silence', () => {
  const d = deck('continue'); const m = music(at(48)); m.l.fill(0, at(32), at(34)); m.r.fill(0, at(32), at(34)); // one second of silence from beat 32
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle();
  const out = feed(d, m.l, m.r, at(25), at(40));
  expect(rmsDb(out.l.subarray(at(33.8) - at(25), at(34) - at(25)))).toBeLessThan(-90);
  expect(out.l.subarray(at(34) - at(25))).toEqual(m.l.subarray(at(34), at(40)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('continue never falls more than a minute behind: past it, the loop end rejoins', () => {
  const d = deck('continue'); d.double(); const m = music(at(170)); // 8-beat loops
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle();
  feed(d, m.l, m.r, at(20.1), at(149)); d.loopToggle(); // the cycle ending at beat 156 would leave it 136 beats (68 s) behind
  const out = feed(d, m.l, m.r, at(149), at(160));
  expect(out.l.subarray(at(156) - at(149))).toEqual(m.l.subarray(at(156), at(160)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('halve keeps the half that is playing, double reaches back, and lengths stay between 1/8 and 8 beats', () => {
  const d = deck(); for (let i = 0; i < 6; i++) d.halve(); expect(d.state().loopBeats).toBe(0.125);
  for (let i = 0; i < 7; i++) d.double(); expect(d.state().loopBeats).toBe(8); for (let i = 0; i < 2; i++) d.halve(); expect(d.state().loopBeats).toBe(2);
  d.double(); const c = clickTrack({ frames: at(31), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle(); feed(d, c.l, c.r, at(20.1), at(21.5)); d.halve(); // playing input beat 17.5: the first half [16, 18)
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(21.5), at(26)), at(21.5)))).toEqual([[22, 16], [23, 17], [24, 16], [25, 17]]);
  expect(d.state().loopBeats).toBe(2);
  const e = deck(); feed(e, c.l, c.r, 0, at(20.1)); e.loopToggle(); feed(e, c.l, c.r, at(20.1), at(21.5)); e.double(); // [12, 20), still at 17.5
  expect(beatsOf(clicksIn(feed(e, c.l, c.r, at(21.5), at(27)), at(21.5)))).toEqual([[22, 18], [23, 19], [24, 12], [25, 13], [26, 14]]);
  expect(e.state().loopBeats).toBe(8);
});
test('a roll held loops a quarter beat on the quarter-beat grid, and its release rejoins live at the end of the roll cycle, in continue mode too', () => {
  const d = deck('continue'); const q = clickTrack({ frames: at(24), periodFrames: B / 4 }); // a click every quarter beat; height says which
  feed(d, q.l, q.r, 0, 483400); d.rollDown(0.25);
  expect(d.state()).toMatchObject({ mode: 'roll', rollBeats: 0.25 });
  const held = feed(d, q.l, q.r, 483400, 500000); d.rollUp(0.25);
  // The nearest quarter beat is 486000 (quarter 81): from there the quarter that ended at it, quarter 80, again and again.
  expect(clicksIn(held, 483400).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[486000, 80], [492000, 80], [498000, 80]]);
  const after = feed(d, q.l, q.r, 500000, 516000);
  expect(clicksIn(after, 500000).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[504000, 84], [510000, 85]]);
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
});
test('without a confident tempo a loop is two seconds long and ends where the key was pressed', () => {
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ ...grid, confident: false }); const c = clickTrack({ frames: at(30), periodFrames: B });
  feed(d, c.l, c.r, 0, 482400); d.loopToggle(); // plays [386400, 482400) from its start
  expect(clicksIn(feed(d, c.l, c.r, 482400, 620000), 482400).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[504000, 17], [528000, 18], [552000, 19], [576000, 20], [600000, 17]]);
});
test('a tempo change while a loop runs leaves it as it was; the next loop uses the new grid', () => { // Review Focus 1
  const d = deck(); const m = music(at(60));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(21)); d.setGrid({ periodFrames: 23000, anchorFrame: 0, confident: true });
  const looping = feed(d, m.l, m.r, at(21), at(33));
  expect(looping.l.subarray(at(24) - at(21), at(28) - at(21))).toEqual(looping.l.subarray(at(28) - at(21), at(32) - at(21))); // still 4 beats of 24000
  d.loopToggle(); feed(d, m.l, m.r, at(33), at(37)); expect(d.state().mode).toBe('live'); // rejoined at beat 36, the old loop's cycle end
  feed(d, m.l, m.r, at(37), 897000); d.loopToggle(); // the new grid: 897000 = 39 × 23000 is a grid point; 4 beats = 92000
  const next = feed(d, m.l, m.r, 897000, 897000 + 3 * 92000);
  expect(next.l.subarray(92000, 184000)).toEqual(next.l.subarray(184000, 276000));
});
test('a loop held for two minutes keeps playing its own copy, and in continue mode its end rejoins', () => { // Review Focus 3
  const d = deck('continue'); const c = clickTrack({ frames: at(270), periodFrames: B });
  feed(d, c.l, c.r, 0, at(20.1)); d.loopToggle();
  feed(d, c.l, c.r, at(20.1), at(260)); // 120 s on: beats 16 to 19 have left the 90 s tape
  expect(beatsOf(clicksIn(feed(d, c.l, c.r, at(260), at(264)), at(260)))).toEqual([[260, 16], [261, 17], [262, 18], [263, 19]]);
  d.loopToggle(); const out = feed(d, c.l, c.r, at(264), at(270));
  expect(out.l.subarray(at(268) - at(264))).toEqual(c.l.subarray(at(268), at(270)));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('no transition puts a discontinuity in the sound', () => {
  for (let phase = 0; phase < 16; phase++) {
    const d = deck('continue'); const l = sine(437.3, 0.5, at(40)), r = l.slice(); const s = (beats: number) => at(beats + phase / 64);
    const steps: [number, () => void][] = [[s(8.1), () => d.loopToggle()], [s(10.6), () => d.halve()], [s(12.2), () => d.double()], [s(14), () => d.loopToggle()],
      [s(20.4), () => d.catchUp()], [s(22.14), () => d.rollDown(0.5)], [s(24.8), () => d.rollUp(0.5)], [s(26.3), () => d.rollDown(1)], [s(27.1), () => d.rollDown(0.25)], [s(29.9), () => d.rollUp(0.25)]];
    let from = 0; const out = new Float32Array(at(40));
    for (const [t, act] of steps) { out.set(feed(d, l, r, from, t).l, from); act(); from = t; }
    out.set(feed(d, l, r, from, at(40)).l, from);
    expect(maxDelta(out)).toBeLessThan(maxDelta(l) * 1.3);
  }
});
```

Write every test exactly as given; only the helpers are the implementer's. If a figure in a test turns out to contradict the behaviour list, stop and report it rather than changing either.

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/loopDeck.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `LoopDeck`. Two read heads and one crossfade ramp are enough for every transition here; brake comes in Task 4 (leave `brakeToggle()` a no-op that the test file does not call yet).
- [ ] **Step 4: Run** — Expected: PASS. Then `npm test` — all pass.
- [ ] **Step 5: Commit** — `git add src/dsp/loopDeck.ts tests/unit/dsp/loopDeck.test.ts && git commit -m "Add the loop deck: loops cut from the tape, rolls, rejoin, continue and catch-up"`

---

### Task 4: Brake

**Files:** Modify `src/dsp/loopDeck.ts`; test `tests/unit/dsp/loopDeck.test.ts`.

**Interfaces:** `brakeToggle()`; `BRAKE_FADE_IN_SECONDS = 0.01`. From live, delayed, loop or roll: the brake reads the tape from the play position at a speed falling linearly from 1 to 0 over `T = beatFrames(grid, 1)` (0.5 s without a confident tempo), interpolated with `Tape.sample`, its level faded from 1 to 0 over the last tenth of `T` (a stopped tape would otherwise hold one sample's value); then `stopped`, silent. The state's `mode` is `brake` while slowing and `stopped` after. Pressed again (slowing or stopped): it waits for the next point of the 1-beat grid (at once without a confident tempo) and fades live in over `BRAKE_FADE_IN_SECONDS`; any loop or delay is gone.

- [ ] **Step 1: Failing tests** (helpers as in Task 3; `zeroCrossings(x)` counts sign changes)

```ts
test('the brake slows the music to a stop over one beat, and stays silent', () => {
  const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
  feed(d, l, r, 0, at(20)); d.brakeToggle(); expect(d.state().mode).toBe('brake');
  const out = feed(d, l, r, at(20), at(22));
  const zc = Array.from({ length: 9 }, (_, k) => zeroCrossings(out.l.subarray(k * 2400, (k + 1) * 2400)));
  for (let k = 1; k < 9; k++) expect(zc[k]).toBeLessThan(zc[k - 1]!);
  expect(rmsDb(out.l.subarray(B))).toBeLessThan(-90); expect(d.state().mode).toBe('stopped');
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05);
});
test('a second press brings live back on the next beat, faded in', () => {
  const d = deck(); const l = sine(1000, 0.5, at(26)), r = l.slice();
  feed(d, l, r, 0, at(20)); d.brakeToggle(); feed(d, l, r, at(20), at(22.6)); d.brakeToggle();
  const out = feed(d, l, r, at(22.6), at(25));
  expect(rmsDb(out.l.subarray(0, at(23) - at(22.6)))).toBeLessThan(-90);
  expect(out.l.subarray(at(23) - at(22.6) + 480)).toEqual(l.subarray(at(23) + 480, at(25)));
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05);
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('a brake from a loop or a delay comes back to live', () => {
  const d = deck('continue'); const m = music(at(40));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); feed(d, m.l, m.r, at(20.1), at(25)); d.loopToggle(); feed(d, m.l, m.r, at(25), at(30)); // delayed 8 beats
  d.brakeToggle(); feed(d, m.l, m.r, at(30), at(32)); d.brakeToggle(); const out = feed(d, m.l, m.r, at(32), at(35));
  expect(out.l.subarray(480)).toEqual(m.l.subarray(at(32) + 480, at(35))); // 32 is a beat: back at once, after the fade-in
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
test('without a confident tempo the brake takes half a second and comes back at once', () => {
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ periodFrames: 28800, anchorFrame: 0, confident: false }); const l = sine(1000, 0.5, 48000 * 8), r = l.slice();
  feed(d, l, r, 0, 48000 * 4); d.brakeToggle(); feed(d, l, r, 48000 * 4, 48000 * 4 + 24000); expect(d.state().mode).toBe('stopped');
  d.brakeToggle(); const out = feed(d, l, r, 48000 * 4 + 24000, 48000 * 6);
  expect(out.l.subarray(480)).toEqual(l.subarray(48000 * 4 + 24000 + 480, 48000 * 6));
});
```

- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS), then `npm test`.
- [ ] **Step 5: Commit** — `git commit -am "Brake: slow the tape to a stop over a beat and bring live back on the beat"`

---

### Task 5: Onsets and beat following

**Files:**
- Create: `src/dsp/beat/onset.ts`, `src/dsp/beat/tracker.ts`, `tests/unit/dsp/beat.test.ts`

**Interfaces:**
- Produces: `ONSET_HOP = 256`; `class OnsetDetector { constructor(sampleRate: number); process(l: Float32Array, r: Float32Array, frames: number, emit: (hop: number, strength: number) => void): void }` — for each completed hop of 256 frames (hop `h` covers frames `[256h, 256h + 256)`), emits a strength ≥ 0: the sum over four bands (SVF band-passes at 60, 250, 1500 and 7000 Hz, Q 1) of the half-wave-rectified rise of `log(1 + 1000 · bandRMS)` from the previous hop, the lowest band weighted 1.5. No allocation in `process`.
- Produces: `class BeatTracker { constructor(o: { sampleRate: number }); push(hop: number, strength: number): void; grid(): BeatGrid | null }` — `push` takes hops in order (a gap in `hop` clears the history). Every 64 hops it estimates again from the last 6 s: autocorrelation of the mean-removed strengths over lags for 70 to 180 BPM, each lag's score plus half the score at twice the lag, weighted by a log-normal prior centred on 120 BPM (σ 1 octave), the peak refined by a parabola; the phase from a comb over the last 6 s (sum of strengths at `phase + k·period`, later beats weighted more). Hysteresis: an estimate within 3 % of the current tempo is blended in (0.8 old, 0.2 new); one further away replaces it only after three estimates in a row agree within 2 %. Confident when the normalised peak (peak minus median, over peak) is above 0.35 for three estimates in a row and the input is not silent (strengths summing above 1e-3 over the window). `grid()` is null before the first estimate; `anchorFrame` is a beat's frame position, `periodFrames` the beat in frames. These values are starting points: tune them until the tests pass, and report the final ones in the code's comments.

- [ ] **Step 1: Failing tests** (helpers in the file, `SR = 48000`: `run(pattern)` feeds a `drumPattern` through `OnsetDetector` into `BeatTracker` in 128-frame blocks and returns the last grid; `runGrids(x)` the grid after every push; `runGridsTimed(x)` the same with the time in seconds of each push's hop; `concat(a, b)`; `seededNoise(frames, amplitude)` from a seeded generator):

```ts
for (const [style, bpm] of [['four', 128], ['house', 120], ['swing', 90], ['syncopated', 100], ['breaks', 140], ['house', 124]] as const) {
  test(`${style} at ${bpm} BPM: the tempo within 1 BPM and every beat within 20 ms of the grid, confidently, after 8 s`, () => {
    const p = drumPattern({ bpm, seconds: 12, style, startSeconds: 0.137 }); const g = run(p)!;
    expect(g.confident).toBe(true); expect(Math.abs(bpmOf(g, 48000) - bpm)).toBeLessThan(1);
    for (const t of p.beats.filter((b) => b > 8)) { const f = t * 48000; expect(Math.abs(f - nearestPoint(g, f, g.periodFrames))).toBeLessThan(0.02 * 48000); }
  });
}
test('silence and noise give no confident tempo', () => {
  for (const x of [new Float32Array(10 * SR), seededNoise(10 * SR, 0.1)]) {
    const grids = runGrids(x); // every grid() after each push, in order
    expect(grids.every((g) => g === null || !g.confident)).toBe(true);
  }
});
test('a tempo change from 120 to 126 BPM is followed within 8 s, with no wild values on the way', () => {
  const a = drumPattern({ bpm: 120, seconds: 10, style: 'house' }), b = drumPattern({ bpm: 126, seconds: 12, style: 'house' });
  const grids = runGridsTimed(concat(a.l, b.l)); // [seconds, grid] after each push
  for (const [t, g] of grids) if (t >= 18) { expect(g!.confident).toBe(true); expect(Math.abs(bpmOf(g!, SR) - 126)).toBeLessThan(1); }
  for (const [, g] of grids) if (g?.confident) { const bpm = bpmOf(g, SR); expect(bpm).toBeGreaterThan(119); expect(bpm).toBeLessThan(127); }
});
test('the onset detector marks a click at its hop', () => {
  const c = clickTrack({ frames: 5 * 24000, periodFrames: 24000, anchorFrame: 12000 }); const strengths: number[] = [];
  new OnsetDetector(SR).process(c.l, c.r, c.l.length, (hop, s) => { strengths[hop] = s; });
  for (let k = 0; k < 5; k++) {
    const click = Math.floor((12000 + k * 24000) / 256); const around = strengths.slice(click - 20, click + 20); const peak = click - 20 + around.indexOf(Math.max(...around));
    expect([click, click + 1]).toContain(peak);
  }
});
```

- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS), then `npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/beat tests/unit/dsp/beat.test.ts && git commit -m "Follow the beat: onset strengths and a tempo and phase tracker"`

---

### Task 6: Effects: echo, reverb, sweeps, bass kill, and the hold latch

**Files:**
- Create: `src/dsp/fx/echo.ts`, `src/dsp/fx/reverb.ts`, `src/dsp/fx/sweep.ts`, `src/dsp/fx/bassKill.ts`, `src/dsp/fx/latch.ts`, `src/dsp/fx/musicFx.ts`, `tests/unit/dsp/fx.test.ts`

**Interfaces:**
- `Echo`: stereo delay, time **3/4 beat** (`beatFrames(grid, 0.75)`, so 0.375 s without a tempo), at most 2 s; feedback **0.5** through a 5 kHz low-pass and a 120 Hz high-pass; wet **0.6** added to the dry signal; the send opens and closes over 10 ms; the time is taken when the send opens and kept until the tail has died away (below −80 dB). `setSend(open: boolean)`, `setGrid(grid)`, `process(l, r, frames)` (in place), `ringing: boolean`.
- `Reverb`: Freeverb-style (8 combs and 4 all-passes per channel, lengths from the classic tuning scaled to 48 kHz, right channel 23 frames longer), decay **RT60 = 4 beats, held between 1.2 and 3.5 s** (2.5 s without a tempo), damping 0.3, wet 0.3 added; send over 10 ms; `setSend`, `setGrid`, `process`, `ringing`.
- `Sweep`: kind `'lp' | 'hp'`; while held, the cutoff moves steadily in log-frequency from open (20 kHz for LP, 20 Hz for HP) to the far end (300 Hz LP, 3 kHz HP) over **2 s**, stays there while still held; released, it returns to open over **0.5 s**; Q 1.2; at open and not held, it is bypassed exactly. `setHeld(held: boolean)`, `process`, `active: boolean`.
- `BassKill`: a 4th-order Butterworth high-pass at **160 Hz** (two SVF stages, Q 0.541 and 1.307), blended in over **30 ms** when held and out over 30 ms when released; bypassed exactly when out. `setHeld`, `process`, `active`.
- `HoldLatch`: `LATCH_WINDOW_SECONDS = 0.4`. `constructor(sampleRate)`; `down(frame: number): boolean` and `up(frame: number): boolean` return whether the effect should be on now. Without latching enabled (`setEnabled(false)`, the default) on = held. Enabled: a second `down` within 0.4 s of the previous `down` latches (its `up` leaves the effect on); the next `down` unlatches and turns it off (its `up` does nothing more).
- `MusicFx`: `constructor(sampleRate)`; `handle(id: MusicActionId, phase: 'down' | 'up', frame: number): void` for `echo`, `reverb`, `sweep_lp`, `sweep_hp`, `bass_kill` (others ignored); `setGrid`, `setLatch(enabled)`, `releaseAll()` (lets go of everything held or latched; tails ring out); `process(l, r, frames)` in the order bass kill, sweeps (LP then HP), echo, reverb; `state(): FxState` with `FxState = { echo: boolean; reverb: boolean; sweepLp: boolean; sweepHp: boolean; bassKill: boolean }` (on = held or latched).

- [ ] **Step 1: Failing tests** (in `fx.test.ts`; `sine`, `toneDb`, `rmsDb` from `tests/support/measure.ts`; helpers in the file: `SR = 48000`, `g120 = { periodFrames: 24000, anchorFrame: 0, confident: true }`, `run(fx, l, r, from, to)` processes in place in 128-frame blocks; `win(x, fromS, toS)` = `x.subarray(fromS·SR, toS·SR)`; `clickDb(x)` = the peak, in dBFS, of `x` after a 4th-order high-pass at 8 kHz, skipping its first 0.1 s — a 437.3 Hz tone and anything an effect makes of it stays far below −60 dB there, a click does not):

```ts
test('echo repeats a burst every three quarters of a beat, each repeat about half the last, and rings out after release', () => {
  const e = new Echo(SR); e.setGrid(g120); const l = new Float32Array(7 * SR); l.set(sine(1000, 0.5, 2400)); const r = l.slice();
  e.setSend(true); run(e, l, r, 0, 2400); e.setSend(false); run(e, l, r, 2400, 7 * SR);
  const rep = (k: number) => toneDb(l.subarray(k * 18000, k * 18000 + 2400), 1000, SR);
  expect(Math.abs(rep(1) - -10.46)).toBeLessThan(1); // 0.5 × wet 0.6
  expect(Math.abs(rep(2) - (rep(1) - 6.02))).toBeLessThan(2); expect(Math.abs(rep(3) - (rep(2) - 6.02))).toBeLessThan(2); expect(rep(3)).toBeGreaterThan(-40);
  expect(rmsDb(win(l, 6, 6.5))).toBeLessThan(-80); expect(e.ringing).toBe(false);
});
test('closing the echo send mid-tail lets the tail ring on', () => {
  const e = new Echo(SR); e.setGrid(g120); const l = new Float32Array(3 * SR); l.set(sine(1000, 0.5, 0.3 * SR)); const r = l.slice();
  e.setSend(true); run(e, l, r, 0, 0.6 * SR); e.setSend(false); expect(e.ringing).toBe(true); run(e, l, r, 0.6 * SR, 3 * SR);
  expect(toneDb(win(l, 0.8, 1.0), 1000, SR)).toBeGreaterThan(-10.46 - 6.02 - 2); // the second repeat, after the send closed
});
test('reverb tails decay smoothly to the length the tempo gives', () => {
  for (const [grid, rt60] of [[g120, 2.0], [null, 2.5]] as const) {
    const v = new Reverb(SR); v.setGrid(grid); const l = new Float32Array(4 * SR); l[0] = 0.5; const r = l.slice();
    v.setSend(true); run(v, l, r, 0, 480); v.setSend(false); run(v, l, r, 480, 4 * SR);
    expect(Math.abs(measuredRt60(l) - rt60) / rt60).toBeLessThan(0.2); // least-squares slope of 50 ms RMS windows from 0.1 s while within 60 dB of the first
  }
});
test('a held low-pass sweep darkens steadily, and released it opens again in half a second', () => {
  const s = new Sweep(SR, 'lp'); const hi = sine(5000, 0.25, 3 * SR), lo = sine(200, 0.25, 3 * SR); const l = hi.map((x, i) => x + lo[i]!), r = l.slice(); const dry = l.slice();
  s.setHeld(true); run(s, l, r, 0, 2 * SR); s.setHeld(false); run(s, l, r, 2 * SR, 3 * SR);
  const at1 = toneDb(win(l, 0.9, 1.0), 5000, SR), at2 = toneDb(win(l, 1.9, 2.0), 5000, SR), dryHi = toneDb(win(dry, 0.9, 1.0), 5000, SR);
  expect(at1).toBeLessThan(dryHi - 3); expect(at2).toBeLessThan(at1 - 3);
  expect(Math.abs(toneDb(win(l, 2.6, 2.7), 5000, SR) - dryHi)).toBeLessThan(0.5);
  expect(Math.abs(toneDb(win(l, 0.9, 1.0), 200, SR) - toneDb(win(dry, 0.9, 1.0), 200, SR))).toBeLessThan(0.5);
  expect(s.active).toBe(false);
});
test('a held high-pass sweep thins steadily, and released it comes back', () => { /* the same with kind 'hp', a 100 Hz tone in place of 5 kHz and a 5 kHz reference in place of 200 Hz; the same four expectations */ });
test('the bass kill removes 50 Hz by 30 dB within 50 ms and leaves 1 kHz alone, and lets it back within 50 ms', () => {
  const k = new BassKill(SR); const a = sine(50, 0.25, SR), b = sine(1000, 0.25, SR); const l = a.map((x, i) => x + b[i]!), r = l.slice(); const dry = l.slice();
  k.setHeld(true); run(k, l, r, 0, 0.25 * SR); k.setHeld(false); run(k, l, r, 0.25 * SR, SR);
  const d = (x: Float32Array, hz: number, f: number, t: number) => toneDb(win(x, f, t), hz, SR);
  expect(d(l, 50, 0.05, 0.25)).toBeLessThan(d(dry, 50, 0.05, 0.25) - 30); expect(Math.abs(d(l, 1000, 0.05, 0.25) - d(dry, 1000, 0.05, 0.25))).toBeLessThan(1);
  expect(Math.abs(d(l, 50, 0.3, 0.5) - d(dry, 50, 0.3, 0.5))).toBeLessThan(0.5); expect(Math.abs(d(l, 1000, 0.3, 0.5) - d(dry, 1000, 0.3, 0.5))).toBeLessThan(0.5);
});
test('every effect at rest leaves the sound exactly as it was', () => {
  const fx = new MusicFx(SR); const x = seededNoise(SR, 0.3); const l = x.slice(), r = x.slice(); run(fx, l, r, 0, SR);
  expect(l).toEqual(x); expect(r).toEqual(x);
});
test('no effect switched on or off clicks', () => {
  for (const id of ['echo', 'reverb', 'sweep_lp', 'sweep_hp', 'bass_kill'] as const) for (let phase = 0; phase < 16; phase++) {
    const fx = new MusicFx(SR); fx.setGrid(g120); const l = sine(437.3, 0.5, 3 * SR), r = l.slice(); const on = Math.round((0.5 + phase / 160) * SR), off = on + Math.round(0.3 * SR);
    run(fx, l, r, 0, on); fx.handle(id, 'down', on); run(fx, l, r, on, off); fx.handle(id, 'up', off); run(fx, l, r, off, 3 * SR);
    expect(clickDb(l), `${id} at phase ${phase}`).toBeLessThan(-60);
  }
});
test('a quick double press latches a hold effect when the setting is on, and the next press lets it go', () => {
  const l = new HoldLatch(48000); expect(l.down(0)).toBe(true); expect(l.up(4800)).toBe(false);
  l.setEnabled(true); expect(l.down(10000)).toBe(true); expect(l.up(12000)).toBe(false); expect(l.down(20000)).toBe(true); expect(l.up(22000)).toBe(true);
  expect(l.down(60000)).toBe(false); expect(l.up(62000)).toBe(false);
  expect(l.down(100000)).toBe(true); expect(l.up(140000)).toBe(false); // more than 0.4 s since the last down: an ordinary hold
});
```

(`measuredRt60(x)` and `seededNoise(frames, amplitude)` are the test file's helpers, as their comments say; the high-pass sweep test is the low-pass one mirrored, as its comment says, with the same four expectations.)

- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS), then `npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/fx tests/unit/dsp/fx.test.ts && git commit -m "Add echo, reverb, filter sweeps, a bass kill and the hold latch"`

---

### Task 7: Actions, settings and the Enter layer

**Files:**
- Modify: `src/shared/actions.ts`, `src/shared/settings.ts`, `src/keys/pressTracker.ts`, `src/keys/table.ts`, `src/main/windows/guideWindow.ts`, `src/renderer/guide/main.tsx`, `src/main/bus.ts`
- Test: `tests/unit/shared/settings.test.ts`, `tests/unit/keys/pressTracker.test.ts`, `tests/unit/keys/table.test.ts`, `tests/unit/main/bus.test.ts`, `tests/app/hud.spec.ts` (the guide)

**Interfaces:**
- `MUSIC_ACTIONS` gains, in this order: `loop_toggle`, `loop_halve`, `loop_double`, `roll_1`, `roll_1_2`, `roll_1_4`, `sweep_lp`, `sweep_hp`, `echo`, `reverb`, `brake`, `bass_kill`, `catch_up`. Labels: `Loop on / off`, `Loop length ÷ 2`, `Loop length × 2`, `Loop roll, 1 beat`, `Loop roll, ½ beat`, `Loop roll, ¼ beat`, `Low-pass sweep`, `High-pass sweep`, `Echo`, `Reverb`, `Brake / bring back`, `Bass kill`, `Catch up to live`.
- `Settings` gains `musicEnterKeys: Record<EnterLayerKey, MusicActionId | 'none'>` (`EnterLayerKey = Exclude<KeypadKey, 'enter'>`, defaults as in Global Constraints), `loopEnd: 'rejoin' | 'continue'` (default `rejoin`), `holdLatch: boolean` (default `false`); `sanitizeSettings` handles each like the existing fields (an unknown action becomes `none`, a missing key its default).
- `PressTracker`: a keypad key pressed while Enter is held, or reported with `MOD_ENTER`, looks up `musicEnterKeys` (other modifiers as for plain keys: none, or Ctrl with macro keys on); an assignment sends `down`, and the key's release sends `up` whatever happened to Enter meanwhile. It still spoils Enter's tap. `none` stays silent.
- `buildKeyTable`: Enter is in the table (plain, `numLockOff: true`) whenever any Enter-layer key is assigned, even if `musicKeys.enter` is `none` (the hook only treats Enter as the layer key when it captures Enter).
- `AppCommand` gains `{ cmd: 'setLoopEnd'; end: 'rejoin' | 'continue' }` and `{ cmd: 'setHoldLatch'; on: boolean }` (settings commands, validated like the others).
- `guideKeys(s)` also returns the layer: entries `{ key: 'enter+<k>', label }`. In the guide window each key's cell gets a second, smaller line in the muted colour with its Enter-layer label (`data-testid="guide-layer-<k>"`; empty for `none`), and a legend line at the bottom reads `Second line: with keypad Enter held`. `GUIDE_SIZE` becomes 366 × 360; nothing in a cell may be cut off (the app test checks every cell's text fits its box, as the HUD tests check their rows).

- [ ] **Step 1: Failing tests**

```ts
// pressTracker.test.ts
test('the Enter layer sends its own actions, and Enter alone still toggles the filter', () => {
  const t = new PressTracker(DEFAULT_SETTINGS);
  expect(t.handle(ev('kp:enter', true, 0, 0))).toEqual([]); expect(t.handle(ev('kp:4', true, 0, 50))).toEqual([{ id: 'loop_toggle', phase: 'down' }]);
  expect(t.handle(ev('kp:4', false, 0, 90))).toEqual([{ id: 'loop_toggle', phase: 'up' }]); expect(t.handle(ev('kp:enter', false, 0, 120))).toEqual([]);
  expect(t.handle(ev('kp:enter', true, 0, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 0, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
});
test('a held layer effect ends on its own release even when Enter came up first', () => {
  const t = new PressTracker(DEFAULT_SETTINGS);
  t.handle(ev('kp:enter', true, 0, 0)); expect(t.handle(ev('kp:8', true, 0, 10))).toEqual([{ id: 'echo', phase: 'down' }]);
  expect(t.handle(ev('kp:enter', false, 0, 300))).toEqual([]); expect(t.handle(ev('kp:8', false, 0, 900))).toEqual([{ id: 'echo', phase: 'up' }]);
});
test('keys the hook reports with the Enter modifier use the layer', () => {
  const t = new PressTracker(DEFAULT_SETTINGS); expect(t.handle(ev('kp:0', true, MOD_ENTER, 0))).toEqual([{ id: 'reverb', phase: 'down' }]);
  expect(t.handle(ev('kp:0', false, MOD_ENTER, 400))).toEqual([{ id: 'reverb', phase: 'up' }]); expect(t.handle(ev('kp:*', true, MOD_ENTER, 500))).toEqual([]);
});
// table.test.ts
test('Enter is captured whenever the layer has an assignment', () => {
  const s = { ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, enter: 'none' as const } };
  expect(buildKeyTable(s)).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true });
  const none = { ...s, musicEnterKeys: Object.fromEntries(Object.keys(s.musicEnterKeys).map((k) => [k, 'none'])) as typeof s.musicEnterKeys };
  expect(buildKeyTable(none).some((e) => e.key === 'kp:enter')).toBe(false);
});
// settings.test.ts
test('the layer, the loop end and the latch have defaults and survive bad values', () => {
  const s = sanitizeSettings({ musicEnterKeys: { '4': 'echo', '8': 'nonsense' }, loopEnd: 'sometimes', holdLatch: 'yes' });
  expect(s.musicEnterKeys['4']).toBe('echo'); expect(s.musicEnterKeys['8']).toBe('none'); expect(s.musicEnterKeys['.']).toBe('brake');
  expect(s.loopEnd).toBe('rejoin'); expect(s.holdLatch).toBe(false);
  expect(sanitizeSettings({ loopEnd: 'continue', holdLatch: true })).toMatchObject({ loopEnd: 'continue', holdLatch: true });
});
```

(`ev(key, down, mods, timeMs)` is the press tracker test file's helper; add it if it has none. The app test: the guide shows `HOLD ENTER` and `guide-key-enter+4` reads `Loop on / off`.)

- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS); `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`.
- [ ] **Step 5: Commit** — `git commit -am "The Enter layer: loop, roll, brake, catch-up and effect keys, and their settings"` (add new files).

---

### Task 8: The engine plays it

**Files:**
- Modify: `src/shared/state.ts`, `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/host.ts`, `src/engine/worklet.ts`, `src/preload/engine.ts`, `src/main/index.ts`, `src/main/bus.ts` (only if needed for the new commands)
- Create: `src/engine/beat.worker.ts`
- Test: `tests/unit/engine/core.test.ts`, `tests/unit/engine/config.test.ts`, `tests/app/engine.spec.ts`, and the unit test files that build an `EngineState` (`bus.test.ts`, `routing.test.ts`, `format.test.ts`, `tray.test.ts`: add the new fields)

**Interfaces:**
- `EngineState` gains `tempo: number | null` (the confident tempo in BPM, to one decimal; null otherwise), `tape: LoopDeckState`, `fx: FxState`; the core's `{ t: 'state' }` message carries the same three fields and the host copies them into the `EngineState` it sends.
- `EngineConfig` gains `tape: { loopEnd: LoopEnd; holdLatch: boolean }` (parsed field by field, defaults `rejoin`, `false`); `EngineCommand` gains `{ cmd: 'tape'; loopEnd: LoopEnd; holdLatch: boolean }`; `ToCore` gains `{ t: 'grid'; grid: BeatGrid | null }`, `{ t: 'onsets'; ring: RingHandles }`, `{ t: 'tape'; loopEnd: LoopEnd; holdLatch: boolean }`.
- `EngineCore`: input → `LoopDeck.process` → `MusicChannel.process` → `MusicFx.process` → program bus. Actions: `loop_toggle`, `loop_halve`, `loop_double`, `roll_*`, `brake`, `catch_up` go to the deck (`roll_1` = 1 beat, `roll_1_2` = 0.5, `roll_1_4` = 0.25; `up` for rolls); `echo`, `reverb`, `sweep_*`, `bass_kill` to `MusicFx` with the core's frame position; the rest to `MusicChannel` as now. `releaseAll` also lets go of held rolls and effects. The onset detector reads the live input before the deck; each hop is written to the onset ring as one frame: left the strength, right the hop number modulo 2^20.
- `beat.worker.ts`: started by the host with the ring; every 100 ms reads what is new (unwrapping the hop number), feeds a `BeatTracker`, and posts `{ grid }` when it changed. The host forwards it as `{ t: 'grid' }` and keeps it for a rebuilt worklet node.
- `index.ts`: the engine window's config carries `tape` from the settings; a settings change of `loopEnd` or `holdLatch` sends `{ cmd: 'tape' }`.

- [ ] **Step 1: Failing tests**

The core's input goes through the elastic reader, which may resample by a few hundred parts per million, so core tests check what is periodic and what is reported, not exact sample positions (the deck's own tests do those).

```ts
// core.test.ts (its own `run`, `feeder` and `states` helpers; `feeder` gains a variant that feeds any signal)
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
test('the core loops what came in, before the EQ, and reports it', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = signalFeeder((n) => beatGatedTone(n)); // 1 kHz on for the first half of each 24000-frame beat, plus 8 kHz at 0.05
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  for (let i = 0; i < 6; i++) { core.handle({ t: 'action', ev: { id: 'high_up', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'high_up', phase: 'up' } }); }
  run(core, 10, f.feed); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'up' } });
  const { out, msgs } = run(core, 8, f.feed);
  expect(states(msgs).at(-1)!.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
  for (let i = 2 * SR; i < 2 * SR + 96000; i++) expect(Math.abs(out[i]! - out[i + 96000]!)).toBeLessThan(1e-5);
  expect(toneDb(out.subarray(2 * SR), 8000, SR)).toBeGreaterThan(20 * Math.log10(0.05) + 4); // the high shelf (8 kHz, +11.52 dB) still lifts the highs in the loop
});
test('echo held and released through the core rings out', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = signalFeeder((n) => burstAt(n, 5 * SR, 2400)); // a 50 ms 1 kHz burst at 5 s, silence otherwise
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 4.9, f.feed); core.handle({ t: 'action', ev: { id: 'echo', phase: 'down' } });
  const held = run(core, 0.2, f.feed); expect(states(held.msgs).at(-1)!.fx.echo).toBe(true);
  core.handle({ t: 'action', ev: { id: 'echo', phase: 'up' } }); const after = run(core, 1, f.feed);
  expect(states(after.msgs).at(-1)!.fx.echo).toBe(false);
  expect(rmsDb(after.out.subarray(0.2 * SR, 0.45 * SR))).toBeGreaterThan(-40); // the burst's repeats, though the input is silent then
});
test('releaseAll lets go of held rolls and effects', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 2, f.feed); core.handle({ t: 'action', ev: { id: 'roll_1_4', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'reverb', phase: 'down' } }); run(core, 0.5, f.feed);
  core.handle({ t: 'releaseAll' }); const s = states(run(core, 0.5, f.feed).msgs).at(-1)!;
  expect(s.tape.mode).toBe('live'); expect(s.fx.reverb).toBe(false);
});
test('the tempo is reported only when the grid is confident, to one decimal', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL });
  core.handle({ t: 'grid', grid: { periodFrames: 23225.8, anchorFrame: 0, confident: false } }); expect(states(run(core, 0.1).msgs).at(-1)!.tempo).toBeNull();
  core.handle({ t: 'grid', grid: { periodFrames: 23225.8, anchorFrame: 0, confident: true } }); expect(states(run(core, 0.1).msgs).at(-1)!.tempo).toBe(124);
  core.handle({ t: 'grid', grid: null }); expect(states(run(core, 0.1).msgs).at(-1)!.tempo).toBeNull();
});
// config.test.ts: `tape` parsed field by field (a bad `loopEnd` → 'rejoin', a non-boolean `holdLatch` → false); every expected whole configuration gains `tape: { loopEnd: 'rejoin', holdLatch: false }`.
```

(`signalFeeder(gen)` feeds `gen(n)` frames of a signal through a ring as `feeder` does; `beatGatedTone` and `burstAt` are small generators in the test file. 60 × 48000 / 23225.8 is 124.0006, so 124 to one decimal.)

```ts
// engine.spec.ts
test('a 120 BPM rhythm is followed: the engine reports 120 BPM within 15 s', async () => {
  const rhythm = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'rhythm.wav'); rhythmWav(rhythm, 120, 8);
  const h = await launchApp({ fakeCapture: rhythm });
  try { await expect.poll(async () => (await h.engineState())?.tempo ?? null, { timeout: 15000 }).not.toBeNull(); expect(Math.abs((await h.engineState())!.tempo! - 120)).toBeLessThan(1); }
  finally { await h.close(); }
});
test('loop on and off through the engine', async () => {
  // fake capture `wav`; dispatch loop_toggle down/up → tape.mode 'loop' within 5 s; again → 'live' within 5 s (the 2 s fallback cycle, no tempo in a steady tone)
});
```

- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS); `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`.
- [ ] **Step 5: Commit** — `git commit -am "Play the tape, the loops and the effects in the engine, and follow the beat in a worker"` (add the worker).

---

### Task 9: The HUD and the menus

**Files:** Modify `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `src/main/windows/hudWindow.ts`; test `tests/unit/renderer/format.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/app/hud.spec.ts`.

**Interfaces:**
- `formatTempo(bpm: number | null): string` → `'124 BPM'` (rounded to a whole number), `''` for null. Large view: the tempo right-aligned at x 268 on the source row (y 58), 12 px, muted colour, `data-testid="tempo"`; shown only when not empty.
- `fxLine(e: EngineState): { text: string; colour: 'green' | 'muted' | 'orange' }[]` → the large view's line at y 124 (where `3-BAND EQ` was; ruling R5.3): first the loop part — `LOOP 4` (muted when not looping, green while looping, `ROLL 1/4` green while rolling, `BRAKE` green while braking or stopped), loop lengths written `1/8`, `1/4`, `1/2`, `1`, `2`, `4`, `8`; then, green, each active effect: `ECHO`, `REVERB`, `LP SWEEP`, `HP SWEEP`, `BASS KILL`; then, orange, the delay when behind: `-3.9 s` (one decimal). Each part a `<span>` with `data-testid="fx-<n>"`, separated by two spaces. The compact status line becomes the status, then ` · ` and the same parts that are green or orange (not the muted loop length), cut with an ellipsis to the window.
- HUD menu: a submenu `When a loop ends` with radio items `Rejoin Spotify` / `Carry on from the loop` (`setLoopEnd`), and a checkbox `Hold effects stay on after a double press` (`setHoldLatch`).

- [ ] **Step 1: Failing tests** — format tests for `formatTempo` and `fxLine` (each case above, exact strings and colours); menu tests for the three items and their commands; an app test that sends states (as the existing HUD tests do) and checks `tempo`, `fx-0` … texts, in both views, with screenshots `test-results/hud-large-fx.png` and `hud-compact-fx.png`.
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS); the full check as in Task 8.
- [ ] **Step 5: Commit** — `git commit -am "Show the tempo, the loop and the effects on the HUD, and the loop-end and latch choices in its menu"`

---

### Task 10: The Enter layer on the Windows runner

**Files:** Modify `tests/app/windows-e2e.spec.ts` (the keypad test, all three legs).

- [ ] **Step 1:** In "keypad keys work with another window in front, and only when armed", after the armed check: send `kpenter:down kp8:down` with the job's helper; poll the engine state until `fx.echo` is true (at most 5 s); send `kp8:up kpenter:up`; poll until `fx.echo` is false (at most 5 s); the witness saw none of these keys; and the filter's on/off did not change (Enter's tap was spoiled). Then `kpenter:down kp4 kpenter:up`: `tape.mode` becomes `loop` within 5 s, and the same again brings it back to `live` within 8 s.
- [ ] **Step 2:** `npm run typecheck`, and `npx playwright test --config playwright.e2e.config.ts --list` lists the test.
- [ ] **Step 3: Commit** — `git commit -am "Check the Enter layer through the real keyboard hook on the runner"`

---

### Task 11: Hand-over (the controller, after the green run)

- [ ] Push; CI (linux, windows) and Windows proofs (proofs, installer, three e2e legs) green on one commit.
- [ ] `README.md`: the Enter layer table, what loops, rolls, brake, catch-up and each effect do, rejoin and continue, the tempo on the HUD, the latch setting, the HUD's new line and menu items. `docs/preview-checklist.md`: new items for what only a PC can show — loops on real Spotify tracks land on the beat (several genres), the tempo shown matches the song, rejoin lands on the beat, continue's delay and catch-up (by key and at a gap between songs), each effect feels right and rings out, brake and bring-back, sweeps, bass kill, the latch, Enter's tap still toggling the filter. `docs/windows-proofs.md`: the run's number and what the Enter-layer check showed. This plan's amendments.

## Rulings

- **R5.1 Rejoin and continue happen at the end of the loop's cycle**, as design section 7 says, also when the loop is switched off early. *Cost if wrong:* switching off an 8-beat loop can take up to 8 beats; changing to "at the next beat" is one line in `LoopDeck`.
- **R5.2 Effects come after the fader** (input → tape → EQ → filter → fader → bass kill, sweeps, echo, reverb), as on a DJ mixer: a tail rings on after a mute or a clutch, then dies away. *Cost if wrong:* a user expecting mute to silence a tail at once hears it ring for a second or two.
- **R5.3 The large HUD's `3-BAND EQ` label gives its line to the loop and effects line**, as the design's mock-up shows. *Cost if wrong:* the old label is gone.
- **R5.4 Effect parameters by ear:** echo 3/4 beat with feedback 0.5, reverb 4 beats (1.2 to 3.5 s), sweeps 2 s down and 0.5 s back, bass kill at 160 Hz, latch window 0.4 s. *Cost if wrong:* the owner's checklist will say; each is a constant.
- **R5.5 Halving keeps the half that is playing; doubling reaches back** into what was recorded before the loop. *Cost if wrong:* a DJ used to "loop out moves" gear finds doubling extends backwards; the sound stays on the beat either way.
- **R5.6 A roll replaces a running loop, and catch-up or brake end any loop.** *Cost if wrong:* a roll inside a loop is not possible.
- **R5.7 The tracker's grid comes from the live input**, not from what plays (a loop does not feed it). *Cost if wrong:* none known; the grid describes tape positions, which is what loops cut.

## Amendments made during execution

(None yet.)

### Pre-flight amendments (made before Task 1; they override the task text above where they differ)

**These amendments override the plan's task text where they differ.** The plan is `docs/superpowers/plans/2026-11-30-minidj-tape-loops-effects.md`; numbers in brackets are its line numbers. The findings (F1–F39) are in `preflight-scan.md`, next to this file, and the coordinator has ruled on all of them.

Each task's section stands on its own. Read the plan's task text, then your own section here. "Simulated" means the figure was checked with reference code (a loop deck, brake, echo, Freeverb, sweeps, bass kill and latch, plus the repository's own `Svf`). That code ran outside the repository and is not part of it.

---

#### Plan-wide

These change the plan's Global Constraints, Review Focus and Rulings. Tasks that depend on them repeat the point in their own sections.

- **F9, Global Constraints [20].** Append: "(Exception: the reverb's decay without a tempo is 2.5 s; see Task 6.)"
- **F37, Review Focus 1 [30].** Replace with:

  "**The tempo changes, or the grid goes away, while a loop runs.** Expected: the running loop keeps its length and content (it was cut when pressed); only the next loop, roll, echo time or brake uses the grid of its own press. Pinned in Task 3 (two tests) and Task 6 (the echo keeps its time while it rings)."
- **F37, Review Focus 4 [33].** Replace with:

  "**Silence or noise in, instead of music.** Expected: no confident tempo and no BPM on the HUD (Task 5: 12 s of each). Loops, echo and the brake use the fixed 0.5 s beat (Tasks 3, 4, 6). A running loop is unchanged when the grid comes or goes (Task 3). Pinned in Tasks 3–6."
- **F36, Review Focus 5 [34].** Replace with:

  "**Every effect switched on and off over a steady tone**, alone (Task 6) and over a running loop with a mute (Task 8). Expected: no click. A tail that rings into a mute rings on through it and dies away, because effects come after the fader (R5.2)."
- **F35, R5.6 [672].** Replace with:

  "**R5.6 A roll replaces a running loop, and the brake ends any loop; catch-up acts only when delayed** (Task 3, Behaviour 7). *Cost if wrong:* a roll inside a loop is not possible, and catch-up during a loop does nothing."
- **F38, new ruling R5.8.** "**R5.8 The latch covers echo, reverb, both sweeps and the bass kill; a loop roll always ends on release.** Spec section 5's 'any hold effect' is read as the effects. *Cost if wrong:* a user who double-presses a roll key gets an ordinary roll."
- **F39, new ruling R5.9.** "**R5.9 The compact status line also names the active loop and effects** (`PLAYING · LOOP 4  ECHO`). This goes beyond spec section 5's 'only the EQ and filter rows' and the follow-ups' R0.5. *Cost if wrong:* the compact view shows a little more text, cut with an ellipsis."

---

#### Task 1: The tape and the beat grid

- **F1, Interfaces [71].** Replace the definition of `has` in brackets with: `(f >= Math.max(0, written - capacity) && f + n <= written)`. A frame before 0 was never written and is never held.
- **F1, test.** In `tests/unit/dsp/tape.test.ts`, the second test becomes:

```ts
test('a fractional position is interpolated, and a position not held reads silence', () => {
  const t = new Tape({ seconds: 1, sampleRate: 48000 }); t.write(ramp(0, 4800), ramp(0, 4800), 4800);
  expect(t.sample(0, 100.5)).toBeCloseTo(100.5, 6); expect(t.sample(1, 2000.25)).toBeCloseTo(2000.25, 6);
  expect(t.sample(0, 4799.5)).toBe(0); expect(t.sample(0, -3)).toBe(0);
  expect(t.has(-4, 4)).toBe(false); expect(t.has(0, 4800)).toBe(true); // a frame before 0 is never held, even before the tape is full
});
```

- **F34, new test file `tests/unit/dsp/crossfade.test.ts`:**

```ts
import { expect, test } from 'vitest';
import { raisedCosine } from '../../../src/dsp/crossfade';
test('the raised-cosine ramp runs from 0 to 1 and stays there', () => {
  expect(raisedCosine(0, 4)).toBe(0); expect(raisedCosine(1, 4)).toBeCloseTo(0.1464466, 6); expect(raisedCosine(2, 4)).toBeCloseTo(0.5, 12);
  expect(raisedCosine(4, 4)).toBe(1); expect(raisedCosine(9, 4)).toBe(1);
});
```

- **Files and commands.** Add `tests/unit/dsp/crossfade.test.ts` to Test, to the two `npx vitest run …` commands (Steps 2 and 4), and to Step 5's `git add`.

---

#### Task 2: Test signals

- **F2, Interfaces [124].** After the list of sounds, add: "The pattern is the sum of its sounds times 0.75, so that a kick and a snare on the same beat stay under 1."
  - Simulated: the house pattern at 120 BPM, summed unscaled, peaks at 1.04–1.15. That holds for exponential, −60 dB-at-the-end and linear decays, two snare mixes and five seeds.
  - Times 0.75 it peaks at 0.78–0.86, inside the test's `(0.5, 1)` at [140].
- **No test changes.**

---

#### Task 3: The loop deck

- **F33, Interfaces (Produces).** Add `export const MAX_LOOP_SECONDS = (8 * 60) / 70; // the longest loop the deck's own copy holds: 8 beats at 70 BPM`. Add to Behaviour 3:
  - "The deck's own copy holds `Math.ceil(MAX_LOOP_SECONDS * sampleRate) + Math.round(SEAM_SECONDS * sampleRate)` frames per channel, allocated in the constructor. That is 329,143 + 240 = 329,383 at 48 kHz.
  - A loop or roll longer than `Math.ceil(MAX_LOOP_SECONDS * sampleRate)` is shortened to it. Only a grid slower than 70 BPM can ask for that, and the engine ignores such grids.
  - `double()` also does nothing when twice the loop would not fit.
  - Nothing is allocated after construction."
- **F4 (for Task 4).** Keep the loop's own copy readable by the brake. In Task 4, a brake from a loop or roll reads it.
- **F35.** Behaviour 7 stands: `catchUp()` acts only when delayed and not looping. R5.6 is amended plan-wide to match.
- **F37, new test.** Place it in `tests/unit/dsp/loopDeck.test.ts`, after "a tempo change while a loop runs…". It uses the file's helpers (`deck`, `at`, `feed`, `music`), and the figures were simulated with a reference deck. That deck also reproduces the plan's Tests 1, 2, 4 and 13 exactly.

  With the 120 BPM or the 23000-frame grid, the next loop's content would differ, so the last check discriminates.

```ts
test('a loop keeps its length and content when a new grid and then no grid arrive while it runs; only the next loop follows', () => { // Review Focus 1
  const d = deck(); const m = music(at(60));
  feed(d, m.l, m.r, 0, at(20.1)); d.loopToggle(); // the loop [at(16), at(20)): 4 beats of 24000 frames
  feed(d, m.l, m.r, at(20.1), at(21)); d.setGrid({ periodFrames: 23000, anchorFrame: 0, confident: true });
  feed(d, m.l, m.r, at(21), at(22)); d.setGrid(null);
  const looping = feed(d, m.l, m.r, at(22), at(33));
  const cycle = (k: number) => looping.l.subarray(at(24 + 4 * k) - at(22), at(28 + 4 * k) - at(22)); // the cycles that start at beats 24 and 28
  expect(cycle(0)).toEqual(cycle(1));
  expect(cycle(0).subarray(0, at(4) - 240)).toEqual(m.l.subarray(at(16), at(20) - 240)); // the same four beats; only the last 5 ms seam blends
  expect(d.state()).toMatchObject({ mode: 'loop', loopBeats: 4, exiting: false });
  d.loopToggle(); feed(d, m.l, m.r, at(33), at(37)); expect(d.state().mode).toBe('live'); // rejoined at beat 36, the cycle's end
  feed(d, m.l, m.r, at(37), at(41.3)); d.loopToggle(); // no grid now: 4 x 0.5 s = 96000 frames, ending where the key was pressed (991200, not a beat)
  const next = feed(d, m.l, m.r, at(41.3), at(53.3));
  expect(next.l.subarray(96000, 192000)).toEqual(next.l.subarray(192000, 288000));
  expect(next.l.subarray(96000, 192000 - 240)).toEqual(m.l.subarray(at(41.3) - 96000, at(41.3) - 240));
});
```

---

#### Task 4: Brake

- **F3, Interfaces [336].** Replace "interpolated with `Tape.sample`" with:

  "interpolated with `Tape.sample`, except where `Tape.sample` would need a frame not yet written. That happens when the head is within 2 frames of the newest frame written, as at the start of a brake from live. There the brake interpolates linearly between the two frames around its position."

  Task 1's `Tape.sample` and its test do not change.
  - Simulated on test 1 [341–349], as first written: `process` writes its block before reading, so the brake outputs 0 at frame 127 after the press. The largest step is 0.42 against the 0.0685 limit.
  - With this rule the largest step is 0.0653. Zero crossings per 2400 frames are 95, 84, 74, 64, 54, 44, 35, 25, 15, and the output is silent after one beat. Tests 2–4 pass as written.
- **F4, Interfaces [336].** Add: "From a loop or a roll, the brake reads the loop's own copy (Task 3), wrapping as the loop does, so a loop that has left the 90 s tape brakes like any other."
- **F31, new test.** Place it after "without a confident tempo the brake takes half a second…". It uses the file's helpers.
  - Simulated: at 24000 frames the mode is still `brake`. The last 2400 frames before that are at −9.1 dB. The deck is `stopped` and silent from 28800 frames; the largest step is 0.0653; it is back live at once at 201600.
  - The 0.5 s fallback would read `stopped` at 24000, so the test discriminates.

```ts
test('the brake takes one beat of the tempo it follows, not the half second of no tempo', () => {
  const d = new LoopDeck({ sampleRate: 48000 }); d.setGrid({ periodFrames: 28800, anchorFrame: 0, confident: true }); // 100 BPM
  const l = sine(1000, 0.5, 28800 * 10), r = l.slice();
  feed(d, l, r, 0, 28800 * 5); d.brakeToggle(); // 144000, a beat of this grid
  const first = feed(d, l, r, 28800 * 5, 28800 * 5 + 24000);
  expect(d.state().mode).toBe('brake'); // without a tempo it would have stopped by now
  expect(rmsDb(first.l.subarray(21600, 24000))).toBeGreaterThan(-12); // still sounding: the level fade is the last tenth of 28800 frames
  expect(maxDelta(first.l)).toBeLessThan(maxDelta(l) * 1.05);
  const rest = feed(d, l, r, 28800 * 5 + 24000, 28800 * 7);
  expect(d.state().mode).toBe('stopped'); expect(rmsDb(rest.l.subarray(4800))).toBeLessThan(-90); // silent from 28800 frames after the press
  d.brakeToggle(); const back = feed(d, l, r, 28800 * 7, 28800 * 9); // 201600 is a beat of this grid: back at once, faded in
  expect(back.l.subarray(480)).toEqual(l.subarray(28800 * 7 + 480, 28800 * 9));
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0 });
});
```

---

#### Task 5: Onsets and beat following

- **F25, Files.** Add "Modify: `src/dsp/svf.ts`" and "Test: `tests/unit/dsp/svf.test.ts`". The onset detector's band-passes [385] need a mode `Svf` does not have.
- **F25, Interfaces.** Add `Svf.setBandpass(hz: number, q: number, sampleRate: number)`: a band-pass with a constant 0 dB peak, coefficients `m0 = 0`, `m1 = k = 1/q`, `m2 = 0`. For Q 1 this is the plain band output.
- **F25, test.** Add `import { gainDbAt } from '../../support/measure';` to `tests/unit/dsp/svf.test.ts`, then add:
  - Simulated with the repository's `Svf` and the same measurement: 0.00 dB at the centre for both Q.
  - Q 1: −19.97 dB at 100 Hz and −21.34 dB at 10 kHz. Q 4: −31.97 dB and −33.35 dB.

```ts
test('a band-pass passes its centre unchanged and cuts a decade away', () => {
  for (const [q, decadeDb] of [[1, -18], [4, -30]] as const) {
    const gain = (hz: number) => {
      const f = [new Svf(), new Svf()] as const; f[0].setBandpass(1000, q, 48000); f[1].setBandpass(1000, q, 48000);
      return gainDbAt((l, r, n) => { for (let i = 0; i < n; i++) { l[i] = f[0].process(l[i]!); r[i] = f[1].process(r[i]!); } }, hz);
    };
    expect(Math.abs(gain(1000))).toBeLessThan(0.1); expect(gain(100)).toBeLessThan(decadeDb); expect(gain(10000)).toBeLessThan(decadeDb);
  }
});
```

- **F37, test.** "Silence and noise give no confident tempo" [398–403] becomes:

```ts
test('twelve seconds of silence, and of seeded white noise, give no confident tempo', () => {
  for (const x of [new Float32Array(12 * SR), seededNoise(12 * SR, 0.1)]) {
    const grids = runGrids(x); // every grid() after each push, in order
    expect(grids.every((g) => g === null || !g.confident)).toBe(true);
  }
});
```

- **Commit [421].** `git add src/dsp/beat src/dsp/svf.ts tests/unit/dsp/beat.test.ts tests/unit/dsp/svf.test.ts && git commit -m "Follow the beat: onset strengths and a tempo and phase tracker"`
- **Note.** Task 8's app test allows 30 s from launch for a confident 120 BPM. It relies on what the six style tests assert: confidence within 12 s of music.

---

#### Task 6: Effects

- **F26, Files.** Add "Modify: `src/shared/actions.ts`". This task now adds the new action ids, which used to be Task 7's first bullet [511]: `MusicFx.handle(id: MusicActionId, …)` and this task's tests use them, and `npm run typecheck` checks `src` and `tests`.
  - **Ids:** `MUSIC_ACTIONS` gains, in this order: `loop_toggle`, `loop_halve`, `loop_double`, `roll_1`, `roll_1_2`, `roll_1_4`, `sweep_lp`, `sweep_hp`, `echo`, `reverb`, `brake`, `bass_kill`, `catch_up`.
  - **Labels in `ACTION_LABELS`:** `Loop on / off`, `Loop length ÷ 2`, `Loop length × 2`, `Loop roll, 1 beat`, `Loop roll, ½ beat`, `Loop roll, ¼ beat`, `Low-pass sweep`, `High-pass sweep`, `Echo`, `Reverb`, `Brake / bring back`, `Bass kill`, `Catch up to live`.
  - The settings, the UI link and the music channel accept or ignore these ids without further change.
- **F7, Interfaces, `Sweep` [433].** Add: "While its position is within 5 % of the open end (in log-frequency), the output crossfades between the dry signal (at open) and the filtered one (at 5 %), as `MusicFilter` does near its centre. Entering and leaving the bypass therefore makes no step."
  - Simulated with the click test [482–488], 16 phases: a sweep whose blend lasts only 32 frames reaches −42.9 dBFS (LP) against the −60 limit.
  - With the 5 % blend: LP −86.6 dB, HP −106.3 dB, echo −104.5 dB, reverb −103.0 dB, bass kill −110.0 dB.
- **F8, Interfaces, `HoldLatch` [435].** Add: "Downs made while latching is off are not remembered: turning latching on starts with no previous down." The test at [489–494] pins this; the reference passes the whole sequence.
- **F9, `Reverb` [432].** The no-tempo decay of 2.5 s is an exception the Global Constraints now name.
- **Helpers** (`tests/unit/dsp/fx.test.ts`), as the plan describes them. These are the versions the figures below were checked with:

```ts
import { Svf } from '../../../src/dsp/svf';
const SR = 48000;
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
const run = (fx: { process(l: Float32Array, r: Float32Array, frames: number): void }, l: Float32Array, r: Float32Array, from: number, to: number) => {
  for (let i = from; i < to; i += 128) { const n = Math.min(128, to - i); fx.process(l.subarray(i, i + n), r.subarray(i, i + n), n); }
};
const win = (x: Float32Array, fromS: number, toS: number) => x.subarray(Math.round(fromS * SR), Math.round(toS * SR));
/** Peak in dBFS after a 4th-order Butterworth high-pass at 8 kHz, from 0.1 s on: a click shows there, a 437.3 Hz tone does not. */
const clickDb = (x: Float32Array) => {
  const a = new Svf(), b = new Svf(); a.setHighpass(8000, 0.5412, SR); b.setHighpass(8000, 1.3066, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const y = b.process(a.process(x[i]!)); if (i >= 0.1 * SR) peak = Math.max(peak, Math.abs(y)); }
  return peak <= 1e-10 ? -200 : 20 * Math.log10(peak);
};
/** Least-squares slope of 50 ms RMS windows from 0.1 s, while within 60 dB of the first window: RT60 = -60 / slope. */
const measuredRt60 = (x: Float32Array) => {
  const w = 0.05 * SR; const pts: [number, number][] = []; let first: number | null = null;
  for (let s = 0.1 * SR; s + w <= x.length; s += w) { const db = rmsDb(x.subarray(s, s + w)); first ??= db; if (db < first - 60) break; pts.push([s / SR, db]); }
  const mt = pts.reduce((a, p) => a + p[0], 0) / pts.length, md = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxy = 0, sxx = 0; for (const [t, d] of pts) { sxy += (t - mt) * (d - md); sxx += (t - mt) ** 2; }
  return -60 / (sxy / sxx);
};
const seededNoise = (frames: number, amplitude: number) => { let s = 1; const x = new Float32Array(frames); for (let i = 0; i < frames; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; x[i] = amplitude * (s / 2 ** 31 - 1); } return x; };
```

- **F6 and F31, test.** The first echo test [441–448] becomes the one below.
  - The repeats are measured after the send's 10 ms opening. With the plan's window, the ramp alone gave −11.37 dB, which used 0.91 dB of the 1 dB tolerance.
  - At 120 BPM, 3/4 of a beat is the same 18000 frames as no tempo, so the test runs on a 100 BPM grid (21600 frames) and without a grid.
  - After the send closes, the grid is taken away: the time stays.
  - Simulated, both cases: rep(1) −10.46, steps −6.03 and −6.03, rep(3) −22.51. Between 6 and 6.5 s: −102.4 dB and −113.5 dB. `ringing` true at the close and false at the end.

```ts
test('echo repeats a burst every three quarters of a beat of the tempo at its opening, each repeat about half the last, and rings out after release', () => {
  for (const [grid, gap] of [[{ periodFrames: 28800, anchorFrame: 0, confident: true }, 21600], [null, 18000]] as const) { // 3/4 of a 100 BPM beat; 0.375 s without a tempo
    const e = new Echo(SR); e.setGrid(grid); const l = new Float32Array(7 * SR); l.set(sine(1000, 0.5, 2400)); const r = l.slice();
    e.setSend(true); run(e, l, r, 0, 2400); e.setSend(false); expect(e.ringing).toBe(true);
    e.setGrid(null); // the time was taken when the send opened; it stays while the tail rings
    run(e, l, r, 2400, 7 * SR);
    const rep = (k: number) => toneDb(l.subarray(k * gap + 480, k * gap + 2400), 1000, SR); // from the end of the send's 10 ms opening
    expect(Math.abs(rep(1) - -10.46)).toBeLessThan(1); // 0.5 x wet 0.6
    expect(Math.abs(rep(2) - (rep(1) - 6.02))).toBeLessThan(2); expect(Math.abs(rep(3) - (rep(2) - 6.02))).toBeLessThan(2); expect(rep(3)).toBeGreaterThan(-40);
    expect(rmsDb(win(l, 6, 6.5))).toBeLessThan(-80); expect(e.ringing).toBe(false);
  }
});
```

- **F5, test.** The reverb test [454–460] becomes the one below. The impulse moves past the send's opening: at frame 0 it meets a ramp that starts at (or near) 0.
  - Simulated with a reference Freeverb tuned by the textbook formula, impulse at frame 480: RT60 1.78 s (target 2.0) and 2.22 s (target 2.5), both within 20 %.
  - With the impulse at frame 0, the same reverb measures 6.31 s and 5.50 s: almost nothing enters, and the measurement runs into `rmsDb`'s −200 dB floor.

```ts
test('reverb tails decay smoothly to the length the tempo gives', () => {
  for (const [grid, rt60] of [[g120, 2.0], [null, 2.5]] as const) {
    const v = new Reverb(SR); v.setGrid(grid); const l = new Float32Array(4 * SR); l[480] = 0.5; const r = l.slice(); // the impulse arrives once the send's 10 ms opening is over
    v.setSend(true); run(v, l, r, 0, 960); v.setSend(false); run(v, l, r, 960, 4 * SR);
    expect(Math.abs(measuredRt60(l) - rt60) / rt60).toBeLessThan(0.2); // least-squares slope of 50 ms RMS windows from 0.1 s while within 60 dB of the first
  }
});
```

- **F30, test.** The high-pass sweep test [470] is written out.
  - Simulated with the F7 blend: 100 Hz is −12.11 dB at 0.95 s and −57.02 dB at 1.95 s. It is back within 0.00 dB at 2.6–2.7 s. The 5 kHz reference moves 0.01 dB, and `active` is false.
  - The LP test as written gives −9.48 dB, then a further −38.47 dB, 0.00 dB back, and 0.03 dB at 200 Hz.

```ts
test('a held high-pass sweep thins steadily, and released it comes back', () => {
  const s = new Sweep(SR, 'hp'); const lo = sine(100, 0.25, 3 * SR), hi = sine(5000, 0.25, 3 * SR); const l = lo.map((x, i) => x + hi[i]!), r = l.slice(); const dry = l.slice();
  s.setHeld(true); run(s, l, r, 0, 2 * SR); s.setHeld(false); run(s, l, r, 2 * SR, 3 * SR);
  const at1 = toneDb(win(l, 0.9, 1.0), 100, SR), at2 = toneDb(win(l, 1.9, 2.0), 100, SR), dryLo = toneDb(win(dry, 0.9, 1.0), 100, SR);
  expect(at1).toBeLessThan(dryLo - 9); expect(at2).toBeLessThan(dryLo - 40);
  expect(Math.abs(toneDb(win(l, 2.6, 2.7), 100, SR) - dryLo)).toBeLessThan(0.5);
  expect(Math.abs(toneDb(win(l, 0.9, 1.0), 5000, SR) - toneDb(win(dry, 0.9, 1.0), 5000, SR))).toBeLessThan(0.5);
  expect(s.active).toBe(false);
});
```

  Line 497 now reads: the high-pass test is written out above, with five expectations, as the low-pass test has.
- **Unchanged and checked.** The echo mid-tail test gives −16.49 > −18.48. The bass kill gives −40.41 dB at 50 Hz held, 0.00 at 1 kHz, and 0.00 and 0.00 after release. At rest the output is exact.
- **Commit [500].** `git add src/dsp/fx src/shared/actions.ts tests/unit/dsp/fx.test.ts && git commit -m "Add echo, reverb, filter sweeps, a bass kill and the hold latch"`

---

#### Task 7: Actions, settings and the Enter layer

- **F26.** The 13 action ids and their labels were added in Task 6, so Interfaces' first bullet [511] is already done; do not add them again. `PressTracker`'s rules and `buildKeyTable`'s argument become `Pick<Settings, 'musicKeys' | 'musicEnterKeys' | 'macroKeys'>`. `KeyService` already passes the full settings, so it does not change.
- **F29, Files.** Add "Modify: `src/renderer/hud/hud.css`". The guide's styles live there, and the cell's second, smaller, muted line needs a rule.
- **F23, Test.** Add `tests/unit/main/hudMenu.test.ts`.
- **F20 and F21, `tests/unit/keys/pressTracker.test.ts`.** Replace the whole file with the one below.
  - The file's helper is `ev(key, down, timeMs, mods)`, so the plan's calls are rewritten in that order. Strike line 553's "`ev(key, down, mods, timeMs)` is the press tracker test file's helper; add it if it has none".
  - Three existing tests are rewritten for the layer: a key under Enter now acts (`kp:/` tests silence); a key carrying the Enter bit uses the layer; and `releaseAll` also lifts `echo`.
  - The three literals that build rules gain `musicEnterKeys`.

```ts
import { expect, test } from 'vitest';
import { MOD_ALT, MOD_CTRL, MOD_ENTER, MOD_SHIFT, MOD_WIN, type KeyEvent, type KeyId } from '../../../src/keys/keyIds';
import { PressTracker } from '../../../src/keys/pressTracker';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const ev = (key: KeyId, down: boolean, timeMs = 0, mods = 0): KeyEvent => ({ key, down, mods, timeMs });
const make = (macroKeys = false) => new PressTracker({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys });
test('press and release map to down and up', () => { const t = make(); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'high_down', phase: 'down' }]); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); });
test('repeats and unassigned keys emit nothing', () => { const t = make(); t.handle(ev('kp:8', true)); expect(t.handle(ev('kp:8', true))).toEqual([]); expect(t.handle(ev('kp:/', true))).toEqual([]); expect(t.handle(ev('kp:/', false))).toEqual([]); });
test('a release pairs with its press after settings change', () => { const t = make(); t.handle(ev('kp:8', true)); t.update({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' }, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys: false }); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'clutch', phase: 'down' }]); });
test('Enter acts on a quick release', () => { const t = make(); expect(t.handle(ev('kp:enter', true, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]); });
test('Enter held too long does nothing', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:enter', false, 1600))).toEqual([]); });
test('a key pressed under Enter cancels the tap; a layer key with no assignment does nothing itself', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:/', true, 1050))).toEqual([]); expect(t.handle(ev('kp:/', false, 1100))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1150))).toEqual([]); });
test('Ctrl is an alias only with macro keys on', () => { expect(make().handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([]); expect(make(true).handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([{ id: 'high_down', phase: 'down' }]); });
test('Alt with a keypad key does nothing', () => { expect(make(true).handle(ev('kp:8', true, 0, MOD_ALT))).toEqual([]); });
test('releaseAll lifts everything that is down', () => { const t = make(); t.handle(ev('kp:8', true)); t.handle(ev('kp:2', true)); expect(t.releaseAll()).toEqual([{ id: 'high_down', phase: 'up' }, { id: 'low_down', phase: 'up' }]); expect(t.releaseAll()).toEqual([]); expect(t.handle(ev('kp:8', false))).toEqual([]); });

test('Shift, Win and Ctrl together with another modifier do nothing, and the release stays silent', () => {
  for (const mods of [MOD_SHIFT, MOD_WIN, MOD_CTRL | MOD_ALT, MOD_CTRL | MOD_SHIFT]) {
    const t = make(true);
    expect(t.handle(ev('kp:8', true, 0, mods))).toEqual([]);
    expect(t.handle(ev('kp:8', true, 0, 0))).toEqual([]);
    expect(t.handle(ev('kp:8', false))).toEqual([]);
  }
});
test('a release is paired by key, whatever modifiers are held at release', () => {
  const t = make(true);
  t.handle(ev('kp:8', true, 0, MOD_CTRL));
  expect(t.handle(ev('kp:8', false, 0, MOD_ALT))).toEqual([{ id: 'high_down', phase: 'up' }]);
});
test('a key carrying the Enter bit belongs to the Enter layer even if Enter is not down here', () => {
  const t = make();
  expect(t.handle(ev('kp:8', true, 0, MOD_ENTER))).toEqual([{ id: 'echo', phase: 'down' }]);
  expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'echo', phase: 'up' }]);
  expect(t.handle(ev('kp:/', true, 10, MOD_ENTER))).toEqual([]);
  expect(t.handle(ev('kp:/', false, 20))).toEqual([]);
});
test('the Enter bit cancels a tracked Enter tap', () => {
  const t = make();
  t.handle(ev('kp:enter', true, 1000));
  t.handle(ev('kp:8', true, 1010, MOD_ENTER));
  expect(t.handle(ev('kp:enter', false, 1100))).toEqual([]);
});
test('Enter with Ctrl and macro keys behaves as Enter alone', () => {
  const t = make(true);
  t.handle(ev('kp:enter', true, 1000, MOD_CTRL));
  expect(t.handle(ev('kp:enter', false, 1100, MOD_CTRL))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
});
test('an unassigned Enter emits nothing', () => {
  const t = new PressTracker({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, enter: 'none' }, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys: false });
  t.handle(ev('kp:enter', true, 1000));
  expect(t.handle(ev('kp:enter', false, 1100))).toEqual([]);
});
test('Enter tap boundary is exclusive at 500 ms', () => {
  const t = make();
  t.handle(ev('kp:enter', true, 0));
  expect(t.handle(ev('kp:enter', false, 500))).toEqual([]);
  t.handle(ev('kp:enter', true, 0));
  expect(t.handle(ev('kp:enter', false, 499))).toHaveLength(2);
});
test('releases of keys never seen down emit nothing', () => {
  const t = make();
  expect(t.handle(ev('kp:8', false))).toEqual([]);
  expect(t.handle(ev('kp:enter', false, 100))).toEqual([]);
});
test('releaseAll forgets Enter and returns ups in press order', () => {
  const t = make();
  t.handle(ev('kp:2', true));
  t.handle(ev('kp:enter', true, 0));
  t.handle(ev('kp:8', true));
  expect(t.releaseAll()).toEqual([{ id: 'low_down', phase: 'up' }, { id: 'echo', phase: 'up' }]);
  expect(t.handle(ev('kp:enter', false, 10))).toEqual([]);
  expect(t.handle(ev('kp:2', true))).toEqual([{ id: 'low_down', phase: 'down' }]);
});

// The Enter layer (Task 7). The file's helper is ev(key, down, timeMs, mods).
test('the Enter layer sends its own actions, and Enter alone still toggles the filter', () => {
  const t = new PressTracker(DEFAULT_SETTINGS);
  expect(t.handle(ev('kp:enter', true, 0))).toEqual([]); expect(t.handle(ev('kp:4', true, 50))).toEqual([{ id: 'loop_toggle', phase: 'down' }]);
  expect(t.handle(ev('kp:4', false, 90))).toEqual([{ id: 'loop_toggle', phase: 'up' }]); expect(t.handle(ev('kp:enter', false, 120))).toEqual([]);
  expect(t.handle(ev('kp:enter', true, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]);
});
test('a held layer effect ends on its own release even when Enter came up first', () => { // Review Focus 2
  const t = new PressTracker(DEFAULT_SETTINGS);
  t.handle(ev('kp:enter', true, 0)); expect(t.handle(ev('kp:8', true, 10))).toEqual([{ id: 'echo', phase: 'down' }]);
  expect(t.handle(ev('kp:enter', false, 300))).toEqual([]); expect(t.handle(ev('kp:8', false, 900))).toEqual([{ id: 'echo', phase: 'up' }]);
});
test('keys the hook reports with the Enter modifier use the layer', () => {
  const t = new PressTracker(DEFAULT_SETTINGS); expect(t.handle(ev('kp:0', true, 0, MOD_ENTER))).toEqual([{ id: 'reverb', phase: 'down' }]);
  expect(t.handle(ev('kp:0', false, 400, MOD_ENTER))).toEqual([{ id: 'reverb', phase: 'up' }]); expect(t.handle(ev('kp:*', true, 500, MOD_ENTER))).toEqual([]);
});
```

- **F22, `tests/unit/keys/table.test.ts`.** Replace the whole file with the one below. The three existing tests pass `musicEnterKeys`, and their counts (14, 28) and order stand, because Enter is already assigned. The plan's new test follows them.

```ts
import { expect, test } from 'vitest';
import { MOD_CTRL } from '../../../src/keys/keyIds'; import { buildKeyTable } from '../../../src/keys/table'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
test('one entry per assigned key', () => { const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys: false }); expect(t).toHaveLength(14); expect(t).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true }); expect(t.some((e) => e.key === 'kp:/' || e.key === 'kp:*')).toBe(false); });
test('macro keys add Ctrl entries that ignore Num Lock', () => { const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys: true }); expect(t).toHaveLength(28); expect(t).toContainEqual({ key: 'kp:8', mods: MOD_CTRL, numLockOff: false }); });
test('plain entries come first, in keypad order, then the Ctrl entries', () => {
  const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, macroKeys: true });
  expect(t.slice(0, 14).every((e) => e.mods === 0)).toBe(true);
  expect(t.slice(14).every((e) => e.mods === MOD_CTRL)).toBe(true);
  expect(t[0]?.key).toBe('kp:0');
  expect(t[13]?.key).toBe('kp:enter');
  expect(t[14]?.key).toBe('kp:0');
});
test('Enter is captured whenever the layer has an assignment', () => {
  const s = { ...DEFAULT_SETTINGS, musicKeys: { ...DEFAULT_SETTINGS.musicKeys, enter: 'none' as const } };
  expect(buildKeyTable(s)).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true });
  const none = { ...s, musicEnterKeys: Object.fromEntries(Object.keys(s.musicEnterKeys).map((k) => [k, 'none'])) as typeof s.musicEnterKeys };
  expect(buildKeyTable(none).some((e) => e.key === 'kp:enter')).toBe(false);
});
```

- **F23, `tests/unit/main/hudMenu.test.ts`.** The test "the guide table lists every keypad key with its action label" (lines 119–127) becomes the one below. `guideKeys` returns 16 keys plus 15 layer entries `enter+<k>`; unassigned layer keys are labelled `No assignment`.

```ts
test('the guide table lists every keypad key with its action label, and the Enter layer', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'music_normalize' } });
  const keys = guideKeys(s);
  expect(keys).toHaveLength(31);
  expect(keys).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
  expect(keys).toContainEqual({ key: 'enter', label: 'Toggle music filter' });
  expect(keys).toContainEqual({ key: '*', label: 'No assignment' });
  expect(keys).toContainEqual({ key: '/', label: 'Normalize EQ and gain' });
  expect(keys).toContainEqual({ key: 'enter+4', label: 'Loop on / off' });
  expect(keys).toContainEqual({ key: 'enter+.', label: 'Brake / bring back' });
  expect(keys).toContainEqual({ key: 'enter+/', label: 'No assignment' });
  expect(keys.some((k) => k.key === 'enter+enter')).toBe(false);
});
```

- **F10, the guide app test.** This replaces line 553's sentence starting "The app test: the guide shows `HOLD ENTER`…".
  - The ids follow the Interfaces: `guide-layer-<k>`, and the legend `Second line: with keypad Enter held`. `HOLD ENTER` is dropped.
  - Append the test to `tests/app/hud.spec.ts`. It uses the file's `GUIDE`, defined at line 23.

```ts
test('the guide shows the Enter layer on a second line of each key, with a legend, and nothing in it is cut off', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-layer-4')).toHaveText('Loop on / off');
    await expect(guide.getByTestId('guide-layer-8')).toHaveText('Echo');
    await expect(guide.getByTestId('guide-layer-.')).toHaveText('Brake / bring back');
    await expect(guide.getByTestId('guide-layer-*')).toHaveText('');
    await expect(guide.getByTestId('guide-key-9')).toContainText('Highs +1.92 dB');
    await expect(guide.getByText('Second line: with keypad Enter held')).toBeVisible();
    expect(await h.main<number[]>(`${GUIDE}.getSize()`)).toEqual([366, 360]);
    // Every cell, and everything in it, shows whole: nothing overflows its box.
    const cutOff = await guide.evaluate(() => [...document.querySelectorAll('[data-testid^="guide-key-"], [data-testid^="guide-key-"] *')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.getAttribute('data-testid') ?? el.className));
    expect(cutOff).toEqual([]);
    await guide.screenshot({ path: 'test-results/guide-layer.png' });
  } finally { await h.close(); }
});
```

---

#### Task 8: The engine plays it

- **F27, Interfaces.** Add how `tape` reaches the core:
  - `startEngine`'s options gain `tape?: { loopEnd: LoopEnd; holdLatch: boolean }`.
  - The host passes `tape` in each new worklet node's `processorOptions`, beside `feel` and `music`. It keeps the latest value from `{ cmd: 'tape' }` for a rebuilt node, and forwards each `{ cmd: 'tape' }` to the core as `{ t: 'tape', … }`.
  - The worklet reads `processorOptions.tape`. `EngineCore` takes it as an option, `EngineCore({ sampleRate, feel, music?, tape? })`, with defaults `rejoin` and `false`.
- **F13, Interfaces [571].** Replace "and keeps it for a rebuilt worklet node" with: "A rebuilt worklet node is sent `{ t: 'grid', grid: null }`, because its core counts frames from 0 again and the last grid's anchor belongs to the old clock. The worker treats a hop number lower than the last one as a gap and clears its tracker; the restarted core's hops trigger that."
- **F28, Interfaces [569–570].** Add: "The core checks the new messages as it checks `input` and `probe`, and ignores:
  - a `grid` message whose `grid` is neither `null` nor an object with a finite `periodFrames` between 70 and 180 BPM at its sample rate, a finite `anchorFrame` and a boolean `confident`;
  - a `tape` message whose `loopEnd` is not `rejoin` or `continue`, or whose `holdLatch` is not a boolean;
  - an `onsets` message whose `ring` fails `isRing`."
- **F33, Interfaces [570].** Add: "The core makes the onset detector's `emit` callback once, in its constructor, and passes that same function to every `OnsetDetector.process` call. No closure is made per call."
- **F14 [615].** Read "60 × 48000 / 23225.8 is 124.00003" (23225.8 × 124 = 2,879,999.2), so 124 to one decimal.
- **F15 [615].** `signalFeeder(gen)` writes `gen(i)` for each absolute input frame `i`; see the helpers below.
- **`tests/unit/engine/core.test.ts`, imports.**
  - Make the measure import `import { rmsDb, sine, toneDb } from '../../support/measure';`.
  - Make the actions import `import { DEFAULT_FEEL, type MusicActionId } from '../../../src/shared/actions';`.
  - Add `import { Svf } from '../../../src/dsp/svf';`.
- **Helpers.** Append these after the file's `states` (line 19). `run`, `feeder` and `states` are the file's own.

```ts
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
/** Like `feeder`, for any signal: `gen(i)` is the sample at absolute input frame `i`, the same on both channels. */
const signalFeeder = (gen: (i: number) => number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = new Float32Array(k); for (let i = 0; i < k; i++) x[i] = gen(n + i); n += k; w.write(x, x, k); } }; };
/** 1 kHz at 0.25 for the first half of each 24000-frame beat, plus 8 kHz at 0.05 throughout. */
const beatGatedTone = (i: number) => (i % 24000 < 12000 ? 0.25 * Math.sin((2 * Math.PI * 1000 * i) / SR) : 0) + 0.05 * Math.sin((2 * Math.PI * 8000 * i) / SR);
/** A 1 kHz burst at 0.5 for `frames` frames from frame `from`, silence otherwise. */
const burstAt = (i: number, from: number, frames: number) => (i >= from && i < from + frames ? 0.5 * Math.sin((2 * Math.PI * 1000 * (i - from)) / SR) : 0);
/** Peak in dBFS after a 4th-order Butterworth high-pass at 8 kHz, from 0.1 s on: a click shows there, a 437.3 Hz tone does not. */
const clickDb = (x: Float32Array) => {
  const a = new Svf(), b = new Svf(); a.setHighpass(8000, 0.5412, SR); b.setHighpass(8000, 1.3066, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const y = b.process(a.process(x[i]!)); if (i >= 0.1 * SR) peak = Math.max(peak, Math.abs(y)); }
  return peak <= 1e-10 ? -200 : 20 * Math.log10(peak);
};
```

- **F11, test.** The plan's first core test [581–590] becomes the one below.
  - The EQ is now changed after the loop exists, so the test fails if the tape sits after the EQ.
  - Simulated (deck, the repository's shelf, limiter delay): the two cycles are identical, and 8 kHz goes from −26.02 dB to −20.26 dB, a rise of 5.76 dB.
  - The shelf gives +5.8 dB at its 8 kHz corner. The scan's "+5.16 dB" came from taking the peak of an 8 kHz tone sampled 6 times a cycle; it was not a gain.

```ts
test('the core loops what came in, before the EQ, and reports it', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = signalFeeder(beatGatedTone);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 10, f.feed); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'up' } });
  const before = run(core, 4, f.feed); // two cycles of 96000 frames, the first beginning with the switch into the loop
  expect(states(before.msgs).at(-1)!.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
  for (let i = 0; i < 6; i++) { core.handle({ t: 'action', ev: { id: 'high_up', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'high_up', phase: 'up' } }); }
  const after = run(core, 6, f.feed); // three more cycles; the EQ moves early in the first
  let worst = 0; for (let i = 96000; i < 192000; i++) worst = Math.max(worst, Math.abs(after.out[i]! - after.out[i + 96000]!));
  expect(worst).toBeLessThan(1e-5); // still a loop of 4 beats of 24000 frames
  const hi = (x: Float32Array) => toneDb(x.subarray(96000, 192000), 8000, SR);
  expect(hi(after.out) - hi(before.out)).toBeGreaterThan(4); // the high shelf (+11.52 dB, +5.8 dB at its 8 kHz corner) acts on the loop: the tape is before the EQ
});
```

- **F12, test.** The echo core test [591–599] becomes the one below.
  - The input reaches the core about 80 ms late (the elastic reader's fill, `src/dsp/elastic.ts:3`). With the plan's 0.2 s hold, only 960 of the burst's 2400 frames enter the echo at 80 ms, and none at 160 ms.
  - Simulated with this test's 0.4 s hold: the window reads −23.5, −21.2 and −21.2 dB for delays of 0, 80 and 160 ms.

```ts
test('echo held and released through the core rings out', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = signalFeeder((i) => burstAt(i, 5 * SR, 2400)); // a 50 ms burst written at 5 s; the core plays it about 80 ms later
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 4.9, f.feed); core.handle({ t: 'action', ev: { id: 'echo', phase: 'down' } });
  const held = run(core, 0.4, f.feed); expect(states(held.msgs).at(-1)!.fx.echo).toBe(true);
  core.handle({ t: 'action', ev: { id: 'echo', phase: 'up' } }); const after = run(core, 1, f.feed);
  expect(states(after.msgs).at(-1)!.fx.echo).toBe(false);
  expect(rmsDb(after.out.subarray(0.1 * SR, 0.4 * SR))).toBeGreaterThan(-40); // the burst's first repeat, 3/4 beat after it, while the input is silent
});
```

- **The plan's "releaseAll" and "tempo" core tests [600–611]** stay as written.
- **F28, new test.** Messages that must be ignored. A bad grid accepted would turn the tempo or the loop into NaN.

```ts
test('malformed grid, tape and onset messages are ignored', () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  const before = run(core, 3, f.feed).out;
  const bad = [{ t: 'grid' }, { t: 'grid', grid: 'x' }, { t: 'grid', grid: { periodFrames: Number.NaN, anchorFrame: 0, confident: true } },
    { t: 'grid', grid: { periodFrames: 1e9, anchorFrame: 0, confident: true } }, { t: 'grid', grid: { periodFrames: 24000, anchorFrame: Infinity, confident: true } },
    { t: 'grid', grid: { periodFrames: 24000, anchorFrame: 0, confident: 'yes' } }, { t: 'tape', loopEnd: 'sometimes', holdLatch: true },
    { t: 'tape', loopEnd: 'rejoin', holdLatch: 'yes' }, { t: 'onsets', ring: {} }, { t: 'onsets' }];
  for (const m of bad) expect(() => core.handle(m as never)).not.toThrow();
  core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'loop_toggle', phase: 'up' } });
  const { out, msgs } = run(core, 3, f.feed);
  expect(out.every(Number.isFinite)).toBe(true);
  expect(states(msgs).at(-1)!.tempo).toBe(120); expect(states(msgs).at(-1)!.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
  const lvl = (x: Float32Array) => toneDb(x.subarray(SR), 1000, SR); expect(Math.abs(lvl(out) - lvl(before))).toBeLessThan(0.5); // a 4-beat loop of the same tone
});
```

- **F36, new test.** This pins Review Focus 5 as amended plan-wide.
  - **Change from the ruling.** The ruling's measure, "every step under 1.3× the tone's largest step", cannot be used. Simulated: the echo's repeats add to the looped tone, and the largest step reaches 2.53× the tone's without any click.
  - The test therefore uses Task 6's click measure: peak after a 4th-order 8 kHz high-pass under −60 dBFS. Simulated: −92.7 dB; the 437.3 Hz tail in the muted window −18.6 dB; peak level 0.632, under the limiter's 0.8913.

```ts
test('effects and mute over a running loop never click, and a tail rings on through a mute', () => { // Review Focus 5, ruling R5.2
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(437.3); // 0.25
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  const tap = (id: MusicActionId) => { core.handle({ t: 'action', ev: { id, phase: 'down' } }); core.handle({ t: 'action', ev: { id, phase: 'up' } }); };
  const parts: Float32Array[] = []; const play = (seconds: number) => { const o = run(core, seconds, f.feed); parts.push(o.out); return o; };
  run(core, 2, f.feed); play(1); tap('loop_toggle'); // at 3 s: a 4-beat loop of the tone
  for (const id of ['echo', 'reverb', 'sweep_lp', 'sweep_hp', 'bass_kill'] as const) {
    core.handle({ t: 'action', ev: { id, phase: 'down' } }); play(0.3); core.handle({ t: 'action', ev: { id, phase: 'up' } }); play(0.7);
  }
  tap('music_mute'); play(0.5); tap('music_mute'); play(0.5);
  core.handle({ t: 'action', ev: { id: 'echo', phase: 'down' } }); play(0.3); core.handle({ t: 'action', ev: { id: 'echo', phase: 'up' } }); play(0.1);
  tap('music_mute'); const muted = play(0.4); tap('music_mute'); const end = play(0.5);
  expect(states(end.msgs).at(-1)!.tape.mode).toBe('loop');
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  expect(clickDb(all)).toBeLessThan(-60);
  expect(toneDb(muted.out.subarray(0.05 * SR, 0.35 * SR), 437.3, SR)).toBeGreaterThan(-30); // the dry tone is muted; the echo's tail rings on (R5.2)
});
```

- **`tests/app/engine.spec.ts`, import.** Add `import { rhythmWav } from '../support/rhythm';`. The file already imports `mkdtempSync`, `tmpdir` and `join`.
- **F32, test.** The rhythm test [619–624] becomes the one below.
  - The poll checks the condition itself, so a tempo that drops back to null between two reads cannot fail it.
  - The limit allows up to 10 s for the engine and input to come up, as the other tests here do, plus the 12 s of music within which Task 5 pins confidence. 30 s leaves 8 s spare inside the 60 s test limit.

```ts
test('a 120 BPM rhythm is followed: the engine reports 120 BPM', async () => {
  const rhythm = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'rhythm.wav'); rhythmWav(rhythm, 120, 8);
  const h = await launchApp({ fakeCapture: rhythm });
  try {
    await expect.poll(async () => { const t = (await h.engineState())?.tempo ?? null; return t !== null && Math.abs(t - 120) < 1; }, { timeout: 30000 }).toBe(true);
  } finally { await h.close(); }
});
```

- **F30, test.** The "loop on and off" test [625–627] is written out below.
  - It uses the rhythm WAV. The probe hears the rhythm while looping: simulated, its 1 s RMS is −24 to −16 dBFS at any offset, varying ±0.1 dB.
  - Each wait keeps at least 2 s spare. The loop's mode is set at the press. The 4-beat cycle is 2 s, with or without a confident 120, plus at most half a beat waiting for its end beat, so the exit lands within about 2.25 s of a 5 s limit.

```ts
test('loop on and off through the engine', async () => {
  const rhythm = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'rhythm.wav'); rhythmWav(rhythm, 120, 8);
  const h = await launchApp({ fakeCapture: rhythm });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    const live = await h.probe([60], 1); expect(live.rmsDb[0]).toBeGreaterThan(-40);
    await h.dispatch({ id: 'loop_toggle', phase: 'down' }); await h.dispatch({ id: 'loop_toggle', phase: 'up' });
    await expect.poll(async () => (await h.engineState())?.tape.mode, { timeout: 5000 }).toBe('loop');
    const looped = await h.probe([60], 1); // the loop replays the rhythm
    expect((await h.engineState())!.tape.mode).toBe('loop');
    expect(Math.abs(looped.rmsDb[0] - live.rmsDb[0])).toBeLessThan(6);
    await h.dispatch({ id: 'loop_toggle', phase: 'down' }); await h.dispatch({ id: 'loop_toggle', phase: 'up' });
    await expect.poll(async () => (await h.engineState())?.tape.mode, { timeout: 5000 }).toBe('live');
  } finally { await h.close(); }
});
```

---

#### Task 9: The HUD and the menus

- **F24, Interfaces [642].** The new menu items go after `Opacity`: a separator, then the submenu `When a loop ends`, then the checkbox `Hold effects stay on after a double press`. The routing items (when present) and `Show keybinds` follow.
  - Each radio item sends its own value with `setLoopEnd`, and the checkbox sends the opposite of the current `holdLatch`.
- **F24, `tests/unit/main/hudMenu.test.ts`.** Four existing label lists gain the two labels. Replace them as follows.
  - Lines 27–30 ("the menu has the items in order…"):

```ts
  expect(items.filter((i) => i.type !== 'separator').map((i) => i.label)).toEqual([
    'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
```

  - Lines 62–65 ("the routing items…"):

```ts
  expect(labels(win)).toEqual([
    'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Send apps through MiniDJ', 'Open Windows volume mixer', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
```

  - Lines 81–84 ("a missing cable offers…"):

```ts
  expect(labels(noCable)).toEqual([
    'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Send apps through MiniDJ', 'Open Windows volume mixer', 'Set up the audio cable…', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
```

  - Lines 104–111 ("without Setup's yes…"):

```ts
  expect(labels(win)).toEqual([
    'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Send apps through MiniDJ', 'Open Windows volume mixer', 'Set up the audio cable…', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
  expect(labels(other)).toEqual([
    'Keypad keys', 'Macro keys: Ctrl + keypad', 'Compact view', 'Large view', 'Anchor bottom left', 'Anchor bottom right',
    'Monitor', 'Opacity', 'When a loop ends', 'Hold effects stay on after a double press', 'Send apps through MiniDJ', 'Set up the audio cable…', 'Show keybinds', 'Hide to tray', 'Quit MiniDJ',
  ]);
```

- **The plan's menu tests** ("the three items and their commands", [644]). Add this test, which uses the file's `menu` helper:

```ts
test('the loop-end choice and the latch sit after Opacity, reflect the settings and send their commands', () => {
  const { items, sent, find, click } = menu(sanitizeSettings({ loopEnd: 'continue', holdLatch: true }));
  const order = items.filter((i) => i.type !== 'separator').map((i) => i.label);
  expect(order.indexOf('When a loop ends')).toBe(order.indexOf('Opacity') + 1);
  expect(order.indexOf('Hold effects stay on after a double press')).toBe(order.indexOf('Opacity') + 2);
  const loopEnd = find('When a loop ends').submenu as MenuItemConstructorOptions[];
  expect(loopEnd.map((m) => [m.label, m.type, m.checked])).toEqual([['Rejoin Spotify', 'radio', false], ['Carry on from the loop', 'radio', true]]);
  expect(find('Hold effects stay on after a double press')).toMatchObject({ type: 'checkbox', checked: true });
  click(find('Rejoin Spotify', loopEnd)); click(find('Carry on from the loop', loopEnd)); click(find('Hold effects stay on after a double press'));
  expect(sent).toEqual([{ cmd: 'setLoopEnd', end: 'rejoin' }, { cmd: 'setLoopEnd', end: 'continue' }, { cmd: 'setHoldLatch', on: false }]);
  const plain = menu();
  expect((plain.find('When a loop ends').submenu as MenuItemConstructorOptions[]).map((m) => m.checked)).toEqual([true, false]);
  expect(plain.find('Hold effects stay on after a double press').checked).toBe(false);
});
```

- **F18, Interfaces [641].**
  - The large view's loop and effects line is one container with `data-testid="effects"`, from x 20, cut with an ellipsis at x 345.
  - Its parts are the `<span data-testid="fx-<n>">` elements, numbered from 0.
- **F17, Interfaces [641].** The compact line is "the status, then, when any part is shown, ` · ` and those parts".
  - With no green or orange part it is the status alone, which the existing compact test at `hud.spec.ts:165` still requires.
  - It is plain text inside `status-text`, with no `fx-<n>` elements in the compact view.
- **F16, Interfaces [644].** `tempo` is checked in the large view only; the compact view has none. In the compact view, the parts are checked through the text of `status-text`.
- **F39.** Ruling R5.9, added plan-wide, covers the compact line naming the loop and effects.
- **The app test** [644] is written out below. Append it to `tests/app/hud.spec.ts`; it uses the file's `HUD` and `ENGINE`, defined at line 23. Playwright collapses runs of spaces when comparing text, so the two spaces between parts compare as one.

```ts
test('the tempo, the loop and the effects show on the HUD, and the longest line stays inside, in both views', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
    // Only the states sent here reach the page (as in the tests above): stop the engine's, and wait out the bus's stale notice.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const tape = (o: object = {}) => ({ loopBeats: 4, mode: 'live', rollBeats: null, exiting: false, behindMs: 0, ...o });
    const fx = (o: object = {}) => ({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, ...o });
    const show = (engine: object) => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, ...${JSON.stringify(engine)} }; s.routing = { ...s.routing, problem: null }; ${HUD}.webContents.send("ui:state", s); })()`);
    const looping = { tempo: 124, tape: tape({ mode: 'loop' }), fx: fx({ echo: true }) };
    const behind = { tempo: null, tape: tape({ mode: 'delayed', behindMs: 3900 }), fx: fx() };
    const everything = { tempo: 124, tape: tape({ mode: 'roll', rollBeats: 0.25, behindMs: 60000 }), fx: fx({ echo: true, reverb: true, sweepLp: true, sweepHp: true, bassKill: true }) };
    const parts = hud.locator('[data-testid^="fx-"]');
    // Large view: the tempo on the source row, the parts on their own line.
    await show(looping); await expect(hud.getByTestId('tempo')).toHaveText('124 BPM'); await expect(parts).toHaveText(['LOOP 4', 'ECHO']);
    await show(behind); await expect(hud.getByTestId('tempo')).toHaveCount(0); await expect(parts).toHaveText(['LOOP 4', '-3.9 s']);
    await show(everything); await expect(parts).toHaveText(['ROLL 1/4', 'ECHO', 'REVERB', 'LP SWEEP', 'HP SWEEP', 'BASS KILL', '-60.0 s']);
    const line = (await hud.getByTestId('effects').boundingBox())!; expect(line.x + line.width).toBeLessThanOrEqual(345 + 1);
    await hud.screenshot({ path: 'test-results/hud-large-fx.png' });
    // Compact view: the green and orange parts follow the status in its line; no tempo.
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await show(looping); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · LOOP 4  ECHO'); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    await show(behind); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · -3.9 s');
    await show({ tempo: null, tape: tape(), fx: fx() }); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING');
    await show(everything); await expect(hud.getByTestId('status-text')).toContainText('PLAYING · ROLL 1/4  ECHO');
    const box = (await hud.getByTestId('status-text').boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(11); expect(box.x + box.width).toBeLessThanOrEqual(240 - 11);
    await hud.screenshot({ path: 'test-results/hud-compact-fx.png' });
  } finally { await h.close(); }
});
```

---

#### Task 10: The Enter layer on the Windows runner

All three changes are in `tests/app/windows-e2e.spec.ts`. The key tokens already parse (`native/helper/src/cli.rs:102–125`).

- **Predicates.** Add these beside `isKp9` (line 330). The scan codes come from `cli.rs` `SendKey::codes`.

```ts
/** Keypad 8 and 4 (not the arrows that share their scan codes), and keypad Enter (the extended Enter). */
const isKp8 = (e: WitnessEvent) => e.scan === 0x48 && (e.flags & 1) === 0;
const isKp4 = (e: WitnessEvent) => e.scan === 0x4b && (e.flags & 1) === 0;
const isKpEnter = (e: WitnessEvent) => e.scan === 0x1c && (e.flags & 1) === 1;
```

- **Witness lifetime (line 704).** Change `startWitness(100)` to `startWitness(115)`. The witness must outlive the new steps (up to 23.5 s of polls) and the Num Lock check after them, inside the test's 120 s limit.
- **F19, the Enter-layer steps.** Insert after `expect(whileArmed.filter(isKp9)).toEqual([]);` (line 723), before `from = witness.events.length;` of the Num Lock part.
  - The filter check now follows the quick presses. There Enter is held for about 90 ms (30 ms per event, `native/helper/src/win/sendkeys.rs:14`), so a plain Enter tap would toggle the filter.

```ts
    // The Enter layer through the real hook: Enter held, then 8 (echo, held); then the quick Enter-4 (loop on, then off).
    const layer = async () => { const e = (await app.engineState())!; say(`fx.echo: ${e.fx.echo}; tape.mode: ${e.tape.mode}; filterOn: ${e.music.filterOn}`); return e; };
    const filterOn = (await layer()).music.filterOn;
    from = witness.events.length;
    sendKeys('kpenter:down', 'kp8:down');
    await expect.poll(async () => (await layer()).fx.echo, { timeout: 5000 }).toBe(true);
    sendKeys('kp8:up', 'kpenter:up');
    await expect.poll(async () => (await layer()).fx.echo, { timeout: 5000 }).toBe(false);
    // Enter is down for about 90 ms around a key of its layer: a tap of Enter alone would toggle the filter; this must not.
    sendKeys('kpenter:down', 'kp4', 'kpenter:up');
    await expect.poll(async () => (await layer()).tape.mode, { timeout: 5000 }).toBe('loop');
    expect((await layer()).music.filterOn).toBe(filterOn);
    sendKeys('kpenter:down', 'kp4', 'kpenter:up');
    await expect.poll(async () => (await layer()).tape.mode, { timeout: 8000 }).toBe('live');
    expect((await layer()).music.filterOn).toBe(filterOn);
    // Anything that did get through has reached the witness by now.
    await sleep(500);
    const underEnter = witness.events.slice(from);
    say(`the witness saw, with the Enter layer: ${keysText(underEnter)}`);
    expect(underEnter.filter((e) => isKp8(e) || isKp4(e) || isKpEnter(e))).toEqual([]);
```

- **Step 2** stays as written: `npm run typecheck`, and `--list` shows the test.

---

#### Task 11: Hand-over

- **`README.md`.** In addition to the plan's list:
  - The latch covers echo, reverb, both sweeps and the bass kill; a loop roll always ends on release (R5.8).
  - A tail that rings into a mute rings on through it and dies away (R5.2).
  - Catch-up acts only while MiniDJ plays behind Spotify (R5.6).
  - The compact view's status line also names the active loop and effects (R5.9).
- **`docs/preview-checklist.md`.** Add two items:
  - An echo or reverb tail heard through a mute rings on and dies away; say whether that feels right.
  - The guide's second line (the Enter layer) is readable on the PC's display scaling.
- **This plan's "Amendments made during execution"** records the pre-flight: this file and `preflight-scan.md`, with the coordinator's rulings on F1–F39.
  - It notes two departures from the scan's proposals. F36's test uses the click measure (peak after an 8 kHz high-pass), not a 1.3× step bound. F11's shelf figure is +5.8 dB, not +5.16 dB.
