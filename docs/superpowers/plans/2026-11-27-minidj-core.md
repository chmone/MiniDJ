# MiniDJ Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A runnable MiniDJ app in which a live stereo input, standing in for the audio cable, passes through Music mode's EQ, filter and volume with tap-and-hold controls, shown on the corner HUD and driven by keys while a MiniDJ window has focus.

**Architecture:** An Electron main process owns windows, settings and the action bus. A hidden engine window runs an `AudioContext` whose `AudioWorklet` hosts a pure-TypeScript `EngineCore`. A capture worker writes input frames into a shared ring buffer that an elastic resampler drains on the audio thread. React windows (HUD, keybind guide) draw engine state and send actions. All renderer files are served from an `app://` scheme with cross-origin isolation so `SharedArrayBuffer` works.

**Tech Stack:** Electron 45.5.0, electron-vite 6.0.0, Vite 8.4.0, TypeScript 7.0.2, React 19, Vitest 5.1.2, Playwright 1.63.0 (library only; it drives Electron).

**Spec:** `docs/superpowers/specs/2026-11-27-minidj-design.md`. This plan covers build-order steps 1 and 2. Windows integration and the installer are in `2026-11-27-minidj-windows.md`. Loops, effects, streaming, recording and the decks get later plans.

**Reference code:** `/home/user/Voicemeeter-VirtualDJ-HUD/overlay.py` (Music mode numbers, HUD colours and sizes) and `keyboard_controls.py` with `tests/test_controls.py` (key pairing rules).

## Global Constraints

- Everything in this plan runs and is tested on Linux. Nothing may import a Windows-only module.
- The engine runs at 48000 Hz. Input may arrive at any rate (the test input is 44100 Hz).
- Music EQ: each band −12 to +12 dB, step 1.92 dB. Volume: −60 to +12 dB, step 2 dB.
- Music filter: positions −12 to +12, 0 is off. Low-pass cutoffs for −1 to −12: 16000, 11000, 7500, 5000, 3300, 2200, 1500, 1000, 700, 500, 350, 250 Hz. High-pass cutoffs for +1 to +12: 35, 50, 75, 110, 160, 240, 350, 500, 750, 1100, 1700, 2600 Hz.
- Clutch: fade to −30 dB in 0.3 s; return in 0.4 s. Fade actions: 2 dB in 0.15 s.
- Feel: a tap moves one step at once, eased over `tapSeconds` (default 0.06). A key held past `holdDelaySeconds` (default 0.35) turns steadily at a rate that covers centre-to-end in `holdSecondsCentreToEnd` (default 6): EQ 2 dB/s, filter 2 positions/s, volume 6 dB/s. A hold never speeds up. No control change may be an instant jump or put a discontinuity in the audio.
- A filter hold or step that reaches or crosses the centre stops exactly on the centre.
- The engine is the single source of truth. Hiding or closing the HUD must not affect audio.
- HUD colours: background `#0D131D`, panel `#17212F`, border `#354457`, text `#E7EDF5`, muted `#8E9BAD`, track `#273443`, green `#54D7B6`, blue `#6CA7EA`, orange `#EEA35B`, red `#FF7474`. Font Segoe UI with system fallbacks. Music HUD sizes: large 366×306, compact 240×132. Default opacity 0.94.
- No telemetry, no network access. Settings live in Electron's `userData` directory.
- Commit after every task with the attribution lines from the session instructions. Never mention a model name in code, comments or docs.

## Review Focus

1. The input device disappears mid-play and comes back (the cable is switched off and on). Expected: output goes quiet without a click, status shows `missing`, and sound resumes by itself. Pinned in Task 8.
2. A key is held and its release never arrives because the window lost focus. Expected: the control stops turning at once. Pinned in Task 12.
3. The settings file is corrupt, from an older version, or has out-of-range values. Expected: the app starts, bad parts fall back to defaults, the bad file is kept aside. Pinned in Task 9.
4. The saved HUD position is on a monitor that is no longer attached. Expected: the HUD appears at its corner anchor on an attached monitor. Pinned in Task 11.
5. The chosen input is mono or has more than two channels. Expected: mono is heard on both sides, extra channels are ignored, nothing crashes. Pinned in Task 8.

## File Structure

```
package.json  tsconfig.json  electron.vite.config.ts  vitest.config.ts  playwright.config.ts
src/shared/   math.ts music.ts actions.ts state.ts settings.ts ring.ts
src/dsp/      glide.ts stepControl.ts svf.ts musicEq.ts musicFilter.ts musicChannel.ts
              limiter.ts mixer.ts probe.ts elastic.ts
src/engine/   protocol.ts core.ts worklet.ts host.ts input.ts input.worker.ts stereo.ts
src/keys/     keyIds.ts pressTracker.ts table.ts
src/main/     index.ts appProtocol.ts settingsStore.ts bus.ts hudPlacement.ts tray.ts
              testBridge.ts windows/{engineWindow,hudWindow,guideWindow}.ts
              keys/{keyService,focusedKeySource}.ts
src/preload/  engine.ts ui.ts
src/renderer/ engine/{index.html,main.ts} hud/{index.html,main.tsx,Hud.tsx,format.ts,hud.css}
              guide/{index.html,main.tsx}
tests/unit/** mirrors src/**   tests/app/*.spec.ts   tests/support/{launch,wav,measure,simClock}.ts
```

`src/shared`, `src/dsp`, `src/keys` and `src/engine/core.ts` must not import from `electron`, the DOM, or Node built-ins. They are the code the unit tests exercise directly.

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`, `tsconfig.json`, `electron.vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `.gitignore`, `.github/workflows/ci.yml`
- Create: `src/shared/math.ts`, `src/main/index.ts`, `src/main/appProtocol.ts`, `src/main/windows/engineWindow.ts`, `src/preload/engine.ts`, `src/renderer/engine/index.html`, `src/renderer/engine/main.ts`
- Test: `tests/unit/shared/math.test.ts`, `tests/app/boot.spec.ts`, `tests/support/launch.ts`

**Interfaces:**
- Produces: `clamp(v: number, lo: number, hi: number): number`, `dbToGain(db: number): number`, `gainToDb(gain: number): number` (returns `-Infinity` for 0) in `src/shared/math.ts`.
- Produces: `launchApp(opts?: { env?: Record<string, string>; fakeCapture?: string }): Promise<AppHandle>` in `tests/support/launch.ts`, where `AppHandle = { app: ElectronApplication; engine: Page; windowByPath(part: string): Promise<Page>; main<T>(fn: string): Promise<T>; close(): Promise<void> }`. It launches the built app with `--no-sandbox`, sets `MINIDJ_TEST=1` and a fresh temporary `MINIDJ_USER_DATA`, and resolves `engine` to the window whose URL contains `/engine/`.
- Produces: npm scripts `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `build` (`electron-vite build`), `test:app` (`playwright test`), `check` (all four in that order).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/shared/math.test.ts
import { expect, test } from 'vitest';
import { clamp, dbToGain, gainToDb } from '../../../src/shared/math';
test('clamp limits to the range', () => { expect(clamp(5, 0, 1)).toBe(1); expect(clamp(-5, 0, 1)).toBe(0); expect(clamp(0.5, 0, 1)).toBe(0.5); });
test('decibel conversions round-trip', () => { expect(dbToGain(0)).toBe(1); expect(dbToGain(-6.0206)).toBeCloseTo(0.5, 4); expect(gainToDb(dbToGain(-30))).toBeCloseTo(-30, 9); expect(gainToDb(0)).toBe(-Infinity); });
```

```ts
// tests/app/boot.spec.ts
import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('app boots with an isolated hidden engine window', async () => {
  const h = await launchApp();
  expect(h.engine.url()).toBe('app://minidj/engine/index.html');
  expect(await h.engine.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await h.main<boolean>('BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes("/engine/") && !w.isVisible())')).toBe(true);
  await h.close();
});
```

- [ ] **Step 2: Create the tooling files**

`package.json`: `"name": "minidj"`, `"productName": "MiniDJ"`, `"version": "0.1.0"`, `"private": true`, `"type": "module"`, `"main": "out/main/index.js"`, the scripts above. Dev dependencies pinned exactly: `electron@45.5.0`, `electron-vite@6.0.0`, `vite@8.4.0`, `@swc/core`, `typescript@7.0.2`, `vitest@5.1.2`, `@playwright/test@1.63.0`, `playwright@1.63.0`, `@vitejs/plugin-react`, `@types/node`, `@types/react`, `@types/react-dom`. Dependencies: `react@19`, `react-dom@19`.

`tsconfig.json` compiler options: `target ES2022`, `module ESNext`, `moduleResolution bundler`, `lib ["ES2023","DOM","DOM.Iterable","WebWorker"]`, `strict`, `noUncheckedIndexedAccess`, `skipLibCheck`, `jsx react-jsx`, `noEmit`, `isolatedModules`, `types ["node","vite/client"]`; include `src`, `tests`, and root `*.ts`.

`electron.vite.config.ts`: `main` input `src/main/index.ts`; `preload` inputs `engine: src/preload/engine.ts` (Task 11 adds `ui`); `renderer` with `root: 'src/renderer'`, the React plugin, `worker: { format: 'es' }`, and HTML inputs `engine: src/renderer/engine/index.html` (later tasks add `hud` and `guide`). Preloads build to `out/preload/*.mjs`, so every `BrowserWindow` sets `sandbox: false`, `contextIsolation: true`, `nodeIntegration: false`.

`vitest.config.ts`: `include: ['tests/unit/**/*.test.ts']`, `environment: 'node'`. `playwright.config.ts`: `testDir: 'tests/app'`, `workers: 1`, `timeout: 60000`, `outputDir: 'test-results'`. `.gitignore`: `node_modules`, `out`, `dist`, `test-results`, `target`, `vendor/vbcable`, `vendor/bin`.

- [ ] **Step 3: Implement the minimal app**

`src/main/appProtocol.ts` exports `registerAppScheme(): void` (call before `app.ready`; registers `app` as standard, secure, `supportFetchAPI`, `corsEnabled`, `stream`) and `handleAppProtocol(rendererRoot: string): void` (serves files under `rendererRoot` for `app://minidj/<path>`, rejects paths that escape the root with 403, and sets `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy: same-origin` on every response).

`src/main/index.ts`: if `MINIDJ_USER_DATA` is set, `app.setPath('userData', …)` first. Append switches `autoplay-policy=no-user-gesture-required` and `disable-renderer-backgrounding`. When `MINIDJ_TEST=1`, also `use-fake-device-for-media-stream`, `use-fake-ui-for-media-stream`, and `use-file-for-fake-audio-capture=<MINIDJ_FAKE_CAPTURE>` when that variable is set. Grant every permission request and check on the default session. Create the engine window with `createEngineWindow()` from `src/main/windows/engineWindow.ts` (`show: false`, `backgroundThrottling: false`, loads `app://minidj/engine/index.html`). In test mode set `globalThis.BrowserWindow = BrowserWindow` so `h.main()` expressions can use it.

`src/renderer/engine/main.ts` for now only sets `window.__engineReady = true`.

- [ ] **Step 4: Add CI**

`.github/workflows/ci.yml`, job `linux` on `ubuntu-latest`, triggered on every push and on `workflow_dispatch`: checkout, Node 22, `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `xvfb-run -a npm run test:app`, and upload `test-results` as an artifact on failure.

- [ ] **Step 5: Verify**

Run: `npm install && npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: typecheck exits 0; vitest reports 2 passed; Playwright reports 1 passed.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "Scaffold the MiniDJ app with build, test and CI tooling"
```

---

### Task 2: Glide and step control

**Files:**
- Create: `src/dsp/glide.ts`, `src/dsp/stepControl.ts`
- Test: `tests/unit/dsp/glide.test.ts`, `tests/unit/dsp/stepControl.test.ts`

**Interfaces:**
- Produces:

```ts
// src/dsp/glide.ts
export interface GlideOptions { value: number; min: number; max: number; sampleRate: number; tapSeconds: number }
export class Glide {
  constructor(o: GlideOptions);
  readonly min: number; readonly max: number;
  get value(): number;                         // where the control is now
  get target(): number;                        // where a move is heading; equals value during a hold
  get moving(): boolean;
  jump(v: number): void;                       // construction and tests only
  moveTo(target: number, seconds?: number): void;   // eased; default tapSeconds; target is clamped
  startHold(ratePerSecond: number): void;      // signed, constant rate
  stopHold(): void;
  setTapSeconds(s: number): void;
  advance(frames: number): number;             // returns the new value
}
// src/dsp/stepControl.ts
export interface StepSpec { step: number; holdRatePerSecond: number; detent?: number }
export class StepControl {
  constructor(glide: Glide, spec: StepSpec, holdDelaySeconds: number);
  down(direction: 1 | -1): void;
  up(direction: 1 | -1): void;
  cancel(): void;
  setHoldDelaySeconds(s: number): void;
  advance(frames: number): void;               // drives the hold timer and the glide
}
```

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/dsp/glide.test.ts
import { expect, test } from 'vitest';
import { Glide } from '../../../src/dsp/glide';
const make = () => new Glide({ value: 0, min: -12, max: 12, sampleRate: 48000, tapSeconds: 0.06 });
test('a tap arrives in tapSeconds, eased, and never jumps', () => {
  const g = make(); g.moveTo(1.92);
  expect(Math.abs(g.advance(1))).toBeLessThan(0.0192);          // first frame moves under 1% of the step
  let prev = g.value; let mid = 0;
  for (let n = 1; n < 2880; n++) { const v = g.advance(1); expect(v).toBeGreaterThanOrEqual(prev); prev = v; if (n === 1440) mid = v; }
  expect(mid).toBeGreaterThan(0.3 * 1.92); expect(mid).toBeLessThan(0.7 * 1.92);
  expect(g.value).toBeCloseTo(1.92, 6); expect(g.moving).toBe(false);
});
test('retargeting mid-move continues from the current value', () => {
  const g = make(); g.moveTo(1.92); g.advance(1440); const at = g.value; g.moveTo(-1.92);
  expect(Math.abs(g.advance(1) - at)).toBeLessThan(0.02); g.advance(2880); expect(g.value).toBeCloseTo(-1.92, 6);
});
test('a hold turns at a steady rate and stays put when released', () => {
  const g = make(); g.startHold(2); g.advance(24000); const half = g.value; g.advance(24000);
  expect(half).toBeCloseTo(1, 2); expect(g.value).toBeCloseTo(2, 2);
  g.stopHold(); g.advance(48000); expect(g.value).toBeCloseTo(2, 2); expect(g.target).toBeCloseTo(2, 2);
});
test('moves and holds stop at the limits', () => {
  const g = make(); g.moveTo(99); g.advance(4800); expect(g.value).toBe(12);
  g.startHold(-100); g.advance(48000); expect(g.value).toBe(-12);
});
```

```ts
// tests/unit/dsp/stepControl.test.ts
import { expect, test } from 'vitest';
import { Glide } from '../../../src/dsp/glide';
import { StepControl } from '../../../src/dsp/stepControl';
const SR = 48000;
const make = (detent?: number) => { const g = new Glide({ value: 0, min: -12, max: 12, sampleRate: SR, tapSeconds: 0.06 }); return { g, c: new StepControl(g, { step: 1.92, holdRatePerSecond: 2, detent }, 0.35) }; };
test('a tap moves exactly one step', () => { const { g, c } = make(); c.down(1); expect(g.target).toBeCloseTo(1.92, 9); c.advance(0.1 * SR); c.up(1); c.advance(SR); expect(g.value).toBeCloseTo(1.92, 6); });
test('quick taps accumulate from the target', () => { const { g, c } = make(); for (let i = 0; i < 3; i++) { c.down(1); c.advance(480); c.up(1); c.advance(480); } c.advance(SR); expect(g.value).toBeCloseTo(5.76, 6); });
test('holding past the delay turns slowly until release', () => {
  const { g, c } = make(); c.down(1); c.advance(0.35 * SR); const start = g.value; c.advance(3 * SR);
  expect(g.value - start).toBeCloseTo(6, 1); c.up(1); const stopped = g.value; c.advance(SR); expect(g.value).toBeCloseTo(stopped, 6);
});
test('the most recent direction wins and releasing the other key changes nothing', () => {
  const { g, c } = make(); c.down(1); c.advance(SR); expect(g.value).toBeCloseTo(3.22, 1);      // 1.92 step, then 0.65 s at 2 per second
  c.down(-1); c.up(1); c.advance(0.35 * SR + SR); expect(g.value).toBeCloseTo(-0.7, 1); c.up(-1); // back one step, then 1 s the other way
});
test('a press that reaches the detent ends on it, and the next press moves on', () => {
  const { g, c } = make(0); g.jump(-1.5); c.down(1); c.advance(0.35 * SR + 3 * SR); expect(g.value).toBe(0); c.up(1);   // the step crossed the centre: no hold follows
  g.jump(-3); c.down(1); c.advance(0.35 * SR + 3 * SR); expect(g.value).toBe(0); c.up(1);                               // the hold reached the centre and stopped
  c.down(1); c.up(1); c.advance(SR); expect(g.value).toBeCloseTo(1.92, 6);                                              // a fresh press leaves the centre
});
test('cancel stops a hold', () => { const { g, c } = make(); c.down(1); c.advance(SR); c.cancel(); const v = g.value; c.advance(SR); expect(g.value).toBeCloseTo(v, 6); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/dsp/glide.test.ts tests/unit/dsp/stepControl.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `Glide` and `StepControl`**

`Glide.moveTo` uses a raised-cosine ease from the current value to the clamped target: `v(t) = from + (to − from) · (1 − cos(π·t/T))/2`, and sets the value to the target exactly when the time is up. `startHold` cancels any move and advances the value linearly, clamped; `target` tracks `value` during a hold. `StepControl.down(d)` calls `glide.moveTo(glide.target + d·step)` and arms a timer; when `holdDelaySeconds` elapses with that direction still down it calls `glide.startHold(d·rate)`. The detent rule is per press: if the step would reach or cross the detent, the target becomes exactly the detent and that press gets no hold; if a hold reaches or crosses the detent, the value is set exactly to the detent and the hold ends. A press that starts on the detent moves away from it normally.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/dsp`
Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add eased taps and steady holds for control values"
```

---

### Task 3: Music EQ and filter

**Files:**
- Create: `src/shared/music.ts`, `src/dsp/svf.ts`, `src/dsp/musicEq.ts`, `src/dsp/musicFilter.ts`, `tests/support/measure.ts`
- Test: `tests/unit/shared/music.test.ts`, `tests/unit/dsp/musicEq.test.ts`, `tests/unit/dsp/musicFilter.test.ts`

**Interfaces:**
- Produces in `src/shared/music.ts`: `MUSIC_EQ_LIMIT_DB = 12`, `MUSIC_EQ_STEP_DB = 1.92`, `MUSIC_GAIN_MIN_DB = -60`, `MUSIC_GAIN_MAX_DB = 12`, `MUSIC_GAIN_STEP_DB = 2`, `CLUTCH_DB = -30`, `CLUTCH_DOWN_SECONDS = 0.3`, `CLUTCH_UP_SECONDS = 0.4`, `FADE_SECONDS = 0.15`, `MUTE_FADE_SECONDS = 0.03`, `FILTER_SWITCH_SECONDS = 0.2`, `FILTER_POS_LIMIT = 12`, `LP_OPEN_HZ = 20000`, `HP_OPEN_HZ = 20`, `LP_FREQS`, `HP_FREQS` (the tables in Global Constraints, as readonly arrays indexed by `|position| − 1`), and `dialFilter(position: number): { mode: 'off' | 'lp' | 'hp'; hz: number }`. Fractional positions interpolate the cutoff geometrically between neighbours; between 0 and ±1 they interpolate from the open frequency.
- Produces: `class Svf` (one channel, topology-preserving-transform state-variable filter) with `setLowpass(hz, q, sampleRate)`, `setHighpass(…)`, `setBell(hz, q, gainDb, sampleRate)`, `setLowShelf(hz, gainDb, sampleRate)`, `setHighShelf(hz, gainDb, sampleRate)`, `process(x: number): number`, `reset()`.
- Produces: `class MusicEq { constructor(sampleRate: number); set(lowDb: number, midDb: number, highDb: number): void; process(l: Float32Array, r: Float32Array, frames: number): void }`. Low shelf at 120 Hz, bell at 1000 Hz with Q 0.7, high shelf at 8000 Hz.
- Produces: `class MusicFilter { constructor(sampleRate: number); set(position: number): void; process(l: Float32Array, r: Float32Array, frames: number): void }`. 12 dB per octave, Q 0.8. At position 0 the signal is passed bit-exact. Within ±0.25 of centre the filtered signal is crossfaded with the dry signal so approaching the centre is seamless.
- Produces in `tests/support/measure.ts`: `sine(hz: number, amp: number, frames: number, sampleRate?: number, phase?: number): Float32Array`, `toneDb(x: Float32Array, hz: number, sampleRate?: number, from?: number): number` (Goertzel amplitude in dBFS over `x` from index `from`), `rmsDb(x: Float32Array, from?: number): number`, `gainDbAt(process: (l: Float32Array, r: Float32Array, n: number) => void, hz: number): number` (steady-state gain measured on a 1 s tone, skipping the first 0.5 s), `maxDelta(x: Float32Array, from?: number): number`. `toneDb` and `rmsDb` return −200 for silence.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/shared/music.test.ts
import { expect, test } from 'vitest';
import { dialFilter } from '../../../src/shared/music';
test('dial positions map to the HUD cutoff tables', () => {
  expect(dialFilter(0)).toEqual({ mode: 'off', hz: 0 });
  expect(dialFilter(-1)).toEqual({ mode: 'lp', hz: 16000 }); expect(dialFilter(-12)).toEqual({ mode: 'lp', hz: 250 });
  expect(dialFilter(1)).toEqual({ mode: 'hp', hz: 35 }); expect(dialFilter(12)).toEqual({ mode: 'hp', hz: 2600 });
  expect(dialFilter(-7)).toEqual({ mode: 'lp', hz: 1500 }); expect(dialFilter(7)).toEqual({ mode: 'hp', hz: 350 });
});
test('fractional positions interpolate between neighbours', () => {
  const a = dialFilter(-0.5); expect(a.mode).toBe('lp'); expect(a.hz).toBeGreaterThan(16000); expect(a.hz).toBeLessThan(20000);
  const b = dialFilter(6.5); expect(b.hz).toBeGreaterThan(240); expect(b.hz).toBeLessThan(350);
});
```

```ts
// tests/unit/dsp/musicEq.test.ts
import { expect, test } from 'vitest';
import { MusicEq } from '../../../src/dsp/musicEq';
import { gainDbAt } from '../../support/measure';
const at = (low: number, mid: number, high: number, hz: number) => { const eq = new MusicEq(48000); eq.set(low, mid, high); return gainDbAt((l, r, n) => eq.process(l, r, n), hz); };
test('flat settings leave the signal alone', () => { for (const hz of [60, 1000, 12000]) expect(Math.abs(at(0, 0, 0, hz))).toBeLessThan(0.05); });
test('each band reaches its full range where it acts', () => {
  expect(at(12, 0, 0, 40)).toBeGreaterThan(11); expect(at(-12, 0, 0, 40)).toBeLessThan(-11);
  expect(at(0, 12, 0, 1000)).toBeCloseTo(12, 0); expect(at(0, -12, 0, 1000)).toBeCloseTo(-12, 0);
  expect(at(0, 0, 12, 18000)).toBeGreaterThan(11); expect(at(0, 0, -12, 18000)).toBeLessThan(-11);
});
test('bands stay out of each other\'s way', () => { expect(Math.abs(at(12, 0, 0, 4000))).toBeLessThan(0.5); expect(Math.abs(at(0, 0, 12, 100))).toBeLessThan(0.5); });
```

```ts
// tests/unit/dsp/musicFilter.test.ts
import { expect, test } from 'vitest';
import { MusicFilter } from '../../../src/dsp/musicFilter';
import { gainDbAt, sine } from '../../support/measure';
const at = (pos: number, hz: number) => { const f = new MusicFilter(48000); f.set(pos); return gainDbAt((l, r, n) => f.process(l, r, n), hz); };
test('centre is bit-exact', () => { const f = new MusicFilter(48000); f.set(0); const l = sine(997, 0.5, 4800), r = sine(1203, 0.5, 4800); const l0 = l.slice(), r0 = r.slice(); f.process(l, r, 4800); expect(l).toEqual(l0); expect(r).toEqual(r0); });
test('fully left is a 250 Hz low-pass', () => { expect(Math.abs(at(-12, 60))).toBeLessThan(1); expect(at(-12, 4000)).toBeLessThan(-40); });
test('fully right is a 2.6 kHz high-pass', () => { expect(at(12, 100)).toBeLessThan(-40); expect(Math.abs(at(12, 12000))).toBeLessThan(1); });
test('a fast sweep across the whole dial stays finite and bounded', () => {
  const f = new MusicFilter(48000); let seed = 1; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31) - 1;
  for (let b = 0; b < 750; b++) { f.set(-12 + (24 * b) / 749); const l = Float32Array.from({ length: 32 }, rnd), r = l.slice(); f.process(l, r, 32); for (const v of l) { expect(Number.isFinite(v)).toBe(true); expect(Math.abs(v)).toBeLessThan(4); } }
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/shared/music.test.ts tests/unit/dsp/musicEq.test.ts tests/unit/dsp/musicFilter.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

Use the Cytomic (Andrew Simper) state-variable formulation for `Svf`, which stays stable when its coefficients change every block. `MusicEq.set` and `MusicFilter.set` only recompute coefficients when a value changed.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/shared/music.test.ts tests/unit/dsp/musicEq.test.ts tests/unit/dsp/musicFilter.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add the Music mode EQ and filter"
```

---

### Task 4: Music channel

**Files:**
- Create: `src/shared/actions.ts`, `src/shared/state.ts`, `src/dsp/musicChannel.ts`
- Test: `tests/unit/dsp/musicChannel.test.ts`

**Interfaces:**
- Consumes: `Glide`, `StepControl`, `MusicEq`, `MusicFilter`, the constants in `src/shared/music.ts`.
- Produces:

```ts
// src/shared/actions.ts
export const MUSIC_ACTIONS = ['low_down','low_up','mid_down','mid_up','high_down','high_up','filter_down','filter_up','filter_toggle','music_down','music_up','music_mute','clutch','music_fade_up','music_fade_down','music_clutch_fade','music_bass_drop','music_normalize','bass_cut_boost','bass_reset'] as const;
export type MusicActionId = (typeof MUSIC_ACTIONS)[number];
export interface ActionEvent { id: MusicActionId; phase: 'down' | 'up' }
export const ACTION_LABELS: Record<MusicActionId | 'none', string>;   // HUD wording, see overlay.py ACTIONS
export interface Feel { tapSeconds: number; holdDelaySeconds: number; holdSecondsCentreToEnd: number }
export const DEFAULT_FEEL: Feel = { tapSeconds: 0.06, holdDelaySeconds: 0.35, holdSecondsCentreToEnd: 6 };
// src/shared/state.ts
export interface MusicState { gainDb: number; muted: boolean; clutched: boolean; eqLowDb: number; eqMidDb: number; eqHighDb: number; filterPos: number; filterOn: boolean; peakDb: [number, number] }
// src/dsp/musicChannel.ts
export class MusicChannel {
  constructor(sampleRate: number, feel: Feel);
  setFeel(feel: Feel): void;
  handle(ev: ActionEvent): void;
  releaseAll(): void;
  process(l: Float32Array, r: Float32Array, frames: number): void;   // in place
  state(): MusicState;                                               // current, not target, values
}
```

Behaviour, from `overlay.py`: the six EQ actions, `filter_down`/`filter_up` and `music_down`/`music_up` are step controls (down and up phases matter). Every other action triggers on `down` and ignores `up`, and moves its value the way a tap does. `filter_toggle` flips `filterOn`; the effective filter position glides between 0 and the stored position over `FILTER_SWITCH_SECONDS`. `state().filterPos` is always the stored dial position, whether the filter is on or off. The filter starts on, at position 0, and its detent is 0. `music_mute` fades the linear gain over `MUTE_FADE_SECONDS`. `clutch` glides the effective volume, in decibels, to `CLUTCH_DB` in `CLUTCH_DOWN_SECONDS` and back to `gainDb` in `CLUTCH_UP_SECONDS`. `state().gainDb` is the volume control itself, not the clutched level. `peakDb` never goes below −200. `music_fade_up`/`music_fade_down` move the volume 2 dB over `FADE_SECONDS`. `music_clutch_fade` toggles a relative −30 dB over 0.3 s and +30 dB over 0.4 s. `music_bass_drop` sets low to −12, then +8 on the next press, alternating. `bass_cut_boost` alternates −12 and +6. `bass_reset` sets low to 0 and clears both alternations. `music_normalize` sets all three bands and the volume to 0 and releases the clutch. Hold rates are `12 / holdSecondsCentreToEnd` dB/s for EQ, the same in positions/s for the filter, and `36 / holdSecondsCentreToEnd` dB/s for volume. Coefficients update every 32 frames while anything is moving. `peakDb` is the per-channel peak of the last processed block, after the fader.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/dsp/musicChannel.test.ts
import { expect, test } from 'vitest';
import { MusicChannel } from '../../../src/dsp/musicChannel';
import { DEFAULT_FEEL, type MusicActionId } from '../../../src/shared/actions';
import { maxDelta, sine, toneDb } from '../../support/measure';
const SR = 48000;
const make = () => new MusicChannel(SR, DEFAULT_FEEL);
const run = (ch: MusicChannel, seconds: number) => { const n = Math.round(seconds * SR); for (let i = 0; i < n; i += 128) { const k = Math.min(128, n - i); ch.process(new Float32Array(k), new Float32Array(k), k); } };
const tap = (ch: MusicChannel, id: MusicActionId, times = 1) => { for (let i = 0; i < times; i++) { ch.handle({ id, phase: 'down' }); run(ch, 0.01); ch.handle({ id, phase: 'up' }); run(ch, 0.01); } run(ch, 0.3); };
test('EQ taps step by 1.92 dB and stop at 12', () => { const ch = make(); tap(ch, 'high_up'); expect(ch.state().eqHighDb).toBeCloseTo(1.92, 4); tap(ch, 'high_up', 7); expect(ch.state().eqHighDb).toBe(12); tap(ch, 'low_down', 7); expect(ch.state().eqLowDb).toBe(-12); });
test('volume taps step by 2 dB between -60 and +12', () => { const ch = make(); tap(ch, 'music_down'); expect(ch.state().gainDb).toBeCloseTo(-2, 4); tap(ch, 'music_up', 9); expect(ch.state().gainDb).toBe(12); tap(ch, 'music_down', 40); expect(ch.state().gainDb).toBe(-60); });
test('filter taps move one position and stop at the ends', () => { const ch = make(); tap(ch, 'filter_down', 13); expect(ch.state().filterPos).toBe(-12); tap(ch, 'filter_up', 25); expect(ch.state().filterPos).toBe(12); });
test('holding an EQ key turns 2 dB per second after the delay', () => { const ch = make(); ch.handle({ id: 'mid_up', phase: 'down' }); run(ch, 0.35 + 3); ch.handle({ id: 'mid_up', phase: 'up' }); const v = ch.state().eqMidDb; expect(v).toBeGreaterThan(1.92 + 5.7); expect(v).toBeLessThan(1.92 + 6.3); run(ch, 1); expect(ch.state().eqMidDb).toBeCloseTo(v, 3); });
test('a filter hold stops on the centre', () => { const ch = make(); tap(ch, 'filter_down', 2); ch.handle({ id: 'filter_up', phase: 'down' }); run(ch, 4); expect(ch.state().filterPos).toBe(0); ch.handle({ id: 'filter_up', phase: 'up' }); });
test('filter toggle keeps the position', () => { const ch = make(); tap(ch, 'filter_down', 6); tap(ch, 'filter_toggle'); expect(ch.state().filterOn).toBe(false); expect(ch.state().filterPos).toBe(-6); tap(ch, 'filter_toggle'); expect(ch.state().filterOn).toBe(true); });
test('bass actions follow the HUD', () => { const ch = make(); tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(-12); tap(ch, 'music_bass_drop'); expect(ch.state().eqLowDb).toBe(8); tap(ch, 'bass_cut_boost'); expect(ch.state().eqLowDb).toBe(-12); tap(ch, 'bass_cut_boost'); expect(ch.state().eqLowDb).toBe(6); tap(ch, 'bass_reset'); expect(ch.state().eqLowDb).toBe(0); });
test('normalize clears EQ, volume and clutch', () => { const ch = make(); tap(ch, 'high_up', 3); tap(ch, 'music_down', 3); tap(ch, 'clutch'); tap(ch, 'music_normalize'); run(ch, 0.5); const s = ch.state(); for (const v of [s.eqLowDb, s.eqMidDb, s.eqHighDb, s.gainDb]) expect(v).toBeCloseTo(0, 6); expect(s.clutched).toBe(false); });
const level = (ch: MusicChannel, seconds: number) => { const n = Math.round(seconds * SR); const l = sine(1000, 0.25, n), r = l.slice(); for (let i = 0; i < n; i += 128) ch.process(l.subarray(i, Math.min(n, i + 128)), r.subarray(i, Math.min(n, i + 128)), Math.min(128, n - i)); return toneDb(l, 1000, SR, n - 2400); };
test('clutch reaches -30 dB in 0.3 s and returns in 0.4 s', () => { const ch = make(); const base = level(ch, 0.2); ch.handle({ id: 'clutch', phase: 'down' }); expect(level(ch, 0.15)).toBeGreaterThan(base - 29); expect(level(ch, 0.25)).toBeCloseTo(base - 30, 0); expect(ch.state().clutched).toBe(true); ch.handle({ id: 'clutch', phase: 'down' }); expect(level(ch, 0.5)).toBeCloseTo(base, 0); });
test('mute fades to silence and back', () => { const ch = make(); const base = level(ch, 0.2); ch.handle({ id: 'music_mute', phase: 'down' }); expect(level(ch, 0.2)).toBeLessThan(-100); expect(ch.state().muted).toBe(true); ch.handle({ id: 'music_mute', phase: 'down' }); expect(level(ch, 0.2)).toBeCloseTo(base, 1); });
test('fade actions take 0.15 s', () => { const ch = make(); const base = level(ch, 0.2); ch.handle({ id: 'music_fade_down', phase: 'down' }); expect(level(ch, 0.06)).toBeGreaterThan(base - 1.9); expect(level(ch, 0.3)).toBeCloseTo(base - 2, 1); });
test('no action puts a discontinuity in the sound', () => {
  const steady = 2 * Math.sin(Math.PI * 1000 / SR);              // largest sample-to-sample change of a unit sine at 1 kHz
  const actions: MusicActionId[] = ['high_up', 'low_down', 'mid_up', 'music_up', 'music_down', 'filter_down', 'filter_toggle', 'music_mute', 'music_mute', 'clutch', 'clutch', 'music_bass_drop', 'music_normalize'];
  for (let phase = 0; phase < 16; phase++) {
    const ch = make(); const n = SR * 4; const l = sine(1000, 0.1, n, SR, (phase / 16) * 2 * Math.PI), r = l.slice(); let a = 0;
    for (let i = 0; i < n; i += 128) { if (i % 9600 === 4800 + phase * 3 && a < actions.length) ch.handle({ id: actions[a++]!, phase: 'down' }); ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), 128); }
    let peak = 0; for (const v of l) peak = Math.max(peak, Math.abs(v));
    expect(maxDelta(l, 4800)).toBeLessThan(steady * peak * 1.08);
  }
});
test('mashing keys keeps every value finite and in range', () => {
  const ch = make(); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32; const ids = ['low_down','low_up','mid_down','mid_up','high_down','high_up','filter_down','filter_up','filter_toggle','music_down','music_up','music_mute','clutch','music_bass_drop'] as const;
  for (let i = 0; i < 400; i++) { ch.handle({ id: ids[Math.floor(rnd() * ids.length)]!, phase: rnd() < 0.6 ? 'down' : 'up' }); const l = sine(200, 2, 256), r = l.slice(); ch.process(l, r, 256); for (const v of l) expect(Number.isFinite(v)).toBe(true); }
  const s = ch.state(); for (const v of [s.eqLowDb, s.eqMidDb, s.eqHighDb]) { expect(v).toBeGreaterThanOrEqual(-12); expect(v).toBeLessThanOrEqual(12); } expect(Math.abs(s.filterPos)).toBeLessThanOrEqual(12); expect(s.gainDb).toBeGreaterThanOrEqual(-60); expect(s.gainDb).toBeLessThanOrEqual(12);
});
test('releaseAll stops every hold', () => { const ch = make(); ch.handle({ id: 'high_up', phase: 'down' }); run(ch, 1); ch.releaseAll(); const v = ch.state().eqHighDb; run(ch, 1); expect(ch.state().eqHighDb).toBeCloseTo(v, 3); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/dsp/musicChannel.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `MusicChannel` and the shared action and state types**

`ACTION_LABELS` uses these strings: none "No assignment"; low/mid/high "Bass −1.92 dB", "Bass +1.92 dB", "Mids −1.92 dB", "Mids +1.92 dB", "Highs −1.92 dB", "Highs +1.92 dB"; "Filter darker", "Filter brighter", "Toggle music filter", "Music −2 dB", "Music +2 dB", "Music mute toggle", "Clutch toggle", "Music fade +2 dB", "Music fade −2 dB", "Music clutch fade", "Bass drop / boost", "Normalize EQ and gain", "Bass cut / boost", "Bass reset".

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/dsp/musicChannel.test.ts`
Expected: PASS, 14 tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add the Music channel with HUD actions and click-free changes"
```

---

### Task 5: Limiter, program bus and probe

**Files:**
- Create: `src/dsp/limiter.ts`, `src/dsp/mixer.ts`, `src/dsp/probe.ts`
- Test: `tests/unit/dsp/limiter.test.ts`, `tests/unit/dsp/probe.test.ts`

**Interfaces:**
- Produces: `LIMITER_CEILING = 0.8913` (−1 dBFS), `LIMITER_LOOKAHEAD_FRAMES = 240`, `class Limiter { constructor(sampleRate: number); process(l: Float32Array, r: Float32Array, frames: number): void }` (in place, delays by the lookahead, release 80 ms, both channels share one gain).
- Produces: `class ProgramBus { constructor(sampleRate: number); process(l: Float32Array, r: Float32Array, frames: number): void }`. For now it only limits; later plans add more inputs.
- Produces: `class Probe { start(id: number, freqs: number[], frames: number, sampleRate: number): void; feed(l: Float32Array, r: Float32Array, frames: number): ProbeResult | null }` and `interface ProbeResult { id: number; rmsDb: [number, number]; toneDb: [number[], number[]] }`. One probe at a time; `feed` returns the result on the block that completes it. Levels never go below −200, so results survive being sent between processes.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/dsp/limiter.test.ts
import { expect, test } from 'vitest';
import { LIMITER_CEILING, LIMITER_LOOKAHEAD_FRAMES, Limiter } from '../../../src/dsp/limiter';
import { sine, toneDb } from '../../support/measure';
const through = (x: Float32Array) => { const lim = new Limiter(48000); const l = x.slice(), r = x.slice(); for (let i = 0; i < l.length; i += 128) lim.process(l.subarray(i, i + 128), r.subarray(i, i + 128), Math.min(128, l.length - i)); return l; };
test('never exceeds the ceiling', () => { const y = through(sine(200, 2, 48000)); for (const v of y) expect(Math.abs(v)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); });
test('leaves quiet signals alone apart from the delay', () => { const x = sine(1000, 0.1, 48000); const y = through(x); for (let n = 4800; n < 9600; n++) expect(y[n]).toBeCloseTo(x[n - LIMITER_LOOKAHEAD_FRAMES]!, 6); });
test('a sudden peak is caught without overshoot', () => { const x = new Float32Array(48000); x.set(sine(100, 0.2, 24000)); x.set(sine(100, 3, 24000), 24000); for (const v of through(x)) expect(Math.abs(v)).toBeLessThanOrEqual(LIMITER_CEILING + 1e-4); });
test('recovers after the peak passes', () => { const x = new Float32Array(96000); x.set(sine(1000, 3, 24000)); x.set(sine(1000, 0.1, 72000), 24000); expect(toneDb(through(x), 1000, 48000, 72000)).toBeCloseTo(-20, 0); });
```

```ts
// tests/unit/dsp/probe.test.ts
import { expect, test } from 'vitest';
import { Probe } from '../../../src/dsp/probe';
import { sine } from '../../support/measure';
test('reports tone levels per channel', () => {
  const p = new Probe(); p.start(7, [440, 1000], 24000, 48000); const l = sine(440, 0.1, 24000), r = sine(1000, 0.5, 24000); let res = null;
  for (let i = 0; i < 24000; i += 128) res = p.feed(l.subarray(i, i + 128), r.subarray(i, i + 128), Math.min(128, 24000 - i)) ?? res;
  expect(res!.id).toBe(7); expect(res!.toneDb[0][0]).toBeCloseTo(-20, 1); expect(res!.toneDb[1][1]).toBeCloseTo(-6.02, 1); expect(res!.toneDb[0][1]).toBeLessThan(-80); expect(res!.rmsDb[0]).toBeCloseTo(-23.01, 1);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/dsp/limiter.test.ts tests/unit/dsp/probe.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/dsp/limiter.test.ts tests/unit/dsp/probe.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add the program limiter and a level probe"
```

---

### Task 6: Shared ring and elastic reader

**Files:**
- Create: `src/shared/ring.ts`, `src/dsp/elastic.ts`, `tests/support/simClock.ts`
- Test: `tests/unit/shared/ring.test.ts`, `tests/unit/dsp/elastic.test.ts`

**Interfaces:**
- Produces:

```ts
// src/shared/ring.ts — single writer, single reader, lock-free over SharedArrayBuffer
export interface RingHandles { header: SharedArrayBuffer; data: SharedArrayBuffer; capacity: number }
export function createRing(capacityFrames: number): RingHandles;
export class RingWriter { constructor(h: RingHandles); write(l: Float32Array, r: Float32Array, frames: number): number; }   // returns frames written; drops what does not fit
export class RingReader { constructor(h: RingHandles); available(): number; read(l: Float32Array, r: Float32Array, frames: number): number; skip(frames: number): void; }
// src/dsp/elastic.ts
export const ELASTIC_TARGET_SECONDS = 0.08;
export const ELASTIC_MAX_ADJUST = 0.005;
export interface ElasticStats { fillSeconds: number; ratio: number; underruns: number; running: boolean }   // ratio is the correction factor: 1 when the clocks agree
export class ElasticReader {
  constructor(o: { ring: RingHandles; inputRate: number; outputRate: number });
  read(l: Float32Array, r: Float32Array, frames: number): void;   // always fills; silence when not running
  stats(): ElasticStats;
}
// tests/support/simClock.ts
export interface SimOptions { inputRate: number; seconds: number; keepSeconds?: number; producerPpm?: number; jitterMs?: number; stallAt?: number; stallSeconds?: number; signal: (n: number) => [number, number] }
export function simulate(o: SimOptions): { l: Float32Array; r: Float32Array; stats: ElasticStats; fillTrace: number[]; ratioTrace: number[]; maxDelta: number };
```

`ElasticReader` resamples with a 16-tap windowed-sinc interpolator over 128 phases, with the cutoff lowered when the input rate exceeds the output rate. Its read position advances by `inputRate / outputRate · (1 + e)` per output frame, where `e` is set by a proportional-integral controller on the difference between the measured fill and `ELASTIC_TARGET_SECONDS`, clamped to ±`ELASTIC_MAX_ADJUST`. The fill measurement is smoothed over seconds, so the arrival of each 10 ms chunk does not wobble the pitch. It starts in a filling state and begins playing with a 5 ms fade once the fill reaches the target. When the ring runs dry it fades out over the last 2 ms it holds, counts one underrun, and returns to the filling state.

`simulate` writes 10 ms chunks on a producer clock offset by `producerPpm`, each delayed by a random amount up to `jitterMs` from a fixed seed, and reads 128-frame blocks at 48000 Hz. `l` and `r` hold the last `keepSeconds` of output (default: all of it). `fillTrace` and `ratioTrace` have one entry per simulated second. `maxDelta` is the largest sample-to-sample change in the left output after the first second.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/shared/ring.test.ts
import { expect, test } from 'vitest';
import { RingReader, RingWriter, createRing } from '../../../src/shared/ring';
test('frames come out in order across the wrap', () => {
  const h = createRing(100); const w = new RingWriter(h), rd = new RingReader(h); const seq = (a: number, n: number) => Float32Array.from({ length: n }, (_, i) => a + i);
  expect(w.write(seq(0, 80), seq(1000, 80), 80)).toBe(80); const l = new Float32Array(60), r = new Float32Array(60); expect(rd.read(l, r, 60)).toBe(60); expect(l[59]).toBe(59); expect(r[0]).toBe(1000);
  expect(w.write(seq(80, 70), seq(1080, 70), 70)).toBe(70); expect(rd.available()).toBe(90); const l2 = new Float32Array(90), r2 = new Float32Array(90); rd.read(l2, r2, 90); expect(l2[0]).toBe(60); expect(l2[89]).toBe(149); expect(r2[89]).toBe(1149);
});
test('a full ring drops the excess and reports it', () => { const h = createRing(10); const w = new RingWriter(h); expect(w.write(new Float32Array(16), new Float32Array(16), 16)).toBeLessThanOrEqual(10); });
```

```ts
// tests/unit/dsp/elastic.test.ts
import { expect, test } from 'vitest';
import { rmsDb, toneDb } from '../../support/measure';
import { simulate } from '../../support/simClock';
const tone = (hz: number, rate: number, amp = 0.25) => (n: number): [number, number] => { const v = amp * Math.sin((2 * Math.PI * hz * n) / rate); return [v, v]; };
const hzOf = (x: Float32Array, from: number) => { let c = 0; for (let n = from + 1; n < x.length; n++) if (x[n - 1]! < 0 && x[n]! >= 0) c++; return (c * 48000) / (x.length - from); };
const steady = (hz: number) => 2 * Math.sin((Math.PI * hz) / 48000);
const FULL = -15.05;                                             // RMS of a sine of amplitude 0.25, in dBFS
test('equal clocks: clean, correct pitch, steady, no underruns', () => {
  const o = simulate({ inputRate: 48000, seconds: 30, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); expect(hzOf(o.l, 48000)).toBeCloseTo(440, 0); expect(rmsDb(o.l, 48000)).toBeCloseTo(FULL, 1); expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02);
  for (const r of o.ratioTrace.slice(10)) expect(Math.abs(r - 1)).toBeLessThan(100e-6);
});
for (const ppm of [200, -200, 1000, -1000]) test(`a producer clock ${ppm} ppm off never clicks or runs dry over five minutes`, () => {
  const o = simulate({ inputRate: 48000, seconds: 300, keepSeconds: 5, producerPpm: ppm, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02);
  for (const f of o.fillTrace.slice(60)) { expect(f).toBeGreaterThan(0.03); expect(f).toBeLessThan(0.16); }
  const got = (o.stats.ratio - 1) * 1e6; expect(Math.abs(got - ppm)).toBeLessThan(Math.abs(ppm) * 0.25 + 20);
});
test('44.1 kHz input comes out at the right pitch and level', () => { const o = simulate({ inputRate: 44100, seconds: 10, signal: tone(440, 44100) }); expect(hzOf(o.l, 48000)).toBeCloseTo(440, 0); expect(rmsDb(o.l, 48000)).toBeCloseTo(FULL, 1); const hi = simulate({ inputRate: 44100, seconds: 5, signal: tone(10000, 44100) }); expect(rmsDb(hi.l, 48000)).toBeGreaterThan(FULL - 0.5); });
test('arrival jitter of 25 ms causes no underrun and no pitch wobble', () => { const o = simulate({ inputRate: 48000, seconds: 60, jitterMs: 25, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(0); for (const r of o.ratioTrace.slice(20)) expect(Math.abs(r - 1)).toBeLessThan(150e-6); });
test('a stalled producer fades out, counts one underrun and recovers', () => {
  const o = simulate({ inputRate: 48000, seconds: 10, stallAt: 4, stallSeconds: 0.3, signal: tone(440, 48000) }); expect(o.stats.underruns).toBe(1); expect(o.stats.running).toBe(true);
  expect(o.maxDelta).toBeLessThan(steady(440) * 0.25 * 1.02); expect(rmsDb(o.l.subarray(0, 4.25 * 48000), 4.2 * 48000)).toBeLessThan(-80); expect(rmsDb(o.l, 6 * 48000)).toBeCloseTo(FULL, 1);
});
test('left and right stay separate', () => { const o = simulate({ inputRate: 44100, seconds: 5, signal: (n) => [0.25 * Math.sin((2 * Math.PI * 440 * n) / 44100), 0.25 * Math.sin((2 * Math.PI * 1000 * n) / 44100)] }); expect(toneDb(o.l, 1000, 48000, 48000)).toBeLessThan(-70); expect(toneDb(o.r, 440, 48000, 48000)).toBeLessThan(-70); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/shared/ring.test.ts tests/unit/dsp/elastic.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the ring, the elastic reader and the simulator**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/shared/ring.test.ts tests/unit/dsp/elastic.test.ts`
Expected: PASS, 11 tests. The five-minute cases should each finish in under ten seconds.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add the shared ring buffer and the elastic input reader"
```

---

### Task 7: Engine core and worklet

**Files:**
- Create: `src/engine/protocol.ts`, `src/engine/core.ts`, `src/engine/worklet.ts`
- Test: `tests/unit/engine/core.test.ts`

**Interfaces:**
- Consumes: `MusicChannel`, `ProgramBus`, `Probe`, `ElasticReader`, `RingHandles`, `ActionEvent`, `Feel`, `MusicState`.
- Produces:

```ts
// src/engine/protocol.ts
export const STATE_INTERVAL_FRAMES = 1024;
export type ToCore =
  | { t: 'action'; ev: ActionEvent }
  | { t: 'feel'; feel: Feel }
  | { t: 'releaseAll' }
  | { t: 'input'; ring: RingHandles | null; inputRate: number }
  | { t: 'probe'; id: number; freqs: number[]; frames: number };
export interface CoreInputState { attached: boolean; running: boolean; fillMs: number; underruns: number; levelDb: number }
export type FromCore =
  | { t: 'state'; frames: number; music: MusicState; input: CoreInputState }
  | { t: 'probe'; result: ProbeResult };
// src/engine/core.ts
export class EngineCore {
  constructor(o: { sampleRate: number; feel: Feel });
  handle(msg: ToCore): void;
  process(outL: Float32Array, outR: Float32Array): void;   // one block of any length up to 128
  drain(): FromCore[];                                     // messages produced since the last drain
}
```

`input.levelDb` is the RMS of the input over the last state interval, before the channel controls, so the host can tell silence from sound. `src/engine/worklet.ts` registers the processor `minidj-engine`: it builds an `EngineCore` from `processorOptions.feel` and the global `sampleRate`, forwards port messages to `handle`, calls `process` on output 0 (stereo), and posts everything from `drain()` after each block.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/engine/core.test.ts
import { expect, test } from 'vitest';
import { EngineCore } from '../../../src/engine/core';
import type { FromCore } from '../../../src/engine/protocol';
import { DEFAULT_FEEL } from '../../../src/shared/actions';
import { RingWriter, createRing } from '../../../src/shared/ring';
import { sine, toneDb } from '../../support/measure';
const SR = 48000;
const run = (core: EngineCore, seconds: number, feed?: (n: number) => void) => { const out = new Float32Array(Math.round(seconds * SR)); const msgs: FromCore[] = []; for (let i = 0; i < out.length; i += 128) { feed?.(128); const l = out.subarray(i, i + 128), r = new Float32Array(l.length); core.process(l, r); msgs.push(...core.drain()); } return { out, msgs }; };
const feeder = (hz: number) => { const ring = createRing(SR); const w = new RingWriter(ring); let n = 0; return { ring, feed: (k: number) => { const x = sine(hz, 0.25, k, SR, (2 * Math.PI * hz * n) / SR); n += k; w.write(x, x, k); } }; };
test('with no input it outputs silence and says so', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const { out, msgs } = run(core, 0.5); expect(out.every((v) => v === 0)).toBe(true); const s = msgs.filter((m) => m.t === 'state').at(-1)!; expect(s.t === 'state' && s.input.attached).toBe(false); });
test('state arrives every 1024 frames', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const n = run(core, 1).msgs.filter((m) => m.t === 'state').length; expect(n).toBeGreaterThanOrEqual(46); expect(n).toBeLessThanOrEqual(47); });
test('an attached input is heard at unity', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); const { out, msgs } = run(core, 2, f.feed); expect(toneDb(out, 1000, SR, SR)).toBeCloseTo(-12.04, 0); const s = msgs.filter((m) => m.t === 'state').at(-1)!; if (s.t !== 'state') throw new Error(); expect(s.input.running).toBe(true); expect(s.input.levelDb).toBeCloseTo(-15.05, 0); });
test('actions change the sound and the state', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); for (let i = 0; i < 3; i++) { core.handle({ t: 'action', ev: { id: 'music_down', phase: 'down' } }); core.handle({ t: 'action', ev: { id: 'music_down', phase: 'up' } }); } const { out, msgs } = run(core, 1, f.feed); expect(toneDb(out, 1000, SR, SR / 2)).toBeCloseTo(-18.04, 0); const s = msgs.filter((m) => m.t === 'state').at(-1)!; expect(s.t === 'state' && s.music.gainDb).toBeCloseTo(-6, 3); });
test('detaching the input goes quiet without a hard edge', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); core.handle({ t: 'input', ring: null, inputRate: SR }); const { out } = run(core, 0.5); expect(Math.abs(out[0]! - 0)).toBeLessThan(0.26); let big = 0; for (let n = 1; n < out.length; n++) big = Math.max(big, Math.abs(out[n]! - out[n - 1]!)); expect(big).toBeLessThan(0.04); expect(out[out.length - 1]).toBe(0); });
test('a probe reports once', () => { const core = new EngineCore({ sampleRate: SR, feel: DEFAULT_FEEL }); const f = feeder(1000); core.handle({ t: 'input', ring: f.ring, inputRate: SR }); run(core, 1, f.feed); core.handle({ t: 'probe', id: 3, freqs: [1000], frames: 24000 }); const probes = run(core, 1, f.feed).msgs.filter((m) => m.t === 'probe'); expect(probes.length).toBe(1); const p = probes[0]!; expect(p.t === 'probe' && p.result.toneDb[0][0]).toBeCloseTo(-12.04, 0); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/engine/core.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `EngineCore` and the worklet wrapper**

Detaching the input fades the channel input to zero over 5 ms before dropping the reader, so the tail is smooth.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/engine && npm run typecheck`
Expected: PASS, 6 tests; typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add the engine core and its audio worklet"
```

---

### Task 8: Engine host and input capture in the app

**Files:**
- Create: `src/engine/host.ts`, `src/engine/input.ts`, `src/engine/input.worker.ts`, `src/engine/stereo.ts`, `src/main/bus.ts`, `src/main/testBridge.ts`, `tests/support/wav.ts`
- Modify: `src/renderer/engine/main.ts`, `src/preload/engine.ts`, `src/main/index.ts`, `src/main/windows/engineWindow.ts`, `src/shared/state.ts`, `tests/support/launch.ts`
- Test: `tests/unit/engine/stereo.test.ts`, `tests/unit/engine/input.test.ts`, `tests/app/engine.spec.ts`

**Interfaces:**
- Consumes: the worklet from Task 7, `createRing`, `RingWriter`.
- Produces:

```ts
// src/shared/state.ts (added)
export type InputStatus = 'starting' | 'ok' | 'silent' | 'missing';
export interface EngineState { seq: number; audioFlowing: boolean; input: { status: InputStatus; label: string | null; fillMs: number; underruns: number }; music: MusicState }
// src/engine/stereo.ts
export function toStereo(planes: Float32Array[], frames: number, l: Float32Array, r: Float32Array): void;   // mono is copied to both; channels past the second are ignored
// src/engine/input.ts
export function pickInput(devices: Pick<MediaDeviceInfo, 'kind' | 'label' | 'deviceId'>[], match: string): string | null;   // deviceId of the first audioinput whose label contains match, case-insensitive
// src/preload/engine.ts exposes window.minidjEngine:
export interface EngineBridge { onAction(cb: (ev: ActionEvent) => void): void; onCommand(cb: (c: EngineCommand) => void): void; sendState(s: EngineState): void; sendProbe(r: ProbeResult): void }
export type EngineCommand = { cmd: 'feel'; feel: Feel } | { cmd: 'inputMatch'; match: string } | { cmd: 'releaseAll' } | { cmd: 'probe'; id: number; freqs: number[]; frames: number } | { cmd: 'resume' } | { cmd: 'test:dropInput' } | { cmd: 'test:restoreInput' };
// src/main/bus.ts
export class Bus extends EventEmitter {
  attachEngine(wc: WebContents): void;
  dispatchAction(ev: ActionEvent): void;
  engineCommand(c: EngineCommand): void;
  probe(freqs: number[], seconds: number): Promise<ProbeResult>;
  get engineState(): EngineState | null;        // emits 'engine' with each new state
}
```

IPC channels: `engine:action`, `engine:command` (main to engine); `engine:state`, `engine:probe` (engine to main). `src/engine/host.ts` exports `startEngine(bridge: EngineBridge, opts: { inputMatch: string; feel: Feel }): Promise<void>`: it creates `new AudioContext({ sampleRate: 48000, latencyHint: 'playback' })`, loads the worklet by `?worker&url` import, connects it to the destination, forwards actions and commands, and sends an `EngineState` to the bridge at most every 33 ms. `audioFlowing` is true when the context is running and a worklet state message arrived in the last 500 ms. It resumes the context if it becomes suspended and on the `resume` command.

Input capture: on start and on every `devicechange`, call `pickInput`; if a device matches and none is open, open it with `getUserMedia({ audio: { deviceId: { exact }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } })`, wrap the track in a `MediaStreamTrackProcessor`, transfer its `readable` to `input.worker.ts` together with a fresh ring of one second at the track's sample rate, and tell the core `{ t: 'input', ring, inputRate }`. The worker copies each `AudioData` to planar float, applies `toStereo`, and writes to the ring. When the track ends or the device vanishes, send `{ t: 'input', ring: null, … }` and set status `missing`. Status is `silent` when the core's `input.levelDb` has been below −70 for 3 s, `ok` otherwise, `starting` before the first frames.

`src/main/testBridge.ts` (only when `MINIDJ_TEST=1`) sets `globalThis.__minidj = { bus }`. `launchApp` gains `dispatch(ev)`, `engineState()`, `probe(freqs, seconds)` and `engineCommand(c)` built on it. `tests/support/wav.ts` exports `writeWav(path: string, sampleRate: number, l: Float32Array, r: Float32Array): void` (16-bit PCM) and `testSignal(path: string): void`, which writes 10 s at 44100 Hz with 100, 1000 and 8000 Hz at −20 dBFS on both channels, plus 440 Hz at −20 dBFS on the left only and 620 Hz at −20 dBFS on the right only.

In test mode the input match comes from `MINIDJ_INPUT_MATCH`, which `launchApp` sets to `Fake`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/engine/stereo.test.ts
import { expect, test } from 'vitest';
import { toStereo } from '../../../src/engine/stereo';
test('mono goes to both sides', () => { const l = new Float32Array(3), r = new Float32Array(3); toStereo([Float32Array.of(1, 2, 3)], 3, l, r); expect([...l]).toEqual([1, 2, 3]); expect([...r]).toEqual([1, 2, 3]); });
test('extra channels are ignored', () => { const l = new Float32Array(2), r = new Float32Array(2); toStereo([Float32Array.of(1, 2), Float32Array.of(3, 4), Float32Array.of(9, 9), Float32Array.of(9, 9)], 2, l, r); expect([...l]).toEqual([1, 2]); expect([...r]).toEqual([3, 4]); });
test('no channels gives silence', () => { const l = Float32Array.of(5), r = Float32Array.of(5); toStereo([], 1, l, r); expect([...l, ...r]).toEqual([0, 0]); });
```

```ts
// tests/unit/engine/input.test.ts
import { expect, test } from 'vitest';
import { pickInput } from '../../../src/engine/input';
const d = (kind: MediaDeviceKind, label: string, deviceId: string) => ({ kind, label, deviceId });
test('picks the first matching input, ignoring case and outputs', () => { const devs = [d('audiooutput', 'CABLE Input (VB-Audio Virtual Cable)', 'o1'), d('audioinput', 'Microphone', 'm1'), d('audioinput', 'CABLE Output (VB-Audio Virtual Cable)', 'c1')]; expect(pickInput(devs, 'cable output')).toBe('c1'); expect(pickInput(devs, 'nothing')).toBeNull(); expect(pickInput(devs, '')).toBeNull(); });
```

```ts
// tests/app/engine.spec.ts
import { expect, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { launchApp } from '../support/launch'; import { testSignal } from '../support/wav';
const wav = join(mkdtempSync(join(tmpdir(), 'minidj-')), 'signal.wav'); testSignal(wav);
const tap = async (h: Awaited<ReturnType<typeof launchApp>>, id: string, times = 1) => { for (let i = 0; i < times; i++) { await h.dispatch({ id, phase: 'down' }); await h.dispatch({ id, phase: 'up' }); } await new Promise((r) => setTimeout(r, 400)); };
test('the cable stand-in is heard at the right pitch, level and side', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok'); expect((await h.engineState())!.audioFlowing).toBe(true);
  const p = await h.probe([100, 440, 620, 1000, 8000], 1); expect(p.toneDb[0][3]).toBeGreaterThan(-21.5); expect(p.toneDb[0][3]).toBeLessThan(-18.5); expect(p.toneDb[0][1]).toBeGreaterThan(-22); expect(p.toneDb[1][1]).toBeLessThan(-60); expect(p.toneDb[1][2]).toBeGreaterThan(-22); expect(p.toneDb[0][2]).toBeLessThan(-60);
  await h.close();
});
test('EQ, filter and mute act on the sound', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok'); const base = await h.probe([100, 1000, 8000], 1);
  await tap(h, 'low_down', 7); const cut = await h.probe([100, 1000, 8000], 1); expect(cut.toneDb[0][0]).toBeLessThan(base.toneDb[0][0]! - 6); expect(Math.abs(cut.toneDb[0][2]! - base.toneDb[0][2]!)).toBeLessThan(1);
  await tap(h, 'music_normalize'); await tap(h, 'filter_down', 12); const lp = await h.probe([100, 1000, 8000], 1); expect(lp.toneDb[0][2]).toBeLessThan(base.toneDb[0][2]! - 40); expect(Math.abs(lp.toneDb[0][0]! - base.toneDb[0][0]!)).toBeLessThan(1.5);
  await tap(h, 'music_mute'); const mute = await h.probe([1000], 0.5); expect(mute.toneDb[0][0]).toBeLessThan(-90);
  await h.close();
});
test('ten seconds of input cause no underruns', async () => { const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok'); const before = (await h.engineState())!.input.underruns; await new Promise((r) => setTimeout(r, 10000)); expect((await h.engineState())!.input.underruns).toBe(before); await h.close(); });
test('the input can vanish and return', async () => {
  const h = await launchApp({ fakeCapture: wav }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 10000 }).toBe('ok');
  await h.engineCommand({ cmd: 'test:dropInput' }); await expect.poll(async () => (await h.engineState())?.input.status).toBe('missing'); expect((await h.probe([1000], 0.5)).toneDb[0][0]).toBeLessThan(-90); expect((await h.engineState())!.audioFlowing).toBe(true);
  await h.engineCommand({ cmd: 'test:restoreInput' }); await expect.poll(async () => (await h.engineState())?.input.status, { timeout: 5000 }).toBe('ok'); expect((await h.probe([1000], 0.5)).toneDb[0][0]).toBeGreaterThan(-22);
  await h.close();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/engine && npm run build && xvfb-run -a npx playwright test tests/app/engine.spec.ts`
Expected: FAIL, modules and helper methods not found.

- [ ] **Step 3: Implement the host, the capture path, the bus and the test bridge**

- [ ] **Step 4: Run to verify pass**

Run: `npm run check` (prefix the app tests with `xvfb-run -a` on Linux: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`)
Expected: all unit tests pass; Playwright reports 5 passed.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Run the engine in a hidden window with live input capture"
```

---

### Task 9: Settings and app state

**Files:**
- Create: `src/shared/settings.ts`, `src/main/settingsStore.ts`
- Modify: `src/shared/state.ts`, `src/main/bus.ts`, `src/main/index.ts`
- Test: `tests/unit/shared/settings.test.ts`, `tests/unit/main/settingsStore.test.ts`

**Interfaces:**
- Produces:

```ts
// src/shared/settings.ts
export type KeypadKey = '0'|'1'|'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9'|'.'|'/'|'*'|'-'|'+'|'enter';
export const KEYPAD_KEYS: readonly KeypadKey[];
export interface Settings {
  version: 1;
  hud: { view: 'compact' | 'large'; x: number | null; y: number | null; monitor: number; corner: 'bottom-left' | 'bottom-right'; opacity: number; guide: boolean };
  keypadSwitchOn: boolean; macroKeys: boolean;
  musicKeys: Record<KeypadKey, MusicActionId | 'none'>;
  feel: Feel; routedApps: string[]; musicInputMatch: string; startWithWindows: boolean;
}
export const DEFAULT_SETTINGS: Settings;
export function sanitizeSettings(raw: unknown): Settings;
// src/main/settingsStore.ts
export class SettingsStore { constructor(dir: string); load(): Settings; get(): Settings; update(patch: (s: Settings) => void): Settings; }   // update saves atomically and emits nothing
// src/shared/state.ts (added)
export interface AppState { engine: EngineState | null; mode: 'music'; keypad: { switchOn: boolean; numLockOff: boolean; armed: boolean; available: boolean }; hud: { view: 'compact' | 'large'; opacity: number }; source: { label: string } }
// src/main/bus.ts (added)
export type AppCommand = { cmd: 'setKeypadSwitch'; on: boolean } | { cmd: 'toggleKeypadSwitch' } | { cmd: 'setMacroKeys'; on: boolean } | { cmd: 'toggleHudView' } | { cmd: 'setOpacity'; value: number } | { cmd: 'setCorner'; corner: 'bottom-left' | 'bottom-right' } | { cmd: 'setMonitor'; index: number } | { cmd: 'showGuide'; show: boolean } | { cmd: 'toggleHud' } | { cmd: 'quit' };
// Bus gains: command(c: AppCommand): void; get appState(): AppState; emits 'app' with each new AppState and 'command' with each AppCommand
```

Defaults: `hud` `{ view: 'large', x: null, y: null, monitor: 0, corner: 'bottom-right', opacity: 0.94, guide: true }`; `keypadSwitchOn: true`; `macroKeys: false`; `musicKeys` `{ '0': 'filter_down', '.': 'filter_up', '2': 'low_down', '3': 'low_up', '5': 'mid_down', '6': 'mid_up', '8': 'high_down', '9': 'high_up', '1': 'music_down', '4': 'music_up', '7': 'music_mute', '+': 'clutch', '-': 'bass_reset', '*': 'none', '/': 'none', 'enter': 'filter_toggle' }`; `feel: DEFAULT_FEEL`; `routedApps: ['Spotify.exe']`; `musicInputMatch: 'CABLE Output'`; `startWithWindows: false`. `sanitizeSettings` keeps every valid field and replaces each invalid one with its default: opacity clamps to 0.2–1, `tapSeconds` to 0.01–0.5, `holdDelaySeconds` to 0.1–2, `holdSecondsCentreToEnd` to 1–30, unknown action names become `'none'`, `routedApps` keeps at most 16 non-empty strings. The store reads `settings.json`; if it is not valid JSON it copies it to `settings.bad.json` and returns defaults. Writes go to a temporary file in the same directory followed by a rename. `keypad.armed` is `switchOn && numLockOff`; `numLockOff` and `available` stay `true` until the Windows plan supplies real values. `source.label` is `'MUSIC'` for now.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/shared/settings.test.ts
import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../../src/shared/settings';
test('garbage becomes defaults', () => { for (const raw of [null, 5, 'x', [], { hud: 7, musicKeys: 'no', feel: null }]) expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS); });
test('valid fields survive and invalid ones are replaced one by one', () => {
  const s = sanitizeSettings({ hud: { view: 'compact', opacity: 7, corner: 'top', x: 10, y: 'a' }, macroKeys: true, musicKeys: { '8': 'clutch', '9': 'explode' }, feel: { tapSeconds: 99, holdDelaySeconds: 0.5 }, routedApps: ['a.exe', '', 3] });
  expect(s.hud.view).toBe('compact'); expect(s.hud.opacity).toBe(1); expect(s.hud.corner).toBe('bottom-right'); expect(s.hud.x).toBe(10); expect(s.hud.y).toBeNull(); expect(s.macroKeys).toBe(true);
  expect(s.musicKeys['8']).toBe('clutch'); expect(s.musicKeys['9']).toBe('none'); expect(s.musicKeys['5']).toBe('mid_down'); expect(s.feel).toEqual({ tapSeconds: 0.5, holdDelaySeconds: 0.5, holdSecondsCentreToEnd: 6 }); expect(s.routedApps).toEqual(['a.exe']);
});
test('the defaults are the HUD layout', () => { expect(DEFAULT_SETTINGS.musicKeys).toMatchObject({ '8': 'high_down', '9': 'high_up', '0': 'filter_down', '.': 'filter_up', '7': 'music_mute', '+': 'clutch', '-': 'bass_reset', 'enter': 'filter_toggle', '/': 'none', '*': 'none' }); });
```

```ts
// tests/unit/main/settingsStore.test.ts
import { expect, test } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { SettingsStore } from '../../../src/main/settingsStore'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const dir = () => mkdtempSync(join(tmpdir(), 'minidj-set-'));
test('a missing file gives defaults and update persists', () => { const d = dir(); const a = new SettingsStore(d); expect(a.load()).toEqual(DEFAULT_SETTINGS); a.update((s) => { s.hud.view = 'compact'; }); expect(new SettingsStore(d).load().hud.view).toBe('compact'); expect(existsSync(join(d, 'settings.json.tmp'))).toBe(false); });
test('a corrupt file is set aside and defaults are used', () => { const d = dir(); writeFileSync(join(d, 'settings.json'), '{not json'); expect(new SettingsStore(d).load()).toEqual(DEFAULT_SETTINGS); expect(readFileSync(join(d, 'settings.bad.json'), 'utf8')).toBe('{not json'); });
test('an old file with missing and out-of-range values still loads', () => { const d = dir(); writeFileSync(join(d, 'settings.json'), JSON.stringify({ version: 0, hud: { opacity: -3 }, keypadSwitchOn: false })); const s = new SettingsStore(d).load(); expect(s.version).toBe(1); expect(s.hud.opacity).toBe(0.2); expect(s.keypadSwitchOn).toBe(false); expect(s.musicKeys['8']).toBe('high_down'); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/shared/settings.test.ts tests/unit/main/settingsStore.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement settings, the store, `AppState` and the app commands on the bus**

`src/main/index.ts` loads settings from `app.getPath('userData')` before creating windows and sends the engine its `feel` and `inputMatch`. `setKeypadSwitch`, `toggleKeypadSwitch`, `setMacroKeys`, `toggleHudView`, `setOpacity`, `setCorner`, `setMonitor` and `showGuide` update settings through the store and re-emit `app`. The bus emits `settings` whenever the store changes.

- [ ] **Step 4: Run to verify pass**

Run: `npm run typecheck && npm test`
Expected: PASS, including 6 new tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add settings with safe loading and app-level state"
```

---

### Task 10: Key rules

**Files:**
- Create: `src/keys/keyIds.ts`, `src/keys/pressTracker.ts`, `src/keys/table.ts`
- Test: `tests/unit/keys/pressTracker.test.ts`, `tests/unit/keys/table.test.ts`

**Interfaces:**
- Consumes: `Settings`, `ActionEvent`, `KeypadKey`.
- Produces:

```ts
// src/keys/keyIds.ts
export type KeyId = `kp:${KeypadKey}`;
export const MOD_CTRL = 1, MOD_ALT = 2, MOD_SHIFT = 4, MOD_WIN = 8, MOD_ENTER = 16;
export const ENTER_TAP_MAX_MS = 500;
export interface KeyEvent { key: KeyId; down: boolean; mods: number; timeMs: number }
// src/keys/table.ts
export interface KeyTableEntry { key: KeyId; mods: number; numLockOff: boolean }
export function buildKeyTable(s: Pick<Settings, 'musicKeys' | 'macroKeys'>): KeyTableEntry[];
// src/keys/pressTracker.ts
export class PressTracker { constructor(s: Pick<Settings, 'musicKeys' | 'macroKeys'>); update(s: Pick<Settings, 'musicKeys' | 'macroKeys'>): void; handle(ev: KeyEvent): ActionEvent[]; releaseAll(): ActionEvent[]; }
```

Rules. A keypad key with an assignment emits that action's `down` on press and `up` on release; a repeated press while down emits nothing; the release always pairs with what the press did, even if settings changed between. Keypad Enter emits nothing on press. On release it emits its action's `down` then `up`, but only if it was down for under `ENTER_TAP_MAX_MS` and no other keypad key was pressed meanwhile. A key pressed while Enter is down belongs to the Enter layer, which has no assignments in this plan, so it emits nothing and its release emits nothing. With `macroKeys` on, Ctrl plus a keypad key behaves as that key alone. Alt, Shift or Win with a keypad key emits nothing. `releaseAll` emits `up` for every action currently down. The table has one entry `{ mods: 0, numLockOff: true }` per assigned keypad key, one `{ mods: MOD_ENTER, numLockOff: true }` per Enter-layer assignment (none yet), and with `macroKeys` one `{ mods: MOD_CTRL, numLockOff: false }` per assigned key.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/keys/pressTracker.test.ts
import { expect, test } from 'vitest';
import { MOD_ALT, MOD_CTRL, type KeyEvent, type KeyId } from '../../../src/keys/keyIds';
import { PressTracker } from '../../../src/keys/pressTracker';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const ev = (key: KeyId, down: boolean, timeMs = 0, mods = 0): KeyEvent => ({ key, down, mods, timeMs });
const make = (macroKeys = false) => new PressTracker({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys });
test('press and release map to down and up', () => { const t = make(); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'high_down', phase: 'down' }]); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); });
test('repeats and unassigned keys emit nothing', () => { const t = make(); t.handle(ev('kp:8', true)); expect(t.handle(ev('kp:8', true))).toEqual([]); expect(t.handle(ev('kp:/', true))).toEqual([]); expect(t.handle(ev('kp:/', false))).toEqual([]); });
test('a release pairs with its press after settings change', () => { const t = make(); t.handle(ev('kp:8', true)); t.update({ musicKeys: { ...DEFAULT_SETTINGS.musicKeys, '8': 'clutch' }, macroKeys: false }); expect(t.handle(ev('kp:8', false))).toEqual([{ id: 'high_down', phase: 'up' }]); expect(t.handle(ev('kp:8', true))).toEqual([{ id: 'clutch', phase: 'down' }]); });
test('Enter acts on a quick release', () => { const t = make(); expect(t.handle(ev('kp:enter', true, 1000))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1200))).toEqual([{ id: 'filter_toggle', phase: 'down' }, { id: 'filter_toggle', phase: 'up' }]); });
test('Enter held too long does nothing', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:enter', false, 1600))).toEqual([]); });
test('a key pressed under Enter cancels the tap and does nothing itself', () => { const t = make(); t.handle(ev('kp:enter', true, 1000)); expect(t.handle(ev('kp:8', true, 1050))).toEqual([]); expect(t.handle(ev('kp:8', false, 1100))).toEqual([]); expect(t.handle(ev('kp:enter', false, 1150))).toEqual([]); });
test('Ctrl is an alias only with macro keys on', () => { expect(make().handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([]); expect(make(true).handle(ev('kp:8', true, 0, MOD_CTRL))).toEqual([{ id: 'high_down', phase: 'down' }]); });
test('Alt with a keypad key does nothing', () => { expect(make(true).handle(ev('kp:8', true, 0, MOD_ALT))).toEqual([]); });
test('releaseAll lifts everything that is down', () => { const t = make(); t.handle(ev('kp:8', true)); t.handle(ev('kp:2', true)); expect(t.releaseAll()).toEqual([{ id: 'high_down', phase: 'up' }, { id: 'low_down', phase: 'up' }]); expect(t.releaseAll()).toEqual([]); expect(t.handle(ev('kp:8', false))).toEqual([]); });
```

```ts
// tests/unit/keys/table.test.ts
import { expect, test } from 'vitest';
import { MOD_CTRL } from '../../../src/keys/keyIds'; import { buildKeyTable } from '../../../src/keys/table'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
test('one entry per assigned key', () => { const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys: false }); expect(t).toHaveLength(14); expect(t).toContainEqual({ key: 'kp:enter', mods: 0, numLockOff: true }); expect(t.some((e) => e.key === 'kp:/' || e.key === 'kp:*')).toBe(false); });
test('macro keys add Ctrl entries that ignore Num Lock', () => { const t = buildKeyTable({ musicKeys: DEFAULT_SETTINGS.musicKeys, macroKeys: true }); expect(t).toHaveLength(28); expect(t).toContainEqual({ key: 'kp:8', mods: MOD_CTRL, numLockOff: false }); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/keys`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the key ids, the table builder and the press tracker**

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/keys`
Expected: PASS, 11 tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add key rules: pairing, Enter tap, macro aliases and the capture table"
```

---

### Task 11: HUD and keybind guide windows

**Files:**
- Create: `src/preload/ui.ts`, `src/main/hudPlacement.ts`, `src/main/windows/hudWindow.ts`, `src/main/windows/guideWindow.ts`, `src/renderer/hud/index.html`, `src/renderer/hud/main.tsx`, `src/renderer/hud/Hud.tsx`, `src/renderer/hud/format.ts`, `src/renderer/hud/hud.css`, `src/renderer/guide/index.html`, `src/renderer/guide/main.tsx`
- Modify: `electron.vite.config.ts`, `src/main/index.ts`, `src/main/bus.ts`, `tests/support/launch.ts`
- Test: `tests/unit/main/hudPlacement.test.ts`, `tests/unit/renderer/format.test.ts`, `tests/app/hud.spec.ts`

**Interfaces:**
- Consumes: `Bus`, `AppState`, `SettingsStore`, `dialFilter`.
- Produces:

```ts
// src/main/hudPlacement.ts
export const HUD_SIZES = { large: { width: 366, height: 306 }, compact: { width: 240, height: 132 } } as const;
export const HUD_MARGIN_X = 24, HUD_MARGIN_BOTTOM = 70;
export interface Rect { x: number; y: number; width: number; height: number }
export function placeHud(s: Settings['hud'], displays: Rect[]): Rect;                       // saved position if it lies on a display, else the corner anchor on displays[monitor] (or displays[0])
export function resizeKeepingCorner(current: Rect, to: 'compact' | 'large', corner: Settings['hud']['corner'], display: Rect): Rect;
// src/preload/ui.ts exposes window.minidj:
export interface UiBridge { onState(cb: (s: AppState) => void): void; action(ev: ActionEvent): void; command(c: AppCommand): void; dragBy(dx: number, dy: number): void; dragEnd(): void; contextMenu(): void }
// src/renderer/hud/format.ts
export function formatDb(db: number): string;                 // "+1.9", "-3.8", "+0.0"
export function formatGain(db: number): string;               // "+0.0 dB"
export function formatFilter(pos: number): string;            // "CENTER", "LP 16kHz", "LP 250Hz", "HP 35Hz", "HP 2.6kHz"
export function statusText(s: AppState): 'PLAYING' | 'CLUTCH' | 'MUTED' | 'NO SOUND' | 'NO INPUT' | 'STARTING';
```

IPC channels: `ui:state` (main to windows, on every `app` and `engine` event, at most every 33 ms), `ui:action`, `ui:command`, `ui:dragBy`, `ui:dragEnd`, `ui:contextMenu`. The HUD window is frameless, transparent, `alwaysOnTop` at level `screen-saver`, `skipTaskbar`, not resizable, and `focusable: false` on Windows (focusable elsewhere so development keys work). Dragging is done with pointer events and `dragBy`; `dragEnd` saves the position. The view toggle in the top right sends `toggleHudView`, and the window is resized with `resizeKeepingCorner`. The context menu (right-click) offers: Keypad keys (checkbox), Macro keys: Ctrl + keypad (checkbox), Compact view / Large view, Anchor bottom left / bottom right, Monitor (one item per display), Opacity (100, 90, 80, 70, 60, 50, 40, 30, 20 percent), Show keybinds, Hide to tray, Quit MiniDJ. On Windows the HUD is made focusable just while the menu is open.

HUD content, large view, top to bottom: header with a status dot (green when `audioFlowing` and input `ok`, red otherwise), the text `MINIDJ · MUSIC`, an armed badge (`KEYPAD ARMED`, `NUM LOCK ON`, or `KEYPAD OFF`) and the view toggle; the source row with `source.label`, the volume as `formatGain`, the status text and a level meter fed by `peakDb` (rising at once, falling by a factor of 0.81 per 100 ms as the old HUD does); HIGH, MID and LOW rows with a centre-origin bar over ±12 dB and `formatDb`; a FILT row with a centre-origin bar over ±12 positions and `formatFilter`, dimmed when the filter is off. The compact view shows only the header, the three EQ rows and the FILT row. Elements carry `data-testid`: `hud-root`, `status-dot`, `armed-badge`, `view-toggle`, `gain-value`, `status-text`, `eq-high-value`, `eq-mid-value`, `eq-low-value`, `filter-value`.

The guide window is a small frameless always-on-top window placed above the HUD (below if there is no room), showing the Music key table from the spec built from `settings.musicKeys` and `ACTION_LABELS`, with a close button that sends `showGuide: false`. It opens at start when `settings.hud.guide` is true.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/hudPlacement.test.ts
import { expect, test } from 'vitest';
import { placeHud, resizeKeepingCorner } from '../../../src/main/hudPlacement'; import { DEFAULT_SETTINGS } from '../../../src/shared/settings';
const one = [{ x: 0, y: 0, width: 1920, height: 1080 }]; const two = [...one, { x: 1920, y: 0, width: 2560, height: 1440 }];
test('default is bottom right of the first display', () => { expect(placeHud(DEFAULT_SETTINGS.hud, one)).toEqual({ x: 1920 - 366 - 24, y: 1080 - 306 - 70, width: 366, height: 306 }); });
test('bottom left and the second monitor are honoured', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, corner: 'bottom-left', monitor: 1, view: 'compact' }, two)).toEqual({ x: 1920 + 24, y: 1440 - 132 - 70, width: 240, height: 132 }); });
test('a saved position on an attached display is kept', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 2000, y: 300 }, two)).toMatchObject({ x: 2000, y: 300 }); });
test('a saved position on a missing display falls back to the anchor', () => { expect(placeHud({ ...DEFAULT_SETTINGS.hud, x: 2000, y: 300, monitor: 1 }, one)).toEqual({ x: 1530, y: 704, width: 366, height: 306 }); });
test('changing view keeps the anchored corner still', () => { expect(resizeKeepingCorner({ x: 1530, y: 704, width: 366, height: 306 }, 'compact', 'bottom-right', one[0]!)).toEqual({ x: 1656, y: 878, width: 240, height: 132 }); expect(resizeKeepingCorner({ x: 24, y: 878, width: 240, height: 132 }, 'large', 'bottom-left', one[0]!)).toEqual({ x: 24, y: 704, width: 366, height: 306 }); });
```

```ts
// tests/unit/renderer/format.test.ts
import { expect, test } from 'vitest';
import { formatDb, formatFilter, formatGain } from '../../../src/renderer/hud/format';
test('values read like the old HUD', () => { expect(formatDb(1.92)).toBe('+1.9'); expect(formatDb(-3.84)).toBe('-3.8'); expect(formatDb(0)).toBe('+0.0'); expect(formatGain(-2)).toBe('-2.0 dB'); expect(formatFilter(0)).toBe('CENTER'); expect(formatFilter(-1)).toBe('LP 16kHz'); expect(formatFilter(-12)).toBe('LP 250Hz'); expect(formatFilter(1)).toBe('HP 35Hz'); expect(formatFilter(12)).toBe('HP 2.6kHz'); });
```

```ts
// tests/app/hud.spec.ts
import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('the HUD shows live values and stays out of the way', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/');
  expect(await h.main<boolean>('BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/hud/")).isAlwaysOnTop()')).toBe(true);
  await expect(hud.getByTestId('eq-high-value')).toHaveText('+0.0'); await h.dispatch({ id: 'high_up', phase: 'down' }); await h.dispatch({ id: 'high_up', phase: 'up' }); await expect(hud.getByTestId('eq-high-value')).toHaveText('+1.9');
  for (let i = 0; i < 3; i++) { await h.dispatch({ id: 'filter_down', phase: 'down' }); await h.dispatch({ id: 'filter_down', phase: 'up' }); } await expect(hud.getByTestId('filter-value')).toHaveText('LP 7.5kHz');
  await hud.screenshot({ path: 'test-results/hud-large.png' }); await h.close();
});
test('the view toggle resizes around the corner and is remembered', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); const size = () => h.main<number[]>('BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes("/hud/")).getSize()');
  expect(await size()).toEqual([366, 306]); await hud.getByTestId('view-toggle').click(); await expect.poll(size).toEqual([240, 132]); await hud.screenshot({ path: 'test-results/hud-compact.png' });
  expect(await h.main<string>('__minidj.settings.get().hud.view')).toBe('compact'); await h.close();
});
test('the keypad switch shows on the badge', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD ARMED'); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await expect(hud.getByTestId('armed-badge')).toHaveText('KEYPAD OFF'); await h.close(); });
test('hiding the HUD leaves the engine running', async () => { const h = await launchApp(); await h.main('__minidj.bus.command({ cmd: "toggleHud" })'); await new Promise((r) => setTimeout(r, 1500)); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/hudPlacement.test.ts tests/unit/renderer/format.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement placement, the windows, the preload bridge, the React HUD and the guide**

Add `ui` to the preload inputs and `hud` and `guide` to the renderer inputs. `testBridge` also exposes `settings` (the store). Apply the colours from Global Constraints as CSS variables in `hud.css`.

- [ ] **Step 4: Run to verify pass, and look at the screenshots**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, with 4 new app tests. Open `test-results/hud-large.png` and `test-results/hud-compact.png` and confirm they match the layout described above.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Add the corner HUD and the keybind guide"
```

---

### Task 12: Keys while a MiniDJ window has focus

**Files:**
- Create: `src/main/keys/keyService.ts`, `src/main/keys/focusedKeySource.ts`, `src/renderer/shared/keys.ts`
- Modify: `src/main/index.ts`, `src/preload/ui.ts`, `src/renderer/hud/main.tsx`, `src/renderer/guide/main.tsx`
- Test: `tests/unit/main/focusedKeySource.test.ts`, `tests/app/keys.spec.ts`

**Interfaces:**
- Consumes: `PressTracker`, `buildKeyTable`, `KeyEvent`, `KeyTableEntry`, `Bus`, `SettingsStore`.
- Produces:

```ts
// src/main/keys/keyService.ts
export interface KeySource { start(): void; stop(): void; setTable(entries: KeyTableEntry[], switchOn: boolean): void; onKey(cb: (e: KeyEvent) => void): void; onNumLock(cb: (off: boolean) => void): void; readonly available: boolean }
export class KeyService { constructor(source: KeySource, bus: Bus, settings: SettingsStore); start(): void; stop(): void; releaseAll(): void; }
// src/main/keys/focusedKeySource.ts
export interface UiKey { type: 'keydown' | 'keyup'; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat: boolean }
export function fromInput(input: UiKey, timeMs: number): KeyEvent | null;
export class FocusedKeySource implements KeySource { constructor(ipc: Pick<IpcMain, 'on'>); /* plus KeySource */ }
// src/preload/ui.ts: UiBridge gains  key(e: UiKey): void;  blurred(): void
// src/renderer/shared/keys.ts
export function forwardKeys(win: Window, bridge: Pick<UiBridge, 'key' | 'blurred'>): void;
```

`KeyService` feeds key events to a `PressTracker` and dispatches the resulting actions on the bus. It rebuilds the table and updates the tracker whenever the bus emits `settings`, ignores key presses while `keypad.armed` is false, and calls `releaseAll` (dispatching the lifted actions and sending the engine `releaseAll`) when the keypad is switched off or disarmed. `fromInput` maps `Numpad0`–`Numpad9`, `NumpadDecimal`, `NumpadDivide`, `NumpadMultiply`, `NumpadSubtract`, `NumpadAdd` and `NumpadEnter` to key ids, returns `null` for any other code, and drops repeats.

`forwardKeys` adds `keydown`, `keyup` and `blur` listeners to a window: it sends each keypad key event through `bridge.key` and calls `preventDefault` on it, and calls `bridge.blurred()` on blur. The HUD and the guide both call it. The IPC channels are `ui:key` and `ui:blur`. `FocusedKeySource` turns `ui:key` into key events and, on `ui:blur`, emits a key-up for every key it believes is down. `src/main/index.ts` uses `FocusedKeySource` on every platform in this plan; the Windows plan swaps in the global source on Windows.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/focusedKeySource.test.ts
import { expect, test } from 'vitest';
import { fromInput } from '../../../src/main/keys/focusedKeySource'; import { MOD_ALT, MOD_CTRL } from '../../../src/keys/keyIds';
const inp = (code: string, type: 'keydown' | 'keyup' = 'keydown', extra = {}) => ({ type, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...extra });
test('keypad codes map to key ids', () => { expect(fromInput(inp('Numpad8'), 5)).toEqual({ key: 'kp:8', down: true, mods: 0, timeMs: 5 }); expect(fromInput(inp('NumpadEnter', 'keyup'), 9)).toEqual({ key: 'kp:enter', down: false, mods: 0, timeMs: 9 }); expect(fromInput(inp('NumpadDecimal'), 0)?.key).toBe('kp:.'); expect(fromInput(inp('NumpadDivide'), 0)?.key).toBe('kp:/'); expect(fromInput(inp('NumpadMultiply'), 0)?.key).toBe('kp:*'); expect(fromInput(inp('NumpadSubtract'), 0)?.key).toBe('kp:-'); expect(fromInput(inp('NumpadAdd'), 0)?.key).toBe('kp:+'); });
test('other keys and repeats are ignored', () => { expect(fromInput(inp('Digit8'), 0)).toBeNull(); expect(fromInput(inp('ArrowUp'), 0)).toBeNull(); expect(fromInput(inp('Numpad8', 'keydown', { repeat: true }), 0)).toBeNull(); });
test('modifiers are carried', () => { expect(fromInput(inp('Numpad8', 'keydown', { ctrlKey: true, altKey: true }), 0)?.mods).toBe(MOD_CTRL | MOD_ALT); });
```

```ts
// tests/app/keys.spec.ts
import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
const high = async (h: Awaited<ReturnType<typeof launchApp>>) => (await h.engineState())!.music.eqHighDb;
test('a tap is one step and a hold turns slowly until release', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.bringToFront(); await hud.getByTestId('hud-root').click();
  await hud.keyboard.press('Numpad9'); await expect.poll(() => high(h)).toBeCloseTo(1.92, 1);
  await hud.keyboard.down('Numpad9'); await new Promise((r) => setTimeout(r, 1850)); await hud.keyboard.up('Numpad9'); const v = await high(h); expect(v).toBeGreaterThan(1.92 + 1.92 + 2.2); expect(v).toBeLessThan(1.92 + 1.92 + 4.2);
  await new Promise((r) => setTimeout(r, 700)); expect(await high(h)).toBeCloseTo(v, 1); await h.close();
});
test('Enter toggles the filter on a quick release', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await hud.keyboard.press('NumpadEnter'); await expect.poll(async () => (await h.engineState())!.music.filterOn).toBe(false); await h.close(); });
test('switching the keypad off stops keys', async () => { const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await h.main('__minidj.bus.command({ cmd: "setKeypadSwitch", on: false })'); await hud.keyboard.press('Numpad9'); await new Promise((r) => setTimeout(r, 500)); expect(await high(h)).toBe(0); await h.close(); });
test('losing focus while holding stops the turn', async () => {
  const h = await launchApp(); const hud = await h.windowByPath('/hud/'); await hud.getByTestId('hud-root').click(); await hud.keyboard.down('Numpad9'); await new Promise((r) => setTimeout(r, 900));
  await hud.evaluate(() => window.dispatchEvent(new Event('blur'))); await new Promise((r) => setTimeout(r, 300)); const v = await high(h); await new Promise((r) => setTimeout(r, 1000)); expect(await high(h)).toBeCloseTo(v, 1); await h.close();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/focusedKeySource.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the key service and the focused source, and wire them in `index.ts`**

- [ ] **Step 4: Run to verify pass**

Run: `npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all pass, with 4 new app tests.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "Drive Music mode from the keypad while MiniDJ has focus"
```

---

### Task 13: Tray, single instance and quitting

**Files:**
- Create: `src/main/tray.ts`, `scripts/make-icon.mjs`, `resources/icon.png`
- Modify: `src/main/index.ts`, `package.json`
- Test: `tests/unit/main/tray.test.ts`, `tests/app/lifecycle.spec.ts`

**Interfaces:**
- Consumes: `Bus`, `AppState`, `AppCommand`.
- Produces: `buildTrayMenu(s: AppState, hudVisible: boolean): { label: string; type?: 'checkbox' | 'separator'; checked?: boolean; command?: AppCommand }[]` and `createTray(bus: Bus, iconPath: string): void` in `src/main/tray.ts`. Menu, in order: `Show HUD` or `Hide HUD` (toggleHud), `Keypad keys` (checkbox, toggleKeypadSwitch), `Show keybinds` (showGuide true), separator, `Quit MiniDJ` (quit). `scripts/make-icon.mjs` writes `resources/icon.png`, a 64×64 image of four rounded bars of heights 21, 39, 30 and 45 pixels in `#54D7B6`, `#6CA7EA`, `#EEA35B`, `#54D7B6` on `#17212F`, using only Node built-ins; add the npm script `icon`.

`src/main/index.ts` takes the single-instance lock; a second launch quits at once and the first shows its HUD. `quit` tells the key service to release everything, then quits the app. Creating the tray is wrapped so a platform without a tray only logs a warning.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/main/tray.test.ts
import { expect, test } from 'vitest';
import { buildTrayMenu } from '../../../src/main/tray';
const state = (switchOn: boolean) => ({ engine: null, mode: 'music' as const, keypad: { switchOn, numLockOff: true, armed: switchOn, available: true }, hud: { view: 'large' as const, opacity: 0.94 }, source: { label: 'MUSIC' } });
test('the menu reflects the HUD and the keypad switch', () => {
  const m = buildTrayMenu(state(true), true); expect(m.map((i) => i.label)).toEqual(['Hide HUD', 'Keypad keys', 'Show keybinds', '', 'Quit MiniDJ']); expect(m[1]).toMatchObject({ type: 'checkbox', checked: true, command: { cmd: 'toggleKeypadSwitch' } }); expect(m[4]!.command).toEqual({ cmd: 'quit' });
  expect(buildTrayMenu(state(false), false)[0]!.label).toBe('Show HUD'); expect(buildTrayMenu(state(false), false)[1]!.checked).toBe(false);
});
```

```ts
// tests/app/lifecycle.spec.ts
import { expect, test } from '@playwright/test';
import { launchApp } from '../support/launch';
test('a second launch exits and the first keeps running', async () => { const h = await launchApp(); const userData = await h.main<string>('__minidj.userData'); const second = await launchApp({ env: { MINIDJ_USER_DATA: userData }, expectExit: true }); expect(second.exitCode).toBe(0); expect((await h.engineState())!.audioFlowing).toBe(true); await h.close(); });
test('quit closes the app cleanly', async () => { const h = await launchApp(); const exited = h.waitForExit(); await h.main('__minidj.bus.command({ cmd: "quit" })'); expect(await exited).toBe(0); });
```

`launchApp` gains `expectExit` (resolve with `{ exitCode }` once the process ends instead of waiting for windows) and `waitForExit(): Promise<number>`. `testBridge` adds `userData` (the directory in use) to `__minidj`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/main/tray.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the tray, the icon script, the single-instance lock and the quit path**

- [ ] **Step 4: Run the whole suite**

Run: `npm run icon && npm run typecheck && npm test && npm run build && xvfb-run -a npm run test:app`
Expected: all unit tests pass; Playwright reports 15 passed.

- [ ] **Step 5: Commit and push**

```bash
git add -A && git commit -m "Add the tray, single-instance behaviour and a clean quit"
git push -u origin claude/sweet-goodall-dpzaiq
```

Then confirm the `linux` job of the CI workflow is green for the pushed commit.
