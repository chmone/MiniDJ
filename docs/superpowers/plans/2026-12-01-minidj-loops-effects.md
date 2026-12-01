# MiniDJ Loops, Effects and the Extra Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish Build 1 step 5: loops, rolls, brake and catch-up cut from the tape, beat following, echo, reverb, two sweeps, a bass kill and the hold latch on the keypad's Enter layer, plus MiniDJ's own Flanger, Phaser, Gate and Crush, one chosen at a time (Enter+`/` chooses, Enter+`*` holds), with the tempo and an effects line on the HUD and a third line in the key guide.

**Architecture:** Sound work stays in plain TypeScript under `src/dsp/`, unit-tested offline. The core's chain becomes input → `LoopDeck` (tape) → `MusicChannel` → `MusicFx` (extra effect, bass kill, sweeps, echo, reverb) → limiter, with an `OnsetDetector` feeding a `BeatTracker` in a worker. The Enter layer is Enter's table in the existing `KEY_LAYERS`. The work is cut into waves of tasks that touch separate files, so several implementers can build one wave at once.

**Tech Stack:** As before: Electron 45.5.0, TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0, the Rust helper (unchanged here). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-01-minidj-loops-effects-design.md` (rulings R-l1 to R-l16), on top of `docs/superpowers/specs/2026-11-27-minidj-design.md` sections 5, 7, 9 and 13. Earlier plans whose amendments hold: `2026-11-27-minidj-core.md`, `2026-11-27-minidj-windows.md`, `2026-11-30-minidj-preview-follow-ups.md`, `2026-11-30-minidj-controls-and-look.md`, and `2026-11-30-minidj-tape-loops-effects.md` (called **TLE** below; its Task 1 is done, and this plan replaces its Tasks 2–11).

## How to read this plan

- **Waves.** Tasks are numbered *wave.task*. All tasks of a wave can be built at the same time by different implementers: each touches only the files in its **Files** block, and those blocks are disjoint within a wave. A task uses only what earlier waves made (its **Interfaces → Consumes** says what). Start a wave once every task of the wave before it is merged.
- **TLE references.** Where TLE's test code and figures still hold, this plan names them by line in `docs/superpowers/plans/2026-11-30-minidj-tape-loops-effects.md` (as it stands at commit `3edd89e`; that file is not edited). "Copy TLE 199–320" means: copy those lines of the file verbatim into the test file, then apply the changes listed. Every figure there was checked against reference code by TLE's pre-flight; do not change a figure, and if one contradicts the behaviour described, stop and report it.
- **New figures** (the extra effects, the guide's size, the effects order) were checked in a scratch build before this plan was written; the task says so where it matters.
- Run commands from the repository root. Each task ends with `npm run typecheck && npm test` green, plus the app tests it names (`npm run build && xvfb-run -a npx playwright test <files>`).

## Global Constraints

- The engine runs at 48000 Hz; one render quantum is 128 frames. Frame positions are counted from the core's start: the same clock for the tape, the onsets, the grid and the effects.
- The tape holds the last **90 s** of the Spotify channel's incoming sound, before EQ and effects.
- **Loop lengths** 1/8 to 8 beats in powers of two, **default 4**; **rolls** of 1, 1/2 and 1/4 beat, held, always rejoining. **Rejoin** (default) or **Continue** (setting `loopEnd`); Continue falls at most **60 s** behind, catches up at a quiet gap or on the catch-up key. **Brake** over about one beat; back on the beat.
- Without a confident tempo one "beat" is **0.5 s** (the reverb's decay is then 2.5 s), loops end where the key was pressed, and the HUD shows no tempo.
- **The extra effects** (R-l1–R-l7): Flanger, Phaser, Gate, Crush; one chosen at a time, **Flanger** at start; Enter+`/` chooses the next (Flanger → Phaser → Gate → Crush → Flanger), Enter+`*` holds the chosen one; choosing while it sounds switches at once. Each fades in and out over **10 ms** (480 frames) on a raised-cosine curve and is exactly off at rest. Flanger: delay 5 ms → 0.2 ms → 5 ms every **4 beats**, feedback 0.5, half wet. Phaser: six all-pass stages, 200 Hz → 4 kHz → 200 Hz every **2 beats**, half wet. Gate: steps of **1/4 beat** on the grid, open the first half, full cut, 4 ms edges. Crush: hold **6 frames**, round to **1/32**.
- **Chain:** input → onset detector (reads only) → loop deck → EQ → filter → fader → extra effect → bass kill → low-pass sweep → high-pass sweep → echo → reverb → limiter. The level meter reads after the reverb, before the limiter (R-l13).
- **The Enter layer** (keypad Enter held, then a key): `4` loop on/off, `5`/`6` halve/double, `1`/`2`/`3` roll 1, 1/2, 1/4 beat, `7` LP sweep (held), `9` HP sweep (held), `8` echo (held), `0` reverb (held), `.` brake (toggle), `+` bass kill (held), `-` catch up, `/` next effect, `*` hold effect (held). Tapping Enter alone still toggles the filter, on release, only with no other keypad key pressed meanwhile and under 0.5 s.
- **The latch** (`holdLatch`, off by default) covers echo, reverb, both sweeps, the bass kill and the extra effect; a roll always ends on release. The keypad going unarmed lets go of everything held or latched (R-l8); Reset all lets go of latched effects only (R-l9).
- Every control change, loop, effect, change of extra effect and transition is click-free. Tails ring out.
- The beat tracker runs off the audio thread. No allocation on the audio thread in steady state: no `new`, array or object literals inside `process()` paths, except the core's state messages.
- HUD and guide colours are the look's tokens only (`--hot` for what is on, `--legend` for what is quiet, `--amber` for behind, red for faults alone).
- Settings stay **version 2** (R-l14).
- Spotify must never be silent because MiniDJ is closed, crashed, frozen or unhealthy. Test hooks only in test mode (`MINIDJ_TEST=1`). App tests launch through `tests/support/launch.ts`, keep at least about 2 s of timing margin, and close the app in `finally`. Documents for the owner in plain words; runner results in `docs/windows-proofs.md` with run numbers. Commit after every task, ending the message with the executing session's attribution lines; never a model name in code, comments, docs or test names. Nothing in `src/` imports a Windows-only module.

## Review Focus

1. **The tempo changes, or the grid goes away, while a loop runs.** Expected: the running loop keeps its length and content; only the next loop, roll, echo time, brake or extra effect takes the new grid. Pinned in Task 1.1 (two tests), Task 1.2 (the echo keeps its time) and Task 1.3 (flanger, phaser and gate keep theirs).
2. **A layer key let go after Enter.** Expected: echo, a roll and the extra effect (`*` under Enter) each end on their own key's release; Enter's release toggles nothing. Pinned in Task 3.1.
3. **Continue near 60 s behind, and a loop held past the tape's 90 s.** Expected: the loop keeps playing its own copy; at its end it rejoins instead of continuing. Pinned in Task 1.1.
4. **Silence or noise in.** Expected: no confident tempo, no BPM on the HUD; loops, echo, brake and the extra effects use the 0.5 s beat; nothing jumps when confidence comes and goes. Pinned in Tasks 1.1, 1.2, 1.3, 2.1, 2.2.
5. **Every effect switched over a steady tone**, the extra one and each change of choice while held included, alone and over a running loop with a mute. Expected: no click; a tail rings on through the mute and the meter shows it. Pinned in Tasks 1.3, 2.3 and 3.2.

## File Structure and waves

```
Wave 1  1.1  tests/support/rhythm.ts, src/dsp/loopDeck.ts (+ tests)                  test signals; the loop deck
        1.2  src/dsp/fx/{echo,reverb,sweep,bassKill,latch}.ts (+ fx.test.ts)          effects with tails, hold filters, latch
        1.3  src/dsp/fx/{wetShare,flanger,phaser,gate,crush}.ts (+ extraFx.test.ts)   the extra effects
Wave 2  2.1  src/dsp/loopDeck.ts (+ test)                                              brake
        2.2  src/dsp/beat/{onset,tracker}.ts, src/dsp/svf.ts (+ tests)                 beat following
        2.3  src/dsp/fx/musicFx.ts (+ musicFx.test.ts)                                 the effects module
        2.4  src/shared/actions.ts (+ actions.test.ts)                                 the new action ids and labels
Wave 3  3.1  src/shared/settings.ts, src/keys/{layers,pressTracker,table}.ts,
             src/main/windows/guideWindow.ts (guideKeys, * label) (+ tests)            the Enter layer
        3.2  src/shared/state.ts, src/engine/{protocol,core,host}.ts
             (+ tests, tests/app/tape.spec.ts)                                         the engine core plays it
Wave 4  4.1  src/renderer/hud/{Hud.tsx,format.ts} (+ tests, tests/app/hudEffects.spec.ts)   tempo and effects line
        4.2  src/renderer/guide/{main.tsx,legend.ts}, src/renderer/hud/hud.css,
             src/main/windows/guideWindow.ts (size) (+ tests)                          the guide's third line
        4.3  src/engine/{beat.worker.ts,beatFeed.ts,host.ts,worklet.ts},
             src/preload/engine.ts (+ tests)                                           the beat worker, the tape choices in the host
        4.4  tests/app/windows-e2e.spec.ts, tests/app/globalKeys.spec.ts               the Enter layer through the hook
Wave 5  5.1  src/engine/protocol.ts (config), src/main/{index,bus}.ts,
             src/main/windows/hudWindow.ts (+ tests, tests/app/loopSettings.spec.ts)   loop end and latch, menu to engine
Wave 6  6.1  README.md, docs/preview-checklist.md, docs/windows-proofs.md, this plan   hand-over
```

---

## Wave 1

### Task 1.1: The test signals and the loop deck

TLE Tasks 2 and 3, with TLE's amendments F2, F33 and F37, and one addition: `releaseAll()`. Read the design's section 6.1 and TLE's Task 3 behaviour list before starting.

**Files:**
- Create: `tests/support/rhythm.ts`, `tests/unit/support/rhythm.test.ts`, `src/dsp/loopDeck.ts`, `tests/unit/dsp/loopDeck.test.ts`

**Interfaces:**
- Consumes: `Tape`, `BeatGrid`, `beatFrames`, `nearestPoint`, `nextPoint`, `raisedCosine` (done); `writeWav` (`tests/support/wav.ts`).
- Produces (`tests/support/rhythm.ts`): `clickTrack`, `drumPattern`, `rhythmWav` exactly as TLE 123–125 says, plus F2 (TLE 740): "The pattern is the sum of its sounds times 0.75, so that a kick and a snare on the same beat stay under 1."
- Produces (`src/dsp/loopDeck.ts`): everything in TLE 162–181 (`LoopEnd`, `LOOP_BEATS`, `SEAM_SECONDS`, `SWITCH_SECONDS`, `CATCH_UP_SECONDS`, `GAP_CATCH_UP_SECONDS`, `GAP_DB`, `GAP_SECONDS`, `MAX_BEHIND_SECONDS`, `LoopDeckState`, `class LoopDeck`), with the behaviour of TLE 184–194 and F33 (TLE 749–753: `MAX_LOOP_SECONDS = (8 * 60) / 70`, the deck's own copy of `Math.ceil(MAX_LOOP_SECONDS * sampleRate) + Math.round(SEAM_SECONDS * sampleRate)` frames a channel allocated in the constructor, longer loops shortened to it, `double()` doing nothing when twice the loop would not fit, nothing allocated after construction). F4: keep the loop's own copy readable by the brake (Task 2.1 reads it). `brakeToggle()` stays a no-op until Task 2.1.
- Produces, added: `releaseAll(): void` — lets go of a held roll exactly as its own `rollUp` would (the roll exits at the end of its cycle and rejoins live); a loop, a delay or a brake is left as it is. The engine calls it when the keypad stops being armed.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/support/rhythm.test.ts`: copy TLE 130–142.
  - `tests/unit/dsp/loopDeck.test.ts`: write the helpers TLE 196 describes (`B`, `grid`, `feed`, `clicksIn`, `beatsOf`, `music`, and `sine`, `maxDelta`, `rmsDb` from `tests/support/measure.ts`; `clickTrack` from `tests/support/rhythm.ts`), then copy TLE 199–320, then F37's test (TLE 761–776) after "a tempo change while a loop runs…", then this one:

```ts
test('releaseAll lets go of a held roll as its release would, and leaves a loop alone', () => {
  const d = deck('continue'); const q = clickTrack({ frames: at(24), periodFrames: B / 4 });
  feed(d, q.l, q.r, 0, 483400); d.rollDown(0.25); feed(d, q.l, q.r, 483400, 500000); d.releaseAll();
  const after = feed(d, q.l, q.r, 500000, 516000); // as in the roll test: out at the end of the roll cycle, then live, in continue mode too
  expect(clicksIn(after, 500000).map(([pos, h]) => [pos, Math.round((h - 0.2) * 1000)])).toEqual([[504000, 84], [510000, 85]]);
  expect(d.state()).toMatchObject({ mode: 'live', rollBeats: null, behindMs: 0 });
  const e = deck(); const c = clickTrack({ frames: at(27), periodFrames: B });
  feed(e, c.l, c.r, 0, at(20.1)); e.loopToggle(); feed(e, c.l, c.r, at(20.1), at(21)); e.releaseAll();
  feed(e, c.l, c.r, at(21), at(26)); expect(e.state()).toMatchObject({ mode: 'loop', exiting: false });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/support/rhythm.test.ts tests/unit/dsp/loopDeck.test.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** `tests/support/rhythm.ts` and `LoopDeck` (two read heads and one crossfade ramp cover every transition; TLE 326).
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add tests/support/rhythm.ts tests/unit/support/rhythm.test.ts src/dsp/loopDeck.ts tests/unit/dsp/loopDeck.test.ts && git commit -m "Add the test rhythms and the loop deck: loops cut from the tape, rolls, rejoin, continue and catch-up"`

---

### Task 1.2: Echo, reverb, sweeps, bass kill and the hold latch

TLE Task 6's effect units, with amendments F5–F9, F30, F31; the effects module itself is Task 2.3. One addition to the latch for release-all and Reset all.

**Files:**
- Create: `src/dsp/fx/echo.ts`, `src/dsp/fx/reverb.ts`, `src/dsp/fx/sweep.ts`, `src/dsp/fx/bassKill.ts`, `src/dsp/fx/latch.ts`, `tests/unit/dsp/fx.test.ts`

**Interfaces:**
- Consumes: `BeatGrid`, `beatFrames` (done); `Svf` (`src/dsp/svf.ts`, unchanged).
- Produces: `Echo`, `Reverb`, `Sweep`, `BassKill` exactly as TLE 431–434 say, with F7 (TLE 856: the sweep crossfades with the dry signal within 5 % of its open end) and F9 (the reverb's 2.5 s without a tempo). Each class: `constructor(sampleRate: number)` (`Sweep`: `constructor(sampleRate: number, kind: 'lp' | 'hp')`), `process(l: Float32Array, r: Float32Array, frames: number): void` in place; `Echo` and `Reverb`: `setSend(open: boolean)`, `setGrid(grid: BeatGrid | null)`, `readonly ringing: boolean`; `Sweep` and `BassKill`: `setHeld(held: boolean)`, `readonly active: boolean`.
- Produces: `LATCH_WINDOW_SECONDS = 0.4`; `class HoldLatch { constructor(sampleRate: number); setEnabled(on: boolean): void; down(frame: number): boolean; up(frame: number): boolean; readonly on: boolean; readonly latched: boolean; readonly pressed: boolean; reset(): void }`. The rules (TLE 435 and F8, made exact):
  - `down(f)`: `pressed` becomes true. If `latched`: it unlatches (`latched` and `on` false), and this press is not remembered as a previous down. Otherwise, with latching enabled and a remembered previous down at most `0.4 · sampleRate` frames before `f`, it latches (`latched` true). Either way `on` becomes true, and `f` is remembered as the previous down only while latching is enabled. Returns `on`.
  - `up(f)`: `pressed` becomes false. After an unlatching press: nothing more, returns false. If `latched`: stays on, returns true. Otherwise `on` becomes false, returns false.
  - `reset()`: off, not latched, not pressed, no remembered down.

- [ ] **Step 1: Write the failing tests** in `tests/unit/dsp/fx.test.ts`, in this order:
  - imports: `import { expect, test } from 'vitest';`, `import { Svf } from '../../../src/dsp/svf';`, `import { BassKill } from '../../../src/dsp/fx/bassKill';`, `import { Echo } from '../../../src/dsp/fx/echo';`, `import { HoldLatch } from '../../../src/dsp/fx/latch';`, `import { Reverb } from '../../../src/dsp/fx/reverb';`, `import { Sweep } from '../../../src/dsp/fx/sweep';`, `import { rmsDb, sine, toneDb } from '../../support/measure';`
  - the helpers: copy TLE 865–885 (TLE 864, the `Svf` import, is already above);
  - copy TLE 895–906 (the echo test, F6/F31), TLE 449–453 (echo mid-tail), TLE 914–920 (reverb, F5), TLE 461–469 (low-pass sweep), TLE 928–936 (high-pass sweep, F30), TLE 471–477 (bass kill), TLE 489–494 (the latch);
  - then this one:

```ts
test('the latch says when it holds an effect on by itself; reset forgets everything; the press that unlatches is not remembered', () => {
  const a = new HoldLatch(48000); a.setEnabled(true);
  a.down(0); expect([a.on, a.latched, a.pressed]).toEqual([true, false, true]); a.up(4800); expect([a.on, a.latched, a.pressed]).toEqual([false, false, false]);
  expect(a.down(9600)).toBe(true); expect([a.latched, a.pressed]).toEqual([true, true]); expect(a.up(12000)).toBe(true); expect([a.on, a.latched, a.pressed]).toEqual([true, true, false]);
  a.reset(); expect([a.on, a.latched, a.pressed]).toEqual([false, false, false]);
  expect(a.down(14000)).toBe(true); expect(a.up(15000)).toBe(false); // nothing before the reset counts: an ordinary hold
  const b = new HoldLatch(48000); b.setEnabled(true);
  b.down(0); b.up(1000); b.down(5000); b.up(6000); expect(b.latched).toBe(true);
  expect(b.down(40000)).toBe(false); expect(b.up(41000)).toBe(false); expect(b.latched).toBe(false);
  expect(b.down(45000)).toBe(true); expect(b.up(46000)).toBe(false); // 0.1 s after the press that unlatched, yet an ordinary hold
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/fx.test.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** the five modules.
- [ ] **Step 4: Run** the same — Expected: PASS (TLE 940 lists the unchanged figures). Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/fx/echo.ts src/dsp/fx/reverb.ts src/dsp/fx/sweep.ts src/dsp/fx/bassKill.ts src/dsp/fx/latch.ts tests/unit/dsp/fx.test.ts && git commit -m "Add echo, reverb, filter sweeps, a bass kill and the hold latch"`

---

### Task 1.3: The extra effects: flanger, phaser, gate and crush

New (R-l1, R-l3, R-l6, R-l7). Read the design's section 6.3. All figures below were checked against reference code in a scratch build: switching on and off over a 437.3 Hz tone gave −102.5 dB (flanger), −81.2 dB (phaser) and −96.8 dB (gate) on the click measure; the flanger's delay read back as 239, 48, 10, 48, 240 and 48 frames; flanger and phaser repeated to within 3e-9 a cycle apart and differed by 0.36 and 0.25 half a cycle apart; the phaser notched 200 Hz by 30.9 dB at the press and 4 kHz by 50.1 dB half a cycle later; noise changed by −3.4 dB (flanger) and −1.4 dB (phaser); the crush matched its formula exactly.

**Files:**
- Create: `src/dsp/fx/wetShare.ts`, `src/dsp/fx/flanger.ts`, `src/dsp/fx/phaser.ts`, `src/dsp/fx/gate.ts`, `src/dsp/fx/crush.ts`, `tests/unit/dsp/extraFx.test.ts`

**Interfaces:**
- Consumes: `BeatGrid`, `beatFrames`, `raisedCosine` (done).
- Produces (`wetShare.ts`): `EXTRA_FADE_SECONDS = 0.01`; `class WetShare { constructor(sampleRate: number); on: boolean; readonly frames: number /* Math.max(1, Math.round(EXTRA_FADE_SECONDS * sampleRate)): 480 */; step(): number; readonly idle: boolean }` — a count `j` from 0 to `frames`; each `step()` first moves `j` one toward `frames` while `on`, toward 0 while off, then returns `raisedCosine(j, frames)`; `idle` is `!on && j === 0`.
- Produces, one class per file, each with this shape: `constructor(sampleRate: number)`; `setGrid(grid: BeatGrid | null): void` (the latest grid, read when switched on); `setOn(on: boolean, frame: number): void` (`frame` is the core's frame position of the next `process` call's first frame, read only when switching on from idle); `process(l: Float32Array, r: Float32Array, frames: number): void` (in place, both channels alike); `readonly active: boolean` (on, or still fading out). Each mixes `out = x + m · (wet − x)` with `m` its `WetShare`'s step for that frame. "From idle" means `active` was false; switched on again while still fading out, an effect keeps its counters and grid, so nothing jumps.
  - `flanger.ts`: `FLANGER_CYCLE_BEATS = 4`, `FLANGER_LONG_MS = 5`, `FLANGER_SHORT_MS = 0.2`, `FLANGER_FEEDBACK = 0.5`; `class Flanger`. From idle: cycle `P = beatFrames(grid, 4, sampleRate)`, counter `k = 0`. Each frame: `s = (1 − cos(2πk/P)) / 2`, delay `D = long · (short / long)^s` frames (`long` = 240, `short` = 9.6 at 48 kHz); `d` = the delay line read `D` frames back with linear interpolation; write `x + 0.5 · d` into the line; `wet = 0.5 · (x + d)`; then `k += 1`. **The delay line runs whether on or not:** while idle it is read at `long` and written as above, and only the output is left alone; when the share reaches idle, `k` returns to 0. (A line filled only while on clicks at −26 dB when switched on.)
  - `phaser.ts`: `PHASER_CYCLE_BEATS = 2`, `PHASER_LOW_HZ = 200`, `PHASER_HIGH_HZ = 4000`, `PHASER_STAGES = 6`; `class Phaser`. From idle: `P = beatFrames(grid, 2, sampleRate)`, `k = 0`. At every frame where `k % 32 === 0`: `s` as above, `fc = 200 · 20^s`, `t = tan(π · fc / sampleRate)`, `a = (t − 1)/(t + 1)`. Six first-order all-passes per channel in series, each `y = a·x + z; z = x − a·y`; `wet = 0.5 · (x + y6)`. When the share reaches idle the stages' state is cleared. Idle, it skips its work.
  - `gate.ts`: `GATE_STEP_BEATS = 0.25`, `GATE_EDGE_SECONDS = 0.004`; `class Gate`. From idle: step `S = beatFrames(grid, 0.25, sampleRate)`; origin = the grid's `anchorFrame` with a confident grid, else `frame`; its own frame counter starts at `frame`. Each frame `n`: `u = (n − origin) mod S` (non-negative); `g = u < S/2 ? raisedCosine(u, E) : 1 − raisedCosine(u − S/2, E)` with `E = round(0.004 · sampleRate)` = 192; the output is `x · (1 − m + m·g)`.
  - `crush.ts`: `CRUSH_HOLD_FRAMES = 6`, `CRUSH_LEVELS = 32`; `class Crush`. From idle its hold count restarts at 0. Each frame: when the count is 0, each channel's held value becomes `Math.round(x · 32) / 32`; the count runs 0…5; `wet` = the held value. `setGrid` stores nothing it uses.

- [ ] **Step 1: Write the failing tests** — `tests/unit/dsp/extraFx.test.ts`:

```ts
import { expect, test } from 'vitest';
import { raisedCosine } from '../../../src/dsp/crossfade';
import { Svf } from '../../../src/dsp/svf';
import { Crush, CRUSH_HOLD_FRAMES, CRUSH_LEVELS } from '../../../src/dsp/fx/crush';
import { Flanger } from '../../../src/dsp/fx/flanger';
import { Gate } from '../../../src/dsp/fx/gate';
import { Phaser } from '../../../src/dsp/fx/phaser';
import { EXTRA_FADE_SECONDS } from '../../../src/dsp/fx/wetShare';
import { rmsDb, sine, toneDb } from '../../support/measure';

const SR = 48000;
const g120 = { periodFrames: 24000, anchorFrame: 0, confident: true };
const g100 = { periodFrames: 28800, anchorFrame: 1000, confident: true }; // 100 BPM, its beats at 1000 + k · 28800
type Extra = { setGrid(g: typeof g120 | null): void; setOn(on: boolean, frame: number): void; process(l: Float32Array, r: Float32Array, frames: number): void; readonly active: boolean };
const makers: [string, () => Extra][] = [['flanger', () => new Flanger(SR)], ['phaser', () => new Phaser(SR)], ['gate', () => new Gate(SR)], ['crush', () => new Crush(SR)]];
const run = (fx: Extra, l: Float32Array, r: Float32Array, from: number, to: number) => {
  for (let i = from; i < to; i += 128) { const n = Math.min(128, to - i); fx.process(l.subarray(i, i + n), r.subarray(i, i + n), n); }
};
/** Peak in dBFS after a 4th-order Butterworth high-pass at 8 kHz, from 0.1 s on: a click shows there, a 437.3 Hz tone does not. */
const clickDb = (x: Float32Array) => {
  const a = new Svf(), b = new Svf(); a.setHighpass(8000, 0.5412, SR); b.setHighpass(8000, 1.3066, SR);
  let peak = 0; for (let i = 0; i < x.length; i++) { const y = b.process(a.process(x[i]!)); if (i >= 0.1 * SR) peak = Math.max(peak, Math.abs(y)); }
  return peak <= 1e-10 ? -200 : 20 * Math.log10(peak);
};
const seededNoise = (frames: number, amplitude: number) => { let s = 1; const x = new Float32Array(frames); for (let i = 0; i < frames; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; x[i] = amplitude * (s / 2 ** 31 - 1); } return x; };

test('each extra effect, off, leaves the sound exactly as it was, and so it does again 10 ms after being switched off', () => {
  for (const [name, make] of makers) {
    const fx = make(); fx.setGrid(g120); const x = seededNoise(2 * SR, 0.3); const l = x.slice(), r = x.slice();
    run(fx, l, r, 0, SR / 2); expect(l.subarray(0, SR / 2), name).toEqual(x.subarray(0, SR / 2)); expect(fx.active, name).toBe(false);
    fx.setOn(true, SR / 2); expect(fx.active, name).toBe(true); run(fx, l, r, SR / 2, SR); fx.setOn(false, SR); run(fx, l, r, SR, 2 * SR);
    const back = SR + Math.round(EXTRA_FADE_SECONDS * SR); // 480 frames after the release
    expect(l.subarray(back), name).toEqual(x.subarray(back)); expect(r.subarray(back), name).toEqual(x.subarray(back)); expect(fx.active, name).toBe(false);
    expect(l.subarray(SR / 2 + 480, SR).some((v, i) => v !== x[SR / 2 + 480 + i]), name).toBe(true); // and it did change the sound while on
  }
});

test('the flanger sweeps its delay from 5 ms at the press to 0.2 ms half a cycle later and back, a cycle every 4 beats', () => {
  const f = new Flanger(SR); f.setGrid(g120); const N0 = 1000, n = N0 + 2 * 96000 + 1000; const l = new Float32Array(n), r = new Float32Array(n);
  // [frames after the press, the delay then in frames]: 240 frames is 5 ms, 48 is 1 ms, 9.6 is 0.2 ms; a cycle is 96000 frames
  const marks = [[960, 239.2], [24000, 48], [48000, 9.6], [72000, 48], [95040, 239.2], [120000, 48]] as const;
  for (const [k] of marks) { l[N0 + k] = 0.5; r[N0 + k] = 0.5; }
  run(f, l, r, 0, N0); f.setOn(true, N0); run(f, l, r, N0, n);
  for (const [k, delay] of marks) {
    const t0 = N0 + k; let at = -1, peak = 0;
    for (let t = t0 + 3; t < t0 + 300; t++) if (Math.abs(l[t]!) > peak) { peak = Math.abs(l[t]!); at = t; }
    expect(Math.abs(at - t0 - delay), `the click ${k} frames after the press`).toBeLessThanOrEqual(1);
  }
});

test('the flanger and the phaser repeat exactly once a cycle of the tempo at the press (4 and 2 beats), and not at half a cycle', () => {
  for (const [name, make, beats] of [['flanger', () => new Flanger(SR), 4], ['phaser', () => new Phaser(SR), 2]] as const) {
    for (const [grid, beat] of [[g100, 28800], [null, 24000]] as const) {
      const cycle = beats * beat; const fx = make(); fx.setGrid(grid); const l = sine(500, 0.25, 4 * cycle), r = l.slice();
      fx.setOn(true, 0); fx.setGrid(g120); // a new grid while it sounds: the cycle stays the one taken at the press
      run(fx, l, r, 0, 4 * cycle);
      let same = 0, half = 0; for (let i = cycle; i < 2 * cycle; i++) { same = Math.max(same, Math.abs(l[i]! - l[i + cycle]!)); half = Math.max(half, Math.abs(l[i]! - l[i + cycle / 2]!)); }
      expect(same, `${name} ${grid ? '100 BPM' : 'no tempo'}`).toBeLessThan(1e-5); expect(half, `${name} ${grid ? '100 BPM' : 'no tempo'}`).toBeGreaterThan(0.1);
    }
  }
});

test('the phaser notches 200 Hz at the press and 4 kHz half a cycle later', () => {
  for (const [hz, from, notched] of [[200, 480, true], [4000, 23520, true], [200, 23520, false], [4000, 480, false]] as const) {
    const p = new Phaser(SR); p.setGrid(g120); const l = sine(hz, 0.25, 30000), r = l.slice(); const dry = l.slice();
    p.setOn(true, 0); run(p, l, r, 0, 30000);
    const change = toneDb(l.subarray(from, from + 960), hz) - toneDb(dry.subarray(from, from + 960), hz);
    if (notched) expect(change, `${hz} Hz from ${from}`).toBeLessThan(-20); else expect(Math.abs(change), `${hz} Hz from ${from}`).toBeLessThan(1);
  }
});

test('flanger and phaser change the level of noise by little', () => {
  for (const [name, make, lo, hi] of [['flanger', () => new Flanger(SR), -5, 0], ['phaser', () => new Phaser(SR), -3, 0]] as const) {
    const fx = make(); fx.setGrid(g120); const x = seededNoise(4 * SR, 0.25); const l = x.slice(), r = x.slice(); fx.setOn(true, 0); run(fx, l, r, 0, 4 * SR);
    const change = rmsDb(l.subarray(SR)) - rmsDb(x.subarray(SR));
    expect(change, name).toBeGreaterThan(lo); expect(change, name).toBeLessThan(hi);
  }
});

test('the gate opens for the first half of each quarter beat of the grid, closes to silence, and keeps its steps when the grid changes', () => {
  const g = new Gate(SR); g.setGrid(g100); const l = sine(1000, 0.5, 2 * SR), r = l.slice(); const dry = l.slice();
  run(g, l, r, 0, 30000); g.setOn(true, 30000); g.setGrid(g120); run(g, l, r, 30000, 2 * SR); // steps of 7200 frames from 1000
  for (let k = 5; k < 12; k++) {
    const step = 1000 + k * 7200;
    expect(Math.abs(rmsDb(l.subarray(step + 500, step + 3100)) - rmsDb(dry.subarray(step + 500, step + 3100))), `open ${k}`).toBeLessThan(0.01);
    expect(rmsDb(l.subarray(step + 4100, step + 6700)), `closed ${k}`).toBeLessThan(-100);
  }
});

test('without a confident tempo the gate steps every 0.125 s from the press', () => {
  const g = new Gate(SR); g.setGrid({ ...g120, confident: false }); const l = sine(1000, 0.5, SR), r = l.slice(); const dry = l.slice();
  run(g, l, r, 0, 10000); g.setOn(true, 10000); run(g, l, r, 10000, SR);
  for (let k = 0; k < 5; k++) {
    const step = 10000 + k * 6000;
    expect(Math.abs(rmsDb(l.subarray(step + 500, step + 2500)) - rmsDb(dry.subarray(step + 500, step + 2500))), `open ${k}`).toBeLessThan(0.01);
    expect(rmsDb(l.subarray(step + 3500, step + 5500)), `closed ${k}`).toBeLessThan(-100);
  }
});

test('the crush holds each sample for 6 frames from the press and rounds it to 1/32, faded in and out over 10 ms', () => {
  const c = new Crush(SR); const l = sine(437.3, 0.5, SR), r = l.slice(); const x = l.slice(); const fade = Math.round(EXTRA_FADE_SECONDS * SR);
  run(c, l, r, 0, 10000); c.setOn(true, 10000); run(c, l, r, 10000, 30000); c.setOn(false, 30000); run(c, l, r, 30000, SR);
  let worst = 0;
  for (let i = 0; i < SR; i++) {
    let want = x[i]!;
    if (i >= 10000) {
      const held = Math.round(x[10000 + CRUSH_HOLD_FRAMES * Math.floor((i - 10000) / CRUSH_HOLD_FRAMES)]! * CRUSH_LEVELS) / CRUSH_LEVELS;
      const j = i < 30000 ? Math.min(fade, i - 10000 + 1) : Math.max(0, fade - (i - 30000 + 1)); // the wet share's place on its curve
      want = x[i]! + raisedCosine(j, fade) * (held - x[i]!);
    }
    worst = Math.max(worst, Math.abs(l[i]! - want), Math.abs(r[i]! - want));
  }
  expect(worst).toBeLessThan(1e-6); expect(c.active).toBe(false); expect([CRUSH_HOLD_FRAMES, CRUSH_LEVELS, fade]).toEqual([6, 32, 480]);
});

test('flanger, phaser and gate switched on and off never click', () => {
  for (const [name, make] of makers.slice(0, 3)) for (let phase = 0; phase < 16; phase++) {
    const fx = make(); fx.setGrid(g120); const l = sine(437.3, 0.5, 3 * SR), r = l.slice(); const on = Math.round((0.5 + phase / 160) * SR), off = on + Math.round(0.3 * SR);
    run(fx, l, r, 0, on); fx.setOn(true, on); run(fx, l, r, on, off); fx.setOn(false, off); run(fx, l, r, off, 3 * SR);
    expect(clickDb(l), `${name} at phase ${phase}`).toBeLessThan(-60);
  }
});

test('switched on again while fading out, an effect picks up where it was, without a click', () => {
  for (const [name, make] of makers.slice(0, 3)) {
    const fx = make(); fx.setGrid(g120); const l = sine(437.3, 0.5, 2 * SR), r = l.slice();
    run(fx, l, r, 0, SR / 2); fx.setOn(true, SR / 2); run(fx, l, r, SR / 2, SR); fx.setOn(false, SR); run(fx, l, r, SR, SR + 200); fx.setOn(true, SR + 200); run(fx, l, r, SR + 200, 2 * SR);
    expect(clickDb(l), name).toBeLessThan(-60); expect(fx.active, name).toBe(true);
  }
});
```

  (The crush makes high frequencies by design, so the click measure does not apply to it; its exact formula test covers its switching.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/extraFx.test.ts` — Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** the five modules as the Interfaces block says.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/fx/wetShare.ts src/dsp/fx/flanger.ts src/dsp/fx/phaser.ts src/dsp/fx/gate.ts src/dsp/fx/crush.ts tests/unit/dsp/extraFx.test.ts && git commit -m "Add MiniDJ's own flanger, phaser, gate and crush"`

---

## Wave 2

### Task 2.1: The brake

TLE Task 4 with amendments F3, F4 and F31, and one addition: the brake holds the deck until it is brought back (R-l18).

**Files:**
- Modify: `src/dsp/loopDeck.ts`, `tests/unit/dsp/loopDeck.test.ts`

**Interfaces:**
- Consumes: `LoopDeck` and the test file's helpers (Task 1.1); `Tape.sample` (done).
- Produces: `export const BRAKE_FADE_IN_SECONDS = 0.01`; `brakeToggle()` exactly as TLE 336 says, with F3 (TLE 785–787: where `Tape.sample` would need a frame not yet written, as at the start of a brake from live, the brake interpolates linearly between the two frames around its position) and F4 (TLE 790: from a loop or a roll it reads the loop's own copy, wrapping as the loop does). While braking or stopped, `state()` reads `mode: 'brake'` or `'stopped'`, `rollBeats: null`, `exiting: false`, `behindMs: 0` (bringing it back always lands on live).
- Produces, added (R-l18): while braking or stopped, `loopToggle`, `rollDown`, `rollUp`, `catchUp` and `releaseAll` do nothing, and `halve`/`double` only change `loopBeats` within `LOOP_BEATS`, as when not looping. Only `brakeToggle()` ends it.

- [ ] **Step 1: Write the failing tests** — in `tests/unit/dsp/loopDeck.test.ts`, add the helper `const zeroCrossings = (x: Float32Array) => { let n = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1]! < 0) !== (x[i]! < 0)) n++; return n; };`, then copy TLE 341–371, then F31's test (TLE 796–809), then these two:

```ts
test("a brake from a loop that has left the tape slows the loop's own copy", () => { // F4
  const d = deck(); const l = sine(1000, 0.5, at(266)), r = l.slice();
  feed(d, l, r, 0, at(20.1)); d.loopToggle(); feed(d, l, r, at(20.1), at(260)); // 120 s on: the loop's beats 16 to 19 have left the 90 s tape
  d.brakeToggle(); const out = feed(d, l, r, at(260), at(262));
  expect(rmsDb(out.l.subarray(0, 4800))).toBeGreaterThan(-12); // full level at first: the copy, not the silence of a tape that no longer holds it
  const zc = Array.from({ length: 9 }, (_, k) => zeroCrossings(out.l.subarray(k * 2400, (k + 1) * 2400)));
  for (let k = 1; k < 9; k++) expect(zc[k]).toBeLessThan(zc[k - 1]!);
  expect(maxDelta(out.l)).toBeLessThan(maxDelta(l) * 1.05); expect(d.state().mode).toBe('stopped');
});
test('while braking or stopped, the loop, roll and catch-up keys do nothing, and the brake still comes back on the beat', () => { // R-l18
  const d = deck('continue'); const l = sine(1000, 0.5, at(26)), r = l.slice();
  feed(d, l, r, 0, at(20)); d.brakeToggle(); feed(d, l, r, at(20), at(20.5));
  d.loopToggle(); d.rollDown(1); d.catchUp(); expect(d.state()).toMatchObject({ mode: 'brake', rollBeats: null, exiting: false, behindMs: 0 });
  feed(d, l, r, at(20.5), at(22)); d.rollUp(1); d.releaseAll(); d.loopToggle(); d.halve();
  expect(d.state()).toMatchObject({ mode: 'stopped', loopBeats: 2 });
  d.brakeToggle(); const out = feed(d, l, r, at(22), at(25));
  expect(out.l.subarray(480)).toEqual(l.subarray(at(22) + 480, at(25))); // 22 is a beat: back at once, after the fade-in
  expect(d.state()).toMatchObject({ mode: 'live', behindMs: 0, exiting: false, loopBeats: 2 });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/loopDeck.test.ts` — Expected: FAIL, the brake tests (the mode stays `live`).
- [ ] **Step 3: Implement** the brake in `LoopDeck` (a third head is not needed: the brake is the playing head moving at a falling speed).
- [ ] **Step 4: Run** the same — Expected: PASS (F3 and F31 list the figures: largest step 0.0653 against 0.0687, the zero crossings 95, 84, 74, 64, 54, 44, 35, 25, 15). Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/loopDeck.ts tests/unit/dsp/loopDeck.test.ts && git commit -m "Brake: slow the tape to a stop over a beat and bring live back on the beat"`

---

### Task 2.2: Onsets and beat following

TLE Task 5 with amendments F25 and F37, and one addition: a gap in the hops forgets the grid (R-l20).

**Files:**
- Create: `src/dsp/beat/onset.ts`, `src/dsp/beat/tracker.ts`, `tests/unit/dsp/beat.test.ts`
- Modify: `src/dsp/svf.ts`, `tests/unit/dsp/svf.test.ts`

**Interfaces:**
- Consumes: `Svf` (done); `BeatGrid`, `bpmOf`, `nearestPoint` (done); `clickTrack`, `drumPattern` (Task 1.1).
- Produces: `Svf.setBandpass(hz: number, q: number, sampleRate: number)` as F25 says (TLE 817).
- Produces (`onset.ts`): `ONSET_HOP = 256` and `OnsetDetector` exactly as TLE 385 says (hop `h` covers the detector's own frames `[256h, 256h + 256)`, counted from its first `process`); and `export const HOP_NUMBER_SPAN = 2 ** 20`: hop numbers travel modulo this to the worker (Tasks 3.2 and 4.3), so a float of the ring holds them exactly.
- Produces (`tracker.ts`): `BeatTracker` exactly as TLE 386 says, its final tuning written in its comments. Added (R-l20): a hop number that is not the previous one plus 1 clears the history and the grid; `grid()` is `null` again until the next estimate.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/dsp/svf.test.ts`: add `import { gainDbAt } from '../../support/measure';` and F25's test (TLE 823–831).
  - `tests/unit/dsp/beat.test.ts`: import `expect, test` from vitest, `OnsetDetector` and `BeatTracker`, `bpmOf` and `nearestPoint`, `clickTrack` and `drumPattern`; write the helpers TLE 388 describes (`SR = 48000`, `run`, `runGrids`, `runGridsTimed`, `concat`, and `seededNoise` as in Task 1.3's test file); copy TLE 391–397, then F37's test (TLE 837–842) in place of TLE 398–403, then TLE 404–417; then:

```ts
test('a gap in the hop numbers forgets the tempo until the next estimate', () => { // R-l20
  const t = new BeatTracker({ sampleRate: SR }); const p = drumPattern({ bpm: 120, seconds: 12, style: 'house' }); let last = -1;
  new OnsetDetector(SR).process(p.l, p.r, p.l.length, (hop, s) => { t.push(hop, s); last = hop; });
  expect(t.grid()!.confident).toBe(true);
  t.push(last + 10, 0); expect(t.grid()).toBeNull();
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/beat.test.ts tests/unit/dsp/svf.test.ts` — Expected: FAIL, modules not found and no `setBandpass`.
- [ ] **Step 3: Implement** `setBandpass`, the detector and the tracker; tune the tracker's starting values (TLE 386) until the tests pass.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/beat src/dsp/svf.ts tests/unit/dsp/beat.test.ts tests/unit/dsp/svf.test.ts && git commit -m "Follow the beat: onset strengths and a tempo and phase tracker"`

---

### Task 2.3: The effects module

New; it replaces TLE's `MusicFx` (TLE 436). Read the design's sections 6.3 to 6.5.

**Files:**
- Create: `src/dsp/fx/musicFx.ts`, `tests/unit/dsp/musicFx.test.ts`

**Interfaces:**
- Consumes: `Echo`, `Reverb`, `Sweep`, `BassKill`, `HoldLatch` (Task 1.2); `Flanger`, `Phaser`, `Gate`, `Crush` (Task 1.3); `BeatGrid` (done).
- Produces:

```ts
export const FX_ACTIONS = ['sweep_lp', 'sweep_hp', 'echo', 'reverb', 'bass_kill', 'fx_next', 'fx_hold'] as const;
export type FxActionId = (typeof FX_ACTIONS)[number];
export function isFxAction(id: string): id is FxActionId;
export const EXTRA_FX = ['flanger', 'phaser', 'gate', 'crush'] as const;
export type ExtraFxName = (typeof EXTRA_FX)[number];
export interface FxState { echo: boolean; reverb: boolean; sweepLp: boolean; sweepHp: boolean; bassKill: boolean; extra: ExtraFxName; extraOn: boolean }
export class MusicFx {
  constructor(sampleRate: number);
  handle(id: FxActionId, phase: 'down' | 'up', frame: number): void; // frame: the core's frame position of the next process call
  setGrid(grid: BeatGrid | null): void;
  setLatch(enabled: boolean): void;
  releaseAll(): void;
  unlatch(): void;
  process(l: Float32Array, r: Float32Array, frames: number): void;
  state(): FxState;
}
```

  The rules:
  - One `HoldLatch` for each hold effect (`echo`, `reverb`, `sweep_lp`, `sweep_hp`, `bass_kill`) and one for the extra effect (`fx_hold`). A `down` or `up` asks its latch (`down(frame)` or `up(frame)`) and applies the answer: `Echo` and `Reverb` `setSend(on)`, `Sweep` and `BassKill` `setHeld(on)`, the chosen extra effect `setOn(on, frame)`. `setLatch` sets every latch's `setEnabled`; latching is off at start.
  - The four extra effects are made in the constructor; the chosen one is `flanger` at start (R-l4). `fx_next` `down` moves the choice on (flanger → phaser → gate → crush → flanger). While the extra effect is on it also switches the old one off and the new one on, both with this `frame` (R-l3); while it is off, fading out or not, it only changes the choice. `fx_next` `up` does nothing.
  - `setGrid` passes the grid to the echo, the reverb and all four extra effects.
  - `releaseAll()` (the keypad stopped being armed, R-l8): every latch `reset()`, and every effect off (the extra effect `setOn(false, 0)`: the frame is read only when switching on). Tails ring out.
  - `unlatch()` (Reset all, R-l9 and R-l19): every effect whose latch is `latched` and not `pressed` is let go as `releaseAll` lets go of it; an effect whose key is down stays as it is.
  - `process`, in place: every extra effect's `process`, in the order flanger, phaser, gate, crush (each leaves the sound alone while off, and the flanger keeps its delay line running then, so all four are called); then the bass kill, the low-pass sweep, the high-pass sweep, the echo and the reverb (R-l5). Nothing is allocated.
  - `state()`: each hold effect's latch `on`, the chosen extra effect's name and its latch's `on`.

- [ ] **Step 1: Write the failing tests** — `tests/unit/dsp/musicFx.test.ts`: imports `expect, test` from vitest, `Svf`, `MusicFx`, `EXTRA_FX`, `FX_ACTIONS`, `isFxAction`, `type FxActionId` from `src/dsp/fx/musicFx`, and `rmsDb`, `sine`, `toneDb` from `tests/support/measure`; the helpers of TLE 865–885 (`SR`, `g120`, `run`, `win`, `clickDb`, `seededNoise`; `measuredRt60` is not needed) and `const g100 = { periodFrames: 28800, anchorFrame: 1000, confident: true };`. Copy TLE 478–481 and TLE 482–488, the latter with its id list made `['echo', 'reverb', 'sweep_lp', 'sweep_hp', 'bass_kill', 'fx_hold'] as const`. Then:

```ts
test('Next effect cycles the four extra effects from the flanger; Hold effect switches the chosen one on while held', () => { // R-l2, R-l4
  const fx = new MusicFx(SR); const names: string[] = [fx.state().extra];
  for (let i = 0; i < 4; i++) { fx.handle('fx_next', 'down', i); fx.handle('fx_next', 'up', i); names.push(fx.state().extra); }
  expect(names).toEqual(['flanger', 'phaser', 'gate', 'crush', 'flanger']); expect(fx.state().extraOn).toBe(false);
  fx.handle('fx_hold', 'down', 10); expect(fx.state()).toMatchObject({ extra: 'flanger', extraOn: true });
  fx.handle('fx_hold', 'up', 20); expect(fx.state()).toMatchObject({ extra: 'flanger', extraOn: false });
  expect(isFxAction('fx_hold')).toBe(true); expect(isFxAction('loop_toggle')).toBe(false); expect(FX_ACTIONS).toHaveLength(7); expect(EXTRA_FX).toEqual(['flanger', 'phaser', 'gate', 'crush']);
});
test('choosing while the extra effect sounds switches at once, and the new one keeps to the grid it was given', () => { // R-l3, R-l6
  const fx = new MusicFx(SR); fx.setGrid(g100); const l = sine(1000, 0.5, 2 * SR), r = l.slice(); const dry = l.slice();
  run(fx, l, r, 0, 12000); fx.handle('fx_hold', 'down', 12000); run(fx, l, r, 12000, 24000);
  for (let i = 0; i < 2; i++) { fx.handle('fx_next', 'down', 24000); fx.handle('fx_next', 'up', 24000); } // flanger → phaser → gate, all at once
  expect(fx.state()).toMatchObject({ extra: 'gate', extraOn: true });
  run(fx, l, r, 24000, 2 * SR);
  for (let k = 5; k < 12; k++) { // the flanger has faded out; the gate's quarter beats of 7200 frames start on the grid's beats, from 1000
    const step = 1000 + k * 7200;
    expect(Math.abs(rmsDb(l.subarray(step + 500, step + 3100)) - rmsDb(dry.subarray(step + 500, step + 3100))), `open ${k}`).toBeLessThan(0.01);
    expect(rmsDb(l.subarray(step + 4100, step + 6700)), `closed ${k}`).toBeLessThan(-100);
  }
});
test('a choice made while the extra effect fades out only changes the choice', () => {
  const fx = new MusicFx(SR); const x = seededNoise(SR, 0.3); const l = x.slice(), r = x.slice();
  fx.handle('fx_hold', 'down', 0); run(fx, l, r, 0, 24000); fx.handle('fx_hold', 'up', 24000); run(fx, l, r, 24000, 24100);
  fx.handle('fx_next', 'down', 24100); fx.handle('fx_next', 'up', 24100); expect(fx.state()).toMatchObject({ extra: 'phaser', extraOn: false });
  run(fx, l, r, 24100, SR);
  expect(l.subarray(24480)).toEqual(x.subarray(24480)); // the flanger's fade ended 480 frames after the release; the phaser never came on
});
test('changing the extra effect while it sounds never clicks', () => { // Review Focus 5
  for (let phase = 0; phase < 16; phase++) {
    const fx = new MusicFx(SR); fx.setGrid(g120); const l = sine(437.3, 0.5, 3 * SR), r = l.slice(); const t = (s: number) => Math.round((s + phase / 160) * SR);
    run(fx, l, r, 0, t(0.5)); fx.handle('fx_hold', 'down', t(0.5)); run(fx, l, r, t(0.5), t(0.9));
    fx.handle('fx_next', 'down', t(0.9)); fx.handle('fx_next', 'up', t(0.9)); run(fx, l, r, t(0.9), t(1.3)); // flanger → phaser
    fx.handle('fx_next', 'down', t(1.3)); fx.handle('fx_next', 'up', t(1.3)); run(fx, l, r, t(1.3), t(1.7)); // phaser → gate
    fx.handle('fx_hold', 'up', t(1.7)); run(fx, l, r, t(1.7), 3 * SR);
    expect(clickDb(l), `phase ${phase}`).toBeLessThan(-60);
  }
});
test('with the latch on, a quick double press keeps a hold effect or the extra effect on until the next press', () => { // R-l8
  const fx = new MusicFx(SR); fx.setLatch(true);
  for (const [id, key] of [['echo', 'echo'], ['reverb', 'reverb'], ['sweep_lp', 'sweepLp'], ['sweep_hp', 'sweepHp'], ['bass_kill', 'bassKill'], ['fx_hold', 'extraOn']] as const) {
    fx.handle(id, 'down', 0); fx.handle(id, 'up', 4800); fx.handle(id, 'down', 9600); fx.handle(id, 'up', 12000);
    expect(fx.state()[key], id).toBe(true);
    fx.handle(id, 'down', 60000); expect(fx.state()[key], id).toBe(false); fx.handle(id, 'up', 62000); expect(fx.state()[key], id).toBe(false);
  }
  const plain = new MusicFx(SR); plain.handle('echo', 'down', 0); plain.handle('echo', 'up', 4800); plain.handle('echo', 'down', 9600); plain.handle('echo', 'up', 12000);
  expect(plain.state().echo).toBe(false); // latching is off until asked for
});
test("releaseAll lets go of every effect, held or latched, and the echo's tail rings on", () => { // R-l8
  const fx = new MusicFx(SR); fx.setGrid(g120); const l = new Float32Array(3 * SR); l.set(sine(1000, 0.5, 0.3 * SR)); const r = l.slice();
  fx.handle('echo', 'down', 0); run(fx, l, r, 0, 0.6 * SR); fx.releaseAll(); expect(fx.state().echo).toBe(false); run(fx, l, r, 0.6 * SR, 3 * SR);
  expect(toneDb(win(l, 0.8, 1.0), 1000, SR)).toBeGreaterThan(-10.46 - 6.02 - 2); // the second repeat, after everything was let go
  const all = new MusicFx(SR); all.setLatch(true); const press = (id: FxActionId, f: number) => { all.handle(id, 'down', f); all.handle(id, 'up', f + 100); };
  press('reverb', 0); press('reverb', 200); press('fx_hold', 0); press('fx_hold', 200); // both latched
  all.handle('sweep_lp', 'down', 0); all.handle('bass_kill', 'down', 0); all.handle('echo', 'down', 0); // held
  expect(all.state()).toEqual({ echo: true, reverb: true, sweepLp: true, sweepHp: false, bassKill: true, extra: 'flanger', extraOn: true });
  all.releaseAll();
  expect(all.state()).toEqual({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, extra: 'flanger', extraOn: false });
  all.handle('sweep_lp', 'up', 1000); all.handle('echo', 'up', 1000); expect(all.state()).toMatchObject({ sweepLp: false, echo: false }); // their keys' late releases change nothing
});
test("Reset all's unlatch lets go of latched effects only: an effect whose key is down stays on", () => { // R-l9, R-l19
  const fx = new MusicFx(SR); fx.setLatch(true); const press = (id: FxActionId, f: number) => { fx.handle(id, 'down', f); fx.handle(id, 'up', f + 100); };
  press('echo', 0); press('echo', 200); press('fx_hold', 0); press('fx_hold', 200); fx.handle('reverb', 'down', 300);
  fx.unlatch();
  expect(fx.state()).toMatchObject({ echo: false, extraOn: false, reverb: true });
  fx.handle('reverb', 'up', 5000); expect(fx.state().reverb).toBe(false);
  press('echo', 10000); expect(fx.state().echo).toBe(false); // after the unlatch nothing earlier counts: one press is an ordinary hold
});
test('the extra effect comes before the sweeps: a held low-pass sweep takes away the crush’s grit', () => { // R-l5
  const grit = (sweep: boolean) => {
    const fx = new MusicFx(SR); const l = sine(200, 0.25, 3 * SR), r = l.slice();
    for (let i = 0; i < 3; i++) { fx.handle('fx_next', 'down', 0); fx.handle('fx_next', 'up', 0); } // flanger → phaser → gate → crush
    fx.handle('fx_hold', 'down', 0); if (sweep) fx.handle('sweep_lp', 'down', 0);
    run(fx, l, r, 0, 3 * SR); return toneDb(win(l, 2.1, 2.5), 7800, SR); // the crush's image of 200 Hz just below its 8 kHz
  };
  expect(grit(false)).toBeGreaterThan(-60);
  expect(grit(true)).toBeLessThan(grit(false) - 30); // two seconds in, the sweep stands at 300 Hz, after the crush
});
```

  (These figures follow from the units' own tests: the gate's windows are exact, the echo's second repeat is TLE's −16.49 dB, the crush's 7800 Hz image is about −44 dBFS and a 300 Hz low-pass takes about 56 dB from it. Swapped, the order leaves the image within 3 dB.)

- [ ] **Step 2: Run** `npx vitest run tests/unit/dsp/musicFx.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `MusicFx` as the rules say.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add src/dsp/fx/musicFx.ts tests/unit/dsp/musicFx.test.ts && git commit -m "Add the effects module: the chosen extra effect, the hold effects and their latches, in one chain"`

---

### Task 2.4: The new action ids and labels

**Files:**
- Modify: `src/shared/actions.ts`, `tests/unit/shared/actions.test.ts`

**Interfaces:**
- Produces: `MUSIC_ACTIONS` gains, after `reset_all` and in this order, `loop_toggle`, `loop_halve`, `loop_double`, `roll_1`, `roll_1_2`, `roll_1_4`, `sweep_lp`, `sweep_hp`, `echo`, `reverb`, `brake`, `bass_kill`, `catch_up`, `fx_next`, `fx_hold`; `ACTION_LABELS` gains R-l10's labels for them. The music channel ignores them, and the settings and the UI link accept them, with no other change. `FX_ACTIONS` (Task 2.3) names a subset; Task 3.2 checks that.

- [ ] **Step 1: Write the failing test** — append to `tests/unit/shared/actions.test.ts`:

```ts
test('the loop, roll, brake, catch-up and effect actions follow, each with a label short enough for one line of the guide', () => { // R-l10
  expect(MUSIC_ACTIONS.indexOf('reset_all')).toBe(33);
  expect(MUSIC_ACTIONS.slice(34).map((id) => [id, ACTION_LABELS[id]])).toEqual([
    ['loop_toggle', 'Loop on / off'], ['loop_halve', 'Loop ÷ 2'], ['loop_double', 'Loop × 2'], ['roll_1', 'Roll 1 beat'], ['roll_1_2', 'Roll ½ beat'], ['roll_1_4', 'Roll ¼ beat'],
    ['sweep_lp', 'LP sweep'], ['sweep_hp', 'HP sweep'], ['echo', 'Echo'], ['reverb', 'Reverb'], ['brake', 'Brake / back'], ['bass_kill', 'Bass kill'], ['catch_up', 'Catch up'],
    ['fx_next', 'Next effect'], ['fx_hold', 'Hold effect'],
  ]);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/shared/actions.test.ts` — Expected: FAIL (`slice(34)` is empty).
- [ ] **Step 3: Implement** the ids and labels.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test`.
- [ ] **Step 5: Commit** — `git add src/shared/actions.ts tests/unit/shared/actions.test.ts && git commit -m "Add the loop, roll, brake, catch-up and effect actions with their labels"`

---

## Wave 3

### Task 3.1: The Enter layer

TLE Task 7's settings and key parts, on the shared layer rule (the controls-and-look plan's hand-over note, its line 349), with R-l10's labels and R-l11's `*` cell.

**Files:**
- Modify: `src/shared/settings.ts`, `src/keys/layers.ts`, `src/keys/pressTracker.ts`, `src/keys/table.ts`, `src/main/windows/guideWindow.ts`, `tests/unit/shared/settings.test.ts`, `tests/unit/keys/pressTracker.test.ts`, `tests/unit/keys/table.test.ts`, `tests/unit/main/hudMenu.test.ts`, `tests/app/hud.spec.ts`

**Interfaces:**
- Consumes: the new action ids (Task 2.4).
- Produces (`settings.ts`): `export type EnterLayerKey = Exclude<KeypadKey, 'enter'>`; `export const ENTER_LAYER_KEYS: readonly EnterLayerKey[]` (`KEYPAD_KEYS` without `enter`, same order). `Settings` gains `musicEnterKeys: Record<EnterLayerKey, MusicActionId | 'none'>`, defaults `'4': 'loop_toggle', '5': 'loop_halve', '6': 'loop_double', '1': 'roll_1', '2': 'roll_1_2', '3': 'roll_1_4', '7': 'sweep_lp', '9': 'sweep_hp', '8': 'echo', '0': 'reverb', '.': 'brake', '+': 'bass_kill', '-': 'catch_up', '/': 'fx_next', '*': 'fx_hold'`, sanitised key by key like `musicStarKeys`; `loopEnd: 'rejoin' | 'continue'` (default `rejoin`, through `oneOf`); `holdLatch: boolean` (default `false`, through `bool`). The version stays 2 and nothing migrates (R-l14).
- Produces (`layers.ts`): `LayerRules = Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'musicEnterKeys'>`; Enter's entry in `KEY_LAYERS` has `table: (s) => s.musicEnterKeys` (the frozen empty table goes).
- Produces: `PressTracker` and `buildKeyTable` take `Pick<Settings, 'musicKeys' | 'musicStarKeys' | 'musicEnterKeys' | 'macroKeys'>`; their rules do not change.
- Produces (`guideWindow.ts`): `guideKeys(s)` returns the 16 keys, the 15 `*+<k>` entries, then 15 entries `{ key: 'enter+<k>', label }` in `ENTER_LAYER_KEYS` order (`No assignment` for `none`), 46 in all. `STAR_KEY_LABEL` becomes `'Hold for the grey line'` (R-l11: the `*` line is drawn in `--legend`, a warm grey).

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/shared/settings.test.ts`: add `ENTER_LAYER_KEYS` to the import, and:

```ts
test('the Enter layer, the loop end and the latch have their defaults, and survive bad values', () => { // R-l14
  expect(DEFAULT_SETTINGS.musicEnterKeys).toEqual({ '0': 'reverb', '1': 'roll_1', '2': 'roll_1_2', '3': 'roll_1_4', '4': 'loop_toggle', '5': 'loop_halve', '6': 'loop_double', '7': 'sweep_lp', '8': 'echo', '9': 'sweep_hp', '.': 'brake', '/': 'fx_next', '*': 'fx_hold', '-': 'catch_up', '+': 'bass_kill' });
  expect(ENTER_LAYER_KEYS).toHaveLength(15); expect(ENTER_LAYER_KEYS).not.toContain('enter');
  const s = sanitizeSettings({ musicEnterKeys: { '4': 'echo', '8': 'nonsense', enter: 'echo', zzz: 'echo' }, loopEnd: 'sometimes', holdLatch: 'yes' });
  expect(Object.keys(s.musicEnterKeys).sort()).toEqual([...ENTER_LAYER_KEYS].sort());
  expect(s.musicEnterKeys['4']).toBe('echo'); expect(s.musicEnterKeys['8']).toBe('none'); expect(s.musicEnterKeys['.']).toBe('brake');
  expect(s.loopEnd).toBe('rejoin'); expect(s.holdLatch).toBe(false);
  expect(sanitizeSettings({ loopEnd: 'continue', holdLatch: true })).toMatchObject({ loopEnd: 'continue', holdLatch: true });
  expect(sanitizeSettings({ musicEnterKeys: 'no' }).musicEnterKeys).toEqual(DEFAULT_SETTINGS.musicEnterKeys);
  // Every file written so far is version 2 without these fields: they arrive at their defaults.
  expect(sanitizeSettings({ version: 2, musicKeys: DEFAULT_SETTINGS.musicKeys })).toMatchObject({ version: 2, musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys, loopEnd: 'rejoin', holdLatch: false });
});
```

  - `tests/unit/keys/pressTracker.test.ts`, from today's file: the three rule literals (`make`, the `t.update` in "a release pairs with its press after settings change", "an unassigned Enter emits nothing") gain `musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys`. In "releaseAll forgets Enter and returns ups in press order" the expected ups become `[{ id: 'low_down', phase: 'up' }, { id: 'echo', phase: 'up' }]`. Three tests are replaced:

```ts
test('a key pressed under Enter cancels the tap; one with nothing on the layer does nothing itself', () => { const t = new PressTracker({ ...DEFAULT_SETTINGS, musicEnterKeys: { ...DEFAULT_SETTINGS.musicEnterKeys, '8': 'none' } }); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:8', true, 1050))).toEqual([]); expect(t.handle(ev('kp:8', false, 1100))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1150))).toEqual([]); });
test('a key carrying the Enter bit belongs to the Enter layer even if Enter is not down here', () => {
  const t = make();
  expect(t.handle(ev('kp:8', true, 0, MOD_ENTER))).toEqual([{ id: 'echo', phase: 'down' }]);
  expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'echo', phase: 'up' }]);
  expect(t.handle(ev('kp:/', true, 10, MOD_ENTER))).toEqual([{ id: 'fx_next', phase: 'down' }]);
  expect(t.handle(ev('kp:/', false, 20))).toEqual([{ id: 'fx_next', phase: 'up' }]);
});
test("the first layer key held wins: Enter under * is the * layer's Enter, and * under Enter is the Enter layer's *", () => {
  const t = make(); t.handle(ev('kp:*', true, 0)); expect(t.handle(ev('kp:enter', true, 10))).toEqual([{ id: 'filter_center', phase: 'down' }]);
  expect(t.handle(ev('kp:enter', false, 50))).toEqual([{ id: 'filter_center', phase: 'up' }]); expect(t.handle(ev('kp:*', false, 60))).toEqual([]);
  const u = make(); u.handle(ev('kp:enter', true, 0)); expect(u.handle(ev('kp:*', true, 10))).toEqual([{ id: 'fx_hold', phase: 'down' }]); expect(u.handle(ev('kp:9', true, 20))).toEqual([{ id: 'sweep_hp', phase: 'down' }]);
  expect(u.handle(ev('kp:9', false, 30))).toEqual([{ id: 'sweep_hp', phase: 'up' }]); expect(u.handle(ev('kp:*', false, 40))).toEqual([{ id: 'fx_hold', phase: 'up' }]); expect(u.handle(ev('kp:enter', false, 50))).toEqual([]);
});
```

  and these are appended: TLE 1031–1036 ("the Enter layer sends its own actions, and Enter alone still toggles the filter"); TLE 1042–1045 with its last expectation made `.toEqual([{ id: 'fx_hold', phase: 'down' }])`; and

```ts
test('a held layer effect, a roll and the extra effect each end on their own release even when Enter came up first', () => { // Review Focus 2
  for (const [k, id] of [['8', 'echo'], ['3', 'roll_1_4'], ['*', 'fx_hold']] as const) {
    const t = new PressTracker(DEFAULT_SETTINGS);
    t.handle(ev('kp:enter', true, 0)); expect(t.handle(ev(`kp:${k}`, true, 10)), k).toEqual([{ id, phase: 'down' }]);
    expect(t.handle(ev('kp:enter', false, 300)), k).toEqual([]); expect(t.handle(ev(`kp:${k}`, false, 900)), k).toEqual([{ id, phase: 'up' }]);
  }
});
test('every key of the Enter layer sends its default action, and Enter stays silent', () => {
  const layer = [['4', 'loop_toggle'], ['5', 'loop_halve'], ['6', 'loop_double'], ['1', 'roll_1'], ['2', 'roll_1_2'], ['3', 'roll_1_4'], ['7', 'sweep_lp'], ['9', 'sweep_hp'],
    ['8', 'echo'], ['0', 'reverb'], ['.', 'brake'], ['+', 'bass_kill'], ['-', 'catch_up'], ['/', 'fx_next'], ['*', 'fx_hold']] as const;
  for (const [k, id] of layer) {
    const t = make(); t.handle(ev('kp:enter', true, 0));
    expect(t.handle(ev(`kp:${k}`, true, 10)), k).toEqual([{ id, phase: 'down' }]); expect(t.handle(ev(`kp:${k}`, false, 20)), k).toEqual([{ id, phase: 'up' }]);
    expect(t.handle(ev('kp:enter', false, 30)), k).toEqual([]);
  }
});
```

  - `tests/unit/keys/table.test.ts`: `rules` gains `musicEnterKeys: DEFAULT_SETTINGS.musicEnterKeys`; append TLE 1063–1068.
  - `tests/unit/main/hudMenu.test.ts`: the guide test becomes

```ts
test('the guide table lists every keypad key with its action label, then the * layer, then the Enter layer', () => {
  const s = sanitizeSettings({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '/': 'music_normalize' } });
  const keys = guideKeys(s);
  expect(keys).toHaveLength(46);
  expect(keys.slice(0, 16).map((k) => k.key)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '/', '*', '-', '+', 'enter']);
  expect(keys.slice(31).map((k) => k.key)).toEqual(['enter+0', 'enter+1', 'enter+2', 'enter+3', 'enter+4', 'enter+5', 'enter+6', 'enter+7', 'enter+8', 'enter+9', 'enter+.', 'enter+/', 'enter+*', 'enter+-', 'enter++']);
  expect(keys).toContainEqual({ key: '9', label: 'Highs +1.92 dB' });
  expect(keys).toContainEqual({ key: 'enter', label: 'Toggle music filter' });
  expect(keys).toContainEqual({ key: '/', label: 'Normalize EQ and gain' });
  expect(keys).toContainEqual({ key: '*', label: 'Hold for the grey line' });
  expect(keys).toContainEqual({ key: '*+9', label: 'Highs +6 dB' });
  expect(keys).toContainEqual({ key: '*+enter', label: 'Filter to centre' });
  expect(keys).toContainEqual({ key: '*+/', label: 'No assignment' });
  expect(keys).toContainEqual({ key: 'enter+4', label: 'Loop on / off' });
  expect(keys).toContainEqual({ key: 'enter+.', label: 'Brake / back' });
  expect(keys).toContainEqual({ key: 'enter+/', label: 'Next effect' });
  expect(keys).toContainEqual({ key: 'enter+*', label: 'Hold effect' });
  expect(keys.some((k) => k.key === '*+*' || k.key === 'enter+enter')).toBe(false);
  expect(guideKeys(sanitizeSettings({ musicEnterKeys: { '4': 'none' } })).find((k) => k.key === 'enter+4')).toEqual({ key: 'enter+4', label: 'No assignment' });
  expect(guideKeys(sanitizeSettings(null)).find((k) => k.key === '/')).toEqual({ key: '/', label: 'Reset all' });
  const empty = Object.fromEntries(Object.keys(s.musicStarKeys).map((k) => [k, 'none']));
  expect(guideKeys(sanitizeSettings({ musicStarKeys: empty })).find((k) => k.key === '*')).toEqual({ key: '*', label: 'No assignment' });
  expect(guideKeys(sanitizeSettings({ musicKeys: { '*': 'clutch' } })).find((k) => k.key === '*')).toEqual({ key: '*', label: 'Clutch toggle' });
});
```

  - `tests/app/hud.spec.ts`: in "the keybind guide opens with the HUD and shows the key table from the settings", `'Hold for the second line'` becomes `'Hold for the grey line'`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/shared/settings.test.ts tests/unit/keys tests/unit/main/hudMenu.test.ts` — Expected: FAIL (no `musicEnterKeys`, keys under Enter silent, 31 guide entries); `npm run typecheck` fails on the rule literals too.
- [ ] **Step 3: Implement** the settings, the layer's table, the two `Pick`s, `guideKeys` and the label.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts tests/app/keys.spec.ts tests/app/globalKeys.spec.ts`.
- [ ] **Step 5: Commit** — `git add src/shared/settings.ts src/keys src/main/windows/guideWindow.ts tests/unit/shared/settings.test.ts tests/unit/keys tests/unit/main/hudMenu.test.ts tests/app/hud.spec.ts && git commit -m "The Enter layer: loop, roll, brake, catch-up and effect keys, and their settings"`

---

### Task 3.2: The engine core plays it

TLE Task 8's core part, with amendments F11, F12, F14, F15, F27 (the core's part), F28, F33 and F36, and the extra effect, Reset all's unlatching and the meter after the effects.

**Files:**
- Modify: `src/shared/state.ts`, `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/host.ts`, `tests/unit/engine/core.test.ts`
- Create: `tests/app/tape.spec.ts`

**Interfaces:**
- Consumes: `LoopDeck`, `LoopDeckState`, `LoopEnd` (Tasks 1.1, 2.1); `OnsetDetector`, `HOP_NUMBER_SPAN` (2.2); `MusicFx`, `FxState`, `isFxAction`, `FX_ACTIONS` (2.3); the action ids (2.4); `BeatGrid`, `bpmOf` (done); `RingWriter`, `isRing`'s check (done).
- Produces (`state.ts`, R-l17): `EngineState` gains the optional `tempo?: number | null`, `tape?: LoopDeckState` and `fx?: FxState`, absent until an engine that has them reports; every existing literal stays valid.
- Produces (`protocol.ts`): `export interface TapeSettings { loopEnd: LoopEnd; holdLatch: boolean }`; `export const DEFAULT_TAPE: TapeSettings = { loopEnd: 'rejoin', holdLatch: false }`; `ToCore` gains `{ t: 'grid'; grid: BeatGrid | null }`, `{ t: 'onsets'; ring: RingHandles }` and `{ t: 'tape'; loopEnd: LoopEnd; holdLatch: boolean }`; the `state` member of `FromCore` gains `tempo: number | null; tape: LoopDeckState; fx: FxState`.
- Produces (`core.ts`):
  - `new EngineCore({ sampleRate, feel, music?, tape? })` (F27; `tape` defaults to `DEFAULT_TAPE`, and a `tape` that fails the `tape` message's checks below counts as `DEFAULT_TAPE`).
  - Each block: input → detach fade → `OnsetDetector.process` (reads only) → `LoopDeck.process` → `MusicChannel.process` → `MusicFx.process` → the block's peak on each channel → program bus → probe. The input level (`input.levelDb`) is measured where it is now.
  - Actions by id: `loop_toggle`, `loop_halve`, `loop_double`, `brake` and `catch_up` go to the deck on `down`; `roll_1`, `roll_1_2`, `roll_1_4` go to `rollDown` on `down` and `rollUp` on `up`, with 1, 0.5 and 0.25 beats; an id for which `isFxAction` holds goes to `MusicFx.handle` with the core's frame position (the frames processed so far, which is the first frame of the next block); `reset_all` goes to the music channel and then to `MusicFx.unlatch()`; every other id goes to the music channel as now. `releaseAll` goes to the channel's, the deck's and `MusicFx`'s `releaseAll()`.
  - `grid` (after F28's checks, TLE 1124: `null`, or a finite `periodFrames` within 70 to 180 BPM at the sample rate, a finite `anchorFrame` and a boolean `confident`) goes to the deck, to `MusicFx` and to the tempo; `tape` (after F28's checks, TLE 1125) to `setLoopEnd` and `setLatch`; `onsets` (after `isRing`) makes every later hop go into that ring as one frame, the strength on the left and `hop % HOP_NUMBER_SPAN` on the right, through a `RingWriter` and two one-frame arrays made once. The detector's `emit` callback is made once, in the constructor (F33).
  - The state message carries `tempo` (`Math.round(bpmOf(grid, sampleRate) * 10) / 10` for a confident grid, else `null`), `tape` (`deck.state()`), `fx` (`MusicFx.state()`), and `music` with `peakDb` replaced by the block's peaks after the effects, in dB (−200 for silence), so that the meter shows what the effects make, a tail through a mute included (R-l13).
- Produces (`host.ts`): the host keeps `tempo`, `tape` and `fx` from each state message and puts them in the `EngineState` it sends. (Task 4.3 does the rest of the host.)

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/engine/core.test.ts`: the imports of TLE 1131–1133, plus `import { LIMITER_LOOKAHEAD_FRAMES } from '../../../src/dsp/limiter';`, `import { FX_ACTIONS } from '../../../src/dsp/fx/musicFx';`, `MUSIC_ACTIONS` added to the actions import and `RingReader` to the ring import; TLE's helpers (TLE 1137–1149) after `states`; then copy TLE 1158–1170 (F11), TLE 1178–1186 (F12), TLE 606–611 (the tempo, F14), TLE 1193–1207 (F28) and TLE 1215–1231 (F36), the last with this line added before its closing `});`:

```ts
  expect(Math.max(...states(muted.msgs).slice(5).map((m) => Math.max(...m.music.peakDb)))).toBeGreaterThan(-30); // R-l13: the meter reads after the effects, so the tail shows through the mute
```

  then:

```ts
const tapIn = (core: EngineCore) => (id: MusicActionId) => { core.handle({ t: 'action', ev: { id, phase: 'down' } }); core.handle({ t: 'action', ev: { id, phase: 'up' } }); };
test('every action of the effects module is a music action', () => { for (const id of FX_ACTIONS) expect(MUSIC_ACTIONS).toContain(id); });
test('releaseAll lets go of a held roll, held and latched effects and the extra effect, and leaves a loop', () => { // R-l8
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); const tap = tapIn(core);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 }); core.handle({ t: 'tape', loopEnd: 'rejoin', holdLatch: true });
  run(core, 2, f.feed); tap('fx_hold'); tap('fx_hold'); // latched by a double press within one block
  core.handle({ t: 'action', ev: { id: 'roll_1_4', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'reverb', phase: 'down' } });
  let s = states(run(core, 0.5, f.feed).msgs).at(-1)!; expect(s.tape).toMatchObject({ mode: 'roll', rollBeats: 0.25 }); expect(s.fx).toMatchObject({ reverb: true, extraOn: true });
  core.handle({ t: 'releaseAll' }); s = states(run(core, 0.5, f.feed).msgs).at(-1)!;
  expect(s.tape).toMatchObject({ mode: 'live', rollBeats: null }); expect(s.fx).toMatchObject({ reverb: false, extraOn: false });
  tap('loop_toggle'); run(core, 0.5, f.feed); core.handle({ t: 'releaseAll' }); expect(states(run(core, 0.5, f.feed).msgs).at(-1)!.tape.mode).toBe('loop');
});
test('Reset all lets go of latched effects and leaves the loop and a held effect as they are', () => { // R-l9, R-l19
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL, tape: { loopEnd: 'rejoin', holdLatch: true } }); const f = feeder(1000); const tap = tapIn(core);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 2, f.feed); tap('echo'); tap('echo'); tap('loop_toggle'); core.handle({ t: 'action', ev: { id: 'reverb', phase: 'down' } });
  let s = states(run(core, 0.5, f.feed).msgs).at(-1)!; expect(s.fx).toMatchObject({ echo: true, reverb: true }); expect(s.tape.mode).toBe('loop');
  tap('reset_all'); s = states(run(core, 0.5, f.feed).msgs).at(-1)!;
  expect(s.fx).toMatchObject({ echo: false, reverb: true }); expect(s.tape).toMatchObject({ mode: 'loop', loopBeats: 4 });
});
test("the extra effect is chosen and held through the core, on the beat of the core's frames", () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); const tap = tapIn(core); // 0.25
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  run(core, 2, f.feed); // 96000 frames, a whole number of the gate's quarter beats (6000 frames from frame 0)
  tap('fx_next'); tap('fx_next'); core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'down' } });
  const held = run(core, 1, f.feed); expect(states(held.msgs).at(-1)!.fx).toMatchObject({ extra: 'gate', extraOn: true });
  for (let k = 1; k < 8; k++) {
    const step = k * 6000 + LIMITER_LOOKAHEAD_FRAMES; // the limiter delays what the core plays by 240 frames
    expect(rmsDb(held.out.subarray(step + 3500, step + 5500)), `closed ${k}`).toBeLessThan(-100);
    expect(toneDb(held.out.subarray(step + 500, step + 2500), 1000, SR), `open ${k}`).toBeGreaterThan(-13);
  }
  core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'up' } }); const after = run(core, 1, f.feed);
  expect(states(after.msgs).at(-1)!.fx).toMatchObject({ extra: 'gate', extraOn: false });
  expect(toneDb(after.out.subarray(SR / 2), 1000, SR)).toBeGreaterThan(-12.6); // whole again: a gated tone reads about 6 dB lower
});
test('the extra effect and a change of choice over a running loop, with a mute, never click', () => { // Review Focus 5
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(437.3); const tap = tapIn(core);
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'grid', grid: g120 });
  const parts: Float32Array[] = []; const play = (seconds: number) => { const o = run(core, seconds, f.feed); parts.push(o.out); return o; };
  run(core, 2, f.feed); play(1); tap('loop_toggle');
  core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'down' } }); play(0.4); tap('fx_next'); play(0.4); tap('fx_next'); play(0.4); // flanger, phaser, gate
  tap('music_mute'); play(0.3); tap('music_mute'); play(0.3);
  core.handle({ t: 'action', ev: { id: 'fx_hold', phase: 'up' } }); const end = play(0.5);
  expect(states(end.msgs).at(-1)!.tape.mode).toBe('loop'); expect(states(end.msgs).at(-1)!.fx).toMatchObject({ extra: 'gate', extraOn: false });
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  expect(clickDb(all)).toBeLessThan(-60);
});
test("each hop's onset strength goes to the onset ring as one frame: the strength, then the hop number", () => {
  const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const ring = createRing(4096); const rd = new RingReader(ring);
  const f = signalFeeder((i) => (i % 24000 === 0 ? 0.5 : 0)); // a click every half second
  core.handle({ t: 'input', ring: f.ring, inputRate: SR }); core.handle({ t: 'onsets', ring });
  run(core, 3, f.feed);
  const n = rd.available(); expect(n).toBe(562); // 144000 frames hold 562 whole hops of 256
  const l = new Float32Array(n), r = new Float32Array(n); rd.read(l, r, n);
  expect([...r.subarray(0, 4)]).toEqual([0, 1, 2, 3]); expect(r[n - 1]).toBe(n - 1);
  expect(l.every((s) => s >= 0)).toBe(true); expect(Math.max(...l)).toBeGreaterThan(0);
});
```

  - `tests/app/tape.spec.ts` (new): `import { expect, test } from '@playwright/test';`, `mkdtempSync`, `tmpdir`, `join`, `type MusicActionId`, `launchApp`, `rhythmWav` and `testSignal`; `const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);`; then copy TLE 1254–1268 (F30), then:

```ts
test('the extra effect is chosen and held through the engine: the gate chops the music while held', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    const tap = async (id: MusicActionId) => { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); };
    const fx = async () => (await h.engineState())?.fx;
    await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'flanger', extraOn: false });
    const base = (await h.probe([1000], 1)).toneDb[0]![0]!;
    await tap('fx_next'); await tap('fx_next'); await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'gate', extraOn: false });
    await h.dispatch({ id: 'fx_hold', phase: 'down' }); await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'gate', extraOn: true });
    expect((await h.probe([1000], 1)).toneDb[0]![0]!).toBeLessThan(base - 4); // open half of every eighth of a second (no tempo in a steady tone): about 6 dB down
    await h.dispatch({ id: 'fx_hold', phase: 'up' }); await expect.poll(fx, { timeout: 5000 }).toMatchObject({ extra: 'gate', extraOn: false });
    expect(Math.abs((await h.probe([1000], 1)).toneDb[0]![0]! - base)).toBeLessThan(1);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/core.test.ts` — Expected: FAIL (no `tape` or `fx` in the state; the new messages are ignored).
- [ ] **Step 3: Implement** the types, the core and the host's pass-through.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/tape.spec.ts tests/app/engine.spec.ts`.
- [ ] **Step 5: Commit** — `git add src/shared/state.ts src/engine/protocol.ts src/engine/core.ts src/engine/host.ts tests/unit/engine/core.test.ts tests/app/tape.spec.ts && git commit -m "Play the tape, the loops and the effects in the engine core"`

---

## Wave 4

### Task 4.1: The tempo and the effects line on the HUD

TLE Task 9's HUD part, with amendments F16 to F18 and F39, in the look's tokens, with the extra effect (R-l12) and R-l15's cut source name. The HUD's styles are not touched (Task 4.2 owns `hud.css`): what this needs is inline.

**Files:**
- Modify: `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `tests/unit/renderer/format.test.ts`
- Create: `tests/app/hudEffects.spec.ts`

**Interfaces:**
- Consumes: `EngineState.tempo`, `.tape`, `.fx` (Task 3.2); `LoopDeckState` (1.1); `FxState` (2.3).
- Produces (`format.ts`):
  - `formatTempo(bpm: number | null | undefined): string` — `'124 BPM'` (rounded to a whole number), `''` without a tempo.
  - `export type FxColour = 'hot' | 'legend' | 'amber'`; `export interface FxPart { text: string; colour: FxColour }`; `fxLine(e: EngineState | null): FxPart[]` — first, when `tape` is there, the loop part: `ROLL <b>` hot while rolling, `BRAKE` hot while braking or stopped, `LOOP <b>` hot while looping and legend otherwise, beats written `1/8`, `1/4`, `1/2`, `1`, `2`, `4`, `8`; then, when `fx` is there, the chosen extra effect in capitals (`FLANGER`, `PHASER`, `GATE`, `CRUSH`), hot while on and legend while off; then, hot, each hold effect that is on, in the order `ECHO`, `REVERB`, `LP SWEEP`, `HP SWEEP`, `BASS KILL`; then, amber, when `tape.behindMs` is above 0, the delay as `-3.9 s` (one decimal).
  - `compactStatus(status: string, parts: FxPart[]): string` — the status, then ` · ` and the parts that are hot or amber, two spaces apart; the status alone when there are none.
- Produces (`Hud.tsx`), large view: the source name (`data-testid="source-label"`) cut with an ellipsis at 190 px (R-l15); the tempo (`data-testid="tempo"`), only when `formatTempo` gives text, right-aligned at x 268 on the source row (y 58), 12 px, `var(--legend)`; the line at y 124 (where `3-BAND EQ` was) is one `Text` with `data-testid="effects"`, x 20, 11 px, the `label` look, cut with an ellipsis at x 345 (`maxWidth` 325), holding a `<span data-testid="fx-<n>" style={{ color: 'var(--<colour>)' }}>` per part (numbered from 0) with two spaces between them, outside the spans. Compact view: `status-text` holds `compactStatus(status, fxLine(engine))` while the engine's audio flows and the app has not said the engine stopped, and the status alone otherwise (so `STARTING` and `AUDIO STOPPED · RESTART MINIDJ` always show whole), in the status colour, cut with an ellipsis at 215 px (it starts at x 14, past the panel's 1 px border, and so ends 11 px from the edge). Before the engine has reported, the effects line is empty.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/renderer/format.test.ts`: add `compactStatus, formatTempo, fxLine, type FxPart` to the import and `import type { LoopDeckState } from '../../../src/dsp/loopDeck'; import type { FxState } from '../../../src/dsp/fx/musicFx';`, then (after the file's `engine` helper):

```ts
const tape = (o: Partial<LoopDeckState> = {}): LoopDeckState => ({ loopBeats: 4, mode: 'live', rollBeats: null, exiting: false, behindMs: 0, ...o });
const fx = (o: Partial<FxState> = {}): FxState => ({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, extra: 'flanger', extraOn: false, ...o });
const line = (t?: LoopDeckState, f?: FxState) => fxLine(engine({ tape: t, fx: f }));
test('the effects line: the loop, the chosen extra effect, the effects that are on, and how far behind', () => { // R-l12
  expect(line(tape(), fx())).toEqual([{ text: 'LOOP 4', colour: 'legend' }, { text: 'FLANGER', colour: 'legend' }]);
  expect(line(tape({ mode: 'loop', loopBeats: 0.125 }), fx({ extra: 'gate', extraOn: true, echo: true }))).toEqual([{ text: 'LOOP 1/8', colour: 'hot' }, { text: 'GATE', colour: 'hot' }, { text: 'ECHO', colour: 'hot' }]);
  expect(line(tape({ mode: 'roll', rollBeats: 0.5, loopBeats: 8 }), fx({ extra: 'crush', reverb: true, sweepLp: true, sweepHp: true, bassKill: true }))).toEqual([
    { text: 'ROLL 1/2', colour: 'hot' }, { text: 'CRUSH', colour: 'legend' }, { text: 'REVERB', colour: 'hot' }, { text: 'LP SWEEP', colour: 'hot' }, { text: 'HP SWEEP', colour: 'hot' }, { text: 'BASS KILL', colour: 'hot' },
  ]);
  for (const mode of ['brake', 'stopped'] as const) expect(line(tape({ mode }), fx())[0]).toEqual({ text: 'BRAKE', colour: 'hot' });
  expect(line(tape({ mode: 'delayed', behindMs: 3900, loopBeats: 2 }), fx({ extra: 'phaser' }))).toEqual([{ text: 'LOOP 2', colour: 'legend' }, { text: 'PHASER', colour: 'legend' }, { text: '-3.9 s', colour: 'amber' }]);
  expect([0.125, 0.25, 0.5, 1, 2, 4, 8].map((b) => line(tape({ loopBeats: b }))[0]!.text)).toEqual(['LOOP 1/8', 'LOOP 1/4', 'LOOP 1/2', 'LOOP 1', 'LOOP 2', 'LOOP 4', 'LOOP 8']);
  expect(line()).toEqual([]); expect(fxLine(null)).toEqual([]); // nothing before the engine has said anything about them
});
test('the compact status line adds only what is on or behind', () => { // R5.9
  const p = (text: string, colour: FxPart['colour']): FxPart => ({ text, colour });
  expect(compactStatus('PLAYING', [p('LOOP 4', 'hot'), p('GATE', 'hot')])).toBe('PLAYING · LOOP 4  GATE');
  expect(compactStatus('PLAYING', [p('LOOP 4', 'legend'), p('FLANGER', 'legend')])).toBe('PLAYING');
  expect(compactStatus('MUTED', [p('LOOP 4', 'legend'), p('FLANGER', 'legend'), p('-3.9 s', 'amber')])).toBe('MUTED · -3.9 s');
});
test('the tempo reads in whole beats a minute, and not at all without one', () => {
  expect(formatTempo(124)).toBe('124 BPM'); expect(formatTempo(123.6)).toBe('124 BPM'); expect(formatTempo(null)).toBe(''); expect(formatTempo(undefined)).toBe('');
});
```

  - `tests/app/hudEffects.spec.ts` (new):

```ts
import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
const byPage = (part: string) => `BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/${part}/"))`;
const HUD = byPage('hud'); const ENGINE = byPage('engine');
const HOT = 'rgb(255, 90, 31)', LEGEND = 'rgb(163, 154, 139)', AMBER = 'rgb(255, 176, 32)';
test('the tempo, the loop and the effects show on the HUD, and the longest line stays inside, in both views', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  try {
    await expect.poll(async () => (await h.engineState()) !== null).toBe(true);
    // Only the states sent here reach the page: stop the engine's, and wait out the bus's stale notice.
    await h.main(`${ENGINE}.webContents.ipc.removeAllListeners("engine:state")`);
    await expect.poll(() => h.main<boolean>('__minidj.bus.engineState?.audioFlowing ?? false'), { timeout: 10000 }).toBe(false);
    const tape = (o: object = {}) => ({ loopBeats: 4, mode: 'live', rollBeats: null, exiting: false, behindMs: 0, ...o });
    const fx = (o: object = {}) => ({ echo: false, reverb: false, sweepLp: false, sweepHp: false, bassKill: false, extra: 'flanger', extraOn: false, ...o });
    const show = (engine: object, source = 'SPOTIFY') => h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true, input: { ...s.engine.input, status: "ok" }, ...${JSON.stringify(engine)} }; s.source = { label: ${JSON.stringify(source)} }; s.routing = { ...s.routing, problem: null }; ${HUD}.webContents.send("ui:state", s); })()`);
    const looping = { tempo: 124, tape: tape({ mode: 'loop' }), fx: fx({ echo: true }) };
    const gated = { tempo: 124, tape: tape({ mode: 'loop' }), fx: fx({ extra: 'gate', extraOn: true }) };
    const behind = { tempo: null, tape: tape({ mode: 'delayed', behindMs: 3900 }), fx: fx() };
    const everything = { tempo: 124, tape: tape({ mode: 'roll', rollBeats: 0.25, behindMs: 60000 }), fx: fx({ echo: true, reverb: true, sweepLp: true, sweepHp: true, bassKill: true, extra: 'crush', extraOn: true }) };
    const parts = hud.locator('[data-testid^="fx-"]');
    const colours = () => parts.evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
    // Large view: the tempo on the source row, the parts on their own line.
    await show(looping); await expect(hud.getByTestId('tempo')).toHaveText('124 BPM'); await expect(parts).toHaveText(['LOOP 4', 'FLANGER', 'ECHO']);
    expect(await colours()).toEqual([HOT, LEGEND, HOT]);
    await show(gated); await expect(parts).toHaveText(['LOOP 4', 'GATE']); expect(await colours()).toEqual([HOT, HOT]);
    await show(behind); await expect(hud.getByTestId('tempo')).toHaveCount(0); await expect(parts).toHaveText(['LOOP 4', 'FLANGER', '-3.9 s']); expect(await colours()).toEqual([LEGEND, LEGEND, AMBER]);
    await show(everything, 'A MUSIC PLAYER WITH A VERY LONG NAME INDEED');
    await expect(parts).toHaveText(['ROLL 1/4', 'CRUSH', 'ECHO', 'REVERB', 'LP SWEEP', 'HP SWEEP', 'BASS KILL', '-60.0 s']);
    const line = (await hud.getByTestId('effects').boundingBox())!; expect(line.x + line.width).toBeLessThanOrEqual(345 + 1);
    const name = (await hud.getByTestId('source-label').boundingBox())!; const tempo = (await hud.getByTestId('tempo').boundingBox())!;
    expect(name.x + name.width).toBeLessThanOrEqual(20 + 190 + 1); expect(tempo.x).toBeGreaterThan(name.x + name.width);
    await hud.screenshot({ path: 'test-results/hud-large-fx.png' });
    // Before the engine has said anything about them, the line is empty.
    await h.main(`(() => { const s = __minidj.bus.appState; s.engine = { ...s.engine, audioFlowing: true }; delete s.engine.tape; delete s.engine.fx; delete s.engine.tempo; ${HUD}.webContents.send("ui:state", s); })()`);
    await expect(parts).toHaveCount(0); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    // Compact view: the hot and amber parts follow the status in its line; no tempo.
    await h.main('__minidj.bus.command({ cmd: "toggleHudView" })'); await expect.poll(() => h.main<number[]>(`${HUD}.getSize()`)).toEqual([240, 154]);
    await show(looping); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · LOOP 4  ECHO'); await expect(hud.getByTestId('tempo')).toHaveCount(0);
    await show(gated); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · LOOP 4  GATE');
    await show(behind); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING · -3.9 s');
    await show({ tempo: null, tape: tape(), fx: fx() }); await expect(hud.getByTestId('status-text')).toHaveText('PLAYING');
    await show(everything); await expect(hud.getByTestId('status-text')).toContainText('PLAYING · ROLL 1/4  CRUSH');
    const box = (await hud.getByTestId('status-text').boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(11); expect(box.x + box.width).toBeLessThanOrEqual(240 - 11);
    await hud.screenshot({ path: 'test-results/hud-compact-fx.png' });
  } finally { await h.close(); }
});
```

  (Playwright compares text with runs of spaces collapsed, so the two spaces between parts compare as one.)
- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/format.test.ts` — Expected: FAIL, the new functions are missing. Then `npm run build && xvfb-run -a npx playwright test tests/app/hudEffects.spec.ts` — Expected: FAIL at `tempo`.
- [ ] **Step 3: Implement** the three functions and the HUD's parts.
- [ ] **Step 4: Run** both — Expected: PASS. Then `npm run typecheck && npm test && xvfb-run -a npx playwright test tests/app/hud.spec.ts` (the existing layout tests still pass: the compact status fits, the long filter texts fit). Look at the two screenshots.
- [ ] **Step 5: Commit** — `git add src/renderer/hud/Hud.tsx src/renderer/hud/format.ts tests/unit/renderer/format.test.ts tests/app/hudEffects.spec.ts && git commit -m "Show the tempo, the loop, the extra effect and the effects on the HUD"`

---

### Task 4.2: The guide's third line

R-l11 and the design's section 6.6 ("Key guide").

**Files:**
- Modify: `src/renderer/guide/main.tsx`, `src/renderer/hud/hud.css`, `src/main/windows/guideWindow.ts`, `tests/app/hud.spec.ts`
- Create: `src/renderer/guide/legend.ts`, `tests/unit/renderer/guideLegend.test.ts`

**Interfaces:**
- Consumes: `guideKeys`' 46 entries and `STAR_KEY_LABEL` (Task 3.1); `GuideKey` (done).
- Produces (`legend.ts`): `STAR_LEGEND = 'Grey line: hold *'`, `ENTER_LEGEND = 'Vermilion line: hold Enter'`; `layerLine(labels: ReadonlyMap<string, string>, layer: '*' | 'enter', key: string): string` — the label of `<layer>+<key>`, `''` when missing or `No assignment`; `guideLegend(keys: readonly GuideKey[]): string` — the layers in use (any of their entries assigned), `*` first, joined by `'   ·   '`; `''` when neither is.
- Produces (guide page): each key's cell keeps its name, its label and (but for `*`) its grey `*` line (`guide-star-<k>`), and gains, but for Enter, a third line `<span class="key-enter" data-testid="guide-enter-<k>">` with its Enter-layer label. A cell is drawn as unassigned only when all its lines say nothing. The header's legend goes; under the keypad a foot line `<div class="guide-foot" data-testid="guide-legend">` shows `guideLegend(keys)` (left out when empty).
- Produces (`hud.css`): `.key-enter` like `.key-layer` (block, `clear: both`, `margin-top: 1px`, `9px/11px`) in `var(--hot)`; `.key.unassigned .key-enter` `var(--dim)`; `.guide-foot` `flex: none`, `margin-top: 2px`, `font-size: 10px`, `line-height: 14px`, `var(--legend)`, centred; the header's `.guide-legend` rules go (the close button keeps `margin-left: auto`). Measured on the sizes: a row is then 60.4 px, and a cell whose label takes two lines needs 48 px of its 50.4.
- Produces (`guideWindow.ts`): `GUIDE_SIZE = { width: 366, height: 384 }`. The cell's sizes stay; if a two-line label still cuts the third line off at Linux's fallback font, take the space from the foot's margin, never from the 9 px lines.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/renderer/guideLegend.test.ts` (new):

```ts
import { expect, test } from 'vitest';
import { guideLegend, layerLine } from '../../../src/renderer/guide/legend';
const keys = (star: string, enter: string) => [{ key: '9', label: 'Highs +1.92 dB' }, { key: '*+9', label: star }, { key: 'enter+9', label: enter }];
test('the foot names only the layers in use, the grey one first', () => { // R-l11
  expect(guideLegend(keys('Highs +6 dB', 'HP sweep'))).toBe('Grey line: hold *   ·   Vermilion line: hold Enter');
  expect(guideLegend(keys('Highs +6 dB', 'No assignment'))).toBe('Grey line: hold *');
  expect(guideLegend(keys('No assignment', 'HP sweep'))).toBe('Vermilion line: hold Enter');
  expect(guideLegend(keys('No assignment', 'No assignment'))).toBe(''); expect(guideLegend([])).toBe('');
});
test("a key's line on a layer is its label there, or nothing", () => {
  const labels = new Map([['*+9', 'Highs +6 dB'], ['enter+9', 'HP sweep'], ['enter+8', 'No assignment']]);
  expect(layerLine(labels, '*', '9')).toBe('Highs +6 dB'); expect(layerLine(labels, 'enter', '9')).toBe('HP sweep');
  expect(layerLine(labels, 'enter', '8')).toBe(''); expect(layerLine(labels, '*', '8')).toBe('');
});
```

  - `tests/app/hud.spec.ts`: the test "the guide shows the * layer on a second line of each key, with a legend, and nothing in it is cut off" becomes

```ts
test('the guide shows the * layer and the Enter layer on lines of their own, with a legend in its foot, and nothing in it is cut off', async () => {
  const h = await launchApp(); const guide = await h.windowByPath('/guide/');
  try {
    await expect(guide.getByTestId('guide-star-9')).toHaveText('Highs +6 dB');
    await expect(guide.getByTestId('guide-star-enter')).toHaveText('Filter to centre');
    await expect(guide.getByTestId('guide-star-/')).toHaveText('');
    await expect(guide.getByTestId('guide-star-*')).toHaveCount(0);
    for (const [k, text] of [['4', 'Loop on / off'], ['5', 'Loop ÷ 2'], ['6', 'Loop × 2'], ['1', 'Roll 1 beat'], ['2', 'Roll ½ beat'], ['3', 'Roll ¼ beat'], ['7', 'LP sweep'], ['9', 'HP sweep'],
      ['8', 'Echo'], ['0', 'Reverb'], ['.', 'Brake / back'], ['+', 'Bass kill'], ['-', 'Catch up'], ['/', 'Next effect'], ['*', 'Hold effect']] as const) {
      await expect(guide.getByTestId(`guide-enter-${k}`), k).toHaveText(text);
    }
    await expect(guide.getByTestId('guide-enter-enter')).toHaveCount(0);
    await expect(guide.getByTestId('guide-legend')).toHaveText('Grey line: hold * · Vermilion line: hold Enter');
    expect(await guide.getByTestId('guide-enter-9').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 90, 31)');
    expect(await h.main<number[]>(`${GUIDE}.getSize()`)).toEqual([366, 384]);
    // Every cell, and everything in it, shows whole; the foot sits under the keypad, inside the window.
    expect(await guideCutOff(guide)).toEqual([]);
    const foot = (await guide.getByTestId('guide-legend').boundingBox())!; const pad = (await guide.locator('.pad').boundingBox())!;
    expect(foot.y).toBeGreaterThanOrEqual(pad.y + pad.height); expect(foot.y + foot.height).toBeLessThanOrEqual(384);
    await guide.screenshot({ path: 'test-results/guide-layers.png' });
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/renderer/guideLegend.test.ts` — Expected: FAIL, module not found. Then `npm run build && xvfb-run -a npx playwright test tests/app/hud.spec.ts -g "lines of their own"` — Expected: FAIL at `guide-enter-4`.
- [ ] **Step 3: Implement** `legend.ts`, the cell's third line, the foot, the styles and the size.
- [ ] **Step 4: Run** both — Expected: PASS. Then `npm run typecheck && npm test && xvfb-run -a npx playwright test tests/app/hud.spec.ts` (the look test still finds the `*` line in `--legend`). Look at `test-results/guide-layers.png`: three lines per key, nothing overlapping.
- [ ] **Step 5: Commit** — `git add src/renderer/guide src/renderer/hud/hud.css src/main/windows/guideWindow.ts tests/unit/renderer/guideLegend.test.ts tests/app/hud.spec.ts && git commit -m "Show the Enter layer as the key guide's third line, with the legend in its foot"`

---

### Task 4.3: The beat worker, and the tape choices in the host

TLE Task 8's host part, with amendments F13 (made firmer: R-l21) and F27 (the host's part).

**Files:**
- Create: `src/engine/beatFeed.ts`, `src/engine/beat.worker.ts`, `tests/unit/engine/beatFeed.test.ts`
- Modify: `src/engine/host.ts`, `src/engine/worklet.ts`, `src/preload/engine.ts`, `tests/app/tape.spec.ts`

**Interfaces:**
- Consumes: `BeatTracker`, `OnsetDetector`, `HOP_NUMBER_SPAN` (Task 2.2); `TapeSettings`, `DEFAULT_TAPE`, the `grid`, `onsets` and `tape` messages and the core's `tape` option (Task 3.2); `createRing`, `RingReader` (done).
- Produces (`beatFeed.ts`): `class BeatFeed { constructor(o: { ring: RingHandles; sampleRate: number }); poll(): BeatGrid | null | undefined }`. `poll()` reads every frame now in the ring (through arrays it owns), unwraps each right-hand value (a hop number modulo `HOP_NUMBER_SPAN`) against the last full hop number (the first frame starts the count at its own value; each later one adds `(h − last) mod HOP_NUMBER_SPAN`, taken non-negative), pushes the full numbers and the left-hand strengths into a `BeatTracker`, and returns the tracker's grid when it differs by value from the last one it returned (it starts as having returned `null`), else `undefined`.
- Produces (`beat.worker.ts`): on a message `{ ring, epoch }` (a valid ring and a finite number) it makes a new `BeatFeed` (48000 Hz) and keeps the epoch; every 100 ms it polls and posts `{ grid, epoch }` for each answer that is not `undefined`.
- Produces (`host.ts`): one beat worker, started with the engine. For each worklet node it builds: the epoch goes up by one; a new onset ring of `ONSET_RING_HOPS = 4096` frames (about 22 s of hops); `{ t: 'onsets', ring }` to the node and `{ ring, epoch }` to the worker. A `{ grid, epoch }` from the worker goes to the node as `{ t: 'grid', grid }` only when its epoch is the current one (R-l21: a rebuilt node counts its frames from 0 again and is never sent a grid of the old clock). `startEngine`'s options gain `tape?: TapeSettings`; the host keeps the latest (from the options, then from each `{ cmd: 'tape' }`), passes it in each node's `processorOptions` beside `feel` and `music`, and forwards each `{ cmd: 'tape' }` to the node as `{ t: 'tape', loopEnd, holdLatch }`.
- Produces (`worklet.ts`): `processorOptions.tape` (or `DEFAULT_TAPE`) goes to `EngineCore` as its `tape` option.
- Produces (`preload/engine.ts`): `EngineCommand` gains `{ cmd: 'tape'; loopEnd: LoopEnd; holdLatch: boolean }`.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/engine/beatFeed.test.ts` (new):

```ts
import { expect, test } from 'vitest';
import { OnsetDetector, HOP_NUMBER_SPAN } from '../../../src/dsp/beat/onset';
import { bpmOf, type BeatGrid } from '../../../src/dsp/beatGrid';
import { BeatFeed } from '../../../src/engine/beatFeed';
import { createRing, RingWriter } from '../../../src/shared/ring';
import { drumPattern } from '../../support/rhythm';
const SR = 48000;
/** Feeds 12 s of house at 120 BPM through an onset detector into the ring, as the core writes it (hop numbers shifted by `first`), polling every 0.1 s as the worker does. */
function play(first: number, skipAfter = Infinity) {
  const ring = createRing(8192); const w = new RingWriter(ring); const feed = new BeatFeed({ ring, sampleRate: SR });
  const p = drumPattern({ bpm: 120, seconds: 12, style: 'house' }); const det = new OnsetDetector(SR); const l = new Float32Array(1), r = new Float32Array(1);
  const told: (BeatGrid | null)[] = []; let skip = 0;
  expect(feed.poll()).toBeUndefined(); // nothing yet, and no grid to tell
  for (let i = 0; i < p.l.length; i += 4800) {
    det.process(p.l.subarray(i, i + 4800), p.r.subarray(i, i + 4800), Math.min(4800, p.l.length - i), (hop, s) => {
      if (hop === skipAfter) skip = 1000;
      l[0] = s; r[0] = (first + hop + skip) % HOP_NUMBER_SPAN; w.write(l, r, 1);
    });
    const g = feed.poll(); if (g !== undefined) told.push(g);
  }
  return { feed, told };
}
test('the feed follows the rhythm the core writes to the ring, and tells each grid once', () => {
  const { feed, told } = play(0);
  const last = told.at(-1)!; expect(last.confident).toBe(true); expect(Math.abs(bpmOf(last, SR) - 120)).toBeLessThan(1);
  for (let i = 1; i < told.length; i++) expect(told[i]).not.toEqual(told[i - 1]);
  expect(feed.poll()).toBeUndefined(); // nothing new since
});
test('hop numbers that wrap at 2^20 count on', () => {
  const { told } = play(HOP_NUMBER_SPAN - 500); // the numbers wrap 500 hops (2.7 s) in
  const last = told.at(-1)!; expect(last.confident).toBe(true); expect(Math.abs(bpmOf(last, SR) - 120)).toBeLessThan(1);
  expect(last.anchorFrame).toBeGreaterThan(HOP_NUMBER_SPAN * 256); // frames counted on past the wrap, not from 0 again
});
test('a jump in the hop numbers forgets the grid', () => {
  const { told } = play(0, 2100); // 11.2 s in, after the tempo is confident
  const i = told.findIndex((g) => g === null); expect(i).toBeGreaterThan(0); expect(told[i - 1]!.confident).toBe(true);
});
```

  - `tests/app/tape.spec.ts`: append TLE 1240–1246 (F32, "a 120 BPM rhythm is followed: the engine reports 120 BPM").
- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/beatFeed.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the feed, the worker (`import BeatWorker from './beat.worker.ts?worker'` in the host, as the input worker is imported), the host's rings, epochs and tape choices, the worklet's option and the command type.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/tape.spec.ts tests/app/engine.spec.ts`.
- [ ] **Step 5: Commit** — `git add src/engine/beatFeed.ts src/engine/beat.worker.ts src/engine/host.ts src/engine/worklet.ts src/preload/engine.ts tests/unit/engine/beatFeed.test.ts tests/app/tape.spec.ts && git commit -m "Follow the beat in a worker, and give the engine the loop-end and latch choices"`

---

### Task 4.4: The Enter layer through the hook

TLE Task 10 with amendment F19, and the extra effect; and the same through the stand-in hook on Linux. Both files are tests only.

**Files:**
- Modify: `tests/app/windows-e2e.spec.ts`, `tests/app/globalKeys.spec.ts`

**Interfaces:**
- Consumes: the Enter layer (Task 3.1), the engine's `fx` and `tape` (3.2), the hook's Enter bit 16 (done); the helper's key tokens `kpenter`, `kp8`, `kp4`, `kpdiv`, `kpmul` (done, `native/helper/src/cli.rs`).

- [ ] **Step 1: Write the tests**
  - `tests/app/windows-e2e.spec.ts`: beside `isKpMul` add

```ts
/** Keypad 8 and 4 (not the arrows that share their scan codes), and keypad Enter (the extended Enter). */
const isKp8 = (e: WitnessEvent) => e.scan === 0x48 && (e.flags & 1) === 0;
const isKp4 = (e: WitnessEvent) => e.scan === 0x4b && (e.flags & 1) === 0;
const isKpEnter = (e: WitnessEvent) => e.scan === 0x1c && (e.flags & 1) === 1;
```

  in "keypad keys work with another window in front, and only when armed" make `test.setTimeout(120000)` `test.setTimeout(150000)` and `startWitness(100)` `startWitness(140)` (the witness must outlive up to 33 s more of polls and the Num Lock check after them), and insert, right after `expect(withStar.filter((e) => isKpMul(e) || isKpDiv(e) || isKp9(e))).toEqual([]);`:

```ts
    // The Enter layer through the real hook: Enter held, then 8 (echo, held); the quick Enter-4 twice (a loop on, then off);
    // Enter with / (the next extra effect) and * held (the extra effect on). None of these keys reaches the window in front,
    // and Enter, down about 90 ms around each quick key (30 ms an event), never toggles the filter: its tap is spoiled.
    const layer = async () => { const e = (await app.engineState())!; say(`fx: ${JSON.stringify(e.fx)}; tape.mode: ${e.tape?.mode}; filterOn: ${e.music.filterOn}`); return e; };
    const filterOn = (await layer()).music.filterOn;
    from = witness.events.length;
    sendKeys('kpenter:down', 'kp8:down');
    await expect.poll(async () => (await layer()).fx?.echo, { timeout: 5000 }).toBe(true);
    sendKeys('kp8:up', 'kpenter:up');
    await expect.poll(async () => (await layer()).fx?.echo, { timeout: 5000 }).toBe(false);
    sendKeys('kpenter:down', 'kp4', 'kpenter:up');
    await expect.poll(async () => (await layer()).tape?.mode, { timeout: 5000 }).toBe('loop');
    expect((await layer()).music.filterOn).toBe(filterOn);
    sendKeys('kpenter:down', 'kp4', 'kpenter:up');
    await expect.poll(async () => (await layer()).tape?.mode, { timeout: 8000 }).toBe('live'); // the loop ends with its cycle: 2 s without a tempo
    sendKeys('kpenter:down', 'kpdiv', 'kpmul:down');
    await expect.poll(async () => (await layer()).fx, { timeout: 5000 }).toMatchObject({ extra: 'phaser', extraOn: true });
    sendKeys('kpmul:up', 'kpenter:up');
    await expect.poll(async () => (await layer()).fx?.extraOn, { timeout: 5000 }).toBe(false);
    expect((await layer()).music.filterOn).toBe(filterOn);
    // Anything that did get through has reached the witness by now.
    await sleep(500);
    const underEnter = witness.events.slice(from);
    say(`the witness saw, with the Enter layer: ${keysText(underEnter)}`);
    expect(underEnter.filter((e) => isKp8(e) || isKp4(e) || isKpEnter(e) || isKpDiv(e) || isKpMul(e))).toEqual([]);
```

  - `tests/app/globalKeys.spec.ts`, at its end:

```ts
test('through the hook, Enter held gives the Enter layer: an effect held past Enter, a loop, the extra effect chosen and held, and Num Lock lets go', async () => { // Review Focus 2, R-l8
  const f = fakeHelper(); const h = await launchOnHook(f);
  try {
    const engine = async () => (await h.engineState())!; const filterOn = (await engine()).music.filterOn;
    f.send('{"k":"kp:enter","m":0,"d":true}', '{"k":"kp:8","m":16,"d":true}');
    await expect.poll(async () => (await engine()).fx?.echo, LONG).toBe(true);
    f.send('{"k":"kp:enter","m":0,"d":false}'); await pause(500); expect((await engine()).fx?.echo).toBe(true); // Enter came up first: the echo lasts until 8 does
    f.send('{"k":"kp:8","m":16,"d":false}'); await expect.poll(async () => (await engine()).fx?.echo, LONG).toBe(false);
    f.send('{"k":"kp:enter","m":0,"d":true}', '{"k":"kp:4","m":16,"d":true}', '{"k":"kp:4","m":16,"d":false}', '{"k":"kp:enter","m":0,"d":false}');
    await expect.poll(async () => (await engine()).tape?.mode, LONG).toBe('loop');
    f.send('{"k":"kp:/","m":16,"d":true}', '{"k":"kp:/","m":16,"d":false}', '{"k":"kp:*","m":16,"d":true}'); // keys carrying the Enter bit, Enter not held here
    await expect.poll(async () => (await engine()).fx, LONG).toMatchObject({ extra: 'phaser', extraOn: true });
    f.send('{"numLockOff":false}'); // the keypad stops being armed: the held extra effect is let go at once
    await expect.poll(async () => (await engine()).fx?.extraOn, LONG).toBe(false);
    const e = await engine(); expect(e.music.filterOn).toBe(filterOn); expect(e.tape?.mode).toBe('loop');
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npm run typecheck`; `npx playwright test --config playwright.e2e.config.ts --list` lists the keypad test; `npm run build && xvfb-run -a npx playwright test tests/app/globalKeys.spec.ts` — Expected: PASS (the runner's test runs only on the Windows runner, in the hand-over's green run).
- [ ] **Step 3: Commit** — `git add tests/app/windows-e2e.spec.ts tests/app/globalKeys.spec.ts && git commit -m "Check the Enter layer through the hook: the stand-in on Linux, the real one on the runner"`

---

## Wave 5

### Task 5.1: The loop-end and latch choices, from the menu to the engine

TLE Tasks 8 and 9's settings parts, with amendment F24 and F27's configuration part.

**Files:**
- Modify: `src/engine/protocol.ts`, `src/main/bus.ts`, `src/main/index.ts`, `src/main/windows/hudWindow.ts`, `tests/unit/engine/config.test.ts`, `tests/unit/main/bus.test.ts`, `tests/unit/main/hudMenu.test.ts`
- Create: `tests/app/loopSettings.spec.ts`

**Interfaces:**
- Consumes: `Settings.loopEnd`, `.holdLatch` (Task 3.1); `TapeSettings`, `DEFAULT_TAPE` (3.2); `EngineCommand`'s `tape` and the host's handling of it (4.3).
- Produces (`protocol.ts`): `EngineConfig` gains `tape: TapeSettings`, read field by field (`loopEnd` is `continue` only when it says so, else `rejoin`; `holdLatch` is `true` only when it is `true`).
- Produces (`bus.ts`): `AppCommand` gains `{ cmd: 'setLoopEnd'; end: 'rejoin' | 'continue' }` and `{ cmd: 'setHoldLatch'; on: boolean }`, settings commands checked like the others (anything else is ignored).
- Produces (`index.ts`): the engine window's configuration carries `tape: { loopEnd: current.loopEnd, holdLatch: current.holdLatch }`; a settings change of either sends `{ cmd: 'tape', loopEnd, holdLatch }` to the engine.
- Produces (`hudWindow.ts`): right after `Opacity`, a separator, the submenu `When a loop ends` (radio items `Rejoin Spotify` → `{ cmd: 'setLoopEnd', end: 'rejoin' }` and `Carry on from the loop` → `continue`, checked by the setting), then the checkbox `Hold effects stay on after a double press` (checked by `holdLatch`; sends `{ cmd: 'setHoldLatch', on: !holdLatch }`), as F24 says (TLE 1275–1276); the routing items, when there, and the rest follow as now.

- [ ] **Step 1: Write the failing tests**
  - `tests/unit/engine/config.test.ts`: `defaults` gains `tape: { loopEnd: 'rejoin', holdLatch: false }`; the well-formed `c` gains `tape: { loopEnd: 'continue', holdLatch: true }`; the expected whole configuration in "each wrong field falls back on its own" gains `tape: { loopEnd: 'rejoin', holdLatch: false }`; and:

```ts
test('the loop end and the latch a new engine starts with are read field by field', () => {
  expect(parseEngineConfig(JSON.stringify({ tape: { loopEnd: 'continue', holdLatch: true } })).tape).toEqual({ loopEnd: 'continue', holdLatch: true });
  expect(parseEngineConfig(JSON.stringify({ tape: { loopEnd: 'sometimes', holdLatch: 'yes' } })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: false });
  expect(parseEngineConfig(JSON.stringify({ tape: { holdLatch: true } })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: true });
  expect(parseEngineConfig(JSON.stringify({ tape: 'loud' })).tape).toEqual({ loopEnd: 'rejoin', holdLatch: false });
});
```

  - `tests/unit/main/bus.test.ts`:

```ts
test('setLoopEnd and setHoldLatch change the settings, and only with good values', () => {
  const { store, bus, settings } = appBus();
  bus.command({ cmd: 'setLoopEnd', end: 'continue' }); expect(store.get().loopEnd).toBe('continue');
  bus.command({ cmd: 'setHoldLatch', on: true }); expect(store.get().holdLatch).toBe(true);
  for (const bad of [{ cmd: 'setLoopEnd', end: 'sometimes' }, { cmd: 'setLoopEnd' }, { cmd: 'setHoldLatch', on: 'yes' }, { cmd: 'setHoldLatch' }]) bus.command(bad as unknown as AppCommand);
  expect(store.get()).toMatchObject({ loopEnd: 'continue', holdLatch: true }); expect(settings).toHaveLength(2);
  bus.command({ cmd: 'setLoopEnd', end: 'rejoin' }); expect(store.get().loopEnd).toBe('rejoin');
});
```

  - `tests/unit/main/hudMenu.test.ts`: in every expected label list of the file, `'Opacity'` is followed by `'When a loop ends', 'Hold effects stay on after a double press'`; and TLE 1321–1334 is added.
  - `tests/app/loopSettings.spec.ts` (new):

```ts
import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import type { MusicActionId } from '../../src/shared/actions';
import { launchApp, type AppHandle } from '../support/launch'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const ENGINE = 'BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/engine/"))';
const tap = async (h: AppHandle, id: MusicActionId) => { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); };
/** Continue is on when a loop switched off plays on behind Spotify (a steady tone has no tempo: a 4-beat loop is 2 s). */
async function expectContinue(h: AppHandle) {
  await tap(h, 'loop_toggle'); await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 5000 }).toBe('loop');
  await tap(h, 'loop_toggle'); await expect.poll(async () => (await h.engineState())?.tape?.mode, { timeout: 6000 }).toBe('delayed');
}
/** The latch is on when a quick double press keeps the echo on; the four presses go in one go, well inside the 0.4 s. */
async function expectLatch(h: AppHandle) {
  await h.main('(() => { for (const phase of ["down", "up", "down", "up"]) __minidj.bus.dispatchAction({ id: "echo", phase }); })()');
  await expect.poll(async () => (await h.engineState())?.fx?.echo, { timeout: 5000 }).toBe(true);
  await new Promise((r) => setTimeout(r, 1000)); expect((await h.engineState())?.fx?.echo).toBe(true);
}
test('the loop-end choice and the latch reach the running engine at once', async () => {
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    await h.main('__minidj.bus.command({ cmd: "setLoopEnd", end: "continue" })'); await h.main('__minidj.bus.command({ cmd: "setHoldLatch", on: true })');
    expect(await h.main('({ loopEnd: __minidj.settings.get().loopEnd, holdLatch: __minidj.settings.get().holdLatch })')).toEqual({ loopEnd: 'continue', holdLatch: true });
    await expectContinue(h); await expectLatch(h);
  } finally { await h.close(); }
});
test('an engine started again starts with the loop-end choice and the latch', async () => {
  test.setTimeout(90000);
  const h = await launchApp({ fakeCapture: wav });
  try {
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
    await h.main('__minidj.bus.command({ cmd: "setLoopEnd", end: "continue" })'); await h.main('__minidj.bus.command({ cmd: "setHoldLatch", on: true })');
    const first = await h.main<number>(`${ENGINE}.id`);
    await h.main(`${ENGINE}.webContents.forcefullyCrashRenderer()`);
    await expect.poll(async () => (await h.engineState())?.audioFlowing ?? false, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 20000 }).toBe('ok');
    expect(await h.main<number>(`${ENGINE}.id`)).not.toBe(first);
    expect((await h.engineState())?.fx?.echo).toBe(false);
    await expectContinue(h); await expectLatch(h);
  } finally { await h.close(); }
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/engine/config.test.ts tests/unit/main/bus.test.ts tests/unit/main/hudMenu.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the configuration field, the two commands, the engine's configuration and command in `index.ts`, and the menu items.
- [ ] **Step 4: Run** the same — Expected: PASS. Then `npm run typecheck && npm test && npm run build && xvfb-run -a npx playwright test tests/app/loopSettings.spec.ts`, then the whole `xvfb-run -a npm run test:app`.
- [ ] **Step 5: Commit** — `git add src/engine/protocol.ts src/main/bus.ts src/main/index.ts src/main/windows/hudWindow.ts tests/unit/engine/config.test.ts tests/unit/main/bus.test.ts tests/unit/main/hudMenu.test.ts tests/app/loopSettings.spec.ts && git commit -m "Choose what a loop's end does and whether hold effects latch, from the HUD's menu to the engine"`

---

## Wave 6

### Task 6.1: Hand-over (the main controller, after the green run)

**Files:** `README.md`, `docs/preview-checklist.md`, `docs/windows-proofs.md`, this plan's amendments.

- [ ] **Step 1:** CI (linux, windows) and Windows proofs (proofs, installer, the three e2e legs) green on one commit; the installer artifact of that run is what the owner gets. Before calling a run red, rerun "The HUD announces every change of visibility" (it fails about 1 run in 10 on older trees too, see the controls-and-look plan's Task 6).
- [ ] **Step 2:** `docs/windows-proofs.md`: the run's number, commit and machine image, and what the keypad test's Enter-layer lines showed (the echo on and off, the loop on and back to live, the phaser chosen and held, the filter unchanged, what the witness saw).
- [ ] **Step 3:** `README.md`, in plain words: a table "Key, with Enter held" with R-l10's labels; what loops, rolls, the brake and its return, catch-up, the two sweeps, echo, reverb and the bass kill do; the four extra effects, choosing one with Enter+`/` and holding it with Enter+`*`, and that the choice starts at the flanger each time MiniDJ starts; the HUD's menu items ("When a loop ends": rejoin or carry on; "Hold effects stay on after a double press"); the tempo on the HUD and the effects line, and what the compact view adds; the guide's third line and its foot; and that a tail rings on through a mute (R5.2), catch-up acts only while MiniDJ plays behind Spotify (R5.6), Reset all lets go of latched effects but leaves loops (R-l9), and Num Lock, the keypad switch or lost keys let go of everything held or latched (R-l8).
- [ ] **Step 4:** `docs/preview-checklist.md`, items only a PC can show: loops on real tracks land on the beat (several genres); the tempo shown matches the song; rejoin lands on the beat; carry on's delay, and catch-up by key and at a gap between songs; rolls; the brake and its return on the beat; each effect feels right and rings out, the extra effects (flanger, phaser, the gate on the beat, crush) included, and choosing while one is held; the latch; Enter's tap still toggles the filter; with a game in front, no Enter-layer key reaches it; a tail through a mute feels right; the guide's third line is readable at the PC's display scaling.
- [ ] **Step 5:** This plan's "Amendments made during execution" says what changed while carrying it out, with the green run's number; and, for the recording plan, that its key editor gains a picture for the Enter layer and its Corner HUD import leaves `musicEnterKeys`, `loopEnd` and `holdLatch` at their defaults. Commit.

---

## Rulings made while planning

These add to the design's R-l1 to R-l16; each says what it costs if wrong.

- **R-l17 The engine state's new parts are optional** (`tempo`, `tape`, `fx`): absent until an engine that has them reports, so every existing state in the tests and the other branch's code stays valid. *Cost if wrong:* each reader handles their absence (the HUD shows nothing for them, as the design asks).
- **R-l18 The brake holds the deck until it is brought back:** while it slows or stands, the loop, roll and catch-up keys do nothing. *Cost if wrong:* a roll pressed during a brake is ignored; letting it interrupt the brake would be a few lines in the deck.
- **R-l19 Reset all lets go of latched effects whose key is up;** an effect whose key is held down at that moment stays on until its release. *Cost if wrong:* a user holding an effect while pressing `/` with the other hand keeps hearing it until they let go.
- **R-l20 A gap in the onset hops forgets the tempo** until the tracker's next estimate (a few seconds of music). *Cost if wrong:* after a stalled worker, loops use the 0.5 s beat for a few seconds.
- **R-l21 Each worklet node gets its own onset ring and epoch;** the worker's grids are passed on only for the current epoch. *Cost if wrong:* none expected; it is what F13 asked for, made safe against a grid of the old clock arriving after the rebuild.
- **R-l22 The extra effect's actions are `fx_next` and `fx_hold`**, labelled "Next effect" and "Hold effect" (they appear so in `settings.json`). *Cost if wrong:* a name only.

## Amendments made during execution

- **Pre-flight (planning session, before Wave 1).** No subagent could be started in the session that finished this plan, so the pre-flight was a second, separate reading of the whole plan against the code at commit `8676c97`: every wave's files checked for overlap, every interface checked against the task that uses it, every new test checked against the rules it pins (that it fails before the change and what it compares), the waits in app tests against the events they wait for, and the audio thread's paths for allocation. It changed: the core's `tape` option is checked like the `tape` message (Task 3.2); the compact line adds its parts only while the engine's audio flows, so `STARTING` and `AUDIO STOPPED · RESTART MINIDJ` always show whole (Task 4.1); the guide's foot margin is 2 px, leaving 2.4 px a row (Task 4.2); Task 3.1's expected failure; the recording plan's note in the hand-over.
- **Task 2.3.** The effects module calls every extra effect's `process`, not only the active ones: the flanger's delay line has to run while it is off (skipping it clicked at −28 dB when switched on). The interfaces' wording is corrected. Measured: the crush's 7800 Hz image −43.4 dBFS alone, −101.6 dBFS with the low-pass sweep held; changing the choice while held, worst click −80.1 dB.
- **Task 2.2.** The tracker's tuning: a 3 s minimum history, confidence when the beat lag's autocorrelation is above 0.25 of the whole three estimates in a row, the beat's length refined by a comb (±1 hop in 0.05-hop steps). On the six patterns of the tests: tempo within 0.03 BPM, beats within 4 ms, confident 3.7 s in; silence and noise (0.1 and 0.5) never confident. Known limits, outside the tests: a syncopated pattern (kicks off the beat) starting 0.3 s in locks to the off-beat, and house at 172 BPM reads as 86 (half tempo); the owner's checklist asks for loops on real tracks.
- **Task 3.2.** The copied loop app test (F30) reads `tape?.mode` (R-l17 made `tape` optional), and waits 2 s after the input comes up before its first probe: the 2 s loop cut at once (no tempo yet) otherwise held the silence before the input started, and its level read 8.6 dB low.
- **Task 2.1, how the deck orders its changes (not in the task text).** The deck runs one crossfade at a time: a loop, roll, catch-up or brake asked for while one is under way (10 ms, or up to 0.3 s for a catch-up in a gap) starts when it ends; the newest such request wins, and a roll released before it started is dropped. A halve or double waits until the play position is clear of the loop's last 608 frames, so the seam never starts or changes mid-way.
- **Task 4.1.** The compact status line is cut at 215 px, not 216: it starts at x 14 (the panel's 1 px border), and the existing fit test wants it to end 11 px from the window's edge.
- **Whole-step review.** No subagent could be started in this session, so the review was a separate pass by the orchestrator over the package of the branch against `05ecaa5` (log, stat, the whole diff), the design and this plan, checking each effect and transition for clicks and every audio-thread path for allocation. Verdict: no Critical findings; two Important, two Minor, all fixed in one fix wave:
  - *I-1* Starting (or doubling) the longest loop copied up to 329,143 frames into the deck's own copy in one go on the audio thread: 4 to 8 ms measured, more than a 2.7 ms block, so a slower PC would drop out at the loop press. The copy is now made at most 8192 frames a block (a tenth of a second for the longest), and a frame not yet copied is read from the tape, which still holds it. Measured after: the press 0.02 ms, the blocks after it about 0.3 ms. A test pins the longest loop (8 beats at 70 BPM) playing exactly while its copy is made and after the tape has dropped its stretch.
  - *I-2* The tracker could report a beat just outside 70 to 180 BPM (whole lags 62 and 161 are 181.5 and 69.9 BPM, and the fine search reaches a hop further), which the core then refused, so music at the ends of the range lost its tempo. The tracker now keeps the beat within the core's bounds; a test feeds patterns at 66, 69, 72, 178, 182 and 190 BPM.
  - *M-1* Two closures were made on audio-thread paths (the deck's resize check, each block while a resize waits; the effects module's state, each state message). Both removed.
  - *M-2* This list, and the amendments above.

## Independent review and its fix wave

An independent review of `05ecaa5..2c8ec74` found one Critical, three Important and six Minor findings. One fix wave (commits `1c6d9aa` to `44c98b7`, then this section) fixed them all.

**What it found, and what changed:**

- **C-1** With a tracked tempo (a beat between whole frames) a loop played silence and loop off never came. *Changed:* a loop's end is the frame nearest its grid point, and a roll's points are its fraction of the grid's own beat; with the length rounded, every bound and head position is a whole frame. The exit test is still exact. Tests on fractional grids for the deck (also 40 random grids and press times) and the core.
- **I-1** A roll pressed in a loop that had left the tape was silent. *Changed:* a stretch cut while a loop or roll plays comes from that one's own copy, through its cycle and seam, as the brake already read it. It is copied in runs, frame by frame only across the seam (about 0.05 ms a block).
- **I-2** The tracker confidently reported 2/3, 3/4, 4/5 or 4/3 of the tempo (41 of the review's 250 cases). *Changed:* among the length found and its rivals (2/3, 3/4, 4/5, 5/4, 4/3 and 3/2 of it), it takes the one whose comb meets the most onset strength per beat, weighted by how well a bar of four of its beats repeats in the smoothed onsets. It is confident only while that beat fits 10 % better than each of its own rivals. The review's survey is now a test. An estimate (one hop in 64) takes about 2 ms, 4.5 ms at the 99th percentile; other hops take under a microsecond.
- **I-3** The loop app test pressed loop before the tracker was confident. *Changed:* it waits for about 120 BPM, then checks that the loop's level and kicks are within 3 dB of live, and that it is live again within one cycle plus 2.5 s.
- **m-1** A stopped brake outlived Reset all, Num Lock, the keypad switch and lost keys. *Changed:* as the controller ruled (below).
- **m-2** Loop off just past the exit point played a whole extra cycle. *Changed:* it leaves at that cycle's end, crossfading over the frames that remain.
- **m-3** A second press did not take back a loop or brake waiting for a crossfade. *Changed:* it does.
- **m-4** The large HUD kept a stale effects line and tempo under AUDIO STOPPED. *Changed:* both are blank while the audio does not flow, as in the compact line.
- **m-5** Two `isRing` and three loop-end types. *Changed:* one `isRing` in `shared/ring.ts`; one `LoopEnd`, with `isLoopEnd`, in `shared/settings.ts`, used by the deck and the bus.
- **m-6** Each sweep worked out its coefficients twice a frame. *Changed:* every 16 frames for both channels, for the middle of those frames. The output stays more than 62 dB from the old.

**The controller's rulings:**

- **I-2:** the tracker prefers no tempo to a wrong one. It is never confident while a rival at 2/3, 3/4, 4/5, 4/3 or 3/2 of its beat scores close to it.
- **m-1:** a braked or stopped deck fades back to live on Reset all, and when the keys become unavailable (Num Lock on, the keypad switch off, the keyboard helper lost). It comes back the brake's own way: on the next beat with a tempo, else at once, faded in. Loops keep running. This amends R-l8 and R-l9 for the brake.

**Rulings made in the fix wave** (each says what it costs if wrong):

- **Cut from what plays.** A loop or roll pressed while another plays is cut from what that one plays, its cycle and seam, not from the tape. So a loop pressed during a roll holds the roll's stutter, and a roll longer than the loop it is pressed in repeats that loop. It follows "whenever the head is a loop head", and it is what was heard. *Cost if wrong:* a user who expects that loop to hold the music under the roll hears the stutter held. Cutting from the tape while the tape still holds the stretch would give two behaviours, depending on the loop's age. *Replaced in the follow-up below: it stopped the roll ladder.*
- **No carry-on from a loop cut from a loop.** Such a loop always rejoins at its end, even with "carry on" chosen: its end is no place on the tape to carry on from without a jump. *Cost if wrong:* with "carry on", that one kind of loop comes back to live instead of playing on behind.
- **A cut may wait.** The deck has two copies. A new loop or roll waits, as for a crossfade, while the playing loop still reads part of its stretch through the copy it would overwrite. That is a few blocks after a roll, and up to a tenth of a second after a loop cut from a roll. *Cost if wrong:* a press inside that time starts that much late. A third copy (2.6 MB) would remove the wait. *Changed in the follow-up below: the deck now has three copies, and a cut waits only for what it is cut from.*
- **Late exits.** Past the exit point, in continue mode, a loop carries on without a crossfade if more than its 5 ms seam remains; otherwise it crossfades over what remains to where its end would have carried on. A head that a crossfade carried past the cycle's end leaves at once, over 10 ms. *Cost if wrong:* a few milliseconds of the next cycle are heard in that last case. *Changed in the follow-up below: the crossfade is never shorter than the seam.*
- **A waiting brake is dropped.** On Reset all and release-all, a brake still waiting for a crossfade does not start. Otherwise it would stop the deck just after the keys went. *Cost if wrong:* a brake pressed in the same 10 ms as Reset all is lost.
- **Blank, not dimmed.** The large HUD blanks its effects line and tempo while the audio does not flow. That matches the compact line, and a silent or stopped engine's loop, effects and tempo are no longer true. *Cost if wrong:* the line is empty while MiniDJ starts or stops; dimming instead is one condition.
- **The core keeps its own loop-end check.** The audio worklet does not import the settings module for a two-value test, and the core's edit stays small for the parcel working on it in parallel. *Cost if wrong:* one duplicated literal check.
- **The tracker's fit assumes bars of four beats.** That is true of nearly all the music it is for. 5/4 joins the rivals, as 4/5's inverse. The margin is 10 %: the survey's right readings beat their rivals by at least 7 % in 99 % of cases, and 10 % leaves room for real music. *Cost if wrong:* music whose bars do not repeat, or are in three, gets no tempo more often; a margin too small could let an ambiguous song read wrong. Each is one constant. *Replaced in the follow-up below: music in three read a confident wrong tempo.*
- **The six patterns' tests assert the figures this plan states**, 0.03 BPM and 4 ms, rather than 1 BPM and 20 ms. *Cost if wrong:* a future change of tuning must keep that accuracy, or change those two numbers on purpose.
- **The survey test reads at every estimate, not only at 12 s**, and wants at least 45 of each style's 50 cases confident at 12 s. A loop can be pressed at any time; and a tracker that is never confident must not pass. *Cost if wrong:* retuning has less slack. The test runs as five files, about 10 s in all.

### Re-review and its follow-up

A scoped re-review of the fix wave found all ten findings addressed, but one Important and three Minor problems brought in by the fix itself, and two of its rulings not sound ("cut from what plays" for roll heads, and the bars of four). One follow-up (commits `29b4dfa` to `c0c7199`, then this part) fixed them.

**What it found, and what changed:**

- **New Breakage 1 (Important)** Music in three read a confident 2/3 tempo (a waltz with quiet hats at 120 BPM read 80): four beats of the 2/3 reading are two bars of three, so the bar-of-four term carried it. *Changed:* the fit scores bars of three as well as four; a bar's autocorrelation is only taken once the window holds one and a half of it (over a shorter overlap it read as high as 12, and carried the early wrong readings); and confidence also needs the beat to be clear of each rival by comb alignment alone and by autocorrelation alone. A survey of music in three is now a test.
- **New Breakage 2 (Minor)** A stretch cut through a loop or roll still waiting for its end could read frames the tape had not written: single zero samples, on fractional grids. *Changed:* rolls are no longer cut through (New Breakage 4), and a stretch cut through a loop still waiting for its end waits until that end is recorded. Tests on fractional grids (the re-review's cases A and E and others) and with random presses check that no sample steps out of line.
- **New Breakage 3 (Minor)** A late exit with 1 to 5 frames left was close to a hard cut, and the m-2 test could not hear a click. *Changed:* the late exit crossfades over what remains, but never less than the 5 ms seam. The test now plays two tones that do not repeat with the loop, presses with 1 to 5 frames left too, and checks the steps.
- **New Breakage 4 (Minor)** The roll ladder no longer switched what was heard, and a loop pressed during a roll held only the roll's stutter. *Changed:* as the controller ruled (below). The deck keeps a third copy (2.6 MB, next to the tape's 34.6 MB), so a roll cut from a loop can give way to another roll of that loop.

**The controller's rulings:**

- **Each score on its own.** The tracker is never confident while a rival at 2/3, 3/4, 4/5, 5/4, 4/3 or 3/2 of its beat scores close to it by comb alignment or by autocorrelation, each on its own, not only by the combined fit; and bars of four must not carry a 2/3 reading on music in three.
- **Cut through what plays only for a loop.** A new stretch is cut through what plays only while a loop plays (I-1: the tape may no longer hold its stretch). A roll pressed while a roll from live is held is cut from the tape again, so 1/4, 1/2 and 1 switch what is heard (the tape plan's behaviour 6); a loop pressed during a roll holds what the tape holds, as before the fix wave.

**Rulings made in the follow-up** (each says what it costs if wrong):

- **On its own, each score is measured over the beat and its bar, at the best octave, and "close" means "as good or better".** Measured beat by beat, neither score can tell the syncopated pattern's beat from its 3/2 rival, nor the breakbeat's from its 5/4 rival: there the rival is often ahead. With a beat-by-beat check even at no margin, syncopated keeps a tempo in 11 of the survey's 50 cases and breaks in 15, where the survey wants 45. So comb alignment counts what a comb of the beat meets per tooth plus what a comb a bar of three or four beats long meets; autocorrelation counts the beat's lag plus such a bar's; and each tempo, the beat's and each rival's, is scored at the best of its half, itself and its double. Even so, a margin soon costs syncopated cases (1 % on autocorrelation two, 3 % five; 3 % on comb alignment four), so a rival blocks confidence when it scores as well as or better than the beat on either score; the combined fit keeps its 10 %. *Cost if wrong:* a rival just behind on one score alone does not block a tempo. Widening the margin (one constant) trades syncopated and breakbeat tempi for caution; the controller may prefer that.
- **The comb check on its own costs tempi and, on these patterns, blocks nothing the others miss.** Without it, syncopated keeps 49 of 50 and the extra set below 97 of 100; with it, 47 and 91. The autocorrelation check is the one that blocks a wrong reading in three that the fit lets through. Both are kept, as ruled. *Cost if wrong:* six more patterns in a hundred show no tempo.
- **A bar's autocorrelation is measured once the window holds one and a half bars.** At 3 s of music a bar of four counts from about 120 BPM up and a bar of three from about 90 BPM up; by 6 s, at every tempo. *Cost if wrong:* slow music is judged without its bar for its first seconds; the share is one constant.
- **The survey of music in three** has four patterns (waltz, waltz with hats, rock in three, a kick on every beat) at the four-survey's ten tempi from 0 and 0.2 s: whenever confident, the tempo or half or double it. The waltz and the kick on every beat must also keep a tempo at 12 s in at least 16 of 20, so a tracker that gives up on music in three cannot pass. The re-review's 6/8 pattern is left out: there the dotted quarter, 2/3 of what that pattern calls the beat, is a fair reading (it reads so in 16 of 20, as it did in 14 before the fix wave). *Cost if wrong:* 6/8 shows the dotted-quarter tempo.
- **A cut through a loop still waiting for its end waits for that end** rather than placing the new head in step with the playing one: at most half a grid spacing (half a beat for loops of a beat or more: 0.25 s at 120 BPM, 0.43 s at 70). *Cost if wrong:* a roll pressed in that moment starts that much late.
- **A roll cut from a loop gives way to a stretch of that loop.** A second roll key, or a loop, pressed during it is cut from the loop under the roll, as a roll from live gives way to the tape: the ladder works in a loop too, and such a loop holds the loop's music, not the roll's stutter (it rejoins at its end, as any loop cut from a loop). *Cost if wrong:* a user who wanted the stutter held hears the loop; one more 2.6 MB copy.
- **A late exit's floor is the 5 ms seam**, not the full 10 ms: with fewer frames left the loop runs on into its next cycle by at most 5 ms, which follows on through the seam. *Cost if wrong:* a few milliseconds of the next cycle are heard; one constant.
- **A test presses every key at random** on 100 random fractional grids, a third of the presses 5 to 35 ms apart, every tenth run held until loops leave the tape, and checks that nothing plays a zero, a NaN or a step out of line outside the brake. The fix wave's deck fails it. *Cost if wrong:* about 7 s of test time.

**The tracker's known limits** (these replace Task 2.2's and the fix wave's):

- **Music in four** (the survey: five styles, 90 to 174 BPM, starts 0 to 0.4 s, read at 12 s): 194 of 250 right; 52 at half tempo (every style at 172 and 174 BPM, and breaks at 140 from two starts); 3 with no tempo (syncopated at 140 BPM from 0.3 s, and at 110 BPM from 0.2 and 0.3 s, where its 3/2 rival lines up as well); 1 right but on the off-beat (syncopated, 100 BPM, from 0.3 s); none wrong at any estimate. The fix wave: 196 right, 52 half, 1 no tempo, none wrong. Before the fix wave: 182 right, 26 half, 41 wrong.
- **Music in three** (four patterns, ten tempi from 90 to 174 BPM, two starts, 80 cases): 45 right, 11 at half tempo, 24 with no tempo (16 of the 20 waltzes with quiet hats, whose 2/3 rival lines up as well, and 8 of the rock beats in three), none wrong at any estimate. The fix wave: 40 right, 8 half, 17 no tempo, 15 wrong (23 wrong at some estimate). Before the fix wave: 64 right, 9 half, 2 no tempo, 5 wrong.
- **Other tempi** (95 to 178 BPM from 0.05 and 0.25 s, not in the tests): in four, 64 of 100 right, 3 off-beat, 24 half, 9 with no tempo, none wrong (the fix wave: 69, 3, 26, 2); in three, 38 of 80 right, 13 half, 29 with no tempo, none wrong (the fix wave: 16 wrong).
- The six patterns of the tests still read within 0.026 BPM and 3.7 ms, confident from 3.75 s (breaks at 140 from 5.5 s). An estimate (one hop in 64, in the beat worker) takes about 3 ms here on average and 5 ms at the 99th percentile, the same as the fix wave's within this machine's noise; the scores each length needs are worked out once per estimate.
- Only synthetic patterns were run. Task 6.1's checklist item should read: "the tempo shown matches the song, or is half or double it, or no tempo shows; never another tempo".
