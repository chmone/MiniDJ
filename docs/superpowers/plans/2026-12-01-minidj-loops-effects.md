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
             src/main/windows/guideWindow.ts (guideKeys) (+ tests)                     the Enter layer
        3.2  src/shared/state.ts, src/engine/{protocol,core,host}.ts,
             src/preload/engine.ts (+ tests)                                           the engine core plays it
Wave 4  4.1  src/renderer/hud/{Hud.tsx,format.ts} (+ tests, tests/app/hudEffects.spec.ts)   tempo and effects line
        4.2  src/renderer/guide/{main.tsx,legend.ts}, src/renderer/hud/hud.css,
             src/main/windows/guideWindow.ts (size, * label) (+ tests)                 the guide's third line
        4.3  src/engine/{beat.worker.ts,beatFeed.ts,host.ts,worklet.ts} (+ tests)      the beat worker, the tape choices in the host
        4.4  tests/app/windows-e2e.spec.ts                                             the Enter layer on the runner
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

<!-- WAVE 2 -->
